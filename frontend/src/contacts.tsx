import { useEffect, useState, type FormEvent } from "react";
import { Plus, ArrowRight } from "lucide-react";
import { Quotes } from "./quotes";
import { spaceLabels, type Inventory } from "./venues/model";
import { ContactEditor } from "./contacts/ContactEditor";
import { EnquiryCard } from "./contacts/EnquiryCard";
import {
  indexDirectory, readDirectory, saveContact, statuses,
  type Customer, type Directory, type Editor, type Enquiry,
} from "./contacts/directory";
import { today } from "./dates";

export function Contacts({
  starting = false,
  inventory,
  schedule,
}: {
  starting?: boolean;
  inventory?: Inventory;
  schedule: (id: string) => void;
}) {
  const [data, set] = useState<Directory>();
  const [quote, setQuote] = useState("");
  const [edit, open] = useState<Editor>();
  const [tab, select] = useState(starting ? "Enquiries" : "Customers");
  const [search, query] = useState("");
  const [filter, choose] = useState("");
  const [person, focusPerson] = useState("");
  const [message, say] = useState("");
  const [busy, wait] = useState(false);
  async function load() {
    set(await readDirectory());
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
  }
  async function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!edit || busy) return;
    const form = new FormData(e.currentTarget);
    wait(true);
    say("");
    let saved = false;
    try {
      const res = await saveContact(edit, form);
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
  const { customer, linked } = indexDirectory(data);
  const labels = spaceLabels(inventory);
  const roomName = (id: string) => labels.get(id) ?? "Space unavailable";
  const currentDay = today();
  const due = (e: Enquiry) =>
    e.follow_up && e.follow_up <= currentDay && e.status !== "Closed";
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
        <ContactEditor
          edit={edit}
          customerName={edit.type === "enquiries" ? customer(edit.customerId)?.name : undefined}
          inventory={inventory}
          selected={edit.type === "enquiries" && edit.item ? linked(edit.item.id) : []}
          roomName={roomName}
          busy={busy}
          save={save}
          back={() => show()}
        />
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
                <EnquiryCard
                  key={e.id}
                  enquiry={e}
                  customer={customer(e.customer_id)}
                  spaces={linked(e.id).map(roomName)}
                  overdue={Boolean(due(e))}
                  schedule={schedule}
                  quotation={id => {
                    setQuote(id);
                    window.scrollTo(0, 0);
                  }}
                  edit={() => show({ type: "enquiries", customerId: e.customer_id, item: e })}
                />
              ))}
            </>
          )}
        </>
      )}
    </div>
  );
}
