import { useState } from "react";
import { money, type Report } from "./model";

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

export function Collections({ result }: { result: Report }) {
  return (
    <>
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
    </>
  );
}

export function Operations({ result, pending, view }: {
  result: Report;
  pending: Report["events"];
  view: (id: string) => void;
}) {
  const [due, onlyDue] = useState(false);
  return (
    <>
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
  );
}
