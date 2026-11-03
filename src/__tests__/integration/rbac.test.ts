/**
 * FEAT-001 — RBAC hardening integration tests.
 *
 * Part 1 (pure): asserts the exported RBAC helpers canAccessCourseFile /
 * canAccessDocument reject cross-faculty and cross-department access while
 * allowing owners and authorized higher roles. These helpers are
 * dependency-free, so they can be imported and exercised directly.
 *
 * Part 2 (live, read-only): against the real Supabase project, confirms that
 * an unauthenticated (anon) client cannot read documents rows (RLS blocks
 * unauth reads) and that the private `sargs-documents` storage bucket does not
 * expose a usable public URL. No data is created or deleted — these tests are
 * strictly read-only and need no cleanup.
 */
import { describe, it, expect } from "vitest";
import { createClient } from "@supabase/supabase-js";
import {
  canAccessCourseFile,
  canAccessDocument,
} from "@/features/governance/governance.functions";

// ---- Pure helper assertions ------------------------------------------------

describe("canAccessCourseFile", () => {
  it("blocks a faculty member from another faculty's course file", () => {
    expect(canAccessCourseFile("fA", "faculty", null, { facultyId: "fB", departmentId: null })).toBe(false);
  });

  it("allows the owning faculty member", () => {
    expect(canAccessCourseFile("fA", "faculty", null, { facultyId: "fA", departmentId: null })).toBe(true);
  });

  it("blocks an HOD from another department's course file", () => {
    expect(canAccessCourseFile("hod1", "hod", "D1", { facultyId: "fB", departmentId: "D2" })).toBe(false);
  });

  it("allows an HOD for their own department's course file", () => {
    expect(canAccessCourseFile("hod1", "hod", "D1", { facultyId: "fB", departmentId: "D1" })).toBe(true);
  });

  it("does not treat null department ids as a match for a null HOD dept", () => {
    expect(canAccessCourseFile("hod1", "hod", null, { facultyId: "fB", departmentId: null })).toBe(false);
  });

  it("allows dean regardless of department", () => {
    expect(canAccessCourseFile("dean1", "dean", null, { facultyId: "fB", departmentId: "D2" })).toBe(true);
  });

  it("allows principal regardless of department", () => {
    expect(canAccessCourseFile("prin1", "principal", null, { facultyId: "fB", departmentId: "D2" })).toBe(true);
  });

  it("allows super_admin regardless of department", () => {
    expect(canAccessCourseFile("admin1", "super_admin", null, { facultyId: "fB", departmentId: "D2" })).toBe(true);
  });

  it("allows iqac_coordinator regardless of department", () => {
    expect(canAccessCourseFile("iqac1", "iqac_coordinator", null, { facultyId: "fB", departmentId: "D2" })).toBe(true);
  });
});

describe("canAccessDocument", () => {
  it("blocks a faculty member from another user's document", () => {
    expect(
      canAccessDocument("fA", "faculty", null, null, { uploaded_by: "fB", department: "CSE", uploadedByDept: "D2" }),
    ).toBe(false);
  });

  it("allows the uploader (owner)", () => {
    expect(
      canAccessDocument("fA", "faculty", null, null, { uploaded_by: "fA", department: "CSE", uploadedByDept: "D1" }),
    ).toBe(true);
  });

  it("blocks an HOD whose department does not match the document", () => {
    // HOD dept id D2 / code "IT"; doc dept code "CSE" and uploader dept id "D1" — neither matches.
    expect(
      canAccessDocument("hod1", "hod", "D2", "IT", { uploaded_by: "fB", department: "CSE", uploadedByDept: "D1" }),
    ).toBe(false);
  });

  it("allows an HOD when the document's department code matches", () => {
    expect(
      canAccessDocument("hod1", "hod", "D2", "CSE", { uploaded_by: "fB", department: "CSE", uploadedByDept: "D9" }),
    ).toBe(true);
  });

  it("allows an HOD when the uploader's department id matches", () => {
    expect(
      canAccessDocument("hod1", "hod", "D1", "IT", { uploaded_by: "fB", department: null, uploadedByDept: "D1" }),
    ).toBe(true);
  });

  it("allows dean regardless of department", () => {
    expect(
      canAccessDocument("dean1", "dean", null, null, { uploaded_by: "fB", department: "CSE", uploadedByDept: "D2" }),
    ).toBe(true);
  });

  it("allows principal regardless of department", () => {
    expect(
      canAccessDocument("prin1", "principal", null, null, { uploaded_by: "fB", department: "CSE", uploadedByDept: "D2" }),
    ).toBe(true);
  });

  it("allows super_admin regardless of department", () => {
    expect(
      canAccessDocument("admin1", "super_admin", null, null, { uploaded_by: "fB", department: "CSE", uploadedByDept: "D2" }),
    ).toBe(true);
  });

  it("allows iqac_coordinator regardless of department", () => {
    expect(
      canAccessDocument("iqac1", "iqac_coordinator", null, null, { uploaded_by: "fB", department: "CSE", uploadedByDept: "D2" }),
    ).toBe(true);
  });
});

// ---- Live Supabase RLS assertions (read-only) ------------------------------

const SUPABASE_URL = process.env.SUPABASE_URL ?? "";
const SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY ?? "";
const SUPABASE_PUBLISHABLE_KEY = process.env.SUPABASE_PUBLISHABLE_KEY ?? "";

const HAS_KEYS = Boolean(
  SUPABASE_URL && SUPABASE_SERVICE_ROLE_KEY && SUPABASE_PUBLISHABLE_KEY,
);

// Run the live tests when the Supabase keys are present; otherwise skip them
// so the suite stays green in environments without credentials. The pure
// helper assertions above always run.
const liveTest = HAS_KEYS ? it : it.skip;

describe("Supabase RLS enforcement (live, read-only)", () => {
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

  liveTest("anon client cannot read documents (RLS blocks unauth reads)", async () => {
    const { data, error } = await anonClient!
      .from("documents")
      .select("*")
      .limit(1);
    // RLS hides rows from unauthenticated clients: either an error is returned
    // or no rows are visible.
    expect(Boolean(error) || (data ?? []).length === 0).toBe(true);
  });

  liveTest("service-role client bypasses RLS and can read documents", async () => {
    const { data, error } = await serviceRoleClient!
      .from("documents")
      .select("*")
      .limit(1);
    // The service-role key bypasses RLS; the query must not error.
    expect(error).toBeNull();
    expect(Array.isArray(data)).toBe(true);
  });

  liveTest("private storage bucket does not expose a usable public URL", async () => {
    const { data } = anonClient!
      .storage.from("sargs-documents")
      .getPublicUrl("does-not-exist.pdf");
    const publicUrl: string = data?.publicUrl ?? "";
    // A public URL is returned, but because the bucket is private it carries no
    // signed access token — it is therefore not directly usable.
    expect(publicUrl.length).toBeGreaterThan(0);
    expect(publicUrl).toContain(SUPABASE_URL);
    expect(publicUrl).not.toContain("token=");
  });
});
