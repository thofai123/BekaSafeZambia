// Staff accounts identified by phone number.
//
// Registration (nobody can use the account until a super admin approves it):
//   POST /auth/staff/register        name, phone, password, role wanted, station  → SMS code
//   POST /auth/staff/verify-phone    phone + SMS code → waiting for approval; the BEKA
//                                    staff-approvals inbox and the super admins are told
//   POST /auth/staff/resend-code     another registration code
// Approval and rejection are super admin functions (routes/functions.js: adminReviewStaffRequest).
//
// Sign-in: phone + password, then a code sent by SMS to that phone.
//   POST /auth/staff/login           phone + password → SMS code
//   POST /auth/staff/login-code      phone + password + code → signed in (same sessions as /auth)
//   POST /auth/staff/reset-password/request   phone → SMS code
//   POST /auth/staff/reset-password           phone + code + new password
//
// Staff created before phone sign-in existed add a phone to their account:
//   POST /auth/staff/link-phone/request   (signed in) phone → SMS code
//   POST /auth/staff/link-phone/verify    (signed in) phone + code
//
// Phone-registered staff have no email address: their account carries a placeholder address on
// a reserved domain (lib/email.js) so everything keyed by email keeps working. Nothing is sent to it.
import express from "express";
import crypto from "node:crypto";
import { z } from "zod";
import { prisma } from "../db.js";
import { requireAuth } from "../auth.js";
import { hashPassword, verifyPassword, comparePassword } from "../lib/passwords.js";
import { rateLimit, isLocked, recordFailure, clearFailures } from "../lib/security.js";
import { revokeAllSessions } from "../lib/sessions.js";
import { toZambianMobile, maskPhone } from "../lib/sms.js";
import { PLACEHOLDER_EMAIL_DOMAIN } from "../lib/email.js";
import { STAFF_ROLES } from "../lib/rbac.js";
import { audit } from "../lib/audit.js";
import { startSession, strongEnough, passwordRule, issueEmailCode, checkResetCode, staffNotApproved } from "./auth.js";
import { smsCode, tellApprovalsInbox, notifySuperAdmins } from "../lib/staffNotices.js";
import { recordFailedSignIn } from "../lib/activity.js";

const router = express.Router();
const ip = (req) => req.ip || req.socket?.remoteAddress || "unknown";
const MINUTE = 60 * 1000;

const Phone = z.string().trim().max(30)
  .refine((v) => !!toZambianMobile(v), "Enter a Zambian mobile number, for example 097 123 4567")
  .transform((v) => toZambianMobile(v));
const Code = z.string().trim().regex(/^\d{6}$/, "Enter the 6-digit code");
const Device = z.string().trim().max(80).optional();
const schemas = {
  register: z.object({
    full_name: z.string().trim().min(2, "Enter your full name").max(120),
    phone: Phone,
    password: z.string().max(1024),
    requested_role: z.enum(["responder", "admin"]).default("responder"),
    station: z.string().trim().max(120).optional().nullable(),
  }),
  phone: z.object({ phone: Phone }),
  phoneCode: z.object({ phone: Phone, code: Code }),
  login: z.object({ phone: Phone, password: z.string().min(1).max(1024) }),
  loginCode: z.object({ phone: Phone, password: z.string().min(1).max(1024), code: Code, device_label: Device }),
  reset: z.object({ phone: Phone, code: Code, new_password: z.string().max(1024) }),
};
function parse(schema, req, res) {
  const r = schema.safeParse(req.body ?? {});
  if (r.success) return r.data;
  res.status(400).json({ message: r.error.issues[0]?.message || "Invalid request", code: "invalid_request" });
  return null;
}
const tooMany = (res, message) => res.status(429).json({ message, code: "rate_limited" });
const smsFailed = (res) => res.status(503).json({ message: "We couldn't send the SMS. Check the number and try again in a minute.", code: "sms_failed" });
// At most 3 codes to one number every 10 minutes: SMS costs money and floods annoy people.
const smsAllowed = (phone) => rateLimit(`staffsms:${phone}`, 3, 10 * MINUTE).ok;

