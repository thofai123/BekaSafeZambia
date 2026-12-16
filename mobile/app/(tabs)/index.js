import React, { useContext, useEffect, useRef, useState } from "react";
import { View, Pressable, Animated, Easing, Switch, Alert, ActivityIndicator, AccessibilityInfo, ScrollView, Linking } from "react-native";
import * as Haptics from "expo-haptics";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { useRouter } from "expo-router";
import { useAudioRecorder, RecordingPresets, AudioModule, setAudioModeAsync } from "expo-audio";
import Svg, { Defs, RadialGradient, Stop, Circle } from "react-native-svg";
import { X, FileText, FolderOpen } from "lucide-react-native";
import { api, entity } from "../../src/api";
import { stopTracking, getActiveCase, onActiveCase, requireLocation, useLocationPermission } from "../../src/location";
import { useAuth } from "../../src/auth";
import { usePanicCountdown } from "../../src/usePanicCountdown";
import { sendPanic, panicNotice } from "../../src/panic";
import { Screen, Text, Btn, TabInset } from "../../src/ui";
import { C, E } from "../../src/theme";
import { toast } from "../../src/toast";
import { useScreenshotGuard } from "../../src/prefs";
import { homeEntranceMode, screenRevealed, homeEntranceStarted, onRunChange, reduceMotion } from "../../src/transition";

const HOLD_MS = 2500;
const CLIP_MS = 20000;
const SIZE = 208;
const TAGLINES = [
  { text: "Tapali ukwikalafye.", lang: "Bemba" }, { text: "Simuli nokha.", lang: "Nyanja" }, { text: "Tamuli yeka yeka.", lang: "Tonga" },
  { text: "Ha mu inzi mwanaa.", lang: "Lozi" }, { text: "Tamwena bene.", lang: "Kaonde" },
];

// Soft orange glow around HELP. Android ignores coloured shadows, so the glow is drawn as rings.
// One ring slowly breathes; it stays still when the phone's Reduce Motion setting is on.
function Breathe() {
  const v = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    let loop;
    AccessibilityInfo.isReduceMotionEnabled().then((reduce) => {
      if (reduce) return;
      loop = Animated.loop(Animated.sequence([Animated.timing(v, { toValue: 1, duration: 1700, easing: Easing.inOut(Easing.ease), useNativeDriver: true }), Animated.timing(v, { toValue: 0, duration: 1700, easing: Easing.inOut(Easing.ease), useNativeDriver: true })]));
      loop.start();
    });
    return () => loop?.stop();
  }, []);
  const ring = (size, alpha) => ({ position: "absolute", width: size, height: size, borderRadius: size / 2, backgroundColor: C.primary, opacity: alpha });
  const dark = C.scheme === "dark";
  return (<>
    <View pointerEvents="none" style={ring(SIZE + 70, dark ? 0.1 : 0.12)} />
    <View pointerEvents="none" style={ring(SIZE + 40, dark ? 0.18 : 0.2)} />
    <Animated.View pointerEvents="none" style={[ring(SIZE + 70, 1), { opacity: v.interpolate({ inputRange: [0, 1], outputRange: [0.12, dark ? 0.42 : 0.38] }), transform: [{ scale: v.interpolate({ inputRange: [0, 1], outputRange: [0.97, 1.16] }) }] }]} />
  </>);
}

function Tagline() {
  const [i, setI] = useState(0); const a = useRef(new Animated.Value(1)).current;
  useEffect(() => {
    const t = setInterval(() => {
      Animated.timing(a, { toValue: 0, duration: 300, useNativeDriver: true }).start(() => { setI((n) => (n + 1) % TAGLINES.length); Animated.timing(a, { toValue: 1, duration: 500, useNativeDriver: true }).start(); });
    }, 4000);
    return () => clearInterval(t);
  }, []);
  return (
    <Animated.View style={{ alignItems: "center", opacity: a, minHeight: 48 }}>
      <Text style={{ color: C.primary, fontSize: 18, fontWeight: "600", letterSpacing: 0.3 }}>{TAGLINES[i].text}</Text>
      <Text style={{ color: C.muted, fontSize: 12, fontWeight: "600", letterSpacing: 1.6, textTransform: "uppercase", marginTop: 4 }}>{TAGLINES[i].lang}</Text>
    </Animated.View>
  );
}

