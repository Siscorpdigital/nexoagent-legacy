// lib/crm/track.js — medición propia de aperturas y clics de las campañas.
//
//   Apertura: un píxel transparente de 1×1 que apunta a /api/t?a=o&q=<id del envío>&s=<firma>.
//   Clic:     cada enlace http(s) del mensaje se reescribe a /api/t?a=c&q=<id>&u=<url en base64url>&s=<firma>
//             y /api/t redirige (302) a la dirección original tras anotar el clic.
//
// La firma (HMAC) impide dos abusos: usar /api/t como redirección abierta hacia cualquier sitio,
// y inventar aperturas o clics de envíos que no existen. La clave se genera sola y se guarda en la
// base de datos (tabla crm.meta), así que no hay que configurar nada.
//
// El enlace de baja NO se reescribe nunca: tiene que ser directo y fiable.
import crypto from "crypto";

export const MAX_URL = 1800;

function b64u(buf) { return Buffer.from(buf).toString("base64url"); }
export function fromB64u(s) { return Buffer.from(String(s || ""), "base64url").toString("utf8"); }

export function sign(secret, action, queueId, url) {
  return crypto.createHmac("sha256", secret).update(action + "|" + queueId + "|" + (url || "")).digest("base64url").slice(0, 22);
}
export function validSig(secret, action, queueId, url, sig) {
  const a = Buffer.from(sign(secret, action, queueId, url));
  const b = Buffer.from(String(sig || ""));
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

function root(base) { return String(base).replace(/\/+$/, ""); }
export function openUrl(base, queueId, secret) {
  return root(base) + "/api/t?a=o&q=" + queueId + "&s=" + sign(secret, "o", queueId, "");
}
export function clickUrl(base, queueId, url, secret) {
  return root(base) + "/api/t?a=c&q=" + queueId + "&u=" + b64u(url) + "&s=" + sign(secret, "c", queueId, url);
}

function decodeAttr(v) { return String(v).replace(/&amp;/gi, "&").replace(/&#38;/g, "&").replace(/&#x26;/gi, "&"); }

// Reescribe los enlaces http(s) del HTML y añade el píxel de apertura.
// Devuelve { html, links } con la cantidad de enlaces reescritos.
export function applyTracking(html, base, queueId, secret) {
  const rootUrl = root(base);
  let links = 0;
  let out = String(html).replace(/(<a\b[^>]*?\shref\s*=\s*)(["'])([\s\S]*?)\2/gi, (m, pre, q, val) => {
    const url = decodeAttr(val).trim();
    if (!/^https?:\/\//i.test(url) || url.length > MAX_URL) return m;
    if (url.indexOf(rootUrl + "/api/unsub") === 0 || url.indexOf(rootUrl + "/api/t?") === 0) return m;
    links++;
    return pre + q + clickUrl(rootUrl, queueId, url, secret).replace(/&/g, "&amp;") + q;
  });
  const pixel = '<img src="' + openUrl(rootUrl, queueId, secret).replace(/&/g, "&amp;") + '" width="1" height="1" alt="" style="display:block;border:0;width:1px;height:1px;opacity:0">';
  out = /<\/body>/i.test(out) ? out.replace(/<\/body>/i, pixel + "</body>") : out + pixel;
  return { html: out, links };
}

// GIF transparente de 1×1 (43 bytes)
export const PIXEL = Buffer.from("R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7", "base64");

// ---------- con base de datos ----------
let cachedSecret = null;
export async function getSecret(db) {
  if (cachedSecret) return cachedSecret;
  let r = await db.sql("SELECT value FROM crm.meta WHERE key = 'track_secret'");
  if (!r.rowCount) {
    await db.sql("INSERT INTO crm.meta (key, value, updated_at) VALUES ('track_secret', $1, $2) ON CONFLICT (key) DO NOTHING", [crypto.randomBytes(32).toString("hex"), Date.now()]);
    r = await db.sql("SELECT value FROM crm.meta WHERE key = 'track_secret'");
  }
  cachedSecret = r.rows[0].value;
  return cachedSecret;
}

export async function recordOpen(db, queueId, now) {
  await db.sql("UPDATE crm.queue SET opened_at = COALESCE(opened_at, $2), open_count = open_count + 1 WHERE id = $1", [queueId, now]);
}

// Un clic implica una apertura (si el cliente de correo bloquea las imágenes, el píxel no llega).
export async function recordClick(db, queueId, url, now) {
  await db.sql(
    `WITH q AS (
       UPDATE crm.queue SET clicked_at = COALESCE(clicked_at, $2), click_count = click_count + 1, opened_at = COALESCE(opened_at, $2)
        WHERE id = $1 RETURNING campaign_id)
     INSERT INTO crm.clicks (queue_id, campaign_id, url, n, first_at, last_at)
     SELECT $1, campaign_id, $3, 1, $2, $2 FROM q
     ON CONFLICT (queue_id, url) DO UPDATE SET n = crm.clicks.n + 1, last_at = $2`,
    [queueId, now, url]
  );
}
