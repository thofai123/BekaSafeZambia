import React, { useEffect, useState } from "react";
import { Switch, View, Alert, Pressable, AppState, Linking } from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { useRouter } from "expo-router";
import { foregroundPermission, enableForeground } from "../../src/location";
import { Download, MapPin, Timer, EyeOff, FolderOpen, Lock, FileText, FileSignature, ShieldCheck, Bell, HelpCircle, LogOut, KeyRound, Mic, ChevronDown, ChevronUp } from "lucide-react-native";
import { lockEnabled, setPin, clearPin } from "../../src/lock";
import { api } from "../../src/api";
import { getBlockScreenshots, setBlockScreenshots, getCancelWindow, setCancelWindow } from "../../src/prefs";
import { useAuth } from "../../src/auth";
import { Screen, Text, Group, Row, Sheet, Input, Btn, Err, Segmented, Avatar, SectionLabel } from "../../src/ui";
import { C, useMode } from "../../src/theme";
import PhoneInput from "../../src/PhoneInput";
import { useUpdate, installedVersion } from "../../src/update";

const FAQ = [
  ["What does the HELP button do?", "It sends an emergency alert with your location to responders and to your emergency contacts."],
  ["Why allow location access?", "BEKA can attach your position when available. Each emergency contact has a separate location-sharing choice. If location is off, the alert is still sent."],
  ["Is my information private?", "Yes. Your location and reports are only shared with assigned responders, or your trusted contacts when you press HELP."],
  ["Does it work offline?", "Alerts are saved on your phone and sent automatically when your connection returns."],
  ["Can I delete my account?", "Yes. Open Delete account at the bottom of Settings."],
];
const Faq = ({ q, a }) => { const [o, setO] = useState(false); return (
  <View style={{ borderBottomWidth: 0.5, borderBottomColor: C.border }}>
    <Pressable onPress={() => setO(!o)} style={{ flexDirection: "row", alignItems: "center", paddingVertical: 14 }}><Text style={{ flex: 1, fontSize: 16, fontWeight: "500", paddingRight: 10 }}>{q}</Text>{o ? <ChevronUp size={18} color={C.muted} /> : <ChevronDown size={18} color={C.muted} />}</Pressable>
    {o ? <Text style={{ color: C.muted, fontSize: 15, lineHeight: 22, paddingBottom: 14 }}>{a}</Text> : null}
  </View>); };
const Toggle = ({ label, sub, value, onChange }) => (
  <View style={{ flexDirection: "row", alignItems: "center", paddingVertical: 10 }}>
    <View style={{ flex: 1, paddingRight: 12 }}><Text style={{ fontSize: 17 }}>{label}</Text>{sub ? <Text style={{ color: C.muted, fontSize: 13, marginTop: 2 }}>{sub}</Text> : null}</View>
    <Switch value={!!value} onValueChange={onChange} trackColor={{ true: C.primary, false: C.border }} thumbColor="#fff" />
  </View>
);

