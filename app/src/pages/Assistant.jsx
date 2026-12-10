import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Send, AlertTriangle, Phone, ShieldAlert } from "lucide-react";
import { apiClient } from "@/api/client";
import { Button } from "@/components/ui/button";

const STARTERS = [
  "I'm not sure if what's happening is abuse",
  "Help me make a safety plan",
  "What happens if I report?",
  "How do I use the evidence vault?",
];

export default function Assistant() {
  const navigate = useNavigate();
  const [messages, setMessages] = useState([]); // kept in memory only, never saved
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [emergency, setEmergency] = useState(false);
  const [offline, setOffline] = useState(false);
  const end = useRef(null);
  useEffect(() => { end.current?.scrollIntoView({ behavior: "smooth" }); }, [messages, busy]);

  const send = async (content) => {
    const msg = (content ?? text).trim();
    if (!msg || busy) return;
    const next = [...messages, { role: "user", content: msg }];
    setMessages(next); setText(""); setBusy(true); setOffline(false);
    try {
      const { data } = await apiClient.functions.invoke("aiChat", { messages: next });
      setMessages([...next, { role: "assistant", content: data.reply }]);
      if (data.emergency) setEmergency(true);
    } catch (e) {
      setOffline(true);
      if (e?.data?.emergency || /kill|danger|here now|suicid|die/i.test(msg)) setEmergency(true);
    }
    setBusy(false);
  };

  return (
    <div className="flex flex-col h-[calc(100dvh-9rem)] lg:h-[calc(100dvh-7rem)] max-w-2xl px-5 mx-auto w-full">
      <h1 className="text-[32px] font-bold tracking-tight pb-3">Talk to BEKA</h1>
      {emergency && (
        <div className="mb-3 rounded-xl border border-red-500/50 bg-red-500/10 p-3 text-sm">
          <div className="flex items-center gap-2 font-semibold text-red-300"><ShieldAlert className="w-4 h-4" /> If you are in danger right now</div>
          <p className="mt-1 text-red-100/90">Go to the Home screen and press and hold the orange HELP button to alert responders and your emergency contacts.</p>
          <div className="mt-2 flex gap-2">
            <Button size="sm" className="bg-red-600 hover:bg-red-700" onClick={() => navigate("/beka/")}>Go to HELP</Button>
            <Button size="sm" variant="outline" onClick={() => navigate("/beka/resources")}><Phone className="w-4 h-4 mr-1" /> Call a service</Button>
          </div>
        </div>
      )}

      <div className="flex-1 overflow-y-auto space-y-3 pr-1">
        {messages.length === 0 && (
          <div className="space-y-3">
            <p className="text-[22px] leading-8 font-semibold">You can say as much or as little as you like.</p>
            <p className="text-muted-foreground">I'm BEKA's automated guide, not a person. What you write here isn't saved.</p>
            <div className="flex flex-wrap gap-2">
              {STARTERS.map((s) => <button key={s} onClick={() => send(s)} className="text-xs px-3 py-2 rounded-full border border-border bg-card hover:bg-white/5">{s}</button>)}
            </div>
          </div>
        )}
        {messages.map((m, i) => (
          <div key={i} className={`flex ${m.role === "user" ? "justify-end" : "justify-start"}`}>
            <div className={`max-w-[85%] rounded-2xl px-4 py-2.5 text-sm whitespace-pre-wrap ${m.role === "user" ? "bg-primary text-primary-foreground" : "bg-card border border-border"}`}>{m.content}</div>
          </div>
        ))}
        {busy && <div className="text-xs text-muted-foreground pl-2">Ask BEKA is typing…</div>}
        {offline && (
          <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 text-sm">
            <div className="flex items-center gap-2 font-semibold text-amber-300"><AlertTriangle className="w-4 h-4" /> The assistant isn't available right now</div>
            <p className="mt-1 text-amber-100/90">You can still report an incident, save evidence, or find a service to call.</p>
            <div className="mt-2 flex gap-2">
              <Button size="sm" variant="outline" onClick={() => navigate("/beka/resources")}>Find help</Button>
              <Button size="sm" variant="outline" onClick={() => navigate("/beka/report")}>Report</Button>
            </div>
          </div>
        )}
        <div ref={end} />
      </div>

      <form onSubmit={(e) => { e.preventDefault(); send(); }} className="flex items-end gap-2 pt-3">
        <textarea value={text} onChange={(e) => setText(e.target.value)} rows={1} maxLength={1500} placeholder="Type your message…"
          onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); send(); } }}
          className="flex-1 resize-none rounded-xl border border-border bg-background px-3 py-2.5 text-sm max-h-32" />
        <Button type="submit" disabled={!text.trim() || busy} size="icon" aria-label="Send"><Send className="w-4 h-4" /></Button>
      </form>
    </div>
  );
}
