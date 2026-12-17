// Staff activity: who is signed in, when each person was last seen, whether they are on duty, and
// their sign-ins and failed sign-in attempts. Click a person for their full log and the devices
// they are signed in on. A super admin sees everyone; a department admin sees their department.
// See backend/src/routes/activity.js.
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { useAuth } from "@/lib/AuthContext";
import { ent, fn, roleLabel, isSuperRole, ago, when } from "./lib";
import { PageHeader, Panel, Dot, Empty, Loading, Stat } from "./ui";

const STATUS = { online: ["Online now", "bg-emerald-500"], signed_in: ["Signed in", "bg-sky-500"], signed_out: ["Signed out", "bg-zinc-400"] };
const ACTION = {
  sign_in: ["Signed in", "bg-emerald-500"], sign_out: ["Signed out", "bg-zinc-400"], sign_in_failed: ["Failed sign-in", "bg-red-500"],
  duty_on: ["Went on duty", "bg-sky-500"], duty_off: ["Went off duty", "bg-amber-500"],
};
const REASON = { wrong_password: "wrong password", wrong_code: "wrong code", account_suspended: "account suspended" };
const detailLine = (e) => {
  const d = e.details || {};
  const how = e.action === "sign_in_failed" ? REASON[d.reason] || d.reason : d.method;
  return [how, d.device, d.client === "mobile" ? "phone app" : d.client === "web" ? "web" : null, d.ip].filter(Boolean).join(" · ");
};

