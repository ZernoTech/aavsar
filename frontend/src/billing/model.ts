export type EventInfo = {
  business: string;
  customer: string;
  phone: string;
  email: string;
  event_name: string;
  start_date: string;
  end_date: string;
  guests: number;
  status: string;
};
export type Line = {
  product: string | null;
  description: string;
  rate: number;
  quantity: number;
};
export type Product = Line & {
  product: string;
  slot: string;
  currency: string;
  preferred: boolean;
};
export type Quote = {
  id: string;
  revision: number;
  issued_at: string;
  accepted_at: string | null;
  standard_total: number;
  offered_total: number;
  terms: string;
  internal_note: string;
  currency: string;
  snapshot: { event: EventInfo; items: Line[] };
};
export type QuotationData = { event: EventInfo; catalogue: Product[]; history: Quote[] };

export const day = (value: string) =>
  new Date(value).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "Asia/Kolkata",
  });
export const cents = (rate: number) => Math.round(rate * 100);
export const amount = (line: Line) => cents(line.rate) * line.quantity;

export function moneyFormatter(currency: string) {
  return new Intl.NumberFormat("en-IN", { style: "currency", currency, currencyDisplay: "code" });
}

// Quote line arithmetic is in minor units. Payment ledger values are in major units.
export function quoteMoney(currency: string) {
  const formatter = moneyFormatter(currency);
  return (minorUnits: number) => formatter.format(minorUnits / 100);
}
