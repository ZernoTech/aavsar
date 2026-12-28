import { useState, useEffect, type FormEvent } from "react";
import { Pricing } from "./pricing";
import {
  Building2,
  Users,
  MapPin,
  Plus,
  Pencil,
  Archive,
  RotateCcw,
  ChevronRight,
} from "lucide-react";

type Venue = { id: string; name: string; address: string };
const spaceTypes = {
  BANQUET_HALL: "Banquet hall",
  LAWN: "Lawn",
  CONFERENCE_ROOM: "Conference room",
  FUNCTION_ROOM: "Function room",
  ROOM: "Room",
  TERRACE: "Terrace",
  OTHER: "Other event space",
};
const amenities = {
  AC: "Air conditioning",
  PARKING: "Parking",
  STAGE: "Stage",
  KITCHEN: "Kitchen",
  POWER_BACKUP: "Power backup",
  ACCESSIBLE: "Wheelchair access",
  SOUND: "Sound system",
  WIFI: "Wi-Fi",
  CHANGING_ROOM: "Changing room",
  WASHROOMS: "Washrooms",
};
type Hall = {
  space_type: keyof typeof spaceTypes;
  facilities: (keyof typeof amenities)[];
  id: string;
  venue_id: string;
  name: string;
  capacity: number;
  active: boolean;
};
export type Inventory = { venues: Venue[]; halls: Hall[] };
type Editor =
  | { type: "venue"; venue?: Venue }
  | { type: "hall"; venue: Venue; hall?: Hall };

async function readInventory(): Promise<Inventory> {
  const res = await fetch("/api/venues", { cache: "no-store" });
  if (!res.ok)
    throw new Error(
      res.status === 401
        ? "Please sign in again."
        : "Could not load venues. Check the backend and retry.",
    );
  return res.json();
}

export function useInventory() {
  const [data, setData] = useState<Inventory>();
  const [error, report] = useState("");
  async function reload() {
    report("");
    try {
      setData(await readInventory());
    } catch (error) {
      report((error as Error).message);
    }
  }
  useEffect(() => {
    void reload();
  }, []);
  return { data, error, reload };
}
export function VenueSummary({
  data,
  open,
}: {
  data: Inventory;
  open: () => void;
}) {
  const active = data.halls.filter((h) => h.active);
  return (
    <section className="card">
      <div className="row">
        <h2>Venues & spaces</h2>
        <strong>
          {data.venues.length === 1
            ? "1 venue"
            : data.venues.length + " venues"}
        </strong>
      </div>
      <p>Across your business</p>
      {(
        [
          [Building2, "Venues", data.venues.length],
          [Users, "Active spaces", active.length],
          [
            MapPin,
            "Total guest capacity",
            active.reduce((n, h) => n + h.capacity, 0).toLocaleString(),
          ],
        ] as const
      ).map(([Icon, label, value]) => (
        <button className="item" key={label} onClick={open}>
          <span>
            <Icon />
          </span>
          <div>
            {label}
            <p>{value}</p>
          </div>
          <ChevronRight />
        </button>
      ))}
    </section>
  );
}

