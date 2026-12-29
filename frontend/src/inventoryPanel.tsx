import { EquipmentPicker } from "./equipment";
import { useMemo, useState } from "react";
import { byItem, money } from "./inventory/stock";
import { StockCard } from "./inventory/StockCard";
import { useStockRegister } from "./inventory/useStockRegister";

export function Inventory({
  view,
  business,
}: {
  business: string;
  view: (id: string) => void;
}) {
  const [low, showLow] = useState(false);
  const [query, search] = useState("");
  const [start, from] = useState("");
  const [end, to] = useState("");
  const { data, deliveries, busy, msg, refresh, save } = useStockRegister(() => search(""));
  const stock = useMemo(() => byItem(data?.stock ?? []), [data]);
  const receipts = useMemo(() => byItem(deliveries), [deliveries]);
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
      <section className="card">
        <h3>Add inventory</h3>
        <EquipmentPicker
          items={data?.items ?? []}
          busy={busy || !data}
          save={(e) => save(e)}
        />
      </section>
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
      {data && items?.map((item) => (
        <StockCard
          key={item.id}
          item={item}
          data={data}
          rows={stock.get(item.id) ?? []}
          deliveries={receipts.get(item.id) ?? []}
          events={events}
          start={start}
          end={end}
          view={view}
          busy={busy}
          save={save}
        />
      ))}
    </section>
  );
}
