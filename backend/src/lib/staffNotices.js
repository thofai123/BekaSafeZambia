// Messages about staff accounts: the BEKA staff-approvals inbox, the super admins' in-app
// notifications, and SMS to the staff member. None of these ever blocks the change itself:
// a failed delivery is logged and the account change stands.
import { prisma, asSystem } from "../db.js";
import { sendEmail, noticeEmail, isPlaceholderEmail } from "./email.js";
import { sendSms, SMS_TYPE } from "./sms.js";

export const approvalsInbox = () => (process.env.STAFF_APPROVALS_EMAIL || "bekaforall@gmail.com").trim();
const APP = process.env.PUBLIC_APP_URL || "https://app.safe4all.online";
const ROLE = { responder: "Responder", admin: "Administrator", super_admin: "Super admin" };
const roleName = (r) => ROLE[r] || r || "—";

const KINDS = {
  requested: (u) => ({
    subject: `Staff registration waiting for approval: ${u.full_name}`,
    title: "New staff registration",
    intro: `${u.full_name} registered as BEKA staff and verified their phone number. The account can't be used until a super admin approves it.`,
    button: { label: "Review in the staff console", url: `${APP}/console/people` },
  }),
  approved: (u) => ({ subject: `Staff account approved: ${u.full_name}`, title: "Staff account approved", intro: `${u.full_name} can now sign in to BEKA.` }),
  rejected: (u) => ({ subject: `Staff registration declined: ${u.full_name}`, title: "Staff registration declined", intro: `The registration of ${u.full_name} was not approved.` }),
  suspended: (u) => ({ subject: `Staff account suspended: ${u.full_name || u.email}`, title: "Staff account suspended", intro: `${u.full_name || "This staff member"} was suspended and signed out of every device.` }),
  restored: (u) => ({ subject: `Staff access restored: ${u.full_name || u.email}`, title: "Staff access restored", intro: `${u.full_name || "This staff member"} can sign in again.` }),
};

// Copy of a staff-account event to the BEKA staff-approvals inbox.
export async function tellApprovalsInbox(kind, user, { by, department, note } = {}) {
  try {
    const t = KINDS[kind](user);
    const rows = [
      ["Name", user.full_name],
      ["Phone", user.login_phone || user.phone],
      ...(isPlaceholderEmail(user.email) ? [] : [["Email", user.email]]),
      [kind === "requested" ? "Role requested" : "Role", roleName(kind === "requested" ? user.requested_role : user.role)],
      ["Station", user.requested_station],
      ...(department ? [["Department", department]] : []),
      ...(by ? [["Decided by", by]] : []),
      ...(note ? [["Note", note]] : []),
      ["When", new Date().toLocaleString("en-GB", { timeZone: "Africa/Lusaka", dateStyle: "medium", timeStyle: "short" })],
    ];
    const r = await sendEmail({ to: approvalsInbox(), ...noticeEmail({ ...t, rows }) });
    if (!r.ok) console.error(`[staff] approvals inbox not emailed (${kind}): ${r.error || "unknown error"}`);
    return r;
  } catch (e) {
    console.error(`[staff] approvals inbox not emailed (${kind}): ${e.message}`);
    return { ok: false };
  }
}

// In-app notification for every active super admin.
export async function notifySuperAdmins(title, body) {
  try {
    await asSystem(async () => {
      const admins = await prisma.user.findMany({ where: { role: "super_admin", suspended: false, deleted_at: null }, select: { email: true } });
      if (admins.length) await prisma.notification.createMany({ data: admins.map((a) => ({ recipient_email: a.email, title, body, type: "system", created_by: "system" })) });
    });
  } catch (e) { console.error(`[staff] super admins not notified: ${e.message}`); }
}

// A one-time code by SMS. Without SMS credentials outside production the code is printed to the
// server log instead, so the flow can be tried locally. Production never logs codes.
export async function smsCode(phone, code, purpose) {
  const text = {
    register: `BEKA: ${code} is your code to verify your phone for BEKA staff registration. It expires in 10 minutes. Never share it.`,
    login: `BEKA: ${code} is your staff sign-in code. It expires in 10 minutes. Never share it. If you didn't try to sign in, tell your administrator.`,
    reset: `BEKA: ${code} is your code to reset your staff password. It expires in 15 minutes. Never share it.`,
    link: `BEKA: ${code} is your code to add this phone to your BEKA staff account. It expires in 10 minutes. Never share it.`,
  }[purpose];
  const r = await sendSms(phone, text, SMS_TYPE.otp);
  if (!r.ok && r.skipped && process.env.NODE_ENV !== "production") {
    console.info(`[sms] development only, not sent: ${purpose} code ${code} for ${phone}`);
    return { ok: true, devOnly: true };
  }
  return r;
}

export async function smsDecision(phone, approved) {
  const text = approved
    ? `BEKA: Your staff account has been approved. Sign in at ${APP.replace(/^https?:\/\//, "")}/console/login with your phone number and password.`
    : "BEKA: Your staff registration was not approved. Contact BEKA if you think this is a mistake.";
  return sendSms(phone, text).catch(() => ({ ok: false }));
}
