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

export async function sendEmail({ to, subject, html, text }) {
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

export function passwordResetEmailHtml(code) {
  return `
    <div style="font-family: sans-serif; max-width: 480px; margin: 0 auto;">
      <h2 style="color: #E84B1D;">BEKA — Password Reset</h2>
      <p>Your password reset code is:</p>
      <p style="font-size: 28px; font-weight: 700; letter-spacing: 4px;">${code}</p>
      <p style="color: #666; font-size: 13px;">This code expires in 15 minutes. If you didn't request this, you can ignore this email.</p>
    </div>
  `;
}

export function staffSetupEmailHtml(code) {
  return `
    <div style="font-family: sans-serif; max-width: 480px; margin: 0 auto;">
      <h2 style="color: #E84B1D;">BEKA — Staff account setup</h2>
      <p>Your one-time setup code is:</p>
      <p style="font-size: 28px; font-weight: 700; letter-spacing: 4px;">${code}</p>
      <p style="color: #666; font-size: 13px;">This code expires in 24 hours. If you did not expect this invitation, contact your administrator.</p>
    </div>
  `;
}

export function otpEmailHtml(code) {
  return `
    <div style="font-family: sans-serif; max-width: 480px; margin: 0 auto;">
      <h2 style="color: #E84B1D;">BEKA — Verify your email</h2>
      <p>Your verification code is:</p>
      <p style="font-size: 28px; font-weight: 700; letter-spacing: 4px;">${code}</p>
      <p style="color: #666; font-size: 13px;">This code expires in 10 minutes.</p>
    </div>
  `;
}
