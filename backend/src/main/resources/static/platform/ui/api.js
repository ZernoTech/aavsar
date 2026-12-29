// The platform has a separate session and CSRF endpoint from the owner app.
let token;

async function request(path, options) {
  const response = await fetch("/platform/" + path, { cache: "no-store", ...options });
  if (response.redirected || response.status === 403 || response.status === 401) {
    location.replace("/login");
    throw new Error("Session expired");
  }
  return response;
}

export async function read(path) {
  const response = await request(path);
  if (!response.ok) throw new Error("Platform request failed");
  return response.json();
}

export async function session() {
  const data = await read("session");
  if (!data.token) throw new Error("Session unavailable");
  token = data.token;
  return data;
}

export function post(path, body) {
  if (!token) throw new Error("Session unavailable");
  return request(path, {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-CSRF-TOKEN": token },
    body: JSON.stringify(body),
  });
}

export async function logout() {
  const res = await fetch("/logout", {
    method: "POST",
    headers: { "X-CSRF-TOKEN": token },
  });
  if (!res.ok) throw Error();
  location.replace("/login");
}
