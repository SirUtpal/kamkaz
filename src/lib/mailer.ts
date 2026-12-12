import type { SystemRole, TaskPriority, TaskType } from "@prisma/client";
import ical, {
  ICalAttendeeRole,
  ICalAttendeeStatus,
  ICalCalendarMethod,
  ICalEventStatus,
} from "ical-generator";
import nodemailer, { type Transporter } from "nodemailer";
import { SYSTEM_ROLE_LABELS } from "@/lib/permissions";
import { TASK_TYPE_META } from "@/lib/task-meta";

export type TaskEmailDeliveryStatus = "SENT" | "EMAIL_NOT_FOUND" | "FAILED";

export interface TaskEmailNotificationResult {
  status: TaskEmailDeliveryStatus;
  assigneeId?: string;
  assigneeName: string;
  recipient?: string;
  message: string;
  error?: string;
}

export interface SendTaskInviteParams {
  task: {
    id: string;
    code: string;
    title: string;
    description?: string | null;
    taskType: TaskType;
    priority: TaskPriority;
    estimatedHours: number;
    dueDate: Date | string;
  };
  creator: {
    id?: string;
    name: string;
    role: SystemRole;
    email?: string | null;
  };
  assignee: {
    id: string;
    name: string;
    email?: string | null;
  };
}

const PLACEHOLDER_LOCAL_PARTS = new Set([
  "no-email",
  "noemail",
  "placeholder",
  "unconfigured",
  "none",
  "null",
  "na",
  "n/a",
]);

const PLACEHOLDER_DOMAINS = new Set([
  "example.com",
  "example.org",
  "example.net",
  "test.invalid",
  "placeholder.com",
  "no-email.local",
]);

const EMAIL_FORMAT_REGEX =
  /^[a-zA-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-zA-Z0-9-]+(?:\.[a-zA-Z0-9-]+)+$/;

/**
 * Validates whether an assignee's email is present, syntactically valid,
 * and not an unconfigured placeholder address.
 */
export function validateAssigneeEmail(
  rawEmail: string | null | undefined
): { valid: boolean; normalized: string | null; reason?: string } {
  if (!rawEmail || typeof rawEmail !== "string") {
    return { valid: false, normalized: null, reason: "missing" };
  }

  const normalized = rawEmail.trim().toLowerCase();
  if (!normalized) {
    return { valid: false, normalized: null, reason: "empty" };
  }

  if (!EMAIL_FORMAT_REGEX.test(normalized) || normalized.includes("..")) {
    return { valid: false, normalized: null, reason: "invalid_format" };
  }

  const [localPart, domain] = normalized.split("@");
  if (!localPart || !domain) {
    return { valid: false, normalized: null, reason: "invalid_format" };
  }

  if (
    PLACEHOLDER_LOCAL_PARTS.has(localPart) ||
    PLACEHOLDER_DOMAINS.has(domain) ||
    domain.endsWith(".invalid") ||
    domain.endsWith(".local") ||
    domain.endsWith(".localhost") ||
    domain.endsWith(".example")
  ) {
    return { valid: false, normalized: null, reason: "placeholder" };
  }

  return { valid: true, normalized };
}

function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function parseDueDateValue(dueDate: Date | string): Date {
  if (dueDate instanceof Date) {
    return Number.isNaN(dueDate.getTime()) ? new Date() : dueDate;
  }
  const isoOnly = /^\d{4}-\d{2}-\d{2}$/.test(dueDate.trim());
  const parsed = isoOnly
    ? new Date(`${dueDate.trim()}T00:00:00.000Z`)
    : new Date(dueDate);
  return Number.isNaN(parsed.getTime()) ? new Date() : parsed;
}

/**
 * Anchors a 1-hour calendar block ending at the deadline.
 * Date-only @db.Date values (00:00:00Z) are anchored to 11:30-12:30 UTC (17:00-18:00 IST)
 * on that exact calendar day so Google Calendar displays them on the deadline date.
 */
