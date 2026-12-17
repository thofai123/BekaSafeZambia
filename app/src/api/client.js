/** REST client for BEKA authentication, records, functions and integrations. */

import { apiConfig, getSessionId, getCsrfToken, rememberSession, clearSession } from "@/lib/app-params";

const BASE_URL = (apiConfig.apiBaseUrl || "/api").replace(/\/$/, "");

class ApiError extends Error {
  constructor(message, status, data) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.data = data;
  }
}

const UNSAFE = new Set(["POST", "PUT", "PATCH", "DELETE"]);
// Codes the server sends when the access token has expired or is no longer valid.
// "unauthenticated" too: the browser deletes the access cookie when it expires, so the
// server then sees no token at all while the refresh cookie is still there.
const REFRESHABLE = new Set(["token_expired", "invalid_token", "session_ended", "unauthenticated"]);
const ENDED_EVENT = "beka:session-ended";

function sessionEnded() {
  const had = !!getSessionId();
  clearSession();
  if (had && typeof window !== "undefined") window.dispatchEvent(new Event(ENDED_EVENT));
}

// One refresh at a time: every request that finds the access token expired waits for the same
// refresh, then retries once. Two refreshes with the same token would look like token theft.
let refreshing = null;
function refreshSession() {
  if (!refreshing) {
    refreshing = (async () => {
      const res = await fetch(`${BASE_URL}/auth/refresh`, {
        method: "POST",
        credentials: "include",
        headers: { Accept: "application/json", "Content-Type": "application/json", ...(getCsrfToken() ? { "X-CSRF-Token": getCsrfToken() } : {}) },
        body: "{}",
      }).catch(() => null);
      if (!res) return false; // offline: keep the session, try again later
      const data = await res.json().catch(() => null);
      if (res.ok) { rememberSession(data); return true; }
      // Another tab refreshed at the same moment: its new cookies are already in place.
      if (res.status === 409) { await new Promise((r) => setTimeout(r, 300)); return true; }
      if (res.status === 401) sessionEnded();
      return false;
    })().finally(() => { refreshing = null; });
  }
  return refreshing;
}

async function request(method, path, opts = {}, retried = false) {
  const { body, query, headers, isForm } = opts;
  let url = `${BASE_URL}${path}`;

  if (query && Object.keys(query).length) {
    const qs = new URLSearchParams();
    for (const [k, v] of Object.entries(query)) {
      if (v === undefined || v === null) continue;
      qs.append(k, typeof v === "object" ? JSON.stringify(v) : String(v));
    }
    const s = qs.toString();
    if (s) url += `?${s}`;
  }

  const csrf = getCsrfToken();
  const finalHeaders = {
    Accept: "application/json",
    ...(UNSAFE.has(method) && csrf ? { "X-CSRF-Token": csrf } : {}),
    ...(headers || {}),
  };

  let payload;
  if (isForm) {
    payload = body; // FormData — let the browser set the content-type/boundary
  } else if (body !== undefined) {
    finalHeaders["Content-Type"] = "application/json";
    payload = JSON.stringify(body);
  }

  // Sign-in cookies go with every API request; the page itself never sees them.
  const res = await fetch(url, { method, headers: finalHeaders, body: payload, credentials: "include" });

  const contentType = res.headers.get("content-type") || "";
  const data = contentType.includes("application/json")
    ? await res.json().catch(() => null)
    : await res.text().catch(() => null);

  if (res.status === 401 && !retried && !path.startsWith("/auth/refresh") && getSessionId() && REFRESHABLE.has(data?.code)) {
    if (await refreshSession()) return request(method, path, opts, true);
  }
  if (res.status === 401 && retried) sessionEnded();

  if (!res.ok) {
    throw new ApiError(
      (data && data.message) || res.statusText || "Request failed",
      res.status,
      data,
    );
  }
  return data;
}

/**
 * Build a CRUD interface for one entity/collection.
 * Maps to REST routes under /entities/<name>.
 */
function makeEntity(name) {
  const base = `/entities/${name}`;
  return {
    list: (sort, limit, skip) =>
      request("GET", base, { query: { sort, limit, skip } }),
    filter: (query = {}, sort, limit, skip) =>
      request("GET", `${base}/filter`, {
        query: { where: query, sort, limit, skip },
      }),
    get: (id) => request("GET", `${base}/${id}`),
    create: (data) => request("POST", base, { body: data }),
    update: (id, data) => request("PUT", `${base}/${id}`, { body: data }),
    delete: (id) => request("DELETE", `${base}/${id}`),

    /** Poll recent records until the returned unsubscribe function is called. */
    subscribe: (handler, intervalMs = 15000) => {
      let stopped = false;
      const tick = async () => {
        if (stopped) return;
        try {
          const items = await request("GET", base, {
            query: { sort: "-created_date", limit: 50 },
          });
          if (!stopped) handler(items);
        } catch {
          /* swallow polling errors; next tick retries */
        }
      };
      tick();
      const timer = setInterval(tick, intervalMs);
      return () => {
        stopped = true;
        clearInterval(timer);
      };
    },
  };
}

