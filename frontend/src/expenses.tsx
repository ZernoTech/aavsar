import { Operating } from "./operating";
import { useState, useEffect } from "react";
import { readJson } from "./api";
import { Breakdown } from "./expenses/Breakdown";
import type { EventRow } from "./expenses/model";

export function Expenses({ reports }: { reports: () => void }) {
  const [tab, show] = useState("Event expenses");
  const [events, set] = useState<EventRow[]>();
  const [selected, select] = useState("");
  const [query, search] = useState("");
  const [message, say] = useState("");
  useEffect(() => {
    readJson<EventRow[]>("/api/bookings/expenses")
      .then(set)
      .catch(() => say("Could not load closed events. Refresh to retry."));
  }, []);
  const event = events?.find((e) => e.id === selected);
  const visible = events?.filter((e) =>
    [e.customer, e.event_name, e.event_date, e.id]
      .join(" ")
      .toLowerCase()
      .includes(query.trim().toLowerCase()),
  );
  return (
    <section className="contacts bookings expenses">
      <div className="row">
        <h2>Expenses</h2>
        <button onClick={reports}>Open reports</button>
      </div>
      {message && <p role="status">{message}</p>}
      {!event && (
        <div className="tabs">
          {["Event expenses", "Operating expenses"].map((name) => (
            <button
              key={name}
              aria-pressed={tab === name}
              onClick={() => show(name)}
            >
              {name}
            </button>
          ))}
        </div>
      )}
      {tab === "Operating expenses" ? (
        <Operating />
      ) : event ? (
        <Breakdown
          key={event.id}
          event={event}
          back={() => select("")}
          update={(updated) =>
            set((list) => list?.map((e) => (e.id === updated.id ? updated : e)))
          }
        />
      ) : (
        <>
          <p>
            Choose a closed event to record direct costs in its quotation
            currency.
          </p>
          <label>
            Find an event
            <input
              type="search"
              placeholder="Customer, event, date or booking ID"
              value={query}
              onChange={(e) => search(e.target.value)}
            />
          </label>
          {!visible && !message && <p>Loading events…</p>}
          {visible?.length === 0 && (
            <p>
              {events?.length
                ? "No matching events."
                : "No closed events with agreed quotations yet."}
            </p>
          )}
          {visible?.map((e) => (
            <article key={e.id} className="card record">
              <div className="row">
                <h3>
                  {e.customer} · {e.event_name}
                </h3>
                <strong>
                  {e.itemised
                    ? "Itemised"
                    : e.direct_cost === null
                      ? "Cost pending"
                      : "Combined cost"}
                </strong>
              </div>
              <p>
                {e.event_date} · #{e.id.slice(0, 8)} · {e.currency}
              </p>
              <p>
                Sales {e.sales.toLocaleString("en-IN")} · Direct cost{" "}
                {e.direct_cost?.toLocaleString("en-IN") ?? "Unknown"}
              </p>
              <button className="primary" onClick={() => select(e.id)}>
                {e.itemised ? "Review expenses" : "Itemise expenses"}
              </button>
            </article>
          ))}
        </>
      )}
    </section>
  );
}
