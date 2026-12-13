const nodemailer = require("nodemailer");

// =====================================
// CONFIGURATION
// =====================================
// Read at call time, not at import time, so the API can boot and serve
// every existing feature even when SMTP has not been configured yet.

function readConfig() {
  const host = process.env.SMTP_HOST;
  const port = Number(process.env.SMTP_PORT || 587);
  const user = process.env.SMTP_USER;
  const pass = process.env.SMTP_PASS;
  const from = process.env.EMAIL_FROM || user;

  return { host, port, user, pass, from };
}

function isConfigured() {
  const { host, port, user, pass, from } = readConfig();

  return Boolean(
    host && Number.isFinite(port) && port > 0 && user && pass && from
  );
}

// Built once, lazily. Rebuilt if the config changes (useful on Render
// when env vars are edited and the service is not restarted cleanly).
let transporter = null;
let transporterSignature = null;

function getTransporter() {
  const { host, port, user, pass } = readConfig();
  const signature = `${host}|${port}|${user}`;

  if (transporter && transporterSignature === signature) {
    return transporter;
  }

  transporter = nodemailer.createTransport({
    host,
    port,
    // 465 is implicit TLS; 587 (and everything else) upgrades via STARTTLS.
    secure: port === 465,
    auth: { user, pass },
    connectionTimeout: 15000,
    greetingTimeout: 15000,
    socketTimeout: 20000,
  });

  transporterSignature = signature;

  return transporter;
}

// =====================================
// TEMPLATE
// =====================================

function escapeHtml(value) {
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function buildHtml({ otp, collegeName, expiresInMinutes }) {
  const safeCollege = escapeHtml(collegeName || "your college");

  return `<!doctype html>
<html lang="en">
  <body style="margin:0;padding:0;background:#0b0714;font-family:Inter,'Segoe UI',Arial,sans-serif;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#0b0714;padding:32px 16px;">
      <tr>
        <td align="center">
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;background:#140f22;border:1px solid #392064;border-radius:16px;overflow:hidden;">
            <tr>
              <td style="padding:28px 32px 8px 32px;">
                <div style="font-size:13px;letter-spacing:2px;color:#a78bfa;text-transform:uppercase;">PeerNest</div>
                <h1 style="margin:10px 0 0 0;font-size:22px;line-height:1.3;color:#f5f0ff;">Verify your college email</h1>
              </td>
            </tr>
            <tr>
              <td style="padding:8px 32px 0 32px;">
                <p style="margin:0;font-size:14px;line-height:1.6;color:#c9bce8;">
                  Use the code below to finish creating your PeerNest account for
                  <strong style="color:#f5f0ff;">${safeCollege}</strong>.
                </p>
              </td>
            </tr>
            <tr>
              <td align="center" style="padding:24px 32px;">
                <div style="display:inline-block;padding:16px 28px;background:#1e1533;border:1px solid #69428d;border-radius:12px;font-size:34px;letter-spacing:10px;font-weight:700;color:#ffffff;font-family:'Courier New',monospace;">
                  ${escapeHtml(otp)}
                </div>
              </td>
            </tr>
            <tr>
              <td style="padding:0 32px;">
                <p style="margin:0;font-size:13px;line-height:1.6;color:#a78bfa;">
                  This code expires in <strong style="color:#f5f0ff;">${Number(expiresInMinutes)} minutes</strong>
                  and can only be used once.
                </p>
              </td>
            </tr>
            <tr>
              <td style="padding:20px 32px 28px 32px;">
                <p style="margin:0;font-size:12px;line-height:1.6;color:#8b7aa8;">
                  If you did not request this, you can safely ignore this email —
                  no PeerNest account will be created.
                </p>
              </td>
            </tr>
            <tr>
              <td style="padding:14px 32px;background:#0f0a1a;border-top:1px solid #2a1c45;">
                <p style="margin:0;font-size:11px;color:#6f6088;">
                  PeerNest · collaborative learning for college students
                </p>
              </td>
            </tr>
          </table>
        </td>
      </tr>
    </table>
  </body>
</html>`;
}

function buildText({ otp, collegeName, expiresInMinutes }) {
  return [
    "PeerNest — verify your college email",
    "",
    `College: ${collegeName || "your college"}`,
    `Verification code: ${otp}`,
    "",
    `This code expires in ${Number(expiresInMinutes)} minutes and can only be used once.`,
    "",
    "If you did not request this, you can safely ignore this email.",
  ].join("\n");
}

// =====================================
// SEND
// =====================================

/**
 * Sends the OTP email.
 *
 * Never logs the OTP or the SMTP password. Logs only the outcome and,
 * on failure, the transport error message with the address redacted.
 *
 * @throws {Error} with a safe, non-secret message on failure.
 */
async function sendOtpEmail({ to, otp, collegeName, expiresInMinutes = 10 }) {
  if (!isConfigured()) {
    throw new Error(
      "Email delivery is not configured. Set SMTP_HOST, SMTP_PORT, " +
        "SMTP_USER, SMTP_PASS and EMAIL_FROM."
    );
  }

  const { from } = readConfig();
  const mailer = getTransporter();

  try {
    await mailer.sendMail({
      from,
      to,
      subject: `Your PeerNest verification code`,
      text: buildText({ otp, collegeName, expiresInMinutes }),
      html: buildHtml({ otp, collegeName, expiresInMinutes }),
    });
  } catch (error) {
    // Redact the recipient address from anything we log.
    const message = String(error?.message || "SMTP error").replace(
      new RegExp(String(to).replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "gi"),
      "[recipient]"
    );

    console.error("OTP email delivery failed:", message);

    throw new Error(
      "Could not send the verification email. Please try again in a moment."
    );
  }
}

module.exports = {
  isConfigured,
  sendOtpEmail,
};
