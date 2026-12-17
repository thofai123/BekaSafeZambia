// Authentication API.
//
//   POST   /auth/register              create a survivor account and sign in
//   POST   /auth/login                 email + password (administrators then get an emailed code)
//   POST   /auth/login-2fa             administrators: password + emailed code
//   POST   /auth/refresh               new access token; the refresh token rotates
//   POST   /auth/logout                end this device's session
//   POST   /auth/logout-all            end every session of this account
//   GET    /auth/me   PATCH /auth/me   DELETE /auth/me (account deletion)
//   GET    /auth/sessions              this account's signed-in devices
//   DELETE /auth/sessions/:id          sign one device out
//   POST   /auth/verify-otp  /auth/resend-otp  /auth/consent
//   POST   /auth/reset-password/request  /auth/reset-password
//
// Web requests receive HttpOnly cookies; phone requests ("X-BEKA-Client: mobile") receive the
// tokens in the body. See lib/authTransport.js, lib/sessions.js and lib/tokens.js.
import express from "express";
import fs from "node:fs";
import path from "node:path";
import { z } from "zod";
import { permissionsFor } from "../lib/rbac.js";
import { prisma } from "../db.js";
import { requireAuth } from "../auth.js";
import { hashPassword, verifyPassword, comparePassword } from "../lib/passwords.js";
import { createSession, rotateRefreshToken, revokeSession, revokeAllSessions, listSessions, sessionOfRefreshToken, AuthError } from "../lib/sessions.js";
import { clientOf, sendSession, clearSessionCookies, refreshCookie, csrfMatches } from "../lib/authTransport.js";
import { sendEmail, codeEmail } from "../lib/email.js";
import { randomCode, rateLimit, isLocked, recordFailure, clearFailures } from "../lib/security.js";
import { UPLOAD_DIR } from "./integrations.js";
import { describeAgent, recordSignIn, recordFailedSignIn, recordSignOut, recordDuty } from "../lib/activity.js";

const router = express.Router();
const CONSENT_VERSION = process.env.CONSENT_VERSION || "2026-11";
const ADMIN_MFA = process.env.ADMIN_MFA !== "off";
const ip = (req) => req.ip || req.socket?.remoteAddress || "unknown";

const STAFF_ROLES = ["super_admin", "admin", "responder"];
// Common passwords that pass a length check but fall to the first guesses of an attacker.
const COMMON = new Set(["password", "password1", "password123", "12345678", "123456789", "1234567890", "qwerty123", "iloveyou", "11111111", "00000000", "abcd1234", "zambia123", "lusaka123", "admin123", "welcome1", "letmein123", "changeme"]);
export const strongEnough = (p, role) =>
  typeof p === "string" && p.length <= 128 && p.length >= (STAFF_ROLES.includes(role) ? 12 : 8) && !COMMON.has(p.toLowerCase());
export const passwordRule = (role) => (STAFF_ROLES.includes(role) ? "Staff passwords need at least 12 characters and must not be a common password" : "Password must be at least 8 characters and not a common password");

// ---------------------------------------------------------------------------
// Request validation
// ---------------------------------------------------------------------------
const Email = z.string().trim().toLowerCase().max(254).regex(/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/, "Enter a valid email address");
const Secret = z.string().min(1).max(1024);
const Code = z.string().trim().regex(/^\d{6}$/, "Enter the 6-digit code");
const Device = z.string().trim().max(80).optional();
const schemas = {
  register: z.object({ email: Email, password: z.string().max(1024), full_name: z.string().trim().max(120).optional().nullable(), accept_terms: z.literal(true, { error: "Please accept the terms and privacy policy to continue" }), consent_version: z.string().max(20).optional(), device_label: Device }),
  login: z.object({ email: Email, password: Secret, device_label: Device }),
  login2fa: z.object({ email: Email, password: Secret, code: Code, device_label: Device }),
  verifyOtp: z.object({ email: Email, otp: Code, device_label: Device }),
  email: z.object({ email: Email }),
  reset: z.object({ email: Email, reset_token: Code, new_password: z.string().max(1024) }),
  resetCheck: z.object({ email: Email, reset_token: Code }),
  refresh: z.object({ refresh_token: z.string().min(32).max(128).optional() }),
};
function parse(schema, req, res) {
  const r = schema.safeParse(req.body ?? {});
  if (r.success) return r.data;
  res.status(400).json({ message: r.error.issues[0]?.message || "Invalid request", code: "invalid_request" });
  return null;
}

