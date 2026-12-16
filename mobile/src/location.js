import { useEffect, useState } from "react";
import { AppState, Linking } from "react-native";
import * as Location from "expo-location";
import * as TaskManager from "expo-task-manager";
import * as SecureStore from "expo-secure-store";
import { createSessionStore } from "./session";
import AsyncStorage from "@react-native-async-storage/async-storage";
import Constants from "expo-constants";

// Keeps sharing the survivor's position with responders while a panic is active,
// even with the screen off (Android foreground service / iOS background location).
export const TASK = "beka-live-location";
const ACTIVE_KEY = "beka_active_case";
const BASE = (Constants.expoConfig?.extra?.apiUrl || "").replace(/\/$/, "");
// The background task may run without the app's screens loaded, so it reads the session from
// secure storage itself and refreshes it the same careful way (see session.js).
const backgroundSession = createSessionStore({ storage: SecureStore, fetchImpl: (...a) => fetch(...a), baseUrl: BASE });

async function sharePosition(loc) {
  try {
    const caseId = await AsyncStorage.getItem(ACTIVE_KEY);
    if (!caseId || !(await backgroundSession.load())) return;
    await backgroundSession.authFetch("/functions/updateLiveLocation", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ case_id: caseId, location_lat: loc.coords.latitude, location_lng: loc.coords.longitude }),
    });
  } catch { /* next update retries */ }
}

TaskManager.defineTask(TASK, async ({ data, error }) => {
  if (!error && data?.locations?.length) await sharePosition(data.locations[data.locations.length - 1]);
});

let foregroundWatch;
let trackingVersion = 0;
const listeners = new Set();
export function onActiveCase(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export const getActiveCase = () => AsyncStorage.getItem(ACTIVE_KEY);

// The phone owns permission state, including one-time grants and changes made in Settings.
export const foregroundPermission = () => Location.getForegroundPermissionsAsync();

export async function enableForeground() {
  const permission = await foregroundPermission();
  if (permission.granted) return permission;
  if (!permission.canAskAgain) {
    await Linking.openSettings();
    return permission;
  }
  return Location.requestForegroundPermissionsAsync();
}

// HELP needs location. Asks for permission when it can, opens Settings when it can't,
// and resolves true only once permission is granted.
export async function requireLocation() {
  try { return (await enableForeground()).granted === true; } catch { return false; }
}

// Location permission as the phone reports it, read again whenever the app comes back to the front
// (the person may have just changed it in Settings). null until the first read.
export function useLocationPermission() {
  const [granted, setGranted] = useState(null);
  useEffect(() => {
    const read = () => foregroundPermission().then((p) => setGranted(p.granted === true)).catch(() => setGranted(false));
    read();
    const subscription = AppState.addEventListener("change", (state) => { if (state === "active") read(); });
    return () => subscription.remove();
  }, []);
  return [granted, setGranted];
}

export async function currentPosition(timeoutMs = 5000) {
  try {
    const fg = await foregroundPermission();
    if (fg.status !== "granted") return null;
    const fix = async () => {
      const last = await Location.getLastKnownPositionAsync({ maxAge: 60000 });
      if (last) return last.coords;
      return (await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced })).coords;
    };
    let timer;
    try {
      return await Promise.race([fix(), new Promise((resolve) => {
        timer = setTimeout(() => resolve(null), timeoutMs);
      })]);
    } finally { clearTimeout(timer); }
  } catch { return null; }
}

export async function startTracking(caseId) {
  // Permission checks can finish after tracking stops or another case starts.
  // Only the current attempt may keep a foreground watcher.
  const version = ++trackingVersion;
  foregroundWatch?.remove();
  foregroundWatch = null;
  await AsyncStorage.setItem(ACTIVE_KEY, caseId);
  for (const listener of listeners) listener(caseId);
  const fg = await foregroundPermission();
  if (fg.status !== "granted") return false;
  const bg = await Location.getBackgroundPermissionsAsync();
  if (version !== trackingVersion) return false;
  if (bg.status !== "granted") {
    const watch = await Location.watchPositionAsync({
      accuracy: Location.Accuracy.High, timeInterval: 10000, distanceInterval: 10,
    }, (loc) => { if (version === trackingVersion) sharePosition(loc); });
    if (version !== trackingVersion) { watch.remove(); return false; }
    foregroundWatch = watch;
    return true;
  }
  if (await Location.hasStartedLocationUpdatesAsync(TASK).catch(() => false)) return true;
  await Location.startLocationUpdatesAsync(TASK, {
    accuracy: Location.Accuracy.High, timeInterval: 10000, distanceInterval: 10,
    showsBackgroundLocationIndicator: true, pausesUpdatesAutomatically: false,
    foregroundService: { notificationTitle: "BEKA", notificationBody: "Safety tracking is on", notificationColor: "#e11d48" },
  });
  return true;
}

export async function stopTracking() {
  trackingVersion++;
  foregroundWatch?.remove();
  foregroundWatch = null;
  await AsyncStorage.removeItem(ACTIVE_KEY);
  for (const listener of listeners) listener(null);
  if (await Location.hasStartedLocationUpdatesAsync(TASK).catch(() => false)) await Location.stopLocationUpdatesAsync(TASK);
}
