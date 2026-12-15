// Server-side sessions with rotating refresh tokens.
//
// A session is one signed-in device. It holds the current refresh token (as a keyed hash) and
// every refresh token it used before, which is how reuse is detected:
//
//   * A refresh token works once. Using it issues a new access token and a new refresh token.
//   * Using an already-used token again after a short grace period means it was copied:
//     the whole session is revoked (RFC 9700 refresh token rotation).
//   * Within the grace period (two tabs refreshing at the same moment) the late request gets
//     409 and simply retries with the newer token; nothing is revoked.
//
// Session tables are readable only by trusted server logic (row-level security), so every
// function here runs as "system" whoever calls it. Callers check permissions first.
//
// Sessions have an idle limit (extended on each refresh) and an absolute limit. Staff sessions
// are short; survivors stay signed in longer so the HELP button always works.
import { prisma, asSystem } from "../db.js";
import { signAccessToken, newRefreshToken, hashRefreshToken, refreshTokenHashes, csrfTokenFor } from "./tokens.js";

const STAFF = ["super_admin", "admin", "responder"];
const HOUR = 3600 * 1000;
const DAY = 24 * HOUR;
const num = (v, d) => (Number.isFinite(Number(v)) && Number(v) > 0 ? Number(v) : d);

export const SESSION_POLICY = {
  staff: { idleMs: num(process.env.STAFF_SESSION_IDLE_HOURS, 4) * HOUR, maxMs: num(process.env.STAFF_SESSION_MAX_HOURS, 12) * HOUR },
  survivor: { idleMs: num(process.env.SESSION_IDLE_DAYS, 30) * DAY, maxMs: num(process.env.SESSION_MAX_DAYS, 90) * DAY },
};
const REUSE_GRACE_MS = num(process.env.REFRESH_REUSE_GRACE_SECONDS, 30) * 1000;

const policyFor = (role) => (STAFF.includes(role) ? SESSION_POLICY.staff : SESSION_POLICY.survivor);
const clip = (v, n) => (v ? String(v).slice(0, n) : null);

export class AuthError extends Error {
  constructor(status, code, message) {
    super(message || code);
    this.status = status;
    this.code = code;
  }
}

async function issue(user, session, refreshToken) {
  const access = await signAccessToken({ userId: user.id, sessionId: session.id });
  return {
    access_token: access.token,
    access_expires_at: access.expiresAt,
    refresh_token: refreshToken,
    session_id: session.id,
    session_expires_at: session.expires_at,
    idle_expires_at: session.idle_expires_at,
    csrf_token: csrfTokenFor(session.id),
  };
}

/** Start a session for someone who has just proved who they are. */
async function createSessionImpl(user, { client = "web", userAgent, deviceLabel } = {}) {
  const policy = policyFor(user.role);
  const now = Date.now();
  const refresh = newRefreshToken();
  const session = await prisma.$transaction(async (tx) => {
    const s = await tx.authSession.create({
      data: {
        user_id: user.id, client: client === "mobile" ? "mobile" : "web",
        user_agent: clip(userAgent, 300), device_label: clip(deviceLabel, 80),
        idle_expires_at: new Date(now + Math.min(policy.idleMs, policy.maxMs)),
        expires_at: new Date(now + policy.maxMs),
      },
    });
    await tx.authRefreshToken.create({ data: { session_id: s.id, token_hash: hashRefreshToken(refresh) } });
    return s;
  });
  pruneOldSessions().catch(() => {}); // runs inside the same system context
  return issue(user, session, refresh);
}

/**
 * Exchange a refresh token for new credentials.
 * `checkCsrf(sessionId)` lets the caller require a CSRF token for cookie-based refreshes.
 */
