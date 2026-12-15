import { useEffect, useState } from "react";
import { motion, useReducedMotion } from "framer-motion";
import { AUTH, AUTH_BG, STATE_RGB, rgba } from "@/lib/authTheme";
import { spring, sec } from "@/lib/motion";

// Pearlescent backdrop for the code screens, built only from existing values: the #1a0500 base,
// soft glows in the accent colours (amber = the accent at lower alpha), a faint success-tinted
// edge, and a thin diagonal sheen. It is still when idle. It moves only three ways: the sheen
// sweeps once on entry, the glows ease toward the tiles as digits are typed (progress 0 to 6),
// and the sheen sweeps once more on success. Reduced motion: still. Reduced transparency: solid.
function useMedia(query) {
  const [on, setOn] = useState(() => typeof window !== "undefined" && !!window.matchMedia?.(query).matches);
  useEffect(() => {
    const mq = window.matchMedia?.(query);
    if (!mq) return undefined;
    const change = () => setOn(mq.matches);
    mq.addEventListener?.("change", change);
    return () => mq.removeEventListener?.("change", change);
  }, [query]);
  return on;
}

/** @param {{ progress?: number, sweepKey?: number }} props */
export default function IridescentBackdrop({ progress = 0, sweepKey = 0 }) {
  const reduce = useReducedMotion();
  const solid = useMedia("(prefers-reduced-transparency: reduce)");
  const p = Math.max(0, Math.min(6, progress)) / 6;

  if (solid) {
    return <div aria-hidden="true" style={{ position: "absolute", inset: 0, background: AUTH_BG, pointerEvents: "none" }} />;
  }
  return (
    <div aria-hidden="true" style={{ position: "absolute", inset: 0, overflow: "hidden", background: AUTH.bg, pointerEvents: "none" }}>
      {/* Accent glow, upper left, drifting toward the tiles as the code fills in */}
      <motion.div
        initial={false}
        animate={reduce ? {} : { x: `${p * 18}%`, y: `${p * 14}%`, scale: 1 + p * 0.12 }}
        transition={spring}
        style={{ position: "absolute", width: "120%", height: "80%", left: "-45%", top: "-20%", background: `radial-gradient(closest-side, ${rgba(STATE_RGB.accent, 0.38)}, transparent)` }}
      />
      {/* Deeper accent glow, lower right */}
      <motion.div
        initial={false}
        animate={reduce ? {} : { x: `${-p * 16}%`, y: `${-p * 12}%`, scale: 1 + p * 0.1 }}
        transition={spring}
        style={{ position: "absolute", width: "110%", height: "75%", right: "-45%", bottom: "-15%", background: `radial-gradient(closest-side, ${rgba(STATE_RGB.accent2, 0.42)}, transparent)` }}
      />
      {/* Amber: the accent at low alpha, centred where the tiles sit */}
      <div style={{ position: "absolute", width: "90%", height: "45%", left: "5%", top: "30%", background: `radial-gradient(closest-side, ${rgba(STATE_RGB.accent, 0.14)}, transparent)` }} />
      {/* Faint success-tinted edge */}
      <div style={{ position: "absolute", inset: 0, boxShadow: `inset 0 0 120px ${rgba(STATE_RGB.success, 0.1)}` }} />
      {/* Diagonal sheen: once on entry, once on success */}
      {!reduce && (
        <motion.div
          key={sweepKey}
          initial={{ x: "-120%" }}
          animate={{ x: "120%" }}
          transition={{ duration: sec(1.2), ease: [0.45, 0, 0.2, 1] }}
          style={{ position: "absolute", inset: "-20% -20%", background: "linear-gradient(115deg, transparent 38%, rgba(255,255,255,0.1) 50%, transparent 62%)", mixBlendMode: "screen" }}
        />
      )}
    </div>
  );
}
