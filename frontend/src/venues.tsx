import { useEffect, useState } from "react";
import { Building2, Users, MapPin, ChevronRight } from "lucide-react";
import { ApiError, readJson, writeJson } from "./api";
import { Pricing } from "./pricing";
import { VenueEditor } from "./venues/VenueEditor";
import { VenueList, useSpaceFilters } from "./venues/VenueList";
import type { Editor, Hall, Inventory, VenueChange } from "./venues/model";

export type { Inventory } from "./venues/model";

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

export function Venues({
  data,
  owner,
  refresh,
}: {
  data: Inventory;
  owner: { name: string; id: string };
  refresh: () => Promise<void>;
}) {
  const [editor, edit] = useState<Editor | undefined>(
    data.venues.length ? undefined : { type: "venue" },
  );
  const [busy, setBusy] = useState(false);
  const filters = useSpaceFilters();
  const [pricing, selectPricing] = useState<Hall>();
  const [message, say] = useState("");
  if (pricing)
    return (
      <Pricing
        hall={pricing}
        venue={data.venues.find((v) => v.id === pricing.venue_id)?.name ?? ""}
        back={() => selectPricing(undefined)}
      />
    );
  function start(next?: Editor) {
    say("");
    edit(next);
    window.scrollTo(0, 0);
  }

  async function write({ path, method, body }: VenueChange) {
    setBusy(true);
    say("");
    try {
      const res = await writeJson("/api/venues" + path, method, body);
      if (!res.ok) {
        say(
          res.status === 422
            ? "Active space limit reached. Review usage in Account before adding or reactivating records."
            : res.status === 409
              ? "That name is already used. Check archived spaces too."
              : res.status === 400
                ? "Check the required details and capacity."
                : res.status === 401 || res.status === 403
                  ? "Sign in again to check your access."
                  : "Could not save. Reload and try again.",
        );
        return;
      }
      const created = method === "POST" ? await res.json() : null;
      await refresh();
      filters.resetFilters();
      if (path === "" && created && "address" in body) {
        edit({ type: "hall", venue: { ...body, id: created.id } });
        say("Venue saved. Add a space now or return to the list.");
      } else {
        edit(undefined);
        say("Changes saved.");
      }
      window.scrollTo(0, 0);
    } catch {
      say(
        "Connection interrupted. Refresh to check whether changes were saved.",
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="venues">
      {message && <p role="status">{message}</p>}
      {editor ? (
        <VenueEditor
          editor={editor} data={data} owner={owner} busy={busy}
          save={write} back={() => start()}
        />
      ) : (
        <VenueList
          data={data} busy={busy} filters={filters} start={start} save={write}
          pricing={hall => {
            say("");
            selectPricing(hall);
            window.scrollTo(0, 0);
          }}
        />
      )}
    </div>
  );
}
