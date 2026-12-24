import { useState, useEffect, type FormEvent } from "react";
import { ArrowLeft, Plus, Clock3 } from "lucide-react";

type Slot = {
  id: string;
  name: string;
  starts: string;
  ends: string;
  rate: number;
  currency: string;
  active: boolean;
};
type Rental = {
  id: string;
  name: string;
  inclusions: string;
  total: number;
  slot_id: string;
  active: boolean;
};
type Rates = { slots: Slot[]; packages: Rental[] };
type Editor =
  | { kind: "slot"; item?: Slot }
  | { kind: "package"; slot: Slot; item?: Rental };
const presets = [
  ["Morning", "08:00", "13:00"],
  ["Evening", "17:00", "23:00"],
  ["Full day", "08:00", "23:00"],
];
const money = (value: number, currency: string) =>
  new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency,
    currencyDisplay: "code",
  }).format(value);
const time = (s: Slot) =>
  s.starts + " – " + s.ends + (s.ends < s.starts ? " · next day" : "");
export function Pricing({
  hall,
  venue,
  back,
}: {
  hall: { id: string; name: string };
  venue: string;
  back: () => void;
}) {
  const base = "/api/venues/halls/" + hall.id;
  const [rates, set] = useState<Rates>();
  const [editor, edit] = useState<Editor>();
  const [busy, wait] = useState(false);
  const [message, say] = useState("");
  const [times, change] = useState(["", "", ""]);
  async function load() {
    try {
      const r = await fetch(base + "/pricing", { cache: "no-store" });
      if (!r.ok) throw Error();
      set(await r.json());
    } catch {
      set(undefined);
      say("Unable to load pricing. Check the server and your sign-in.");
    }
  }
  useEffect(() => {
    void load();
  }, [base]);
  function open(next?: Editor) {
    edit(next);
    say("");
    window.scrollTo(0, 0);
    if (next?.kind === "slot")
      change(
        next.item
          ? [next.item.name, next.item.starts, next.item.ends]
          : presets[0],
      );
  }
  async function write(path: string, body: object, existing: boolean) {
    wait(true);
    say("");
    try {
      const { token } = await (await fetch("/api/auth/csrf")).json();
      const r = await fetch(base + "/slots" + path, {
        method: existing ? "PUT" : "POST",
        headers: { "Content-Type": "application/json", "X-CSRF-TOKEN": token },
        body: JSON.stringify(body),
      });
      if (!r.ok) {
        say(
          r.status === 409
            ? "This name or time range already exists. Check archived options too."
            : r.status === 400
              ? "Check the times, price and required fields."
              : "Could not save. Refresh and check your access.",
        );
        return;
      }
      open();
      say("Changes saved.");
      await load();
    } catch {
      say("Connection interrupted. Refresh to verify the changes.");
    } finally {
      wait(false);
    }
  }
  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    const value = (key: string) => String(form.get(key)).trim();
    if (!editor) return;
    const path = editor.item ? "/" + editor.item.id : "";
    const common = { name: value("name"), active: editor.item?.active ?? true };
    if (editor.kind === "slot") {
      if (times[1] === times[2]) {
        say("Choose different start and end times.");
        return;
      }
      void write(
        path,
        {
          ...common,
          starts: times[1],
          ends: times[2],
          rate: value("amount"),
          currency: editor.item?.currency ?? value("currency"),
        },
        !!editor.item,
      );
    } else
      void write(
        "/" + editor.slot.id + "/packages" + path,
        { ...common, inclusions: value("inclusions"), total: value("amount") },
        !!editor.item,
      );
  }
  return (
    <div className="venues pricing">
      <button onClick={back} disabled={busy}>
        <ArrowLeft />
        Venues & spaces
      </button>
      <div className="row stats">
        <div>
          <small>{venue}</small>
          <h2>{hall.name}</h2>
        </div>
        {!editor && rates && (
          <button
            className="primary"
            onClick={() => open({ kind: "slot" })}
            disabled={busy}
          >
            <Plus />
            Add time slot
          </button>
        )}
      </div>
      {message && <p role="status">{message}</p>}
      {!rates &&
        (!message ? (
          <p>Loading pricing…</p>
        ) : (
          <button
            onClick={() => {
              say("");
              void load();
            }}
          >
            Retry
          </button>
        ))}
      {editor ? (
        <form className="card single" onSubmit={submit}>
          <small>
            {editor.kind === "slot"
              ? "SPACE RENTAL"
              : editor.slot.name + " · " + time(editor.slot)}
          </small>
          <h2>
            {editor.item ? "Edit" : "Add"}{" "}
            {editor.kind === "slot" ? "time slot" : "rental package"}
          </h2>
          {editor.kind === "slot" ? (
            <>
              {!editor.item && (
                <div className="row presets">
                  {presets.map((p) => (
                    <button type="button" key={p[0]} onClick={() => change(p)}>
                      {p[0]}
                    </button>
                  ))}
                </div>
              )}
              <label>
                Slot name
                <input
                  required
                  maxLength={80}
                  name="name"
                  value={times[0]}
                  onChange={(e) => change([e.target.value, times[1], times[2]])}
                />
              </label>
              <div className="timepair">
                {["Start time", "End time"].map((label, i) => (
                  <label key={label}>
                    {label}
                    <input
                      type="time"
                      required
                      value={times[i + 1]}
                      onChange={(e) =>
                        change(
                          times.map((v, j) =>
                            j === i + 1 ? e.target.value : v,
                          ),
                        )
                      }
                    />
                  </label>
                ))}
              </div>
              <p>
                Venue local time
                {times[2] && times[2] < times[1] ? " · Ends the next day" : ""}
              </p>
              <label>
                Currency
                <select
                  name="currency"
                  defaultValue={
                    editor.item?.currency ?? rates?.slots[0]?.currency ?? "INR"
                  }
                  disabled={!!editor.item}
                >
                  {["INR", "PKR", "USD", "AED", "GBP", "EUR"].map((c) => (
                    <option key={c}>{c}</option>
                  ))}
                </select>
              </label>
              <p>
                Currency is fixed once saved and applies to all packages in this
                slot.
              </p>
            </>
          ) : (
            <>
              <label>
                Package name
                <input
                  name="name"
                  maxLength={80}
                  required
                  defaultValue={editor.item?.name}
                  placeholder="e.g. Wedding reception"
                />
              </label>
              <label>
                What’s included
                <textarea
                  name="inclusions"
                  maxLength={1000}
                  required
                  defaultValue={editor.item?.inclusions}
                  placeholder="e.g. Hall, stage, tables and lighting"
                />
              </label>
              <p>
                Base rent is {money(editor.slot.rate, editor.slot.currency)}.
                Enter the full package price including space rent.
              </p>
            </>
          )}
          <label>
            {editor.kind === "slot"
              ? "Base rent per slot"
              : "Package total (" + editor.slot.currency + ")"}
            <input
              required
              type="number"
              name="amount"
              min="0"
              max="9999999999.99"
              step="0.01"
              defaultValue={
                editor.kind === "slot" ? editor.item?.rate : editor.item?.total
              }
            />
          </label>
          <div className="row">
            <button className="primary" disabled={busy}>
              {busy
                ? "Saving…"
                : editor.kind === "slot"
                  ? "Save slot"
                  : "Save package"}
            </button>
            <button type="button" onClick={() => open()} disabled={busy}>
              Cancel
            </button>
          </div>
        </form>
      ) : (
        <>
          {rates && !rates.slots.length && (
            <section className="card">
              <h2>Set your first rental rate</h2>
              <p>
                Choose a time range and base rent. Then add packages for
                services like décor or catering.
              </p>
            </section>
          )}
          {rates?.slots.map((s) => (
            <section className="card location" key={s.id}>
              <div className="row">
                <h2>{s.name}</h2>
                <strong>{s.active ? "Active" : "Archived"}</strong>
              </div>
              <p className="slotTime">
                <Clock3 />
                {time(s)}
              </p>
              <div className="row">
                <b>{money(s.rate, s.currency)} base rent</b>
                <div className="row">
                  <button
                    disabled={busy}
                    onClick={() => open({ kind: "slot", item: s })}
                  >
                    Edit slot
                  </button>
                  <button
                    disabled={busy}
                    onClick={() =>
                      write("/" + s.id, { ...s, active: !s.active }, true)
                    }
                  >
                    {s.active ? "Archive slot" : "Restore slot"}
                  </button>
                </div>
              </div>
              {s.active ? (
                <>
                  <div className="row stats">
                    <small>RENTAL PACKAGES</small>
                    <button
                      disabled={busy}
                      onClick={() => open({ kind: "package", slot: s })}
                    >
                      <Plus />
                      Add package
                    </button>
                  </div>
                  {rates.packages
                    .filter((p) => p.slot_id === s.id)
                    .map((p) => (
                      <div className="hall" key={p.id}>
                        <div className="row">
                          <b>
                            {p.name} {!p.active && " · Archived"}
                          </b>
                          <strong>{money(p.total, s.currency)} total</strong>
                        </div>
                        <p>{p.inclusions}</p>
                        <div className="row">
                          <button
                            disabled={busy}
                            onClick={() =>
                              open({ kind: "package", slot: s, item: p })
                            }
                          >
                            Edit package
                          </button>
                          <button
                            disabled={busy}
                            onClick={() =>
                              write(
                                "/" + s.id + "/packages/" + p.id,
                                { ...p, active: !p.active },
                                true,
                              )
                            }
                          >
                            {p.active ? "Archive package" : "Restore package"}
                          </button>
                        </div>
                      </div>
                    ))}
                </>
              ) : (
                <p>Restore this slot to manage its packages.</p>
              )}
            </section>
          ))}
        </>
      )}
    </div>
  );
}
