import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SystemRole, TaskPriority, TaskType } from "@prisma/client";

const { sendMailMock, createTransportMock } = vi.hoisted(() => {
  const sendMail = vi.fn();
  const createTransport = vi.fn(() => ({ sendMail }));
  return { sendMailMock: sendMail, createTransportMock: createTransport };
});

vi.mock("nodemailer", () => ({
  default: {
    createTransport: createTransportMock,
  },
  createTransport: createTransportMock,
}));

import {
  buildTaskInviteCalendar,
  resolveDeadlineCalendarBlock,
  sendTaskAssignmentInvite,
  summarizeEmailNotifications,
  validateAssigneeEmail,
} from "./mailer";

describe("Phase 13 — Task Assignment Mailer & Interactive Calendar Invites", () => {
  const originalEnv = { ...process.env };

  beforeEach(() => {
    vi.clearAllMocks();
    process.env.SMTP_HOST = "smtp.gmail.com";
    process.env.SMTP_PORT = "587";
    process.env.SMTP_USER = "pw.kamkaz@gmail.com";
    process.env.SMTP_PASS = "test-app-password";
  });

  afterEach(() => {
    process.env = { ...originalEnv };
  });

  it("validates assignee emails and rejects null, blank, malformed, or placeholder addresses", () => {
    expect(validateAssigneeEmail("faculty.python.lko@pwioi.edu")).toEqual({
      valid: true,
      normalized: "faculty.python.lko@pwioi.edu",
    });
    expect(validateAssigneeEmail("  Utpal@Gmail.com ")).toEqual({
      valid: true,
      normalized: "utpal@gmail.com",
    });

    expect(validateAssigneeEmail(null).valid).toBe(false);
    expect(validateAssigneeEmail("").valid).toBe(false);
    expect(validateAssigneeEmail("   ").valid).toBe(false);
    expect(validateAssigneeEmail("not-an-email").valid).toBe(false);
    expect(validateAssigneeEmail("user@example.com").valid).toBe(false);
    expect(validateAssigneeEmail("placeholder@pwioi.edu").valid).toBe(false);
    expect(validateAssigneeEmail("no-email@domain.org").valid).toBe(false);
  });

  it("sends multipart HTML/text email + RFC 5545 METHOD:REQUEST calendar invite via mocked Nodemailer", async () => {
    sendMailMock.mockResolvedValueOnce({ messageId: "<msg-1@kamkaz.app>" });

    const result = await sendTaskAssignmentInvite({
      task: {
        id: "task-123",
        code: "IOI-1042",
        title: "Prepare Mid-Sem DSA Question Paper",
        description: "Include 5 graph and DP problems.",
        taskType: TaskType.QUESTION_PAPER,
        priority: TaskPriority.CRITICAL,
        estimatedHours: 6,
        dueDate: new Date("2026-12-18T00:00:00.000Z"),
      },
      creator: {
        id: "u-hod",
        name: "HOD — IOI Lucknow",
        role: SystemRole.HOD,
        email: "hod.lko@pwioi.edu",
      },
      assignee: {
        id: "u-fac",
        name: "DSA Faculty — IOI Lucknow",
        email: "faculty.dsa.lko@pwioi.edu",
      },
    });

    expect(result).toEqual({
      status: "SENT",
      assigneeId: "u-fac",
      assigneeName: "DSA Faculty — IOI Lucknow",
      recipient: "faculty.dsa.lko@pwioi.edu",
      message: "Task email & calendar invite sent to faculty.dsa.lko@pwioi.edu",
    });

    expect(createTransportMock).toHaveBeenCalledWith({
      host: "smtp.gmail.com",
      port: 587,
      secure: false,
      auth: {
        user: "pw.kamkaz@gmail.com",
        pass: "test-app-password",
      },
    });

    expect(sendMailMock).toHaveBeenCalledTimes(1);
    const mailArgs = sendMailMock.mock.calls[0][0];
    expect(mailArgs.to).toContain("faculty.dsa.lko@pwioi.edu");
    expect(mailArgs.replyTo).toBe("hod.lko@pwioi.edu");
    expect(mailArgs.text).toContain(
      "HOD — IOI Lucknow (HOD) assigned you a new task"
    );
    expect(mailArgs.html).toContain(
      "HOD — IOI Lucknow (HOD) assigned you a new task"
    );
    expect(mailArgs.html).toContain("Question Paper");
    expect(mailArgs.html).toContain("CRITICAL");
    expect(mailArgs.html).toContain("6h");
    expect(mailArgs.html).toContain("Dec 18, 2026");

    expect(mailArgs.icalEvent).toBeDefined();
    expect(mailArgs.icalEvent.method).toBe("REQUEST");
    expect(mailArgs.icalEvent.content).toContain("METHOD:REQUEST");
    expect(mailArgs.icalEvent.content).toContain(
      "SUMMARY:[Task] Prepare Mid-Sem DSA Question Paper"
    );
    expect(mailArgs.icalEvent.content).toContain("RSVP=TRUE");
    expect(mailArgs.icalEvent.content).toContain("faculty.dsa.lko@pwioi.edu");
    expect(mailArgs.icalEvent.content).toContain("pw.kamkaz@gmail.com");
  });

  it("skips SMTP cleanly and returns EMAIL_NOT_FOUND when assignee email is missing or blank", async () => {
    const nullResult = await sendTaskAssignmentInvite({
      task: {
        id: "task-124",
        code: "IOI-1043",
        title: "Conduct Python Doubt Session",
        description: null,
        taskType: TaskType.TEACHING,
        priority: TaskPriority.HIGH,
        estimatedHours: 2,
        dueDate: "2026-12-19",
      },
      creator: {
        id: "u-dir",
        name: "Director — IOI Lucknow",
        role: SystemRole.DIRECTOR,
        email: "director.lko@pwioi.edu",
      },
      assignee: {
        id: "u-py",
        name: "Python Faculty — IOI Lucknow",
        email: null,
      },
    });

    expect(nullResult).toEqual({
      status: "EMAIL_NOT_FOUND",
      assigneeId: "u-py",
      assigneeName: "Python Faculty — IOI Lucknow",
      message: "Email not found for Python Faculty — IOI Lucknow",
    });

    const blankResult = await sendTaskAssignmentInvite({
      task: {
        id: "task-125",
        code: "IOI-1044",
        title: "Lab Review",
        taskType: TaskType.OTHERS,
        priority: TaskPriority.MEDIUM,
        estimatedHours: 3,
        dueDate: "2026-12-20",
      },
      creator: {
        name: "HOD — IOI Lucknow",
        role: SystemRole.HOD,
        email: null,
      },
      assignee: {
        id: "u-cf",
        name: "CF Faculty",
        email: "   ",
      },
    });

    expect(blankResult.status).toBe("EMAIL_NOT_FOUND");
    expect(createTransportMock).not.toHaveBeenCalled();
    expect(sendMailMock).not.toHaveBeenCalled();
  });

  it("catches SMTP delivery errors gracefully without throwing", async () => {
    sendMailMock.mockRejectedValueOnce(new Error("SMTP ETIMEDOUT"));

    const result = await sendTaskAssignmentInvite({
      task: {
        id: "task-126",
        code: "IOI-1045",
        title: "Server Maintenance",
        taskType: TaskType.TECH_RELATED,
        priority: TaskPriority.HIGH,
        estimatedHours: 4,
        dueDate: new Date("2026-12-21T15:00:00.000Z"),
      },
      creator: {
        name: "Academic Head",
        role: SystemRole.ACADEMIC_HEAD,
        email: "academic.head@pwioi.edu",
      },
      assignee: {
        id: "u-fac-mgr",
        name: "Facility Manager",
        email: "facility.lko@pwioi.edu",
      },
    });

    expect(result.status).toBe("FAILED");
    expect(result.error).toBe("SMTP ETIMEDOUT");
    expect(result.recipient).toBe("facility.lko@pwioi.edu");
  });

  it("anchors deadline block and summarizes single/multi-assignee outcomes", () => {
    const block = resolveDeadlineCalendarBlock("2026-12-22");
    expect(block.end.getTime() - block.start.getTime()).toBe(60 * 60 * 1000);
    expect(block.formattedDeadline).toContain("Dec 22, 2026");

    const ics = buildTaskInviteCalendar({
      task: {
        id: "t1",
        code: "IOI-1099",
        title: "Quiz Prep",
        taskType: TaskType.TEACHING,
        priority: TaskPriority.MEDIUM,
        estimatedHours: 2,
        dueDate: "2026-12-22",
      },
      assignee: { id: "a1", name: "Alice", email: "alice@pwioi.edu" },
      organizerEmail: "pw.kamkaz@gmail.com",
      creatorLine: "HOD assigned you a new task",
      formattedDeadline: block.formattedDeadline,
      start: block.start,
      end: block.end,
    });
    expect(ics).toContain("METHOD:REQUEST");
    expect(ics).toContain("SUMMARY:[Task] Quiz Prep");

    const missingSummary = summarizeEmailNotifications([
      {
        status: "EMAIL_NOT_FOUND",
        assigneeName: "Bob",
        message: "Email not found for Bob",
      },
    ]);
    expect(missingSummary?.status).toBe("EMAIL_NOT_FOUND");
  });
});
