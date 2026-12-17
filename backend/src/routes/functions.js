import express from "express";
import { prisma, asSystem } from "../db.js";
import { requireAuth, requireRole } from "../auth.js";
import { sendSms, SMS_TYPE, stripPlus, normalizeZambianPhone, buildMapsLink } from "../lib/sms.js";
import { randomCode, rateLimit } from "../lib/security.js";
import { alertStaff } from "../lib/dispatch.js";
import { pushToEmails } from "../lib/push.js";
import { survivorChat, caseAssist, autoTriage, looksLikeEmergency } from "../lib/aiFeatures.js";
import { aiConfigured } from "../lib/ai.js";
import { runEscalationOnce } from "../lib/escalation.js";
import { audit } from "../lib/audit.js";
import { isAdmin, isStaff } from "../policies.js";
import { isSuper, canManageRole, canManageUser, caseInScope, caseDeptWhere, routeDepartment } from "../lib/rbac.js";
import crypto from "node:crypto";
import { hashPassword } from "../auth.js";
import { revokeAllSessions } from "../lib/sessions.js";
import { sendEmail, codeEmail, isPlaceholderEmail } from "../lib/email.js";
import { tellApprovalsInbox, smsDecision } from "../lib/staffNotices.js";
import { ownedUploadUrl } from "./integrations.js";

const clip = (v, n) => (v === null || v === undefined || v === "" ? null : String(v).slice(0, n));
// Phone codes are stored as a hash, never as the code itself.
const otpHash = (otp) => crypto.createHash("sha256").update(`beka-otp:${otp}`).digest("hex");

const router = express.Router();

const CASE_STATUSES = ["received", "dispatched", "acknowledged", "in_progress", "resolved", "escalated", "failed", "reported", "assigned", "closed"];
const num = (v) => (v === null || v === undefined || v === "" ? null : Number.isFinite(Number(v)) ? Number(v) : null);
const validLat = (v) => v !== null && v >= -90 && v <= 90;
const validLng = (v) => v !== null && v >= -180 && v <= 180;
const coords = (a, b) => { const lat = num(a), lng = num(b); return validLat(lat) && validLng(lng) ? { lat, lng } : { lat: null, lng: null }; };

const fail = (status, message) => Object.assign(new Error(message), { status });
const send = (res, next, e) => (e?.status ? res.status(e.status).json({ error: e.message }) : next(e));

// Case reference GBV-YYYY-NNNN from one atomic counter per year. The counter row is locked until
// the surrounding transaction ends, so two cases can never get the same number, and a case that
// fails to save does not use up a number.
async function nextCaseRef(db) {
  const year = new Date().getFullYear();
  const rows = await db.$queryRaw`INSERT INTO "CaseCounter" ("year", "n") VALUES (${year}, 1) ON CONFLICT ("year") DO UPDATE SET "n" = "CaseCounter"."n" + 1 RETURNING "n"`;
  return `GBV-${year}-${String(rows[0].n).padStart(4, "0")}`;
}
async function createCaseWithRef(data, db = prisma) {
  return db.case.create({ data: { ...data, case_id: await nextCaseRef(db) } });
}

// POST /functions/registerDevice  { token, platform }
router.post("/registerDevice", requireAuth, async (req, res, next) => {
  try {
    const token = String(req.body?.token || "");
    if (token.length > 200 || !/^(Expo|Exponent)PushToken\[.+\]$/.test(token)) return res.status(400).json({ error: "Invalid push token" });
    await prisma.deviceToken.upsert({
      where: { token },
      update: { user_email: req.user.email, platform: clip(req.body?.platform, 20) },
      create: { token, user_email: req.user.email, platform: clip(req.body?.platform, 20), created_by: req.user.email },
    });
    res.json({ success: true });
  } catch (e) { next(e); }
});

router.post("/unregisterDevice", requireAuth, async (req, res, next) => {
  try {
    await prisma.deviceToken.deleteMany({ where: { token: String(req.body?.token || ""), user_email: req.user.email } });
    res.json({ success: true });
  } catch (e) { next(e); }
});

