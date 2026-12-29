import { useEffect, useState, type FormEvent } from "react";
import { readJson, writeJson } from "../api";
import type { Receipt, Register } from "./stock";

type Action = "receive" | "supplier" | "details" | "recover";

function stockFields(fields: FormData) {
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
  return payload;
}

export function useStockRegister(onSaved: () => void) {
  const [data, set] = useState<Register>();
  const [deliveries, receive] = useState<Receipt[]>([]);
  const [msg, say] = useState("");
  const [busy, wait] = useState(false);

  async function load() {
    const [records, receipts] = await Promise.all([
      readJson<Register>("/api/bookings"),
      readJson<Receipt[]>("/api/bookings/receipts"),
    ]);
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
    action: Action = "receive",
  ) {
    e.preventDefault();
    const form = e.currentTarget;
    const payload = stockFields(new FormData(form));
    if (
      action === "recover" &&
      !window.confirm(
        "Restore these units to usable stock? Only confirm after checking their condition.",
      )
    )
      return;
    wait(true);
    try {
      const r = await writeJson(
        "/api/bookings/" +
          (action === "supplier"
            ? "suppliers"
            : action === "recover"
              ? id + "/recover"
              : "items" + (id ? "/" + id + "/" + action : "")),
        "POST",
        payload,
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
      onSaved();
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

  return { data, deliveries, busy, msg, refresh, save };
}
