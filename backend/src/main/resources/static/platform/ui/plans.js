import { el, price, report } from "./display.js";
import { post } from "./api.js";

export function planControls(update) {
  function changePlan(path, body) {
    return update(async () => {
      const res = await post("plans" + path, body);
      if (res.status !== 204)
        return report(
          res.status === 409
            ? "Plan changed or name already in use for this period. Refresh and check the catalogue."
            : "Check the plan name, period and price.",
        );
      if (!path) el("publish").reset();
      return path ? "Plan archived." : "Plan published.";
    }, "Refresh and check the catalogue before retrying.");
  }

  el("publish").onsubmit = (e) => {
    e.preventDefault();
    const f = new FormData(e.target),
      plan = {
        name: f.get("label").trim(),
        months: Number(f.get("months")),
        spaces: Number(f.get("spaces")) || undefined,
        staff: Number(f.get("staff")) || undefined,
        inr: Number(f.get("amount")),
      };
    if (
      plan.name &&
      confirm("Publish " + price(plan) + " to all businesses?")
    )
      changePlan("", plan);
  };

  function catalog(plans) {
    const root = el("catalog");
    root.replaceChildren();
    if (!plans.length)
      root.textContent =
        "No published plans. Owners can request a manual renewal.";
    for (const p of plans) {
      const row = document.createElement("div"),
        name = document.createElement("b"),
        button = document.createElement("button");
      row.className = "line";
      name.className = "grow";
      name.textContent = price(p);
      button.textContent = "Archive";
      button.onclick = () => {
        if (confirm("Archive " + price(p) + " for new requests?"))
          changePlan("/" + p.id + "/archive", {});
      };
      row.append(name, button);
      root.append(row);
    }
  }

  return catalog;
}
