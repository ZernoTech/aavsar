import { useState } from "react";
import { Profit } from "./expenses/Profit";
import { Analytics } from "./analytics";
import { Collections, Operations } from "./reports/ReportSections";
import { period, useReport } from "./reports/useReport";
import { downloadReport } from "./reportExport";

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
  const { result, error } = useReport(range);
  function run(r: typeof range) {
    start(r.from);
    end(r.to);
    setRange(r);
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
          <Collections result={result} />
          <Operations result={result} pending={pending} view={view} />
        </>
      )}
    </section>
  );
}
