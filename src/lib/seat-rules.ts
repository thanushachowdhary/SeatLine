// Pure seat-hold rules shared by the pages; no network or browser globals at module scope.

export const HOLD_MINUTES = 2;

export type HoldState = "active" | "expired" | "confirmed" | "cancelled";

export function holdState(hold: { status: string; expires_at: string }, nowMs: number): HoldState {
  if (hold.status === "confirmed") return "confirmed";
  if (hold.status === "cancelled") return "cancelled";
  return Date.parse(hold.expires_at) > nowMs ? "active" : "expired";
}

export function secondsLeft(expiresAt: string, nowMs: number): number {
  return Math.max(0, Math.ceil((Date.parse(expiresAt) - nowMs) / 1000));
}

export function formatCountdown(totalSeconds: number): string {
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${minutes}:${seconds.toString().padStart(2, "0")}`;
}

export const SEATS_PER_ROW = 8;

/** Row 0 is A, 25 is Z, 26 is AA ... */
export function rowLetter(rowIndex: number): string {
  const last = String.fromCharCode(65 + (rowIndex % 26));
  return rowIndex < 26 ? last : String.fromCharCode(64 + Math.floor(rowIndex / 26)) + last;
}

/** Seat 1 is A1 ... 8 is A8, 9 is B1 ... (same rule as seat_label in the database). */
export function seatLabel(seatNo: number): string {
  const row = Math.floor((seatNo - 1) / SEATS_PER_ROW);
  return `${rowLetter(row)}${((seatNo - 1) % SEATS_PER_ROW) + 1}`;
}

export function seatLabels(seatNumbers: number[]): string {
  return [...seatNumbers]
    .sort((a, b) => a - b)
    .map(seatLabel)
    .join(", ");
}

type KeyStore = Pick<Storage, "getItem" | "setItem">;

/**
 * The idempotency key for confirming one hold. It is created once per hold and kept,
 * so every retry (double click, lost reply, page reload) sends the same key and the
 * server returns the same booking instead of making a second one.
 */
export function confirmKeyFor(
  holdId: string,
  store: KeyStore,
  newKey: () => string = () => crypto.randomUUID(),
): string {
  const name = `seatline:confirm-key:${holdId}`;
  const existing = store.getItem(name);
  if (existing) return existing;
  const created = newKey();
  store.setItem(name, created);
  return created;
}
