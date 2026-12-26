import { useState, useEffect } from "react";
import { roles, type Role } from "./security";
export type EmployeeProfile = {
  id: string;
  name: string;
  business_name: string;
  role_code: Role;
  role_name?: string;
  team?: boolean;
  manage_stages?: boolean;
  bookings?:
    | {
        id: string;
        event_name: string;
        starts: string;
        ends: string;
        guests: number;
        stage: string;
        blocked?: boolean;
        spaces: string;
      }[]
    | null;
  quotations?:
    | {
        id: string;
        event_name: string;
        revision: number;
        issued: string;
        currency: string;
        offered_total: number;
        accepted: boolean;
      }[]
    | null;
  stock?:
    { name: string; unit: string; usable: number; issued: number }[] | null;
  collections?:
    | { currency: string; method: string; amount: number; receipts: number }[]
    | null;
  tasks: {
    id: string;
    title: string;
    assignee?: string;
    due: string | null;
    event: string;
    starts: string;
    ends: string;
    done: boolean;
  }[];
};
export function Employee({
  profile,
  refresh,
  exit,
}: {
  profile: EmployeeProfile;
  refresh: () => Promise<void>;
  exit: () => Promise<void>;
}) {
  const [stageMessage, notify] = useState("");
  const actions: Record<string, [string, string]> = {
    Confirmed: ["Start preparation", "Preparing"],
    Preparing: ["Start event", "In progress"],
    "In progress": ["Complete event", "Completed"],
  };
  async function advance(b: NonNullable<EmployeeProfile["bookings"]>[number]) {
    const [action, stage] = actions[b.stage];
    if (
      !window.confirm(
        action +
          " for " +
          b.event_name +
          "?\n" +
          b.spaces +
          " · " +
          b.starts +
          " to " +
          b.ends +
          " IST\n" +
          (stage === "Completed"
            ? "This removes the event from active bookings. The owner handles settlement and closure."
            : "The new stage will be recorded in booking history."),
      )
    )
      return;
    wait(true);
    notify("");
    try {
      const { token } = await (await fetch("/api/auth/csrf")).json();
      const response = await fetch(
        "/api/employee/bookings/" + b.id + "/stage",
        {
          method: "POST",
          headers: {
            "X-CSRF-TOKEN": token,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({ stage }),
        },
      );
      notify(
        response.ok
          ? b.event_name + " · " + stage
          : "Could not change stage. Check the current booking, permissions, tasks and reservations.",
      );
      await refresh();
    } catch {
      notify("Could not verify the result. Refresh before retrying.");
    } finally {
      wait(false);
    }
  }
  const [msg, say] = useState("");
  const [busy, wait] = useState(false);
  const [filter, select] = useState("Open");
  useEffect(() => {
    const timer = window.setInterval(() => {
      if (!document.hidden) void refresh();
    }, 60000);
    return () => window.clearInterval(timer);
  }, [refresh]);
  const today = new Intl.DateTimeFormat("sv-SE", {
    timeZone: "Asia/Kolkata",
  }).format(new Date());
  const open = profile.tasks.filter((t) => !t.done);
  const overdue = open.filter((t) => t.due && t.due < today).length;
  const due = open.filter((t) => t.due === today).length;
  async function complete(id: string) {
    wait(true);
    try {
      const { token } = await (await fetch("/api/auth/csrf")).json();
      const res = await fetch("/api/employee/tasks/" + id, {
        method: "PUT",
        headers: { "X-CSRF-TOKEN": token },
      });
      say(
        res.ok
          ? "Task completed."
          : "Your assignment may have changed. Check the refreshed list.",
      );
      await refresh();
    } catch {
      say("Connection lost. Refresh to check your task.");
    } finally {
      wait(false);
    }
  }
  const list = profile.tasks.filter((t) =>
    filter === "Open" ? !t.done : t.done,
  );
  return (
    <main className="employee contacts bookings">
      <div className="row">
        <strong>Aavsar · {profile.business_name}</strong>
        <button
          onClick={() => exit().catch(() => say("Sign out failed. Try again."))}
        >
          Sign out
        </button>
      </div>
      <small>
        {profile.role_name ?? roles[profile.role_code]?.name ?? "Staff"}{" "}
        workspace
      </small>
      <h1>{profile.name}</h1>
      {profile.bookings && (
        <details className="card" open>
          <summary>Active bookings · {profile.bookings.length}</summary>
          <p>
            {profile.manage_stages ? "Manage booking stages" : "Read only"} ·
            Times in IST
          </p>
          <p role="status">{stageMessage}</p>
          {!profile.bookings.length && <p>No active bookings.</p>}
          {profile.bookings.map((b) => (
            <article key={b.id}>
              <h3>
                {b.event_name} · {b.stage}
              </h3>
              <p>
                {b.starts} → {b.ends}
              </p>
              <p>
                {b.spaces} · {b.guests} guests
              </p>
              {profile.manage_stages && actions[b.stage] && (
                <>
                  {b.blocked && (
                    <p>
                      Finish open tasks and ask the owner to issue or release
                      pending equipment reservations before starting.
                    </p>
                  )}
                  <button
                    className="primary"
                    disabled={busy || !!b.blocked}
                    onClick={() => advance(b)}
                  >
                    {actions[b.stage][0]}
                  </button>
                </>
              )}
            </article>
          ))}
        </details>
      )}
      {profile.quotations && (
        <details className="card" open>
          <summary>Quotation totals · {profile.quotations.length}</summary>
          <p>Read only · Latest revision for up to 50 recent enquiries · IST</p>
          {!profile.quotations.length && <p>No quotations yet.</p>}
          {profile.quotations.map((q) => (
            <article key={q.id}>
              <h3>
                {q.event_name} · Revision {q.revision}
              </h3>
              <p>
                {q.issued} · {q.accepted ? "Accepted" : "Not accepted"}
              </p>
              <strong>
                {q.currency}{" "}
                {Number(q.offered_total).toLocaleString("en-IN", {
                  minimumFractionDigits: 2,
                  maximumFractionDigits: 2,
                })}
              </strong>
            </article>
          ))}
        </details>
      )}
      {profile.stock && (
        <section className="card">
          <h2>Stock overview</h2>
          <p>Read only · Current physical counts</p>
          {!profile.stock.length && <p>No items yet.</p>}
          {profile.stock.map((i) => (
            <div key={i.name} className="reportLine">
              <strong>
                {i.name} ({i.unit})
              </strong>
              <span>
                On hand {i.usable - i.issued} · Issued {i.issued}
              </span>
            </div>
          ))}
        </section>
      )}
      {profile.collections && (
        <section className="card">
          <h2>Collections this month</h2>
          <p>Read only · Payment dates through today in India</p>
          {!profile.collections.length && <p>No payments yet.</p>}
          {profile.collections.map((c) => (
            <div className="reportLine" key={c.currency + c.method}>
              <span>
                {c.method} · {c.receipts} receipts
              </span>
              <strong>
                {c.currency}{" "}
                {c.amount.toLocaleString("en-IN", { minimumFractionDigits: 2 })}
              </strong>
            </div>
          ))}
        </section>
      )}
      <section className="card">
        <h2>
          {(profile.team ?? profile.role_code === "EVENT_MANAGER")
            ? "Team tasks"
            : "My tasks"}
        </h2>
        <p role="status">
          {overdue} overdue · {due} due today · {open.length} open
        </p>
        <p>Active bookings · Times in IST · Updates every minute</p>
        <div className="tools">
          {["Open", "Done"].map((s) => (
            <button
              key={s}
              className={filter === s ? "primary" : ""}
              onClick={() => select(s)}
            >
              {s}
            </button>
          ))}
          <button onClick={() => void refresh()}>Refresh</button>
        </div>
      </section>
      <p role="status">{msg}</p>
      {!list.length && (
        <p>No {filter.toLowerCase()} tasks for active bookings.</p>
      )}
      {list.map((t) => (
        <article key={t.id} className="card record">
          <small>
            {t.done
              ? "Completed"
              : !t.due
                ? "No deadline"
                : t.due === today
                  ? "Due today"
                  : (t.due < today ? "Overdue · " : "Due ") + t.due}
          </small>
          <h2>{t.title}</h2>
          <strong>{t.event}</strong>
          {(profile.team ?? profile.role_code === "EVENT_MANAGER") && (
            <p>Assigned to {t.assignee}</p>
          )}
          <p>
            {t.starts} – {t.ends}
          </p>
          {!t.done && (
            <button
              className="primary"
              disabled={busy}
              onClick={() =>
                window.confirm(
                  "Mark " +
                    t.title +
                    " complete" +
                    (t.assignee ? " for " + t.assignee : "") +
                    "?",
                ) && void complete(t.id)
              }
            >
              Mark complete
            </button>
          )}
        </article>
      ))}
    </main>
  );
}
