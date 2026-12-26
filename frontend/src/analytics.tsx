import { useEffect, useState, type FormEvent } from "react";
type Trend = {
  currency: string;
  month: string;
  collected: number;
  previous: number;
  sales: number;
  previous_sales: number;
};
type Conversion = { source: string; enquiries: number; converted: number };
type Cost = {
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
const amount = (n: number) =>
  n.toLocaleString("en-IN", { maximumFractionDigits: 2 });
function conversion(rows: Conversion[]) {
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
function delta(n: number, prior: number) {
  if (!prior) return "No prior-year base";
  const change = ((n - prior) * 100) / prior;
  return (change > 0 ? "+" : "") + change.toFixed(1) + "% year over year";
}
export function BusinessSummary({ open }: { open: () => void }) {
  const [data, set] = useState<AnalyticsData & { bookings: number }>();
  const [failed, error] = useState(false);
  useEffect(() => {
    const to = new Intl.DateTimeFormat("sv-SE", {
      timeZone: "Asia/Kolkata",
    }).format(new Date());
    const controller = new AbortController();
    fetch(
      "/api/bookings/reports?from=" +
        to.slice(0, 7) +
        "-01&to=" +
        to +
        "&summary=true",
      { cache: "no-store", signal: controller.signal },
    )
      .then(async (r) => {
        if (!r.ok) throw Error();
        const body = await r.json();
        if (!body.trend || !body.conversion) throw Error();
        set(body);
      })
      .catch(() => {
        if (!controller.signal.aborted) error(true);
      });
    return () => controller.abort();
  }, []);
  return (
    <section className="card businessSnapshot">
      <div className="row">
        <h2>Month to date</h2>
        <button onClick={open}>Open reports</button>
      </div>
      {data ? (
        <>
          <p>
            {data.bookings} bookings · {conversion(data.conversion)}
          </p>
          {!data.trend.length && (
            <p>No collections or closed sales this month.</p>
          )}
          {data.trend.map((t) => (
            <p key={t.currency}>
              <strong>
                {t.currency} {amount(t.collected)} collected
              </strong>{" "}
              · {delta(t.collected, t.previous)} · {amount(t.sales)} closed
              sales
            </p>
          ))}
        </>
      ) : (
        <p>
          {failed
            ? "Summary unavailable. Open reports to retry."
            : "Loading summary…"}
        </p>
      )}
    </section>
  );
}
function rankings(costs: Cost[], key: "spaces" | "packages") {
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
export function Analytics({
  data,
  reload,
}: {
  data: AnalyticsData;
  reload: () => void;
}) {
  const [sales, mode] = useState(false);
  const [busy, wait] = useState(false);
  const [message, say] = useState("");
  const { trend = [], costs = [], conversion: leads = [] } = data;
  async function save(e: FormEvent<HTMLFormElement>, row: Cost) {
    e.preventDefault();
    const value = new FormData(e.currentTarget).get("cost");
    if (
      !window.confirm(
        "Save " +
          row.currency +
          " " +
          value +
          " as total direct cost for " +
          row.event_name +
          "?",
      )
    )
      return;
    wait(true);
    try {
      const { token } = await (await fetch("/api/auth/csrf")).json();
      const res = await fetch("/api/bookings/" + row.id + "/cost", {
        method: "PUT",
        headers: { "Content-Type": "application/json", "X-CSRF-TOKEN": token },
        body: JSON.stringify({
          amount: Number(value),
          revision: row.cost_revision,
        }),
      });
      if (!res.ok) throw Error();
      reload();
    } catch {
      say("Could not verify the cost. Run the report again before retrying.");
    } finally {
      wait(false);
    }
  }
  return (
    <>
      <h2>Monthly trends</h2>
      <p>
        Collections follow payment dates. Closed sales use the agreed value of
        closed bookings by start date. Each month compares the selected dates
        with the same dates one year earlier.
      </p>
      <div className="tools">
        <button
          aria-pressed={!sales}
          className={!sales ? "primary" : ""}
          onClick={() => mode(false)}
        >
          Collections
        </button>
        <button
          aria-pressed={sales}
          className={sales ? "primary" : ""}
          onClick={() => mode(true)}
        >
          Closed sales
        </button>
      </div>
      {!trend.length && (
        <p>No recorded sales or collections in either period.</p>
      )}
      {[...new Set(trend.map((t) => t.currency))].map((currency) => {
        const rows = trend
          .filter((t) => t.currency === currency)
          .map((t) => ({
            month: t.month,
            current: sales ? t.sales : t.collected,
            prior: sales ? t.previous_sales : t.previous,
          }));
        const peak = Math.max(1, ...rows.flatMap((r) => [r.current, r.prior]));
        const current = rows.reduce((n, r) => n + r.current, 0),
          prior = rows.reduce((n, r) => n + r.prior, 0);
        return (
          <article key={currency} className="card">
            <small>
              {sales ? "Closed sales" : "Collections"} · {currency}
            </small>
            <h3>
              {amount(current)} · {delta(current, prior)}
            </h3>
            <p>Prior year {amount(prior)}</p>
            {rows.map((r) => (
              <div key={r.month} className="trendMonth">
                <strong>{r.month}</strong>
                <div>
                  {[r.current, r.prior].map((n, i) => (
                    <div key={i} className="trendBar">
                      <span>{i ? "Prior" : "Selected"}</span>
                      <progress
                        aria-label={r.month + (i ? " prior" : " selected")}
                        value={n}
                        max={peak}
                      />
                      <span>{amount(n)}</span>
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </article>
        );
      })}
      <h2>Enquiry conversion</h2>
      <p>
        Enquiries received in this period that now have a non-cancelled booking,
        regardless of the event date.
      </p>
      <strong>{conversion(leads)}</strong>
      {leads.map((l) => (
        <div className="reportLine" key={l.source}>
          <span>{l.source}</span>
          <span>{conversion([l])}</span>
        </div>
      ))}
      <h2>Event contribution</h2>
      <p>
        Enter total direct costs for closed events starting in this period.
        Contribution is agreed value less direct cost, before overhead. Missing
        costs are excluded from rankings. Combined spaces or packages share a
        single result.
      </p>
      {!costs.length && (
        <p>No closed events with an agreed quote started in this period.</p>
      )}
      <div role="status">{message}</div>
      {[...new Set(costs.map((t) => t.currency))].map((currency) => {
        const rows = costs.filter((c) => c.currency === currency);
        return (
          <article key={currency} className="card">
            <h3>
              {currency} · {rows.filter((r) => r.direct_cost !== null).length}{" "}
              of {rows.length} events costed
            </h3>
            {(["spaces", "packages"] as const).map((key) => {
              const ranked = rankings(rows, key);
              return (
                <section key={key}>
                  <strong>
                    {key === "spaces"
                      ? "Space contribution"
                      : "Package contribution"}
                  </strong>
                  {!ranked.length && <p>No costed {key} to rank.</p>}
                  {ranked.map(([name, cents]) => (
                    <div className="reportLine" key={name}>
                      <span>{name}</span>
                      <strong>{amount(cents / 100)}</strong>
                    </div>
                  ))}
                </section>
              );
            })}
            {rows.map((row) => (
              <div className="costRow" key={row.id}>
                <strong>
                  {row.event_name} · {row.event_date} · #{row.id.slice(0, 8)}
                </strong>
                <p>
                  {row.spaces} · Sales {amount(row.sales)} · Cost{" "}
                  {row.direct_cost === null
                    ? "unknown"
                    : amount(row.direct_cost)}{" "}
                  · Contribution{" "}
                  {row.contribution === null
                    ? "pending"
                    : amount(row.contribution)}
                </p>
                {row.itemised ? (
                  <p>Itemised cost · Edit under Expenses</p>
                ) : (
                  <form className="tools" onSubmit={(e) => save(e, row)}>
                    <label>
                      Direct cost ({currency})
                      <input
                        required
                        type="number"
                        name="cost"
                        min="0"
                        max="99999999999999.99"
                        step="0.01"
                        defaultValue={row.direct_cost ?? ""}
                      />
                    </label>
                    <button disabled={busy}>Save cost</button>
                  </form>
                )}
              </div>
            ))}
          </article>
        );
      })}
    </>
  );
}
