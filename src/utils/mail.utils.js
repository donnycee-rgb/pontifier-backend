import nodemailer from "nodemailer";

// Email is sent through any SMTP provider (Gmail with an app password, Resend, SendGrid...).
// Set these in the backend's environment: SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS, MAIL_FROM.
// SMTP_SECURE=true for port 465; leave it unset for STARTTLS on port 587.
let transporter = null;

function getTransporter() {
  if (transporter) return transporter;
  const { SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS, SMTP_SECURE } = process.env;
  if (!SMTP_HOST || !SMTP_USER || !SMTP_PASS) {
    throw new Error("Email is not configured (SMTP_HOST, SMTP_USER and SMTP_PASS are required)");
  }
  transporter = nodemailer.createTransport({
    host: SMTP_HOST,
    port: Number(SMTP_PORT || 587),
    secure: SMTP_SECURE === "true",
    auth: { user: SMTP_USER, pass: SMTP_PASS },
  });
  return transporter;
}

const APP_NAME = "Pontifex Campaign HQ";

function esc(s) {
  return String(s)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function renderInviteHtml({ name, link, expires, logoUrl }) {
  const n = esc(name);
  const l = esc(link);
  const e = esc(expires);
  return `<!doctype html>
<html>
<body style="margin:0;padding:0;background:#f7f8f9;font-family:'Segoe UI',Helvetica,Arial,sans-serif;color:#111827;">
  <div style="display:none;max-height:0;overflow:hidden;opacity:0;">Your invite to ${esc(APP_NAME)} is ready. Set your password to get in.</div>
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f7f8f9;">
    <tr><td align="center" style="padding:32px 16px;">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border:1px solid #e5e7eb;border-radius:14px;overflow:hidden;">
        <tr><td align="center" style="background-color:#1b2a4a;padding:28px 24px;">
          <img src="${esc(logoUrl)}" width="56" height="56" alt="${esc(APP_NAME)} logo" style="display:block;margin:0 auto 12px auto;border-radius:12px;width:56px;height:56px;" />
          <div style="font-size:13px;letter-spacing:1.5px;text-transform:uppercase;color:#c9ced8;">Arete in Action</div>
          <div style="font-size:22px;font-weight:700;color:#ffffff;margin-top:4px;">${esc(APP_NAME)}</div>
        </td></tr>
        <tr><td style="padding:32px 32px 8px 32px;">
          <p style="margin:0 0 16px 0;font-size:17px;font-weight:600;">Hi ${n},</p>
          <p style="margin:0 0 16px 0;font-size:15px;line-height:1.6;color:#374151;">
            Welcome to the team. You have been invited to <strong>${esc(APP_NAME)}</strong>, where we track delegates, calls and registrations together.
          </p>
          <p style="margin:0 0 24px 0;font-size:15px;line-height:1.6;color:#374151;">
            Tap the button below to choose your password. It only takes a minute.
          </p>
        </td></tr>
        <tr><td align="center" style="padding:0 32px 24px 32px;">
          <a href="${l}" style="display:inline-block;background:#111827;color:#ffffff;text-decoration:none;font-weight:600;font-size:15px;padding:14px 28px;border-radius:10px;">Set my password</a>
        </td></tr>
        <tr><td style="padding:0 32px 28px 32px;">
          <p style="margin:0 0 8px 0;font-size:13px;color:#6b7280;">If the button does not work, copy this link into your browser:</p>
          <p style="margin:0 0 16px 0;font-size:13px;word-break:break-all;"><a href="${l}" style="color:#1b2a4a;">${l}</a></p>
          <p style="margin:0;font-size:13px;color:#6b7280;">This link expires <strong>${e}</strong>. If you did not expect this email, you can ignore it.</p>
        </td></tr>
        <tr><td align="center" style="background:#f9fafb;border-top:1px solid #e5e7eb;padding:18px 24px;">
          <div style="font-size:12px;color:#6b7280;">Arete in Action · JKUSA 2027</div>
          <div style="font-size:12px;color:#9ca3af;margin-top:4px;">Pontifex Campaign HQ</div>
        </td></tr>
      </table>
    </td></tr>
  </table>
</body>
</html>`;
}

// Sends the branded invite email. Throws if email is not configured or the send fails.
export async function sendInviteEmail({ name, email, link, expiresAt }) {
  const expires = new Date(expiresAt).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "Africa/Nairobi",
  });
  const base = (process.env.FRONTEND_URL || "").replace(/\/+$/, "");
  const text = [
    `Hi ${name},`,
    "",
    `You have been invited to ${APP_NAME}.`,
    "Open this link to set your password:",
    link,
    "",
    `The link expires ${expires}.`,
    "If you did not expect this email, you can ignore it.",
  ].join("\n");

  await getTransporter().sendMail({
    from: process.env.MAIL_FROM || `"Pontifex · JKUSA 2027" <${process.env.SMTP_USER}>`,
    to: email,
    subject: "Your Campaign HQ invite: set your password",
    text,
    html: renderInviteHtml({ name, link, expires, logoUrl: `${base}/icons/icon-192.png` }),
  });
}
