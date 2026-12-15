import { useState, useRef, useEffect } from "react";
import { Link } from "react-router-dom";
import { FileText, FolderOpen } from "lucide-react";
import { useAuth } from "@/lib/AuthContext";
import { useToast } from "@/components/ui/use-toast";
import { Switch } from "@/components/ui/switch";
import { submitPanic } from "@/lib/emergencyQueue";
import { getSessionId } from "@/lib/app-params";
import { haptic } from "@/lib/haptics";

const TAGLINES = [
{ text: "Tapali ukwikalafye.", lang: "Bemba" },
{ text: "Simuli nokha.", lang: "Nyanja" },
{ text: "Tamuli yeka yeka.", lang: "Tonga" },
{ text: "Ha mu inzi mwanaa.", lang: "Lozi" },
{ text: "Tamwena bene.", lang: "Kaonde" }];

export default function Dashboard() {
  const { user } = useAuth();
  const { toast } = useToast();
  const [silent, setSilent] = useState(false);
  const [tag, setTag] = useState(0);
  const [phase, setPhase] = useState("idle");
  const [notice, setNotice] = useState("");
  const timer = useRef(null);
  const stage = useRef("idle");
  function change(value) {
    stage.current = value;
    setPhase(value);
  }
  useEffect(() => {
    const rotation = setInterval(() => setTag(i => (i + 1) % TAGLINES.length), 3000);
    return () => { clearInterval(rotation); clearTimeout(timer.current); };
  }, []);
  function release() {
    if (stage.current !== "holding") return;
    clearTimeout(timer.current);
    change("idle");
  }
  function begin() {
    if (stage.current !== "idle" || !user?.id) return;
    const session = getSessionId();
    change("holding");
    setNotice("");
    timer.current = setTimeout(() => {
      let position;
      // Read a previously granted fix during the cancellation window. Never wait for GPS.
      if (user.privacy_share_location !== false) navigator.permissions?.query({ name: "geolocation" }).then(p => {
        if (p.state === "granted") navigator.geolocation?.getCurrentPosition(pos => { position = pos; },
          () => {}, { enableHighAccuracy: true, timeout: 2900, maximumAge: 30000 });
      }).catch(() => {});
      function tick(seconds) {
        if (!seconds) {
          if (session && session === getSessionId()) send(position);
          else { change("idle"); setNotice("Alert not sent. Sign in again."); }
          return;
        }
        change(seconds);
        timer.current = setTimeout(() => tick(seconds - 1), 1000);
      }
      tick(3);
    }, 2500);
  }
  async function send(pos) {
    change("sending");
    if (!silent) haptic.panic();
    try {
      const { response: r, queued, error } = await submitPanic({
        owner: user.id, is_silent: silent, location_lat: pos?.coords.latitude,
        location_lng: pos?.coords.longitude, location_captured_at: pos && new Date(pos.timestamp).toISOString(),
      });
      const ref = r?.case_ref ? " Case " + r.case_ref + "." : "";
      const warn = queued || r?.delivery?.channels_failed;
      const message = queued ? (error ? "Alert not confirmed. Saved for retry." : "Saved offline. Will send automatically when connection is restored.")
        : r?.success !== true || !r.case_id ? "Alert not confirmed. Please try again."
        : warn ? "Alert received." + ref + " Notification delivery was not confirmed."
        : "Alert sent." + ref + (r.staff_notified > 0 ? " Responders notified." : "");
      if (silent) setNotice(message);
      else toast({ title: message, variant: warn || !r?.case_id || !r?.success ? "destructive" : "default" });
    } catch (e) { toast({ title: "Alert not confirmed.", description: e.message, variant: "destructive" }); }
    finally { change("idle"); }
  }
  return <div className="min-h-[calc(100dvh-11rem)] px-5 flex flex-col justify-between gap-5">
    <div className="text-center pt-3"><h1 className="text-lg text-primary font-semibold">{TAGLINES[tag].text}</h1><p className="text-muted-foreground text-xs uppercase tracking-widest mt-1">{TAGLINES[tag].lang}</p></div>
    <div className="flex justify-center items-center min-h-[280px]">
      {typeof phase === "number" ? <div className="text-center space-y-4" role="alert">
        <h2 className="text-xl font-bold">Sending emergency alert in</h2>
        <p className="text-6xl font-bold">{phase}</p>
        <button className="w-full py-4 text-xl font-bold bg-foreground text-background rounded-2xl" onClick={() => {
          clearTimeout(timer.current);
          change("idle");
          setNotice("Cancelled. No alert was sent.");
        }}>CANCEL</button>
      </div> :
      <button aria-label="Hold to get help" disabled={phase === "sending"} onContextMenu={e => e.preventDefault()}
        onPointerDown={e => { if (e.isPrimary && !e.button) { e.currentTarget.setPointerCapture(e.pointerId); begin(); } }}
        onPointerUp={release} onPointerCancel={release} onLostPointerCapture={release} onBlur={release}
        onKeyDown={e => { if ([" ", "Enter"].includes(e.key) && !e.repeat) { e.preventDefault(); begin(); } }}
        onKeyUp={release}
        className="touch-none select-none rounded-full size-52 bg-gradient-to-b from-orange-300 to-orange-600 text-[#1A0F08] flex flex-col justify-center items-center active:scale-95"
        style={{ boxShadow: "0 0 0 16px #f9731620, 0 0 0 34px #f9731612, 0 8px 32px #f9731666" }}>
        {phase === "sending" ? "Sending alert..." : <><span className="font-bold tracking-[2px] text-xs">HOLD TO GET</span><strong className="text-[46px] leading-tight">HELP</strong></>}
      </button>}
    </div>
    <div className="space-y-4">
      {notice && <p role="status">{notice}</p>}
      <div className="flex items-center justify-between"><label htmlFor="silent"><strong>Silent mode</strong><span className="block text-sm text-muted-foreground">No vibration or sound when you trigger</span></label>
        <Switch id="silent" checked={silent} disabled={phase !== "idle"} onCheckedChange={setSilent} /></div>
      <div className="grid grid-cols-2 gap-3">{[["Report", FileText, "report"], ["My cases", FolderOpen, "cases"]].map(([label, Icon, path]) =>
        <Link key={path} to={"/beka/" + path} className="flex justify-center items-center gap-2 bg-card p-4 rounded-2xl font-semibold"><Icon className="text-primary" size={20} />{label}</Link>)}</div>
    </div>
  </div>;
}
