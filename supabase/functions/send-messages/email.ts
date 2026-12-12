// The email copy of a queued message, sent through Resend (resend.com).
import type { QueuedMessage, SendResult } from "./whatsapp.ts";

const escape = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** Turns the https links in our own text into real links; everything else stays plain text. */
const linked = (s: string) => escape(s).replace(/https:\/\/[^\s<]+[^\s<.,]/g, (u) => `<a href="${u}" style="color:#123f7a">${u}</a>`);

export function buildEmail(m: QueuedMessage, from: string) {
  const hi = m.language === "hi";
  const footer = hi
    ? "माया हॉस्पिटल, लखीमपुर खीरी · रिसेप्शन +91 9161103325 · आपात स्थिति +91 9839752108"
    : "Maya Hospital, Lakhimpur Kheri · Reception +91 9161103325 · Emergency +91 9839752108";
  const subject = (m.subject ?? "Maya Hospital").replace(/\s+/g, " ");
  return {
    from,
    to: [m.email_address],
    subject,
    text: `${m.message_content}\n\n${footer}`,
    html: `<!doctype html><html lang="${hi ? "hi" : "en"}"><body style="margin:0;background:#f5faff;padding:32px 16px;font-family:Montserrat,Arial,sans-serif">
<table role="presentation" width="100%" style="max-width:560px;margin:0 auto;background:#ffffff;border:1px solid #dceaf7;border-radius:20px" cellpadding="0" cellspacing="0">
<tr><td style="background:#12314e;border-radius:19px 19px 0 0;padding:24px 32px;color:#ffffff;font-family:Cinzel,Georgia,serif;font-size:22px">Maya Hospital</td></tr>
<tr><td style="padding:32px;color:#12314e;font-size:16px;line-height:1.6"><h1 style="margin:0 0 16px;font-size:20px;font-weight:600">${escape(subject)}</h1><p style="margin:0">${linked(m.message_content)}</p></td></tr>
<tr><td style="padding:0 32px 28px;color:#50677d;font-size:13px;line-height:1.6">${footer}</td></tr>
</table></body></html>`,
  };
}

export async function sendEmail(m: QueuedMessage, cfg: { apiKey: string; from: string }, http: typeof fetch = fetch): Promise<SendResult> {
  try {
    const res = await http("https://api.resend.com/emails", {
      method: "POST",
      // The same key is never delivered twice, so a retry is safe.
      headers: { Authorization: `Bearer ${cfg.apiKey}`, "Content-Type": "application/json", "Idempotency-Key": m.id },
      body: JSON.stringify(buildEmail(m, cfg.from)),
    });
    const body = await res.json().catch(() => ({}));
    if (res.ok && body?.id) return { ok: true, id: body.id };
    return { ok: false, retry: [401, 403, 429].includes(res.status) || res.status >= 500, error: String(body?.message ?? `Email service answered ${res.status}`).slice(0, 300) };
  } catch {
    return { ok: false, retry: true, error: "No answer from the email service" };
  }
}
