import { blank, categories, label, type EventRow, type Line } from "./model";

type Props = {
  event: EventRow;
  lines: Line[];
  change: (next: Line[]) => void;
};

export function ExpenseLines({ event, lines, change }: Props) {
  return (
    <>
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
    </>
  );
}
