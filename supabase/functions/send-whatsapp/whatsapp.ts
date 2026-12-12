// What each queued message becomes in Meta's WhatsApp Cloud API.
// WhatsApp only lets a business start a chat with a template approved in
// WhatsApp Manager, so every message goes out as one of three templates.

export interface QueuedMessage {
  id: string;
  phone_number: string;
  template_type: string;
  message_content: string;
  template_params: string[] | null;
  language: string;
}

/** Template names to create in WhatsApp Manager, in English and Hindi. */
const TEMPLATE: Record<string, string> = {
  enquiry_received: "maya_enquiry_received", // {{1}} enquiry number
  appointment_confirmation: "maya_booking_confirmed", // {{1}} booking, {{2}} doctor, {{3}} date, {{4}} time
};
const GENERAL = "maya_update"; // {{1}} the whole message

/** "+91 98765 43210" → "919876543210" */
export function waNumber(phone: string): string {
  const digits = phone.replace(/\D/g, "");
  return digits.length === 10 ? `91${digits}` : digits;
}

export function buildMessage(m: QueuedMessage) {
  const named = m.template_params ? TEMPLATE[m.template_type] : undefined;
  const params = named ? m.template_params! : [m.message_content];
  return {
    messaging_product: "whatsapp",
    to: waNumber(m.phone_number),
    type: "template",
    template: {
      name: named ?? GENERAL,
      language: { code: m.language === "hi" ? "hi" : "en" },
      // WhatsApp rejects line breaks and long runs of spaces in parameters.
      components: [{ type: "body", parameters: params.map((p) => ({ type: "text", text: String(p).replace(/\s+/g, " ").trim().slice(0, 1000) })) }],
    },
  };
}

export type SendResult = { ok: true; id: string } | { ok: false; retry: boolean; error: string };

export async function send(m: QueuedMessage, cfg: { token: string; phoneNumberId: string; version: string }, http: typeof fetch = fetch): Promise<SendResult> {
  try {
    const res = await http(`https://graph.facebook.com/${cfg.version}/${cfg.phoneNumberId}/messages`, {
      method: "POST",
      headers: { Authorization: `Bearer ${cfg.token}`, "Content-Type": "application/json" },
      body: JSON.stringify(buildMessage(m)),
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
