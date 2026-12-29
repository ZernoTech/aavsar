import { useEffect, useState } from "react";
import { today } from "../dates";
import { readJson } from "../api";
import { amount, conversion, delta, type AnalyticsData } from "../reports/model";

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
