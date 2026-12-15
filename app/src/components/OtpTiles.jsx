import { useEffect, useRef, useState } from "react";
import { OTPInput, REGEXP_ONLY_DIGITS } from "input-otp";
import { AnimatePresence, motion, useAnimationControls, useReducedMotion } from "framer-motion";
import { STATE_RGB, rgba } from "@/lib/authTheme";
import { spring, snappy, fade, reducedFade, sec } from "@/lib/motion";

// Six tiles for an emailed code, drawn over input-otp's single hidden real input, so paste,
// autofill, backspace and screen readers all work, and tapping any tile focuses the input.
// Visual states come from useOtpFlow: idle, typing, complete, verifying, success, error,
// network-error, expired, rate-limited, resending.
const BASE_FILL = "rgba(255,255,255,0.12)"; // the same white alphas Login.jsx uses
const BASE_EDGE = "rgba(255,255,255,0.4)"; // 3:1 or better against the card, glows included
const TOP_EDGE = "inset 0 1px 0 rgba(255,255,255,0.3)"; // bright top edge of a raised glass surface

const onlyDigits = (text) => String(text).replace(/\D/g, "").slice(0, 6);

// "Increase contrast": idle edges become clearly defined, while the error and success edges still
// show (so this is done here, not with a CSS override that would hide them).
function useMoreContrast() {
  const query = "(prefers-contrast: more)";
  const [on, setOn] = useState(() => typeof window !== "undefined" && !!window.matchMedia?.(query).matches);
  useEffect(() => {
    const mq = window.matchMedia?.(query);
    if (!mq) return undefined;
    const change = () => setOn(mq.matches);
    mq.addEventListener?.("change", change);
    return () => mq.removeEventListener?.("change", change);
  }, []);
  return on;
}

/**
 * @param {{ value: string, onChange: (v: string) => void, state?: string, errorKey?: number,
 *   focusKey?: number, disabled?: boolean, autoFocus?: boolean, onSubmit?: () => void }} props
 */
