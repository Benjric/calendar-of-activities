import "server-only";

import nodemailer, { type Transporter } from "nodemailer";

/**
 * Outgoing mail, used only for registration codes.
 *
 * SMTP rather than a mail API so a Gmail account with an App Password is
 * enough — no domain to verify. In development, with no SMTP settings, the
 * message is printed to the server console instead so registration can be
 * tested without a mailbox. In production missing settings are an error:
 * silently "sending" a code nobody receives would strand every new user.
 */

let transporter: Transporter | null = null;

function smtpConfigured() {
  return Boolean(process.env.SMTP_USER && process.env.SMTP_PASS);
}

function getTransporter(): Transporter {
  if (transporter) return transporter;

  const port = Number(process.env.SMTP_PORT ?? 465);
  transporter = nodemailer.createTransport({
    host: process.env.SMTP_HOST ?? "smtp.gmail.com",
    port,
    // 465 is implicit TLS; 587 upgrades with STARTTLS.
    secure: port === 465,
    auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS },
  });
  return transporter;
}

function escapeHtml(s: string) {
  return s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
}

export async function sendVerificationCode(
  to: string,
  name: string,
  code: string,
  minutesValid: number,
): Promise<void> {
  const subject = `${code} is your iSCHEDULE code`;
  const text = [
    `Hi ${name},`,
    "",
    `Your iSCHEDULE verification code is: ${code}`,
    "",
    `Enter it on the registration page to finish creating your account. It expires in ${minutesValid} minutes.`,
    "",
    "If you did not try to create an account, you can ignore this email.",
  ].join("\n");

  const html = `
    <div style="font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;max-width:480px;margin:0 auto;padding:24px;color:#1f2937">
      <p style="margin:0 0 16px">Hi ${escapeHtml(name)},</p>
      <p style="margin:0 0 16px">Your iSCHEDULE verification code is:</p>
      <p style="margin:0 0 16px;font-size:32px;font-weight:700;letter-spacing:8px">${code}</p>
      <p style="margin:0 0 16px">Enter it on the registration page to finish creating your account. It expires in ${minutesValid} minutes.</p>
      <p style="margin:0;color:#6b7280;font-size:13px">If you did not try to create an account, you can ignore this email.</p>
    </div>`;

  if (!smtpConfigured()) {
    if (process.env.NODE_ENV === "production") {
      throw new Error("SMTP is not configured: set SMTP_USER and SMTP_PASS.");
    }
    console.info(`\n[mail:dev] To: ${to}\n[mail:dev] Verification code: ${code}\n`);
    return;
  }

  const info = await getTransporter().sendMail({
    // MAIL_FROM supplies only the address; the name shown is always the system's.
    from: {
      name: "iSCHEDULE",
      address: process.env.MAIL_FROM?.match(/[^\s<>"]+@[^\s<>"]+/)?.[0] ?? process.env.SMTP_USER!,
    },
    to,
    subject,
    text,
    html,
  });

  // The mail server's own answer, without the address: when a code "never
  // arrives", this tells whether it left us (accepted) or was refused here.
  console.info("[mail] verification code sent", {
    domain: to.split("@")[1],
    accepted: info.accepted.length,
    rejected: info.rejected.length,
    response: info.response,
    messageId: info.messageId,
  });
}
