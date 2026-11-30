/**
 * Tests for dashboard pendingDocs query logic — B-11.
 * HOD should see only their department's course files; senior_admin sees all.
 */
import { describe, it, expect, vi } from "vitest";

// ── Query builder (mirrors the logic in app.index.tsx Dashboard useEffect) ───

interface DocQueryOptions {
  role: string;
  userId: string;
  hodDeptId: string | null;
  /** Simulated course file records (all departments). */
  allCourseFiles: Array<{ id: string; status: string; assignment_id: string }>;
  /** Simulated teaching_assignments for HOD's department faculty. */
  deptAssignmentIds: string[];
}

/**
 * Returns { pendingDocs, approvedDocs } using the scoping logic from app.index.tsx.
 */
function computePendingDocs(opts: DocQueryOptions): {
  pendingDocs: number;
  approvedDocs: number;
  wasFiltered: boolean;
} {
  const isSeniorAdmin = ["super_admin", "principal", "dean"].includes(opts.role);
  const isHOD = opts.role === "hod";

  if (isHOD && opts.hodDeptId) {
    // Scoped: only count course files for the HOD's department
    const scopedCfs = opts.allCourseFiles.filter((c) =>
      opts.deptAssignmentIds.includes(c.assignment_id),
    );
    return {
      pendingDocs: scopedCfs.filter((c) => c.status === "Submitted" || c.status === "Draft").length,
      approvedDocs: scopedCfs.filter((c) => c.status === "Approved").length,
      wasFiltered: true,
    };
  } else if (isSeniorAdmin) {
    // Full access: all course files
    return {
      pendingDocs: opts.allCourseFiles.filter(
        (c) => c.status === "Submitted" || c.status === "Draft",
      ).length,
      approvedDocs: opts.allCourseFiles.filter((c) => c.status === "Approved").length,
      wasFiltered: false,
    };
  }

  return { pendingDocs: 0, approvedDocs: 0, wasFiltered: false };
}

// ── Test data ────────────────────────────────────────────────────────────────

const allCourseFiles = [
  // CSE department (assignment IDs: "asgn-cse-1", "asgn-cse-2")
  { id: "cf-1", status: "Submitted", assignment_id: "asgn-cse-1" },
  { id: "cf-2", status: "Draft", assignment_id: "asgn-cse-2" },
  { id: "cf-3", status: "Approved", assignment_id: "asgn-cse-2" },
  // ECE department (assignment IDs: "asgn-ece-1")
  { id: "cf-4", status: "Submitted", assignment_id: "asgn-ece-1" },
  { id: "cf-5", status: "Approved", assignment_id: "asgn-ece-1" },
];

const CSE_DEPT_ID = "dept-cse";
const cseDeptAssignmentIds = ["asgn-cse-1", "asgn-cse-2"];

// ── Tests ────────────────────────────────────────────────────────────────────

describe("dashboardPendingDocs — HOD scope (B-11)", () => {
  it("HOD query is filtered: only sees their department's course files", () => {
    const result = computePendingDocs({
      role: "hod",
      userId: "hod-user",
      hodDeptId: CSE_DEPT_ID,
      allCourseFiles,
      deptAssignmentIds: cseDeptAssignmentIds,
    });
    // CSE has 2 pending (1 Submitted + 1 Draft) and 1 Approved
    expect(result.pendingDocs).toBe(2);
    expect(result.approvedDocs).toBe(1);
    expect(result.wasFiltered).toBe(true);
  });

  it("senior_admin sees all course files without department filter", () => {
    const result = computePendingDocs({
      role: "super_admin",
      userId: "sa-user",
      hodDeptId: null,
      allCourseFiles,
      deptAssignmentIds: [],
    });
    // Total: 2 Submitted + 1 Draft = 3 pending, 2 Approved
    expect(result.pendingDocs).toBe(3);
    expect(result.approvedDocs).toBe(2);
    expect(result.wasFiltered).toBe(false);
  });

  it("principal also sees all course files without filter", () => {
    const result = computePendingDocs({
      role: "principal",
      userId: "principal-user",
      hodDeptId: null,
      allCourseFiles,
      deptAssignmentIds: [],
    });
    expect(result.pendingDocs).toBe(3);
    expect(result.wasFiltered).toBe(false);
  });
});