// Entrance, once per app run, for survivors on Home: the tagline drops in, HELP grows into place
// and the bottom block rises, 60 ms apart, all within about 600 ms. Opacity and transform only,
// on the native driver, so nothing shifts and every control can be touched from the first frame.
// HELP never starts invisible. After a login it waits for the cover to lift; on a cold start it
// is only a short fade as the splash leaves.
function useHomeEntrance(eligible) {
  const [mode] = useState(() => (eligible ? homeEntranceMode() : "none"));
  const v = useRef([0, 1, 2].map(() => new Animated.Value(mode === "none" ? 1 : 0))).current;
  const [reduce, setReduce] = useState(false);
  useEffect(() => {
    if (mode === "none") return;
    let started = false;
    let unsub = () => {};
    reduceMotion().then((r) => {
      setReduce(r);
      const go = () => {
        if (started || !screenRevealed(mode)) return;
        started = true; unsub(); homeEntranceStarted();
        const quick = r || mode === "fade";
        Animated.stagger(quick ? 0 : 60, v.map((x) => Animated.timing(x, { toValue: 1, duration: r ? 120 : quick ? 220 : 420, easing: E.out, useNativeDriver: true }))).start();
      };
      unsub = onRunChange(go);
      go();
    });
    return () => unsub();
  }, []);
  const move = mode === "full" && !reduce;
  return {
    tagline: { opacity: v[0], transform: move ? [{ translateY: v[0].interpolate({ inputRange: [0, 1], outputRange: [-8, 0] }) }] : [] },
    help: { opacity: v[1].interpolate({ inputRange: [0, 1], outputRange: [0.35, 1] }), transform: move ? [{ scale: v[1].interpolate({ inputRange: [0, 1], outputRange: [0.92, 1] }) }] : [] },
    bottom: { opacity: v[2], transform: move ? [{ translateY: v[2].interpolate({ inputRange: [0, 1], outputRange: [16, 0] }) }] : [] },
  };
}

