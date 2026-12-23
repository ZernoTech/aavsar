import { useEffect, useState, type FormEvent } from "react";
import { createRoot } from "react-dom/client";
import {
  ArrowRight,
  CalendarDays,
  Check,
  ChevronRight,
  CircleUserRound,
  LayoutDashboard,
  LogOut,
  MapPin,
  Building2,
  Users,
  Sparkles,
  Store,
} from "lucide-react";
import "@fontsource-variable/dm-sans";
import "@fontsource/fraunces/400.css";
import "./style.css";

type Owner = {
  id: string;
  email: string;
  name: string;
  role_code: string;
  trial_active: boolean;
  trial_ends_at: string;
  trial_started_at: string;
};
const date = (iso: string) =>
  new Date(iso).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
const brand = (
  <div className="brand">
    <span>✳</span>Aavsar
  </div>
);

async function post(path: string, data: FormData) {
  const token = await (await fetch("/api/auth/csrf")).json();
  const form = path === "login" || path === "logout";
  const body = Object.fromEntries(data) as Record<string, string>;
  return fetch("/api/auth/" + path, {
    method: "POST",
    headers: {
      "X-CSRF-TOKEN": token.token,
      "Content-Type": form
        ? "application/x-www-form-urlencoded"
        : "application/json",
    },
    body: form ? new URLSearchParams(body) : JSON.stringify(body),
  });
}

function SignIn({ refresh }: { refresh: () => Promise<void> }) {
  const [mode, setMode] = useState("login");
  const [message, notice] = useState("");
  const [busy, wait] = useState(false);
  function switchTo(next: string, text = "") {
    setMode(next);
    notice(text);
  }
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    wait(true);
    notice("");
    try {
      const result = await post(mode, new FormData(event.currentTarget));
      if (!result.ok)
        return notice(
          result.status >= 500
            ? "Backend unavailable. Start Aavsar on port 8082."
            : mode === "login"
              ? "Check your email and password."
              : mode === "activate"
                ? "Check the code and password. Codes expire after 24 hours."
                : "Check your registration details.",
        );
      if (mode === "login") await refresh();
      if (mode === "register")
        switchTo(
          "activate",
          "Ask your administrator for the one-time code. Email delivery is not enabled yet.",
        );
      if (mode === "activate")
        switchTo(
          "login",
          "Your 30-day trial has started. Sign in to continue.",
        );
    } catch {
      notice(
        "Connection failed. Check that the backend is running on port 8082.",
      );
    } finally {
      wait(false);
    }
  }
  return (
    <main className="entry">
      <div className="cover">
        {brand}
        <div>
          <small>VENUE MANAGEMENT</small>
          <h1>
            Welcome to your
            <br />
            owner workspace.
          </h1>
          <p>Bring your venue details and team together.</p>
        </div>
        <img src="/palace.svg" alt="" />
      </div>
      <section>
        <div className="card signin">
          <small>OWNER ACCESS</small>
          <h2>
            {mode === "login"
              ? "Welcome back"
              : mode === "activate"
                ? "Activate account"
                : "Register your venue"}
          </h2>
          <form key={mode} onSubmit={submit}>
            {mode === "register" && (
              <label>
                Business name
                <input name="business" required maxLength={150} />
              </label>
            )}
            {mode !== "activate" ? (
              <label>
                Owner email
                <input
                  type="email"
                  autoComplete="username"
                  name={mode === "login" ? "username" : "email"}
                  required
                  maxLength={254}
                />
              </label>
            ) : (
              <label>
                One-time code
                <input name="code" required autoComplete="one-time-code" />
              </label>
            )}
            {mode !== "register" && (
              <label>
                {mode === "login"
                  ? "Password"
                  : "Create password (15–128 characters)"}
                <input
                  type="password"
                  name="password"
                  required
                  autoComplete={
                    mode === "login" ? "current-password" : "new-password"
                  }
                  minLength={mode === "login" ? 1 : 15}
                  maxLength={128}
                />
              </label>
            )}
            {message && <p role="status">{message}</p>}
            <button className="primary" disabled={busy}>
              {busy
                ? "Please wait…"
                : mode === "login"
                  ? "Sign in"
                  : mode === "register"
                    ? "Request activation"
                    : "Start 30-day trial"}
              <ArrowRight />
            </button>
          </form>
          <div className="switch">
            {Object.entries({
              login: "Sign in",
              register: "Register",
              activate: "Activate with code",
            })
              .filter(([key]) => key !== mode)
              .map(([key, text]) => (
                <button key={key} disabled={busy} onClick={() => switchTo(key)}>
                  {text}
                </button>
              ))}
          </div>
        </div>
      </section>
    </main>
  );
}

