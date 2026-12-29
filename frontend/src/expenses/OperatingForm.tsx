import { useState, type FormEvent } from "react";
import { today } from "../dates";

type Props = {
  busy: boolean;
  record: (body: object) => Promise<boolean>;
  choose: (month: string) => void;
  say: (message: string) => void;
};

export function OperatingForm({ busy, record, choose, say }: Props) {
  const [frequency, repeat] = useState("Once");
  // Keep the same id on retry if the previous result is uncertain.
  const [request, next] = useState(() => crypto.randomUUID());

  async function add(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const fields = Object.fromEntries(new FormData(form)) as Record<
      string,
      string
    >;
    if (fields.last && fields.last < fields.first)
      return say("End date must be on or after the first expense.");
    if (
      !window.confirm(
        "Record " +
          fields.currency +
          " " +
          fields.amount +
          " for " +
          fields.description +
          " · " +
          frequency +
          " from " +
          fields.first +
          (fields.last
            ? " through " + fields.last
            : frequency === "Once"
              ? ""
              : " until stopped") +
          "? This affects profit and loss. No money will be sent.",
      )
    )
      return;
    if (
      await record({
        ...fields,
        id: request,
        last: fields.last || null,
        frequency,
      })
    ) {
      next(crypto.randomUUID());
      form.reset();
      repeat("Once");
      choose(fields.first.slice(0, 7));
      say("Expense saved. Review the period and operating result below.");
    }
  }

  return (
    <details className="card record" open>
      <summary>Add operating expense</summary>
      <form onSubmit={add}>
        <fieldset className="expenseFields" disabled={busy}>
          <div className="expenseGrid">
            <label>
              Category
              <select name="category">
                {[
                  "Rent",
                  "Salaries",
                  "Utilities",
                  "Maintenance",
                  "Insurance",
                  "Marketing",
                  "Administration",
                  "Other",
                ].map((c) => (
                  <option key={c}>{c}</option>
                ))}
              </select>
            </label>
            <label>
              Description
              <input
                required
                name="description"
                maxLength={160}
                placeholder="Venue rent"
              />
            </label>
            <label>
              Payee (optional)
              <input name="payee" maxLength={100} />
            </label>
            <label>
              Currency
              <select name="currency">
                {["INR", "PKR", "USD", "AED", "GBP", "EUR"].map((c) => (
                  <option key={c}>{c}</option>
                ))}
              </select>
            </label>
            <label>
              Amount per occurrence
              <input
                name="amount"
                type="number"
                min="0.01"
                max="99999999999999.99"
                step="0.01"
                required
              />
            </label>
            <label>
              Repeat
              <select
                value={frequency}
                onChange={(e) => repeat(e.target.value)}
              >
                {["Once", "Monthly", "Yearly"].map((s) => (
                  <option key={s}>{s}</option>
                ))}
              </select>
            </label>
            <label>
              First expense date
              <input
                type="date"
                required
                name="first"
                min="1000-01-01"
                max="9999-12-31"
                defaultValue={today()}
              />
            </label>
            {frequency !== "Once" && (
              <label>
                End date (inclusive, optional)
                <input type="date" name="last" max="9999-12-31" />
              </label>
            )}
          </div>
          {frequency !== "Once" && (
            <p>
              Leave the end date blank to repeat until stopped. Shorter months
              use the last available day. The original day resumes when
              possible.
            </p>
          )}
          <button className="primary">Save operating expense</button>
        </fieldset>
      </form>
    </details>
  );
}
