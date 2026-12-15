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
  // Step 1 checks the code. Step 2 asks for the new password; the code is sent again with it,
  // so the password can't be changed without it.
  const [verified, setVerified] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [localError, setLocalError] = useState("");
  const [saving, setSaving] = useState(false);
  const [codeLost, setCodeLost] = useState(false);

  const flow = useOtpFlow({
    ttlSeconds: RESET_TTL_S,
    verify: (code) => apiClient.auth.verifyResetCode({ email, resetToken: code }),
    resend: () => apiClient.auth.resetPasswordRequest(email),
    onSuccess: () => setVerified(flow.code),
  });

  const save = async (e) => {
    e.preventDefault();
    if (newPassword !== confirmPassword) { setLocalError("Passwords do not match"); return; }
    setLocalError("");
    setSaving(true);
    try {
      await apiClient.auth.resetPassword({ email, resetToken: verified, newPassword });
      window.location.href = "/beka/login";
    } catch (err) {
      setSaving(false);
      if (err?.data?.code === "weak_password") { setLocalError(err.message); return; }
      // The code ran out, or a newer code replaced it, while the password was being chosen.
      if (err?.status === 400 || err?.status === 429) { setCodeLost(true); return; }
      setLocalError(err?.message || "We couldn't save your new password. Try again.");
    }
  };

  const errorLine = (
    <AnimatePresence initial={false}>
      {localError && (
        <motion.p role="alert" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={reduce ? reducedFade : fade}
          style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: "0.5rem", color: AUTH_ERROR, fontSize: "0.875rem", fontWeight: 600, margin: "0 0 0.5rem" }}>
          <AlertCircle size={16} aria-hidden="true" />{localError}
        </motion.p>
      )}
    </AnimatePresence>
  );

  if (verified) {
    return (
      <DarkAuthShell title="New password" subtitle="Code confirmed. Choose a new password"
        backdrop={<IridescentBackdrop progress={6} sweepKey={flow.successKey} />}>
        <div className="beka-glass otp-card" data-dark style={{ ...darkGlassCard, marginTop: "0.5rem" }}>
          <form onSubmit={save} noValidate>
            <AuthField id="password" label="New password" secret autoComplete="new-password" placeholder="••••••••"
              value={newPassword} onChange={(v) => { setNewPassword(v); setLocalError(""); }} />
            <AuthField id="confirm" label="Confirm new password" secret autoComplete="new-password" placeholder="••••••••"
              value={confirmPassword} onChange={(v) => { setConfirmPassword(v); setLocalError(""); }} />
            {errorLine}
            {codeLost && (
              <p role="alert" style={{ color: AUTH_ERROR, fontSize: "0.875rem", fontWeight: 600, textAlign: "center", margin: "0 0 0.75rem" }}>
                This code is no longer valid.{" "}
                <Link to="/beka/forgot-password" style={{ color: AUTH.accent }}>Request a new code</Link>
              </p>
            )}
            <PillButton type="submit" loading={saving} disabled={!newPassword || !confirmPassword}
              label="Set new password" busyLabel="Saving" style={{ marginTop: "0.5rem" }}>
              Set new password
            </PillButton>
          </form>
        </div>
      </DarkAuthShell>
    );
  }

  return (
    <DarkAuthShell title="Check your email" subtitle="Enter the code we sent you"
      backdrop={<IridescentBackdrop progress={flow.code.length} sweepKey={flow.successKey} />}>
      <div className="beka-glass otp-card" data-dark style={{ ...darkGlassCard, textAlign: "center", marginTop: "0.5rem" }}>
        <CodeSentTo email={email} />
        <p style={{ margin: "0.375rem 0 1.25rem", fontSize: "0.8125rem" }}>
          <Link to="/beka/forgot-password" style={{ color: AUTH.accent, fontWeight: 600 }}>Use a different email</Link>
        </p>
        <form onSubmit={(e) => { e.preventDefault(); flow.submit(); }} noValidate>
          <OtpTiles value={flow.code} onChange={flow.setCode} state={flow.state} errorKey={flow.errorKey}
            focusKey={flow.focusKey} disabled={flow.inputDisabled} />
          <div style={{ display: "grid", gap: "0.5rem", margin: "0.875rem 0 1.25rem" }}>
            <OtpCountdown flow={flow} />
            <SpamHint flow={flow} />
          </div>
          <OtpStatus flow={flow} onRetry={flow.retry} />
          <PillButton type="submit" loading={flow.state === "verifying" || flow.state === "success"}
            disabled={!flow.canSubmit} label="Verify code" busyLabel={flow.state === "success" ? "" : "Checking the code"} style={{ marginTop: "0.5rem" }}>
            Verify code
          </PillButton>
        </form>
        <div style={{ marginTop: "1.25rem" }}><OtpResend flow={flow} /></div>
      </div>
    </DarkAuthShell>
  );
}
