import { useState } from "react";
import { TaskHistory, StaffOptions } from "./bookings/TaskFields";
import { useStaffRecords } from "./staff/useStaffRecords";
import { tasksFor } from "./staff/tasks";
import { StaffDirectory } from "./staff/StaffDirectory";
import { Performance } from "./staff/Performance";

export function Staff({
  view,
  security,
}: {
  security: () => void;
  view: (id: string) => void;
}) {
  const [query, search] = useState("");
  const [person, filter] = useState("");
  const [status, select] = useState("Open");
  const [tab, show] = useState("Directory");
  const records = useStaffRecords(() => search(""));
  const { data, busy, msg, refresh, write } = records;
  const tasks = tasksFor(data);
  const visible = tasks.filter(
    (t) =>
      (!person || (t.staff_id || "legacy") === person) &&
      (status === "All" ||
        status === t.state ||
        (status === "Overdue" && t.late)),
  );
  const team = data?.staff ?? [];

  function viewTasks(id: string) {
    filter(id);
    select("All");
    show("Task board");
  }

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
      {tab === "Performance" && <Performance team={team} tasks={tasks} />}
      {data && tab === "Directory" && (
        <StaffDirectory
          team={team}
          tasks={tasks}
          query={query}
          search={search}
          viewTasks={viewTasks}
          records={records}
        />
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
