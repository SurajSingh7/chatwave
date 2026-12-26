import nodemailer from "nodemailer";
import { env } from "../../config/env.js";

// Gmail SMTP with an App Password (SMTP_USER / SMTP_PASS in .env)
export const isMailConfigured = Boolean(env.smtp.user && env.smtp.pass);

const transport = isMailConfigured
  ? nodemailer.createTransport({ service: "gmail", auth: { user: env.smtp.user, pass: env.smtp.pass } })
  : null;

const escape = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);

// A simple ChatWave email: a title, lines of text and an optional button
export async function sendMail({ to, subject, title, lines: allLines = [], button }) {
  if (!transport) throw new Error("Email isn't set up (SMTP_USER / SMTP_PASS in the backend .env)");
  const lines = allLines.filter(Boolean);
  const html = `
    <div style="font-family:Arial,sans-serif;max-width:560px;margin:auto;color:#111b21">
      <div style="background:#008069;color:#fff;padding:14px 20px;border-radius:12px 12px 0 0;font-weight:bold">ChatWave</div>
      <div style="border:1px solid #e9edef;border-top:0;padding:20px;border-radius:0 0 12px 12px">
        <h2 style="margin:0 0 12px;font-size:18px">${escape(title)}</h2>
        ${lines.map((l) => `<p style="margin:0 0 8px;font-size:14px;line-height:1.5">${escape(l)}</p>`).join("")}
        ${button ? `<a href="${escape(button.url)}" style="display:inline-block;margin-top:12px;background:#008069;color:#fff;padding:10px 16px;border-radius:8px;text-decoration:none;font-weight:bold">${escape(button.label)}</a>` : ""}
      </div>
    </div>`;
  await transport.sendMail({
    from: `"ChatWave alerts" <${env.smtp.user}>`,
    to: to.join(", "),
    subject: `[ChatWave] ${subject}`,
    text: [title, "", ...lines, button ? `\n${button.label}: ${button.url}` : ""].join("\n"),
    html,
  });
}
