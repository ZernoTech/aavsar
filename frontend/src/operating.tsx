import { useEffect, useState, type FormEvent } from "react";

type Statement = {
  currency: string;
  sales: number;
  direct: number;
  missing: number;
  overhead: number;
  contribution: number | null;
  profit: number | null;
};
export type ProfitData = {
  statements: Statement[];
  categories: Record<string, Record<string, number>>;
};
type Cost = {
  id: string;
  category: string;
  description: string;
  payee: string;
  amount: number;
  currency: string;
  frequency: string;
};
type Schedule = Cost & {
  first: string;
  last: string | null;
  stop: string | null;
};
type Ledger = ProfitData & {
  rows: (Cost & { date: string })[];
  register: Schedule[];
};
const amount = (n: number) =>
  n.toLocaleString("en-IN", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
const today = () =>
  new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Kolkata" }).format(
    new Date(),
  );

export function Profit({ data }: { data: ProfitData }) {
  return (
    <section className="profit">
      <h2>Profit & loss</h2>
      <p>
        Closed sales by event start date, less direct costs and operating
        expenses. Includes scheduled costs in this period. This is an operating
        result before tax and financing.
      </p>
      {!data.statements.length && (
        <p>No closed sales or operating expenses for these dates.</p>
      )}
      {data.statements.map((s) => (
        <article className="card record" key={s.currency}>
          <h3>{s.currency} · Operating result</h3>
          {s.missing > 0 && (
            <p role="alert">
              Direct costs missing for {s.missing} closed event(s). Enter costs
              under Event contribution before using the result.
            </p>
          )}
          {Object.entries({
            "Closed sales": s.sales,
            "Recorded direct costs": s.direct,
            "Event contribution before overhead": s.contribution,
            "Operating expenses": s.overhead,
          }).map(([key, value]) => (
            <div className="reportLine" key={key}>
              <span>{key}</span>
              <strong>{value === null ? "Pending" : amount(value)}</strong>
            </div>
          ))}
          {Object.entries(data.categories[s.currency] ?? {}).map(
            ([key, value]) => (
              <div className="reportLine" key={key}>
                <small>↳ {key}</small>
                <span>{amount(value)}</span>
              </div>
            ),
          )}
          <div className="reportLine result">
            <strong>
              {s.profit === null
                ? "Operating result"
                : s.profit < 0
                  ? "Operating loss"
                  : s.profit === 0
                    ? "Break-even"
                    : "Operating profit"}
            </strong>
            <strong>
              {s.profit === null
                ? "Pending"
                : s.currency + " " + amount(Math.abs(s.profit))}
            </strong>
          </div>
          {s.profit !== null && s.sales > 0 && (
            <p>Operating margin · {((s.profit * 100) / s.sales).toFixed(2)}%</p>
          )}
        </article>
      ))}
    </section>
  );
}
function period(month: string, annual: boolean) {
  const y = Number(month.slice(0, 4)),
    m = Number(month.slice(5));
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return annual
    ? { from: y + "-01-01", to: y + "-12-31" }
    : { from: month + "-01", to: month + "-" + last };
}
export function Operating() {
  const [month, choose] = useState(today().slice(0, 7));
  const [annual, yearly] = useState(false);
  const [frequency, repeat] = useState("Once");
  const [data, set] = useState<Ledger>();
  const [message, say] = useState("");
  const [error, fail] = useState("");
  const [busy, wait] = useState(false);
  const [version, refresh] = useState(0);
  const [request, next] = useState(() => crypto.randomUUID());
  const { from, to } = period(month, annual);
  useEffect(() => {
    const controller = new AbortController();
    set(undefined);
    fail("");
    fetch("/api/bookings/operating?" + new URLSearchParams({ from, to }), {
      cache: "no-store",
      signal: controller.signal,
    })
      .then(async (r) => {
        if (!r.ok) throw Error();
        const info = await r.json();
        if (!controller.signal.aborted) set(info);
      })
      .catch(() => {
        if (!controller.signal.aborted)
          fail("Could not load expenses. Refresh to retry.");
      });
    return () => controller.abort();
  }, [from, to, version]);
  async function write(url: string, method: string, body: object) {
    wait(true);
    say("");
    try {
      const { token } = await (await fetch("/api/auth/csrf")).json();
      const res = await fetch("/api/bookings/operating" + url, {
        method,
        headers: { "Content-Type": "application/json", "X-CSRF-TOKEN": token },
        body: JSON.stringify(body),
      });
      if (res.status === 409) {
        say(
          "This entry may already be saved or stopped. Check the register before retrying.",
        );
        refresh((v) => v + 1);
        return false;
      }
      if (!res.ok) {
        say("Unable to save. Check the amount, dates and sign-in.");
        return false;
      }
      refresh((v) => v + 1);
      return true;
    } catch {
      say("Could not verify the change. Check the register before retrying.");
      return false;
    } finally {
      wait(false);
    }
  }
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
      await write("", "POST", {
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
  async function stop(e: FormEvent<HTMLFormElement>, item: Schedule) {
    e.preventDefault();
    const date = String(
      new FormData(e.currentTarget).get("effective") || item.first,
    );
    if (
      !window.confirm(
        "Exclude " +
          item.description +
          " from " +
          date +
          " onward? Earlier occurrences stay in reports. This cannot be undone.",
      )
    )
      return;
    if (await write("/" + item.id + "/stop?effective=" + date, "PUT", {}))
      say("Excluded from " + date + " onward. Earlier costs are unchanged.");
  }
  return (
    <section className="operating">
      <p>
        Record business overhead here. Keep costs already assigned to an event
        out of this register.
      </p>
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
      <p role="status">{message}</p>
      <div className="tools">
        <label>
          Reporting month
          <input
            type="month"
            min="1000-01"
            max="9999-12"
            value={month}
            onChange={(e) => {
              if (e.target.validity.valid && e.target.value)
                choose(e.target.value);
            }}
          />
        </label>
        <label>
          Period
          <select
            value={annual ? "Year" : "Month"}
            onChange={(e) => yearly(e.target.value === "Year")}
          >
            <option>Month</option>
            <option>Year</option>
          </select>
        </label>
        <button disabled={busy} onClick={() => refresh((v) => v + 1)}>
          Refresh
        </button>
      </div>
      <p>
        {from} to {to} · IST
      </p>
      {error && <p role="alert">{error}</p>}
      {!data && !error && <p>Loading period…</p>}
      {data && (
        <>
          <Profit data={data} />
          <h3>Operating expenses in period · {data.rows.length}</h3>
          {data.rows.map((r) => (
            <div className="reportLine" key={r.id + r.date}>
              <div>
                <strong>{r.description}</strong>
                <p>
                  {r.date} · {r.category} · {r.frequency} {r.payee}
                </p>
              </div>
              <strong>
                {r.currency} {amount(r.amount)}
              </strong>
            </div>
          ))}
          <details className="card record">
            <summary>
              Expense register & recurring schedules · All dates
            </summary>
            <p>
              To correct a cost, exclude it from the first incorrect date, then
              enter the replacement. Stopping a schedule is permanent.
            </p>
            {data.register.map((r) => (
              <article key={r.id}>
                <h3>
                  {r.description} · {r.currency} {amount(r.amount)}
                </h3>
                <p>
                  {r.category} · {r.payee} · {r.frequency} from {r.first}
                  {r.last ? " through " + r.last : ""}
                </p>
                {r.stop ? (
                  <p>Excluded from {r.stop}</p>
                ) : (
                  <form className="tools" onSubmit={(e) => stop(e, r)}>
                    {r.frequency !== "Once" && (
                      <label>
                        First date to exclude
                        <input
                          type="date"
                          name="effective"
                          required
                          min={r.first}
                          max={r.last || "9999-12-31"}
                        />
                      </label>
                    )}
                    <button disabled={busy}>
                      {r.frequency === "Once" ? "Void entry" : "Stop schedule"}
                    </button>
                  </form>
                )}
              </article>
            ))}
          </details>
        </>
      )}
    </section>
  );
}
