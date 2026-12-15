import { prisma } from "../db.js";

// Server-side audit trail. Written by the backend, so users cannot forge it.
// Pass a transaction client as `db` to make the log entry part of the same all-or-nothing change.
// Inside a transaction a failure is NOT swallowed: if the audit row cannot be written, the change is rolled back.
export async function audit(req, action_type, entity_type, entity_id, extra = {}, db = prisma) {
  const row = {
    data: {
      actor_id: req.user?.id || null,
      actor_email: req.user?.email || null,
      actor_role: req.user?.role || null,
      action_type,
      entity_type,
      entity_id: String(entity_id ?? ""),
      related_case_id: extra.related_case_id || null,
      previous_value: extra.previous_value ?? undefined,
      new_value: extra.new_value ?? undefined,
      timestamp: new Date().toISOString(),
      created_by: req.user?.email || "system",
    },
  };
  // createMany writes without reading the row back: the audit trail is append-only and only a
  // super admin may read it (database row-level security), so the writer must not need to.
  const write = (client) => client.auditLog.createMany({ data: [row.data] });
  if (db !== prisma) return write(db);
  try { return await write(prisma); } catch (e) { console.error("[audit] failed:", e.message); }
}
