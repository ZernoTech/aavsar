import { useEffect, useState, type FormEvent } from "react";
import type { Data } from "./bookings";

type Receipt = {
  item_id: string;
  reference: string;
  quantity: number;
  received_at: string;
  supplier_id: string | null;
  purchase_cost: number | null;
};
type Register = Omit<Data, "items"> & {
  items: (Data["items"][number] & {
    category: string;
    unit: string;
    minimum: number;
    unit_cost: number | null;
  })[];
  suppliers: { id: string; name: string; contact: string }[];
  recoveries: {
    booking_id: string;
    item_id: string;
    kind: string;
    quantity: number;
    recorded_at: string;
  }[];
};
const money = (value: number) =>
  value.toLocaleString("en-IN", { style: "currency", currency: "INR" });
export function Inventory({
  view,
  business,
}: {
  business: string;
  view: (id: string) => void;
}) {
  const [data, set] = useState<Register>();
  const [deliveries, receive] = useState<Receipt[]>([]);
  const [low, showLow] = useState(false);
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
  async function save(
    e: FormEvent<HTMLFormElement>,
    id?: string,
    action = "receive",
  ) {
    e.preventDefault();
    const form = e.currentTarget;
    const fields = new FormData(form);
    const payload: Record<string, unknown> = Object.fromEntries(fields);
    for (const key of [
      "quantity",
      "previous",
      "minimum",
      "cost",
      "purchaseCost",
    ]) {
      if (fields.has(key))
        payload[key] = fields.get(key) === "" ? null : Number(fields.get(key));
    }
    if (payload.supplier === "") payload.supplier = null;
    if (
      action === "recover" &&
      !window.confirm(
        "Restore these units to usable stock? Only confirm after checking their condition.",
      )
    )
      return;
    wait(true);
    try {
      const { token } = await (await fetch("/api/auth/csrf")).json();
      const r = await fetch(
        "/api/bookings/" +
          (action === "supplier"
            ? "suppliers"
            : action === "recover"
              ? id + "/recover"
              : "items" + (id ? "/" + id + "/" + action : "")),
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "X-CSRF-TOKEN": token,
          },
          body: JSON.stringify(payload),
        },
      );
      if (!r.ok) {
        say(
          r.status === 409
            ? action === "supplier"
              ? "Supplier already exists."
              : action === "recover"
                ? "Outstanding quantity changed. Refresh before retrying."
                : id
                  ? "Check for a duplicate delivery reference or stale item."
                  : "That item already exists. Use Receive stock instead."
            : "Check the fields and your sign-in.",
        );
        return;
      }
      form.reset();
      search("");
      say(
        action === "supplier"
          ? "Supplier saved."
          : action === "details"
            ? "Item settings saved."
            : action === "recover"
              ? "Units restored."
              : id
                ? "Stock received."
                : "Item added.",
      );
      await load();
    } catch {
      say("Refresh and check the stock history before retrying.");
    } finally {
      wait(false);
    }
  }
  const items = data?.items.filter(
    (i) =>
      (!low || i.quantity <= (i.minimum ?? 0)) &&
      [i.name, i.category, i.unit]
        .join(" ")
        .toLowerCase()
        .includes(query.trim().toLowerCase()),
  );
  const events = new Map(data?.bookings.map((b) => [b.id, b]));
  const range = start && end && end > start;
  return (
    <section className="contacts bookings register">
      <div className="row">
        <h2>Stock register</h2>
        <button
          disabled={!items?.length || busy}
          onClick={() => window.print()}
        >
          Print report
        </button>
        <button disabled={busy} onClick={refresh}>
          Refresh
        </button>
      </div>
      <p>
        On hand excludes issued equipment. Check a date range to see capacity
        after reservations. All times are IST.
      </p>
      {data && (
        <>
          <div className="card stockSummary">
            <small>
              {business} ·{" "}
              {new Date().toLocaleDateString("en-IN", {
                timeZone: "Asia/Kolkata",
              })}{" "}
              · {items?.length} items shown
            </small>
            <h2>
              {money(
                (items ?? []).reduce(
                  (n, i) => n + i.quantity * (i.unit_cost ?? 0),
                  0,
                ),
              )}
            </h2>
            <p>
              Estimated usable stock value ·{" "}
              {items?.filter((i) => i.unit_cost == null).length} unpriced items
              excluded
            </p>
            <button aria-pressed={low} onClick={() => showLow(!low)}>
              {low
                ? "Show all items"
                : "Low stock (" +
                  data.items.filter((i) => i.quantity <= (i.minimum ?? 0))
                    .length +
                  ")"}
            </button>
            {range && (
              <p>
                {start.replace("T", " ")} – {end.replace("T", " ")} IST
              </p>
            )}
          </div>
          <details className="card">
            <summary>Suppliers ({data.suppliers?.length ?? 0})</summary>
            {data.suppliers?.map((s) => (
              <p key={s.id}>
                {s.name} · {s.contact}
              </p>
            ))}
            <form
              className="tools"
              onSubmit={(e) => save(e, undefined, "supplier")}
            >
              <label>
                Supplier name
                <input name="name" required maxLength={100} />
              </label>
              <label>
                Contact details
                <input name="contact" maxLength={120} />
              </label>
              <button disabled={busy}>Add supplier</button>
            </form>
          </details>
        </>
      )}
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
              {i.quantity <= i.minimum && (
                <strong className="lowStock">Low stock</strong>
              )}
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
            <p>
              {i.category} · {i.unit} · Minimum {i.minimum} ·{" "}
              {i.unit_cost == null
                ? "Unpriced"
                : money(i.unit_cost) +
                  " each · " +
                  money(i.quantity * i.unit_cost) +
                  " total"}
            </p>
            <details>
              <summary>Item settings</summary>
              <form
                key={JSON.stringify(i)}
                className="tools"
                onSubmit={(e) => save(e, i.id, "details")}
              >
                <label>
                  Category
                  <input
                    required
                    name="category"
                    maxLength={60}
                    defaultValue={i.category}
                  />
                </label>
                <label>
                  Unit label
                  <input
                    required
                    name="unit"
                    maxLength={24}
                    defaultValue={i.unit}
                  />
                </label>
                <label>
                  Low stock at
                  <input
                    required
                    type="number"
                    name="minimum"
                    min={0}
                    max={1000000}
                    defaultValue={i.minimum}
                  />
                </label>
                <label>
                  Estimated unit cost (₹)
                  <input
                    type="number"
                    name="cost"
                    min={0}
                    max="9999999999.99"
                    step=".01"
                    defaultValue={i.unit_cost ?? ""}
                  />
                </label>
                <button disabled={busy}>Save settings</button>
              </form>
            </details>
            <form className="tools" onSubmit={(e) => save(e, i.id)}>
              <label>
                Supplier
                <select name="supplier">
                  <option value="">Unspecified</option>
                  {data?.suppliers?.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Purchase price per unit (₹)
                <input
                  type="number"
                  name="purchaseCost"
                  min={0}
                  max="9999999999.99"
                  step=".01"
                />
              </label>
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
            {rows
              .filter((s) => s.settled_at && (s.damaged || s.missing))
              .map((s) => (
                <div className="allocation" key={s.booking_id}>
                  <strong>
                    {events.get(s.booking_id)?.event_name} · #
                    {s.booking_id.slice(0, 8)}
                  </strong>
                  {(["damaged", "missing"] as const).map((kind) => {
                    const logs =
                      data?.recoveries?.filter(
                        (r) =>
                          r.item_id === i.id &&
                          r.booking_id === s.booking_id &&
                          r.kind === kind,
                      ) ?? [];
                    const previous = logs.reduce((n, r) => n + r.quantity, 0);
                    const left = s[kind] - previous;
                    if (!s[kind]) return null;
                    return (
                      <div key={kind}>
                        <p>
                          {kind === "damaged"
                            ? "Awaiting repair"
                            : "Still missing"}{" "}
                          {left} · Restored {previous}
                        </p>
                        {logs.map((r) => (
                          <small key={r.recorded_at}>
                            +{r.quantity} ·{" "}
                            {new Date(r.recorded_at).toLocaleString("en-IN", {
                              timeZone: "Asia/Kolkata",
                            })}{" "}
                            IST{" "}
                          </small>
                        ))}
                        {left > 0 && (
                          <form
                            className="tools"
                            onSubmit={(e) =>
                              save(
                                e,
                                s.booking_id + "/stock/" + i.id,
                                "recover",
                              )
                            }
                          >
                            <input type="hidden" name="kind" value={kind} />
                            <input
                              type="hidden"
                              name="previous"
                              value={previous}
                            />
                            <label>
                              Units restored
                              <input
                                required
                                type="number"
                                name="quantity"
                                min={1}
                                max={left}
                              />
                            </label>
                            <button disabled={busy}>
                              {kind === "damaged"
                                ? "Record repair"
                                : "Record recovery"}
                            </button>
                          </form>
                        )}
                      </div>
                    );
                  })}
                </div>
              ))}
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
                    {d.reference} ·{" "}
                    {data?.suppliers?.find((s) => s.id === d.supplier_id)
                      ?.name ?? "Unspecified"}{" "}
                    · +{d.quantity}{" "}
                    {d.purchase_cost != null &&
                      "× " +
                        money(d.purchase_cost) +
                        " = " +
                        money(d.purchase_cost * d.quantity)}{" "}
                    ·{" "}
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