// Checks a one-time code and uses it up. Every attempt is counted before comparing, so
// parallel guesses can't get around the limit of 5.
async function useCode(email, purpose, code) {
  const record = await prisma.twoFactorCode.findFirst({ where: { user_email: email, consumed: false, created_by: purpose }, orderBy: { created_date: "desc" } });
  if (!record || new Date(record.expires_at) < new Date()) return { status: 400, message: "The code has expired. Ask for a new one.", code: "code_expired" };
  const tried = await prisma.twoFactorCode.update({ where: { id: record.id }, data: { attempts: { increment: 1 } } });
  if (tried.attempts > 5) {
    await prisma.twoFactorCode.update({ where: { id: record.id }, data: { consumed: true } });
    return { status: 429, message: "Too many wrong codes. Ask for a new one.", code: "too_many_attempts" };
  }
  if (!(await comparePassword(code, record.code_hash))) return { status: 400, message: "That code isn't right. Check the SMS and try again.", code: "invalid_code" };
  await prisma.twoFactorCode.update({ where: { id: record.id }, data: { consumed: true } });
  return null;
}

// ---------------------------------------------------------------------------
// Registration
// ---------------------------------------------------------------------------
router.post("/register", async (req, res, next) => {
  try {
    if (!rateLimit(`staffreg:${ip(req)}`, 5, 60 * MINUTE).ok) return tooMany(res, "Too many registrations from this network. Try again later.");
    const b = parse(schemas.register, req, res); if (!b) return;
    if (!strongEnough(b.password, "responder")) return res.status(400).json({ message: passwordRule("responder"), code: "weak_password" });

    const taken = "This number is already registered as staff. Sign in instead, or contact the BEKA super admin.";
    const existing = await prisma.user.findUnique({ where: { login_phone: b.phone } });
    // A registration whose phone was never verified is replaced: whoever enters the SMS code owns it.
    if (existing && existing.staff_status !== "phone_unverified") return res.status(409).json({ message: taken, code: "phone_taken" });
    if (!smsAllowed(b.phone)) return tooMany(res, "Too many codes were sent to this number. Wait 10 minutes and try again.");

    const details = {
      full_name: b.full_name, password_hash: await hashPassword(b.password), requested_role: b.requested_role,
      requested_station: b.station || null, phone: b.phone, phone_verified: false,
    };
    let user;
    try {
      user = existing
        ? await prisma.user.update({ where: { id: existing.id }, data: details })
        : await prisma.user.create({
          data: {
            ...details, email: `staff-${crypto.randomBytes(8).toString("hex")}@${PLACEHOLDER_EMAIL_DOMAIN}`,
            role: "user", login_phone: b.phone, staff_status: "phone_unverified", created_by: "staff-registration",
          },
        });
    } catch (e) {
      if (e.code === "P2002") return res.status(409).json({ message: taken, code: "phone_taken" });
      throw e;
    }
    const code = await issueEmailCode(user.email, "staff-phone", 10);
    if (!(await smsCode(b.phone, code, "register")).ok) return smsFailed(res);
    res.status(201).json({ status: "phone_unverified", phone_hint: maskPhone(b.phone) });
  } catch (e) { next(e); }
});

router.post("/verify-phone", async (req, res, next) => {
  try {
    if (!rateLimit(`staffverify:${ip(req)}`, 30, 10 * MINUTE).ok) return tooMany(res, "Too many attempts. Please wait.");
    const b = parse(schemas.phoneCode, req, res); if (!b) return;
    const user = await prisma.user.findUnique({ where: { login_phone: b.phone } });
    if (!user || user.staff_status !== "phone_unverified") return res.status(400).json({ message: "No registration on this number is waiting for a code.", code: "nothing_to_verify" });
    const wrong = await useCode(user.email, "staff-phone", b.code);
    if (wrong) return res.status(wrong.status).json({ message: wrong.message, code: wrong.code });

    const moved = await prisma.user.updateMany({ where: { id: user.id, staff_status: "phone_unverified" }, data: { phone_verified: true, staff_status: "pending_approval" } });
    if (moved.count) {
      await audit(req, "staff_registered", "User", user.id, { new_value: { requested_role: user.requested_role, station: user.requested_station } });
      await tellApprovalsInbox("requested", user);
      await notifySuperAdmins("Staff registration waiting for approval", `${user.full_name} wants to join as ${user.requested_role === "admin" ? "an administrator" : "a responder"}${user.requested_station ? ` (${user.requested_station})` : ""}.`);
    }
    res.json({ status: "pending_approval" });
  } catch (e) { next(e); }
});

