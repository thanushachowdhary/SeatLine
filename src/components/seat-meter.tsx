import type { Trip } from "@/lib/seats";

/** Bar showing booked, held and free seats for a trip. */
export function SeatMeter({ trip }: { trip: Trip }) {
  const booked = (trip.seats_booked / trip.capacity) * 100;
  const held = (trip.seats_held / trip.capacity) * 100;
  return (
    <div>
      <div
        className="flex h-2 overflow-hidden rounded-full bg-muted"
        role="img"
        aria-label={`${trip.seats_booked} booked, ${trip.seats_held} on hold, ${trip.seats_left} left of ${trip.capacity}`}
      >
        <div className="bg-primary" style={{ width: `${booked}%` }} />
        <div className="bg-signal" style={{ width: `${held}%` }} />
      </div>
      <p className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
        <span>
          <span className="mr-1.5 inline-block size-2 rounded-full bg-primary" />
          {trip.seats_booked} booked
        </span>
        <span>
          <span className="mr-1.5 inline-block size-2 rounded-full bg-signal" />
          {trip.seats_held} on hold
        </span>
        <span>{trip.capacity} seats in total</span>
      </p>
    </div>
  );
}
