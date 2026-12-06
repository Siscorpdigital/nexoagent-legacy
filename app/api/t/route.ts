import db from "@/lib/crm/db";
import * as track from "@/lib/crm/track";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/**
 * Registra aperturas (píxel) y clics (redirección) de las campañas de correo.
 *   GET /api/t?a=o&q=<envío>&s=<firma>                   -> GIF transparente 1×1
 *   GET /api/t?a=c&q=<envío>&u=<url base64url>&s=<firma> -> 302 a la dirección original
 * Ver lib/crm/track.js para el diseño y las garantías.
 */
const BASE_HEADERS = {
  "Cache-Control": "no-store, no-cache, must-revalidate, private",
  "X-Robots-Tag": "noindex, nofollow",
  "Referrer-Policy": "no-referrer",
};
const gone = () => new Response("Enlace no válido", { status: 404, headers: { ...BASE_HEADERS, "Content-Type": "text/plain; charset=utf-8" } });

async function handle(req: Request, head: boolean) {
  const q = new URL(req.url).searchParams;
  const action = String(q.get("a") || "");
  const queueId = String(q.get("q") || "");
  if ((action !== "o" && action !== "c") || !/^\d{1,18}$/.test(queueId)) return gone();
  if (!db.hasDB()) return new Response(null, { status: 503, headers: { ...BASE_HEADERS, "Retry-After": "60" } });

  try {
    const secret = await track.getSecret(db);
    const now = Date.now();

    if (action === "o") {
      if (!track.validSig(secret, "o", queueId, "", q.get("s"))) return gone();
      if (!head) await track.recordOpen(db, queueId, now).catch((e: unknown) => console.error("track open", e));
      return new Response(head ? null : new Uint8Array(track.PIXEL), {
        status: 200,
        headers: { ...BASE_HEADERS, "Content-Type": "image/gif", "Content-Length": String(track.PIXEL.length) },
      });
    }

    const url = track.fromB64u(q.get("u"));
    if (!/^https?:\/\/[^\s\u0000-\u001f]+$/i.test(url) || url.length > track.MAX_URL) return gone();
    if (!track.validSig(secret, "c", queueId, url, q.get("s"))) return gone();
    // Las comprobaciones previas de los escáneres de correo suelen ser HEAD: no cuentan como clic.
    if (!head) await track.recordClick(db, queueId, url, now).catch((e: unknown) => console.error("track click", e));
    return new Response(null, { status: 302, headers: { ...BASE_HEADERS, Location: url } });
  } catch (e) {
    console.error("t error", e);
    return new Response(null, { status: 503, headers: BASE_HEADERS });
  }
}

export function GET(req: Request) { return handle(req, false); }
export function HEAD(req: Request) { return handle(req, true); }
