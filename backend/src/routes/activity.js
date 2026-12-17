// Staff activity for administrators.
//
//   POST /functions/adminStaffActivity     { days }           everyone the caller may see: signed in
//                                                              now, last seen, on duty, sign-ins and
//                                                              failed attempts in the period
//   POST /functions/adminStaffActivityLog  { user_id, days }  one person's sign-ins, sign-outs, failed
//                                                              attempts and duty changes, and the
//                                                              devices they are signed in on now
//
// A super admin sees all staff. A department admin sees the administrators and responders of their
// own department. Responders see nobody. Sessions and the audit log are protected by database
// rules that only let the super admin read them directly, so the server reads them here, after
// checking that the caller may see each person. IP addresses are shown to the super admin only.
import express from "express";
import { prisma, asSystem } from "../db.js";
import { requireAuth, requireRole } from "../auth.js";
import { isSuper, STAFF_ROLES } from "../lib/rbac.js";
import { ACTIVITY_ACTIONS, describeAgent } from "../lib/activity.js";
import { isPlaceholderEmail } from "../lib/email.js";

const router = express.Router();
const DAY = 24 * 60 * 60 * 1000;
const ONLINE_MINUTES = 20; // the app refreshes its sign-in at least every 15 minutes while open
const fail = (status, message) => Object.assign(new Error(message), { status });
const send = (res, next, e) => (e?.status ? res.status(e.status).json({ error: e.message }) : next(e));
const daysFrom = (v, fallback, max) => Math.min(Math.max(parseInt(v, 10) || fallback, 1), max);

const visibleStaff = (actor) => (isSuper(actor)
  ? { role: { in: STAFF_ROLES }, deleted_at: null }
  : { role: { in: ["admin", "responder"] }, department_id: actor.department_id ?? "__none__", deleted_at: null });
export const maySee = (actor, target) => !!target && !target.deleted_at && STAFF_ROLES.includes(target.role) &&
  (isSuper(actor) || (target.role !== "super_admin" && !!actor.department_id && target.department_id === actor.department_id));

const PERSON = { id: true, full_name: true, email: true, login_phone: true, role: true, department_id: true, is_available: true, suspended: true };
const contact = (u) => (isPlaceholderEmail(u.email) ? u.login_phone : u.email);
const live = (s, now) => !s.revoked_at && s.idle_expires_at > now && s.expires_at > now;

router.post("/adminStaffActivity", requireAuth, requireRole("super_admin", "admin"), async (req, res, next) => {
  try {
    const days = daysFrom(req.body?.days, 7, 90);
    const now = new Date();
    const since = new Date(now.getTime() - days * DAY);
    const people = await prisma.user.findMany({ where: visibleStaff(req.user), select: PERSON, take: 1000 });
    const ids = people.map((p) => p.id);
    const { sessions, events } = await asSystem(async () => ({
      sessions: await prisma.authSession.findMany({
        where: { user_id: { in: ids }, last_used_at: { gt: new Date(now.getTime() - 90 * DAY) } },
        select: { user_id: true, last_used_at: true, revoked_at: true, idle_expires_at: true, expires_at: true },
      }),
      events: await prisma.auditLog.findMany({
        where: { action_type: { in: ACTIVITY_ACTIONS }, created_date: { gt: since }, entity_type: "User", entity_id: { in: ids } },
        select: { action_type: true, entity_id: true, created_date: true },
      }),
    }));

    const rows = people.map((p) => {
      const mine = sessions.filter((s) => s.user_id === p.id);
      const lastSeen = mine.reduce((m, s) => (!m || s.last_used_at > m ? s.last_used_at : m), null);
      const liveNow = mine.filter((s) => live(s, now));
      const recent = liveNow.some((s) => s.last_used_at > new Date(now.getTime() - ONLINE_MINUTES * 60 * 1000));
      const ev = events.filter((e) => e.entity_id === p.id);
      const latest = (types) => ev.filter((e) => types.includes(e.action_type)).reduce((m, e) => (!m || e.created_date > m ? e.created_date : m), null);
      return {
        id: p.id, full_name: p.full_name, contact: contact(p), role: p.role, department_id: p.department_id, suspended: p.suspended,
        status: recent ? "online" : liveNow.length ? "signed_in" : "signed_out",
        devices_signed_in: liveNow.length,
        last_seen: lastSeen,
        on_duty: p.is_available !== false,
        duty_changed_at: latest(["duty_on", "duty_off"]),
        last_sign_in: latest(["sign_in"]),
        sign_ins: ev.filter((e) => e.action_type === "sign_in").length,
        failed_sign_ins: ev.filter((e) => e.action_type === "sign_in_failed").length,
      };
    });
    const order = { online: 0, signed_in: 1, signed_out: 2 };
    rows.sort((a, b) => order[a.status] - order[b.status] || (b.last_seen?.getTime?.() || 0) - (a.last_seen?.getTime?.() || 0));
    res.json({ days, staff: rows });
  } catch (e) { send(res, next, e); }
});

router.post("/adminStaffActivityLog", requireAuth, requireRole("super_admin", "admin"), async (req, res, next) => {
  try {
    const days = daysFrom(req.body?.days, 30, 365);
    const now = new Date();
    const target = await prisma.user.findUnique({ where: { id: String(req.body?.user_id || "") }, select: { ...PERSON, deleted_at: true } });
    if (!maySee(req.user, target)) throw fail(403, "You can't see this person's activity");
    const showIp = isSuper(req.user);
    const { events, sessions } = await asSystem(async () => ({
      events: await prisma.auditLog.findMany({
        where: { action_type: { in: ACTIVITY_ACTIONS }, entity_type: "User", entity_id: target.id, created_date: { gt: new Date(now.getTime() - days * DAY) } },
        select: { id: true, action_type: true, new_value: true, created_date: true },
        orderBy: { created_date: "desc" }, take: 300,
      }),
      sessions: await prisma.authSession.findMany({
        where: { user_id: target.id, revoked_at: null },
        select: { id: true, client: true, device_label: true, user_agent: true, created_date: true, last_used_at: true, idle_expires_at: true, expires_at: true },
        orderBy: { last_used_at: "desc" },
      }),
    }));
    res.json({
      person: { id: target.id, full_name: target.full_name, contact: contact(target), role: target.role, on_duty: target.is_available !== false, suspended: target.suspended },
      days,
      events: events.map((e) => {
        const { ip, ...details } = e.new_value && typeof e.new_value === "object" ? e.new_value : {};
        return { id: e.id, action: e.action_type, at: e.created_date, details: showIp && ip ? { ...details, ip } : details };
      }),
      devices: sessions.filter((s) => live(s, now)).map((s) => ({ id: s.id, client: s.client, device: s.device_label || describeAgent(s.user_agent), signed_in_at: s.created_date, last_used_at: s.last_used_at })),
    });
  } catch (e) { send(res, next, e); }
});

export default router;
