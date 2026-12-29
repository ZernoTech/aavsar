import { cents, groupByRevision, label, lineTotal, type Saved } from "./model";

type Props = { history: Saved[]; money: (value: number) => string };

export function ExpenseHistory({ history, money }: Props) {
  if (!history.length) return null;
  return (
    <details>
      <summary>Expense history</summary>
      {Array.from(groupByRevision(history), ([n, rows]) => {
        const first = rows[0];
        return (
          <article key={n} className="card record">
            <strong>
              Revision {n} ·{" "}
              {money(lineTotal(rows))}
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
  );
}
