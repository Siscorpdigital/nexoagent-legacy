import { handleWebhook } from "@/lib/crm/webhook";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/**
 * Recibe los avisos de Resend (entregado, rebote, spam) y los anota en cada envío.
 * Configuración (una sola vez, ver la pestaña «Envío» del panel):
 *   Resend → Webhooks → Add Webhook → URL https://www.previsionfamiliar.com.ve/api/resend-webhook
 *   eventos: email.delivered, email.bounced, email.complained y email.suppressed
 *   Vercel → variable RESEND_WEBHOOK_SECRET con el «Signing Secret» (whsec_…)
 * La firma se calcula sobre el cuerpo exacto, por eso se lee como texto sin interpretarlo.
 */
const MAX_BODY = 512 * 1024;
const JSON_HEADERS = { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" };
const reply = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: JSON_HEADERS });

export async function POST(request: Request) {
  const declared = Number(request.headers.get("content-length") || 0);
  if (declared > MAX_BODY) return reply(413, { error: "Cuerpo demasiado grande." });
  let raw: string;
  try { raw = await request.text(); } catch { return reply(400, { error: "No se pudo leer la petición." }); }
  if (raw.length > MAX_BODY) return reply(413, { error: "Cuerpo demasiado grande." });
  const headers: Record<string, string> = {};
  request.headers.forEach((v, k) => { headers[k] = v; });
  const r = await handleWebhook(raw, headers);
  return reply(r.status, r.body);
}
