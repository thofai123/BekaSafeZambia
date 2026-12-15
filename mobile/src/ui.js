// Shared UI kit. Warm neutrals, one orange accent, the system font, large titles, grouped lists
// and bottom sheets. Every screen builds on these.
import React, { createContext, useContext, useEffect, useRef, useState } from "react";
import { View, Text as RNText, TextInput, Pressable, ScrollView, ActivityIndicator, StyleSheet, KeyboardAvoidingView, Platform, RefreshControl, Dimensions, Modal, Animated, Keyboard, Easing } from "react-native";
import * as Haptics from "expo-haptics";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useRouter, useSegments } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { LinearGradient } from "expo-linear-gradient";
import Svg, { Path } from "react-native-svg";
import { ChevronLeft, ChevronRight, ShieldCheck, Eye, EyeOff, Inbox, X } from "lucide-react-native";
import { C, B, S, E } from "./theme";
import { run, onRunChange, headerIntroWanted, headerIntroDone, authShellMounted, reduceMotion, reduceMotionNow } from "./transition";

// Space the floating tab bar takes at the bottom. Set by the tabs layout, 0 elsewhere.
export const TabInset = createContext(0);

export function Text({ style, ...p }) {
  return <RNText maxFontSizeMultiplier={1.3} {...p} style={[{ color: C.text }, style]} />;
}

// Large title on the page, like iOS. Pass back for pages you open from another page.
function FormScroll({ children, ...props }) {
  const scroll = useRef(null);
  const field = useRef(null);
  const reveal = () => {
    const input = field.current;
    if (input && input === TextInput.State.currentlyFocusedInput()) {
      scroll.current?.scrollResponderScrollNativeHandleToKeyboard(input, 16, true);
    }
  };
  useEffect(() => {
    const listener = Keyboard.addListener("keyboardDidShow", reveal);
    return () => listener.remove();
  }, []);
  return <ScrollView {...props} ref={scroll} onFocus={() => {
    field.current = TextInput.State.currentlyFocusedInput();
    if (Keyboard.isVisible()) requestAnimationFrame(reveal);
  }}>{children}</ScrollView>;
}

export function Screen({ title, subtitle, back, right, children, scroll = true, pad = true, bg, onRefresh, refreshing = false, scrollEnabled = true }) {
  const ins = useSafeAreaInsets(); const router = useRouter(); const tab = useContext(TabInset);
  const group = useSegments()[0];
  const taps = useRef([]);
  const start = useRef(null);
  // Child controls get first refusal. A scroll terminates the gesture.
  const blankTaps = {
    onStartShouldSetResponder: e => !["staff", "staff-case", "decoy", "login", "register", "verify", "forgot"].includes(group) && e.nativeEvent.touches.length === 1,
    onResponderGrant: e => { start.current = { ...e.nativeEvent, at: Date.now() }; },
    onResponderTerminate: () => { taps.current = []; start.current = null; },
    onResponderRelease: e => {
      const { pageX: x, pageY: y } = e.nativeEvent;
      const t = Date.now();
      const first = start.current;
      if (!first || t - first.at > 300 || Math.hypot(first.pageX - x, first.pageY - y) > 14) { taps.current = []; return; }
      taps.current = taps.current.filter(a => t - a.t < 850 && Math.hypot(a.x - x, a.y - y) < 45);
      taps.current.push({ t, x, y });
      if (taps.current.length === 3) { taps.current = []; router.replace("/decoy"); }
    },
  };
  const goBack = () => (router.canGoBack() ? router.back() : router.replace("/(tabs)"));
  const top = (
    <View style={{ paddingTop: ins.top + 6, paddingHorizontal: S.pad }}>
      {back || right ? (
        <View style={{ height: 44, flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
          {back ? <Pressable onPress={goBack} accessibilityLabel="Back" hitSlop={8} style={({ pressed }) => ({ width: 44, height: 44, marginLeft: -12, alignItems: "center", justifyContent: "center", opacity: pressed ? 0.5 : 1 })}><ChevronLeft size={30} color={C.primary} /></Pressable> : <View />}
          {right || null}
        </View>
      ) : null}
      {title ? (
        <View style={{ paddingTop: back || right ? 2 : 10, paddingBottom: 14 }}>
          <Text style={{ fontSize: 32, fontWeight: "700", letterSpacing: -0.7, lineHeight: 38 }}>{title}</Text>
          {subtitle ? <Text style={{ color: C.muted, fontSize: 16, lineHeight: 22, marginTop: 4 }}>{subtitle}</Text> : null}
        </View>
      ) : null}
    </View>
  );
  return (
    <View {...blankTaps} style={{ flex: 1, backgroundColor: bg || C.bg }}>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === "ios" ? "padding" : "height"}>
        {scroll ? (
          <FormScroll keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false} scrollEnabled={scrollEnabled}
            contentContainerStyle={{ paddingBottom: 28 + tab + (tab ? 0 : ins.bottom) }}
            refreshControl={onRefresh ? <RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={C.primary} colors={[C.primary]} /> : undefined}>
            {top}
            <View style={pad ? { paddingHorizontal: S.pad } : undefined}>{children}</View>
          </FormScroll>
        ) : (<>{top}<View style={[{ flex: 1 }, pad && { paddingHorizontal: S.pad }]}>{children}</View></>)}
      </KeyboardAvoidingView>
    </View>
  );
}

