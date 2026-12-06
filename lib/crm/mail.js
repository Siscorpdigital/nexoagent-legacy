// lib/crm/mail.js — envío de las campañas.
//
// Proveedor principal: Google Workspace por SMTP (smtp.gmail.com), con la cuenta y la contraseña de
// aplicación que ya usa el cotizador (SMTP_USER / SMTP_PASS). Las campañas salen desde esa cuenta
// (no_responder@previsionfamiliar.com.ve). Google limita los envíos por cuenta (unos 2.000 al día y
// compartidos con las cotizaciones), por eso la cola respeta un tope diario (CRM_DAILY_LIMIT, 1.500 por defecto).
//
// Alternativa: Resend (https://resend.com/docs/api-reference), solo si se configura RESEND_API_KEY y
// CRM_PROVIDER=resend (o si no hay SMTP). RESEND_API_URL existe para probar contra un servidor simulado.
//   RESEND_API_KEY                  clave general
//   RESEND_API_KEY_<DOMINIO>        clave propia de un dominio; ej.: RESEND_API_KEY_PREVISIONFAMILIAR_COM_VE
import nodemailer from "nodemailer";
import { SENDERS as RESEND_SENDERS } from "./core.js";

const API = (process.env.RESEND_API_URL || "https://api.resend.com").replace(/\/+$/, "");

// ---------- proveedor ----------
function smtpUser() { return String(process.env.SMTP_USER || "").trim().toLowerCase(); }
function smtpPass() { return String(process.env.SMTP_PASS || "").replace(/\s+/g, ""); }
export function smtpConfigured() { return !!(smtpUser() && smtpPass()); }
function resendConfigured() {
  return !!process.env.RESEND_API_KEY || Object.keys(process.env).some((k) => /^RESEND_API_KEY_[A-Z0-9_]+$/.test(k) && process.env[k]);
}
// 'smtp' (Google Workspace) | 'resend' | 'none'
export function provider() {
  const forced = String(process.env.CRM_PROVIDER || "").trim().toLowerCase();
  if (forced === "resend" && resendConfigured()) return "resend";
  if (smtpConfigured()) return "smtp";
  if (resendConfigured()) return "resend";
  return "none";
}
// Remitentes permitidos con el proveedor activo. Con Google Workspace solo la cuenta autenticada.
export function senders() {
  if (provider() === "smtp") return [{ email: smtpUser(), name: String(process.env.CRM_SENDER_NAME || "Previsión Familiar").trim() }];
  return RESEND_SENDERS;
}
// Tope de correos de campaña en 24 horas (0 = sin tope).
export function dailyCap() {
  const v = Number(process.env.CRM_DAILY_LIMIT);
  if (Number.isFinite(v) && v >= 0) return Math.floor(v);
  return provider() === "smtp" ? 1500 : 0;
}
// ¿Se puede enviar desde este remitente? Devuelve null o el motivo.
export function cannotSend(sender) {
  const p = provider();
  if (p === "none") return "El envío de correos no está configurado: faltan SMTP_USER y SMTP_PASS en Vercel (la cuenta no_responder@ de Google Workspace).";
  if (!senders().some((s) => s.email === String(sender || "").toLowerCase())) return "Ese remitente no está permitido. Con Google Workspace las campañas salen desde " + senders().map((s) => s.email).join(", ") + ".";
  if (p === "resend" && !keyFor(sender)) return "Falta la clave de Resend (RESEND_API_KEY).";
  return null;
}

