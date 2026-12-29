import { columns, permissionKeys, permissions, type CustomRole } from "./roles";
import type { Permissions } from "./usePermissions";

function PermissionFields({ role }: { role?: CustomRole }) {
  return permissionKeys.map((key) => (
    <label
      key={key}
      style={role ? undefined : {
        display: "flex", alignItems: "center", gap: 10, marginBottom: 14,
      }}
    >
      <input
        type="checkbox"
        name={key}
        defaultChecked={role?.[key]}
        style={role ? undefined : { width: 20, height: 20, minHeight: 20 }}
      />
      {permissions[key]}
    </label>
  ));
}

export function RoleSettings({ access }: { access: Permissions }) {
  const { busy, create, feedback, data, edit, editMessage, catalogue } = access;
  return (
    <>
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
          <PermissionFields />
          <p>You can edit permissions below. Role names are permanent.</p>
          <button className="primary" disabled={busy}>
            Create role
          </button>
          <p role="status">{feedback}</p>
        </form>
      </details>
      <RoleMatrix access={access} />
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
                  <PermissionFields role={c} />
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
    </>
  );
}

function RoleMatrix({ access }: { access: Permissions }) {
  const { activeRoles } = access;
  return (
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
              {permissionKeys.map((permission) => (
                <th key={permission} scope="col">{columns[permission]}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {activeRoles.map(([code, role]) => (
              <tr key={code}>
                <th scope="row">{role.name}</th>
                {permissionKeys.map((permission) => (
                  <td key={permission}>{role.flags[permission] ? "Yes" : "No"}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </details>
  );
}
