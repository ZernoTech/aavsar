import { useEffect, useState } from "react";
import { today } from "./dates";
import { readJson } from "./api";
import { amount, conversion, delta, type AnalyticsData } from "./reports/model";
import { EventContribution } from "./reports/EventContribution";

type Snapshot = Pick<AnalyticsData, "trend" | "conversion"> & { bookings: number };

export function BusinessSummary({ open }: { open: () => void }) {
  const [data, set] = useState<Snapshot>();
  const [failed, error] = useState(false);
  useEffect(() => {
    const to = today();
    const controller = new AbortController();
    const params = new URLSearchParams({ from: to.slice(0, 7) + "-01", to, summary: "true" });
    readJson<Snapshot>("/api/bookings/reports?" + params, controller.signal)
      .then((body) => {
        if (!body.trend || !body.conversion) throw Error();
        if (!controller.signal.aborted) set(body);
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

export function Analytics({
  data,
  reload,
}: {
  data: AnalyticsData;
  reload: () => void;
}) {
  const [sales, mode] = useState(false);
  const { trend = [], costs = [], conversion: leads = [] } = data;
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
      <EventContribution costs={costs} reload={reload} />
    </>
  );
}