// POST /functions/triggerEmergency
router.post("/triggerEmergency", requireAuth, async (req, res, next) => {
  try {
    const rl = rateLimit(`panic:${req.user.email}`, 6, 10 * 60 * 1000);
    if (!rl.ok) return res.status(429).json({ error: "Too many alerts in a short time." });

    const { is_silent, client_idempotency_key } = req.body || {};
    const { lat, lng } = coords(req.body?.location_lat, req.body?.location_lng);
    // Scope replay keys to the signed-in account before looking up a saved alert.
    const key = client_idempotency_key ? `${req.user.id}:${String(client_idempotency_key).slice(0, 80)}` : null;

    if (key) {
      const existing = await prisma.panicAlert.findUnique({ where: { client_idempotency_key: key } });
      if (existing) return res.json({ success: true, case_id: existing.linked_case_id, alert_id: existing.id, idempotent: true });
    }

    const mapsLink = buildMapsLink(lat, lng);
    const me = await prisma.user.findUnique({ where: { id: req.user.id } });
    const displayName = me?.full_name || me?.first_name || me?.email;

    // The alert, its case and the link between them are saved together or not at all.
    let panicAlert, newCase;
    try {
      ({ panicAlert, newCase } = await prisma.$transaction(async (tx) => {
        const alert = await tx.panicAlert.create({
          data: { location_lat: lat, location_lng: lng, status: "triggered", is_silent: !!is_silent, client_idempotency_key: key, created_by: req.user.email },
        });
        const c = await createCaseWithRef({
          incident_type: "other", department_id: await routeDepartment(tx, "other"),
          description: `Emergency panic alert triggered by ${displayName}`,
          status: "received", // becomes "dispatched"/"acknowledged" only when a human acts
          risk_level: "critical", report_source: "panic_alert",
          reporter_email: req.user.email, reporter_user_id: req.user.id,
          location_lat: lat, location_lng: lng, location_description: mapsLink || null,
          channel: "app", created_by: req.user.email,
        }, tx);
        await tx.panicAlert.update({ where: { id: alert.id }, data: { linked_case_id: c.id } });
        return { panicAlert: alert, newCase: c };
      }));
    } catch (e) {
      // Two identical requests at the same moment: the second one finds the first one's alert.
      if (e.code === "P2002" && key) {
        const existing = await prisma.panicAlert.findUnique({ where: { client_idempotency_key: key } });
        if (existing) return res.json({ success: true, case_id: existing.linked_case_id, alert_id: existing.id, idempotent: true });
      }
      throw e;
    }

    // Messages go out only after the data is safely saved.
    const [units, contacts] = await Promise.all([
      prisma.responseUnit.findMany({
        where: { is_active: true, on_call_status: "available" }, select: { contact_phone: true },
      }),
      prisma.emergencyContact.findMany({ where: { created_by: req.user.email } }),
    ]);
    const unitNumbers = new Set(units.map((u) => stripPlus(u.contact_phone)).filter(Boolean));
    const locationText = mapsLink || "Location unavailable";
    const unitMessage = `BEKA ALERT [CRITICAL]\nCase: ${newCase.case_id}\n${locationText}\nOpen app to respond immediately.`;
    const [staffResult, unitResults, smsResults] = await Promise.all([
      alertStaff({
        title: "PANIC ALERT",
        body: `${newCase.case_id}${mapsLink ? " — " + mapsLink : " — no GPS fix"}`,
        type: "panic_alert", relatedCaseId: newCase.id, departmentId: newCase.department_id, urgent: true,
      }),
      Promise.all([...unitNumbers].map((phone) => sendSms(phone, unitMessage))),
      Promise.all(contacts.map((contact) => sendSms(contact.phone,
        `EMERGENCY ALERT: A BEKA user needs urgent help. Location: ${contact.notify_location ? locationText : "Location unavailable"}. This alert was sent via the BEKA Emergency App.`,
      ))),
    ]);
    // These counts reflect successful provider requests. Handset delivery and a
    // responder acknowledging the case are separate events.
    const staffNotified = staffResult.push + unitResults.filter((r) => r.ok).length;
    const contactsNotified = smsResults.filter((r) => r.ok).length;
    console.info("[panic] case created", {
      initialFix: Boolean(mapsLink), contactSmsAccepted: contactsNotified, contactsAttempted: contacts.length,
      unitSmsAccepted: unitResults.filter((r) => r.ok).length, unitsAttempted: unitResults.length,
    });
    res.json({
      success: true, case_id: newCase.id, case_ref: newCase.case_id, alert_id: panicAlert.id,
      contacts_total: contacts.length, contacts_notified: contactsNotified, staff_notified: staffNotified,
      delivery: { channels_failed: staffNotified + contactsNotified === 0 },
    });
  } catch (e) { next(e); }
});

// POST /functions/submitReport
router.post("/submitReport", requireAuth, async (req, res, next) => {
  try {
    if (!rateLimit(`report:${req.user.email}`, 10, 60 * 60 * 1000).ok) return res.status(429).json({ error: "Too many reports. Please wait." });
    const b = req.body || {};
    if (!b.incident_type || !b.description) return res.status(400).json({ error: "incident_type and description are required" });
    const { lat, lng } = coords(b.location_lat, b.location_lng);
    const anon = !!b.is_anonymous;

    const key = typeof b.client_idempotency_key === "string" && b.client_idempotency_key
      ? `${req.user.id}:${b.client_idempotency_key.slice(0, 80)}` : null;
    const findExisting = () => prisma.case.findUnique({ where: { client_idempotency_key: key } });
    const confirm = (c) => res.json({ success: true, case_id: c.id, case_ref: c.case_id, idempotent: true });
    if (key) {
      const existing = await findExisting();
      if (existing) return confirm(existing);
    }
    let newCase;
    try {
      newCase = await prisma.$transaction(async (tx) => createCaseWithRef({
        client_idempotency_key: key,
        department_id: await routeDepartment(tx, b.incident_type), incident_type: b.incident_type, description: String(b.description).slice(0, 8000),
        status: "received", risk_level: ["low", "medium", "high", "critical"].includes(b.risk_level) ? b.risk_level : "medium",
        is_anonymous: anon,
        // The reporter is always the signed-in user; the body cannot name someone else.
        reporter_email: anon ? null : req.user.email, reporter_user_id: anon ? null : req.user.id,
        survivor_name: clip(b.survivor_name, 120), survivor_contact: clip(b.survivor_contact, 120),
        location_lat: lat, location_lng: lng, location_captured_at: b.location_captured_at || null,
        location_description: clip(b.location_description, 500),
        // Only files this person uploaded themselves can be attached.
        attachments: Array.isArray(b.attachments) ? b.attachments.slice(0, 20).map((x) => ownedUploadUrl(x, req.user.email)).filter(Boolean) : [],
        report_source: "report", channel: "app", created_by: req.user.email,
      }, tx));
    } catch (error) {
      if (key && error.code === "P2002") {
        const existing = await findExisting();
        if (existing) return confirm(existing);
      }
      throw error;
    }
    await alertStaff({ departmentId: newCase.department_id, title: "New incident report", body: `A new ${b.incident_type} report (${newCase.case_id}) was submitted.`, type: "case_update", relatedCaseId: newCase.id, urgent: newCase.risk_level === "high" || newCase.risk_level === "critical" });
    res.json({ success: true, case_id: newCase.id, case_ref: newCase.case_id });
    // Background AI triage: can only raise the risk level, then re-alerts staff if it became high/critical.
    autoTriage(newCase.id).then((t) => {
      if (t?.raised && ["high", "critical"].includes(t.risk)) {
        alertStaff({ title: `⚠️ Risk raised to ${t.risk.toUpperCase()}`, body: `${t.caseRef} needs urgent review.`, type: "case_update", relatedCaseId: newCase.id, urgent: true, sms: t.risk === "critical" });
      }
    }).catch((e) => console.error("[triage]", e.message));
  } catch (e) { next(e); }
});

