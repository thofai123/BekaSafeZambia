// The phone app's sign-in session.
//
// The server issues a short-lived access token (15 minutes) and a refresh token that works
// once: each refresh returns a new pair. Both live only in the phone's secure storage
// (Keychain on iPhone, Keystore-backed storage on Android) as ONE record, written in one step,
// so a crash can never leave a new access token next to an old refresh token.
//
// Rules this module follows:
//   * One refresh at a time. Every request that finds the token expired waits for it.
//   * A failed request is retried once after a refresh, never more.
//   * Before refreshing, the stored record is read again: the background location task may
//     already have refreshed, and reusing the old refresh token would end the session.
//   * No connection is not a sign-out. Only the server saying the session ended is.
//
// It has no imports, so tests can run it with fake storage and a fake server.

const REFRESHABLE = new Set(["token_expired", "invalid_token", "session_ended"]);
const EARLY_SECONDS = 30; // refresh this long before the access token expires

export function createSessionStore({ storage, fetchImpl, baseUrl, key = "beka_session_v2", legacyKeys = [], now = () => Date.now(), wait = (ms) => new Promise((r) => setTimeout(r, ms)) }) {
  let current = null; // { session_id, access_token, access_expires_at, refresh_token, session_expires_at }
  let refreshing = null;
  const endedListeners = new Set();

  const parse = (raw) => {
    try {
      const v = JSON.parse(raw || "null");
      return v && typeof v.refresh_token === "string" && typeof v.session_id === "string" ? v : null;
    } catch { return null; }
  };

  async function load() {
    current = parse(await storage.getItemAsync(key));
    for (const k of legacyKeys) await storage.deleteItemAsync(k).catch(() => {});
    return current;
  }

  /** Save the session from a sign-in or refresh response. */
  async function save(res) {
    if (!res?.access_token || !res?.refresh_token || !res?.session?.id) throw new Error("The server did not return a session.");
    const next = {
      session_id: res.session.id,
      access_token: res.access_token,
      access_expires_at: res.session.access_expires_at || null,
      refresh_token: res.refresh_token,
      session_expires_at: res.session.expires_at || null,
    };
    await storage.setItemAsync(key, JSON.stringify(next));
    current = next;
    return next;
  }

  async function clear() {
    current = null;
    await storage.deleteItemAsync(key).catch(() => {});
  }

  function ended() {
    const had = !!current;
    return clear().then(() => { if (had) for (const fn of endedListeners) fn(); });
  }

  /** Returns "ok", "ended" (sign in again) or "offline" (keep the session, try later). */
  function refresh() {
    if (!refreshing) {
      refreshing = (async () => {
        const before = current?.refresh_token;
        const stored = parse(await storage.getItemAsync(key));
        if (!stored) { if (current) await ended(); return "ended"; }
        if (before && stored.refresh_token !== before) { current = stored; return "ok"; } // refreshed elsewhere
        current = stored;
        for (let attempt = 0; attempt < 2; attempt++) {
          let res;
          try {
            res = await fetchImpl(`${baseUrl}/auth/refresh`, {
              method: "POST",
              headers: { "Content-Type": "application/json", "X-BEKA-Client": "mobile" },
              body: JSON.stringify({ refresh_token: current.refresh_token }),
            });
          } catch { return "offline"; }
          if (res.ok) { await save(await res.json()); return "ok"; }
          if (res.status === 409) {
            // Refreshed by the background task at the same moment: pick up what it saved.
            await wait(500);
            const again = parse(await storage.getItemAsync(key));
            if (again && again.refresh_token !== current.refresh_token) { current = again; return "ok"; }
            continue;
          }
          if (res.status === 401) { await ended(); return "ended"; }
          return "offline"; // 429 or a server error: the session may still be fine
        }
        return "offline";
      })().finally(() => { refreshing = null; });
    }
    return refreshing;
  }

  async function accessToken() {
    if (!current) return null;
    const exp = current.access_expires_at ? new Date(current.access_expires_at).getTime() : 0;
    if (exp && exp - now() < EARLY_SECONDS * 1000) await refresh();
    return current?.access_token || null;
  }

  /**
   * fetch() with the access token. On 401 with an expired/invalid token it refreshes once and
   * retries once. Network errors are thrown as they are.
   */
  async function authFetch(path, init = {}) {
    const send = async () => {
      const token = await accessToken();
      const headers = { ...(init.headers || {}), "X-BEKA-Client": "mobile" };
      if (token) headers.Authorization = `Bearer ${token}`;
      return { res: await fetchImpl(`${baseUrl}${path}`, { ...init, headers }), token };
    };
    const first = await send();
    if (first.res.status !== 401 || !first.token) return first.res;
    let code = null;
    try { code = (await first.res.clone().json())?.code; } catch { /* not JSON */ }
    if (!REFRESHABLE.has(code)) return first.res;
    const outcome = await refresh();
    if (outcome !== "ok") return first.res;
    const second = await send();
    if (second.res.status === 401) await ended();
    return second.res;
  }

  return {
    load, save, clear, refresh, accessToken, authFetch,
    sessionId: () => current?.session_id || null,
    refreshToken: () => current?.refresh_token || null,
    onEnded: (fn) => { endedListeners.add(fn); return () => endedListeners.delete(fn); },
  };
}
