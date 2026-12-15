import React from 'react'
import ReactDOM from 'react-dom/client'
import App from '@/App.jsx'
import Splash from '@/components/Splash'
import FreshLoginCover from '@/components/FreshLoginCover'
import '@/index.css'

// In previews/dev, clear stale service-worker caches so code changes appear immediately.
if ('serviceWorker' in navigator) {
  const isPreview = window.location.hostname.includes('preview--');

  if (import.meta.env.DEV || isPreview) {
    Promise.all([
      navigator.serviceWorker.getRegistrations().then((registrations) => Promise.all(registrations.map((registration) => registration.unregister()))),
      'caches' in window ? caches.keys().then((keys) => Promise.all(keys.map((key) => caches.delete(key)))) : Promise.resolve(),
    ]).then(() => {
      if (isPreview && sessionStorage.getItem('beka_cache_refreshed') !== 'true') {
        sessionStorage.setItem('beka_cache_refreshed', 'true');
        window.location.reload();
      }
    });
  } else {
    window.addEventListener('load', () => {
      navigator.serviceWorker
        .register('/sw.js')
        .then(() => console.log('[BEKA] Service worker registered — offline mode active'))
        .catch((err) => console.warn('[BEKA] SW registration failed:', err));
    });
  }
}

// The browser only permits installation after a direct action on this origin.
let pending;
window.addEventListener("beforeinstallprompt", e => {
  if (location.pathname.startsWith("/console")) return;
  e.preventDefault();
  pending = e;
  window.dispatchEvent(new Event("install-ready"));
});

// Android gets the BEKA app (the APK), never the web-app install. iPhones get the web app.
// Android is also recognised when the browser hides it ("Desktop site" mode, Samsung Internet,
// many tablets): Chrome still reports the platform, and the other cases are touch "Linux" devices.
const APK_URL = "https://safe4all.online/downloads/beka.apk";
const isAndroid = () => {
  const ua = navigator.userAgent;
  return /Android/i.test(ua) || /** @type {any} */ (navigator).userAgentData?.platform === "Android" ||
    (/Linux/i.test(ua) && !/CrOS/i.test(ua) && navigator.maxTouchPoints > 1);
};

function InstallNotice() {
  const [offer, setOffer] = React.useState(() => pending);
  const [hidden, setHidden] = React.useState(() => {
    try { return sessionStorage.getItem("install-dismissed") === "1"; } catch { return false; }
  });
  React.useEffect(() => {
    const ready = () => setOffer(pending);
    const installed = () => setHidden(true);
    window.addEventListener("install-ready", ready);
    window.addEventListener("appinstalled", installed);
    ready();
    return () => {
      window.removeEventListener("install-ready", ready);
      window.removeEventListener("appinstalled", installed);
    };
  }, []);
  const ios = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  const android = isAndroid();
  if (hidden || location.pathname.startsWith("/console") || location.pathname.startsWith("/beka/live")) return null;
  // Android: offer the app download, even to someone using an older home-screen web app.
  if (!android && ((!offer && !ios) || navigator.standalone || matchMedia("(display-mode: standalone)").matches)) return null;
  function dismiss() {
    setHidden(true);
    try { sessionStorage.setItem("install-dismissed", "1"); } catch { /* This visit only. */ }
  }
  return <aside className="fixed z-40 bottom-28 left-1/2 -translate-x-1/2 w-[92%] max-w-sm p-3 rounded-2xl bg-card shadow-xl border flex justify-between gap-3 items-center text-sm">
    {android ? <a className="text-primary font-semibold p-2" href={APK_URL} download="beka.apk" onClick={dismiss}>Get the BEKA app</a>
      : offer ? <button className="text-primary font-semibold p-2" onClick={async () => {
      try { await offer.prompt(); } finally { pending = null; dismiss(); }
    }}>Install BEKA</button> : <span>To install BEKA, tap Share, then Add to Home Screen.</span>}
    <button className="shrink-0 p-2" onClick={dismiss}>Not now</button>
  </aside>;
}

// The splash and the after-login cover sit outside the router, above everything.
ReactDOM.createRoot(document.getElementById('root')).render(<><App /><InstallNotice /><FreshLoginCover /><Splash /></>);
