import { useState, useEffect, type FormEvent } from "react";
import type { Data, Member } from "../bookings/model";
import { readJson, writeJson } from "../api";

export function useStaffRecords(onAdded: () => void) {
  const [data, set] = useState<Data>();
  const [msg, say] = useState("");
  const [busy, wait] = useState(false);
  const [invite, setInvite] = useState<{
    id: string;
    code: string;
    login_id: string;
  }>();

  async function load() {
    set(await readJson<Data>("/api/bookings"));
  }
  function refresh() {
    say("");
    load().catch(() => say("Could not load staff. Check your sign-in."));
  }
  useEffect(refresh, []);

  async function write(path: string, e?: FormEvent<HTMLFormElement>) {
    e?.preventDefault();
    const form = e?.currentTarget;
    const values = form ? Object.fromEntries(new FormData(form)) : {};
    if (values.dueOn === "") delete values.dueOn;
    wait(true);
    say("");
    try {
      const res = await writeJson(
        "/api/bookings/" + path,
        path === "staff" ? "POST" : "PUT",
        values,
      );
      if (!res.ok) {
        say(
          res.status === 422
            ? "Active staff limit reached. Review usage in Account before adding or reactivating records."
            : res.status === 409
              ? "Refresh and check open tasks and staff availability before retrying."
              : "Check the fields and your sign-in.",
        );
        return;
      }
      if (path === "staff") {
        form?.reset();
        onAdded();
      }
      await load();
      say("Changes saved.");
    } catch {
      say("Refresh to verify the change before trying again.");
    } finally {
      wait(false);
    }
  }

  async function access(m: Member, action: "invite" | "revoke") {
    if (
      !window.confirm(
        action === "invite"
          ? "Create a one-time code for " +
              m.name +
              "? Any existing password, code and session will stop working."
          : "Revoke access for " + m.name + " immediately?",
      )
    )
      return;
    setInvite(undefined);
    wait(true);
    say("");
    try {
      const { token } = await readJson<{ token: string }>("/api/auth/csrf");
      const r = await fetch(
        "/api/bookings/staff/" + m.id + "/access?action=" + action,
        { method: "POST", headers: { "X-CSRF-TOKEN": token } },
      );
      if (!r.ok) throw Error();
      const result = await r.json();
      if (action === "invite") setInvite({ ...result, id: m.id });
      await load();
      say(
        action === "invite"
          ? "Code created. Share privately with the employee."
          : "Access revoked.",
      );
    } catch {
      say("Refresh to check access. Generate a new code if necessary.");
    } finally {
      wait(false);
    }
  }

  return { data, busy, msg, invite, setInvite, refresh, write, access };
}
