import { useEffect, useState } from "react";
import { Plus } from "lucide-react";
import { readJson } from "./api";
import { readDirectory, type Directory } from "./contacts/directory";
import { today, monthShift } from "./dates";
import { spaceLabels, type Inventory } from "./venues/model";
import { BookingReview } from "./calendar/BookingReview";
import { CalendarMonth } from "./calendar/CalendarMonth";
import { post, type EventRow } from "./calendar/reservations";

export function Calendar({
  view,
  newBooking,
  inventory,
  initial,
}: {
  inventory: Inventory;
  view: (id: string) => void;
  newBooking: () => void;
  initial: string;
}) {
  const [confirmedId, confirmed] = useState("");
  const [day, pick] = useState(today);
  const [filter, filterBy] = useState("");
  const [directory, setDirectory] = useState<Directory>();
  const [rows, setRows] = useState<EventRow[]>();
  const [version, reload] = useState(0);
  const [review, setReview] = useState<string | undefined>(initial || undefined);
  const [message, say] = useState("");
  const [busy, wait] = useState(false);
  const first = monthShift(day, 0),
    next = monthShift(day, 1);
  const labels = spaceLabels(inventory);
  const name = (id: string) => labels.get(id) ?? "Unknown space";

  useEffect(() => {
    const controller = new AbortController();
    const path = "/api/calendar?start=" + first + "T00:00&end=" + next + "T00:00";
    setRows(undefined);
    readJson<EventRow[]>(path, controller.signal)
      .then(events => {
        if (!controller.signal.aborted) setRows(events);
      })
      .catch(() => {
        if (!controller.signal.aborted) say("Calendar could not load. Refresh to retry.");
      });
    return () => controller.abort();
  }, [first, next, version]);

  useEffect(() => {
    const controller = new AbortController();
    readDirectory(controller.signal)
      .then(data => {
        if (!controller.signal.aborted) setDirectory(data);
      })
      .catch(() => {
        if (!controller.signal.aborted) say("Enquiries could not load. Refresh to retry.");
      });
    return () => controller.abort();
  }, [version]);

  function refresh() {
    say("");
    reload(v => v + 1);
  }

  function onConfirmed(id: string, date: string) {
    confirmed(id);
    setReview(undefined);
    pick(date);
    filterBy("");
    refresh();
    say("Booking confirmed for all selected spaces.");
    window.scrollTo(0, 0);
  }

  async function cancel(row: EventRow) {
    if (
      !window.confirm(
        "Cancel " +
          row.event_name +
          " and release every space for the entire booking?",
      )
    )
      return;
    wait(true);
    try {
      if (!(await post("/" + row.id + "/cancel", {})).ok) throw Error();
      if (confirmedId === row.id) confirmed("");
      say("Booking cancelled. Its reservations have been released.");
      reload((v) => v + 1);
    } catch {
      say(
        "Check the booking stage and reconcile any issued equipment before cancelling.",
      );
    } finally {
      wait(false);
    }
  }

  // Quotation and receipt print styles expect the print view directly under .body.
  if (review !== undefined && directory) {
    return (
      <BookingReview
        initial={review} directory={directory} inventory={inventory}
        day={day} filter={filter} name={name} confirmed={onConfirmed}
        close={() => setReview(undefined)} refresh={refresh}
      />
    );
  }
  if (review !== undefined) {
    return (
      <div className="calendar contacts">
        <p role="status">{message || "Loading enquiries…"}</p>
        {message && <button onClick={refresh}>Retry</button>}
      </div>
    );
  }

  return (
    <div className="calendar contacts">
      {message && <p role="status">{message}</p>}
      {confirmedId && (
        <div className="bookingGuide">
          <strong>Next, prepare the event</strong>
          <p>Assign tasks and reserve equipment for this booking.</p>
          <button className="primary" onClick={() => view(confirmedId)}>
            Open confirmed booking
          </button>
        </div>
      )}
      <div className="row bar">
        <h2>Booking calendar</h2>
        <button onClick={newBooking}>New booking</button>
        <button
          className="primary"
          disabled={!directory || busy}
          onClick={() => {
            confirmed("");
            say("");
            setReview("");
          }}
        >
          <Plus />
          Check availability
        </button>
      </div>
      <CalendarMonth
        inventory={inventory} rows={rows} day={day} filter={filter} busy={busy}
        name={name} pick={pick} filterBy={filterBy} view={view} cancel={cancel}
        refresh={refresh}
      />
    </div>
  );
}