function publicUser(u) {
  if (!u) return null;
  const { password_hash, google_id, token_version, deleted_at, suspended, staff_review_note, ...rest } = u;
  return { ...rest, permissions: permissionsFor(u) };
}

// Staff who registered with their phone can't use the account until the super admin approves it.
// Returns the error body to send, or null when the account may sign in.
export function staffNotApproved(user) {
  switch (user?.staff_status) {
    case "phone_unverified": return { message: "Verify your phone number to finish registering.", code: "phone_unverified" };
    case "pending_approval": return { message: "Your registration is waiting for approval by the BEKA super admin. You'll get an SMS when it's approved.", code: "staff_pending" };
    case "rejected": return { message: "Your registration was not approved. Contact BEKA if you think this is a mistake.", code: "staff_rejected" };
    default: return null;
  }
}

const deviceOf = (req, label) => ({ client: clientOf(req), userAgent: req.get("user-agent"), deviceLabel: label });

// method: how the person proved who they are, kept in the staff activity log ("password",
// "password + emailed code", "phone + SMS code"…). Only staff sign-ins are recorded.
export async function startSession(req, res, status, user, extra = {}, label, method) {
  const tokens = await createSession(user, deviceOf(req, label));
  if (method) await recordSignIn(req, user, method);
  return sendSession(req, res, status, { ...publicUser(user), ...extra }, tokens);
}

// Codes are stored hashed, keyed by the account's email, one live code per purpose (createdBy).
export async function issueEmailCode(email, createdBy, minutes) {
  const code = randomCode();
  await prisma.twoFactorCode.updateMany({ where: { user_email: email, consumed: false, created_by: createdBy }, data: { consumed: true } });
  await prisma.twoFactorCode.create({
    data: { user_email: email, code_hash: await hashPassword(code), expires_at: new Date(Date.now() + minutes * 60 * 1000).toISOString(), created_by: createdBy },
  });
  return code;
}

// Replace an old bcrypt hash with Argon2id after a successful sign-in.
async function upgradeHash(user, password, needsRehash) {
  if (needsRehash) await prisma.user.update({ where: { id: user.id }, data: { password_hash: await hashPassword(password) } }).catch(() => {});
}

// ---------------------------------------------------------------------------
// Sign-up and sign-in
// ---------------------------------------------------------------------------
router.post("/register", async (req, res, next) => {
  try {
    if (!rateLimit(`register:${ip(req)}`, 10, 60 * 60 * 1000).ok) return res.status(429).json({ message: "Too many sign-ups from this network. Try again later." });
    const b = parse(schemas.register, req, res); if (!b) return;
    if (!strongEnough(b.password, "survivor")) return res.status(400).json({ message: passwordRule("survivor"), code: "weak_password" });
    if (await prisma.user.findUnique({ where: { email: b.email } })) return res.status(409).json({ message: "Email already registered" });

    const user = await prisma.user.create({
      data: {
        email: b.email, password_hash: await hashPassword(b.password), full_name: b.full_name || null,
        role: "survivor", created_by: b.email, consent_version: String(b.consent_version || CONSENT_VERSION), consent_at: new Date(),
      },
    });
    const code = await issueEmailCode(b.email, b.email, 10);
    const r = await sendEmail({ to: b.email, ...codeEmail("verify", code) });
    // Signed in straight away so the app can continue onboarding (and HELP works) while the email is verified.
    return startSession(req, res, 201, user, {
      otp_sent: r.ok, ...(r.ok ? {} : { email_error: r.error || "We couldn't send your verification code. Use Resend code to try again." }),
    }, b.device_label);
  } catch (e) { next(e); }
});

