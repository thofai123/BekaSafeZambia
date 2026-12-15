import React, { useState } from "react";
import { View } from "react-native";
import { useRouter } from "expo-router";
import { Mail, ChevronRight, ArrowLeft } from "lucide-react-native";
import { useAuth } from "../src/auth";
import { AuthShell, AuthH, AuthP, AuthLink, DInput, HeroBtn, Text, Err } from "../src/ui";
import { Pressable } from "react-native";
import { armLoginTransition, disarmLoginTransition } from "../src/transition";

// Same three steps as the PWA: Continue with Email, then email, then password.
export default function Login() {
  const { login, login2fa } = useAuth(); const router = useRouter();
  const [view, setView] = useState(0);
  const [mfa, setMfa] = useState(false); const [code, setCode] = useState("");
  const [email, setEmail] = useState(""); const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false); const [err, setErr] = useState("");
  const [fails, setFails] = useState(0); // shakes the button after a failed attempt
  const goTo = (v) => { setErr(""); setView(v); };
  const next = () => { if (!email.includes("@")) return setErr("Please enter a valid email address"); goTo(2); };
  const go = async () => {
    setBusy(true); setErr("");
    try {
      const e1 = email.trim().toLowerCase();
      armLoginTransition(); // visual only: lets the cover fade in before Home appears
      if (mfa) await login2fa(e1, password, code.trim());
      else { const r = await login(e1, password); if (r?.mfa) { disarmLoginTransition(); setMfa(true); } }
    } catch (e) { disarmLoginTransition(); setFails((n) => n + 1); setErr(e.network ? "No connection. Check your signal and try again." : e.message || "Invalid email or password"); }
    setBusy(false);
  };
  const Back = ({ to }) => <Pressable onPress={() => goTo(to)} style={{ flexDirection: "row", alignItems: "center", gap: 6, marginBottom: 24 }}><ArrowLeft size={16} color="rgba(255,255,255,0.45)" /><Text style={{ color: "rgba(255,255,255,0.45)", fontSize: 14, fontWeight: "500" }}>Back</Text></Pressable>;
  const Register = <Text style={{ textAlign: "center", fontSize: 13, marginTop: 20, color: "rgba(255,255,255,0.5)" }}>Don't have an account? <AuthLink onPress={() => router.push("/register")}>Register</AuthLink></Text>;

  return (
    <AuthShell>
      {view === 0 && (<>
        <HeroBtn title="Continue with Email" onPress={() => goTo(1)} icon={<Mail size={20} color="#fff" />} right={<ChevronRight size={20} color="#fff" />} />
        <Text style={{ textAlign: "center", fontSize: 12, marginTop: 8, color: "rgba(255,255,255,0.3)" }}>Safe, encrypted & confidential</Text>
        <View style={{ marginTop: 4 }}>{Register}</View>
      </>)}
      {view === 1 && (<>
        <Back to={0} />
        <AuthH>What's your email?</AuthH><AuthP>We'll use this to sign you in.</AuthP>
        <DInput placeholder="you@example.com" value={email} onChangeText={(v) => { setEmail(v); setErr(""); }} keyboardType="email-address" autoComplete="email" autoFocus onSubmitEditing={next} />
        <Err dark>{err}</Err>
        <HeroBtn title="Continue" onPress={next} />
      </>)}
      {view === 2 && (<>
        <Back to={1} />
        <AuthH>Enter your password</AuthH>
        <AuthP style={{ marginBottom: 4 }}>{email}</AuthP>
        <View style={{ alignItems: "flex-end", marginBottom: 16 }}><AuthLink onPress={() => router.push("/forgot")} style={{ fontSize: 12 }}>Forgot password?</AuthLink></View>
        <DInput placeholder="••••••••" secure value={password} onChangeText={(v) => { setPassword(v); setErr(""); }} autoComplete="password" autoFocus onSubmitEditing={mfa ? undefined : go} />
        {mfa ? <DInput label="Code sent to your email" value={code} onChangeText={setCode} keyboardType="number-pad" maxLength={6} /> : null}
        <Err dark>{err}</Err>
        <HeroBtn title={mfa ? "Verify and sign in" : "Sign In"} onPress={go} busy={busy} shakeKey={fails} disabled={!password || (mfa && code.length !== 6)} />
        {Register}
      </>)}
    </AuthShell>
  );
}
