// lib/crm/mail.js — cliente mínimo de Resend (https://resend.com/docs/api-reference)
// RESEND_API_URL solo existe para poder probar contra un servidor simulado.
//
// Claves: una clave de Resend solo envía desde los dominios verificados en SU cuenta.
//   RESEND_API_KEY                  clave general
//   RESEND_API_KEY_<DOMINIO>        clave propia de un dominio; ej.: RESEND_API_KEY_PREVISIONFAMILIAR_COM_VE
//                                   (el dominio en mayúsculas y con «_» en lugar de «.» y «-»)
const API = (process.env.RESEND_API_URL || "https://api.resend.com").replace(/\/+$/, "");

// Nombre de la variable con la clave propia de un dominio.
export function domainKeyName(domainOrSender) { return "RESEND_API_KEY_" + String(domainOrSender || "").split("@").pop().toUpperCase().replace(/[^A-Z0-9]/g, "_"); }

// Clave que corresponde a un remitente (o a un dominio): { key, own, name } o null si no hay ninguna.
export function keyFor(senderOrDomain) {
  const domain = String(senderOrDomain || "").split("@").pop().toLowerCase();
  const name = domainKeyName(domain);
  if (process.env[name]) return { key: process.env[name], own: true, name };
  if (process.env.RESEND_API_KEY) return { key: process.env.RESEND_API_KEY, own: false, name: "RESEND_API_KEY" };
  return null;
}

// ¿Hay alguna clave configurada (general o de un dominio)?
export function configured() {
  return !!process.env.RESEND_API_KEY || Object.keys(process.env).some((k) => /^RESEND_API_KEY_[A-Z0-9_]+$/.test(k) && process.env[k]);
}

async function call(method, path, body, extraHeaders, key) {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 25000);
  try {
    const res = await fetch(API + path, {
      method,
      headers: Object.assign({
        Authorization: "Bearer " + key,
        "Content-Type": "application/json",
        "User-Agent": "previsionfamiliar-crm/1.0",
      }, extraHeaders || {}),
      body: body ? JSON.stringify(body) : undefined,
      signal: ctl.signal,
      cache: "no-store",
    });
    let data = null;
    try { data = await res.json(); } catch { /* sin cuerpo JSON */ }
    return { ok: res.ok, status: res.status, data };
  } catch (e) {
    return { ok: false, status: 0, data: null, error: e && e.name === "AbortError" ? "tiempo de espera agotado" : String((e && e.message) || e) };
  } finally {
    clearTimeout(timer);
  }
}

// Resend responde 429 con name «daily_quota_exceeded» / «monthly_quota_exceeded» cuando se agota la cuota del plan.
// No es un fallo pasajero: reintentar no sirve y hay que parar la campaña sin perder los pendientes.
function isQuota(r) { return r.status === 429 && /quota/i.test(JSON.stringify(r.data || {})); }

function errorText(r) {
  if (isQuota(r)) return "Resend: se agotó la cuota de envíos de tu plan (diaria o mensual). Reanuda la campaña cuando se renueve la cuota o sube de plan.";
  const d = r.data || {};
  return String(d.message || (d.error && d.error.message) || r.error || ("HTTP " + r.status)).slice(0, 300);
}

// Clasifica un fallo para decidir qué hacer con los mensajes afectados:
//   retry  -> transitorio (red, 429, 5xx): se reintenta en la siguiente pasada
//   fatal  -> afecta a toda la campaña (clave inválida, dominio no verificado): se pausa
//   reject -> este mensaje en concreto no se puede enviar
export function classify(r) {
  if (r.ok) return "ok";
  if (isQuota(r)) return "fatal";
  if (r.status === 0 || r.status === 429 || r.status >= 500) return "retry";
  if (r.status === 401 || r.status === 403) return "fatal";
  return "reject";
}

// Dominios de la cuenta y su estado de verificación: { 'dominio.com': 'verified' | ... }
export async function domainStatus(key) {
  const r = await call("GET", "/domains", null, null, key);
  if (!r.ok) {
    // Las claves «solo envío» de Resend no pueden listar dominios: no es un fallo, solo no se puede comprobar.
    const restricted = (r.status === 401 || r.status === 403) && /restricted/i.test(JSON.stringify(r.data || {}));
    return { ok: false, restricted, status: r.status, error: errorText(r), domains: {} };
  }
  const out = {};
  ((r.data && r.data.data) || []).forEach((d) => { out[String(d.name).toLowerCase()] = d.status; });
  return { ok: true, domains: out };
}

export async function sendOne(msg, idempotencyKey, key) {
  const r = await call("POST", "/emails", msg, idempotencyKey ? { "Idempotency-Key": idempotencyKey } : null, key);
  return { ok: r.ok, status: r.status, id: r.ok && r.data ? r.data.id : "", error: r.ok ? "" : errorText(r), kind: classify(r) };
}

const PAUSE_MS = Number(process.env.RESEND_PAUSE_MS || 520); // el límite por defecto de Resend es 2 peticiones/s
const sleep = (ms) => (ms > 0 ? new Promise((res) => setTimeout(res, ms)) : Promise.resolve());

// Envía hasta 100 mensajes en una sola petición. Devuelve un resultado por mensaje, en el mismo orden.
// Si el proveedor rechaza el lote (p. ej. una dirección inválida), se divide por mitades hasta aislar
// al culpable: pocas peticiones en vez de una por mensaje. `deadline` (ms epoch) limita el tiempo:
// lo que no alcance a enviarse queda como «reintentar» para la siguiente pasada.
export async function sendBatch(msgs, idempotencyKey, deadline, key) {
  const r = await call("POST", "/emails/batch", msgs, idempotencyKey ? { "Idempotency-Key": idempotencyKey } : null, key);
  if (r.ok && r.data && Array.isArray(r.data.data) && r.data.data.length === msgs.length) {
    return msgs.map((m, i) => ({ ok: true, status: 200, id: r.data.data[i].id || "", error: "", kind: "ok" }));
  }
  const kind = r.ok ? "retry" : classify(r);
  const err = r.ok ? "Respuesta inesperada del proveedor" : errorText(r);
  if (kind === "reject" && msgs.length > 1) {
    if (deadline && Date.now() + 2 * PAUSE_MS + 4000 > deadline) {
      return msgs.map(() => ({ ok: false, status: r.status, id: "", error: "Se agotó el tiempo de esta pasada; se reintenta", kind: "retry" }));
    }
    const mid = Math.ceil(msgs.length / 2);
    await sleep(PAUSE_MS);
    const left = await sendBatch(msgs.slice(0, mid), idempotencyKey && idempotencyKey + "a", deadline, key);
    await sleep(PAUSE_MS);
    const right = await sendBatch(msgs.slice(mid), idempotencyKey && idempotencyKey + "b", deadline, key);
    return left.concat(right);
  }
  return msgs.map(() => ({ ok: false, status: r.status, id: "", error: err, kind }));
}