router.post("/login", async (req, res, next) => {
  try {
    const b = parse(schemas.login, req, res); if (!b) return;
    const keyEmail = `login:${b.email}`;
    const keyIp = `loginip:${ip(req)}`;
    if (isLocked(keyIp, 30).locked || isLocked(keyEmail, 10).locked) {
      return res.status(429).json({ message: "Too many failed sign-in attempts. Please wait a few minutes and try again." });
    }
    const user = await prisma.user.findUnique({ where: { email: b.email } });
    // Always run the password check, even for unknown emails, so timing reveals nothing.
    const check = await verifyPassword(b.password, user?.password_hash);
    if (!user || user.deleted_at || !check.ok) {
      recordFailure(keyEmail, 10 * 60 * 1000);
      recordFailure(keyIp, 10 * 60 * 1000);
      if (user && !user.deleted_at) await recordFailedSignIn(req, user, "wrong_password", "password");
      return res.status(401).json({ message: "Invalid email or password", code: "invalid_credentials" });
    }
    if (user.suspended) {
      await recordFailedSignIn(req, user, "account_suspended", "password");
      return res.status(403).json({ message: "This account has been suspended. Contact an administrator.", code: "account_suspended" });
    }
    const notApproved = staffNotApproved(user);
    if (notApproved) return res.status(403).json(notApproved);
    clearFailures(keyEmail);
    await upgradeHash(user, b.password, check.needsRehash);
    // Administrators sign in with a second step: a code sent to their email.
    if ((user.role === "admin" || user.role === "super_admin") && ADMIN_MFA) {
      const code = await issueEmailCode(b.email, "admin-login", 10);
      const r = await sendEmail({ to: b.email, ...codeEmail("signIn", code) });
      if (!r.ok) return res.status(503).json({ message: r.error || "We couldn't send the sign-in code. Please try again shortly." });
      return res.json({ mfa_required: true, email: b.email });
    }
    return startSession(req, res, 200, user, {}, b.device_label, "password");
  } catch (e) { next(e); }
});

// Step 2 for administrators: password + emailed code.
router.post("/login-2fa", async (req, res, next) => {
  try {
    if (!rateLimit(`mfaip:${ip(req)}`, 20, 10 * 60 * 1000).ok) return res.status(429).json({ message: "Too many attempts. Please wait." });
    const b = parse(schemas.login2fa, req, res); if (!b) return;
    const user = await prisma.user.findUnique({ where: { email: b.email } });
    const passwordOk = await comparePassword(b.password, user?.password_hash);
    if (!user || user.deleted_at || user.suspended || !passwordOk) return res.status(401).json({ message: "Invalid sign-in", code: "invalid_credentials" });
    if (staffNotApproved(user)) return res.status(403).json(staffNotApproved(user));
    const record = await prisma.twoFactorCode.findFirst({ where: { user_email: b.email, consumed: false, created_by: "admin-login" }, orderBy: { created_date: "desc" } });
    if (!record || new Date(record.expires_at) < new Date()) return res.status(400).json({ message: "Code expired. Sign in again." });
    const tried = await prisma.twoFactorCode.update({ where: { id: record.id }, data: { attempts: { increment: 1 } } });
    if (tried.attempts > 5) { await prisma.twoFactorCode.update({ where: { id: record.id }, data: { consumed: true } }); return res.status(429).json({ message: "Too many wrong codes. Sign in again." }); }
    if (!(await comparePassword(b.code, record.code_hash))) {
      await recordFailedSignIn(req, user, "wrong_code", "password + emailed code");
      return res.status(400).json({ message: "Invalid code" });
    }
    await prisma.twoFactorCode.update({ where: { id: record.id }, data: { consumed: true } });
    return startSession(req, res, 200, user, {}, b.device_label, "password + emailed code");
  } catch (e) { next(e); }
});

// ---------------------------------------------------------------------------
// Sessions: refresh, logout, devices
// ---------------------------------------------------------------------------
router.post("/refresh", async (req, res, next) => {
  const mobile = clientOf(req) === "mobile";
  try {
    if (!rateLimit(`refresh:${ip(req)}`, 120, 10 * 60 * 1000).ok) return res.status(429).json({ message: "Too many requests. Please wait.", code: "rate_limited" });
    const b = parse(schemas.refresh, req, res); if (!b) return;
    const raw = mobile ? b.refresh_token : refreshCookie(req);
    if (!raw) {
      if (!mobile) clearSessionCookies(res);
      return res.status(401).json({ message: "Please sign in.", code: "no_refresh_token" });
    }
    // Web refreshes are cookie-based, so they must carry the session's CSRF token too.
    const { user, tokens } = await rotateRefreshToken(raw, { checkCsrf: mobile ? null : (sid) => csrfMatches(req, sid) });
    return sendSession(req, res, 200, publicUser(user), tokens);
  } catch (e) {
    if (e instanceof AuthError) {
      if (!mobile && e.status === 401) clearSessionCookies(res);
      return res.status(e.status).json({ message: e.message, code: e.code });
    }
    next(e);
  }
});

