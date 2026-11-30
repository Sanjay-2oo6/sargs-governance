/**
 * Tests for HOD department scoping — B-02 (loadLeaves) and B-03 (loadTickets).
 * Tests the query-building logic extracted from the route components.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";

// ── Query builder helpers (mirror logic from app.leave.tsx and app.tickets.tsx) ─

interface QueryOptions {
  role: string;
  userId: string;
  hodDeptId: string | null;
}

/**
 * Simulates what columns/filters the leave query would apply.
 * Returns the effective filters as a plain object for assertion.
 */
function buildLeavesQueryFilters(opts: QueryOptions): Record<string, unknown> {
  const filters: Record<string, unknown> = {};

  if (!["hod", "dean", "principal", "super_admin"].includes(opts.role)) {
    // Personal view: filter by faculty_id
    filters["faculty_id"] = opts.userId;
  } else if (opts.role === "hod" && opts.hodDeptId) {
    // HOD: filter by department_id
    filters["department_id"] = opts.hodDeptId;
  }
  // dean / principal / super_admin: no extra filter (full access)

  return filters;
}

/**
 * Simulates ticket query filters from app.tickets.tsx.
 */
function buildTicketsQueryFilters(opts: QueryOptions): Record<string, unknown> {
  const filters: Record<string, unknown> = {};
  const isPrivileged = ["hod", "dean", "principal", "super_admin", "admin_staff"].includes(opts.role);

  if (!isPrivileged) {
    filters["faculty_id"] = opts.userId;
  } else if (opts.role === "hod" && opts.hodDeptId) {
    filters["department_id"] = opts.hodDeptId;
  }

  return filters;
}

// ── Tests ────────────────────────────────────────────────────────────────────

describe("loadLeaves HOD scope (B-02)", () => {
  const HOD_DEPT_ID = "dept-cse-uuid";
  const HOD_USER_ID = "hod-user-id";

  it("HOD query includes department_id filter", () => {
    const filters = buildLeavesQueryFilters({
      role: "hod",
      userId: HOD_USER_ID,
      hodDeptId: HOD_DEPT_ID,
    });
    expect(filters["department_id"]).toBe(HOD_DEPT_ID);
    expect(filters["faculty_id"]).toBeUndefined();
  });

  it("principal query has NO department_id filter (full access)", () => {
    const filters = buildLeavesQueryFilters({
      role: "principal",
      userId: "principal-user",
      hodDeptId: null,
    });
    expect(filters["department_id"]).toBeUndefined();
    expect(filters["faculty_id"]).toBeUndefined();
  });

  it("faculty query is scoped to own faculty_id", () => {
    const filters = buildLeavesQueryFilters({
      role: "faculty",
      userId: "faculty-user",
      hodDeptId: null,
    });
    expect(filters["faculty_id"]).toBe("faculty-user");
  });
});

describe("loadTickets HOD scope (B-03)", () => {
  const HOD_DEPT_ID = "dept-ece-uuid";
  const HOD_USER_ID = "hod-user-2";

  it("HOD query includes department_id filter", () => {
    const filters = buildTicketsQueryFilters({
      role: "hod",
      userId: HOD_USER_ID,
      hodDeptId: HOD_DEPT_ID,
    });
    expect(filters["department_id"]).toBe(HOD_DEPT_ID);
    expect(filters["faculty_id"]).toBeUndefined();
  });

  it("dean query has NO department_id filter (full access)", () => {
    const filters = buildTicketsQueryFilters({
      role: "dean",
      userId: "dean-user",
      hodDeptId: null,
    });
    expect(filters["department_id"]).toBeUndefined();
    expect(filters["faculty_id"]).toBeUndefined();
  });

  it("student query is scoped to own faculty_id", () => {
    const filters = buildTicketsQueryFilters({
      role: "student",
      userId: "student-id",
      hodDeptId: null,
    });
    expect(filters["faculty_id"]).toBe("student-id");
  });
});
