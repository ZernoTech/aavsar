import { logout, read, session } from "./api.js";
import { render } from "./businesses.js";
import { el, report } from "./display.js";
import { invitations } from "./invitations.js";
import { planControls } from "./plans.js";

let rows = [];
let busy = false;
const catalog = planControls(update);
const redraw = () => render(rows, update);

async function load(message) {
  try {
    const { plans } = await session();
    void invitations();
    catalog(plans ?? []);
    rows = await read("businesses");
    redraw();
    report(message);
  } catch {
    rows = [];
    redraw();
    report("Unable to load subscriptions. Refresh to retry.");
  }
}

// Keep plan changes, approvals and manual refreshes in order. An invitation
// refresh is independent and never submits a plan or a subscription change.
async function update(action, failure) {
  if (busy) return;
  busy = true;
  const controls = document.querySelectorAll("#refresh, #publish button, #catalog button, #list form button");
  for (const button of controls) button.disabled = true;
  try {
    const message = action ? await action() : "";
    if (message !== undefined) await load(message);
  } catch {
    report(failure);
  } finally {
    busy = false;
    for (const button of controls) button.disabled = false;
  }
}

const refresh = () => update(null, "Unable to refresh subscriptions.");
el("refresh").onclick = refresh;
el("search").oninput = redraw;
el("filter").onchange = redraw;
el("logout").onclick = () => logout().catch(() => report("Sign out failed. Refresh and retry."));
window.onpageshow = (e) => {
  if (e.persisted) location.reload();
};
refresh();