function PersonLog({ id, onClose }) {
  const { data, isLoading } = useQuery({ queryKey: ["staff-activity-log", id], queryFn: () => fn("adminStaffActivityLog", { user_id: id, days: 30 }), enabled: !!id });
  return (
    <Sheet open={!!id} onOpenChange={(o) => !o && onClose()}>
      <SheetContent className="w-full sm:max-w-lg overflow-y-auto">
        <SheetHeader>
          <SheetTitle>{data?.person?.full_name || "Activity"}</SheetTitle>
          <SheetDescription>{data ? `${roleLabel(data.person.role)} · ${data.person.contact || ""} · ${data.person.on_duty ? "on duty" : "off duty"}${data.person.suspended ? " · suspended" : ""}` : "Last 30 days"}</SheetDescription>
        </SheetHeader>
        {isLoading || !data ? <Loading /> : (<div className="mt-6 space-y-6">
          <section>
            <h3 className="text-sm font-medium mb-2">Signed in now</h3>
            {data.devices.length === 0 ? <p className="text-sm text-muted-foreground">Not signed in on any device.</p> : (
              <ul className="space-y-2">{data.devices.map((d) => (
                <li key={d.id} className="text-sm rounded-lg border p-3"><p className="font-medium">{d.device}</p><p className="text-xs text-muted-foreground">Signed in {when(d.signed_in_at)} · last active {ago(d.last_used_at)}</p></li>
              ))}</ul>
            )}
          </section>
          <section>
            <h3 className="text-sm font-medium mb-2">Last 30 days</h3>
            {data.events.length === 0 ? <p className="text-sm text-muted-foreground">Nothing recorded.</p> : (
              <ol className="space-y-3">{data.events.map((e) => {
                const [label, color] = ACTION[e.action] || [e.action, "bg-zinc-400"];
                return (
                  <li key={e.id} className="flex gap-3">
                    <span className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${color}`} />
                    <div className="min-w-0"><p className="text-sm"><span className="font-medium">{label}</span> <span className="text-muted-foreground">{when(e.at)}</span></p>
                      {detailLine(e) ? <p className="text-xs text-muted-foreground truncate">{detailLine(e)}</p> : null}</div>
                  </li>
                );
              })}</ol>
            )}
          </section>
        </div>)}
      </SheetContent>
    </Sheet>
  );
}

export default function Activity() {
  const { user } = useAuth(); const sup = isSuperRole(user);
  const [days, setDays] = useState("7");
  const [open, setOpen] = useState(null);
  const { data, isLoading } = useQuery({ queryKey: ["staff-activity", days], queryFn: () => fn("adminStaffActivity", { days: Number(days) }), refetchInterval: 60000 });
  const { data: depts = [] } = useQuery({ queryKey: ["departments"], queryFn: () => ent("Department").list("name", 100), enabled: sup });
  const staff = data?.staff || [];
  const dname = (id) => depts.find((d) => d.id === id)?.name || "No department";
  const count = (f) => staff.filter(f).length;

  return (
    <>
      <PageHeader title="Staff activity" description={sup ? "Who is signed in, who is on duty, and every sign-in across the platform." : "Who in your department is signed in, on duty, and their sign-ins."}
        actions={<Select value={days} onValueChange={setDays}><SelectTrigger className="w-40"><SelectValue /></SelectTrigger>
          <SelectContent><SelectItem value="1">Last 24 hours</SelectItem><SelectItem value="7">Last 7 days</SelectItem><SelectItem value="30">Last 30 days</SelectItem></SelectContent></Select>} />
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 mb-6">
        <Stat label="Online now" value={count((s) => s.status === "online")} />
        <Stat label="On duty" value={count((s) => s.on_duty && !s.suspended)} />
        <Stat label="Signed in during period" value={count((s) => s.sign_ins > 0)} />
        <Stat label="Failed sign-ins" value={staff.reduce((n, s) => n + s.failed_sign_ins, 0)} tone={staff.some((s) => s.failed_sign_ins >= 3) ? "alert" : undefined} />
      </div>
      <Panel flush>
        {isLoading ? <Loading /> : staff.length === 0 ? <Empty title="No staff yet" /> : (
          <Table>
            <TableHeader><TableRow>
              <TableHead>Name</TableHead><TableHead>Status</TableHead><TableHead className="hidden sm:table-cell">Duty</TableHead>
              <TableHead className="hidden md:table-cell">Last seen</TableHead>
              {sup ? <TableHead className="hidden lg:table-cell">Department</TableHead> : null}
              <TableHead className="text-right">Sign-ins</TableHead><TableHead className="text-right">Failed</TableHead>
            </TableRow></TableHeader>
            <TableBody>
              {staff.map((s) => {
                const [label, color] = STATUS[s.status];
                return (
                  <TableRow key={s.id} className="cursor-pointer" onClick={() => setOpen(s.id)}>
                    <TableCell><p className="font-medium">{s.full_name || "—"}</p><p className="text-xs text-muted-foreground">{roleLabel(s.role)}{s.contact ? ` · ${s.contact}` : ""}</p></TableCell>
                    <TableCell>{s.suspended ? <Dot color="bg-zinc-400" label="Suspended" /> : <Dot color={color} label={label} />}</TableCell>
                    <TableCell className="hidden sm:table-cell"><span className={s.on_duty ? "" : "text-muted-foreground"}>{s.on_duty ? "On duty" : "Off duty"}</span>{s.duty_changed_at ? <p className="text-xs text-muted-foreground">since {ago(s.duty_changed_at)}</p> : null}</TableCell>
                    <TableCell className="hidden md:table-cell text-muted-foreground">{s.last_seen ? ago(s.last_seen) : "Never"}</TableCell>
                    {sup ? <TableCell className="hidden lg:table-cell text-muted-foreground">{s.role === "super_admin" ? "All departments" : dname(s.department_id)}</TableCell> : null}
                    <TableCell className="text-right tabular-nums">{s.sign_ins}</TableCell>
                    <TableCell className={`text-right tabular-nums ${s.failed_sign_ins >= 3 ? "text-red-600 font-semibold" : s.failed_sign_ins ? "text-amber-600" : "text-muted-foreground"}`}>{s.failed_sign_ins}</TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        )}
      </Panel>
      <p className="text-xs text-muted-foreground mt-3">"Online now" means the console or app was used in the last 20 minutes. Sign-ins are recorded from when this feature was switched on; earlier ones were not kept.</p>
      <PersonLog id={open} onClose={() => setOpen(null)} />
    </>
  );
}
