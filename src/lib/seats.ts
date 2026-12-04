import { queryOptions } from "@tanstack/react-query";
import { notFound } from "@tanstack/react-router";

import { supabase } from "@/integrations/supabase/client";
import type { Database } from "@/integrations/supabase/types";

export type Trip = Database["public"]["Functions"]["trips_with_seats"]["Returns"][number];

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const LIVE_REFRESH_MS = 4000;

export const tripsQuery = queryOptions({
  queryKey: ["trips"],
  queryFn: async () => {
    const { data, error } = await supabase.rpc("trips_with_seats");
    if (error) throw new Error(error.message);
    return data;
  },
  refetchInterval: LIVE_REFRESH_MS,
});

export const tripQuery = (tripId: string) =>
  queryOptions({
    queryKey: ["trips", tripId],
    queryFn: async () => {
      if (!UUID.test(tripId)) throw notFound();
      const { data, error } = await supabase.rpc("trips_with_seats", { _trip_id: tripId });
      if (error) throw new Error(error.message);
      const trip = data[0];
      if (!trip) throw notFound();
      return trip;
    },
    refetchInterval: LIVE_REFRESH_MS,
  });

export type SeatState = "held" | "booked" | "mine_held" | "mine_booked";

/** Taken seats at an event, keyed by seat number. Seats not listed are free. */
export const seatMapQuery = (tripId: string) =>
  queryOptions({
    queryKey: ["trips", tripId, "seat-map"],
    queryFn: async () => {
      if (!UUID.test(tripId)) return {} as Record<number, SeatState>;
      const { data, error } = await supabase.rpc("trip_seat_map", { _trip_id: tripId });
      if (error) throw new Error(error.message);
      const taken: Record<number, SeatState> = {};
      for (const seat of data) taken[seat.seat_no] = seat.state as SeatState;
      return taken;
    },
    refetchInterval: 3000,
  });

const TRIP_FIELDS = "trips(name, venue, departs_at)";

export const myHoldsQuery = queryOptions({
  queryKey: ["mine", "holds"],
  queryFn: async () => {
    const { data, error } = await supabase
      .from("holds")
      .select(`id, trip_id, seats, seat_numbers, status, expires_at, created_at, ${TRIP_FIELDS}`)
      .order("created_at", { ascending: false })
      .limit(50);
    if (error) throw new Error(error.message);
    return data;
  },
});

export const myBookingsQuery = queryOptions({
  queryKey: ["mine", "bookings"],
  queryFn: async () => {
    const { data, error } = await supabase
      .from("bookings")
      .select(`id, trip_id, hold_id, seats, seat_numbers, status, created_at, cancelled_at, ${TRIP_FIELDS}`)
      .order("created_at", { ascending: false })
      .limit(100);
    if (error) throw new Error(error.message);
    return data;
  },
});

export type MyHold = Awaited<ReturnType<NonNullable<(typeof myHoldsQuery)["queryFn"]>>>[number];
export type MyBooking = Awaited<
  ReturnType<NonNullable<(typeof myBookingsQuery)["queryFn"]>>
>[number];

/** Difference between the server clock and this device's clock, in milliseconds. */
export const clockOffsetQuery = queryOptions({
  queryKey: ["clock-offset"],
  queryFn: async () => {
    const asked = Date.now();
    const { data, error } = await supabase.rpc("server_time");
    if (error) throw new Error(error.message);
    const answered = Date.now();
    return Date.parse(data) - (asked + answered) / 2;
  },
  staleTime: 5 * 60_000,
});
