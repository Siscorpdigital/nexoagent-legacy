// lib/crm/acciones.js — acciones de la API de la base de datos de clientes (POST /api/crm { action, ... }).
// Acciones: contacts.{list,facets,save,delete,import,setUnsub,setPlan}, plans.{save,delete},
//           templates.{list,get,save,delete}, campaigns.{list,get,preview,save,launch,action,delete,recipients},
//           send.test, senders.status, queue.run
import db from "./db.js";
import * as crm from "./core.js";
import * as hook from "./webhook.js";
import * as mail from "./mail.js";
import * as queue from "./queue.js";

export class HttpError extends Error {
  constructor(status, message, extra) { super(message); this.status = status; this.extra = extra; }
}
const bad = (msg, extra) => new HttpError(400, msg, extra);

// ---------- contactos ----------
const SAVE_COLS = ["nombres", "apellidos", "email", "telefono", "ciudad", "plan", "notes", "search", "dedupe_key", "phone_key"];
const OUT_COLS = "id, nombres, apellidos, email, telefono, ciudad, plan, notes, unsub, unsub_reason, sent_count, last_sent_at, created_at, updated_at";

function outContact(r) {
  return {
    id: r.id, nombres: r.nombres, apellidos: r.apellidos, name: crm.fullName(r), email: r.email, telefono: r.telefono,
    ciudad: r.ciudad, plan: r.plan || "", notes: r.notes, unsub: r.unsub, unsubReason: r.unsub_reason || "",
    sentCount: r.sent_count, lastSentAt: r.last_sent_at == null ? null : Number(r.last_sent_at),
    createdAt: Number(r.created_at), updatedAt: Number(r.updated_at),
  };
}

// Une un contacto existente con los datos entrantes: lo que llega vacío no borra lo que ya había.
function mergeContact(ex, inc) {
  const phones = [ex.telefono, inc.telefono].filter(Boolean);
  let notes = ex.notes || "";
  if (inc.notes && notes.indexOf(inc.notes) < 0) notes = notes ? notes + "\n" + inc.notes : inc.notes;
  const r = crm.normalizeContact({
    nombres: inc.nombres || ex.nombres, apellidos: inc.apellidos || ex.apellidos, ciudad: inc.ciudad || ex.ciudad, plan: inc.plan || ex.plan,
    email: ex.email || inc.email, telefono: phones.join("/"), notes,
  });
  return r.contact ? Object.assign(r.contact, { id: ex.id }) : null;
}

async function contactsList(b) {
  const pageSize = Math.min(1000, Math.max(1, (b.pageSize | 0) || 50));
  const page = Math.max(1, (b.page | 0) || 1);
  const { where, params } = crm.buildWhere(b.filters);
  const n = params.length;
  const [t, r] = await Promise.all([
    db.sql("SELECT count(*)::int AS n FROM crm.contacts " + where, params),
    db.sql("SELECT " + OUT_COLS + " FROM crm.contacts " + where + " ORDER BY " + crm.orderBy(b.sort, b.dir) + " LIMIT $" + (n + 1) + " OFFSET $" + (n + 2),
      params.concat([pageSize, (page - 1) * pageSize])),
  ]);
  return { total: t.rows[0].n, page, pageSize, rows: r.rows.map(outContact) };
}

async function contactsFacets() {
  const [ci, tot, pl] = await Promise.all([
    db.sql("SELECT ciudad AS v, count(*)::int AS n FROM crm.contacts WHERE ciudad <> '' GROUP BY 1 ORDER BY lower(ciudad) LIMIT 1000"),
    db.sql("SELECT count(*)::int AS total, count(*) FILTER (WHERE email <> '')::int AS with_email, count(*) FILTER (WHERE unsub)::int AS unsub, count(*) FILTER (WHERE sent_count = 0)::int AS never, count(*) FILTER (WHERE ciudad = '')::int AS no_ciudad, count(*) FILTER (WHERE plan = '')::int AS no_plan FROM crm.contacts"),
    // todos los planes, también los que aún no tienen contactos
    db.sql("SELECT p.name AS v, count(c.id)::int AS n FROM crm.plans p LEFT JOIN crm.contacts c ON c.plan = p.name GROUP BY p.key, p.name, p.created_at ORDER BY p.created_at, lower(p.name)"),
  ]);
  const t = tot.rows[0];
  return { ciudades: ci.rows, noCiudad: t.no_ciudad, plans: pl.rows, noPlan: t.no_plan, total: t.total, withEmail: t.with_email, unsub: t.unsub, never: t.never };
}

// Convierte los planes escritos (a mano o desde un archivo) en el nombre guardado, creando los que sean nuevos.
// Devuelve un Map texto -> nombre ('' si no se pudo crear porque se alcanzó el máximo).
async function resolvePlans(names) {
  const out = new Map();
  const wanted = Array.from(new Set(names.filter(Boolean)));
  if (!wanted.length) return out;
  const rows = (await db.sql("SELECT key, name FROM crm.plans")).rows;
  const byKey = new Map(rows.map((r) => [r.key, r.name]));
  for (const raw of wanted) {
    const key = crm.planKey(raw);
    let name = key ? (byKey.get(key) || byKey.get("plan " + key) || byKey.get(key.replace(/^plan /, ""))) : "";
    if (!name && key && byKey.size < crm.LIMITS.plans) {
      await db.sql("INSERT INTO crm.plans (key, name, created_at) VALUES ($1, $2, $3) ON CONFLICT (key) DO NOTHING", [key, crm.planName(raw), Date.now()]);
      name = (await db.sql("SELECT name FROM crm.plans WHERE key = $1", [key])).rows[0].name;
      byKey.set(key, name);
    }
    out.set(raw, name || "");
  }
  return out;
}
const TOO_MANY_PLANS = "No se pueden crear más planes (máximo " + crm.LIMITS.plans + "). Usa uno existente o elimina alguno.";

