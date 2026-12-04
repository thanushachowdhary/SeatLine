import { useSuspenseQuery } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import { format } from "date-fns";

import { CreateTripDialog } from "@/components/create-trip-dialog";
import { RouteError } from "@/components/route-states";
import { SeatMeter } from "@/components/seat-meter";
import { tripsQuery, type Trip } from "@/lib/seats";

export const Route = createFileRoute("/_authenticated/events/")({
  head: () => ({
    meta: [
      { title: "Events — Seatline" },
      { name: "description", content: "Events with the seats left at each, updated live." },
      { property: "og:title", content: "Events — Seatline" },
      {
        property: "og:description",
        content: "Events with the seats left at each, updated live.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  loader: ({ context }) => context.queryClient.ensureQueryData(tripsQuery),
  component: TripsPage,
  errorComponent: RouteError,
  notFoundComponent: () => <p className="py-20 text-center">Nothing here.</p>,
});

function TripsPage() {
  const { user } = Route.useRouteContext();
  const { data: trips } = useSuspenseQuery(tripsQuery);
  const now = Date.now();
  const upcoming = trips.filter((trip) => Date.parse(trip.departs_at) > now);
  const departed = trips.filter((trip) => Date.parse(trip.departs_at) <= now);

  return (
    <div>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-4xl font-extrabold">Events</h1>
          <p className="mt-1 flex items-center gap-2 text-sm text-muted-foreground">
            <span className="relative flex size-2">
              <span className="absolute inline-flex size-full animate-ping rounded-full bg-success opacity-60 motion-reduce:hidden" />
              <span className="relative inline-flex size-2 rounded-full bg-success" />
            </span>
            Seats left update every few seconds
          </p>
        </div>
        <CreateTripDialog organiserId={user.id} />
      </div>

      {upcoming.length === 0 ? (
        <div className="mt-10 rounded-lg border border-dashed border-border p-10 text-center">
          <h2 className="text-xl font-bold">No upcoming events yet</h2>
          <p className="mt-2 text-sm text-muted-foreground">
            Create the first one and people can start holding seats.
          </p>
        </div>
      ) : (
        <ul className="mt-8 grid gap-4 md:grid-cols-2">
          {upcoming.map((trip) => (
            <li key={trip.id}>
              <TripCard trip={trip} />
            </li>
          ))}
        </ul>
      )}

      {departed.length > 0 && (
        <section className="mt-12">
          <h2 className="text-lg font-bold text-muted-foreground">Already started</h2>
          <ul className="mt-4 grid gap-4 opacity-70 md:grid-cols-2">
            {departed.map((trip) => (
              <li key={trip.id}>
                <TripCard trip={trip} departed />
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

function TripCard({ trip, departed = false }: { trip: Trip; departed?: boolean }) {
  const soldOut = trip.seats_left === 0;
  return (
    <Link
      to="/events/$eventId"
      params={{ eventId: trip.id }}
      className="group block rounded-lg border border-border bg-card p-5 transition-shadow hover:shadow-md focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
    >
      <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-4">
        <div className="min-w-0">
          <p className="truncate font-mono text-xs font-semibold uppercase tracking-wider text-muted-foreground">
            {format(new Date(trip.departs_at), "EEE d MMM · HH:mm")}
          </p>
          <h2 className="mt-1.5 text-2xl font-bold leading-tight">{trip.name}</h2>
          <p className="mt-1 truncate text-sm text-muted-foreground">
            {trip.venue} · by {trip.organiser_name}
          </p>
        </div>
        <div className="shrink-0 text-right">
          {departed ? (
            <span className="rounded-full bg-muted px-2.5 py-1 text-xs font-semibold text-muted-foreground">
              Started
            </span>
          ) : soldOut ? (
            <span className="rounded-full bg-destructive px-2.5 py-1 text-xs font-semibold text-destructive-foreground">
              {trip.seats_held > 0 ? "All taken for now" : "Sold out"}
            </span>
          ) : (
            <>
              <p className="font-mono text-3xl font-semibold tabular-nums leading-none">
                {trip.seats_left}
              </p>
              <p className="mt-1 text-xs text-muted-foreground">
                {trip.seats_left === 1 ? "seat left" : "seats left"}
              </p>
            </>
          )}
        </div>
      </div>
      <div className="mt-5">
        <SeatMeter trip={trip} />
      </div>
    </Link>
  );
}
