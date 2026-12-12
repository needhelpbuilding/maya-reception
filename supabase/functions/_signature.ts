// Checks that a webhook really came from the service that says it sent it.
const bytes = (s: string) => new TextEncoder().encode(s);

async function hmac(key: Uint8Array, message: string): Promise<Uint8Array> {
  const k = await crypto.subtle.importKey("raw", key as BufferSource, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return new Uint8Array(await crypto.subtle.sign("HMAC", k, bytes(message)));
}

function same(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

/** Meta: X-Hub-Signature-256: sha256=<hex>, keyed with the app secret. */
export async function fromMeta(body: string, header: string | null, appSecret: string): Promise<boolean> {
  if (!header || !appSecret) return false;
  const hex = [...(await hmac(bytes(appSecret), body))].map((b) => b.toString(16).padStart(2, "0")).join("");
  return same(header, `sha256=${hex}`);
}

/** Supabase Auth hooks follow the Standard Webhooks scheme; the secret looks like v1,whsec_<base64>. */
export async function fromSupabase(body: string, headers: Headers, secret: string, now = Date.now()): Promise<boolean> {
  const id = headers.get("webhook-id");
  const time = headers.get("webhook-timestamp");
  const given = headers.get("webhook-signature");
  if (!id || !time || !given || !secret || Math.abs(now / 1000 - Number(time)) > 300) return false;
  const key = Uint8Array.from(atob(secret.replace(/^v1,/, "").replace(/^whsec_/, "")), (c) => c.charCodeAt(0));
  const expected = `v1,${btoa(String.fromCharCode(...(await hmac(key, `${id}.${time}.${body}`))))}`;
  return given.split(" ").some((g) => same(g, expected));
}
