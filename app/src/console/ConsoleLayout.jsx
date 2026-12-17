import { NavLink, Outlet, useLocation, useNavigate } from "react-router-dom";
import { LayoutDashboard, Siren, FolderOpen, Users, Building2, ScrollText, LifeBuoy, ShieldCheck, LogOut, Sun, Moon, Monitor, ChevronsUpDown, Activity as ActivityIcon } from "lucide-react";
import { Sidebar, SidebarContent, SidebarFooter, SidebarGroup, SidebarGroupLabel, SidebarHeader, SidebarInset, SidebarMenu, SidebarMenuButton, SidebarMenuItem, SidebarProvider, SidebarRail, SidebarTrigger } from "@/components/ui/sidebar";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { useToast } from "@/components/ui/use-toast";
import { apiClient } from "@/api/client";
import { useQuery } from "@tanstack/react-query";
import { useAuth } from "@/lib/AuthContext";
import { getThemeMode, setThemeMode } from "@/lib/theme";
import { useState } from "react";
import { ent, isAdminRole, isSuperRole, roleLabel, OPEN } from "./lib";

// Sidebar groups. Items appear only for roles that may use them; the server enforces the same rules.
const NAV = [
  { label: "Work", items: [
    { to: "/console", icon: LayoutDashboard, text: "Overview", end: true },
    { to: "/console/alerts", icon: Siren, text: "Live alerts", badge: "alerts" },
    { to: "/console/cases", icon: FolderOpen, text: "Cases" },
  ] },
  { label: "Manage", show: isAdminRole, items: [
    { to: "/console/people", icon: Users, text: "People" },
    { to: "/console/activity", icon: ActivityIcon, text: "Staff activity" },
    { to: "/console/resources", icon: LifeBuoy, text: "Resources" },
  ] },
  { label: "Platform", show: isSuperRole, items: [
    { to: "/console/departments", icon: Building2, text: "Departments" },
    { to: "/console/audit", icon: ScrollText, text: "Audit log" },
  ] },
];

// On or off duty. Every change is recorded (Staff activity), so nobody is held responsible for an
// alert that arrived while they were off duty.
function DutySwitch({ user }) {
  const [on, setOn] = useState(user?.is_available !== false);
  const [busy, setBusy] = useState(false);
  const { toast } = useToast();
  const change = async (v) => {
    setOn(v); setBusy(true);
    try { await apiClient.auth.updateMe({ is_available: v }); toast({ title: v ? "You're on duty" : "You're off duty" }); }
    catch { setOn(!v); toast({ title: "Couldn't change your duty status", description: "Check your connection and try again.", variant: "destructive" }); }
    finally { setBusy(false); }
  };
  return (
    <label className="flex items-center gap-2 text-sm mr-2 cursor-pointer select-none">
      <Switch checked={on} onCheckedChange={change} disabled={busy} aria-label="On duty" />
      <span className={on ? "font-medium" : "text-muted-foreground"}>{on ? "On duty" : "Off duty"}</span>
    </label>
  );
}

