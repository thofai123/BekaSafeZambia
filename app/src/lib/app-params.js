/**
 * API configuration and the browser's record of the current sign-in.
 *
 * The web app never stores or sees sign-in tokens: the server keeps them in HttpOnly cookies
 * (see docs/AUTH.md). This file keeps only harmless facts about the session so the UI can tell
 * whether someone is signed in and whether it is still the same session:
 *   - the session id and when it ends (not a credential: it cannot be used to sign in)
 *   - the CSRF token the server issued with the session (useless without the cookies, which
 *     another site cannot send)
 */

const isBrowser = typeof window !== "undefined";
const SESSION_KEY = "beka_session";
const LEGACY_TOKEN_KEY = "auth_token";

export const apiConfig = {
  // Where the backend lives. Set VITE_API_BASE_URL at build time.
  // Defaults to a same-origin "/api" prefix (handy behind an nginx reverse proxy).
  apiBaseUrl: import.meta.env.VITE_API_BASE_URL || "/api",
};

function read() {
  if (!isBrowser) return null;
  try {
    const s = JSON.parse(window.localStorage.getItem(SESSION_KEY) || "null");
    return s && typeof s.id === "string" ? s : null;
  } catch {
    return null;
  }
}

/** The current session id, or null when signed out. Use it to check "still the same session". */
export function getSessionId() {
  const s = read();
  if (!s) return null;
  if (s.expires_at && new Date(s.expires_at) <= new Date()) {
    clearSession();
    return null;
  }
  return s.id;
}

export function getCsrfToken() {
  return read()?.csrf || null;
}

/** Remember the session from a sign-in or refresh response ({ session, csrf_token }). */
export function rememberSession(response) {
  if (!isBrowser || !response?.session?.id) return;
  const s = { id: response.session.id, expires_at: response.session.expires_at || null, csrf: response.csrf_token || read()?.csrf || null };
  try { window.localStorage.setItem(SESSION_KEY, JSON.stringify(s)); } catch { /* storage full or blocked */ }
}

export function clearSession() {
  if (!isBrowser) return;
  try { window.localStorage.removeItem(SESSION_KEY); } catch { /* ignore */ }
}

// Earlier versions kept the sign-in token itself in localStorage, where any injected script
// could read it. Remove it on load; those tokens no longer work anyway.
if (isBrowser) {
  try { window.localStorage.removeItem(LEGACY_TOKEN_KEY); } catch { /* ignore */ }
}
