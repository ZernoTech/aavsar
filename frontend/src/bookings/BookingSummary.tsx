import type { Booking } from "./model";

const date = (d: string) =>
  new Date(d.slice(0, 10) + "T12:00").toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
  }) +
  " · " +
  d.slice(11);
export function BookingSummary({ booking: b }: { booking: Booking }) {
  return (
    <>
      <div className="row">
        <small>#{b.id.slice(0, 8).toUpperCase()}</small>
        <strong>{b.stage}</strong>
      </div>
      <h2>{b.event_name}</h2>
      <p>
        {b.customer} · {b.phone} · {b.guests} guests
      </p>
      <p>
        {date(b.starts)} → {date(b.ends)} IST
      </p>
      <p>{b.spaces}</p>
    </>
  );
}
