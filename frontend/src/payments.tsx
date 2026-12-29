import { ArrowLeft, CalendarDays } from "lucide-react";
import { day as date, type Quote } from "./billing/model";
import { kind, ReceiptSheet } from "./billing/ReceiptSheet";
import { useLedger } from "./billing/useLedger";
import { today } from "./dates";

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
  const event = quote.snapshot.event;
  const { ledger, receipt, view, busy, message, uncertain, amount, enter, money, refresh, record } =
    useLedger(enquiry, quote);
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
      <ReceiptSheet
        quote={quote}
        receipt={receipt}
        summary={summary}
        back={() => view(undefined)}
        schedule={closed ? undefined : schedule}
      />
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
          onClick={refresh}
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