// Phone verification (SMS code). The code is stored hashed-equivalent by being random + short-lived.
router.post("/sendOTP", requireAuth, async (req, res) => {
  try {
    const phone = normalizeZambianPhone(req.body?.phoneNumber);
    if (!rateLimit(`sendotp:${req.user.email}`, 3, 10 * 60 * 1000).ok || !rateLimit(`sendotp-phone:${phone}`, 3, 10 * 60 * 1000).ok) {
      return res.status(429).json({ error: "Too many code requests. Please wait a few minutes and try again." });
    }
    const otp = randomCode();
    await prisma.otpVerification.deleteMany({ where: { phone, verified: false } });
    await prisma.otpVerification.create({ data: { phone, otp: otpHash(otp), expires_at: new Date(Date.now() + 10 * 60 * 1000).toISOString(), verified: false, created_by: req.user.email } });
    const result = await sendSms(phone, `Your BEKA verification code is ${otp}. It expires in 10 minutes.`, SMS_TYPE.otp);
    console.log(`[otp] sms to ***${phone.slice(-4)} ok=${result.ok} status=${result.status} skipped=${!!result.skipped}`);
    if (!result.ok) {
      return res.status(502).json({ error: "We couldn't send the code to that number. Please try again shortly." });
    }
    res.json({ success: true, accepted: result.ok, delivered: result.delivered === true, skipped: !!result.skipped });
  } catch (e) { res.status(400).json({ error: e.message }); }
});

router.post("/verifyOTP", requireAuth, async (req, res) => {
  try {
    const phone = normalizeZambianPhone(req.body?.phoneNumber);
    const otp = String(req.body?.otp || "");
    if (!rateLimit(`verifyotp:${req.user.email}:${phone}`, 5, 10 * 60 * 1000).ok) return res.status(429).json({ error: "Too many attempts. Please wait a few minutes and try again." });
    const record = await prisma.otpVerification.findFirst({ where: { phone, otp: otpHash(otp), verified: false, created_by: req.user.email }, orderBy: { created_date: "desc" } });
    if (!record) return res.status(400).json({ error: "Invalid code" });
    if (new Date(record.expires_at) < new Date()) return res.status(400).json({ error: "Code expired" });
    await prisma.otpVerification.update({ where: { id: record.id }, data: { verified: true } });
    await prisma.user.update({ where: { id: req.user.id }, data: { phone, phone_verified: true } });
    res.json({ success: true, verified: true });
  } catch (e) { res.status(400).json({ error: e.message }); }
});

// Access codes are retired: staff now register with their phone number at /console/register and
// a super admin approves them (routes/staffAuth.js). Codes already handed out no longer work.
const ACCESS_CODES_RETIRED = "Access codes are no longer used. Staff register at /console/register with their phone number, and the BEKA super admin approves the account.";
router.post("/redeemAccessCode", requireAuth, async (req, res) => res.status(410).json({ error: ACCESS_CODES_RETIRED }));

