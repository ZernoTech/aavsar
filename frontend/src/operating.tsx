import { useEffect, useState, type FormEvent } from "react";
import { readJson, writeJson } from "./api";
import { today } from "./dates";
import { OperatingForm } from "./expenses/OperatingForm";
import { amount, Profit, type ProfitData } from "./expenses/Profit";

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
  const [data, set] = useState<Ledger>();
  const [message, say] = useState("");
  const [error, fail] = useState("");
  const [busy, wait] = useState(false);
  const [version, refresh] = useState(0);
  const { from, to } = period(month, annual);
  useEffect(() => {
    const controller = new AbortController();
    set(undefined);
    fail("");
    const path = "/api/bookings/operating?" + new URLSearchParams({ from, to });
    readJson<Ledger>(path, controller.signal)
      .then((info) => {
        if (!controller.signal.aborted) set(info);
      })
      .catch(() => {
        if (!controller.signal.aborted)
          fail("Could not load expenses. Refresh to retry.");
      });
    return () => controller.abort();
  }, [from, to, version]);

  async function write(url: string, method: "POST" | "PUT", body: object) {
    wait(true);
    say("");
    try {
      const res = await writeJson("/api/bookings/operating" + url, method, body);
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
      <OperatingForm
        busy={busy}
        record={(body) => write("", "POST", body)}
        choose={choose}
        say={say}
      />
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
