import { Security } from "./security";
import { Sessions } from "./sessions";
import { Expenses } from "./expenses";
import { Eye, EyeOff, ReceiptText, ShieldCheck } from "lucide-react";
import type { InputHTMLAttributes } from "react";
import { Calendar } from "./calendar";
import { Bookings } from "./bookings";
import { Inventory } from "./inventoryPanel";
import { Staff } from "./staff";
import { BusinessSummary } from "./analytics";
import { Reports } from "./reports";
import { ChartColumn, ContactRound, Boxes, ClipboardList } from "lucide-react";
import { Venues, VenueSummary, useInventory } from "./venues";
import { Contacts } from "./contacts";
import { UsersRound } from "lucide-react";
import { useEffect, useState, type FormEvent } from "react";
import { createRoot } from "react-dom/client";
import {
  ArrowRight,
  CalendarDays,
  CircleUserRound,
  LayoutDashboard,
  LogOut,
  Building2,
  Sparkles,
} from "lucide-react";
import "@fontsource-variable/dm-sans";
import "@fontsource/fraunces/400.css";
import "./style.css";

import { Employee, type EmployeeProfile } from "./employee";
type Plan = {
  spaces?: number;
  staff?: number;
  id: string;
  name: string;
  months: number;
  inr: number;
};
function planLabel(p: Plan) {
  return (
    p.name +
    " · " +
    p.inr.toLocaleString("en-IN", { style: "currency", currency: "INR" }) +
    (p.months === 12 ? " per year" : " per month")
  );
}
type Owner = {
  plans?: Plan[];
  space_count?: number;
  staff_count?: number;
  renewals?: { at: string; until: string; number: string; plan?: Plan }[];
  current_plan?: Plan;
  requested_plan?: Plan;
  id: string;
  email: string;
  name: string;
  role_code: string;
  subscription_status: string;
  paid_until?: string;
  grace_until?: string;
  renewal_requested_at?: string;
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

function PasswordField({ label, ...props }: InputHTMLAttributes<HTMLInputElement> & { label: string }) {
  const [visible, setVisible] = useState(false);
  const action = (visible ? "Hide " : "Show ") + (props.name === "confirm" ? "password confirmation" : "password");
  const Icon = visible ? EyeOff : Eye;
  return (
    <div className="password-field">
      <label htmlFor={props.name}>{label}</label>
      <div className="password-entry">
        <input {...props} id={props.name} type={visible ? "text" : "password"} />
        <button type="button" aria-label={action} title={action} onClick={() => setVisible(!visible)}>
          <Icon size={20} aria-hidden="true" />
        </button>
      </div>
    </div>
  );
}

function retryMessage(response: Response) {
  const seconds = Number(response.headers.get("Retry-After"));
  if (!Number.isFinite(seconds) || seconds <= 0) return "Too many attempts. Please try again later.";
  const minutes = Math.ceil(seconds / 60);
  return "Too many attempts. Try again in " + (seconds < 60
    ? seconds + (seconds === 1 ? " second." : " seconds.")
    : minutes + (minutes === 1 ? " minute." : " minutes."));
}

function SignIn({ refresh }: { refresh: () => Promise<void> }) {
  const [mode, setMode] = useState("login");
  const [message, notice] = useState("");
  const [busy, wait] = useState(false);
  const [signup, setSignup] = useState({ email: "", business: "", challenge: "" });
  const [seconds, setSeconds] = useState(0);
  useEffect(() => {
    if (!seconds) return;
    const timer = window.setTimeout(() => setSeconds(seconds - 1), 1000);
    return () => window.clearTimeout(timer);
  }, [seconds]);
  const recovery = mode === "forgot" || mode === "reset";
  const emailLogin = mode === "send-login-code" || mode === "login-code";
  const newOwnerPassword = ["verify", "activate", "reset"].includes(mode);
  async function requestCode(email: string, business: string) {
    wait(true);
    notice("");
    try {
      const data = new FormData();
      data.set("email", email);
      if (!recovery && !emailLogin) data.set("business", business);
      const response = await post(emailLogin ? "send-login-code" : recovery ? "forgot" : "register", data);
      if (response.status === 429) return notice(retryMessage(response));
      if (!response.ok)
        return notice(response.status === 400
          ? "Check the name and email. Local preview requires a .test address."
          : "Email delivery is unavailable. Please try again later.");
      const { challenge, preview } = await response.json();
      setSignup({ email, business, challenge: challenge ?? "" });
      setSeconds(60);
      if (emailLogin)
        return switchTo("login-code", preview
          ? "For a registered test owner, check the local MailPreview folder."
          : "If this email belongs to an owner, check your inbox and spam folder. Use the newest sign-in code in this window.");
      if (recovery)
        return switchTo("reset", preview
          ? "For a registered test owner, check the local MailPreview folder."
          : "If this email belongs to an owner, check your inbox and spam folder. Enter the newest code in this window.");
      switchTo("verify", preview
        ? "Check the local MailPreview folder for the newest code."
        : "Check your inbox and spam folder. If you already have an account, sign in. For a pending invitation, use Activate with code.");
    } catch {
      notice("Unable to request a code. Check your connection.");
    } finally { wait(false); }
  }
  function switchTo(next: string, text = "") {
    setMode(next);
    notice(text);
  }
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    wait(true);
    notice("");
    try {
      const data = new FormData(event.currentTarget);
      if (mode === "forgot" || mode === "send-login-code")
        return await requestCode(String(data.get("email")).trim(), "");
      if (mode === "login-code") data.set("email", signup.email);
      if (mode === "reset" && data.get("password") !== data.get("confirm"))
        return notice("The passwords don’t match. Enter the same password twice.");
      if (mode === "register")
        return await requestCode(String(data.get("email")).trim(), String(data.get("business")).trim());
      if (mode === "verify" || mode === "reset") {
        data.set("challenge", signup.challenge);
        data.set("email", signup.email);
      }
      const result = await post(mode, data);
      if (result.status === 429) return notice(retryMessage(result));
      if (mode === "login-code") {
        if (!result.ok) return notice("Check the latest sign-in code. After five attempts or five minutes, request another code.");
        await refresh();
        return;
      }
      if (mode === "reset") {
        if (!result.ok)
          return notice("Check your latest code. Request a new one after five attempts or five minutes.");
        setSignup({ email: "", business: "", challenge: "" });
        setSeconds(0);
        return switchTo("login", "Password changed. Sign in with your new password on each device.");
      }
      if (mode === "verify") {
        if (!result.ok)
          return notice("Check the latest code and password. After five attempts or five minutes, request a new code.");
        switchTo("login", "Your trial has started. Sign in to continue.");
        const login = new FormData();
        login.set("username", signup.email);
        login.set("password", String(data.get("password")));
        if ((await post("login", login)).ok) await refresh();
        return;
      }
      if (!result.ok)
        return notice(
          result.status >= 500
            ? "Backend unavailable. Start Aavsar on port 8082."
            : mode === "login"
              ? "Check your email or staff ID and password."
              : mode.startsWith("activate")
                ? "Check the code and password. Codes expire after 24 hours."
                : "Check your registration details.",
        );
      if (mode === "activate-staff") {
        const { login } = await result.json();
        switchTo(
          "login",
          "Staff account activated. Save your staff ID and sign in with it: " +
            login,
        );
      }
      if (mode === "login") await refresh();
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
          <small>WORKSPACE ACCESS</small>
          <h2>
            {mode === "login"
              ? "Welcome back"
              : mode === "activate-staff"
                ? "Activate staff account"
                : mode === "activate"
                  ? "Activate account"
                  : mode === "send-login-code" ? "Sign in with email OTP"
                  : mode === "login-code" ? "Enter your sign-in code"
                  : mode === "forgot" ? "Forgot password?"
                  : mode === "reset" ? "Reset owner password"
                  : mode === "verify" ? "Verify your email" : "Register your venue"}
          </h2>
          <form key={mode} onSubmit={submit}>
            {mode === "register" && (
              <label>
                Business name
                <input name="business" required maxLength={150} />
              </label>
            )}
            {mode === "forgot" && <p>Enter your registered owner email to receive a six-digit code.</p>}
            {mode === "verify" || mode === "reset" || mode === "login-code" ? (
              <>
                <p>{signup.business && signup.business + " · "}{signup.email}</p>
                <label>
                  6-digit email code · valid for 5 minutes
                  <input key={signup.challenge} name="code" inputMode="numeric" pattern="[0-9]{6}" maxLength={6} required autoComplete="one-time-code" />
                </label>
                <button type="button" disabled={busy || seconds > 0}
                  onClick={() => requestCode(signup.email, signup.business)}>
                  {seconds ? "Resend in " + seconds + "s" : "Resend code"}
                </button>
              </>
            ) : !mode.startsWith("activate") ? (
              <label>
                {mode === "login" ? "Owner email or staff ID" : "Owner email"}
                <input
                  type={mode === "login" ? "text" : "email"}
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
            {!emailLogin && mode !== "register" && mode !== "forgot" && (
              <>
                <PasswordField
                  label={mode === "login"
                  ? "Password"
                  : newOwnerPassword ? "New password" : "Create password (15–128 characters)"}
                  name="password"
                  required
                  autoComplete={
                    mode === "login" ? "current-password" : "new-password"
                  }
                  minLength={mode === "login" ? 1 : newOwnerPassword ? 8 : 15}
                  maxLength={newOwnerPassword ? 16 : 128}
                  pattern={newOwnerPassword ? "(?=.*\\p{Lu})(?=.*[0-9])(?=.*[\\p{P}\\p{S}]).+" : undefined}
                  title={newOwnerPassword ? "Include an uppercase letter, a number and a special character." : undefined}
                />
                {newOwnerPassword && <span>Use 8–16 characters with at least one uppercase letter, one number and one special character such as @ or !.</span>}
              </>
            )}
            {mode === "reset" && (
              <PasswordField label="Confirm new password" name="confirm" autoComplete="new-password" required minLength={8} maxLength={16} />
            )}
            {message && <p role="status">{message}</p>}
            <button className="primary" disabled={busy}>
              {busy
                ? "Please wait…"
                : mode === "login"
                  ? "Sign in"
                  : mode === "send-login-code" ? "Send sign-in code"
                  : mode === "login-code" ? "Verify and sign in"
                  : mode === "forgot" ? "Send reset code"
                  : mode === "reset" ? "Reset password"
                  : mode === "register"
                    ? "Send verification code"
                    : mode === "activate-staff"
                      ? "Activate staff account"
                      : "Start 30-day trial"}
              <ArrowRight />
            </button>
          </form>
          {mode === "login" && (
            <div className="tools">
              <button type="button" disabled={busy} onClick={() => switchTo("send-login-code")}>Sign in with email OTP</button>
              <button type="button" disabled={busy} onClick={() => switchTo("forgot")}>Forgot password?</button>
            </div>
          )}
          <div className="switch">
            {Object.entries({
              login: "Sign in",
              register: "Register",
              activate: "Activate with code",
              "activate-staff": "Activate staff",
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

const pages = [
  "Overview",
  "Venues & spaces",
  "Customers",
  "Calendar",
  "Bookings",
  "Inventory",
  "Staff",
  "Reports",
  "Expenses",
  "Users & security",
  "Account",
];
const icons = [
  LayoutDashboard,
  Building2,
  UsersRound,
  CalendarDays,
  ClipboardList,
  Boxes,
  ContactRound,
  ChartColumn,
  ReceiptText,
  ShieldCheck,
  CircleUserRound,
];
function paidThrough(iso: string) {
  return new Date(Date.parse(iso) - 1).toLocaleDateString("en-IN", {
    timeZone: "Asia/Kolkata",
    dateStyle: "medium",
  });
}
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
function Subscription({
  owner,
  refresh,
}: {
  owner: Owner;
  refresh: () => Promise<void>;
}) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState(false);
  const status = owner.subscription_status;
  const [chosen, choose] = useState("");
  const plans = owner.plans ?? [];
  const canAttach = Boolean(
    owner.renewal_requested_at && !owner.requested_plan && plans.length,
  );
  const selected = plans.find((p) => p.id === chosen);
  const requested = owner.requested_plan;
  async function request() {
    setPending(true);
    setError(false);
    try {
      const body = new FormData();
      if (selected) body.set("plan", selected.id);
      if (!(await post("renewal", body)).ok) throw Error();
      await refresh();
    } catch {
      setError(true);
    } finally {
      setPending(false);
    }
  }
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
          used={owner.space_count ?? 0}
          cap={owner.current_plan?.spaces}
        />
        <Capacity
          label="Active staff"
          used={owner.staff_count ?? 0}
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
                value={chosen}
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
          {selected && (
            <p>
              On approval · Active spaces {selected.spaces ?? "unlimited"} ·
              Active staff {selected.staff ?? "unlimited"}
            </p>
          )}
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
    </section>
  );
}

function Dashboard({
  owner,
  exit,
  refresh,
}: {
  owner: Owner;
  exit: () => void;
  refresh: () => Promise<void>;
}) {
  const { data, error, reload } = useInventory();
  const [page, go] = useState(0);
  const [msg, say] = useState("");
  const [starting, startBooking] = useState(false);
  function newBooking() {
    nav(2);
    startBooking(true);
  }
  const [initialLead, setLead] = useState("");
  const [bookingId, setBookingId] = useState("");
  function nav(i: number) {
    startBooking(false);
    setBookingId("");
    setLead("");
    go(i);
    say("");
    window.scrollTo(0, 0);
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
  const hasVenues = !!data?.venues.length;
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
          <button onClick={() => nav(10)} className="profile">
            <span>{initials}</span>Owner
          </button>
        </header>
        <div className="body">
          {error && (
            <div role="status">
              {error}
              <button onClick={reload}>Retry</button>
            </div>
          )}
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
                    {hasVenues
                      ? "Manage your locations, spaces and guest capacity."
                      : "Let’s get your venue ready for bookings."}
                  </p>
                  {hasVenues && (
                    <button className="gold" onClick={newBooking}>
                      New booking <ArrowRight />
                    </button>
                  )}{" "}
                  <button className="gold" onClick={() => nav(1)}>
                    {hasVenues ? "Manage venues" : "Set up venue"}
                    <ArrowRight />
                  </button>
                </div>
              </section>
              <BusinessSummary open={() => nav(7)} />
              <div className="grid">
                {data ? (
                  <VenueSummary data={data} open={() => nav(1)} />
                ) : (
                  <section className="card">
                    {error || "Loading venues…"}
                  </section>
                )}
                <section className="card trial">
                  <div className="row">
                    {owner.subscription_status &&
                    owner.subscription_status !== "Trial" ? (
                      <>
                        <h2>Subscription</h2>
                        <strong>{owner.subscription_status}</strong>
                      </>
                    ) : (
                      <>
                        <h2>Free trial</h2>
                        <strong>
                          {days && owner.trial_active ? "Active" : "Ended"}
                        </strong>
                      </>
                    )}
                  </div>
                  {owner.subscription_status &&
                  owner.subscription_status !== "Trial" ? (
                    <p>
                      Access until{" "}
                      {date(
                        (owner.subscription_status === "Grace period"
                          ? owner.grace_until
                          : owner.paid_until)!,
                      )}
                    </p>
                  ) : (
                    <>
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
                    </>
                  )}
                  <button onClick={() => nav(10)}>
                    View account <ArrowRight />
                  </button>
                </section>
              </div>
            </>
          )}
          {page === 1 &&
            (data ? (
              <Venues data={data} owner={owner} refresh={reload} />
            ) : (
              !error && <p>Loading venues…</p>
            ))}
          {page === 2 && (
            <Contacts
              starting={starting}
              inventory={data}
              schedule={(id) => {
                nav(3);
                setLead(id);
              }}
            />
          )}
          {page === 3 && data && (
            <Calendar
              inventory={data}
              initial={initialLead}
              view={(id) => {
                nav(4);
                setBookingId(id);
              }}
              newBooking={newBooking}
            />
          )}
          {page === 4 && (
            <Bookings
              newBooking={newBooking}
              staffPage={() => nav(6)}
              initialId={bookingId}
              calendar={() => nav(3)}
            />
          )}
          {page === 5 && (
            <Inventory
              business={owner.name}
              view={(id) => {
                nav(4);
                setBookingId(id);
              }}
            />
          )}
          {page === 6 && (
            <Staff
              security={() => nav(9)}
              view={(id) => {
                nav(4);
                setBookingId(id);
              }}
            />
          )}
          {page === 7 && (
            <Reports
              business={owner.name}
              view={(id) => {
                nav(4);
                setBookingId(id);
              }}
            />
          )}
          {page === 8 && <Expenses reports={() => nav(7)} />}
          {page === 9 && <Security email={owner.email} staff={() => nav(6)} />}
          {page === 10 && (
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
              <Subscription refresh={refresh} owner={owner} />
              <Sessions />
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
  const [owner, set] = useState<Owner | EmployeeProfile | null>();
  const [failed, fail] = useState(false);
  async function checkSession(background: boolean) {
    try {
      const r = await fetch("/api/auth/me", {
        cache: "no-store",
        headers: background ? { "X-Aavsar-Background": "1" } : {},
      });
      if (r.status === 401 || r.status === 403) set(null);
      else if (r.ok) set(await r.json());
      else throw Error();
      fail(false);
    } catch {
      fail(true);
    }
  }
  const refresh = () => checkSession(false);
  useEffect(() => {
    void refresh();
    const check = () => void checkSession(true);
    window.addEventListener("focus", check);
    return () => window.removeEventListener("focus", check);
  }, []);
  useEffect(() => {
    if (!owner) return;
    let active = false;
    const mark = () => { active = true; };
    const events = ["pointerdown", "keydown", "wheel", "touchstart"];
    events.forEach(type => window.addEventListener(type, mark, { passive: true }));
    const timer = window.setInterval(() => {
      if (!document.hidden) void checkSession(!active);
      active = false;
    }, 60000);
    return () => {
      events.forEach(type => window.removeEventListener(type, mark));
      window.clearInterval(timer);
    };
  }, [owner?.id]);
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
  if (owner && owner.role_code !== "OWNER")
    return (
      <Employee
        key={owner.id}
        profile={owner as EmployeeProfile}
        refresh={refresh}
        exit={async () => {
          if ((await post("logout", new FormData())).ok) set(null);
          else throw Error();
        }}
      />
    );
  if (
    owner &&
    ["Expired", "Suspended", "Cancelled"].includes(
      (owner as Owner).subscription_status,
    )
  ) {
    return (
      <main className="card single">
        <h1>{owner.name}</h1>
        <p>Business operations are paused. Your records are retained.</p>
        <Subscription refresh={refresh} owner={owner as Owner} />
        <Sessions />
        <button onClick={refresh}>Check access</button>
        <button
          onClick={async () => {
            if ((await post("logout", new FormData())).ok) set(null);
          }}
        >
          Sign out
        </button>
      </main>
    );
  }
  return owner ? (
    <Dashboard
      refresh={refresh}
      key={owner.id}
      owner={owner as Owner}
      exit={() => set(null)}
    />
  ) : (
    <SignIn refresh={refresh} />
  );
}
createRoot(document.getElementById("root")!).render(<App />);
