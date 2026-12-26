import { useState, useEffect, type FormEvent } from "react";
import { ArrowLeft, Printer, CalendarDays } from "lucide-react";
import type { Quote } from "./quotes";

type Receipt = {
  receipt_id: string;
  sequence_no: number;
  received_on: string;
  recorded_at: string;
  amount: number;
  method: string;
  reference: string;
  balance_after: number;
};
type Ledger = { balance: number; paid: number; receipts: Receipt[] };
const today = () =>
  new Date().toLocaleDateString("sv-SE", { timeZone: "Asia/Kolkata" });
const date = (d: string) =>
  new Date(d).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "Asia/Kolkata",
  });
const kind = (r: Receipt) =>
  r.balance_after === 0
    ? r.sequence_no === 1
      ? "Full payment"
      : "Final payment"
    : r.sequence_no === 1
      ? "Advance"
      : "Instalment";

export function Payments({
  enquiry,
  quote,
  closed,
  back,
  schedule,
}: {
  enquiry: string;
  quote: Quote;
  closed: boolean;
  back: () => void;
  schedule?: () => void;
}) {
  const url = "/api/payments/" + enquiry;
  const event = quote.snapshot.event;
  const [ledger, set] = useState<Ledger>();
  const [receipt, view] = useState<Receipt>();
  const [busy, wait] = useState(false);
  const [message, say] = useState("");
  const [uncertain, block] = useState(false);
  const [amount, enter] = useState("");
  const money = (n: number) =>
    new Intl.NumberFormat("en-IN", {
      style: "currency",
      currency: quote.currency,
      currencyDisplay: "code",
    }).format(n);
  async function load() {
    const r = await fetch(url, { cache: "no-store" });
    if (!r.ok) throw Error();
    const data: Ledger = await r.json();
    set(data);
    block(false);
    return data;
  }
  useEffect(() => {
    load().catch(() =>
      say("Could not load payment history. Retry before recording money."),
    );
  }, [url]);
  async function record(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!ledger || busy || uncertain) return;
    const fields = new FormData(e.currentTarget);
    const method = String(fields.get("method"));
    if (
      !window.confirm(
        "Record " +
          money(Number(amount)) +
          " already received by " +
          method +
          " from " +
          event.customer +
          "? This entry cannot be edited.",
      )
    )
      return;
    wait(true);
    say("");
    try {
      const token = await (await fetch("/api/auth/csrf")).json();
      const res = await fetch(url, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-CSRF-TOKEN": token.token,
        },
        body: JSON.stringify({
          quoteId: quote.id,
          previous: ledger.receipts.length,
          requestId: crypto.randomUUID(),
          amount,
          method,
          receivedOn: fields.get("receivedOn"),
          reference: fields.get("reference"),
        }),
      });
      if (res.status === 400) {
        say("Check the amount, payment date and outstanding balance.");
        return;
      }
      if (res.status === 409) {
        block(true);
        say(
          "The ledger changed or this reference is already recorded. Refresh and check the history.",
        );
        return;
      }
      if (!res.ok) throw Error();
      const result = await res.json();
      const latest = await load();
      view(latest.receipts.find((x) => x.receipt_id === result.receipt_id));
      enter("");
      window.scrollTo(0, 0);
    } catch {
      block(true);
      say(
        "Payment status uncertain. Refresh and check the history before retrying.",
      );
    } finally {
      wait(false);
    }
  }
  const summary = (
    <>
      <small>{event.business}</small>
      <h2>{event.event_name}</h2>
      <p>
        {event.customer} · {event.phone}
      </p>
      <p>
        {date(event.start_date)} – {date(event.end_date)} · Quote{" "}
        {enquiry.slice(0, 8).toUpperCase()} / Rev {quote.revision}
      </p>
    </>
  );
  if (receipt)
    return (
      <div className="quotes payments">
        <div className="toolbar">
          {schedule && !closed && (
            <button className="primary" onClick={schedule}>
              <CalendarDays />
              Review booking
            </button>
          )}
          <button onClick={() => view(undefined)}>
            <ArrowLeft />
            Payment history
          </button>
          <button className="primary" onClick={() => window.print()}>
            <Printer />
            Print / Save PDF
          </button>
        </div>
        <article className="card quoteSheet">
          <small>PAYMENT RECEIPT</small>
          <p>Receipt ID · {receipt.receipt_id}</p>
          <p>Issued {date(receipt.recorded_at)}</p>
          <div className="identity">{summary}</div>
          <div className="row quoteTotal">
            <span>{kind(receipt)} received</span>
            <strong>{money(receipt.amount)}</strong>
          </div>
          <div className="line">
            <span>Payment date</span>
            <b>{date(receipt.received_on)}</b>
          </div>
          <div className="line">
            <span>Method</span>
            <b>{receipt.method}</b>
          </div>
          {receipt.reference && (
            <div className="line">
              <span>Reference</span>
              <span>{receipt.reference}</span>
            </div>
          )}
          <div className="line">
            <span>Agreed amount</span>
            <b>{money(quote.offered_total)}</b>
          </div>
          <div className="line">
            <span>Total received at issue</span>
            <b>{money(quote.offered_total - receipt.balance_after)}</b>
          </div>
          <div className="line">
            <span>Balance at issue</span>
            <b>{money(receipt.balance_after)}</b>
          </div>
          <p>Payment acknowledgement only. Booking confirmation is separate.</p>
        </article>
      </div>
    );
  return (
    <div className="quotes payments">
      <div className="toolbar">
        <button disabled={busy} onClick={back}>
          <ArrowLeft />
          Back to quotation
        </button>
        <button
          disabled={busy}
          onClick={() => {
            say("");
            load().catch(() => say("Refresh failed. Check your sign-in."));
          }}
        >
          Refresh history
        </button>
        {schedule && !closed && (
          <button
            className="primary"
            disabled={busy || uncertain}
            onClick={schedule}
          >
            <CalendarDays />
            {ledger && (ledger.paid > 0 || quote.offered_total === 0)
              ? "Review booking"
              : "Check availability"}
          </button>
        )}
      </div>
      {message && <p role="status">{message}</p>}
      {!ledger ? (
        <p>Loading payments…</p>
      ) : (
        <>
          <section className="card">
            {summary}
            <div className="row quoteTotal">
              <div>
                Agreed
                <br />
                <strong>{money(quote.offered_total)}</strong>
              </div>
              <div>
                Received
                <br />
                <strong>{money(ledger.paid)}</strong>
              </div>
              <div>
                Outstanding
                <br />
                <strong>{money(ledger.balance)}</strong>
              </div>
            </div>
          </section>
          <div className="grid">
            <section className="card">
              {ledger.balance === 0 ? (
                <h2>Paid in full</h2>
              ) : closed ? (
                <p>This enquiry is closed. Payments are read-only.</p>
              ) : (
                <form onSubmit={record} key={ledger.receipts.length}>
                  <h2>
                    {ledger.receipts.length
                      ? "Record payment"
                      : "Record advance"}
                  </h2>
                  <p>
                    Only record funds already received. This does not charge the
                    customer.
                  </p>
                  <label>
                    Amount received ({quote.currency})
                    <input
                      required
                      type="number"
                      min="0.01"
                      max={ledger.balance}
                      step="0.01"
                      value={amount}
                      onChange={(e) => enter(e.target.value)}
                    />
                  </label>
                  <label>
                    Payment date
                    <input
                      required
                      type="date"
                      name="receivedOn"
                      defaultValue={today()}
                      max={today()}
                    />
                  </label>
                  <label>
                    Payment method
                    <select name="method">
                      {[
                        "Cash",
                        "UPI",
                        "Bank transfer",
                        "Card",
                        "Cheque",
                        "Other",
                      ].map((m) => (
                        <option key={m}>{m}</option>
                      ))}
                    </select>
                  </label>
                  <label>
                    Transaction reference (optional)
                    <input
                      name="reference"
                      maxLength={100}
                      autoComplete="off"
                    />
                  </label>
                  <p>
                    Use a transaction ID only. Never enter card or bank account
                    details.
                  </p>
                  <button
                    className="primary actions"
                    disabled={busy || uncertain}
                  >
                    {busy ? "Saving…" : "Record & issue receipt"}
                  </button>
                </form>
              )}
            </section>
            <section className="card">
              <h2>Payment history</h2>
              {!ledger.receipts.length && <p>No payments recorded yet.</p>}
              {ledger.receipts.map((r) => (
                <div className="paymentRow" key={r.receipt_id}>
                  <small>
                    {kind(r)} · #{r.sequence_no}
                  </small>
                  <h2>{money(r.amount)}</h2>
                  <p>
                    {date(r.received_on)} · {r.method}
                  </p>
                  <p>{r.reference}</p>
                  <button onClick={() => view(r)}>
                    View receipt #{r.sequence_no}
                  </button>
                </div>
              ))}
            </section>
          </div>
        </>
      )}
    </div>
  );
}
