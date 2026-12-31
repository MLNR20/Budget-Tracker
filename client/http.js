/* ------------------------------------------------------------------ */
/* Every request to the API: axios sends it, TanStack Query caches and */
/* de-duplicates the reads. Pages call `api()` or, better, Services.   */
/* ------------------------------------------------------------------ */

// In development the client is previewed on :3000 or :5173 and the API runs on :8000. Anywhere else
// the API serves these files itself, so requests stay on the same origin. Hosting the client
// separately? Put the API address in the "api-url" meta tag in index.html.
const API_URL =
  document.querySelector('meta[name="api-url"]')?.content.replace(/\/+$/, "") ||
  (["localhost", "127.0.0.1"].includes(location.hostname) && ["3000", "5173"].includes(location.port)
    ? "http://localhost:8000"
    : "");

// withCredentials lets the browser send/store the refresh cookie across origins. Every status
// resolves, so only a request that never got an answer throws.
const http = window.axios?.create({ baseURL: API_URL, withCredentials: true, validateStatus: () => true });

/* ---------------------------- session ----------------------------- */

// The access token lives in memory only (never localStorage), so a script injected into the
// page can't read a long-lived credential. The refresh token is an HttpOnly cookie that
// JavaScript can't read at all; it is only used by refreshSession() below.
let token = null;
let currentUser = null;

// Ask the API for a new access token using the refresh cookie.
// Resolves to "ok", "denied" (no/expired/revoked refresh token) or "offline" (API unreachable).
// Concurrent callers share one request, because each refresh token can only be used once.
let refreshInFlight = null;

function refreshSession() {
  if (!refreshInFlight) {
    refreshInFlight = (async () => {
      try {
        const res = await http.post("/auth/refresh");
        if (res.status !== 200) return "denied";
        token = res.data.access_token;
        return "ok";
      } catch {
        return "offline";
      } finally {
        refreshInFlight = null;
      }
    })();
  }
  return refreshInFlight;
}

/* ----------------------------- errors ----------------------------- */

// The server's complaints by request field, e.g. { name: "..." }, for forms to show.
function errorFields(data) {
  if (!Array.isArray(data?.detail)) return data?.errors || {};
  const fields = {};
  for (const { loc = [], msg } of data.detail) {
    if (loc[1] !== undefined) fields[loc[1]] ??= msg.replace(/^Value error, /, "");
  }
  return fields;
}

function errorMessage(detail) {
  if (typeof detail === "string") return detail;
  if (Array.isArray(detail)) {
    return detail.map((d) => `${(d.loc || []).slice(1).join(".")}: ${d.msg}`).join("; ");
  }
  return "Something went wrong.";
}

/* ---------------------------- transport --------------------------- */

// { page: 2, search: "", type: null } -> { page: 2 }
const withoutBlanks = (params) =>
  Object.fromEntries(
    Object.entries(params).filter(([, value]) => value !== undefined && value !== null && value !== "")
  );

// One request with axios. `params` become the query string.
async function send(path, opts = {}, retried = false) {
  const { method = "GET", params, json, form, auth = true, blob = false } = opts;
  if (!http) throw new Error("Couldn't load the app's libraries. Check your connection and reload.");

  let res;
  try {
    res = await http.request({
      url: path,
      method,
      params: params && withoutBlanks(params),
      data: json !== undefined ? json : form ? new URLSearchParams(form) : undefined,
      headers: auth && token ? { Authorization: `Bearer ${token}` } : {},
      responseType: blob ? "blob" : "json",
    });
  } catch {
    throw new Error("Can't reach the server. Is the API running?");
  }

  if (res.status === 401 && auth) {
    // The access token probably expired: get a new one and retry this request once.
    if (!retried && (await refreshSession()) === "ok") return send(path, opts, true);
    // Refresh failed too, so the session is really over.
    logout("Your session expired. Please log in again.", false);
    throw new Error("Unauthorized");
  }

  const ok = res.status >= 200 && res.status < 300;
  if (res.status === 204) return null;
  if (blob && ok) return res.data; // a file download; errors are still JSON

  let data = res.data;
  if (data instanceof Blob) data = await data.text().then(JSON.parse).catch(() => null);
  if (!ok) throw Object.assign(new Error(errorMessage(data?.detail)), { fields: errorFields(data) });
  return data;
}

/* ------------------------------ cache ----------------------------- */

// How long a read is reused before it is asked for again. Any change made here drops it at once.
const STALE_MS = 30_000;
// Lists that change just by using the app (page visits and the audit trail): always asked again.
const ALWAYS_FRESH = ["/pages/paged", "/audit-logs/paged"];

// TanStack Query's core, without a UI framework. If it can't be loaded, requests go straight
// through and nothing is cached.
const queryClientReady = import("https://cdn.jsdelivr.net/npm/@tanstack/query-core@5.109.0/+esm")
  .then(({ QueryClient }) => new QueryClient())
  .catch(() => null);

// Part of every cache key. Bumping it means a read still on its way can't be handed to a later
// caller, so nothing from before a change (or from the previous user) is reused.
let cacheVersion = 0;

function clearCache() {
  cacheVersion += 1;
  queryClientReady.then((client) => client?.removeQueries({ fetchStatus: "idle" }));
}

async function cachedGet(path, opts) {
  const client = await queryClientReady;
  if (!client) return send(path, opts);
  const data = await client.fetchQuery({
    queryKey: ["api", cacheVersion, path, opts.params ?? null],
    queryFn: () => send(path, opts),
    staleTime: ALWAYS_FRESH.includes(path) ? 0 : STALE_MS,
    retry: false,
    networkMode: "always", // fail at once when offline instead of waiting for the network
  });
  return structuredClone(data); // a page may change what it gets without changing the cache
}

// Whether a successful request left cached reads out of date.
function changesData(path, data) {
  if (/^\/pages\/[^/]+\/visit$/.test(path)) return false; // opening a page changes no records
  if (path === "/recurring/process") return data?.created > 0;
  return true;
}

async function api(path, opts = {}) {
  const { method = "GET", auth = true, blob = false } = opts;
  if (method === "GET") return auth && !blob ? cachedGet(path, opts) : send(path, opts);

  const data = await send(path, opts);
  if (changesData(path, data)) clearCache();
  // Every change made through the API is confirmed here, so no page has to remember to.
  const message = changeMessage(method, path);
  if (message) showSuccess(message);
  return data;
}
