// lib/crm/core.js — lógica pura de la base de datos de clientes (sin base de datos ni red), para poder probarla aparte.
// Réplica de la sección «Base de datos» del panel de SISCORPDIGITAL, ajustada a Previsión Familiar:
// campos Nombres, Apellidos, Correo, Teléfono, Ciudad y Plan contratado.
import crypto from "crypto";
import { applyTracking } from "./track.js";

// Direcciones desde las que se puede enviar. Solo estas: así nadie puede enviar «desde» una
// dirección arbitraria aunque manipule la petición. Se pueden cambiar con CRM_SENDERS en Vercel:
//   CRM_SENDERS="comercializacion@previsionfamiliar.com.ve|Previsión Familiar,no_responder@previsionfamiliar.com.ve|Previsión Familiar"
const DEFAULT_SENDERS = [
  { email: "comercializacion@previsionfamiliar.com.ve", name: "Previsión Familiar" },
  { email: "no_responder@previsionfamiliar.com.ve", name: "Previsión Familiar" },
];
function sendersFromEnv() {
  const raw = String(process.env.CRM_SENDERS || "").trim();
  if (!raw) return DEFAULT_SENDERS;
  const list = raw.split(",").map((x) => {
    const [email, name] = x.split("|").map((s) => String(s || "").trim());
    return { email: email.toLowerCase(), name: name || "Previsión Familiar" };
  }).filter((s) => isEmail(s.email));
  return list.length ? list : DEFAULT_SENDERS;
}
export const SENDERS = sendersFromEnv();

export const LIMITS = { name: 120, short: 120, phone: 40, notes: 5000, subject: 300, html: 400000, recipients: 20000, extra: 2000, plan: 80, plans: 60 };

// Huso horario por defecto de los envíos programados.
export const DEFAULT_TZ = "America/Caracas";