export const H1 = ({ children, style }) => <Text style={[{ fontSize: 22, fontWeight: "700", letterSpacing: -0.4, marginBottom: 6 }, style]}>{children}</Text>;
export const P = ({ children, style }) => <Text style={[{ color: C.muted, fontSize: 15, lineHeight: 22, marginBottom: 14 }, style]}>{children}</Text>;
export const Label = ({ children, style }) => <Text style={[{ fontSize: 13, fontWeight: "600", color: C.muted, marginBottom: 6, marginLeft: 2 }, style]}>{children}</Text>;
export const Err = ({ children, dark }) => (children ? <Text style={{ color: dark ? "#f87171" : C.dangerText, fontSize: 14, marginBottom: 10 }}>{children}</Text> : null);
export const SectionLabel = ({ children }) => <Text style={{ fontSize: 13, fontWeight: "600", color: C.muted, marginBottom: 8, marginLeft: 6, textTransform: "uppercase", letterSpacing: 0.6 }}>{children}</Text>;

// Surfaces separate by shade, not by borders.
export const Card = ({ children, style }) => <View style={[{ backgroundColor: C.card, borderRadius: 20, padding: 16, marginBottom: 12 }, style]}>{children}</View>;

// A rounded list with hairline dividers. Rows go inside.
export function Group({ title, footer, children, style }) {
  const kids = React.Children.toArray(children).filter(Boolean);
  return (
    <View style={[{ marginBottom: 24 }, style]}>
      {title ? <SectionLabel>{title}</SectionLabel> : null}
      <View style={{ backgroundColor: C.card, borderRadius: 20, overflow: "hidden" }}>
        {kids.map((k, i) => (<View key={i}>{k}{i < kids.length - 1 ? <View style={{ height: StyleSheet.hairlineWidth, backgroundColor: C.border, marginLeft: 16 }} /> : null}</View>))}
      </View>
      {footer ? <Text style={{ color: C.muted, fontSize: 13, lineHeight: 18, marginTop: 8, marginHorizontal: 6 }}>{footer}</Text> : null}
    </View>
  );
}
export function Row({ icon: Icon, title, sub, value, onPress, right, danger, chevron, leading }) {
  const body = (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 14, paddingHorizontal: 16, paddingVertical: 14, minHeight: 56 }}>
      {leading || (Icon ? <Icon size={22} color={danger ? C.dangerText : C.primary} /> : null)}
      <View style={{ flex: 1 }}>
        <Text style={{ fontSize: 17, color: danger ? C.dangerText : C.text }} numberOfLines={2}>{title}</Text>
        {sub ? <Text style={{ fontSize: 14, color: C.muted, marginTop: 2, lineHeight: 19 }} numberOfLines={2}>{sub}</Text> : null}
      </View>
      {value ? <Text style={{ color: C.muted, fontSize: 16 }}>{value}</Text> : null}
      {right || null}
      {chevron !== false && onPress && !right ? <ChevronRight size={20} color={C.muted} /> : null}
    </View>
  );
  return onPress ? <Pressable onPress={onPress} accessibilityRole="button" style={({ pressed }) => ({ backgroundColor: pressed ? C.mutedBg : "transparent" })}>{body}</Pressable> : body;
}

