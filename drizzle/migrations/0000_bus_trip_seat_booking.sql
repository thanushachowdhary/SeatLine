-- Profiles
CREATE TABLE public.profiles (
  id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  display_name text NOT NULL CHECK (char_length(display_name) BETWEEN 1 AND 80),
  created_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, UPDATE ON public.profiles TO authenticated;
GRANT ALL ON public.profiles TO service_role;
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Signed-in people can read profiles" ON public.profiles
  FOR SELECT TO authenticated USING (true);
CREATE POLICY "People can update their own profile" ON public.profiles
  FOR UPDATE TO authenticated
  USING ((select auth.uid()) = id) WITH CHECK ((select auth.uid()) = id);

CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  INSERT INTO public.profiles (id, display_name)
  VALUES (
    NEW.id,
    left(coalesce(
      nullif(trim(NEW.raw_user_meta_data->>'display_name'), ''),
      nullif(trim(NEW.raw_user_meta_data->>'full_name'), ''),
      nullif(trim(NEW.raw_user_meta_data->>'name'), ''),
      nullif(split_part(coalesce(NEW.email, ''), '@', 1), ''),
      'Traveller'
    ), 80)
  )
  ON CONFLICT (id) DO NOTHING;
  RETURN NEW;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.handle_new_user() FROM public, anon, authenticated;

CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();

-- Trips
CREATE TABLE public.trips (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organiser_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  name text NOT NULL CHECK (char_length(trim(name)) BETWEEN 1 AND 120),
  origin text NOT NULL CHECK (char_length(trim(origin)) BETWEEN 1 AND 80),
  destination text NOT NULL CHECK (char_length(trim(destination)) BETWEEN 1 AND 80),
  departs_at timestamptz NOT NULL,
  capacity integer NOT NULL CHECK (capacity BETWEEN 1 AND 500),
  max_seats_per_hold integer NOT NULL DEFAULT 6 CHECK (max_seats_per_hold BETWEEN 1 AND 10),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX trips_organiser_id_idx ON public.trips (organiser_id);
CREATE INDEX trips_departs_at_idx ON public.trips (departs_at);
GRANT SELECT, INSERT ON public.trips TO authenticated;
GRANT ALL ON public.trips TO service_role;
ALTER TABLE public.trips ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Signed-in people can read trips" ON public.trips
  FOR SELECT TO authenticated USING (true);
CREATE POLICY "People can create their own trips" ON public.trips
  FOR INSERT TO authenticated WITH CHECK (organiser_id = (select auth.uid()));

-- Holds: 'active' past expires_at counts as lapsed (derived, no sweeper job)
CREATE TABLE public.holds (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  trip_id uuid NOT NULL REFERENCES public.trips(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  seats integer NOT NULL CHECK (seats >= 1),
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'confirmed', 'cancelled')),
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX holds_trip_active_idx ON public.holds (trip_id, expires_at) WHERE status = 'active';
CREATE INDEX holds_user_created_idx ON public.holds (user_id, created_at DESC);
GRANT SELECT ON public.holds TO authenticated;
GRANT ALL ON public.holds TO service_role;
ALTER TABLE public.holds ENABLE ROW LEVEL SECURITY;
CREATE POLICY "People can read their own holds" ON public.holds
  FOR SELECT TO authenticated USING (user_id = (select auth.uid()));

-- Bookings
CREATE TABLE public.bookings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  hold_id uuid NOT NULL UNIQUE REFERENCES public.holds(id) ON DELETE CASCADE,
  trip_id uuid NOT NULL REFERENCES public.trips(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  seats integer NOT NULL CHECK (seats >= 1),
  idempotency_key text NOT NULL CHECK (char_length(idempotency_key) BETWEEN 8 AND 200),
  status text NOT NULL DEFAULT 'confirmed' CHECK (status IN ('confirmed', 'cancelled')),
  created_at timestamptz NOT NULL DEFAULT now(),
  cancelled_at timestamptz,
  UNIQUE (user_id, idempotency_key)
);
CREATE INDEX bookings_trip_confirmed_idx ON public.bookings (trip_id) WHERE status = 'confirmed';
CREATE INDEX bookings_user_created_idx ON public.bookings (user_id, created_at DESC);
GRANT SELECT ON public.bookings TO authenticated;
GRANT ALL ON public.bookings TO service_role;
ALTER TABLE public.bookings ENABLE ROW LEVEL SECURITY;
CREATE POLICY "People can read their own bookings" ON public.bookings
  FOR SELECT TO authenticated USING (user_id = (select auth.uid()));

-- Server clock, so countdowns do not depend on the device clock
CREATE OR REPLACE FUNCTION public.server_time()
RETURNS timestamptz
LANGUAGE sql
VOLATILE
SET search_path = public
AS $$ SELECT clock_timestamp() $$;

-- Trips with live seat counts (holds of other people are private, so this aggregates them)
CREATE OR REPLACE FUNCTION public.trips_with_seats(_trip_id uuid DEFAULT NULL)
RETURNS TABLE (
  id uuid,
  name text,
  origin text,
  destination text,
  departs_at timestamptz,
  capacity integer,
  max_seats_per_hold integer,
  organiser_id uuid,
  organiser_name text,
  seats_booked integer,
  seats_held integer,
  seats_left integer
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT t.id, t.name, t.origin, t.destination, t.departs_at, t.capacity, t.max_seats_per_hold,
         t.organiser_id, p.display_name,
         b.seats::integer, h.seats::integer,
         greatest(t.capacity - b.seats - h.seats, 0)::integer
  FROM public.trips t
  JOIN public.profiles p ON p.id = t.organiser_id
  CROSS JOIN LATERAL (
    SELECT coalesce(sum(bk.seats), 0) AS seats FROM public.bookings bk
    WHERE bk.trip_id = t.id AND bk.status = 'confirmed'
  ) b
  CROSS JOIN LATERAL (
    SELECT coalesce(sum(hd.seats), 0) AS seats FROM public.holds hd
    WHERE hd.trip_id = t.id AND hd.status = 'active' AND hd.expires_at > clock_timestamp()
  ) h
  WHERE (select auth.uid()) IS NOT NULL
    AND (_trip_id IS NULL OR t.id = _trip_id)
  ORDER BY t.departs_at, t.created_at;
$$;

-- Place a hold. The trip row lock makes requests for one trip queue up one at a time.
CREATE OR REPLACE FUNCTION public.place_hold(_trip_id uuid, _seats integer)
RETURNS public.holds
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user uuid := auth.uid();
  v_trip public.trips;
  v_taken integer;
  v_left integer;
  v_hold public.holds;
BEGIN
  IF v_user IS NULL THEN
    RAISE EXCEPTION 'Please sign in first.' USING ERRCODE = '28000';
  END IF;

  SELECT * INTO v_trip FROM public.trips WHERE id = _trip_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Trip not found.';
  END IF;
  IF v_trip.departs_at <= clock_timestamp() THEN
    RAISE EXCEPTION 'This trip has already departed.';
  END IF;
  IF _seats IS NULL OR _seats < 1 OR _seats > v_trip.max_seats_per_hold THEN
    RAISE EXCEPTION 'You can hold between 1 and % seats at a time.', v_trip.max_seats_per_hold;
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.holds
    WHERE trip_id = _trip_id AND user_id = v_user
      AND status = 'active' AND expires_at > clock_timestamp()
  ) THEN
    RAISE EXCEPTION 'You already have seats on hold for this trip.';
  END IF;

  SELECT
    coalesce((SELECT sum(seats) FROM public.bookings WHERE trip_id = _trip_id AND status = 'confirmed'), 0)
    + coalesce((SELECT sum(seats) FROM public.holds WHERE trip_id = _trip_id AND status = 'active' AND expires_at > clock_timestamp()), 0)
  INTO v_taken;
  v_left := v_trip.capacity - v_taken;

  IF v_left <= 0 THEN
    RAISE EXCEPTION 'No seats left on this trip right now.';
  END IF;
  IF _seats > v_left THEN
    RAISE EXCEPTION 'Only % seat(s) left on this trip.', v_left;
  END IF;

  INSERT INTO public.holds (trip_id, user_id, seats, expires_at)
  VALUES (_trip_id, v_user, _seats, clock_timestamp() + interval '2 minutes')
  RETURNING * INTO v_hold;
  RETURN v_hold;
END;
$$;

-- Confirm a hold into a booking; a retry returns the same booking.
CREATE OR REPLACE FUNCTION public.confirm_hold(_hold_id uuid, _idempotency_key text)
RETURNS public.bookings
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user uuid := auth.uid();
  v_trip_id uuid;
  v_hold public.holds;
  v_booking public.bookings;
BEGIN
  IF v_user IS NULL THEN
    RAISE EXCEPTION 'Please sign in first.' USING ERRCODE = '28000';
  END IF;
  IF _idempotency_key IS NULL OR char_length(_idempotency_key) NOT BETWEEN 8 AND 200 THEN
    RAISE EXCEPTION 'A confirmation key of 8 to 200 characters is required.';
  END IF;

  SELECT trip_id INTO v_trip_id FROM public.holds WHERE id = _hold_id AND user_id = v_user;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Hold not found.';
  END IF;

  -- Same lock as place_hold: confirms and retries for a trip run one at a time.
  PERFORM 1 FROM public.trips WHERE id = v_trip_id FOR UPDATE;

  SELECT * INTO v_booking FROM public.bookings
  WHERE user_id = v_user AND idempotency_key = _idempotency_key;
  IF FOUND THEN
    IF v_booking.hold_id <> _hold_id THEN
      RAISE EXCEPTION 'This confirmation key was already used for a different hold.';
    END IF;
    RETURN v_booking;
  END IF;

  SELECT * INTO v_hold FROM public.holds WHERE id = _hold_id FOR UPDATE;

  IF v_hold.status = 'confirmed' THEN
    SELECT * INTO v_booking FROM public.bookings WHERE hold_id = _hold_id;
    RETURN v_booking;
  END IF;
  IF v_hold.status = 'cancelled' THEN
    RAISE EXCEPTION 'This hold was cancelled.';
  END IF;
  IF v_hold.expires_at <= clock_timestamp() THEN
    RAISE EXCEPTION 'This hold has expired. Please hold seats again.';
  END IF;

  INSERT INTO public.bookings (hold_id, trip_id, user_id, seats, idempotency_key)
  VALUES (v_hold.id, v_hold.trip_id, v_user, v_hold.seats, _idempotency_key)
  RETURNING * INTO v_booking;
  UPDATE public.holds SET status = 'confirmed' WHERE id = v_hold.id;
  RETURN v_booking;
END;
$$;

CREATE OR REPLACE FUNCTION public.cancel_hold(_hold_id uuid)
RETURNS public.holds
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user uuid := auth.uid();
  v_hold public.holds;
BEGIN
  IF v_user IS NULL THEN
    RAISE EXCEPTION 'Please sign in first.' USING ERRCODE = '28000';
  END IF;
  SELECT * INTO v_hold FROM public.holds WHERE id = _hold_id AND user_id = v_user FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Hold not found.';
  END IF;
  IF v_hold.status = 'confirmed' THEN
    RAISE EXCEPTION 'This hold is already a booking. Cancel the booking instead.';
  END IF;
  IF v_hold.status = 'active' THEN
    UPDATE public.holds SET status = 'cancelled' WHERE id = _hold_id RETURNING * INTO v_hold;
  END IF;
  RETURN v_hold;
END;
$$;

CREATE OR REPLACE FUNCTION public.cancel_booking(_booking_id uuid)
RETURNS public.bookings
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user uuid := auth.uid();
  v_booking public.bookings;
BEGIN
  IF v_user IS NULL THEN
    RAISE EXCEPTION 'Please sign in first.' USING ERRCODE = '28000';
  END IF;
  SELECT * INTO v_booking FROM public.bookings WHERE id = _booking_id AND user_id = v_user FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Booking not found.';
  END IF;
  IF v_booking.status = 'confirmed' THEN
    UPDATE public.bookings SET status = 'cancelled', cancelled_at = clock_timestamp()
    WHERE id = _booking_id RETURNING * INTO v_booking;
  END IF;
  RETURN v_booking;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.server_time() FROM public, anon;
REVOKE EXECUTE ON FUNCTION public.trips_with_seats(uuid) FROM public, anon;
REVOKE EXECUTE ON FUNCTION public.place_hold(uuid, integer) FROM public, anon;
REVOKE EXECUTE ON FUNCTION public.confirm_hold(uuid, text) FROM public, anon;
REVOKE EXECUTE ON FUNCTION public.cancel_hold(uuid) FROM public, anon;
REVOKE EXECUTE ON FUNCTION public.cancel_booking(uuid) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.server_time() TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.trips_with_seats(uuid) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.place_hold(uuid, integer) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.confirm_hold(uuid, text) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.cancel_hold(uuid) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.cancel_booking(uuid) TO authenticated, service_role;