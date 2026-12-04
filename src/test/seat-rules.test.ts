import { describe, expect, it } from "vitest";

import {
  confirmKeyFor,
  formatCountdown,
  holdState,
  seatLabel,
  seatLabels,
  secondsLeft,
} from "@/lib/seat-rules";

function memoryStore() {
  const items = new Map<string, string>();
  return {
    getItem: (key: string) => items.get(key) ?? null,
    setItem: (key: string, value: string) => void items.set(key, value),
  };
}

describe("confirm idempotency key", () => {
  it("sends the same key on every retry of the same hold", () => {
    const store = memoryStore();
    let made = 0;
    const newKey = () => `key-${++made}`;

    const first = confirmKeyFor("hold-a", store, newKey);
    const retry = confirmKeyFor("hold-a", store, newKey);

    expect(retry).toBe(first);
    expect(made).toBe(1);
  });

  it("uses a different key for a different hold", () => {
    const store = memoryStore();
    expect(confirmKeyFor("hold-a", store)).not.toBe(confirmKeyFor("hold-b", store));
  });
});

describe("hold time limit", () => {
  const expiresAt = "2026-12-04T10:02:00.000Z";

  it("is active until its time runs out, then expired", () => {
    const hold = { status: "active", expires_at: expiresAt };
    expect(holdState(hold, Date.parse("2026-12-04T10:01:59.000Z"))).toBe("active");
    expect(holdState(hold, Date.parse(expiresAt))).toBe("expired");
  });

  it("stays confirmed after the time limit once it became a booking", () => {
    const hold = { status: "confirmed", expires_at: expiresAt };
    expect(holdState(hold, Date.parse("2026-12-04T11:00:00.000Z"))).toBe("confirmed");
  });

  it("counts down from two minutes", () => {
    const start = Date.parse("2026-12-04T10:00:00.000Z");
    expect(formatCountdown(secondsLeft(expiresAt, start))).toBe("2:00");
    expect(formatCountdown(secondsLeft(expiresAt, start + 53_000))).toBe("1:07");
    expect(secondsLeft(expiresAt, start + 500_000)).toBe(0);
  });
});

describe("seat names", () => {
  it("names seats by row letter and number, eight to a row", () => {
    expect([1, 8, 9, 16, 17].map(seatLabel)).toEqual(["A1", "A8", "B1", "B8", "C1"]);
  });

  it("continues with AA after row Z", () => {
    expect(seatLabel(26 * 8)).toBe("Z8");
    expect(seatLabel(26 * 8 + 1)).toBe("AA1");
  });

  it("lists chosen seats in seat order", () => {
    expect(seatLabels([10, 1, 9])).toBe("A1, B1, B2");
  });
});