export function Input({ label, style, ...props }) {
  return (
    <View style={{ marginBottom: 14 }}>
      {label ? <Label>{label}</Label> : null}
      <TextInput placeholderTextColor={C.muted} autoCapitalize="none" selectionColor={C.primary} {...props}
        style={[{ backgroundColor: C.input, color: C.text, borderRadius: 14, paddingHorizontal: 16, height: 52, fontSize: 17 },
          props.multiline && { minHeight: 120, height: undefined, paddingTop: 14, textAlignVertical: "top" }, style]} />
    </View>
  );
}

export function Btn({ title, onPress, kind = "primary", busy, disabled, style, icon }) {
  const bg = kind === "primary" ? C.primary : kind === "danger" ? C.dangerBg : C.mutedBg;
  const color = kind === "primary" || kind === "danger" ? "#fff" : kind === "ghost" ? C.text : C.text;
  return (
    <Pressable onPress={onPress} disabled={busy || disabled} accessibilityRole="button"
      style={({ pressed }) => [{ height: 52, borderRadius: 14, backgroundColor: bg, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, marginBottom: 10, opacity: disabled ? 0.45 : 1, transform: [{ scale: pressed ? 0.97 : 1 }] }, style]}>
      {busy ? <ActivityIndicator color={color} /> : (<>{icon}<Text style={{ color, fontWeight: "600", fontSize: 17 }}>{title}</Text></>)}
    </Pressable>
  );
}

export function Chips({ options, value, onChange, labels = {} }) {
  return (
    <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8, marginBottom: 14 }}>
      {options.map((o) => {
        const on = value === o;
        return (<Pressable key={o} onPress={() => onChange(o)} style={({ pressed }) => ({ paddingHorizontal: 16, height: 40, borderRadius: 20, justifyContent: "center", backgroundColor: on ? C.primary : C.mutedBg, transform: [{ scale: pressed ? 0.97 : 1 }] })}><Text style={{ color: on ? "#fff" : C.text, fontSize: 15, fontWeight: "500" }}>{labels[o] || o.replace(/_/g, " ")}</Text></Pressable>);
      })}
    </View>
  );
}

// iOS-style segmented control: [[key, label], ...]
export function Segmented({ options, value, onChange }) {
  return (
    <View style={{ flexDirection: "row", backgroundColor: C.mutedBg, borderRadius: 12, padding: 3 }}>
      {options.map(([k, l]) => {
        const on = value === k;
        return (<Pressable key={k} onPress={() => onChange(k)} accessibilityRole="button" accessibilityState={{ selected: on }} style={{ flex: 1, height: 38, borderRadius: 9, alignItems: "center", justifyContent: "center", backgroundColor: on ? C.card : "transparent" }}><Text style={{ fontSize: 15, fontWeight: on ? "600" : "500", color: on ? C.text : C.muted }}>{l}</Text></Pressable>);
      })}
    </View>
  );
}

