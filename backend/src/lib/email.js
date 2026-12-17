// Transactional email delivery through Brevo's SMTP relay.
import nodemailer from "nodemailer";

let transporter = null;

function getTransporter() {
  if (transporter) return transporter;
  const host = process.env.SMTP_HOST || "smtp-relay.brevo.com";
  const port = Number(process.env.SMTP_PORT || 587);
  const user = process.env.BREVO_SMTP_LOGIN || process.env.SMTP_USER;
  const pass = process.env.BREVO_SMTP_KEY || process.env.SMTP_PASS;
  if (!user || !pass || !process.env.SMTP_FROM) {
    const missing = [
      !user && "BREVO_SMTP_LOGIN",
      !pass && "BREVO_SMTP_KEY",
      !process.env.SMTP_FROM && "SMTP_FROM",
    ].filter(Boolean);
    return { configurationError: `Email delivery is not configured. Set ${missing.join(", ")}.` };
  }

  transporter = nodemailer.createTransport({
    host,
    port,
    secure: port === 465,
    auth: { user, pass },
  });
  return transporter;
}

// Staff who registered with a phone number get a placeholder address on this reserved domain
// (".invalid" can never receive mail). Nothing is ever sent to it.
export const PLACEHOLDER_EMAIL_DOMAIN = "staff.beka.invalid";
export const isPlaceholderEmail = (email) => String(email || "").toLowerCase().endsWith(`@${PLACEHOLDER_EMAIL_DOMAIN}`);

export async function sendEmail({ to, subject, html, text }) {
  if (isPlaceholderEmail(to)) return { ok: false, skipped: true, error: "This account has no email address. It signs in with a phone number." };
  const t = getTransporter();
  if (t.configurationError) {
    console.error(`[email] ${t.configurationError}`);
    return { ok: false, error: t.configurationError, skipped: true };
  }
  try {
    const info = await t.sendMail({ from: process.env.SMTP_FROM, to, subject, html, text });
    return { ok: true, messageId: info.messageId };
  } catch (err) {
    const code = err.code || "SMTP_ERROR";
    console.error(`[email] delivery failed (${code}): ${err.message}`);
    return { ok: false, error: `Email delivery failed (${code}). Check Brevo SMTP credentials, sender verification, and account status.` };
  }
}

// ---------------------------------------------------------------------------
// Email templates
//
// Built the way email clients need: tables and inline styles only (no CSS classes, no web
// fonts, no scripts), 600 px wide, readable in dark mode, with a plain-text version for
// clients that do not show HTML. The logo is loaded from the website; if images are blocked
// the alt text "BEKA" is shown instead.
// ---------------------------------------------------------------------------
const BRAND = "#E8571D";
const INK = "#1F1A17";
const MUTED = "#6B625C";
const LINE = "#EDE7E3";
const SITE = process.env.PUBLIC_SITE_URL || "https://safe4all.online";
const APP = process.env.PUBLIC_APP_URL || "https://app.safe4all.online";
const LOGO = process.env.EMAIL_LOGO_URL || `${SITE}/icon-192.png`;
const FONT = "-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif";

const esc = (v) => String(v).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

