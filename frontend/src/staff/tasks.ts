import type { Data } from "../bookings/model";
import { today } from "../dates";

export function tasksFor(data?: Data) {
  const day = today();
  const bookings = new Map(data?.bookings.map((b) => [b.id, b]));
  return (data?.tasks ?? []).map((t) => {
    const b = bookings.get(t.booking_id)!;
    const state =
      b.stage === "Cancelled" ? "Cancelled" : t.done ? "Done" : "Open";
    return {
      ...t,
      b,
      state,
      late: state === "Open" && !!t.due_on && t.due_on < day,
    };
  });
}

export type Assignments = ReturnType<typeof tasksFor>;
