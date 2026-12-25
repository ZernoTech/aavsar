import { useEffect, useState, type FormEvent } from "react";
import type { Data } from "./bookings";

type Receipt = {
  item_id: string;
  reference: string;
  quantity: number;
  received_at: string;
};
export function Inventory({ view }: { view: (id: string) => void }) {
  const [data, set] = useState<Data>();
  const [deliveries, receive] = useState<Receipt[]>([]);
  const [query, search] = useState("");
  const [msg, say] = useState("");
  const [busy, wait] = useState(false);
  const [start, from] = useState("");
  const [end, to] = useState("");
  async function load() {
    const [records, receipts] = await Promise.all(
      ["/api/bookings", "/api/bookings/receipts"].map(async (path) => {
        const r = await fetch(path, { cache: "no-store" });
        if (!r.ok) throw Error();
        return r.json();
      }),
    );
    set(records);
    receive(receipts);
  }
  function refresh() {
    say("");
    load().catch(() =>
      say("Could not refresh inventory. Check your sign-in and try again."),
    );
  }
  useEffect(refresh, []);
  async function save(e: FormEvent<HTMLFormElement>, id?: string) {
    e.preventDefault();
    const form = e.currentTarget;
    const fields = new FormData(form);
    const quantity = Number(fields.get("quantity"));
    wait(true);
    try {
      const { token } = await (await fetch("/api/auth/csrf")).json();
      const r = await fetch(
        "/api/bookings/items" + (id ? "/" + id + "/receive" : ""),
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "X-CSRF-TOKEN": token,
          },
          body: JSON.stringify({ ...Object.fromEntries(fields), quantity }),
        },
      );
      if (!r.ok) {
        say(
          r.status === 409
            ? id
              ? "Check for a duplicate delivery reference or stale item."
              : "That item already exists. Use Receive stock instead."
            : "Check the fields and your sign-in.",
        );
        return;
      }
      form.reset();
      search("");
      say(id ? "Stock received." : "Item added.");
      await load();
    } catch {
      say("Refresh and check the stock history before retrying.");
    } finally {
      wait(false);
    }
  }
  const items = data?.items.filter((i) =>
    i.name.toLowerCase().includes(query.trim().toLowerCase()),
  );
  const events = new Map(data?.bookings.map((b) => [b.id, b]));
  const range = start && end && end > start;
  return (
    <section className="contacts bookings">
      <div className="row">
        <h2>Stock register</h2>
        <button disabled={busy} onClick={refresh}>
          Refresh
        </button>
      </div>
      <p>
        On hand excludes issued equipment. Check a date range to see capacity
        after reservations. All times are IST.
      </p>
      <div role="status">{msg}</div>
      <form className="card tools" onSubmit={(e) => save(e)}>
        <label>
          New item
          <input
            name="name"
            required
            maxLength={100}
            placeholder="Banquet chair"
          />
        </label>
        <label>
          Opening quantity
          <input name="quantity" type="number" min={1} max={1000000} required />
        </label>
        <button className="primary" disabled={busy || !data}>
          Add item
        </button>
      </form>
      <div className="tools">
        <label>
          Search inventory
          <input
            type="search"
            value={query}
            onChange={(e) => search(e.target.value)}
          />
        </label>
        <label>
          From
          <input
            type="datetime-local"
            value={start}
            onChange={(e) => from(e.target.value)}
          />
        </label>
        <label>
          Until
          <input
            type="datetime-local"
            value={end}
            onChange={(e) => to(e.target.value)}
          />
        </label>
      </div>
      {(start || end) && !range && <p>Choose a start and a later end time.</p>}
      {!items?.length && data && (
        <p>
          {data.items.length
            ? "No matching items."
            : "Add your first item here or in Bookings."}
        </p>
      )}
      {items?.map((i) => {
        const rows = data!.stock.filter((s) => s.item_id === i.id);
        const active = rows.filter((s) => !s.released_at && !s.settled_at);
        const issued = active.reduce(
          (n, s) => n + (s.issued_at ? s.quantity : 0),
          0,
        );
        const changes = active
          .flatMap((s) => {
            const b = events.get(s.booking_id)!;
            if (!range || b.starts >= end || b.ends <= start) return [];
            return [
              { time: b.starts, n: s.quantity },
              { time: b.ends, n: -s.quantity },
            ];
          })
          .sort((a, b) => a.time.localeCompare(b.time) || a.n - b.n);
        let peak = 0,
          total = 0;
        for (const c of changes) {
          total += c.n;
          peak = Math.max(total, peak);
        }
        return (
          <article key={i.id} className="card record">
            <div className="row">
              <h2>{i.name}</h2>
              <strong>On hand {i.quantity - issued}</strong>
            </div>
            <p>
              Usable {i.quantity} · Issued {issued} · Pending reservations{" "}
              {active.filter((s) => !s.issued_at).length}
            </p>
            {range && (
              <strong>
                {peak > i.quantity
                  ? "Short by " + (peak - i.quantity)
                  : "Available for entire period " + (i.quantity - peak)}
              </strong>
            )}
            <form className="tools" onSubmit={(e) => save(e, i.id)}>
              <label>
                Delivery reference
                <input name="reference" required maxLength={100} />
              </label>
              <label>
                Units received
                <input
                  name="quantity"
                  required
                  type="number"
                  min={1}
                  max={1000000}
                />
              </label>
              <button disabled={busy}>Receive stock</button>
            </form>
            <details open={active.length > 0}>
              <summary>Booking activity ({rows.length})</summary>
              {rows.map((s) => {
                const b = events.get(s.booking_id)!;
                return (
                  <div key={b.id} className="allocation">
                    <button onClick={() => view(b.id)}>
                      {b.event_name} · {b.customer} →
                    </button>
                    <p>
                      {b.starts.replace("T", " ")} – {b.ends.replace("T", " ")}
                    </p>
                    <strong>
                      {s.quantity} ·{" "}
                      {s.released_at
                        ? "Released"
                        : s.settled_at
                          ? "Reconciled"
                          : s.issued_at
                            ? "Issued"
                            : "Reserved"}
                    </strong>
                    {s.settled_at && (
                      <p>
                        Returned {s.returned} · Damaged {s.damaged} · Missing{" "}
                        {s.missing} · Consumed {s.consumed}
                      </p>
                    )}
                  </div>
                );
              })}
            </details>
            <details>
              <summary>Delivery history</summary>
              {deliveries
                .filter((d) => d.item_id === i.id)
                .map((d) => (
                  <p key={d.reference}>
                    {d.reference} · +{d.quantity} ·{" "}
                    {new Date(d.received_at).toLocaleString("en-IN", {
                      timeZone: "Asia/Kolkata",
                    })}{" "}
                    IST
                  </p>
                ))}
            </details>
          </article>
        );
      })}
    </section>
  );
}
