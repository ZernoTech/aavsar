import { useEffect, useState } from "react";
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
  inventory,
  initial,
}: {
  inventory: Inventory;
  initial: string;
}) {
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
      if (r.status === 412) {
        say(
          "Open Customers → Enquiries → Quotations. Mark the quote agreed and record the advance before confirming.",
        );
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
        close();
        pick(start.slice(0, 10));
        filterBy("");
        reload((v) => v + 1);
        say("Booking confirmed for all selected spaces.");
      } else result(await r.json());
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
  return (
    <div className="calendar contacts">
      {message && <p role="status">{message}</p>}
      {form ? (
        <section className="card single">
          <small>AVAILABILITY · INDIA TIME</small>
          <h2>Check spaces</h2>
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
              One continuous reservation, including nights. For a full final
              day, end at midnight the next day.
            </p>
            <fieldset className="facilities">
              <legend>Spaces</legend>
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
            {conflicts?.length === 0 && enquiry && options.includes(enquiry) ? (
              <button
                disabled={busy}
                className="primary"
                onClick={() => submit(true)}
              >
                Confirm booking
              </button>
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
