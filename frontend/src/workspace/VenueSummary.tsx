import { useEffect, useState } from "react";
import { Building2, Users, MapPin, ChevronRight } from "lucide-react";
import { ApiError, readJson } from "../api";
import type { Inventory } from "../venues/model";

export function useInventory() {
  const [data, setData] = useState<Inventory>();
  const [error, report] = useState("");
  async function reload() {
    report("");
    try {
      setData(await readJson<Inventory>("/api/venues"));
    } catch (error) {
      report(error instanceof ApiError && error.status === 401
        ? "Please sign in again."
        : "Could not load venues. Check the backend and retry.");
    }
  }
  useEffect(() => {
    void reload();
  }, []);
  return { data, error, reload };
}
export function VenueSummary({
  data,
  open,
}: {
  data: Inventory;
  open: () => void;
}) {
  const active = data.halls.filter((h) => h.active);
  return (
    <section className="card">
      <div className="row">
        <h2>Venues & spaces</h2>
        <strong>
          {data.venues.length === 1
            ? "1 venue"
            : data.venues.length + " venues"}
        </strong>
      </div>
      <p>Across your business</p>
      {(
        [
          [Building2, "Venues", data.venues.length],
          [Users, "Active spaces", active.length],
          [
            MapPin,
            "Total guest capacity",
            active.reduce((n, h) => n + h.capacity, 0).toLocaleString(),
          ],
        ] as const
      ).map(([Icon, label, value]) => (
        <button className="item" key={label} onClick={open}>
          <span>
            <Icon />
          </span>
          <div>
            {label}
            <p>{value}</p>
          </div>
          <ChevronRight />
        </button>
      ))}
    </section>
  );
}
