import { permissionsFor } from "../lib/rbac.js";
import express from "express";
import fs from "node:fs";
import path from "node:path";
import { prisma } from "../db.js";
import { signToken, hashPassword, comparePassword, requireAuth } from "../auth.js";
import { sendEmail, passwordResetEmailHtml, otpEmailHtml } from "../lib/email.js";
import { randomCode, rateLimit, isLocked, recordFailure, clearFailures } from "../lib/security.js";
import { UPLOAD_DIR } from "./integrations.js";

const router = express.Router();
const CONSENT_VERSION = process.env.CONSENT_VERSION || "2026-11";
const ADMIN_MFA = process.env.ADMIN_MFA !== "off";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const normEmail = (e) => String(e || "").trim().toLowerCase();
const STAFF_ROLES = ["super_admin", "admin", "responder"];
// Common passwords that pass a length check but fall to the first guesses of an attacker.
const COMMON = new Set(["password", "password1", "password123", "12345678", "123456789", "1234567890", "qwerty123", "iloveyou", "11111111", "00000000", "abcd1234", "zambia123", "lusaka123", "admin123", "welcome1", "letmein123", "changeme"]);
const strongEnough = (p, role) =>
  typeof p === "string" && p.length <= 128 && p.length >= (STAFF_ROLES.includes(role) ? 12 : 8) && !COMMON.has(p.toLowerCase());
const passwordRule = (role) => (STAFF_ROLES.includes(role) ? "Staff passwords need at least 12 characters and must not be a common password" : "Password must be at least 8 characters and not a common password");
const ip = (req) => req.ip || req.socket?.remoteAddress || "unknown";

function publicUser(u) {
  if (!u) return null;
  const { password_hash, google_id, token_version, deleted_at, suspended, ...rest } = u;
  return { ...rest, permissions: permissionsFor(u) };
}

async function issueEmailCode(email, createdBy, minutes) {
  const code = randomCode();
  await prisma.twoFactorCode.updateMany({ where: { user_email: email, consumed: false, created_by: createdBy }, data: { consumed: true } });
  await prisma.twoFactorCode.create({
    data: { user_email: email, code_hash: await hashPassword(code), expires_at: new Date(Date.now() + minutes * 60 * 1000).toISOString(), created_by: createdBy },
  });
  return code;
}

router.post("/register", async (req, res, next) => {
  try {
    if (!rateLimit(`register:${ip(req)}`, 10, 60 * 60 * 1000).ok) return res.status(429).json({ message: "Too many sign-ups from this network. Try again later." });
    const email = normEmail(req.body?.email);
    const { password, full_name } = req.body || {};
    if (!EMAIL_RE.test(email)) return res.status(400).json({ message: "Enter a valid email address" });
    if (!strongEnough(password, "survivor")) return res.status(400).json({ message: passwordRule("survivor") });

    const existing = await prisma.user.findUnique({ where: { email } });
    if (existing) return res.status(409).json({ message: "Email already registered" });

    if (req.body?.accept_terms !== true) return res.status(400).json({ message: "Please accept the terms and privacy policy to continue" });
    const user = await prisma.user.create({
      data: {
        email, password_hash: await hashPassword(password), full_name: full_name ? String(full_name).slice(0, 120) : null,
        role: "survivor", created_by: email, consent_version: String(req.body?.consent_version || CONSENT_VERSION).slice(0, 20), consent_at: new Date(),
      },
    });
    const code = await issueEmailCode(email, email, 10);
    const r = await sendEmail({ to: email, subject: "BEKA — Verify your email", html: otpEmailHtml(code) });
    // Sign the new user in straight away so the app can continue onboarding.
    res.status(201).json({
      ...publicUser(user), access_token: signToken(user), otp_sent: r.ok,
      ...(r.ok ? {} : { email_error: r.error || "We couldn't send your verification code. Use Resend code to try again." }),
    });
  } catch (e) { next(e); }
});

