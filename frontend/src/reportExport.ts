import { strToU8, zipSync } from "fflate";
import type { Report } from "./reports/model";

type Cell = string | number | boolean | null;
type Sheet = { name: string; rows: Cell[][] };
function dataset(name: string, records: object[]): Sheet {
  const keys = Object.keys(records[0] ?? {});
  return {
    name,
    rows: keys.length
      ? [
          keys.map((k) => k.replaceAll("_", " ")),
          ...records.map((r) =>
            keys.map((k) => (r as Record<string, Cell>)[k]),
          ),
        ]
      : [["No records"]],
  };
}
function escapeXml(text: string) {
  return text
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}
function csv(cell: Cell) {
  let text = String(cell ?? "");
  if (typeof cell === "string" && /^[\s\uFEFF]*[=+@-]/.test(text))
    text = "'" + text;
  return '"' + text.replaceAll('"', '""') + '"';
}
function excel(sheets: Sheet[]) {
  const ns = "http://schemas.openxmlformats.org/spreadsheetml/2006/main";
  const rel =
    "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
  const types = "application/vnd.openxmlformats-officedocument.spreadsheetml.";
  const files: Record<string, Uint8Array> = {};
  const add = (file: string, body: string) => {
    files[file] = strToU8(
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' + body,
    );
  };
  function relations(parts: string) {
    return (
      '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
      parts +
      "</Relationships>"
    );
  }
  add(
    "_rels/.rels",
    relations(
      `<Relationship Id="rId1" Type="${rel}/officeDocument" Target="xl/workbook.xml"/>`,
    ),
  );
  const each = (fn: (s: Sheet, i: number) => string) =>
    sheets.map((s, n) => fn(s, n + 1)).join("");
  add(
    "[Content_Types].xml",
    `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="${types}sheet.main+xml"/>${each((_, i) => `<Override PartName="/xl/worksheets/sheet${i}.xml" ContentType="${types}worksheet+xml"/>`)}</Types>`,
  );
  add(
    "xl/workbook.xml",
    `<workbook xmlns="${ns}" xmlns:r="${rel}"><sheets>${each((s, i) => `<sheet name="${escapeXml(s.name)}" sheetId="${i}" r:id="rId${i}"/>`)}</sheets></workbook>`,
  );
  add(
    "xl/_rels/workbook.xml.rels",
    relations(
      each(
        (_, i) =>
          `<Relationship Id="rId${i}" Type="${rel}/worksheet" Target="worksheets/sheet${i}.xml"/>`,
      ),
    ),
  );
  sheets.forEach(({ rows }, index) => {
    const cols = rows[0]
      .map((_, i) => {
        const width = rows.reduce(
          (w, r) => Math.max(w, Math.min(String(r[i] ?? "").length + 3, 55)),
          15,
        );
        return `<col min="${i + 1}" max="${i + 1}" width="${width}" customWidth="1"/>`;
      })
      .join("");
    const body = rows
      .map(
        (row, i) =>
          `<row r="${i + 1}">${row
            .map((value, j) => {
              const ref = String.fromCharCode(65 + j) + (i + 1);
              return typeof value === "number"
                ? `<c r="${ref}"><v>${value}</v></c>`
                : `<c r="${ref}" t="inlineStr"><is><t xml:space="preserve">${escapeXml(String(value ?? ""))}</t></is></c>`;
            })
            .join("")}</row>`,
      )
      .join("");
    add(
      "xl/worksheets/sheet" + (index + 1) + ".xml",
      `<worksheet xmlns="${ns}"><cols>${cols}</cols><sheetData>${body}</sheetData></worksheet>`,
    );
  });
  return new Uint8Array(zipSync(files));
}
export function downloadReport(
  r: Report,
  business: string,
  range: { from: string; to: string },
  format: "csv" | "xlsx",
) {
  const sheets = [
    dataset("Period", [
      { business, ...range, timezone: "IST", calendar_days: r.days },
    ]),
    dataset("Monthly", r.trend),
    dataset("Conversion", r.conversion),
    dataset("Direct costs", r.costs),
    dataset(
      "Profit and loss",
      (r.operating?.statements ?? []).map((s) => ({
        currency: s.currency,
        closed_sales: s.sales,
        recorded_direct_cost: s.direct,
        events_missing_costs: s.missing,
        contribution: s.contribution,
        operating_expenses_including_schedules: s.overhead,
        operating_result: s.profit,
      })),
    ),
    dataset(
      "Overhead",
      Object.entries(r.operating?.categories ?? {}).flatMap(
        ([currency, values]) =>
          Object.entries(values).map(([category, amount]) => ({
            currency,
            category,
            amount,
          })),
      ),
    ),
    dataset("Totals", r.totals),
    dataset("Payments", r.collections),
    dataset("Events", r.events),
    dataset(
      "Spaces",
      r.spaces.map((s) => ({
        ...s,
        occupancy_percent: Math.round((s.hours * 10000) / (24 * r.days)) / 100,
      })),
    ),
    dataset("Inventory", r.inventory),
    dataset("Staff", r.team),
  ];
  const blob =
    format === "xlsx"
      ? new Blob([excel(sheets)], {
          type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        })
      : new Blob(
          [
            "\uFEFF" +
              [
                ["Report", "Record", "Field", "Value"],
                ...sheets.flatMap(({ name, rows }) =>
                  rows
                    .slice(1)
                    .flatMap((row, i) =>
                      row.map((cell, j) => [name, i + 1, rows[0][j], cell]),
                    ),
                ),
              ]
                .map((row) => row.map(csv).join(","))
                .join("\r\n"),
          ],
          { type: "text/csv;charset=utf-8" },
        );
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = "Aavsar-" + range.from + "-" + range.to + "." + format;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}
