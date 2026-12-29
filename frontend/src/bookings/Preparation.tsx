import { EquipmentPicker } from "../equipment";
import { StaffOptions, TaskHistory } from "./TaskFields";
import type { Data, Stock, Task } from "./model";
import type { BookingActions } from "./useBookingRecords";

type PreparationProps = {
  path: string;
  canPrepare: boolean;
  actions: BookingActions;
};

export function PreparationTasks({
  tasks, staff, staffPage, path, canPrepare, actions,
}: PreparationProps & {
  tasks: Task[];
  staff: Data["staff"];
  staffPage: () => void;
}) {
  const { busy, write, submit } = actions;
  return (
    <article className="card record">
      <div className="row">
        <h2 id="preparation">Preparation tasks</h2>
        <button onClick={staffPage}>Manage staff & assignments</button>
      </div>
      {!tasks.length && <p>No tasks assigned.</p>}
      {tasks.map((t) => (
        <div key={t.id}>
          <label className="task">
            <input
              type="checkbox"
              checked={t.done}
              disabled={busy || !canPrepare}
              onChange={() =>
                window.confirm(
                  (t.done ? "Reopen " : "Complete ") +
                    t.title +
                    " for " +
                    t.assignee +
                    "?",
                ) &&
                write(
                  path + "/tasks/" + t.id + "?done=" + !t.done,
                  {},
                  undefined,
                  "PUT",
                )
              }
            />
            {t.title} · {t.assignee}
            {t.due_on && " · Due " + t.due_on}
          </label>
          <TaskHistory task={t} />
        </div>
      ))}
      {canPrepare && (
        <form className="tools" onSubmit={(e) => submit(e, path + "/tasks")}>
          <input
            required
            aria-label="Task"
            name="title"
            placeholder="Task description"
            maxLength={160}
          />
          <select required aria-label="Assigned to" name="staffId">
            <StaffOptions team={staff} />
          </select>
          <label>
            Due date (optional)
            <input type="date" name="dueOn" />
          </label>
          {staff.some((m) => m.active) ? (
            <button disabled={busy}>Add task</button>
          ) : (
            <button type="button" onClick={staffPage}>
              Add staff first
            </button>
          )}
        </form>
      )}
    </article>
  );
}

export function BookingEquipment({
  stock, items, path, canPrepare, canIssue, actions,
}: PreparationProps & {
  stock: Stock[];
  items: Data["items"];
  canIssue: boolean;
}) {
  const { busy, write, submit } = actions;
  return (
    <article className="card record">
      <h2 id="equipment">Equipment & supplies</h2>
      {!stock.length && <p>No items allocated.</p>}
      {canPrepare && (
        <EquipmentPicker
          key={path}
          busy={busy}
          items={items}
          allocated={stock.map((s) => s.item_id)}
          save={(e, reserve) =>
            submit(e, reserve ? path + "/reserve" : "/bookings/items")
          }
        />
      )}
      {stock.map((s) => {
        const prefix = path + "/stock/" + s.item_id;
        return (
          <section className="allocation" key={s.item_id}>
            <div className="row">
              <b>
                {s.name} × {s.quantity}
              </b>
              <strong>
                {s.settled_at
                  ? "Reconciled"
                  : s.issued_at
                    ? "Issued"
                    : "Reserved"}
              </strong>
            </div>
            {s.settled_at ? (
              <p>
                {s.returned} returned · {s.damaged} damaged · {s.missing}{" "}
                missing · {s.consumed} consumed
              </p>
            ) : s.issued_at ? (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (
                    window.confirm(
                      "Finish reconciling this item? Damaged, missing and consumed quantities reduce usable stock.",
                    )
                  )
                    submit(e, prefix + "/return");
                }}
              >
                <div className="counts">
                  {["returned", "damaged", "missing", "consumed"].map(
                    (key) => (
                      <label key={key}>
                        {key}
                        <input
                          required
                          type="number"
                          min={0}
                          max={s.quantity}
                          name={key}
                          defaultValue={0}
                        />
                      </label>
                    ),
                  )}
                </div>
                <button disabled={busy}>Reconcile item</button>
              </form>
            ) : (
              <div className="row">
                {canIssue && (
                  <button
                    disabled={busy}
                    onClick={() => write(prefix + "/issue", {})}
                  >
                    Issue equipment
                  </button>
                )}
                <button
                  disabled={busy}
                  onClick={() => write(prefix + "/release", {})}
                >
                  Release reservation
                </button>
              </div>
            )}
          </section>
        );
      })}
    </article>
  );
}
