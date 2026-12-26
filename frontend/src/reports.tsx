import { useEffect, useState } from "react";

import { Profit, type ProfitData } from "./operating";
import { Analytics, type AnalyticsData } from "./analytics";
import { downloadReport } from "./reportExport";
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
function money(n: number, c: string) {
  return (
    c +
    " " +
    n.toLocaleString("en-IN", {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    })
  );
}
function period(offset = 0) {
  const today = new Intl.DateTimeFormat("sv-SE", {
    timeZone: "Asia/Kolkata",
  }).format(new Date());
  const [year, month] = today.split("-").map(Number);
  const iso = (m: number, d: number) =>
    new Date(Date.UTC(year, m, d)).toISOString().slice(0, 10);
  return { from: iso(month - 1 + offset, 1), to: iso(month + offset, 0) };
}
function meter(n: number, d: number) {
  const percent = d ? (100 * n) / d : 0;
  return (
    <span className="measure">
      <progress
        value={Math.min(100, percent)}
        max="100"
        aria-label="Percentage"
      />{" "}
      {percent.toFixed(1)}%
    </span>
  );
}
export function Reports({
  business,
  view,
}: {
  business: string;
  view: (id: string) => void;
}) {
  const [range, setRange] = useState(() => period());
  const [from, start] = useState(range.from);
  const [to, end] = useState(range.to);
  const [result, set] = useState<Report>();
  const [error, fail] = useState("");
  const [due, onlyDue] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    set(undefined);
    fail("");
    fetch("/api/bookings/reports?" + new URLSearchParams(range), {
      cache: "no-store",
      signal: controller.signal,
    })
      .then(async (res) => {
        if (!res.ok) throw Error();
        const r = await res.json();
        if (!controller.signal.aborted) set(r);
      })
      .catch(() => {
        if (!controller.signal.aborted)
          fail("Unable to load reports. Check your sign-in and try again.");
      });
    return () => controller.abort();
  }, [range]);
  function run(r: typeof range) {
    start(r.from);
    end(r.to);
    setRange(r);
    onlyDue(false);
  }
  const valid =
    from &&
    to &&
    from <= to &&
    Date.parse(to) - Date.parse(from) <= 365 * 86400000;
  const live = result?.events.filter((b) => b.stage !== "Cancelled") ?? [];
  const pending = live.filter((b) => (b.balance ?? 0) > 0);
  return (
    <section className="contacts reports">
      <div className="row">
        <h2>Reports & analytics</h2>
        <div className="tools">
          <button
            disabled={!result}
            onClick={() =>
              result && downloadReport(result, business, range, "xlsx")
            }
          >
            Excel
          </button>
          <button
            disabled={!result}
            onClick={() =>
              result && downloadReport(result, business, range, "csv")
            }
          >
            CSV
          </button>
        </div>
        <button disabled={!result} onClick={() => window.print()}>
          Print / Save PDF
        </button>
      </div>
      <form
        className="tools"
        onSubmit={(e) => {
          e.preventDefault();
          if (valid) run({ from, to });
        }}
      >
        <label>
          Start date
          <input
            type="date"
            required
            value={from}
            onChange={(e) => start(e.target.value)}
          />
        </label>
        <label>
          End date
          <input
            type="date"
            required
            value={to}
            onChange={(e) => end(e.target.value)}
          />
        </label>
        <button className="primary" disabled={!valid}>
          Run report
        </button>
        <button type="button" onClick={() => run(period())}>
          This month
        </button>
        <button type="button" onClick={() => run(period(-1))}>
          Last month
        </button>
      </form>
      {!valid && <p role="alert">Choose a valid period of up to 366 days.</p>}
      {error ? (
        <p role="alert">{error}</p>
      ) : !result ? (
        <p role="status">Loading reports…</p>
      ) : (
        <>
          <h3>
            {business} · {range.from} to {range.to} · IST
          </h3>
          <p>
            Events include any booking overlapping these dates. Each booking
            counts once, even across multiple spaces. Status and balances are
            current.
          </p>
          <div className="reportStats">
            {[
              ["Bookings", live.length],
              ["Closed", live.filter((b) => b.stage === "Closed").length],
              ["Cancelled", result.events.length - live.length],
              ["Awaiting payment", pending.length],
            ].map(([label, value]) => (
              <div key={label}>
                <small>{label}</small>
                <strong>{value}</strong>
              </div>
            ))}
          </div>
          <Analytics data={result} reload={() => setRange({ ...range })} />
          {result.operating && <Profit data={result.operating} />}
          <h2>Collections & balances</h2>
          <p>
            Collections use the receipt payment date, including advances and
            payments on cancelled events. Agreed amounts and balances cover
            non-cancelled events in this period with agreed quotes.
          </p>
          {!result.totals.length && (
            <p>No agreed event amounts or payments for these dates.</p>
          )}
          {result.totals.map((t) => (
            <article className="card" key={t.currency}>
              <div className="reportStats">
                <div>
                  <small>Collected in period</small>
                  <strong>{money(t.collected, t.currency)}</strong>
                </div>
                <div>
                  <small>Agreed event value</small>
                  <strong>{money(t.agreed, t.currency)}</strong>
                </div>
                <div>
                  <small>Still due</small>
                  <strong>{money(t.balance, t.currency)}</strong>
                </div>
              </div>
              {result.collections
                .filter((c) => c.currency === t.currency)
                .map((c) => (
                  <div key={c.method} className="reportLine">
                    <span>
                      {c.method} · {c.receipts} receipts
                    </span>
                    {meter(c.amount, t.collected)}
                    <strong>{money(c.amount, t.currency)}</strong>
                  </div>
                ))}
            </article>
          ))}
          <h2>Space occupancy</h2>
          <p>
            Booked hours within this period as a share of {result.days * 24}{" "}
            calendar hours per space. Closed hours and holidays remain in the
            denominator.
          </p>
          {!result.spaces.length && <p>No spaces yet.</p>}
          {result.spaces.map((s, i) => (
            <div className="reportLine" key={i}>
              <span>
                {s.venue} / {s.name}
                {!s.active && " (inactive)"}
              </span>
              {meter(s.hours, result.days * 24)}
              <strong>{s.hours} h</strong>
            </div>
          ))}
          <div className="row">
            <h2>{due ? "Outstanding bookings" : "Event register"}</h2>
            <button onClick={() => onlyDue(!due)}>
              {due ? "All events" : "Outstanding only"}
            </button>
          </div>
          {!(due ? pending : result.events).length && (
            <p>
              {due
                ? "No outstanding balances."
                : "No events overlap these dates."}
            </p>
          )}
          {(due ? pending : result.events).map((b) => (
            <article className="reportLine" key={b.id}>
              <div>
                <strong>
                  {b.event_name} · {b.stage}
                </strong>
                <p>
                  {b.starts} – {b.ends}
                </p>
                <span>
                  {b.spaces} · {b.guests} guests
                </span>
              </div>
              {b.currency && b.balance !== null && (
                <strong>Due {money(b.balance, b.currency)}</strong>
              )}
              <button onClick={() => view(b.id)}>View booking</button>
            </article>
          ))}
          <h2>Inventory by event</h2>
          <p>
            Counts cover the selected bookings. Damage and losses show the
            original returns before later repairs or recoveries.
          </p>
          {!result.inventory.length && <p>No equipment allocated.</p>}
          {result.inventory.map((i) => (
            <article className="reportLine" key={i.name}>
              <strong>
                {i.name} ({i.unit})
              </strong>
              <span>
                Allocated {i.allocated} · Still issued {i.out} · Returned{" "}
                {i.returned} · Damaged {i.damaged} · Missing {i.missing} ·
                Consumed {i.consumed}
              </span>
            </article>
          ))}
          <h2>Staff performance</h2>
          <p>
            Completion by current assignee for these events. Overdue counts use
            today’s date in India.
          </p>
          {!result.team.length && <p>No tasks assigned.</p>}
          {result.team.map((m, i) => (
            <div className="reportLine" key={i}>
              <strong>
                {m.person} {m.code ? "#" + m.code : "(name only)"}
              </strong>
              {meter(m.completed, m.assigned)}
              <span>
                {m.completed} of {m.assigned} complete · {m.overdue} overdue
              </span>
            </div>
          ))}
        </>
      )}
    </section>
  );
}
