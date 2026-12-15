import React, { useState } from "react";
import { Pressable } from "react-native";
import { useRouter } from "expo-router";
import { ArrowLeft } from "lucide-react-native";
import { api } from "../src/api";
import { AuthShell, AuthH, AuthP, DInput, HeroBtn, Text, Err } from "../src/ui";

// Three steps: email, then the code (checked on its own), then the new password.
// The code is sent again with the new password, so the password can't change without it.
export default function Forgot() {
  const router = useRouter();
  const [step, setStep] = useState(1);
  const [email, setEmail] = useState(""); const [code, setCode] = useState(""); const [pw, setPw] = useState("");
  const [busy, setBusy] = useState(false); const [err, setErr] = useState(""); const [note, setNote] = useState("");
  const run = async (fn) => { setBusy(true); setErr(""); setNote(""); try { await fn(); } catch (e) { setErr(e.message); } setBusy(false); };
  const address = email.trim().toLowerCase();
  const sendCode = () => api("POST", "/auth/reset-password/request", { email: address });
  return (
    <AuthShell title="Reset password" subtitle="We'll help you back in" compact>
      <Pressable onPress={() => (router.canGoBack() ? router.back() : router.replace("/login"))} style={{ flexDirection: "row", alignItems: "center", gap: 6, marginBottom: 24 }}><ArrowLeft size={16} color="rgba(255,255,255,0.45)" /><Text style={{ color: "rgba(255,255,255,0.45)", fontSize: 14, fontWeight: "500" }}>Back</Text></Pressable>
      {step === 1 ? (<>
        <AuthH>Forgot your password?</AuthH><AuthP>Enter your email and we will send a code.</AuthP>
        <DInput placeholder="you@example.com" value={email} onChangeText={setEmail} keyboardType="email-address" />
        <Err dark>{err}</Err>
        <HeroBtn title="Send code" busy={busy} disabled={!email} onPress={() => run(async () => { await sendCode(); setStep(2); })} />
      </>) : step === 2 ? (<>
        <AuthH>Check your email</AuthH><AuthP>Enter the 6-digit code we sent to {address}.</AuthP>
        <DInput label="Code" placeholder="000000" value={code} onChangeText={(v) => { setCode(v.replace(/\D/g, "")); setErr(""); }} keyboardType="number-pad" maxLength={6} />
        <Err dark>{err}</Err>
        {note ? <Text style={{ color: "rgba(255,255,255,0.7)", fontSize: 14, marginBottom: 12 }}>{note}</Text> : null}
        <HeroBtn title="Verify code" busy={busy} disabled={code.length !== 6}
          onPress={() => run(async () => { await api("POST", "/auth/reset-password/verify", { email: address, reset_token: code }); setStep(3); })} />
        <Pressable disabled={busy} hitSlop={8} onPress={() => run(async () => { await sendCode(); setCode(""); setNote("New code sent. Check your email."); })} style={{ alignSelf: "center", marginTop: 18 }}>
          <Text style={{ color: "rgba(255,255,255,0.7)", fontSize: 14, fontWeight: "600" }}>Send a new code</Text>
        </Pressable>
      </>) : (<>
        <AuthH>Choose a new password</AuthH><AuthP>Code confirmed. Choose a new password for your account.</AuthP>
        <DInput label="New password (8+ characters)" secure value={pw} onChangeText={(v) => { setPw(v); setErr(""); }} />
        <Err dark>{err}</Err>
        <HeroBtn title="Set new password" busy={busy} disabled={pw.length < 8}
          onPress={() => run(async () => {
            try {
              await api("POST", "/auth/reset-password", { email: address, reset_token: code, new_password: pw });
              router.replace("/login");
            } catch (e) {
              // The code ran out, or a newer one replaced it, while the password was being chosen.
              if (/expired|invalid token|too many/i.test(e.message)) { setCode(""); setStep(2); throw new Error("That code is no longer valid. Send a new code."); }
              throw e;
            }
          })} />
      </>)}
    </AuthShell>
  );
}
