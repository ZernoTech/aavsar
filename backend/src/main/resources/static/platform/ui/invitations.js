import { read, post } from "./api.js";
import { el } from "./display.js";

let sending = false;
let version = 0;

export async function invitations() {
  const current = ++version;
  const form = el("invite");
  const list = el("applications");
  form.querySelector("button").disabled = true;
  list.replaceChildren();
  form.onsubmit = (event) => event.preventDefault();
  el("pendingOwners").textContent = "";
  try {
    const { mode, requests } = await read("invitations");
    if (version !== current) return;
    const preview = mode === "preview";
    const disabled = !preview && mode !== "smtp";
    el("mailMode").textContent = preview
      ? "Local preview only. Use an address ending in .test. Open %LOCALAPPDATA%\\ZERNO\\Aavsar\\MailPreview in File Explorer to read the message."
      : disabled ? "Email delivery is disabled. Configure the platform mail settings." : "Live email delivery. Verify the recipient before sending.";
    const submit = form.querySelector("button");
    submit.textContent = preview ? "Create preview" : "Send invitation";
    submit.disabled = disabled;
    el("pendingOwners").textContent = " · " + requests.length;
    if (!requests.length) list.textContent = "No pending invitations.";
    for (const item of requests) {
      const card = document.createElement("article");
      const title = document.createElement("strong");
      title.textContent = item.business + " · " + item.email;
      const status = document.createElement("p");
      status.textContent = item.expires_at
        ? (item.delivery === "preview" ? "Preview" : item.delivery === "smtp" ? "Accepted by mail server" : "Manual code") +
          " · " + (Date.parse(item.expires_at) <= Date.now() ? "Expired" : "Expires " + new Date(item.expires_at).toLocaleString())
        : "Registration awaiting review";
      const action = document.createElement("button");
      action.textContent = preview ? "Create preview" : item.expires_at ? "Resend invitation" : "Approve and email";
      action.disabled = disabled || (preview && !item.email.endsWith(".test"));
      action.onclick = () => deliverInvite(item.business, item.email, true, mode);
      card.append(title, status, action);
      list.append(card);
    }
    form.onsubmit = (event) => {
      event.preventDefault();
      if (disabled) return;
      const fields = new FormData(form);
      deliverInvite(fields.get("business").trim(), fields.get("email").trim(), false, mode);
    };
  } catch {
    if (version !== current) return;
    el("mailMode").textContent = "Cannot load invitations. Refresh after checking the platform setup.";
  }
}

async function deliverInvite(business, email, existing, mode) {
  if (sending || !confirm((mode === "preview" ? "Create local preview for " : "Email an activation code to ") +
    email + " (" + business + ")?" + (existing ? " Any previous code will stop working." : ""))) return;
  sending = true;
  const result = el("delivery");
  result.textContent = "Preparing invitation…";
  try {
    const res = await post("invitations", { business, email, existing, mode });
    if (res.status !== 204) {
      result.textContent = res.status === 409
        ? "Check existing accounts and pending invitations. Wait 60 seconds between sends."
        : res.status === 400 ? "Check the business name and email. Preview requires a .test address."
        : "Invitation failed. Check mail settings and refresh before retrying.";
      return;
    }
    if (!existing) el("invite").reset();
    result.textContent = mode === "preview" ? "Local preview saved. No email sent." : "The mail server accepted the invitation for " + email + ".";
    await invitations();
  } catch {
    result.textContent = "Connection interrupted. Refresh before retrying.";
  } finally { sending = false; }
}
