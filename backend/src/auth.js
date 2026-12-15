// Authentication middleware (who is calling) and the basic authorization guards.
//
// Finer authorization (ownership, departments, per-record policies) lives in policies.js,
// lib/rbac.js and the routes; it never trusts roles or ids sent by the client.
import { verifyAccessToken, isExpiredError } from "./lib/tokens.js";
import { activeSession } from "./lib/sessions.js";
import { accessCookie } from "./lib/authTransport.js";
import { permissionsFor } from "./lib/rbac.js";

export { hashPassword, comparePassword, verifyPassword } from "./lib/passwords.js";
export { signFileLink, verifyFileLink } from "./lib/tokens.js";

/**
 * Reads the access token (Authorization: Bearer from the phone app, the HttpOnly cookie from
 * the web app), verifies it with jose (signature, algorithm, type, issuer, audience, expiry),
 * checks its session is still active, and loads the person from the database. Roles are read
 * from the database on every request, never from the token.
 *
 * Sets req.user, req.authSessionId and req.authTransport ("bearer" | "cookie") on success.
 * Sets req.authError ("token_expired" | "invalid_token") when credentials were sent but are not
 * valid, so protected routes answer 401 and clients know to refresh.
 */
export async function attachUser(req, _res, next) {
  const header = req.headers.authorization || "";
  const [scheme, bearer] = header.split(" ");
  let token = null;
  let transport = null;
  if (scheme === "Bearer" && bearer) { token = bearer; transport = "bearer"; }
  else if (accessCookie(req)) { token = accessCookie(req); transport = "cookie"; }
  if (!token) return next();

  try {
    const claims = await verifyAccessToken(token);
    const session = await activeSession(claims.sid, claims.sub);
    const u = session?.user;
    if (!u || u.deleted_at || u.suspended) {
      req.authError = "session_ended";
    } else {
      req.user = { sub: u.id, id: u.id, email: u.email, role: u.role, full_name: u.full_name, department_id: u.department_id ?? null };
      req.authSessionId = session.id;
      req.authTransport = transport;
    }
  } catch (e) {
    req.authError = isExpiredError(e) ? "token_expired" : "invalid_token";
  }
  next();
}

/**
 * Credentials were sent but are expired or invalid: answer 401 instead of treating the caller
 * as anonymous, so the client refreshes rather than showing empty data.
 */
export function rejectInvalidCredentials(req, res, next) {
  if (req.authError && !req.user) {
    res.set("WWW-Authenticate", `Bearer error="invalid_token"`);
    return res.status(401).json({ message: "Your sign-in has expired.", code: req.authError });
  }
  next();
}

export function requireAuth(req, res, next) {
  if (!req.user) {
    res.set("WWW-Authenticate", req.authError ? `Bearer error="invalid_token"` : "Bearer");
    return res.status(401).json({ message: "Authentication required", code: req.authError || "unauthenticated" });
  }
  next();
}

/** Role-based access: only these roles. */
export function requireRole(...roles) {
  return (req, res, next) => {
    if (!req.user) return requireAuth(req, res, next);
    if (!roles.includes(req.user.role)) return res.status(403).json({ message: "Forbidden", code: "forbidden" });
    next();
  };
}

/** Permission-based access: the caller's role must grant this permission (see lib/rbac.js). */
export function requirePermission(permission) {
  return (req, res, next) => {
    if (!req.user) return requireAuth(req, res, next);
    if (!permissionsFor(req.user).includes(permission)) return res.status(403).json({ message: "Forbidden", code: "forbidden" });
    next();
  };
}
