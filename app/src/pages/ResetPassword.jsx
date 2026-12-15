import React, { useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { AlertCircle } from "lucide-react";
import { apiClient } from "@/api/client";
import DarkAuthShell, { AuthField, darkGlassCard } from "@/components/DarkAuthShell";
import IridescentBackdrop from "@/components/IridescentBackdrop";
import OtpTiles from "@/components/OtpTiles";
import PillButton from "@/components/PillButton";
import { CodeSentTo, OtpCountdown, OtpResend, OtpStatus, SpamHint } from "@/components/OtpParts";
import { AUTH, AUTH_ERROR } from "@/lib/authTheme";
import { fade, reducedFade } from "@/lib/motion";
import { useOtpFlow } from "@/lib/useOtpFlow";

// Reset codes last 15 minutes (the server is the authority; the countdown is display only).
// Staff invitations use this same page.
const RESET_TTL_S = 15 * 60;

export default function ResetPassword() {
  const [searchParams] = useSearchParams();
  const email = searchParams.get("email") || "";
  if (!email) {
    return (
      <DarkAuthShell title="Invalid reset link" subtitle="The email address is missing">
        <p style={{ color: "rgba(255,255,255,0.7)", fontSize: "0.9375rem", lineHeight: 1.5, textAlign: "center", marginTop: "0.5rem" }}>
          Enter your email address to request a new password reset code.
        </p>
        <p style={{ textAlign: "center", marginTop: "1.25rem" }}>
          <Link to="/beka/forgot-password" style={{ color: AUTH.accent, fontWeight: 700 }}>Request a new code</Link>
        </p>
      </DarkAuthShell>
    );
  }
  return <ResetForm email={email} />;
}

function ResetForm({ email }) {
  const reduce = useReducedMotion();
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [localError, setLocalError] = useState("");

  const flow = useOtpFlow({
    ttlSeconds: RESET_TTL_S,
    verify: (code) => apiClient.auth.resetPassword({ email, resetToken: code, newPassword }),
    resend: () => apiClient.auth.resetPasswordRequest(email),
    onSuccess: () => { window.location.href = "/beka/login"; },
  });

  const submit = (e) => {
    e.preventDefault();
    if (newPassword !== confirmPassword) { setLocalError("Passwords do not match"); return; }
    setLocalError("");
    flow.submit();
  };

  return (
    <DarkAuthShell title="New password" subtitle="Enter the code and choose a new password"
      backdrop={<IridescentBackdrop progress={flow.code.length} sweepKey={flow.successKey} />}>
      <div className="beka-glass otp-card" data-dark style={{ ...darkGlassCard, textAlign: "center", marginTop: "0.5rem" }}>
        <CodeSentTo email={email} />
        <p style={{ margin: "0.375rem 0 1.25rem", fontSize: "0.8125rem" }}>
          <Link to="/beka/forgot-password" style={{ color: AUTH.accent, fontWeight: 600 }}>Use a different email</Link>
        </p>
        <form onSubmit={submit} noValidate>
          <OtpTiles value={flow.code} onChange={flow.setCode} state={flow.state} errorKey={flow.errorKey}
            focusKey={flow.focusKey} disabled={flow.inputDisabled} />
          <div style={{ display: "grid", gap: "0.5rem", margin: "0.875rem 0 1.25rem" }}>
            <OtpCountdown flow={flow} />
            <SpamHint flow={flow} />
          </div>
          <div style={{ textAlign: "left" }}>
            <AuthField id="password" label="New password" secret autoComplete="new-password" placeholder="••••••••"
              value={newPassword} onChange={(v) => { setNewPassword(v); setLocalError(""); }} />
            <AuthField id="confirm" label="Confirm new password" secret autoComplete="new-password" placeholder="••••••••"
              value={confirmPassword} onChange={(v) => { setConfirmPassword(v); setLocalError(""); }} />
          </div>
          <AnimatePresence initial={false}>
            {localError && (
              <motion.p role="alert" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={reduce ? reducedFade : fade}
                style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: "0.5rem", color: AUTH_ERROR, fontSize: "0.875rem", fontWeight: 600, margin: "0 0 0.5rem" }}>
                <AlertCircle size={16} aria-hidden="true" />{localError}
              </motion.p>
            )}
          </AnimatePresence>
          <OtpStatus flow={flow} onRetry={flow.retry} />
          <PillButton type="submit" loading={flow.state === "verifying" || flow.state === "success"}
            disabled={!flow.canSubmit || !newPassword || !confirmPassword}
            label="Set new password" busyLabel={flow.state === "success" ? "" : "Checking the code"} style={{ marginTop: "0.5rem" }}>
            Set new password
          </PillButton>
        </form>
        <div style={{ marginTop: "1.25rem" }}><OtpResend flow={flow} /></div>
      </div>
    </DarkAuthShell>
  );
}
