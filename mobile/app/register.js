import React, { useState } from "react";
import { View, Pressable } from "react-native";
import { useRouter } from "expo-router";
import { Check } from "lucide-react-native";
import { useAuth } from "../src/auth";
import { AuthShell, AuthH, AuthP, AuthLink, DInput, HeroBtn, Text, Err } from "../src/ui";
import { B } from "../src/theme";

export default function Register() {
  const { register } = useAuth(); const router = useRouter();
  const [f, setF] = useState({ name: "", email: "", password: "", confirm: "" });
  const [agree, setAgree] = useState(false);
  const [busy, setBusy] = useState(false); const [err, setErr] = useState("");
  const set = (k) => (v) => { setF((p) => ({ ...p, [k]: v })); setErr(""); };
  const go = async () => {
    if (f.password !== f.confirm) return setErr("Passwords do not match");
    setBusy(true); setErr("");
    try { const email = f.email.trim().toLowerCase(); const result = await register(email, f.password, f.name.trim()); router.push({ pathname: "/verify", params: { email, delivery: result.otp_sent ? "sent" : "failed", message: result.email_error || "" } }); }
    catch (e) { setErr(e.message); }
    setBusy(false);
  };
  return (
    <AuthShell title="Join BEKA" subtitle="Safe, private support" compact>
      <AuthH>Create account</AuthH>
      <AuthP>We only ask for what we need. Your reports and evidence stay private to you.</AuthP>
      <DInput label="Full name (optional)" placeholder="Your full name" value={f.name} onChangeText={set("name")} autoCapitalize="words" />
      <DInput label="Email address" placeholder="you@example.com" value={f.email} onChangeText={set("email")} keyboardType="email-address" autoComplete="email" />
      <DInput label="Password" placeholder="Min. 8 characters" secure value={f.password} onChangeText={set("password")} />
      <DInput label="Confirm password" placeholder="Re-enter password" secure value={f.confirm} onChangeText={set("confirm")} />
      <Pressable onPress={() => setAgree(!agree)} accessibilityRole="checkbox" accessibilityState={{ checked: agree }} style={{ flexDirection: "row", alignItems: "flex-start", gap: 10, marginBottom: 18 }}>
        <View style={{ width: 20, height: 20, borderRadius: 5, borderWidth: 1.5, borderColor: agree ? B.accent : "rgba(255,255,255,0.3)", backgroundColor: agree ? B.accent : "transparent", alignItems: "center", justifyContent: "center", marginTop: 1 }}>{agree ? <Check size={13} color="#fff" strokeWidth={3} /> : null}</View>
        <Text style={{ flex: 1, color: "rgba(255,255,255,0.5)", fontSize: 12, lineHeight: 18 }}>I agree to the terms and privacy policy, and consent to BEKA processing my sensitive personal information to provide help.</Text>
      </Pressable>
      <Err dark>{err}</Err>
      <HeroBtn title="Create Account" onPress={go} busy={busy} disabled={!agree || !f.email || f.password.length < 8} />
      <Text style={{ textAlign: "center", fontSize: 13, marginTop: 8, color: "rgba(255,255,255,0.5)" }}>Already have an account? <AuthLink onPress={() => router.replace("/login")}>Sign in</AuthLink></Text>
    </AuthShell>
  );
}
