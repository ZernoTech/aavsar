import { Operating } from "./operating";
import { useState, useEffect } from "react";

type EventRow = {
  id: string;
  event_name: string;
  customer: string;
  event_date: string;
  currency: string;
  sales: number;
  direct_cost: number | null;
  cost_revision: number;
  itemised: boolean;
};
type Line = {
  category: string;
  date: string;
  payee: string;
  description: string;
  amount: string;
};
type Saved = Line & {
  revision: number;
  previous_total: number | null;
  recorded_at: string;
  recorded_by: string;
};
const categories = [
  "Labour",
  "Utilities",
  "Decoration",
  "Cleaning",
  "Transport",
  "Supplies",
  "EquipmentRental",
  "Catering",
  "Other",
];
const label = (s: string) => (s === "EquipmentRental" ? "Equipment rental" : s);
const cents = (n: string | number) => Math.round(Number(n) * 100);
const blank = (date: string): Line => ({
  date,
  category: "Labour",
  description: "",
  payee: "",
  amount: "",
});
async function read<T>(path: string): Promise<T> {
  const r = await fetch("/api/bookings/" + path, { cache: "no-store" });
  if (!r.ok) throw Error();
  return r.json();
}
export function Expenses({ reports }: { reports: () => void }) {
  const [tab, show] = useState("Event expenses");
  const [events, set] = useState<EventRow[]>();
  const [selected, select] = useState("");
  const [query, search] = useState("");
  const [message, say] = useState("");
  useEffect(() => {
    read<EventRow[]>("expenses")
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
function Breakdown({
  event,
  back,
  update,
}: {
  event: EventRow;
  back: () => void;
  update: (e: EventRow) => void;
}) {
  const [lines, set] = useState<Line[]>([]);
  const [history, keep] = useState<Saved[]>([]);
  const [message, say] = useState("");
  const [busy, wait] = useState(false);
  const [dirty, mark] = useState(false);
  const path = event.id + "/expenses";
  function load(revision: number) {
    return read<Saved[]>(path).then((rows) => {
      if (rows.length && rows[0].revision !== revision) throw Error();
      keep(rows);
      set(
        rows.length
          ? rows
              .filter((r) => r.revision === revision)
              .map(({ category, date, payee, description, amount }) => ({
                category,
                date,
                payee,
                description,
                amount: String(amount),
              }))
          : [blank(event.event_date)],
      );
    });
  }
  useEffect(() => {
    load(event.cost_revision).catch(() =>
      say("Could not load current costs. Refresh before editing."),
    );
  }, []);
  const total = lines.reduce((sum, x) => sum + cents(x.amount), 0);
  const money = (value: number) =>
    event.currency +
    " " +
    (value / 100).toLocaleString("en-IN", {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    });
  const original =
    event.direct_cost === null ? "Unknown" : money(cents(event.direct_cost));
  function change(next: Line[]) {
    set(next);
    mark(true);
    say("");
  }
  async function save() {
    if (
      !Number.isSafeInteger(total) ||
      total <= 0 ||
      lines.some(
        (l) =>
          !/^[0-9]{1,14}([.][0-9]{1,2})?$/.test(l.amount) ||
          cents(l.amount) <= 0,
      )
    )
      return say("Use positive amounts with up to two decimal places.");
    if (
      !window.confirm(
        "Save the complete breakdown for " +
          event.customer +
          "? This replaces the previous direct cost of " +
          original +
          " with " +
          money(total) +
          ". Previous revisions stay in history.",
      )
    )
      return;
    wait(true);
    say("");
    try {
      const { token } = await (await fetch("/api/auth/csrf")).json();
      const r = await fetch("/api/bookings/" + path, {
        method: "PUT",
        headers: { "Content-Type": "application/json", "X-CSRF-TOKEN": token },
        body: JSON.stringify({ revision: event.cost_revision, lines }),
      });
      if (r.status === 409)
        return say(
          "Costs changed in another session. Refresh before entering any changes again.",
        );
      if (!r.ok) throw Error();
      const revision = event.cost_revision + 1;
      update({
        ...event,
        cost_revision: revision,
        direct_cost: total / 100,
        itemised: true,
      });
      mark(false);
      await load(revision);
      say("Expenses saved. Reports now use the itemised total.");
    } catch {
      say(
        "Could not verify this revision. Refresh and check the saved costs before retrying.",
      );
    } finally {
      wait(false);
    }
  }
  return (
    <>
      <button
        disabled={busy}
        onClick={() => {
          if (!dirty || window.confirm("Discard unsaved expenses?")) back();
        }}
      >
        ← All closed events
      </button>
      <h3>
        {event.customer} · {event.event_name}
      </h3>
      <p>
        {event.event_date} · #{event.id.slice(0, 8)} · Sales{" "}
        {money(cents(event.sales))}
      </p>
      {lines.length > 0 && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void save();
          }}
        >
          <div className="bookingGuide">
            <strong>Saved direct cost · {original}</strong>
            <p>
              Include every direct expense. Saving replaces the entire total.
              Leave general overhead out. No payment will be issued.
            </p>
          </div>
          <fieldset disabled={busy} className="expenseFields">
            {lines.map((line, i) => {
              const patch = (v: Partial<Line>) =>
                change(lines.map((l, j) => (i === j ? { ...l, ...v } : l)));
              return (
                <article className="card record" key={i}>
                  <div className="row">
                    <strong>Expense {i + 1}</strong>
                    <button
                      type="button"
                      disabled={lines.length === 1}
                      onClick={() => change(lines.filter((_, j) => i !== j))}
                    >
                      Remove
                    </button>
                  </div>
                  <div className="expenseGrid">
                    <label>
                      Category
                      <select
                        aria-label={"Category for expense " + (i + 1)}
                        value={line.category}
                        onChange={(e) => patch({ category: e.target.value })}
                      >
                        {categories.map((c) => (
                          <option key={c} value={c}>
                            {label(c)}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label>
                      Expense date
                      <input
                        type="date"
                        required
                        value={line.date}
                        onChange={(e) => patch({ date: e.target.value })}
                      />
                    </label>
                    <label>
                      Amount ({event.currency})
                      <input
                        type="number"
                        required
                        min="0.01"
                        step="0.01"
                        value={line.amount}
                        onChange={(e) => patch({ amount: e.target.value })}
                      />
                    </label>
                    <label>
                      Payee (optional)
                      <input
                        maxLength={100}
                        value={line.payee}
                        onChange={(e) => patch({ payee: e.target.value })}
                      />
                    </label>
                    <label>
                      Description (optional)
                      <input
                        maxLength={200}
                        value={line.description}
                        onChange={(e) => patch({ description: e.target.value })}
                      />
                    </label>
                  </div>
                </article>
              );
            })}
            <button
              type="button"
              disabled={lines.length >= 100}
              onClick={() => change([...lines, blank(event.event_date)])}
            >
              + Add expense
            </button>
            <div className="card record">
              <h3>{dirty ? "Preview" : "Breakdown"}</h3>
              {Array.from(new Set(lines.map((l) => l.category))).map((c) => (
                <p key={c}>
                  {label(c)} ·{" "}
                  {money(
                    lines
                      .filter((l) => l.category === c)
                      .reduce((s, l) => s + cents(l.amount), 0),
                  )}
                </p>
              ))}
              <strong>Total direct expenses · {money(total)}</strong>
              <p>
                Contribution before overhead ·{" "}
                {lines.every((l) => cents(l.amount) > 0)
                  ? money(cents(event.sales) - total)
                  : "Pending"}
              </p>
              <button className="primary" disabled={!dirty}>
                Save expenses
              </button>
            </div>
          </fieldset>
        </form>
      )}
      <p role="status">{message}</p>
      {history.length > 0 && (
        <details>
          <summary>Expense history</summary>
          {Array.from(new Set(history.map((r) => r.revision))).map((n) => {
            const rows = history.filter((r) => r.revision === n),
              first = rows[0];
            return (
              <article key={n} className="card record">
                <strong>
                  Revision {n} ·{" "}
                  {money(rows.reduce((s, l) => s + cents(l.amount), 0))}
                </strong>
                <p>
                  {new Date(first.recorded_at).toLocaleString("en-IN", {
                    timeZone: "Asia/Kolkata",
                  })}{" "}
                  IST · Owner #{first.recorded_by.slice(0, 6)} · Previous total{" "}
                  {first.previous_total === null
                    ? "Unknown"
                    : money(cents(first.previous_total))}
                </p>
                {rows.map((r, i) => (
                  <p key={i}>
                    {r.date} · {label(r.category)} · {money(cents(r.amount))}{" "}
                    {r.payee} {r.description}
                  </p>
                ))}
              </article>
            );
          })}
        </details>
      )}
    </>
  );
}
