import { EquipmentPicker } from "./equipment";
import { useState, useEffect, type FormEvent } from "react";
import { ArrowLeft, ArrowRight, CalendarDays } from "lucide-react";
import { Quotes } from "./quotes";

const stages = [
  "Confirmed",
  "Preparing",
  "In progress",
  "Completed",
  "Closed",
  "Cancelled",
];
type Booking = {
  id: string;
  enquiry_id: string;
  event_name: string;
  customer: string;
  phone: string;
  guests: number;
  spaces: string;
  starts: string;
  ends: string;
  stage: string;
  currency: string | null;
  agreed: number | null;
  paid: number;
};
type Task = {
  id: string;
  booking_id: string;
  title: string;
  assignee: string;
  staff_id: string | null;
  due_on: string | null;
  completed_at: string | null;
  timeline?: string | null;
  done: boolean;
};
export function TaskHistory({ task }: { task: Task }) {
  const events: { actor: string; label: string; done: boolean; at: string }[] =
    JSON.parse(task.timeline || "[]");
  const time = (at: string) =>
    new Date(at).toLocaleString("en-IN", { timeZone: "Asia/Kolkata" }) + " IST";
  if (!events.length)
    return task.done ? (
      <p>
        Completed {task.completed_at && time(task.completed_at)} · Person not
        recorded
      </p>
    ) : null;
  return (
    <details>
      <summary>
        Task history · {events[0].done ? "Completed" : "Reopened"} by{" "}
        {events[0].label}
      </summary>
      {events.map((event, i) => (
        <p key={i}>
          {event.done ? "Completed" : "Reopened"} by {event.label} · #
          {event.actor.slice(0, 6)} · {time(event.at)}
        </p>
      ))}
    </details>
  );
}
type Stock = {
  booking_id: string;
  item_id: string;
  name: string;
  quantity: number;
  issued_at: string | null;
  settled_at: string | null;
  released_at: string | null;
  returned: number;
  damaged: number;
  missing: number;
  consumed: number;
};
export type Member = {
  login_id: string | null;
  access_state: string | null;
  id: string;
  name: string;
  job: string;
  phone: string;
  active: boolean;
};
export function StaffOptions({ team }: { team: Member[] }) {
  return (
    <>
      <option value="">Select staff</option>
      {team
        .filter((m) => m.active)
        .map((m) => (
          <option key={m.id} value={m.id}>
            {m.name} · {m.job} · #{m.id.slice(0, 6)}
          </option>
        ))}
    </>
  );
}
export type Data = {
  staff: Member[];
  bookings: Booking[];
  tasks: Task[];
  items: { id: string; name: string; quantity: number }[];
  stock: Stock[];
  history: {
    booking_id: string;
    stage: string;
    changed_at: string;
    actor_name?: string;
    staff_actor?: string;
  }[];
};
const money = (b: Booking, n: number) =>
  b.currency
    ? new Intl.NumberFormat("en-IN", {
        style: "currency",
        currency: b.currency,
        currencyDisplay: "code",
      }).format(n)
    : "No agreed quote";
const date = (d: string) =>
  new Date(d.slice(0, 10) + "T12:00").toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
  }) +
  " · " +
  d.slice(11);
