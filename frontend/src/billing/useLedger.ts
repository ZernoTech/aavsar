import { useState, useEffect, type FormEvent } from "react";
import { readJson, writeJson } from "../api";
import { moneyFormatter, type Quote } from "./model";

export type Receipt = {
  receipt_id: string;
  sequence_no: number;
  received_on: string;
  recorded_at: string;
  amount: number;
  method: string;
  reference: string;
  balance_after: number;
};
type Ledger = { balance: number; paid: number; receipts: Receipt[] };

export function useLedger(enquiry: string, quote: Quote) {
  const url = "/api/payments/" + enquiry;
  const event = quote.snapshot.event;
  const [ledger, set] = useState<Ledger>();
  const [receipt, view] = useState<Receipt>();
  const [busy, wait] = useState(false);
  const [message, say] = useState("");
  const [uncertain, block] = useState(false);
  const [amount, enter] = useState("");
  const money = moneyFormatter(quote.currency).format;

  async function load(signal?: AbortSignal) {
    const data = await readJson<Ledger>(url, signal);
    if (signal?.aborted) return data;
    set(data);
    block(false);
    return data;
  }

  useEffect(() => {
    const controller = new AbortController();
    load(controller.signal).catch(() => {
      if (!controller.signal.aborted)
        say("Could not load payment history. Retry before recording money.");
    });
    return () => controller.abort();
  }, [url]);

  async function refresh() {
    wait(true);
    say("");
    try {
      await load();
    } catch {
      say("Refresh failed. Check your sign-in.");
    } finally {
      wait(false);
    }
  }

  async function record(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!ledger || busy || uncertain) return;
    const fields = new FormData(e.currentTarget);
    const method = String(fields.get("method"));
    if (
      !window.confirm(
        "Record " +
          money(Number(amount)) +
          " already received by " +
          method +
          " from " +
          event.customer +
          "? This entry cannot be edited.",
      )
    )
      return;
    wait(true);
    say("");
    try {
      const res = await writeJson(url, "POST", {
        quoteId: quote.id,
        previous: ledger.receipts.length,
        requestId: crypto.randomUUID(),
        amount,
        method,
        receivedOn: fields.get("receivedOn"),
        reference: fields.get("reference"),
      });
      if (res.status === 400) {
        say("Check the amount, payment date and outstanding balance.");
        return;
      }
      if (res.status === 409) {
        block(true);
        say(
          "The ledger changed or this reference is already recorded. Refresh and check the history.",
        );
        return;
      }
      if (!res.ok) throw Error();
      const result = await res.json();
      const latest = await load();
      const issued = latest.receipts.find(x => x.receipt_id === result.receipt_id);
      if (!issued) throw new Error("Receipt missing from ledger");
      view(issued);
      enter("");
      window.scrollTo(0, 0);
    } catch {
      block(true);
      say(
        "Payment status uncertain. Refresh and check the history before retrying.",
      );
    } finally {
      wait(false);
    }
  }

  return { ledger, receipt, view, busy, message, uncertain, amount, enter, money, refresh, record };
}
