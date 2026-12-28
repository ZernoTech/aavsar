import { useState, useEffect, type FormEvent } from "react";
import { TaskHistory, StaffOptions, type Data, type Member } from "./bookings";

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

export function Staff({
  view,
  security,
}: {
  security: () => void;
  view: (id: string) => void;
}) {
  const [data, set] = useState<Data>();
  const [msg, say] = useState("");
  const [busy, wait] = useState(false);
  const [query, search] = useState("");
  const [person, filter] = useState("");
  const [status, select] = useState("Open");
  const [tab, show] = useState("Directory");
  async function load() {
    const res = await fetch("/api/bookings", { cache: "no-store" });
    if (!res.ok) throw Error();
    set(await res.json());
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
      const { token } = await (await fetch("/api/auth/csrf")).json();
      const res = await fetch("/api/bookings/" + path, {
        method: path === "staff" ? "POST" : "PUT",
        headers: { "Content-Type": "application/json", "X-CSRF-TOKEN": token },
        body: JSON.stringify(values),
      });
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
        search("");
      }
      await load();
      say("Changes saved.");
    } catch {
      say("Refresh to verify the change before trying again.");
    } finally {
      wait(false);
    }
  }
  const [invite, setInvite] = useState<{
    id: string;
    code: string;
    login_id: string;
  }>();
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
      const { token } = await (await fetch("/api/auth/csrf")).json();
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
  const today = new Intl.DateTimeFormat("sv-SE", {
    timeZone: "Asia/Kolkata",
  }).format(new Date());
  const bookings = new Map(data?.bookings.map((b) => [b.id, b]));
  const tasks = (data?.tasks ?? []).map((t) => {
    const b = bookings.get(t.booking_id)!;
    const state =
      b.stage === "Cancelled" ? "Cancelled" : t.done ? "Done" : "Open";
    return {
      ...t,
      b,
      state,
      late: state === "Open" && t.due_on && t.due_on < today,
    };
  });
  const visible = tasks.filter(
    (t) =>
      (!person || (t.staff_id || "legacy") === person) &&
      (status === "All" ||
        status === t.state ||
        (status === "Overdue" && t.late)),
  );
  const team = data?.staff ?? [];
  return (
    <section className="contacts bookings staff">
      <div className="row">
        <h2>Staff & tasks</h2>
        <button onClick={security}>Manage roles</button>
        <button disabled={busy} onClick={refresh}>
          Refresh
        </button>
      </div>
      <p>
        {team.filter((m) => m.active).length} active staff ·{" "}
        {tasks.filter((t) => t.state === "Open").length} open tasks ·{" "}
        {tasks.filter((t) => t.late).length} overdue
      </p>
      <div className="tools">
        {["Directory", "Task board", "Performance"].map((label) => (
          <button
            key={label}
            className={tab === label ? "primary" : ""}
            onClick={() => show(label)}
          >
            {label}
          </button>
        ))}
      </div>
      <div role="status">{msg}</div>
      {tab === "Performance" && (
        <>
          <p>
            All non-cancelled assignments by current assignee. On-time counts
            include only tasks with a deadline and a recorded completion date
            (IST).
          </p>
          {team.map((m) => {
            const assigned = tasks.filter(
              (t) => t.staff_id === m.id && t.state !== "Cancelled",
            );
            const done = assigned.filter((t) => t.done);
            const measured = done.filter((t) => t.completed_at && t.due_on);
            const onTime = measured.filter(
              (t) =>
                new Intl.DateTimeFormat("sv-SE", {
                  timeZone: "Asia/Kolkata",
                }).format(new Date(t.completed_at!)) <= t.due_on!,
            );
            return (
              <article className="card record" key={m.id}>
                <small>
                  {m.job} · #{m.id.slice(0, 6)}
                </small>
                <h2>{m.name}</h2>
                <p>
                  {done.length} completed · {assigned.length - done.length} open
                  · {assigned.filter((t) => t.late).length} overdue
                </p>
                <strong>
                  {measured.length
                    ? onTime.length + " of " + measured.length + " on time"
                    : "No timed completions"}
                </strong>
              </article>
            );
          })}
        </>
      )}
      {data && tab === "Directory" && (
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
                    <button
                      onClick={() => {
                        filter(m.id);
                        select("All");
                        show("Task board");
                      }}
                    >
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
      )}
      {data && tab === "Task board" && (
        <>
          <p>
            Add tasks in Bookings under Preparation tasks. Due dates use IST.
          </p>
          <div className="tools">
            <select
              aria-label="Staff filter"
              value={person}
              onChange={(e) => filter(e.target.value)}
            >
              <option value="">All staff</option>
              <option value="legacy">Name only</option>
              {team.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name} · #{m.id.slice(0, 6)}
                </option>
              ))}
            </select>
            <select
              aria-label="Task status"
              value={status}
              onChange={(e) => select(e.target.value)}
            >
              {["Open", "Overdue", "Done", "Cancelled", "All"].map((s) => (
                <option key={s}>{s}</option>
              ))}
            </select>
          </div>
          {!visible.length && <p>No tasks match these filters.</p>}
          {visible.map((t) => {
            const path = t.booking_id + "/tasks/" + t.id;
            return (
              <article className="card record" key={t.id}>
                <div className="row">
                  <h2>{t.title}</h2>
                  <strong>{t.late ? "Overdue" : t.state}</strong>
                </div>
                <p>
                  {t.assignee} · {t.due_on ? "Due " + t.due_on : "No due date"}
                </p>
                <button onClick={() => view(t.booking_id)}>
                  {t.b.event_name} · {t.b.starts.replace("T", " ")} →
                </button>
                <TaskHistory task={t} />
                {t.state === "Done" &&
                  ["Confirmed", "Preparing"].includes(t.b.stage) && (
                    <button
                      disabled={busy}
                      onClick={() =>
                        window.confirm(
                          "Reopen " + t.title + " for " + t.assignee + "?",
                        ) && write(path + "?done=false")
                      }
                    >
                      Reopen task
                    </button>
                  )}
                {t.state === "Open" && (
                  <>
                    <form
                      className="tools"
                      key={t.staff_id + ":" + t.due_on}
                      onSubmit={(e) => write(path + "/assignment", e)}
                    >
                      <select
                        name="staffId"
                        aria-label="Assign to"
                        defaultValue={t.staff_id ?? ""}
                        required
                      >
                        <StaffOptions team={team} />
                      </select>
                      <label>
                        Due date
                        <input
                          type="date"
                          name="dueOn"
                          defaultValue={t.due_on ?? ""}
                        />
                      </label>
                      <button disabled={busy}>Update assignment</button>
                    </form>
                    <button
                      className="primary"
                      disabled={busy}
                      onClick={() =>
                        window.confirm(
                          "Complete " + t.title + " for " + t.assignee + "?",
                        ) && write(path + "?done=true")
                      }
                    >
                      Mark complete
                    </button>
                  </>
                )}
              </article>
            );
          })}
        </>
      )}
    </section>
  );
}
