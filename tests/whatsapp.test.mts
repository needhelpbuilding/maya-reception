// Run with: npm test
import { test } from "node:test";
import assert from "node:assert/strict";
import { buildMessage, send, waNumber } from "../supabase/functions/send-whatsapp/whatsapp.ts";

const msg = { id: "1", phone_number: "+91 9876543210", template_type: "enquiry_received", message_content: "Full text\nhere", template_params: ["ENQ-1001"], language: "hi" };
const cfg = { token: "t", phoneNumberId: "1", version: "v23.0" };
const reply = (status: number, body: unknown) => (async () => new Response(JSON.stringify(body), { status })) as typeof fetch;

test("numbers get the country code once", () => {
  assert.equal(waNumber("+91 98765 43210"), "919876543210");
  assert.equal(waNumber("9876543210"), "919876543210");
});

test("an enquiry uses its own template and the patient's language", () => {
  const m = buildMessage(msg);
  assert.equal(m.template.name, "maya_enquiry_received");
  assert.equal(m.template.language.code, "hi");
  assert.deepEqual(m.template.components[0].parameters, [{ type: "text", text: "ENQ-1001" }]);
});

test("a message without parameters goes in the general template, on one line", () => {
  const m = buildMessage({ ...msg, template_type: "doctor_reschedule", template_params: null });
  assert.equal(m.template.name, "maya_update");
  assert.equal(m.template.components[0].parameters[0].text, "Full text here");
});

test("only a message WhatsApp accepted counts as sent", async () => {
  assert.deepEqual(await send(msg, cfg, reply(200, { messages: [{ id: "wamid.1" }] })), { ok: true, id: "wamid.1" });
  assert.deepEqual(await send(msg, cfg, reply(400, { error: { message: "bad number" } })), { ok: false, retry: false, error: "bad number" });
  const busy = await send(msg, cfg, reply(429, {}));
  assert.ok(!busy.ok && busy.retry);
  const down = await send(msg, cfg, (async () => { throw new TypeError("x"); }) as typeof fetch);
  assert.ok(!down.ok && !down.retry);
});