function layout({ preheader, title, intro, code, note, warningTitle, warning, button }) {
  const digits = esc(code).split("").join("&#8202;"); // hair spaces: easy to read, still copies as one number
  return `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="light only"><meta name="supported-color-schemes" content="light only">
<title>${esc(title)}</title>
<style>@media only screen and (max-width:480px){.px{padding-left:24px!important;padding-right:24px!important}.code{font-size:30px!important;letter-spacing:6px!important;padding:18px 20px!important}}</style></head>
<body style="margin:0;padding:0;background:#F6F3F1;">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;color:transparent;">${esc(preheader)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:#F6F3F1;">
<tr><td align="center" style="padding:32px 16px;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:600px;background:#FFFFFF;border-radius:16px;">
    <tr><td class="px" style="padding:36px 40px 8px 40px;">
      <table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr>
        <td style="vertical-align:middle;"><img src="${LOGO}" width="44" height="44" alt="BEKA" style="display:block;border:0;border-radius:10px;"></td>
        <td style="vertical-align:middle;padding-left:12px;font-family:${FONT};font-size:20px;font-weight:800;letter-spacing:3px;color:${INK};">BEKA</td>
      </tr></table>
    </td></tr>
    <tr><td class="px" style="padding:24px 40px 0 40px;font-family:${FONT};">
      <h1 style="margin:0 0 12px 0;font-size:26px;line-height:1.25;font-weight:700;color:${INK};">${esc(title)}</h1>
      <p style="margin:0;font-size:16px;line-height:1.55;color:${INK};">${esc(intro)}</p>
    </td></tr>
    <tr><td class="px" style="padding:24px 40px 0 40px;">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border:1px solid ${LINE};border-radius:14px;">
        <tr><td class="code" style="padding:22px 28px;font-family:'SF Mono',Menlo,Consolas,'Courier New',monospace;font-size:36px;line-height:1;font-weight:700;letter-spacing:9px;white-space:nowrap;color:${BRAND};">${digits}</td></tr>
      </table>
    </td></tr>
    ${button ? `<tr><td class="px" style="padding:24px 40px 0 40px;">
      <table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr>
        <td style="background:${BRAND};border-radius:10px;"><a href="${esc(button.url)}" style="display:inline-block;padding:14px 26px;font-family:${FONT};font-size:16px;font-weight:700;color:#FFFFFF;text-decoration:none;border-radius:10px;">${esc(button.label)}</a></td>
      </tr></table>
    </td></tr>` : ""}
    <tr><td class="px" style="padding:20px 40px 0 40px;font-family:${FONT};font-size:15px;line-height:1.55;color:${INK};">
      Please never share this code with anyone. BEKA staff will never ask you for it.
      <p style="margin:12px 0 0 0;font-size:14px;color:${MUTED};"><strong style="color:${MUTED};">Note:</strong> ${esc(note)}</p>
    </td></tr>
    <tr><td class="px" style="padding:24px 40px 0 40px;">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:#F6F3F1;border-radius:12px;">
        <tr><td style="padding:16px 20px;font-family:${FONT};font-size:14px;line-height:1.55;color:${INK};">
          <strong>${esc(warningTitle)}</strong> ${esc(warning)}
        </td></tr>
      </table>
    </td></tr>
    <tr><td class="px" style="padding:32px 40px 0 40px;"><div style="border-top:1px solid ${LINE};font-size:0;line-height:0;">&nbsp;</div></td></tr>
    <tr><td class="px" style="padding:20px 40px 36px 40px;font-family:${FONT};font-size:12px;line-height:1.6;color:${MUTED};">
      You received this email because this address was used to sign in to BEKA. This is an automatic message; replies are not read.<br>
      <a href="${SITE}" style="color:${MUTED};text-decoration:underline;">safe4all.online</a> &nbsp;·&nbsp;
      <a href="${SITE}/privacy" style="color:${MUTED};text-decoration:underline;">Privacy</a><br>
      Need help now? Call <strong style="color:${MUTED};">991</strong> (police), <strong style="color:${MUTED};">933</strong> (Lifeline, free) or <strong style="color:${MUTED};">116</strong> (Childline, free).
    </td></tr>
  </table>
</td></tr></table>
</body></html>`;
}

function textVersion({ title, intro, code, note, warningTitle, warning, button }) {
  return `BEKA\n\n${title}\n\n${intro}\n\n    ${code}\n\n${button ? `${button.label}: ${button.url}\n\n` : ""}Please never share this code with anyone. BEKA staff will never ask you for it.\nNote: ${note}\n\n${warningTitle} ${warning}\n\n--\nYou received this email because this address was used to sign in to BEKA.\n${SITE}\nNeed help now? Call 991 (police), 933 (Lifeline, free) or 116 (Childline, free).\n`;
}