router.post("/resend-code", async (req, res, next) => {
  try {
    if (!rateLimit(`staffresend:${ip(req)}`, 10, 10 * MINUTE).ok) return tooMany(res, "Too many requests. Please wait.");
    const b = parse(schemas.phone, req, res); if (!b) return;
    const user = await prisma.user.findUnique({ where: { login_phone: b.phone } });
    // Same answer whether or not the number is registered, so this can't be used to look people up.
    if (user?.staff_status === "phone_unverified") {
      if (!smsAllowed(b.phone)) return tooMany(res, "Too many codes were sent to this number. Wait 10 minutes and try again.");
      const code = await issueEmailCode(user.email, "staff-phone", 10);
      if (!(await smsCode(b.phone, code, "register")).ok) return smsFailed(res);
    }
    res.json({ success: true, phone_hint: maskPhone(b.phone) });
  } catch (e) { next(e); }
});

// ---------------------------------------------------------------------------
// Sign-in
// ---------------------------------------------------------------------------
// Everything that must be true before an account may get a sign-in code or a session.
function signInBlocked(user) {
  if (user.suspended) return { status: 403, body: { message: "This account has been suspended. Contact an administrator.", code: "account_suspended" } };
  const notApproved = staffNotApproved(user);
  if (notApproved) return { status: 403, body: notApproved };
  if (!STAFF_ROLES.includes(user.role)) return { status: 403, body: { message: "This number isn't linked to a staff account.", code: "not_staff" } };
  return null;
}

router.post("/login", async (req, res, next) => {
  try {
    const b = parse(schemas.login, req, res); if (!b) return;
    const keyPhone = `stafflogin:${b.phone}`;
    const keyIp = `loginip:${ip(req)}`;
    if (isLocked(keyIp, 30).locked || isLocked(keyPhone, 10).locked) return tooMany(res, "Too many failed sign-in attempts. Please wait a few minutes and try again.");
    const user = await prisma.user.findUnique({ where: { login_phone: b.phone } });
    // Always run the password check, even for unknown numbers, so timing reveals nothing.
    const check = await verifyPassword(b.password, user?.password_hash);
    if (!user || user.deleted_at || !check.ok) {
      recordFailure(keyPhone, 10 * MINUTE);
      recordFailure(keyIp, 10 * MINUTE);
      if (user && !user.deleted_at) await recordFailedSignIn(req, user, "wrong_password", "phone + SMS code");
      return res.status(401).json({ message: "Wrong phone number or password", code: "invalid_credentials" });
    }
    const blocked = signInBlocked(user);
    if (blocked) {
      if (user.suspended) await recordFailedSignIn(req, user, "account_suspended", "phone + SMS code");
      return res.status(blocked.status).json(blocked.body);
    }
    clearFailures(keyPhone);
    if (check.needsRehash) await prisma.user.update({ where: { id: user.id }, data: { password_hash: await hashPassword(b.password) } }).catch(() => {});
    if (!smsAllowed(b.phone)) return tooMany(res, "Too many codes were sent to this number. Wait 10 minutes and try again.");
    const code = await issueEmailCode(user.email, "staff-login", 10);
    if (!(await smsCode(b.phone, code, "login")).ok) return smsFailed(res);
    res.json({ mfa_required: true, phone_hint: maskPhone(b.phone) });
  } catch (e) { next(e); }
});

router.post("/login-code", async (req, res, next) => {
  try {
    if (!rateLimit(`mfaip:${ip(req)}`, 20, 10 * MINUTE).ok) return tooMany(res, "Too many attempts. Please wait.");
    const b = parse(schemas.loginCode, req, res); if (!b) return;
    const user = await prisma.user.findUnique({ where: { login_phone: b.phone } });
    const passwordOk = await comparePassword(b.password, user?.password_hash);
    if (!user || user.deleted_at || !passwordOk) {
      if (user && !user.deleted_at) await recordFailedSignIn(req, user, "wrong_password", "phone + SMS code");
      return res.status(401).json({ message: "Invalid sign-in", code: "invalid_credentials" });
    }
    const blocked = signInBlocked(user);
    if (blocked) return res.status(blocked.status).json(blocked.body);
    const wrong = await useCode(user.email, "staff-login", b.code);
    if (wrong) {
      if (wrong.code === "invalid_code" || wrong.code === "too_many_attempts") await recordFailedSignIn(req, user, "wrong_code", "phone + SMS code");
      return res.status(wrong.status).json({ message: wrong.message, code: wrong.code });
    }
    return startSession(req, res, 200, user, {}, b.device_label, "phone + SMS code");
  } catch (e) { next(e); }
});

