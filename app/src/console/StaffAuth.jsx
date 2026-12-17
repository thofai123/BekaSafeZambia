// Staff screens used before signing in: sign in with phone, register, reset a forgotten password.
// Staff register themselves here, but nobody can use the account until the BEKA super admin
// approves it in People. See backend/src/routes/staffAuth.js.
import { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { ShieldCheck, Clock, CheckCircle2 } from "lucide-react";
import { apiClient } from "@/api/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";

const PASSWORD_MIN = 12;
const errOf = (e) => e?.data?.message || e?.message || "Something went wrong. Please try again.";
const codeOf = (e) => e?.data?.code;
const digits = (v) => String(v).replace(/\D/g, "").slice(0, 6);

function Shell({ title, subtitle, children, footer }) {
  useEffect(() => {
    document.documentElement.classList.add("console");
    return () => document.documentElement.classList.remove("console");
  }, []);
  return (
    <main className="min-h-screen flex items-center justify-center bg-muted/40 px-4 py-10">
      <div className="w-full max-w-sm">
        <div className="flex items-center gap-2 mb-6">
          <div className="h-9 w-9 rounded-lg bg-primary text-primary-foreground flex items-center justify-center"><ShieldCheck className="h-5 w-5" /></div>
          <div><p className="font-semibold leading-tight">BEKA</p><p className="text-xs text-muted-foreground leading-tight">Staff console</p></div>
        </div>
        <div className="rounded-xl border bg-card p-6 shadow-sm">
          <h1 className="text-xl font-semibold">{title}</h1>
          {subtitle ? <p className="text-sm text-muted-foreground mt-1">{subtitle}</p> : null}
          <div className="mt-5">{children}</div>
        </div>
        {footer ? <div className="mt-4 text-sm text-center text-muted-foreground space-y-1">{footer}</div> : null}
      </div>
    </main>
  );
}

const Field = ({ id, label, hint, children }) => (
  <div className="space-y-1.5">
    <Label htmlFor={id}>{label}</Label>
    {children}
    {hint ? <p className="text-xs text-muted-foreground">{hint}</p> : null}
  </div>
);
const Problem = ({ children }) => (children ? <p role="alert" className="text-sm text-red-600">{children}</p> : null);
const Note = ({ icon: Icon = Clock, children }) => (
  <div role="status" className="flex gap-3 rounded-lg border bg-muted/50 p-3 text-sm"><Icon className="h-4 w-4 mt-0.5 shrink-0 text-muted-foreground" /><div>{children}</div></div>
);
const CodeInput = ({ id = "code", value, onChange }) => (
  <Input id={id} value={value} onChange={(e) => onChange(digits(e.target.value))} inputMode="numeric" autoComplete="one-time-code"
    placeholder="6-digit code" className="tracking-[0.4em] text-lg font-mono" autoFocus />
);

// Seconds left before another code may be asked for (the server allows 3 every 10 minutes).
function useCooldown() {
  const [until, setUntil] = useState(0);
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (until <= now) return undefined;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [until, now]);
  return [Math.max(0, Math.ceil((until - now) / 1000)), () => { setUntil(Date.now() + 60000); setNow(Date.now()); }];
}

