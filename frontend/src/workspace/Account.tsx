import { useState } from "react";
import { LogOut } from "lucide-react";
import { Sessions } from "../sessions";
import { Subscription } from "./Subscription";
import { displayDate, type OwnerWorkspaceProps } from "./owner";

export function Account({ owner, refresh, logout }: OwnerWorkspaceProps) {
  return (
    <section className="card single">
      <small>BUSINESS ACCOUNT</small>
      <h2>{owner.name}</h2>
      <dl>
        {Object.entries({
          Email: owner.email,
          Role: owner.role_code,
          "Trial started": displayDate(owner.trial_started_at),
          "Trial ends": displayDate(owner.trial_ends_at),
        }).map(([k, v]) => (
          <div className="row" key={k}>
            <dt>{k}</dt>
            <dd>{v}</dd>
          </div>
        ))}
      </dl>
      <Subscription refresh={refresh} owner={owner} />
      <Sessions />
      <button className="primary" onClick={logout}>
        <LogOut />
        Sign out
      </button>
    </section>
  );
}

export function PausedAccount({ owner, refresh, logout }: OwnerWorkspaceProps) {
  const [failed, setFailed] = useState(false);
  return (
    <main className="card single">
      <h1>{owner.name}</h1>
      <p>Business operations are paused. Your records are retained.</p>
      <Subscription refresh={refresh} owner={owner} />
      <Sessions />
      <button onClick={refresh}>Check access</button>
      <button onClick={() => logout().catch(() => setFailed(true))}>Sign out</button>
      {failed && <p role="alert">Sign out failed. Please retry.</p>}
    </main>
  );
}
