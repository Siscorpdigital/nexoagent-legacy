import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

/**
 * Mantiene activa la base de datos de Supabase del cotizador.
 *
 * En el plan gratuito, Supabase pausa el proyecto tras 7 días sin actividad y
 * entonces nadie puede iniciar sesión en el cotizador. Vercel llama a esta ruta
 * todos los días (ver «crons» en vercel.json) y hace dos consultas mínimas:
 * una por la API de Supabase y otra directa a la base de datos.
 * No devuelve datos.
 */
const SUPABASE_URL = (process.env.NEXT_PUBLIC_SUPABASE_URL || "https://zcvqmzppsignxvxxxbav.supabase.co").replace(/\/+$/, "");
const SUPABASE_ANON = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || "";

export async function GET() {
  const resultado: Record<string, string> = {};

  try {
    const res = await fetch(`${SUPABASE_URL}/rest/v1/profiles?select=id&limit=1`, {
      headers: { apikey: SUPABASE_ANON, Authorization: `Bearer ${SUPABASE_ANON}` },
      cache: "no-store",
      signal: AbortSignal.timeout(20_000),
    });
    resultado.supabase = res.ok ? "ok" : `HTTP ${res.status}`;
  } catch (e) {
    resultado.supabase = `sin respuesta (${(e as Error).message})`;
  }

  try {
    await prisma.$queryRaw`SELECT 1`;
    resultado.base_de_datos = "ok";
  } catch {
    resultado.base_de_datos = "sin respuesta";
  }

  const ok = resultado.supabase === "ok" && resultado.base_de_datos === "ok";
  if (!ok) console.error("[mantener-activo]", resultado);
  return Response.json(
    { estado: ok ? "ok" : "error", ...resultado, fecha: new Date().toISOString() },
    { status: ok ? 200 : 503, headers: { "Cache-Control": "no-store" } },
  );
}