// Crear un plan, o renombrarlo (con `oldName`): sus contactos y los borradores que filtran por él pasan al nombre nuevo.
async function plansSave(b) {
  const name = crm.oneLine(b.name, crm.LIMITS.plan);
  const key = crm.planKey(name);
  if (!key) throw bad("Escribe el nombre del plan.");
  const old = b.oldName ? (await db.sql("SELECT key, name FROM crm.plans WHERE name = $1", [String(b.oldName)])).rows[0] : null;
  if (b.oldName && !old) throw new HttpError(404, "Ese plan ya no existe.");
  const clash = (await db.sql("SELECT key, name FROM crm.plans WHERE key = $1", [key])).rows[0];
  if (clash && (!old || clash.key !== old.key)) throw new HttpError(409, "Ya existe el plan «" + clash.name + "».");
  if (!old) {
    const n = (await db.sql("SELECT count(*)::int AS n FROM crm.plans")).rows[0].n;
    if (n >= crm.LIMITS.plans) throw bad(TOO_MANY_PLANS);
    await db.sql("INSERT INTO crm.plans (key, name, created_at) VALUES ($1, $2, $3)", [key, name, Date.now()]);
    return { name, updated: 0 };
  }
  await db.sql("UPDATE crm.plans SET key = $2, name = $3 WHERE key = $1", [old.key, key, name]);
  const u = await db.sql("UPDATE crm.contacts SET plan = $2, updated_at = $3 WHERE plan = $1", [old.name, name, Date.now()]);
  await db.sql("UPDATE crm.campaigns SET target = jsonb_set(target, '{filters,plan}', to_jsonb($2::text)) WHERE status = 'draft' AND target->'filters'->>'plan' = $1", [old.name, name]);
  return { name, updated: u.rowCount };
}

// Eliminar un plan no borra contactos: quedan «sin plan».
async function plansDelete(b) {
  const row = (await db.sql("SELECT key, name FROM crm.plans WHERE name = $1", [String(b.name || "")])).rows[0];
  if (!row) throw new HttpError(404, "Ese plan ya no existe.");
  const u = await db.sql("UPDATE crm.contacts SET plan = '', updated_at = $2 WHERE plan = $1", [row.name, Date.now()]);
  await db.sql("DELETE FROM crm.plans WHERE key = $1", [row.key]);
  return { deleted: 1, contacts: u.rowCount };
}

// Asignar (o quitar) el plan a varios contactos a la vez.
async function contactsSetPlan(b) {
  const f = requireTarget(b.target);
  const wanted = crm.oneLine(b.plan, crm.LIMITS.plan);
  let name = "";
  if (wanted) { name = (await resolvePlans([wanted])).get(wanted); if (!name) throw bad(TOO_MANY_PLANS); }
  const { where, params } = crm.buildWhere(f, 3);
  const r = await db.sql("UPDATE crm.contacts SET plan = $1, updated_at = $2 WHERE id IN (SELECT id FROM crm.contacts " + where + ")", [name, Date.now()].concat(params));
  return { updated: r.rowCount, plan: name };
}

async function contactsSave(b) {
  const input = b.contact || {};
  const r = crm.normalizeContact(input);
  if (r.error) throw bad(r.error);
  const c = r.contact;
  if (c.plan) {
    c.plan = (await resolvePlans([c.plan])).get(c.plan);
    if (!c.plan) throw bad(TOO_MANY_PLANS);
  }
  const now = Date.now();
  try {
    if (input.id) {
      const set = SAVE_COLS.map((k, i) => k + " = $" + (i + 2)).join(", ");
      const u = await db.sql("UPDATE crm.contacts SET " + set + ", updated_at = $" + (SAVE_COLS.length + 2) + " WHERE id = $1 RETURNING " + OUT_COLS,
        [String(input.id)].concat(SAVE_COLS.map((k) => c[k]), [now]));
      if (!u.rowCount) throw new HttpError(404, "El contacto ya no existe.");
      return { contact: outContact(u.rows[0]) };
    }
    const k = SAVE_COLS.length;
    const ins = await db.sql("INSERT INTO crm.contacts (id, " + SAVE_COLS.join(", ") + ", unsub_token, created_at, updated_at) VALUES ($1, " +
      SAVE_COLS.map((x, i) => "$" + (i + 2)).join(", ") + ", $" + (k + 2) + ", $" + (k + 3) + ", $" + (k + 3) + ") RETURNING " + OUT_COLS,
      [crm.newId("c")].concat(SAVE_COLS.map((x) => c[x]), [crm.newToken(), now]));
    return { contact: outContact(ins.rows[0]) };
  } catch (e) {
    if (e && e.code === "23505") {
      const ex = await db.sql("SELECT id, nombres, apellidos FROM crm.contacts WHERE dedupe_key = $1", [c.dedupe_key]);
      const who = ex.rows[0] ? (crm.fullName(ex.rows[0]) || c.email) : "";
      throw new HttpError(409, "Ya existe un contacto con ese correo" + (who ? ": " + who : "") + ".", { existingId: ex.rows[0] && ex.rows[0].id });
    }
    throw e;
  }
}

