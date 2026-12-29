import type { Member, Task } from "./model";

export function TaskHistory({ task }: { task: Task }) {
  const events: { actor: string; label: string; done: boolean; at: string }[] =
    JSON.parse(task.timeline || "[]");
  const time = (at: string) =>
    new Date(at).toLocaleString("en-IN", { timeZone: "Asia/Kolkata" }) + " IST";
  if (!events.length)
    return task.done ? (
      <p>
        Completed {task.completed_at && time(task.completed_at)} · Person not
        recorded
      </p>
    ) : null;
  return (
    <details>
      <summary>
        Task history · {events[0].done ? "Completed" : "Reopened"} by{" "}
        {events[0].label}
      </summary>
      {events.map((event, i) => (
        <p key={i}>
          {event.done ? "Completed" : "Reopened"} by {event.label} · #
          {event.actor.slice(0, 6)} · {time(event.at)}
        </p>
      ))}
    </details>
  );
}

export function StaffOptions({ team }: { team: Member[] }) {
  return (
    <>
      <option value="">Select staff</option>
      {team
        .filter((m) => m.active)
        .map((m) => (
          <option key={m.id} value={m.id}>
            {m.name} · {m.job} · #{m.id.slice(0, 6)}
          </option>
        ))}
    </>
  );
}
