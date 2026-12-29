// Event times are India-local wall times. Do day arithmetic on the date part
// in UTC so the browser's local offset and daylight saving never shift a day.
export const today = () =>
  new Date().toLocaleDateString("sv-SE", { timeZone: "Asia/Kolkata" });
const iso = (d: Date) => d.toISOString().slice(0, 10);
export const shift = (day: string, n: number) =>
  iso(new Date(Date.parse(day) + n * 86400000));
export function monthShift(day: string, n: number) {
  const d = new Date(day.slice(0, 7) + "-01");
  d.setUTCMonth(d.getUTCMonth() + n);
  return iso(d);
}
export const eventDate = (s: string) =>
  new Date(s.slice(0, 10)).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  }) + (s.length > 10 ? " · " + s.slice(11, 16) : "");
