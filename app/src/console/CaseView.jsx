import { SecureImg } from "@/lib/file-url";
import { useState } from "react";
import { useParams, Link } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, MapPin, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useToast } from "@/components/ui/use-toast";
import { useAuth } from "@/lib/AuthContext";
import { ent, fn, when, ago, mapsLink, errText, STATUS, TYPE_LABEL, isAdminRole } from "./lib";
import { Panel, StatusDot, RiskDot, Loading, Empty } from "./ui";

const Field = ({ label, children }) => (<div><dt className="text-xs uppercase tracking-wide text-muted-foreground">{label}</dt><dd className="mt-0.5 text-sm">{children || "—"}</dd></div>);

export default function CaseView() {
  const { id } = useParams(); const { user } = useAuth(); const qc = useQueryClient(); const { toast } = useToast();
  const admin = isAdminRole(user);
  const { data: c, isLoading } = useQuery({ queryKey: ["case", id], queryFn: () => ent("Case").get(id), refetchInterval: 15000 });
  const { data: updates = [] } = useQuery({ queryKey: ["case-updates", id], queryFn: () => ent("CaseUpdate").filter({ case_id: id }, "-created_date", 100), refetchInterval: 15000 });
  const { data: msgs = [] } = useQuery({ queryKey: ["case-msgs", id], queryFn: () => ent("Message").filter({ case_id: id }, "-created_date", 100).then(rows => rows.reverse()), refetchInterval: 10000 });
  const { data: staff } = useQuery({ queryKey: ["staff"], queryFn: () => fn("adminListStaff", {}), enabled: admin });
  const { data: depts = [] } = useQuery({ queryKey: ["departments"], queryFn: () => ent("Department").list("name", 100) });
  const [status, setStatus] = useState(""); const [note, setNote] = useState(""); const [text, setText] = useState(""); const [mode, setMode] = useState("message");
  const [ai, setAi] = useState(null); const [busy, setBusy] = useState("");

  const run = async (key, work, ok) => {
    setBusy(key);
    try { await work(); if (ok) toast({ title: ok }); qc.invalidateQueries(); }
    catch (e) { toast({ title: "That didn't work", description: errText(e), variant: "destructive" }); qc.invalidateQueries(); }
    setBusy("");
  };
  if (isLoading) return <Loading />;
  if (!c) return <Empty title="Case not found" hint="It may belong to another department." />;
  const responders = (staff?.staff || []).filter((s) => ["responder", "admin"].includes(s.role) && !s.suspended && (!c.department_id || s.department_id === c.department_id));

  return (
    <>
      <Link to="/console/cases" className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground mb-4"><ArrowLeft className="h-4 w-4" />All cases</Link>
      <div className="flex flex-wrap items-center gap-x-6 gap-y-2 mb-6">
        <h1 className="text-2xl font-semibold font-mono tracking-tight">{c.case_id}</h1>
        <StatusDot status={c.status} /><RiskDot level={c.risk_level} />
        <span className="text-sm text-muted-foreground">Opened {ago(c.created_date)}</span>
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="lg:col-span-2 space-y-6">
          <Panel title="Details">
            <p className="text-sm leading-relaxed whitespace-pre-wrap mb-5">{c.description}</p>
            <dl className="grid sm:grid-cols-2 gap-4">
              <Field label="Type">{TYPE_LABEL[c.incident_type] || c.incident_type}</Field>
              <Field label="Department">{depts.find((d) => d.id === c.department_id)?.name}</Field>
              <Field label="Assigned to">{c.assigned_responder_name}</Field>
              <Field label="Reported">{when(c.created_date)}</Field>
              <Field label="Reporter">{c.is_anonymous ? "Anonymous" : c.reporter_name || c.reporter_email}</Field>
              <Field label="Location">{mapsLink(c) ? <a className="inline-flex items-center gap-1 text-primary hover:underline" href={mapsLink(c)} target="_blank" rel="noreferrer"><MapPin className="h-3.5 w-3.5" />Open map</a> : c.location_description}</Field>
            </dl>
            {c.ai_summary ? <p className="mt-5 text-sm rounded-lg bg-muted p-3"><span className="font-medium">Summary: </span>{c.ai_summary}</p> : null}
            <div className="mt-5 flex flex-wrap gap-2">
              {[["summary", "Summarise"], ["triage", "Check risk"]].map(([m, l]) => (
                <Button key={m} variant="outline" size="sm" disabled={busy === m} onClick={() => run(m, async () => setAi({ mode: m, ...(await fn("aiCaseAssist", { case_id: c.id, mode: m })) }))}><Sparkles className="h-3.5 w-3.5 mr-1.5" />{l}</Button>
              ))}
            </div>
            {ai ? <pre className="mt-3 text-xs whitespace-pre-wrap rounded-lg bg-muted p-3">{JSON.stringify(ai, null, 2)}</pre> : null}
          </Panel>

          <Panel title="Conversation">
            <ul className="space-y-3 mb-4">
              {msgs.length === 0 ? <li className="text-sm text-muted-foreground">No messages with the survivor yet.</li> : msgs.map((m) => (
                <li key={m.id} className={`max-w-[85%] rounded-xl px-3.5 py-2.5 text-sm ${m.sender_role === "survivor" ? "bg-muted" : "bg-primary text-primary-foreground ml-auto"}`}>
                  <p className="text-[11px] opacity-70 mb-0.5">{m.sender_role === "survivor" ? "Survivor" : m.sender_name || "Response team"} · {ago(m.created_date)}</p>{m.photo_url && <SecureImg src={m.photo_url} alt="Case attachment" className="max-h-72 rounded-lg" />}{m.message}
                </li>
              ))}
            </ul>
            <div className="flex gap-2 mb-2">
              {[["message", "Message the survivor"], ["note", "Internal note"]].map(([k, l]) => <button key={k} onClick={() => setMode(k)} className={`text-sm px-3 py-1.5 rounded-md ${mode === k ? "bg-secondary font-medium" : "text-muted-foreground"}`}>{l}</button>)}
            </div>
            <Textarea value={text} onChange={(e) => setText(e.target.value)} placeholder={mode === "message" ? "They will see this in the app." : "Only staff can see this."} rows={3} />
            <Button className="mt-3" disabled={!text.trim() || busy === "send"} onClick={() => run("send", async () => {
              if (mode === "message") await ent("Message").create({ case_id: c.id, message: text.trim() });
              else await ent("CaseUpdate").create({ case_id: c.id, update_type: "note", note: text.trim(), updated_by_name: user.full_name || user.email });
              setText("");
            }, mode === "message" ? "Message sent" : "Note saved")}>{mode === "message" ? "Send message" : "Save note"}</Button>
          </Panel>
        </div>

        <div className="space-y-6">
          <Panel title="Actions">
            <div className="space-y-5">
              <div>
                <p className="text-sm font-medium mb-2">Change status</p>
                <Select value={status} onValueChange={setStatus}><SelectTrigger><SelectValue placeholder={STATUS[c.status]?.[0] || "Choose status"} /></SelectTrigger>
                  <SelectContent>{Object.entries(STATUS).map(([k, [l]]) => <SelectItem key={k} value={k}>{l}</SelectItem>)}</SelectContent></Select>
                <Textarea className="mt-2" rows={2} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Add a note (optional)" />
                <Button className="mt-2 w-full" disabled={!status || status === c.status || busy === "status"} onClick={() => run("status", async () => { await fn("updateCaseStatus", { case_id: c.id, status, note }); setStatus(""); setNote(""); }, "Status updated")}>Update status</Button>
              </div>
              {admin ? (<>
                <div>
                  <p className="text-sm font-medium mb-2">Assign to</p>
                  <Select onValueChange={(email) => run("assign", () => fn("adminAssignCase", { case_id: c.id, responder_email: email }), "Case assigned")}>
                    <SelectTrigger><SelectValue placeholder={c.assigned_responder_name || "Choose a responder"} /></SelectTrigger>
                    <SelectContent>{responders.length === 0 ? <div className="px-3 py-2 text-sm text-muted-foreground">No one available in this department</div> : responders.map((s) => <SelectItem key={s.id} value={s.email}>{s.full_name || s.email} · {s.open_cases} open</SelectItem>)}</SelectContent>
                  </Select>
                </div>
                <div>
                  <p className="text-sm font-medium mb-2">Transfer to another department</p>
                  <Select onValueChange={(d) => run("transfer", () => fn("adminTransferCase", { case_id: c.id, department_id: d }), "Case transferred")}>
                    <SelectTrigger><SelectValue placeholder="Choose a department" /></SelectTrigger>
                    <SelectContent>{depts.filter((d) => d.is_active && d.id !== c.department_id).map((d) => <SelectItem key={d.id} value={d.id}>{d.name}</SelectItem>)}</SelectContent>
                  </Select>
                </div>
              </>) : null}
            </div>
          </Panel>

          <Panel title="Timeline" flush>
            {updates.length === 0 ? <Empty title="No activity yet" /> : (
              <ul className="divide-y max-h-96 overflow-y-auto">
                {updates.map((u) => (
                  <li key={u.id} className="px-5 py-3 text-sm">
                    <p>{u.update_type === "status_change" ? `Status: ${STATUS[u.old_value]?.[0] || u.old_value} → ${STATUS[u.new_value]?.[0] || u.new_value}` : u.update_type === "assignment" ? "Assignment changed" : u.update_type === "transfer" ? "Transferred to another department" : u.note || u.update_type}</p>
                    {u.note && u.update_type !== "note" ? <p className="text-muted-foreground">{u.note}</p> : null}
                    <p className="text-xs text-muted-foreground mt-0.5">{u.updated_by_name || u.created_by} · {ago(u.created_date)}</p>
                  </li>
                ))}
              </ul>
            )}
          </Panel>
        </div>
      </div>
    </>
  );
}