async function contactsImport(b) {
  const rows = Array.isArray(b.rows) ? b.rows : [];
  if (!rows.length) throw bad("No hay filas para importar.");
  if (rows.length > 1000) throw bad("Máximo 1000 filas por petición.");
  const mode = b.mode === "update" ? "update" : "skip";
  const offset = b.offset | 0;

  const invalid = [];
  const valid = [];
  const seen = new Set();
  let dupInFile = 0;
  rows.forEach((raw, i) => {
    const r = crm.normalizeContact(raw);
    if (r.error) { invalid.push({ row: offset + i + 1, reason: r.error }); return; }
    const k = r.contact.dedupe_key;
    if (k) { if (seen.has(k)) { dupInFile++; return; } seen.add(k); }
    valid.push(r.contact);
  });

  // Planes del archivo: se reconocen los existentes y se crean los nuevos.
  const plans = await resolvePlans(valid.map((c) => c.plan));
  valid.forEach((c) => {
    if (!c.plan) return;
    const name = plans.get(c.plan);
    if (!name) c.notes = (c.notes ? c.notes + "\n" : "") + "Plan no creado (máximo alcanzado): " + c.plan;
    c.plan = name || "";
  });

  const keys = valid.map((c) => c.dedupe_key).filter(Boolean);
  const pkeys = valid.map((c) => c.phone_key).filter(Boolean);
  const existing = keys.length || pkeys.length
    ? (await db.sql("SELECT * FROM crm.contacts WHERE dedupe_key = ANY($1::text[]) OR phone_key = ANY($2::text[])", [keys, pkeys])).rows : [];
  const byKey = new Map();
  const byPhone = new Map();
  existing.forEach((r) => { if (r.dedupe_key) byKey.set(r.dedupe_key, r); if (r.phone_key && !byPhone.has(r.phone_key)) byPhone.set(r.phone_key, r); });

  const toInsert = [];
  let toUpdate = [];
  let skipped = 0;
  valid.forEach((c) => {
    const ex = (c.dedupe_key && byKey.get(c.dedupe_key)) || (c.phone_key && byPhone.get(c.phone_key));
    if (!ex) toInsert.push(c);
    else if (mode === "update") { const m = mergeContact(ex, c); if (m) toUpdate.push({ m, oldKey: ex.dedupe_key }); else skipped++; }
    else skipped++;
  });

  // Si al fusionar cambia la clave de duplicados (el contacto no tenía correo y ahora sí), no debe chocar con otro.
  const moved = toUpdate.filter((u) => u.m.dedupe_key && u.m.dedupe_key !== u.oldKey);
  if (moved.length) {
    const taken = new Set((await db.sql("SELECT dedupe_key FROM crm.contacts WHERE dedupe_key = ANY($1::text[])", [moved.map((u) => u.m.dedupe_key)])).rows.map((r) => r.dedupe_key));
    toUpdate = toUpdate.filter((u) => { if (moved.indexOf(u) >= 0 && taken.has(u.m.dedupe_key)) { skipped++; return false; } return true; });
  }

  let created = 0;
  let updated = 0;
  const now = Date.now();
  if (toInsert.length) {
    const params = [];
    const values = toInsert.map((c) => {
      const ph = [];
      const push = (v) => { params.push(v); ph.push("$" + params.length); };
      push(crm.newId("c"));
      SAVE_COLS.forEach((k) => push(c[k]));
      push(crm.newToken()); push(now); push(now);
      return "(" + ph.join(", ") + ")";
    });
    const r = await db.sql("INSERT INTO crm.contacts (id, " + SAVE_COLS.join(", ") + ", unsub_token, created_at, updated_at) VALUES " + values.join(", ") +
      " ON CONFLICT (dedupe_key) WHERE dedupe_key IS NOT NULL DO NOTHING", params);
    created = r.rowCount;
    skipped += toInsert.length - r.rowCount;
  }
  if (toUpdate.length) {
    const rowsToUpdate = toUpdate.map((u) => u.m);
    const params = [];
    const values = rowsToUpdate.map((m) => {
      const ph = [];
      const push = (v, t) => { params.push(v); ph.push("$" + params.length + "::" + t); };
      push(m.id, "text");
      SAVE_COLS.forEach((k) => push(m[k], "text"));
      push(now, "bigint");
      return "(" + ph.join(", ") + ")";
    });
    const set = SAVE_COLS.map((k) => k + " = v." + k).join(", ");
    try {
      const r = await db.sql("UPDATE crm.contacts c SET " + set + ", updated_at = v.updated_at FROM (VALUES " + values.join(", ") +
        ") AS v(id, " + SAVE_COLS.join(", ") + ", updated_at) WHERE c.id = v.id", params);
      updated = r.rowCount;
    } catch (e) {
      if (!e || e.code !== "23505") throw e;
      // Dos filas de la misma tanda chocan entre sí: se actualizan una a una y se omiten las que choquen.
      for (const m of rowsToUpdate) {
        try {
          const r = await db.sql("UPDATE crm.contacts SET " + SAVE_COLS.map((k, i) => k + " = $" + (i + 2)).join(", ") + ", updated_at = $" + (SAVE_COLS.length + 2) + " WHERE id = $1",
            [m.id].concat(SAVE_COLS.map((k) => m[k]), [now]));
          updated += r.rowCount;
        } catch (e2) { if (e2 && e2.code === "23505") skipped++; else throw e2; }
      }
    }
  }
  return { created, updated, skipped, dupInFile, invalidCount: invalid.length, invalid: invalid.slice(0, 50) };
}

function requireTarget(t) {
  if (!crm.hasTarget(t)) throw bad("Indica qué contactos (selección o filtro). Por seguridad no se actúa sobre toda la base sin pedirlo expresamente.");
  return t.all === true && !Array.isArray(t.ids) && !t.filters ? {} : crm.targetFilters(t);
}

async function contactsDelete(b) {
  const f = requireTarget(b.target);
  const { where, params } = crm.buildWhere(f);
  await db.sql("UPDATE crm.queue SET status = 'cancelled', error = 'Contacto eliminado' WHERE status = 'pending' AND contact_id IN (SELECT id FROM crm.contacts " + where + ")", params);
  const r = await db.sql("DELETE FROM crm.contacts " + where, params);
  return { deleted: r.rowCount };
}

