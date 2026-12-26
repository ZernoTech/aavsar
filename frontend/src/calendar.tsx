import { useEffect, useState } from "react";
import { Quotes } from "./quotes";
import { ChevronLeft, ChevronRight, Plus } from "lucide-react";
import type { Inventory } from "./venues";

type EventRow = {
  stage: string;
  id: string;
  enquiry_id: string;
  event_name: string;
  customer: string;
  guests: number;
  hall_id: string;
  starts: string;
  ends: string;
};
type Lead = {
  id: string;
  event_name: string;
  customer_id: string;
  guests: number;
  start_date: string;
  end_date: string;
  status: string;
};
type Directory = {
  customers: { id: string; name: string }[];
  enquiries: Lead[];
  spaces: { enquiry_id: string; hall_id: string }[];
};
const today = () =>
  new Date().toLocaleDateString("sv-SE", { timeZone: "Asia/Kolkata" });
const iso = (d: Date) => d.toISOString().slice(0, 10);
const shift = (day: string, n: number) =>
  iso(new Date(Date.parse(day) + n * 86400000));
function monthShift(day: string, n: number) {
  const d = new Date(day.slice(0, 7) + "-01");
  d.setUTCMonth(d.getUTCMonth() + n);
  return iso(d);
}
const fmt = (s: string) =>
  new Date(s.slice(0, 10)).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  }) + (s.length > 10 ? " · " + s.slice(11, 16) : "");
