import { useCallback, useEffect, useRef, useState } from "react";
import type { EmployeeProfile } from "../employee";
import type { Owner } from "../workspace/owner";
import { postAuth } from "./authApi";

type Profile = Owner | EmployeeProfile;
const activityEvents = ["pointerdown", "keydown", "wheel", "touchstart"];

export function useWorkspaceSession() {
  const [profile, setProfile] = useState<Profile | null>();
  const [failed, setFailed] = useState(false);
  const pending = useRef<AbortController | null>(null);

  const check = useCallback(async (background: boolean) => {
    // Focus and idle checks must never supersede a login or manual refresh.
    if (background && pending.current) return;
    pending.current?.abort();
    const controller = new AbortController();
    pending.current = controller;
    const { signal } = controller;
    try {
      const response = await fetch("/api/auth/me", {
        signal,
        cache: "no-store",
        headers: background ? { "X-Aavsar-Background": "1" } : {},
      });
      if (!response.ok && response.status !== 401 && response.status !== 403)
        throw new Error("Session unavailable");
      const next: Profile | null = response.ok ? await response.json() : null;
      if (signal.aborted) return;
      setProfile(next);
      setFailed(false);
    } catch {
      if (!signal.aborted) setFailed(true);
    } finally {
      if (pending.current === controller) pending.current = null;
    }
  }, []);

  const refresh = useCallback(() => check(false), [check]);

  async function logout() {
    if (!(await postAuth("logout", new FormData())).ok)
      throw new Error("Sign out failed");
    pending.current?.abort();
    pending.current = null;
    setFailed(false);
    setProfile(null);
  }

  useEffect(() => {
    void check(false);
    const onFocus = () => void check(true);
    window.addEventListener("focus", onFocus);
    return () => {
      pending.current?.abort();
      window.removeEventListener("focus", onFocus);
    };
  }, [check]);

  const profileId = profile?.id;
  useEffect(() => {
    if (!profileId) return;
    let active = false;
    const mark = () => { active = true; };
    for (const type of activityEvents)
      window.addEventListener(type, mark, { passive: true });
    const timer = window.setInterval(() => {
      if (!document.hidden) void check(!active);
      active = false;
    }, 60_000);
    return () => {
      for (const type of activityEvents) window.removeEventListener(type, mark);
      window.clearInterval(timer);
    };
  }, [profileId, check]);

  return { profile, failed, refresh, logout };
}
