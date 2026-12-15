// How credentials travel.
//
//   Web app (browser): HttpOnly cookies. JavaScript never sees the access or refresh token.
//     access  : __Host-beka_at   HttpOnly, Secure, SameSite=Strict, Path=/, lives as long as the token
//     refresh : __Secure-beka_rt HttpOnly, Secure, SameSite=Strict, Path=<api prefix>/auth only
//     CSRF    : __Host-beka_csrf readable by the page, sent back in the X-CSRF-Token header
//   Phone app: the request carries "X-BEKA-Client: mobile". Tokens are returned in the response
//     body for the app to keep in the phone's secure storage (Keychain / Keystore), and sent as
//     "Authorization: Bearer". Refresh tokens are sent in the body of /auth/refresh.
//
// Outside production (plain http://localhost) the cookies drop the Secure flag and the prefixes.
import { csrfTokenFor, verifyCsrfToken } from "./tokens.js";

const isProd = process.env.NODE_ENV === "production";
const API_PREFIX = (process.env.AUTH_COOKIE_PATH_PREFIX ?? "/api").replace(/\/$/, "");

export const COOKIE = isProd
  ? { access: "__Host-beka_at", refresh: "__Secure-beka_rt", csrf: "__Host-beka_csrf" }
  : { access: "beka_at", refresh: "beka_rt", csrf: "beka_csrf" };

const base = { secure: isProd, sameSite: "strict" };
const REFRESH_PATH = `${API_PREFIX}/auth`;

export const clientOf = (req) => (String(req.get("x-beka-client") || "").toLowerCase() === "mobile" ? "mobile" : "web");

export function setSessionCookies(res, tokens) {
  const now = Date.now();
  const sessionMs = Math.max(0, new Date(tokens.session_expires_at).getTime() - now);
  res.cookie(COOKIE.access, tokens.access_token, { ...base, httpOnly: true, path: "/", maxAge: Math.max(0, new Date(tokens.access_expires_at).getTime() - now) });
  res.cookie(COOKIE.refresh, tokens.refresh_token, { ...base, httpOnly: true, path: REFRESH_PATH, maxAge: sessionMs });
  res.cookie(COOKIE.csrf, tokens.csrf_token, { ...base, httpOnly: false, path: "/", maxAge: sessionMs });
}

export function clearSessionCookies(res) {
  res.clearCookie(COOKIE.access, { ...base, httpOnly: true, path: "/" });
  res.clearCookie(COOKIE.refresh, { ...base, httpOnly: true, path: REFRESH_PATH });
  res.clearCookie(COOKIE.csrf, { ...base, httpOnly: false, path: "/" });
}

export const accessCookie = (req) => req.cookies?.[COOKIE.access] || null;
export const refreshCookie = (req) => req.cookies?.[COOKIE.refresh] || null;

/**
 * Send a new or refreshed session to the client in the right form for its kind.
 * The web response never contains a token; the phone response contains both.
 */
export function sendSession(req, res, status, body, tokens) {
  const session = { id: tokens.session_id, expires_at: tokens.session_expires_at, idle_expires_at: tokens.idle_expires_at, access_expires_at: tokens.access_expires_at };
  if (clientOf(req) === "mobile") {
    return res.status(status).json({ ...body, session, access_token: tokens.access_token, refresh_token: tokens.refresh_token, token_type: "Bearer" });
  }
  setSessionCookies(res, tokens);
  return res.status(status).json({ ...body, session, csrf_token: tokens.csrf_token });
}

// ---------------------------------------------------------------------------
// Origin and CSRF checks
// ---------------------------------------------------------------------------
const SAFE = new Set(["GET", "HEAD", "OPTIONS"]);
const allowed = () => (process.env.CORS_ORIGINS || "").split(",").map((s) => s.trim()).filter(Boolean);

export function originAllowed(origin) {
  const list = allowed();
  if (!list.length) return !isProd; // development without a list: any origin
  return list.includes(origin);
}

// The web app served from the API's own host (app.safe4all.online/beka -> /api) is always allowed.
function sameHost(req, origin) {
  // nginx may pass the public host as Host or X-Forwarded-Host. A browser cannot forge either for
  // another site, so this cannot be used to send a request from somewhere else.
  try {
    const host = new URL(origin).host;
    return host === req.get("host") || host === req.get("x-forwarded-host");
  } catch { return false; }
}

/**
 * Every state-changing request that comes from a browser must come from an allowed origin.
 * Requests without an Origin header (the phone app, server-to-server) are not affected here;
 * cookie-authenticated ones still need the CSRF token below.
 */
export function originGuard(req, res, next) {
  if (SAFE.has(req.method)) return next();
  const origin = req.get("origin");
  if (origin && !originAllowed(origin) && !sameHost(req, origin)) return res.status(403).json({ message: "This request came from a site that is not allowed.", code: "origin_not_allowed" });
  next();
}

/** Cookie-authenticated state-changing requests must echo the session's CSRF token. */
export function csrfGuard(req, res, next) {
  if (SAFE.has(req.method) || req.authTransport !== "cookie") return next();
  if (!verifyCsrfToken(req.get("x-csrf-token"), req.authSessionId)) {
    return res.status(403).json({ message: "Security check failed. Reload the page and try again.", code: "csrf_failed" });
  }
  next();
}

export const csrfMatches = (req, sessionId) => verifyCsrfToken(req.get("x-csrf-token"), sessionId);
export { csrfTokenFor };
