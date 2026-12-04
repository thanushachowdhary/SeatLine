import { cn } from "@/lib/utils";
import { rowLetter, SEATS_PER_ROW, seatLabel } from "@/lib/seat-rules";
import type { SeatState } from "@/lib/seats";

type Look = SeatState | "free" | "selected";

const LOOKS: Record<Look, { className: string; says: string }> = {
  free: {
    className: "border-input bg-card text-foreground hover:border-primary hover:bg-accent",
    says: "available",
  },
  selected: {
    className: "border-primary bg-primary text-primary-foreground",
    says: "selected",
  },
  held: {
    className: "border-signal bg-signal/35 text-signal-foreground/70",
    says: "on hold by someone else",
  },
  booked: {
    className: "border-transparent bg-muted text-muted-foreground/60",
    says: "booked",
  },
  mine_held: {
    className: "border-signal bg-signal text-signal-foreground",
    says: "on hold for you",
  },
  mine_booked: {
    className: "border-success bg-success text-success-foreground",
    says: "booked by you",
  },
};

const LEGEND: { look: Look; label: string }[] = [
  { look: "free", label: "Available" },
  { look: "selected", label: "Your pick" },
  { look: "held", label: "On hold" },
  { look: "booked", label: "Booked" },
  { look: "mine_booked", label: "Yours" },
];

const seatSize = "size-8 sm:size-9";
const seatShape = `flex ${seatSize} shrink-0 items-center justify-center rounded-t-lg rounded-b-sm border font-mono text-xs font-semibold tabular-nums transition-colors`;

/** Hall layout: lettered rows of eight facing the stage, aisle in the middle. Taken seats cannot be picked. */
export function SeatPicker({
  capacity,
  taken,
  selected,
  onToggle,
  readOnly = false,
}: {
  capacity: number;
  taken: Record<number, SeatState>;
  selected: number[];
  onToggle: (seatNo: number) => void;
  readOnly?: boolean;
}) {
  const rows = Math.ceil(capacity / SEATS_PER_ROW);

  function seat(seatNo: number) {
    if (seatNo > capacity) return <span key={seatNo} className={`${seatSize} shrink-0`} />;
    const state = taken[seatNo];
    const look: Look = state ?? (selected.includes(seatNo) ? "selected" : "free");
    const label = seatLabel(seatNo);
    return (
      <button
        key={seatNo}
        type="button"
        disabled={state !== undefined || readOnly}
        aria-pressed={look === "selected"}
        aria-label={`Seat ${label}, ${LOOKS[look].says}`}
        onClick={() => onToggle(seatNo)}
        className={cn(
          seatShape,
          LOOKS[look].className,
          "focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed",
          look === "booked" && "line-through",
        )}
      >
        {((seatNo - 1) % SEATS_PER_ROW) + 1}
      </button>
    );
  }

  return (
    <div>
      <ul className="flex flex-wrap gap-x-4 gap-y-2 text-xs text-muted-foreground">
        {LEGEND.map((item) => (
          <li key={item.look} className="flex items-center gap-1.5">
            <span
              className={cn("inline-block size-4 rounded-t-md rounded-b-xs border", LOOKS[item.look].className)}
            />
            {item.label}
          </li>
        ))}
      </ul>

      <div className="mt-6 overflow-x-auto pb-1">
        <div className="mx-auto w-max">
          <div className="mx-auto h-2 w-4/5 rounded-b-[100%] bg-primary/70" />
          <p className="mb-5 mt-2 text-center font-mono text-[11px] font-semibold uppercase tracking-[0.2em] text-muted-foreground">
            Stage this way
          </p>
          <div className="space-y-1.5" role="group" aria-label="Seats">
            {Array.from({ length: rows }, (_, row) => {
              const first = row * SEATS_PER_ROW + 1;
              const half = SEATS_PER_ROW / 2;
              const numbers = Array.from({ length: SEATS_PER_ROW }, (_, i) => first + i);
              const letter = (
                <span
                  aria-hidden="true"
                  className="w-5 shrink-0 text-center font-mono text-[11px] text-muted-foreground"
                >
                  {rowLetter(row)}
                </span>
              );
              return (
                <div key={row} className="flex items-center gap-1">
                  {letter}
                  {numbers.slice(0, half).map(seat)}
                  <span className="w-3 shrink-0 sm:w-5" />
                  {numbers.slice(half).map(seat)}
                  {letter}
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}
