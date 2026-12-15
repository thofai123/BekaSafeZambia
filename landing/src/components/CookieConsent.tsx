import { useCallback, useEffect, useRef, useState } from "react";
import { readConsent, saveConsent } from "../lib/consent";

const POLICY_URL = "/cookies";

const CSS = `
.cc{position:fixed;z-index:99999;left:20px;bottom:20px;width:min(400px,calc(100vw - 24px));
  background:#fff;color:#2a0a04;border-radius:18px;padding:18px;
  box-shadow:0 0 0 1px rgba(192,57,15,.1),0 12px 40px -12px rgba(42,10,4,.38),0 2px 6px rgba(42,10,4,.06);
  font-size:13.5px;line-height:1.5;
  opacity:0;transform:translateY(16px);
  transition:opacity 180ms ease,transform 180ms cubic-bezier(.23,1,.32,1)}
.cc.cc-in{opacity:1;transform:none;transition-duration:300ms}
.cc h2{font-size:15px;font-weight:600;margin:0 0 4px;letter-spacing:-.01em}
.cc p{margin:0;color:#7a4a3e}
.cc p a{color:#c0390f;text-decoration:underline;text-underline-offset:2px}
.cc-actions{display:flex;gap:8px;margin-top:14px;align-items:center}
.cc-btn{flex:1;min-height:42px;padding:0 12px;border-radius:12px;border:0;font:inherit;font-weight:600;
  cursor:pointer;transition:transform 160ms cubic-bezier(.23,1,.32,1),background-color .2s ease}
.cc-btn:active{transform:scale(.97)}
.cc-btn:focus-visible,.cc-link:focus-visible,.cc-switch:focus-visible{outline:2px solid #c0390f;outline-offset:2px}
.cc-primary{background:#c0390f;color:#fff}
.cc-secondary{background:#fbe1d4;color:#2a0a04}
@media(hover:hover) and (pointer:fine){.cc-primary:hover{background:#d4450f}.cc-secondary:hover{background:#f7d3c1}}
.cc-link{flex:0 0 auto;background:none;border:0;padding:0 6px 0 0;font:inherit;font-weight:600;color:#c0390f;
  cursor:pointer;text-decoration:underline;text-underline-offset:3px;min-height:42px}
.cc-rows{margin-top:14px;border-top:1px solid rgba(192,57,15,.12)}
.cc-row{display:flex;gap:14px;align-items:center;padding:12px 0;border-bottom:1px solid rgba(192,57,15,.12)}
.cc-row div{flex:1}
.cc-row strong{display:block;font-weight:600;font-size:13.5px}
.cc-row span{display:block;color:#7a4a3e;font-size:12.5px}
.cc-always{flex:0 0 auto;font-size:12px;font-weight:600;color:#7a4a3e}
.cc-switch{flex:0 0 auto;position:relative;width:44px;height:26px;border-radius:13px;border:0;padding:0;cursor:pointer;
  background:rgba(42,10,4,.18);transition:background-color 160ms ease}
.cc-switch::after{content:"";position:absolute;top:3px;left:3px;width:20px;height:20px;border-radius:50%;background:#fff;
  box-shadow:0 1px 3px rgba(42,10,4,.3);transition:transform 160ms cubic-bezier(.23,1,.32,1)}
.cc-switch[aria-checked="true"]{background:#c0390f}
.cc-switch[aria-checked="true"]::after{transform:translateX(18px)}
@media(max-width:560px){.cc{left:12px;right:12px;bottom:12px;width:auto;padding:16px}}
@media(prefers-reduced-motion:reduce){.cc{transform:none}.cc-switch::after,.cc-btn{transition:none}}
`;

type View = "short" | "manage";

export function CookieConsent() {
  const [mounted, setMounted] = useState(false);
  const [shown, setShown] = useState(false);
  const [view, setView] = useState<View>("short");
  const [analytics, setAnalytics] = useState(false);
  const [reopened, setReopened] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const timer = useRef<number | undefined>(undefined);

  const open = useCallback((v: View, fromSettings: boolean) => {
    window.clearTimeout(timer.current);
    setAnalytics(readConsent()?.analytics ?? false);
    setView(v);
    setReopened(fromSettings);
    setMounted(true);
    requestAnimationFrame(() => requestAnimationFrame(() => setShown(true)));
  }, []);

  const close = useCallback(() => {
    setShown(false);
    timer.current = window.setTimeout(() => setMounted(false), 200);
  }, []);

  useEffect(() => {
    if (!readConsent()) open("short", false);
    const reopen = () => open("manage", true);
    window.addEventListener("beka:cookie-settings", reopen);
    return () => {
      window.removeEventListener("beka:cookie-settings", reopen);
      window.clearTimeout(timer.current);
    };
  }, [open]);

  // Opened from "Cookie settings": move focus in, and let Escape close without changing anything.
  useEffect(() => {
    if (!mounted || !reopened) return;
    box.current?.querySelector<HTMLElement>("button")?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") close();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [mounted, reopened, view, close]);

  const choose = (allow: boolean) => {
    saveConsent(allow);
    close();
  };

  if (!mounted) return null;
  return (
    <>
      <style dangerouslySetInnerHTML={{ __html: CSS }} />
      <div
        ref={box}
        className={`cc${shown ? " cc-in" : ""}`}
        role={reopened ? "dialog" : "region"}
        aria-labelledby="cc-title"
        data-view={view}
      >
        <h2 id="cc-title">{view === "short" ? "Cookies on BEKA" : "Cookie settings"}</h2>
        {view === "short" ? (
          <>
            <p>
              We use essential storage to keep BEKA working. With your OK, we would also measure how the site is
              used so we can improve it. <a href={POLICY_URL}>Cookie policy</a>
            </p>
            <div className="cc-actions">
              <button type="button" className="cc-link" onClick={() => setView("manage")}>
                Manage
              </button>
              <button type="button" className="cc-btn cc-secondary" onClick={() => choose(false)}>
                Reject all
              </button>
              <button type="button" className="cc-btn cc-primary" onClick={() => choose(true)}>
                Accept all
              </button>
            </div>
          </>
        ) : (
          <>
            <p>
              Choose what BEKA may store on this device. You can change this any time from Cookie settings at the
              bottom of the page.
            </p>
            <div className="cc-rows">
              <div className="cc-row">
                <div>
                  <strong>Essential</strong>
                  <span>Sign-in, security and remembering this choice.</span>
                </div>
                <span className="cc-always">Always on</span>
              </div>
              <div className="cc-row">
                <div>
                  <strong id="cc-analytics">Analytics</strong>
                  <span>Counts page visits so we can improve BEKA. No advertising.</span>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={analytics}
                  aria-labelledby="cc-analytics"
                  className="cc-switch"
                  onClick={() => setAnalytics((a) => !a)}
                />
              </div>
            </div>
            <div className="cc-actions">
              <button type="button" className="cc-btn cc-secondary" onClick={() => choose(analytics)}>
                Save choices
              </button>
              <button type="button" className="cc-btn cc-primary" onClick={() => choose(true)}>
                Accept all
              </button>
            </div>
          </>
        )}
      </div>
    </>
  );
}
