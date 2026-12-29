import { readJson, writeJson } from "../api";
import { shift } from "../dates";
import type { Directory } from "../contacts/directory";
import type { Hall } from "../venues/model";

export type EventRow = {
  stage: string;
  id: string;
  enquiry_id: string;
  event_name: string;
  customer: string;
  guests: number;
  hall_id: string;
  starts: string;
  ends: string;
};

export type PriceCheck =
  | { next: "quote"; total?: undefined; currency?: undefined; paid?: undefined }
  | { next: "agreement"; total: number; currency: string; paid?: undefined }
  | { next: "payment" | "confirm"; total: number; currency: string; paid: number };

type Quote = { offered_total: number; currency: string; accepted_at?: string };

export async function checkPrice(id: string): Promise<PriceCheck> {
  const { history } = await readJson<{ history: Quote[] }>("/api/quotes/" + id);
  const latest = history[0];
  if (!latest) return { next: "quote" };
  const total = Number(latest.offered_total);
  const { currency } = latest;
  if (!latest.accepted_at) return { next: "agreement", total, currency };
  if (total === 0) return { next: "confirm", total, currency, paid: 0 };
  const payment = await readJson<{ paid: number }>("/api/payments/" + id);
  const paid = Number(payment.paid);
  return { next: paid > 0 ? "confirm" : "payment", total, currency, paid };
}

export const post = (path: string, body: object) =>
  writeJson("/api/calendar" + path, "POST", body);

export function selectionFor(
  id: string, directory: Directory, active: Hall[], day: string, filter: string,
) {
  const enquiry = directory.enquiries.find(e => e.id === id);
  const available = new Set(active.map(h => h.id));
  const preferences = enquiry
    ? directory.spaces.filter(link => link.enquiry_id === id).map(link => link.hall_id)
    : [filter];
  return {
    start: (enquiry?.start_date ?? day) + "T00:00",
    // Enquiry dates are inclusive. Reservations use an exclusive end.
    end: shift(enquiry?.end_date ?? day, 1) + "T00:00",
    spaces: preferences.filter(space => available.has(space)),
  };
}

// Each row represents one space. Count each booking once per overlapping day,
// while retaining every space name in the selected event's details.
export function calendarDays(first: string, next: string, rows: EventRow[], filter: string) {
  const days = new Map<string, Map<string, EventRow>>();
  for (let day = first; day < next; day = shift(day, 1)) days.set(day, new Map());
  const spaces = new Map<string, string[]>();
  for (const row of rows) {
    const ids = spaces.get(row.id) ?? [];
    ids.push(row.hall_id);
    spaces.set(row.id, ids);
    if (filter && row.hall_id !== filter) continue;
    const start = row.starts.slice(0, 10);
    for (let day = start < first ? first : start;
         day < next && day + "T00:00" < row.ends;
         day = shift(day, 1)) {
      days.get(day)?.set(row.id, row);
    }
  }
  return { days, spaces };
}
