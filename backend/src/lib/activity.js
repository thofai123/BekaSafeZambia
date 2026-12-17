// Staff activity: sign-ins, failed sign-in attempts, sign-outs and going on or off duty.
//
// Each event is a row in the audit log, so it is written by the server and nobody can change it.
// Only staff are recorded (survivors' sign-ins are nobody else's business). Recording never
// blocks or fails the sign-in itself: a failure to write is logged and the request carries on.
//
//   sign_in           actor = the staff member     new_value: { method, client, device, ip }
//   sign_in_failed    entity = the staff account   new_value: { reason, method, client, device, ip }
//                     (actor left empty: whoever tried may not be that person)
//   sign_out          actor = the staff member     new_value: { client, device }
//   duty_on/duty_off  actor = the staff member
import { audit } from "./audit.js";
import { asSystem } from "../db.js";
import { STAFF_ROLES } from "./rbac.js";
import { clientOf } from "./authTransport.js";

export const ACTIVITY_ACTIONS = ["sign_in", "sign_in_failed", "sign_out", "duty_on", "duty_off"];
const isStaff = (u) => !!u && STAFF_ROLES.includes(u.role);
const ipOf = (req) => req.ip || req.socket?.remoteAddress || null;

// "Chrome on Windows", "BEKA app on Android"… from the browser's user agent.
export function describeAgent(ua) {
  const s = String(ua || "");
  const os = /Android/i.test(s) ? "Android" : /iPhone|iPad/i.test(s) ? "iPhone" : /Windows/i.test(s) ? "Windows" : /Mac OS/i.test(s) ? "Mac" : /Linux/i.test(s) ? "Linux" : null;
  const app = /Edg\//.test(s) ? "Edge" : /Chrome\//.test(s) ? "Chrome" : /Firefox\//.test(s) ? "Firefox" : /Safari\//.test(s) ? "Safari" : /okhttp|Expo|BEKA/i.test(s) ? "BEKA app" : null;
  return [app, os].filter(Boolean).join(" on ") || "Unknown device";
}
const where = (req) => ({ client: clientOf(req), device: describeAgent(req.get?.("user-agent")), ip: ipOf(req) });

// The audit helper takes the acting person from req.user. Sign-in happens before there is one.
const as = (req, user) => ({ ...req, user: user ? { id: user.id, email: user.email, role: user.role } : null });
const write = (fn) => asSystem(fn).catch((e) => console.error(`[activity] not recorded: ${e.message}`));

export const recordSignIn = (req, user, method) =>
  isStaff(user) ? write(() => audit(as(req, user), "sign_in", "User", user.id, { new_value: { method, ...where(req) } })) : Promise.resolve();

export const recordFailedSignIn = (req, user, reason, method) =>
  isStaff(user) ? write(() => audit(as(req, null), "sign_in_failed", "User", user.id, { new_value: { reason, method, ...where(req) } })) : Promise.resolve();

export const recordSignOut = (req, user) =>
  isStaff(user) ? write(() => audit(as(req, user), "sign_out", "User", user.id, { new_value: { client: clientOf(req), device: describeAgent(req.get?.("user-agent")) } })) : Promise.resolve();

export const recordDuty = (req, user, onDuty) =>
  isStaff(user) ? write(() => audit(as(req, user), onDuty ? "duty_on" : "duty_off", "User", user.id)) : Promise.resolve();
