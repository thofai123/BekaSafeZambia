import { useEffect, useRef, useState } from "react";
import { motion, useReducedMotion } from "framer-motion";
import { ShieldCheck } from "lucide-react";
import { AUTH } from "@/lib/authTheme";
import { BOOT, boot, onBootChange, splashLeft, brandLanded } from "@/lib/boot";
import { settle, fade, reducedFade, sec, ms, EASE_OUT } from "@/lib/motion";

// Animated splash, once per browser session (public/boot.js decides before first paint).
// It sits above everything, continues the OS splash on the same #140f09, and covers the loading
// spinner. It never waits longer than needed: at most 2 seconds once the app is ready; if the
// app is slow, the logo stays with a gentle pulse until it is. A tap or key press skips the hold.
//
// Hand-over to the login page: the logo does not fade out and swap. It glides (transform only)
// onto the login header's logo, which is waiting full-screen underneath, then the header shrinks
// into place carrying it. Into the app: a plain fade.
// "continue" means the splash started on /beka/ and the redirect to the login page cut it short.
const INTRO_MS = 1100;
const MAX_MS = 2000;
const CONTINUE_HOLD_MS = 450;

export default function Splash() {
  const reduce = useReducedMotion();
  const mode = BOOT.splash; // "play" | "continue" | null
  const [phase, setPhase] = useState(mode ? "in" : "gone"); // in | pulse | out | gone
  const [glide, setGlide] = useState(/** @type {null | { x: number, y: number, scale: number }} */ (null));
  const started = useRef(Date.now());
  const leaving = useRef(false);
  const skipped = useRef(false);
  const mark = useRef(/** @type {HTMLSpanElement | null} */ (null));
  const skipRef = useRef(() => {});

  useEffect(() => {
    if (!mode) return undefined;
    const hold = reduce ? 0 : mode === "continue" ? CONTINUE_HOLD_MS : INTRO_MS;
    const leave = () => {
      if (leaving.current) return;
      leaving.current = true;
      const target = document.querySelector("[data-brand-mark]");
      const from = mark.current?.getBoundingClientRect();
      const to = target?.getBoundingClientRect();
      if (!reduce && from && to && from.width && to.width) {
        // Glide to where the header's logo will be once the header has shrunk. The header starts
        // shrinking now, on the same spring, so the two move in step and the swap at the end is
        // invisible. (The logo is centred in the header, so it rises by half the height lost.)
        const full = window.innerHeight;
        const settled = Math.max(160, full * 0.22);
        setGlide({
          x: to.left + to.width / 2 - (from.left + from.width / 2),
          y: to.top + to.height / 2 - (from.top + from.height / 2) - (full - settled) / 2,
          scale: to.width / from.width,
        });
        splashLeft();
        setPhase("out");
        return;
      }
      splashLeft();
      brandLanded();
      setPhase("out");
    };
    const check = () => {
      const elapsed = Date.now() - started.current;
      const held = skipped.current || elapsed >= ms(hold);
      if (boot.appReady && held) return leave();
      if (!boot.appReady && held && !reduce) setPhase((p) => (p === "in" ? "pulse" : p));
    };
    const skip = () => { skipped.current = true; check(); };
    skipRef.current = skip;
    const timers = [setTimeout(check, ms(hold)), setTimeout(check, ms(MAX_MS))];
    const unsub = onBootChange(check);
    window.addEventListener("keydown", skip);
    return () => { timers.forEach(clearTimeout); unsub(); window.removeEventListener("keydown", skip); };
  }, [mode, reduce]);

  if (phase === "gone") return null;
  const out = phase === "out";
  const fresh = mode === "play" && !reduce; // the intro animation; "continue" starts already visible
  const done = () => { if (glide) brandLanded(); setPhase("gone"); };
  return (
    <div
      role="status" aria-label="BEKA is starting"
      onPointerDown={() => skipRef.current()}
      style={{ position: "fixed", inset: 0, zIndex: 9999, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", pointerEvents: out ? "none" : "auto" }}
    >
      {/* Background: fades away to reveal the page (or the full-screen login header) */}
      <motion.div aria-hidden="true" initial={false} animate={{ opacity: out ? 0 : 1 }}
        transition={reduce ? reducedFade : fade}
        onAnimationComplete={() => { if (out && !glide) done(); }}
        style={{ position: "absolute", inset: 0, background: AUTH.splash }} />
      <motion.div
        initial={fresh ? { opacity: 0, scale: 0.94 } : false}
        animate={phase === "pulse" ? { opacity: [1, 0.55, 1], scale: 1 } : { opacity: out && !glide ? 0 : 1, scale: 1 }}
        transition={phase === "pulse" ? { duration: sec(1.8), repeat: Infinity, ease: "easeInOut" } : out ? (reduce ? reducedFade : fade) : { duration: sec(0.5), ease: EASE_OUT }}
        style={{ position: "relative", display: "flex", flexDirection: "column", alignItems: "center" }}
      >
        <motion.span ref={mark}
          initial={false}
          animate={glide ? { x: glide.x, y: glide.y, scale: glide.scale } : { x: 0, y: 0, scale: 1 }}
          transition={settle}
          onAnimationComplete={() => { if (glide) done(); }}
          style={{ display: "flex" }}
        >
          <ShieldCheck size={56} color="#fff" strokeWidth={1.6} aria-hidden="true" />
        </motion.span>
        <motion.span initial={false} animate={{ opacity: out ? 0 : 1 }} transition={reduce ? reducedFade : fade}
          style={{ color: "#fff", fontWeight: 800, fontSize: "2.125rem", letterSpacing: "0.24em", marginTop: "1rem", marginLeft: "0.24em", lineHeight: 1.1 }}>
          BEKA
        </motion.span>
      </motion.div>
      <motion.p
        initial={fresh ? { opacity: 0 } : false}
        animate={{ opacity: out ? 0 : 1 }}
        transition={out ? (reduce ? reducedFade : fade) : { duration: sec(0.4), delay: fresh ? sec(0.2) : 0, ease: EASE_OUT }}
        style={{ position: "relative", color: "rgba(255,255,255,0.75)", fontSize: "0.875rem", fontWeight: 500, letterSpacing: "0.02em", lineHeight: 1.5, marginTop: "0.625rem" }}
      >
        Your safety, your power
      </motion.p>
    </div>
  );
}