router.post("/logout", async (req, res, next) => {
  const mobile = clientOf(req) === "mobile";
  try {
    let sessionId = req.authSessionId || null;
    if (!sessionId) {
      // Access token already expired: find the session from the refresh token instead.
      sessionId = await sessionOfRefreshToken(mobile ? req.body?.refresh_token : refreshCookie(req));
      if (sessionId && !mobile && !csrfMatches(req, sessionId)) return res.status(403).json({ message: "Security check failed. Reload the page and try again.", code: "csrf_failed" });
    }
    if (sessionId) {
      const session = await prisma.authSession.findUnique({ where: { id: sessionId }, select: { revoked_at: true, user: { select: { id: true, email: true, role: true } } } });
      await revokeSession(sessionId, "logout");
      if (session && !session.revoked_at) await recordSignOut(req, session.user);
    }
    if (!mobile) clearSessionCookies(res);
    res.json({ success: true });
  } catch (e) { next(e); }
});

// Sign out every device: every session ends at once.
router.post("/logout-all", requireAuth, async (req, res, next) => {
  try {
    const ended = await revokeAllSessions(req.user.id, "logout_all");
    await prisma.user.update({ where: { id: req.user.id }, data: { token_version: { increment: 1 } } });
    await prisma.deviceToken.deleteMany({ where: { user_email: req.user.email } });
    if (clientOf(req) !== "mobile") clearSessionCookies(res);
    res.json({ success: true, sessions_ended: ended });
  } catch (e) { next(e); }
});

router.get("/sessions", requireAuth, async (req, res, next) => {
  try {
    const rows = await listSessions(req.user.id);
    res.json(rows.map(({ user_agent, ...s }) => ({ ...s, device: s.device_label || describeAgent(user_agent), current: s.id === req.authSessionId })));
  } catch (e) { next(e); }
});

router.delete("/sessions/:id", requireAuth, async (req, res, next) => {
  try {
    const ended = await revokeSession(String(req.params.id), "revoked_by_user", req.user.id);
    if (!ended) return res.status(404).json({ message: "Session not found" });
    if (req.params.id === req.authSessionId && clientOf(req) !== "mobile") clearSessionCookies(res);
    res.json({ success: true });
  } catch (e) { next(e); }
});

// ---------------------------------------------------------------------------
// Profile
// ---------------------------------------------------------------------------
// Existing users (created before consent was recorded) can accept the current terms.
router.post("/consent", requireAuth, async (req, res, next) => {
  try {
    if (req.body?.accept_terms !== true) return res.status(400).json({ message: "Consent is required" });
    const user = await prisma.user.update({ where: { id: req.user.id }, data: { consent_version: CONSENT_VERSION, consent_at: new Date() } });
    res.json(publicUser(user));
  } catch (e) { next(e); }
});

router.get("/me", requireAuth, async (req, res, next) => {
  try {
    const user = await prisma.user.findUnique({ where: { id: req.user.id } });
    if (!user) return res.status(404).json({ message: "Not found" });
    res.json(publicUser(user));
  } catch (e) { next(e); }
});

// Only harmless profile/preference fields can be changed here, each with its type and maximum length.
const SELF_TEXT = { full_name: 120, first_name: 60, last_name: 60, phone: 30, emergency_title: 120, profile_picture: 500 };
const SELF_FLAGS = ["notify_in_app", "notify_sms", "notify_push", "privacy_share_location", "privacy_share_case", "privacy_allow_followup", "is_available"];
router.patch("/me", requireAuth, async (req, res, next) => {
  try {
    const body = req.body && typeof req.body === "object" ? req.body : {};
    const data = {};
    for (const [k, max] of Object.entries(SELF_TEXT)) {
      if (!(k in body)) continue;
      const v = body[k];
      if (v !== null && typeof v !== "string") return res.status(400).json({ message: `${k} must be text` });
      if (typeof v === "string" && v.length > max) return res.status(400).json({ message: `${k} is too long` });
      data[k] = v === null || v.trim() === "" ? null : v.trim();
    }
    // A profile picture must be an image this server stores, or an https address.
    if (data.profile_picture && !/^(https:\/\/|\/uploads\/)/.test(data.profile_picture)) return res.status(400).json({ message: "profile_picture must be an uploaded image" });
    for (const k of SELF_FLAGS) {
      if (!(k in body)) continue;
      if (typeof body[k] !== "boolean") return res.status(400).json({ message: `${k} must be true or false` });
      data[k] = body[k];
    }
    const current = await prisma.user.findUnique({ where: { id: req.user.id }, select: { phone: true, is_available: true } });
    if ("phone" in data && data.phone !== current?.phone) data.phone_verified = false; // a new number must be verified again
    const user = await prisma.user.update({ where: { id: req.user.id }, data });
    // For staff, "available" is being on duty. Each change is kept so nobody is blamed for an
    // alert that came in while they were off duty.
    if ("is_available" in data && data.is_available !== current?.is_available) await recordDuty(req, user, data.is_available);
    res.json(publicUser(user));
  } catch (e) { next(e); }
});

