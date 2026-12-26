import { useEffect, useState } from "react";

export const roles: Record<string, { name: string; description: string }> = {
  STAFF: { name: "Staff", description: "View and complete assigned tasks." },
  EVENT_MANAGER: {
    name: "Event manager",
    description:
      "View and complete team tasks for confirmed and preparing events.",
  },
  STOCK_VIEWER: {
    name: "Stock viewer",
    description:
      "Complete assigned tasks and view stock counts without prices or suppliers.",
  },
  ACCOUNTS_VIEWER: {
    name: "Accounts viewer",
    description:
      "Complete assigned tasks and view month-to-date collections by method and currency.",
  },
};
export type Role = keyof typeof roles;
type Member = {
  id: string;
  name: string;
  job: string;
  login_id: string | null;
  active: boolean;
  role: Role;
  access_state: string | null;
};
type RecordSet = {
  members: Member[];
  custom?: {
    code: string;
    name: string;
    team: boolean;
    stock: boolean;
    collections: boolean;
  }[];
  activity: {
    staff_id: string;
    name: string;
    actor: string | null;
    happened_at: string;
  }[];
  history: {
    staff_id: string;
    actor: string;
    name: string;
    old_role: Role;
    new_role: Role;
    changed_at: string;
  }[];
};
export function Security({
  email,
  staff,
}: {
  email: string;
  staff: () => void;
}) {
  const [data, set] = useState<RecordSet>();
  const catalogue = { ...roles };
  for (const c of data?.custom ?? []) {
    catalogue[c.code] = {
      name: c.name,
      description: [
        c.team
          ? "View and complete team tasks."
          : "View and complete assigned tasks.",
        c.stock && "View stock counts.",
        c.collections && "View month-to-date collections.",
      ]
        .filter(Boolean)
        .join(" "),
    };
  }
  const [feedback, report] = useState("");
  async function create(form: HTMLFormElement) {
    const fields = new FormData(form);
    wait(true);
    report("");
    try {
      const { token } = await (await fetch("/api/auth/csrf")).json();
      const res = await fetch("/api/bookings/roles", {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-CSRF-TOKEN": token },
        body: JSON.stringify({
          name: fields.get("name"),
          team: fields.has("team"),
          stock: fields.has("stock"),
          collections: fields.has("collections"),
        }),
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
  const [message, say] = useState("");
  const [busy, wait] = useState(false);
  const [query, search] = useState("");
  const [draft, choose] = useState<{ id: string; role: Role }>();
  async function load() {
    const r = await fetch("/api/bookings/security", { cache: "no-store" });
    if (!r.ok) throw Error();
    set(await r.json());
    choose(undefined);
  }
  function refresh() {
    say("");
    load().catch(() => say("Access details unavailable. Refresh to retry."));
  }
  useEffect(refresh, []);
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
      const { token } = await (await fetch("/api/auth/csrf")).json();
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
      const { token } = await (await fetch("/api/auth/csrf")).json();
      const r = await fetch("/api/bookings/staff/" + m.id + "/role", {
        method: "PUT",
        headers: { "Content-Type": "application/json", "X-CSRF-TOKEN": token },
        body: JSON.stringify({ expected: m.role, role: next }),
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
  const visible = data?.members.filter((m) =>
    [m.name, m.job, m.login_id, catalogue[m.role].name]
      .join(" ")
      .toLowerCase()
      .includes(query.trim().toLowerCase()),
  );
  return (
    <section className="contacts bookings security">
      <div className="row">
        <h2>Users & security</h2>
        <button disabled={busy} onClick={refresh}>
          Refresh
        </button>
      </div>
      <div className="bookingGuide">
        <strong>Owner · {email}</strong>
        <p>
          Only the owner manages access, customer records, bookings and
          payments. Each employee has one role. Their job title does not grant
          permissions.
        </p>
        <button className="primary" onClick={staff}>
          Manage staff logins
        </button>
      </div>
      <details className="card">
        <summary>Create custom role</summary>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void create(e.currentTarget);
          }}
        >
          <label>
            Role name
            <input
              name="name"
              required
              minLength={2}
              maxLength={50}
              placeholder="Floor lead"
            />
          </label>
          <p>
            All roles include assigned tasks. Choose extra permissions for this
            business.
          </p>
          {Object.entries({
            team: "View and complete team tasks",
            stock: "View stock counts",
            collections: "View monthly collection totals",
          }).map(([key, label]) => (
            <label
              key={key}
              style={{
                display: "flex",
                alignItems: "center",
                gap: 10,
                marginBottom: 14,
              }}
            >
              <input
                type="checkbox"
                style={{ width: 20, height: 20, minHeight: 20 }}
                name={key}
              />
              {label}
            </label>
          ))}
          <p>
            Saved roles are fixed. To change permissions, create another role
            and reassign staff.
          </p>
          <button className="primary" disabled={busy}>
            Create role
          </button>
          <p role="status">{feedback}</p>
        </form>
      </details>
      <details className="card">
        <summary>Compare role permissions</summary>
        {Object.values(catalogue).map((r) => (
          <p key={r.name}>
            <strong>{r.name}</strong> · {r.description}
          </p>
        ))}
      </details>
      <div className="tools">
        <input
          type="search"
          aria-label="Find user"
          placeholder="Search by name, job, staff ID or role"
          value={query}
          onChange={(e) => search(e.target.value)}
        />
      </div>
      <p role="status">{message}</p>
      {!data && !message && <p>Loading users…</p>}
      {visible?.length === 0 && (
        <p>
          {query
            ? "No matching users."
            : "Add a team member under Staff to get started."}
        </p>
      )}
      {visible?.map((m) => {
        const enabled = m.active && m.access_state === "Active";
        const next = draft?.id === m.id ? draft.role : m.role;
        return (
          <article className="card record" key={m.id}>
            <div className="row">
              <h2>{m.name}</h2>
              <strong>
                {m.active ? (m.access_state ?? "No login") : "Inactive"}
              </strong>
            </div>
            <p>
              {m.job} · {m.login_id ?? "#" + m.id.slice(0, 6)}
            </p>
            {enabled ? (
              <>
                <strong>Current role · {catalogue[m.role].name}</strong>
                <div className="tools">
                  <label>
                    Access role
                    <select
                      disabled={busy}
                      value={next}
                      onChange={(e) =>
                        choose({ id: m.id, role: e.target.value as Role })
                      }
                    >
                      {Object.entries(catalogue).map(([key, r]) => (
                        <option key={key} value={key}>
                          {r.name}
                        </option>
                      ))}
                    </select>
                  </label>
                  <button
                    className="primary"
                    disabled={busy || next === m.role}
                    onClick={() => change(m, next)}
                  >
                    Save role
                  </button>
                </div>
                <p>{catalogue[next].description}</p>
                <button
                  disabled={busy}
                  className="link"
                  onClick={() => signOut(m)}
                >
                  Sign out all devices
                </button>
              </>
            ) : (
              <p>
                Activate this employee’s login under Staff before assigning a
                role.
              </p>
            )}
          </article>
        );
      })}
      <details>
        <summary>Employee sign-in activity</summary>
        <p>
          Latest 50 successful sign-ins and owner sign-outs in IST. This history
          does not show who is currently online.
        </p>
        {data?.activity?.length === 0 && <p>No activity yet.</p>}
        {data?.activity?.map((a, i) => (
          <article className="reportLine" key={i}>
            <strong>
              {a.name} · #{a.staff_id.slice(0, 6)}
            </strong>
            <span>
              {a.actor
                ? "Signed out by owner #" + a.actor.slice(0, 6)
                : "Signed in"}
            </span>
            <small>
              {new Date(a.happened_at).toLocaleString("en-IN", {
                timeZone: "Asia/Kolkata",
              })}{" "}
              IST
            </small>
          </article>
        ))}
      </details>
      <h2>Recent role changes</h2>
      {data && !data.history.length && <p>No role changes yet.</p>}
      {data?.history.map((h, i) => (
        <article className="reportLine" key={i}>
          <strong>
            {h.name} · #{h.staff_id.slice(0, 6)}
          </strong>
          <span>
            {catalogue[h.old_role].name} → {catalogue[h.new_role].name}
          </span>
          <small>
            Owner #{h.actor.slice(0, 6)} ·{" "}
            {new Date(h.changed_at).toLocaleString("en-IN", {
              timeZone: "Asia/Kolkata",
            })}{" "}
            IST
          </small>
        </article>
      ))}
    </section>
  );
}