// Bottom sheet. Slides up in 260ms on the iOS drawer curve and leaves faster than it arrives.
export function Sheet({ visible, onClose, title, children }) {
  const ins = useSafeAreaInsets();
  const y = useRef(new Animated.Value(900)).current; const op = useRef(new Animated.Value(0)).current;
  const [mounted, setMounted] = useState(visible);
  const wanted = useRef(visible); wanted.current = visible;
  const anim = useRef(null);
  useEffect(() => {
    anim.current?.stop();
    if (visible) {
      setMounted(true);
      anim.current = Animated.parallel([Animated.timing(y, { toValue: 0, duration: 260, easing: E.drawer, useNativeDriver: true }), Animated.timing(op, { toValue: 1, duration: 200, useNativeDriver: true })]);
      anim.current.start();
    } else if (mounted) {
      anim.current = Animated.parallel([Animated.timing(y, { toValue: 900, duration: 200, easing: E.out, useNativeDriver: true }), Animated.timing(op, { toValue: 0, duration: 160, useNativeDriver: true })]);
      // Only remove the sheet if the close finished and nobody re-opened it meanwhile. An interrupted
      // close used to remove a sheet that had just been opened again, and its row then did nothing.
      anim.current.start(({ finished }) => { if (finished && !wanted.current) setMounted(false); });
    }
  }, [visible]);
  if (!mounted) return null;
  return (
    <Modal transparent visible animationType="none" onRequestClose={onClose} statusBarTranslucent>
      <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : "height"} style={{ flex: 1, justifyContent: "flex-end" }}>
        <Animated.View style={[StyleSheet.absoluteFill, { backgroundColor: C.scrim, opacity: op }]}><Pressable style={{ flex: 1 }} onPress={onClose} accessibilityLabel="Close" /></Animated.View>
          <Animated.View style={{ transform: [{ translateY: y }], backgroundColor: C.bg, borderTopLeftRadius: 28, borderTopRightRadius: 28, maxHeight: "90%", paddingBottom: ins.bottom + 12 }}>
            <View style={{ alignItems: "center", paddingTop: 8 }}><View style={{ width: 36, height: 5, borderRadius: 3, backgroundColor: C.border }} /></View>
            <View style={{ flexDirection: "row", alignItems: "center", paddingHorizontal: 20, paddingTop: 10, paddingBottom: 6 }}>
              <Text style={{ flex: 1, fontSize: 22, fontWeight: "700", letterSpacing: -0.4 }}>{title}</Text>
              <Pressable onPress={onClose} hitSlop={10} accessibilityLabel="Close" style={{ width: 32, height: 32, borderRadius: 16, backgroundColor: C.mutedBg, alignItems: "center", justifyContent: "center" }}><X size={16} color={C.muted} /></Pressable>
            </View>
            <FormScroll keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: 20, paddingTop: 10 }}>{children}</FormScroll>
          </Animated.View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

export const Center = ({ children }) => <View style={{ flex: 1, alignItems: "center", justifyContent: "center", padding: 24, backgroundColor: C.bg }}>{children}</View>;

// Status shown as a coloured dot and plain text. No pills.
const DOT = { blue: "#3b82f6", purple: "#a855f7", orange: "#f97316", green: "#22c55e", gray: "#9ca3af", yellow: "#eab308", red: "#ef4444" };
export function Badge({ label, tone = "gray", style }) {
  return (
    <View style={[{ flexDirection: "row", alignItems: "center", gap: 6 }, style]}>
      <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: DOT[tone] || DOT.gray }} />
      <Text style={{ color: C.muted, fontSize: 14, fontWeight: "500" }}>{label}</Text>
    </View>
  );
}
const STATUS = { reported: ["Reported", "blue"], received: ["Received", "blue"], assigned: ["Assigned", "purple"], dispatched: ["Dispatched", "orange"], acknowledged: ["Acknowledged", "orange"], in_progress: ["In progress", "orange"], escalated: ["Escalated", "red"], resolved: ["Resolved", "green"], closed: ["Closed", "gray"] };
const RISK = { low: ["Low risk", "green"], medium: ["Medium risk", "yellow"], high: ["High risk", "orange"], critical: ["Critical", "red"] };
export const StatusBadge = ({ status }) => { const [l, t] = STATUS[status] || [String(status || "Reported").replace(/_/g, " "), "gray"]; return <Badge label={l} tone={t} />; };
export const RiskBadge = ({ level }) => { const [l, t] = RISK[level] || RISK.medium; return <Badge label={l} tone={t} />; };

export function EmptyState({ icon: Icon = Inbox, title, description, children }) {
  return (
    <View style={{ alignItems: "center", paddingVertical: 48, paddingHorizontal: 16 }}>
      <Icon size={36} color={C.muted} strokeWidth={1.5} />
      <Text style={{ fontSize: 18, fontWeight: "600", marginTop: 14 }}>{title}</Text>
      {description ? <Text style={{ color: C.muted, fontSize: 15, textAlign: "center", marginTop: 4, maxWidth: 280, lineHeight: 21 }}>{description}</Text> : null}
      {children ? <View style={{ marginTop: 16 }}>{children}</View> : null}
    </View>
  );
}

