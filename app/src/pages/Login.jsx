import React, { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { motion, AnimatePresence, useReducedMotion } from "framer-motion";
import { apiClient } from "@/api/client";
import { Eye, EyeOff, ShieldCheck, Mail, ChevronRight, ArrowLeft, AlertCircle } from "lucide-react";
import PillButton from "@/components/PillButton";
import OtpTiles from "@/components/OtpTiles";
import { CodeSentTo, OtpCountdown } from "@/components/OtpParts";
import { AUTH, AUTH_BG, AUTH_HEADER } from "@/lib/authTheme";
import { spring, settle, fade, reducedFade, sec, ms, stagger, EASE_OUT } from "@/lib/motion";
import { haptic } from "@/lib/haptics";
import { boot, onBootChange, signalAppReady, loginIntroWanted, loginIntroStarted, markFreshLogin, useBoot } from "@/lib/boot";

const VIEWS = { LANDING: 0, EMAIL: 1, PASSWORD: 2 };

const slideVariants = {
  enter: (dir) => ({ x: dir > 0 ? 60 : -60, opacity: 0 }),
  center: { x: 0, opacity: 1 },
  exit: (dir) => ({ x: dir > 0 ? -60 : 60, opacity: 0 }),
};

const ACCENT = AUTH.accent;
const MFA_TTL_S = 10 * 60; // admin sign-in codes last 10 minutes (display only)
const reducedAtLoad = typeof window !== "undefined" && !!window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

export default function Login() {
  const [view, setView] = useState(VIEWS.LANDING);
  const [direction, setDirection] = useState(1);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [mfa, setMfa] = useState(false);
  const [code, setCode] = useState("");
  const [fails, setFails] = useState(0);         // shakes the Sign In button after a failure
  const [leaving, setLeaving] = useState(false); // fades the cover in before the reload into the app
  // Admin sign-in code: tiles, a display-only countdown, and the shake on a wrong code.
  const [mfaSentAt, setMfaSentAt] = useState(0);
  const [mfaError, setMfaError] = useState(false);
  const [mfaErrKey, setMfaErrKey] = useState(0);
  const [mfaFocus, setMfaFocus] = useState(0);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!mfa) return undefined;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [mfa]);
  const mfaRemaining = Math.max(0, Math.ceil((mfaSentAt + MFA_TTL_S * 1000 - now) / 1000));
  const mfaState = loading ? "verifying" : mfaError ? "error" : mfa && mfaRemaining === 0 ? "expired" : code.length === 6 ? "complete" : code ? "typing" : "idle";
  const changeCode = (v) => {
    const next = String(v).replace(/\D/g, "").slice(0, 6);
    if (next.length === 6 && code.length < 6) haptic.light();
    setCode(next); setError(""); setMfaError(false);
  };

  // Splash to login: on the first login page after the splash, the header starts at full height
  // and shrinks into place, then the landing items rise in. Once per session.
  const reduce = useReducedMotion();
  const [intro] = useState(() => loginIntroWanted() && !reducedAtLoad);
  const [headerFull, setHeaderFull] = useState(intro);
  const [headerSettled, setHeaderSettled] = useState(!intro);
  const [formIn, setFormIn] = useState(!intro);
  // The splash glides its logo onto this one; it shows the moment that logo lands.
  const bootState = useBoot();
  const markShown = !intro || bootState.brandLanded;
  useEffect(() => {
    signalAppReady();
    if (!intro) return undefined;
    let started = false;
    const start = () => {
      if (started || !boot.splashGone) return;
      started = true;
      loginIntroStarted();
      setHeaderFull(false);
      setTimeout(() => setFormIn(true), ms(380));
    };
    const unsub = onBootChange(start);
    start();
    return unsub;
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const rise = (i) => (intro ? {
    initial: { opacity: 0, y: 12 },
    animate: formIn ? { opacity: 1, y: 0 } : { opacity: 0, y: 12 },
    transition: { duration: sec(0.38), delay: i * stagger, ease: EASE_OUT },
  } : {});
  // Views move forward from the right and Back from the left, on the shared spring.
  const viewTransition = reduce ? reducedFade : spring;

  const goTo = (next) => {
    setDirection(next > view ? 1 : -1);
    setError("");
    setView(next);
  };

  const handleEmailContinue = (e) => {
    e.preventDefault();
    if (!email || !email.includes("@")) { setError("Please enter a valid email address"); return; }
    goTo(VIEWS.PASSWORD);
  };

  const handleSignIn = async (e) => {
    e.preventDefault();
    setError("");
    setLoading(true);
    try {
      const res = mfa
        ? await apiClient.auth.loginWith2fa(email, password, code.trim())
        : await apiClient.auth.loginViaEmailPassword(email, password);
      if (res?.mfa_required) { setMfa(true); setMfaSentAt(Date.now()); setNow(Date.now()); setLoading(false); return; }
      // Signed in. The button stays a pill while the page leaves: fade a cover in, then reload
      // into the app, where the same cover lifts away (see FreshLoginCover).
      markFreshLogin();
      setLeaving(true);
      setTimeout(() => { window.location.href = "/beka/"; }, ms(reduce ? 120 : 230));
    } catch (err) {
      setError(err.message || "Invalid email or password");
      setLoading(false);
      setFails((n) => n + 1);
      if (mfa) {
        // Wrong code: the tiles tint and shake, then clear and go back to the first tile.
        setMfaError(true);
        setMfaErrKey((k) => k + 1);
        setTimeout(() => { setCode(""); setMfaFocus((k) => k + 1); }, ms(380));
      }
    }
  };

  const inputStyle = {
    width: "100%",
    height: "48px",
    borderRadius: "12px",
    background: "rgba(255,255,255,0.07)",
    border: "1px solid rgba(255,255,255,0.12)",
    color: "#fff",
    fontSize: "15px",
    padding: "0 16px",
    outline: "none",
    transition: "border-color 0.2s",
  };

  const headerInside = (
    <>
        <div
          className="absolute inset-0 flex flex-col items-center justify-center"
          style={{ background: AUTH_HEADER, paddingBottom: 24 }}
        >
          <span data-brand-mark style={{ display: "flex", opacity: markShown ? 1 : 0 }}><ShieldCheck size={32} color="#fff" strokeWidth={1.8} /></span>
          <h1 style={{ color: "#fff", fontWeight: 700, fontSize: "19px", marginTop: "10px", letterSpacing: "-0.3px" }}>
            Welcome to BEKA
          </h1>
          <p style={{ color: "rgba(255,255,255,0.75)", fontSize: "12px", marginTop: "3px" }}>
            Your safety, your power
          </p>
        </div>

        {/* Layered wave blending into the dark form below */}
        <svg
          className="absolute bottom-0 left-0 w-full"
          viewBox="0 0 375 80"
          preserveAspectRatio="none"
          style={{ height: 80, display: "block" }}
          aria-hidden="true"
        >
          <path
            d="M0 40 C 70 80, 150 80, 210 50 C 270 20, 330 20, 375 45 L 375 80 L 0 80 Z"
            fill={AUTH.bg}
            opacity="0.5"
          />
          <path
            d="M0 55 C 80 90, 160 70, 230 55 C 300 40, 340 50, 375 60 L 375 80 L 0 80 Z"
            fill={AUTH.bg}
          />
        </svg>
    </>
  );

  return (
    <div
      style={{
        position: "fixed",
        inset: 0,
        display: "flex",
        flexDirection: "column",
        overflow: "hidden",
        background: AUTH_BG,
      }}
    >
      {/* Top wave section */}
      {headerSettled ? (
        <div className="relative flex-shrink-0" style={{ height: "22vh", minHeight: 160 }}>{headerInside}</div>
      ) : (
        <motion.div
          className="relative flex-shrink-0"
          initial={{ height: window.innerHeight }}
          animate={{ height: headerFull ? window.innerHeight : Math.max(160, window.innerHeight * 0.22) }}
          transition={settle}
          onAnimationComplete={() => { if (!headerFull) setHeaderSettled(true); }}
        >
          {headerInside}
        </motion.div>
      )}

      {/* Bottom form section */}
      <div className="flex-1 overflow-y-auto" style={{ background: AUTH.bg, WebkitOverflowScrolling: "touch" }}>
        <div
          className="mx-auto w-full"
          style={{ maxWidth: 400, padding: "16px 28px calc(env(safe-area-inset-bottom) + 32px)", overflow: "hidden" }}
        >
          <AnimatePresence initial={false} custom={direction} mode="popLayout">

            {/* LANDING */}
            {view === VIEWS.LANDING && (
              <motion.div key="landing" custom={direction} variants={slideVariants}
                initial="enter" animate="center" exit="exit"
                transition={viewTransition}
              >
                <motion.div {...rise(0)} style={{ display: "flex", flexDirection: "column", gap: "14px" }}>
                  <PillButton onClick={() => goTo(VIEWS.EMAIL)} align="start" label="Continue with Email">
                    <Mail className="w-5 h-5" />
                    <span>Continue with Email</span>
                    <ChevronRight className="w-5 h-5 ml-auto opacity-70" />
                  </PillButton>
                </motion.div>

                <motion.p {...rise(1)} style={{ textAlign: "center", fontSize: "12px", marginTop: "20px", color: "rgba(255,255,255,0.3)" }}>
                  Safe, encrypted &amp; confidential
                </motion.p>

                <motion.p {...rise(2)} style={{ textAlign: "center", fontSize: "13px", marginTop: "12px", color: "rgba(255,255,255,0.5)" }}>
                  Don't have an account?{" "}
                  <Link to="/beka/register" style={{ color: ACCENT, fontWeight: 600 }}>Register</Link>
                </motion.p>
              </motion.div>
            )}

            {/* EMAIL */}
            {view === VIEWS.EMAIL && (
              <motion.div key="email" custom={direction} variants={slideVariants}
                initial="enter" animate="center" exit="exit"
                transition={viewTransition}
              >
                <button onClick={() => goTo(VIEWS.LANDING)}
                  className="flex items-center gap-1.5 mb-6 text-sm font-medium"
                  style={{ color: "rgba(255,255,255,0.45)", background: "none", border: "none", cursor: "pointer" }}
                >
                  <ArrowLeft className="w-4 h-4" /> Back
                </button>
                <h2 className="text-white font-bold text-xl mb-1">What's your email?</h2>
                <p className="text-sm mb-6" style={{ color: "rgba(255,255,255,0.4)" }}>We'll use this to sign you in.</p>
                <form onSubmit={handleEmailContinue} className="space-y-3">
                  <input
                    type="email" autoFocus autoComplete="email"
                    placeholder="you@example.com"
                    value={email}
                    onChange={(e) => { setEmail(e.target.value); setError(""); }}
                    style={inputStyle}
                    onFocus={(e) => e.currentTarget.style.borderColor = ACCENT}
                    onBlur={(e) => e.currentTarget.style.borderColor = "rgba(255,255,255,0.12)"}
                  />
                  {error && <p role="alert" className="text-red-400 text-xs pl-1 flex items-center gap-1.5"><AlertCircle className="w-3.5 h-3.5 flex-shrink-0" aria-hidden="true" />{error}</p>}
                  <PillButton type="submit" label="Continue">Continue</PillButton>
                </form>
              </motion.div>
            )}

            {/* PASSWORD */}
            {view === VIEWS.PASSWORD && (
              <motion.div key="password" custom={direction} variants={slideVariants}
                initial="enter" animate="center" exit="exit"
                transition={viewTransition}
              >
                <button onClick={() => goTo(VIEWS.EMAIL)}
                  className="flex items-center gap-1.5 mb-6 text-sm font-medium"
                  style={{ color: "rgba(255,255,255,0.45)", background: "none", border: "none", cursor: "pointer" }}
                >
                  <ArrowLeft className="w-4 h-4" /> Back
                </button>
                <h2 className="text-white font-bold text-xl mb-1">Enter your password</h2>
                <p className="text-sm mb-1 truncate" style={{ color: "rgba(255,255,255,0.4)" }}>{email}</p>
                <div className="flex justify-end mb-5">
                  <Link to="/beka/forgot-password" className="text-xs font-semibold" style={{ color: ACCENT }}>
                    Forgot password?
                  </Link>
                </div>
                <form onSubmit={handleSignIn} className="space-y-3">
                  <div className="relative">
                    <input
                      type={showPassword ? "text" : "password"} autoFocus
                      autoComplete="current-password" placeholder="••••••••"
                      value={password}
                      onChange={(e) => { setPassword(e.target.value); setError(""); }}
                      style={{ ...inputStyle, paddingRight: 44 }}
                      onFocus={(e) => e.currentTarget.style.borderColor = ACCENT}
                      onBlur={(e) => e.currentTarget.style.borderColor = "rgba(255,255,255,0.12)"}
                    />
                    <button type="button" onClick={() => setShowPassword(!showPassword)}
                      aria-label={showPassword ? "Hide password" : "Show password"}
                      className="absolute right-3 top-1/2 -translate-y-1/2 transition-colors"
                      style={{ color: "rgba(255,255,255,0.35)", background: "none", border: "none", cursor: "pointer" }}
                    >
                      {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                  {mfa && (
                    <div style={{ textAlign: "center", paddingTop: "0.5rem" }}>
                      <div style={{ marginBottom: "0.875rem" }}><CodeSentTo email={email} /></div>
                      <OtpTiles value={code} onChange={changeCode} state={mfaState} errorKey={mfaErrKey}
                        focusKey={mfaFocus} disabled={loading || mfaState === "expired"} />
                      <div style={{ marginTop: "0.75rem" }}>
                        <OtpCountdown flow={{ remaining: mfaRemaining, state: mfaState }} />
                      </div>
                      {mfaState === "expired" && (
                        <p role="alert" style={{ fontSize: "0.8125rem", color: "rgba(255,255,255,0.7)", marginTop: "0.5rem" }}>
                          This code expired. Go back and sign in again to get a new one.
                        </p>
                      )}
                    </div>
                  )}
                  {error && <p role="alert" className="text-red-400 text-xs pl-1 flex items-center gap-1.5"><AlertCircle className="w-3.5 h-3.5 flex-shrink-0" aria-hidden="true" />{error}</p>}
                  <PillButton type="submit" loading={loading} shake={fails}
                    disabled={!password || (mfa && code.length !== 6)}
                    label="Sign In">
                    Sign In
                  </PillButton>
                </form>
                <p style={{ textAlign: "center", fontSize: "13px", marginTop: "20px", color: "rgba(255,255,255,0.5)" }}>
                  Don't have an account?{" "}
                  <Link to="/beka/register" style={{ color: ACCENT, fontWeight: 600 }}>Register</Link>
                </p>
              </motion.div>
            )}

          </AnimatePresence>
        </div>
      </div>

      {/* Signed in: a dark cover fades in so the reload into the app is not a visible cut. */}
      {leaving && (
        <motion.div aria-hidden="true" initial={{ opacity: 0 }} animate={{ opacity: 1 }}
          transition={reduce ? reducedFade : fade}
          style={{ position: "fixed", inset: 0, zIndex: 50, background: AUTH_BG }} />
      )}
    </div>
  );
}