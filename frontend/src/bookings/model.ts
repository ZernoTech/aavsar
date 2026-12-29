export const stages = [
  "Confirmed",
  "Preparing",
  "In progress",
  "Completed",
  "Closed",
  "Cancelled",
];
export type Booking = {
  id: string;
  enquiry_id: string;
  event_name: string;
  customer: string;
  phone: string;
  guests: number;
  spaces: string;
  starts: string;
  ends: string;
  stage: string;
  currency: string | null;
  agreed: number | null;
  paid: number;
};
export type Task = {
  id: string;
  booking_id: string;
  title: string;
  assignee: string;
  staff_id: string | null;
  due_on: string | null;
  completed_at: string | null;
  timeline?: string | null;
  done: boolean;
};
export type Stock = {
  booking_id: string;
  item_id: string;
  name: string;
  quantity: number;
  issued_at: string | null;
  settled_at: string | null;
  released_at: string | null;
  returned: number;
  damaged: number;
  missing: number;
  consumed: number;
};
export type Member = {
  login_id: string | null;
  access_state: string | null;
  id: string;
  name: string;
  job: string;
  phone: string;
  active: boolean;
};
export type Data = {
  staff: Member[];
  bookings: Booking[];
  tasks: Task[];
  items: { id: string; name: string; quantity: number }[];
  stock: Stock[];
  history: {
    booking_id: string;
    stage: string;
    changed_at: string;
    actor_name?: string;
    staff_actor?: string;
  }[];
};

export const money = (b: Booking, n: number) =>
  b.currency
    ? new Intl.NumberFormat("en-IN", {
        style: "currency",
        currency: b.currency,
        currencyDisplay: "code",
      }).format(n)
    : "No agreed quote";

type Transition = { title: string; action: string; next: string };
const transitions = new Map<string, Transition>([
  ["Confirmed", { title: "Prepare the event", action: "Start preparation", next: "Preparing" }],
  ["Preparing", { title: "Finish preparation", action: "Start event", next: "In progress" }],
  ["In progress", { title: "Event in progress", action: "Complete event", next: "Completed" }],
  ["Completed", { title: "Settle the booking", action: "Close booking", next: "Closed" }],
]);

export function bookingProgress(b: Booking, data: Data) {
  const id = b.id;
  const tasks = data.tasks.filter((t) => t.booking_id === id);
  const stock = data.stock.filter((s) => s.booking_id === id && !s.released_at);
  const issued = stock.filter((s) => s.issued_at && !s.settled_at);
  const reasons: string[] = [];
  if (b.stage === "Preparing") {
    if (tasks.some((t) => !t.done)) reasons.push("Finish preparation tasks.");
    if (stock.some((s) => !s.issued_at))
      reasons.push("Issue or release reserved items.");
  }
  if (b.stage === "Completed") {
    if (issued.length) reasons.push("Reconcile issued equipment.");
    if (b.agreed === null) reasons.push("Record an agreed quotation.");
    else if (b.agreed !== b.paid)
      reasons.push("Collect the remaining balance.");
  }
  return {
    tasks, stock, reasons,
    outstanding: issued.length,
    transition: transitions.get(b.stage),
    canPrepare: b.stage === "Confirmed" || b.stage === "Preparing",
  };
}
