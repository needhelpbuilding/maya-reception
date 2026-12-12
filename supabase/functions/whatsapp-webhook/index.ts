// Meta calls this with delivery reports (Delivered, Read, Failed) and with the
// messages people send to the hospital's WhatsApp number. Replies appear in
// reception's Support page.
import { createClient } from "npm:@supabase/supabase-js@2";
import { fromMeta } from "../_signature.ts";

const env = (name: string) => Deno.env.get(name) ?? "";
const STATUS: Record<string, string> = { delivered: "Delivered", read: "Read", failed: "Failed" };

Deno.serve(async (req) => {
  if (req.method === "GET") {
    const q = new URL(req.url).searchParams;
    const ok = env("WHATSAPP_VERIFY_TOKEN") && q.get("hub.verify_token") === env("WHATSAPP_VERIFY_TOKEN");
    return ok ? new Response(q.get("hub.challenge") ?? "") : new Response("Forbidden", { status: 403 });
  }

  const body = await req.text();
  if (!(await fromMeta(body, req.headers.get("x-hub-signature-256"), env("WHATSAPP_APP_SECRET")))) return new Response("Forbidden", { status: 403 });

  const db = createClient(env("SUPABASE_URL"), env("SUPABASE_SERVICE_ROLE_KEY"), { auth: { persistSession: false } });
  let broken = false;
  for (const entry of JSON.parse(body).entry ?? []) {
    for (const { value } of entry.changes ?? []) {
      if (value?.metadata?.phone_number_id !== env("WHATSAPP_PHONE_NUMBER_ID")) continue;
      for (const s of value.statuses ?? []) {
        if (!STATUS[s.status]) continue;
        const { error } = await db.rpc("set_delivery_status", { p_provider_id: s.id, p_status: STATUS[s.status], p_error: s.errors?.[0]?.title ?? null });
        broken ||= !!error;
      }
      for (const m of value.messages ?? []) {
        if (m.type === "reaction") continue;
        const { error } = await db.rpc("receive_whatsapp", {
          p_phone: m.from,
          p_name: value.contacts?.[0]?.profile?.name ?? "",
          p_text: m.text?.body ?? m.button?.text ?? "",
          p_message_id: m.id,
        });
        broken ||= !!error;
      }
    }
  }
  // Anything but 200 makes Meta send the same report again later.
  return new Response(broken ? "Try again" : "ok", { status: broken ? 500 : 200 });
});
