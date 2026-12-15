// Animated splash. Cold start only: it is mounted once by Root, never on resume, after the app
// lock or for a notification that opens the app.
//
// It continues the native splash on the same dark background, plays a short intro while the
// sign-in state loads, then hands over: to the login screen (whose header then shrinks into
// place) or, when someone is already signed in, straight into the app with a fade.
// The intro never makes anyone wait: at most 2 seconds when loading is quick. When loading is
// slow the logo stays and gently pulses until it is ready (no spinner).
import React, { useEffect, useRef, useState } from "react";
import { Animated, StyleSheet, View } from "react-native";
import Constants from "expo-constants";
import * as Notifications from "expo-notifications";
import { StatusBar } from "expo-status-bar";
import { ShieldCheck } from "lucide-react-native";
import { useAuth } from "./auth";
import { Text } from "./ui";
import { B, E } from "./theme";
import { run, splashStarted, splashLeft, reduceMotion } from "./transition";

// Exactly the native splash colour from app.json, so there is no flash between the two.
export const SPLASH_BG = Constants.expoConfig?.splash?.backgroundColor || B.authBg2;

const INTRO_MS = 1100;  // wordmark in, tagline in, a short hold
const MAX_MS = 2000;    // when loading is already done, never longer than this
const OUT_MS = 260;

// Was the app opened by tapping a notification? Then no intro, just get out of the way.
async function openedFromNotification() {
  try {
    const get = Notifications.getLastNotificationResponse || Notifications.getLastNotificationResponseAsync;
    return !!(await get?.());
  } catch { return false; }
}

export default function Splash() {
  const { user, loading } = useAuth();
  const [gone, setGone] = useState(run.splash === "left");
  const mark = useRef(new Animated.Value(0)).current;     // wordmark opacity and scale
  const tag = useRef(new Animated.Value(0)).current;      // tagline opacity
  const fade = useRef(new Animated.Value(1)).current;     // whole splash
  const pulse = useRef(new Animated.Value(1)).current;
  const started = useRef(Date.now());
  const quick = useRef(false);     // reduce motion or notification launch
  const introOver = useRef(false);
  const leaving = useRef(false);
  const pulseLoop = useRef(null);
  const latest = useRef({ user, loading });
  latest.current = { user, loading };

  const leave = () => {
    if (leaving.current) return;
    leaving.current = true;
    pulseLoop.current?.stop();
    const toLogin = !latest.current.user;
    const go = () => {
      splashLeft({ toLogin });
      Animated.timing(fade, { toValue: 0, duration: quick.current ? 120 : OUT_MS, easing: E.out, useNativeDriver: true }).start(() => setGone(true));
    };
    if (!toLogin) return go();
    // Let Gate finish moving to the login screen before revealing it (at most 400 ms).
    const t0 = Date.now();
    const wait = () => (Date.now() - t0 > 400 || run.authShellReady ? go() : setTimeout(wait, 30));
    wait();
  };
  const maybeLeave = () => { if (introOver.current && !latest.current.loading) leave(); };

  useEffect(() => {
    if (run.splash !== "none") return; // already played this run
    splashStarted();
    let cancelled = false;
    Promise.all([reduceMotion(), openedFromNotification()]).then(([reduce, fromNotification]) => {
      if (cancelled) return;
      quick.current = reduce || fromNotification;
      if (quick.current) {
        // No intro. Reduce Motion: the logo appears without moving. Opened from a notification:
        // no logo at all, only the plain dark background until loading is done.
        if (!fromNotification) { mark.setValue(1); tag.setValue(1); }
        introOver.current = true; maybeLeave();
        return;
      }
      Animated.timing(mark, { toValue: 1, duration: 500, easing: E.out, useNativeDriver: true }).start();
      Animated.timing(tag, { toValue: 1, duration: 400, delay: 200, easing: E.out, useNativeDriver: true }).start();
      const left = Math.max(0, INTRO_MS - (Date.now() - started.current));
      setTimeout(() => {
        introOver.current = true;
        if (!latest.current.loading) return leave();
        // Slow start: keep the logo with a soft pulse until loading is done.
        pulseLoop.current = Animated.loop(Animated.sequence([
          Animated.timing(pulse, { toValue: 0.55, duration: 900, useNativeDriver: true }),
          Animated.timing(pulse, { toValue: 1, duration: 900, useNativeDriver: true }),
        ]));
        pulseLoop.current.start();
      }, left);
    });
    // Hard cap for the fast case: if loading finished, never show the splash past 2 seconds.
    const cap = setTimeout(() => { introOver.current = true; maybeLeave(); }, MAX_MS);
    return () => { cancelled = true; clearTimeout(cap); pulseLoop.current?.stop(); };
  }, []);

  useEffect(() => { if (!loading) maybeLeave(); }, [loading]);

  if (gone) return null;
  const scale = mark.interpolate({ inputRange: [0, 1], outputRange: [0.94, 1] });
  return (
    <Animated.View pointerEvents={leaving.current ? "none" : "auto"} style={[StyleSheet.absoluteFill, { backgroundColor: SPLASH_BG, opacity: fade, alignItems: "center", justifyContent: "center" }]}
      accessibilityLabel="BEKA is starting" accessible>
      <StatusBar style="light" />
      <Animated.View style={{ alignItems: "center", opacity: Animated.multiply(mark, pulse), transform: [{ scale }] }}>
        <ShieldCheck size={56} color="#fff" strokeWidth={1.6} />
        <Text style={{ color: "#fff", fontWeight: "800", fontSize: 34, letterSpacing: 8, marginTop: 16, marginLeft: 8 }}>BEKA</Text>
      </Animated.View>
      <Animated.View style={{ opacity: Animated.multiply(tag, pulse), marginTop: 10 }}>
        <Text style={{ color: B.taglineSub, fontSize: 14, fontWeight: "500", letterSpacing: 0.4 }}>Your safety, your power</Text>
      </Animated.View>
    </Animated.View>
  );
}
