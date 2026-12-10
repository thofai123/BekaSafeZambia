import { useEffect, useRef, useState } from "react";
import { ResourceService } from "@/services/ResourceService";
import { ChevronRight, ShieldAlert, HeartHandshake, Home, MessageCircle, LifeBuoy, Baby, Scale, MapPin, Phone, Search, X, Clock, Globe, SlidersHorizontal, Check } from "lucide-react";
const CATS = [
  { key: "vsu", label: "Police VSU", Icon: ShieldAlert, color: "#3b82f6", type: "Victim Support Unit" },
  { key: "osc", label: "One-Stop", Icon: HeartHandshake, color: "#a855f7", type: "One-Stop Center" },
  { key: "shelter", label: "Shelters", Icon: Home, color: "#22c55e", type: "Shelter" },
  { key: "child_protection", label: "Child safety", Icon: Baby, color: "#ec4899", type: "Child Protection" },
  { key: "counseling", label: "Counseling", Icon: MessageCircle, color: "#14b8a6", type: "Counseling" },
  { key: "legal_aid", label: "Legal aid", Icon: Scale, color: "#f97316", type: "Legal Aid" },
  { key: "emergency_response", label: "Emergency", Icon: LifeBuoy, color: "#ef4444", type: "Emergency Response" },
];
const byKey = Object.fromEntries(CATS.map((c) => [c.key, c]));
const CACHE = "beka_resources_cache_v2";
const numbers = (p) => String(p || "").split(/[,;/]|\bor\b/i).map((x) => x.trim()).filter((x) => x.replace(/\D/g, "").length >= 3);

function Sheet({ title, close, children }) {
  const ref = useRef(null);
  useEffect(() => { ref.current.showModal(); }, []);
  return <dialog ref={ref} aria-label={title} onCancel={close} onClick={e => { if (e.target === ref.current) close(); }}
    className="mx-auto mt-auto mb-0 w-full max-w-md max-h-[85dvh] rounded-t-3xl bg-background text-foreground backdrop:bg-black/40">
    <div className="p-5 space-y-3 pb-10">
      <div className="flex items-center justify-between gap-3"><h2 className="text-2xl font-bold">{title}</h2><button onClick={close} aria-label="Close" className="p-2"><X /></button></div>
      {children}
    </div>
  </dialog>;
}

export default function Resources() {
  const [rows, setRows] = useState(() => {
    try { return JSON.parse(localStorage.getItem(CACHE)) || []; } catch { return []; }
  });
  const [status, setStatus] = useState("Loading…");
  const [q, setQ] = useState("");
  const [active, setActive] = useState("all");
  const [open, setOpen] = useState(null);
  const [filter, setFilter] = useState(false);
  useEffect(() => {
    ResourceService.filter({ is_active: true }, "name", 200).then(items => {
      setRows(items);
      setStatus("");
      try { localStorage.setItem(CACHE, JSON.stringify(items)); } catch { /* Storage may be disabled. */ }
    }).catch(() => setStatus("Could not refresh resources."));
  }, []);
  const search = q.trim().toLowerCase();
  const list = rows.filter(r => (active === "all" || r.type === active) &&
    [r.name, r.description, r.district, r.address].some(v => v?.toLowerCase().includes(search)));
  const map = open?.map_url || (open?.address && "https://www.google.com/maps/search/?api=1&query=" + encodeURIComponent(open.address + " Zambia"));
  const action = "flex gap-2 justify-center items-center font-semibold rounded-2xl p-4 ";
  return <div className="px-5 space-y-4">
    <div><h1 className="text-[32px] font-bold tracking-tight">Resources</h1>
      <p className="text-muted-foreground">Free, trusted help across Zambia</p></div>
    <label className="flex gap-3 items-center rounded-[14px] h-[50px] bg-card px-4 focus-within:ring-2">
      <Search size={20} className="text-muted-foreground" />
      <input type="search" placeholder="Search name or district" className="bg-transparent outline-none w-full" value={q} onChange={e => setQ(e.target.value)} />
    </label>
    <div className="flex justify-between items-center text-[15px]">
      <span className="text-muted-foreground">{list.length} {list.length === 1 ? "place" : "places"}{active !== "all" && " · " + byKey[active].label}</span>
      <button aria-label="Filter by type" onClick={() => setFilter(true)} className={"flex gap-2 items-center rounded-full px-4 h-10 font-semibold " + (active === "all" ? "bg-card" : "bg-primary text-white")}>
        <SlidersHorizontal size={18} className={active === "all" ? "text-primary" : ""} />{active === "all" ? "Filter" : "Filtered"}
      </button>
    </div>
    {status && <p role="status">{status}</p>}
    {!status && !list.length && <p>No places found. Try another search or filter.</p>}
    <div className="rounded-[20px] divide-y bg-card overflow-hidden">
      {list.map(r => {
        const { Icon, color, type } = byKey[r.type] || CATS[6];
        return <button key={r.id} onClick={() => setOpen(r)} className="w-full flex items-center gap-3 p-4 text-left active:bg-muted">
          <span className="p-2.5 rounded-full" style={{ backgroundColor: color + "1a", color }}><Icon size={20} /></span>
          <span className="flex-1"><strong className="text-[17px] font-semibold">{r.name}</strong><span className="block text-sm text-muted-foreground">{[type, r.district].filter(Boolean).join(" · ")}</span></span>
          <ChevronRight className="text-muted-foreground" size={18} />
        </button>;
      })}
    </div>
    {filter && <Sheet title="Show" close={() => setFilter(false)}>
      {[{ key: "all", label: "Everything" }, ...CATS].map(({ key, label, Icon, color }) =>
        <button key={key} className="flex w-full gap-3 py-3 items-center border-b" onClick={() => { setActive(key); setFilter(false); }}>
          {Icon && <Icon size={20} color={color} />}{label}<span className="ml-auto">{key === "all" ? rows.length : rows.filter(r => r.type === key).length}</span>
          {active === key && <Check className="text-primary" />}
        </button>)}
    </Sheet>}
    {open && <Sheet title={open.name} close={() => setOpen(null)}>
      <p className="text-muted-foreground">{[byKey[open.type]?.type, open.district].filter(Boolean).join(" · ")}</p>
      {open.operating_hours && <p className="flex items-center gap-2"><Clock size={18} />{open.operating_hours}</p>}
      <p>{open.description}</p><p className="text-muted-foreground">{open.address}</p>
      {numbers(open.phone).map((n,i) => <a key={i} href={"tel:" + n.replace(/[^\d+]/g, "")} className={action + (i ? "bg-card" : "bg-primary text-white")}><Phone size={20} />Call {n}</a>)}
      {[[map,"Navigate",MapPin],[open.website,"Website",Globe]].map(([url,label,Icon]) => /^https?:\/\//i.test(url) &&
        <a key={label} href={url} target="_blank" rel="noreferrer" className={action + "bg-card"}><Icon size={20} />{label}</a>)}
    </Sheet>}
  </div>;
}
