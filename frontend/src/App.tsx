import { SignIn } from "./auth/SignIn";
import { useWorkspaceSession } from "./auth/useWorkspaceSession";
import { Employee, type EmployeeProfile } from "./employee";
import { PausedAccount } from "./workspace/Account";
import { Dashboard } from "./workspace/Dashboard";
import type { Owner } from "./workspace/owner";

function isOwner(profile: Owner | EmployeeProfile): profile is Owner {
  return profile.role_code === "OWNER";
}

export function App() {
  const { profile, failed, refresh, logout } = useWorkspaceSession();

  if (failed)
    return (
      <main className="card single">
        <h2>Cannot reach Aavsar</h2>
        <p>Start the backend on port 8082.</p>
        <button className="primary" onClick={refresh}>
          Retry
        </button>
      </main>
    );
  if (profile === undefined) return <p>Loading workspace…</p>;
  if (!profile) return <SignIn refresh={refresh} />;
  if (!isOwner(profile))
    return <Employee key={profile.id} profile={profile} refresh={refresh} exit={logout} />;

  const paused = ["Expired", "Suspended", "Cancelled"].includes(profile.subscription_status);
  const Workspace = paused ? PausedAccount : Dashboard;
  // Reset navigation and all data loaded by the previous business on account changes.
  return <Workspace key={profile.id} owner={profile} refresh={refresh} logout={logout} />;
}
