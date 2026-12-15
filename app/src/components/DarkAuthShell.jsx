import { useState } from "react";
import { ShieldCheck, Eye, EyeOff } from "lucide-react";
import { AUTH, AUTH_BG, AUTH_HEADER } from "@/lib/authTheme";

// The dark sign-in surface Login uses (orange header with the layered wave, dark form area),
// shared by Forgot password and Reset password so the whole sign-in flow looks like one place.
// `backdrop` (for example the IridescentBackdrop) sits behind the form area.
/** @param {{ title: string, subtitle?: string, backdrop?: import("react").ReactNode, children?: import("react").ReactNode }} props */
export default function DarkAuthShell({ title, subtitle, backdrop, children }) {
  return (
    <div style={{ position: "fixed", inset: 0, display: "flex", flexDirection: "column", overflow: "hidden", background: AUTH_BG }}>
      <div className="relative flex-shrink-0" style={{ height: "22vh", minHeight: 160, zIndex: 1 }}>
        <div className="absolute inset-0 flex flex-col items-center justify-center"
          style={{ background: AUTH_HEADER, paddingBottom: 24, paddingTop: "env(safe-area-inset-top)" }}>
          <ShieldCheck size={32} color="#fff" strokeWidth={1.8} aria-hidden="true" />
          <h1 style={{ color: "#fff", fontWeight: 700, fontSize: "1.1875rem", marginTop: "0.625rem", letterSpacing: "-0.02em", lineHeight: 1.2 }}>{title}</h1>
          {subtitle ? <p style={{ color: "rgba(255,255,255,0.75)", fontSize: "0.75rem", marginTop: "0.1875rem" }}>{subtitle}</p> : null}
        </div>
        <svg className="absolute bottom-0 left-0 w-full" viewBox="0 0 375 80" preserveAspectRatio="none" style={{ height: 80, display: "block" }} aria-hidden="true">
          <path d="M0 40 C 70 80, 150 80, 210 50 C 270 20, 330 20, 375 45 L 375 80 L 0 80 Z" fill={AUTH.bg} opacity="0.5" />
          <path d="M0 55 C 80 90, 160 70, 230 55 C 300 40, 340 50, 375 60 L 375 80 L 0 80 Z" fill={AUTH.bg} />
        </svg>
      </div>
      <div className="relative flex-1 min-h-0">
        {backdrop}
        <div className="absolute inset-0 overflow-y-auto" style={{ background: backdrop ? "transparent" : AUTH.bg, WebkitOverflowScrolling: "touch" }}>
          <div className="mx-auto w-full" style={{ maxWidth: 400, padding: "1rem 1.75rem calc(env(safe-area-inset-bottom) + 2rem)" }}>
            {children}
          </div>
        </div>
      </div>
    </div>
  );
}

/**
 * The frosted card the code screens sit on. Its 70% tint of the #1a0500 base keeps every text
 * and tile contrast target met even where the backdrop's glows are brightest (see the report).
 * Bigger surface, so a stronger blur and deeper shadow than the tiles.
 */
/** @type {import("react").CSSProperties} */
export const darkGlassCard = {
  position: "relative",
  backgroundColor: "rgba(26,5,0,0.7)",
  backgroundImage: "linear-gradient(rgba(255,255,255,0.07), rgba(255,255,255,0.07))",
  backdropFilter: "blur(20px)",
  WebkitBackdropFilter: "blur(20px)",
  border: "1px solid rgba(255,255,255,0.12)",
  boxShadow: "inset 0 1px 0 rgba(255,255,255,0.3), 0 24px 48px rgba(0,0,0,0.45)",
  borderRadius: "1.25rem",
  padding: "1.75rem clamp(0.75rem, 4vw, 1.5rem)",
};

/** The dark text field Login uses, as a component (label, optional show/hide toggle). */
export const authInputStyle = {
  width: "100%", height: "3rem", borderRadius: "0.75rem",
  background: "rgba(255,255,255,0.07)", border: "1px solid rgba(255,255,255,0.12)",
  color: "#fff", fontSize: "0.9375rem", padding: "0 1rem", outline: "none",
};

/**
 * A labelled dark input; `secret` adds a show/hide toggle.
 * @param {{ id: string, label: string, secret?: boolean, value: string, onChange: (v: string) => void,
 *   autoComplete?: string, placeholder?: string, autoFocus?: boolean, type?: string, inputMode?: any, disabled?: boolean }} props
 */
export function AuthField({ id, label, secret = false, value, onChange, autoComplete, placeholder, autoFocus, type = "text", inputMode, disabled }) {
  const [show, setShow] = useState(false);
  return (
    <div style={{ marginBottom: "0.875rem" }}>
      <label htmlFor={id} style={{ display: "block", fontSize: "0.75rem", fontWeight: 500, color: "rgba(255,255,255,0.6)", marginBottom: "0.375rem" }}>{label}</label>
      <div style={{ position: "relative" }}>
        <input id={id} type={secret && !show ? "password" : secret ? "text" : type} value={value}
          onChange={(e) => onChange(e.target.value)} autoComplete={autoComplete} placeholder={placeholder}
          autoFocus={autoFocus} inputMode={inputMode} disabled={disabled}
          style={{ ...authInputStyle, paddingRight: secret ? "2.75rem" : "1rem" }}
          onFocus={(e) => { e.currentTarget.style.borderColor = AUTH.accent; }}
          onBlur={(e) => { e.currentTarget.style.borderColor = "rgba(255,255,255,0.12)"; }} />
        {secret ? (
          <button type="button" onClick={() => setShow((v) => !v)} aria-label={show ? "Hide password" : "Show password"}
            style={{ position: "absolute", right: 0, top: 0, width: "2.75rem", height: "3rem", display: "flex", alignItems: "center", justifyContent: "center", color: "rgba(255,255,255,0.45)", background: "none", border: "none", cursor: "pointer" }}>
            {show ? <EyeOff size={16} /> : <Eye size={16} />}
          </button>
        ) : null}
      </div>
    </div>
  );
}
