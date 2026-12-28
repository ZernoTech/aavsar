import { useEffect, useState } from "react";
import { Monitor, RefreshCw } from "lucide-react";

type Access = {
  devices: { id: string; label: string; current: boolean; method: string; started: string; last: string }[];
  history: { event: string; device: string; at: string }[];
};

const names: Record<string, string> = {
  PASSWORD: "Password sign-in",
  EMAIL_OTP: "Email OTP sign-in",
  PASSWORD_FAILED: "Failed password sign-in",
  OTP_FAILED: "Failed OTP sign-in",
  SIGNED_OUT: "Signed out",
  REMOTE_SIGN_OUT: "Signed out remotely",
  TIMEOUT: "Session expired",
  PASSWORD_RESET: "Password reset",
};
const india = new Intl.DateTimeFormat("en-IN", {
  dateStyle: "medium", timeStyle: "medium", timeZone: "Asia/Kolkata",
});
const time = (value: string) => india.format(new Date(value));

export function Sessions() {
  const [data, setData] = useState<Access>();
  const [message, say] = useState("");
  const [busy, wait] = useState(false);

  async function load(target?: string) {
    wait(true);
    say("");
    try {
      if (target) {
        const csrf = await fetch("/api/auth/csrf", { cache: "no-store" });
        if (!csrf.ok) throw Error();
        const result = await fetch("/api/auth/sessions/" + target, {
          method: "DELETE", headers: { "X-CSRF-TOKEN": (await csrf.json()).token },
        });
        if (!result.ok && result.status !== 404) throw Error();
      }
      const result = await fetch("/api/auth/sessions", { cache: "no-store" });
      if (!result.ok) throw Error();
      const access: Access = await result.json();
      if (!Array.isArray(access.devices) || !Array.isArray(access.history)) throw Error();
      setData(access);
      if (target) say("Session list updated. This browser is still signed in.");
    } catch {
      setData(undefined);
      say("Could not verify your sessions. Refresh or sign in again.");
    } finally {
      wait(false);
    }
  }
  useEffect(() => { void load(); }, []);
  return (
    <section className="session-list" aria-label="Account security">
      <div className="row">
        <h2>Signed-in devices</h2>
        <button disabled={busy} onClick={() => void load()}><RefreshCw size={15} /> Refresh devices</button>
      </div>
      <p>Each browser session is listed separately. Sessions end after 30 minutes of inactivity or 12 hours total. Times in IST.</p>
      {message && <p role="status">{message}</p>}
      {data?.devices.map(device => (
        <article key={device.id}>
          <strong><Monitor size={16} /> {device.label}</strong>
          {device.current && <span className="pill">This browser</span>}
          <p>{names[device.method]} · {time(device.started)}</p>
          <p>Last active · {time(device.last)}</p>
          {!device.current && <button disabled={busy} onClick={() => {
            if (window.confirm("End the " + device.label + " session started on " + time(device.started) + " IST?"))
              void load(device.id);
          }}>Sign out this device</button>}
        </article>
      ))}
      {data && data.devices.length > 1 &&
        <button disabled={busy} onClick={() => {
          if (window.confirm("Sign out all other sessions and keep this browser signed in?")) void load("others");
        }}>Sign out all other devices</button>}
      {data && <details>
        <summary>Sign-in history · {data.history.length}</summary>
        <p>Latest 50 account events, newest first.</p>
        {data.history.map((item, index) => (
          <article key={item.at + "-" + index}>
            <strong>{names[item.event] ?? item.event}</strong>
            <p>{item.device} · {time(item.at)}</p>
          </article>
        ))}
      </details>}
    </section>
  );
}
