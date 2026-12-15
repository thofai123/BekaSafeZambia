// State machine for an emailed 6-digit code: registration, password reset and admin sign-in.
//
//   idle -> typing -> complete -> verifying -> success
//                                          -> error (wrong code: shake, clear, refocus)
//                                          -> network-error (keep the code, offer Retry)
//                                          -> expired (countdown hit 0, or the server says so)
//                                          -> rate-limited (HTTP 429)
//   any  -> resending -> idle ("New code sent", 30 s cooldown on Resend)
//
// Display only: the server decides whether a code is valid or expired. The code is never stored
// or logged, and the API calls are the screens' own, unchanged.
import { useCallback, useEffect, useRef, useState } from "react";
import { haptic } from "@/lib/haptics";
import { ms } from "@/lib/motion";

export const OTP_LENGTH = 6;
const RESEND_COOLDOWN_S = 30;
const SPAM_HINT_AFTER_S = 20;

// Server messages may join two sentences with a dash; show them as two sentences.
const clean = (m) => String(m || "").replace(/\s*\u2014\s*(\S?)/g, (_, c) => `. ${c.toUpperCase()}`).trim();

/** Maps a failed request to a state. `action` is "verify" or "resend". */
export function classifyOtpError(err, action) {
  if (!err || typeof err.status !== "number") {
    return { state: "network-error", message: "No connection. Check your signal and try again." };
  }
  const message = clean(err.message);
  if (err.status === 429) return { state: "rate-limited", message: message || "Too many attempts. Please wait a few minutes.", blockResend: action === "resend" };
  if (/expired|no code found/i.test(message)) return { state: "expired", message: "This code expired. Send a new one." };
  if (action === "resend") return { state: "network-error", message: message || "We couldn't send a new code. Try again." };
  // Problems with other fields (for example a weak new password) are not a wrong code.
  if (["weak_password", "invalid_request"].includes(err.data?.code)) return { state: "form-error", message };
  return { state: "error", message: "Incorrect code, try again." };
}

/**
 * @param {{ ttlSeconds: number, verify: (code: string) => Promise<any>, resend: () => Promise<any>,
 *   onSuccess?: () => void, initialNotice?: string }} options
 */
export function useOtpFlow({ ttlSeconds, verify, resend, onSuccess, initialNotice }) {
  const [code, setCodeState] = useState("");
  const [state, setState] = useState(initialNotice ? "network-error" : "idle");
  const [message, setMessage] = useState(initialNotice || "");
  const [announce, setAnnounce] = useState("");
  const [expiresAt, setExpiresAt] = useState(() => Date.now() + ttlSeconds * 1000);
  const [shownAt, setShownAt] = useState(() => Date.now());
  const [now, setNow] = useState(() => Date.now());
  const [cooldownUntil, setCooldownUntil] = useState(0);
  const [resendBlocked, setResendBlocked] = useState(false);
  const [sentNotice, setSentNotice] = useState(false);
  const [errorKey, setErrorKey] = useState(0);
  const [successKey, setSuccessKey] = useState(0);
  const [focusKey, setFocusKey] = useState(0);
  const lastAction = useRef(initialNotice ? "resend" : "verify");
  const busy = useRef(false);
  const live = useRef(true);
  useEffect(() => () => { live.current = false; }, []);
  const stateRef = useRef(state);
  stateRef.current = state;

  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);

  const remaining = Math.max(0, Math.ceil((expiresAt - now) / 1000));
  const cooldown = Math.max(0, Math.ceil((cooldownUntil - now) / 1000));
  const showSpamHint = now - shownAt >= SPAM_HINT_AFTER_S * 1000;

  useEffect(() => {
    if (remaining === 0 && !["success", "verifying", "expired", "resending"].includes(state)) {
      setState("expired");
      setMessage("This code expired. Send a new one.");
      setAnnounce("This code expired. Send a new one.");
    }
  }, [remaining, state]);

  const setCode = useCallback((value) => {
    const next = String(value).replace(/\D/g, "").slice(0, OTP_LENGTH);
    setCodeState((prev) => {
      if (next.length === OTP_LENGTH && prev.length < OTP_LENGTH) haptic.light(); // the code is complete
      return next;
    });
    setSentNotice(false);
    setState((s) => {
      if (["verifying", "success", "expired", "resending"].includes(s)) return s;
      if (s === "rate-limited" && !next) return s;
      if (next.length === OTP_LENGTH) return "complete";
      return next ? "typing" : "idle";
    });
    if (state === "error" || state === "form-error") setMessage("");
  }, [state]);

  const fail = useCallback((err, action) => {
    const r = classifyOtpError(err, action);
    setState(r.state);
    setMessage(r.message);
    setAnnounce(r.message);
    if (r.blockResend) setResendBlocked(true);
    if (r.state === "error") {
      haptic.warning();
      setErrorKey((k) => k + 1);
      // After the shake: clear the code and go back to the first tile.
      // Only if nothing else has happened since (for example a new attempt already started).
      setTimeout(() => {
        if (live.current && stateRef.current === "error") { setCodeState(""); setFocusKey((k) => k + 1); }
      }, ms(380));
    } else if (r.state === "form-error") {
      haptic.warning();
    }
  }, []);

  const submit = useCallback(async () => {
    if (busy.current || code.length !== OTP_LENGTH || ["expired", "success"].includes(state)) return;
    busy.current = true;
    lastAction.current = "verify";
    setState("verifying");
    setMessage("");
    try {
      await verify(code);
      if (!live.current) return;
      setState("success");
      setAnnounce("Code verified");
      setSuccessKey((k) => k + 1);
      haptic.success();
      // Hold briefly so the success can be seen. Nothing more is sent, and the button stays disabled.
      setTimeout(() => onSuccess?.(), ms(400));
    } catch (err) {
      if (live.current) fail(err, "verify");
    } finally {
      busy.current = false;
    }
  }, [code, state, verify, onSuccess, fail]);

  const doResend = useCallback(async () => {
    if (busy.current || resendBlocked || cooldown > 0) return;
    busy.current = true;
    lastAction.current = "resend";
    setState("resending");
    setMessage("");
    setSentNotice(false);
    setCodeState("");
    try {
      await resend();
      if (!live.current) return;
      const t = Date.now();
      setExpiresAt(t + ttlSeconds * 1000);
      setShownAt(t);
      setNow(t);
      setCooldownUntil(t + RESEND_COOLDOWN_S * 1000);
      setState("idle");
      setSentNotice(true);
      setAnnounce("New code sent");
      setFocusKey((k) => k + 1);
    } catch (err) {
      if (live.current) fail(err, "resend");
    } finally {
      busy.current = false;
    }
  }, [resend, resendBlocked, cooldown, ttlSeconds, fail]);

  const retry = useCallback(() => (lastAction.current === "resend" ? doResend() : submit()), [doResend, submit]);

  const inputDisabled = ["verifying", "success", "expired", "resending"].includes(state);
  const canSubmit = code.length === OTP_LENGTH && !inputDisabled && state !== "rate-limited";
  return {
    code, setCode, state, message, announce, remaining, cooldown, showSpamHint, sentNotice,
    resendBlocked, errorKey, successKey, focusKey, inputDisabled, canSubmit,
    submit, resend: doResend, retry,
  };
}

export const formatClock = (s) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
