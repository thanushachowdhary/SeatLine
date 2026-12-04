import { useSuspenseQuery } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import { format } from "date-fns";
import { ArrowLeft } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { HoldTimer } from "@/components/hold-timer";
import { RouteError, TripNotFound } from "@/components/route-states";
import { SeatMeter } from "@/components/seat-meter";
import { SeatPicker } from "@/components/seat-picker";
import { Button } from "@/components/ui/button";
import { useSeatActions } from "@/hooks/use-seat-actions";
import { useServerNow } from "@/hooks/use-server-now";
import { HOLD_MINUTES, holdState, seatLabels } from "@/lib/seat-rules";
import { myBookingsQuery, myHoldsQuery, seatMapQuery, tripQuery } from "@/lib/seats";

export const Route = createFileRoute("/_authenticated/events/$eventId")({
  head: () => ({
    meta: [
      { title: "Event — Seatline" },
      { name: "description", content: "Hold and confirm seats at this event." },
      { property: "og:title", content: "Event — Seatline" },
      { property: "og:description", content: "Hold and confirm seats at this event." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  loader: async ({ context, params }) => {
    await Promise.all([
      context.queryClient.ensureQueryData(tripQuery(params.eventId)),
      context.queryClient.ensureQueryData(seatMapQuery(params.eventId)),
      context.queryClient.ensureQueryData(myHoldsQuery),
      context.queryClient.ensureQueryData(myBookingsQuery),
    ]);
  },
  component: TripPage,
  errorComponent: RouteError,
  notFoundComponent: TripNotFound,
});

function TripPage() {
  const { eventId: tripId } = Route.useParams();
  const { data: trip } = useSuspenseQuery(tripQuery(tripId));
  const { data: taken } = useSuspenseQuery(seatMapQuery(tripId));
  const { data: holds } = useSuspenseQuery(myHoldsQuery);
  const { data: bookings } = useSuspenseQuery(myBookingsQuery);
  const now = useServerNow();
  const { placeHold } = useSeatActions();
  const [picked, setPicked] = useState<number[]>([]);

  const myHolds = holds.filter((hold) => hold.trip_id === tripId);
  const activeHold = myHolds.find((hold) => holdState(hold, now) === "active");
  const latest = myHolds[0];
  const justExpired = !activeHold && latest !== undefined && holdState(latest, now) === "expired";
  const myBookedSeats = bookings
    .filter((booking) => booking.trip_id === tripId && booking.status === "confirmed")
    .flatMap((booking) => booking.seat_numbers);

  const departed = Date.parse(trip.departs_at) <= now;
  const canPick = !activeHold && !departed;
  // A pick that someone else took in the meantime drops out on its own.
  const selected = canPick ? picked.filter((seatNo) => taken[seatNo] === undefined) : [];

  function toggleSeat(seatNo: number) {
    if (selected.includes(seatNo)) {
      setPicked(selected.filter((s) => s !== seatNo));
    } else if (selected.length >= trip.max_seats_per_hold) {
      toast(`You can hold up to ${trip.max_seats_per_hold} seats at a time.`);
    } else {
      setPicked([...selected, seatNo]);
    }
  }

  return (
    <div className="mx-auto max-w-2xl">
      <Link
        to="/events"
        className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground"
      >
        <ArrowLeft className="size-4" />
        All events
      </Link>

      <p className="mt-6 font-mono text-xs font-semibold uppercase tracking-wider text-muted-foreground">
        {format(new Date(trip.departs_at), "EEEE d MMMM yyyy · HH:mm")}
      </p>
      <h1 className="mt-2 text-4xl font-extrabold leading-tight sm:text-5xl">{trip.name}</h1>
      <p className="mt-2 text-muted-foreground">
        {trip.venue} · organised by {trip.organiser_name}
      </p>

      <section className="mt-8 rounded-lg border border-border bg-card p-6">
        <div className="flex items-baseline gap-3">
          <p className="font-mono text-6xl font-semibold tabular-nums leading-none">
            {trip.seats_left}
          </p>
          <p className="text-muted-foreground">
            {trip.seats_left === 1 ? "seat left" : "seats left"}
          </p>
        </div>
        <div className="mt-5">
          <SeatMeter trip={trip} />
        </div>
      </section>

      {myBookedSeats.length > 0 && (
        <p className="mt-4 rounded-md bg-secondary px-4 py-3 text-sm">
          You have booked {myBookedSeats.length === 1 ? "seat" : "seats"}{" "}
          <strong>{seatLabels(myBookedSeats)}</strong> at this event.{" "}
          <Link to="/bookings" className="font-medium underline underline-offset-4">
            See my bookings
          </Link>
        </p>
      )}

      <section className="mt-6 rounded-lg border border-border bg-card p-4 sm:p-6">
        <h2 className="text-xl font-bold">Choose your seats</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          {departed
            ? "This event has already started, so seats can no longer be held."
            : `Tap up to ${trip.max_seats_per_hold} seats. A hold lasts ${HOLD_MINUTES} minutes.`}
        </p>
        {justExpired && (
          <p role="status" className="mt-3 text-sm font-medium text-destructive">
            Your last hold ran out and the seats were released. You can pick again.
          </p>
        )}
        <div className="mt-5">
          <SeatPicker
            capacity={trip.capacity}
            taken={taken}
            selected={selected}
            onToggle={toggleSeat}
            readOnly={!canPick}
          />
        </div>
      </section>

      {activeHold ? (
        <section className="sticky bottom-4 mt-6 rounded-lg border border-signal bg-[color-mix(in_oklch,var(--signal)_30%,var(--card))] p-6 shadow-lg">
          <h2 className="text-xl font-bold text-signal-foreground">
            {activeHold.seats === 1 ? "Seat" : "Seats"} {seatLabels(activeHold.seat_numbers)}{" "}
            {activeHold.seats === 1 ? "is" : "are"} on hold for you
          </h2>
          <p className="mt-1 text-sm text-signal-foreground/80">
            Confirm before the clock runs out, or they go back to everyone else.
          </p>
          <div className="mt-5">
            <HoldTimer hold={activeHold} now={now} />
          </div>
        </section>
      ) : (
        canPick && (
          <section className="sticky bottom-4 mt-6 flex flex-wrap items-center justify-between gap-4 rounded-lg border border-border bg-card p-5 shadow-lg">
            <p className="text-sm" aria-live="polite">
              {selected.length === 0 ? (
                <span className="text-muted-foreground">
                  {trip.seats_left === 0
                    ? "Every seat is taken right now. Seats on hold come back if they aren't confirmed."
                    : "No seats picked yet."}
                </span>
              ) : (
                <>
                  Your pick: <strong>{seatLabels(selected)}</strong>
                </>
              )}
            </p>
            <Button
              size="lg"
              disabled={selected.length === 0 || placeHold.isPending}
              onClick={() =>
                placeHold.mutate(
                  { tripId, seatNumbers: selected },
                  { onSettled: () => setPicked([]) },
                )
              }
            >
              Hold {selected.length || ""} {selected.length === 1 ? "seat" : "seats"}
            </Button>
          </section>
        )
      )}
    </div>
  );
}
