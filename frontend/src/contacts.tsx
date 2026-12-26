import { useEffect, useState, type FormEvent } from "react";
import { Plus, ArrowRight } from "lucide-react";
import { Quotes } from "./quotes";
import type { Inventory } from "./venues";

type Customer = { id: string; name: string; phone: string; email: string };
type Enquiry = {
  id: string;
  customer_id: string;
  event_name: string;
  start_date: string;
  end_date: string;
  status: string;
  follow_up: string | null;
  guests: number;
  source: string;
  notes: string;
};
type Data = {
  customers: Customer[];
  enquiries: Enquiry[];
  spaces: { enquiry_id: string; hall_id: string }[];
};
type Editor =
  | { type: "customers"; item?: Customer }
  | { type: "enquiries"; customerId: string; item?: Enquiry };
const statuses = ["New", "Contacted", "Negotiating", "Closed"];
const sources = ["Walk-in", "Phone", "WhatsApp", "Referral", "Other"];
const pretty = (date: string) =>
  new Date(date + "T12:00").toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
const today = () =>
  new Date().toLocaleDateString("sv-SE", { timeZone: "Asia/Kolkata" });

export function Contacts({
  starting = false,
  inventory,
  schedule,
}: {
  starting?: boolean;
  inventory?: Inventory;
  schedule: (id: string) => void;
}) {
  const [data, set] = useState<Data>();
  const [quote, setQuote] = useState("");
  const [edit, open] = useState<Editor>();
  const [tab, select] = useState(starting ? "Enquiries" : "Customers");
  const [search, query] = useState("");
  const [filter, choose] = useState("");
  const [person, focusPerson] = useState("");
  const [message, say] = useState("");
  const [busy, wait] = useState(false);
  const [start, begin] = useState("");
  const [status, stage] = useState("New");
  async function load() {
    const response = await fetch("/api/contacts", { cache: "no-store" });
    if (!response.ok) throw Error();
    set(await response.json());
  }
  useEffect(() => {
    load().catch(() => say("Could not load contacts. Refresh to retry."));
  }, []);
  function switchTab(name: string) {
    select(name);
    query("");
    choose("");
    focusPerson("");
    say("");
    open(undefined);
  }
  function show(next?: Editor) {
    window.scrollTo(0, 0);
    open(next);
    say("");
    if (next?.type === "enquiries") {
      begin(next.item?.start_date ?? "");
      stage(next.item?.status ?? "New");
    }
  }
  async function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!edit || busy) return;
    const form = new FormData(e.currentTarget);
    const value = (key: string) => String(form.get(key) ?? "").trim();
    const body =
      edit.type === "customers"
        ? { name: value("name"), email: value("email"), phone: value("phone") }
        : {
            customerId: edit.customerId,
            event: value("event"),
            start,
            end: value("end"),
            guests: Number(value("guests")),
            source: value("source"),
            status,
            followUp: value("followUp") || null,
            notes: value("notes"),
            spaces: form.getAll("spaces"),
          };
    wait(true);
    say("");
    let saved = false;
    try {
      const token = await (await fetch("/api/auth/csrf")).json();
      const res = await fetch(
        "/api/contacts/" + edit.type + (edit.item ? "/" + edit.item.id : ""),
        {
          method: edit.item ? "PUT" : "POST",
          headers: {
            "Content-Type": "application/json",
            "X-CSRF-TOKEN": token.token,
          },
          body: JSON.stringify(body),
        },
      );
      if (!res.ok) {
        say(
          res.status === 409
            ? "A customer with this name and phone already exists. Search your contacts."
            : res.status === 400
              ? "Check the dates, phone and required fields."
              : "Could not save. Check access and refresh.",
        );
        return;
      }
      saved = true;
      const result = edit.item ? null : await res.json();
      await load();
      switchTab(edit.type === "customers" ? "Customers" : "Enquiries");
      if (edit.type === "enquiries") {
        focusPerson(edit.customerId);
        window.scrollTo(0, 0);
      }
      if (edit.type === "customers" && result) {
        show({ type: "enquiries", customerId: result.id });
        say("Customer saved. Add an enquiry now or return to the list.");
      } else
        say(
          edit.type === "customers"
            ? "Customer updated."
            : "Enquiry saved. Check availability to start the booking.",
        );
    } catch {
      say(
        saved
          ? "Saved. Refresh to reload the list."
          : "Connection interrupted. Refresh before retrying.",
      );
      if (saved) open(undefined);
    } finally {
      wait(false);
    }
  }
  if (!data) return <p role="status">{message || "Loading contacts…"}</p>;
  const customer = (id: string) => data.customers.find((c) => c.id === id);
  const linked = (id?: string) =>
    data.spaces.filter((s) => s.enquiry_id === id).map((s) => s.hall_id);
  const room = (id: string) => inventory?.halls.find((h) => h.id === id);
  const roomName = (id: string) => {
    const h = room(id);
    return h
      ? inventory?.venues.find((v) => v.id === h.venue_id)?.name +
          " · " +
          h.name +
          (h.active ? "" : " (archived)")
      : "Space unavailable";
  };
  const due = (e: Enquiry) =>
    e.follow_up && e.follow_up <= today() && e.status !== "Closed";
  const matches = (c?: Customer, event = "") =>
    [c?.name, c?.phone, c?.email, event]
      .join(" ")
      .toLowerCase()
      .includes(search.trim().toLowerCase());
  const customers = data.customers.filter((c) => matches(c));
  const leads = data.enquiries.filter(
    (e) =>
      (!person || person === e.customer_id) &&
      matches(customer(e.customer_id), e.event_name) &&
      (!filter || e.status === filter) &&
      (tab !== "Follow-ups" || (e.follow_up && e.status !== "Closed")),
  );
  const current = edit?.type === "enquiries" ? edit.item : undefined;
  const selected = linked(current?.id);
  const available =
    inventory?.halls.filter((h) => h.active || selected.includes(h.id)) ?? [];
  if (quote)
    return (
      <Quotes
        enquiry={quote}
        schedule={
          data.enquiries.some((e) => e.id === quote && e.status === "Booked")
            ? undefined
            : () => schedule(quote)
        }
        back={() => {
          setQuote("");
          load().catch(() => say("Refresh to update enquiries."));
        }}
      />
    );
  return (
    <div className="contacts">
      {message && <p role="status">{message}</p>}
      {edit ? (
        <form className="card single" onSubmit={save}>
          <small>
            {edit.type === "customers"
              ? "CUSTOMER DETAILS"
              : customer(edit.customerId)?.name}
          </small>
          <h2>
            {edit.item ? "Edit" : "New"}{" "}
            {edit.type === "customers" ? "customer" : "enquiry"}
          </h2>
          {edit.type === "customers" ? (
            <>
              <label>
                Customer name
                <input
                  required
                  name="name"
                  maxLength={150}
                  defaultValue={edit.item?.name}
                />
              </label>
              <label>
                Phone number
                <input
                  type="tel"
                  required
                  name="phone"
                  maxLength={30}
                  minLength={7}
                  defaultValue={edit.item?.phone}
                />
              </label>
              <label>
                Email (optional)
                <input
                  name="email"
                  type="email"
                  maxLength={254}
                  defaultValue={edit.item?.email}
                />
              </label>
            </>
          ) : (
            <>
              <p>
                Enquiries record preferences only. Check availability before
                confirming a booking.
              </p>
              <label>
                Event name
                <input
                  required
                  maxLength={150}
                  name="event"
                  autoComplete="off"
                  placeholder="e.g. Wedding reception"
                  defaultValue={current?.event_name}
                />
              </label>
              <div className="pair">
                <label>
                  Start date
                  <input
                    type="date"
                    required
                    value={start}
                    onChange={(e) => begin(e.target.value)}
                  />
                </label>
                <label>
                  End date
                  <input
                    type="date"
                    required
                    name="end"
                    min={start}
                    defaultValue={current?.end_date}
                  />
                </label>
              </div>
              <label>
                Expected guests
                <input
                  required
                  name="guests"
                  type="number"
                  min={1}
                  max={1000000}
                  defaultValue={current?.guests}
                />
              </label>
              <fieldset className="facilities">
                <legend>Preferred spaces (optional)</legend>
                {available.length === 0 && <p>No active spaces to select.</p>}
                {available.map((h) => (
                  <label key={h.id}>
                    <input
                      type="checkbox"
                      name="spaces"
                      value={h.id}
                      defaultChecked={selected.includes(h.id)}
                    />
                    {roomName(h.id)} · {h.capacity} guests
                  </label>
                ))}
              </fieldset>
              <div className="pair">
                <label>
                  Source
                  <select name="source" defaultValue={current?.source}>
                    {sources.map((s) => (
                      <option key={s}>{s}</option>
                    ))}
                  </select>
                </label>
                <label>
                  Status
                  <select
                    value={status}
                    onChange={(e) => stage(e.target.value)}
                  >
                    {statuses.map((s) => (
                      <option key={s}>{s}</option>
                    ))}
                  </select>
                </label>
              </div>
              {status !== "Closed" ? (
                <label>
                  Next follow-up
                  <input
                    type="date"
                    name="followUp"
                    defaultValue={current?.follow_up ?? ""}
                  />
                </label>
              ) : (
                <p>Closing clears the next follow-up.</p>
              )}
              <label>
                Notes
                <textarea
                  name="notes"
                  rows={3}
                  maxLength={3000}
                  defaultValue={current?.notes}
                />
              </label>
            </>
          )}
          <div className="row">
            <button
              className="primary"
              disabled={busy || (edit.type === "enquiries" && !inventory)}
            >
              {busy
                ? "Saving…"
                : edit.type === "customers"
                  ? "Save customer"
                  : "Save enquiry"}
            </button>
            <button type="button" disabled={busy} onClick={() => show()}>
              Back to list
            </button>
          </div>
        </form>
      ) : (
        <>
          <div className="row">
            <h2>Customers & enquiries</h2>
            <button
              className="primary"
              onClick={() => show({ type: "customers" })}
            >
              <Plus />
              Add customer
            </button>
          </div>
          {starting && (
            <div className="bookingGuide">
              <strong>Start with a customer enquiry</strong>
              <p>
                Choose an open enquiry below. For a returning customer, find
                their name and select New enquiry. For a first visit, select Add
                customer.
              </p>
              <div className="bookingActions">
                <button onClick={() => switchTab("Customers")}>
                  Find customer
                </button>
                <button onClick={() => switchTab("Enquiries")}>
                  Find enquiry
                </button>
              </div>
            </div>
          )}
          <div className="tabs">
            {["Customers", "Enquiries", "Follow-ups"].map((name) => (
              <button
                key={name}
                aria-pressed={tab === name}
                onClick={() => switchTab(name)}
              >
                {name}
                {name === "Follow-ups"
                  ? " (" + data.enquiries.filter(due).length + ")"
                  : ""}
              </button>
            ))}
          </div>
          <div className="tools">
            <input
              type="search"
              aria-label="Search contacts"
              placeholder="Search by name, phone, email or event"
              value={search}
              onChange={(e) => query(e.target.value)}
            />
            {tab !== "Customers" && (
              <select
                aria-label="Filter status"
                value={filter}
                onChange={(e) => choose(e.target.value)}
              >
                <option value="">All statuses</option>
                {[...statuses, "Booked"]
                  .filter(
                    (s) =>
                      tab === "Enquiries" || !["Closed", "Booked"].includes(s),
                  )
                  .map((s) => (
                    <option key={s}>{s}</option>
                  ))}
              </select>
            )}
          </div>
          {tab === "Customers" ? (
            <>
              {!customers.length && (
                <p>
                  {search
                    ? "No matching customers."
                    : "Add a customer to record your first enquiry."}
                </p>
              )}
              {customers.map((c) => (
                <section key={c.id} className="record card">
                  <div className="row">
                    <h2>{c.name}</h2>
                    <button
                      onClick={() => show({ type: "customers", item: c })}
                    >
                      Edit customer
                    </button>
                  </div>
                  <p>
                    <a href={"tel:" + c.phone}>{c.phone}</a> {c.email}
                  </p>
                  <div className="bookingActions">
                    <button
                      onClick={() => {
                        switchTab("Enquiries");
                        focusPerson(c.id);
                      }}
                    >
                      View enquiries
                    </button>
                    <button
                      className="primary"
                      onClick={() =>
                        show({ type: "enquiries", customerId: c.id })
                      }
                    >
                      New enquiry <ArrowRight />
                    </button>
                  </div>
                </section>
              ))}
            </>
          ) : (
            <>
              {person && (
                <div className="row">
                  <strong>{customer(person)?.name}</strong>
                  <button onClick={() => focusPerson("")}>
                    Show all customers
                  </button>
                </div>
              )}
              {tab === "Follow-ups" && (
                <p>
                  The count shows follow-ups due today or overdue in India.
                  Upcoming calls are listed below them.
                </p>
              )}
              {!leads.length && (
                <p>No matching records. Start a new enquiry from Customers.</p>
              )}
              {leads.map((e) => (
                <section className="record card" key={e.id}>
                  <div className="row">
                    <h2>
                      {customer(e.customer_id)?.name} · {e.event_name}
                    </h2>
                    <strong>{e.status}</strong>
                  </div>
                  <p>
                    <a href={"tel:" + customer(e.customer_id)?.phone}>
                      {customer(e.customer_id)?.phone}
                    </a>{" "}
                    · {e.source}
                  </p>
                  <p>
                    {pretty(e.start_date)} – {pretty(e.end_date)} · {e.guests}{" "}
                    guests
                  </p>
                  <p>{linked(e.id).map(roomName).join(", ")}</p>
                  <p>{e.notes}</p>
                  {e.follow_up && (
                    <p>
                      <strong className={due(e) ? "due" : ""}>
                        Follow up {pretty(e.follow_up)}
                      </strong>
                    </p>
                  )}
                  <div className="bookingActions">
                    {e.status !== "Closed" && e.status !== "Booked" && (
                      <button
                        className="primary"
                        onClick={() => schedule(e.id)}
                      >
                        Check availability
                      </button>
                    )}
                    <button
                      onClick={() => {
                        setQuote(e.id);
                        window.scrollTo(0, 0);
                      }}
                    >
                      Quotations
                    </button>
                    {e.status !== "Booked" && (
                      <button
                        onClick={() =>
                          show({
                            type: "enquiries",
                            customerId: e.customer_id,
                            item: e,
                          })
                        }
                      >
                        Edit enquiry
                      </button>
                    )}
                  </div>
                </section>
              ))}
            </>
          )}
        </>
      )}
    </div>
  );
}
