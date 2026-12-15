import Constants from "expo-constants";
import * as SecureStore from "expo-secure-store";

import { createSessionStore } from "./session";

const BASE = (Constants.expoConfig?.extra?.apiUrl || "").replace(/\/$/, "");
const PROFILE_KEY = "beka_offline_profile";
let sessionOwner = null;
export const getSessionOwner = () => sessionOwner;

// Sign-in tokens live only in secure storage (see session.js). "beka_token" was the old
// single long-lived token; it is removed on start and no longer accepted by the server.
export const session = createSessionStore({ storage: SecureStore, fetchImpl: (...a) => fetch(...a), baseUrl: BASE, legacyKeys: ["beka_token"] });

/** The current session id: stable across token refreshes, so use it for "same session?" checks. */
export const getSessionId = () => session.sessionId();

// Only a profile previously confirmed by /auth/me for this exact session can unlock offline reporting.
export async function rememberProfile(expected, me) {
  if (!expected || getSessionId() !== expected || !me?.id) return;
  sessionOwner = me.id;
  const profile = { id: me.id, role: me.role, consent_at: me.consent_at, email: me.email };
  await SecureStore.setItemAsync(PROFILE_KEY, JSON.stringify({ session: expected, profile }));
}

export async function offlineProfile(expected) {
  const cached = JSON.parse((await SecureStore.getItemAsync(PROFILE_KEY)) || "null");
  if (!expected || getSessionId() !== expected || cached?.session !== expected || !cached.profile?.id) return null;
  sessionOwner = cached.profile.id;
  return cached.profile;
}

let onUnauthorized = () => {};
export const setUnauthorizedHandler = (fn) => { onUnauthorized = fn; };
session.onEnded(() => onUnauthorized());

export const loadSession = () => session.load();

/** Store the session from a sign-in response. */
export async function startSession(res) {
  sessionOwner = null;
  await session.save(res);
}

export async function endSessionLocally() {
  sessionOwner = null;
  await session.clear();
  await SecureStore.deleteItemAsync(PROFILE_KEY).catch(() => {});
}

export class ApiError extends Error {
  constructor(message, status, code) { super(message); this.status = status; this.code = code; }
}

export async function api(method, path, body, { form, timeout = 15000 } = {}) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeout);
  try {
    const headers = {};
    if (body && !form) headers["Content-Type"] = "application/json";
    const res = await session.authFetch(path, { method, headers, body: form ? body : body ? JSON.stringify(body) : undefined, signal: ctrl.signal });
    const text = await res.text();
    let data = null;
    try { data = text ? JSON.parse(text) : null; } catch { /* non-JSON */ }
    if (!res.ok) throw new ApiError(data?.message || data?.error || `Request failed (${res.status})`, res.status, data?.code);
    return data;
  } catch (e) {
    if (e instanceof ApiError) throw e;
    const err = new ApiError("No connection", 0); err.network = true; throw err;
  } finally { clearTimeout(timer); }
}

// Evidence files are private: ask the server for a short-lived signed link first.
export async function signedFileUrl(fileUrl) {
  const r = await api("POST", "/integrations/file-link", { file_url: fileUrl });
  return `${BASE}${r.url}`; // works for https://host/api and for a bare tunnel URL
}

export const entity = (name) => ({
  list: (sort = "-created_date", limit = 100) => api("GET", `/entities/${name}?sort=${encodeURIComponent(sort)}&limit=${limit}`),
  filter: (where, sort = "-created_date", limit = 100) => api("GET", `/entities/${name}/filter?where=${encodeURIComponent(JSON.stringify(where))}&sort=${encodeURIComponent(sort)}&limit=${limit}`),
  create: (d) => api("POST", `/entities/${name}`, d),
  update: (id, d) => api("PUT", `/entities/${name}/${id}`, d),
  remove: (id) => api("DELETE", `/entities/${name}/${id}`),
});