function row(b: Booking) {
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
  const [data, set] = useState<Data>();
  const [id, open] = useState(initialId);
  const [query, search] = useState("");
  const [filter, select] = useState("");
  const [busy, wait] = useState(false);
  const [msg, say] = useState("");
  const [quote, show] = useState<boolean | "payment">(false);
  async function load() {
    const r = await fetch("/api/bookings", { cache: "no-store" });
    if (!r.ok) throw Error();
    set(await r.json());
  }
  function refresh() {
    say("");
    load().catch(() =>
      say("Unable to load bookings. Check your connection and sign-in."),
    );
  }
  useEffect(refresh, []);
  async function write(
    path: string,
    body: object,
    form?: HTMLFormElement,
    method = "POST",
  ) {
    wait(true);
    say("");
    try {
      const { token } = await (await fetch("/api/auth/csrf")).json();
      const r = await fetch("/api" + path, {
        method,
        headers: { "Content-Type": "application/json", "X-CSRF-TOKEN": token },
        body: JSON.stringify(body),
      });
      if (!r.ok) {
        say(
          r.status === 409
            ? path.endsWith("/reserve")
              ? "Insufficient stock for these dates or this item is already reserved."
              : path.endsWith("/return")
                ? "All four quantities must add up to the issued quantity."
                : path.endsWith("/issue")
                  ? "Not enough stock is physically available. Check other outstanding issues."
                  : path.endsWith("/items")
                    ? "That item already exists."
                    : "Booking changed or requirements are incomplete. Refresh and check the record."
            : "Unable to save. Check the fields and your access.",
        );
        window.scrollTo(0, 0);
        return;
      }
      await load();
      form?.reset();
      say("Booking records updated.");
    } catch {
      say("Connection interrupted. Refresh before trying again.");
    } finally {
      wait(false);
    }
  }
  function submit(e: FormEvent<HTMLFormElement>, path: string) {
    e.preventDefault();
    const f = e.currentTarget;
    const values: Record<string, FormDataEntryValue | number> =
      Object.fromEntries(new FormData(f));
    for (const field of f.querySelectorAll<HTMLInputElement>(
      'input[type="number"]',
    )) {
      values[field.name] = field.valueAsNumber;
    }
    if (values.dueOn === "") delete values.dueOn;
    void write(path, values, f);
  }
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
            {row(x)}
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
  const path = "/bookings/" + id;
  const index = stages.indexOf(b.stage);
  const tasks = data.tasks.filter((t) => t.booking_id === id);
  const stock = data.stock.filter((s) => s.booking_id === id && !s.released_at);
  const pending = stock.some((s) => s.issued_at && !s.settled_at);
  const reasons: string[] = [];
  if (index === 1) {
    if (tasks.some((t) => !t.done)) reasons.push("Finish preparation tasks.");
    if (stock.some((s) => !s.issued_at))
      reasons.push("Issue or release reserved items.");
  }
  if (index === 3) {
    if (pending) reasons.push("Reconcile issued equipment.");
    if (b.agreed === null) reasons.push("Record an agreed quotation.");
    else if (b.agreed !== b.paid)
      reasons.push("Collect the remaining balance.");
  }
  const next = stages[index + 1];
  return (
    <section className="contacts bookings">
      {bar}
      {message}
      <article className="card record">
        {row(b)}
        <div className="steps">
          {data.history
            .filter((h) => h.booking_id === id)
            .map((h) => (
              <div key={h.stage}>
                <strong>{h.stage}</strong>
                {h.staff_actor && (
                  <p>
                    By {h.actor_name} · #{h.staff_actor.slice(0, 6)}
                  </p>
                )}
                <p>
                  {new Date(h.changed_at).toLocaleString("en-IN", {
                    timeZone: "Asia/Kolkata",
                  })}
                </p>
              </div>
            ))}
        </div>
        {index < 4 && (
          <div className="bookingGuide">
            <strong>
              {
                [
                  "Prepare the event",
                  "Finish preparation",
                  "Event in progress",
                  "Settle the booking",
                ][index]
              }
            </strong>
            <p>
              {tasks.filter((t) => t.done).length} of {tasks.length} tasks
              complete ·{" "}
              {stock.filter((s) => s.issued_at && !s.settled_at).length} item
              types still issued
            </p>
            <div className="bookingActions">
              {index < 2 && <a href="#preparation">Assign tasks</a>}
              <a href="#equipment">
                {index < 2 ? "Reserve or issue equipment" : "Check returns"}
              </a>
              {b.agreed !== null && b.paid < b.agreed && (
                <button
                  onClick={() => {
                    show("payment");
                    window.scrollTo(0, 0);
                  }}
                >
                  Collect balance · {money(b, b.agreed - b.paid)}
                </button>
              )}
            </div>
          </div>
        )}
        {reasons.map((r) => (
          <p key={r}>{r}</p>
        ))}
        <div className="row">
          {index < 4 && (
            <button
              className="primary"
              disabled={busy || !!reasons.length}
              onClick={() => {
                if (
                  window.confirm(
                    "Move " +
                      b.event_name +
                      " to " +
                      next +
                      "? This stage change cannot be undone.",
                  )
                )
                  void write(path + "/stage", { stage: next });
              }}
            >
              {
                [
                  "Start preparation",
                  "Start event",
                  "Complete event",
                  "Close booking",
                ][index]
              }
              <ArrowRight />
            </button>
          )}
          {index < 2 && (
            <button
              disabled={pending || busy}
              onClick={() => {
                if (
                  window.confirm(
                    "Cancel this booking and release all reserved spaces and unissued stock? Payments are not refunded.",
                  )
                )
                  void write("/calendar/" + id + "/cancel", {});
              }}
            >
              Cancel booking
            </button>
          )}
        </div>
      </article>
      <article className="card record">
        <h2>Enquiry finances</h2>
        {b.agreed === null ? (
          <p>Agreement pending</p>
        ) : (
          <div className="row">
            <p>Agreed · {money(b, b.agreed)}</p>
            <p>Paid · {money(b, b.paid)}</p>
            <strong>Balance · {money(b, b.agreed - b.paid)}</strong>
          </div>
        )}
        {index === 5 && (
          <p>
            Cancellation released the spaces. Review any payments separately.
          </p>
        )}
        <button disabled={busy} onClick={() => show(true)}>
          Quotation & receipts <ArrowRight />
        </button>
      </article>
      <article className="card record">
        <div className="row">
          <h2 id="preparation">Preparation tasks</h2>
          <button onClick={staffPage}>Manage staff & assignments</button>
        </div>
        {!tasks.length && <p>No tasks assigned.</p>}
        {tasks.map((t) => (
          <div key={t.id}>
            <label className="task">
              <input
                type="checkbox"
                checked={t.done}
                disabled={busy || index > 1}
                onChange={() =>
                  window.confirm(
                    (t.done ? "Reopen " : "Complete ") +
                      t.title +
                      " for " +
                      t.assignee +
                      "?",
                  ) &&
                  write(
                    path + "/tasks/" + t.id + "?done=" + !t.done,
                    {},
                    undefined,
                    "PUT",
                  )
                }
              />
              {t.title} · {t.assignee}
              {t.due_on && " · Due " + t.due_on}
            </label>
            <TaskHistory task={t} />
          </div>
        ))}
        {index < 2 && (
          <form className="tools" onSubmit={(e) => submit(e, path + "/tasks")}>
            <input
              required
              aria-label="Task"
              name="title"
              placeholder="Task description"
              maxLength={160}
            />
            <select required aria-label="Assigned to" name="staffId">
              <StaffOptions team={data?.staff ?? []} />
            </select>
            <label>
              Due date (optional)
              <input type="date" name="dueOn" />
            </label>
            {data?.staff?.some((m) => m.active) ? (
              <button disabled={busy}>Add task</button>
            ) : (
              <button type="button" onClick={staffPage}>
                Add staff first
              </button>
            )}
          </form>
        )}
      </article>
      <article className="card record">
        <h2 id="equipment">Equipment & supplies</h2>
        {!stock.length && <p>No items allocated.</p>}
        {index < 2 && (
          <EquipmentPicker
            key={id}
            busy={busy}
            items={data.items}
            allocated={stock.map((s) => s.item_id)}
            save={(e, reserve) =>
              submit(e, reserve ? path + "/reserve" : "/bookings/items")
            }
          />
        )}
        {stock.map((s) => {
          const prefix = path + "/stock/" + s.item_id;
          return (
            <section className="allocation" key={s.item_id}>
              <div className="row">
                <b>
                  {s.name} × {s.quantity}
                </b>
                <strong>
                  {s.settled_at
                    ? "Reconciled"
                    : s.issued_at
                      ? "Issued"
                      : "Reserved"}
                </strong>
              </div>
              {s.settled_at ? (
                <p>
                  {s.returned} returned · {s.damaged} damaged · {s.missing}{" "}
                  missing · {s.consumed} consumed
                </p>
              ) : s.issued_at ? (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (
                      window.confirm(
                        "Finish reconciling this item? Damaged, missing and consumed quantities reduce usable stock.",
                      )
                    )
                      submit(e, prefix + "/return");
                  }}
                >
                  <div className="counts">
                    {["returned", "damaged", "missing", "consumed"].map(
                      (key) => (
                        <label key={key}>
                          {key}
                          <input
                            required
                            type="number"
                            min={0}
                            max={s.quantity}
                            name={key}
                            defaultValue={0}
                          />
                        </label>
                      ),
                    )}
                  </div>
                  <button disabled={busy}>Reconcile item</button>
                </form>
              ) : (
                <div className="row">
                  {index === 1 && (
                    <button
                      disabled={busy}
                      onClick={() => write(prefix + "/issue", {})}
                    >
                      Issue equipment
                    </button>
                  )}
                  <button
                    disabled={busy}
                    onClick={() => write(prefix + "/release", {})}
                  >
                    Release reservation
                  </button>
                </div>
              )}
            </section>
          );
        })}
      </article>
    </section>
  );
}