router.post("/login", async (req, res, next) => {
  try {
    const email = normEmail(req.body?.email);
    const keyEmail = `login:${email}`;
    const keyIp = `loginip:${ip(req)}`;
    if (isLocked(keyIp, 30).locked || isLocked(keyEmail, 10).locked) {
      return res.status(429).json({ message: "Too many failed sign-in attempts. Please wait a few minutes and try again." });
    }
    const user = email ? await prisma.user.findUnique({ where: { email } }) : null;
    // Always run the password check, even for unknown emails, so timing reveals nothing.
    const passwordOk = await comparePassword(req.body?.password, user?.password_hash);
    const ok = user && !user.deleted_at && passwordOk;
    if (!ok) {
      recordFailure(keyEmail, 10 * 60 * 1000);
      recordFailure(keyIp, 10 * 60 * 1000);
      return res.status(401).json({ message: "Invalid email or password" });
    }
    if (user.suspended) return res.status(403).json({ message: "This account has been suspended. Contact an administrator." });
    clearFailures(keyEmail);
    // Administrators sign in with a second step: a code sent to their email.
    if ((user.role === "admin" || user.role === "super_admin") && ADMIN_MFA) {
      const code = await issueEmailCode(email, "admin-login", 10);
      const r = await sendEmail({ to: email, subject: "BEKA — Administrator sign-in code", html: otpEmailHtml(code) });
      if (!r.ok) return res.status(503).json({ message: r.error || "We couldn't send the sign-in code. Please try again shortly." });
      return res.json({ mfa_required: true, email });
    }
    res.json({ access_token: signToken(user), ...publicUser(user) });
  } catch (e) { next(e); }
});

// Step 2 for administrators: password + emailed code.
router.post("/login-2fa", async (req, res, next) => {
  try {
    const email = normEmail(req.body?.email);
    if (!rateLimit(`mfaip:${ip(req)}`, 20, 10 * 60 * 1000).ok) return res.status(429).json({ message: "Too many attempts. Please wait." });
    const user = email ? await prisma.user.findUnique({ where: { email } }) : null;
    const passwordOk = await comparePassword(req.body?.password, user?.password_hash);
    if (!user || user.deleted_at || user.suspended || !passwordOk) return res.status(401).json({ message: "Invalid sign-in" });
    const record = await prisma.twoFactorCode.findFirst({ where: { user_email: email, consumed: false, created_by: "admin-login" }, orderBy: { created_date: "desc" } });
    if (!record || new Date(record.expires_at) < new Date()) return res.status(400).json({ message: "Code expired. Sign in again." });
    const tried = await prisma.twoFactorCode.update({ where: { id: record.id }, data: { attempts: { increment: 1 } } });
    if (tried.attempts > 5) { await prisma.twoFactorCode.update({ where: { id: record.id }, data: { consumed: true } }); return res.status(429).json({ message: "Too many wrong codes. Sign in again." }); }
    if (!(await comparePassword(String(req.body?.code || ""), record.code_hash))) return res.status(400).json({ message: "Invalid code" });
    await prisma.twoFactorCode.update({ where: { id: record.id }, data: { consumed: true } });
    res.json({ access_token: signToken(user), ...publicUser(user) });
  } catch (e) { next(e); }
});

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
    if ("phone" in data) {
      const current = await prisma.user.findUnique({ where: { id: req.user.id }, select: { phone: true } });
      if (data.phone !== current?.phone) data.phone_verified = false; // a new number must be verified again
    }
    const user = await prisma.user.update({ where: { id: req.user.id }, data });
    res.json(publicUser(user));
  } catch (e) { next(e); }
});

router.post("/logout", (_req, res) => res.json({ success: true }));

// Sign out every device: old tokens stop working at once.
router.post("/logout-all", requireAuth, async (req, res, next) => {
  try {
    await prisma.user.update({ where: { id: req.user.id }, data: { token_version: { increment: 1 } } });
    await prisma.deviceToken.deleteMany({ where: { user_email: req.user.email } });
    res.json({ success: true });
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
      await tx.user.delete({ where: { id: user.id } });
    });
    res.json({ success: true });
  } catch (e) { next(e); }
});

