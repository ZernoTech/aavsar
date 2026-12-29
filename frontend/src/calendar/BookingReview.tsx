import { useEffect, useState } from "react";
import { Quotes } from "../quotes";
import { eventDate as fmt, shift } from "../dates";
import { indexDirectory, isOpen, type Directory } from "../contacts/directory";
import type { Inventory } from "../venues/model";
import { checkPrice, post, selectionFor, type EventRow, type PriceCheck } from "./reservations";

type ReviewProps = {
  inventory: Inventory;
  directory: Directory;
  initial: string;
  day: string;
  filter: string;
  name: (id: string) => string;
  close: () => void;
  refresh: () => void;
  confirmed: (id: string, date: string) => void;
};

export function BookingReview({
  inventory, directory, initial, day, filter, name, close, refresh, confirmed,
}: ReviewProps) {
  const active = inventory.halls.filter(h => h.active);
  const [step, openStep] = useState<"quote" | "payment">();
  const [auto, recheck] = useState(Boolean(initial));
  const [check, setCheck] = useState<PriceCheck>();
  const [lead, select] = useState(initial);
  const [selection, setSelection] = useState(() =>
    selectionFor(initial, directory, active, day, filter),
  );
  const { start, end, spaces } = selection;
  const [conflicts, result] = useState<EventRow[]>();
  const [message, say] = useState("");
  const [busy, wait] = useState(false);
  const enquiry = directory.enquiries.find(e => e.id === lead);
  const options = directory.enquiries.filter(isOpen);
  const { customer } = indexDirectory(directory);

  function changeLead(id: string) {
    select(id);
    setSelection(selectionFor(id, directory, active, day, filter));
    setCheck(undefined);
    recheck(Boolean(id));
    result(undefined);
    say("");
  }

  useEffect(() => {
    if (!auto) return;
    recheck(false);
    if (lead && spaces.length && start && end && end > start)
      void submit(false);
  }, [auto]);

  async function submit(confirming: boolean) {
    if (!spaces.length || !start || !end || end <= start) {
      say("Choose spaces and an end time after the start.");
      return;
    }
    const body = { start, end, spaces };
    wait(true);
    say("");
    try {
      const r = await post(confirming ? "/confirm/" + lead : "/check", body);
      if (confirming && r.status === 412) {
        result(undefined);
        setCheck(undefined);
        recheck(true);
        say("Check the agreed price and advance before confirming.");
        return;
      }
      if (r.status === 409) {
        result(undefined);
        say(
          "A space or this enquiry was just booked. Check again before continuing.",
        );
        refresh();
        return;
      }
      if (!r.ok) throw Error();
      if (confirming) {
        confirmed((await r.json()).id, start.slice(0, 10));
      } else {
        const hits = await r.json();
        setCheck(undefined);
        if (!hits.length && lead) setCheck(await checkPrice(lead));
        result(hits);
      }
    } catch {
      result(undefined);
      say("Could not verify the reservation. Refresh before retrying.");
    } finally {
      wait(false);
    }
  }

  function resume() {
    openStep(undefined);
    result(undefined);
    setCheck(undefined);
    recheck(true);
    window.scrollTo(0, 0);
  }
  if (step && lead)
    return (
      <Quotes
        enquiry={lead}
        initialPayment={step === "payment"}
        backLabel="Back to booking review"
        back={resume}
        schedule={resume}
      />
    );
  const ready =
    conflicts?.length === 0 && enquiry && options.includes(enquiry) && check;
  const price = (n: number) =>
    check?.currency +
    " " +
    n.toLocaleString("en-IN", { minimumFractionDigits: 2 });
  return (
    <div className="calendar contacts">
      {message && <p role="status">{message}</p>}
      <section className="card single">
        <small>AVAILABILITY · INDIA TIME</small>
        <h2>{enquiry ? "Booking review" : "Check spaces"}</h2>
        {enquiry && (
          <p>
            {customer(enquiry.customer_id)?.name}{" "}
            · {enquiry.event_name} · {enquiry.guests} guests
          </p>
        )}
        {busy && <p role="status">Checking the booking…</p>}
        <fieldset
          disabled={busy}
          style={{ border: 0, padding: 0, margin: 0, minWidth: 0 }}
          onChange={() => {
            result(undefined);
            say("");
          }}
        >
          <label>
            Enquiry
            <select value={lead} onChange={(e) => changeLead(e.target.value)}>
              <option value="">Check only · no enquiry</option>
              {options.map((e) => (
                <option key={e.id} value={e.id}>
                  {e.event_name} ·{" "}
                  {customer(e.customer_id)?.name}{" "}
                  · {fmt(e.start_date)} · {e.guests} guests
                </option>
              ))}
            </select>
          </label>
          {!lead && (
            <p>
              Choose an open enquiry to confirm a booking. You can check dates
              without one.
            </p>
          )}
          <label>
            Start date and time
            <input
              type="datetime-local"
              value={start}
              onChange={(e) => setSelection({ ...selection, start: e.target.value })}
            />
          </label>
          <label>
            End date and time
            <input
              type="datetime-local"
              value={end}
              onChange={(e) => setSelection({ ...selection, end: e.target.value })}
            />
          </label>
          <p>
            {start &&
            end &&
            end > start &&
            start.endsWith("T00:00") &&
            end.endsWith("T00:00") ? (
              <strong>
                {(Date.parse(end.slice(0, 10)) -
                  Date.parse(start.slice(0, 10))) /
                  86400000}{" "}
                {start.slice(0, 10) === shift(end.slice(0, 10), -1)
                  ? "full day"
                  : "full days"}{" "}
                · {fmt(start.slice(0, 10))} through{" "}
                {fmt(shift(end.slice(0, 10), -1))}.{" "}
              </strong>
            ) : null}
            The space is reserved continuously until the end time. For a full
            final day, choose midnight the following day.
          </p>
          <fieldset className="facilities">
            <legend>Spaces</legend>
            {active.length > 0 && !spaces.length && (
              <p>Select one or more spaces to check dates.</p>
            )}
            {!active.length && (
              <p>Add an active space under Venues & spaces first.</p>
            )}
            {active.map((h) => (
              <label key={h.id}>
                <input
                  type="checkbox"
                  checked={spaces.includes(h.id)}
                  onChange={(e) =>
                    setSelection({
                      ...selection,
                      spaces: e.target.checked
                        ? [...spaces, h.id]
                        : spaces.filter(id => id !== h.id),
                    })
                  }
                />
                {name(h.id)} · {h.capacity} guests
              </label>
            ))}
          </fieldset>
        </fieldset>
        {!!conflicts?.length && (
          <p role="alert">
            These dates overlap another booking. Change the times or choose a
            different space, then check again.
          </p>
        )}
        {conflicts && (
          <>
            {spaces.map((id) => {
              const hits = conflicts.filter((c) => c.hall_id === id);
              return (
                <div className="entryCard" key={id}>
                  <strong className={hits.length ? "due" : ""}>
                    {hits.length ? "Conflict" : "Available"}
                  </strong>{" "}
                  {name(id)}
                  {hits.map((c) => (
                    <p key={c.id}>
                      {c.event_name} · {fmt(c.starts)} → {fmt(c.ends)}
                    </p>
                  ))}
                </div>
              );
            })}
            {!conflicts.length && (
              <p>
                Available at last check. Confirmation rechecks every space.
              </p>
            )}
          </>
        )}
        <div className="row" style={{ marginTop: 16 }}>
          {ready ? (
            <div className="bookingGuide review">
              <strong>
                {check.next === "quote"
                  ? "Next, create a quotation"
                  : check.next === "agreement"
                    ? "Next, agree the quotation"
                    : check.next === "payment"
                      ? "Next, record the advance"
                      : "Ready to confirm"}
              </strong>
              {check.total !== undefined && (
                <p>
                  {check.next === "agreement" ? "Offered" : "Agreed"}{" "}
                  {price(check.total)}
                  {check.paid !== undefined &&
                    " · Paid " +
                      price(check.paid) +
                      " · Balance " +
                      price(check.total - check.paid)}
                </p>
              )}
              {check.next === "confirm" ? (
                <>
                  <p>
                    {spaces.map(name).join(", ")} · {fmt(start)} → {fmt(end)}{" "}
                    IST
                  </p>
                  <p>
                    Confirming reserves all selected spaces for this entire
                    period.
                  </p>
                  <button
                    disabled={busy}
                    className="primary"
                    onClick={() => submit(true)}
                  >
                    Confirm booking
                  </button>
                </>
              ) : (
                <button
                  className="primary"
                  disabled={busy}
                  onClick={() => {
                    openStep(check.next === "payment" ? "payment" : "quote");
                    window.scrollTo(0, 0);
                  }}
                >
                  {check.next === "payment"
                    ? "Record advance"
                    : check.next === "agreement"
                      ? "Review quotation"
                      : "Open quotations"}
                </button>
              )}
            </div>
          ) : (
            <button
              disabled={busy || !spaces.length}
              className="primary"
              onClick={() => submit(false)}
            >
              Check availability
            </button>
          )}
          <button disabled={busy} onClick={close}>
            Back to calendar
          </button>
        </div>
      </section>
    </div>
  );
}
