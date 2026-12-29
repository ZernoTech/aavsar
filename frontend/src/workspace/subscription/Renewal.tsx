import { useState } from "react";
import { postAuth } from "../../auth/authApi";
import type { OwnerWorkspaceProps, Plan } from "../owner";
import { planLabel } from "./plans";

function PlanImpact({ selected, spaces, staff }: {
  selected: Plan;
  spaces: number;
  staff: number;
}) {
  return (
    <>
      <p>
        On approval · Active spaces {selected.spaces ?? "unlimited"} ·
        Active staff {selected.staff ?? "unlimited"}
      </p>
      {selected.spaces != null && spaces > selected.spaces && (
        <p role="status" className="notice">
          You have {spaces} active spaces. This plan allows {selected.spaces}.
          On approval, existing spaces stay active. To add or restore a
          space, archive at least {spaces - selected.spaces + 1} first.
        </p>
      )}
      {selected.staff != null && staff > selected.staff && (
        <p role="status" className="notice">
          You have {staff} active staff. This plan allows {selected.staff}.
          On approval, existing staff stay active. To add or reactivate a
          staff member, deactivate at least {staff - selected.staff + 1} first.
        </p>
      )}
    </>
  );
}

export function Renewal({ owner, refresh }: Pick<OwnerWorkspaceProps, "owner" | "refresh">) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState(false);
  const status = owner.subscription_status;
  const [chosen, choose] = useState("");
  const plans = owner.plans ?? [];
  const canAttach = Boolean(
    owner.renewal_requested_at && !owner.requested_plan && plans.length,
  );
  const selected = plans.find((p) => p.id === chosen);
  const spaces = owner.space_count ?? 0;
  const staff = owner.staff_count ?? 0;
  const requested = owner.requested_plan;
  async function request() {
    if (pending || (plans.length && !selected)) return;
    setPending(true);
    setError(false);
    try {
      const body = new FormData();
      if (selected) body.set("plan", selected.id);
      if (!(await postAuth("renewal", body)).ok) throw Error();
      await refresh();
      choose("");
    } catch {
      setError(true);
    } finally {
      setPending(false);
    }
  }
  return (
    <>
      {!requested && !["Suspended", "Cancelled"].includes(status) && (
        <div>
          {!plans.length && (
            <p>
              {owner.plans
                ? "ZERNO has no published plans."
                : "Plan catalogue unavailable."}{" "}
              {owner.renewal_requested_at
                ? "Your pending request has no plan attached. You can attach one after ZERNO publishes it."
                : "Contact ZERNO for pricing."}
            </p>
          )}
          <button type="button" disabled={pending} onClick={refresh}>
            Refresh plans
          </button>
        </div>
      )}
      {requested && <p>Requested plan · {planLabel(requested)}</p>}
      {!owner.paid_until && owner.trial_ends_at && (
        <p>Trial ends {new Date(owner.trial_ends_at).toLocaleString()}</p>
      )}
      {status === "Grace period" && owner.grace_until && (
        <p>
          Temporary access ends {new Date(owner.grace_until).toLocaleString()}
        </p>
      )}
      {["Suspended", "Cancelled"].includes(status) ? (
        <p>Contact ZERNO Technologies about access to this business.</p>
      ) : owner.renewal_requested_at && !canAttach ? (
        <p role="status">
          Renewal requested. Awaiting review by ZERNO Technologies.
        </p>
      ) : (
        <>
          <p>
            {canAttach
              ? "Your pending renewal has no plan. Select a plan to update the request. Your current access stays unchanged."
              : "Request a paid term from ZERNO Technologies. No payment is taken."}
          </p>
          {plans.length > 0 && (
            <label>
              Renewal plan
              <select
                value={selected?.id ?? ""}
                disabled={pending}
                onChange={(e) => choose(e.target.value)}
              >
                <option value="">Choose a plan</option>
                {plans.map((p) => (
                  <option key={p.id} value={p.id}>
                    {planLabel(p)}
                  </option>
                ))}
              </select>
            </label>
          )}
          {selected && <PlanImpact selected={selected} spaces={spaces} staff={staff} />}
          <button
            className="primary"
            disabled={pending || (plans.length > 0 && !selected)}
            onClick={request}
          >
            {pending
              ? "Saving…"
              : canAttach
                ? "Attach plan to request"
                : "Request renewal"}
          </button>
        </>
      )}
      {error && (
        <p role="alert">Could not save the request. Refresh and try again.</p>
      )}
    </>
  );
}
