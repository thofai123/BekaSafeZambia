import { Outlet, useLocation, useNavigate } from "react-router-dom";
import BottomTabBar from "./BottomTabBar";
import { useRef, useCallback, useState } from "react";
import { ChevronLeft } from "lucide-react";
import QuickExitButton from "./QuickExitButton";
import { useQueryClient } from "@tanstack/react-query";


const SUB_PAGES = ["/beka/cases/", "/beka/report", "/beka/evidence", "/beka/statement", "/beka/analytics", "/beka/team", "/beka/settings", "/beka/panic", "/beka/messages"];

const PAGE_TITLES = {
  "/beka/": "Home",
  "/beka/resources": "Resources",
  "/beka/settings": "Settings",
  "/beka/report": "Report",
  "/beka/cases": "Cases",
  "/beka/messages": "Messages",
  "/beka/analytics": "Analytics",
  "/beka/team": "Team",
  "/beka/evidence": "Evidence",
  "/beka/statement": "Statement",
  "/beka/assistant": "Talk to BEKA",
  "/beka/alerts-map": "Alerts",
  "/beka/security": "Security",
  "/beka/response-units": "Response Units",
  "/beka/contacts": "Contacts",
  "/admin": "Admin",
};

function getPageTitle(pathname) {
  if (PAGE_TITLES[pathname]) return PAGE_TITLES[pathname];
  // Match longest known prefix
  const match = Object.keys(PAGE_TITLES)
    .filter((p) => p !== "/" && pathname.startsWith(p))
    .sort((a, b) => b.length - a.length)[0];
  return match ? PAGE_TITLES[match] : "";
}

export default function Layout({ children }) {
  const [pullDistance, setPullDistance] = useState(0);
  const [refreshing, setRefreshing] = useState(false);
  const location = useLocation();
  const navigate = useNavigate();
  const isSubPage = SUB_PAGES.some(path => path !== "/beka/settings" && location.pathname.startsWith(path)) || location.pathname === "/beka/cases";
  const queryClient = useQueryClient();
  const touchStartY = useRef(0);
  const mainRef = useRef(null);


  const handleTouchStart = useCallback((e) => {
    if (mainRef.current?.scrollTop === 0) {
      touchStartY.current = e.touches[0].clientY;
    } else {
      touchStartY.current = 0;
    }
  }, []);

  const handleTouchMove = useCallback((e) => {
    if (!touchStartY.current) return;
    const delta = Math.max(0, e.touches[0].clientY - touchStartY.current);
    setPullDistance(Math.min(delta * 0.4, 60));
  }, []);

  const handleTouchEnd = useCallback(async () => {
    if (pullDistance >= 55) {
      setRefreshing(true);
      await queryClient.invalidateQueries();
      setTimeout(() => setRefreshing(false), 600);
    }
    setPullDistance(0);
    touchStartY.current = 0;
  }, [pullDistance, queryClient]);

  const pageTitle = getPageTitle(location.pathname);

  return (
    <div className="flex h-[100dvh] overflow-hidden bg-muted justify-center">
      {/* Phone-width column: fills the screen on a phone, a centred column on a desktop */}
      <div className="flex flex-col w-full max-w-full sm:max-w-md h-full overflow-hidden relative bg-background">
        {/* Slim header: a back arrow, the page name, and quick exit. No heavy bar. */}
        <div className="grid grid-cols-[3rem_1fr_auto] items-center gap-2 px-3 bg-background/85 backdrop-blur-md flex-shrink-0 z-30"
          style={{ paddingTop: "calc(env(safe-area-inset-top) + 0.5rem)", paddingBottom: "0.5rem", minHeight: 52 }}>
          {isSubPage ? (
            <button onClick={() => { if (window.history.length > 1) navigate(-1); else navigate("/beka/"); }} aria-label="Back"
              className="flex h-11 w-11 -ml-1 items-center justify-center text-primary active:scale-90 transition-transform"><ChevronLeft className="w-7 h-7" /></button>
          ) : <span />}
          <h1 className="text-center text-[17px] font-semibold tracking-tight truncate">{isSubPage && location.pathname !== "/beka/cases" ? pageTitle : ""}</h1>
          <QuickExitButton />
        </div>
        {/* Pull-to-refresh indicator */}
        {(pullDistance > 0 || refreshing) &&
        <div className="flex justify-center py-2 transition-all" style={{ height: refreshing ? 40 : pullDistance * 0.67 }}>
            <div className={`w-6 h-6 border-2 border-primary/30 border-t-primary rounded-full ${refreshing ? 'animate-spin' : ''}`} style={{ transform: refreshing ? undefined : `rotate(${pullDistance * 4}deg)` }} />
          </div>
        }
        <main
          ref={mainRef}
          className="flex-1 overflow-y-auto overflow-x-hidden w-full pb-32"
          style={{ touchAction: 'pan-y', WebkitOverflowScrolling: 'touch', overscrollBehaviorY: 'contain' }}
          onTouchStart={handleTouchStart}
          onTouchMove={handleTouchMove}
          onTouchEnd={handleTouchEnd}>
          
          {children || <Outlet />}
        </main>
        <BottomTabBar />
      </div>
    </div>);

}