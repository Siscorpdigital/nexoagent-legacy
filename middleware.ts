import { NextResponse, type NextRequest } from "next/server";
import { createServerClient } from "@supabase/ssr";
import { perfilCacheado, perfilActivo, reclamosDeSesion } from "@/lib/sesion-servidor";

export const runtime = "nodejs";

/**
 * Protege las rutas privadas del agente con la sesión de Supabase (login
 * unificado). Chequeo ligero (sin Prisma) para poder correr como middleware:
 *   - Sin sesión              → /login
 *   - Con sesión sin acceso   → /cotizador (usuario del cotizador sin permiso)
 *   - /admin solo admin/superadmin
 */
export async function middleware(req: NextRequest) {
  const res = NextResponse.next({ request: req });

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return req.cookies.getAll();
        },
        setAll(cookiesToSet) {
          cookiesToSet.forEach(({ name, value, options }) => {
            req.cookies.set(name, value);
            res.cookies.set(name, value, options);
          });
        },
      },
    },
  );

  // El token se verifica sin ir a la red cuando es posible y se recuerda 60 s (ver lib/sesion-servidor.ts).
  const uid = (await reclamosDeSesion(supabase))?.sub;

  const { pathname } = req.nextUrl;

  if (!uid) {
    return NextResponse.redirect(new URL("/login", req.url));
  }

  // Perfil recordado 60 s: evita una consulta a Supabase en cada navegación y en cada precarga de enlaces.
  const profile = await perfilCacheado(uid, async () => {
    const { data } = await supabase.from("profiles").select("*").eq("id", uid).maybeSingle();
    return (data as Record<string, unknown> | null) ?? null;
  });

  const r = String(profile?.rol || "").toLowerCase();
  const esAdmin = r === "admin" || r === "superadmin";
  const autorizado =
    perfilActivo(profile) &&
    (esAdmin ||
      ((r === "coordinador" || r === "agente") && !!profile?.acceso_nexo));

  if (!autorizado) {
    // Usuario válido del cotizador pero sin permiso para el agente.
    return NextResponse.redirect(new URL("/cotizador", req.url));
  }

  if (pathname.startsWith("/admin") && !esAdmin) {
    return NextResponse.redirect(new URL("/dashboard", req.url));
  }

  return res;
}

export const config = {
  // Solo las rutas privadas del agente pasan por aquí.
  matcher: ["/dashboard/:path*", "/admin/:path*", "/empresa/:path*"],
};