async function contactsSetUnsub(b) {
  const f = requireTarget(b.target);
  const { where, params } = crm.buildWhere(f, 4);
  const unsub = b.unsub === true;
  const now = Date.now();
  const r = await db.sql("UPDATE crm.contacts SET unsub = $1, unsub_at = $2, unsub_reason = CASE WHEN $1 THEN 'manual' ELSE '' END, updated_at = $3 WHERE id IN (SELECT id FROM crm.contacts " + where + ")", [unsub, unsub ? now : null, now].concat(params));
  if (unsub) await db.sql("UPDATE crm.queue SET status = 'skipped', error = 'Dado de baja' WHERE status = 'pending' AND contact_id IN (SELECT id FROM crm.contacts WHERE unsub = TRUE)");
  return { updated: r.rowCount };
}

// ---------- plantillas ----------
function templateInput(b) {
  const name = crm.oneLine(b.name, 120);
  if (!name) throw bad("Ponle un nombre a la plantilla.");
  const html = String(b.html || "");
  if (html.length > crm.LIMITS.html) throw bad("El HTML es demasiado grande (máximo 400 KB).");
  return { name, subject: crm.oneLine(b.subject, crm.LIMITS.subject), html };
}
const outTemplate = (r, withHtml) => Object.assign({ id: r.id, name: r.name, subject: r.subject, size: Number(r.size != null ? r.size : (r.html || "").length), updatedAt: Number(r.updated_at), createdAt: Number(r.created_at) }, withHtml ? { html: r.html } : {});

async function templatesList() {
  const r = await db.sql("SELECT id, name, subject, length(html) AS size, created_at, updated_at FROM crm.templates ORDER BY lower(name) LIMIT 500");
  return { templates: r.rows.map((x) => outTemplate(x, false)) };
}
async function templatesGet(b) {
  const r = await db.sql("SELECT * FROM crm.templates WHERE id = $1", [String(b.id || "")]);
  if (!r.rowCount) throw new HttpError(404, "La plantilla no existe.");
  return { template: outTemplate(r.rows[0], true) };
}
async function templatesSave(b) {
  const t = templateInput(b);
  const now = Date.now();
  if (b.id) {
    const r = await db.sql("UPDATE crm.templates SET name = $2, subject = $3, html = $4, updated_at = $5 WHERE id = $1 RETURNING *", [String(b.id), t.name, t.subject, t.html, now]);
    if (!r.rowCount) throw new HttpError(404, "La plantilla ya no existe.");
    return { template: outTemplate(r.rows[0], true) };
  }
  const r = await db.sql("INSERT INTO crm.templates (id, name, subject, html, created_at, updated_at) VALUES ($1, $2, $3, $4, $5, $5) RETURNING *", [crm.newId("t"), t.name, t.subject, t.html, now]);
  return { template: outTemplate(r.rows[0], true) };
}
async function templatesDelete(b) {
  const r = await db.sql("DELETE FROM crm.templates WHERE id = $1", [String(b.id || "")]);
  return { deleted: r.rowCount };
}

// ---------- campañas ----------
function campaignInput(b) {
  const name = crm.oneLine(b.name, 120);
  if (!name) throw bad("Ponle un nombre a la campaña.");
  const sender = mail.senders().find((s) => s.email === String(b.sender || "").toLowerCase());
  if (!sender) throw bad("Ese remitente no está permitido. Las campañas salen desde " + mail.senders().map((s) => s.email).join(", ") + ".");
  const replyTo = crm.oneLine(b.replyTo, 254).toLowerCase();
  if (replyTo && !crm.isEmail(replyTo)) throw bad("El correo de respuesta no es válido.");
  const html = String(b.html || "");
  if (html.length > crm.LIMITS.html) throw bad("El HTML es demasiado grande (máximo 400 KB).");
  return { name, sender: sender.email, sender_name: crm.oneLine(b.senderName, 80) || sender.name, reply_to: replyTo, subject: crm.oneLine(b.subject, crm.LIMITS.subject), html, track: b.track !== false };
}

function outCampaign(r, withHtml) {
  const o = {
    id: r.id, name: r.name, sender: r.sender, senderName: r.sender_name, replyTo: r.reply_to, subject: r.subject,
    status: r.status, target: r.target, schedule: r.schedule, total: r.total, lastError: r.last_error,
    createdAt: Number(r.created_at), updatedAt: Number(r.updated_at),
    launchedAt: r.launched_at == null ? null : Number(r.launched_at), finishedAt: r.finished_at == null ? null : Number(r.finished_at),
  };
  o.track = r.track !== false;
  if (r.n_pending != null) o.counts = { pending: r.n_pending, sent: r.n_sent, error: r.n_error, skipped: r.n_skipped, cancelled: r.n_cancelled };
  if (r.m_delivered != null) {
    o.stats = {
      delivered: r.m_delivered, opened: r.m_opened, clicked: r.m_clicked, bounced: r.m_bounced, hardBounced: r.m_hard || 0,
      complained: r.m_complained, unsubscribed: r.m_unsub, opens: r.m_opens || 0, clicks: r.m_clicks || 0,
    };
  }
  if (withHtml) o.html = r.html;
  return o;
}

async function loadCampaign(id) {
  const r = await db.sql("SELECT * FROM crm.campaigns WHERE id = $1", [String(id || "")]);
  if (!r.rowCount) throw new HttpError(404, "La campaña no existe.");
  return r.rows[0];
}

