import { useState, type FormEvent } from "react";
import { writeJson } from "../api";
import { amount, rankings, type Cost } from "./model";

export function EventContribution({ costs, reload }: {
  costs: Cost[];
  reload: () => void;
}) {
  const [busy, wait] = useState(false);
  const [message, say] = useState("");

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
      const res = await writeJson("/api/bookings/" + row.id + "/cost", "PUT", {
        amount: Number(value),
        revision: row.cost_revision,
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