// Entities used across the app. Add to this list if you introduce new ones.
const ENTITY_NAMES = [
  "AccessCode",
  "AuditLog",
  "Case",
  "CaseUpdate",
  "Department",
  "EmergencyContact",
  "EvidenceVault",
  "IncidentLog",
  "Message",
  "Notification",
  "OtpVerification",
  "PanicAlert",
  "Resource",
  "ResponseUnit",
  "StaffMessage",
  "TwoFactorCode",
  "User",
  "WhatsAppSession",
];

const entities = {};
for (const n of ENTITY_NAMES) entities[n] = makeEntity(n);

const auth = {
  me: () => request("GET", "/auth/me"),
  updateMe: (data) => request("PATCH", "/auth/me", { body: data }),

  isAuthenticated: async () => {
    if (!getSessionId()) return false;
    try {
      await request("GET", "/auth/me");
      return true;
    } catch {
      return false;
    }
  },

  /** Called when the session ends elsewhere (signed out on another device, expired). */
  onSessionEnded: (handler) => {
    window.addEventListener(ENDED_EVENT, handler);
    return () => window.removeEventListener(ENDED_EVENT, handler);
  },

  register: async (data) => {
    const res = await request("POST", "/auth/register", { body: { accept_terms: true, ...data } });
    rememberSession(res);
    return res;
  },

  loginViaEmailPassword: async (email, password) => {
    const res = await request("POST", "/auth/login", {
      body: { email, password },
    });
    rememberSession(res); // no session yet when an administrator still needs the emailed code
    return res;
  },

  loginWith2fa: async (email, password, code) => {
    const res = await request("POST", "/auth/login-2fa", { body: { email, password, code } });
    rememberSession(res);
    return res;
  },

  /** Staff who sign in with their phone number (backend routes/staffAuth.js). */
  staff: {
    register: (data) => request("POST", "/auth/staff/register", { body: data }),
    verifyPhone: (phone, code) => request("POST", "/auth/staff/verify-phone", { body: { phone, code } }),
    resendCode: (phone) => request("POST", "/auth/staff/resend-code", { body: { phone } }),
    login: (phone, password) => request("POST", "/auth/staff/login", { body: { phone, password } }),
    loginCode: async (phone, password, code) => {
      const res = await request("POST", "/auth/staff/login-code", { body: { phone, password, code } });
      rememberSession(res);
      return res;
    },
    requestReset: (phone) => request("POST", "/auth/staff/reset-password/request", { body: { phone } }),
    resetPassword: (phone, code, newPassword) => request("POST", "/auth/staff/reset-password", { body: { phone, code, new_password: newPassword } }),
    linkPhone: (phone) => request("POST", "/auth/staff/link-phone/request", { body: { phone } }),
    confirmLinkPhone: (phone, code) => request("POST", "/auth/staff/link-phone/verify", { body: { phone, code } }),
  },

  /** Signed-in devices of this account, and signing one out. */
  sessions: () => request("GET", "/auth/sessions"),
  endSession: (id) => request("DELETE", `/auth/sessions/${encodeURIComponent(id)}`),
  logoutEverywhere: async () => {
    try { await request("POST", "/auth/logout-all"); } finally { clearSession(); }
  },

  loginWithProvider: (provider, redirectPath = "/") => {
    // Redirect-based OAuth. Your backend handles the provider handshake and
    // returns the user to `redirect` with a token.
    const redirect = encodeURIComponent(
      new URL(redirectPath, window.location.origin).toString(),
    );
    window.location.href = `${BASE_URL}/auth/oauth/${provider}?redirect=${redirect}`;
  },

  verifyOtp: async ({ email, otpCode }) => {
    const res = await request("POST", "/auth/verify-otp", { body: { email, otp: otpCode } });
    rememberSession(res);
    return res;
  },

  resendOtp: (email) =>
    request("POST", "/auth/resend-otp", { body: { email } }),

  resetPasswordRequest: (email) =>
    request("POST", "/auth/reset-password/request", { body: { email } }),

  verifyResetCode: ({ email, resetToken }) =>
    request("POST", "/auth/reset-password/verify", { body: { email, reset_token: resetToken } }),

  resetPassword: ({ email, resetToken, newPassword }) =>
    request("POST", "/auth/reset-password", {
      body: { email, reset_token: resetToken, new_password: newPassword },
    }),

  logout: async (redirectUrl) => {
    // End the session on the server first (this also clears the cookies), then locally.
    await request("POST", "/auth/logout").catch(() => {});
    clearSession();
    // Remove personal data cached on this device so the next person cannot see it.
    ["safeguard_emergency_contacts", "safeguard_destinations", "safeguard_resources_cache_v2"].forEach((k) => {
      try { localStorage.removeItem(k); } catch { /* ignore */ }
    });
    if (redirectUrl) window.location.href = redirectUrl;
  },
};

const functions = {
  /**
   * Invoke a backend function by name. Resolves to an
   * object whose `.data` holds the parsed JSON response body.
   */
  invoke: async (name, payload = {}) => {
    const data = await request("POST", `/functions/${name}`, { body: payload });
    return { data, status: 200 };
  },
};

const integrations = {
  Core: {
    UploadFile: async ({ file }) => {
      const fd = new FormData();
      fd.append("file", file);
      return request("POST", "/integrations/upload", { body: fd, isForm: true });
    },
    InvokeLLM: (params) =>
      request("POST", "/integrations/llm", { body: params }),
  },
};

export const apiClient = { entities, auth, functions, integrations, request };
export { ApiError };
export default apiClient;