async function rotateRefreshTokenImpl(raw, { checkCsrf } = {}) {
  if (typeof raw !== "string" || raw.length < 32 || raw.length > 128) throw new AuthError(401, "invalid_refresh_token");
  const now = new Date();
  // The decision is made in one transaction; a revocation is committed before the error is returned.
  const outcome = await prisma.$transaction(async (tx) => {
    const token = await tx.authRefreshToken.findFirst({
      where: { token_hash: { in: refreshTokenHashes(raw) } },
      include: { session: { include: { user: true } } },
    });
    if (!token) return { error: new AuthError(401, "invalid_refresh_token") };
    const session = token.session;
    if (checkCsrf && !checkCsrf(session.id)) return { error: new AuthError(403, "csrf_failed", "Security check failed. Reload the page.") };
    if (session.revoked_at) return { error: new AuthError(401, "session_revoked") };

    if (token.used_at) {
      if (now - token.used_at < REUSE_GRACE_MS) return { error: new AuthError(409, "refresh_in_progress", "Another refresh just happened. Retry with the newest token.") };
      await tx.authSession.update({ where: { id: session.id }, data: { revoked_at: now, revoke_reason: "refresh_token_reuse" } });
      return { error: new AuthError(401, "refresh_token_reused", "This sign-in was ended for your safety. Please sign in again.") };
    }
    if (session.expires_at <= now || session.idle_expires_at <= now) {
      await tx.authSession.update({ where: { id: session.id }, data: { revoked_at: now, revoke_reason: "expired" } });
      return { error: new AuthError(401, "session_expired", "Your session has ended. Please sign in again.") };
    }
    const user = session.user;
    if (!user || user.deleted_at || user.suspended) {
      await tx.authSession.update({ where: { id: session.id }, data: { revoked_at: now, revoke_reason: "account_disabled" } });
      return { error: new AuthError(401, "account_disabled") };
    }
    // Claim the token atomically: of two simultaneous refreshes, exactly one wins.
    const claimed = await tx.authRefreshToken.updateMany({ where: { id: token.id, used_at: null }, data: { used_at: now } });
    if (claimed.count !== 1) return { error: new AuthError(409, "refresh_in_progress", "Another refresh just happened. Retry with the newest token.") };

    const next = newRefreshToken();
    await tx.authRefreshToken.create({ data: { session_id: session.id, token_hash: hashRefreshToken(next) } });
    const policy = policyFor(user.role);
    const updated = await tx.authSession.update({
      where: { id: session.id },
      data: { last_used_at: now, idle_expires_at: new Date(Math.min(now.getTime() + policy.idleMs, session.expires_at.getTime())) },
    });
    return { user, session: updated, refresh: next };
  });
  if (outcome.error) throw outcome.error;
  return { user: outcome.user, tokens: await issue(outcome.user, outcome.session, outcome.refresh) };
}

/** The session behind an access token, if it is still active. Includes the user. */
async function activeSessionImpl(sessionId, userId) {
  if (!sessionId || !userId) return null;
  return prisma.authSession.findFirst({
    where: { id: sessionId, user_id: userId, revoked_at: null, expires_at: { gt: new Date() } },
    include: { user: true },
  });
}

/** Find the session of a refresh token without using it (for logout). */
async function sessionOfRefreshTokenImpl(raw) {
  if (typeof raw !== "string" || raw.length < 32 || raw.length > 128) return null;
  const token = await prisma.authRefreshToken.findFirst({ where: { token_hash: { in: refreshTokenHashes(raw) } }, select: { session_id: true } });
  return token?.session_id || null;
}

async function revokeSessionImpl(sessionId, reason, userId) {
  const r = await prisma.authSession.updateMany({
    where: { id: sessionId, revoked_at: null, ...(userId ? { user_id: userId } : {}) },
    data: { revoked_at: new Date(), revoke_reason: reason },
  });
  return r.count;
}

/** Sign someone out everywhere (logout-all, password change, suspension, role change). */
async function revokeAllSessionsImpl(userId, reason, exceptSessionId) {
  const r = await prisma.authSession.updateMany({
    where: { user_id: userId, revoked_at: null, ...(exceptSessionId ? { id: { not: exceptSessionId } } : {}) },
    data: { revoked_at: new Date(), revoke_reason: reason },
  });
  return r.count;
}

async function listSessionsImpl(userId) {
  return prisma.authSession.findMany({
    where: { user_id: userId, revoked_at: null, expires_at: { gt: new Date() } },
    select: { id: true, client: true, device_label: true, user_agent: true, created_date: true, last_used_at: true, idle_expires_at: true, expires_at: true },
    orderBy: { last_used_at: "desc" },
  });
}

// Remove sessions that ended more than 30 days ago (at most once an hour).
let lastPrune = 0;
async function pruneOldSessions() {
  if (Date.now() - lastPrune < HOUR) return;
  lastPrune = Date.now();
  const cutoff = new Date(Date.now() - 30 * DAY);
  await prisma.authSession.deleteMany({ where: { OR: [{ expires_at: { lt: cutoff } }, { revoked_at: { lt: cutoff } }] } });
}

export const createSession = (...args) => asSystem(() => createSessionImpl(...args));
export const rotateRefreshToken = (...args) => asSystem(() => rotateRefreshTokenImpl(...args));
export const activeSession = (...args) => asSystem(() => activeSessionImpl(...args));
export const sessionOfRefreshToken = (...args) => asSystem(() => sessionOfRefreshTokenImpl(...args));
export const revokeSession = (...args) => asSystem(() => revokeSessionImpl(...args));
export const revokeAllSessions = (...args) => asSystem(() => revokeAllSessionsImpl(...args));
export const listSessions = (...args) => asSystem(() => listSessionsImpl(...args));