router.post("/acknowledgeAlert", requireAuth, requireRole("super_admin", "admin", "responder"), async (req, res, next) => {
  try {
    const out = await prisma.$transaction(async (tx) => {
      const alert = await tx.panicAlert.findUnique({ where: { id: String(req.body?.alert_id || "") } });
      if (!alert) throw fail(404, "Alert not found");
      const linked = alert.linked_case_id ? await tx.case.findUnique({ where: { id: alert.linked_case_id } }) : null;
      if (linked && !caseInScope(req.user, linked)) throw fail(403, "This alert belongs to another department");
      if (alert.status === "acknowledged" && alert.responder_email === req.user.email) return alert; // already yours
      // First responder to take it wins. The status check makes two simultaneous taps safe.
      const taken = await tx.panicAlert.updateMany({
        where: { id: alert.id, status: { not: "acknowledged" } },
        data: { status: "acknowledged", responder_email: req.user.email, responder_name: req.user.full_name || req.user.email },
      });
      if (taken.count === 0) throw fail(409, "Another responder has already taken this alert");
      if (linked) {
        await tx.case.update({
          where: { id: linked.id },
          data: { status: "acknowledged", acknowledged_at: new Date().toISOString(), acknowledged_by: req.user.email, assigned_responder: req.user.email, assigned_responder_name: req.user.full_name || req.user.email },
        });
      }
      await audit(req, "acknowledge_alert", "PanicAlert", alert.id, { related_case_id: alert.linked_case_id }, tx);
      return tx.panicAlert.findUnique({ where: { id: alert.id } });
    });
    res.json({ success: true, alert: out });
  } catch (e) { send(res, next, e); }
});

router.post("/updateCaseStatus", requireAuth, requireRole("super_admin", "admin", "responder"), async (req, res, next) => {
  try {
    const { case_id, status, note } = req.body || {};
    if (!CASE_STATUSES.includes(status)) return res.status(400).json({ error: "Invalid status" });
    const updated = await prisma.$transaction(async (tx) => {
      const before = await tx.case.findUnique({ where: { id: String(case_id || "") } });
      if (!before) throw fail(404, "Case not found");
      if (!caseInScope(req.user, before)) throw fail(403, "This case belongs to another department");
      if (!isAdmin(req.user) && before.assigned_responder && before.assigned_responder !== req.user.email) throw fail(403, "Case is assigned to someone else");
      // Only change it if it is still in the status we read, so two people cannot overwrite each other unseen.
      const r = await tx.case.updateMany({ where: { id: before.id, status: before.status }, data: { status, ...(status === "resolved" ? { resolved_at: new Date().toISOString() } : {}) } });
      if (r.count === 0) throw fail(409, "Someone else just changed this case. Refresh and try again.");
      await tx.caseUpdate.create({
        data: { case_id: before.id, update_type: "status_change", note: note || null, old_value: before.status, new_value: status, updated_by_name: req.user.full_name || req.user.email, created_by: req.user.email },
      });
      await audit(req, "status_change", "Case", before.id, { related_case_id: before.id, previous_value: { status: before.status }, new_value: { status } }, tx);
      return tx.case.findUnique({ where: { id: before.id } });
    });
    res.json({ success: true, case: updated });
  } catch (e) { send(res, next, e); }
});

// Live location during a panic. Accepts both naming styles (older clients sent lat/lng).
router.post("/updateLiveLocation", requireAuth, async (req, res, next) => {
  try {
    const b = req.body || {};
    const { lat, lng } = coords(b.location_lat ?? b.lat, b.location_lng ?? b.lng);
    if (lat === null) return res.status(400).json({ error: "Valid coordinates required" });
    await prisma.user.update({ where: { id: req.user.id }, data: { location_lat: lat, location_lng: lng, location_updated_at: new Date() } });
    // Keep the open case in step so responders see the moving position.
    if (b.case_id) {
      await prisma.case.updateMany({
        where: { id: String(b.case_id), OR: [{ created_by: req.user.email }, { reporter_email: req.user.email }], status: { notIn: ["resolved", "failed"] } },
        data: { location_lat: lat, location_lng: lng, location_captured_at: new Date().toISOString(), location_description: buildMapsLink(lat, lng) },
      });
    }
    res.json({ success: true });
  } catch (e) { next(e); }
});

// Staff may look up a survivor's position only for an active case, and every lookup is logged.
router.post("/getLivePosition", requireAuth, requireRole("super_admin", "admin", "responder"), async (req, res, next) => {
  try {
    const email = String(req.body?.email || "").toLowerCase();
    const active = await prisma.case.findFirst({
      where: {
        AND: [
          { OR: [{ created_by: email }, { reporter_email: email }] },
          { status: { notIn: ["resolved", "failed"] } },
          caseDeptWhere(req.user),
          isAdmin(req.user) ? {} : { OR: [{ assigned_responder: req.user.email }, { assigned_responder: null }] },
        ],
      },
    });
    if (!active) return res.status(403).json({ error: "No active case for this person" });
    const user = await prisma.user.findUnique({ where: { email } });
    if (!user) return res.status(404).json({ error: "Not found" });
    await audit(req, "view_live_position", "User", user.id, { related_case_id: active.id });
    res.json({ location_lat: user.location_lat, location_lng: user.location_lng, location_updated_at: user.location_updated_at });
  } catch (e) { next(e); }
});

router.post("/notifyEmergencyContacts", requireAuth, async (req, res, next) => {
  try {
    if (!rateLimit(`notify:${req.user.email}`, 5, 60 * 60 * 1000).ok) return res.status(429).json({ error: "Too many messages. Please wait." });
    const msg = String(req.body?.message || "Emergency: please check on me.").slice(0, 160);
    const contacts = await prisma.emergencyContact.findMany({ where: { created_by: req.user.email } });
    const results = await Promise.all(contacts.map((c) => sendSms(c.phone, msg).catch(() => ({ ok: false }))));
    res.json({ success: true, notified: results.filter((r) => r.ok).length, total: contacts.length });
  } catch (e) { next(e); }
});

