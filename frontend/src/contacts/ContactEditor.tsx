import { useState, type FormEvent } from "react";
import type { Inventory } from "../venues/model";
import { sources, statuses, type Customer, type Editor, type Enquiry } from "./directory";

function CustomerFields({ item }: { item?: Customer }) {
  return (
    <>
      <label>
        Customer name
        <input
          required
          name="name"
          maxLength={150}
          defaultValue={item?.name}
        />
      </label>
      <label>
        Phone number
        <input
          type="tel"
          required
          name="phone"
          maxLength={30}
          minLength={7}
          defaultValue={item?.phone}
        />
      </label>
      <label>
        Email (optional)
        <input
          name="email"
          type="email"
          maxLength={254}
          defaultValue={item?.email}
        />
      </label>
    </>
  );
}

type EnquiryFieldsProps = {
  current?: Enquiry;
  inventory?: Inventory;
  selected: string[];
  roomName: (id: string) => string;
};

function EnquiryFields({ current, inventory, selected, roomName }: EnquiryFieldsProps) {
  const [start, begin] = useState(current?.start_date ?? "");
  const [status, stage] = useState(current?.status ?? "New");
  const available =
    inventory?.halls.filter((h) => h.active || selected.includes(h.id)) ?? [];
  return (
    <>
      <p>
        Enquiries record preferences only. Check availability before
        confirming a booking.
      </p>
      <label>
        Event name
        <input
          required
          maxLength={150}
          name="event"
          autoComplete="off"
          placeholder="e.g. Wedding reception"
          defaultValue={current?.event_name}
        />
      </label>
      <div className="pair">
        <label>
          Start date
          <input
            type="date"
            required
            name="start" value={start}
            onChange={(e) => begin(e.target.value)}
          />
        </label>
        <label>
          End date
          <input
            type="date"
            required
            name="end"
            min={start}
            defaultValue={current?.end_date}
          />
        </label>
      </div>
      <label>
        Expected guests
        <input
          required
          name="guests"
          type="number"
          min={1}
          max={1000000}
          defaultValue={current?.guests}
        />
      </label>
      <fieldset className="facilities">
        <legend>Preferred spaces (optional)</legend>
        {available.length === 0 && <p>No active spaces to select.</p>}
        {available.map((h) => (
          <label key={h.id}>
            <input
              type="checkbox"
              name="spaces"
              value={h.id}
              defaultChecked={selected.includes(h.id)}
            />
            {roomName(h.id)} · {h.capacity} guests
          </label>
        ))}
      </fieldset>
      <div className="pair">
        <label>
          Source
          <select name="source" defaultValue={current?.source}>
            {sources.map((s) => (
              <option key={s}>{s}</option>
            ))}
          </select>
        </label>
        <label>
          Status
          <select
            name="status" value={status}
            onChange={(e) => stage(e.target.value)}
          >
            {statuses.map((s) => (
              <option key={s}>{s}</option>
            ))}
          </select>
        </label>
      </div>
      {status !== "Closed" ? (
        <label>
          Next follow-up
          <input
            type="date"
            name="followUp"
            defaultValue={current?.follow_up ?? ""}
          />
        </label>
      ) : (
        <p>Closing clears the next follow-up.</p>
      )}
      <label>
        Notes
        <textarea
          name="notes"
          rows={3}
          maxLength={3000}
          defaultValue={current?.notes}
        />
      </label>
    </>
  );
}

export function ContactEditor({ edit, customerName, inventory, selected, roomName, busy, save, back }: {
  edit: Editor;
  customerName?: string;
  inventory?: Inventory;
  selected: string[];
  roomName: (id: string) => string;
  busy: boolean;
  save: (event: FormEvent<HTMLFormElement>) => void;
  back: () => void;
}) {
  return (
    <form className="card single" onSubmit={save}>
      <small>
        {edit.type === "customers"
          ? "CUSTOMER DETAILS"
          : customerName}
      </small>
      <h2>
        {edit.item ? "Edit" : "New"}{" "}
        {edit.type === "customers" ? "customer" : "enquiry"}
      </h2>
      {edit.type === "customers" ? (
        <CustomerFields item={edit.item} />
      ) : (
        <EnquiryFields
          current={edit.item} inventory={inventory} selected={selected} roomName={roomName}
        />
      )}
      <div className="row">
        <button
          className="primary"
          disabled={busy || (edit.type === "enquiries" && !inventory)}
        >
          {busy
            ? "Saving…"
            : edit.type === "customers"
              ? "Save customer"
              : "Save enquiry"}
        </button>
        <button type="button" disabled={busy} onClick={back}>
          Back to list
        </button>
      </div>
    </form>
  );
}
