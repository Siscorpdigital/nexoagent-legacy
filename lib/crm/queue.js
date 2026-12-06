// lib/crm/queue.js — procesa la cola de envíos programados (lo llama el cron y el botón «Procesar ahora»)
import db from "./db.js";
import * as mail from "./mail.js";
import * as crm from "./core.js";
import * as track from "./track.js";

const BATCH = 100;               // tamaño del lote que se envía de una vez
const MAX_ATTEMPTS = 3;          // reintentos ante fallos transitorios
const STUCK_MS = 10 * 60 * 1000; // un mensaje «enviando» más de 10 min se da por interrumpido

export function baseUrl() { return (process.env.PUBLIC_BASE_URL || "https://www.previsionfamiliar.com.ve").replace(/\/+$/, ""); }

async function claim(now, limit) {
  const r = await db.sql(
    `UPDATE crm.queue SET status = 'sending', claimed_at = $1
      WHERE id IN (
        SELECT q2.id FROM crm.queue q2
          JOIN crm.campaigns c ON c.id = q2.campaign_id
         WHERE q2.status = 'pending' AND q2.send_at <= $1 AND c.status IN ('scheduled', 'sending')
         ORDER BY q2.send_at, q2.id
         LIMIT $2
         FOR UPDATE OF q2 SKIP LOCKED
      )
      RETURNING id, campaign_id, contact_id, to_email, attempts`,
    [now, limit]
  );
  return r.rows;
}

async function setStatus(ids, status, error, extra) {
  if (!ids.length) return;
  await db.sql(
    `UPDATE crm.queue SET status = $2, error = $3, attempts = attempts + $4, sent_at = $5, claimed_at = NULL WHERE id = ANY($1::bigint[])`,
    [ids, status, error || "", extra && extra.attempt ? 1 : 0, extra && extra.sentAt ? extra.sentAt : null]
  );
}

// Cierra campañas sin nada pendiente y marca como interrumpidos los envíos atascados.
async function housekeeping(now) {
  await db.sql(
    `UPDATE crm.queue SET status = 'error', error = 'Interrumpido (la función se detuvo a mitad del envío)', claimed_at = NULL
      WHERE status = 'sending' AND claimed_at < $1`,
    [now - STUCK_MS]
  );
  await db.sql(
    `UPDATE crm.campaigns c SET status = 'done', finished_at = $1, updated_at = $1
      WHERE c.status IN ('scheduled', 'sending')
        AND NOT EXISTS (SELECT 1 FROM crm.queue q WHERE q.campaign_id = c.id AND q.status IN ('pending', 'sending'))`,
    [now]
  );
}

async function pauseCampaign(id, reason, now) {
  await db.sql(`UPDATE crm.campaigns SET status = 'paused', last_error = $2, updated_at = $3 WHERE id = $1 AND status IN ('scheduled','sending')`, [id, String(reason).slice(0, 300), now]);
}

