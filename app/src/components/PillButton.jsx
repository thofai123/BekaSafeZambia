import { useEffect } from "react";
import { motion, useAnimationControls, useReducedMotion } from "framer-motion";
import { AUTH_BUTTON, AUTH_GLOW } from "@/lib/authTheme";
import { haptic } from "@/lib/haptics";
import { spring, snappy, press, reducedFade, sec } from "@/lib/motion";

// The orange gradient button of the sign-in screens: height 52, radius 14, glow.
// Press: scales to 0.97 on pointerdown, instantly. Loading: shrinks to a 52 px circle with three
// pulsing dots and grows back when done. The size change is a layout animation on a spring, so
// it uses transforms (no layout work per frame) and, if loading ends halfway, reverses smoothly
// from wherever it is. Disabled to enabled is a spring on opacity, not a CSS class.
// Bump `shake` (a counter) after a failed attempt to shake it once with a warning vibration.

/**
 * @param {{
 *   children?: import("react").ReactNode, loading?: boolean, disabled?: boolean,
 *   type?: "button" | "submit" | "reset", onClick?: () => void, shake?: number,
 *   label?: string, busyLabel?: string, align?: "center" | "start", style?: import("framer-motion").MotionStyle,
 * }} props
 */
export default function PillButton({
  children, loading = false, disabled = false, type = "button", onClick, shake = 0,
  label, busyLabel = "Signing in", align = "center", style,
}) {
  const reduce = useReducedMotion();
  const shaker = useAnimationControls();

  useEffect(() => {
    if (!shake) return;
    haptic.warning();
    if (!reduce) shaker.start({ x: [0, -8, 8, -6, 6, -3, 0], transition: { duration: sec(0.3) } });
  }, [shake]); // eslint-disable-line react-hooks/exhaustive-deps

  const pill = loading && !reduce;
  const off = disabled && !loading;
  return (
    <motion.div animate={shaker} style={style}>
      <motion.button
        type={type} onClick={onClick} disabled={disabled || loading}
        aria-busy={loading} aria-label={label}
        initial={false}
        animate={{ opacity: off ? 0.5 : 1 }}
        transition={reduce ? reducedFade : snappy}
        whileTap={off || loading ? undefined : { scale: 0.97, transition: press }}
        style={{ display: "flex", justifyContent: "center", width: "100%", height: 52, padding: 0, background: "none", border: "none", cursor: off ? "default" : "pointer", pointerEvents: off || loading ? "none" : "auto" }}
      >
        <motion.span
          layout
          transition={{ layout: reduce ? { duration: 0 } : spring }}
          style={{
            position: "relative", display: "flex", height: 52, width: pill ? 52 : "100%",
            borderRadius: pill ? 26 : 14, background: AUTH_BUTTON, boxShadow: AUTH_GLOW, overflow: "hidden",
          }}
        >
          <motion.span
            layout="position"
            initial={false}
            animate={{ opacity: loading ? 0 : 1 }}
            transition={reduce ? reducedFade : { duration: sec(loading ? 0.12 : 0.2), delay: loading ? 0 : sec(0.25) }}
            style={{
              flex: 1, minWidth: 0, display: "flex", alignItems: "center", gap: 12, padding: "0 18px",
              justifyContent: align === "start" ? "flex-start" : "center",
              fontWeight: 700, fontSize: "0.9375rem", color: "#fff", whiteSpace: "nowrap", letterSpacing: "0.005em",
            }}
          >
            {children}
          </motion.span>
          {loading && (
            <motion.span aria-hidden="true" layout="position"
              initial={{ opacity: 0 }} animate={{ opacity: 1 }}
              transition={{ duration: sec(0.12), delay: reduce ? 0 : sec(0.4) }}
              style={{ position: "absolute", inset: 0, display: "flex", alignItems: "center", justifyContent: "center", gap: 5 }}>
              {[0, 1, 2].map((i) => (
                <motion.span key={i}
                  initial={{ opacity: 0.35 }}
                  animate={reduce ? { opacity: 1 } : { opacity: [0.35, 1, 0.35] }}
                  transition={reduce ? reducedFade : { duration: sec(0.84), repeat: Infinity, delay: sec(0.4 + i * 0.14), ease: "easeInOut" }}
                  style={{ width: 6, height: 6, borderRadius: 3, background: "#fff" }}
                />
              ))}
            </motion.span>
          )}
        </motion.span>
      </motion.button>
      <span role="status" aria-live="polite" className="sr-only">{loading ? busyLabel : ""}</span>
    </motion.div>
  );
}
