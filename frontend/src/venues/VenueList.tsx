import { useState } from "react";
import { Plus, Pencil, Archive, RotateCcw } from "lucide-react";
import { amenities, spaceTypes, type Editor, type Hall, type Inventory, type VenueChange } from "./model";

export function useSpaceFilters() {
  const [kind, filterType] = useState("");
  const [minimum, filterMinimum] = useState("");
  const [facility, filterFacility] = useState("");
  function resetFilters() {
    filterType("");
    filterMinimum("");
    filterFacility("");
  }
  return { kind, filterType, minimum, filterMinimum, facility, filterFacility, resetFilters };
}

export function VenueList({ data, busy, start, save, pricing, filters }: {
  filters: ReturnType<typeof useSpaceFilters>;
  data: Inventory;
  busy: boolean;
  start: (editor: Editor) => void;
  save: (change: VenueChange) => void;
  pricing: (hall: Hall) => void;
}) {
  const { kind, filterType, minimum, filterMinimum, facility, filterFacility, resetFilters } = filters;
  const filtering = !!(kind || minimum || facility);
  const matches = data.halls.filter(
    (h) =>
      !filtering ||
      (h.active &&
        (!kind || h.space_type === kind) &&
        h.capacity >= Number(minimum) &&
        (!facility || h.facilities?.some((code) => code === facility))),
  );

  return (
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
      {!data.venues.length && <p>Add your first venue to start managing spaces.</p>}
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
                      onClick={() => pricing(h)}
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
                      save({
                        path: "/" + venue.id + "/halls/" + h.id,
                        method: "PATCH",
                        body: { active: !h.active },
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
  );
}
