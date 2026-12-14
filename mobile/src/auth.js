import React, { createContext, useContext, useEffect, useState, useCallback } from "react";
import { api, loadToken, getToken, rememberProfile, offlineProfile, setToken, setUnauthorizedHandler } from "./api";
import { registerForPush, unregisterPush } from "./push";
import { stopTracking } from "./location";

const Ctx = createContext(null);
export const useAuth = () => useContext(Ctx);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);

  const signOutLocal = useCallback(async () => {
    await stopTracking().catch(() => {});
    await setToken(null);
    setUser(null);
  }, []);

  const refresh = useCallback(async () => {
    const expected = getToken();
    let me;
    try {
      me = await api("GET", "/auth/me");
      await rememberProfile(expected, me).catch(() => {});
    } catch (e) {
      if (!e.network) return null;
      me = await offlineProfile(expected).catch(() => null);
    }
    if (!expected || getToken() !== expected || !me) return null;
    setUser(me);
    return me;
  }, [signOutLocal]);

  useEffect(() => {
    setUnauthorizedHandler(signOutLocal);
    (async () => { if (await loadToken()) { const me = await refresh(); if (me) { /* push is off until Firebase is configured */ } } setLoading(false); })();
  }, [refresh, signOutLocal]);

  const startSession = async (res) => { await setToken(res.access_token); const me = await refresh(); return me; };

  const value = {
    user, loading, refresh,
    // Returns { mfa: true } when an administrator must enter the code emailed to them.
    login: async (email, password) => {
      const res = await api("POST", "/auth/login", { email, password });
      if (res.mfa_required) return { mfa: true };
      return startSession(res);
    },
    login2fa: async (email, password, code) => startSession(await api("POST", "/auth/login-2fa", { email, password, code })),
    register: async (email, password, full_name) => {
      const result = await api("POST", "/auth/register", { email, password, full_name, accept_terms: true });
      return { ...(await startSession(result)), otp_sent: result.otp_sent, email_error: result.email_error };
    },
    acceptTerms: async () => { await api("POST", "/auth/consent", { accept_terms: true }); return refresh(); },
    verifyEmail: async (email, otp) => startSession(await api("POST", "/auth/verify-otp", { email, otp })),
    logout: async () => { await unregisterPush().catch(() => {}); await api("POST", "/auth/logout-all").catch(() => {}); await signOutLocal(); },
    deleteAccount: async (password) => { await api("DELETE", "/auth/me", { password }); await signOutLocal(); },
  };
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
