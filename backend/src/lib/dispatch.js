import { prisma, asSystem } from "../db.js";
import { sendSms } from "./sms.js";
import { pushToEmails } from "./push.js";

// Tell all staff about something urgent: in-app row + push + (for panics) SMS.
// If a departmentId is given, only that department's staff, super admins and staff with no department are told.
// Runs as trusted server logic: a survivor's HELP press must be able to notify officers.
export function alertStaff(opts) {
  return asSystem(() => alertStaffNow(opts));
}

async function alertStaffNow({ title, body, type, relatedCaseId, departmentId = null, urgent = false, sms = false }) {
  const staff = await prisma.user.findMany({
    where: {
      role: { in: ["super_admin", "admin", "responder"] }, deleted_at: null, suspended: false,
      ...(departmentId ? { OR: [{ department_id: departmentId }, { department_id: null }, { role: "super_admin" }] } : {}),
    },
  });
  await Promise.all(staff.map((s) =>
    prisma.notification.create({ data: { recipient_email: s.email, title, body, type, related_case_id: relatedCaseId || null, created_by: "system" } }).catch(() => {}),
  ));
  const push = await pushToEmails(staff.filter((s) => s.notify_push).map((s) => s.email), {
    title, body, urgent, data: { type, case_id: relatedCaseId || null },
  });
  let smsSent = 0;
  if (sms) {
    const targets = staff.filter((s) => s.phone && s.phone_verified && s.notify_sms);
    const results = await Promise.all(targets.map((s) => sendSms(s.phone, `${title}: ${body}`.slice(0, 300)).catch(() => ({ ok: false }))));
    smsSent = results.filter((r) => r.ok).length;
  }
  return { staff: staff.length, push: push.sent, sms: smsSent };
}
