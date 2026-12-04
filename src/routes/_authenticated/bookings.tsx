import { useSuspenseQuery } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import { format } from "date-fns";

import { HoldTimer } from "@/components/hold-timer";
import { RouteError } from "@/components/route-states";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { useSeatActions } from "@/hooks/use-seat-actions";
import { useServerNow } from "@/hooks/use-server-now";
import { holdState, seatLabels } from "@/lib/seat-rules";
import { myBookingsQuery, myHoldsQuery, type MyBooking, type MyHold } from "@/lib/seats";

export const Route = createFileRoute("/_authenticated/bookings")({
  head: () => ({
    meta: [
      { title: "My bookings — Seatline" },
      { name: "description", content: "Your seats on hold and your confirmed bookings." },
      { property: "og:title", content: "My bookings — Seatline" },
      { property: "og:description", content: "Your seats on hold and your confirmed bookings." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  loader: async ({ context }) => {
    await Promise.all([
      context.queryClient.ensureQueryData(myHoldsQuery),
      context.queryClient.ensureQueryData(myBookingsQuery),
    ]);
  },
  component: BookingsPage,
  errorComponent: RouteError,
  notFoundComponent: () => <p className="py-20 text-center">Nothing here.</p>,
});

function TripLine({ item }: { item: MyHold | MyBooking }) {
  const trip = item.trips;
  return (
    <div className="min-w-0">
      <Link
        to="/events/$eventId"
        params={{ eventId: item.trip_id }}
        className="block truncate text-lg font-bold hover:underline"
      >
        {trip.name}
      </Link>
      <p className="truncate text-sm text-muted-foreground">
        {trip.venue} · {format(new Date(trip.departs_at), "EEE d MMM · HH:mm")}
      </p>
    </div>
  );
}

function seatsLabel(seatNumbers: number[]) {
  return `${seatNumbers.length === 1 ? "Seat" : "Seats"} ${seatLabels(seatNumbers)}`;
}

function BookingsPage() {
  const { data: holds } = useSuspenseQuery(myHoldsQuery);
  const { data: bookings } = useSuspenseQuery(myBookingsQuery);
  const now = useServerNow();
  const { cancelBooking } = useSeatActions();

  const activeHolds = holds.filter((hold) => holdState(hold, now) === "active");
  const confirmed = bookings.filter((booking) => booking.status === "confirmed");
  const history = [
    ...holds
      .filter((hold) => ["expired", "cancelled"].includes(holdState(hold, now)))
      .map((hold) => ({
        key: `hold-${hold.id}`,
        item: hold,
        seats: hold.seat_numbers,
        at: hold.created_at,
        label: holdState(hold, now) === "expired" ? "Hold ran out" : "Hold released",
      })),
    ...bookings
      .filter((booking) => booking.status === "cancelled")
      .map((booking) => ({
        key: `booking-${booking.id}`,
        item: booking,
        seats: booking.seat_numbers,
        at: booking.cancelled_at ?? booking.created_at,
        label: "Booking cancelled",
      })),
  ].sort((a, b) => Date.parse(b.at) - Date.parse(a.at));

  const empty = activeHolds.length === 0 && confirmed.length === 0 && history.length === 0;

  return (
    <div className="mx-auto max-w-3xl">
      <h1 className="text-4xl font-extrabold">My bookings</h1>

      {empty && (
        <div className="mt-8 rounded-lg border border-dashed border-border p-10 text-center">
          <h2 className="text-xl font-bold">Nothing here yet</h2>
          <p className="mt-2 text-sm text-muted-foreground">
            Pick seats at an event and they will show up here.
          </p>
          <Button asChild className="mt-5">
            <Link to="/events">Browse events</Link>
          </Button>
        </div>
      )}

      {activeHolds.length > 0 && (
        <section className="mt-8" aria-labelledby="on-hold">
          <h2 id="on-hold" className="text-xl font-bold">
            On hold
          </h2>
          <ul className="mt-3 space-y-3">
            {activeHolds.map((hold) => (
              <li key={hold.id} className="rounded-lg border border-signal bg-signal/25 p-5">
                <TripLine item={hold} />
                <p className="mt-2 text-sm font-medium text-signal-foreground">
                  {seatsLabel(hold.seat_numbers)}
                </p>
                <div className="mt-4">
                  <HoldTimer hold={hold} now={now} />
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}

      {confirmed.length > 0 && (
        <section className="mt-10" aria-labelledby="booked">
          <h2 id="booked" className="text-xl font-bold">
            Booked
          </h2>
          <ul className="mt-3 space-y-3">
            {confirmed.map((booking) => (
              <li
                key={booking.id}
                className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-4 rounded-lg border border-border bg-card p-5"
              >
                <div className="min-w-0">
                  <TripLine item={booking} />
                  <p className="mt-2 text-sm">
                    <span className="rounded-full bg-success px-2.5 py-0.5 text-xs font-semibold text-success-foreground">
                      Confirmed
                    </span>
                    <span className="ml-2 font-medium">{seatsLabel(booking.seat_numbers)}</span>
                    <span className="ml-2 font-mono text-xs text-muted-foreground">
                      #{booking.id.slice(0, 8).toUpperCase()}
                    </span>
                  </p>
                </div>
                <AlertDialog>
                  <AlertDialogTrigger asChild>
                    <Button variant="outline" size="sm" className="shrink-0">
                      Cancel booking
                    </Button>
                  </AlertDialogTrigger>
                  <AlertDialogContent>
                    <AlertDialogHeader>
                      <AlertDialogTitle>Cancel this booking?</AlertDialogTitle>
                      <AlertDialogDescription>
                        {seatsLabel(booking.seat_numbers)} at {booking.trips.name} will be released for others to book.
                      </AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                      <AlertDialogCancel>Keep booking</AlertDialogCancel>
                      <AlertDialogAction onClick={() => cancelBooking.mutate(booking.id)}>
                        Yes, cancel it
                      </AlertDialogAction>
                    </AlertDialogFooter>
                  </AlertDialogContent>
                </AlertDialog>
              </li>
            ))}
          </ul>
        </section>
      )}

      {history.length > 0 && (
        <section className="mt-10" aria-labelledby="history">
          <h2 id="history" className="text-xl font-bold text-muted-foreground">
            Released and cancelled
          </h2>
          <ul className="mt-3 divide-y divide-border rounded-lg border border-border bg-card">
            {history.map((entry) => (
              <li
                key={entry.key}
                className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-4 px-5 py-3 text-sm"
              >
                <div className="min-w-0">
                  <p className="truncate font-medium">
                    {entry.item.trips.name}
                  </p>
                  <p className="truncate text-muted-foreground">
                    {entry.label} · {seatsLabel(entry.seats)}
                  </p>
                </div>
                <span className="shrink-0 font-mono text-xs text-muted-foreground">
                  {format(new Date(entry.at), "d MMM · HH:mm")}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
