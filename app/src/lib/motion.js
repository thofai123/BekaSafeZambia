// The single source of animation values for the sign-in flow, splash, cover and Home entrance.
//
//   spring  state changes and repositioning: critically damped, no overshoot
//   snappy  small, quick state changes (press feedback, focus ring)
//   fade    passive fades and staggered reveals: timed ease-out
//
// Bounce stays 0 everywhere: overshoot is only right after a flick or throw, and nothing here is one.
//
// Slow-motion review (development builds only): in the browser console run
//   localStorage.setItem("beka_motion_scale", "5"); location.reload()
// and every duration and delay below is multiplied by 5. Remove the key to go back to normal.
// Written exactly as import.meta.env.DEV so Vite can replace it (false in production builds).
// @ts-ignore: Vite provides import.meta.env
const IS_DEV = import.meta.env.DEV;
const readScale = () => {
  if (!IS_DEV) return 1;
  try {
    const v = Number(window.localStorage.getItem("beka_motion_scale"));
    return v > 0 && v <= 20 ? v : 1;
  } catch {
    return 1;
  }
};
export const MOTION_SCALE = typeof window === "undefined" ? 1 : readScale();

/** Seconds, scaled for slow-motion review. */
export const sec = (s) => s * MOTION_SCALE;
/** Milliseconds, scaled for slow-motion review (for setTimeout). */
export const ms = (m) => m * MOTION_SCALE;

export const EASE_OUT = [0.23, 1, 0.32, 1];

export const spring = { type: "spring", bounce: 0, duration: sec(0.4) };
export const snappy = { type: "spring", bounce: 0, duration: sec(0.3) };
/** The same spring for large surfaces that travel far (the login header, the cover). */
export const settle = { type: "spring", bounce: 0, duration: sec(0.65) };
export const fade = { duration: sec(0.22), ease: EASE_OUT };
export const stagger = sec(0.065);
/** Reduced motion: movement becomes a quick cross-fade. */
export const reducedFade = { duration: sec(0.12) };
/** Press feedback: instant on pointerdown. */
export const press = { type: "spring", bounce: 0, duration: sec(0.1) };

/** A spring or fade with a scaled delay. */
export const withDelay = (t, delaySeconds) => ({ ...t, delay: sec(delaySeconds) });
