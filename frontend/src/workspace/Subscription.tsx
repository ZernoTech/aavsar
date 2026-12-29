import type { OwnerWorkspaceProps } from "./owner";
import { planLabel, paidThrough } from "./subscription/plans";
import { Renewal } from "./subscription/Renewal";

function Capacity({
  label,
  used,
  cap,
}: {
  label: string;
  used: number;
  cap?: number;
}) {
  return (
    <div>
      <small>{label}</small>
      <strong>
        {used} / {cap ?? "Unlimited"}
      </strong>
      {cap && (
        <>
          <progress aria-label={label} value={Math.min(used, cap)} max={cap} />
          <span>
            {used >= cap ? "Limit reached" : cap - used + " available"}
          </span>
        </>
      )}
    </div>
  );
}

export function Subscription({ owner, refresh }: Pick<OwnerWorkspaceProps, "owner" | "refresh">) {
  const status = owner.subscription_status;
  const spaces = owner.space_count ?? 0;
  const staff = owner.staff_count ?? 0;
  return (
    <section className="subscription">
      <h2>Aavsar subscription</h2>
      <div className="termSummary">
        <span>{status}</span>
        <h3>
          {owner.current_plan
            ? planLabel(owner.current_plan)
            : owner.paid_until
              ? "Manual subscription"
              : "Free trial"}
        </h3>
        {owner.paid_until && (
          <div>Paid through {paidThrough(owner.paid_until)} IST</div>
        )}
        {status === "Active" && owner.paid_until && (
          <div>
            {Math.max(
              0,
              Math.ceil((Date.parse(owner.paid_until) - Date.now()) / 86400000),
            )}{" "}
            days remaining
          </div>
        )}
      </div>
      <div className="capacityGrid">
        <Capacity
          label="Active spaces"
          used={spaces}
          cap={owner.current_plan?.spaces}
        />
        <Capacity
          label="Active staff"
          used={staff}
          cap={owner.current_plan?.staff}
        />
      </div>
      <details className="termHistory">
        <summary>Subscription history · {owner.renewals?.length ?? 0}</summary>
        {!owner.renewals?.length && <p>No approved renewals yet.</p>}
        {owner.renewals?.map((r) => (
          <div key={r.number}>
            <strong>{r.number}</strong>
            <div>{r.plan ? planLabel(r.plan) : "Manual subscription"}</div>
            <small>
              Approved{" "}
              {new Date(r.at).toLocaleString("en-IN", {
                timeZone: "Asia/Kolkata",
                dateStyle: "medium",
                timeStyle: "short",
              })}{" "}
              IST · Paid through {paidThrough(r.until)}
            </small>
          </div>
        ))}
      </details>
      <Renewal owner={owner} refresh={refresh} />
    </section>
  );
}
