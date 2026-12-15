import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { AlertCircle, CheckCircle2, WifiOff, Clock } from "lucide-react";
import { AUTH, AUTH_ERROR, STATE_RGB, rgba } from "@/lib/authTheme";
import { fade, spring, reducedFade } from "@/lib/motion";
import { formatClock } from "@/lib/useOtpFlow";

// Pieces around the code tiles. Colour is never the only signal: every state also has an icon
// and words. Messages are announced through one polite live region; errors use role="alert".
const WARNING = rgba(STATE_RGB.warning, 1);
const SUCCESS = rgba(STATE_RGB.success, 1);

export function CodeSentTo({ email }) {
  return (
    <p style={{ fontSize: "0.875rem", lineHeight: 1.5, color: "rgba(255,255,255,0.6)", margin: 0 }}>
      Code sent to<br />
      <span style={{ color: "#fff", fontWeight: 600, wordBreak: "break-all" }}>{email}</span>
    </p>
  );
}

/** "Code expires in 9:42"; switches to the warning colour under a minute. Display only. */
export function OtpCountdown({ flow }) {
  const { remaining, state } = flow;
  if (state === "expired" || state === "success") return null;
  const low = remaining < 60;
  return (
    <p style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: "0.375rem", fontSize: "0.8125rem", margin: 0, color: low ? WARNING : "rgba(255,255,255,0.6)", fontVariantNumeric: "tabular-nums" }}>
      <Clock size={14} aria-hidden="true" />
      Code expires in {formatClock(remaining)}
    </p>
  );
}

export function SpamHint({ flow }) {
  const reduce = useReducedMotion();
  return (
    <AnimatePresence>
      {flow.showSpamHint && !["success", "expired"].includes(flow.state) && (
        <motion.p initial={{ opacity: 0, y: reduce ? 0 : 4 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }}
          transition={reduce ? reducedFade : fade}
          style={{ fontSize: "0.8125rem", lineHeight: 1.5, color: "rgba(255,255,255,0.6)", margin: 0 }}>
          Can't find it? Check your spam or junk folder.
        </motion.p>
      )}
    </AnimatePresence>
  );
}

/** The message row for the current state, plus the live region. */
export function OtpStatus({ flow, onRetry }) {
  const reduce = useReducedMotion();
  const { state, message, sentNotice } = flow;
  let row = null;
  if (state === "error" || state === "form-error") {
    row = { key: "error", role: "alert", color: AUTH_ERROR, Icon: AlertCircle, text: message };
  } else if (state === "network-error") {
    row = { key: "network", role: "alert", color: WARNING, Icon: WifiOff, text: message, retry: true };
  } else if (state === "rate-limited") {
    row = { key: "limited", role: "alert", color: WARNING, Icon: Clock, text: message };
  } else if (state === "expired") {
    row = { key: "expired", role: "alert", color: WARNING, Icon: Clock, text: message };
  } else if (state === "success") {
    row = { key: "success", color: SUCCESS, Icon: CheckCircle2, text: "Code verified", big: true };
  } else if (sentNotice) {
    row = { key: "sent", color: SUCCESS, Icon: CheckCircle2, text: "New code sent" };
  }
  return (
    <>
      <span role="status" aria-live="polite" className="sr-only">{flow.announce}</span>
      <div style={{ minHeight: "1.75rem" }}>
        <AnimatePresence mode="wait" initial={false}>
          {row && (
            <motion.div key={row.key} role={row.role}
              initial={{ opacity: 0, y: reduce ? 0 : 4 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }}
              transition={reduce ? reducedFade : fade}
              style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: "0.5rem", color: row.color, fontSize: "0.875rem", fontWeight: 600, lineHeight: 1.4 }}>
              {row.big ? (
                <motion.span initial={reduce ? { opacity: 0 } : { scale: 0.6, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} transition={reduce ? reducedFade : spring} style={{ display: "flex" }}>
                  <row.Icon size={22} aria-hidden="true" />
                </motion.span>
              ) : <row.Icon size={16} aria-hidden="true" style={{ flexShrink: 0 }} />}
              <span>{row.text}</span>
              {row.retry && (
                <button type="button" onClick={onRetry} style={{ marginLeft: "0.25rem", color: "#fff", fontWeight: 700, background: "none", border: "none", cursor: "pointer", textDecoration: "underline", textUnderlineOffset: 3 }}>
                  Retry
                </button>
              )}
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </>
  );
}

/** Resend, with a 30 second cooldown after each send; emphasised when the code expired. */
export function OtpResend({ flow }) {
  const { state, cooldown, resendBlocked } = flow;
  const emphasise = state === "expired";
  const disabled = resendBlocked || cooldown > 0 || ["resending", "verifying", "success"].includes(state);
  const label = state === "resending" ? "Sending..." : cooldown > 0 ? `Resend in ${formatClock(cooldown)}` : emphasise ? "Send a new code" : "Resend";
  return (
    <p style={{ fontSize: "0.8125rem", color: "rgba(255,255,255,0.6)", margin: 0 }}>
      {emphasise ? null : <>Didn't receive it?{" "}</>}
      <motion.button type="button" onClick={flow.resend} disabled={disabled}
        whileTap={disabled ? undefined : { scale: 0.97 }}
        style={{
          color: disabled ? "rgba(255,255,255,0.4)" : emphasise ? "#fff" : AUTH.accent, fontWeight: 700, fontVariantNumeric: "tabular-nums",
          background: emphasise && !disabled ? AUTH.accent : "none", border: "none", cursor: disabled ? "default" : "pointer",
          padding: emphasise ? "0.5rem 1rem" : 0, borderRadius: emphasise ? "0.75rem" : 0, fontSize: emphasise ? "0.9375rem" : "inherit",
        }}>
        {label}
      </motion.button>
    </p>
  );
}

