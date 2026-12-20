import { createClient, type SupabaseClient } from "@supabase/supabase-js";

/**
 * Identidad del usuario en el servidor, optimizada para velocidad.
 *
 * Antes cada página y cada llamada a la API hacía DOS idas y vueltas a Supabase
 * (auth.getUser + consulta del perfil), y el middleware las repetía: 4 por
 * navegación. Ahora:
 *  - El token se verifica con `getClaims()`: si el proyecto firma con claves
 *    asimétricas se valida localmente (sin red); si no, Supabase cae solo al
 *    método de siempre, así que nunca es más lento.
 *  - Un token ya verificado se recuerda 60 s en memoria de la instancia (sin pasar de su
 *    vencimiento): las navegaciones seguidas no vuelven a consultar a Supabase.
 *  - El perfil (rol, acceso, activo) también se recuerda 60 s. Un cambio de rol, una
 *    desactivación o un cierre de sesión tarda como máximo ese tiempo en aplicarse al
 *    módulo NexoAgent y a la API.
 */

const TTL_MS = 60_000;
const MAX_ENTRADAS = 500;

type Perfil = Record<string, unknown>;
const g = globalThis as unknown as { __pfPerfiles?: Map<string, { at: number; perfil: Perfil }> };

/** Devuelve el perfil guardado si es reciente; si no, lo carga con `cargar` y lo recuerda. */
export async function perfilCacheado(uid: string, cargar: () => Promise<Perfil | null>): Promise<Perfil | null> {
  const mapa = (g.__pfPerfiles ??= new Map());
  const c = mapa.get(uid);
  if (c && Date.now() - c.at < TTL_MS) return c.perfil;
  const perfil = await cargar();
  if (perfil) {
    if (mapa.size >= MAX_ENTRADAS) mapa.clear();
    mapa.set(uid, { at: Date.now(), perfil });
  }
  return perfil;
}

export interface Reclamos {
  sub: string;
  email?: string;
  exp?: number;
}

type MemoToken = Map<string, { at: number; reclamos: Reclamos }>;
const gt = globalThis as unknown as { __pfTokens?: MemoToken };

/** Verifica un token de acceso (con caché de 60 s). Devuelve sus datos o null si no es válido. */
export async function reclamosDeToken(sb: SupabaseClient, token: string): Promise<Reclamos | null> {
  if (!token) return null;
  const memo = (gt.__pfTokens ??= new Map());
  const c = memo.get(token);
  const ahora = Date.now();
  if (c && ahora - c.at < TTL_MS && !(c.reclamos.exp && c.reclamos.exp * 1000 <= ahora)) return c.reclamos;
  const { data, error } = await sb.auth.getClaims(token);
  const r = data?.claims as Reclamos | undefined;
  if (error || !r?.sub) return null;
  if (memo.size >= MAX_ENTRADAS) memo.clear();
  memo.set(token, { at: ahora, reclamos: r });
  return r;
}

/**
 * Usuario de la sesión guardada en las cookies. Lee el token (renovándolo si caducó, como
 * hacía getClaims()) y lo verifica con `reclamosDeToken`.
 */
export async function reclamosDeSesion(sb: SupabaseClient): Promise<Reclamos | null> {
  const { data } = await sb.auth.getSession();
  const token = data.session?.access_token;
  return token ? reclamosDeToken(sb, token) : null;
}

/**
 * Una cuenta puede usar el cotizador principal, NexoAgent y sus API si está activa
 * (profiles.active) y no es una cuenta del Cotizador Líder (profiles.portal = 'lider'):
 * esas cuentas solo entran por /cotizadorlider.
 */
export function perfilActivo(perfil: Perfil | null): boolean {
  return !!perfil && perfil.active !== false && perfil.portal !== "lider";
}

export interface UsuarioToken {
  id: string;
  email: string;
  perfil: Perfil | null;
}

/**
 * Usuario dueño de un token «Authorization: Bearer» (el del cotizador), o null si
 * el token no es válido. Se usa en las rutas /api que llama el cotizador.
 */
export async function usuarioDeBearer(token: string): Promise<UsuarioToken | null> {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !anon || !token) return null;
  try {
    const sb = createClient(url, anon, {
      auth: { persistSession: false, autoRefreshToken: false },
      global: { headers: { Authorization: `Bearer ${token}` } },
    });
    const claims = await reclamosDeToken(sb, token);
    if (!claims) return null;
    const uid = claims.sub;
    const perfil = await perfilCacheado(uid, async () => {
      const { data: p } = await sb.from("profiles").select("*").eq("id", uid).maybeSingle();
      return (p as Perfil | null) ?? null;
    });
    return { id: uid, email: claims.email ?? String(perfil?.email ?? ""), perfil };
  } catch {
    return null;
  }
}
