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
  edits?: {
    code: string;
    actor: string;
    before_flags: string;
    after_flags: string;
    happened_at: string;
  }[];
  custom?: {
    revision: number;
    archived: boolean;
    code: string;
    name: string;
    team: boolean;
    stock: boolean;
    collections: boolean;
    bookings: boolean;
    manageStages: boolean;
    quotations: boolean;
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
        c.bookings && "View active bookings.",
        c.manageStages && "Start preparation, start and complete events.",
        c.quotations && "View quotation totals.",
      ]
        .filter(Boolean)
        .join(" "),
    };
  }
  const [editMessage, notice] = useState("");
  const activeRoles = Object.entries(catalogue).filter(
    ([key]) => !data?.custom?.some((c) => c.code === key && c.archived),
  );
  async function edit(
    c: NonNullable<RecordSet["custom"]>[number],
    form?: HTMLFormElement,
  ) {
    const f = form && new FormData(form);
    const flags = f
      ? {
          team: f.has("team"),
          stock: f.has("stock"),
          collections: f.has("collections"),
          bookings: f.has("bookings") || f.has("manageStages"),
          manageStages: f.has("manageStages"),
          quotations: f.has("quotations"),
        }
      : {
          team: c.team,
          stock: c.stock,
          collections: c.collections,
          bookings: c.bookings,
          manageStages: c.manageStages,
          quotations: c.quotations,
        };
    const affected = data?.members.filter((m) => m.role === c.code).length ?? 0;
    const summary = [
      flags.team ? "Team tasks" : "Own tasks",
      flags.stock ? "Stock visible" : "Stock hidden",
      flags.collections ? "Collections visible" : "Collections hidden",
      flags.bookings ? "Bookings visible" : "Bookings hidden",
      flags.manageStages
        ? "Can start preparation, start and complete events"
        : "No booking changes",
      flags.quotations ? "Quotation totals visible" : "Quotation totals hidden",
    ].join(" · ");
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
      const { token } = await (await fetch("/api/auth/csrf")).json();
      const response = await fetch("/api/bookings/roles/" + c.code, {
        method: "PUT",
        headers: { "Content-Type": "application/json", "X-CSRF-TOKEN": token },
        body: JSON.stringify({
          ...flags,
          revision: c.revision,
          archived: !form,
        }),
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
          bookings: fields.has("bookings") || fields.has("manageStages"),
          manageStages: fields.has("manageStages"),
          quotations: fields.has("quotations"),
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
          Only the owner manages access, customer records, booking confirmation,
          cancellation, closure and payments. Each employee has one role. Their
          job title does not grant permissions.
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
            bookings: "View active bookings and spaces",
            manageStages:
              "Manage booking stages (includes viewing all active bookings)",
            quotations: "View quotation totals and acceptance status",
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
          <p>You can edit permissions below. Role names are permanent.</p>
          <button className="primary" disabled={busy}>
            Create role
          </button>
          <p role="status">{feedback}</p>
        </form>
      </details>
      <details className="card">
        <summary>Compare role permissions</summary>
        <p>
          Everyone can complete assigned tasks. Team access includes tasks
          assigned to others. Stage managers can start preparation, start events
          and mark events complete. Quotation totals, stock and collections are
          read-only. Quotation access includes prices even when collections are
          hidden.
        </p>
        <div style={{ overflowX: "auto" }}>
          <table className="roleMatrix">
            <thead>
              <tr>
                <th scope="col">Role</th>
                <th scope="col">Team tasks</th>
                <th scope="col">Stock counts</th>
                <th scope="col">Monthly collections</th>
                <th scope="col">Active bookings</th>
                <th scope="col">Quotation totals</th>
                <th scope="col">Manage stages</th>
              </tr>
            </thead>
            <tbody>
              {activeRoles.map(([key, r]) => {
                const c = data?.custom?.find((x) => x.code === key);
                const flags = c
                  ? [
                      c.team,
                      c.stock,
                      c.collections,
                      c.bookings,
                      c.quotations,
                      c.manageStages,
                    ]
                  : [
                      key === "EVENT_MANAGER",
                      key === "STOCK_VIEWER",
                      key === "ACCOUNTS_VIEWER",
                      false,
                      false,
                      false,
                    ];
                return (
                  <tr key={key}>
                    <th scope="row">{r.name}</th>
                    {flags.map((allowed, i) => (
                      <td key={i}>{allowed ? "Yes" : "No"}</td>
                    ))}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </details>
      <section className="card permissionEditor">
        <h3>Manage custom roles</h3>
        <p>
          Assigned tasks are always included. Changes apply to everyone with the
          role.
        </p>
        {data?.custom
          ?.filter((c) => !c.archived)
          .map((c) => {
            const assigned = data.members.filter((m) => m.role === c.code);
            return (
              <details key={c.code}>
                <summary>
                  Edit {c.name} · {assigned.length} assigned
                </summary>
                <form
                  key={c.revision}
                  onSubmit={(e) => {
                    e.preventDefault();
                    void edit(c, e.currentTarget);
                  }}
                >
                  <p>
                    {assigned.map((m) => m.name).join(", ") ||
                      "No employees assigned"}
                  </p>
                  {(
                    [
                      "team",
                      "stock",
                      "collections",
                      "bookings",
                      "quotations",
                      "manageStages",
                    ] as const
                  ).map((key) => (
                    <label key={key}>
                      <input
                        name={key}
                        type="checkbox"
                        defaultChecked={c[key]}
                      />
                      {
                        {
                          team: "View and complete team tasks",
                          stock: "View stock counts",
                          collections: "View monthly collection totals",
                          bookings: "View active bookings and spaces",
                          manageStages:
                            "Manage booking stages (includes viewing all active bookings)",
                          quotations:
                            "View quotation totals and acceptance status",
                        }[key]
                      }
                    </label>
                  ))}
                  <button disabled={busy} className="primary">
                    Save permissions
                  </button>
                  {!assigned.length && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => edit(c)}
                    >
                      Archive role
                    </button>
                  )}
                </form>
              </details>
            );
          })}
        <p role="status">{editMessage}</p>
        <details>
          <summary>Permission change history</summary>
          {!data?.edits?.length && <p>No edits yet.</p>}
          {data?.edits?.map((h, i) => (
            <article key={i}>
              <strong>{catalogue[h.code]?.name}</strong>
              <p>
                {h.before_flags} → {h.after_flags}
              </p>
              <small>
                Owner #{h.actor.slice(0, 6)} ·{" "}
                {new Date(h.happened_at).toLocaleString("en-IN", {
                  timeZone: "Asia/Kolkata",
                })}{" "}
                IST
              </small>
            </article>
          ))}
        </details>
      </section>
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
                      {activeRoles.map(([key, r]) => (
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
