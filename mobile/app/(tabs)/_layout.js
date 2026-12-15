import React, { useEffect, useRef, useState } from "react";
import { View, Pressable, Keyboard, Platform, StyleSheet, Animated } from "react-native";
import { Tabs } from "expo-router";
import { BlurView } from "expo-blur";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Home, HandHeart, MessageCircleHeart, Users, Settings } from "lucide-react-native";
import { C } from "../../src/theme";
import { Text, TabInset } from "../../src/ui";
import { run, onRunChange, reduceMotionNow } from "../../src/transition";
import { checkForUpdate, firstNoticeFor } from "../../src/update";
import { toast } from "../../src/toast";

// Floating frosted bar. Five equal columns, so the middle one is exactly centred. Every tab is an
// icon with its name underneath; the active one turns orange. Talk is the larger orange circle.
const TABS = [
  { name: "index", label: "Home", Icon: Home },
  { name: "resources", label: "Resources", Icon: HandHeart },
  { name: "ask", label: "Talk", Icon: MessageCircleHeart, center: true },
  { name: "contacts", label: "Contacts", Icon: Users },
  { name: "more", label: "Settings", Icon: Settings },
];
const BAR_H = 72;

function Item({ tab, active, go }) {
  const { Icon } = tab; const color = active ? C.primary : C.navIcon;
  return (
    <Pressable onPress={() => go(tab.name)} accessibilityRole="tab" accessibilityLabel={tab.label} accessibilityState={{ selected: active }}
      style={{ flex: 1, height: BAR_H, alignItems: "center", justifyContent: "flex-end", paddingBottom: 14 }}>
      {({ pressed }) => (
        <View style={{ alignItems: "center", transform: [{ scale: pressed ? 0.94 : 1 }] }}>
          {tab.center ? (
            <View style={{ width: 60, height: 60, borderRadius: 30, backgroundColor: C.primary, alignItems: "center", justifyContent: "center", marginBottom: 3, shadowColor: C.primary, shadowOpacity: 0.35, shadowRadius: 10, shadowOffset: { width: 0, height: 4 }, elevation: 6, borderWidth: 3, borderColor: C.scheme === "dark" ? "#1E1814" : "#FFF6EE" }}>
              <Icon size={28} color="#fff" strokeWidth={2} />
            </View>
          ) : <Icon size={24} color={color} strokeWidth={active ? 2.3 : 1.9} style={{ marginBottom: 3 }} />}
          <Text numberOfLines={1} style={{ fontSize: 11, color, fontWeight: active ? "700" : "500" }}>{tab.label}</Text>
        </View>
      )}
    </Pressable>
  );
}

function TabBar({ state, navigation }) {
  const ins = useSafeAreaInsets(); const current = state.routes[state.index]?.name;
  const [kb, setKb] = useState(false);
  // After a login the bar waits below the screen edge and springs up as the cover lifts.
  // Once per run; never otherwise.
  const away = BAR_H + Math.max(ins.bottom, 10) + 40;
  const [slide] = useState(() => !run.homePlayed && (run.cover === "covering" || run.cover === "covered") && reduceMotionNow() !== true);
  const y = useRef(new Animated.Value(slide ? away : 0)).current;
  useEffect(() => {
    if (!slide) return;
    let done = false;
    const go = () => {
      if (done || (run.cover !== "lifting" && run.cover !== "idle")) return;
      done = true;
      Animated.spring(y, { toValue: 0, damping: 18, stiffness: 180, mass: 0.9, delay: 120, useNativeDriver: true }).start();
    };
    const unsub = onRunChange(go);
    go();
    return unsub;
  }, []);
  useEffect(() => {
    const a = Keyboard.addListener(Platform.OS === "ios" ? "keyboardWillShow" : "keyboardDidShow", () => setKb(true));
    const b = Keyboard.addListener(Platform.OS === "ios" ? "keyboardWillHide" : "keyboardDidHide", () => setKb(false));
    return () => { a.remove(); b.remove(); };
  }, []);
  if (kb) return <View style={{ height: 0 }} />;
  return (
    <View pointerEvents="box-none" style={{ height: 0 }}>
      <Animated.View pointerEvents="box-none" style={{ position: "absolute", left: 14, right: 14, bottom: Math.max(ins.bottom, 10) + 4, height: BAR_H, transform: [{ translateY: y }] }}>
        <View style={[StyleSheet.absoluteFill, { borderRadius: 36, overflow: "hidden", borderWidth: StyleSheet.hairlineWidth, borderColor: C.navBorder, shadowColor: "#000" }]}>
          {Platform.OS === "ios" ? <BlurView intensity={50} tint={C.scheme} style={StyleSheet.absoluteFill} /> : null}
          <View style={[StyleSheet.absoluteFill, { backgroundColor: Platform.OS === "ios" ? C.nav : C.scheme === "dark" ? "rgba(30,24,20,0.98)" : "rgba(255,246,238,0.98)" }]} />
        </View>
        <View style={{ flex: 1, flexDirection: "row", paddingHorizontal: 4 }}>
          {TABS.map((t) => <Item key={t.name} tab={t} active={current === t.name} go={(n) => navigation.navigate(n)} />)}
        </View>
      </Animated.View>
    </View>
  );
}

export default function TabsLayout() {
  const ins = useSafeAreaInsets();
  // A newer APK on the website: say so once per version, a few seconds after opening, as a toast
  // that never covers or blocks HELP. The download itself is in Settings.
  useEffect(() => {
    const t = setTimeout(async () => {
      const u = await checkForUpdate();
      if (u && (await firstNoticeFor(u.versionCode))) toast(`BEKA ${u.version || "update"} is ready. Open Settings to update.`, { tone: "info", ms: 6000 });
    }, 4000);
    return () => clearTimeout(t);
  }, []);
  return (
    <TabInset.Provider value={BAR_H + Math.max(ins.bottom, 10) + 4 + 16}>
      <Tabs tabBar={(props) => <TabBar {...props} />} screenOptions={{ headerShown: false, sceneStyle: { backgroundColor: C.bg } }}>
        <Tabs.Screen name="index" />
        <Tabs.Screen name="resources" />
        <Tabs.Screen name="ask" />
        <Tabs.Screen name="contacts" />
        <Tabs.Screen name="more" />
        <Tabs.Screen name="cases" options={{ href: null }} />
        <Tabs.Screen name="vault" options={{ href: null }} />
      </Tabs>
    </TabInset.Provider>
  );
}
