// "A new version is ready" for people who installed the APK from the website (no app store to
// tell them). The website publishes downloads/latest.json next to the APK:
//   { "versionCode": 3, "version": "1.0.3", "url": "https://safe4all.online/downloads/beka.apk" }
// If its versionCode is higher than this build's, the app says so. It never blocks HELP: the
// notice is a toast once per new version, plus a row at the top of Settings.
import { useEffect, useState } from "react";
import { Platform } from "react-native";
import Constants from "expo-constants";
import AsyncStorage from "@react-native-async-storage/async-storage";

const SITE = "https://safe4all.online";
const LATEST = `${SITE}/downloads/latest.json`;
const NOTIFIED_KEY = "beka_update_notified";
const RECHECK_MS = 6 * 60 * 60 * 1000;

export const installedBuild = () => Number(Constants.expoConfig?.android?.versionCode || 0);
export const installedVersion = () => String(Constants.expoConfig?.version || "");

let cached = null; // { at, update }
const listeners = new Set();

async function fetchLatest() {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 8000);
  try {
    const r = await fetch(`${LATEST}?t=${Date.now()}`, { signal: ctrl.signal, headers: { "Cache-Control": "no-cache" } });
    if (!r.ok) return null;
    const j = await r.json();
    const code = Number(j?.versionCode);
    if (!Number.isInteger(code) || code <= installedBuild()) return null;
    // Only ever send people to our own site, even if the file were tampered with.
    const url = typeof j.url === "string" && j.url.startsWith(`${SITE}/`) ? j.url : `${SITE}/downloads/beka.apk`;
    return { versionCode: code, version: String(j.version || "").slice(0, 20), url };
  } catch {
    return null; // offline or the file is missing: say nothing
  } finally {
    clearTimeout(timer);
  }
}

/** The newer build, or null. Checked at most every 6 hours; Android only. */
export async function checkForUpdate() {
  if (Platform.OS !== "android") return null;
  if (cached && Date.now() - cached.at < RECHECK_MS) return cached.update;
  const update = await fetchLatest();
  cached = { at: Date.now(), update };
  listeners.forEach((fn) => fn(update));
  return update;
}

export function useUpdate() {
  const [update, setUpdate] = useState(cached?.update || null);
  useEffect(() => {
    listeners.add(setUpdate);
    checkForUpdate().then(setUpdate);
    return () => { listeners.delete(setUpdate); };
  }, []);
  return update;
}

/** True the first time a given new version is seen, so the toast shows once per version. */
export async function firstNoticeFor(versionCode) {
  try {
    if ((await AsyncStorage.getItem(NOTIFIED_KEY)) === String(versionCode)) return false;
    await AsyncStorage.setItem(NOTIFIED_KEY, String(versionCode));
    return true;
  } catch {
    return false;
  }
}