export function resolveDeadlineCalendarBlock(dueDate: Date | string): {
  start: Date;
  end: Date;
  formattedDeadline: string;
} {
  const parsed = parseDueDateValue(dueDate);
  const isDateOnlyMidnight =
    parsed.getUTCHours() === 0 &&
    parsed.getUTCMinutes() === 0 &&
    parsed.getUTCSeconds() === 0 &&
    parsed.getUTCMilliseconds() === 0;

  const end = isDateOnlyMidnight
    ? new Date(
        Date.UTC(
          parsed.getUTCFullYear(),
          parsed.getUTCMonth(),
          parsed.getUTCDate(),
          12,
          30,
          0
        )
      )
    : new Date(parsed.getTime());

  const start = new Date(end.getTime() - 60 * 60 * 1000);
  const formattedDeadline = parsed.toLocaleDateString("en-US", {
    weekday: "short",
    year: "numeric",
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  });

  return { start, end, formattedDeadline };
}

const PRIORITY_BADGE_STYLES: Record<
  TaskPriority,
  { bg: string; text: string; border: string }
> = {
  CRITICAL: { bg: "#FEF2F2", text: "#991B1B", border: "#FECACA" },
  HIGH: { bg: "#FFF7ED", text: "#9A3412", border: "#FED7AA" },
  MEDIUM: { bg: "#FFFBEB", text: "#92400E", border: "#FDE68A" },
  LOW: { bg: "#F1F5F9", text: "#334155", border: "#CBD5E1" },
};

/**
 * Generates an RFC 5545 METHOD:REQUEST iCalendar string for interactive Gmail RSVP.
 */
export function buildTaskInviteCalendar(params: {
  task: SendTaskInviteParams["task"];
  assignee: { id: string; name: string; email: string };
  organizerEmail: string;
  creatorLine: string;
  formattedDeadline: string;
  start: Date;
  end: Date;
}): string {
  const taskTypeLabel =
    TASK_TYPE_META[params.task.taskType]?.label ?? params.task.taskType;
  const cal = ical({
    name: "KamKaz Task Invites",
    method: ICalCalendarMethod.REQUEST,
    prodId: { company: "KamKaz", product: "Workforce-Capacity" },
  });

  const descriptionLines = [
    params.creatorLine,
    `Task: ${params.task.code} — ${params.task.title}`,
    `Task Type: ${taskTypeLabel}`,
    `Priority: ${params.task.priority}`,
    `Estimated Hours: ${params.task.estimatedHours}h`,
    `Deadline: ${params.formattedDeadline}`,
  ];
  if (params.task.description?.trim()) {
    descriptionLines.push("", params.task.description.trim());
  }

  cal.createEvent({
    id: `kamkaz-task-${params.task.id}-${params.assignee.id}@kamkaz.app`,
    sequence: 0,
    start: params.start,
    end: params.end,
    summary: `[Task] ${params.task.title}`,
    description: descriptionLines.join("\n"),
    status: ICalEventStatus.CONFIRMED,
    organizer: {
      name: "KamKaz Task Scheduler",
      email: params.organizerEmail,
    },
    attendees: [
      {
        name: params.assignee.name,
        email: params.assignee.email,
        role: ICalAttendeeRole.REQ,
        rsvp: true,
        status: ICalAttendeeStatus.NEEDSACTION,
      },
    ],
  });

  return cal.toString();
}

