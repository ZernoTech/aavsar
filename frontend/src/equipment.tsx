import { useState, type FormEvent } from "react";

const sections: Record<string, string[]> = {
  "Furniture & seating": [
    "Plastic chair",
    "Steel chair",
    "Cushioned banquet chair",
    "Dunlop chair",
    "VIP chair",
    "Three-seater sofa",
    "Bride and groom sofa",
  ],
  Tables: [
    "Regular table",
    "Round table",
    "Square table",
    "Folding table",
    "Cake-cutting table",
  ],
  "Linen, covers & fabrics": [
    "Chair cover",
    "Chair sash",
    "Round table cover",
    "Rectangular table cover",
    "Sofa cover",
    "Carpet",
  ],
  "Stage & decoration": [
    "Stage platform",
    "Wedding mandap",
    "Nikah stage setup",
    "Stage backdrop frame",
    "Entrance gate",
    "Flower arrangement",
  ],
  "Catering & kitchen equipment": [
    "Dinner plate",
    "Bowl",
    "Spoon",
    "Water glass",
    "Serving tray",
    "Chafing dish",
    "Large cooking vessel (Deg)",
    "Water dispenser",
  ],
  "Sound, lighting & audiovisual equipment": [
    "Wireless microphone",
    "Speaker",
    "DJ console",
    "LED light",
    "Decorative string lights",
    "Projector",
  ],
  "Cooling & ventilation": [
    "Pedestal fan",
    "Ceiling fan",
    "Desert cooler",
    "Jumbo air cooler",
    "Tower AC",
  ],
  "Tent & outdoor infrastructure": [
    "Shamiana",
    "Pandal",
    "Waterproof tent",
    "Canopy",
    "Tarpaulin sheet",
  ],
  "Electrical & power equipment": [
    "Diesel generator",
    "Inverter",
    "Extension board",
    "Electrical cable",
    "Emergency light",
  ],
  "Guest rooms & accommodation": [
    "Single bed",
    "Double bed",
    "Mattress (Gadda)",
    "Pillow",
    "Bedsheet",
    "Blanket",
  ],
  "Housekeeping & sanitation": [
    "Dustbin",
    "Broom",
    "Mop",
    "Bucket",
    "Soap dispenser",
  ],
  "Safety, security & parking": [
    "Fire extinguisher",
    "First-aid kit",
    "CCTV camera",
    "Parking cone",
    "Parking barricade",
  ],
  "Corporate events & exhibitions": [
    "Podium",
    "Whiteboard",
    "Exhibition stall",
    "Display stand",
    "Banner stand",
  ],
  Consumables: [
    "Disposable plate",
    "Disposable cup",
    "Paper napkin",
    "Tissue roll",
    "Garbage bag",
    "Drinking water bottle",
    "Handwash",
  ],
};
function key(value: string) {
  return value
    .toLowerCase()
    .trim()
    .replace(/[-_]/g, " ")
    .replace(/\s+/g, " ")
    .replace(/s$/, "")
    .replace(/^rectangular table$|^table$/, "regular table")
    .replace(/^round dining table$/, "round table")
    .replace(/^mattress$/, "mattress (gadda)")
    .replace(/^mattres$/, "mattress (gadda)");
}
type Item = { id: string; name: string; quantity: number };
type Props = {
  items: Item[];
  busy: boolean;
  allocated?: string[];
  save: (e: FormEvent<HTMLFormElement>, reserve: boolean) => void;
};
export function EquipmentPicker({ items, busy, allocated, save }: Props) {
  const booking = allocated !== undefined;
  const [section, change] = useState("");
  const [type, choose] = useState("");
  const existing = section === "existing";
  const custom = section === "custom";
  const found = existing
    ? items.find((i) => i.id === type)
    : type
      ? items.find((i) => key(i.name) === key(type))
      : undefined;
  const used = found && allocated?.includes(found.id);
  const reserve = !!(booking && found && !used && found.quantity > 0);
  return (
    <div className="equipmentPicker">
      <div className="tools">
        <label>
          Equipment section
          <select
            disabled={busy}
            value={section}
            onChange={(e) => {
              change(e.target.value);
              choose("");
            }}
          >
            <option value="">Select section</option>
            {booking && items.length > 0 && (
              <option value="existing">Existing stock</option>
            )}
            {Object.keys(sections).map((s) => (
              <option key={s}>{s}</option>
            ))}
            <option value="custom">Custom item</option>
          </select>
        </label>
        {!custom && (
          <label>
            Item type
            <select
              value={type}
              disabled={busy || !section}
              onChange={(e) => choose(e.target.value)}
            >
              <option value="">
                {existing ? "Select stock" : "Select type"}
              </option>
              {existing
                ? items.map((i) => (
                    <option key={i.id} value={i.id}>
                      {i.name} · {i.quantity} total
                    </option>
                  ))
                : sections[section]?.map((t) => <option key={t}>{t}</option>)}
            </select>
          </label>
        )}
      </div>
      {found && (
        <p>
          {found.name} · {found.quantity} in business stock.{" "}
          {used
            ? "Already allocated to this booking."
            : !booking || !found.quantity
              ? "Use Receive stock in Inventory to add units."
              : ""}
        </p>
      )}
      {(custom || (!existing && type && !found) || reserve) && (
        <form
          className="tools"
          key={section + ":" + type + ":" + reserve}
          onSubmit={(e) => save(e, reserve)}
        >
          {reserve && found ? (
            <input type="hidden" name="item" value={found.id} />
          ) : custom ? (
            <label>
              Item name
              <input
                name="name"
                required
                maxLength={100}
                placeholder="Enter item name"
              />
            </label>
          ) : (
            <>
              <input type="hidden" name="name" value={type} />
              <input type="hidden" name="category" value={section} />
            </>
          )}
          <label>
            {reserve ? "Reserve quantity" : "Opening quantity"}
            <input
              type="number"
              name="quantity"
              required
              min={1}
              max={
                reserve && found ? Math.min(found.quantity, 1000000) : 1000000
              }
            />
          </label>
          <button className="primary" disabled={busy}>
            {reserve ? "Reserve" : booking ? "Add stock item" : "Add item"}
          </button>
        </form>
      )}
      {booking && (custom || type) && !found && !existing && (
        <p>
          Enter the total you own first. Then reserve the quantity for this
          event.
        </p>
      )}
    </div>
  );
}
