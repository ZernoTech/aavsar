export type AuthMode =
  | "login" | "send-login-code" | "login-code"
  | "register" | "verify" | "forgot" | "reset"
  | "activate" | "activate-staff";

export async function postAuth(
  path: AuthMode | "logout" | "renewal",
  data: FormData,
) {
  const csrf = await fetch("/api/auth/csrf", { cache: "no-store" });
  if (!csrf.ok) throw new Error("Cannot load CSRF token");
  const { token } = await csrf.json();
  const form = path === "login" || path === "logout";
  const body = Object.fromEntries(data) as Record<string, string>;
  return fetch("/api/auth/" + path, {
    method: "POST",
    headers: {
      "X-CSRF-TOKEN": token,
      "Content-Type": form
        ? "application/x-www-form-urlencoded"
        : "application/json",
    },
    body: form ? new URLSearchParams(body) : JSON.stringify(body),
  });
}
