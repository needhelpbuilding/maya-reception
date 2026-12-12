// Supabase Auth "Send SMS" hook: delivers the patient app's sign-in code on
// WhatsApp with the approved authentication template maya_login_code.
// The code is never stored or logged.
import { fromSupabase } from "../_signature.ts";
import { postWhatsApp, waNumber } from "../send-messages/whatsapp.ts";

const env = (name: string) => Deno.env.get(name) ?? "";
const refuse = (http_code: number, message: string) => Response.json({ error: { http_code, message } }, { status: http_code });

Deno.serve(async (req) => {
  const body = await req.text();
  if (!(await fromSupabase(body, req.headers, env("SEND_SMS_HOOK_SECRET")))) return refuse(401, "Forbidden");

  const { user, sms } = JSON.parse(body);
  const code = { type: "text", text: String(sms.otp) };
  const r = await postWhatsApp(
    {
      messaging_product: "whatsapp",
      to: waNumber(user.phone),
      type: "template",
      template: {
        name: "maya_login_code",
        language: { code: "en" },
        // Authentication templates repeat the code in their "Copy code" button.
        components: [
          { type: "body", parameters: [code] },
          { type: "button", sub_type: "url", index: "0", parameters: [code] },
        ],
      },
    },
    { token: env("WHATSAPP_TOKEN"), phoneNumberId: env("WHATSAPP_PHONE_NUMBER_ID"), version: env("WHATSAPP_API_VERSION") || "v23.0" },
  );
  return r.ok ? Response.json({}) : refuse(502, "The code could not be sent.");
});
