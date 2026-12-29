import { useState, type FormEvent } from "react";
import { amenities, spaceTypes, venueChange, type Editor, type Inventory, type VenueChange } from "./model";

export function VenueEditor({ editor, data, owner, busy, save, back }: {
  editor: Editor;
  data: Inventory;
  owner: { name: string; id: string };
  busy: boolean;
  save: (change: VenueChange) => void;
  back: () => void;
}) {
  const [draft] = useState<{ address?: string; hall?: string; capacity?: number }>(() => {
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
  const first = data.venues.length === 0;
  const importHall =
    editor?.type === "hall" &&
    editor.venue.id === data.venues[0]?.id &&
    !data.halls.some((h) => h.venue_id === editor.venue.id);

  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    save(venueChange(editor, new FormData(e.currentTarget)));
  }

  return (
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
          <button type="button" disabled={busy} onClick={back}>
            Back to list
          </button>
        </div>
      </form>
    </section>
  );
}