// ------------------------------------------------------------------------------------------
// Auth screens (login, register, verify, forgot): dark brown gradient, orange wave header.
//
// Motion: on the first login screen after the splash, the header starts at full screen height
// and shrinks into place (once per app run). On every auth screen the form fades and slides up
// 12 px, one item after another. With Reduce Motion on: no movement, a quick fade only.

// Lets each form item know when to appear and where it sits in the sequence.
const StaggerCtx = createContext({ ready: true, reduce: false });

function StaggerItem({ index, children }) {
  const { ready, reduce } = useContext(StaggerCtx);
  const v = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (!ready) return;
    const a = reduce
      ? Animated.timing(v, { toValue: 1, duration: 120, useNativeDriver: true })
      : Animated.timing(v, { toValue: 1, duration: 380, delay: Math.min(index, 8) * 70, easing: E.out, useNativeDriver: true });
    a.start();
    return () => a.stop();
  }, [ready]);
  const translateY = reduce ? 0 : v.interpolate({ inputRange: [0, 1], outputRange: [12, 0] });
  return <Animated.View style={{ opacity: v, transform: [{ translateY }] }}>{children}</Animated.View>;
}

// Fragments (the login steps) are opened up so each real item gets its own step in the sequence.
// Keys keep the step's position, so switching steps mounts fresh items that fade in again.
function staggered(children, prefix = "") {
  const out = [];
  React.Children.toArray(children).forEach((c) => {
    if (React.isValidElement(c) && c.type === React.Fragment) out.push(...staggered(c.props.children, prefix + c.key));
    else out.push([prefix + (c?.key ?? out.length), c]);
  });
  return out;
}

export function AuthShell({ title = "Welcome to BEKA", subtitle = "Your safety, your power", children, compact }) {
  const ins = useSafeAreaInsets();
  const win = Dimensions.get("window").height;
  const h = Math.max(160, win * (compact ? 0.17 : 0.22));
  const headerH = h + ins.top * 0.4;
  // Decided once, when the screen mounts.
  const [intro] = useState(() => headerIntroWanted() && reduceMotionNow() !== true);
  const [reduce, setReduce] = useState(reduceMotionNow() === true);
  const [ready, setReady] = useState(!intro);
  const height = useRef(new Animated.Value(intro ? win : headerH)).current;

  useEffect(() => { authShellMounted(); reduceMotion().then(setReduce); }, []);
  useEffect(() => {
    if (!intro) return;
    let started = false;
    const start = () => {
      if (started || run.splash !== "left") return;
      started = true; headerIntroDone();
      Animated.timing(height, { toValue: headerH, duration: 700, easing: E.out, useNativeDriver: false }).start();
      setTimeout(() => setReady(true), 420); // the form follows as the header settles
    };
    start();
    const unsub = onRunChange(start);
    return unsub;
  }, []);

  const items = staggered(children);
  return (
    <LinearGradient colors={[B.authBg, B.authBg2]} style={{ flex: 1 }}>
      <StatusBar style="light" />
      <Animated.View style={{ height }}>
        <LinearGradient colors={[B.accent2, B.accent]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={{ ...StyleSheet.absoluteFillObject, alignItems: "center", justifyContent: "center", paddingTop: ins.top, paddingBottom: 24 }}>
          <ShieldCheck size={32} color="#fff" strokeWidth={1.8} />
          <Text style={{ color: "#fff", fontWeight: "700", fontSize: 19, marginTop: 10, letterSpacing: -0.3 }}>{title}</Text>
          <Text style={{ color: "rgba(255,255,255,0.75)", fontSize: 12, marginTop: 3 }}>{subtitle}</Text>
        </LinearGradient>
        <Svg viewBox="0 0 375 80" preserveAspectRatio="none" style={{ position: "absolute", bottom: -1, left: 0, width: "100%", height: 80 }}>
          <Path d="M0 40 C 70 80, 150 80, 210 50 C 270 20, 330 20, 375 45 L 375 80 L 0 80 Z" fill={B.authBg} opacity={0.5} />
          <Path d="M0 55 C 80 90, 160 70, 230 55 C 300 40, 340 50, 375 60 L 375 80 L 0 80 Z" fill={B.authBg} />
        </Svg>
      </Animated.View>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === "ios" ? "padding" : "height"}>
        <FormScroll keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: 28, paddingTop: 16, paddingBottom: 32 + ins.bottom, width: "100%", maxWidth: 440, alignSelf: "center" }}>
          <StaggerCtx.Provider value={{ ready, reduce }}>
            {items.map(([key, el], i) => (typeof el === "string" || typeof el === "number" ? el : <StaggerItem key={key} index={i}>{el}</StaggerItem>))}
          </StaggerCtx.Provider>
        </FormScroll>
      </KeyboardAvoidingView>
    </LinearGradient>
  );
}
export const AuthH = ({ children }) => <Text style={{ color: "#fff", fontSize: 21, fontWeight: "700", marginBottom: 4 }}>{children}</Text>;
export const AuthP = ({ children, style }) => <Text style={[{ color: "rgba(255,255,255,0.4)", fontSize: 14, marginBottom: 20 }, style]}>{children}</Text>;
export const AuthLink = ({ children, onPress, style }) => <Text onPress={onPress} style={[{ color: B.accent, fontWeight: "600", fontSize: 13 }, style]}>{children}</Text>;

