export const el = (id) => document.getElementById(id);

export function report(msg) {
  el("message").textContent = msg;
  window.scrollTo(0, 0);
}

export const date = (value) =>
  new Date(value).toLocaleString("en-IN", {
    timeZone: "Asia/Kolkata",
    dateStyle: "medium",
    timeStyle: "short",
  }) + " IST";

export function price(p) {
  return (
    p.name +
    " · " +
    Number(p.inr).toLocaleString("en-IN", {
      style: "currency",
      currency: "INR",
    }) +
    (p.months === 12 ? " per year" : " per month") +
    " · Spaces " +
    (p.spaces ?? "unlimited") +
    " · Staff " +
    (p.staff ?? "unlimited")
  );
}