export default function SettingsScreen() {
  const { user, refresh, logout, deleteAccount } = useAuth(); const router = useRouter(); const { mode, setMode } = useMode();
  const split = (user?.full_name || "").split(" ");
  const [sheet, setSheet] = useState(null); // profile | privacy | lock | help | legal | delete
  const [f, setF] = useState({ first_name: user?.first_name || split[0] || "", last_name: user?.last_name || split.slice(1).join(" ") || "", phone: user?.phone || "", emergency_title: user?.emergency_title || "" });
  const [prefs, setPrefs] = useState({ privacy_share_location: user?.privacy_share_location !== false, privacy_share_case: user?.privacy_share_case !== false, privacy_allow_followup: user?.privacy_allow_followup !== false, notify_in_app: user?.notify_in_app !== false, notify_sms: user?.notify_sms !== false, notify_push: user?.notify_push !== false });
  const [saving, setSaving] = useState(false); const [err, setErr] = useState("");
  const [pw, setPw] = useState(""); const [lockOn, setLockOn] = useState(false); const [newPin, setNewPin] = useState(""); const [audio, setAudio] = useState(false);
  const [location, setLocation] = useState(null);
  useEffect(() => {
    const read = () => foregroundPermission().then(setLocation).catch(() => setLocation(null));
    read();
    const subscription = AppState.addEventListener("change", (state) => { if (state === "active") read(); });
    return () => subscription.remove();
  }, []);
  const changeLocation = async () => {
    try {
      if (location?.granted) await Linking.openSettings();
      else setLocation(await enableForeground());
    } catch { Alert.alert("Location settings", "Open your phone settings, choose BEKA, then Location."); }
  };
  const [blockShots, setBlockShots] = useState(true); const [cancelSecs, setCancelSecs] = useState(3);
  useEffect(() => { getBlockScreenshots().then(setBlockShots); getCancelWindow().then(setCancelSecs); lockEnabled().then(setLockOn); AsyncStorage.getItem("beka_audio_optin").then((v) => setAudio(v === "1")); }, []);
  const close = () => { setSheet(null); setErr(""); setPw(""); };

  const saveProfile = async () => {
    setSaving(true); setErr("");
    try { await api("PATCH", "/auth/me", { first_name: f.first_name.trim(), last_name: f.last_name.trim(), full_name: `${f.first_name} ${f.last_name}`.trim(), phone: f.phone.trim(), emergency_title: f.emergency_title.trim() || "I need help" }); await refresh(); close(); }
    catch (e) { setErr(e.message); }
    setSaving(false);
  };
  const setPref = (k) => (v) => { setPrefs((p) => ({ ...p, [k]: v })); api("PATCH", "/auth/me", { [k]: v }).then(refresh).catch(() => setPrefs((p) => ({ ...p, [k]: !v }))); };
  const toggleAudio = async (v) => { setAudio(v); await AsyncStorage.setItem("beka_audio_optin", v ? "1" : "0"); };
  const savePin = async () => { await setPin(newPin); setNewPin(""); setLockOn(true); close(); };
  const del = async () => { try { await deleteAccount(pw); } catch (e) { setErr(e.message); } };
  const name = user?.full_name || "Your account";
  const update = useUpdate();

  return (
    <Screen title="Settings">
      <Group>
        <Row onPress={() => setSheet("profile")} title={name} sub={user?.email} leading={<Avatar name={name} size={48} />} />
      </Group>

      {update ? (
        <Group>
          <Row icon={Download} title={`Update available: BEKA ${update.version}`} sub="Downloads the new version. Your account and data stay." onPress={() => Linking.openURL(update.url)} />
        </Group>
      ) : null}

      <Group title="Appearance">
        <View style={{ padding: 12 }}><Segmented options={[["system", "System"], ["light", "Light"], ["dark", "Dark"]]} value={mode} onChange={setMode} /></View>
      </Group>

      <Group title="Safety">
        <Row icon={MapPin} title={location?.granted ? "Manage location access" : "Enable location"} sub={location?.granted ? "Allowed. Manage background access in phone settings." : location?.canAskAgain === false ? "Open phone settings → BEKA → Location." : "Allow BEKA to include your position in an alert."} onPress={changeLocation} />
        <Row icon={KeyRound} title="App lock" value={lockOn ? "On" : "Off"} onPress={() => setSheet("lock")} />
        <Row icon={Mic} title="Record audio on HELP" sub="20 seconds, saved privately in your vault" right={<Switch value={audio} onValueChange={toggleAudio} trackColor={{ true: C.primary, false: C.border }} thumbColor="#fff" />} />
        <Row icon={Timer} title="Time to cancel HELP" sub="Stops accidental or child presses" value={cancelSecs ? `${cancelSecs} sec` : "Off"} onPress={() => setSheet("cancel")} />
        <Row icon={EyeOff} title="Block screenshots" sub="Hides BEKA in the app switcher. Takes effect next time you open a private screen." right={<Switch value={blockShots} onValueChange={(v) => { setBlockShots(v); setBlockScreenshots(v); }} trackColor={{ true: C.primary, false: C.border }} thumbColor="#fff" />} />
        <Row icon={ShieldCheck} title="Privacy and notifications" onPress={() => setSheet("privacy")} />
      </Group>

      <Group title="Your records">
        <Row icon={FolderOpen} title="My cases" onPress={() => router.push("/(tabs)/cases")} />
        <Row icon={Lock} title="Evidence vault" onPress={() => router.push("/(tabs)/vault")} />
        <Row icon={FileText} title="Report an incident" onPress={() => router.push("/report")} />
        <Row icon={FileSignature} title="Statement builder" onPress={() => router.push("/statement")} />
      </Group>

      <Group title="About">
        <Row icon={HelpCircle} title="Help and FAQ" onPress={() => setSheet("help")} />
        <Row icon={FileText} title="Terms and privacy" onPress={() => setSheet("legal")} />
        <Row title="Version" value={installedVersion() || "1.0"} chevron={false} />
      </Group>

      <Group>
        <Row icon={LogOut} title="Sign out" onPress={logout} chevron={false} />
        <Row title="Delete account" danger onPress={() => setSheet("delete")} chevron={false} />
      </Group>

      <Sheet visible={sheet === "profile"} onClose={close} title="Profile">
        <Input label="First name" value={f.first_name} onChangeText={(v) => setF({ ...f, first_name: v })} autoCapitalize="words" />
        <Input label="Last name" value={f.last_name} onChangeText={(v) => setF({ ...f, last_name: v })} autoCapitalize="words" />
        <PhoneInput label="Phone" value={f.phone} onChange={(v) => setF((x) => ({ ...x, phone: v }))} />
        <Input label="Alert confirmation title" value={f.emergency_title} onChangeText={(v) => setF({ ...f, emergency_title: v })} placeholder="I need help" autoCapitalize="sentences" />
        <Text style={{ color: C.muted, fontSize: 13, marginBottom: 16 }}>Signed in as {user?.email}</Text>
        <Err>{err}</Err>
        <Btn title="Save" onPress={saveProfile} busy={saving} />
      </Sheet>

      <Sheet visible={sheet === "privacy"} onClose={close} title="Privacy and notifications">
        <SectionLabel>Sharing</SectionLabel>
        <Toggle label="Share my location with responders" value={prefs.privacy_share_location} onChange={setPref("privacy_share_location")} />
        <Toggle label="Share case details with the team" value={prefs.privacy_share_case} onChange={setPref("privacy_share_case")} />
        <Toggle label="Allow follow-up contact" value={prefs.privacy_allow_followup} onChange={setPref("privacy_allow_followup")} />
        <View style={{ height: 16 }} />
        <SectionLabel>Notifications</SectionLabel>
        <Toggle label="In-app" value={prefs.notify_in_app} onChange={setPref("notify_in_app")} />
        <Toggle label="SMS" value={prefs.notify_sms} onChange={setPref("notify_sms")} />
        <Toggle label="Push" value={prefs.notify_push} onChange={setPref("notify_push")} />
      </Sheet>

      <Sheet visible={sheet === "cancel"} onClose={close} title="Time to cancel HELP">
        <Text style={{ color: C.muted, fontSize: 16, lineHeight: 23, marginBottom: 18 }}>After you hold HELP, BEKA counts down before it sends, with a big Cancel button. This stops an alert if a child plays with your phone or you press by accident.</Text>
        <Segmented options={[["3", "3 sec"], ["5", "5 sec"]]} value={String(cancelSecs)} onChange={(v) => { setCancelSecs(Number(v)); setCancelWindow(Number(v)); }} />
      </Sheet>

      <Sheet visible={sheet === "lock"} onClose={close} title="App lock">
        {lockOn ? (<>
          <Text style={{ color: C.muted, fontSize: 16, lineHeight: 23, marginBottom: 16 }}>BEKA asks for your PIN or fingerprint when you open it. You can still send HELP from the lock screen.</Text>
          <Btn title="Turn off app lock" kind="soft" onPress={async () => { await clearPin(); setLockOn(false); close(); }} />
        </>) : (<>
          <Text style={{ color: C.muted, fontSize: 16, lineHeight: 23, marginBottom: 16 }}>Choose a 4 to 8 digit PIN. BEKA will ask for it, or your fingerprint, when you open the app.</Text>
          <Input label="PIN" value={newPin} onChangeText={(v) => setNewPin(v.replace(/\D/g, ""))} keyboardType="number-pad" secureTextEntry maxLength={8} />
          <Btn title="Turn on app lock" onPress={savePin} disabled={newPin.length < 4} />
        </>)}
      </Sheet>

      <Sheet visible={sheet === "help"} onClose={close} title="Help and FAQ">
        {FAQ.map(([q, a]) => <Faq key={q} q={q} a={a} />)}
        <Btn title="Contact support" kind="soft" onPress={() => Linking.openURL("mailto:support@beka.app")} style={{ marginTop: 18 }} />
      </Sheet>

      <Sheet visible={sheet === "legal"} onClose={close} title="Terms and privacy">
        <Text style={{ color: C.muted, fontSize: 16, lineHeight: 24 }}>BEKA collects your email, phone, your location during an alert, and the reports and photos you choose to save. This is sensitive information. It is used only to provide help and is shared with response staff only for your cases.{"\n\n"}BEKA helps you reach responders and trusted contacts, but delivery depends on your signal. In immediate danger, also call 991.{"\n\n"}You can delete your account and data at any time.</Text>
      </Sheet>

      <Sheet visible={sheet === "delete"} onClose={close} title="Delete account">
        <Text style={{ color: C.muted, fontSize: 16, lineHeight: 23, marginBottom: 16 }}>This permanently removes your profile, contacts, evidence and notes. Reports already sent to the response team are kept without your name. It can't be undone.</Text>
        <Err>{err}</Err>
        <Input label="Confirm with your password" value={pw} onChangeText={setPw} secureTextEntry />
        <Btn title="Delete my account" kind="danger" onPress={del} disabled={!pw} />
      </Sheet>
    </Screen>
  );
}