// ---------------------------------------------------------------------------
export function StaffLogin() {
  const [phone, setPhone] = useState("");
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [hint, setHint] = useState(null); // where the code went, once it has been sent
  const [error, setError] = useState("");
  const [status, setStatus] = useState(null); // staff_pending | staff_rejected | phone_unverified
  const [busy, setBusy] = useState(false);
  const [wait, startWait] = useCooldown();

  const sendCode = async () => {
    const r = await apiClient.auth.staff.login(phone, password);
    setHint(r.phone_hint); setCode(""); startWait();
  };
  const submit = async (e) => {
    e.preventDefault();
    setError(""); setStatus(null); setBusy(true);
    try {
      if (!hint) { await sendCode(); return; }
      await apiClient.auth.staff.loginCode(phone, password, code);
      window.location.href = "/console";
    } catch (err) {
      const c = codeOf(err);
      if (["staff_pending", "staff_rejected", "phone_unverified"].includes(c)) setStatus(c);
      else setError(errOf(err));
      if (c === "code_expired" || c === "too_many_attempts") { setHint(null); setCode(""); }
    } finally { setBusy(false); }
  };

  return (
    <Shell title="Staff sign-in" subtitle={hint ? `We sent a code by SMS to ${hint}.` : "Use the phone number you registered with."}
      footer={<>
        <p>New staff member? <Link to="/console/register" className="text-primary font-medium hover:underline">Register</Link></p>
        <p><Link to="/beka/login" className="hover:underline">Sign in with email instead</Link></p>
      </>}>
      <form onSubmit={submit} className="space-y-4">
        {!hint ? (<>
          <Field id="phone" label="Phone number"><Input id="phone" type="tel" autoComplete="tel" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="097 123 4567" required /></Field>
          <Field id="password" label="Password"><Input id="password" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required /></Field>
        </>) : (
          <Field id="code" label="Sign-in code"><CodeInput value={code} onChange={setCode} /></Field>
        )}
        <Problem>{error}</Problem>
        {status === "staff_pending" ? <Note>Your registration is waiting for approval by the BEKA super admin. You'll get an SMS when it's approved.</Note> : null}
        {status === "staff_rejected" ? <Note>Your registration was not approved. Contact BEKA if you think this is a mistake.</Note> : null}
        {status === "phone_unverified" ? <Note>You haven't verified your phone number yet. <Link className="text-primary font-medium hover:underline" to={`/console/register?verify=${encodeURIComponent(phone)}`}>Finish registering</Link>.</Note> : null}
        <Button type="submit" className="w-full" disabled={busy || (hint ? code.length !== 6 : !phone || !password)}>
          {busy ? "Please wait…" : hint ? "Sign in" : "Send sign-in code"}
        </Button>
        {hint ? (
          <div className="flex justify-between text-sm">
            <button type="button" className="text-muted-foreground hover:underline" onClick={() => { setHint(null); setCode(""); setError(""); }}>Change number</button>
            <button type="button" className="text-primary disabled:text-muted-foreground hover:underline" disabled={busy || wait > 0}
              onClick={async () => { setError(""); setBusy(true); try { await sendCode(); } catch (err) { setError(errOf(err)); } finally { setBusy(false); } }}>
              {wait > 0 ? `Send again in ${wait}s` : "Send a new code"}
            </button>
          </div>
        ) : (
          <p className="text-sm text-right"><Link to="/console/forgot-password" className="text-muted-foreground hover:underline">Forgot password?</Link></p>
        )}
      </form>
    </Shell>
  );
}

// ---------------------------------------------------------------------------
export function StaffRegister() {
  const [params] = useSearchParams();
  const resuming = params.get("verify") || "";
  const [step, setStep] = useState(resuming ? "code" : "details"); // details → code → done
  const [f, setF] = useState({ full_name: "", phone: resuming, station: "", requested_role: "responder", password: "", confirm: "" });
  const [code, setCode] = useState("");
  const [hint, setHint] = useState(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [wait, startWait] = useCooldown();
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });

  const register = async (e) => {
    e.preventDefault();
    setError("");
    if (f.password.length < PASSWORD_MIN) return setError(`Your password needs at least ${PASSWORD_MIN} characters.`);
    if (f.password !== f.confirm) return setError("The two passwords don't match.");
    setBusy(true);
    try {
      const r = await apiClient.auth.staff.register({ full_name: f.full_name, phone: f.phone, station: f.station || null, requested_role: f.requested_role, password: f.password });
      setHint(r.phone_hint); setStep("code"); startWait();
    } catch (err) { setError(errOf(err)); } finally { setBusy(false); }
  };
  const resend = async () => {
    setError(""); setBusy(true);
    try { const r = await apiClient.auth.staff.resendCode(f.phone); setHint(r.phone_hint); startWait(); }
    catch (err) { setError(errOf(err)); } finally { setBusy(false); }
  };
  const verify = async (e) => {
    e.preventDefault();
    setError(""); setBusy(true);
    try { await apiClient.auth.staff.verifyPhone(f.phone, code); setStep("done"); }
    catch (err) { setError(errOf(err)); if (codeOf(err) === "invalid_code") setCode(""); } finally { setBusy(false); }
  };

  if (step === "done") {
    return (
      <Shell title="Registration sent" footer={<p><Link to="/console/login" className="text-primary font-medium hover:underline">Back to staff sign-in</Link></p>}>
        <Note icon={CheckCircle2}>Your phone number is verified. The BEKA super admin will review your registration, and you'll get an SMS when it's approved. Until then you can't sign in.</Note>
      </Shell>
    );
  }
  if (step === "code") {
    return (
      <Shell title="Verify your phone" subtitle={hint ? `We sent a 6-digit code by SMS to ${hint}.` : "Enter your number and we'll send you a new code."}
        footer={<p><Link to="/console/login" className="hover:underline">Back to staff sign-in</Link></p>}>
        <form onSubmit={verify} className="space-y-4">
          {!hint ? <Field id="phone" label="Phone number"><Input id="phone" type="tel" value={f.phone} onChange={set("phone")} placeholder="097 123 4567" /></Field> : null}
          <Field id="code" label="Code"><CodeInput value={code} onChange={setCode} /></Field>
          <Problem>{error}</Problem>
          <Button type="submit" className="w-full" disabled={busy || code.length !== 6 || !f.phone}>{busy ? "Please wait…" : "Verify"}</Button>
          <div className="flex justify-between text-sm">
            <button type="button" className="text-muted-foreground hover:underline" onClick={() => { setStep("details"); setHint(null); setCode(""); setError(""); }}>Change details</button>
            <button type="button" className="text-primary disabled:text-muted-foreground hover:underline" disabled={busy || wait > 0 || !f.phone} onClick={resend}>
              {wait > 0 ? `Send again in ${wait}s` : hint ? "Send a new code" : "Send code"}
            </button>
          </div>
        </form>
      </Shell>
    );
  }
  return (
    <Shell title="Register as BEKA staff" subtitle="Your account can be used once the BEKA super admin approves it."
      footer={<p>Already registered? <Link to="/console/login" className="text-primary font-medium hover:underline">Sign in</Link></p>}>
      <form onSubmit={register} className="space-y-4">
        <Field id="full_name" label="Full name"><Input id="full_name" autoComplete="name" value={f.full_name} onChange={set("full_name")} required /></Field>
        <Field id="phone" label="Phone number" hint="Your sign-in number. Codes are sent here by SMS."><Input id="phone" type="tel" autoComplete="tel" value={f.phone} onChange={set("phone")} placeholder="097 123 4567" required /></Field>
        <Field id="station" label="Station or office (optional)"><Input id="station" value={f.station} onChange={set("station")} placeholder="For example, Kabwata Police Station" /></Field>
        <Field id="role" label="Role">
          <Select value={f.requested_role} onValueChange={(v) => setF({ ...f, requested_role: v })}>
            <SelectTrigger id="role"><SelectValue /></SelectTrigger>
            <SelectContent><SelectItem value="responder">Responder (works on cases)</SelectItem><SelectItem value="admin">Administrator (runs a department)</SelectItem></SelectContent>
          </Select>
        </Field>
        <Field id="password" label="Password" hint={`At least ${PASSWORD_MIN} characters. Not a common password.`}><Input id="password" type="password" autoComplete="new-password" value={f.password} onChange={set("password")} required /></Field>
        <Field id="confirm" label="Confirm password"><Input id="confirm" type="password" autoComplete="new-password" value={f.confirm} onChange={set("confirm")} required /></Field>
        <Problem>{error}</Problem>
        <Button type="submit" className="w-full" disabled={busy || !f.full_name || !f.phone || !f.password}>{busy ? "Please wait…" : "Register and send code"}</Button>
      </form>
    </Shell>
  );
}