router.post("/checkEscalations", requireAuth, requireRole("super_admin", "admin"), async (_req, res, next) => {
  try { res.json({ success: true, escalated: await runEscalationOnce() }); } catch (e) { next(e); }
});

// Sends free text from the official sender ID to any number, so only administrators may use it (and every send is logged).
router.post("/sendAlertSMS", requireAuth, requireRole("super_admin", "admin"), async (req, res, next) => {
  try {
    if (!rateLimit(`alertsms:${req.user.email}`, 20, 60 * 60 * 1000).ok) return res.status(429).json({ error: "Too many messages" });
    const phone = normalizeZambianPhone(req.body?.phone);
    const result = await sendSms(phone, String(req.body?.message || "").slice(0, 300));
    await audit(req, "send_sms", "Phone", `***${phone.slice(-4)}`);
    res.json({ success: result.ok, skipped: !!result.skipped });
  } catch (e) { res.status(400).json({ error: e.message }); }
});

router.post("/testSMS", requireAuth, requireRole("super_admin", "admin"), async (req, res, next) => {
  try {
    const result = await sendSms(normalizeZambianPhone(req.body?.phone), "BEKA SMS test. No action required.");
    res.json({ success: result.ok, status: result.status, skipped: !!result.skipped, messageId: result.messageId, delivered: result.delivered === true, operationCode: result.operationCode });
  } catch (e) { res.status(400).json({ error: e.message }); }
});

// ---------------------------------------------------------------------------
// Administrator functions
// ---------------------------------------------------------------------------

const STAFF_FIELDS = { id: true, email: true, full_name: true, phone: true, login_phone: true, staff_status: true, requested_station: true, role: true, department_id: true, suspended: true, is_available: true, created_date: true };
const STAFF_ROLES_LIST = ["responder", "admin", "super_admin"];

async function issueSetupCode(tx, email) {
  const code = randomCode();
  await tx.twoFactorCode.updateMany({ where: { user_email: email, consumed: false, created_by: "password-reset" }, data: { consumed: true } });
  await tx.twoFactorCode.create({ data: { user_email: email, code_hash: await hashPassword(code), expires_at: new Date(Date.now() + 24 * 3600 * 1000).toISOString(), created_by: "password-reset" } });
  return code;
}
async function emailSetupCode(email, code) {
  return sendEmail({ to: email, ...codeEmail("staffSetup", code, { email }) });
}

// Staff the caller is allowed to see: a super admin sees everyone, an admin sees their own department.
router.post("/adminListStaff", requireAuth, requireRole("super_admin", "admin"), async (req, res, next) => {
  try {
    const where = { role: { in: STAFF_ROLES_LIST }, deleted_at: null, ...(isSuper(req.user) ? {} : { department_id: req.user.department_id ?? "__none__" }) };
    const rows = await prisma.user.findMany({ where, select: STAFF_FIELDS, orderBy: [{ role: "desc" }, { created_date: "desc" }], take: 500 });
    const open = await prisma.case.groupBy({
      by: ["assigned_responder"], _count: { _all: true },
      where: { assigned_responder: { in: rows.map((r) => r.email) }, status: { notIn: ["resolved", "closed", "failed"] } },
    });
    const counts = Object.fromEntries(open.map((o) => [o.assigned_responder, o._count._all]));
    res.json({ staff: rows.map((r) => ({ ...r, open_cases: counts[r.email] || 0, can_manage: canManageUser(req.user, r) })) });
  } catch (e) { next(e); }
});

// Create a responder (admins and super admins) or an administrator (super admins only).
router.post("/adminCreateStaff", requireAuth, requireRole("super_admin", "admin"), async (req, res, next) => {
  try {
    const email = String(req.body?.email || "").trim().toLowerCase();
    const role = req.body?.role === "admin" ? "admin" : "responder";
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) return res.status(400).json({ error: "Enter a valid email address" });
    if (!canManageRole(req.user, role)) return res.status(403).json({ error: role === "admin" ? "Only a super admin can create an administrator" : "You can't create that kind of account" });
    const departmentId = isSuper(req.user) ? (req.body?.department_id || null) : req.user.department_id;
    if (!departmentId && !isSuper(req.user)) return res.status(400).json({ error: "Your account isn't linked to a department yet. Ask a super admin." });
    if (!departmentId && role === "admin") return res.status(400).json({ error: "Choose the department this administrator will run" });
    const passwordHash = await hashPassword(crypto.randomBytes(24).toString("hex")); // unusable until they set their own

    let result;
    try {
      // System context: the invite code belongs to the new person, not to the admin. Permissions were checked above.
      result = await asSystem(() => prisma.$transaction(async (tx) => {
        if (departmentId && !(await tx.department.findFirst({ where: { id: departmentId, is_active: true } }))) throw fail(400, "That department doesn't exist or is switched off");
        if (await tx.user.findUnique({ where: { email } })) throw fail(409, "That email already has an account");
        const user = await tx.user.create({
          data: {
            email, role, department_id: departmentId, full_name: req.body?.full_name ? String(req.body.full_name).slice(0, 120) : null,
            phone: req.body?.phone ? normalizeZambianPhone(req.body.phone) : null,
            password_hash: passwordHash, email_verified: true, created_by: req.user.email,
          },
        });
        const code = await issueSetupCode(tx, email);
        await audit(req, "create_staff", "User", user.id, { new_value: { email, role, department_id: departmentId } }, tx);
        return { user, code };
      }));
    } catch (e) { if (e.code === "P2002") return res.status(409).json({ error: "That email already has an account" }); throw e; }
    const mail = await emailSetupCode(email, result.code);
    res.json({ success: true, id: result.user.id, invite_sent: mail.ok });
  } catch (e) { send(res, next, e); }
});

