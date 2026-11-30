import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useAuthState, ROLE_LABEL, type AppRole } from "@/hooks/useAuth";
import { ShieldOff, Loader2, Users } from "lucide-react";

export const Route = createFileRoute("/app/team")({
  component: TeamPage,
});

interface TeamMember {
  id: string;
  full_name: string | null;
  email: string | null;
  department: string | null;
  department_id: string | null;
  status: string | null;
  designation: string | null;
  employment_type: string | null;
  faculty_status: string | null;
  roles: AppRole[];
}

function statusBadge(status: string | null) {
  switch (status) {
    case "active":
      return "bg-green-500/10 text-green-700 border-green-500/30";
    case "invited":
      return "bg-gray-500/10 text-gray-500 border-gray-400/30";
    case "inactive":
      return "bg-red-500/10 text-red-600 border-red-400/30";
    default:
      return "bg-gray-500/10 text-gray-500 border-gray-400/30";
  }
}

function TeamPage() {
  const { user, roles: myRoles, loading: authLoading } = useAuthState();
  const [people, setPeople] = useState<TeamMember[]>([]);
  const [loading, setLoading] = useState(true);

  const primaryRole = myRoles[0] ?? null;
  const isAdmin = myRoles.some((r) =>
    (["super_admin", "principal", "dean"] as string[]).includes(r)
  );
  const isHod = myRoles.includes("hod");

  useEffect(() => {
    if (authLoading) return;
    if (!user) { setLoading(false); return; }

    (async () => {
      let profileQuery = supabase
        .from("profiles")
        .select("id, full_name, email, department, department_id, status, faculty_profiles(designation, employment_type, status)");

      if (isHod && !isAdmin) {
        // Get HOD's department_id
        const { data: hodRole } = await supabase
          .from("user_roles")
          .select("department_id")
          .eq("user_id", user.id)
          .eq("role", "hod")
          .maybeSingle();

        const hodDeptId = (hodRole as any)?.department_id ?? null;
        if (hodDeptId) {
          profileQuery = profileQuery.eq("department_id", hodDeptId);
        }
      } else if (isAdmin) {
        profileQuery = profileQuery.eq("status", "active");
      }

      const { data: profilesData } = await profileQuery;
      const profiles = (profilesData ?? []) as any[];

      // Fetch roles for all fetched users
      const ids = profiles.map((p) => p.id);
      let rolesByUser = new Map<string, AppRole[]>();

      if (ids.length > 0) {
        const { data: roleRows } = await supabase
          .from("user_roles")
          .select("user_id, role")
          .in("user_id", ids);

        (roleRows ?? []).forEach((r: any) => {
          const arr = rolesByUser.get(r.user_id) ?? [];
          arr.push(r.role as AppRole);
          rolesByUser.set(r.user_id, arr);
        });
      }

      const mapped: TeamMember[] = profiles.map((p) => {
        const fp = Array.isArray(p.faculty_profiles)
          ? p.faculty_profiles[0]
          : p.faculty_profiles;
        return {
          id: p.id,
          full_name: p.full_name,
          email: p.email,
          department: p.department,
          department_id: p.department_id,
          status: p.status,
          designation: fp?.designation ?? null,
          employment_type: fp?.employment_type ?? null,
          faculty_status: fp?.status ?? null,
          roles: rolesByUser.get(p.id) ?? [],
        };
      });

      setPeople(mapped);
      setLoading(false);
    })();
  }, [authLoading, user, isAdmin, isHod]);

  if (authLoading || loading) {
    return (
      <div className="flex items-center justify-center h-64">
        <Loader2 className="w-6 h-6 animate-spin text-gold" />
      </div>
    );
  }

  if (!user) {
    return (
      <div className="p-8 max-w-xl flex flex-col items-center justify-center h-64 gap-3 text-center">
        <ShieldOff className="w-10 h-10 text-muted-foreground" />
        <h2 className="font-display text-2xl text-foreground">Access Denied</h2>
        <p className="text-sm text-muted-foreground">You must be signed in to view the team.</p>
      </div>
    );
  }

  return (
    <div className="p-8 max-w-6xl">
      <div className="text-xs uppercase tracking-[0.25em] text-gold font-semibold">Institution</div>
      <div className="flex items-center gap-3 mt-1 mb-1">
        <h1 className="font-display text-4xl text-foreground">Team</h1>
        <span className="flex items-center gap-1.5 text-sm text-muted-foreground">
          <Users className="w-4 h-4" />
          {people.length} {people.length === 1 ? "Member" : "Members"}
        </span>
      </div>
      <p className="text-muted-foreground text-sm mb-8">Registered members across the institution.</p>

      {people.length === 0 ? (
        <div className="py-16 text-center text-sm text-muted-foreground border border-border bg-card rounded-sm">
          No team members found.
        </div>
      ) : (
        <div className="grid md:grid-cols-2 gap-4">
          {people.map((p) => (
            <div key={p.id} className="p-5 border border-border bg-card rounded-sm flex items-start gap-4 shadow-soft">
              <div className="w-12 h-12 rounded-sm bg-gradient-primary flex items-center justify-center shrink-0">
                <span className="text-gold font-display text-lg">{(p.full_name ?? "?").charAt(0).toUpperCase()}</span>
              </div>
              <div className="min-w-0 flex-1">
                <div className="font-display text-xl text-foreground truncate">{p.full_name ?? "—"}</div>
                <div className="text-xs text-muted-foreground truncate">{p.email ?? "—"}</div>
                {p.designation && (
                  <div className="text-xs text-primary mt-0.5">{p.designation}</div>
                )}
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {p.roles.map((r) => (
                    <span key={r} className="text-xs px-2 py-0.5 bg-primary/10 text-primary border border-primary/20 rounded-sm">
                      {ROLE_LABEL[r]}
                    </span>
                  ))}
                  {p.department && (
                    <span className="text-xs px-2 py-0.5 bg-gold/10 text-gold border border-gold/30 rounded-sm">
                      {p.department}
                    </span>
                  )}
                  {p.employment_type && (
                    <span className="text-xs px-2 py-0.5 bg-muted text-muted-foreground border border-border rounded-sm">
                      {p.employment_type}
                    </span>
                  )}
                  {p.status && (
                    <span className={`text-xs px-2 py-0.5 border rounded-sm capitalize ${statusBadge(p.status)}`}>
                      {p.status}
                    </span>
                  )}
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
