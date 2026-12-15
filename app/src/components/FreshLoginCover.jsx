import { useEffect, useState } from "react";
import { motion, useReducedMotion } from "framer-motion";
import { AUTH, AUTH_BG } from "@/lib/authTheme";
import { BOOT, boot, onBootChange, consumeFreshLogin, coverLifting } from "@/lib/boot";
import { settle, reducedFade, ms } from "@/lib/motion";

// After a successful login the page reloads into the app. Login.jsx faded this same dark cover
// in before leaving; here it is part of the very first paint, waits until the app has loaded
// (2.5 seconds at most, never longer), then lifts upward off the screen with a curved bottom edge
// and unmounts, so it can never trap touches.
// It only exists when Login.jsx set the fresh-login flag: never on a session restore,
// registration, password reset or logout.
const MAX_WAIT_MS = 2500;
const EDGE = 80;

export default function FreshLoginCover() {
  const reduce = useReducedMotion();
  const [phase, setPhase] = useState(BOOT.cover ? "wait" : "gone"); // wait | lift | gone

  useEffect(() => {
    if (!BOOT.cover) return;
    consumeFreshLogin();
    let done = false;
    const lift = () => {
      if (done) return;
      done = true;
      // Two frames so the destination has painted underneath before it is revealed.
      requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(() => { coverLifting(); setPhase("lift"); }, ms(120))));
    };
    const check = () => { if (boot.appReady) lift(); };
    const cap = setTimeout(lift, MAX_WAIT_MS); // a real wait limit, not an animation: never scaled
    const unsub = onBootChange(check);
    check();
    return () => { clearTimeout(cap); unsub(); };
  }, []);

  if (phase === "gone") return null;
  const lifting = phase === "lift";
  return (
    <motion.div
      aria-hidden="true"
      initial={false}
      // Pixels, not calc(): framer-motion can only animate between values of the same kind.
      animate={lifting ? (reduce ? { opacity: 0 } : { y: -(window.innerHeight + EDGE) }) : { opacity: 1, y: 0 }}
      transition={reduce ? reducedFade : settle}
      // Only the lift itself ends the cover (framer also reports the empty starting animation).
      onAnimationComplete={(def) => { if (lifting && def && (def.y < 0 || def.opacity === 0)) setPhase("gone"); }}
      style={{ position: "fixed", inset: 0, zIndex: 9998, background: AUTH_BG, pointerEvents: lifting ? "none" : "auto", willChange: "transform" }}
    >
      <svg viewBox="0 0 375 80" preserveAspectRatio="none" aria-hidden="true"
        style={{ position: "absolute", left: 0, bottom: -EDGE + 1, width: "100%", height: EDGE, display: "block" }}>
        <path d="M0 0 L 375 0 L 375 30 C 320 75, 250 80, 187 60 C 120 40, 60 55, 0 30 Z" fill={AUTH.bg} />
      </svg>
    </motion.div>
  );
}
