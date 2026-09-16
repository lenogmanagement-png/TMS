import nodemailer from "nodemailer";

export async function sendPasswordResetEmail(toEmail: string, resetUrl: string): Promise<void> {
  const user = process.env.SMTP_USER;
  const pass = process.env.SMTP_PASSWORD;

  if (!user || !pass) {
    throw new Error("Email service is not configured (SMTP_USER / SMTP_PASSWORD missing).");
  }

  const transporter = nodemailer.createTransport({
    host: "smtp.office365.com",
    port: 587,
    secure: false,
    auth: { user, pass },
    tls: { ciphers: "SSLv3" },
  });

  await transporter.sendMail({
    from: `"Lenog Task Management" <${user}>`,
    to: toEmail,
    subject: "Reset your Lenog Task Management password",
    text: [
      "Hello,",
      "",
      "You requested a password reset for your Lenog Task Management account.",
      "",
      "Click the link below to set a new password. This link expires in 1 hour.",
      "",
      resetUrl,
      "",
      "If you did not request this, you can safely ignore this email.",
      "",
      "— Lenog Task Management",
    ].join("\n"),
    html: `
      <div style="font-family:sans-serif;max-width:520px;margin:0 auto;padding:32px 24px;color:#1e293b;">
        <h2 style="margin:0 0 8px;font-size:20px;color:#1e293b;">Reset your password</h2>
        <p style="margin:0 0 24px;color:#475569;line-height:1.6;">
          You requested a password reset for your <strong>Lenog Task Management</strong> account.
          Click the button below to set a new password. This link expires in <strong>1 hour</strong>.
        </p>
        <a href="${resetUrl}"
           style="display:inline-block;background:#1D8A6E;color:#fff;text-decoration:none;
                  padding:12px 28px;border-radius:8px;font-weight:600;font-size:15px;">
          Reset Password
        </a>
        <p style="margin:24px 0 0;color:#94a3b8;font-size:13px;line-height:1.5;">
          If you didn't request this, you can safely ignore this email.<br/>
          — Lenog Task Management
        </p>
      </div>
    `,
  });
}
