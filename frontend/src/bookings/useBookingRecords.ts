import { useEffect, useState, type FormEvent } from "react";
import { readJson, writeJson } from "../api";
import type { Data } from "./model";

function saveError(path: string, status: number) {
  if (status !== 409) return "Unable to save. Check the fields and your access.";
  if (path.endsWith("/reserve"))
    return "Insufficient stock for these dates or this item is already reserved.";
  if (path.endsWith("/return"))
    return "All four quantities must add up to the issued quantity.";
  if (path.endsWith("/issue"))
    return "Not enough stock is physically available. Check other outstanding issues.";
  if (path.endsWith("/items")) return "That item already exists.";
  return "Booking changed or requirements are incomplete. Refresh and check the record.";
}

export function useBookingRecords() {
  const [data, setData] = useState<Data>();
  const [busy, wait] = useState(false);
  const [msg, say] = useState("");

  async function load() {
    setData(await readJson<Data>("/api/bookings"));
  }
  function refresh() {
    say("");
    load().catch(() =>
      say("Unable to load bookings. Check your connection and sign-in."),
    );
  }
  useEffect(refresh, []);
  async function write(
    path: string,
    body: object,
    form?: HTMLFormElement,
    method: "POST" | "PUT" = "POST",
  ) {
    wait(true);
    say("");
    try {
      const r = await writeJson("/api" + path, method, body);
      if (!r.ok) {
        say(saveError(path, r.status));
        window.scrollTo(0, 0);
        return;
      }
      await load();
      form?.reset();
      say("Booking records updated.");
    } catch {
      say("Connection interrupted. Refresh before trying again.");
    } finally {
      wait(false);
    }
  }
  function submit(e: FormEvent<HTMLFormElement>, path: string) {
    e.preventDefault();
    const f = e.currentTarget;
    const values: Record<string, FormDataEntryValue | number> =
      Object.fromEntries(new FormData(f));
    for (const field of f.querySelectorAll<HTMLInputElement>(
      'input[type="number"]',
    )) {
      values[field.name] = field.valueAsNumber;
    }
    if (values.dueOn === "") delete values.dueOn;
    void write(path, values, f);
  }

  return { data, msg, say, refresh, busy, write, submit };
}

export type BookingActions = Pick<ReturnType<typeof useBookingRecords>, "busy" | "write" | "submit">;
