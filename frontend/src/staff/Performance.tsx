import type { Member } from "../bookings/model";
import type { Assignments } from "./tasks";

const completionDay = new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Kolkata" });

export function Performance({ team, tasks }: { team: Member[]; tasks: Assignments }) {
  return (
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
          (t) => completionDay.format(new Date(t.completed_at!)) <= t.due_on!,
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
  );
}
