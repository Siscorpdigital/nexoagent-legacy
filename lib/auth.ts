import { cache } from "react";
import { createSupabaseServer } from "@/lib/supabase/server";
import { getEmpresaId } from "@/lib/empresa";
import { ensureUsuario } from "@/lib/usuario-sync";
import { mapAcceso, type RolNexo } from "@/lib/acceso";
import { perfilCacheado, perfilActivo, reclamosDeSesion } from "@/lib/sesion-servidor";

export { mapAcceso };
export type { RolNexo };

/**
 * Login unificado (U2): la identidad y los roles vienen de Supabase Auth +
 * tabla `profiles` (la misma del cotizador). NexoAgent ya NO usa NextAuth para
 * autenticar; `auth()` conserva la firma que esperan los server components y
 * actions:  session.user = { id, email, name, rol, empresaId }.
 *
 * Acceso al módulo agente:
 *   - superadmin / admin  → acceso por rol.
 *   - coordinador / agente → acceso solo si profiles.acceso_nexo = true.
 *   - resto → sin acceso (rol CLIENTE; el middleware lo redirige).
 * Todos los autorizados operan como PROVEEDOR (staff, single-tenant).
 */

export interface SessionUser {
  id: string;
  email: string;
  name: string;
  rol: RolNexo;
  empresaId: string | null;
  /** true si tiene acceso al módulo agente (admin/superadmin o acceso_nexo). */
  authorized: boolean;
  /** true si es admin o superadmin (para opciones de administración). */
  esAdmin: boolean;
}

export interface Session {
  user: SessionUser;
}

/**
 * Devuelve la sesión del usuario o `null` si no hay sesión de Supabase.
 * Cacheada por request (react cache) para no repetir consultas.
 */
export const auth = cache(async (): Promise<Session | null> => {
  const supabase = await createSupabaseServer();
  // El token se verifica sin ir a la red cuando es posible y se recuerda 60 s.
  const claims = await reclamosDeSesion(supabase);
  if (!claims) return null;
  const user = { id: claims.sub, email: claims.email };

  // select("*") en vez de columnas puntuales: así la consulta no falla (400) si
  // alguna columna opcional (p. ej. acceso_nexo) aún no existe en `profiles`.
  // El perfil se recuerda 60 s (ver lib/sesion-servidor.ts).
  const profile = await perfilCacheado(user.id, async () => {
    const { data } = await supabase.from("profiles").select("*").eq("id", user.id).maybeSingle();
    return (data as Record<string, unknown> | null) ?? null;
  });

  const acceso = mapAcceso(
    profile?.rol as string | undefined,
    !!profile?.acceso_nexo,
  );
  // Una cuenta desactivada en el cotizador no entra al módulo agente.
  const authorized = acceso.authorized && perfilActivo(profile);
  const { rol, esAdmin } = acceso;
  const name = String(profile?.nombre || user.email?.split("@")[0] || "Usuario");

  let empresaId: string | null = null;
  if (authorized) {
    try {
      empresaId = await getEmpresaId();
    } catch {
      /* sin empresa configurada: se resolverá al hacer seed */
    }
    try {
      await ensureUsuario(user.id, user.email ?? "", name);
    } catch {
      /* no bloquear el acceso por un fallo de sincronización */
    }
  }

  return {
    user: {
      id: user.id,
      email: user.email ?? "",
      name,
      rol,
      empresaId,
      authorized,
      esAdmin,
    },
  };
});
