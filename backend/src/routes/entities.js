import express from "express";
import { Prisma } from "@prisma/client";
import { prisma, asSystem } from "../db.js";
import { revokeAllSessions } from "../lib/sessions.js";
import { policies, isStaff, isAdmin, isSuper, NEVER_CLIENT_SET, STAFF_ROLES } from "../policies.js";
import { caseDeptWhere, caseInScope, caseIdsInScope, routeDepartment } from "../lib/rbac.js";
import { audit } from "../lib/audit.js";

const router = express.Router();

const models = {
  AccessCode: prisma.accessCode, AuditLog: prisma.auditLog, Case: prisma.case, CaseUpdate: prisma.caseUpdate, Department: prisma.department,
  EmergencyContact: prisma.emergencyContact, EvidenceVault: prisma.evidenceVault, IncidentLog: prisma.incidentLog,
  Message: prisma.message, Notification: prisma.notification, OtpVerification: prisma.otpVerification,
  PanicAlert: prisma.panicAlert, Resource: prisma.resource, ResponseUnit: prisma.responseUnit,
  StaffMessage: prisma.staffMessage, TwoFactorCode: prisma.twoFactorCode, User: prisma.user,
  WhatsAppSession: prisma.whatsAppSession,
};

const NONE = { id: "__none__" };
// The delegate for a model on a transaction client: "CaseUpdate" -> tx.caseUpdate
const delegate = (db, name) => db[name.charAt(0).toLowerCase() + name.slice(1)];
const MAX_LIMIT = 200;

// Field names per model (from Prisma's own schema), used to validate filters/sorts/writes.
const fieldsOf = {};
for (const m of Prisma.dmmf.datamodel.models) fieldsOf[m.name] = new Set(m.fields.filter((f) => f.kind !== "object").map((f) => f.name));

function get(name) {
  return { model: models[name], policy: policies[name], fields: fieldsOf[name] };
}

function parseSort(sort, fields) {
  if (!sort || typeof sort !== "string") return { created_date: "desc" };
  const desc = sort.startsWith("-");
  const field = desc ? sort.slice(1) : sort;
  if (!fields.has(field)) return { created_date: "desc" };
  return { [field]: desc ? "desc" : "asc" };
}

function parseLimit(v) {
  const n = Number(v);
  if (!Number.isFinite(n) || n <= 0) return 100;
  return Math.min(Math.floor(n), MAX_LIMIT);
}
function parseSkip(v) {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : undefined;
}

// Only plain equality and { $in: [...] } on real fields. Anything else is dropped.
export function parseWhere(raw, fields) {
  if (!raw) return {};
  let obj = raw;
  if (typeof raw === "string") {
    try { obj = JSON.parse(raw); } catch { return {}; }
  }
  if (!obj || typeof obj !== "object" || Array.isArray(obj)) return {};
  const where = {};
  for (const [k, v] of Object.entries(obj)) {
    if (!fields.has(k)) continue;
    if (v && typeof v === "object" && !Array.isArray(v)) {
      if (Array.isArray(v.$in)) where[k] = { in: v.$in.filter((x) => ["string", "number", "boolean"].includes(typeof x)).slice(0, 100) };
      continue;
    }
    if (["string", "number", "boolean"].includes(typeof v) || v === null) where[k] = v;
  }
  return where;
}

function ownership(policy, user) {
  const email = user?.email;
  if (!email) return NONE;
  const fields = policy.ownerFields || ["created_by"];
  return { OR: fields.map((f) => ({ [f]: email })) };
}

async function myCaseIds(user) {
  const rows = await prisma.case.findMany({
    where: { OR: [{ created_by: user.email }, { reporter_email: user.email }] },
    select: { id: true },
  });
  return rows.map((r) => r.id);
}

async function assignedCaseIds(user) {
  const rows = await prisma.case.findMany({ where: { assigned_responder: user.email }, select: { id: true } });
  return rows.map((r) => r.id);
}

// Admins see staff of their own department, plus survivors who reported a case their
// department handles (never anonymous reporters). Super admins see everyone.
async function userScope(user) {
  if (isSuper(user)) return {};
  const cases = await prisma.case.findMany({
    where: { AND: [caseDeptWhere(user), { is_anonymous: false }] },
    select: { created_by: true, reporter_email: true },
  });
  const emails = [...new Set(cases.flatMap((c) => [c.created_by, c.reporter_email]).filter(Boolean))];
  return {
    OR: [
      ...(user.department_id ? [{ department_id: user.department_id, role: { in: STAFF_ROLES } }] : []),
      { role: { in: ["survivor", "user"] }, email: { in: emails } },
    ],
  };
}

