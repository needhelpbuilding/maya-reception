// Sends queued rows of public.notifications through Meta's WhatsApp Cloud API.
// Run every minute by pg_cron; setup steps are in reception/README.md.
import { createClient } from "npm:@supabase/supabase-js@2";
import { send, type QueuedMessage } from "./whatsapp.ts";

const env = (name: string) => Deno.env.get(name) ?? "";

Deno.serve(async (req) => {
  // Only the scheduled job knows this secret.
  const secret = env("CRON_SECRET");
  if (!secret || req.headers.get("x-cron-secret") !== secret) return new Response("Forbidden", { status: 403 });

  const token = env("WHATSAPP_TOKEN");
  const phoneNumberId = env("WHATSAPP_PHONE_NUMBER_ID");
  if (!token || !phoneNumberId) return Response.json({ error: "WhatsApp is not configured" }, { status: 503 });

  const db = createClient(env("SUPABASE_URL"), env("SUPABASE_SERVICE_ROLE_KEY"), { auth: { persistSession: false } });
  const { data, error } = await db.rpc("claim_whatsapp_messages", { p_limit: 20 });
  if (error) return Response.json({ error: error.message }, { status: 500 });

  let sent = 0;
  let failed = 0;
  for (const m of (data ?? []) as QueuedMessage[]) {
    const r = await send(m, { token, phoneNumberId, version: env("WHATSAPP_API_VERSION") || "v23.0" });
    const patch = r.ok
      ? { delivery_status: "Sent", sent_at: new Date().toISOString(), provider_message_id: r.id, error_message: null }
      : r.retry
        ? { error_message: r.error }
        : { delivery_status: "Failed", error_message: r.error };
    await db.from("notifications").update(patch).eq("id", m.id);
    if (r.ok) sent++;
    else failed++;
  }
  return Response.json({ sent, failed });
});
