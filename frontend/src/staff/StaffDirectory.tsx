import type { Member } from "../bookings/model";
import type { useStaffRecords } from "./useStaffRecords";
import type { Assignments } from "./tasks";

function fields(m?: Member) {
  return (
    <>
      <label>
        Staff name
        <input name="name" required maxLength={100} defaultValue={m?.name} />
      </label>
      <label>
        Job title
        <input
          name="job"
          required
          maxLength={80}
          defaultValue={m?.job}
          placeholder="Event coordinator"
        />
      </label>
      <label>
        Phone (optional)
        <input type="tel" name="phone" maxLength={24} defaultValue={m?.phone} />
      </label>
    </>
  );
}

type Props = {
  team: Member[];
  tasks: Assignments;
  query: string;
  search: (value: string) => void;
  viewTasks: (id: string) => void;
  records: Pick<ReturnType<typeof useStaffRecords>, "busy" | "access" | "write" | "invite" | "setInvite">;
};

export function StaffDirectory({ team, tasks, query, search, viewTasks, records }: Props) {
  const { busy, access, write, invite, setInvite } = records;
  return (
    <>
      <p>
        Staff records are for scheduling. Adding someone here does not
        create a login.
      </p>
      <form className="tools card" onSubmit={(e) => write("staff", e)}>
        {fields()}
        <button className="primary" disabled={busy}>
          Add staff
        </button>
      </form>
      <label>
        Search staff
        <input
          type="search"
          value={query}
          onChange={(e) => search(e.target.value)}
          placeholder="Name, job title or phone"
        />
      </label>
      {team
        .filter((m) =>
          [m.name, m.job, m.phone]
            .join(" ")
            .toLowerCase()
            .includes(query.trim().toLowerCase()),
        )
        .map((m) => {
          const count = tasks.filter(
            (t) => t.staff_id === m.id && t.state === "Open",
          ).length;
          return (
            <article key={m.id} className="card record">
              <div className="row">
                <h2>{m.name}</h2>
                <strong>
                  {m.active ? "Active" : "Inactive"} · #{m.id.slice(0, 6)}
                </strong>
              </div>
              <p>
                {m.job} {m.phone && " · " + m.phone}
              </p>
              <div className="tools">
                <button onClick={() => viewTasks(m.id)}>
                  View tasks · {count} open
                </button>
                <button
                  disabled={busy || count > 0}
                  onClick={() =>
                    write("staff/" + m.id + "/active?active=" + !m.active)
                  }
                >
                  {m.active ? "Deactivate" : "Reactivate"}
                </button>
              </div>
              {count > 0 && (
                <p>Finish or reassign open tasks before deactivating.</p>
              )}
              <details>
                <summary>
                  Login access · {m.access_state ?? "No login"}
                </summary>
                {m.login_id && (
                  <p>
                    Staff ID <strong>{m.login_id}</strong>
                  </p>
                )}
                <p>
                  New, reset and revoked logins default to Staff. Resetting
                  a login removes any extra permissions.
                </p>
                <div className="tools">
                  {m.active && (
                    <button
                      disabled={busy}
                      onClick={() => access(m, "invite")}
                    >
                      {m.login_id ? "Reset login" : "Create login"}
                    </button>
                  )}
                  {m.access_state && m.access_state !== "Disabled" && (
                    <button
                      disabled={busy}
                      onClick={() => access(m, "revoke")}
                    >
                      Revoke access
                    </button>
                  )}
                </div>
                {invite?.id === m.id && m.access_state === "Invited" && (
                  <div className="card">
                    <strong>One-time code · valid for 24 hours</strong>
                    <p>{invite.code}</p>
                    <p>
                      Share this privately. The employee chooses Activate
                      staff on the sign-in page.
                    </p>
                    <button onClick={() => setInvite(undefined)}>
                      Hide code
                    </button>
                  </div>
                )}
              </details>
              <details>
                <summary>Edit staff</summary>
                <form
                  className="tools"
                  key={JSON.stringify(m)}
                  onSubmit={(e) => write("staff/" + m.id, e)}
                >
                  {fields(m)}
                  <button disabled={busy}>Save staff</button>
                </form>
              </details>
            </article>
          );
        })}
    </>
  );
}
