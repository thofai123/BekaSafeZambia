// Cookie consent: one place that stores the visitor's choice and tells the rest of the site.
// Any analytics script must be loaded through onAnalyticsConsent(), never directly.

export type Consent = { necessary: true; analytics: boolean; ts: string; v: number };

const KEY = "beka_cookie_consent_v1";
const VERSION = 1;
const ANALYTICS_COOKIE = /^(_ga|_gid|_gat|_pk_|_hj|_clck|_clsk|plausible)/;

export function readConsent(): Consent | null {
  try {
    const c = JSON.parse(localStorage.getItem(KEY) || "null");
    if (!c || typeof c.analytics !== "boolean") return null;
    return { necessary: true, analytics: c.analytics, ts: String(c.ts || ""), v: Number(c.v || VERSION) };
  } catch {
    return null;
  }
}

export function hasAnalyticsConsent() {
  return readConsent()?.analytics === true;
}

function clearAnalyticsCookies() {
  const host = location.hostname;
  const root = host.split(".").slice(-2).join(".");
  document.cookie
    .split(";")
    .map((c) => c.split("=")[0].trim())
    .filter((name) => ANALYTICS_COOKIE.test(name))
    .forEach((name) => {
      for (const domain of ["", `; domain=${host}`, `; domain=.${root}`]) {
        document.cookie = `${name}=; Max-Age=0; path=/${domain}`;
      }
    });
}

export function saveConsent(analytics: boolean): Consent {
  const before = readConsent();
  const c: Consent = { necessary: true, analytics, ts: new Date().toISOString(), v: VERSION };
  try {
    localStorage.setItem(KEY, JSON.stringify(c));
  } catch {
    // Private mode or storage blocked: the choice still applies to this visit.
  }
  if (!analytics && before?.analytics) clearAnalyticsCookies();
  window.dispatchEvent(new CustomEvent("beka:consent", { detail: c }));
  if (analytics) window.dispatchEvent(new Event("beka:analytics-allowed"));
  return c;
}

/** Runs load() now if analytics is allowed, or later if the visitor allows it. */
export function onAnalyticsConsent(load: () => void) {
  if (hasAnalyticsConsent()) {
    load();
    return () => {};
  }
  const fn = () => load();
  window.addEventListener("beka:analytics-allowed", fn, { once: true });
  return () => window.removeEventListener("beka:analytics-allowed", fn);
}
