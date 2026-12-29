// Each request uses the browser session. Never cache business data or CSRF
// tokens here because the signed-in account can change in another tab.
export async function readJson<T>(path: string, signal?: AbortSignal): Promise<T> {
  const response = await fetch(path, { cache: "no-store", signal });
  if (!response.ok) throw new ApiError(response.status);
  return response.json();
}

export class ApiError extends Error {
  constructor(readonly status: number) {
    super("Request failed (" + status + ")");
  }
}

// Return the response so each screen can explain conflicts and plan limits.
export async function writeJson(
  path: string,
  method: "POST" | "PUT" | "PATCH",
  body: object,
) {
  const { token } = await readJson<{ token: string }>("/api/auth/csrf");
  if (!token) throw new Error("Missing CSRF token");
  return fetch(path, {
    method,
    headers: { "Content-Type": "application/json", "X-CSRF-TOKEN": token },
    body: JSON.stringify(body),
  });
}
