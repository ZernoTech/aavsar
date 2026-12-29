import { ArrowRight, Eye, EyeOff } from "lucide-react";
import { useState, type InputHTMLAttributes } from "react";
import { Brand } from "../Brand";
import type { AuthMode } from "./authApi";
import { useSignIn } from "./useSignIn";

const screens: Record<AuthMode, { title: string; action: string }> = {
  login: { title: "Welcome back", action: "Sign in" },
  "send-login-code": { title: "Sign in with email OTP", action: "Send sign-in code" },
  "login-code": { title: "Enter your sign-in code", action: "Verify and sign in" },
  register: { title: "Register your venue", action: "Send verification code" },
  verify: { title: "Verify your email", action: "Start 30-day trial" },
  activate: { title: "Activate account", action: "Start 30-day trial" },
  "activate-staff": { title: "Activate staff account", action: "Activate staff account" },
  forgot: { title: "Forgot password?", action: "Send reset code" },
  reset: { title: "Reset owner password", action: "Reset password" },
};

const links = [
  ["login", "Sign in"],
  ["register", "Register"],
  ["activate", "Activate with code"],
  ["activate-staff", "Activate staff"],
] as const;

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

export function SignIn({ refresh }: { refresh: () => Promise<void> }) {
  const {
    mode, message, busy, challengeInfo, seconds, emailLogin, requestCode, switchTo, submit,
  } = useSignIn(refresh);
  const newOwnerPassword = ["verify", "activate", "reset"].includes(mode);

  return (
    <main className="entry">
      <div className="cover">
        <Brand />
        <div>
          <small>VENUE MANAGEMENT</small>
          <h1>
            Welcome to your
            <br />
            owner workspace.
          </h1>
          <p>Bring your venue details and team together.</p>
        </div>
        <img className="coverArt" src="/palace.svg" alt="" />
      </div>
      <section>
        <div className="card signin">
          <small>WORKSPACE ACCESS</small>
          <h2>{screens[mode].title}</h2>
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
                <p>{challengeInfo.business && challengeInfo.business + " · "}{challengeInfo.email}</p>
                <label>
                  6-digit email code · valid for 5 minutes
                  <input key={challengeInfo.challenge} name="code" inputMode="numeric" pattern="[0-9]{6}" maxLength={6} required autoComplete="one-time-code" />
                </label>
                <button type="button" disabled={busy || seconds > 0}
                  onClick={() => requestCode(challengeInfo.email, challengeInfo.business)}>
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
              {busy ? "Please wait…" : screens[mode].action}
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
            {links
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
