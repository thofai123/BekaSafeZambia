import React, { createContext, useContext, useEffect, useState, useCallback } from "react";
import { Platform } from "react-native";
import { api, loadSession, getSessionId, rememberProfile, offlineProfile, startSession as storeSession, endSessionLocally, session, setUnauthorizedHandler } from "./api";
import { registerForPush, unregisterPush } from "./push";
import { stopTracking } from "./location";

const Ctx = createContext(null);
export const useAuth = () => useContext(Ctx);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);

  const signOutLocal = useCallback(async () => {
    await stopTracking().catch(() => {});
    await endSessionLocally();
    setUser(null);
  }, []);

  const refresh = useCallback(async () => {
    const expected = getSessionId();
    let me;
    try {
      me = await api("GET", "/auth/me");
      await rememberProfile(expected, me).catch(() => {});
    } catch (e) {
      if (!e.network) return null;
      me = await offlineProfile(expected).catch(() => null);
    }
    if (!expected || getSessionId() !== expected || !me) return null;
    setUser(me);
    return me;
  }, [signOutLocal]);

  useEffect(() => {
    setUnauthorizedHandler(signOutLocal);
    (async () => { if (await loadSession()) { const me = await refresh(); if (me) { /* push is off until Firebase is configured */ } } setLoading(false); })();
  }, [refresh, signOutLocal]);

  const startSession = async (res) => { await storeSession(res); const me = await refresh(); return me; };
  const device_label = `BEKA app on ${Platform.OS === "ios" ? "iPhone" : "Android"}`;

  const value = {
    user, loading, refresh,
    // Returns { mfa: true } when an administrator must enter the code emailed to them.
    login: async (email, password) => {
      const res = await api("POST", "/auth/login", { email, password, device_label });
      if (res.mfa_required) return { mfa: true };
      return startSession(res);
    },
    login2fa: async (email, password, code) => startSession(await api("POST", "/auth/login-2fa", { email, password, code, device_label })),
    register: async (email, password, full_name) => {
      const result = await api("POST", "/auth/register", { email, password, full_name, accept_terms: true, device_label });
      return { ...(await startSession(result)), otp_sent: result.otp_sent, email_error: result.email_error };
    },
    acceptTerms: async () => { await api("POST", "/auth/consent", { accept_terms: true }); return refresh(); },
    // Already signed in after sign-up: the server keeps the current session and returns the profile.
    verifyEmail: async (email, otp) => {
      const res = await api("POST", "/auth/verify-otp", { email, otp, device_label });
      return res.refresh_token ? startSession(res) : refresh();
    },
    // Signs out this phone. The refresh token is sent so it works even after the access token expired.
    logout: async () => {
      await unregisterPush().catch(() => {});
      await api("POST", "/auth/logout", { refresh_token: session.refreshToken() }).catch(() => {});
      await signOutLocal();
    },
    logoutEverywhere: async () => { await api("POST", "/auth/logout-all").catch(() => {}); await signOutLocal(); },
    sessions: () => api("GET", "/auth/sessions"),
    endSession: (id) => api("DELETE", `/auth/sessions/${encodeURIComponent(id)}`),
    deleteAccount: async (password) => { await api("DELETE", "/auth/me", { password }); await signOutLocal(); },
  };
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
