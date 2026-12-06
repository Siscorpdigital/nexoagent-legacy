import crypto from "crypto";
import db from "@/lib/crm/db";
import { processQueue } from "@/lib/crm/queue";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 60;

/**
 * Lo invoca el cron de Vercel (ver vercel.json) cada 5 minutos para enviar lo que ya toca
 * de las campañas programadas.
 * Autenticación: si existe CRON_SECRET, Vercel lo envía como «Authorization: Bearer …»; si no,
 * se acepta el agente «vercel-cron». Aun sin protección es inocuo: solo procesa envíos que ya
 * estaban programados y cuya hora ya llegó.
 */
function igual(a: string, b: string) {
  const ha = crypto.createHash("sha256").update(a).digest();
  const hb = crypto.createHash("sha256").update(b).digest();
  return crypto.timingSafeEqual(ha, hb);
}

export async function GET(req: Request) {
  const headers = { "Cache-Control": "no-store" };
  const secret = process.env.CRON_SECRET;
  const auth = req.headers.get("authorization") || "";
  const fromCron = secret ? igual(auth, "Bearer " + secret) : /^vercel-cron\//i.test(req.headers.get("user-agent") || "");
  if (!fromCron) return Response.json({ error: "No autorizado." }, { status: 401, headers });
  if (!db.hasDB()) return Response.json({ error: "Base de datos no configurada." }, { status: 503, headers });
  try {
    return Response.json(await processQueue({ budgetMs: 50000 }), { headers });
  } catch (e) {
    console.error("crm-cron error", e);
    return Response.json({ error: String((e as Error)?.message || e).slice(0, 300) }, { status: 500, headers });
  }
}
