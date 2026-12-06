import crypto from "crypto";
import db from "@/lib/crm/db";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/**
 * Baja de la lista de correos (enlace del pie de cada mensaje)
 *   GET  /api/unsub?c=<id>&t=<token>  -> página con botón de confirmación (un GET no cambia nada:
 *                                        los escáneres de correo abren los enlaces y darían de baja a todos)
 *   POST /api/unsub?c=<id>&t=<token>  -> da de baja (también lo usa «List-Unsubscribe-Post» en un clic)
 */
function igual(a: string, b: string) {
  const ha = crypto.createHash("sha256").update(String(a)).digest();
  const hb = crypto.createHash("sha256").update(String(b)).digest();
  return crypto.timingSafeEqual(ha, hb);
}

function page(title: string, body: string, status = 200) {
  const html = '<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">' +
    '<meta name="robots" content="noindex,nofollow"><title>' + title + ' · Previsión Familiar</title><link rel="icon" href="/favicon-pf.png">' +
    "<style>body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;background:#EEF4F2;font:16px/1.55 system-ui,-apple-system,Segoe UI,Arial,sans-serif;color:#1c2b29}" +
    ".c{max-width:440px;margin:24px;background:#fff;border-radius:20px;padding:36px 32px;box-shadow:0 30px 70px -40px rgba(45,87,80,.45);text-align:center;border-top:4px solid #F2A020}" +
    "img{width:56px;height:56px;margin-bottom:10px}h1{font-size:21px;margin:0 0 10px;color:#2D5750}p{margin:0 0 18px;color:#4a6360}" +
    "button{background:#2D5750;color:#fff;border:0;border-radius:999px;padding:13px 26px;font:600 15px system-ui,Arial,sans-serif;cursor:pointer}" +
    "small{display:block;margin-top:18px;color:#8a9e9b;font-size:12px}</style></head>" +
    '<body><div class="c"><img src="/favicon-pf.png" alt="">' + body + "<small>Previsión Familiar y Asociados, C.A. · RIF: J-402246722</small></div></body></html>";
  return new Response(html, {
    status,
    headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store", "X-Robots-Tag": "noindex, nofollow" },
  });
}

async function handle(req: Request, post: boolean) {
  const q = new URL(req.url).searchParams;
  const id = String(q.get("c") || "");
  const token = String(q.get("t") || "");
  const invalid = () => page("Enlace no válido", "<h1>Enlace no válido</h1><p>Este enlace de baja no es válido o ha caducado. Si quieres dejar de recibir nuestros correos, responde a cualquier mensaje con la palabra «baja».</p>", 404);

  if (!id || !token || id.length > 80 || token.length > 80) return invalid();
  if (!db.hasDB()) return page("No disponible", "<h1>Servicio no disponible</h1><p>Inténtalo de nuevo en unos minutos.</p>", 503);

  try {
    const r = await db.sql("SELECT id, unsub, unsub_token FROM crm.contacts WHERE id = $1", [id]);
    if (!r.rowCount || !igual(token, r.rows[0].unsub_token)) return invalid();
    const c = r.rows[0];

    if (!post) {
      if (c.unsub) return page("Baja confirmada", "<h1>Ya estás dado de baja</h1><p>No recibirás más comunicaciones nuestras.</p>");
      const action = "/api/unsub?c=" + encodeURIComponent(id) + "&t=" + encodeURIComponent(token);
      return page("Darme de baja", '<h1>¿Quieres darte de baja?</h1><p>Dejarás de recibir nuestros correos.</p><form method="post" action="' + action + '"><button type="submit">Confirmar baja</button></form>');
    }

    const now = Date.now();
    if (!c.unsub) {
      await db.sql("UPDATE crm.contacts SET unsub = TRUE, unsub_at = $2, unsub_reason = 'enlace', updated_at = $2 WHERE id = $1", [id, now]);
      await db.sql("UPDATE crm.queue SET status = 'skipped', error = 'Dado de baja' WHERE contact_id = $1 AND status = 'pending'", [id]);
      // La baja se atribuye a la campaña cuyo correo recibió más recientemente (para las métricas de esa campaña).
      await db.sql("UPDATE crm.queue SET unsub_at = $2 WHERE id = (SELECT id FROM crm.queue WHERE contact_id = $1 AND status = 'sent' ORDER BY sent_at DESC NULLS LAST, id DESC LIMIT 1) AND unsub_at IS NULL", [id, now]);
    }
    return page("Baja confirmada", "<h1>Baja confirmada</h1><p>Hemos eliminado tu dirección de nuestra lista. No recibirás más comunicaciones.</p>");
  } catch (e) {
    console.error("unsub error", e);
    return page("Error", "<h1>Ha ocurrido un error</h1><p>Inténtalo de nuevo en unos minutos.</p>", 500);
  }
}

export function GET(req: Request) { return handle(req, false); }
export function POST(req: Request) { return handle(req, true); }