// Procesa los envíos que ya tocan. Se detiene al agotar el presupuesto de tiempo.
export async function processQueue(opts) {
  const budgetMs = (opts && opts.budgetMs) || 50000;
  const started = Date.now();
  const stats = { sent: 0, errors: 0, skipped: 0, retried: 0, paused: [], configured: mail.configured(), provider: mail.provider() };
  if (!stats.configured) { stats.note = "El envío no está configurado (faltan SMTP_USER y SMTP_PASS en Vercel): no se envía nada."; return stats; }

  await housekeeping(Date.now());
  const campaigns = {};

  // Tope diario (Google Workspace limita los envíos por cuenta y los comparte con las cotizaciones).
  const cap = mail.dailyCap();
  let room = Infinity;
  if (cap > 0) {
    const r = await db.sql("SELECT count(*)::int AS n FROM crm.queue WHERE status = 'sent' AND sent_at > $1", [Date.now() - 24 * 3600000]);
    room = cap - r.rows[0].n;
    stats.sentLast24h = r.rows[0].n;
    stats.dailyCap = cap;
  }

  while (Date.now() - started < budgetMs) {
    if (room <= 0) { stats.note = "Se alcanzó el tope de " + cap + " correos de campaña en 24 horas. Los pendientes salen solos en cuanto haya cupo."; break; }
    const now = Date.now();
    const items = await claim(now, Math.min(BATCH, room));
    if (!items.length) break;

    // campañas y contactos de este lote
    const campIds = Array.from(new Set(items.map((i) => i.campaign_id)));
    const need = campIds.filter((id) => !campaigns[id]);
    if (need.length) (await db.sql("SELECT * FROM crm.campaigns WHERE id = ANY($1::text[])", [need])).rows.forEach((c) => { campaigns[c.id] = c; });
    await db.sql(`UPDATE crm.campaigns SET status = 'sending', updated_at = $2 WHERE id = ANY($1::text[]) AND status = 'scheduled'`, [campIds, now]);
    const contacts = {};
    (await db.sql("SELECT * FROM crm.contacts WHERE id = ANY($1::text[])", [items.map((i) => i.contact_id)])).rows.forEach((c) => { contacts[c.id] = c; });

    // por campaña, en tandas (cada campaña tiene su remitente y su contenido)
    let stop = false;
    for (const cid of campIds) {
      const camp = campaigns[cid];
      const mine = items.filter((i) => i.campaign_id === cid);
      const ready = [];
      const skipIds = [];
      mine.forEach((it) => {
        const c = contacts[it.contact_id];
        if (!camp || !c || c.unsub || !c.email || c.email.toLowerCase() !== String(it.to_email).toLowerCase()) skipIds.push(it.id);
        else ready.push({ it, c });
      });
      await setStatus(skipIds, "skipped", "Sin correo válido, dado de baja o eliminado");
      stats.skipped += skipIds.length;
      if (!ready.length) continue;

      const reason = mail.cannotSend(camp.sender);
      if (reason) {
        await db.sql(`UPDATE crm.queue SET status = 'pending', claimed_at = NULL WHERE id = ANY($1::bigint[])`, [ready.map((r) => r.it.id)]);
        await pauseCampaign(cid, "Envío pausado: " + reason, Date.now());
        stats.paused.push({ id: cid, reason });
        continue;
      }
      const secret = camp.track === false ? null : await track.getSecret(db);
      const msgs = ready.map((r) => crm.buildMessage(camp, r.c, baseUrl(), secret ? { queueId: r.it.id, secret } : null));
      const results = await mail.sendMany(msgs, "pfcrm-" + cid + "-" + ready[0].it.id + "-" + ready.length, started + budgetMs);

      const okIds = [], sentContacts = [];
      const retryIds = [], fatalIds = [], laterIds = [], failByMsg = {};
      let fatal = "", laterMsg = "";
      results.forEach((r, i) => {
        const it = ready[i].it;
        if (r.ok) { okIds.push(it.id); sentContacts.push(ready[i].c.id); }
        else if (r.kind === "fatal") { fatal = fatal || r.error; fatalIds.push(it.id); }
        else if (r.kind === "later") { laterIds.push(it.id); if (r.error) laterMsg = laterMsg || r.error; }
        else if (r.kind === "retry" && it.attempts + 1 < MAX_ATTEMPTS) retryIds.push(it.id);
        else (failByMsg[r.error] = failByMsg[r.error] || []).push(it.id);
      });

      const sentAt = Date.now();
      if (okIds.length) {
        const providerIds = {};
        results.forEach((r, i) => { if (r.ok) providerIds[ready[i].it.id] = r.id; });
        await db.sql(
          `UPDATE crm.queue SET status = 'sent', error = '', sent_at = $2, claimed_at = NULL, provider_id = COALESCE(($3::jsonb ->> id::text), '') WHERE id = ANY($1::bigint[])`,
          [okIds, sentAt, JSON.stringify(providerIds)]
        );
        await db.sql(`UPDATE crm.contacts SET sent_count = sent_count + 1, last_sent_at = $2 WHERE id = ANY($1::text[])`, [sentContacts, sentAt]);
        stats.sent += okIds.length;
        room -= okIds.length;
      }
      if (laterIds.length) {
        // Sin tiempo en esta pasada o Google limitó la cuenta: vuelven a la cola sin contar como intento.
        await db.sql(`UPDATE crm.queue SET status = 'pending', claimed_at = NULL WHERE id = ANY($1::bigint[])`, [laterIds]);
        if (laterMsg) { await db.sql("UPDATE crm.campaigns SET last_error = $2, updated_at = $3 WHERE id = $1", [cid, laterMsg.slice(0, 300), Date.now()]); stats.note = laterMsg; }
        stop = true;
      }
      for (const msg of Object.keys(failByMsg)) { await setStatus(failByMsg[msg], "error", msg, { attempt: true }); stats.errors += failByMsg[msg].length; }
      if (retryIds.length) {
        // vuelven a la cola para la siguiente pasada
        await db.sql(`UPDATE crm.queue SET status = 'pending', attempts = attempts + 1, claimed_at = NULL WHERE id = ANY($1::bigint[])`, [retryIds]);
        stats.retried += retryIds.length;
        stop = true; // si el proveedor está limitando o caído, no insistir en esta pasada
      }
      if (fatalIds.length) await db.sql(`UPDATE crm.queue SET status = 'pending', claimed_at = NULL WHERE id = ANY($1::bigint[])`, [fatalIds]);
      if (fatal) {
        await pauseCampaign(cid, "Envío pausado: " + fatal, Date.now());
        stats.paused.push({ id: cid, reason: fatal });
      }
    }
    if (stop || stats.paused.length) break;
    if (items.length < BATCH) break;
  }

  await housekeeping(Date.now());
  const left = await db.sql(`SELECT count(*)::int AS n FROM crm.queue q JOIN crm.campaigns c ON c.id = q.campaign_id WHERE q.status = 'pending' AND c.status IN ('scheduled','sending')`);
  stats.pending = left.rows[0].n;
  return stats;
}
