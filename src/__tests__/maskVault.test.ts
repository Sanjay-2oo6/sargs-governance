/**
 * Tests for vault masking — B-12: PAN/Aadhaar masking and canViewUnmasked logic.
 * maskValue is inlined from app.profile.tsx (pure function, no imports needed).
 */
import { describe, it, expect } from "vitest";

// ── Replicate maskValue exactly from app.profile.tsx ─────────────────────────
function maskValue(val: string, show: boolean, length = 4): string {
  if (!val) return "—";
  if (show) return val;
  return "•".repeat(Math.max(0, val.length - length)) + val.substring(val.length - length);
}

// ── Replicate canViewUnmasked logic from app.profile.tsx (B-12) ──────────────
function canViewUnmasked(primaryRole: string | null): boolean {
  return ["admin_staff", "super_admin", "principal"].includes(primaryRole ?? "");
}

// ── Tests ────────────────────────────────────────────────────────────────────

describe("maskValue utility", () => {
  it("returns masked string for a PAN number (show=false)", () => {
    const result = maskValue("ABCDE1234F", false);
    // Last 4 chars visible, rest masked
    expect(result).toBe("••••••234F");
  });

  it("returns original value when show=true", () => {
    const result = maskValue("ABCDE1234F", true);
    expect(result).toBe("ABCDE1234F");
  });

  it("returns '—' for empty/falsy value", () => {
    expect(maskValue("", false)).toBe("—");
  });

  it("masks Aadhaar leaving last 4 visible", () => {
    const result = maskValue("123456789012", false);
    expect(result).toMatch(/^•+9012$/);
  });
});

describe("canViewUnmasked — B-12 access control", () => {
  it("returns false for faculty role", () => {
    expect(canViewUnmasked("faculty")).toBe(false);
  });

  it("returns false for hod role", () => {
    expect(canViewUnmasked("hod")).toBe(false);
  });

  it("returns false for dean role", () => {
    expect(canViewUnmasked("dean")).toBe(false);
  });

  it("returns false for student role", () => {
    expect(canViewUnmasked("student")).toBe(false);
  });

  it("returns true for super_admin role", () => {
    expect(canViewUnmasked("super_admin")).toBe(true);
  });

  it("returns true for principal role", () => {
    expect(canViewUnmasked("principal")).toBe(true);
  });

  it("returns true for admin_staff role", () => {
    expect(canViewUnmasked("admin_staff")).toBe(true);
  });

  it("returns false for null role", () => {
    expect(canViewUnmasked(null)).toBe(false);
  });
});
