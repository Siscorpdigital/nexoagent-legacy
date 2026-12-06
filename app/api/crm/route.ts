import { autorizarAdmin } from "@/lib/tarjetas/auth";
import db from "@/lib/crm/db";
import { ejecutar, HttpError } from "@/lib/crm/acciones";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 30;

/**
 * API de la base de datos de clientes y campañas de correo (panel de Previsión Familiar).
 *   POST /api/crm  { action: 'contacts.list' | 'contacts.save' | ... , ...datos }
 * Solo Admin y Superadmin del cotizador (token de sesión de Supabase en Authorization: Bearer).
 */
const SIN_CACHE = { "Cache-Control": "no-store" };

export async function POST(req: Request) {
  const admin = await autorizarAdmin(req);
  if (admin instanceof Response) {
    if (admin.status === 403) return Response.json({ error: "Solo Admin y Superadmin pueden usar la base de datos y las campañas." }, { status: 403, headers: SIN_CACHE });
    return admin;
  }
  if (!db.hasDB()) return Response.json({ error: "Base de datos no configurada (DATABASE_URL)." }, { status: 503, headers: SIN_CACHE });
  try {
    const body = await req.json().catch(() => ({}));
    return Response.json(await ejecutar(body, admin), { headers: SIN_CACHE });
  } catch (e) {
    if (e instanceof HttpError) {
      const err = e as HttpError & { extra?: Record<string, unknown> };
      return Response.json(Object.assign({ error: err.message }, err.extra || {}), { status: err.status, headers: SIN_CACHE });
    }
    console.error("crm error", e);
    return Response.json({ error: "Error del servidor", detail: String((e as Error)?.message || e).slice(0, 300) }, { status: 500, headers: SIN_CACHE });
  }
}
