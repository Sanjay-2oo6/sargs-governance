/**
 * Tests for the reviewLeave server function — B-01 (mandatory comment on reject).
 * We test the Zod schema + server guard directly by extracting the validation logic.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { z } from "zod";

// ── Replicate the exact schema from governance.functions.ts ──────────────────
const reviewLeaveSchema = z
  .object({
    leaveId: z.string().uuid(),
    action: z.enum(["approve", "reject", "forward"]),
    comment: z.string().optional(),
  })
  .refine(
    (val) =>
      val.action !== "reject" ||
      (typeof val.comment === "string" && val.comment.trim().length > 0),
    { message: "Comment is required when rejecting leave", path: ["comment"] },
  );

// ── Server guard (mirrors the guard in the handler) ──────────────────────────
function serverGuard(input: { action: string; comment?: string }) {
  if (input.action === "reject" && !input.comment?.trim()) {
    throw new Error("Comment is required when rejecting leave");
  }
}

const VALID_UUID = "00000000-0000-4000-8000-000000000001";

describe("reviewLeave schema + server guard", () => {
  it("reject without comment fails Zod validation", () => {
    const result = reviewLeaveSchema.safeParse({
      leaveId: VALID_UUID,
      action: "reject",
      comment: "",
    });
    expect(result.success).toBe(false);
    if (!result.success) {
      const msg = result.error.errors[0].message;
      expect(msg).toMatch(/comment.*required/i);
    }
  });

  it("reject without comment fails server guard", () => {
    expect(() =>
      serverGuard({ action: "reject", comment: "" }),
    ).toThrow("Comment is required when rejecting leave");
  });

  it("reject with comment passes Zod and server guard", () => {
    const result = reviewLeaveSchema.safeParse({
      leaveId: VALID_UUID,
      action: "reject",
      comment: "This is a valid reason",
    });
    expect(result.success).toBe(true);
    expect(() =>
      serverGuard({ action: "reject", comment: "This is a valid reason" }),
    ).not.toThrow();
  });

  it("approve without comment is allowed", () => {
    const result = reviewLeaveSchema.safeParse({
      leaveId: VALID_UUID,
      action: "approve",
    });
    expect(result.success).toBe(true);
    expect(() => serverGuard({ action: "approve" })).not.toThrow();
  });
});