export function DInput({ label, secure, style, ...props }) {
  const [show, setShow] = React.useState(false); const [focus, setFocus] = React.useState(false);
  return (
    <View style={{ marginBottom: 12 }}>
      {label ? <Text style={{ color: "rgba(255,255,255,0.45)", fontSize: 12, fontWeight: "500", marginBottom: 6 }}>{label}</Text> : null}
      <View>
        <TextInput placeholderTextColor="rgba(255,255,255,0.3)" autoCapitalize="none" selectionColor={B.accent} secureTextEntry={secure && !show} {...props}
          onFocus={() => setFocus(true)} onBlur={() => setFocus(false)}
          style={[{ height: 48, borderRadius: 12, backgroundColor: "rgba(255,255,255,0.07)", borderWidth: 1, borderColor: focus ? B.accent : "rgba(255,255,255,0.12)", color: "#fff", fontSize: 15, paddingHorizontal: 16, paddingRight: secure ? 44 : 16 }, style]} />
        {secure ? <Pressable onPress={() => setShow(!show)} hitSlop={8} accessibilityLabel={show ? "Hide password" : "Show password"} style={{ position: "absolute", right: 0, top: 0, width: 44, height: 48, alignItems: "center", justifyContent: "center" }}>{show ? <EyeOff size={16} color="rgba(255,255,255,0.35)" /> : <Eye size={16} color="rgba(255,255,255,0.35)" />}</Pressable> : null}
      </View>
    </View>
  );
}

