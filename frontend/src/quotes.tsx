import { useState, useEffect } from "react";
import { ArrowLeft, Printer, Plus } from "lucide-react";
import { Payments } from "./payments";
import { readJson, writeJson } from "./api";
import { cents, quoteMoney, type QuotationData } from "./billing/model";
import { Identity, QuoteSheet } from "./billing/QuoteSheet";
import { QuoteEditor } from "./billing/QuoteEditor";

export function Quotes({
  backLabel = "Back to enquiries",
  initialPayment = false,
  enquiry,
  back,
  schedule,
}: {
  enquiry: string;
  back: () => void;
  backLabel?: string;
  initialPayment?: boolean;
  schedule?: () => void;
}) {
  const [payments, showPayments] = useState(initialPayment);
  const url = "/api/quotes/" + enquiry;
  const [data, set] = useState<QuotationData>();
  const [index, select] = useState(0);
  const [mode, edit] = useState<"new" | "price" | "view">("view");
  const [message, say] = useState("");
  const [busy, wait] = useState(false);
  async function load() {
    const result = await readJson<QuotationData>(url);
    set(result);
    select(0);
    edit("view");
  }
  useEffect(() => {
    load().catch(() =>
      say("Cannot load quotations. Reopen this enquiry to retry."),
    );
  }, [enquiry]);
  if (!data)
    return (
      <section>
        <button onClick={back}>{backLabel}</button>
        <p>{message || "Loading quotations…"}</p>
      </section>
    );
  const latest = data.history[0],
    q = data.history[index];
  const locked = !!latest?.accepted_at || data.event.status === "Closed";
  if (payments && latest?.accepted_at)
    return (
      <Payments
        enquiry={enquiry}
        quote={latest}
        closed={data.event.status === "Closed"}
        back={() => showPayments(false)}
        schedule={schedule}
      />
    );
  const money = quoteMoney(q?.currency ?? "INR");

  function start(action: "price" | "new") {
    say("");
    edit(action);
    window.scrollTo(0, 0);
  }
  async function send(path: string, body: object) {
    wait(true);
    say("");
    try {
      const res = await writeJson(url + path, "POST", body);
      if (!res.ok) {
        say(
          res.status === 409
            ? "The enquiry, catalogue or latest revision changed. Reopen the quotation to review it."
            : "Could not save. Check your entries and sign-in.",
        );
        return;
      }
      await load();
      say(
        path
          ? "Customer agreement recorded. No booking or payment was created."
          : "Quotation saved. Review the customer copy below.",
      );
      window.scrollTo(0, 0);
    } catch {
      say(
        "Connection interrupted. Reopen the quotation to check before retrying.",
      );
    } finally {
      wait(false);
    }
  }

  return (
    <div className="quotes">
      <button disabled={busy} onClick={back}>
        <ArrowLeft />
        {backLabel}
      </button>
      {message && <p role="status">{message}</p>}
      {mode === "view" ? (
        <>
          {schedule && data.event.status !== "Closed" && (
            <div className="bookingGuide">
              <strong>
                {latest?.accepted_at
                  ? "Price agreed"
                  : q
                    ? "Review your offer"
                    : "Prepare the quotation"}
              </strong>
              <p>
                {latest?.accepted_at
                  ? latest.offered_total === 0
                    ? "No advance is required. Review the dates to confirm."
                    : "Open Payments & receipts to check payments or record an advance, then review the booking."
                  : "Mark the latest offer agreed only after the customer accepts. This locks the price."}
              </p>
              {latest?.accepted_at && latest.offered_total === 0 && (
                <button className="primary" onClick={schedule}>
                  Review booking
                </button>
              )}
            </div>
          )}
          <div className="row toolbar">
            <h2>Quotations</h2>
            {latest?.accepted_at && (
              <button className="primary" onClick={() => showPayments(true)}>
                Payments & receipts
              </button>
            )}
            {!locked && (
              <button
                className="primary"
                onClick={() => start("new")}
                disabled={busy}
              >
                <Plus />
                {q ? "New itemised revision" : "Create quotation"}
              </button>
            )}
          </div>
          {!q ? (
            <section className="card">
              <Identity info={data.event} />
              <p>
                {locked
                  ? "This enquiry is closed."
                  : "Choose a rental rate or package and add accessories to prepare the first offer."}
              </p>
            </section>
          ) : (
            <>
              <div className="toolbar">
                {data.history.map((v, i) => (
                  <button
                    key={v.id}
                    aria-pressed={index === i}
                    onClick={() => {
                      select(i);
                      say("");
                    }}
                  >
                    Rev {v.revision}
                    {v.accepted_at ? " · Agreed" : ""}
                  </button>
                ))}
              </div>
              <div className="toolbar">
                <button onClick={() => window.print()}>
                  <Printer />
                  Print / Save PDF
                </button>
                {!locked && index === 0 && (
                  <>
                    <button onClick={() => start("price")} disabled={busy}>
                      Negotiate price
                    </button>
                    <button
                      className="primary"
                      disabled={busy}
                      onClick={() => {
                        if (
                          window.confirm(
                            "Record customer agreement at " +
                              money(cents(q.offered_total)) +
                              "? This locks the quotation for this enquiry.",
                          )
                        )
                          void send("/" + q.revision + "/accept", {});
                      }}
                    >
                      Mark agreed
                    </button>
                  </>
                )}
              </div>
              {q.internal_note && <p>Private note · {q.internal_note}</p>}
              <QuoteSheet quote={q} enquiry={enquiry} superseded={index !== 0} />
            </>
          )}
        </>
      ) : (
        <QuoteEditor
          data={data}
          mode={mode}
          busy={busy}
          saveRevision={body => send("", body)}
          say={say}
          cancel={() => {
            edit("view");
            say("");
          }}
        />
      )}
    </div>
  );
}
