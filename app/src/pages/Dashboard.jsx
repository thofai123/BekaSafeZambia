import { useState, useRef, useEffect } from "react";
import { Link } from "react-router-dom";
import { motion, useReducedMotion } from "framer-motion";
import { FileText, FolderOpen } from "lucide-react";
import { useAuth } from "@/lib/AuthContext";
import { useToast } from "@/components/ui/use-toast";
import { Switch } from "@/components/ui/switch";
import { submitPanic, followFirstFix } from "@/lib/emergencyQueue";
import { getSessionId } from "@/lib/app-params";
import { haptic } from "@/lib/haptics";
import { homeEntranceMode, homeRevealed, homeEntranceStarted, onBootChange } from "@/lib/boot";
import { spring, fade, reducedFade, stagger } from "@/lib/motion";

const TAGLINES = [
{ text: "Tapali ukwikalafye.", lang: "Bemba" },
{ text: "Simuli nokha.", lang: "Nyanja" },
{ text: "Tamuli yeka yeka.", lang: "Tonga" },
{ text: "Ha mu inzi mwanaa.", lang: "Lozi" },
{ text: "Tamwena bene.", lang: "Kaonde" }];

// Entrance, once per session: the tagline drops in, the HELP group grows into place and the
// bottom block rises, 60 ms apart, within about 600 ms. Only wrapper elements move (never the HELP
// button or its handlers), with transform and opacity, so nothing blocks touches. HELP never
// starts invisible. Right after a login it waits for the cover to lift; otherwise it is a short fade.
function useHomeEntrance(eligible) {
  const reduce = useReducedMotion();
  const [mode] = useState(() => (eligible ? homeEntranceMode() : "none"));
  const [go, setGo] = useState(false);
  useEffect(() => {
    if (mode === "none") return undefined;
    let started = false;
    const start = () => {
      if (started || !homeRevealed()) return;
      started = true;
      homeEntranceStarted();
      setGo(true);
    };
    const unsub = onBootChange(start);
    start();
    return unsub;
  }, [mode]);
  if (mode === "none") return () => ({});
  const move = mode === "full" && !reduce;

  const hidden = [
    { opacity: 0, y: move ? -8 : 0 },
    { opacity: 0.35, scale: move ? 0.92 : 1 },
    { opacity: 0, y: move ? 16 : 0 },
  ];
  const shown = [{ opacity: 1, y: 0 }, { opacity: 1, scale: 1 }, { opacity: 1, y: 0 }];
  // Not relying on `initial`: the route wrapper's AnimatePresence (initial={false}) switches it
  // off. Until the screen is uncovered the hidden state is applied instantly instead.
  return (i) => ({
    initial: false,
    animate: go ? shown[i] : hidden[i],
    // Springs for the state change after a login; a plain fade otherwise; no stagger when reduced.
    transition: !go ? { duration: 0 } : reduce ? reducedFade : move ? { ...spring, delay: i * stagger } : fade,
  });
}

// Location permission for this site: "granted", "prompt", "denied", "unsupported",
// or "unknown" when the browser can't say until it is asked.
function useLocationPermission() {
  const [state, setState] = useState(() => (navigator.geolocation ? "unknown" : "unsupported"));
  useEffect(() => {
    if (!navigator.geolocation || !navigator.permissions?.query) return;
    let status, live = true;
    navigator.permissions.query({ name: "geolocation" }).then((s) => {
      if (!live) return;
      status = s; setState(s.state);
      s.onchange = () => setState(s.state);
    }).catch(() => {});
    return () => { live = false; if (status) status.onchange = null; };
  }, []);
  // Asking for a position shows the browser's prompt. A timeout still means permission is on.
  const ask = () => new Promise((resolve) => {
    if (!navigator.geolocation) return resolve(false);
    navigator.geolocation.getCurrentPosition(() => { setState("granted"); resolve(true); },
      (err) => { const ok = err.code !== err.PERMISSION_DENIED; setState(ok ? "granted" : "denied"); resolve(ok); },
      { enableHighAccuracy: false, timeout: 10000, maximumAge: 60000 });
  });
  return [state, ask];
}

const LOCATION_HELP = {
  prompt: "Turn on location to use HELP. An alert always includes where you are, so responders can find you.",
  unknown: "Turn on location to use HELP. An alert always includes where you are, so responders can find you.",
  denied: "Location is blocked for this site. Allow it in your browser's site settings, then hold HELP again.",
  unsupported: "This browser can't share your location, so it can't send an alert. Use the BEKA app instead.",
};

