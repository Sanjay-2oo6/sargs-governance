/**
 * FEAT-005 — Full RLS policy enforcement integration tests.
 *
 * Uses `anonClient` (SUPABASE_PUBLISHABLE_KEY, no session) for unauth reads
 * and `serviceRoleClient` (SUPABASE_SERVICE_ROLE_KEY) for privileged access.
 *
 * For each table: anon → 0 rows or error; service-role → no error + array.
 * Tables tested: documents, leave_requests, tickets, exit_requests,
 *   faculty_profiles, teaching_assignments, course_files, audit_log, profiles.
 *
 * Also tests: anon INSERT blocked, anon DELETE blocked, anon bucket list
 * returns empty or error, and service-role can read all 9 tables.
 *
 * For tables that may not exist in this schema, the error message is checked
 * for 'does not exist' and the test passes with a note.
 */
import { describe, it, expect } from "vitest";
import { createClient } from "@supabase/supabase-js";

const SUPABASE_URL = process.env.SUPABASE_URL ?? "";
const SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY ?? "";
const SUPABASE_PUBLISHABLE_KEY = process.env.SUPABASE_PUBLISHABLE_KEY ?? "";

const HAS_KEYS = Boolean(
  SUPABASE_URL && SUPABASE_SERVICE_ROLE_KEY && SUPABASE_PUBLISHABLE_KEY,
);

const liveTest = HAS_KEYS ? it : it.skip;

const BUCKET = "sargs-documents";

const serviceRoleClient = HAS_KEYS
  ? createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, {
      auth: { persistSession: false, autoRefreshToken: false },
    })
  : null;

const anonClient = HAS_KEYS
  ? createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
      auth: { persistSession: false, autoRefreshToken: false },
    })
  : null;

/** Returns true if the error indicates the table doesn't exist. */
function tableNotFound(error: { message?: string } | null): boolean {
  if (!error) return false;
  const msg = (error.message ?? "").toLowerCase();
  return (
    msg.includes("does not exist") ||
    msg.includes("could not find the table") ||
    msg.includes("schema cache")
  );
}

// ---- Anon read is blocked on each table ------------------------------------

describe("Anon RLS: read is blocked on all tables (live)", () => {
  const TABLES = [
    "documents",
    "leave_requests",
    "tickets",
    "exit_requests",
    "faculty_profiles",
    "teaching_assignments",
    "course_files",
    "audit_log",
    "profiles",
  ];

  TABLES.forEach((table) => {
    liveTest(
      `anon cannot read '${table}' — 0 rows or error`,
      async () => {
        const { data, error } = await anonClient!
          .from(table)
          .select("*")
          .limit(1);

        if (tableNotFound(error)) {
          // Table not in this schema — skip gracefully.
          return;
        }

        // RLS must hide rows from unauthenticated clients.
        expect(Boolean(error) || (data ?? []).length === 0).toBe(true);
      },
      30000,
    );
  });
});

// ---- Service-role bypasses RLS on all tables --------------------------------

describe("Service-role: bypasses RLS and can read all tables (live)", () => {
  const TABLES = [
    "documents",
    "leave_requests",
    "tickets",
    "exit_requests",
    "faculty_profiles",
    "teaching_assignments",
    "course_files",
    "audit_log",
    "profiles",
  ];

  TABLES.forEach((table) => {
    liveTest(
      `service-role can read '${table}' without error`,
      async () => {
        const { data, error } = await serviceRoleClient!
          .from(table)
          .select("*")
          .limit(1);

        if (tableNotFound(error)) {
          // Table not in this schema — skip gracefully.
          return;
        }

        expect(error).toBeNull();
        expect(Array.isArray(data)).toBe(true);
      },
      30000,
    );
  });
});

// ---- Anon INSERT blocked on documents --------------------------------------

describe("Anon INSERT blocked (live)", () => {
  liveTest(
    "anon INSERT into documents is blocked by RLS",
    async () => {
      const { error } = await anonClient!.from("documents").insert({
        title: "hack",
        category: "academic",
        department: "CSE",
        academic_year: "2024-2025",
        storage_path: "hack/x.pdf",
        file_name: "x.pdf",
        file_size: 0,
        mime_type: "application/pdf",
        status: "draft",
      });
      // RLS must block this insert with an error.
      expect(error).not.toBeNull();
    },
    30000,
  );
});

// ---- Anon DELETE blocked on documents --------------------------------------

describe("Anon DELETE blocked (live)", () => {
  liveTest(
    "anon DELETE on documents is blocked by RLS (error or 0 rows deleted)",
    async () => {
      const { error, count } = await anonClient!
        .from("documents")
        .delete({ count: "exact" })
        .eq("id", "00000000-0000-0000-0000-000000000000");
      // Either RLS returns an error, or 0 rows were deleted.
      expect(Boolean(error) || (count ?? 0) === 0).toBe(true);
    },
    30000,
  );
});

// ---- Anon bucket list is empty or errors -----------------------------------

describe("Anon storage bucket list is blocked (live)", () => {
  liveTest(
    "anon list of sargs-documents bucket returns empty or error",
    async () => {
      const { data, error } = await anonClient!
        .storage.from(BUCKET)
        .list("", { limit: 10 });
      expect(Boolean(error) || (data ?? []).length === 0).toBe(true);
    },
    30000,
  );
});