function buildTaskInviteContent(
  params: SendTaskInviteParams,
  formattedDeadline: string
): { creatorLine: string; subject: string; text: string; html: string } {
  const creatorRoleLabel =
    SYSTEM_ROLE_LABELS[params.creator.role] ?? params.creator.role;
  const creatorLine = `${params.creator.name} (${creatorRoleLabel}) assigned you a new task`;
  const taskTypeLabel =
    TASK_TYPE_META[params.task.taskType]?.label ?? params.task.taskType;
  const priorityStyle = PRIORITY_BADGE_STYLES[params.task.priority];
  const descriptionText = params.task.description?.trim() || "No additional notes provided.";

  const subject = `[KamKaz] ${params.task.code}: ${params.task.title} (${params.task.priority})`;

  const text = [
    creatorLine,
    "",
    `Task: ${params.task.code} — ${params.task.title}`,
    `Task Type: ${taskTypeLabel}`,
    `Priority: ${params.task.priority}`,
    `Estimated Hours: ${params.task.estimatedHours}h`,
    `Deadline: ${formattedDeadline}`,
    "",
    `Description: ${descriptionText}`,
    "",
    "Use the Google Calendar RSVP options (Yes / No / Maybe) above to respond to this deadline block.",
  ].join("\n");

  const html = `<!DOCTYPE html>
<html lang="en">
  <body style="margin:0;padding:24px;background-color:#F7F9FC;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#0F172A;">
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:600px;margin:0 auto;background:#FFFFFF;border:1px solid #E2E8F0;border-radius:12px;overflow:hidden;">
      <tr>
        <td style="padding:20px 24px;background:#0F766E;color:#FFFFFF;">
          <div style="font-size:12px;letter-spacing:0.06em;text-transform:uppercase;opacity:0.9;font-weight:600;">KamKaz · PW-IOI Task Assignment</div>
          <div style="font-size:18px;font-weight:700;margin-top:6px;">${escapeHtml(creatorLine)}</div>
        </td>
      </tr>
      <tr>
        <td style="padding:24px;">
          <div style="font-size:12px;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;color:#0F766E;font-weight:700;">${escapeHtml(params.task.code)}</div>
          <h1 style="margin:4px 0 12px 0;font-size:20px;line-height:1.3;color:#0F172A;">${escapeHtml(params.task.title)}</h1>
          <div style="margin-bottom:16px;">
            <span style="display:inline-block;padding:4px 10px;border-radius:9999px;background:#F0FDFA;color:#115E59;border:1px solid #99F6E4;font-size:12px;font-weight:600;margin-right:6px;">${escapeHtml(taskTypeLabel)}</span>
            <span style="display:inline-block;padding:4px 10px;border-radius:9999px;background:${priorityStyle.bg};color:${priorityStyle.text};border:1px solid ${priorityStyle.border};font-size:12px;font-weight:700;">${escapeHtml(params.task.priority)}</span>
          </div>
          <p style="margin:0 0 18px 0;font-size:14px;line-height:1.6;color:#334155;">${escapeHtml(descriptionText)}</p>
          <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:#F8FAFC;border:1px solid #E2E8F0;border-radius:8px;">
            <tr>
              <td style="padding:12px 14px;font-size:13px;border-bottom:1px solid #E2E8F0;">
                <strong style="color:#475569;">Estimated Hours:</strong>
                <span style="color:#0F172A;font-weight:600;margin-left:6px;">${params.task.estimatedHours}h</span>
              </td>
            </tr>
            <tr>
              <td style="padding:12px 14px;font-size:13px;">
                <strong style="color:#475569;">Deadline:</strong>
                <span style="color:#0F172A;font-weight:600;margin-left:6px;">${escapeHtml(formattedDeadline)}</span>
              </td>
            </tr>
          </table>
          <p style="margin:18px 0 0 0;font-size:12px;color:#64748B;">
            An interactive calendar invite (<strong>invite.ics</strong>) is attached so you can respond <strong>Yes / No / Maybe</strong> directly in Gmail and add the deadline block to Google Calendar.
          </p>
        </td>
      </tr>
    </table>
  </body>
</html>`;

  return { creatorLine, subject, text, html };
}

function getSmtpConfig() {
  const host = process.env.SMTP_HOST?.trim() || "smtp.gmail.com";
  const parsedPort = Number.parseInt(process.env.SMTP_PORT?.trim() || "587", 10);
  const port = Number.isFinite(parsedPort) ? parsedPort : 587;
  const user = process.env.SMTP_USER?.trim() || "";
  const pass = process.env.SMTP_PASS?.trim() || "";
  return { host, port, secure: port === 465, user, pass };
}

/**
 * Sends a task assignment email with an RFC 5545 METHOD:REQUEST calendar invite.
 * Never throws; returns structured delivery metadata (SENT | EMAIL_NOT_FOUND | FAILED).
 */
