import type { Plan } from "../owner";

export function planLabel(p: Plan) {
  return (
    p.name +
    " · " +
    p.inr.toLocaleString("en-IN", { style: "currency", currency: "INR" }) +
    (p.months === 12 ? " per year" : " per month")
  );
}

// The server stores an exclusive end instant. Show the last covered date in India.
export function paidThrough(iso: string) {
  return new Date(Date.parse(iso) - 1).toLocaleDateString("en-IN", {
    timeZone: "Asia/Kolkata",
    dateStyle: "medium",
  });
}
