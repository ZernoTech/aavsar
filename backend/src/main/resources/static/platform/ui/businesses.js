import { el, date, price, report } from "./display.js";
import { post } from "./api.js";

function approvalForm(form, r, update) {
  form.onsubmit = (e) => {
    e.preventDefault();
    const day = form.querySelector("input[type=date]");
    const through = day.value;
    const reference = form.querySelector("input[type=text]").value.trim();
    if (!through) return report("Refresh and check the proposed term.");
    if (
      !confirm(
        "Approve " +
          r.business +
          " (" +
          r.id +
          ") through " +
          through +
          " IST? This changes access immediately.",
      )
    )
      return;
    return update(async () => {
      const result = await post("approve", {
        id: r.id,
        requested: r.requested,
        through,
        reference,
      });
      if (result.status === 204) return "Approved renewal for " + r.business + ".";
      report(
        result.status === 409
          ? "Refresh and check the request. The new term must extend all current access."
          : "Approval failed. Check the date and reference.",
      );
    }, "Connection interrupted. Refresh and check history before retrying.");
  };
}

function businessCard(r, update) {
  const card = el("card").content.cloneNode(true),
    get = (s) => card.querySelector(s);
  get("h2").textContent = r.business;
  get("small").textContent = r.id;
  get("mark").textContent = r.status;
  get(".dates").textContent = [
    ["Trial end", r.trial_end],
    ["Paid term end", r.paid_end],
    ["Grace end", r.grace_end],
  ]
    .filter((a) => a[1])
    .map(([k, v]) => k + " · " + date(v))
    .join("  /  ");
  if (r.current_plan)
    get(".dates").append(" / Approved plan · " + price(r.current_plan));
  if (r.requested_plan) {
    get("section p").prepend(
      "Requested plan · " + price(r.requested_plan) + ". ",
    );
    const day = get("input[type=date]");
    day.value = r.proposed_end;
    day.readOnly = true;
  }
  get("strong").textContent = r.requested
    ? "Renewal requested · " + date(r.requested)
    : "";
  if (
    !r.requested ||
    ["Suspended", "Cancelled", "Disabled"].includes(r.status)
  )
    get("section").remove();
  else approvalForm(get("form"), r, update);

  if (!r.history.length) get("details").remove();
  for (const h of r.history) {
    const p = document.createElement("p");
    p.textContent =
      date(h.at) +
      " · " +
      h.by +
      " · " +
      (h.number || "Legacy approval") +
      (h.reference ? " · " + h.reference : "") +
      (h.plan ? " · " + price(h.plan) : "") +
      " · Access ends " +
      date(h.until);
    get("details").append(p);
  }
  return card;
}

export function render(rows, update) {
  const list = el("list"),
    filter = el("filter").value,
    q = el("search").value.trim().toLowerCase();
  list.replaceChildren();
  el("counts").replaceChildren();
  for (const [label, n] of [
    ["Pending requests", rows.filter((r) => r.requested).length],
    ["Businesses", rows.length],
    ...["Trial", "Active", "Grace period", "Expired"].map((s) => [
      s,
      rows.filter((r) => r.status === s).length,
    ]),
  ]) {
    const box = document.createElement("div"),
      num = document.createElement("b");
    num.textContent = n;
    box.append(num, label);
    el("counts").append(box);
  }
  for (const r of rows) {
    if (!(r.business + " " + r.id).toLowerCase().includes(q)) continue;
    if (
      filter === "Pending renewal"
        ? !r.requested
        : filter !== "All businesses" && r.status !== filter
    )
      continue;
    list.append(businessCard(r, update));
  }
  if (!list.childElementCount)
    list.textContent = "No matching businesses.";
}