// ---------------------------------------------------------------------------
export function StaffForgotPassword() {
  const [phone, setPhone] = useState("");
  const [hint, setHint] = useState(null);
  const [code, setCode] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [done, setDone] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const request = async (e) => {
    e.preventDefault(); setError(""); setBusy(true);
    try { const r = await apiClient.auth.staff.requestReset(phone); setHint(r.phone_hint); }
    catch (err) { setError(errOf(err)); } finally { setBusy(false); }
  };
  const reset = async (e) => {
    e.preventDefault(); setError("");
    if (password.length < PASSWORD_MIN) return setError(`Your password needs at least ${PASSWORD_MIN} characters.`);
    if (password !== confirm) return setError("The two passwords don't match.");
    setBusy(true);
    try { await apiClient.auth.staff.resetPassword(phone, code, password); setDone(true); }
    catch (err) { setError(errOf(err)); } finally { setBusy(false); }
  };

  const back = <p><Link to="/console/login" className="hover:underline">Back to staff sign-in</Link></p>;
  if (done) {
    return <Shell title="Password changed" footer={back}><Note icon={CheckCircle2}>Your password has been changed and every device was signed out. Sign in with your new password.</Note></Shell>;
  }
  return (
    <Shell title="Reset your password" subtitle={hint ? `If ${hint} belongs to a staff account, we sent it a code by SMS.` : "We'll send a code by SMS to your registered number."} footer={back}>
      {!hint ? (
        <form onSubmit={request} className="space-y-4">
          <Field id="phone" label="Phone number"><Input id="phone" type="tel" autoComplete="tel" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="097 123 4567" required /></Field>
          <Problem>{error}</Problem>
          <Button type="submit" className="w-full" disabled={busy || !phone}>{busy ? "Please wait…" : "Send code"}</Button>
        </form>
      ) : (
        <form onSubmit={reset} className="space-y-4">
          <Field id="code" label="Code"><CodeInput value={code} onChange={setCode} /></Field>
          <Field id="password" label="New password" hint={`At least ${PASSWORD_MIN} characters.`}><Input id="password" type="password" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} required /></Field>
          <Field id="confirm" label="Confirm new password"><Input id="confirm" type="password" autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)} required /></Field>
          <Problem>{error}</Problem>
          <Button type="submit" className="w-full" disabled={busy || code.length !== 6 || !password}>{busy ? "Please wait…" : "Change password"}</Button>
        </form>
      )}
    </Shell>
  );
}
