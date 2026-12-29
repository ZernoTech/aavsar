import { useState } from "react";
import type { Role } from "./security/roles";
import { RoleSettings } from "./security/RoleSettings";
import { AccessHistory } from "./security/AccessHistory";
import { usePermissions } from "./security/usePermissions";

export function Security({
  email,
  staff,
}: {
  email: string;
  staff: () => void;
}) {
  const access = usePermissions();
  const { data, busy, refresh, catalogue, activeRoles, message, draft, choose, change, signOut } = access;
  const [query, search] = useState("");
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
      <RoleSettings access={access} />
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
      <AccessHistory data={data} catalogue={catalogue} />
    </section>
  );
}
