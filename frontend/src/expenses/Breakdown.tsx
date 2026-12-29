import { useState, useEffect } from "react";
import { readJson, writeJson } from "../api";
import { blank, cents, label, lineTotal, type EventRow, type Line, type Saved } from "./model";
import { ExpenseLines } from "./ExpenseLines";
import { ExpenseHistory } from "./ExpenseHistory";

export function Breakdown({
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
  const path = "/api/bookings/" + event.id + "/expenses";
  function load(revision: number) {
    return readJson<Saved[]>(path).then((rows) => {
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
  const total = lineTotal(lines);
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
      const r = await writeJson(path, "PUT", {
        revision: event.cost_revision,
        lines,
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
            <ExpenseLines event={event} lines={lines} change={change} />
            <div className="card record">
              <h3>{dirty ? "Preview" : "Breakdown"}</h3>
              {Array.from(new Set(lines.map((l) => l.category))).map((c) => (
                <p key={c}>
                  {label(c)} ·{" "}
                  {money(lineTotal(lines.filter((l) => l.category === c)))}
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
      <ExpenseHistory history={history} money={money} />
    </>
  );
}
