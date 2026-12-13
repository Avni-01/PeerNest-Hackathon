
// =====================================
// PEERNEST — BREVO HTTPS EMAIL API
// =====================================

// =====================================
// CONFIGURATION
// =====================================

function readConfig() {
  return {
    apiKey: process.env.BREVO_API_KEY,
    from: process.env.EMAIL_FROM,
  };
}

function isConfigured() {
  const { apiKey, from } = readConfig();
  return Boolean(apiKey && from);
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
// SEND USING BREVO HTTPS API
// =====================================

async function sendOtpEmail({
  to,
  otp,
  collegeName,
  expiresInMinutes = 10,
}) {
  if (!isConfigured()) {
    throw new Error(
      "Email delivery is not configured. Check BREVO_API_KEY and EMAIL_FROM."
    );
  }

  const { apiKey, from } = readConfig();

  try {
    const response = await fetch("https://api.brevo.com/v3/smtp/email", {
      method: "POST",
      headers: {
        "accept": "application/json",
        "api-key": apiKey,
        "content-type": "application/json",
      },
      body: JSON.stringify({
        sender: {
          name: "PeerNest",
          email: from,
        },
        to: [
          {
            email: to,
          },
        ],
        subject: "Your PeerNest verification code",
        textContent: buildText({
          otp,
          collegeName,
          expiresInMinutes,
        }),
        htmlContent: buildHtml({
          otp,
          collegeName,
          expiresInMinutes,
        }),
      }),
    });

    const responseText = await response.text();

    if (!response.ok) {
      console.error(
        "Brevo API error:",
        response.status,
        responseText.slice(0, 1000)
      );

      throw new Error(`Brevo API returned status ${response.status}`);
    }

    let result = {};
    try {
      result = responseText ? JSON.parse(responseText) : {};
    } catch {
      // Successful response; response body wasn't JSON.
    }

    console.log("PeerNest OTP email accepted by Brevo:", result.messageId || "Accepted");
  } catch (error) {
    console.error(
      "OTP email delivery failed:",
      String(error?.message || "Email provider error")
    );

    throw new Error(
      "Could not send the verification email. Please try again in a moment."
    );
  }
}

module.exports = {
  isConfigured,
  sendOtpEmail,
};
