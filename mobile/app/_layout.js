import "../src/location"; // registers the background-location task at startup
import React, { useEffect, useRef, useState } from "react";
import { AppState, View, useColorScheme } from "react-native";
import { Stack, useRouter, useSegments } from "expo-router";
import { StatusBar } from "expo-status-bar";
import * as Notifications from "expo-notifications";
import { AuthProvider, useAuth } from "../src/auth";
import { watchConnectivity, flushQueue } from "../src/offlineQueue";
import { primerDone, subscribePrimer } from "../src/prefs";
import { deliverPanic, panicNotice } from "../src/panic";
import { ToastHost, toast } from "../src/toast";
import { C, applyScheme, applyMode, loadMode, saveMode, ModeCtx } from "../src/theme";
import LockScreen from "../src/LockScreen";
import { lockEnabled } from "../src/lock";
import Splash, { SPLASH_BG } from "../src/Splash";
import LoginCover from "../src/LoginCover";
import { useRun, holdNavigation } from "../src/transition";

function Gate() {
  const { user, loading } = useAuth();
  const segments = useSegments();
  const router = useRouter();
  const motion = useRun(); // re-checks routing when the login cover becomes opaque
  const [holdCheck, recheck] = useState(0);
  const [locked, setLocked] = useState(false);
  const [primer, setPrimer] = useState(null); // has the location permission screen been shown?
  const leftAt = useRef(0);
  useEffect(() => { if (user) primerDone().then(setPrimer); else setPrimer(null); }, [user?.id]);
  useEffect(() => subscribePrimer(() => setPrimer(true)), []);

  // App lock: lock on start and after 30 seconds in the background.
  useEffect(() => {
    if (!user) { setLocked(false); return; }
    lockEnabled().then((on) => on && setLocked(true));
    const sub = AppState.addEventListener("change", async (st) => {
      if (st === "background") leftAt.current = Date.now();
      else if (st === "active" && leftAt.current && Date.now() - leftAt.current > 30000 && (await lockEnabled())) setLocked(true);
    });
    return () => sub.remove();
  }, [user?.id]);

  useEffect(() => {
    if (loading) return;
    const group = segments[0];
    const inAuth = group === "login" || group === "register" || group === "verify" || group === "forgot";
    if (group === "decoy") return;
    // After a login, wait a moment (never more than 600 ms) so the cover can fade in first.
    if (user && inAuth && holdNavigation()) { const t = setTimeout(() => recheck((n) => n + 1), 650); return () => clearTimeout(t); }
    // Staff (responders, admins, super admins) have their own account from their administrator.
    // They never see the survivor terms screen, the location screen or emergency-contact setup.
    const staff = user && (user.role === "super_admin" || user.role === "admin" || user.role === "responder");
    if (staff && !["staff", "staff-case"].includes(group)) { router.replace("/staff"); return; }
    if (user && !staff && ["staff", "staff-case"].includes(group)) { router.replace("/(tabs)"); return; }
    if (user && !staff && !user.consent_at && group !== "consent") { router.replace("/consent"); return; }
    if (user && !staff && primer === null) return; // still checking
    if (user && !staff && primer === false && group !== "permissions") { router.replace("/permissions"); return; }
    if (!user && !inAuth) router.replace("/login");
    else if (user && (inAuth || (group === "consent" && user.consent_at))) router.replace(staff ? "/staff" : "/(tabs)");
  }, [user, loading, segments, primer, motion.cover, holdCheck]);

  useEffect(() => {
    if (!user) return;
    const retry = () => flushQueue(user.id, deliverPanic, (outcome, silent) => {
      if (silent && outcome.result) return;
      const notice = panicNotice(outcome, user?.emergency_title);
      toast(notice.text, { tone: notice.tone });
    }).catch(() => {});
    retry();
    const unsub = watchConnectivity(retry);
    const resume = AppState.addEventListener("change", (state) => { if (state === "active") retry(); });
    const timer = setInterval(retry, 60000);
    const sub = Notifications.addNotificationResponseReceivedListener((r) => {
      const caseId = r.notification.request.content.data?.case_id;
      if (user.role === "survivor" || user.role === "user") { if (caseId) router.push(`/case/${caseId}`); }
      else router.push("/staff");
    });
    return () => { clearInterval(timer); unsub(); resume.remove(); sub.remove(); };
  }, [user]);

  if (user && locked) return <LockScreen onUnlock={() => setLocked(false)} />;
  // While the sign-in state loads, the splash covers the screen: no spinner underneath.
  if (loading) return <View style={{ flex: 1, backgroundColor: SPLASH_BG }} />;
  return <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: C.bg } }} />;
}

export default function Root() {
  const [mode, setModeState] = useState(null);
  useEffect(() => { loadMode().then((m) => { applyMode(m); setModeState(m); }); }, []);
  const scheme = useColorScheme() === "dark" ? "dark" : "light";
  applyScheme(scheme);
  const setMode = (m) => { saveMode(m); applyMode(m); setModeState(m); };
  if (mode === null) return <View style={{ flex: 1, backgroundColor: SPLASH_BG }} />;
  return (
    <ModeCtx.Provider value={{ mode, setMode, scheme }}>
      <AuthProvider>
        <StatusBar style={scheme === "dark" ? "light" : "dark"} />
        <Gate key={scheme} />
        <LoginCover />
        <ToastHost />
        <Splash />
      </AuthProvider>
    </ModeCtx.Provider>
  );
}
