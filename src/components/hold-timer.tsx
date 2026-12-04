import { Check, X } from "lucide-react";

import { Button } from "@/components/ui/button";
import { useSeatActions } from "@/hooks/use-seat-actions";
import { formatCountdown, seatLabels, secondsLeft } from "@/lib/seat-rules";

/** Countdown plus Confirm / Release for one active hold. */
export function HoldTimer({
  hold,
  now,
}: {
  hold: { id: string; seats: number; seat_numbers: number[]; expires_at: string };
  now: number;
}) {
  const { confirmHold, cancelHold } = useSeatActions();
  const left = secondsLeft(hold.expires_at, now);
  const busy = confirmHold.isPending || cancelHold.isPending;

  return (
    <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
      <div>
        <p className="text-xs font-medium uppercase tracking-wider text-signal-foreground/70">
          Held for
        </p>
        <p
          role="timer"
          aria-label="Time left on this hold"
          className="font-mono text-3xl font-semibold tabular-nums text-signal-foreground"
        >
          {formatCountdown(left)}
        </p>
      </div>
      <div className="flex flex-wrap gap-2">
        <Button disabled={busy} onClick={() => confirmHold.mutate(hold.id)}>
          <Check />
          Confirm {hold.seats === 1 ? "seat" : "seats"} {seatLabels(hold.seat_numbers)}
        </Button>
        <Button variant="outline" disabled={busy} onClick={() => cancelHold.mutate(hold.id)}>
          <X />
          Release
        </Button>
      </div>
    </div>
  );
}
