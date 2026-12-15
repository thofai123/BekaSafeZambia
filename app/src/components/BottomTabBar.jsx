import { useLocation, useNavigate } from "react-router-dom";
import { Home, HandHeart, MessageCircleHeart, Users, Settings } from "lucide-react";
import { useRef, useEffect, useState } from "react";
import { motion, useReducedMotion } from "framer-motion";
import { homeEntranceMode, homeRevealed, onBootChange } from "@/lib/boot";
import { settle, reducedFade, sec } from "@/lib/motion";
import { haptic } from "@/lib/haptics";
import { useLanguage } from "@/lib/LanguageContext";

// Same bar as the mobile app: a floating, frosted pill with five equal columns. Every tab is an icon
// with its name underneath, the active one turns orange, and Talk is the larger orange circle in the middle.
export default function BottomTabBar() {
  const location = useLocation();
  const navigate = useNavigate();
  const tabHistory = useRef({});
  const { t } = useLanguage();

  // Right after a login, on Home, the bar waits below its place and springs up as the cover lifts.
  // Once per session: the Home entrance marks it played, and this bar remounts on every route.
  const reduce = useReducedMotion();
  const [slide] = useState(() => ["/beka/", "/beka"].includes(location.pathname) && homeEntranceMode() === "full");
  const [up, setUp] = useState(!slide);
  useEffect(() => {
    if (!slide) return undefined;
    const go = () => { if (homeRevealed()) setUp(true); };
    const unsub = onBootChange(go);
    go();
    return unsub;
  }, [slide]);

  const tabs = [
    { label: t("home"), icon: Home, path: "/beka/" },
    { label: t("resources"), icon: HandHeart, path: "/beka/resources" },
    { label: "Talk", icon: MessageCircleHeart, path: "/beka/assistant", center: true },
    { label: "Contacts", icon: Users, path: "/beka/contacts" },
    { label: t("settings"), icon: Settings, path: "/beka/settings" },
  ];

  // Which tab owns the current page, so each tab can remember the last page you were on inside it.
  const owner = (() => {
    const p = location.pathname;
    if (p === "/beka/" || p === "/beka") return "/beka/";
    return tabs.find((x) => x.path !== "/beka/" && p.startsWith(x.path))?.path || null;
  })();
  useEffect(() => { if (owner) tabHistory.current[owner] = location.pathname + location.search + location.hash; }, [owner, location.pathname, location.search, location.hash]);

  const press = (tab) => {
    haptic.light();
    if (tab.path === owner) { tabHistory.current[tab.path] = tab.path; navigate(tab.path, { replace: true }); window.scrollTo({ top: 0, behavior: "smooth" }); }
    else navigate(tabHistory.current[tab.path] || tab.path);
  };

  return (
    <nav aria-label="Primary" className="pointer-events-none absolute inset-x-0 bottom-0 z-40 px-3.5" style={{ paddingBottom: "calc(env(safe-area-inset-bottom) + 0.6rem)" }}>
      <motion.div
        // Not `initial`: the route wrapper's AnimatePresence (initial={false}) switches that off.
        // While waiting, the bar is placed below the screen instantly (it is under the cover).
        initial={false}
        animate={!slide || up ? { y: 0, opacity: 1 } : reduce ? { opacity: 0 } : { y: 120 }}
        transition={slide && !up ? { duration: 0 } : reduce ? reducedFade : { ...settle, delay: sec(0.12) }}
        className="beka-glass beka-glass-edge pointer-events-auto relative flex h-[72px] items-stretch rounded-[36px] border border-border/60 bg-card/90 px-1 shadow-[0_10px_30px_-8px_rgba(0,0,0,0.25)] backdrop-blur-xl">
        {tabs.map((tab) => {
          const Icon = tab.icon; const active = tab.path === owner;
          return (
            <button key={tab.path} onClick={() => press(tab)} aria-label={tab.label} aria-current={active ? "page" : undefined}
              className="relative flex flex-1 flex-col items-center justify-end pb-3.5 active:scale-95 transition-transform">
              {tab.center ? (
                <span className="mb-[3px] -mt-5 flex h-[60px] w-[60px] items-center justify-center rounded-full bg-primary text-primary-foreground shadow-lg shadow-primary/30 ring-4 ring-card">
                  <Icon className="h-7 w-7" strokeWidth={2} />
                </span>
              ) : <Icon className={`mb-[3px] h-6 w-6 ${active ? "text-primary" : "text-muted-foreground"}`} strokeWidth={active ? 2.3 : 1.9} />}
              <span className={`text-[11px] leading-none ${active ? "font-bold text-primary" : "font-medium text-muted-foreground"}`}>{tab.label}</span>
            </button>
          );
        })}
      </motion.div>
    </nav>
  );
}
