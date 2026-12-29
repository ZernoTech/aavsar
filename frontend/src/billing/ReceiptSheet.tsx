import type { ReactNode } from "react";
import { ArrowLeft, Printer, CalendarDays } from "lucide-react";
import { day as date, moneyFormatter, type Quote } from "./model";
import type { Receipt } from "./useLedger";

export const kind = (r: Receipt) =>
  r.balance_after === 0
    ? r.sequence_no === 1
      ? "Full payment"
      : "Final payment"
    : r.sequence_no === 1
      ? "Advance"
      : "Instalment";

export function ReceiptSheet({ quote, receipt, summary, back, schedule }: {
  quote: Quote;
  receipt: Receipt;
  summary: ReactNode;
  back: () => void;
  schedule?: () => void;
}) {
  const money = moneyFormatter(quote.currency).format;
  return (
    <div className="quotes payments">
      <div className="toolbar">
        {schedule && (
          <button className="primary" onClick={schedule}>
            <CalendarDays />
            Review booking
          </button>
        )}
        <button onClick={back}>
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
}
