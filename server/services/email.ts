/**
 * Outbound transactional email service for FamCare (email verification and password reset).
 * Uses `nodemailer` with SMTP credentials from environment variables (`SMTP_HOST`, `SMTP_PORT`,
 * `SMTP_USER`, `SMTP_PASS`, `EMAIL_FROM`, `APP_URL`), and falls back to console logging in local
 * development when SMTP is not configured.
 */
import nodemailer from 'nodemailer';

/**
 * Escapes HTML special characters so dynamic link URLs stay safe inside HTML templates.
 *
 * @param value - Raw string to escape.
 * @returns HTML-escaped string.
 */
function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * Resolves the public application base URL used to build email verification and reset links.
 * Reads `APP_URL` (ignoring placeholder `'MY_APP_URL'`). In production (`NODE_ENV === 'production'`
 * or `VERCEL === '1'`), throws a clear error if `APP_URL` is missing; in development only,
 * allows `'http://localhost:3000'` instead of trusting request `Host` / `X-Forwarded-Proto` headers.
 *
 * @returns Base URL without a trailing slash.
 */
export function resolveAppUrl(): string {
  const configured = process.env.APP_URL?.trim();
  if (configured && configured !== 'MY_APP_URL') {
    return configured.replace(/\/+$/, '');
  }
  const isProduction = process.env.NODE_ENV === 'production' || process.env.VERCEL === '1';
  if (isProduction) {
    throw new Error(
      'APP_URL environment variable is required in production to generate verification and password reset links.'
    );
  }
  return 'http://localhost:3000';
}

/**
 * Creates a configured Nodemailer SMTP transport if `SMTP_HOST` is set; returns `null` when
 * SMTP is unconfigured so callers can log links locally instead of crashing.
 *
 * @returns Configured Nodemailer transporter, or `null` in local console-log mode.
 */
function createSmtpTransport() {
  const host = process.env.SMTP_HOST?.trim();
  if (!host) return null;

  const port = Number(process.env.SMTP_PORT || '587');
  const secure = port === 465;
  const user = process.env.SMTP_USER?.trim();
  const pass = process.env.SMTP_PASS?.trim();

  return nodemailer.createTransport({
    host,
    port: Number.isFinite(port) && port > 0 ? port : 587,
    secure,
    ...(user && pass ? { auth: { user, pass } } : {}),
  });
}

/**
 * Wraps email body content in a clean, light-themed FamCare HTML layout.
 *
 * @param title - Heading shown inside the email card.
 * @param intro - Main paragraph explaining why the email was sent.
 * @param buttonLabel - Call-to-action button text.
 * @param link - Action URL embedded in the CTA button and plain-text fallback.
 * @param footerNote - Expiry and safety note below the button.
 * @returns Complete HTML email document string.
 */
function buildFamCareEmailHtml(
  title: string,
  intro: string,
  buttonLabel: string,
  link: string,
  footerNote: string
): string {
  const safeLink = escapeHtml(link);
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escapeHtml(title)} — FamCare</title>
</head>
<body style="margin:0;padding:24px;background-color:#f6f9f8;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#111827;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:560px;margin:0 auto;background-color:#ffffff;border:1px solid #e5e7eb;border-radius:16px;overflow:hidden;">
    <tr>
      <td style="padding:24px 28px;background-color:#0f766e;color:#ffffff;">
        <span style="font-size:20px;font-weight:700;letter-spacing:-0.02em;">FamCare</span>
      </td>
    </tr>
    <tr>
      <td style="padding:28px;">
        <h1 style="margin:0 0 12px;font-size:20px;line-height:1.3;color:#111827;">${escapeHtml(title)}</h1>
        <p style="margin:0 0 22px;font-size:15px;line-height:1.6;color:#374151;">${escapeHtml(intro)}</p>
        <p style="margin:0 0 24px;">
          <a href="${safeLink}" style="display:inline-block;padding:12px 22px;background-color:#0f766e;color:#ffffff;text-decoration:none;font-size:14px;font-weight:600;border-radius:10px;">${escapeHtml(buttonLabel)}</a>
        </p>
        <p style="margin:0 0 12px;font-size:13px;line-height:1.5;color:#6b7280;">${escapeHtml(footerNote)}</p>
        <p style="margin:0;font-size:12px;line-height:1.5;color:#9ca3af;word-break:break-all;">
          If the button does not work, copy and paste this link into your browser:<br />
          <a href="${safeLink}" style="color:#0f766e;">${safeLink}</a>
        </p>
      </td>
    </tr>
  </table>
</body>
</html>`;
}

/**
 * Sends an account verification email containing a single-use 24-hour verification link.
 * Logs the link to the server console when SMTP environment variables are not configured.
 *
 * @param to - Recipient user's email address.
 * @param link - Full verification URL pointing to `?verify=<token>`.
 * @returns Promise resolving after the email is sent or logged locally.
 */
export async function sendVerificationEmail(to: string, link: string): Promise<void> {
  const transporter = createSmtpTransport();
  if (!transporter) {
    if (process.env.NODE_ENV === 'production' || process.env.VERCEL === '1') {
      throw new Error('SMTP is not configured; refusing to log secret links in production.');
    }
    console.log(`[FamCare][DEV EMAIL] Verification link for ${to}: ${link}`);
    return;
  }

  const from = process.env.EMAIL_FROM?.trim() || process.env.SMTP_USER?.trim() || 'no-reply@famcare.local';
  const subject = 'Verify your FamCare email address';
  const text = `Welcome to FamCare!\n\nVerify your email address by visiting:\n${link}\n\nThis link expires in 24 hours. If you did not create a FamCare account, you can safely ignore this email.`;
  const html = buildFamCareEmailHtml(
    'Verify your email address',
    'Welcome to FamCare! Click the button below to confirm your email address and activate your household workspace.',
    'Verify Email Address',
    link,
    'This verification link expires in 24 hours. If you did not create a FamCare account, you can ignore this message.'
  );

  await transporter.sendMail({ from, to, subject, text, html });
}

/**
 * Sends a password reset email containing a single-use 1-hour reset link.
 * Logs the link to the server console when SMTP environment variables are not configured.
 *
 * @param to - Recipient user's email address.
 * @param link - Full password reset URL pointing to `?reset=<token>`.
 * @returns Promise resolving after the email is sent or logged locally.
 */
export async function sendPasswordResetEmail(to: string, link: string): Promise<void> {
  const transporter = createSmtpTransport();
  if (!transporter) {
    if (process.env.NODE_ENV === 'production' || process.env.VERCEL === '1') {
      throw new Error('SMTP is not configured; refusing to log secret links in production.');
    }
    console.log(`[FamCare][DEV EMAIL] Password reset link for ${to}: ${link}`);
    return;
  }

  const from = process.env.EMAIL_FROM?.trim() || process.env.SMTP_USER?.trim() || 'no-reply@famcare.local';
  const subject = 'Reset your FamCare password';
  const text = `We received a request to reset your FamCare password.\n\nChoose a new password by visiting:\n${link}\n\nThis link expires in 1 hour. If you did not request a password reset, you can safely ignore this email.`;
  const html = buildFamCareEmailHtml(
    'Reset your password',
    'We received a request to reset the password for your FamCare account. Click the button below to choose a new password.',
    'Reset Password',
    link,
    'This reset link expires in 1 hour. If you did not request a password reset, your account remains unchanged.'
  );

  await transporter.sendMail({ from, to, subject, text, html });
}