// Read scope as a Prisma where clause.
async function readScope(name, policy, user) {
  if (policy.read === "none") return NONE;
  if (policy.read === "public") return {};
  if (policy.read === "auth") return user ? {} : NONE;
  if (policy.read === "admin") return isAdmin(user) ? (name === "User" ? await userScope(user) : {}) : NONE;
  if (policy.read === "super") return isSuper(user) ? {} : NONE;
  if (policy.read === "staff") return isStaff(user) ? {} : NONE;
  if (!user) return NONE;
  // Private records (incident notes, emergency contacts, notifications) belong to their owner only,
  // whatever the reader's role.
  if (policy.read === "own") return ownership(policy, user);
  // Department admins only see their own department's cases (and what hangs off them). Super admins see everything.
  if (isAdmin(user)) {
    if (isSuper(user)) return {};
    if (policy.scope === "case") return caseDeptWhere(user);
    if (["caseLinked", "evidence", "alert"].includes(policy.scope)) {
      const ids = await caseIdsInScope(user, prisma);
      if (policy.scope === "alert") return { OR: [{ linked_case_id: { in: ids } }, { linked_case_id: null }] };
      return { OR: [{ case_id: { in: ids } }, { created_by: user.email }] };
    }
    return {};
  }

  if (isStaff(user)) {
    // Responders only see their department's open queue plus what is assigned to them.
    if (policy.scope === "case") return { AND: [caseDeptWhere(user), { OR: [{ assigned_responder: user.email }, { assigned_responder: null }] }] };
    if (policy.scope === "caseLinked" || policy.scope === "evidence") {
      const ids = await assignedCaseIds(user);
      return policy.scope === "evidence"
        ? { OR: [{ case_id: { in: ids } }, { created_by: user.email }] }
        : { OR: [{ case_id: { in: ids } }, { created_by: user.email }] };
    }
    if (policy.scope === "alert") {
      // Alerts of their own department's cases, plus alerts not linked to a case yet.
      const ids = await caseIdsInScope(user, prisma);
      return { OR: [{ linked_case_id: { in: ids } }, { linked_case_id: null }] };
    }
    return policy.read === "staff+own" ? {} : ownership(policy, user);
  }

  // survivors
  if (policy.scope === "caseLinked") {
    const ids = await myCaseIds(user);
    return { OR: [{ case_id: { in: ids } }, { created_by: user.email }] };
  }
  return ownership(policy, user);
}

function canCreate(policy, user) {
  switch (policy.create) {
    case "auth": return !!user;
    case "staff": return isStaff(user);
    case "admin": return isAdmin(user);
    case "super": return isSuper(user);
    default: return false;
  }
}

function ownsRecord(policy, user, record) {
  if (!user?.email) return false;
  return (policy.ownerFields || ["created_by"]).some((f) => record[f] && record[f] === user.email);
}

// Who may update or delete this record. Every branch is decided by the policy, the
// record's owner and the department: a higher role does not bypass ownership.
async function canWrite(name, policy, user, record) {
  if (!user) return false;
  switch (policy.write) {
    // The server alone changes these. Not even a super admin can edit the audit trail or accounts here.
    case "none": return false;
    // Private to the person who created it (survivor notes, contacts, their own messages and evidence).
    case "own": return ownsRecord(policy, user, record);
    case "super": return isSuper(user);
    case "admin": return isAdmin(user);
    case "staff": {
      // Panic alerts: staff of the department that handles the linked case.
      if (!isStaff(user)) return false;
      if (isSuper(user) || !record.linked_case_id) return true;
      const c = await prisma.case.findUnique({ where: { id: record.linked_case_id } });
      return !!c && caseInScope(user, c);
    }
    case "staff+own": {
      if (ownsRecord(policy, user, record)) return true;
      if (!isStaff(user)) return false;
      if (isSuper(user)) return true;
      if (name === "Case") {
        return caseInScope(user, record) && (isAdmin(user) || record.assigned_responder === user.email || record.assigned_responder == null);
      }
      // Records hanging off a case (for example the case timeline) follow that case's access.
      return record.case_id ? ensureCaseAccess(user, record.case_id) : false;
    }
    default: return false;
  }
}

// Survivors may not touch staff-only fields; nobody may set protected fields.
function cleanBody(policy, user, body, fields) {
  const data = {};
  for (const [k, v] of Object.entries(body || {})) {
    if (!fields.has(k) || NEVER_CLIENT_SET.includes(k)) continue;
    if (policy.staffOnlyFields?.includes(k) && !isStaff(user)) continue;
    // The form shows "North-Western"; the database enum is North_Western.
    data[k] = k === "where_province" && typeof v === "string" ? v.replace(/-/g, "_") : v;
  }
  return data;
}

