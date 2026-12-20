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

/** Causa técnica de un error (mensaje y código de PostgreSQL), recortada. Solo se le muestra a un Superadmin. */
function detalleTecnico(e: unknown): string {
  const msg = e instanceof Error ? e.message : String(e);
  const codigo = e && typeof e === "object" && "code" in e ? String((e as { code?: unknown }).code || "") : "";
  return ((codigo ? `[${codigo}] ` : "") + msg).replace(/postgres(ql)?:\/\/\S+/gi, "(dirección de conexión)").slice(0, 300);
}

export async function POST(req: Request) {
  if (!db.hasDB()) return respuestaError("Base de datos no configurada (DATABASE_URL).", 503);
  let esSuperadmin = false;
  try {
    const u = await autorizarLider(req);
    if (u instanceof Response) return u;
    esSuperadmin = u.rol === "superadmin";
    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    return Response.json(await ejecutar(body, u, req), { headers: SIN_CACHE });
  } catch (e) {
    if (e instanceof HttpError) return respuestaError(e.message, e.status, e.extra);
    console.error("[lider] error", e);
    // Quien administra el sistema ve la causa técnica: así se puede diagnosticar sin entrar a los registros del servidor.
    return respuestaError("Error del servidor. Intente de nuevo.", 500, esSuperadmin ? { detalle: detalleTecnico(e) } : undefined);
  }
}