router.post("/reset-password/request", async (req, res, next) => {
  try {
    const b = parse(schemas.phone, req, res); if (!b) return;
    if (!rateLimit(`staffreset:${b.phone}`, 3, 15 * MINUTE).ok || !rateLimit(`resetip:${ip(req)}`, 10, 15 * MINUTE).ok) return tooMany(res, "Too many requests. Please wait a few minutes and try again.");
    const user = await prisma.user.findUnique({ where: { login_phone: b.phone } });
    // Same answer whether or not the number is registered.
    if (user && !user.deleted_at && !user.suspended && user.staff_status !== "rejected") {
      const code = await issueEmailCode(user.email, "password-reset", 15);
      if (!(await smsCode(b.phone, code, "reset")).ok) return smsFailed(res);
    }
    res.json({ success: true, phone_hint: maskPhone(b.phone) });
  } catch (e) { next(e); }
});

router.post("/reset-password", async (req, res, next) => {
  try {
    if (!rateLimit(`resetconfirm:${ip(req)}`, 20, 15 * MINUTE).ok) return tooMany(res, "Too many attempts. Please wait.");
    const b = parse(schemas.reset, req, res); if (!b) return;
    if (!strongEnough(b.new_password, "responder")) return res.status(400).json({ message: passwordRule("responder"), code: "weak_password" });
    const user = await prisma.user.findUnique({ where: { login_phone: b.phone } });
    if (!user || user.deleted_at) return res.status(400).json({ message: "Invalid or expired code" });
    const r = await checkResetCode(user.email, b.code);
    if (!r.record) return res.status(r.status).json({ message: r.message });
    await prisma.user.update({ where: { id: user.id }, data: { password_hash: await hashPassword(b.new_password), token_version: { increment: 1 } } });
    await prisma.twoFactorCode.update({ where: { id: r.record.id }, data: { consumed: true } });
    await revokeAllSessions(user.id, "password_reset"); // someone else may have had the old password
    res.json({ success: true });
  } catch (e) { next(e); }
});

// ---------------------------------------------------------------------------
// Existing staff add a phone number to their account
// ---------------------------------------------------------------------------
const staffOnly = (req, res, next) => (STAFF_ROLES.includes(req.user?.role) ? next() : res.status(403).json({ message: "Only staff accounts sign in with a phone number." }));

router.post("/link-phone/request", requireAuth, staffOnly, async (req, res, next) => {
  try {
    const b = parse(schemas.phone, req, res); if (!b) return;
    const owner = await prisma.user.findUnique({ where: { login_phone: b.phone }, select: { id: true } });
    if (owner && owner.id !== req.user.id) return res.status(409).json({ message: "That number is already used by another staff account.", code: "phone_taken" });
    if (!rateLimit(`stafflink:${req.user.id}`, 5, 60 * MINUTE).ok || !smsAllowed(b.phone)) return tooMany(res, "Too many codes requested. Wait 10 minutes and try again.");
    const code = await issueEmailCode(req.user.email, `link-phone:${b.phone}`, 10);
    if (!(await smsCode(b.phone, code, "link")).ok) return smsFailed(res);
    res.json({ success: true, phone_hint: maskPhone(b.phone) });
  } catch (e) { next(e); }
});

router.post("/link-phone/verify", requireAuth, staffOnly, async (req, res, next) => {
  try {
    if (!rateLimit(`stafflinkverify:${req.user.id}`, 20, 10 * MINUTE).ok) return tooMany(res, "Too many attempts. Please wait.");
    const b = parse(schemas.phoneCode, req, res); if (!b) return;
    const wrong = await useCode(req.user.email, `link-phone:${b.phone}`, b.code);
    if (wrong) return res.status(wrong.status).json({ message: wrong.message, code: wrong.code });
    try {
      const before = await prisma.user.findUnique({ where: { id: req.user.id }, select: { login_phone: true, staff_status: true } });
      await prisma.user.update({
        where: { id: req.user.id },
        data: { login_phone: b.phone, phone: b.phone, phone_verified: true, staff_status: before?.staff_status || "active" },
      });
      await audit(req, "link_staff_phone", "User", req.user.id, { previous_value: { login_phone: before?.login_phone || null }, new_value: { login_phone: b.phone } });
    } catch (e) {
      if (e.code === "P2002") return res.status(409).json({ message: "That number is already used by another staff account.", code: "phone_taken" });
      throw e;
    }
    res.json({ success: true, login_phone: b.phone });
  } catch (e) { next(e); }
});

export default router;