export default function Home() {
  useScreenshotGuard();
  const { user } = useAuth();
  const enter = useHomeEntrance(!!user && (user.role === "survivor" || user.role === "user"));
  const [quietNotice, setQuietNotice] = useState("");
  const router = useRouter(); const tab = useContext(TabInset);
  const [silent, setSilent] = useState(false);
  const [state, setState] = useState("idle"); // idle | counting | sending
  const countdown = usePanicCountdown(send, () => {
    if (!silent) Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
  });
  const [tracking, setTracking] = useState(null); // case id while live location is being shared
  const [locationOn, setLocationOn] = useLocationPermission();
  const askLocation = async () => setLocationOn(await requireLocation());
  const [recording, setRecording] = useState(false);
  const [pressing, setPressing] = useState(false);
  const progress = useRef(new Animated.Value(0)).current;
  const timer = useRef(null);

  const recorder = useAudioRecorder(RecordingPresets.HIGH_QUALITY);

  useEffect(() => {
    let current = true;
    getActiveCase().then((id) => { if (current) setTracking(id); });
    const unsubscribe = onActiveCase((id) => {
      current = false;
      setTracking(id);
      setQuietNotice("");
    });
    return () => { current = false; unsubscribe(); };
  }, []);
  useEffect(() => () => { clearTimeout(timer.current); }, []);

  const begin = () => {
    if (state === "sending") return;
    // Location is required for an alert: pressing HELP without it asks for permission instead.
    if (locationOn !== true) { askLocation(); return; }
    setPressing(true);
    if (!silent) Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    Animated.timing(progress, { toValue: 1, duration: HOLD_MS, easing: Easing.linear, useNativeDriver: false }).start();
    timer.current = setTimeout(afterHold, HOLD_MS);
  };
  const cancel = () => { setPressing(false); clearTimeout(timer.current); progress.stopAnimation(); progress.setValue(0); };

  // Optional: only if the person switched this on in Settings.
  async function recordClip(caseId) {
    if ((await AsyncStorage.getItem("beka_audio_optin")) !== "1") return;
    try {
      const perm = await AudioModule.requestRecordingPermissionsAsync();
      if (!perm.granted) return;
      await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true });
      await recorder.prepareToRecordAsync();
      recorder.record(); setRecording(true);
      await new Promise((r) => setTimeout(r, CLIP_MS));
      await recorder.stop(); setRecording(false);
      const uri = recorder.uri; if (!uri) return;
      const form = new FormData();
      form.append("file", { uri, name: `panic-${Date.now()}.m4a`, type: "audio/mp4" });
      const up = await api("POST", "/integrations/upload", form, { form: true, timeout: 60000 });
      await entity("EvidenceVault").create({ file_url: up.file_url, file_name: "Panic audio", file_type: "audio", case_id: caseId, is_sensitive: true });
    } catch { setRecording(false); }
  }

  // After the hold, a short countdown gives time to cancel, so a child or an accident can't send an alert.
  async function afterHold() {
    setPressing(false); progress.setValue(0);
    countdown.start();
  }
  const abort = () => { if (countdown.cancel()) toast("Cancelled. No alert was sent.", { tone: "info", ms: 3000 }); };

  async function send() {
    if (!silent) Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
    setState("sending");
    const outcome = await sendPanic({ owner: user.id, silent });
    setState("idle");
    const notice = panicNotice(outcome, user?.emergency_title);
    setQuietNotice(silent ? notice.text : "");
    if (!silent || outcome.error) toast(notice.text, { tone: notice.tone, ms: 6000 });
    if (outcome.result) {
      setTracking(outcome.result.case_id);
      recordClip(outcome.result.case_id);
    }
  }

  const imSafe = () => Alert.alert("Stop sharing your location?", "Responders keep your alert. They just stop getting your live location.", [
    { text: "Keep sharing", style: "cancel" },
    { text: "I'm safe", onPress: async () => { await stopTracking(); setTracking(null); toast("Location sharing stopped.", { tone: "info", ms: 3000 }); } },
    { text: "It was a mistake", onPress: async () => {
      try { await entity("Message").create({ case_id: tracking, message: "Automatic note: the person says this alert was a mistake and they are safe." }); } catch {}
      await stopTracking(); setTracking(null); toast("Thank you. Responders were told it was a mistake.", { tone: "info", ms: 4000 });
    } },
  ]);

  const fill = progress.interpolate({ inputRange: [0, 1], outputRange: ["0%", "100%"] });
  const quickExit = (
    <Pressable onPress={() => router.replace("/decoy")} accessibilityLabel="Quick exit" hitSlop={8} style={({ pressed }) => ({ flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: 14, height: 36, borderRadius: 18, backgroundColor: C.mutedBg, opacity: pressed ? 0.6 : 1 })}>
      <X size={14} color={C.muted} /><Text style={{ color: C.muted, fontSize: 14, fontWeight: "600" }}>Quick exit</Text>
    </Pressable>
  );

  return (
    <Screen right={quickExit} scroll={false} pad={false}>
      <Animated.View style={[{ alignItems: "center", paddingTop: 12 }, enter.tagline]}><Tagline /></Animated.View>

      <View style={{ flex: 1, alignItems: "center", justifyContent: "center", paddingHorizontal: 20 }}>
        <Animated.View style={[{ width: SIZE + 110, height: SIZE + 110, alignItems: "center", justifyContent: "center" }, enter.help]}>
          <Breathe />
          <Pressable onPressIn={begin} onPressOut={cancel} disabled={state !== "idle" || countdown.seconds !== null} accessibilityRole="button" accessibilityLabel={locationOn === false ? "Help. Location is off. Press to turn it on." : "Help. Press and hold for 3 seconds to send an alert."}
            style={{ width: SIZE, height: SIZE, borderRadius: SIZE / 2, alignItems: "center", justifyContent: "center", overflow: "hidden", shadowColor: C.primary, shadowOpacity: C.scheme === "dark" ? 0.5 : 0.35, shadowRadius: pressing ? 26 : 20, shadowOffset: { width: 0, height: 8 }, elevation: 12, transform: [{ scale: pressing ? 0.96 : 1 }] }}>
            <Svg width={SIZE} height={SIZE} style={{ position: "absolute" }}>
              <Defs><RadialGradient id="btn" cx="38%" cy="32%" r="80%"><Stop offset="0" stopColor="#fb923c" /><Stop offset="1" stopColor={pressing ? "#c2410c" : "#ea580c"} /></RadialGradient></Defs>
              <Circle cx={SIZE / 2} cy={SIZE / 2} r={SIZE / 2} fill="url(#btn)" />
            </Svg>
            <Animated.View style={{ position: "absolute", left: 0, bottom: 0, width: "100%", height: fill, backgroundColor: "rgba(0,0,0,0.2)" }} />
            {state === "sending" ? <><ActivityIndicator size="large" color="#1A0F08" /><Text>Sending alert...</Text></> : (<>
              <Text style={{ color: "rgba(26,15,8,0.7)", fontSize: 12, letterSpacing: 2, fontWeight: "700", marginBottom: 4 }}>HOLD TO GET</Text>
              <Text style={{ color: "#1A0F08", fontSize: 46, fontWeight: "800", letterSpacing: -0.5 }}>HELP</Text>
            </>)}
          </Pressable>
        </Animated.View>
      </View>

      <Animated.View style={[{ paddingHorizontal: 20, paddingBottom: tab + 4 }, enter.bottom]}>
        {quietNotice ? <Text>{quietNotice}</Text> : null}
        {locationOn === false ? (
          <View style={{ backgroundColor: C.card, borderRadius: 16, padding: 14, marginBottom: 14 }}>
            <Text style={{ fontSize: 16, fontWeight: "600" }}>Turn on location to use HELP</Text>
            <Text style={{ color: C.muted, fontSize: 14, lineHeight: 20, marginTop: 2, marginBottom: 12 }}>An alert always includes where you are, so responders can find you. In immediate danger, call 991.</Text>
            <View style={{ flexDirection: "row", gap: 10 }}>
              <Btn title="Turn on location" onPress={askLocation} style={{ flex: 1, marginBottom: 0 }} />
              <Btn title="Call 991" kind="soft" onPress={() => Linking.openURL("tel:991").catch(() => {})} style={{ flex: 1, marginBottom: 0 }} />
            </View>
          </View>
        ) : null}
        {tracking ? (
          <View style={{ flexDirection: "row", alignItems: "center", backgroundColor: C.card, borderRadius: 16, paddingVertical: 10, paddingLeft: 16, paddingRight: 8, marginBottom: 14 }}>
            <View style={{ width: 9, height: 9, borderRadius: 5, backgroundColor: C.ok, marginRight: 10 }} />
            <Text style={{ flex: 1, fontSize: 15, fontWeight: "500" }}>Active emergency alert</Text>
            <Pressable onPress={imSafe} hitSlop={8} style={({ pressed }) => ({ paddingHorizontal: 14, height: 36, borderRadius: 18, backgroundColor: C.mutedBg, alignItems: "center", justifyContent: "center", opacity: pressed ? 0.6 : 1 })}><Text style={{ fontSize: 15, fontWeight: "600", color: C.primary }}>I'm safe</Text></Pressable>
          </View>
        ) : null}
        <View style={{ flexDirection: "row", alignItems: "center", marginBottom: 14, paddingHorizontal: 4 }}>
          <View style={{ flex: 1 }}><Text style={{ fontSize: 16, fontWeight: "600" }}>Silent mode</Text><Text style={{ color: C.muted, fontSize: 13, marginTop: 1 }}>No vibration or sound when you trigger</Text></View>
          <Switch value={silent} onValueChange={setSilent} trackColor={{ true: C.primary, false: C.border }} thumbColor="#fff" />
        </View>
        <View style={{ flexDirection: "row", gap: 12 }}>
          {[["Report", FileText, "/report"], ["My cases", FolderOpen, "/(tabs)/cases"]].map(([label, Icon, href]) => (
            <Pressable key={label} onPress={() => router.push(href)} style={({ pressed }) => ({ flex: 1, height: 56, borderRadius: 18, backgroundColor: C.card, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 10, transform: [{ scale: pressed ? 0.97 : 1 }] })}>
              <Icon size={20} color={C.primary} /><Text style={{ fontSize: 16, fontWeight: "600" }}>{label}</Text>
            </Pressable>
          ))}
        </View>
      </Animated.View>

      {countdown.seconds !== null ? (
        <View style={{ position: "absolute", left: 0, right: 0, top: 0, bottom: 0, backgroundColor: C.bg, alignItems: "center", justifyContent: "center", paddingHorizontal: 32 }}>
          <Text style={{ color: C.muted, fontSize: 17, marginBottom: 8 }}>Sending your emergency alert in</Text>
          <Text style={{ fontSize: 120, fontWeight: "800", color: C.primary, lineHeight: 130 }}>{countdown.seconds}</Text>
          <Text style={{ color: C.muted, fontSize: 16, textAlign: "center", lineHeight: 23, marginTop: 8, marginBottom: 36 }}>Tap CANCEL to stop this alert before it is sent.</Text>
          <Pressable onPress={abort} accessibilityRole="button" style={({ pressed }) => ({ width: "100%", height: 60, borderRadius: 18, backgroundColor: C.card, alignItems: "center", justifyContent: "center", transform: [{ scale: pressed ? 0.97 : 1 }] })}><Text style={{ fontSize: 19, fontWeight: "700" }}>CANCEL</Text></Pressable>
        </View>
      ) : null}
    </Screen>
  );
}