// ---------- Google Workspace (SMTP) ----------
function smtpTransport(pool) {
  const port = Number(process.env.SMTP_PORT || 465);
  return nodemailer.createTransport({
    host: process.env.SMTP_HOST?.trim() || "smtp.gmail.com",
    port,
    secure: port === 465,
    auth: { user: smtpUser(), pass: smtpPass() },
    pool: !!pool, maxConnections: 1, maxMessages: 200,
    connectionTimeout: 15_000, greetingTimeout: 15_000, socketTimeout: 40_000,
  });
}
function smtpMail(msg) {
  return {
    from: msg.from, to: msg.to, subject: msg.subject, html: msg.html, text: msg.text,
    replyTo: msg.reply_to || undefined, headers: msg.headers || {},
  };
}
// Clasifica un fallo SMTP: fatal (credenciales: se pausa la campaña), later (límite de Google: se reintenta
// más tarde sin contar intento), retry (pasajero) o reject (este destinatario no se puede enviar).
function classifySmtp(e) {
  const code = Number(e && e.responseCode) || 0;
  const txt = String((e && e.response) || "") + " " + String((e && e.message) || "");
  if ((e && e.code === "EAUTH") || code === 535 || /BadCredentials|Username and Password not accepted/i.test(txt)) {
    return { kind: "fatal", error: "Google rechazó el usuario o la contraseña de aplicación (SMTP_USER / SMTP_PASS en Vercel)." };
  }
  if (/5\.4\.5|sending limit|limit exceeded|rate limit|too many/i.test(txt)) {
    return { kind: "later", error: "Google limitó temporalmente los envíos de la cuenta (límite diario o de velocidad). La cola sigue sola más tarde." };
  }
  if ((code >= 400 && code < 500) || ["ECONNECTION", "ETIMEDOUT", "ESOCKET", "EDNS", "ECONNRESET", "ECONNREFUSED"].includes(e && e.code)) {
    return { kind: "retry", error: "Fallo temporal del servidor de correo: " + txt.trim().slice(0, 200) };
  }
  if (code >= 500) return { kind: "reject", error: txt.trim().slice(0, 300) || "Rechazado por el servidor de correo" };
  return { kind: "retry", error: txt.trim().slice(0, 300) || "Error desconocido" };
}
async function smtpSendBatch(msgs, deadline) {
  const tr = smtpTransport(true);
  const out = [];
  let stopKind = null;
  try {
    for (const m of msgs) {
      if (stopKind) { out.push(stopKind); continue; }
      if (deadline && Date.now() + 4000 > deadline) { out.push({ ok: false, id: "", error: "", kind: "later" }); continue; }
      try {
        const info = await tr.sendMail(smtpMail(m));
        out.push({ ok: true, id: String(info.messageId || ""), error: "", kind: "ok" });
      } catch (e) {
        const c = classifySmtp(e);
        const r = { ok: false, id: "", error: c.error, kind: c.kind };
        out.push(r);
        // Credenciales o límite de Google: no tiene sentido seguir con el resto de esta pasada.
        if (c.kind === "fatal" || c.kind === "later") stopKind = { ok: false, id: "", error: c.error, kind: c.kind };
      }
    }
  } finally {
    tr.close();
  }
  return out;
}

// ---------- API común ----------
// Comprueba el proveedor antes de lanzar una campaña: { ok, error, restricted }.
export async function preflight(sender) {
  const why = cannotSend(sender);
  if (why) return { ok: false, error: why };
  if (provider() === "smtp") {
    // Se recuerda el resultado unos minutos: cada comprobación es un inicio de sesión en Google.
    const g = globalThis;
    const c = g.__pfSmtpCheck;
    if (c && c.user === smtpUser() && Date.now() - c.at < (c.ok ? 10 : 1) * 60000) return { ok: c.ok, error: c.error };
    const tr = smtpTransport(false);
    let r;
    try { await tr.verify(); r = { ok: true, error: "" }; }
    catch (e) { r = { ok: false, error: classifySmtp(e).error }; }
    finally { tr.close(); }
    g.__pfSmtpCheck = { user: smtpUser(), at: Date.now(), ok: r.ok, error: r.error };
    return r;
  }
  const rk = keyFor(sender);
  const st = await domainStatus(rk.key);
  const domain = String(sender).split("@")[1];
  if (st.ok && st.domains[domain] !== "verified") return { ok: false, error: "El dominio " + domain + " no está verificado en Resend (estado: " + (st.domains[domain] || "no registrado") + ")." };
  if (!st.ok && !st.restricted) return { ok: false, error: "No se pudo comprobar el remitente en Resend: " + st.error };
  return { ok: true, restricted: !!st.restricted };
}

// Un mensaje suelto (envío de prueba).
export async function send(msg) {
  if (provider() === "smtp") {
    const r = await smtpSendBatch([msg], 0);
    return r[0];
  }
  const rk = keyFor(String(msg.from).replace(/^.*<|>.*$/g, ""));
  return sendOne(msg, null, rk && rk.key);
}

// Un lote de una campaña (mismo remitente). Un resultado por mensaje, en el mismo orden.
export async function sendMany(msgs, idempotencyKey, deadline) {
  if (provider() === "smtp") return smtpSendBatch(msgs, deadline);
  const rk = keyFor(String(msgs[0].from).replace(/^.*<|>.*$/g, ""));
  return sendBatch(msgs, idempotencyKey, deadline, rk && rk.key);
}

// ---------- Resend ----------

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

// ¿Hay algún proveedor de envío configurado?
export function configured() { return provider() !== "none"; }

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