const TEMPLATES = {
  verify: (code) => ({
    subject: `${code} is your BEKA verification code`,
    preheader: "Enter this code in the app to confirm your email address.",
    title: "Here is your verification code:",
    intro: "Enter this code in BEKA to confirm your email address.",
    code, note: "The code will expire in 10 minutes.",
    warningTitle: "Didn't create an account?", warning: "Someone may have entered your email address by mistake. You can ignore this email.",
  }),
  signIn: (code) => ({
    subject: `${code} is your BEKA sign-in code`,
    preheader: "Your administrator sign-in code.",
    title: "Here is your sign-in code:",
    intro: "Enter this code to finish signing in to the BEKA console.",
    code, note: "The code will expire in 10 minutes and works once.",
    warningTitle: "Didn't try to sign in?", warning: "Someone may know your password. Change it now from the console's sign-in page (Forgot password) and tell your super admin.",
  }),
  reset: (code) => ({
    subject: `${code} is your BEKA password reset code`,
    preheader: "Use this code to choose a new password.",
    title: "Reset your password",
    intro: "Use this code to choose a new password. Every device signed in to your account will be signed out.",
    code, note: "The code will expire in 15 minutes.",
    warningTitle: "Didn't ask to reset your password?", warning: "You can ignore this email; your password has not changed. If this keeps happening, contact BEKA support.",
  }),
  staffSetup: (code, { email } = {}) => ({
    subject: "Your BEKA staff account is ready",
    preheader: "Use this one-time code to set your password.",
    title: "Welcome to the BEKA team",
    intro: "An administrator created a staff account for you. Use this one-time code to set your password.",
    code, note: "The code will expire in 24 hours.",
    button: { label: "Set your password", url: `${APP}/beka/reset-password${email ? `?email=${encodeURIComponent(email)}` : ""}` },
    warningTitle: "Not expecting this?", warning: "Contact your administrator before using the code.",
  }),
};

/** Ready-to-send email for a code: { subject, html, text }. */
export function codeEmail(kind, code, extra) {
  const t = TEMPLATES[kind](String(code), extra);
  return { subject: t.subject, html: layout(t), text: textVersion(t) };
}

// Older names, kept so nothing else has to change.
export const otpEmailHtml = (code) => codeEmail("verify", code).html;
export const passwordResetEmailHtml = (code) => codeEmail("reset", code).html;
export const staffSetupEmailHtml = (code) => codeEmail("staffSetup", code).html;

// A plain notice (no code): a title, a sentence, a list of details and an optional button.
// Used for messages to the BEKA staff-approvals inbox.
export function noticeEmail({ subject, title, intro, rows = [], button }) {
  const tr = rows.map(([k, v]) => `<tr><td style="padding:6px 16px 6px 0;font-family:${FONT};font-size:14px;color:${MUTED};white-space:nowrap;vertical-align:top;">${esc(k)}</td><td style="padding:6px 0;font-family:${FONT};font-size:14px;color:${INK};">${esc(v ?? "—")}</td></tr>`).join("");
  const html = `<!DOCTYPE html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(subject)}</title></head>
<body style="margin:0;padding:0;background:#F6F3F1;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#F6F3F1;"><tr><td align="center" style="padding:32px 12px;">
  <table role="presentation" width="600" cellpadding="0" cellspacing="0" style="max-width:600px;width:100%;background:#FFFFFF;border:1px solid ${LINE};border-radius:16px;">
    <tr><td style="padding:32px 40px 0 40px;"><img src="${esc(LOGO)}" width="40" height="40" alt="BEKA" style="display:block;border:0;border-radius:10px;"></td></tr>
    <tr><td style="padding:20px 40px 0 40px;font-family:${FONT};font-size:22px;line-height:1.3;font-weight:700;color:${INK};">${esc(title)}</td></tr>
    <tr><td style="padding:12px 40px 0 40px;font-family:${FONT};font-size:15px;line-height:1.55;color:${INK};">${esc(intro)}</td></tr>
    ${tr ? `<tr><td style="padding:16px 40px 0 40px;"><table role="presentation" cellpadding="0" cellspacing="0">${tr}</table></td></tr>` : ""}
    ${button ? `<tr><td style="padding:24px 40px 0 40px;"><table role="presentation" cellpadding="0" cellspacing="0"><tr><td style="background:${BRAND};border-radius:10px;"><a href="${esc(button.url)}" style="display:inline-block;padding:14px 26px;font-family:${FONT};font-size:16px;font-weight:700;color:#FFFFFF;text-decoration:none;border-radius:10px;">${esc(button.label)}</a></td></tr></table></td></tr>` : ""}
    <tr><td style="padding:28px 40px 32px 40px;font-family:${FONT};font-size:12px;line-height:1.5;color:${MUTED};">Sent to the BEKA staff-approvals inbox. ${esc(SITE)}</td></tr>
  </table>
</td></tr></table></body></html>`;
  const text = `BEKA\n\n${title}\n\n${intro}\n\n${rows.map(([k, v]) => `${k}: ${v ?? "—"}`).join("\n")}\n${button ? `\n${button.label}: ${button.url}\n` : ""}\n--\nSent to the BEKA staff-approvals inbox. ${SITE}\n`;
  return { subject, html, text };
}
