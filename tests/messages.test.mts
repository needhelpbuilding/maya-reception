// Run with: npm test
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { buildMessage, sendWhatsApp, waNumber, type QueuedMessage } from "../supabase/functions/send-messages/whatsapp.ts";
import { buildEmail, sendEmail } from "../supabase/functions/send-messages/email.ts";
import { fromMeta, fromSupabase } from "../supabase/functions/_signature.ts";
// @ts-expect-error plain script without types
import { templates } from "../scripts/whatsapp-templates.mjs";

const msg: QueuedMessage = {
  id: "1", channel: "whatsapp", recipient_name: "Asha", phone_number: "+91 9876543210", email_address: "asha@example.in", subject: "Your bill",
  template_type: "enquiry_received", message_content: "See https://patient.example.in. <b>Full</b>\nhere", template_params: ["ENQ-1001"], language: "hi",
};
const cfg = { token: "t", phoneNumberId: "1", version: "v23.0" };
const mail = { apiKey: "k", from: "Maya Hospital <care@example.in>" };
const reply = (status: number, body: unknown) => (async () => new Response(JSON.stringify(body), { status })) as typeof fetch;
const down = (async () => { throw new TypeError("x"); }) as typeof fetch;

test("numbers get the country code once", () => {
  assert.equal(waNumber("+91 98765 43210"), "919876543210");
  assert.equal(waNumber("9876543210"), "919876543210");
});

test("each event uses its own template and the patient's language", () => {
  const m = buildMessage(msg);
  assert.equal(m.template.name, "maya_enquiry_received");
  assert.equal(m.template.language.code, "hi");
  assert.deepEqual(m.template.components[0].parameters, [{ type: "text", text: "ENQ-1001" }]);
});

test("a message typed by reception goes in the general template, on one line", () => {
  const m = buildMessage({ ...msg, template_type: "reminder", template_params: null, message_content: "Full text\nhere" });
  assert.equal(m.template.name, "maya_general");
  assert.equal(m.template.components[0].parameters[0].text, "Full text here");
});

test("only a message WhatsApp accepted counts as sent", async () => {
  assert.deepEqual(await sendWhatsApp(msg, cfg, reply(200, { messages: [{ id: "wamid.1" }] })), { ok: true, id: "wamid.1" });
  assert.deepEqual(await sendWhatsApp(msg, cfg, reply(400, { error: { message: "bad number" } })), { ok: false, retry: false, error: "bad number" });
  const busy = await sendWhatsApp(msg, cfg, reply(429, {}));
  assert.ok(!busy.ok && busy.retry);
  const lost = await sendWhatsApp(msg, cfg, down);
  assert.ok(!lost.ok && !lost.retry);
});

test("email carries the same text, safely escaped, and can be retried", async () => {
  const m = buildEmail(msg, mail.from);
  assert.deepEqual(m.to, ["asha@example.in"]);
  assert.ok(m.html.includes('href="https://patient.example.in"') && m.html.includes("&lt;b&gt;Full") && !m.html.includes("<b>"));
  assert.ok(m.html.includes('lang="hi"') && m.text.includes("9839752108"));
  assert.deepEqual(await sendEmail(msg, mail, reply(200, { id: "e1" })), { ok: true, id: "e1" });
  const bad = await sendEmail(msg, mail, reply(422, { message: "bad address" }));
  assert.ok(!bad.ok && !bad.retry && bad.error === "bad address");
  const lost = await sendEmail(msg, mail, down);
  assert.ok(!lost.ok && lost.retry);
});

test("only signed webhooks are accepted", async () => {
  const sign = createHmac("sha256", "app").update("{}").digest("hex");
  assert.equal(await fromMeta("{}", `sha256=${sign}`, "app"), true);
  assert.equal(await fromMeta("{ }", `sha256=${sign}`, "app"), false);
  assert.equal(await fromMeta("{}", `sha256=${sign}`, ""), false);
  const key = Buffer.from("secret-key-of-the-hook");
  const at = String(Math.floor(Date.now() / 1000));
  const headers = new Headers({ "webhook-id": "a", "webhook-timestamp": at, "webhook-signature": `v1,${createHmac("sha256", key).update(`a.${at}.{}`).digest("base64")}` });
  const secret = `v1,whsec_${key.toString("base64")}`;
  assert.equal(await fromSupabase("{}", headers, secret), true);
  assert.equal(await fromSupabase("{}", headers, secret, Date.now() + 600_000), false);
  assert.equal(await fromSupabase("{1}", headers, secret), false);
});

test("every WhatsApp template has the right number of examples", () => {
  assert.equal(templates.length, 23 + 18 + 1);
  for (const t of templates.filter((x: { category: string }) => x.category === "UTILITY")) {
    const { text, example } = t.components[0];
    const numbers = [...new Set([...text.matchAll(/\{\{(\d+)\}\}/g)].map((m: RegExpMatchArray) => Number(m[1])))].sort();
    assert.deepEqual(numbers, example.body_text[0].map((_: string, i: number) => i + 1), `${t.name} ${t.language}`);
    assert.ok(!/^\{\{|\}\}$/.test(text), `${t.name} starts or ends with a variable, which WhatsApp refuses`);
  }
});
