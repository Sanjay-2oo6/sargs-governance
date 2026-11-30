import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useAuthState, ROLE_LABEL, type AppRole } from "@/hooks/useAuth";
import {
  FileSpreadsheet, GitPullRequestArrow, CalendarClock, ShieldCheck,
  Users, Clock, CheckCircle2, Ticket, Loader2, CalendarDays,
  BookOpen, BarChart3, AlertTriangle, FolderOpen, UserCheck,
} from "lucide-react";

export const Route = createFileRoute("/app/")({
  component: Dashboard,
});

// ─── per-role dashboard config ──────────────────────────────────────────────

interface StatCard { icon: any; label: string; value: number | string; hint: string; accent?: boolean }
interface Shortcut  { to: string; icon: any; label: string }

interface RoleConfig {
  greeting: string          // subtitle under welcome
  stats: (data: any) => StatCard[]
  shortcuts: Shortcut[]
}

const ROLE_CONFIG: Record<string, RoleConfig> = {
  // ── Super Admin / Principal / Dean ───────────────────────────────────────
  senior_admin: {
    greeting: "Institutional operations overview.",
    stats: (d) => [
      { icon: Users,             label: "Active Staff",        value: d.totalStaff,       hint: "All departments" },
      { icon: GitPullRequestArrow, label: "Pending Reviews",  value: d.pendingLeaves,     hint: "Leaves & approvals" },
      { icon: CheckCircle2,      label: "Open Tickets",        value: d.openTickets,       hint: "Across all departments" },
      { icon: CalendarClock,     label: "Compliance Alerts",   value: d.complianceAlerts,  hint: "Due within 45 days", accent: true },
    ],
    shortcuts: [
      { to: "/app/approvals", icon: GitPullRequestArrow, label: "Approvals" },
      { to: "/app/users",     icon: Users,               label: "User Management" },
      { to: "/app/compliance",icon: CalendarClock,       label: "Compliance" },
      { to: "/app/audit",     icon: ShieldCheck,         label: "Audit Log" },
    ],
  },

  // ── HOD ──────────────────────────────────────────────────────────────────
  hod: {
    greeting: "Department management overview.",
    stats: (d) => [
      { icon: Users,          label: "Dept. Faculty",       value: d.totalStaff,      hint: "Active in your department" },
      { icon: FileSpreadsheet,label: "Course Files Pending", value: d.pendingDocs,     hint: "Awaiting your review", accent: true },
      { icon: CalendarDays,   label: "Leave Requests",       value: d.pendingLeaves,   hint: "Pending your approval" },
      { icon: Ticket,         label: "Open Tickets",         value: d.openTickets,     hint: "Raised by your dept." },
    ],
    shortcuts: [
      { to: "/app/assignments", icon: BookOpen,             label: "Assignments" },
      { to: "/app/approvals",   icon: GitPullRequestArrow,  label: "Approvals" },
      { to: "/app/leave",       icon: CalendarDays,         label: "Leave Approvals" },
      { to: "/app/team",        icon: Users,                label: "My Team" },
    ],
  },

  // ── IQAC Coordinator ─────────────────────────────────────────────────────
  iqac_coordinator: {
    greeting: "Quality assurance and compliance overview.",
    stats: (d) => [
      { icon: FileSpreadsheet, label: "Course Files Submitted", value: d.pendingDocs,      hint: "Awaiting IQAC review", accent: true },
      { icon: CheckCircle2,    label: "Approved Portfolios",    value: d.approvedDocs,     hint: "Audit-ready" },
      { icon: CalendarClock,   label: "Compliance Alerts",      value: d.complianceAlerts, hint: "Due within 45 days" },
      { icon: BarChart3,       label: "Active Templates",       value: d.totalStaff,       hint: "Course file templates" },
    ],
    shortcuts: [
      { to: "/app/templates",  icon: FolderOpen,    label: "Templates" },
      { to: "/app/compliance", icon: CalendarClock, label: "Compliance" },
      { to: "/app/approvals",  icon: GitPullRequestArrow, label: "Approvals" },
      { to: "/app/audit",      icon: ShieldCheck,   label: "Audit Log" },
    ],
  },

  // ── Admin Staff ───────────────────────────────────────────────────────────
  admin_staff: {
    greeting: "Administrative operations overview.",
    stats: (d) => [
      { icon: Users,        label: "Active Staff",    value: d.totalStaff,    hint: "Institution-wide" },
      { icon: Ticket,       label: "Open Tickets",    value: d.openTickets,   hint: "Assigned to admin", accent: true },
      { icon: CalendarDays, label: "Leave Requests",  value: d.pendingLeaves, hint: "Pending processing" },
      { icon: CheckCircle2, label: "Resolved Today",  value: d.approvedDocs,  hint: "Closed tickets/docs" },
    ],
    shortcuts: [
      { to: "/app/tickets",   icon: Ticket,       label: "Support Tickets" },
      { to: "/app/leave",     icon: CalendarDays, label: "Leave" },
      { to: "/app/documents", icon: FolderOpen,   label: "Documents" },
      { to: "/app/team",      icon: Users,        label: "Team" },
    ],
  },

  // ── Faculty ───────────────────────────────────────────────────────────────
  faculty: {
    greeting: "Your teaching portfolio and activity.",
    stats: (d) => [
      { icon: FileSpreadsheet, label: "My Course Files",   value: d.myAssignments,  hint: "Active this semester", accent: true },
      { icon: Clock,           label: "Pending Leaves",    value: d.pendingLeaves,  hint: "Awaiting HOD approval" },
      { icon: Ticket,          label: "Open Tickets",      value: d.openTickets,    hint: "Requires response" },
      { icon: UserCheck,       label: "Profile Status",    value: "Active",         hint: "Verified by HOD" },
    ],
    shortcuts: [
      { to: "/app/course-files", icon: FileSpreadsheet, label: "Course Files" },
      { to: "/app/leave",        icon: CalendarDays,    label: "Apply Leave" },
      { to: "/app/tickets",      icon: Ticket,          label: "Raise Ticket" },
      { to: "/app/profile",      icon: UserCheck,       label: "My Profile" },
    ],
  },

  // ── Student ───────────────────────────────────────────────────────────────
  student: {
    greeting: "Your academic portal.",
    stats: (d) => [
      { icon: Clock,        label: "Pending Leaves",  value: d.pendingLeaves,  hint: "Awaiting approval" },
      { icon: Ticket,       label: "Open Tickets",    value: d.openTickets,    hint: "Support requests" },
      { icon: CheckCircle2, label: "Profile",         value: "Active",         hint: "Enrolled" },
      { icon: AlertTriangle,label: "Alerts",          value: d.complianceAlerts, hint: "Action needed", accent: true },
    ],
    shortcuts: [
      { to: "/app/profile",  icon: UserCheck,    label: "My Profile" },
      { to: "/app/leave",    icon: CalendarDays, label: "Apply Leave" },
      { to: "/app/tickets",  icon: Ticket,       label: "Raise Ticket" },
      { to: "/app/settings", icon: ShieldCheck,  label: "Settings" },
    ],
  },
};