export function Venues({
  data,
  owner,
  refresh,
}: {
  data: Inventory;
  owner: { name: string; id: string };
  refresh: () => Promise<void>;
}) {
  const [editor, edit] = useState<Editor | undefined>(
    data.venues.length ? undefined : { type: "venue" },
  );
  const [busy, setBusy] = useState(false);
  const [kind, filterType] = useState("");
  const [minimum, filterMinimum] = useState("");
  const [facility, filterFacility] = useState("");
  function resetFilters() {
    filterType("");
    filterMinimum("");
    filterFacility("");
  }
  const filtering = !!(kind || minimum || facility);
  const matches = data.halls.filter(
    (h) =>
      !filtering ||
      (h.active &&
        (!kind || h.space_type === kind) &&
        h.capacity >= Number(minimum) &&
        (!facility || h.facilities?.some((code) => code === facility))),
  );
  const [pricing, selectPricing] = useState<Hall>();
  const [message, say] = useState("");
  const [draft] = useState(() => {
    try {
      return (
        JSON.parse(
          localStorage.getItem("aavsar.venue.v1." + owner.id) || "{}",
        ) || {}
      );
    } catch {
      return {};
    }
  });
  if (pricing)
    return (
      <Pricing
        hall={pricing}
        venue={data.venues.find((v) => v.id === pricing.venue_id)?.name ?? ""}
        back={() => selectPricing(undefined)}
      />
    );
  function start(next?: Editor) {
    say("");
    edit(next);
    window.scrollTo(0, 0);
  }
  async function write(path: string, method: string, body: object) {
    setBusy(true);
    say("");
    try {
      const { token } = await (await fetch("/api/auth/csrf")).json();
      const res = await fetch("/api/venues" + path, {
        method,
        headers: { "X-CSRF-TOKEN": token, "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      if (!res.ok) {
        say(
          res.status === 422
            ? "Active space limit reached. Review usage in Account before adding or reactivating records."
            : res.status === 409
              ? "That name is already used. Check archived spaces too."
              : res.status === 400
                ? "Check the required details and capacity."
                : res.status === 401 || res.status === 403
                  ? "Sign in again to check your access."
                  : "Could not save. Reload and try again.",
        );
        return;
      }
      const created = method === "POST" ? await res.json() : null;
      await refresh();
      resetFilters();
      if (path === "" && created) {
        edit({ type: "hall", venue: { ...body, id: created.id } as Venue });
        say("Venue saved. Add a space now or return to the list.");
      } else {
        edit(undefined);
        say("Changes saved.");
      }
      window.scrollTo(0, 0);
    } catch {
      say(
        "Connection interrupted. Refresh to check whether changes were saved.",
      );
    } finally {
      setBusy(false);
    }
  }
  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    const name = String(form.get("name")).trim();
    if (editor?.type === "venue") {
      void write(
        editor.venue ? "/" + editor.venue.id : "",
        editor.venue ? "PUT" : "POST",
        { name, address: String(form.get("address")).trim() },
      );
    } else if (editor) {
      void write(
        "/" +
          editor.venue.id +
          "/halls" +
          (editor.hall ? "/" + editor.hall.id : ""),
        editor.hall ? "PUT" : "POST",
        {
          name,
          capacity: Number(form.get("capacity")),
          spaceType: form.get("spaceType"),
          facilities: form.getAll("facilities"),
        },
      );
    }
  }
  const first = data.venues.length === 0;
  const importHall =
    editor?.type === "hall" &&
    editor.venue.id === data.venues[0]?.id &&
    !data.halls.some((h) => h.venue_id === editor.venue.id);
  return (
    <div className="venues">
      {message && <p role="status">{message}</p>}
      {editor ? (
        <section className="card single">
          <small>
            {editor.type === "hall" ? editor.venue.name : owner.name}
          </small>
          <h2>
            {editor.type === "venue"
              ? editor.venue
                ? "Edit venue"
                : "Add venue"
              : editor.hall
                ? "Edit space"
                : "Add space"}
          </h2>
          {((first && draft.address) ||
            (importHall && (draft.hall || draft.capacity))) && (
            <p>Review the details from your browser draft before saving.</p>
          )}
          <form key={editor.type} onSubmit={submit}>
            {editor.type === "venue" ? (
              <>
                <label>
                  Venue name
                  <input
                    name="name"
                    required
                    maxLength={150}
                    defaultValue={
                      editor.venue?.name ?? (first ? owner.name : "")
                    }
                  />
                </label>
                <label>
                  Venue address
                  <input
                    name="address"
                    required
                    maxLength={500}
                    placeholder="Street, city and postcode"
                    defaultValue={
                      editor.venue?.address ?? (first ? draft.address : "")
                    }
                  />
                </label>
              </>
            ) : (
              <>
                <label>
                  Space type
                  <select
                    name="spaceType"
                    defaultValue={editor.hall?.space_type ?? "BANQUET_HALL"}
                  >
                    {Object.entries(spaceTypes).map(([code, label]) => (
                      <option key={code} value={code}>
                        {label}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Space name
                  <input
                    name="name"
                    required
                    maxLength={200}
                    placeholder="e.g. Grand Ballroom or Garden Lawn"
                    defaultValue={
                      editor.hall?.name ?? (importHall ? draft.hall : "")
                    }
                  />
                </label>
                <label>
                  Guest capacity
                  <input
                    name="capacity"
                    type="number"
                    required
                    min={1}
                    max={1000000}
                    step={1}
                    defaultValue={
                      editor.hall?.capacity ??
                      (importHall ? draft.capacity : "")
                    }
                  />
                </label>
                <fieldset className="facilities">
                  <legend>Facilities</legend>
                  {Object.entries(amenities).map(([code, label]) => (
                    <label key={code}>
                      <input
                        type="checkbox"
                        name="facilities"
                        value={code}
                        defaultChecked={editor.hall?.facilities?.some(
                          (f) => f === code,
                        )}
                      />
                      {label}
                    </label>
                  ))}
                </fieldset>
              </>
            )}
            <div className="row">
              <button disabled={busy} className="primary">
                {busy
                  ? "Saving…"
                  : editor.type === "venue"
                    ? "Save venue"
                    : "Save space"}
              </button>
              <button type="button" disabled={busy} onClick={() => start()}>
                Back to list
              </button>
            </div>
          </form>
        </section>
      ) : (
        <>
          <div className="row">
            <h2>Venues & spaces</h2>
            <button
              disabled={busy}
              className="primary"
              onClick={() => start({ type: "venue" })}
            >
              <Plus />
              Add venue
            </button>
          </div>
          {first && <p>Add your first venue to start managing spaces.</p>}
          {data.halls.length > 0 && (
            <div className="spaceFilters">
              <label>
                Space type
                <select
                  value={kind}
                  onChange={(e) => filterType(e.target.value)}
                >
                  <option value="">All types</option>
                  {Object.entries(spaceTypes).map(([code, label]) => (
                    <option key={code} value={code}>
                      {label}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Minimum guests
                <input
                  type="number"
                  min={1}
                  placeholder="Any capacity"
                  value={minimum}
                  onChange={(e) => filterMinimum(e.target.value)}
                />
              </label>
              <label>
                Facility
                <select
                  value={facility}
                  onChange={(e) => filterFacility(e.target.value)}
                >
                  <option value="">All facilities</option>
                  {Object.entries(amenities).map(([code, label]) => (
                    <option key={code} value={code}>
                      {label}
                    </option>
                  ))}
                </select>
              </label>
              <button onClick={resetFilters} disabled={!filtering}>
                Clear filters
              </button>
            </div>
          )}
          {filtering && (
            <p>
              {matches.length} active{" "}
              {matches.length === 1 ? "space" : "spaces"} match your filters.
              Dates have not been checked.
            </p>
          )}
          {data.venues.map((venue) => {
            const halls = matches.filter((h) => h.venue_id === venue.id);
            if (filtering && !halls.length) return null;
            const active = halls.filter((h) => h.active);
            return (
              <section className="card location" key={venue.id}>
                <div className="row">
                  <h2>{venue.name}</h2>
                  <button
                    disabled={busy}
                    onClick={() => start({ type: "venue", venue })}
                  >
                    <Pencil />
                    Edit venue
                  </button>
                </div>
                <p>{venue.address}</p>
                <div className="row stats">
                  <strong>
                    {active.length} active ·{" "}
                    {active
                      .reduce((n, h) => n + h.capacity, 0)
                      .toLocaleString()}{" "}
                    guests
                  </strong>
                  <button
                    disabled={busy}
                    onClick={() => start({ type: "hall", venue })}
                  >
                    <Plus />
                    Add space
                  </button>
                </div>
                {!halls.length && (
                  <p>No spaces yet. Add a space and its guest capacity.</p>
                )}
                {halls.map((h) => (
                  <div className="row hall" key={h.id}>
                    <div>
                      <small>
                        {spaceTypes[h.space_type] ?? "Banquet hall"}
                      </small>
                      <b>{h.name}</b>
                      {!h.active && <strong>Archived</strong>}
                      <p>{h.capacity.toLocaleString()} guests</p>
                      <div className="amenityTags">
                        {h.facilities?.map((code) => (
                          <span key={code}>{amenities[code]}</span>
                        ))}
                      </div>
                    </div>
                    <div className="row">
                      {h.active && (
                        <button
                          disabled={busy}
                          onClick={() => {
                            say("");
                            selectPricing(h);
                            window.scrollTo(0, 0);
                          }}
                        >
                          Pricing & slots
                        </button>
                      )}
                      <button
                        disabled={busy}
                        onClick={() => start({ type: "hall", hall: h, venue })}
                      >
                        <Pencil />
                        Edit
                      </button>
                      <button
                        disabled={busy}
                        onClick={() =>
                          write("/" + venue.id + "/halls/" + h.id, "PATCH", {
                            active: !h.active,
                          })
                        }
                      >
                        {h.active ? (
                          <>
                            <Archive />
                            Archive
                          </>
                        ) : (
                          <>
                            <RotateCcw />
                            Restore
                          </>
                        )}
                      </button>
                    </div>
                  </div>
                ))}
              </section>
            );
          })}
        </>
      )}
    </div>
  );
}