async function campaignsList() {
  const r = await db.sql(`
    SELECT c.id, c.name, c.sender, c.sender_name, c.reply_to, c.subject, c.status, c.target, c.schedule, c.total, c.last_error,
           c.created_at, c.updated_at, c.launched_at, c.finished_at,
           COALESCE(q.pending, 0)::int AS n_pending, COALESCE(q.sent, 0)::int AS n_sent, COALESCE(q.error, 0)::int AS n_error,
           COALESCE(q.skipped, 0)::int AS n_skipped, COALESCE(q.cancelled, 0)::int AS n_cancelled,
           c.track, COALESCE(q.delivered, 0)::int AS m_delivered, COALESCE(q.opened, 0)::int AS m_opened, COALESCE(q.clicked, 0)::int AS m_clicked,
           COALESCE(q.bounced, 0)::int AS m_bounced, COALESCE(q.complained, 0)::int AS m_complained, COALESCE(q.unsubs, 0)::int AS m_unsub
      FROM crm.campaigns c
      LEFT JOIN (
        SELECT campaign_id,
               count(*) FILTER (WHERE status IN ('pending', 'sending')) AS pending,
               count(*) FILTER (WHERE status = 'sent') AS sent,
               count(*) FILTER (WHERE status = 'error') AS error,
               count(*) FILTER (WHERE status = 'skipped') AS skipped,
               count(*) FILTER (WHERE status = 'cancelled') AS cancelled,
               count(*) FILTER (WHERE delivered_at IS NOT NULL) AS delivered,
               count(*) FILTER (WHERE opened_at IS NOT NULL) AS opened,
               count(*) FILTER (WHERE clicked_at IS NOT NULL) AS clicked,
               count(*) FILTER (WHERE bounced_at IS NOT NULL) AS bounced,
               count(*) FILTER (WHERE complained_at IS NOT NULL) AS complained,
               count(*) FILTER (WHERE unsub_at IS NOT NULL) AS unsubs
          FROM crm.queue GROUP BY campaign_id
      ) q ON q.campaign_id = c.id
     ORDER BY c.created_at DESC LIMIT 200`);
  return { campaigns: r.rows.map((x) => outCampaign(x, false)) };
}

async function campaignCounts(id) {
  const r = await db.sql("SELECT count(*) FILTER (WHERE status IN ('pending', 'sending'))::int AS n_pending, count(*) FILTER (WHERE status = 'sent')::int AS n_sent, count(*) FILTER (WHERE status = 'error')::int AS n_error, count(*) FILTER (WHERE status = 'skipped')::int AS n_skipped, count(*) FILTER (WHERE status = 'cancelled')::int AS n_cancelled, count(*) FILTER (WHERE delivered_at IS NOT NULL)::int AS m_delivered, count(*) FILTER (WHERE opened_at IS NOT NULL)::int AS m_opened, count(*) FILTER (WHERE clicked_at IS NOT NULL)::int AS m_clicked, count(*) FILTER (WHERE bounced_at IS NOT NULL)::int AS m_bounced, count(*) FILTER (WHERE bounced_at IS NOT NULL AND bounce_type IN ('permanent', 'suppressed'))::int AS m_hard, count(*) FILTER (WHERE complained_at IS NOT NULL)::int AS m_complained, count(*) FILTER (WHERE unsub_at IS NOT NULL)::int AS m_unsub, COALESCE(sum(open_count), 0)::int AS m_opens, COALESCE(sum(click_count), 0)::int AS m_clicks FROM crm.queue WHERE campaign_id = $1", [id]);
  return r.rows[0];
}

async function webhookLast() {
  const r = await db.sql("SELECT updated_at FROM crm.meta WHERE key = 'webhook_last'");
  return r.rowCount ? Number(r.rows[0].updated_at) : null;
}

async function campaignsGet(b) {
  const row = await loadCampaign(b.id);
  const links = await db.sql("SELECT url, count(*)::int AS uniques, sum(n)::int AS clicks FROM crm.clicks WHERE campaign_id = $1 GROUP BY url ORDER BY uniques DESC, clicks DESC, url LIMIT 20", [row.id]);
  return {
    campaign: outCampaign(Object.assign({}, row, await campaignCounts(row.id)), true),
    links: links.rows.map((x) => ({ url: x.url, uniques: x.uniques, clicks: x.clicks })),
    webhook: { configured: hook.secretsFromEnv(process.env).length > 0, last: await webhookLast() },
  };
}

// Correos escritos a mano en una campaña: cuáles ya están en la base, cuáles se dieron de baja y cuáles son nuevos.
async function extraInfo(text) {
  const p = crm.parseEmailList(text);
  if (p.valid.length > crm.LIMITS.extra) throw bad("Máximo " + crm.LIMITS.extra + " correos añadidos a mano por campaña. Para listas más grandes, impórtalos antes a la base de datos.");
  const rows = p.valid.length ? (await db.sql("SELECT id, email, unsub, dedupe_key FROM crm.contacts WHERE dedupe_key = ANY($1::text[])", [p.valid.map((e) => "e:" + e)])).rows : [];
  const known = new Set(rows.map((r) => String(r.dedupe_key).slice(2)));   // la clave de duplicados es «e:<correo>»
  return { parsed: p, ok: rows.filter((r) => !r.unsub), unsub: rows.filter((r) => r.unsub), fresh: p.valid.filter((e) => !known.has(e)) };
}

async function audienceCounts(target) {
  const t = target && typeof target === "object" ? target : {};
  const x = await extraInfo(t.extra);
  const okIds = x.ok.map((r) => r.id);
  let base = { total: 0, eligible: 0, noEmail: 0, unsub: 0 };
  if (crm.hasTarget(t)) {
    const { where, params } = crm.buildWhere(crm.targetFilters(t));
    // Los contactos que también se escribieron a mano se cuentan una sola vez (del lado de «añadidos»).
    const r = await db.sql("SELECT count(*)::int AS total, count(*) FILTER (WHERE email <> '' AND NOT unsub AND NOT (id = ANY($" + (params.length + 1) + "::text[])))::int AS eligible, count(*) FILTER (WHERE email = '')::int AS no_email, count(*) FILTER (WHERE unsub)::int AS unsub FROM crm.contacts " + where, params.concat([okIds]));
    const y = r.rows[0];
    base = { total: y.total, eligible: y.eligible, noEmail: y.no_email, unsub: y.unsub };
  }
  const added = x.ok.length + x.fresh.length;
  return {
    total: base.total, eligible: base.eligible + added, dbEligible: base.eligible, extraEligible: added, noEmail: base.noEmail, unsub: base.unsub,
    extra: { valid: x.parsed.valid.length, invalid: x.parsed.invalid.slice(0, 10), invalidCount: x.parsed.invalid.length, duplicates: x.parsed.duplicates, inBase: x.ok.length, inBaseUnsub: x.unsub.length, fresh: x.fresh.length },
  };
}

