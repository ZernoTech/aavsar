import { ChevronLeft, ChevronRight } from "lucide-react";
import { eventDate as fmt, monthShift, today } from "../dates";
import type { Inventory } from "../venues/model";
import { calendarDays, type EventRow } from "./reservations";

type MonthProps = {
  inventory: Inventory;
  rows?: EventRow[];
  day: string;
  filter: string;
  busy: boolean;
  name: (id: string) => string;
  pick: (day: string) => void;
  filterBy: (id: string) => void;
  view: (id: string) => void;
  cancel: (row: EventRow) => void;
  refresh: () => void;
};

export function CalendarMonth({
  inventory, rows, day, filter, busy, name, pick, filterBy, view, cancel, refresh,
}: MonthProps) {
  const first = monthShift(day, 0),
    next = monthShift(day, 1);
  const { days, spaces } = calendarDays(first, next, rows ?? [], filter);
  const visible = Array.from(days.get(day)?.values() ?? []);
  return (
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
            onClick={refresh}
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
            {Array.from(days, ([d, bookings], i) => {
              const count = bookings.size;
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
                {spaces.get(r.id)?.map(name).join(", ")}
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
  );
}
