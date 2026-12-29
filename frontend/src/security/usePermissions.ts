import { useEffect, useState } from "react";
import { readJson, writeJson } from "../api";
import {
  permissionSummary, readPermissions, roleCatalogue,
  type CustomRole, type Member, type RecordSet, type Role,
} from "./roles";

export function usePermissions() {
  const [data, set] = useState<RecordSet>();
  const [editMessage, notice] = useState("");
  const [feedback, report] = useState("");
  const [message, say] = useState("");
  const [busy, wait] = useState(false);
  const [draft, choose] = useState<{ id: string; role: Role }>();
  async function load() {
    set(await readJson<RecordSet>("/api/bookings/security"));
    choose(undefined);
  }
  function refresh() {
    say("");
    load().catch(() => say("Access details unavailable. Refresh to retry."));
  }
  useEffect(refresh, []);
  const { catalogue, activeRoles } = roleCatalogue(data);

  async function edit(c: CustomRole, form?: HTMLFormElement) {
    const flags = form
      ? readPermissions(new FormData(form))
      : {
          team: c.team,
          stock: c.stock,
          collections: c.collections,
          bookings: c.bookings,
          manageStages: c.manageStages,
          quotations: c.quotations,
        };
    const affected = data?.members.filter((m) => m.role === c.code).length ?? 0;
    const summary = permissionSummary(flags);
    if (
      !window.confirm(
        form
          ? `Save permissions for ${c.name}?\n${summary}\nAll assigned employees (${affected}) will need to sign in again.`
          : `Archive ${c.name}? Its name will remain reserved and its history will be kept.`,
      )
    )
      return;
    wait(true);
    notice("");
    try {
      const response = await writeJson("/api/bookings/roles/" + c.code, "PUT", {
        ...flags,
        revision: c.revision,
        archived: !form,
      });
      if (response.status === 409)
        return notice(
          "No change saved. Refresh and check the current permissions and assignments.",
        );
      if (!response.ok) throw Error();
      await load();
      notice(
        form
          ? "Permissions saved. Affected employees must sign in again."
          : "Role archived.",
      );
    } catch {
      notice("Could not verify this change. Refresh to check permissions.");
    } finally {
      wait(false);
    }
  }

  async function create(form: HTMLFormElement) {
    const fields = new FormData(form);
    wait(true);
    report("");
    try {
      const res = await writeJson("/api/bookings/roles", "POST", {
        name: fields.get("name"),
        ...readPermissions(fields),
      });
      if (res.status === 409) return report("That role name is already taken.");
      if (res.status === 400)
        return report(
          "Choose a unique name of 2–50 characters. Built-in names are reserved.",
        );
      if (!res.ok) throw Error();
      await load();
      form.reset();
      report(
        "Role created. Choose it under Access role for an employee below.",
      );
    } catch {
      report("Could not verify creation. Refresh and check the role list.");
    } finally {
      wait(false);
    }
  }

  async function signOut(m: Member) {
    if (
      !window.confirm(
        "Sign out " +
          m.name +
          " (" +
          m.login_id +
          ") on every device? They can sign back in with their existing password. To block access, revoke their login under Staff.",
      )
    )
      return;
    wait(true);
    say("");
    try {
      const { token } = await readJson<{ token: string }>("/api/auth/csrf");
      const response = await fetch(
        "/api/bookings/staff/" + m.id + "/sign-out",
        { method: "POST", headers: { "X-CSRF-TOKEN": token } },
      );
      if (!response.ok) throw Error();
      await load();
      say(
        "Ended all sessions for " +
          m.name +
          ". Their password and role are unchanged.",
      );
    } catch {
      say("Could not verify sign-out. Refresh and check recent activity.");
    } finally {
      wait(false);
    }
  }

  async function change(m: Member, next: Role) {
    if (
      !window.confirm(
        "Change " +
          m.name +
          " (" +
          m.login_id +
          ") from " +
          catalogue[m.role].name +
          " to " +
          catalogue[next].name +
          "? " +
          catalogue[next].description +
          " They will need to sign in again.",
      )
    )
      return;
    wait(true);
    say("");
    try {
      const r = await writeJson("/api/bookings/staff/" + m.id + "/role", "PUT", {
        expected: m.role,
        role: next,
      });
      if (!r.ok) throw Error();
      await load();
      say(
        m.name +
          " now has the " +
          catalogue[next].name +
          " role. Ask them to sign in again.",
      );
    } catch {
      say(
        "Could not verify the change. Refresh and check the current role before retrying.",
      );
    } finally {
      wait(false);
    }
  }

  return {
    data, catalogue, activeRoles, busy, refresh, draft, choose,
    create, feedback, edit, editMessage, change, signOut, message,
  };
}

export type Permissions = ReturnType<typeof usePermissions>;