// Remove sensitive fields and, for anonymous reports, identity from staff views.
function shape(name, policy, user, row) {
  if (!row) return row;
  const out = { ...row };
  for (const h of policy.hidden || []) delete out[h];
  // Someone else's live position is available only through the audited getLivePosition function.
  if (name === "User" && out.email !== user?.email) {
    delete out.location_lat; delete out.location_lng; delete out.location_updated_at;
  }
  if (name === "Case" && out.is_anonymous && isStaff(user) && out.created_by !== user?.email) {
    out.created_by = null; out.reporter_email = null; out.reporter_user_id = null;
    out.survivor_name = null; out.survivor_contact = null;
  }
  return out;
}

async function ensureCaseAccess(user, caseId) {
  if (isSuper(user)) return true;
  const c = await prisma.case.findUnique({ where: { id: caseId } });
  if (!c) return false;
  if (isAdmin(user)) return caseInScope(user, c);
  if (c.created_by === user.email || c.reporter_email === user.email) return true;
  return isStaff(user) && caseInScope(user, c) && (c.assigned_responder === user.email || c.assigned_responder == null);
}

router.get("/:name", async (req, res, next) => {
  try {
    const { model, policy, fields } = get(req.params.name);
    if (!model || !policy) return res.status(404).json({ message: "Unknown entity" });
    const where = await readScope(req.params.name, policy, req.user);
    const rows = await model.findMany({
      where, orderBy: parseSort(req.query.sort, fields), take: parseLimit(req.query.limit), skip: parseSkip(req.query.skip),
    });
    // Tracking updates the case after the initial alert. Expose its last fix only to staff
    // who can read that case, without changing the alert's original location snapshot.
    if (req.params.name === "PanicAlert" && isStaff(req.user) && rows.length) {
      const ids = rows.map((r) => r.linked_case_id).filter(Boolean);
      const scope = await readScope("Case", policies.Case, req.user);
      const cases = await prisma.case.findMany({
        where: { AND: [scope, { id: { in: ids }, location_lat: { not: null }, location_lng: { not: null } }] },
        select: { id: true, location_lat: true, location_lng: true },
      });
      const positions = new Map(cases.map(({ id, ...position }) => [id, position]));
      for (const row of rows) row.case_location = positions.get(row.linked_case_id) || null;
    }
    res.json(rows.map((r) => shape(req.params.name, policy, req.user, r)));
  } catch (e) { next(e); }
});

router.get("/:name/filter", async (req, res, next) => {
  try {
    const { model, policy, fields } = get(req.params.name);
    if (!model || !policy) return res.status(404).json({ message: "Unknown entity" });
    const scope = await readScope(req.params.name, policy, req.user);
    const where = { AND: [scope, parseWhere(req.query.where, fields)] };
    const rows = await model.findMany({
      where, orderBy: parseSort(req.query.sort, fields), take: parseLimit(req.query.limit), skip: parseSkip(req.query.skip),
    });
    res.json(rows.map((r) => shape(req.params.name, policy, req.user, r)));
  } catch (e) { next(e); }
});

router.get("/:name/:id", async (req, res, next) => {
  try {
    const { model, policy } = get(req.params.name);
    if (!model || !policy) return res.status(404).json({ message: "Unknown entity" });
    const scope = await readScope(req.params.name, policy, req.user);
    if (scope.id === "__none__") return res.status(403).json({ message: "Forbidden" });
    const record = await model.findFirst({ where: { AND: [{ id: req.params.id }, scope] } });
    if (!record) return res.status(404).json({ message: "Not found" });
    res.json(shape(req.params.name, policy, req.user, record));
  } catch (e) { next(e); }
});