async function campaignsPreview(b) {
  const counts = await audienceCounts(b.target);
  const sch = crm.normalizeSchedule(b.schedule, Date.now());
  const out = { counts, extra: counts.extra, scheduleError: sch.error || "", timeline: null };
  if (!sch.error && counts.eligible) {
    const s = sch.schedule;
    const times = crm.buildSchedule({ total: counts.eligible, startAt: s.startAt, batchSize: s.batchSize, intervalMin: s.intervalMin, window: s.window, tz: s.tz });
    out.timeline = { first: times[0], last: times[times.length - 1], batches: s.batchSize ? Math.ceil(counts.eligible / s.batchSize) : 1 };
  }
  return out;
}

async function campaignsSave(b, user) {
  const f = campaignInput(b);
  const now = Date.now();
  const rawT = b.target && typeof b.target === "object" ? b.target : {};
  const target = {};
  if (rawT.all === true) target.all = true;
  if (rawT.none === true) target.none = true;
  if (Array.isArray(rawT.ids)) target.ids = rawT.ids.map(String);
  if (rawT.filters && typeof rawT.filters === "object") target.filters = rawT.filters;
  if (typeof rawT.extra === "string" && rawT.extra.trim()) target.extra = rawT.extra.slice(0, 200000);   // correos escritos a mano
  const schedule = b.schedule && typeof b.schedule === "object" ? b.schedule : {};
  if (Array.isArray(target.ids) && target.ids.length > crm.LIMITS.recipients) throw bad("Hay demasiados contactos seleccionados; usa un filtro en lugar de una selección manual.");
  if (b.id) {
    const cur = await loadCampaign(b.id);
    if (cur.status !== "draft") throw bad("Solo se puede editar una campaña en borrador.");
    const r = await db.sql("UPDATE crm.campaigns SET name = $2, sender = $3, sender_name = $4, reply_to = $5, subject = $6, html = $7, target = $8, schedule = $9, updated_at = $10, track = $11 WHERE id = $1 RETURNING *",
      [cur.id, f.name, f.sender, f.sender_name, f.reply_to, f.subject, f.html, JSON.stringify(target), JSON.stringify(schedule), now, f.track]);
    return { campaign: outCampaign(r.rows[0], true) };
  }
  const r = await db.sql("INSERT INTO crm.campaigns (id, name, sender, sender_name, reply_to, subject, html, target, schedule, status, created_at, updated_at, track, created_by) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 'draft', $10, $10, $11, $12) RETURNING *",
    [crm.newId("k"), f.name, f.sender, f.sender_name, f.reply_to, f.subject, f.html, JSON.stringify(target), JSON.stringify(schedule), now, f.track, (user && user.email) || ""]);
  return { campaign: outCampaign(r.rows[0], true) };
}

// Destinatarios de una campaña: los de la base que cumplen el objetivo + los correos escritos a mano.
// Los correos nuevos se guardan como contactos: hace falta para que tengan enlace de baja, métricas y exclusión por rebote.
async function resolveRecipients(c) {
  const target = c.target || {};
  const x = await extraInfo(target.extra);
  const okIds = x.ok.map((r) => r.id);
  let rows = [];
  if (crm.hasTarget(target)) {
    const { where, params } = crm.buildWhere(crm.targetFilters(target));
    const cond = "email <> '' AND unsub = FALSE" + (okIds.length ? " AND NOT (id = ANY($" + (params.length + 1) + "::text[]))" : "");
    const r = await db.sql("SELECT id, email FROM crm.contacts " + (where ? where + " AND " + cond : "WHERE " + cond) + " ORDER BY created_at, id LIMIT " + (crm.LIMITS.recipients + 1), okIds.length ? params.concat([okIds]) : params);
    rows = r.rows;
  }
  rows = rows.concat(x.ok.map((r) => ({ id: r.id, email: r.email })));
  if (x.fresh.length) {
    const when = new Date().toISOString().slice(0, 10);
    for (let i = 0; i < x.fresh.length; i += 500) {
      await contactsImport({ rows: x.fresh.slice(i, i + 500).map((e) => ({ email: e, notes: "Añadido desde la campaña «" + c.name + "» el " + when })), mode: "skip" });
    }
    const made = await db.sql("SELECT id, email FROM crm.contacts WHERE dedupe_key = ANY($1::text[]) AND unsub = FALSE", [x.fresh.map((e) => "e:" + e)]);
    rows = rows.concat(made.rows);
  }
  return rows;
}

