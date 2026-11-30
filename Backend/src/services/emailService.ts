import {
  buildLoginOtpEmail,
  buildPasswordResetEmail,
  buildWorkspaceInviteEmail,
} from "../utils/emailTemplates.js";

interface SendEmailResult {
  sent: boolean;
  id?: string;
  error?: string;
}

interface SendWorkspaceInviteInput {
  to: string;
  workspaceName: string;
  workspaceSlug: string;
  inviterName: string;
  inviterEmail: string;
  role?: string;
}

interface SendLoginOtpInput {
  to: string;
  code: string;
  expiresMinutes: number;
}

const RESEND_API_ENDPOINT = "https://api.resend.com/emails";

async function sendResendEmail(payload: {
  to: string;
  subject: string;
  html: string;
  text: string;
}): Promise<SendEmailResult> {
  const apiKey = process.env.RESEND_API_KEY;
  if (!apiKey) {
    console.warn("RESEND_API_KEY is not configured; skipping email send.");
    return { sent: false, error: "RESEND_API_KEY not configured" };
  }

  const fromEmail =
    process.env.RESEND_FROM_EMAIL || "SprintSync <onboarding@resend.dev>";

  try {
    const response = await fetch(RESEND_API_ENDPOINT, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        from: fromEmail,
        to: [payload.to],
        subject: payload.subject,
        html: payload.html,
        text: payload.text,
      }),
    });

    const body = (await response.json().catch(() => null)) as
      | { id?: string; message?: string; error?: string }
      | null;

    if (!response.ok) {
      const errorMsg =
        body?.message || body?.error || `Resend returned status ${response.status}`;
      console.error(`Failed to send email to ${payload.to}:`, errorMsg);
      return { sent: false, error: errorMsg };
    }

    return { sent: true, id: body?.id };
  } catch (err) {
    const errorMsg = err instanceof Error ? err.message : "Network error";
    console.error(`Resend request failed for ${payload.to}:`, errorMsg);
    return { sent: false, error: errorMsg };
  }
}

export async function sendWorkspaceInvitationEmail(
  input: SendWorkspaceInviteInput
): Promise<SendEmailResult> {
  const clientUrl = (process.env.CLIENT_URL || "http://localhost:3000").replace(
    /\/+$/,
    ""
  );
  const inviteUrl = `${clientUrl}/register?email=${encodeURIComponent(input.to)}`;

  const { subject, html, text } = buildWorkspaceInviteEmail({
    workspaceName: input.workspaceName,
    workspaceSlug: input.workspaceSlug,
    inviterName: input.inviterName,
    inviterEmail: input.inviterEmail,
    inviteeEmail: input.to,
    inviteUrl,
    role: input.role,
  });

  return sendResendEmail({
    to: input.to,
    subject,
    html,
    text,
  });
}

export async function sendLoginOtpEmail(
  input: SendLoginOtpInput
): Promise<SendEmailResult> {
  const { subject, html, text } = buildLoginOtpEmail({
    email: input.to,
    code: input.code,
    expiresMinutes: input.expiresMinutes,
  });

  return sendResendEmail({
    to: input.to,
    subject,
    html,
    text,
  });
}

export async function sendPasswordResetEmail(
  input: SendLoginOtpInput
): Promise<SendEmailResult> {
  const clientUrl = (process.env.CLIENT_URL || "http://localhost:3000").replace(
    /\/+$/,
    ""
  );
  const resetUrl = `${clientUrl}/forgot-password?email=${encodeURIComponent(
    input.to
  )}&code=${encodeURIComponent(input.code)}`;

  const { subject, html, text } = buildPasswordResetEmail({
    email: input.to,
    code: input.code,
    resetUrl,
    expiresMinutes: input.expiresMinutes,
  });

  return sendResendEmail({
    to: input.to,
    subject,
    html,
    text,
  });
}