// Account deletion (required by Apple App Store and Google Play).
router.delete("/me", requireAuth, async (req, res, next) => {
  try {
    const { password } = req.body || {};
    const user = await prisma.user.findUnique({ where: { id: req.user.id } });
    if (!user) return res.status(404).json({ message: "Not found" });
    if (user.role !== "survivor" && user.role !== "user") return res.status(403).json({ message: "Staff accounts are removed by an administrator." });
    if (!(await comparePassword(password, user.password_hash))) return res.status(401).json({ message: "Password is incorrect" });

    const email = user.email;
    const evidence = await prisma.evidenceVault.findMany({ where: { created_by: email }, select: { file_url: true } });
    for (const ev of evidence) {
      const f = path.basename(String(ev.file_url || ""));
      if (f) for (const p of [path.join(UPLOAD_DIR, f), path.join(UPLOAD_DIR, `${f}.meta.json`)]) fs.rmSync(p, { force: true });
    }
    await prisma.$transaction(async (tx) => {
      await tx.evidenceVault.deleteMany({ where: { created_by: email } });
      await tx.emergencyContact.deleteMany({ where: { created_by: email } });
      await tx.incidentLog.deleteMany({ where: { created_by: email } });
      await tx.notification.deleteMany({ where: { recipient_email: email } });
      await tx.deviceToken.deleteMany({ where: { user_email: email } });
      await tx.twoFactorCode.deleteMany({ where: { user_email: email } });
      await tx.otpVerification.deleteMany({ where: { created_by: email } });
      // Cases are kept for safeguarding/legal reasons but no longer identify the person.
      await tx.case.updateMany({ where: { OR: [{ created_by: email }, { reporter_email: email }] }, data: { created_by: "deleted-user", reporter_email: null, reporter_user_id: null, survivor_name: null, survivor_contact: null } });
      await tx.user.delete({ where: { id: user.id } }); // sessions and refresh tokens go with it
    });
    if (clientOf(req) !== "mobile") clearSessionCookies(res);
    res.json({ success: true });
  } catch (e) { next(e); }
});

// ---------------------------------------------------------------------------
// Email verification and password reset
// ---------------------------------------------------------------------------
router.post("/verify-otp", async (req, res, next) => {
  try {
    if (!rateLimit(`verifyip:${ip(req)}`, 30, 10 * 60 * 1000).ok) return res.status(429).json({ message: "Too many attempts. Please wait." });
    const b = parse(schemas.verifyOtp, req, res); if (!b) return;
    const record = await prisma.twoFactorCode.findFirst({ where: { user_email: b.email, consumed: false, created_by: b.email }, orderBy: { created_date: "desc" } });
    if (!record) return res.status(400).json({ message: "No code found — please resend" });
    if (new Date(record.expires_at) < new Date()) return res.status(400).json({ message: "Code expired — please resend" });
    const tried = await prisma.twoFactorCode.update({ where: { id: record.id }, data: { attempts: { increment: 1 } } });
    if (tried.attempts > 5) {
      await prisma.twoFactorCode.update({ where: { id: record.id }, data: { consumed: true } });
      return res.status(429).json({ message: "Too many wrong attempts — please resend a new code" });
    }
    if (!(await comparePassword(b.otp, record.code_hash))) return res.status(400).json({ message: "Invalid code" });

    await prisma.twoFactorCode.update({ where: { id: record.id }, data: { consumed: true } });
    const user = await prisma.user.update({ where: { email: b.email }, data: { email_verified: true } });
    // Already signed in as this person (the usual case after sign-up): keep that session.
    if (req.user?.id === user.id) return res.json(publicUser(user));
    return startSession(req, res, 200, user, {}, b.device_label, "emailed code");
  } catch (e) { next(e); }
});