function getRoleConfig(role: AppRole | null): RoleConfig {
  if (!role) return ROLE_CONFIG.student;
  if (["super_admin", "principal", "dean"].includes(role)) return ROLE_CONFIG.senior_admin;
  if (role === "hod")              return ROLE_CONFIG.hod;
  if (role === "iqac_coordinator") return ROLE_CONFIG.iqac_coordinator;
  if (role === "admin_staff")      return ROLE_CONFIG.admin_staff;
  if (role === "faculty")          return ROLE_CONFIG.faculty;
  return ROLE_CONFIG.student;
}

// ─── component ───────────────────────────────────────────────────────────────

function Dashboard() {
  const { user, profile, primaryRole } = useAuthState();
  const [data, setData]       = useState<any>({});
  const [deadlines, setDeadlines] = useState<any[]>([]);
  const [recentActivity, setRecentActivity] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);

  const config = getRoleConfig(primaryRole);

  useEffect(() => {
    if (!user) return;
    (async () => {
      setLoading(true);
      try {
        const isSeniorAdmin  = ["super_admin","principal","dean"].includes(primaryRole ?? "");
        const isHOD          = primaryRole === "hod";
        const isIQAC         = primaryRole === "iqac_coordinator";
        const isAdminStaff   = primaryRole === "admin_staff";
        const isFaculty      = primaryRole === "faculty";

        const [staffRes, leavesRes, ticketsRes, deadlinesRes, compRes] = await Promise.all([
          supabase.from("profiles").select("id").eq("status", "active"),
          isFaculty || primaryRole === "student"
            ? supabase.from("leave_requests").select("id,status").eq("faculty_id", user.id)
            : supabase.from("leave_requests").select("id,status").eq("status","Submitted"),
          isFaculty || primaryRole === "student"
            ? supabase.from("tickets").select("id,status").eq("faculty_id", user.id)
            : supabase.from("tickets").select("id,status").in("status",["Open","Assigned"]),
          supabase.from("compliance_deadlines").select("*").order("due_date",{ascending:true}).limit(4),
          supabase.from("compliance_deadlines").select("id").lte("due_date", new Date(Date.now()+45*86400000).toISOString()),
        ]);

        // Course files / assignments count
        let pendingDocs = 0, approvedDocs = 0, myAssignments = 0;
        if (isFaculty) {
          const { data: asgn } = await supabase.from("teaching_assignments").select("id").eq("faculty_id", user.id);
          myAssignments = (asgn ?? []).length;
          const { data: cfs } = await supabase.from("course_files").select("id,status,assignment_id");
          // only count cfs belonging to this faculty's assignments
          const myAids = new Set((asgn ?? []).map((a:any)=>a.id));
          const myCfs = (cfs??[]).filter((c:any)=>myAids.has(c.assignment_id));
          pendingDocs  = myCfs.filter((c:any)=>c.status==="Draft"||c.status==="Not Started").length;
          approvedDocs = myCfs.filter((c:any)=>c.status==="Approved").length;
        } else if (isHOD || isSeniorAdmin || isIQAC) {
          if (isHOD) {
            // B-11: HOD pending docs count scoped to their department only
            const { data: hodRoleRow } = await supabase
              .from("user_roles")
              .select("department_id")
              .eq("user_id", user.id)
              .eq("role", "hod")
              .limit(1)
              .maybeSingle();
            if (hodRoleRow?.department_id) {
              const { data: deptProfiles } = await supabase
                .from("profiles")
                .select("id")
                .eq("department_id", hodRoleRow.department_id);
              const deptFacultyIds = (deptProfiles ?? []).map((p: any) => p.id);
              if (deptFacultyIds.length > 0) {
                const { data: deptAsgn } = await supabase
                  .from("teaching_assignments")
                  .select("id")
                  .in("faculty_id", deptFacultyIds);
                const deptAsgnIds = (deptAsgn ?? []).map((a: any) => a.id);
                if (deptAsgnIds.length > 0) {
                  const { data: cfs } = await supabase
                    .from("course_files")
                    .select("id,status")
                    .in("assignment_id", deptAsgnIds);
                  pendingDocs  = (cfs ?? []).filter((c: any) => c.status === "Submitted" || c.status === "Draft").length;
                  approvedDocs = (cfs ?? []).filter((c: any) => c.status === "Approved").length;
                }
              }
            }
          } else {
            const { data: cfs } = await supabase.from("course_files").select("id,status");
            pendingDocs  = (cfs??[]).filter((c:any)=>c.status==="Submitted"||c.status==="Draft").length;
            approvedDocs = (cfs??[]).filter((c:any)=>c.status==="Approved").length;
          }
        }

        setData({
          totalStaff:       (staffRes.data ?? []).length,
          pendingLeaves:    (leavesRes.data ?? []).filter((l:any)=>l.status==="Submitted").length,
          openTickets:      (ticketsRes.data ?? []).length,
          complianceAlerts: (compRes.data ?? []).length,
          pendingDocs,
          approvedDocs,
          myAssignments,
        });
        setDeadlines(deadlinesRes.data ?? []);

        // Recent activity feed — role aware
        if (isFaculty) {
          const { data: cfs } = await supabase
            .from("course_files")
            .select("id,status,updated_at,teaching_assignments(courses(code,name))")
            .order("updated_at",{ascending:false}).limit(4);
          setRecentActivity((cfs??[]).map((c:any)=>({
            label: c.teaching_assignments?.courses?.name ?? "Course File",
            sub: `${c.teaching_assignments?.courses?.code} · Status: ${c.status}`,
            date: c.updated_at,
            status: c.status,
          })));
        } else if (isHOD || isSeniorAdmin) {
          const { data: lvs } = await supabase
            .from("leave_requests")
            .select("id,leave_type,status,created_at,profiles(full_name,department)")
            .order("created_at",{ascending:false}).limit(4);
          setRecentActivity((lvs??[]).map((l:any)=>({
            label: `${l.profiles?.full_name} — ${l.leave_type} Leave`,
            sub: l.profiles?.department,
            date: l.created_at,
            status: l.status,
          })));
        } else if (primaryRole === "student") {
          const { data: tkts } = await supabase
            .from("tickets")
            .select("id,subject,status,created_at")
            .eq("faculty_id", user.id)
            .order("created_at",{ascending:false}).limit(4);
          setRecentActivity((tkts??[]).map((t:any)=>({
            label: t.subject,
            sub: `Ticket`,
            date: t.created_at,
            status: t.status,
          })));
        }
      } catch (err) {
        console.error("Dashboard load error", err);
      } finally {
        setLoading(false);
      }
    })();
  }, [user, primaryRole]);

  if (loading || !user) {
    return (
      <div className="min-h-[70vh] flex items-center justify-center">
        <Loader2 className="w-6 h-6 animate-spin text-primary" />
      </div>
    );
  }

  const statCards = config.stats(data);

  return (
    <div className="p-8 lg:p-10 max-w-7xl mx-auto space-y-8">
      {/* Header */}
      <header className="flex items-start justify-between gap-6 flex-wrap">
        <div>
          <div className="text-xs uppercase tracking-[0.25em] text-gold font-semibold">
            {primaryRole ? ROLE_LABEL[primaryRole] + " Dashboard" : "Dashboard"}
          </div>
          <h1 className="font-display text-4xl text-foreground mt-1">
            Welcome, {profile?.full_name?.split(" ")[0] ?? "Colleague"}.
          </h1>
          <p className="text-muted-foreground text-sm mt-1">
            {config.greeting}
          </p>
        </div>
        <div className="hidden md:flex items-center gap-2 px-3 py-1.5 border border-gold/40 rounded-sm bg-card text-xs">
          <ShieldCheck className="w-3.5 h-3.5 text-gold" />
          <span className="font-mono tracking-wide">
            St. Peter's Engineering College · {primaryRole ? ROLE_LABEL[primaryRole] : ""}
          </span>
        </div>
      </header>

      {/* KPI stat cards */}
      <div className="grid md:grid-cols-2 lg:grid-cols-4 gap-4">
        {statCards.map((s, i) => (
          <div
            key={i}
            className={`p-5 border rounded-sm transition-all hover:scale-[1.01] ${
              s.accent ? "border-gold/50 bg-card shadow-soft" : "border-border bg-card"
            }`}
          >
            <div className="flex items-center justify-between">
              <div className="text-xs uppercase tracking-[0.15em] text-muted-foreground font-semibold">{s.label}</div>
              <s.icon className={`w-4 h-4 ${s.accent ? "text-gold" : "text-primary"}`} />
            </div>
            <div className="font-display text-4xl text-foreground mt-3 font-semibold">{s.value}</div>
            <div className="text-xs text-muted-foreground mt-1">{s.hint}</div>
          </div>
        ))}
      </div>

      {/* Quick nav shortcuts */}
      <div className="bg-card border border-border rounded-sm p-6 shadow-soft">
        <h2 className="font-display text-2xl mb-4 border-b border-border/40 pb-2">Quick Actions</h2>
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
          {config.shortcuts.map((s) => (
            <Link
              key={s.to}
              to={s.to}
              className="p-4 border border-border hover:border-primary/50 text-center rounded-sm transition-all hover:bg-parchment/10 flex flex-col items-center gap-2"
            >
              <s.icon className="w-6 h-6 text-primary" />
              <span className="text-xs font-bold text-foreground">{s.label}</span>
            </Link>
          ))}
        </div>
      </div>

      {/* Bottom two-col: activity + compliance */}
      <div className="grid lg:grid-cols-3 gap-6">
        {/* Recent activity */}
        <div className="lg:col-span-2 p-6 border border-border bg-card rounded-sm shadow-soft">
          <div className="flex items-center justify-between mb-4">
            <h2 className="font-display text-2xl text-foreground">Recent Activity</h2>
            <span className="text-xs text-muted-foreground uppercase tracking-[0.2em]">Latest updates</span>
          </div>
          <div className="divide-y divide-border/40">
            {recentActivity.length === 0 ? (
              <div className="py-8 text-center text-sm text-muted-foreground">No recent activity.</div>
            ) : (
              recentActivity.map((a, i) => (
                <div key={i} className="flex items-center justify-between py-3">
                  <div>
                    <div className="text-sm font-semibold text-foreground">{a.label}</div>
                    <div className="text-xs text-muted-foreground mt-0.5">
                      {a.sub} · {new Date(a.date).toLocaleDateString()}
                    </div>
                  </div>
                  <span className={`text-[10px] px-2 py-0.5 rounded-sm font-bold ${
                    ["Approved","Verified","Resolved"].includes(a.status)  ? "bg-green-100 text-green-800" :
                    ["Submitted","Open","Draft"].includes(a.status)         ? "bg-gold/20 text-gold-foreground" :
                    "bg-muted text-muted-foreground"
                  }`}>{a.status}</span>
                </div>
              ))
            )}
          </div>
        </div>

        {/* Compliance deadlines — only for roles that care */}
        {["super_admin","principal","dean","hod","iqac_coordinator"].includes(primaryRole ?? "") ? (
          <div className="p-6 border border-border bg-gradient-primary rounded-sm text-parchment shadow-soft flex flex-col">
            <div className="flex items-center gap-2 text-xs uppercase tracking-[0.2em] text-gold font-semibold">
              <CalendarClock className="w-3.5 h-3.5" /> Compliance
            </div>
            <h2 className="font-display text-2xl mt-2 mb-4">Upcoming Deadlines</h2>
            <div className="space-y-3 flex-1">
              {deadlines.length === 0 ? (
                <p className="text-parchment/60 text-sm">No upcoming deadlines.</p>
              ) : deadlines.map((d) => {
                const days = Math.ceil((new Date(d.due_date).getTime() - Date.now()) / 86400000);
                return (
                  <div key={d.id} className="flex items-start justify-between gap-3 pb-3 border-b border-parchment/10 last:border-0 last:pb-0">
                    <div>
                      <div className="text-sm font-semibold">{d.title}</div>
                      <div className="text-xs text-parchment/60 mt-0.5">{d.authority} · {new Date(d.due_date).toLocaleDateString()}</div>
                    </div>
                    <div className={`text-xs font-mono px-2 py-1 rounded-sm shrink-0 ${days < 60 ? "bg-gold text-gold-foreground" : "bg-parchment/10"}`}>
                      {days}d
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        ) : (
          /* For faculty/student: show a tips/info card instead */
          <div className="p-6 border border-border bg-card rounded-sm shadow-soft flex flex-col gap-4">
            <h2 className="font-display text-2xl text-foreground border-b border-border/40 pb-2">
              {primaryRole === "student" ? "Student Guide" : "Faculty Reminders"}
            </h2>
            <div className="space-y-3 text-sm text-muted-foreground">
              {primaryRole === "faculty" ? (
                <>
                  <p className="flex gap-2"><CheckCircle2 className="w-4 h-4 text-primary shrink-0 mt-0.5" /> Upload course file evidence for all assigned subjects each semester.</p>
                  <p className="flex gap-2"><CheckCircle2 className="w-4 h-4 text-primary shrink-0 mt-0.5" /> Declare &amp; lock your portfolio before the HOD review deadline.</p>
                  <p className="flex gap-2"><CheckCircle2 className="w-4 h-4 text-primary shrink-0 mt-0.5" /> Keep your profile qualifications and experience up to date.</p>
                  <p className="flex gap-2"><AlertTriangle className="w-4 h-4 text-gold shrink-0 mt-0.5" /> All leaves require an academic continuity plan.</p>
                </>
              ) : (
                <>
                  <p className="flex gap-2"><CheckCircle2 className="w-4 h-4 text-primary shrink-0 mt-0.5" /> Keep your profile updated with correct department information.</p>
                  <p className="flex gap-2"><CheckCircle2 className="w-4 h-4 text-primary shrink-0 mt-0.5" /> Use Support Tickets for any administrative queries.</p>
                  <p className="flex gap-2"><AlertTriangle className="w-4 h-4 text-gold shrink-0 mt-0.5" /> Leave requests must be submitted at least 2 days in advance.</p>
                </>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

export function StatusPill({ status }: { status: string }) {
  const map: Record<string, { label: string; cls: string }> = {
    draft: { label: "Draft", cls: "bg-muted text-muted-foreground" },
    pending_hod: { label: "Pending HOD", cls: "bg-gold/20 text-gold-foreground border border-gold/40" },
    pending_dean: { label: "Pending Dean", cls: "bg-gold/20 text-gold-foreground border border-gold/40" },
    pending_principal: { label: "Pending Principal", cls: "bg-gold/20 text-gold-foreground border border-gold/40" },
    approved: { label: "Approved", cls: "bg-primary/10 text-primary border border-primary/30" },
    locked: { label: "Locked", cls: "bg-primary text-primary-foreground" },
    rejected: { label: "Rejected", cls: "bg-destructive/10 text-destructive border border-destructive/30" },
  };
  const s = map[status] ?? { label: status, cls: "bg-muted" };
  return <span className={`text-xs px-2 py-0.5 rounded-sm font-medium ${s.cls}`}>{s.label}</span>;
}