async function campaignsLaunch(b) {
  const c = await loadCampaign(b.id);
  if (c.status !== "draft") throw bad("Esta campaña ya fue lanzada.");
  const why = mail.cannotSend(c.sender);
  if (why) throw bad(why + " Mira la pestaña Envío.");
  if (!c.subject.trim()) throw bad("Falta el asunto del correo.");
  if (!crm.htmlToText(c.html)) throw bad("El mensaje está vacío.");
  const unknown = Array.from(new Set(crm.unknownTokens(c.subject).concat(crm.unknownTokens(c.html))));
  if (unknown.length) throw bad("El mensaje usa campos que no existen: " + unknown.map((t) => "{{" + t + "}}").join(", ") + ".");

  const st = await mail.preflight(c.sender);
  if (!st.ok) throw bad(st.error);

  const sch = crm.normalizeSchedule(c.schedule, Date.now());
  if (sch.error) throw bad(sch.error);
  if (!crm.hasTarget(c.target) && !crm.parseEmailList(c.target && c.target.extra).valid.length) throw bad("Elige los destinatarios.");
  const rec = await resolveRecipients(c);
  if (!rec.length) throw bad("No hay destinatarios con correo válido y sin baja.");
  if (rec.length > crm.LIMITS.recipients) throw bad("Máximo " + crm.LIMITS.recipients + " destinatarios por campaña. Acota el filtro o divide el envío.");

  const s = sch.schedule;
  const times = crm.buildSchedule({ total: rec.length, startAt: s.startAt, batchSize: s.batchSize, intervalMin: s.intervalMin, window: s.window, tz: s.tz });
  for (let i = 0; i < rec.length; i += 5000) {
    const part = rec.slice(i, i + 5000);
    await db.sql("INSERT INTO crm.queue (campaign_id, contact_id, to_email, send_at, status) SELECT $1, x.cid, x.em, x.at, 'pending' FROM unnest($2::text[], $3::text[], $4::bigint[]) AS x(cid, em, at)",
      [c.id, part.map((r) => r.id), part.map((r) => r.email), times.slice(i, i + 5000)]);
  }
  const now = Date.now();
  const u = await db.sql("UPDATE crm.campaigns SET status = 'scheduled', total = $2, schedule = $3, last_error = '', launched_at = $4, updated_at = $4 WHERE id = $1 RETURNING *", [c.id, rec.length, JSON.stringify(s), now]);
  const cap = mail.dailyCap();
  return { campaign: outCampaign(u.rows[0], false), first: times[0], last: times[times.length - 1], restricted: !!st.restricted, dailyCap: cap, overCap: cap > 0 && rec.length > cap };
}

async function campaignsAction(b) {
  const c = await loadCampaign(b.id);
  const now = Date.now();
  if (b.op === "pause") {
    if (["scheduled", "sending"].indexOf(c.status) < 0) throw bad("Solo se puede pausar una campaña en curso.");
    await db.sql("UPDATE crm.campaigns SET status = 'paused', updated_at = $2 WHERE id = $1", [c.id, now]);
  } else if (b.op === "resume") {
    if (c.status !== "paused") throw bad("La campaña no está pausada.");
    await db.sql("UPDATE crm.campaigns SET status = 'scheduled', last_error = '', updated_at = $2 WHERE id = $1", [c.id, now]);
  } else if (b.op === "cancel") {
    if (["scheduled", "sending", "paused"].indexOf(c.status) < 0) throw bad("Esta campaña no se puede cancelar.");
    await db.sql("UPDATE crm.queue SET status = 'cancelled', error = 'Campaña cancelada' WHERE campaign_id = $1 AND status = 'pending'", [c.id]);
    await db.sql("UPDATE crm.campaigns SET status = 'cancelled', finished_at = $2, updated_at = $2 WHERE id = $1", [c.id, now]);
  } else throw bad("Operación desconocida.");
  return campaignsGet({ id: c.id });
}

async function campaignsDelete(b) {
  const c = await loadCampaign(b.id);
  if (["scheduled", "sending", "paused"].indexOf(c.status) >= 0) throw bad("Cancela la campaña antes de eliminarla.");
  await db.sql("DELETE FROM crm.queue WHERE campaign_id = $1", [c.id]);
  await db.sql("DELETE FROM crm.clicks WHERE campaign_id = $1", [c.id]);
  await db.sql("DELETE FROM crm.campaigns WHERE id = $1", [c.id]);
  return { deleted: 1 };
}

async function campaignsRecipients(b) {
  const id = String(b.id || "");
  const page = Math.max(1, (b.page | 0) || 1);
  const pageSize = 100;
  const status = ["pending", "sent", "error", "skipped", "cancelled", "opened", "unopened", "clicked", "bounced", "complained", "unsubscribed"].indexOf(b.status) >= 0 ? b.status : "";
  const params = [id];
  let where = "q.campaign_id = $1";
  const activity = {
    opened: "q.opened_at IS NOT NULL", unopened: "q.status = 'sent' AND q.opened_at IS NULL AND q.bounced_at IS NULL", clicked: "q.clicked_at IS NOT NULL",
    bounced: "q.bounced_at IS NOT NULL", complained: "q.complained_at IS NOT NULL", unsubscribed: "q.unsub_at IS NOT NULL",
  };
  if (activity[status]) where += " AND " + activity[status];
  else if (status === "pending") where += " AND q.status IN ('pending', 'sending')";
  else if (status) { params.push(status); where += " AND q.status = $2"; }
  const total = await db.sql("SELECT count(*)::int AS n FROM crm.queue q WHERE " + where, params);
  const r = await db.sql("SELECT q.id, q.to_email, q.status, q.send_at, q.sent_at, q.error, q.delivered_at, q.opened_at, q.open_count, q.clicked_at, q.click_count, q.bounced_at, q.bounce_type, q.complained_at, q.unsub_at, c.nombres, c.apellidos FROM crm.queue q LEFT JOIN crm.contacts c ON c.id = q.contact_id WHERE " + where +
    " ORDER BY q.send_at, q.id LIMIT " + pageSize + " OFFSET " + ((page - 1) * pageSize), params);
  return {
    total: total.rows[0].n, page, pageSize, rows: r.rows.map((x) => ({
      id: String(x.id), email: x.to_email, name: crm.fullName(x), status: x.status, sendAt: Number(x.send_at), sentAt: x.sent_at == null ? null : Number(x.sent_at), error: x.error,
      delivered: x.delivered_at != null, opened: x.opened_at != null, openCount: x.open_count, clicked: x.clicked_at != null, clickCount: x.click_count,
      bounced: x.bounced_at != null ? (x.bounce_type || "unknown") : "", complained: x.complained_at != null, unsubscribed: x.unsub_at != null,
    })),
  };
}

