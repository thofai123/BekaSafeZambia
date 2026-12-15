// Login to Home: a full-screen cover in the login header's orange gradient. It fades in over the
// login screen (220 ms), stays while Gate changes route, then lifts away upward with a curved
// bottom edge (450 ms) to reveal wherever Gate went: Home, staff, consent or permissions.
// Under 900 ms in all. It only runs after a login that login.js armed, and it unmounts as soon as
// it is done, so it can never trap touches.
import React, { useEffect, useRef, useState } from "react";
import { Animated, Dimensions, StyleSheet } from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import Svg, { Path } from "react-native-svg";
import { ShieldCheck } from "lucide-react-native";
import { B, E } from "./theme";
import { run, onRunChange, coverOpaque, coverLifting, coverDone, reduceMotionNow } from "./transition";

const EDGE = 80; // height of the curved bottom edge

export default function LoginCover() {
  const [on, setOn] = useState(false);
  const op = useRef(new Animated.Value(0)).current;
  const y = useRef(new Animated.Value(0)).current;
  const [lifting, setLifting] = useState(false);

  useEffect(() => onRunChange(() => {
    if (run.cover !== "covering" || on) return;
    setOn(true);
    const reduce = reduceMotionNow() === true;
    const H = Dimensions.get("window").height;
    op.setValue(0); y.setValue(0);
    Animated.timing(op, { toValue: 1, duration: reduce ? 120 : 220, easing: E.out, useNativeDriver: true }).start(() => {
      coverOpaque(); // Gate now changes route underneath
      setTimeout(() => {
        coverLifting(); setLifting(true);
        const out = reduce
          ? Animated.timing(op, { toValue: 0, duration: 120, useNativeDriver: true })
          : Animated.timing(y, { toValue: -(H + EDGE), duration: 450, easing: E.drawer, useNativeDriver: true });
        out.start(() => { coverDone(); setOn(false); setLifting(false); });
      }, 140);
    });
  }), [on]);

  if (!on) return null;
  return (
    <Animated.View pointerEvents={lifting ? "none" : "auto"} style={[StyleSheet.absoluteFill, { opacity: op, transform: [{ translateY: y }] }]}>
      <LinearGradient colors={[B.accent2, B.accent]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={[StyleSheet.absoluteFill, { alignItems: "center", justifyContent: "center" }]}>
        <ShieldCheck size={40} color="#fff" strokeWidth={1.8} />
      </LinearGradient>
      <Svg viewBox="0 0 375 80" preserveAspectRatio="none" style={{ position: "absolute", left: 0, bottom: -EDGE + 1, width: "100%", height: EDGE }}>
        <Path d="M0 0 L 375 0 L 375 30 C 320 75, 250 80, 187 60 C 120 40, 60 55, 0 30 Z" fill={B.accent} />
      </Svg>
    </Animated.View>
  );
}
