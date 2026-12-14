import React, { useState } from "react";
import { View } from "react-native";
import { useLocalSearchParams } from "expo-router";
import { MailCheck } from "lucide-react-native";
import { api } from "../src/api";
import { useAuth } from "../src/auth";
import { AuthShell, AuthH, AuthP, AuthLink, DInput, HeroBtn, Text, Err } from "../src/ui";
import { B } from "../src/theme";

export default function Verify() {
  const { email, delivery, message } = useLocalSearchParams(); const { verifyEmail } = useAuth();
  const [otp, setOtp] = useState(""); const [busy, setBusy] = useState(false); const [err, setErr] = useState(""); const [note, setNote] = useState("");
  const go = async () => { setBusy(true); setErr(""); try { await verifyEmail(email, otp.trim()); } catch (e) { setErr(e.message); } setBusy(false); };
  const resend = async () => { try { await api("POST", "/auth/resend-otp", { email }); setNote("A new code was sent."); setErr(""); } catch (e) { setErr(e.message); } };
  return (
    <AuthShell title="Almost there" subtitle="Confirm your email" compact>
      <View style={{ alignItems: "center", marginBottom: 14 }}>
        <View style={{ width: 64, height: 64, borderRadius: 32, backgroundColor: "rgba(232,75,29,0.15)", borderWidth: 2, borderColor: "rgba(232,75,29,0.35)", alignItems: "center", justifyContent: "center" }}><MailCheck size={28} color={B.accent} /></View>
      </View>
      <View style={{ alignItems: "center" }}><AuthH>Verify your email</AuthH></View>
      <AuthP style={{ textAlign: "center" }}>{delivery === "failed" ? "Your account was created, but the email could not be delivered. Check the address and resend the code." : `We sent a 6-digit code to ${email}.`}</AuthP>
      {delivery === "failed" && message ? <Err dark>{message}</Err> : null}
      <DInput placeholder="000000" value={otp} onChangeText={setOtp} keyboardType="number-pad" maxLength={6} style={{ textAlign: "center", fontSize: 24, letterSpacing: 8 }} />
      <Err dark>{err}</Err>
      {note ? <Text style={{ color: "#33cc99", fontSize: 13, textAlign: "center", marginBottom: 10 }}>{note}</Text> : null}
      <HeroBtn title="Verify" onPress={go} busy={busy} disabled={otp.length !== 6} />
      <Text style={{ textAlign: "center", fontSize: 13, color: "rgba(255,255,255,0.5)" }}>Didn't get it? <AuthLink onPress={resend}>Resend</AuthLink></Text>
    </AuthShell>
  );
}
