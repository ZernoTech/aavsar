import { useState, useEffect, type FormEvent } from "react";
import { ArrowLeft, Printer, Plus } from "lucide-react";
import { Payments } from "./payments";

type EventInfo = {
  business: string;
  customer: string;
  phone: string;
  email: string;
  event_name: string;
  start_date: string;
  end_date: string;
  guests: number;
  status: string;
};
type Line = {
  product: string | null;
  description: string;
  rate: number;
  quantity: number;
};
type Product = Line & {
  product: string;
  slot: string;
  currency: string;
  preferred: boolean;
};
export type Quote = {
  id: string;
  revision: number;
  issued_at: string;
  accepted_at: string | null;
  standard_total: number;
  offered_total: number;
  terms: string;
  internal_note: string;
  currency: string;
  snapshot: { event: EventInfo; items: Line[] };
};
type Data = { event: EventInfo; catalogue: Product[]; history: Quote[] };
const blank = (): Line => ({
  product: null,
  description: "",
  rate: 0,
  quantity: 1,
});
const day = (value: string) =>
  new Date(value).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "Asia/Kolkata",
  });
const cents = (rate: number) => Math.round(rate * 100);
const amount = (line: Line) => cents(line.rate) * line.quantity;
function Identity({ info }: { info: EventInfo }) {
  return (
    <div className="identity">
      <small>{info.business}</small>
      <h2>{info.event_name}</h2>
      <p>
        {info.customer} · {info.phone} {info.email}
      </p>
      <p>
        {day(info.start_date)} – {day(info.end_date)} · {info.guests} guests
      </p>
    </div>
  );
}
export function Quotes({
  backLabel = "Back to enquiries",
  initialPayment = false,
  enquiry,
  back,
  schedule,
}: {
  enquiry: string;
  back: () => void;
  backLabel?: string;
  initialPayment?: boolean;
  schedule?: () => void;
}) {
  const [payments, showPayments] = useState(initialPayment);
  const url = "/api/quotes/" + enquiry;
  const [data, set] = useState<Data>();
  const [index, select] = useState(0);
  const [mode, edit] = useState<"new" | "price" | "view">("view");
  const [lines, items] = useState<Line[]>([blank()]);
  const [currency, unit] = useState("INR");
  const [offer, price] = useState("");
  const [message, say] = useState("");
  const [busy, wait] = useState(false);
  async function load() {
    const response = await fetch(url, { cache: "no-store" });
    if (!response.ok) throw Error();
    const result: Data = await response.json();
    set(result);
    select(0);
    edit("view");
    unit(result.history[0]?.currency ?? result.catalogue[0]?.currency ?? "INR");
  }
  useEffect(() => {
    load().catch(() =>
      say("Cannot load quotations. Reopen this enquiry to retry."),
    );
  }, [enquiry]);
  if (!data)
    return (
      <section>
        <button onClick={back}>{backLabel}</button>
        <p>{message || "Loading quotations…"}</p>
      </section>
    );
  const latest = data.history[0],
    q = data.history[index];
  const locked = !!latest?.accepted_at || data.event.status === "Closed";
  if (payments && latest?.accepted_at)
    return (
      <Payments
        enquiry={enquiry}
        quote={latest}
        closed={data.event.status === "Closed"}
        back={() => showPayments(false)}
        schedule={schedule}
      />
    );
  const snapshot = mode === "price" ? latest?.snapshot : undefined;
  const standard = snapshot
    ? cents(latest.standard_total)
    : lines.reduce((n, l) => n + amount(l), 0);
  const code = mode === "view" && q ? q.currency : currency;
  const money = (n: number) =>
    new Intl.NumberFormat("en-IN", {
      style: "currency",
      currency: code,
      currencyDisplay: "code",
    }).format(n / 100);
  const total = offer === "" ? standard : cents(Number(offer));
  const catalogue = data.catalogue.filter((p) => p.currency === currency);
  function update(i: number, l: Line) {
    items(lines.map((old, k) => (i === k ? l : old)));
  }
  function start(action: "price" | "new") {
    say("");
    edit(action);
    price(action === "price" ? String(latest.offered_total) : "");
    if (latest) unit(latest.currency);
    items([blank()]);
    window.scrollTo(0, 0);
  }
  async function send(path: string, body: object) {
    wait(true);
    say("");
    try {
      const { token } = await (await fetch("/api/auth/csrf")).json();
      const res = await fetch(url + path, {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-CSRF-TOKEN": token },
        body: JSON.stringify(body),
      });
      if (!res.ok) {
        say(
          res.status === 409
            ? "The enquiry, catalogue or latest revision changed. Reopen the quotation to review it."
            : "Could not save. Check your entries and sign-in.",
        );
        return;
      }
      await load();
      say(
        path
          ? "Customer agreement recorded. No booking or payment was created."
          : "Quotation saved. Review the customer copy below.",
      );
      window.scrollTo(0, 0);
    } catch {
      say(
        "Connection interrupted. Reopen the quotation to check before retrying.",
      );
    } finally {
      wait(false);
    }
  }
  function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    if (!Number.isSafeInteger(standard) || !Number.isSafeInteger(total)) {
      say("The total is too large. Reduce quantities or rates.");
      return;
    }
    void send("", {
      previous: latest?.revision ?? 0,
      currency,
      items: snapshot ? [] : lines,
      total: (total / 100).toFixed(2),
      terms: form.get("terms"),
      note: form.get("note"),
    });
  }
  return (
    <div className="quotes">
      <button disabled={busy} onClick={back}>
        <ArrowLeft />
        {backLabel}
      </button>
      {message && <p role="status">{message}</p>}
      {mode === "view" ? (
        <>
          {schedule && data.event.status !== "Closed" && (
            <div className="bookingGuide">
              <strong>
                {latest?.accepted_at
                  ? "Price agreed"
                  : q
                    ? "Review your offer"
                    : "Prepare the quotation"}
              </strong>
              <p>
                {latest?.accepted_at
                  ? latest.offered_total === 0
                    ? "No advance is required. Review the dates to confirm."
                    : "Open Payments & receipts to check payments or record an advance, then review the booking."
                  : "Mark the latest offer agreed only after the customer accepts. This locks the price."}
              </p>
              {latest?.accepted_at && latest.offered_total === 0 && (
                <button className="primary" onClick={schedule}>
                  Review booking
                </button>
              )}
            </div>
          )}
          <div className="row toolbar">
            <h2>Quotations</h2>
            {latest?.accepted_at && (
              <button className="primary" onClick={() => showPayments(true)}>
                Payments & receipts
              </button>
            )}
            {!locked && (
              <button
                className="primary"
                onClick={() => start("new")}
                disabled={busy}
              >
                <Plus />
                {q ? "New itemised revision" : "Create quotation"}
              </button>
            )}
          </div>
          {!q ? (
            <section className="card">
              <Identity info={data.event} />
              <p>
                {locked
                  ? "This enquiry is closed."
                  : "Choose a rental rate or package and add accessories to prepare the first offer."}
              </p>
            </section>
          ) : (
            <>
              <div className="toolbar">
                {data.history.map((v, i) => (
                  <button
                    key={v.id}
                    aria-pressed={index === i}
                    onClick={() => {
                      select(i);
                      say("");
                    }}
                  >
                    Rev {v.revision}
                    {v.accepted_at ? " · Agreed" : ""}
                  </button>
                ))}
              </div>
              <div className="toolbar">
                <button onClick={() => window.print()}>
                  <Printer />
                  Print / Save PDF
                </button>
                {!locked && index === 0 && (
                  <>
                    <button onClick={() => start("price")} disabled={busy}>
                      Negotiate price
                    </button>
                    <button
                      className="primary"
                      disabled={busy}
                      onClick={() => {
                        if (
                          window.confirm(
                            "Record customer agreement at " +
                              money(cents(q.offered_total)) +
                              "? This locks the quotation for this enquiry.",
                          )
                        )
                          void send("/" + q.revision + "/accept", {});
                      }}
                    >
                      Mark agreed
                    </button>
                  </>
                )}
              </div>
              {q.internal_note && <p>Private note · {q.internal_note}</p>}
              <article className="card quoteSheet">
                <div className="row">
                  <small>
                    QUOTATION · {enquiry.slice(0, 8).toUpperCase()} · REV{" "}
                    {q.revision}
                  </small>
                  <strong>
                    {q.accepted_at
                      ? "Agreed " + day(q.accepted_at)
                      : index
                        ? "Superseded"
                        : "Offered"}
                  </strong>
                </div>
                <p>Issued {day(q.issued_at)}</p>
                <Identity info={q.snapshot.event} />
                {q.snapshot.items.map((l, i) => (
                  <div key={i} className="line">
                    <div>
                      {l.description}
                      <p>
                        {l.quantity} × {money(cents(l.rate))}
                      </p>
                    </div>
                    <b>{money(amount(l))}</b>
                  </div>
                ))}
                <div className="line">
                  <span>Standard total</span>
                  <b>{money(cents(q.standard_total))}</b>
                </div>
                <div className="line">
                  <span>Price adjustment</span>
                  <b>
                    {money(cents(q.offered_total) - cents(q.standard_total))}
                  </b>
                </div>
                <div className="row quoteTotal">
                  <span>
                    {q.accepted_at ? "Agreed total" : "Offered total"}
                  </span>
                  <strong>{money(cents(q.offered_total))}</strong>
                </div>
                <p className="terms">{q.terms}</p>
                <p>This quotation does not reserve space or confirm payment.</p>
              </article>
            </>
          )}
        </>
      ) : (
        <form className="card single" onSubmit={save}>
          <Identity info={snapshot?.event ?? data.event} />
          <h2>{snapshot ? "Negotiate price" : "Itemised quotation"}</h2>
          {snapshot ? (
            <p>
              Revision {latest.revision} · {money(cents(latest.offered_total))}.
              All items and rates will be carried forward.
            </p>
          ) : (
            <>
              <label>
                Currency
                <select
                  disabled={lines.some((l) => l.product)}
                  value={currency}
                  onChange={(e) => unit(e.target.value)}
                >
                  {["INR", "PKR", "USD", "AED", "GBP", "EUR"].map((c) => (
                    <option key={c}>{c}</option>
                  ))}
                </select>
              </label>
              <p>
                Choose base rent or a complete package per slot. Enter the
                number of rentals explicitly. Add furniture, décor or equipment
                as separate custom items.
              </p>
              {lines.map((l, i) => (
                <div key={i} className="lineEditor">
                  <div className="row">
                    <small>ITEM {i + 1}</small>
                    {lines.length > 1 && (
                      <button
                        type="button"
                        onClick={() => items(lines.filter((_, k) => k !== i))}
                      >
                        Remove
                      </button>
                    )}
                  </div>
                  <label>
                    Rate or package
                    <select
                      value={l.product ?? ""}
                      onChange={(e) => {
                        const p = catalogue.find(
                          (x) => x.product === e.target.value,
                        );
                        update(
                          i,
                          p
                            ? {
                                product: p.product,
                                description: p.description,
                                quantity: l.quantity,
                                rate: p.rate,
                              }
                            : blank(),
                        );
                      }}
                    >
                      <option value="">Custom item</option>
                      {catalogue.map((p) => (
                        <option
                          key={p.product}
                          disabled={lines.some(
                            (x, k) =>
                              i !== k &&
                              catalogue.find((t) => t.product === x.product)
                                ?.slot === p.slot,
                          )}
                          value={p.product}
                        >
                          {p.preferred ? "★ " : ""}
                          {p.description} · {money(cents(p.rate))}
                        </option>
                      ))}
                    </select>
                  </label>
                  {l.product ? (
                    <p>{l.description}</p>
                  ) : (
                    <label>
                      Description
                      <input
                        required
                        maxLength={300}
                        placeholder="e.g. Banquet chairs"
                        value={l.description}
                        onChange={(e) =>
                          update(i, { ...l, description: e.target.value })
                        }
                      />
                    </label>
                  )}
                  <div className="amounts">
                    <label>
                      Quantity
                      <input
                        type="number"
                        required
                        min={1}
                        max={1000000}
                        value={l.quantity || ""}
                        onChange={(e) =>
                          update(i, { ...l, quantity: Number(e.target.value) })
                        }
                      />
                    </label>
                    <label>
                      Unit price
                      <input
                        type="number"
                        step="0.01"
                        min="0"
                        max="9999999999.99"
                        required
                        readOnly={!!l.product}
                        key={l.product ?? "custom" + i}
                        value={l.rate}
                        onChange={(e) =>
                          update(i, { ...l, rate: Number(e.target.value) })
                        }
                      />
                    </label>
                  </div>
                  <p>Line total · {money(amount(l))}</p>
                </div>
              ))}
              <button
                className="actions"
                type="button"
                disabled={lines.length >= 100}
                onClick={() => items([...lines, blank()])}
              >
                <Plus />
                Add item
              </button>
            </>
          )}
          <div className="row quoteTotal">
            <span>Standard total</span>
            <strong>{money(standard)}</strong>
          </div>
          <label>
            Offered total ({currency})
            <input
              type="number"
              min="0"
              step="0.01"
              placeholder={(standard / 100).toFixed(2)}
              value={offer}
              onChange={(e) => price(e.target.value)}
            />
          </label>
          <p>
            Adjustment {money(total - standard)} · Customer pays {money(total)}
          </p>
          <label>
            Customer terms
            <textarea
              name="terms"
              maxLength={2000}
              defaultValue={latest?.terms ?? ""}
            />
          </label>
          <label>
            Private negotiation note
            <textarea
              name="note"
              maxLength={1000}
              placeholder="Excluded from the printed copy"
            />
          </label>
          <div className="row">
            <button className="primary" disabled={busy}>
              {latest ? "Save revision" : "Save quotation"}
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                edit("view");
                say("");
              }}
            >
              Cancel
            </button>
          </div>
        </form>
      )}
    </div>
  );
}