// ---------- envío de prueba, remitentes y cola ----------
async function sendTest(b) {
  const to = crm.oneLine(b.to, 254).toLowerCase();
  if (!crm.isEmail(to)) throw bad("El correo de destino no es válido.");
  const sender = mail.senders().find((s) => s.email === String(b.sender || "").toLowerCase());
  const why = mail.cannotSend(sender ? sender.email : b.sender);
  if (why || !sender) throw bad((why || "Ese remitente no está permitido.") + " Mira la pestaña Envío.");
  const html = String(b.html || "");
  if (!crm.htmlToText(html)) throw bad("El mensaje está vacío.");
  if (html.length > crm.LIMITS.html) throw bad("El HTML es demasiado grande (máximo 400 KB).");
  const unknown = Array.from(new Set(crm.unknownTokens(b.subject).concat(crm.unknownTokens(html))));
  if (unknown.length) throw bad("El mensaje usa campos que no existen: " + unknown.map((t) => "{{" + t + "}}").join(", ") + ".");

  let contact = { id: "prueba", unsub_token: "prueba", nombres: "María José", apellidos: "García López", email: to, telefono: "+58 414 000 0000", ciudad: "Caracas", plan: "Platinum Individual" };
  if (b.contactId) {
    const r = await db.sql("SELECT * FROM crm.contacts WHERE id = $1", [String(b.contactId)]);
    if (r.rowCount) contact = Object.assign({}, r.rows[0], { email: to });
  }
  const campaign = { sender: sender.email, sender_name: crm.oneLine(b.senderName, 80) || sender.name, reply_to: crm.oneLine(b.replyTo, 254).toLowerCase(), subject: "[PRUEBA] " + crm.oneLine(b.subject, crm.LIMITS.subject), html };
  if (campaign.reply_to && !crm.isEmail(campaign.reply_to)) throw bad("El correo de respuesta no es válido.");
  const r = await mail.send(crm.buildMessage(campaign, contact, queue.baseUrl()));
  if (!r.ok) throw bad("No se pudo enviar la prueba: " + r.error);
  return { ok: true, id: r.id };
}

async function sendersStatus() {
  const provider = mail.provider();
  const configured = provider !== "none";
  const now = Date.now();
  const counts = await db.sql("SELECT count(*) FILTER (WHERE q.status = 'pending')::int AS pending, count(*) FILTER (WHERE q.status = 'pending' AND q.send_at <= $1)::int AS due FROM crm.queue q JOIN crm.campaigns c ON c.id = q.campaign_id WHERE c.status IN ('scheduled','sending')", [now]);
  const sent24 = await db.sql("SELECT count(*)::int AS n FROM crm.queue WHERE status = 'sent' AND sent_at > $1", [now - 24 * 3600000]);
  const secrets = hook.secretsFromEnv(process.env);
  const out = {
    provider, configured, cronSecret: !!process.env.CRON_SECRET, publicBase: queue.baseUrl(),
    postalAddress: crm.postalAddress(), defaultTz: crm.DEFAULT_TZ,
    dailyCap: mail.dailyCap(), sentLast24h: sent24.rows[0].n,
    pending: counts.rows[0].pending, due: counts.rows[0].due,
    senders: mail.senders().map((sd) => ({ email: sd.email, name: sd.name, status: configured ? "ok" : "nokey" })),
    webhook: { secret: secrets.length > 0, accounts: secrets.length, url: queue.baseUrl() + "/api/resend-webhook", last: await webhookLast() },
  };
  if (provider === "smtp") {
    // Comprueba que Google acepta la cuenta (contraseña de aplicación vigente).
    const st = await mail.preflight(mail.senders()[0].email);
    out.smtpOk = st.ok; out.error = st.ok ? "" : st.error;
    if (!st.ok) out.senders = out.senders.map((x) => Object.assign(x, { status: "error" }));
  } else if (provider === "resend") {
    const byKey = {};
    let restricted = false, error = "";
    for (const sd of mail.senders()) {
      const rk = mail.keyFor(sd.email);
      if (rk && !byKey[rk.key]) byKey[rk.key] = await mail.domainStatus(rk.key);
    }
    Object.keys(byKey).forEach((k) => { const st = byKey[k]; if (!st.ok) { if (st.restricted) restricted = true; else error = error || st.error; } });
    out.restricted = restricted; out.error = error;
    out.senders = mail.senders().map((sd) => {
      const rk = mail.keyFor(sd.email), domain = sd.email.split("@")[1];
      const st = rk && byKey[rk.key];
      return { email: sd.email, name: sd.name, status: !rk ? "nokey" : (st && st.ok ? (st.domains[domain] || "missing") : "unknown") };
    });
  }
  return out;
}

async function queueRun() { return queue.processQueue({ budgetMs: 25000 }); }

const HANDLERS = {
  "contacts.list": contactsList, "contacts.facets": contactsFacets, "contacts.save": contactsSave, "contacts.delete": contactsDelete,
  "contacts.import": contactsImport, "contacts.setUnsub": contactsSetUnsub, "contacts.setPlan": contactsSetPlan,
  "plans.save": plansSave, "plans.delete": plansDelete,
  "templates.list": templatesList, "templates.get": templatesGet, "templates.save": templatesSave, "templates.delete": templatesDelete,
  "campaigns.list": campaignsList, "campaigns.get": campaignsGet, "campaigns.preview": campaignsPreview, "campaigns.save": campaignsSave,
  "campaigns.launch": campaignsLaunch, "campaigns.action": campaignsAction, "campaigns.delete": campaignsDelete, "campaigns.recipients": campaignsRecipients,
  "send.test": sendTest, "senders.status": sendersStatus, "queue.run": queueRun,
};

// Ejecuta una acción. `user` es el administrador autenticado ({ id, email, rol }).
export async function ejecutar(body, user) {
  const fn = HANDLERS[body && body.action];
  if (!fn) throw bad("Acción desconocida.");
  return fn(body, user);
}
