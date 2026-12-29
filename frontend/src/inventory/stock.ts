import type { Booking, Data, Stock } from "../bookings/model";

export type Receipt = {
  item_id: string;
  reference: string;
  quantity: number;
  received_at: string;
  supplier_id: string | null;
  purchase_cost: number | null;
};
export type Register = Omit<Data, "items"> & {
  items: (Data["items"][number] & {
    category: string;
    unit: string;
    minimum: number;
    unit_cost: number | null;
  })[];
  suppliers: { id: string; name: string; contact: string }[];
  recoveries: {
    booking_id: string;
    item_id: string;
    kind: string;
    quantity: number;
    recorded_at: string;
  }[];
};
export const money = (value: number) =>
  value.toLocaleString("en-IN", { style: "currency", currency: "INR" });

export function byItem<T extends { item_id: string }>(rows: T[]) {
  const groups = new Map<string, T[]>();
  for (const row of rows) {
    const group = groups.get(row.item_id);
    if (group) group.push(row);
    else groups.set(row.item_id, [row]);
  }
  return groups;
}

// Issued units affect today's on-hand count. Future availability depends on
// peak concurrent reservations, with returns before starts at the same time.
export function availability(
  rows: Stock[],
  events: Map<string, Booking>,
  start: string,
  end: string,
) {
  const range = start && end && end > start;
  const active = rows.filter((s) => !s.released_at && !s.settled_at);
  const issued = active.reduce(
    (n, s) => n + (s.issued_at ? s.quantity : 0),
    0,
  );
  const changes = active
    .flatMap((s) => {
      const b = events.get(s.booking_id)!;
      if (!range || b.starts >= end || b.ends <= start) return [];
      return [
        { time: b.starts, n: s.quantity },
        { time: b.ends, n: -s.quantity },
      ];
    })
    .sort((a, b) => a.time.localeCompare(b.time) || a.n - b.n);
  let peak = 0,
    total = 0;
  for (const c of changes) {
    total += c.n;
    peak = Math.max(total, peak);
  }
  return { active, issued, peak, range };
}
