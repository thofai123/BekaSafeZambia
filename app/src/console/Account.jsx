import { useAuth } from "@/lib/AuthContext";
import { Suspense, lazy, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { apiClient } from "@/api/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ent, roleLabel, hasRealEmail } from "./lib";
import { PageHeader, Panel, Loading } from "./ui";

// Staff who sign in by email add a phone number here, so they can also sign in with phone,
// password and an SMS code. The number must be verified with a code sent to it.
function PhoneSignIn({ user }) {
  const [phone, setPhone] = useState("");
  const [hint, setHint] = useState(null);
  const [code, setCode] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const run = async (work) => {
    setError(""); setBusy(true);
    try { await work(); } catch (e) { setError(e?.data?.message || e?.message || "Something went wrong"); } finally { setBusy(false); }
  };
  if (user?.login_phone) {
    return (
      <Panel title="Phone sign-in" className="mb-6">
        <p className="text-sm">You sign in at <span className="font-medium">/console/login</span> with <span className="font-medium tabular-nums">{user.login_phone}</span>, your password and a code sent to that phone by SMS.</p>
      </Panel>
    );
  }
  return (
    <Panel title="Add your phone number" className="mb-6">
      <p className="text-sm text-muted-foreground mb-4">Staff sign in with their phone number, password and a code sent by SMS. Add and verify your number to use it.</p>
      {!hint ? (
        <form className="flex flex-col sm:flex-row gap-2 sm:items-end" onSubmit={(e) => { e.preventDefault(); run(async () => { const r = await apiClient.auth.staff.linkPhone(phone); setHint(r.phone_hint); }); }}>
          <div className="flex-1 space-y-1.5"><Label htmlFor="link-phone">Phone number</Label><Input id="link-phone" type="tel" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="097 123 4567" /></div>
          <Button type="submit" disabled={busy || !phone}>Send code</Button>
        </form>
      ) : (
        <form className="flex flex-col sm:flex-row gap-2 sm:items-end" onSubmit={(e) => { e.preventDefault(); run(async () => { await apiClient.auth.staff.confirmLinkPhone(phone, code); window.location.reload(); }); }}>
          <div className="flex-1 space-y-1.5"><Label htmlFor="link-code">Code sent to {hint}</Label><Input id="link-code" inputMode="numeric" autoComplete="one-time-code" value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))} className="font-mono tracking-[0.3em]" /></div>
          <Button type="submit" disabled={busy || code.length !== 6}>Verify</Button>
          <Button type="button" variant="ghost" disabled={busy} onClick={() => { setHint(null); setCode(""); }}>Change number</Button>
        </form>
      )}
      {error ? <p role="alert" className="text-sm text-red-600 mt-2">{error}</p> : null}
    </Panel>
  );
}

const Security = lazy(() => import("@/pages/SecurityPage"));

export default function Account() {
  const { user } = useAuth();
  const { data: depts = [] } = useQuery({ queryKey: ["departments"], queryFn: () => ent("Department").list("name", 100) });
  const dept = depts.find((d) => d.id === user?.department_id)?.name;
  return (
    <>
      <PageHeader title="Account and security" description="Your sign-in details and two-step verification." />
      <Panel className="mb-6">
        <dl className="grid sm:grid-cols-3 gap-4 text-sm">
          <div><dt className="text-xs uppercase tracking-wide text-muted-foreground">Name</dt><dd className="mt-0.5">{user?.full_name || "—"}</dd></div>
          {hasRealEmail(user)
            ? <div><dt className="text-xs uppercase tracking-wide text-muted-foreground">Email</dt><dd className="mt-0.5">{user?.email}</dd></div>
            : <div><dt className="text-xs uppercase tracking-wide text-muted-foreground">Phone</dt><dd className="mt-0.5 tabular-nums">{user?.login_phone}</dd></div>}
          <div><dt className="text-xs uppercase tracking-wide text-muted-foreground">Role</dt><dd className="mt-0.5">{roleLabel(user?.role)}{user?.role === "super_admin" ? " · all departments" : dept ? ` · ${dept}` : ""}</dd></div>
        </dl>
      </Panel>
      <PhoneSignIn user={user} />
      <Suspense fallback={<Loading />}><Security /></Suspense>
    </>
  );
}