router.post("/adminUpdateStaff", requireAuth, requireRole("super_admin", "admin"), async (req, res, next) => {
  try {
    await prisma.$transaction(async (tx) => {
      const target = await tx.user.findUnique({ where: { id: String(req.body?.user_id || "") } });
      if (!target || !canManageUser(req.user, target)) throw fail(403, "You can't change this account");
      const data = {};
      if (typeof req.body?.full_name === "string") data.full_name = req.body.full_name.slice(0, 120);
      if (typeof req.body?.phone === "string") data.phone = req.body.phone ? normalizeZambianPhone(req.body.phone) : null;
      if ("department_id" in (req.body || {})) {
        if (!isSuper(req.user)) throw fail(403, "Only a super admin can move someone to another department");
        if (req.body.department_id && !(await tx.department.findFirst({ where: { id: req.body.department_id, is_active: true } }))) throw fail(400, "That department doesn't exist");
        data.department_id = req.body.department_id || null;
      }
      if (!Object.keys(data).length) throw fail(400, "Nothing to change");
      await tx.user.update({ where: { id: target.id }, data });
      await audit(req, "update_staff", "User", target.id, { previous_value: Object.fromEntries(Object.keys(data).map((k) => [k, target[k] ?? null])), new_value: data }, tx);
    });
    res.json({ success: true });
  } catch (e) { send(res, next, e); }
});

// Suspend or restore someone. Suspending signs them out everywhere and puts their open cases back in the queue.
router.post("/adminSetSuspended", requireAuth, requireRole("super_admin", "admin"), async (req, res, next) => {
  try {
    const suspended = !!req.body?.suspended;
    const released = await prisma.$transaction(async (tx) => {
      const target = await tx.user.findUnique({ where: { id: String(req.body?.user_id || "") } });
      if (!target) throw fail(404, "User not found");
      if (target.id === req.user.id) throw fail(400, "You cannot suspend your own account");
      if (!canManageUser(req.user, target)) throw fail(403, "You can't change this account");
      await tx.user.update({ where: { id: target.id }, data: { suspended, token_version: { increment: 1 } } });
      let n = 0;
      if (suspended) {
        await tx.deviceToken.deleteMany({ where: { user_email: target.email } });
        const open = await tx.case.findMany({ where: { assigned_responder: target.email, status: { notIn: ["resolved", "closed", "failed"] } }, select: { id: true, status: true } });
        if (open.length) {
          await tx.case.updateMany({ where: { id: { in: open.map((c) => c.id) } }, data: { assigned_responder: null, assigned_responder_name: null, status: "received" } });
          await tx.caseUpdate.createMany({ data: open.map((c) => ({ case_id: c.id, update_type: "assignment", old_value: target.email, new_value: null, note: "Returned to the queue because the responder was suspended.", updated_by_name: req.user.full_name || req.user.email, created_by: req.user.email })) });
          n = open.length;
        }
      }
      await audit(req, suspended ? "suspend_user" : "unsuspend_user", "User", target.id, { new_value: { released_cases: n } }, tx);
      return { n, target };
    }).then(async ({ n, target }) => {
      // A suspended person is signed out of every device at once.
      if (suspended) await revokeAllSessions(target.id, "account_suspended");
      if (target.suspended !== suspended) await tellApprovalsInbox(suspended ? "suspended" : "restored", target, { by: req.user.full_name || req.user.email });
      return n;
    });
    res.json({ success: true, released_cases: released });
  } catch (e) { send(res, next, e); }
});

router.post("/adminResendInvite", requireAuth, requireRole("super_admin", "admin"), async (req, res, next) => {
  try {
    // System context for the code row (it belongs to the staff member); canManageUser is checked inside.
    const { email, code } = await asSystem(() => prisma.$transaction(async (tx) => {
      const target = await tx.user.findUnique({ where: { id: String(req.body?.user_id || "") } });
      if (!target || !canManageUser(req.user, target)) throw fail(403, "You can't change this account");
      if (isPlaceholderEmail(target.email)) throw fail(400, "This person signs in with their phone number. If they forgot their password, they can reset it from the staff sign-in page.");
      const c = await issueSetupCode(tx, target.email);
      await audit(req, "resend_staff_invite", "User", target.id, {}, tx);
      return { email: target.email, code: c };
    }));
    const mail = await emailSetupCode(email, code);
    res.json({ success: true, invite_sent: mail.ok });
  } catch (e) { send(res, next, e); }
});