function ThemeMenu() {
  const [mode, setMode] = useState(getThemeMode());
  const pick = (m) => { setMode(m); setThemeMode(m); };
  const Icon = mode === "dark" ? Moon : mode === "light" ? Sun : Monitor;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild><Button variant="ghost" size="icon" aria-label="Theme"><Icon className="h-4 w-4" /></Button></DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        {[["system", "System", Monitor], ["light", "Light", Sun], ["dark", "Dark", Moon]].map(([k, l, I]) => (
          <DropdownMenuItem key={k} onClick={() => pick(k)} className={mode === k ? "font-medium" : ""}><I className="h-4 w-4 mr-2" />{l}</DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function titleFor(path) {
  const all = NAV.flatMap((g) => g.items);
  const hit = [...all].reverse().find((i) => (i.end ? path === i.to : path.startsWith(i.to)));
  return path.startsWith("/console/cases/") ? "Case" : path === "/console/account" ? "Account" : hit?.text || "Console";
}

export default function ConsoleLayout() {
  const { user, logout } = useAuth();
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const { data: alerts = [] } = useQuery({ queryKey: ["console-open-alerts"], queryFn: () => ent("PanicAlert").filter({ status: "triggered" }, "-created_date", 50), refetchInterval: 10000 });
  const counts = { alerts: alerts.length };

  return (
    <SidebarProvider>
      <Sidebar collapsible="icon" className="border-r-0">
        <SidebarHeader className="px-3 py-4">
          <div className="flex items-center gap-3 px-1">
            <div className="h-9 w-9 shrink-0 rounded-lg bg-primary flex items-center justify-center"><ShieldCheck className="h-5 w-5 text-primary-foreground" /></div>
            <div className="min-w-0 group-data-[collapsible=icon]:hidden">
              <p className="font-semibold leading-tight">BEKA</p>
              <p className="text-xs text-sidebar-foreground/60 leading-tight">Response console</p>
            </div>
          </div>
        </SidebarHeader>
        <SidebarContent>
          {NAV.filter((g) => !g.show || g.show(user)).map((g) => (
            <SidebarGroup key={g.label}>
              <SidebarGroupLabel>{g.label}</SidebarGroupLabel>
              <SidebarMenu>
                {g.items.map((i) => {
                  const active = i.end ? pathname === i.to : pathname.startsWith(i.to);
                  const n = i.badge ? counts[i.badge] : 0;
                  return (
                    <SidebarMenuItem key={i.to}>
                      <SidebarMenuButton asChild isActive={active} tooltip={i.text}>
                        <NavLink to={i.to} end={i.end}>
                          <i.icon /><span>{i.text}</span>
                          {n > 0 ? <span className="ml-auto text-xs font-semibold tabular-nums text-sidebar-primary group-data-[collapsible=icon]:hidden">{n}</span> : null}
                        </NavLink>
                      </SidebarMenuButton>
                    </SidebarMenuItem>
                  );
                })}
              </SidebarMenu>
            </SidebarGroup>
          ))}
        </SidebarContent>
        <SidebarFooter>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <SidebarMenuButton size="lg" className="data-[state=open]:bg-sidebar-accent">
                <div className="h-8 w-8 shrink-0 rounded-full bg-sidebar-accent flex items-center justify-center text-sm font-semibold text-sidebar-primary">{(user?.full_name || user?.email || "?").charAt(0).toUpperCase()}</div>
                <div className="min-w-0 text-left leading-tight">
                  <p className="truncate text-sm font-medium">{user?.full_name || user?.email}</p>
                  <p className="truncate text-xs text-sidebar-foreground/60">{roleLabel(user?.role)}</p>
                </div>
                <ChevronsUpDown className="ml-auto h-4 w-4 opacity-60" />
              </SidebarMenuButton>
            </DropdownMenuTrigger>
            <DropdownMenuContent side="top" align="start" className="w-60">
              <DropdownMenuLabel className="font-normal"><p className="text-sm font-medium truncate">{user?.email}</p><p className="text-xs text-muted-foreground">{roleLabel(user?.role)}</p></DropdownMenuLabel>
              <DropdownMenuSeparator />
              <DropdownMenuItem onClick={() => navigate("/console/account")}>Account and security</DropdownMenuItem>
              <DropdownMenuItem onClick={() => logout()}><LogOut className="h-4 w-4 mr-2" />Sign out</DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </SidebarFooter>
        <SidebarRail />
      </Sidebar>

      <SidebarInset className="console bg-background min-w-0">
        <header className="sticky top-0 z-20 flex h-14 items-center gap-3 border-b bg-background/85 backdrop-blur px-4">
          <SidebarTrigger aria-label="Collapse or expand the menu" />
          <div className="h-5 w-px bg-border" />
          <p className="text-sm font-medium">{titleFor(pathname)}</p>
          <div className="ml-auto flex items-center gap-1"><DutySwitch user={user} /><ThemeMenu /></div>
        </header>
        <main className="mx-auto w-full max-w-7xl p-4 md:p-8"><Outlet /></main>
      </SidebarInset>
    </SidebarProvider>
  );
}
