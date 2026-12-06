// lib/crm/webhook.js — webhook de Resend (entregado, rebote, spam): verificación de firma y aplicación del evento.
//
// Resend firma los avisos con Svix (https://docs.svix.com/receiving/verifying-payloads/how-manual):
//   cabeceras:  svix-id, svix-timestamp, svix-signature  ("v1,<base64>" — pueden ir varias separadas por espacios)
//   contenido firmado:  "<svix-id>.<svix-timestamp>.<cuerpo sin tocar>"
//   clave:  el secreto "whsec_<base64>" sin el prefijo y decodificado de base64
//   firma:  base64( HMAC-SHA256(clave, contenido) )
import crypto from "crypto";
import db from "./db.js";

export const TOLERANCE_SEC = 5 * 60;

function header(headers, name) {
  const v = headers && (headers[name] != null ? headers[name] : headers[name.toLowerCase()]);
  return Array.isArray(v) ? String(v[0] || "") : String(v == null ? "" : v);
}

// Secretos de firma configurados: RESEND_WEBHOOK_SECRET y cualquier RESEND_WEBHOOK_SECRET_<algo>.
export function secretsFromEnv(env) {
  return Object.keys(env || {}).filter((k) => k === "RESEND_WEBHOOK_SECRET" || /^RESEND_WEBHOOK_SECRET_[A-Z0-9_]+$/.test(k))
    .sort().map((k) => String(env[k] || "").trim()).filter(Boolean);
}

// Devuelve { ok: true } o { ok: false, error }. `secret` puede ser uno o varios (se acepta si firma cualquiera).
export function verifySvix(rawBody, headers, secret, nowMs) {
  if (Array.isArray(secret)) {
    if (!secret.length) return { ok: false, error: "Falta el secreto del webhook." };
    let last = null;
    for (const sec of secret) { last = verifySvix(rawBody, headers, sec, nowMs); if (last.ok) return last; }
    return last;
  }
  if (!secret) return { ok: false, error: "Falta el secreto del webhook." };
  const id = header(headers, "svix-id");
  const ts = header(headers, "svix-timestamp");
  const sigHeader = header(headers, "svix-signature");
  if (!id || !ts || !sigHeader) return { ok: false, error: "Faltan las cabeceras de firma." };
  const tsNum = Number(ts);
  if (!Number.isFinite(tsNum)) return { ok: false, error: "Marca de tiempo no válida." };
  if (Math.abs((nowMs || Date.now()) / 1000 - tsNum) > TOLERANCE_SEC) return { ok: false, error: "La marca de tiempo está fuera de tolerancia." };

  const key = Buffer.from(String(secret).replace(/^whsec_/, ""), "base64");
  const expected = crypto.createHmac("sha256", key).update(id + "." + ts + "." + rawBody).digest();
  const given = sigHeader.split(" ").map((p) => p.trim()).filter(Boolean).map((p) => {
    const i = p.indexOf(",");
    return i < 0 ? null : { v: p.slice(0, i), sig: p.slice(i + 1) };
  }).filter((x) => x && x.v === "v1");
  for (const g of given) {
    const buf = Buffer.from(g.sig, "base64");
    if (buf.length === expected.length && crypto.timingSafeEqual(buf, expected)) return { ok: true };
  }
  return { ok: false, error: "Firma no válida." };
}

