import { ArrowRight } from "lucide-react";
import { BookingSummary } from "./BookingSummary";
import { bookingProgress, money, type Booking, type Data } from "./model";
import { BookingEquipment, PreparationTasks } from "./Preparation";
import type { BookingActions } from "./useBookingRecords";

export function BookingDetails({
  booking: b, data, staffPage, show, actions,
}: {
  booking: Booking;
  data: Data;
  staffPage: () => void;
  show: (mode: true | "payment") => void;
  actions: BookingActions;
}) {
  const { busy, write } = actions;
  const id = b.id;
  const path = "/bookings/" + id;
  const { tasks, stock, reasons, outstanding, canPrepare, transition } = bookingProgress(b, data);

  return (
    <>
      <article className="card record">
        <BookingSummary booking={b} />
        <div className="steps">
          {data.history
            .filter((h) => h.booking_id === id)
            .map((h) => (
              <div key={h.stage}>
                <strong>{h.stage}</strong>
                {h.staff_actor && (
                  <p>
                    By {h.actor_name} · #{h.staff_actor.slice(0, 6)}
                  </p>
                )}
                <p>
                  {new Date(h.changed_at).toLocaleString("en-IN", {
                    timeZone: "Asia/Kolkata",
                  })}
                </p>
              </div>
            ))}
        </div>
        {transition && (
          <div className="bookingGuide">
            <strong>{transition.title}</strong>
            <p>
              {tasks.filter((t) => t.done).length} of {tasks.length} tasks
              complete ·{" "}
              {outstanding} item
              types still issued
            </p>
            <div className="bookingActions">
              {canPrepare && <a href="#preparation">Assign tasks</a>}
              <a href="#equipment">
                {canPrepare ? "Reserve or issue equipment" : "Check returns"}
              </a>
              {b.agreed !== null && b.paid < b.agreed && (
                <button
                  onClick={() => {
                    show("payment");
                    window.scrollTo(0, 0);
                  }}
                >
                  Collect balance · {money(b, b.agreed - b.paid)}
                </button>
              )}
            </div>
          </div>
        )}
        {reasons.map((r) => (
          <p key={r}>{r}</p>
        ))}
        <div className="row">
          {transition && (
            <button
              className="primary"
              disabled={busy || !!reasons.length}
              onClick={() => {
                if (
                  window.confirm(
                    "Move " +
                      b.event_name +
                      " to " +
                      transition.next +
                      "? This stage change cannot be undone.",
                  )
                )
                  void write(path + "/stage", { stage: transition.next });
              }}
            >
              {transition.action}
              <ArrowRight />
            </button>
          )}
          {canPrepare && (
            <button
              disabled={outstanding > 0 || busy}
              onClick={() => {
                if (
                  window.confirm(
                    "Cancel this booking and release all reserved spaces and unissued stock? Payments are not refunded.",
                  )
                )
                  void write("/calendar/" + id + "/cancel", {});
              }}
            >
              Cancel booking
            </button>
          )}
        </div>
      </article>
      <article className="card record">
        <h2>Enquiry finances</h2>
        {b.agreed === null ? (
          <p>Agreement pending</p>
        ) : (
          <div className="row">
            <p>Agreed · {money(b, b.agreed)}</p>
            <p>Paid · {money(b, b.paid)}</p>
            <strong>Balance · {money(b, b.agreed - b.paid)}</strong>
          </div>
        )}
        {b.stage === "Cancelled" && (
          <p>
            Cancellation released the spaces. Review any payments separately.
          </p>
        )}
        <button disabled={busy} onClick={() => show(true)}>
          Quotation & receipts <ArrowRight />
        </button>
      </article>
      <PreparationTasks
        tasks={tasks} staff={data.staff} staffPage={staffPage}
        path={path} canPrepare={canPrepare} actions={actions}
      />
      <BookingEquipment
        stock={stock} items={data.items} path={path} actions={actions}
        canPrepare={canPrepare} canIssue={b.stage === "Preparing"}
      />
    </>
  );
}
