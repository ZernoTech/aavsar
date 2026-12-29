export type EventRow = {
  id: string;
  event_name: string;
  customer: string;
  event_date: string;
  currency: string;
  sales: number;
  direct_cost: number | null;
  cost_revision: number;
  itemised: boolean;
};
export type Line = {
  category: string;
  date: string;
  payee: string;
  description: string;
  amount: string;
};
export type Saved = Line & {
  revision: number;
  previous_total: number | null;
  recorded_at: string;
  recorded_by: string;
};
export const categories = [
  "Labour",
  "Utilities",
  "Decoration",
  "Cleaning",
  "Transport",
  "Supplies",
  "EquipmentRental",
  "Catering",
  "Other",
];
export const label = (s: string) => (s === "EquipmentRental" ? "Equipment rental" : s);
export const cents = (n: string | number) => Math.round(Number(n) * 100);
export const blank = (date: string): Line => ({
  date,
  category: "Labour",
  description: "",
  payee: "",
  amount: "",
});

export function groupByRevision(history: Saved[]) {
  const revisions = new Map<number, Saved[]>();
  for (const row of history) {
    const group = revisions.get(row.revision);
    if (group) group.push(row);
    else revisions.set(row.revision, [row]);
  }
  return revisions;
}

export function lineTotal(lines: Line[]) {
  return lines.reduce((sum, line) => sum + cents(line.amount), 0);
}
