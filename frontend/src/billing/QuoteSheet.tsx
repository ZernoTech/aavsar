import { amount, cents, day, quoteMoney, type EventInfo, type Quote } from "./model";

export function Identity({ info }: { info: EventInfo }) {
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

export function QuoteSheet({ quote: q, enquiry, superseded }: {
  quote: Quote;
  enquiry: string;
  superseded: boolean;
}) {
  const money = quoteMoney(q.currency);
  return (
    <article className="card quoteSheet">
      <div className="row">
        <small>
          QUOTATION · {enquiry.slice(0, 8).toUpperCase()} · REV{" "}
          {q.revision}
        </small>
        <strong>
          {q.accepted_at
            ? "Agreed " + day(q.accepted_at)
            : superseded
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
  );
}
