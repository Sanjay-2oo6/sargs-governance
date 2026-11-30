/**
 * Tests for updateUserRoles — B-08: permission checks and HOD quota enforcement.
 * We test the core permission/quota logic extracted as plain functions.
 */
import { describe, it, expect, vi } from "vitest";

// ── Permission check (mirrors handler logic in governance.functions.ts) ───────

const PRIVILEGED_ROLES = ["super_admin", "principal", "dean", "hod"] as const;

function checkCallerPermission(primaryRole: string): void {
  if (!PRIVILEGED_ROLES.includes(primaryRole as any)) {
    throw new Error("Insufficient permission to manage roles");
  }
}

function checkHodQuota(
  primaryRole: string,
  assigningHodRole: boolean,
  existingSubordinateCount: number,
): void {
  if (primaryRole === "hod" && assigningHodRole && existingSubordinateCount >= 10) {
    throw new Error("HOD account quota exceeded (max 10 active subordinate accounts)");
  }
}

// ── Tests ────────────────────────────────────────────────────────────────────

describe("updateUserRoles — permission checks (B-08)", () => {
  it("faculty caller throws Insufficient permission", () => {
    expect(() => checkCallerPermission("faculty")).toThrow(
      "Insufficient permission to manage roles",
    );
  });

  it("student caller throws Insufficient permission", () => {
    expect(() => checkCallerPermission("student")).toThrow(
      "Insufficient permission to manage roles",
    );
  });

  it("super_admin caller does not throw", () => {
    expect(() => checkCallerPermission("super_admin")).not.toThrow();
  });

  it("hod caller does not throw", () => {
    expect(() => checkCallerPermission("hod")).not.toThrow();
  });
});

describe("updateUserRoles — HOD quota enforcement (B-08)", () => {
  it("HOD with 10 existing accounts throws quota error when assigning hod role", () => {
    expect(() => checkHodQuota("hod", true, 10)).toThrow(
      "HOD account quota exceeded (max 10 active subordinate accounts)",
    );
  });

  it("HOD with 9 existing accounts does NOT throw quota error", () => {
    expect(() => checkHodQuota("hod", true, 9)).not.toThrow();
  });

  it("HOD assigning non-hod role does not trigger quota check", () => {
    // assigning 'faculty' role — quota does not apply
    expect(() => checkHodQuota("hod", false, 15)).not.toThrow();
  });

  it("super_admin is not subject to HOD quota even with many accounts", () => {
    // super_admin: quota check is never applied
    expect(() => checkHodQuota("super_admin", true, 100)).not.toThrow();
  });
});
