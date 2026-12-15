import React, { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { AlertCircle, ArrowLeft } from "lucide-react";
import { apiClient } from "@/api/client";
import DarkAuthShell, { AuthField } from "@/components/DarkAuthShell";
import PillButton from "@/components/PillButton";
import { AUTH, AUTH_ERROR } from "@/lib/authTheme";
import { fade, reducedFade } from "@/lib/motion";

export default function ForgotPassword() {
  const [email, setEmail] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [fails, setFails] = useState(0);
  const navigate = useNavigate();
  const reduce = useReducedMotion();

  const handleSubmit = async (e) => {
    e.preventDefault();
    setLoading(true);
    setError("");
    try {
      await apiClient.auth.resetPasswordRequest(email);
      navigate(`/beka/reset-password?email=${encodeURIComponent(email)}`);
    } catch (err) {
      setError(err.message || "We couldn't send your reset code. Please try again shortly.");
      setFails((n) => n + 1);
    } finally {
      setLoading(false);
    }
  };

  return (
    <DarkAuthShell title="Reset password" subtitle="We'll email you a 6-digit code">
      <h2 style={{ color: "#fff", fontWeight: 700, fontSize: "1.25rem", letterSpacing: "-0.02em", lineHeight: 1.2, marginBottom: "0.25rem" }}>Forgot your password?</h2>
      <p style={{ color: "rgba(255,255,255,0.6)", fontSize: "0.875rem", lineHeight: 1.5, marginBottom: "1.5rem" }}>
        Enter the email you signed up with and we'll send you a code.
      </p>
      <form onSubmit={handleSubmit}>
        <AuthField id="email" label="Email address" type="email" autoComplete="email" autoFocus
          placeholder="you@example.com" value={email} onChange={(v) => { setEmail(v); setError(""); }} />
        <AnimatePresence initial={false}>
          {error && (
            <motion.p role="alert" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={reduce ? reducedFade : fade}
              style={{ display: "flex", alignItems: "center", gap: "0.5rem", color: AUTH_ERROR, fontSize: "0.8125rem", fontWeight: 600, margin: "0 0 0.75rem" }}>
              <AlertCircle size={16} aria-hidden="true" />{error}
            </motion.p>
          )}
        </AnimatePresence>
        <PillButton type="submit" loading={loading} shake={fails} disabled={!email} label="Send reset code" busyLabel="Sending">
          Send reset code
        </PillButton>
      </form>
      <p style={{ textAlign: "center", fontSize: "0.8125rem", marginTop: "1.25rem" }}>
        <Link to="/beka/login" style={{ color: AUTH.accent, fontWeight: 600, display: "inline-flex", alignItems: "center", gap: "0.25rem" }}>
          <ArrowLeft size={14} aria-hidden="true" />Back to log in
        </Link>
      </p>
    </DarkAuthShell>
  );
}
