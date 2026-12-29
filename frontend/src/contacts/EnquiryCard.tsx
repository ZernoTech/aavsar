import { isOpen, type Customer, type Enquiry } from "./directory";

const pretty = (date: string) =>
  new Date(date + "T12:00").toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });

export function EnquiryCard({ enquiry: e, customer, spaces, overdue, schedule, quotation, edit }: {
  enquiry: Enquiry;
  customer?: Customer;
  spaces: string[];
  overdue: boolean;
  schedule: (id: string) => void;
  quotation: (id: string) => void;
  edit: () => void;
}) {
  return (
    <section className="record card">
      <div className="row">
        <h2>
          {customer?.name} · {e.event_name}
        </h2>
        <strong>{e.status}</strong>
      </div>
      <p>
        <a href={"tel:" + customer?.phone}>
          {customer?.phone}
        </a>{" "}
        · {e.source}
      </p>
      <p>
        {pretty(e.start_date)} – {pretty(e.end_date)} · {e.guests}{" "}
        guests
      </p>
      <p>{spaces.join(", ")}</p>
      <p>{e.notes}</p>
      {e.follow_up && (
        <p>
          <strong className={overdue ? "due" : ""}>
            Follow up {pretty(e.follow_up)}
          </strong>
        </p>
      )}
      <div className="bookingActions">
        {isOpen(e) && (
          <button
            className="primary"
            onClick={() => schedule(e.id)}
          >
            Check availability
          </button>
        )}
        <button onClick={() => quotation(e.id)}>Quotations</button>
        {e.status !== "Booked" && <button onClick={edit}>Edit enquiry</button>}
      </div>
    </section>
  );
}
