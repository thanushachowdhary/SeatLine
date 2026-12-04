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
    RAISE EXCEPTION 'Bus not found.';
  END IF;
  IF v_trip.departs_at <= clock_timestamp() THEN
    RAISE EXCEPTION 'This bus has already departed.';
  END IF;
  IF _seats IS NULL OR _seats < 1 OR _seats > v_trip.max_seats_per_hold THEN
    RAISE EXCEPTION 'You can hold between 1 and % seats at a time.', v_trip.max_seats_per_hold;
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.holds
    WHERE trip_id = _trip_id AND user_id = v_user
      AND status = 'active' AND expires_at > clock_timestamp()
  ) THEN
    RAISE EXCEPTION 'You already have seats on hold for this bus.';
  END IF;

  SELECT
    coalesce((SELECT sum(seats) FROM public.bookings WHERE trip_id = _trip_id AND status = 'confirmed'), 0)
    + coalesce((SELECT sum(seats) FROM public.holds WHERE trip_id = _trip_id AND status = 'active' AND expires_at > clock_timestamp()), 0)
  INTO v_taken;
  v_left := v_trip.capacity - v_taken;

  IF v_left <= 0 THEN
    RAISE EXCEPTION 'No seats left on this bus right now.';
  END IF;
  IF _seats > v_left THEN
    RAISE EXCEPTION 'Only % seat(s) left on this bus.', v_left;
  END IF;

  INSERT INTO public.holds (trip_id, user_id, seats, expires_at)
  VALUES (_trip_id, v_user, _seats, clock_timestamp() + interval '2 minutes')
  RETURNING * INTO v_hold;
  RETURN v_hold;
END;
$$;