export async function sendTaskAssignmentInvite(
  params: SendTaskInviteParams,
  injectedTransport?: Pick<Transporter, "sendMail">
): Promise<TaskEmailNotificationResult> {
  const emailCheck = validateAssigneeEmail(params.assignee.email);
  if (!emailCheck.valid || !emailCheck.normalized) {
    return {
      status: "EMAIL_NOT_FOUND",
      assigneeId: params.assignee.id,
      assigneeName: params.assignee.name,
      message: `Email not found for ${params.assignee.name}`,
    };
  }

  const recipientEmail = emailCheck.normalized;
  const smtp = getSmtpConfig();

  if (!injectedTransport && (!smtp.user || !smtp.pass)) {
    return {
      status: "FAILED",
      assigneeId: params.assignee.id,
      assigneeName: params.assignee.name,
      recipient: recipientEmail,
      error: "SMTP credentials (SMTP_USER / SMTP_PASS) are not configured.",
      message: `Email delivery skipped for ${recipientEmail}: SMTP credentials missing.`,
    };
  }

  const organizerEmail = smtp.user || "noreply@kamkaz.app";
  const { start, end, formattedDeadline } = resolveDeadlineCalendarBlock(
    params.task.dueDate
  );
  const { creatorLine, subject, text, html } = buildTaskInviteContent(
    params,
    formattedDeadline
  );
  const icsContent = buildTaskInviteCalendar({
    task: params.task,
    assignee: {
      id: params.assignee.id,
      name: params.assignee.name,
      email: recipientEmail,
    },
    organizerEmail,
    creatorLine,
    formattedDeadline,
    start,
    end,
  });

  const creatorEmailCheck = validateAssigneeEmail(params.creator.email);

  try {
    const transporter =
      injectedTransport ??
      nodemailer.createTransport({
        host: smtp.host,
        port: smtp.port,
        secure: smtp.secure,
        auth: {
          user: smtp.user,
          pass: smtp.pass,
        },
      });

    await transporter.sendMail({
      from: `"KamKaz" <${organizerEmail}>`,
      ...(creatorEmailCheck.valid && creatorEmailCheck.normalized
        ? { replyTo: creatorEmailCheck.normalized }
        : {}),
      to: `"${params.assignee.name.replaceAll('"', "")}" <${recipientEmail}>`,
      subject,
      text,
      html,
      icalEvent: {
        filename: "invite.ics",
        method: "REQUEST",
        content: icsContent,
      },
    });

    return {
      status: "SENT",
      assigneeId: params.assignee.id,
      assigneeName: params.assignee.name,
      recipient: recipientEmail,
      message: `Task email & calendar invite sent to ${recipientEmail}`,
    };
  } catch (err) {
    const reason = err instanceof Error ? err.message : "Unknown SMTP error";
    console.error("Failed to send task invite email:", {
      taskCode: params.task.code,
      recipient: recipientEmail,
      error: reason,
    });
    return {
      status: "FAILED",
      assigneeId: params.assignee.id,
      assigneeName: params.assignee.name,
      recipient: recipientEmail,
      error: reason,
      message: `Task created, but failed to send email to ${recipientEmail}: ${reason}`,
    };
  }
}

export function summarizeEmailNotifications(
  results: TaskEmailNotificationResult[]
): TaskEmailNotificationResult | null {
  if (results.length === 0) return null;
  if (results.length === 1) return results[0];

  const missing = results.filter((r) => r.status === "EMAIL_NOT_FOUND");
  const sent = results.filter((r) => r.status === "SENT");
  const failed = results.filter((r) => r.status === "FAILED");

  if (missing.length === results.length) {
    const names = missing.map((r) => r.assigneeName).join(", ");
    return {
      status: "EMAIL_NOT_FOUND",
      assigneeName: names,
      message: `Email not found for ${names}`,
    };
  }

  if (sent.length > 0 && missing.length === 0 && failed.length === 0) {
    const recipients = sent
      .map((r) => r.recipient)
      .filter(Boolean)
      .join(", ");
    return {
      status: "SENT",
      assigneeName: sent.map((r) => r.assigneeName).join(", "),
      recipient: recipients,
      message: `Task email & calendar invite sent to ${recipients}`,
    };
  }

  if (missing.length > 0) {
    const missingNames = missing.map((r) => r.assigneeName).join(", ");
    return {
      status: "EMAIL_NOT_FOUND",
      assigneeName: missingNames,
      ...(sent.length > 0
        ? {
            recipient: sent
              .map((r) => r.recipient)
              .filter(Boolean)
              .join(", "),
          }
        : {}),
      message: `Email not found for ${missingNames}`,
    };
  }

  return failed[0] ?? results[0];
}
