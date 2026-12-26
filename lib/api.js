// Small fetch wrapper for the Express API (proxied through Next.js at /api)
// body: a plain object (sent as JSON) or FormData (file uploads; the browser sets the content type)
export async function api(path, { method = "GET", body } = {}) {
  const form = typeof FormData !== "undefined" && body instanceof FormData;
  const res = await fetch(`/api${path}`, {
    method,
    headers: body && !form ? { "Content-Type": "application/json" } : undefined,
    body: body ? (form ? body : JSON.stringify(body)) : undefined,
    credentials: "include",
  });

  const data = await res.json().catch(() => ({}));

  if (res.status === 401 && path !== "/auth/login" && typeof window !== "undefined") {
    // Full reload on purpose: resets all client state after the session is gone
    // eslint-disable-next-line @next/next/no-location-assign-relative-destination
    window.location.href = "/login";
  }
  if (!res.ok) {
    throw new Error(data.message || `Request failed (${res.status})`);
  }
  return data;
}

export async function logout() {
  try {
    await api("/auth/logout", { method: "POST" });
  } finally {
    // Full reload: drops every bit of client state
    // eslint-disable-next-line @next/next/no-location-assign-relative-destination
    window.location.href = "/login";
  }
}