// ---------- texto ----------
export function normText(s) {
  return String(s == null ? "" : s).normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
}
export function oneLine(v, max) {
  return String(v == null ? "" : v).replace(/[\u0000-\u001f\u007f]+/g, " ").replace(/\s+/g, " ").trim().slice(0, max);
}
export function multiLine(v, max) {
  return String(v == null ? "" : v).replace(/\r\n?/g, "\n").replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, "").trim().slice(0, max);
}
export function digits(s) { return String(s || "").replace(/\D/g, ""); }
export function escLike(s) { return String(s).replace(/[\\%_]/g, "\\$&"); }
export function escHtml(s) {
  return String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

const EMAIL_RE = /^[A-Za-z0-9._%+\-']+@[A-Za-z0-9](?:[A-Za-z0-9\-]*[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9\-]*[A-Za-z0-9])?)*\.[A-Za-z]{2,}$/;
export function isEmail(e) { return typeof e === "string" && e.length <= 254 && EMAIL_RE.test(e); }

export function newId(prefix) { return prefix + Date.now().toString(36) + crypto.randomBytes(6).toString("hex"); }
export function newToken() { return crypto.randomBytes(16).toString("base64url"); }

// ---------- planes contratados ----------
// Los planes viven en la base (el administrador crea los suyos). `planKey` reconoce el mismo plan escrito de otra
// forma (mayúsculas o tildes).
export function planKey(v) { return normText(oneLine(v, LIMITS.plan)).replace(/[^a-z0-9]+/g, " ").trim(); }
// Nombre con el que se guarda un plan nuevo: primera letra en mayúscula (y sin gritar si venía todo en mayúsculas).
export function planName(v) {
  let n = oneLine(v, LIMITS.plan);
  if (n.length > 3 && n === n.toUpperCase()) n = n.toLowerCase();
  return n.charAt(0).toUpperCase() + n.slice(1);
}

// ---------- nombres ----------
// "Dra. María José Pérez" -> { nombres: 'María', apellidos: 'José Pérez' }: para archivos que traen el nombre completo en una sola columna.
const TITLES = /^(dr|dra|doctor|doctora|prof|profa|profesor|profesora|lic|lcdo|lcda|ing|sr|sra|srta|d|d\u00f1a)\.?$/i;
export function splitName(full) {
  const tokens = oneLine(full, LIMITS.name * 2).split(" ").filter(Boolean);
  while (tokens.length > 1 && TITLES.test(tokens[0])) tokens.shift();
  if (tokens.length >= 4) return { nombres: tokens.slice(0, 2).join(" "), apellidos: tokens.slice(2).join(" ") };
  return { nombres: tokens[0] || "", apellidos: tokens.slice(1).join(" ") };
}
export function fullName(c) { return [c.nombres, c.apellidos].filter(Boolean).join(" ").trim(); }

// ---------- contactos ----------
export function cleanPhone(v) { return String(v == null ? "" : v).replace(/[^\d+()\-.\s]/g, "").replace(/\s+/g, " ").trim().slice(0, LIMITS.phone); }

// Devuelve { contact } con los campos limpios, o { error } si la fila no sirve.
export function normalizeContact(input) {
  const i = input || {};
  let nombres = oneLine(i.nombres, LIMITS.name);
  let apellidos = oneLine(i.apellidos, LIMITS.name);
  // Nombre completo en un solo campo (archivos o campañas): se reparte entre nombres y apellidos.
  if (!nombres && !apellidos && i.nombre_completo) ({ nombres, apellidos } = splitName(i.nombre_completo));
  const c = {
    nombres, apellidos,
    ciudad: oneLine(i.ciudad, LIMITS.short),
    plan: oneLine(i.plan, LIMITS.plan),
    notes: multiLine(i.notes, LIMITS.notes),
  };
  const extraNotes = [];

  // Correo: en las hojas de cálculo suelen venir varios en la misma celda.
  const rawEmail = oneLine(i.email, 600);
  c.email = "";
  if (rawEmail) {
    const parts = rawEmail.split(/[;,\s]+/).map((x) => x.replace(/^[<(]+|[>)]+$/g, "").toLowerCase()).filter(Boolean);
    const valid = parts.filter(isEmail);
    if (!valid.length) return { error: "Correo no válido: " + rawEmail.slice(0, 60) };
    c.email = valid[0];
    if (valid.length > 1) extraNotes.push("Otros correos: " + valid.slice(1).join(", "));
  }

  // Teléfono: una celda puede traer varios separados por / ; , — el primero es el teléfono y el resto va a las notas.
  const phones = [];
  const seen = new Set();
  String(i.telefono == null ? "" : i.telefono).split(/[\/;,]+/).forEach((piece) => {
    const p = cleanPhone(piece);
    const d = digits(p);
    if (d.length < 5 || seen.has(d)) return;
    seen.add(d);
    phones.push(p);
  });
  c.telefono = phones[0] || "";
  if (phones.length > 1) extraNotes.push("Otros teléfonos: " + phones.slice(1).join(", "));

  if (extraNotes.length) c.notes = multiLine((c.notes ? c.notes + "\n" : "") + extraNotes.join("\n"), LIMITS.notes);

  const name = fullName(c);
  if (!name && !c.email && !c.telefono) return { error: "Fila sin nombre, correo ni teléfono" };

  c.search = normText([c.nombres, c.apellidos, c.email, c.telefono, digits(c.telefono), c.ciudad, c.plan, c.notes].join(" "));
  // phone_key identifica a la misma persona (nombre + teléfono) aunque en un archivo traiga correo y en otro no.
  c.phone_key = name && digits(c.telefono).length >= 6 ? "p:" + normText(name) + "|" + digits(c.telefono) : null;
  c.dedupe_key = c.email ? "e:" + c.email : c.phone_key;
  return { contact: c };
}

// ---------- filtros -> SQL ----------
const SORTS = {
  name: "lower(nombres), lower(apellidos), id",
  apellidos: "lower(apellidos), lower(nombres), id",
  recent: "created_at DESC, id",
  ciudad: "lower(ciudad), lower(nombres), id",
  plan: "lower(plan), lower(nombres), id",
  contacted: "last_sent_at DESC NULLS LAST, id",
};
export function orderBy(sort, dir) {
  const base = SORTS[sort] || SORTS.name;
  if (dir === "desc" && sort !== "recent" && sort !== "contacted") return base.replace(/lower\((\w+)\)/g, "lower($1) DESC").replace(/, id$/, ", id DESC");
  return base;
}

// Devuelve { where, params }. `startIndex` es el primer $n libre.
export function buildWhere(filters, startIndex) {
  const f = filters || {};
  const cond = [];
  const params = [];
  const p = (v) => { params.push(v); return "$" + ((startIndex || 1) + params.length - 1); };

  if (Array.isArray(f.ids)) cond.push("id = ANY(" + p(f.ids.map(String)) + "::text[])");
  if (f.q) normText(f.q).split(/\s+/).filter(Boolean).slice(0, 8).forEach((t) => cond.push("search LIKE " + p("%" + escLike(t) + "%") + " ESCAPE '\\'"));
  if (f.ciudad === "__none") cond.push("ciudad = ''");
  else if (f.ciudad) cond.push("ciudad = " + p(String(f.ciudad)));
  if (f.plan === "__none") cond.push("plan = ''");
  else if (f.plan) cond.push("plan = " + p(String(f.plan)));
  if (f.email === "with") cond.push("email <> ''");
  if (f.email === "without") cond.push("email = ''");
  if (f.status === "unsub") cond.push("unsub = TRUE");
  if (f.status === "active") cond.push("unsub = FALSE");
  if (f.contacted === "never") cond.push("sent_count = 0");
  if (f.contacted === "yes") cond.push("sent_count > 0");
  return { where: cond.length ? "WHERE " + cond.join(" AND ") : "", params };
}

// ¿El objetivo de una acción masiva está bien definido? (evita borrar/enviar «todo» por error)
export function hasTarget(t) {
  if (!t) return false;
  if (t.none === true) return false;   // «ninguno de la base»: solo los correos añadidos a mano (ver parseEmailList)
  if (Array.isArray(t.ids)) return t.ids.length > 0;
  if (t.all === true) return true;
  const f = t.filters || {};
  return Object.keys(f).some((k) => f[k] !== "" && f[k] != null);
}
export function targetFilters(t) {
  if (t.none === true) return { ids: [] };   // no coincide con nadie: nunca debe convertirse en «todos»
  return Array.isArray(t.ids) ? { ids: t.ids } : (t.filters || {});
}

// ---------- correos escritos a mano en una campaña ----------
// Acepta direcciones separadas por comas, punto y coma, espacios o saltos de línea (por ejemplo, una columna pegada
// desde Excel) y el formato «Nombre <correo@dominio.com>». Devuelve los válidos (únicos, en minúsculas), los que no
// lo son y cuántos venían repetidos.
export function parseEmailList(text) {
  const out = { valid: [], invalid: [], duplicates: 0 };
  const seen = new Set();
  const bads = new Set();
  String(text == null ? "" : text).slice(0, 200000).split(/\r?\n/).forEach((line) => {
    const found = [];
    const bad = [];
    const bracket = Array.from(line.matchAll(/<([^<>\s]+@[^<>\s]+)>/g)).map((m) => m[1]);
    (bracket.length ? bracket : line.split(/[\s,;]+/)).forEach((raw) => {
      const t = String(raw).replace(/^mailto:/i, "").replace(/^[<(\[{"'\u00ab\u201c]+|[>)\]}"'.,:\u00bb\u201d]+$/g, "").trim().toLowerCase();
      if (!t) return;
      if (isEmail(t)) found.push(t); else bad.push(t);
    });
    found.forEach((e) => { if (seen.has(e)) out.duplicates++; else { seen.add(e); out.valid.push(e); } });
    (found.length ? bad.filter((t) => t.indexOf("@") >= 0) : bad).forEach((t) => { if (!bads.has(t)) { bads.add(t); out.invalid.push(t.slice(0, 80)); } });
  });
  return out;
}

// ---------- plantillas ----------
export const TOKENS = ["nombre", "nombres", "apellidos", "nombre_completo", "email", "telefono", "ciudad", "plan", "baja", "remitente", "remitente_email", "direccion_postal"];

// Datos del remitente que exige la normativa de envíos comerciales en el pie del correo.
// Se puede cambiar con la variable CRM_POSTAL_ADDRESS en Vercel.
export const DEFAULT_POSTAL = "Previsión Familiar y Asociados, C.A. · RIF: J-402246722 · Caracas, Venezuela";
export function postalAddress() { return oneLine(process.env.CRM_POSTAL_ADDRESS, 300) || DEFAULT_POSTAL; }
const TOKEN_RE = /\{\{\s*([a-zA-Z_]+)\s*(?:\|([^{}]*))?\}\}/g;

export function findTokens(text) {
  const found = new Set();
  String(text || "").replace(TOKEN_RE, (m, name) => { found.add(name.toLowerCase()); return m; });
  return Array.from(found);
}
export function unknownTokens(text) { return findTokens(text).filter((t) => TOKENS.indexOf(t) < 0); }

// mode 'html' escapa los valores; 'text' los deja en una sola línea (asunto).
export function render(tpl, ctx, mode) {
  return String(tpl || "").replace(TOKEN_RE, (m, name, fallback) => {
    const key = name.toLowerCase();
    let v = ctx[key] == null ? "" : String(ctx[key]);
    if (!v && fallback != null) v = String(fallback).trim();
    if (mode === "html") return escHtml(v);
    return v.replace(/[\r\n]+/g, " ").trim();
  });
}

const FOOTER_HTML = '<div style="margin-top:28px;padding-top:16px;border-top:1px solid #e5e9f0;font:12px/1.5 Arial,Helvetica,sans-serif;color:#7a8696;text-align:center">' +
  '<p style="margin:0 0 6px">Recibes este mensaje porque eres cliente de Previsi\u00f3n Familiar o nos solicitaste informaci\u00f3n.<br>' +
  'Si no deseas recibir m\u00e1s comunicaciones, <a href="{{baja}}" style="color:#7a8696;text-decoration:underline">date de baja aqu\u00ed</a>.</p>' +
  '<p style="margin:0">{{remitente}} \u00b7 {{remitente_email}}<br>{{direccion_postal}}</p></div>';

export function ensureFooter(html) {
  // Cuenta como enlace propio solo si {{baja}} va dentro de un href: citarlo en un comentario o en texto no basta.
  if (/href\s*=\s*["']\s*\{\{\s*baja\s*(\|[^{}]*)?\}\}/i.test(html)) return html;
  if (/<\/body>/i.test(html)) return html.replace(/<\/body>/i, FOOTER_HTML + "</body>");
  return html + FOOTER_HTML;
}

export function htmlToText(html) {
  return String(html || "")
    .replace(/<(style|script|head)[\s\S]*?<\/\1>/gi, "")
    .replace(/<a\s[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi, (m, href, inner) => {
      const t = inner.replace(/<[^>]+>/g, "").trim();
      return !t || t === href || /^mailto:/i.test(href) ? (t || href) : t + " (" + href + ")";
    })
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|div|tr|h[1-6]|li|table|section)>/gi, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/g, " ").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, "&")
    .replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
}

export function fromHeader(name, email) {
  const n = String(name || "").replace(/[\u0000-\u001f"\\<>]/g, "").trim();
  return n ? '"' + n + '" <' + email + ">" : email;
}

export function unsubUrl(base, id, token) {
  return String(base).replace(/\/+$/, "") + "/api/unsub?c=" + encodeURIComponent(id) + "&t=" + encodeURIComponent(token);
}

// Mensaje completo (listo para el proveedor) de una campaña para un contacto.
// `track` (opcional): { queueId, secret } -> el HTML sale con enlaces y píxel de medición propios
// (el texto plano conserva los enlaces originales y el enlace de baja nunca se reescribe).
export function buildMessage(campaign, contact, base, track) {
  const url = unsubUrl(base, contact.id, contact.unsub_token);
  const nombres = contact.nombres || "";
  const ctx = {
    nombre: nombres.split(" ")[0] || "", nombres, apellidos: contact.apellidos || "", nombre_completo: fullName(contact),
    email: contact.email, telefono: contact.telefono, ciudad: contact.ciudad, plan: contact.plan,
    baja: url, remitente: campaign.sender_name || "", remitente_email: campaign.sender,
    direccion_postal: postalAddress(),
  };
  const html = render(ensureFooter(campaign.html), ctx, "html");
  const tracked = track && track.secret && track.queueId && campaign.track !== false ? applyTracking(html, base, track.queueId, track.secret).html : html;
  const msg = {
    from: fromHeader(campaign.sender_name, campaign.sender),
    to: [contact.email],
    subject: render(campaign.subject, ctx, "text"),
    html: tracked,
    text: htmlToText(html) + "\n\nPara darte de baja: " + url,
    headers: {
      "List-Unsubscribe": "<" + url + ">, <mailto:" + campaign.sender + "?subject=baja>",
      "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
    },
  };
  if (campaign.reply_to) msg.reply_to = campaign.reply_to;
  return msg;
}

// ---------- cronograma ----------
const fmtCache = {};
function formatter(tz) {
  if (!fmtCache[tz]) fmtCache[tz] = new Intl.DateTimeFormat("en-US", { timeZone: tz, hourCycle: "h23", weekday: "short", hour: "numeric", minute: "numeric" });
  return fmtCache[tz];
}
export function localParts(ms, tz) {
  const o = {};
  formatter(tz).formatToParts(new Date(ms)).forEach((x) => { o[x.type] = x.value; });
  return { hour: Number(o.hour) % 24, minute: Number(o.minute), weekday: o.weekday };
}
export function isAllowed(ms, win, tz) {
  if (!win) return true;
  const p = localParts(ms, tz);
  if (win.weekdaysOnly && (p.weekday === "Sat" || p.weekday === "Sun")) return false;
  const h = p.hour + p.minute / 60;
  return h >= win.fromHour && h < win.toHour;
}
const STEP = 15 * 60000; // todos los husos horarios reales son múltiplos de 15 min
export function nextAllowed(ms, win, tz) {
  if (!win || isAllowed(ms, win, tz)) return ms;
  const limit = ms + 21 * 24 * 3600000;
  for (let t = Math.ceil(ms / STEP) * STEP; t < limit; t += STEP) if (isAllowed(t, win, tz)) return t;
  return ms; // ventana inalcanzable: no bloquear el envío
}

// Instante de envío de cada destinatario: tandas de `batchSize` cada `intervalMin`,
// respetando (si la hay) la ventana horaria del huso `tz`.
export function buildSchedule(opts) {
  const total = opts.total | 0;
  const out = new Array(total);
  const size = Math.max(1, opts.batchSize || total || 1);
  const gap = Math.max(1, opts.intervalMin || 1) * 60000;
  let t = nextAllowed(opts.startAt, opts.window, opts.tz);
  for (let i = 0; i < total;) {
    const end = Math.min(total, i + size);
    for (; i < end; i++) out[i] = t;
    t = nextAllowed(t + gap, opts.window, opts.tz);
  }
  return out;
}

export function validTz(tz) { try { new Intl.DateTimeFormat("en-US", { timeZone: tz }); return true; } catch { return false; } }

// Normaliza y valida la configuración de cronograma que llega del panel.
export function normalizeSchedule(raw, now) {
  const s = raw || {};
  const tz = validTz(s.tz) ? s.tz : DEFAULT_TZ;
  const mode = s.mode === "at" ? "at" : "now";
  let startAt = now;
  if (mode === "at") {
    startAt = Number(s.startAt);
    if (!isFinite(startAt)) return { error: "Indica la fecha y hora de inicio." };
    if (startAt < now - 60000) return { error: "La fecha de inicio ya pasó." };
  }
  let batchSize = 0;
  let intervalMin = 0;
  if (s.batch === true || s.batchSize) {
    batchSize = Math.round(Number(s.batchSize));
    intervalMin = Math.round(Number(s.intervalMin));
    if (!(batchSize >= 1 && batchSize <= 500)) return { error: "El tamaño de tanda debe estar entre 1 y 500." };
    if (!(intervalMin >= 1 && intervalMin <= 1440)) return { error: "El intervalo entre tandas debe estar entre 1 y 1440 minutos." };
  }
  let win = null;
  if (s.window && s.window.enabled !== false && (s.window.fromHour != null || s.window.toHour != null)) {
    const fromHour = Number(s.window.fromHour);
    const toHour = Number(s.window.toHour);
    if (!(fromHour >= 0 && toHour <= 24 && fromHour < toHour)) return { error: "El horario de envío no es válido (la hora de inicio debe ser menor que la de fin)." };
    win = { fromHour, toHour, weekdaysOnly: !!s.window.weekdaysOnly };
  }
  return { schedule: { mode, startAt, batchSize, intervalMin, window: win, tz } };
}