// Staff who registered with their phone number and are waiting for a super admin.
router.post("/adminListStaffRequests", requireAuth, requireRole("super_admin"), async (req, res, next) => {
  try {
    const rows = await prisma.user.findMany({
      where: { staff_status: "pending_approval", deleted_at: null },
      select: { id: true, full_name: true, login_phone: true, requested_role: true, requested_station: true, created_date: true, updated_date: true },
      orderBy: { created_date: "asc" }, take: 200,
    });
    res.json({ requests: rows });
  } catch (e) { next(e); }
});

// Approve (with the role and department the person will have) or decline a registration.
// Only registrations still waiting can be decided, so two super admins can't both decide one.
router.post("/adminReviewStaffRequest", requireAuth, requireRole("super_admin"), async (req, res, next) => {
  try {
    const approve = req.body?.decision === "approve";
    if (!approve && req.body?.decision !== "reject") throw fail(400, "Choose approve or reject");
    const role = req.body?.role === "admin" ? "admin" : "responder";
    const note = typeof req.body?.note === "string" ? req.body.note.trim().slice(0, 300) || null : null;
    const departmentId = approve ? String(req.body?.department_id || "") : "";
    if (approve && !canManageRole(req.user, role)) throw fail(403, "You can't give that role");
    if (approve && !departmentId) throw fail(400, "Choose the department this person will work in");

    const { target, department } = await prisma.$transaction(async (tx) => {
      const target = await tx.user.findUnique({ where: { id: String(req.body?.user_id || "") } });
      if (!target || target.deleted_at) throw fail(404, "Registration not found");
      const department = approve ? await tx.department.findFirst({ where: { id: departmentId, is_active: true } }) : null;
      if (approve && !department) throw fail(400, "That department doesn't exist or is switched off");
      const reviewed = { staff_reviewed_by: req.user.email, staff_reviewed_at: new Date(), staff_review_note: note };
      const data = approve
        ? { ...reviewed, staff_status: "active", role, department_id: departmentId, token_version: { increment: 1 } }
        : { ...reviewed, staff_status: "rejected" };
      const changed = await tx.user.updateMany({ where: { id: target.id, staff_status: "pending_approval" }, data });
      if (!changed.count) throw fail(409, "This registration has already been decided, or it isn't waiting for approval.");
      await audit(req, approve ? "approve_staff" : "reject_staff", "User", target.id, {
        previous_value: { staff_status: target.staff_status, role: target.role },
        new_value: approve ? { staff_status: "active", role, department_id: departmentId, station: target.requested_station } : { staff_status: "rejected", note },
      }, tx);
      return { target: { ...target, role: approve ? role : target.role }, department };
    });
    // A declined registration can't have a session, but make sure nothing survives.
    if (!approve) await revokeAllSessions(target.id, "staff_rejected");
    const sms = await smsDecision(target.login_phone, approve);
    await tellApprovalsInbox(approve ? "approved" : "rejected", target, { by: req.user.full_name || req.user.email, department: department?.name, note });
    res.json({ success: true, status: approve ? "active" : "rejected", sms_sent: !!sms?.ok });
  } catch (e) { send(res, next, e); }
});

// Assign a case to one responder. Two admins assigning at the same moment cannot both win.
router.post("/adminAssignCase", requireAuth, requireRole("super_admin", "admin"), async (req, res, next) => {
  try {
    const notice = await prisma.$transaction(async (tx) => {
      const c = await tx.case.findUnique({ where: { id: String(req.body?.case_id || "") } });
      const responder = await tx.user.findUnique({ where: { email: String(req.body?.responder_email || "").toLowerCase() } });
      if (!c || !responder || !["admin", "responder"].includes(responder.role) || responder.suspended) throw fail(400, "Case or responder not valid");
      if (!caseInScope(req.user, c)) throw fail(403, "This case belongs to another department");
      if (c.department_id && responder.department_id && c.department_id !== responder.department_id) throw fail(400, "That person works in another department. Transfer the case first.");
      const r = await tx.case.updateMany({
        where: { id: c.id, assigned_responder: c.assigned_responder },
        data: {
          assigned_responder: responder.email, assigned_responder_name: responder.full_name || responder.email,
          department_id: c.department_id || responder.department_id || null,
          status: ["received", "dispatched", "escalated"].includes(c.status) ? "assigned" : c.status,
        },
      });
      if (r.count === 0) throw fail(409, "Someone else just changed this case. Refresh and try again.");
      await tx.caseUpdate.create({
        data: { case_id: c.id, update_type: "assignment", old_value: c.assigned_responder, new_value: responder.email, note: req.body?.note || null, updated_by_name: req.user.full_name || req.user.email, created_by: req.user.email },
      });
      // createMany: the admin may create this notification but not read it back (it belongs to the responder).
      await tx.notification.createMany({ data: [{ recipient_email: responder.email, title: "Case assigned to you", body: `${c.case_id || c.id} was assigned to you.`, type: "assignment", related_case_id: c.id, created_by: "system" }] });
      await audit(req, "assign_case", "Case", c.id, { related_case_id: c.id, previous_value: { assigned_responder: c.assigned_responder }, new_value: { assigned_responder: responder.email } }, tx);
      return { email: responder.email, ref: c.case_id || c.id, id: c.id };
    });
    await pushToEmails([notice.email], { title: "Case assigned to you", body: `${notice.ref}`, data: { type: "assignment", case_id: notice.id }, urgent: true });
    res.json({ success: true });
  } catch (e) { send(res, next, e); }
});

