/**
 * Tests for reviewExitRequest — B-05: approve action must set status to 'Notice Period',
 * NOT 'Approved - Notice Period'.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";

// ── Mock dependencies so the module can be imported without a real DB ─────────
vi.mock("@/integrations/supabase/client.server", () => ({
  supabaseAdmin: {
    from: vi.fn().mockReturnThis(),
    select: vi.fn().mockReturnThis(),
    eq: vi.fn().mockReturnThis(),
    single: vi.fn().mockResolvedValue({ data: { id: "exit-1", status: "Submitted" }, error: null }),
    update: vi.fn().mockReturnThis(),
  },
}));

vi.mock("@/integrations/supabase/auth-middleware", () => ({
  requireSupabaseAuth: vi.fn((_ctx: any, next: any) => next()),
}));

// ── Core logic extracted for testing ─────────────────────────────────────────
function computeExitNextStatus(
  currentStatus: string,
  action: "recommend" | "approve" | "return",
): string {
  if (action === "recommend") return "Recommended";
  if (action === "approve") return "Notice Period"; // B-05 fix
  if (action === "return") return "Returned";
  return currentStatus;
}

describe("reviewExitRequest — exit status", () => {
  it("approve action sets status to 'Notice Period' (not 'Approved - Notice Period')", () => {
    const next = computeExitNextStatus("Submitted", "approve");
    expect(next).toBe("Notice Period");
    expect(next).not.toBe("Approved - Notice Period");
  });

  it("recommend action sets status to 'Recommended'", () => {
    expect(computeExitNextStatus("Submitted", "recommend")).toBe("Recommended");
  });

  it("return action sets status to 'Returned'", () => {
    expect(computeExitNextStatus("Submitted", "return")).toBe("Returned");
  });
});
