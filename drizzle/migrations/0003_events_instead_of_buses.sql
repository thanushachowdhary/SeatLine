ALTER TABLE public.trips ADD COLUMN venue text CHECK (venue IS NULL OR char_length(trim(venue)) BETWEEN 1 AND 120);
UPDATE public.trips SET venue = left(origin || ' → ' || destination, 120) WHERE venue IS NULL;
ALTER TABLE public.trips ALTER COLUMN origin SET DEFAULT '-';
ALTER TABLE public.trips ALTER COLUMN destination SET DEFAULT '-';
COMMENT ON COLUMN public.trips.origin IS 'DEPRECATED: replaced by venue';
COMMENT ON COLUMN public.trips.destination IS 'DEPRECATED: replaced by venue';
COMMENT ON TABLE public.trips IS 'Events (name kept from the first version). departs_at is the event start time.';

-- Seat 1 = A1 ... 8 = A8, 9 = B1 ... (eight per row; rows after Z are AA, AB ...)
CREATE OR REPLACE FUNCTION public.seat_label(_seat_no integer)
RETURNS text
LANGUAGE sql
IMMUTABLE
SET search_path = public
AS $$
  SELECT CASE WHEN r < 26 THEN chr(65 + r) ELSE chr(64 + r / 26) || chr(65 + r % 26) END
         || (((_seat_no - 1) % 8) + 1)::text
  FROM (SELECT (_seat_no - 1) / 8 AS r) x
$$;

DROP FUNCTION public.trips_with_seats(uuid);
CREATE FUNCTION public.trips_with_seats(_trip_id uuid DEFAULT NULL)
RETURNS TABLE (
  id uuid,
  name text,
  venue text,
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
  SELECT t.id, t.name, coalesce(t.venue, ''), t.departs_at, t.capacity, t.max_seats_per_hold,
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
REVOKE EXECUTE ON FUNCTION public.trips_with_seats(uuid) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.trips_with_seats(uuid) TO authenticated, service_role;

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

  -- One request at a time per event: everyone asking for seats at this event queues here.
  SELECT * INTO v_trip FROM public.trips WHERE id = _trip_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Event not found.';
  END IF;
  IF v_trip.departs_at <= clock_timestamp() THEN
    RAISE EXCEPTION 'This event has already started.';
  END IF;

  SELECT coalesce(array_agg(DISTINCT s ORDER BY s), '{}') INTO v_seats
  FROM unnest(coalesce(_seat_numbers, '{}')) AS s
  WHERE s IS NOT NULL;
  v_count := cardinality(v_seats);

  IF v_count < 1 OR v_count > v_trip.max_seats_per_hold THEN
    RAISE EXCEPTION 'You can hold between 1 and % seats at a time.', v_trip.max_seats_per_hold;
  END IF;
  IF v_seats[1] < 1 OR v_seats[v_count] > v_trip.capacity THEN
    RAISE EXCEPTION 'One of the chosen seats does not exist at this event.';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.holds
    WHERE trip_id = _trip_id AND user_id = v_user
      AND status = 'active' AND expires_at > clock_timestamp()
  ) THEN
    RAISE EXCEPTION 'You already have seats on hold for this event.';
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