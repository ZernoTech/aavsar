import type { Permissions } from "./usePermissions";

export function AccessHistory({ data, catalogue }: Pick<Permissions, "data" | "catalogue">) {
  return (
    <>
      <details>
        <summary>Employee sign-in activity</summary>
        <p>
          Latest 50 successful sign-ins and owner sign-outs in IST. This history
          does not show who is currently online.
        </p>
        {data?.activity?.length === 0 && <p>No activity yet.</p>}
        {data?.activity?.map((a, i) => (
          <article className="reportLine" key={i}>
            <strong>
              {a.name} · #{a.staff_id.slice(0, 6)}
            </strong>
            <span>
              {a.actor
                ? "Signed out by owner #" + a.actor.slice(0, 6)
                : "Signed in"}
            </span>
            <small>
              {new Date(a.happened_at).toLocaleString("en-IN", {
                timeZone: "Asia/Kolkata",
              })}{" "}
              IST
            </small>
          </article>
        ))}
      </details>
      <h2>Recent role changes</h2>
      {data && !data.history.length && <p>No role changes yet.</p>}
      {data?.history.map((h, i) => (
        <article className="reportLine" key={i}>
          <strong>
            {h.name} · #{h.staff_id.slice(0, 6)}
          </strong>
          <span>
            {catalogue[h.old_role].name} → {catalogue[h.new_role].name}
          </span>
          <small>
            Owner #{h.actor.slice(0, 6)} ·{" "}
            {new Date(h.changed_at).toLocaleString("en-IN", {
              timeZone: "Asia/Kolkata",
            })}{" "}
            IST
          </small>
        </article>
      ))}
    </>
  );
}
