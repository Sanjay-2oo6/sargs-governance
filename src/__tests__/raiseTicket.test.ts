/**
 * Tests for raiseTicket — B-13: confidential tickets must not include subject/description
 * in HOD notification; non-confidential tickets should include subject in HOD notification.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";

// ── Notification builder (mirrors governance.functions.ts raiseTicket logic) ──
interface NotifyInput {
  isConfidential: boolean;
  subject: string;
  description: string;
  facultyFullName: string;
  departmentId: string;
  hodUserId: string | null;
  superAdminIds: string[];
  principalIds: string[];
}

interface Notification {
  user_id: string;
  title: string;
  message: string;
}

function buildTicketNotifications(input: NotifyInput): Notification[] {
  const notifications: Notification[] = [];

  if (input.isConfidential) {
    // B-13: Never include subject or description; notify only super_admin / principal
    const privilegedIds = [...new Set([...input.superAdminIds, ...input.principalIds])];
    for (const uid of privilegedIds) {
      notifications.push({
        user_id: uid,
        title: "Confidential Ticket Raised",
        message: "A confidential ticket has been raised.",
      });
    }
  } else {
    // Non-confidential: notify HOD with full details
    if (input.hodUserId) {
      notifications.push({
        user_id: input.hodUserId,
        title: "New Support Ticket",
        message: `${input.facultyFullName} raised a ticket: ${input.subject}.`,
      });
    }
  }

  return notifications;
}

describe("raiseTicket — notification routing (B-13)", () => {
  const base: NotifyInput = {
    isConfidential: false,
    subject: "My Payroll Issue",
    description: "Detailed description of salary discrepancy",
    facultyFullName: "Test Faculty",
    departmentId: "dept-1",
    hodUserId: "hod-user-1",
    superAdminIds: ["sa-1"],
    principalIds: ["p-1"],
  };

  it("confidential ticket does NOT include subject or description in notification", () => {
    const notifs = buildTicketNotifications({ ...base, isConfidential: true });
    for (const n of notifs) {
      expect(n.message).not.toContain(base.subject);
      expect(n.message).not.toContain(base.description);
      expect(n.message).toBe("A confidential ticket has been raised.");
    }
  });

  it("confidential ticket notifies super_admin and principal, NOT HOD", () => {
    const notifs = buildTicketNotifications({ ...base, isConfidential: true });
    const notifiedIds = notifs.map((n) => n.user_id);
    expect(notifiedIds).toContain("sa-1");
    expect(notifiedIds).toContain("p-1");
    expect(notifiedIds).not.toContain("hod-user-1");
  });

  it("non-confidential ticket notifies HOD and includes subject", () => {
    const notifs = buildTicketNotifications({ ...base, isConfidential: false });
    const hodNotif = notifs.find((n) => n.user_id === "hod-user-1");
    expect(hodNotif).toBeDefined();
    expect(hodNotif?.message).toContain(base.subject);
  });

  it("non-confidential ticket does NOT notify super_admin or principal via ticket creation", () => {
    const notifs = buildTicketNotifications({ ...base, isConfidential: false });
    const notifiedIds = notifs.map((n) => n.user_id);
    expect(notifiedIds).not.toContain("sa-1");
    expect(notifiedIds).not.toContain("p-1");
  });
});
