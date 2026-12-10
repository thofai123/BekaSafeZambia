import React, { useCallback, useEffect, useState } from "react";
import { Linking, Alert, Pressable, View } from "react-native";
import { useRouter } from "expo-router";
import { api, entity } from "../src/api";
import { useAuth } from "../src/auth";
import { Screen, Text, H1, P, Card, Btn, Chips, StatusBadge, RiskBadge } from "../src/ui";
import { TabInset } from "../src/ui";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { LayoutDashboard, Siren, FolderOpen, Settings, User } from "lucide-react-native";
import { C } from "../src/theme";

// Responder / admin view: live panic alerts and the case queue.
export default function Staff() {
  const { user, logout } = useAuth(); const router = useRouter();
  const [tab, setTab] = useState("Overview");
  const inset = useSafeAreaInsets();
  const admin = ["admin", "super_admin"].includes(user?.role);
  const tabs = [["Overview", LayoutDashboard], ["Alerts", Siren], ["Cases", FolderOpen],
    ...(admin ? [["Manage", Settings]] : []), ["Account", User]];
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState("");
  const [section, setSection] = useState("People");
  const [items, setItems] = useState(null);
  useEffect(() => {
    if (tab !== "Manage" || !admin) return;
    let active = true;
    setItems(null);
    const request = section === "People" ? api("POST", "/functions/adminListStaff", {}).then(r => r.staff)
      : entity({ Resources: "Resource", Departments: "Department", "Audit log": "AuditLog" }[section]).list(section === "Audit log" ? "-created_date" : "name", 200);
    request.then(rows => { if (active) setItems(rows); }).catch(() => { if (active) setItems(false); });
    return () => { active = false; };
  }, [section, tab, admin]);;
  const [alerts, setAlerts] = useState([]); const [cases, setCases] = useState([]); const [byId, setById] = useState({});

  const load = useCallback(async () => {
    try {
      const [waiting, handled, all] = await Promise.all([
        entity("PanicAlert").filter({ status: "triggered" }, "-created_date", 50),
        entity("PanicAlert").filter({ status: "acknowledged" }, "-created_date", 30),
        entity("Case").list("-created_date", 300),
      ]);
      setAlerts([...waiting, ...handled]);
      setCases(all);
      setById(Object.fromEntries(all.map(c => [c.id, c])));
      setLoaded(true);
      setError("");
    } catch { setError("Could not refresh the dashboard. Pull down to retry."); }
  }, []);
  useEffect(() => { load(); const t = setInterval(load, 10000); return () => clearInterval(t); }, [load]);

  const ack = async (a) => { try { await api("POST", "/functions/acknowledgeAlert", { alert_id: a.id }); load(); } catch (e) { Alert.alert("Could not acknowledge", e.message); } };
  const mine = (c) => c.assigned_responder === user?.email;

  const waiting = alerts.filter(a => a.status === "triggered");
  const open = cases.filter(c => ["received","reported","dispatched","assigned","acknowledged","in_progress","escalated"].includes(c.status));
  const times = cases.filter(c => c.acknowledged_at && Date.parse(c.created_date) > Date.now() - 7 * 86400000)
    .map(c => (Date.parse(c.acknowledged_at) - Date.parse(c.created_date)) / 60000).filter(m => m >= 0);
  const stats = [
    ["Live alerts", waiting.length, "Waiting for a responder"],
    ["Critical open cases", open.filter(c => c.risk_level === "critical").length, open.length + " open in total"],
    ["Waiting for someone", open.filter(c => !c.assigned_responder).length, open.filter(mine).length + " assigned to you"],
    ["Average first response", times.length ? Math.round(times.reduce((a,b) => a+b, 0) / times.length) + " min" : "—", "Last 7 days"],
  ];
  const overview = tab === "Overview";
  const shown = overview ? open.filter(c => !c.assigned_responder || c.risk_level === "critical").slice(0,8) : cases;
  return (
    <TabInset.Provider value={88 + inset.bottom}>
    <Screen key={tab} title={tab === "Alerts" ? "Live alerts" : tab} subtitle="BEKA · Response console" onRefresh={load}>
      {error ? <P>{error}</P> : null}
      {!loaded && !error && <P>Loading…</P>}
      {overview && loaded && <>
        <View style={{ flexDirection: "row", flexWrap: "wrap", justifyContent: "space-between" }}>
          {stats.map(([label, value, hint], i) => <Card key={label} style={{ width: "48.5%" }}>
            <Text style={{ fontWeight: "600" }}>{label}</Text>
            <Text style={{ fontSize: 28, fontWeight: "700", color: i < 2 && value ? C.primary : C.text }}>{value}</Text>
            <Text style={{ fontSize: 13, color: C.muted }}>{hint}</Text>
          </Card>)}
        </View>
        <Btn title={"Live alerts (" + waiting.length + ")"} onPress={() => setTab("Alerts")} />
        <Card><H1 style={{ fontSize: 19 }}>Cases by status</H1>
          {[...new Set(cases.map(c => c.status))].map(s => <View key={s} style={{ flexDirection: "row", justifyContent: "space-between", paddingVertical: 6 }}>
            <Text>{s.replace(/_/g, " ")}</Text><Text>{cases.filter(c => c.status === s).length}</Text>
          </View>)}
          {!cases.length && <P>No cases yet</P>}
        </Card>
        <H1 style={{ fontSize: 20 }}>Needs attention</H1>
      </>}
      {tab === "Manage" && <>
        <Chips options={["People","Resources", ...(user.role === "super_admin" ? ["Departments","Audit log"] : [])]} value={section} onChange={setSection} />
        {!items ? <P>{items === false ? "Unable to load records." : "Loading…"}</P> : !items.length ? <P>No records.</P> :
          items.map(item => <Card key={item.id || item.email}>
            <Text style={{ fontWeight: "700" }}>{item.full_name || item.name || item.action || item.email}</Text>
            <Text style={{ color: C.muted }}>{[item.role, item.email, item.district, item.entity_type, item.created_date && new Date(item.created_date).toLocaleDateString()].filter(Boolean).join(" · ")}</Text>
          </Card>)}
      </>}
      {loaded && tab === "Alerts" && (<>
        {alerts.length === 0 ? <P>No active alerts.</P> : null}
        {alerts.map((a) => {
          const c = byId[a.linked_case_id] || a.case_location; const lat = c?.location_lat ?? a.location_lat; const lng = c?.location_lng ?? a.location_lng;
          return (
            <Card key={a.id} style={{ borderColor: a.status === "triggered" ? C.primary : C.border }}>
              <Text style={{ color: C.text, fontWeight: "800" }}>{a.status === "triggered" ? "NEW ALERT" : "Acknowledged"} · {c?.case_id || ""}</Text>
              <Text style={{ color: C.muted, marginVertical: 4 }}>{new Date(a.created_date).toLocaleTimeString()}{a.responder_name ? ` · ${a.responder_name}` : ""}</Text>
              {lat != null ? <Btn title="Open location in Maps" kind="ghost" onPress={() => Linking.openURL(`https://maps.google.com/?q=${lat},${lng}`)} /> : <P>No location available.</P>}
              {a.status === "triggered" ? <Btn title="Take this alert" onPress={() => ack(a)} /> : null}
              {a.linked_case_id ? <Btn title="Open case" kind="ghost" onPress={() => router.push(`/staff-case/${a.linked_case_id}`)} /> : null}
            </Card>
          );
        })}
      </>)}

      {loaded && (overview || tab === "Cases") && (<>
        {shown.length === 0 ? <P>{overview ? "Nothing is waiting" : "No cases yet"}</P> : null}
        {shown.map((c) => (
          <Pressable key={c.id} onPress={() => router.push(`/staff-case/${c.id}`)}>
            <Card>
              <View style={{ flexDirection: "row", justifyContent: "space-between" }}>
                <Text style={{ color: C.text, fontWeight: "700" }}>{c.case_id}</Text>
                {c.risk_level ? <RiskBadge level={c.risk_level} /> : null}
              </View>
              <Text style={{ color: C.muted, marginTop: 2 }}>{String(c.status).replace(/_/g, " ")}{mine(c) ? " · assigned to you" : c.assigned_responder ? "" : " · unassigned"}</Text>
              <Text style={{ color: C.muted, marginTop: 4 }} numberOfLines={2}>{c.description}</Text>
            </Card>
          </Pressable>
        ))}
      </>)}
      {tab === "Account" && <Card><H1>{user?.full_name}</H1><P>{user?.email} · {user?.role?.replace(/_/g, " ")}</P><Btn title="Sign out" kind="ghost" onPress={logout} /></Card>}
    </Screen>
    <View style={{ position: "absolute", bottom: inset.bottom + 10, left: 10, right: 10, flexDirection: "row", borderRadius: 34, backgroundColor: C.card, borderColor: C.border, borderWidth: 1, elevation: 8, paddingVertical: 9 }}>
      {tabs.map(([name, Icon]) => {
        const color = name === tab ? C.primary : C.muted;
        return <Pressable accessibilityRole="tab" accessibilityState={{ selected: tab === name }} key={name} onPress={() => setTab(name)}
          style={{ flex: 1, alignItems: "center", justifyContent: "center", minHeight: 46 }}>
          <Icon size={21} color={color} /><Text numberOfLines={1} adjustsFontSizeToFit style={{ fontSize: 11, color, marginTop: 4 }}>{name}</Text>
        </Pressable>;
      })}
    </View>
    </TabInset.Provider>
  );
}
