import db from "@/lib/lider/db";
import { autorizarLider, respuestaError } from "@/lib/lider/acceso";
import { ejecutar, HttpError } from "@/lib/lider/acciones";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 30;

/**
 * API del Cotizador Líder (página oculta /cotizadorlider).
 *   POST /api/lider  { action: 'bootstrap' | 'cot.save' | 'em.save' | 'users.create' | ... , ...datos }
 * Requiere el token de sesión de Supabase en «Authorization: Bearer». El permiso de cada acción
 * (agente / coordinador / superadmin) se comprueba aquí, en el servidor.
 */
const SIN_CACHE = { "Cache-Control": "no-store" };

export async function POST(req: Request) {
  if (!db.hasDB()) return respuestaError("Base de datos no configurada (DATABASE_URL).", 503);
  try {
    const u = await autorizarLider(req);
    if (u instanceof Response) return u;
    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    return Response.json(await ejecutar(body, u, req), { headers: SIN_CACHE });
  } catch (e) {
    if (e instanceof HttpError) return respuestaError(e.message, e.status, e.extra);
    console.error("[lider] error", e);
    return respuestaError("Error del servidor. Intente de nuevo.", 500);
  }
}
