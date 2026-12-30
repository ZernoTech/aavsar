import { useEffect, useState, type FormEvent } from "react";
import { postAuth, type AuthMode } from "./authApi";

function retryMessage(response: Response) {
  const seconds = Number(response.headers.get("Retry-After"));
  if (!Number.isFinite(seconds) || seconds <= 0) return "Too many attempts. Please try again later.";
  const minutes = Math.ceil(seconds / 60);
  return "Too many attempts. Try again in " + (seconds < 60
    ? seconds + (seconds === 1 ? " second." : " seconds.")
    : minutes + (minutes === 1 ? " minute." : " minutes."));
}

export function useSignIn(refresh: () => Promise<void>) {
  const [mode, setMode] = useState<AuthMode>("login");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [challengeInfo, setChallengeInfo] = useState({ email: "", business: "", challenge: "" });
  const [seconds, setSeconds] = useState(0);
  useEffect(() => {
    if (!seconds) return;
    const timer = window.setTimeout(() => setSeconds(seconds - 1), 1000);
    return () => window.clearTimeout(timer);
  }, [seconds]);
  const recovery = mode === "forgot" || mode === "reset";
  const emailLogin = mode === "send-login-code" || mode === "login-code";

  async function requestCode(email: string, business: string) {
    setBusy(true);
    setMessage("");
    try {
      const data = new FormData();
      data.set("email", email);
      if (!recovery && !emailLogin) data.set("business", business);
      const response = await postAuth(emailLogin ? "send-login-code" : recovery ? "forgot" : "register", data);
      if (response.status === 429) return setMessage(retryMessage(response));
      if (!response.ok)
        return setMessage(response.status === 400
          ? "Check the name and email. Local preview requires a .test address."
          : "Email delivery is unavailable. Please try again later.");
      const { challenge, preview } = await response.json();
      setChallengeInfo({ email, business, challenge: challenge ?? "" });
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
      setMessage("Unable to request a code. Check your connection.");
    } finally { setBusy(false); }
  }
  function switchTo(next: AuthMode, text = "") {
    setMode(next);
    setMessage(text);
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    if (mode === "forgot" || mode === "send-login-code" || mode === "register") {
      const email = String(data.get("email")).trim();
      const business = String(data.get("business") ?? "").trim();
      return requestCode(email, business);
    }
    setBusy(true);
    setMessage("");
    try {
      if (mode === "login-code") data.set("email", challengeInfo.email);
      if (mode === "reset" && data.get("password") !== data.get("confirm"))
        return setMessage("The passwords don’t match. Enter the same password twice.");
      if (mode === "verify" || mode === "reset") {
        data.set("challenge", challengeInfo.challenge);
        data.set("email", challengeInfo.email);
      }
      const result = await postAuth(mode, data);
      if (result.status === 429) return setMessage(retryMessage(result));
      if (result.headers.get("X-Aavsar-Password-Policy") === "rejected")
        return setMessage("Choose a different passphrase of 15–128 characters. Avoid common or repeated passwords.");
      if (mode === "login-code") {
        if (!result.ok) return setMessage("Check the latest sign-in code. After five attempts or five minutes, request another code.");
        await refresh();
        return;
      }
      if (mode === "reset") {
        if (!result.ok)
          return setMessage("Check your latest code. Request a new one after five attempts or five minutes.");
        setChallengeInfo({ email: "", business: "", challenge: "" });
        setSeconds(0);
        return switchTo("login", "Password changed. Sign in with your new password on each device.");
      }
      if (mode === "verify") {
        if (!result.ok)
          return setMessage("Check the latest code and password. After five attempts or five minutes, request a new code.");
        switchTo("login", "Your trial has started. Sign in to continue.");
        const login = new FormData();
        login.set("username", challengeInfo.email);
        login.set("password", String(data.get("password")));
        if ((await postAuth("login", login)).ok) await refresh();
        return;
      }
      if (!result.ok)
        return setMessage(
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
      setMessage(
        "Connection failed. Check that the backend is running on port 8082.",
      );
    } finally {
      setBusy(false);
    }
  }

  return { mode, message, busy, challengeInfo, seconds, emailLogin, requestCode, switchTo, submit };
}