router.post("/resend-otp", async (req, res, next) => {
  try {
    const b = parse(schemas.email, req, res); if (!b) return;
    if (!rateLimit(`resend:${b.email}`, 3, 10 * 60 * 1000).ok) return res.status(429).json({ message: "Too many requests. Please wait a few minutes and try again." });
    const user = await prisma.user.findUnique({ where: { email: b.email } });
    if (!user) return res.json({ success: true, delivered: true });
    const code = await issueEmailCode(b.email, b.email, 10);
    const r = await sendEmail({ to: b.email, ...codeEmail("verify", code) });
    if (!r.ok) return res.status(503).json({ message: r.error || "We couldn't resend your verification code. Please try again shortly." });
    res.json({ success: true, delivered: true });
  } catch (e) { next(e); }
});

router.post("/reset-password/request", async (req, res, next) => {
  try {
    const b = parse(schemas.email, req, res); if (!b) return;
    if (!rateLimit(`reset:${b.email}`, 3, 15 * 60 * 1000).ok || !rateLimit(`resetip:${ip(req)}`, 10, 15 * 60 * 1000).ok) {
      return res.status(429).json({ message: "Too many requests. Please wait a few minutes and try again." });
    }
    const user = await prisma.user.findUnique({ where: { email: b.email } });
    if (user) {
      const code = await issueEmailCode(b.email, "password-reset", 15);
      const result = await sendEmail({ to: b.email, ...codeEmail("reset", code) });
      if (!result.ok) return res.status(503).json({ message: result.error || "We couldn't send your reset code. Please try again shortly." });
    }
    res.json({ success: true });
  } catch (e) { next(e); }
});

// Checks a password-reset code without using it up. Every attempt is counted before the comparison
// (so parallel guesses can't get around the limit); a correct code gets its attempt back, so
// "check the code" and then "set the password" cost the person only failed tries.
export async function checkResetCode(email, token) {
  const record = await prisma.twoFactorCode.findFirst({ where: { user_email: email, consumed: false, created_by: "password-reset" }, orderBy: { created_date: "desc" } });
  if (!record || new Date(record.expires_at) < new Date()) return { status: 400, message: "Invalid or expired token" };
  const tried = await prisma.twoFactorCode.update({ where: { id: record.id }, data: { attempts: { increment: 1 } } });
  if (tried.attempts > 5) {
    await prisma.twoFactorCode.update({ where: { id: record.id }, data: { consumed: true } });
    return { status: 429, message: "Too many wrong attempts. Please request a new code." };
  }
  if (!(await comparePassword(token, record.code_hash))) return { status: 400, message: "Invalid token" };
  await prisma.twoFactorCode.update({ where: { id: record.id }, data: { attempts: { decrement: 1 } } });
  return { record };
}

// Step 1 of the reset screens: is this code right? Nothing changes on the account.
router.post("/reset-password/verify", async (req, res, next) => {
  try {
    if (!rateLimit(`resetconfirm:${ip(req)}`, 20, 15 * 60 * 1000).ok) return res.status(429).json({ message: "Too many attempts. Please wait." });
    const b = parse(schemas.resetCheck, req, res); if (!b) return;
    const r = await checkResetCode(b.email, b.reset_token);
    if (!r.record) return res.status(r.status).json({ message: r.message });
    res.json({ success: true });
  } catch (e) { next(e); }
});

// Step 2: the same code again with the new password. The code is checked again here, so the
// password can never be changed without it.
router.post("/reset-password", async (req, res, next) => {
  try {
    if (!rateLimit(`resetconfirm:${ip(req)}`, 20, 15 * 60 * 1000).ok) return res.status(429).json({ message: "Too many attempts. Please wait." });
    const b = parse(schemas.reset, req, res); if (!b) return;
    const owner = await prisma.user.findUnique({ where: { email: b.email }, select: { id: true, role: true } });
    if (!strongEnough(b.new_password, owner?.role)) return res.status(400).json({ message: passwordRule(owner?.role), code: "weak_password" });

    const r = await checkResetCode(b.email, b.reset_token);
    if (!r.record) return res.status(r.status).json({ message: r.message });

    await prisma.user.update({ where: { email: b.email }, data: { password_hash: await hashPassword(b.new_password), token_version: { increment: 1 } } });
    await prisma.twoFactorCode.update({ where: { id: r.record.id }, data: { consumed: true } });
    // A new password ends every existing session (someone else may have had the old one).
    if (owner) await revokeAllSessions(owner.id, "password_reset");
    res.json({ success: true });
  } catch (e) { next(e); }
});

router.get("/oauth/:provider", (_req, res) => res.status(501).json({ message: "Social sign-in is not enabled." }));

export default router;
