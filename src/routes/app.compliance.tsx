import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useAuthState } from "@/hooks/useAuth";
import { CalendarClock, ShieldOff, Loader2 } from "lucide-react";

export const Route = createFileRoute("/app/compliance")({
  component: CompliancePage,
});

const ALLOWED_ROLES = ["hod", "iqac_coordinator", "dean", "principal", "super_admin"] as const;

function CompliancePage() {
  const { roles, loading: authLoading } = useAuthState();
  const [items, setItems] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);

  const isAuthorized = roles.some((r) => (ALLOWED_ROLES as readonly string[]).includes(r));

  useEffect(() => {
    if (authLoading) return;
    if (!isAuthorized) { setLoading(false); return; }

    supabase
      .from("compliance_deadlines")
      .select("*")
      .order("due_date", { ascending: true })
      .then(({ data }) => {
        setItems(data ?? []);
        setLoading(false);
      });
  }, [authLoading, isAuthorized]);

  if (authLoading || loading) {
    return (
      <div className="flex items-center justify-center h-64">
        <Loader2 className="w-6 h-6 animate-spin text-gold" />
      </div>
    );
  }

  if (!isAuthorized) {
    return (
      <div className="p-8 max-w-xl flex flex-col items-center justify-center h-64 gap-3 text-center">
        <ShieldOff className="w-10 h-10 text-muted-foreground" />
        <h2 className="font-display text-2xl text-foreground">Access Denied</h2>
        <p className="text-sm text-muted-foreground">You do not have permission to view compliance deadlines.</p>
      </div>
    );
  }

  const now = Date.now();
  const withDays = items.map((it) => ({
    ...it,
    days: Math.ceil((new Date(it.due_date).getTime() - now) / 86400000),
  }));

  const total = withDays.length;
  const overdue = withDays.filter((it) => it.days < 0).length;
  const upcoming = withDays.filter((it) => it.days >= 0 && it.days <= 45).length;
  const onTrack = withDays.filter((it) => it.days > 45).length;

  function dayColor(days: number) {
    if (days < 0 || days < 30) return "text-red-500";
    if (days < 90) return "text-amber-500";
    return "text-green-600";
  }

  function cardBorder(days: number) {
    if (days < 0 || days < 30) return "border-red-500/40 bg-red-500/5";
    if (days < 90) return "border-amber-500/40 bg-amber-500/5";
    return "border-border bg-card";
  }

  return (
    <div className="p-8 max-w-5xl">
      <div className="text-xs uppercase tracking-[0.25em] text-gold font-semibold">Compliance</div>
      <h1 className="font-display text-4xl text-foreground mt-1">Deadlines & Submissions</h1>
      <p className="text-muted-foreground text-sm mt-1 mb-8">NAAC, NBA, AICTE, and JNTU compliance windows tracked in one place.</p>

      {/* Stats row */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4 mb-8">
        {[
          { label: "Total", value: total, className: "text-foreground" },
          { label: "Overdue", value: overdue, className: "text-red-500" },
          { label: "Upcoming (45 days)", value: upcoming, className: "text-amber-500" },
          { label: "On Track", value: onTrack, className: "text-green-600" },
        ].map((stat) => (
          <div key={stat.label} className="p-4 border border-border bg-card rounded-sm text-center">
            <div className={`font-display text-3xl ${stat.className}`}>{stat.value}</div>
            <div className="text-xs text-muted-foreground mt-1 uppercase tracking-[0.1em]">{stat.label}</div>
          </div>
        ))}
      </div>

      {withDays.length === 0 ? (
        <div className="py-16 text-center text-sm text-muted-foreground border border-border bg-card rounded-sm">
          No compliance deadlines configured yet.
        </div>
      ) : (
        <div className="space-y-3">
          {withDays.map((it) => (
            <div
              key={it.id}
              className={`p-5 border rounded-sm flex items-center justify-between gap-4 ${cardBorder(it.days)}`}
            >
              <div className="flex items-start gap-4">
                <div className="w-10 h-10 rounded-sm bg-gradient-primary flex items-center justify-center shrink-0">
                  <CalendarClock className="w-4 h-4 text-gold" />
                </div>
                <div>
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-display text-xl text-foreground">{it.title}</span>
                    {it.authority && (
                      <span className="text-xs px-2 py-0.5 bg-gold/10 text-gold border border-gold/30 rounded-sm font-semibold">
                        {it.authority}
                      </span>
                    )}
                  </div>
                  {(it.description ?? it.notes ?? "") && (
                    <p className="text-xs text-muted-foreground mt-1 max-w-xl">
                      {it.description ?? it.notes ?? ""}
                    </p>
                  )}
                </div>
              </div>
              <div className="text-right shrink-0">
                <div className="text-xs uppercase tracking-[0.15em] text-muted-foreground">Due</div>
                <div className="font-display text-lg text-foreground">
                  {new Date(it.due_date).toLocaleDateString()}
                </div>
                <div className={`text-xs font-mono mt-1 font-semibold ${dayColor(it.days)}`}>
                  {it.days < 0 ? `${Math.abs(it.days)} days overdue` : `${it.days} days left`}
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
