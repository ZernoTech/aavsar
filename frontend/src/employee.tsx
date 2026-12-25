import { useState, useEffect } from "react";
export type EmployeeProfile = {
  id: string;
  name: string;
  business_name: string;
  role_code: "STAFF";
  tasks: {
    id: string;
    title: string;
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
      <small>STAFF WORKSPACE</small>
      <h1>{profile.name}</h1>
      <section className="card">
        <h2>My tasks</h2>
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
          <p>
            {t.starts} – {t.ends}
          </p>
          {!t.done && (
            <button
              className="primary"
              disabled={busy}
              onClick={() => void complete(t.id)}
            >
              Mark complete
            </button>
          )}
        </article>
      ))}
    </main>
  );
}