router.post("/verify-otp", async (req, res, next) => {
  try {
    const email = normEmail(req.body?.email);
    const otp = String(req.body?.otp || "");
    if (!email || !otp) return res.status(400).json({ message: "email and otp required" });
    if (!rateLimit(`verifyip:${ip(req)}`, 30, 10 * 60 * 1000).ok) return res.status(429).json({ message: "Too many attempts. Please wait." });

    const record = await prisma.twoFactorCode.findFirst({ where: { user_email: email, consumed: false, created_by: email }, orderBy: { created_date: "desc" } });
    if (!record) return res.status(400).json({ message: "No code found — please resend" });
    if (new Date(record.expires_at) < new Date()) return res.status(400).json({ message: "Code expired — please resend" });
    const tried = await prisma.twoFactorCode.update({ where: { id: record.id }, data: { attempts: { increment: 1 } } });
    if (tried.attempts > 5) {
      await prisma.twoFactorCode.update({ where: { id: record.id }, data: { consumed: true } });
      return res.status(429).json({ message: "Too many wrong attempts — please resend a new code" });
    }
    if (!(await comparePassword(otp, record.code_hash))) return res.status(400).json({ message: "Invalid code" });

    await prisma.twoFactorCode.update({ where: { id: record.id }, data: { consumed: true } });
    const user = await prisma.user.update({ where: { email }, data: { email_verified: true } });
    res.json({ access_token: signToken(user), ...publicUser(user) });
  } catch (e) { next(e); }
});

router.post("/resend-otp", async (req, res, next) => {
  try {
    const email = normEmail(req.body?.email);
    if (!email) return res.status(400).json({ message: "email required" });
    if (!rateLimit(`resend:${email}`, 3, 10 * 60 * 1000).ok) return res.status(429).json({ message: "Too many requests. Please wait a few minutes and try again." });
    const user = await prisma.user.findUnique({ where: { email } });
    if (!user) return res.json({ success: true, delivered: true });
    const code = await issueEmailCode(email, email, 10);
    const r = await sendEmail({ to: email, subject: "BEKA — Verify your email", html: otpEmailHtml(code) });
    if (!r.ok) return res.status(503).json({ message: r.error || "We couldn't resend your verification code. Please try again shortly." });
    res.json({ success: true, delivered: true });
  } catch (e) { next(e); }
});

router.post("/reset-password/request", async (req, res, next) => {
  try {
    const email = normEmail(req.body?.email);
    if (!rateLimit(`reset:${email}`, 3, 15 * 60 * 1000).ok || !rateLimit(`resetip:${ip(req)}`, 10, 15 * 60 * 1000).ok) {
      return res.status(429).json({ message: "Too many requests. Please wait a few minutes and try again." });
    }
    const user = email ? await prisma.user.findUnique({ where: { email } }) : null;
    if (user) {
      const code = await issueEmailCode(email, "password-reset", 15);
      const result = await sendEmail({ to: email, subject: "BEKA — Password Reset Code", html: passwordResetEmailHtml(code) });
      if (!result.ok) return res.status(503).json({ message: result.error || "We couldn't send your reset code. Please try again shortly." });
    }
    res.json({ success: true });
  } catch (e) { next(e); }
});

router.post("/reset-password", async (req, res, next) => {
  try {
    const email = normEmail(req.body?.email);
    const { reset_token, new_password } = req.body || {};
    if (!email || !reset_token || !new_password) return res.status(400).json({ message: "email, reset_token and new_password required" });
    const owner = await prisma.user.findUnique({ where: { email }, select: { role: true } });
    if (!strongEnough(new_password, owner?.role)) return res.status(400).json({ message: passwordRule(owner?.role) });

    const record = await prisma.twoFactorCode.findFirst({ where: { user_email: email, consumed: false, created_by: "password-reset" }, orderBy: { created_date: "desc" } });
    if (!record || new Date(record.expires_at) < new Date()) return res.status(400).json({ message: "Invalid or expired token" });
    const tried = await prisma.twoFactorCode.update({ where: { id: record.id }, data: { attempts: { increment: 1 } } });
    if (tried.attempts > 5) {
      await prisma.twoFactorCode.update({ where: { id: record.id }, data: { consumed: true } });
      return res.status(429).json({ message: "Too many wrong attempts. Please request a new code." });
    }
    if (!(await comparePassword(String(reset_token), record.code_hash))) return res.status(400).json({ message: "Invalid token" });

    await prisma.user.update({ where: { email }, data: { password_hash: await hashPassword(new_password), token_version: { increment: 1 } } });
    await prisma.twoFactorCode.update({ where: { id: record.id }, data: { consumed: true } });
    res.json({ success: true });
  } catch (e) { next(e); }
});

router.get("/oauth/:provider", (_req, res) => res.status(501).json({ message: "Social sign-in is not enabled." }));

export default router;