// Traduce un aviso de Resend a lo que nos interesa, o null si no es un evento que registremos.
//   kind: delivered | bounced | complained
//   hard: el rebote es definitivo (hay que dejar de escribir a esa dirección)
export function interpret(evt) {
  if (!evt || typeof evt !== "object" || typeof evt.type !== "string" || !evt.data || typeof evt.data !== "object") return null;
  const emailId = typeof evt.data.email_id === "string" ? evt.data.email_id : "";
  if (!emailId) return null;
  const when = Date.parse(evt.created_at);
  const at = Number.isFinite(when) ? when : null;
  switch (evt.type) {
    case "email.delivered": return { kind: "delivered", emailId, at };
    case "email.complained": return { kind: "complained", emailId, at, hard: true };
    case "email.suppressed": return { kind: "bounced", emailId, at, bounceType: "suppressed", hard: true };
    case "email.bounced": {
      const b = evt.data.bounce || {};
      const type = String(b.type || "").toLowerCase().replace(/[^a-z]/g, "").slice(0, 20) || "unknown";
      const sub = String(b.subType || "").toLowerCase();
      return { kind: "bounced", emailId, at, bounceType: type, hard: type === "permanent" || sub === "suppressed" };
    }
    default: return null;
  }
}

async function suppress(contactId, reason, note, now) {
  await db.sql("UPDATE crm.contacts SET unsub = TRUE, unsub_at = COALESCE(unsub_at, $2), unsub_reason = $3, updated_at = $2 WHERE id = $1 AND unsub = FALSE", [contactId, now, reason]);
  await db.sql("UPDATE crm.queue SET status = 'skipped', error = $2 WHERE contact_id = $1 AND status = 'pending'", [contactId, note]);
}

// Aplica un evento ya interpretado. Es idempotente: Resend reintenta y puede repetir o desordenar avisos.
export async function applyEvent(ev, now) {
  const at = ev.at || now;
  let r;
  if (ev.kind === "delivered") {
    r = await db.sql("UPDATE crm.queue SET delivered_at = COALESCE(delivered_at, $2) WHERE provider_id = $1 RETURNING contact_id", [ev.emailId, at]);
  } else if (ev.kind === "bounced") {
    r = await db.sql("UPDATE crm.queue SET bounced_at = COALESCE(bounced_at, $2), bounce_type = $3 WHERE provider_id = $1 RETURNING contact_id", [ev.emailId, at, ev.bounceType || "unknown"]);
    if (ev.hard) for (const row of r.rows) await suppress(row.contact_id, "rebote", "Dirección con rebote definitivo", now);
  } else if (ev.kind === "complained") {
    r = await db.sql("UPDATE crm.queue SET complained_at = COALESCE(complained_at, $2) WHERE provider_id = $1 RETURNING contact_id", [ev.emailId, at]);
    for (const row of r.rows) await suppress(row.contact_id, "spam", "Marcó un correo como spam", now);
  }
  return r ? r.rowCount : 0;
}

export async function handleWebhook(raw, headers, now) {
  now = now || Date.now();
  const secrets = secretsFromEnv(process.env);
  if (!secrets.length) return { status: 503, body: { error: "RESEND_WEBHOOK_SECRET no está configurada en Vercel." } };
  if (!raw) return { status: 400, body: { error: "Cuerpo vacío." } };
  const v = verifySvix(raw, headers, secrets, now);
  if (!v.ok) { console.warn("resend-webhook rechazado:", v.error); return { status: 401, body: { error: v.error } }; }

  let evt;
  try { evt = JSON.parse(raw); } catch { return { status: 400, body: { error: "JSON no válido." } }; }
  if (!db.hasDB()) return { status: 503, body: { error: "Base de datos no configurada." } };

  try {
    // Cualquier aviso con firma válida demuestra que la conexión funciona.
    await db.sql("INSERT INTO crm.meta (key, value, updated_at) VALUES ('webhook_last', $1, $2) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = EXCLUDED.updated_at", [String((evt && evt.type) || "").slice(0, 60), now]);
    const ev = interpret(evt);
    if (!ev) return { status: 200, body: { ok: true, ignored: true } };
    const matched = await applyEvent(ev, now);
    // Si el id no es de este CRM (otro uso de la misma cuenta de Resend) se responde 200 igualmente: un error haría que Resend reintente.
    return { status: 200, body: { ok: true, matched } };
  } catch (e) {
    console.error("resend-webhook error", e);
    return { status: 500, body: { error: "Error del servidor" } }; // Resend reintentará
  }
}