export default function OtpTiles({ value, onChange, state = "idle", errorKey = 0, focusKey = 0, disabled = false, autoFocus = true, onSubmit }) {
  const reduce = useReducedMotion();
  const moreContrast = useMoreContrast();
  const idleEdge = moreContrast ? "rgba(255,255,255,0.6)" : BASE_EDGE;
  const input = useRef(/** @type {HTMLInputElement | null} */ (null));
  const row = useAnimationControls();
  const prevLen = useRef(value.length);
  const jump = value.length - prevLen.current; // more than 1: a paste or autofill
  const fillFrom = prevLen.current;
  useEffect(() => { prevLen.current = value.length; });

  useEffect(() => {
    if (!errorKey) return;
    if (reduce) return;
    row.start({ x: [0, -8, 8, -6, 6, -3, 0], transition: { duration: sec(0.3) } });
  }, [errorKey]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (focusKey) requestAnimationFrame(() => input.current?.focus());
  }, [focusKey]);

  const complete = state === "complete";
  const dim = state === "verifying" ? 0.7 : ["expired", "rate-limited"].includes(state) ? 0.5 : 1;
  const tint = state === "success" ? STATE_RGB.success : state === "error" ? STATE_RGB.error : null;
  const clearing = state === "resending";

  return (
    <OTPInput
      ref={input}
      maxLength={6}
      value={value}
      onChange={onChange}
      onComplete={() => {}}
      pattern={REGEXP_ONLY_DIGITS}
      pasteTransformer={onlyDigits}
      inputMode="numeric"
      autoComplete="one-time-code"
      autoFocus={autoFocus}
      disabled={disabled}
      aria-label="6 digit verification code"
      onKeyDown={(e) => { if (e.key === "Enter" && value.length === 6) onSubmit?.(); }}
      containerClassName="otp-tiles"
      render={({ slots, isFocused }) => (
        <motion.div
          animate={row}
          style={{ position: "relative", width: "100%" }}
        >
          <motion.div
            initial={false}
            animate={{ opacity: dim, y: complete && !reduce ? -2 : 0 }}
            transition={reduce ? reducedFade : spring}
            style={{ display: "flex", gap: "0.5rem", justifyContent: "center", width: "100%" }}
          >
            {slots.map((slot, i) => {
              const delay = jump > 1 && i >= fillFrom ? (i - fillFrom) * 0.035 : 0;
              const ring = isFocused && slot.isActive && !disabled;
              return (
                <motion.div
                  key={i}
                  className="otp-tile"
                  initial={false}
                  animate={{
                    backgroundColor: tint ? rgba(tint, 0.2) : BASE_FILL,
                    borderColor: tint ? rgba(tint, 1) : idleEdge,
                    boxShadow: complete && !reduce ? `${TOP_EDGE}, 0 6px 18px ${rgba(STATE_RGB.accent, 0.28)}` : `${TOP_EDGE}, 0 0 0 rgba(0,0,0,0)`,
                  }}
                  transition={reduce ? reducedFade : { ...spring, delay: state === "success" ? sec(i * 0.04) : 0 }}
                  style={{
                    position: "relative", flex: "1 1 0", maxWidth: "3.25rem", minWidth: 0, minHeight: "3.5rem",
                    borderRadius: "0.875rem", borderWidth: 1, borderStyle: "solid",
                    display: "flex", alignItems: "center", justifyContent: "center",
                    backdropFilter: "blur(6px)", WebkitBackdropFilter: "blur(6px)",
                  }}
                >
                  {ring && (
                    <motion.span
                      layoutId="otp-focus-ring"
                      transition={reduce ? { duration: 0 } : snappy}
                      aria-hidden="true"
                      style={{ position: "absolute", inset: -3, borderRadius: "1.05rem", border: `2px solid ${rgba(STATE_RGB.accent, 1)}`, pointerEvents: "none" }}
                    />
                  )}
                  <AnimatePresence initial={false}>
                    {slot.char ? (
                      <motion.span
                        key={`${i}-${slot.char}`}
                        initial={reduce ? { opacity: 0 } : { opacity: 0, scale: 0.85 }}
                        animate={{ opacity: 1, scale: 1 }}
                        exit={reduce ? { opacity: 0, transition: reducedFade } : { opacity: 0, scale: 0.85, transition: { duration: sec(0.12), delay: clearing ? sec(i * 0.03) : 0 } }}
                        transition={reduce ? reducedFade : { ...spring, delay: sec(delay) }}
                        style={{ position: "absolute", color: "#fff", fontSize: "1.625rem", fontWeight: 700, fontVariantNumeric: "tabular-nums", lineHeight: 1 }}
                      >
                        {slot.char}
                      </motion.span>
                    ) : null}
                  </AnimatePresence>
                  {slot.char && !reduce ? (
                    // The edge brightens toward the accent as a digit lands, then settles.
                    <motion.span key={`flash-${i}-${slot.char}`} aria-hidden="true"
                      initial={{ opacity: 0.9 }} animate={{ opacity: 0 }} transition={{ ...fade, delay: sec(delay) }}
                      style={{ position: "absolute", inset: -1, borderRadius: "0.875rem", border: `1.5px solid ${rgba(STATE_RGB.accent, 0.9)}`, pointerEvents: "none" }} />
                  ) : null}
                  {!slot.char && slot.hasFakeCaret ? (
                    <motion.span aria-hidden="true"
                      animate={reduce ? { opacity: 1 } : { opacity: [1, 1, 0, 0] }}
                      transition={reduce ? { duration: 0 } : { duration: 1, repeat: Infinity, times: [0, 0.5, 0.5, 1], ease: "linear" }}
                      style={{ width: 2, height: "1.4rem", borderRadius: 1, background: "#fff" }} />
                  ) : null}
                  {!slot.char && !slot.hasFakeCaret ? (
                    <span aria-hidden="true" style={{ width: "0.375rem", height: "0.375rem", borderRadius: "50%", background: "rgba(255,255,255,0.45)" }} />
                  ) : null}
                </motion.div>
              );
            })}
          </motion.div>
          {state === "verifying" && !reduce ? (
            // Short progress sheen across the tiles while the code is checked.
            <div aria-hidden="true" style={{ position: "absolute", inset: 0, overflow: "hidden", borderRadius: "0.875rem", pointerEvents: "none" }}>
              <motion.div
                initial={{ x: "-60%" }} animate={{ x: "160%" }}
                transition={{ duration: sec(1.1), repeat: Infinity, ease: "easeInOut" }}
                style={{ position: "absolute", top: 0, bottom: 0, width: "40%", background: "linear-gradient(100deg, transparent, rgba(255,255,255,0.10), transparent)", mixBlendMode: "screen" }}
              />
            </div>
          ) : null}
        </motion.div>
      )}
    />
  );
}