export default function Dashboard() {
  const { user } = useAuth();
  const enter = useHomeEntrance(!!user);
  const { toast } = useToast();
  const [silent, setSilent] = useState(false);
  const [tag, setTag] = useState(0);
  const [phase, setPhase] = useState("idle");
  const [notice, setNotice] = useState("");
  const timer = useRef(null);
  const stage = useRef("idle");
  const [geo, askLocation] = useLocationPermission();
  async function turnOnLocation() {
    const ok = await askLocation();
    setNotice(ok ? "Location is on. Hold HELP to send an alert." : LOCATION_HELP[navigator.geolocation ? "denied" : "unsupported"] + " In immediate danger, call 991.");
  }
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
    // Location is required for an alert: holding HELP without it asks for permission instead.
    if (geo !== "granted") { turnOnLocation(); return; }
    const session = getSessionId();
    change("holding");
    setNotice("");
    timer.current = setTimeout(() => {
      let position;
      // Read a fix during the cancellation window. Never wait for GPS: without a fix the alert
      // still goes, and followFirstFix sends the position as soon as the browser finds it.
      navigator.geolocation?.getCurrentPosition(pos => { position = pos; },
        () => {}, { enableHighAccuracy: true, timeout: 2900, maximumAge: 30000 });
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
      if (!pos && r?.case_id) followFirstFix(r.case_id);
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
    <motion.div {...enter(0)} className="text-center pt-3"><h1 className="text-lg text-primary font-semibold">{TAGLINES[tag].text}</h1><p className="text-muted-foreground text-xs uppercase tracking-widest mt-1">{TAGLINES[tag].lang}</p></motion.div>
    <motion.div {...enter(1)} className="flex justify-center items-center min-h-[280px]">
      {typeof phase === "number" ? <div className="text-center space-y-4" role="alert">
        <h2 className="text-xl font-bold">Sending emergency alert in</h2>
        <p className="text-6xl font-bold">{phase}</p>
        <button className="w-full py-4 text-xl font-bold bg-foreground text-background rounded-2xl" onClick={() => {
          clearTimeout(timer.current);
          change("idle");
          setNotice("Cancelled. No alert was sent.");
        }}>CANCEL</button>
      </div> :
      <button aria-label={geo === "granted" ? "Hold to get help" : "Help. Location is off. Press to turn it on."} disabled={phase === "sending"} onContextMenu={e => e.preventDefault()}
        onPointerDown={e => { if (e.isPrimary && !e.button) { e.currentTarget.setPointerCapture(e.pointerId); begin(); } }}
        onPointerUp={release} onPointerCancel={release} onLostPointerCapture={release} onBlur={release}
        onKeyDown={e => { if ([" ", "Enter"].includes(e.key) && !e.repeat) { e.preventDefault(); begin(); } }}
        onKeyUp={release}
        className="touch-none select-none rounded-full size-52 bg-gradient-to-b from-orange-300 to-orange-600 text-[#1A0F08] flex flex-col justify-center items-center active:scale-95"
        style={{ boxShadow: "0 0 0 16px #f9731620, 0 0 0 34px #f9731612, 0 8px 32px #f9731666" }}>
        {phase === "sending" ? "Sending alert..." : <><span className="font-bold tracking-[2px] text-xs">HOLD TO GET</span><strong className="text-[46px] leading-tight">HELP</strong></>}
      </button>}
    </motion.div>
    <motion.div {...enter(2)} className="space-y-4">
      {notice && <p role="status">{notice}</p>}
      {geo !== "granted" && <div className="bg-card rounded-2xl p-4 space-y-3" role="note">
        <p className="text-sm">{LOCATION_HELP[geo]} In immediate danger, call <a href="tel:991" className="font-semibold underline">991</a>.</p>
        {(geo === "prompt" || geo === "unknown") && <button type="button" onClick={turnOnLocation} className="w-full py-3 rounded-xl font-semibold bg-primary text-primary-foreground">Turn on location</button>}
      </div>}
      <div className="flex items-center justify-between"><label htmlFor="silent"><strong>Silent mode</strong><span className="block text-sm text-muted-foreground">No vibration or sound when you trigger</span></label>
        <Switch id="silent" checked={silent} disabled={phase !== "idle"} onCheckedChange={setSilent} /></div>
      <div className="grid grid-cols-2 gap-3">{[["Report", FileText, "report"], ["My cases", FolderOpen, "cases"]].map(([label, Icon, path]) =>
        <Link key={path} to={"/beka/" + path} className="flex justify-center items-center gap-2 bg-card p-4 rounded-2xl font-semibold"><Icon className="text-primary" size={20} />{label}</Link>)}</div>
    </motion.div>
  </div>;
}
