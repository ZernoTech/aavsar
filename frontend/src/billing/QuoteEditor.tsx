import { useState, type FormEvent } from "react";
import { Plus } from "lucide-react";
import { amount, cents, quoteMoney, type Line, type QuotationData } from "./model";
import { Identity } from "./QuoteSheet";

const blank = (): Line => ({
  product: null,
  description: "",
  rate: 0,
  quantity: 1,
});

export function QuoteEditor({ data, mode, busy, saveRevision, say, cancel }: {
  data: QuotationData;
  mode: "new" | "price";
  busy: boolean;
  saveRevision: (body: object) => void;
  say: (text: string) => void;
  cancel: () => void;
}) {
  const latest = data.history[0];
  const [lines, items] = useState<Line[]>(() => [blank()]);
  const [currency, unit] = useState(latest?.currency ?? data.catalogue[0]?.currency ?? "INR");
  const [offer, price] = useState(mode === "price" ? String(latest.offered_total) : "");
  const money = quoteMoney(currency);
  const snapshot = mode === "price" ? latest?.snapshot : undefined;
  const standard = snapshot
    ? cents(latest.standard_total)
    : lines.reduce((n, l) => n + amount(l), 0);
  const total = offer === "" ? standard : cents(Number(offer));
  const catalogue = data.catalogue.filter((p) => p.currency === currency);
  function update(i: number, l: Line) {
    items(lines.map((old, k) => (i === k ? l : old)));
  }

  function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    if (!Number.isSafeInteger(standard) || !Number.isSafeInteger(total)) {
      say("The total is too large. Reduce quantities or rates.");
      return;
    }
    saveRevision({
      previous: latest?.revision ?? 0,
      currency,
      items: snapshot ? [] : lines,
      total: (total / 100).toFixed(2),
      terms: form.get("terms"),
      note: form.get("note"),
    });
  }

  return (
    <form className="card single" onSubmit={save}>
      <Identity info={snapshot?.event ?? data.event} />
      <h2>{snapshot ? "Negotiate price" : "Itemised quotation"}</h2>
      {snapshot ? (
        <p>
          Revision {latest.revision} · {money(cents(latest.offered_total))}.
          All items and rates will be carried forward.
        </p>
      ) : (
        <>
          <label>
            Currency
            <select
              disabled={lines.some((l) => l.product)}
              value={currency}
              onChange={(e) => unit(e.target.value)}
            >
              {["INR", "PKR", "USD", "AED", "GBP", "EUR"].map((c) => (
                <option key={c}>{c}</option>
              ))}
            </select>
          </label>
          <p>
            Choose base rent or a complete package per slot. Enter the
            number of rentals explicitly. Add furniture, décor or equipment
            as separate custom items.
          </p>
          {lines.map((l, i) => (
            <div key={i} className="lineEditor">
              <div className="row">
                <small>ITEM {i + 1}</small>
                {lines.length > 1 && (
                  <button
                    type="button"
                    onClick={() => items(lines.filter((_, k) => k !== i))}
                  >
                    Remove
                  </button>
                )}
              </div>
              <label>
                Rate or package
                <select
                  value={l.product ?? ""}
                  onChange={(e) => {
                    const p = catalogue.find(
                      (x) => x.product === e.target.value,
                    );
                    update(
                      i,
                      p
                        ? {
                            product: p.product,
                            description: p.description,
                            quantity: l.quantity,
                            rate: p.rate,
                          }
                        : blank(),
                    );
                  }}
                >
                  <option value="">Custom item</option>
                  {catalogue.map((p) => (
                    <option
                      key={p.product}
                      disabled={lines.some(
                        (x, k) =>
                          i !== k &&
                          catalogue.find((t) => t.product === x.product)
                            ?.slot === p.slot,
                      )}
                      value={p.product}
                    >
                      {p.preferred ? "★ " : ""}
                      {p.description} · {money(cents(p.rate))}
                    </option>
                  ))}
                </select>
              </label>
              {l.product ? (
                <p>{l.description}</p>
              ) : (
                <label>
                  Description
                  <input
                    required
                    maxLength={300}
                    placeholder="e.g. Banquet chairs"
                    value={l.description}
                    onChange={(e) =>
                      update(i, { ...l, description: e.target.value })
                    }
                  />
                </label>
              )}
              <div className="amounts">
                <label>
                  Quantity
                  <input
                    type="number"
                    required
                    min={1}
                    max={1000000}
                    value={l.quantity || ""}
                    onChange={(e) =>
                      update(i, { ...l, quantity: Number(e.target.value) })
                    }
                  />
                </label>
                <label>
                  Unit price
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    max="9999999999.99"
                    required
                    readOnly={!!l.product}
                    key={l.product ?? "custom" + i}
                    value={l.rate}
                    onChange={(e) =>
                      update(i, { ...l, rate: Number(e.target.value) })
                    }
                  />
                </label>
              </div>
              <p>Line total · {money(amount(l))}</p>
            </div>
          ))}
          <button
            className="actions"
            type="button"
            disabled={lines.length >= 100}
            onClick={() => items([...lines, blank()])}
          >
            <Plus />
            Add item
          </button>
        </>
      )}
      <div className="row quoteTotal">
        <span>Standard total</span>
        <strong>{money(standard)}</strong>
      </div>
      <label>
        Offered total ({currency})
        <input
          type="number"
          min="0"
          step="0.01"
          placeholder={(standard / 100).toFixed(2)}
          value={offer}
          onChange={(e) => price(e.target.value)}
        />
      </label>
      <p>
        Adjustment {money(total - standard)} · Customer pays {money(total)}
      </p>
      <label>
        Customer terms
        <textarea
          name="terms"
          maxLength={2000}
          defaultValue={latest?.terms ?? ""}
        />
      </label>
      <label>
        Private negotiation note
        <textarea
          name="note"
          maxLength={1000}
          placeholder="Excluded from the printed copy"
        />
      </label>
      <div className="row">
        <button className="primary" disabled={busy}>
          {latest ? "Save revision" : "Save quotation"}
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={cancel}
        >
          Cancel
        </button>
      </div>
    </form>
  );
}
