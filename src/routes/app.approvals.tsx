import { createFileRoute } from "@tanstack/react-router";
import { Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useAuthState, canApprove } from "@/hooks/useAuth";
import { reviewLeave } from "@/features/governance/governance.functions";
import { StatusPill } from "./app.index";
import { toast } from "sonner";
import { Check, X, ShieldAlert, Loader2, FileText, Users, LogOut } from "lucide-react";

export const Route = createFileRoute("/app/approvals")({
  component: ApprovalsPage,
});

type TabKey = "course_files" | "leave" | "exit";

function ApprovalsPage() {
  const { user, roles, primaryRole } = useAuthState();
  const [activeTab, setActiveTab] = useState<TabKey>("course_files");

  // Course files
  const [courseFiles, setCourseFiles] = useState<any[]>([]);
  const [loadingCF, setLoadingCF] = useState(true);

  // Leave requests
  const [leaveRequests, setLeaveRequests] = useState<any[]>([]);
  const [loadingLeave, setLoadingLeave] = useState(true);
  const [leaveActionBusy, setLeaveActionBusy] = useState<Record<string, "approve" | "reject" | null>>({});

  // Exit requests
  const [exitRequests, setExitRequests] = useState<any[]>([]);
  const [loadingExit, setLoadingExit] = useState(true);
  const [exitTableMissing, setExitTableMissing] = useState(false);

  // HOD department id
  const [hodDeptId, setHodDeptId] = useState<string | null>(null);

  // Fetch HOD dept id once user is available
  useEffect(() => {
    if (!user) return;
    if (!roles.includes("hod")) return;
    supabase
      .from("user_roles")
      .select("department_id")
      .eq("user_id", user.id)
      .eq("role", "hod")
      .limit(1)
      .maybeSingle()
      .then(({ data }) => setHodDeptId(data?.department_id ?? null));
  }, [user, roles]);

  const loadCourseFiles = async () => {
    setLoadingCF(true);
    const { data, error } = await supabase
      .from("course_files")
      .select(
        "id, status, submitted_at, teaching_assignments(faculty_id, courses(name, code), profiles(full_name, email, department_id))"
      )
      .eq("status", "Submitted")
      .order("submitted_at", { ascending: true });

    if (error) { setLoadingCF(false); return; }

    let rows = data ?? [];
    // HOD: filter to their department only
    if (roles.includes("hod") && hodDeptId) {
      rows = rows.filter(
        (cf: any) => cf.teaching_assignments?.profiles?.department_id === hodDeptId
      );
    }
    setCourseFiles(rows);
    setLoadingCF(false);
  };

  const loadLeaveRequests = async () => {
    setLoadingLeave(true);
    const { data, error } = await supabase
      .from("leave_requests")
      .select(
        "id, faculty_id, leave_type, from_date, to_date, total_days, status, reason, profiles(full_name, email, department_id)"
      )
      .eq("status", "Submitted")
      .order("created_at", { ascending: true });

    if (error) { setLoadingLeave(false); return; }

    let rows = data ?? [];
    // HOD: filter by their department
    if (roles.includes("hod") && hodDeptId) {
      rows = rows.filter((lr: any) => lr.profiles?.department_id === hodDeptId);
    }
    setLeaveRequests(rows);
    setLoadingLeave(false);
  };

  const loadExitRequests = async () => {
    setLoadingExit(true);
    const { data, error } = await supabase
      .from("exit_requests")
      .select(
        "id, faculty_id, request_type, proposed_last_working_date, status, profiles(full_name, email)"
      )
      .in("status", ["Submitted", "Recommended"])
      .order("created_at", { ascending: true });

    if (error) {
      // Table may not exist yet; degrade gracefully
      setExitTableMissing(true);
      setLoadingExit(false);
      return;
    }
    setExitRequests(data ?? []);
    setLoadingExit(false);
  };

  // Load all three datasets on mount and when hodDeptId resolves
  useEffect(() => {
    loadCourseFiles();
    loadLeaveRequests();
    loadExitRequests();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hodDeptId]);

  const handleLeaveAction = async (leave: any, action: "approve" | "reject") => {
    setLeaveActionBusy((prev) => ({ ...prev, [leave.id]: action }));
    try {
      await reviewLeave({ data: { leaveId: leave.id, action } });
      toast.success(`Leave request ${action}d`);
      loadLeaveRequests();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : `Failed to ${action} leave`);
    } finally {
      setLeaveActionBusy((prev) => ({ ...prev, [leave.id]: null }));
    }
  };

  const tabs: { key: TabKey; label: string; icon: React.ReactNode; count: number }[] = [
    { key: "course_files", label: "Course Files", icon: <FileText className="w-4 h-4" />, count: courseFiles.length },
    { key: "leave", label: "Leave Requests", icon: <Users className="w-4 h-4" />, count: leaveRequests.length },
    { key: "exit", label: "Exit Requests", icon: <LogOut className="w-4 h-4" />, count: exitRequests.length },
  ];

  const allowed = canApprove(roles);

  return (
    <div className="p-8 max-w-7xl">
      <div className="text-xs uppercase tracking-[0.25em] text-gold font-semibold">Workflow</div>
      <h1 className="font-display text-4xl text-foreground mt-1">Approvals</h1>
      <p className="text-muted-foreground text-sm mt-1 mb-8">
        {allowed
          ? "Review and act on pending approval requests."
          : "You do not have approval authority. View only."}
      </p>

      {!allowed && (
        <div className="mb-6 p-4 border border-gold/40 bg-gold/10 rounded-sm flex items-start gap-3">
          <ShieldAlert className="w-4 h-4 text-gold shrink-0 mt-0.5" />
          <div className="text-sm text-foreground/80">
            Approval actions are restricted to HOD, Dean, Principal, and Super Admin roles.
          </div>
        </div>
      )}

      {/* Tab bar */}
      <div className="flex gap-1 border-b border-border mb-6">
        {tabs.map((tab) => (
          <button
            key={tab.key}
            onClick={() => setActiveTab(tab.key)}
            className={`inline-flex items-center gap-2 px-4 py-2.5 text-sm font-medium border-b-2 transition-all -mb-px ${
              activeTab === tab.key
                ? "border-primary text-primary"
                : "border-transparent text-muted-foreground hover:text-foreground hover:border-border"
            }`}
          >
            {tab.icon}
            {tab.label}
            {tab.count > 0 && (
              <span
                className={`inline-flex items-center justify-center min-w-[1.25rem] h-5 px-1.5 rounded-full text-xs font-semibold ${
                  activeTab === tab.key
                    ? "bg-primary text-primary-foreground"
                    : "bg-muted text-muted-foreground"
                }`}
              >
                {tab.count}
              </span>
            )}
          </button>
        ))}
      </div>

      {/* Tab 1 — Course Files */}
      {activeTab === "course_files" && (
        <div className="space-y-3">
          {loadingCF ? (
            <div className="py-16 flex items-center justify-center">
              <Loader2 className="w-5 h-5 animate-spin text-primary" />
            </div>
          ) : courseFiles.length === 0 ? (
            <EmptyState message="No course files awaiting review." />
          ) : (
            courseFiles.map((cf) => {
              const ta = cf.teaching_assignments;
              const facultyName = ta?.profiles?.full_name ?? "—";
              const courseName = ta?.courses?.name ?? "—";
              const courseCode = ta?.courses?.code ?? "";
              return (
                <div
                  key={cf.id}
                  className="p-5 border border-border bg-card rounded-sm flex items-center justify-between gap-4"
                >
                  <div>
                    <div className="font-medium text-foreground">{facultyName}</div>
                    <div className="text-sm text-muted-foreground mt-0.5">
                      {courseName}
                      {courseCode ? ` (${courseCode})` : ""}
                    </div>
                    <div className="text-xs text-muted-foreground mt-1">
                      Submitted: {cf.submitted_at ? new Date(cf.submitted_at).toLocaleDateString() : "—"}
                    </div>
                  </div>
                  <Link
                    to="/app/course-files"
                    className="inline-flex items-center gap-1.5 px-3 py-2 bg-primary text-primary-foreground rounded-sm text-sm hover:bg-primary/90 transition-all"
                  >
                    <FileText className="w-3.5 h-3.5" /> Review
                  </Link>
                </div>
              );
            })
          )}
        </div>
      )}

      {/* Tab 2 — Leave Requests */}
      {activeTab === "leave" && (
        <div className="space-y-3">
          {loadingLeave ? (
            <div className="py-16 flex items-center justify-center">
              <Loader2 className="w-5 h-5 animate-spin text-primary" />
            </div>
          ) : leaveRequests.length === 0 ? (
            <EmptyState message="No leave requests awaiting review." />
          ) : (
            leaveRequests.map((leave) => {
              const busy = leaveActionBusy[leave.id];
              const facultyName = leave.profiles?.full_name ?? "—";
              return (
                <div
                  key={leave.id}
                  className="p-5 border border-border bg-card rounded-sm flex items-start justify-between gap-4"
                >
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-3 flex-wrap">
                      <span className="font-medium text-foreground">{facultyName}</span>
                      <StatusPill status={leave.status} />
                      <span className="text-xs font-semibold uppercase tracking-wide text-gold bg-gold/10 px-2 py-0.5 rounded-sm">
                        {leave.leave_type}
                      </span>
                    </div>
                    <div className="text-sm text-muted-foreground mt-1">
                      {new Date(leave.from_date).toLocaleDateString()} –{" "}
                      {new Date(leave.to_date).toLocaleDateString()}
                      <span className="ml-2 text-xs">({leave.total_days} day{leave.total_days !== 1 ? "s" : ""})</span>
                    </div>
                    {leave.reason && (
                      <div className="text-xs text-muted-foreground mt-1 line-clamp-2 max-w-xl">
                        {leave.reason}
                      </div>
                    )}
                  </div>
                  {allowed && (
                    <div className="flex gap-2 shrink-0">
                      <button
                        onClick={() => handleLeaveAction(leave, "approve")}
                        disabled={busy !== undefined && busy !== null}
                        className="inline-flex items-center gap-1.5 px-3 py-2 bg-primary text-primary-foreground rounded-sm text-sm disabled:opacity-60 hover:bg-primary/90 transition-all"
                      >
                        {busy === "approve" ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <Check className="w-3.5 h-3.5" />
                        )}
                        Approve
                      </button>
                      <button
                        onClick={() => handleLeaveAction(leave, "reject")}
                        disabled={busy !== undefined && busy !== null}
                        className="inline-flex items-center gap-1.5 px-3 py-2 border border-destructive/40 text-destructive rounded-sm text-sm disabled:opacity-60 hover:bg-destructive/10 transition-all"
                      >
                        {busy === "reject" ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <X className="w-3.5 h-3.5" />
                        )}
                        Reject
                      </button>
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      )}

      {/* Tab 3 — Exit Requests */}
      {activeTab === "exit" && (
        <div className="space-y-3">
          {loadingExit ? (
            <div className="py-16 flex items-center justify-center">
              <Loader2 className="w-5 h-5 animate-spin text-primary" />
            </div>
          ) : exitTableMissing || exitRequests.length === 0 ? (
            <EmptyState message="No exit requests pending." />
          ) : (
            exitRequests.map((er) => {
              const facultyName = er.profiles?.full_name ?? "—";
              return (
                <div
                  key={er.id}
                  className="p-5 border border-border bg-card rounded-sm flex items-center justify-between gap-4"
                >
                  <div>
                    <div className="font-medium text-foreground">{facultyName}</div>
                    <div className="text-sm text-muted-foreground mt-0.5 capitalize">
                      {er.request_type?.replace("_", " ") ?? "—"}
                    </div>
                    {er.proposed_last_working_date && (
                      <div className="text-xs text-muted-foreground mt-1">
                        Proposed last date:{" "}
                        {new Date(er.proposed_last_working_date).toLocaleDateString()}
                      </div>
                    )}
                  </div>
                  <StatusPill status={er.status} />
                </div>
              );
            })
          )}
        </div>
      )}
    </div>
  );
}

function EmptyState({ message }: { message: string }) {
  return (
    <div className="p-12 text-center text-muted-foreground border border-border bg-card rounded-sm">
      {message}
    </div>
  );
}
