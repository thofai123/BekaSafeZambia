import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Plus, MoreHorizontal, UserCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useToast } from "@/components/ui/use-toast";
import { useAuth } from "@/lib/AuthContext";
import { ent, fn, errText, roleLabel, isSuperRole, hasRealEmail, contactLine, when } from "./lib";
import { PageHeader, Panel, Dot, Empty, Loading } from "./ui";

// Staff who registered themselves with their phone number and verified it. Only a super admin
// sees this, and nobody on it can sign in until approved here.
function WaitingForApproval({ depts }) {
  const qc = useQueryClient(); const { toast } = useToast();
  const { data, isLoading } = useQuery({ queryKey: ["staff-requests"], queryFn: () => fn("adminListStaffRequests", {}), refetchInterval: 60000 });
  const [review, setReview] = useState(null); const [busy, setBusy] = useState(false);
  const requests = data?.requests || [];
  const decide = async (decision) => {
    if (decision === "reject" && !window.confirm(`Decline ${review.full_name}'s registration? They will get an SMS and can't sign in.`)) return;
    setBusy(true);
    try {
      const r = await fn("adminReviewStaffRequest", { user_id: review.id, decision, role: review.role, department_id: review.department_id, note: review.note });
      toast({ title: decision === "approve" ? `${review.full_name} approved` : "Registration declined", description: r.sms_sent ? "They were told by SMS." : "The SMS could not be sent, so tell them yourself." });
      setReview(null);
      qc.invalidateQueries({ queryKey: ["staff-requests"] }); qc.invalidateQueries({ queryKey: ["staff"] });
    } catch (e) { toast({ title: "That didn't work", description: errText(e), variant: "destructive" }); }
    finally { setBusy(false); }
  };
  if (isLoading || requests.length === 0) return null;
  return (
    <>
      <Panel title={`Waiting for approval (${requests.length})`} className="mb-6" flush>
        <Table>
          <TableHeader><TableRow><TableHead>Name</TableHead><TableHead>Phone</TableHead><TableHead className="hidden md:table-cell">Station</TableHead><TableHead className="hidden sm:table-cell">Asked for</TableHead><TableHead className="hidden lg:table-cell">Registered</TableHead><TableHead className="w-28" /></TableRow></TableHeader>
          <TableBody>
            {requests.map((r) => (
              <TableRow key={r.id}>
                <TableCell className="font-medium">{r.full_name}</TableCell>
                <TableCell className="tabular-nums">{r.login_phone}</TableCell>
                <TableCell className="hidden md:table-cell text-muted-foreground">{r.requested_station || "—"}</TableCell>
                <TableCell className="hidden sm:table-cell">{roleLabel(r.requested_role)}</TableCell>
                <TableCell className="hidden lg:table-cell text-muted-foreground">{when(r.created_date)}</TableCell>
                <TableCell className="text-right"><Button size="sm" variant="outline" onClick={() => setReview({ ...r, role: r.requested_role || "responder", department_id: "", note: "" })}><UserCheck className="h-4 w-4 mr-1.5" />Review</Button></TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </Panel>

      <Dialog open={!!review} onOpenChange={(o) => !o && setReview(null)}>
        <DialogContent>
          <DialogHeader><DialogTitle>Review registration</DialogTitle><DialogDescription>Check that this person works where they say before approving. They can sign in as soon as you approve.</DialogDescription></DialogHeader>
          {review ? (<div className="space-y-4">
            <dl className="grid grid-cols-2 gap-3 text-sm">
              <div><dt className="text-xs text-muted-foreground">Name</dt><dd>{review.full_name}</dd></div>
              <div><dt className="text-xs text-muted-foreground">Phone (verified)</dt><dd className="tabular-nums">{review.login_phone}</dd></div>
              <div><dt className="text-xs text-muted-foreground">Station</dt><dd>{review.requested_station || "—"}</dd></div>
              <div><dt className="text-xs text-muted-foreground">Asked for</dt><dd>{roleLabel(review.requested_role)}</dd></div>
            </dl>
            <div><Label>Role to give</Label>
              <Select value={review.role} onValueChange={(v) => setReview({ ...review, role: v })}><SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent><SelectItem value="responder">Responder</SelectItem><SelectItem value="admin">Administrator</SelectItem></SelectContent></Select></div>
            <div><Label>Department</Label>
              <Select value={review.department_id} onValueChange={(v) => setReview({ ...review, department_id: v })}><SelectTrigger><SelectValue placeholder="Choose a department" /></SelectTrigger>
                <SelectContent>{depts.filter((d) => d.is_active).map((d) => <SelectItem key={d.id} value={d.id}>{d.name}</SelectItem>)}</SelectContent></Select></div>
            <div><Label>Note (optional, kept in the audit log)</Label><Input value={review.note} maxLength={300} onChange={(e) => setReview({ ...review, note: e.target.value })} placeholder="For example, confirmed with the station commander" /></div>
          </div>) : null}
          <DialogFooter className="gap-2 sm:gap-0">
            <Button variant="outline" className="text-red-600" disabled={busy} onClick={() => decide("reject")}>Decline</Button>
            <Button disabled={busy || !review?.department_id} onClick={() => decide("approve")}>Approve</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

export default function People() {
  const { user } = useAuth(); const qc = useQueryClient(); const { toast } = useToast(); const sup = isSuperRole(user);
  const { data, isLoading } = useQuery({ queryKey: ["staff"], queryFn: () => fn("adminListStaff", {}) });
  const { data: depts = [] } = useQuery({ queryKey: ["departments"], queryFn: () => ent("Department").list("name", 100) });
  const staff = data?.staff || [];
  const dname = (id) => depts.find((d) => d.id === id)?.name || "No department";
  const [open, setOpen] = useState(false); const [edit, setEdit] = useState(null); const [busy, setBusy] = useState(false);
  const [f, setF] = useState({ email: "", full_name: "", phone: "", role: "responder", department_id: "" });

  const act = async (work, ok) => {
    setBusy(true);
    try { const r = await work(); toast({ title: ok(r) }); qc.invalidateQueries({ queryKey: ["staff"] }); return true; }
    catch (e) { toast({ title: "That didn't work", description: errText(e), variant: "destructive" }); return false; }
    finally { setBusy(false); }
  };
  const invite = async () => {
    const ok = await act(() => fn("adminCreateStaff", { ...f, department_id: sup ? f.department_id : undefined }), (r) => (r.invite_sent ? "Invitation emailed" : "Account created. The email could not be sent, so use Resend invite."));
    if (ok) { setOpen(false); setF({ email: "", full_name: "", phone: "", role: "responder", department_id: "" }); }
  };

  return (
    <>
      <PageHeader title="People" description={sup ? "Create administrators for each department, and manage everyone on the platform." : "Add and manage the responders in your department."}
        actions={<Button onClick={() => setOpen(true)}><Plus className="h-4 w-4 mr-1.5" />Add person</Button>} />
      {sup ? <WaitingForApproval depts={depts} /> : null}
      <Panel flush>
        {isLoading ? <Loading /> : staff.length === 0 ? <Empty title="No one here yet" hint="Add a responder to start." /> : (
          <Table>
            <TableHeader><TableRow><TableHead>Name</TableHead><TableHead>Role</TableHead><TableHead className="hidden md:table-cell">Department</TableHead><TableHead>Status</TableHead><TableHead className="text-right hidden sm:table-cell">Open cases</TableHead><TableHead className="w-10" /></TableRow></TableHeader>
            <TableBody>
              {staff.map((s) => (
                <TableRow key={s.id}>
                  <TableCell><p className="font-medium">{s.full_name || "—"}</p><p className="text-xs text-muted-foreground">{contactLine(s)}</p></TableCell>
                  <TableCell>{roleLabel(s.role)}</TableCell>
                  <TableCell className="hidden md:table-cell text-muted-foreground">{s.role === "super_admin" ? "All departments" : dname(s.department_id)}</TableCell>
                  <TableCell>{s.suspended ? <Dot color="bg-zinc-400" label="Suspended" /> : <Dot color="bg-emerald-500" label="Active" />}</TableCell>
                  <TableCell className="text-right tabular-nums hidden sm:table-cell">{s.open_cases}</TableCell>
                  <TableCell>
                    {s.can_manage ? (
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild><Button variant="ghost" size="icon" aria-label={`Actions for ${s.full_name || s.email}`}><MoreHorizontal className="h-4 w-4" /></Button></DropdownMenuTrigger>
                        <DropdownMenuContent align="end">
                          <DropdownMenuItem onClick={() => setEdit({ ...s })}>Edit details</DropdownMenuItem>
                          {hasRealEmail(s) ? <DropdownMenuItem onClick={() => act(() => fn("adminResendInvite", { user_id: s.id }), (r) => (r.invite_sent ? "Invitation sent again" : "Invitation could not be emailed. Check Brevo configuration."))}>Resend invite</DropdownMenuItem> : null}
                          <DropdownMenuItem className={s.suspended ? "" : "text-red-600"} onClick={() => {
                            if (!s.suspended && !window.confirm(`Suspend ${s.full_name || s.email}? They will be signed out and their open cases return to the queue.`)) return;
                            act(() => fn("adminSetSuspended", { user_id: s.id, suspended: !s.suspended }), (r) => (s.suspended ? "Account restored" : `Suspended. ${r.released_cases} case(s) returned to the queue.`));
                          }}>{s.suspended ? "Restore access" : "Suspend"}</DropdownMenuItem>
                        </DropdownMenuContent>
                      </DropdownMenu>
                    ) : null}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </Panel>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader><DialogTitle>Add a person</DialogTitle><DialogDescription>They get an email with a one-time code. They choose their own password with "Forgot password" on the sign-in page.</DialogDescription></DialogHeader>
          <div className="space-y-4">
            <div><Label>Email</Label><Input type="email" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} placeholder="name@police.gov.zm" /></div>
            <div><Label>Full name</Label><Input value={f.full_name} onChange={(e) => setF({ ...f, full_name: e.target.value })} /></div>
            <div><Label>Phone (optional)</Label><Input value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} placeholder="+260 97 123 4567" /></div>
            {sup ? (<>
              <div><Label>Role</Label>
                <Select value={f.role} onValueChange={(v) => setF({ ...f, role: v })}><SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent><SelectItem value="responder">Responder</SelectItem><SelectItem value="admin">Administrator</SelectItem></SelectContent></Select></div>
              <div><Label>Department</Label>
                <Select value={f.department_id} onValueChange={(v) => setF({ ...f, department_id: v })}><SelectTrigger><SelectValue placeholder="Choose a department" /></SelectTrigger>
                  <SelectContent>{depts.filter((d) => d.is_active).map((d) => <SelectItem key={d.id} value={d.id}>{d.name}</SelectItem>)}</SelectContent></Select></div>
            </>) : <p className="text-sm text-muted-foreground">They will join {dname(user.department_id)} as a responder.</p>}
          </div>
          <DialogFooter><Button variant="outline" onClick={() => setOpen(false)}>Cancel</Button><Button disabled={busy || !f.email || (sup && !f.department_id)} onClick={invite}>Send invitation</Button></DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={!!edit} onOpenChange={(o) => !o && setEdit(null)}>
        <DialogContent>
          <DialogHeader><DialogTitle>Edit details</DialogTitle><DialogDescription>{edit ? contactLine(edit) : null}</DialogDescription></DialogHeader>
          {edit ? (<div className="space-y-4">
            <div><Label>Full name</Label><Input value={edit.full_name || ""} onChange={(e) => setEdit({ ...edit, full_name: e.target.value })} /></div>
            <div><Label>Phone</Label><Input value={edit.phone || ""} onChange={(e) => setEdit({ ...edit, phone: e.target.value })} /></div>
            {sup ? <div><Label>Department</Label>
              <Select value={edit.department_id || ""} onValueChange={(v) => setEdit({ ...edit, department_id: v })}><SelectTrigger><SelectValue placeholder="Choose a department" /></SelectTrigger>
                <SelectContent>{depts.filter((d) => d.is_active).map((d) => <SelectItem key={d.id} value={d.id}>{d.name}</SelectItem>)}</SelectContent></Select></div> : null}
          </div>) : null}
          <DialogFooter><Button variant="outline" onClick={() => setEdit(null)}>Cancel</Button>
            <Button disabled={busy} onClick={async () => { const ok = await act(() => fn("adminUpdateStaff", { user_id: edit.id, full_name: edit.full_name, phone: edit.phone, ...(sup ? { department_id: edit.department_id || null } : {}) }), () => "Saved"); if (ok) setEdit(null); }}>Save</Button></DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
