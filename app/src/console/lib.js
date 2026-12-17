import { apiClient } from "@/api/client";

export const STAFF = ["super_admin", "admin", "responder"];
export const isStaff = (u) => !!u && STAFF.includes(u.role);
export const isAdminRole = (u) => !!u && (u.role === "admin" || u.role === "super_admin");
export const isSuperRole = (u) => !!u && u.role === "super_admin";
// Staff who registered with a phone number have a placeholder email that can't receive mail.
export const hasRealEmail = (u) => !!u?.email && !/@staff\.beka\.invalid$/i.test(u.email);
export const contactLine = (u) => [hasRealEmail(u) ? u.email : null, u?.login_phone].filter(Boolean).join(" · ") || "—";
export const roleLabel = (r) => ({ super_admin: "Super admin", admin: "Administrator", responder: "Responder" }[r] || "Survivor");

export const fn = (name, body) => apiClient.functions.invoke(name, body).then((r) => r.data);
export const ent = (name) => apiClient.entities[name];

export const STATUS = {
  received: ["Received", "bg-sky-500"], reported: ["Reported", "bg-sky-500"], dispatched: ["Dispatched", "bg-orange-500"],
  assigned: ["Assigned", "bg-violet-500"], acknowledged: ["Acknowledged", "bg-orange-500"], in_progress: ["In progress", "bg-orange-500"],
  escalated: ["Escalated", "bg-red-500"], resolved: ["Resolved", "bg-emerald-500"], closed: ["Closed", "bg-zinc-400"], failed: ["Failed", "bg-zinc-400"],
};
export const RISK = { low: ["Low", "bg-emerald-500"], medium: ["Medium", "bg-amber-500"], high: ["High", "bg-orange-500"], critical: ["Critical", "bg-red-500"] };
export const OPEN = ["received", "reported", "dispatched", "assigned", "acknowledged", "in_progress", "escalated"];
export const TYPE_LABEL = {
  physical_violence: "Physical violence", sexual_violence: "Sexual violence", emotional_abuse: "Emotional abuse", economic_abuse: "Economic abuse",
  stalking: "Stalking", trafficking: "Trafficking", forced_marriage: "Forced marriage", other: "Other / panic alert", online_abuse: "Online abuse", child_abuse: "Child abuse",
};

export function ago(d) {
  if (!d) return "";
  const s = Math.max(1, Math.round((Date.now() - new Date(d).getTime()) / 1000));
  if (s < 60) return "just now"; if (s < 3600) return `${Math.round(s / 60)} min ago`;
  if (s < 86400) return `${Math.round(s / 3600)} h ago`; return `${Math.round(s / 86400)} d ago`;
}
export const when = (d) => (d ? new Date(d).toLocaleString([], { dateStyle: "medium", timeStyle: "short" }) : "—");
export const mapsLink = (c) => (c?.location_lat != null && c?.location_lng != null ? `https://www.google.com/maps?q=${c.location_lat},${c.location_lng}` : null);
export const errText = (e) => e?.data?.error || e?.data?.message || e?.message || "Something went wrong";
