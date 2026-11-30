import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState, useMemo } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useAuthState } from "@/hooks/useAuth";
import { ShieldOff, Loader2 } from "lucide-react";

export const Route = createFileRoute("/app/audit")({
  component: AuditPage,
});

const ALLOWED_ROLES = ["super_admin", "principal", "dean"] as const;

interface AuditRow {
  id: string;
  actor_id: string;
  action: string;
  entity_type: string;
  entity_id: string | null;
  metadata: unknown;
  created_at: string;
  actor_name?: string;
}

function AuditPage() {
  const { roles, loading: authLoading } = useAuthState();
  const [rows, setRows] = useState<AuditRow[]>([]);
  const [loading, setLoading] = useState(true);

  // Filters
  const [actionFilter, setActionFilter] = useState("");
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");

  const isAuthorized = roles.some((r) => (ALLOWED_ROLES as readonly string[]).includes(r));

  useEffect(() => {
    if (authLoading) return;
    if (!isAuthorized) { setLoading(false); return; }

    (async () => {
      // Try join first
      const { data: joinData, error: joinError } = await supabase
        .from("audit_log")
        .select("id, actor_id, action, entity_type, entity_id, metadata, created_at, profiles!audit_log_actor_id_fkey(full_name)")
        .order("created_at", { ascending: false })
        .limit(500);

      if (!joinError && joinData) {
        const mapped: AuditRow[] = (joinData as any[]).map((r) => ({
          id: r.id,
          actor_id: r.actor_id,
          action: r.action,
          entity_type: r.entity_type,
          entity_id: r.entity_id,
          metadata: r.metadata,
          created_at: r.created_at,
          actor_name: r.profiles?.full_name ?? undefined,
        }));
        setRows(mapped);
        setLoading(false);
        return;
      }

      // Fallback: no join
      const { data: rawData } = await supabase
        .from("audit_log")
        .select("id, actor_id, action, entity_type, entity_id, metadata, created_at")
        .order("created_at", { ascending: false })
        .limit(500);

      const base: AuditRow[] = (rawData ?? []) as AuditRow[];

      // Fetch distinct profiles
      const actorIds = [...new Set(base.map((r) => r.actor_id).filter(Boolean))];
      if (actorIds.length > 0) {
        const { data: profileData } = await supabase
          .from("profiles")
          .select("id, full_name")
          .in("id", actorIds);
        const nameMap = new Map<string, string>((profileData ?? []).map((p: any) => [p.id, p.full_name]));
        setRows(base.map((r) => ({ ...r, actor_name: nameMap.get(r.actor_id) })));
      } else {
        setRows(base);
      }
      setLoading(false);
    })();
  }, [authLoading, isAuthorized]);

  const distinctActions = useMemo(() => {
    const set = new Set(rows.map((r) => r.action).filter(Boolean));
    return Array.from(set).sort();
  }, [rows]);

  const filtered = useMemo(() => {
    return rows.filter((r) => {
      if (actionFilter && r.action !== actionFilter) return false;
      if (fromDate && r.created_at < fromDate) return false;
      if (toDate && r.created_at > toDate + "T23:59:59") return false;
      return true;
    });
  }, [rows, actionFilter, fromDate, toDate]);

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
        <p className="text-sm text-muted-foreground">You do not have permission to view the audit log.</p>
      </div>
    );
  }

  function truncate(str: string, n: number) {
    return str.length > n ? str.slice(0, n) + "…" : str;
  }

  function actorLabel(row: AuditRow) {
    if (row.actor_name) return row.actor_name;
    return row.actor_id ? row.actor_id.slice(0, 8) + "…" : "—";
  }

  return (
    <div className="p-8 max-w-6xl">
      <div className="text-xs uppercase tracking-[0.25em] text-gold font-semibold">Traceability</div>
      <h1 className="font-display text-4xl text-foreground mt-1">Audit Log</h1>
      <p className="text-muted-foreground text-sm mt-1 mb-8">Immutable record of every action taken on every document.</p>

      {/* Filter bar */}
      <div className="flex flex-wrap gap-3 mb-4">
        <select
          className="border border-border bg-card text-sm rounded-sm px-3 py-1.5 text-foreground focus:outline-none focus:ring-1 focus:ring-gold/40"
          value={actionFilter}
          onChange={(e) => setActionFilter(e.target.value)}
        >
          <option value="">All Actions</option>
          {distinctActions.map((a) => (
            <option key={a} value={a}>{a}</option>
          ))}
        </select>
        <div className="flex items-center gap-2">
          <label className="text-xs text-muted-foreground uppercase tracking-[0.1em]">From</label>
          <input
            type="date"
            className="border border-border bg-card text-sm rounded-sm px-3 py-1.5 text-foreground focus:outline-none focus:ring-1 focus:ring-gold/40"
            value={fromDate}
            onChange={(e) => setFromDate(e.target.value)}
          />
        </div>
        <div className="flex items-center gap-2">
          <label className="text-xs text-muted-foreground uppercase tracking-[0.1em]">To</label>
          <input
            type="date"
            className="border border-border bg-card text-sm rounded-sm px-3 py-1.5 text-foreground focus:outline-none focus:ring-1 focus:ring-gold/40"
            value={toDate}
            onChange={(e) => setToDate(e.target.value)}
          />
        </div>
        {(actionFilter || fromDate || toDate) && (
          <button
            className="text-xs text-muted-foreground underline underline-offset-2 hover:text-foreground"
            onClick={() => { setActionFilter(""); setFromDate(""); setToDate(""); }}
          >
            Clear filters
          </button>
        )}
      </div>

      <div className="border border-border bg-card rounded-sm overflow-hidden">
        {filtered.length === 0 ? (
          <div className="py-16 text-center text-sm text-muted-foreground">
            {rows.length === 0 ? "No audit events recorded yet." : "No results match the selected filters."}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-parchment border-b border-border">
                <tr className="text-left text-xs uppercase tracking-[0.12em] text-muted-foreground">
                  <th className="px-4 py-3 font-medium">Timestamp</th>
                  <th className="px-4 py-3 font-medium">Actor</th>
                  <th className="px-4 py-3 font-medium">Action</th>
                  <th className="px-4 py-3 font-medium">Entity Type</th>
                  <th className="px-4 py-3 font-medium">Details</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((r) => (
                  <tr key={r.id} className="border-b border-border/60 last:border-0 hover:bg-parchment/40 transition-colors">
                    <td className="px-4 py-2.5 font-mono text-xs text-muted-foreground whitespace-nowrap">
                      {new Date(r.created_at).toLocaleString()}
                    </td>
                    <td className="px-4 py-2.5 text-xs text-foreground">
                      {actorLabel(r)}
                    </td>
                    <td className="px-4 py-2.5">
                      <code className="text-xs bg-muted px-2 py-0.5 rounded-sm">{r.action}</code>
                    </td>
                    <td className="px-4 py-2.5 text-xs text-muted-foreground">{r.entity_type}</td>
                    <td className="px-4 py-2.5 text-xs text-muted-foreground font-mono">
                      {truncate(JSON.stringify(r.metadata ?? {}), 80)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
      <p className="text-xs text-muted-foreground mt-2">Showing {filtered.length} of {rows.length} events.</p>
    </div>
  );
}