// The orange gradient call-to-action used across the PWA's auth flow.
// While busy it shrinks to a 52 px circle with three pulsing dots, and grows back when done.
// Change shakeKey (for example a counter in the screen) to shake it after a failed attempt.
const PILL = 52;
export function HeroBtn({ title, onPress, busy, disabled, icon, right, style, shakeKey }) {
  const [full, setFull] = useState(0);
  const [reduce, setReduce] = useState(reduceMotionNow() === true);
  const width = useRef(new Animated.Value(0)).current;   // JS driver: layout
  const label = useRef(new Animated.Value(busy ? 0 : 1)).current;
  const shake = useRef(new Animated.Value(0)).current;
  const dots = useRef([0, 1, 2].map(() => new Animated.Value(0.35))).current;
  const first = useRef(true);
  useEffect(() => { reduceMotion().then(setReduce); }, []);

  // Busy: label out, width in, dots on. Done: width out, label back.
  useEffect(() => {
    if (first.current) { first.current = false; if (!busy) return; }
    const shrink = busy && full && !reduce;
    const anims = [Animated.timing(label, { toValue: busy ? 0 : 1, duration: reduce ? 120 : busy ? 140 : 220, delay: busy || reduce ? 0 : 260, useNativeDriver: true })];
    if (full && !reduce) anims.push(Animated.timing(width, { toValue: shrink ? PILL : full, duration: 450, easing: Easing.inOut(Easing.ease), useNativeDriver: false }));
    Animated.parallel(anims).start();
    if (!busy || reduce) { dots.forEach((d) => d.setValue(busy ? 1 : 0.35)); return; }
    const loop = Animated.loop(Animated.stagger(140, dots.map((d) => Animated.sequence([
      Animated.timing(d, { toValue: 1, duration: 280, useNativeDriver: true }),
      Animated.timing(d, { toValue: 0.35, duration: 280, useNativeDriver: true }),
    ]))));
    loop.start();
    return () => loop.stop();
  }, [busy]);

  useEffect(() => {
    if (!shakeKey) return;
    if (reduce) return;
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error).catch(() => {});
    shake.setValue(0);
    Animated.sequence([8, -8, 6, -6, 3, 0].map((x) => Animated.timing(shake, { toValue: x, duration: 50, useNativeDriver: true }))).start();
  }, [shakeKey]);

  const onLayout = (e) => {
    const w = Math.round(e.nativeEvent.layout.width);
    if (w && w !== full) { setFull(w); width.setValue(busy && !reduce ? PILL : w); }
  };
  const radius = full ? width.interpolate({ inputRange: [PILL, Math.max(full, PILL + 1)], outputRange: [PILL / 2, 14], extrapolate: "clamp" }) : 14;
  return (
    <Animated.View style={[{ marginBottom: 12, transform: [{ translateX: shake }] }, style]}>
      <Pressable onPress={onPress} disabled={busy || disabled} onLayout={onLayout} accessibilityRole="button" accessibilityLabel={title}
        accessibilityState={{ busy: !!busy, disabled: !!(busy || disabled) }}
        style={({ pressed }) => ({ alignItems: "center", opacity: disabled ? 0.5 : 1, transform: [{ scale: pressed ? 0.98 : 1 }] })}>
        <Animated.View style={{ width: full ? width : "100%", height: PILL, borderRadius: radius, backgroundColor: B.accent, shadowColor: B.accent, shadowOpacity: 0.4, shadowRadius: 12, shadowOffset: { width: 0, height: 8 }, elevation: 8 }}>
          <Animated.View style={[StyleSheet.absoluteFill, { borderRadius: radius, overflow: "hidden" }]}>
            <LinearGradient colors={[B.accent, B.accent2]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={StyleSheet.absoluteFill} />
          </Animated.View>
          <Animated.View style={{ flex: 1, opacity: label, flexDirection: "row", alignItems: "center", justifyContent: right ? "flex-start" : "center", gap: 12, paddingHorizontal: 18, overflow: "hidden" }}>
            {icon}<Text numberOfLines={1} style={{ color: "#fff", fontWeight: "700", fontSize: 15, flexShrink: 1 }}>{title}</Text>{right ? <View style={{ marginLeft: "auto", opacity: 0.7 }}>{right}</View> : null}
          </Animated.View>
          {busy ? (
            <View pointerEvents="none" style={[StyleSheet.absoluteFill, { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 5 }]}>
              {dots.map((d, i) => <Animated.View key={i} style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: "#fff", opacity: d }} />)}
            </View>
          ) : null}
        </Animated.View>
      </Pressable>
    </Animated.View>
  );
}

export function timeAgo(d) {
  const s = Math.max(1, Math.round((Date.now() - new Date(d).getTime()) / 1000));
  if (s < 60) return "just now"; if (s < 3600) return `${Math.round(s / 60)} min ago`;
  if (s < 86400) return `${Math.round(s / 3600)} h ago`; return `${Math.round(s / 86400)} d ago`;
}
// Round avatar with the first letter, as in the PWA's top bar.
export const Avatar = ({ name = "U", size = 40 }) => (
  <View style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: "rgba(225,85,25,0.12)", alignItems: "center", justifyContent: "center" }}>
    <Text style={{ color: C.primary, fontWeight: "700", fontSize: size * 0.4 }}>{String(name).charAt(0).toUpperCase()}</Text>
  </View>
);