const root = "/api/calendar";
async function post(path: string, body: object) {
  const { token } = await (await fetch("/api/auth/csrf")).json();
  return fetch(root + path, {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-CSRF-TOKEN": token },
    body: JSON.stringify(body),
  });
}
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
  const [step, openStep] = useState<"quote" | "payment">();
  const [confirmedId, confirmed] = useState("");
  const [auto, recheck] = useState(false);
  const [check, setCheck] = useState<{
    next: "quote" | "agreement" | "payment" | "confirm";
    total?: number;
    currency?: string;
    paid?: number;
  }>();
  async function checkPrice(id: string) {
    const q = await fetch("/api/quotes/" + id, { cache: "no-store" });
    if (!q.ok) throw Error();
    const latest = (await q.json()).history[0];
    if (!latest) {
      setCheck({ next: "quote" });
      return;
    }
    const total = Number(latest.offered_total),
      currency = latest.currency;
    if (!latest.accepted_at) {
      setCheck({ next: "agreement", total, currency });
      return;
    }
    if (total === 0) {
      setCheck({ next: "confirm", total, currency, paid: 0 });
      return;
    }
    const r = await fetch("/api/payments/" + id, { cache: "no-store" });
    if (!r.ok) throw Error();
    const { paid } = await r.json();
    setCheck({
      next: Number(paid) > 0 ? "confirm" : "payment",
      total,
      currency,
      paid: Number(paid),
    });
  }
  const [day, pick] = useState(today);
  const [filter, filterBy] = useState("");
  const [directory, setDirectory] = useState<Directory>();
  const [rows, setRows] = useState<EventRow[]>();
  const [version, reload] = useState(0);
  const [form, show] = useState(!!initial);
  const [lead, select] = useState("");
  const [start, from] = useState("");
  const [end, to] = useState("");
  const [spaces, choose] = useState<string[]>([]);
  const [conflicts, result] = useState<EventRow[]>();
  const [message, say] = useState("");
  const [busy, wait] = useState(false);
  const first = monthShift(day, 0),
    next = monthShift(day, 1);
  const active = inventory.halls.filter((h) => h.active);
  const name = (id: string) => {
    const h = inventory.halls.find((h) => h.id === id);
    return h
      ? inventory.venues.find((v) => v.id === h.venue_id)?.name + " · " + h.name
      : "Unknown space";
  };
  function changeLead(id: string, data = directory) {
    select(id);
    confirmed("");
    setCheck(undefined);
    recheck(!!id);
    result(undefined);
    say("");
    const e = data?.enquiries.find((x) => x.id === id);
    from((e?.start_date ?? day) + "T00:00");
    to(shift(e?.end_date ?? day, 1) + "T00:00");
    choose(
      e
        ? data!.spaces
            .filter(
              (x) =>
                x.enquiry_id === id && active.some((h) => h.id === x.hall_id),
            )
            .map((x) => x.hall_id)
        : filter
          ? [filter]
          : [],
    );
  }
  useEffect(() => {
    let live = true;
    setRows(undefined);
    fetch(root + "?start=" + first + "T00:00&end=" + next + "T00:00")
      .then((r) => {
        if (!r.ok) throw Error();
        return r.json();
      })
      .then((data) => {
        if (live) setRows(data);
      })
      .catch(() => {
        if (live) say("Calendar could not load. Refresh to retry.");
      });
    return () => {
      live = false;
    };
  }, [first, version]);
  useEffect(() => {
    let live = true;
    fetch("/api/contacts")
      .then((r) => {
        if (!r.ok) throw Error();
        return r.json();
      })
      .then((data) => {
        if (!live) return;
        setDirectory(data);
        if (initial && version === 0) changeLead(initial, data);
      })
      .catch(() => {
        if (live) say("Enquiries could not load. Refresh to retry.");
      });
    return () => {
      live = false;
    };
  }, [version]);
  useEffect(() => {
    if (!auto) return;
    recheck(false);
    if (lead && spaces.length && start && end && end > start)
      void submit(false);
  }, [auto]);
  const dateRows = (d: string) =>
    (rows ?? []).filter(
      (r) =>
        (!filter || r.hall_id === filter) &&
        r.starts < shift(d, 1) + "T00:00" &&
        r.ends > d + "T00:00",
    );
  const days = Array.from(
    { length: (Date.parse(next) - Date.parse(first)) / 86400000 },
    (_, i) => shift(first, i),
  );
  const selected = dateRows(day);
  const visible = [...new Map(selected.map((r) => [r.id, r])).values()];
  const enquiry = directory?.enquiries.find((e) => e.id === lead);
  const options =
    directory?.enquiries.filter(
      (e) => !["Closed", "Booked"].includes(e.status),
    ) ?? [];
  function close() {
    show(false);
    result(undefined);
    say("");
  }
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
        reload((v) => v + 1);
        return;
      }
      if (!r.ok) throw Error();
      if (confirming) {
        confirmed((await r.json()).id);
        close();
        window.scrollTo(0, 0);
        pick(start.slice(0, 10));
        filterBy("");
        reload((v) => v + 1);
        say("Booking confirmed for all selected spaces.");
      } else {
        const hits = await r.json();
        setCheck(undefined);
        if (!hits.length && lead) await checkPrice(lead);
        result(hits);
      }
    } catch {
      result(undefined);
      say("Could not verify the reservation. Refresh before retrying.");
    } finally {
      wait(false);
    }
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
      {confirmedId && !form && (
        <div className="bookingGuide">
          <strong>Next, prepare the event</strong>
          <p>Assign tasks and reserve equipment for this booking.</p>
          <button className="primary" onClick={() => view(confirmedId)}>
            Open confirmed booking
          </button>
        </div>
      )}
      {form ? (
        <section className="card single">
          <small>AVAILABILITY · INDIA TIME</small>
          <h2>{enquiry ? "Booking review" : "Check spaces"}</h2>
          {enquiry && (
            <p>
              {
                directory?.customers.find((c) => c.id === enquiry.customer_id)
                  ?.name
              }{" "}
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
                    {
                      directory?.customers.find((c) => c.id === e.customer_id)
                        ?.name
                    }{" "}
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
                onChange={(e) => from(e.target.value)}
              />
            </label>
            <label>
              End date and time
              <input
                type="datetime-local"
                value={end}
                onChange={(e) => to(e.target.value)}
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
                      choose(
                        e.target.checked
                          ? [...spaces, h.id]
                          : spaces.filter((id) => id !== h.id),
                      )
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
      ) : (
        <>
          <div className="row bar">
            <h2>Booking calendar</h2>
            <button onClick={newBooking}>New booking</button>
            <button
              className="primary"
              disabled={!directory || busy}
              onClick={() => {
                changeLead("");
                show(true);
              }}
            >
              <Plus />
              Check availability
            </button>
          </div>
          <section className="card">
            <div className="row bar">
              <div className="row">
                <button
                  aria-label="Previous month"
                  onClick={() => pick(monthShift(day, -1))}
                >
                  <ChevronLeft />
                </button>
                <h2>
                  {new Date(first).toLocaleDateString("en-GB", {
                    month: "long",
                    year: "numeric",
                    timeZone: "UTC",
                  })}
                </h2>
                <button aria-label="Next month" onClick={() => pick(next)}>
                  <ChevronRight />
                </button>
              </div>
              <div className="row">
                <button onClick={() => pick(today())}>Today</button>
                <button
                  disabled={busy}
                  onClick={() => {
                    say("");
                    reload((v) => v + 1);
                  }}
                >
                  Refresh
                </button>
              </div>
            </div>
            <div className="tools">
              <select
                aria-label="Filter spaces"
                value={filter}
                onChange={(e) => filterBy(e.target.value)}
              >
                <option value="">All spaces</option>
                {inventory.halls.map((h) => (
                  <option key={h.id} value={h.id}>
                    {name(h.id)}
                  </option>
                ))}
              </select>
              <input
                aria-label="Jump to date"
                type="date"
                value={day}
                onChange={(e) => {
                  if (e.target.value) pick(e.target.value);
                }}
              />
            </div>
            {rows ? (
              <>
                <div className="month">
                  {["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map(
                    (d) => (
                      <small key={d}>{d}</small>
                    ),
                  )}
                  {days.map((d, i) => {
                    const count = new Set(dateRows(d).map((r) => r.id)).size;
                    return (
                      <button
                        key={d}
                        aria-label={
                          fmt(d) +
                          ", " +
                          count +
                          (count === 1 ? " booking" : " bookings")
                        }
                        aria-pressed={day === d}
                        className={count ? "marked" : ""}
                        style={
                          i === 0
                            ? {
                                gridColumnStart:
                                  ((new Date(first).getUTCDay() + 6) % 7) + 1,
                              }
                            : undefined
                        }
                        onClick={() => pick(d)}
                      >
                        {Number(d.slice(-2))}
                        {count > 0 && <span>{count} booked</span>}
                      </button>
                    );
                  })}
                </div>
                <p className="calendarKey">Dates with bookings · India time</p>
                <h2 style={{ margin: "22px 0 12px" }}>{fmt(day)}</h2>
                {!visible.length && (
                  <p>No confirmed bookings for this selection.</p>
                )}
                {visible.map((r) => (
                  <article className="entryCard" key={r.id}>
                    <div className="row">
                      <h2>{r.event_name}</h2>
                      <strong>{r.stage || "Confirmed"}</strong>
                    </div>
                    <p>
                      {r.customer} · {r.guests} guests
                    </p>
                    <p>
                      {fmt(r.starts)} → {fmt(r.ends)}
                    </p>
                    <p>
                      {rows
                        .filter((x) => x.id === r.id)
                        .map((x) => name(x.hall_id))
                        .join(", ")}
                    </p>
                    <button className="primary" onClick={() => view(r.id)}>
                      View booking
                    </button>
                    {(!r.stage ||
                      ["Confirmed", "Preparing"].includes(r.stage)) && (
                      <button disabled={busy} onClick={() => cancel(r)}>
                        Cancel booking
                      </button>
                    )}
                  </article>
                ))}
              </>
            ) : (
              <p>Loading calendar…</p>
            )}
          </section>
        </>
      )}
    </div>
  );
}
