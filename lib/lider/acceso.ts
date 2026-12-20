import db from "@/lib/lider/db";
import { usuarioDeBearer } from "@/lib/sesion-servidor";

/**
 * Quién puede usar el Cotizador Líder y con qué rol.
 *  - superadmin: los usuarios Superadmin del cotizador principal (ven y gestionan todo).
 *  - coordinador / agente: cuentas creadas desde «Configuración» del Cotizador Líder
 *    (profiles.portal = 'lider' + una fila activa en lider.usuarios).
 * Los Admin del cotizador principal y sus agentes NO tienen acceso.
 */
export type RolLider = "superadmin" | "coordinador" | "agente";

export interface UsuarioLider {
  id: string;
  email: string;
  nombre: string;
  rol: RolLider;
}

const SIN_CACHE = { "Cache-Control": "no-store" };

export function respuestaError(mensaje: string, status: number, extra?: Record<string, unknown>) {
  return Response.json({ error: mensaje, ...(extra || {}) }, { status, headers: SIN_CACHE });
}

/** Superadmin y coordinador ven los registros de todo el equipo; el agente solo los suyos. */
export function esElevado(u: UsuarioLider): boolean {
  return u.rol === "superadmin" || u.rol === "coordinador";
}

/**
 * Autoriza una petición a /api/lider: token de sesión de Supabase en «Authorization: Bearer».
 * Devuelve el usuario o una Response 401/403 lista para retornar desde la ruta.
 */
export async function autorizarLider(req: Request): Promise<UsuarioLider | Response> {
  const token = (req.headers.get("authorization") || "").match(/^Bearer\s+(.+)$/i)?.[1];
  if (!token) return respuestaError("Sesión no válida. Inicie sesión de nuevo.", 401);

  let u;
  try {
    u = await usuarioDeBearer(token);
  } catch {
    u = null;
  }
  if (!u || !u.perfil) return respuestaError("Sesión no válida. Inicie sesión de nuevo.", 401);

  const perfil = u.perfil;
  if (perfil.active === false) {
    return respuestaError("Su cuenta está desactivada. Contacte al administrador.", 403, { codigo: "desactivada" });
  }

  const email = String(perfil.email || u.email || "");
  if (String(perfil.rol || "").toLowerCase() === "superadmin") {
    return { id: u.id, email, nombre: String(perfil.nombre || email.split("@")[0] || "Superadmin"), rol: "superadmin" };
  }

  if (perfil.portal !== "lider") {
    return respuestaError("Su cuenta no tiene acceso al Cotizador Líder.", 403, { codigo: "sin_acceso" });
  }

  // El estado se lee siempre de la base de datos (no de la memoria): una desactivación aplica al instante.
  const r = await db.sql("SELECT nombre, rol, activo FROM lider.usuarios WHERE id = $1", [u.id]);
  const fila = r.rows[0] as { nombre: string; rol: string; activo: boolean } | undefined;
  if (!fila || !fila.activo) {
    return respuestaError("Su cuenta está desactivada. Contacte al administrador.", 403, { codigo: "desactivada" });
  }
  const rol: RolLider = fila.rol === "coordinador" ? "coordinador" : "agente";
  return { id: u.id, email, nombre: fila.nombre || String(perfil.nombre || email.split("@")[0]), rol };
}

/** IP y navegador de la petición (para el registro de actividad). */
export function contextoPeticion(req: Request): { ip: string; navegador: string } {
  const ip = (req.headers.get("x-forwarded-for") || "").split(",")[0].trim() || req.headers.get("x-real-ip") || "";
  return { ip: ip.slice(0, 64), navegador: (req.headers.get("user-agent") || "").slice(0, 200) };
}