const pages = ["Overview", "Venue setup", "Account"];
const icons = [LayoutDashboard, Building2, CircleUserRound];
const fields = [
  {
    key: "address",
    label: "Venue address",
    placeholder: "Street, city and postcode",
    icon: MapPin,
  },
  {
    key: "hall",
    label: "First hall name",
    placeholder: "e.g. Grand Ballroom",
    icon: Store,
  },
  {
    key: "capacity",
    label: "Guest capacity",
    placeholder: "Maximum guests",
    icon: Users,
  },
];
type Draft = Record<string, string>;
function Dashboard({ owner, exit }: { owner: Owner; exit: () => void }) {
  const storage = "aavsar.venue.v1." + owner.id;
  const [page, go] = useState(0);
  const [msg, say] = useState("");
  const [draft, setDraft] = useState<Draft>(() => {
    try {
      return JSON.parse(localStorage.getItem(storage) || "{}") || {};
    } catch {
      return {};
    }
  });
  function nav(i: number) {
    go(i);
    say("");
    window.scrollTo(0, 0);
  }
  function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const values = Object.fromEntries(
      Array.from(new FormData(e.currentTarget), ([k, v]) => [
        k,
        String(v).trim(),
      ]),
    );
    try {
      localStorage.setItem(storage, JSON.stringify(values));
      setDraft(values);
      say("Draft saved in this browser.");
    } catch {
      say("Could not save. Check your browser storage settings.");
    }
  }
  async function logout() {
    try {
      if ((await post("logout", new FormData())).ok) {
        exit();
        return;
      }
    } catch {}
    say("Sign out failed. Please retry.");
  }
  const count = fields.filter((f) => draft[f.key]).length;
  const days = Math.max(
    0,
    Math.ceil((Date.parse(owner.trial_ends_at) - Date.now()) / 86400000),
  );
  const initials = owner.name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((x) => x[0])
    .join("")
    .toUpperCase();
  return (
    <div className="shell">
      <aside>
        {brand}
        <small>WORKSPACE</small>
        <nav>
          {pages.map((name, i) => {
            const Icon = icons[i];
            return (
              <button
                key={name}
                aria-current={page === i ? "page" : undefined}
                onClick={() => nav(i)}
              >
                <Icon />
                {name}
              </button>
            );
          })}
        </nav>
        <button className="out" onClick={logout}>
          <LogOut /> Sign out
        </button>
      </aside>
      <main className="content">
        <header>
          <h2>{pages[page]}</h2>
          <button onClick={() => nav(2)} className="profile">
            <span>{initials}</span>Owner
          </button>
        </header>
        <div className="body">
          {msg && <p role="status">{msg}</p>}
          {page === 0 && (
            <>
              <section className="hero">
                <div>
                  <small>
                    <Sparkles /> OWNER WORKSPACE
                  </small>
                  <h1>{owner.name}</h1>
                  <p>
                    {count === 3
                      ? "Your venue draft is ready for review."
                      : "Let’s get your venue ready for bookings."}
                  </p>
                  <button className="gold" onClick={() => nav(1)}>
                    {count ? "Review venue draft" : "Set up venue"}
                    <ArrowRight />
                  </button>
                </div>
              </section>
              <div className="grid">
                <section className="card">
                  <div className="row">
                    <h2>Venue setup</h2>
                    <strong>{count} of 3</strong>
                  </div>
                  <p>Draft saved on this browser only</p>
                  <progress value={count} max="3" aria-label="Setup progress" />
                  {fields.map(({ key, label, icon: Icon }) => (
                    <button className="item" key={key} onClick={() => nav(1)}>
                      <span>
                        <Icon />
                      </span>
                      <div>
                        {label}
                        <p>{draft[key] || "Add details"}</p>
                      </div>
                      {draft[key] ? <Check /> : <ChevronRight />}
                    </button>
                  ))}
                </section>
                <section className="card trial">
                  <div className="row">
                    <h2>Free trial</h2>
                    <strong>
                      {days && owner.trial_active ? "Active" : "Ended"}
                    </strong>
                  </div>
                  <div
                    className="ring"
                    style={{
                      background:
                        "conic-gradient(#207961 " +
                        (days / 30) * 360 +
                        "deg,#e8efea 0)",
                    }}
                  >
                    <div>
                      <b>{days}</b>
                      {days === 1 ? "day left" : "days left"}
                    </div>
                  </div>
                  <p>
                    <CalendarDays /> {days ? "Ends" : "Ended"}{" "}
                    {date(owner.trial_ends_at)}
                  </p>
                  <button onClick={() => nav(2)}>
                    View account <ArrowRight />
                  </button>
                </section>
              </div>
            </>
          )}
          {page === 1 && (
            <section className="card single">
              <small>LOCAL DRAFT</small>
              <h2>{owner.name}</h2>
              <p>
                Saved only in this browser. These details are not shared with
                the business or synced to other devices.
              </p>
              <form onSubmit={save}>
                {fields.map((f) => (
                  <label key={f.key}>
                    {f.label}
                    <input
                      name={f.key}
                      defaultValue={draft[f.key]}
                      placeholder={f.placeholder}
                      maxLength={200}
                      type={f.key === "capacity" ? "number" : "text"}
                      min="1"
                      max="1000000"
                    />
                  </label>
                ))}
                <button className="primary">
                  Save draft <Check />
                </button>
              </form>
            </section>
          )}
          {page === 2 && (
            <section className="card single">
              <small>BUSINESS ACCOUNT</small>
              <h2>{owner.name}</h2>
              <dl>
                {Object.entries({
                  Email: owner.email,
                  Role: owner.role_code,
                  "Trial started": date(owner.trial_started_at),
                  "Trial ends": date(owner.trial_ends_at),
                }).map(([k, v]) => (
                  <div className="row" key={k}>
                    <dt>{k}</dt>
                    <dd>{v}</dd>
                  </div>
                ))}
              </dl>
              <button className="primary" onClick={logout}>
                <LogOut />
                Sign out
              </button>
            </section>
          )}
        </div>
      </main>
    </div>
  );
}
function App() {
  const [owner, set] = useState<Owner | null>();
  const [failed, fail] = useState(false);
  async function refresh() {
    try {
      const r = await fetch("/api/auth/me", { cache: "no-store" });
      if (r.status === 401 || r.status === 403) set(null);
      else if (r.ok) set(await r.json());
      else throw Error();
      fail(false);
    } catch {
      fail(true);
    }
  }
  useEffect(() => {
    void refresh();
    const check = () => void refresh();
    window.addEventListener("focus", check);
    return () => window.removeEventListener("focus", check);
  }, []);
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
  if (owner === undefined) return <p>Loading workspace…</p>;
  return owner ? (
    <Dashboard key={owner.id} owner={owner} exit={() => set(null)} />
  ) : (
    <SignIn refresh={refresh} />
  );
}
createRoot(document.getElementById("root")!).render(<App />);
