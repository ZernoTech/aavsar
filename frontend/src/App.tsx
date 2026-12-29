import { SignIn } from "./auth/SignIn";
import { useWorkspaceSession } from "./auth/useWorkspaceSession";
import type { EmployeeProfile } from "./employee";
import { lazyScreen, Screen } from "./workspace/Screen";
import type { Owner } from "./workspace/owner";

const Dashboard = lazyScreen(() => import("./workspace/Dashboard").then(m => m.Dashboard));
const Employee = lazyScreen(() => import("./employee").then(m => m.Employee));
const PausedAccount = lazyScreen(() => import("./workspace/Account").then(m => m.PausedAccount));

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
    return (
      <Screen key={profile.id}>
        <Employee profile={profile} refresh={refresh} exit={logout} />
      </Screen>
    );

  const paused = ["Expired", "Suspended", "Cancelled"].includes(profile.subscription_status);
  const Workspace = paused ? PausedAccount : Dashboard;
  // Reset navigation and all data loaded by the previous business on account changes.
  return (
    <Screen key={profile.id}>
      <Workspace owner={profile} refresh={refresh} logout={logout} />
    </Screen>
  );
}
