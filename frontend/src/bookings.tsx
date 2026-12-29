import { useState } from "react";
import { ArrowLeft, ArrowRight, CalendarDays } from "lucide-react";
import { Quotes } from "./quotes";
import { BookingSummary } from "./bookings/BookingSummary";
import { BookingDetails } from "./bookings/BookingDetails";
import { money, stages } from "./bookings/model";
import { useBookingRecords } from "./bookings/useBookingRecords";

export function Bookings({
  newBooking,
  calendar,
  initialId,
  staffPage,
}: {
  newBooking: () => void;
  staffPage: () => void;
  initialId: string;
  calendar: () => void;
}) {
  const actions = useBookingRecords();
  const { data, msg, say, refresh, busy } = actions;
  const [id, open] = useState(initialId);
  const [query, search] = useState("");
  const [filter, select] = useState("");
  const [quote, show] = useState<boolean | "payment">(false);
  function navigate(key: string) {
    open(key);
    say("");
    window.scrollTo(0, 0);
  }
  const b = data?.bookings.find((x) => x.id === id);
  if (b && quote)
    return (
      <Quotes
        initialPayment={quote === "payment"}
        backLabel="Back to booking"
        enquiry={b.enquiry_id}
        back={() => {
          show(false);
          refresh();
        }}
      />
    );
  const bar = (
    <div className="row">
      <button disabled={busy} onClick={() => navigate("")}>
        <ArrowLeft />
        All bookings
      </button>
      <button disabled={busy} onClick={refresh}>
        Refresh
      </button>
    </div>
  );
  const message = msg && <p role="status">{msg}</p>;
  if (!data)
    return (
      <section>
        {bar}
        {message || "Loading bookings…"}
      </section>
    );
  if (!b) {
    const rows = data.bookings.filter(
      (x) =>
        (!filter || filter === x.stage) &&
        [x.id, x.event_name, x.customer, x.spaces, x.phone]
          .join(" ")
          .toLowerCase()
          .includes(query.trim().toLowerCase()),
    );
    return (
      <section className="contacts bookings">
        {message}
        <div className="row">
          <h2>Event bookings</h2>
          <button className="primary" onClick={newBooking}>
            New booking
          </button>
          <button onClick={refresh}>Refresh</button>
          <button className="primary" onClick={calendar}>
            <CalendarDays />
            Open calendar
          </button>
        </div>
        <div className="tools">
          <input
            aria-label="Search bookings"
            type="search"
            placeholder="Event, customer, phone or space"
            value={query}
            onChange={(e) => search(e.target.value)}
          />
          <select
            aria-label="Booking stage"
            value={filter}
            onChange={(e) => select(e.target.value)}
          >
            <option value="">All stages</option>
            {stages.map((s) => (
              <option key={s}>{s}</option>
            ))}
          </select>
        </div>
        {!rows.length && (
          <p>
            No matching bookings. Use the calendar to confirm a paid enquiry.
          </p>
        )}
        {rows.map((x) => (
          <article className="card record" key={x.id}>
            <BookingSummary booking={x} />
            <div className="row">
              <p>
                {x.stage === "Cancelled"
                  ? "Review payments separately"
                  : x.agreed === null
                    ? "Agreement pending"
                    : "Balance · " + money(x, x.agreed - x.paid)}
              </p>
              <button className="primary" onClick={() => navigate(x.id)}>
                View booking <ArrowRight />
              </button>
            </div>
          </article>
        ))}
      </section>
    );
  }
  return (
    <section className="contacts bookings">
      {bar}
      {message}
      <BookingDetails
        booking={b} data={data} staffPage={staffPage} actions={actions} show={show}
      />
    </section>
  );
}
