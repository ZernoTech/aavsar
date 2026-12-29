import type { Booking, Stock } from "../bookings/model";
import { availability, money, type Receipt, type Register } from "./stock";
import type { useStockRegister } from "./useStockRegister";

type Props = {
  item: Register["items"][number];
  data: Register;
  rows: Stock[];
  deliveries: Receipt[];
  events: Map<string, Booking>;
  start: string;
  end: string;
  view: (id: string) => void;
} & Pick<ReturnType<typeof useStockRegister>, "busy" | "save">;

function Recoveries({
  item: i, rows, events, data, busy, save,
}: Pick<Props, "item" | "rows" | "events" | "data" | "busy" | "save">) {
  return (
    <>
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
                data.recoveries?.filter(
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
    </>
  );
}

export function StockCard(props: Props) {
  const { item: i, rows, deliveries, events, data, start, end, view, busy, save } = props;
  const { active, issued, peak, range } = availability(rows, events, start, end);
  return (
    <article className="card record">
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
            {data.suppliers?.map((s) => (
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
      <Recoveries {...props} />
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
        {deliveries.map((d) => (
          <p key={d.reference}>
            {d.reference} ·{" "}
            {data.suppliers?.find((s) => s.id === d.supplier_id)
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
}
