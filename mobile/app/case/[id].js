import * as Picker from "expo-image-picker";
import CasePhoto from "../../src/CasePhoto";
import React, { useCallback, useEffect, useState } from "react";
import { View } from "react-native";
import { useLocalSearchParams } from "expo-router";
import { api, entity } from "../../src/api";
import { Screen, Text, H1, P, Card, Input, Btn, Err, StatusBadge, RiskBadge, timeAgo } from "../../src/ui";
import { C } from "../../src/theme";

export default function CaseScreen() {
  const { id } = useLocalSearchParams();
  const [c, setC] = useState(null); const [msgs, setMsgs] = useState([]); const [text, setText] = useState(""); const [err, setErr] = useState("");
  const load = useCallback(async () => {
    try { setC(await api("GET", `/entities/Case/${id}`)); setMsgs((await entity("Message").filter({ case_id: id }, "-created_date", 100)).reverse()); } catch (e) { setErr(e.message); }
  }, [id]);
  useEffect(() => { load(); const t = setInterval(load, 15000); return () => clearInterval(t); }, [load]);
  const [photo, setPhoto] = useState(null);
  const [busy, setBusy] = useState(false);
  const lock = React.useRef(false);
  async function choose(camera) {
    try {
      setErr("");
      if (camera && !(await Picker.requestCameraPermissionsAsync()).granted) {
        setErr("Allow camera access in phone settings or choose a saved photo.");
        return;
      }
      const pick = camera ? Picker.launchCameraAsync : Picker.launchImageLibraryAsync;
      const result = await pick({ mediaTypes: ["images"], quality: 0.8 });
      if (!result.canceled) setPhoto(result.assets[0]);
    } catch (e) { setErr(e.message); }
  }
  async function send() {
    if (lock.current || (!photo && !text.trim())) return;
    lock.current = true;
    setBusy(true);
    setErr("");
    try {
      if (photo) {
        const form = new FormData();
        form.append("case_id", id);
        form.append("message", text.trim());
        form.append("file", { uri: photo.uri, name: photo.fileName || "photo.jpg", type: photo.mimeType || "image/jpeg" });
        await api("POST", "/integrations/upload", form, { form: true, timeout: 60000 });
      } else await entity("Message").create({ case_id: id, message: text.trim(), channel: "chat" });
      setText("");
      setPhoto(null);
      load();
    } catch (e) { setErr(e.message); }
    finally { lock.current = false; setBusy(false); }
  }
  return (
    <Screen title={c?.case_id || "Case"} back>
      <Err>{err}</Err>
      {c && <Card><View style={{ flexDirection: "row", gap: 8, flexWrap: "wrap" }}><StatusBadge status={c.status} />{c.risk_level ? <RiskBadge level={c.risk_level} /> : null}</View>
        <P style={{ marginTop: 10, marginBottom: 0 }}>{c.description}</P></Card>}
      <H1 style={{ fontSize: 18, marginTop: 8 }}>Messages with your response team</H1>
      <P>Only you and the people handling this case can see these. They reply here, so check back after you write.</P>
      {msgs.length === 0 ? <P style={{ fontStyle: "italic" }}>Nothing yet. You can write to them below.</P> : null}
      {msgs.map((m) => (
        <View key={m.id} style={{ alignSelf: m.sender_role === "survivor" ? "flex-end" : "flex-start", maxWidth: "85%", marginBottom: 8 }}>
          <Card style={{ marginBottom: 0, backgroundColor: m.sender_role === "survivor" ? C.primary : C.card, borderColor: m.sender_role === "survivor" ? C.primary : C.border }}>
            <Text style={{ color: m.sender_role === "survivor" ? "rgba(255,255,255,0.75)" : C.muted, fontSize: 11 }}>{m.sender_role === "survivor" ? "You" : m.sender_name || "Response team"} · {timeAgo(m.created_date)}</Text>
            <Text style={{ color: m.sender_role === "survivor" ? "#fff" : C.text, marginTop: 2 }}>{m.message}</Text>
            {m.photo_url && <CasePhoto file={m.photo_url} />}
          </Card>
        </View>
      ))}
      <Input editable={!busy} placeholder="Write to the response team" value={text} onChangeText={setText} multiline />
      {photo ? <Btn title="Remove selected photo" kind="ghost" disabled={busy} onPress={() => setPhoto(null)} /> :
        <View style={{ flexDirection: "row", gap: 8 }}>
          <View style={{ flex: 1 }}><Btn title="Choose photo" disabled={busy} kind="ghost" onPress={() => choose(false)} /></View>
          <View style={{ flex: 1 }}><Btn title="Take photo" disabled={busy} kind="ghost" onPress={() => choose(true)} /></View>
        </View>}
      <Btn title={busy ? "Sending…" : "Send"} onPress={send} disabled={busy || (!photo && !text.trim())} />
    </Screen>
  );
}
