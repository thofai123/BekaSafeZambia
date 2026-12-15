// Coordinates the onboarding animations within one page load and, through sessionStorage,
// across the full page reloads that sign-in and sign-out use.
//
//   splash      plays once per browser session (public/boot.js decides, before first paint)
//   cover       after a successful login, hides the reload and lifts away to reveal the app
//   login intro the login header shrinks from full screen, once per session, after the splash
//   home        the Home entrance, once per session
//
// Visual only: nothing here decides who is signed in or where anyone is sent.
// Every storage call is wrapped: without sessionStorage everything still works, just plainer.
import { useEffect, useState } from "react";

const KEYS = {
  splash: "beka_splash",
  fresh: "beka_fresh_login",
  intro: "beka_login_intro",
  home: "beka_home_entered",
};
const memory = {}; // used when sessionStorage is not available
function read(key) { try { return window.sessionStorage.getItem(key); } catch { return memory[key] ?? null; } }
function write(key, value) { try { window.sessionStorage.setItem(key, value); } catch { memory[key] = value; } }
function remove(key) { try { window.sessionStorage.removeItem(key); } catch { delete memory[key]; } }

/** The decision public/boot.js made before first paint: { splash: "play"|"continue"|null, cover }. */
/** @type {{ splash: "play" | "continue" | null, cover: boolean }} */
export const BOOT = (typeof window !== "undefined" && /** @type {any} */ (window).__BEKA_BOOT__) || { splash: null, cover: false };

export const boot = {
  splashGone: !BOOT.splash,
  coverGone: !BOOT.cover,
  appReady: false,
  brandLanded: !BOOT.splash, // the splash logo has landed on the login header's logo
};
const bus = typeof window !== "undefined" ? new EventTarget() : null;
const emit = () => bus?.dispatchEvent(new Event("change"));
export function onBootChange(fn) {
  bus?.addEventListener("change", fn);
  return () => bus?.removeEventListener("change", fn);
}
/** Re-render when the boot state changes. */
export function useBoot() {
  const [, setTick] = useState(0);
  useEffect(() => onBootChange(() => setTick((n) => n + 1)), []);
  return boot;
}

function dropBootStyle() {
  if (boot.splashGone && boot.coverGone) document.getElementById("beka-boot-style")?.remove();
}

/** The page the person will see has rendered (auth finished, or a login page mounted). */
export function signalAppReady() { if (!boot.appReady) { boot.appReady = true; emit(); } }
export function splashLeft() { write(KEYS.splash, "done"); boot.splashGone = true; dropBootStyle(); emit(); }
export function brandLanded() { if (!boot.brandLanded) { boot.brandLanded = true; emit(); } }
export function coverLifting() { boot.coverGone = true; dropBootStyle(); emit(); }

// ---- After-login cover ----------------------------------------------------------------
/** Login.jsx: call right before the reload into the app. */
export function markFreshLogin() { write(KEYS.fresh, "1"); }
export function consumeFreshLogin() { remove(KEYS.fresh); }

// ---- Login header intro ---------------------------------------------------------------
export function loginIntroWanted() { return !!BOOT.splash && !read(KEYS.intro); }
export function loginIntroStarted() { write(KEYS.intro, "1"); }

// ---- Home entrance --------------------------------------------------------------------
/** "full" right after the cover, "fade" otherwise, "none" once played this session. */
export function homeEntranceMode() {
  if (read(KEYS.home)) return "none";
  return BOOT.cover ? "full" : "fade";
}
/** The screen is uncovered, so the entrance can be seen. */
export const homeRevealed = () => boot.splashGone && boot.coverGone;
export function homeEntranceStarted() { write(KEYS.home, "1"); }
