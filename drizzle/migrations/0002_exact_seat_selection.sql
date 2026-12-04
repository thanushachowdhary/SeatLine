ALTER TABLE public.holds ADD COLUMN seat_numbers integer[] NOT NULL DEFAULT '{}';
ALTER TABLE public.bookings ADD COLUMN seat_numbers integer[] NOT NULL DEFAULT '{}';
ALTER TABLE public.holds ADD CONSTRAINT holds_seat_numbers_match CHECK (cardinality(seat_numbers) = seats);
ALTER TABLE public.bookings ADD CONSTRAINT bookings_seat_numbers_match CHECK (cardinality(seat_numbers) = seats);

-- Seat 1 = 1A, 2 = 1B, 3 = 1C, 4 = 1D, 5 = 2A ... (rows of four, aisle in the middle)
CREATE OR REPLACE FUNCTION public.seat_label(_seat_no integer)
RETURNS text
LANGUAGE sql
IMMUTABLE
SET search_path = public
AS $$
  SELECT ((_seat_no - 1) / 4 + 1)::text || substr('ABCD', ((_seat_no - 1) % 4) + 1, 1)
$$;

DROP FUNCTION public.place_hold(uuid, integer);

CREATE OR REPLACE FUNCTION public.place_hold(_trip_id uuid, _seat_numbers integer[])
RETURNS public.holds
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user uuid := auth.uid();
  v_trip public.trips;
  v_seats integer[];
  v_count integer;
  v_taken integer[];
  v_hold public.holds;
BEGIN
  IF v_user IS NULL THEN
    RAISE EXCEPTION 'Please sign in first.' USING ERRCODE = '28000';
  END IF;

  -- One request at a time per bus: everyone asking for seats on this bus queues here.
  SELECT * INTO v_trip FROM public.trips WHERE id = _trip_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Bus not found.';
  END IF;
  IF v_trip.departs_at <= clock_timestamp() THEN
    RAISE EXCEPTION 'This bus has already departed.';
  END IF;

  SELECT coalesce(array_agg(DISTINCT s ORDER BY s), '{}') INTO v_seats
  FROM unnest(coalesce(_seat_numbers, '{}')) AS s
  WHERE s IS NOT NULL;
  v_count := cardinality(v_seats);

  IF v_count < 1 OR v_count > v_trip.max_seats_per_hold THEN
    RAISE EXCEPTION 'You can hold between 1 and % seats at a time.', v_trip.max_seats_per_hold;
  END IF;
  IF v_seats[1] < 1 OR v_seats[v_count] > v_trip.capacity THEN
    RAISE EXCEPTION 'One of the chosen seats does not exist on this bus.';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.holds
    WHERE trip_id = _trip_id AND user_id = v_user
      AND status = 'active' AND expires_at > clock_timestamp()
  ) THEN
    RAISE EXCEPTION 'You already have seats on hold for this bus.';
  END IF;

  SELECT array_agg(DISTINCT s ORDER BY s) INTO v_taken
  FROM (
    SELECT unnest(seat_numbers) AS s FROM public.holds
    WHERE trip_id = _trip_id AND status = 'active' AND expires_at > clock_timestamp()
    UNION ALL
    SELECT unnest(seat_numbers) FROM public.bookings
    WHERE trip_id = _trip_id AND status = 'confirmed'
  ) taken
  WHERE s = ANY (v_seats);

  IF v_taken IS NOT NULL THEN
    RAISE EXCEPTION 'Seat % was just taken by someone else. Please pick another.',
      (SELECT string_agg(public.seat_label(s), ', ' ORDER BY s) FROM unnest(v_taken) AS s);
  END IF;

  INSERT INTO public.holds (trip_id, user_id, seats, seat_numbers, expires_at)
  VALUES (_trip_id, v_user, v_count, v_seats, clock_timestamp() + interval '2 minutes')
  RETURNING * INTO v_hold;
  RETURN v_hold;
END;
$$;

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

  -- Same lock as place_hold: confirms and retries for a bus run one at a time.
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
    RAISE EXCEPTION 'This hold has expired. Please pick your seats again.';
  END IF;

  INSERT INTO public.bookings (hold_id, trip_id, user_id, seats, seat_numbers, idempotency_key)
  VALUES (v_hold.id, v_hold.trip_id, v_user, v_hold.seats, v_hold.seat_numbers, _idempotency_key)
  RETURNING * INTO v_booking;
  UPDATE public.holds SET status = 'confirmed' WHERE id = v_hold.id;
  RETURN v_booking;
END;
$$;

-- Which seats on a bus are taken, without saying by whom.
CREATE OR REPLACE FUNCTION public.trip_seat_map(_trip_id uuid)
RETURNS TABLE (seat_no integer, state text)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT s, CASE WHEN h.user_id = (select auth.uid()) THEN 'mine_held' ELSE 'held' END
  FROM public.holds h, unnest(h.seat_numbers) AS s
  WHERE (select auth.uid()) IS NOT NULL
    AND h.trip_id = _trip_id AND h.status = 'active' AND h.expires_at > clock_timestamp()
  UNION ALL
  SELECT s, CASE WHEN b.user_id = (select auth.uid()) THEN 'mine_booked' ELSE 'booked' END
  FROM public.bookings b, unnest(b.seat_numbers) AS s
  WHERE (select auth.uid()) IS NOT NULL
    AND b.trip_id = _trip_id AND b.status = 'confirmed'
$$;

REVOKE EXECUTE ON FUNCTION public.place_hold(uuid, integer[]) FROM public, anon;
REVOKE EXECUTE ON FUNCTION public.trip_seat_map(uuid) FROM public, anon;
REVOKE EXECUTE ON FUNCTION public.seat_label(integer) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.place_hold(uuid, integer[]) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.trip_seat_map(uuid) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.seat_label(integer) TO authenticated, service_role;