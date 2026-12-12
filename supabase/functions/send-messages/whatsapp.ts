// What each queued message becomes in Meta's WhatsApp Cloud API.
// WhatsApp only lets a business start a chat with a template approved in
// WhatsApp Manager. Each event has one, named maya_<event>, in the same words
// as public.message_templates (scripts/whatsapp-templates.mjs submits them).

export interface QueuedMessage {
  id: string;
  channel: "whatsapp" | "email";
  recipient_name: string;
  phone_number: string | null;
  email_address: string | null;
  subject: string | null;
  template_type: string;
  message_content: string;
  template_params: string[] | null;
  language: string;
}

export type SendResult = { ok: true; id: string } | { ok: false; retry: boolean; error: string };

/** "+91 98765 43210" → "919876543210" */
export function waNumber(phone: string): string {
  const digits = phone.replace(/\D/g, "");
  return digits.length === 10 ? `91${digits}` : digits;
}

export function buildMessage(m: QueuedMessage) {
  // Text typed by reception has no parameters: it fills the general template.
  const params = m.template_params ?? [m.message_content];
  return {
    messaging_product: "whatsapp",
    to: waNumber(m.phone_number ?? ""),
    type: "template",
    template: {
      name: m.template_params ? `maya_${m.template_type}` : "maya_general",
      language: { code: m.language === "hi" ? "hi" : "en" },
      // WhatsApp rejects line breaks and long runs of spaces in parameters.
      components: [{ type: "body", parameters: params.map((p) => ({ type: "text", text: String(p).replace(/\s+/g, " ").trim().slice(0, 1000) })) }],
    },
  };
}

export interface WhatsAppConfig {
  token: string;
  phoneNumberId: string;
  version: string;
}

export async function postWhatsApp(message: unknown, cfg: WhatsAppConfig, http: typeof fetch = fetch): Promise<SendResult> {
  try {
    const res = await http(`https://graph.facebook.com/${cfg.version}/${cfg.phoneNumberId}/messages`, {
      method: "POST",
      headers: { Authorization: `Bearer ${cfg.token}`, "Content-Type": "application/json" },
      body: JSON.stringify(message),
    });
    const body = await res.json().catch(() => ({}));
    const id = body?.messages?.[0]?.id;
    if (res.ok && id) return { ok: true, id };
    const reason = body?.error?.message ?? `WhatsApp answered ${res.status}`;
    // Busy, or a wrong token: the message itself is fine, so keep it queued.
    return { ok: false, retry: res.status === 429 || res.status === 401 || res.status >= 500, error: String(reason).slice(0, 300) };
  } catch {
    // The request may have reached WhatsApp, so it is not repeated: better one
    // missing message than the same one twice.
    return { ok: false, retry: false, error: "No answer from WhatsApp" };
  }
}

export const sendWhatsApp = (m: QueuedMessage, cfg: WhatsAppConfig, http: typeof fetch = fetch) => postWhatsApp(buildMessage(m), cfg, http);
