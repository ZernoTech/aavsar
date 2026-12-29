import type { ProfitData } from "../expenses/Profit";

type Trend = {
  currency: string;
  month: string;
  collected: number;
  previous: number;
  sales: number;
  previous_sales: number;
};
type Conversion = { source: string; enquiries: number; converted: number };
export type Cost = {
  id: string;
  event_name: string;
  event_date: string;
  currency: string;
  spaces: string;
  packages: string | null;
  sales: number;
  direct_cost: number | null;
  cost_revision: number;
  itemised?: boolean;
  contribution: number | null;
};
export type AnalyticsData = {
  trend: Trend[];
  conversion: Conversion[];
  costs: Cost[];
};

export type Report = AnalyticsData & {
  operating?: ProfitData;
  days: number;
  events: {
    id: string;
    event_name: string;
    spaces: string;
    starts: string;
    ends: string;
    stage: string;
    guests: number;
    currency: string | null;
    agreed: number | null;
    balance: number | null;
  }[];
  totals: {
    currency: string;
    agreed: number;
    balance: number;
    collected: number;
  }[];
  collections: {
    currency: string;
    method: string;
    amount: number;
    receipts: number;
  }[];
  spaces: { venue: string; name: string; active: boolean; hours: number }[];
  inventory: {
    name: string;
    unit: string;
    allocated: number;
    out: number;
    returned: number;
    damaged: number;
    missing: number;
    consumed: number;
  }[];
  team: {
    person: string;
    code: string | null;
    assigned: number;
    completed: number;
    overdue: number;
  }[];
};

export type Range = { from: string; to: string };

export function money(n: number, c: string) {
  return (
    c +
    " " +
    n.toLocaleString("en-IN", {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    })
  );
}

export const amount = (n: number) =>
  n.toLocaleString("en-IN", { maximumFractionDigits: 2 });

export function conversion(rows: Conversion[]) {
  const n = rows.reduce((a, b) => a + b.enquiries, 0),
    booked = rows.reduce((a, b) => a + b.converted, 0);
  return n
    ? booked +
        " of " +
        n +
        " converted (" +
        ((booked * 100) / n).toFixed(1) +
        "%)"
    : "No new enquiries";
}

export function delta(n: number, prior: number) {
  if (!prior) return "No prior-year base";
  const change = ((n - prior) * 100) / prior;
  return (change > 0 ? "+" : "") + change.toFixed(1) + "% year over year";
}

export function rankings(costs: Cost[], key: "spaces" | "packages") {
  const groups = new Map<string, number>();
  for (const row of costs) {
    const label = row[key];
    if (!label || row.contribution === null) continue;
    groups.set(
      label,
      (groups.get(label) ?? 0) + Math.round(row.contribution * 100),
    );
  }
  return [...groups].sort((a, b) => b[1] - a[1]);
}
