import React, { useState } from "react";
import { View, Pressable } from "react-native";
import { useRouter } from "expo-router";
import { enableForeground } from "../src/location";
import { MapPin, MessageSquareText, ShieldCheck } from "lucide-react-native";
import { markPrimerDone } from "../src/prefs";
import { Screen, Text, Btn } from "../src/ui";
import { C } from "../src/theme";

// Asked once, right after sign-in, so the first real alert already knows where you are.
export default function Permissions() {
  const router = useRouter(); const [busy, setBusy] = useState(false);
  const done = async () => { await markPrimerDone(); router.replace("/(tabs)"); };
  const allow = async () => { setBusy(true); try { await enableForeground(); } catch {} setBusy(false); done(); };
  const Point = ({ Icon, title, body }) => (
    <View style={{ flexDirection: "row", gap: 14, marginBottom: 20 }}>
      <Icon size={24} color={C.primary} style={{ marginTop: 2 }} />
      <View style={{ flex: 1 }}><Text style={{ fontSize: 17, fontWeight: "600" }}>{title}</Text><Text style={{ color: C.muted, fontSize: 15, lineHeight: 22, marginTop: 2 }}>{body}</Text></View>
    </View>
  );
  return (
    <Screen title="Let help find you" subtitle="One permission, so every alert includes where you are.">
      <View style={{ marginTop: 12, marginBottom: 12 }}>
        <Point Icon={MapPin} title="Your location goes with HELP" body="Allow location while using BEKA so responders can find you. Each emergency contact gets a map link only if you chose “My location” for that contact." />
        <Point Icon={MessageSquareText} title="During an alert, sharing continues" body="To share updates with the screen off during an active alert, allow background location in your phone’s BEKA settings. Tap I'm safe to stop tracking." />
        <Point Icon={ShieldCheck} title="Needed for HELP" body="HELP only works with location on, so responders can always find you. If you skip this now, BEKA asks again when you press HELP." />
      </View>
      <Btn title="Allow location" onPress={allow} busy={busy} />
      <Pressable disabled={busy} onPress={done} style={{ alignItems: "center", paddingVertical: 14 }}><Text style={{ color: C.muted, fontSize: 16, fontWeight: "600" }}>Not now</Text></Pressable>
    </Screen>
  );
}