router.post("/:name", async (req, res, next) => {
  try {
    const { model, policy, fields } = get(req.params.name);
    if (!model || !policy) return res.status(404).json({ message: "Unknown entity" });
    if (!canCreate(policy, req.user)) return res.status(403).json({ message: "Forbidden" });

    const data = { ...cleanBody(policy, req.user, req.body, fields), ...(policy.force ? policy.force(req.user) : {}) };
    if (fields.has("created_by")) data.created_by = req.user.email;

    if (req.params.name === "Message") delete data.photo_url; // Only verified uploads can attach files.
    // Messages, evidence and timeline entries linked to a case must belong to a case the user can access.
    if (req.params.name === "CaseUpdate" && !data.case_id) return res.status(400).json({ message: "case_id required" });
    if (["Message", "EvidenceVault", "CaseUpdate"].includes(req.params.name) && data.case_id) {
      if (!(await ensureCaseAccess(req.user, String(data.case_id)))) return res.status(403).json({ message: "Forbidden" });
    }
    if (req.params.name === "Case") {
      data.status = "received"; data.report_source = data.report_source || "report";
      data.department_id = await routeDepartment(prisma, data.incident_type);
      if (data.is_anonymous) { /* identity is hidden from staff views, see shape() */ }
    }
    // The change and its audit entry are saved together, or not at all.
    const created = ["AccessCode", "Resource", "ResponseUnit", "Department"].includes(req.params.name)
      ? await prisma.$transaction(async (tx) => {
          const row = await delegate(tx, req.params.name).create({ data });
          await audit(req, "create", req.params.name, row.id, { new_value: data }, tx);
          return row;
        })
      : req.params.name === "Notification" && data.recipient_email !== req.user.email
        // Staff may send a notification to someone else but not read that person's inbox, so the
        // row is written as server logic after canCreate() above has allowed it.
        ? await asSystem(() => model.create({ data }))
        : await model.create({ data });
    res.status(201).json(shape(req.params.name, policy, req.user, created));
  } catch (e) { next(e); }
});

router.put("/:name/:id", async (req, res, next) => {
  try {
    const { model, policy, fields } = get(req.params.name);
    if (!model || !policy) return res.status(404).json({ message: "Unknown entity" });
    const existing = await model.findUnique({ where: { id: req.params.id } });
    if (!existing) return res.status(404).json({ message: "Not found" });
    if (!(await canWrite(req.params.name, policy, req.user, existing))) return res.status(403).json({ message: "Forbidden" });

    let data = cleanBody(policy, req.user, req.body, fields);
    if (req.params.name === "Message") {
      delete data.photo_url;
      delete data.case_id;
    }
    // Linking a record to a different case requires access to that case.
    if ("case_id" in data && data.case_id !== existing.case_id) {
      if (!data.case_id || !(await ensureCaseAccess(req.user, String(data.case_id)))) return res.status(403).json({ message: "Forbidden" });
    }
    if (req.params.name === "User") {
      // Role / account changes: admin only, never self, and always logged.
      if (existing.id === req.user.id) delete data.role;
      for (const k of ["email", "password_hash", "google_id", "token_version", "email_verified", "phone_verified"]) delete data[k];
      if (data.role && data.role !== existing.role) data.token_version = (existing.token_version || 0) + 1;
    }
    const tracked = ["Case", "AccessCode", "Department", "Resource", "ResponseUnit"].includes(req.params.name) && isStaff(req.user);
    const updated = tracked
      ? await prisma.$transaction(async (tx) => {
          const row = await delegate(tx, req.params.name).update({ where: { id: req.params.id }, data });
          await audit(req, "update", req.params.name, existing.id, {
            related_case_id: req.params.name === "Case" ? existing.id : undefined,
            previous_value: Object.fromEntries(Object.keys(data).map((k) => [k, existing[k] ?? null])),
            new_value: data,
          }, tx);
          return row;
        })
      : await model.update({ where: { id: req.params.id }, data });
    // Someone whose role changed signs in again, so their session gets the new role's limits.
    if (req.params.name === "User" && data.token_version !== undefined) await revokeAllSessions(existing.id, "role_changed");
    res.json(shape(req.params.name, policy, req.user, updated));
  } catch (e) { next(e); }
});

router.delete("/:name/:id", async (req, res, next) => {
  try {
    const { model, policy } = get(req.params.name);
    if (!model || !policy) return res.status(404).json({ message: "Unknown entity" });
    const existing = await model.findUnique({ where: { id: req.params.id } });
    if (!existing) return res.status(404).json({ message: "Not found" });
    if (!(await canWrite(req.params.name, policy, req.user, existing))) return res.status(403).json({ message: "Forbidden" });
    if (req.params.name === "User" && existing.id === req.user.id) return res.status(400).json({ message: "Use account deletion instead" });
    if (isStaff(req.user)) {
      await prisma.$transaction(async (tx) => {
        await delegate(tx, req.params.name).delete({ where: { id: req.params.id } });
        await audit(req, "delete", req.params.name, existing.id, { previous_value: { name: existing.name ?? existing.case_id ?? null } }, tx);
      });
    } else await model.delete({ where: { id: req.params.id } });
    res.json({ id: req.params.id, deleted: true });
  } catch (e) { next(e); }
});

export default router;
export { models };
