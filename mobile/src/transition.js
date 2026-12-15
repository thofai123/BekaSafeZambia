// Run-level state for the onboarding animations: the splash, the login header intro, the
// login-to-Home cover and the Home entrance.
//
// Everything here lives at module level on purpose. Gate remounts whenever the colour scheme
// changes (key={scheme}), and screens remount when people move around, so component state
// would replay the animations. Module state lasts exactly one app run.
//
// This file only coordinates visuals. It never decides who is signed in or where Gate routes;
// the one thing Gate asks it is "should I wait a moment before leaving the login screen?", and
// the answer is always no after 600 ms, so navigation can never be held up for longer.
import { useEffect, useState } from "react";
import { AccessibilityInfo } from "react-native";

const listeners = new Set();
const emit = () => { for (const fn of listeners) fn(); };
function subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); }

export const run = {
  splash: "none",        // none | playing | left (the splash has finished this run)
  splashLeftAt: 0,
  splashToLogin: false,  // the splash handed over to the login screen
  authShellReady: false, // a login-type screen is mounted under the splash
  headerPlayed: false,   // the login header intro has played
  homePlayed: false,     // the Home entrance has played
  cover: "idle",         // idle | armed | covering | covered | lifting
  coverAt: 0,
};

/** Re-render a component whenever the run state changes. */
export function useRun() {
  const [, setTick] = useState(0);
  useEffect(() => subscribe(() => setTick((n) => n + 1)), []);
  return run;
}
export const onRunChange = subscribe;

// ---- Splash ---------------------------------------------------------------------------
export function splashStarted() { run.splash = "playing"; emit(); }
export function splashLeft({ toLogin }) {
  run.splash = "left"; run.splashLeftAt = Date.now(); run.splashToLogin = !!toLogin; emit();
}

// ---- Login header intro ---------------------------------------------------------------
/** True when the login header should start at full screen and shrink in. Once per run. */
export function headerIntroWanted() {
  if (run.headerPlayed) return false;
  if (run.splash === "playing") return true;
  return run.splash === "left" && run.splashToLogin && Date.now() - run.splashLeftAt < 1200;
}
export function headerIntroDone() { run.headerPlayed = true; }
export function authShellMounted() { run.authShellReady = true; }

// ---- Login to Home cover --------------------------------------------------------------
/** login.js: call right before login() or login2fa(). */
export function armLoginTransition() { if (run.cover === "idle") { run.cover = "armed"; emit(); } }
/** login.js: call when the attempt failed or asked for the emailed code. */
export function disarmLoginTransition() { if (run.cover === "armed") { run.cover = "idle"; emit(); } }

const HOLD_LIMIT_MS = 600;
/**
 * Gate asks this right before it leaves the login screen for a signed-in person. When a login
 * was armed, the cover starts and Gate waits until the cover is opaque. Never longer than 600 ms.
 */
export function holdNavigation() {
  if (run.cover === "armed") { run.cover = "covering"; run.coverAt = Date.now(); emit(); return true; }
  if (run.cover === "covering") return Date.now() - run.coverAt < HOLD_LIMIT_MS;
  return false;
}
export function coverOpaque() { if (run.cover === "covering") { run.cover = "covered"; emit(); } }
export function coverLifting() { run.cover = "lifting"; emit(); }
export function coverDone() { run.cover = "idle"; emit(); }

// ---- Home entrance --------------------------------------------------------------------
// "full" right after the login cover, "fade" otherwise (cold start restore), "none" once played.
export function homeEntranceMode() {
  if (run.homePlayed) return "none";
  return run.cover === "covering" || run.cover === "covered" ? "full" : "fade";
}
/** True once nothing covers the screen any more, so the entrance can be seen. */
export function screenRevealed(mode) {
  if (mode === "full") return run.cover === "lifting" || run.cover === "idle";
  return run.splash !== "playing";
}
export function homeEntranceStarted() { run.homePlayed = true; emit(); }

// ---- Reduce Motion --------------------------------------------------------------------
// Asked once per run, the same call Breathe uses. null until the answer arrives.
let reduce = null;
const reduceReady = AccessibilityInfo.isReduceMotionEnabled().then((v) => { reduce = !!v; return reduce; }).catch(() => { reduce = false; return false; });
export const reduceMotion = () => reduceReady;
export const reduceMotionNow = () => reduce;
