// Sends queued rows of public.notifications: WhatsApp through Meta's Cloud API,
// email through Resend. Run every minute by pg_cron; setup is in README.md.
import { createClient } from "npm:@supabase/supabase-js@2";
import { sendWhatsApp, type QueuedMessage, type SendResult } from "./whatsapp.ts";
import { sendEmail } from "./email.ts";

const env = (name: string) => Deno.env.get(name) ?? "";

Deno.serve(async (req) => {
  // Only the scheduled job knows this secret.
  const secret = env("CRON_SECRET");
  if (!secret || req.headers.get("x-cron-secret") !== secret) return new Response("Forbidden", { status: 403 });

  const channels: Record<string, ((m: QueuedMessage) => Promise<SendResult>) | null> = {
    whatsapp:
      env("WHATSAPP_TOKEN") && env("WHATSAPP_PHONE_NUMBER_ID")
        ? (m) => sendWhatsApp(m, { token: env("WHATSAPP_TOKEN"), phoneNumberId: env("WHATSAPP_PHONE_NUMBER_ID"), version: env("WHATSAPP_API_VERSION") || "v23.0" })
        : null,
    email: env("RESEND_API_KEY") && env("EMAIL_FROM") ? (m) => sendEmail(m, { apiKey: env("RESEND_API_KEY"), from: env("EMAIL_FROM") }) : null,
  };

  const db = createClient(env("SUPABASE_URL"), env("SUPABASE_SERVICE_ROLE_KEY"), { auth: { persistSession: false } });
  const report: Record<string, unknown> = {};
  for (const [channel, deliver] of Object.entries(channels)) {
    if (!deliver) {
      report[channel] = "not configured";
      continue;
    }
    const { data, error } = await db.rpc("claim_messages", { p_channel: channel, p_limit: 20 });
    if (error) return Response.json({ error: error.message }, { status: 500 });
    let sent = 0;
    let failed = 0;
    for (const m of (data ?? []) as QueuedMessage[]) {
      const r = await deliver(m);
      const patch = r.ok
        ? { delivery_status: "Sent", sent_at: new Date().toISOString(), provider_message_id: r.id, error_message: null }
        : r.retry
          ? { error_message: r.error }
          : { delivery_status: "Failed", error_message: r.error };
      await db.from("notifications").update(patch).eq("id", m.id);
      if (r.ok) sent++;
      else failed++;
    }
    report[channel] = { sent, failed };
  }
  return Response.json(report);
});