// Move a case to another department (for example, from the GBV desk to Child Protection).
router.post("/adminTransferCase", requireAuth, requireRole("super_admin", "admin"), async (req, res, next) => {
  try {
    // System context: after the transfer the case belongs to a department this admin may no longer
    // read, which the database would otherwise refuse. caseInScope() below is the permission check.
    const moved = await asSystem(() => prisma.$transaction(async (tx) => {
      const c = await tx.case.findUnique({ where: { id: String(req.body?.case_id || "") } });
      const to = await tx.department.findFirst({ where: { id: String(req.body?.department_id || ""), is_active: true } });
      if (!c || !to) throw fail(400, "Case or department not valid");
      if (!caseInScope(req.user, c)) throw fail(403, "This case belongs to another department");
      if (c.department_id === to.id) throw fail(400, "The case is already in that department");
      const r = await tx.case.updateMany({
        where: { id: c.id, department_id: c.department_id },
        data: { department_id: to.id, assigned_responder: null, assigned_responder_name: null, status: ["resolved", "closed"].includes(c.status) ? c.status : "received" },
      });
      if (r.count === 0) throw fail(409, "Someone else just changed this case. Refresh and try again.");
      await tx.caseUpdate.create({ data: { case_id: c.id, update_type: "transfer", old_value: c.department_id, new_value: to.id, note: req.body?.note || `Transferred to ${to.name}`, updated_by_name: req.user.full_name || req.user.email, created_by: req.user.email } });
      await audit(req, "transfer_case", "Case", c.id, { related_case_id: c.id, previous_value: { department_id: c.department_id }, new_value: { department_id: to.id } }, tx);
      return { ref: c.case_id || c.id, id: c.id, dept: to };
    }));
    await alertStaff({ departmentId: moved.dept.id, title: "Case transferred to your department", body: `${moved.ref} was transferred to ${moved.dept.name}.`, type: "case_update", relatedCaseId: moved.id, urgent: true });
    res.json({ success: true });
  } catch (e) { send(res, next, e); }
});

// Retired with redeemAccessCode above.
router.post("/adminCreateAccessCode", requireAuth, requireRole("super_admin", "admin"), async (req, res) => res.status(410).json({ error: ACCESS_CODES_RETIRED }));

// ---------------------------------------------------------------------------
// AI
// ---------------------------------------------------------------------------

// Survivor assistant. Stateless: the conversation is held on the device and never stored on the server.
router.post("/aiChat", requireAuth, async (req, res) => {
  const lastUser = [...(req.body?.messages || [])].reverse().find((m) => m?.role === "user")?.content || "";
  const emergencyByRule = looksLikeEmergency(String(lastUser));
  try {
    if (!rateLimit(`aichat:${req.user.id}`, 40, 60 * 60 * 1000).ok) return res.status(429).json({ error: "You've sent a lot of messages. Please take a break and try again soon.", emergency: emergencyByRule });
    if (!aiConfigured()) return res.status(503).json({ error: "unavailable", fallback: true, emergency: emergencyByRule });
    const out = await survivorChat(req.body?.messages);
    res.json({ reply: out.reply, emergency: out.emergency });
  } catch (e) {
    if (e.status === 400) return res.status(400).json({ error: e.message });
    console.error("[aiChat]", e.message);
    // If every provider is down, the app still shows safety guidance (emergency flag comes from the keyword rule).
    res.status(503).json({ error: "unavailable", fallback: true, emergency: emergencyByRule });
  }
});

// Staff tools: summary / reply draft / triage on a case they are allowed to see.
router.post("/aiCaseAssist", requireAuth, requireRole("super_admin", "admin", "responder"), async (req, res) => {
  try {
    if (!rateLimit(`aiassist:${req.user.id}`, 60, 60 * 60 * 1000).ok) return res.status(429).json({ error: "Too many requests" });
    const mode = ["summary", "reply", "triage"].includes(req.body?.mode) ? req.body.mode : "summary";
    const c = await prisma.case.findUnique({ where: { id: String(req.body?.case_id || "") } });
    if (!c) return res.status(404).json({ error: "Case not found" });
    if (!caseInScope(req.user, c)) return res.status(403).json({ error: "This case belongs to another department" });
    if (!isAdmin(req.user) && c.assigned_responder && c.assigned_responder !== req.user.email) return res.status(403).json({ error: "Case is assigned to someone else" });
    if (!aiConfigured()) return res.status(503).json({ error: "AI is not configured on the server" });
    const out = await caseAssist(c, mode);
    if (mode === "summary" && req.body?.save && out.summary) await prisma.case.update({ where: { id: c.id }, data: { ai_summary: String(out.summary).slice(0, 1500) } });
    await audit(req, "ai_assist", "Case", c.id, { related_case_id: c.id, new_value: { mode, provider: out.provider } });
    const { provider, ...safe } = out;
    res.json(safe);
  } catch (e) {
    console.error("[aiCaseAssist]", e.message);
    res.status(503).json({ error: "The AI helper is unavailable right now. Please try again." });
  }
});

// Not implemented: refuse rather than accept unsigned payloads.
router.post("/whatsappWebhook", (_req, res) => res.status(501).json({ message: "WhatsApp channel is not enabled." }));

export default router;
