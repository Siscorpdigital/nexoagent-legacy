import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  turbopack: {
    root: __dirname,
  },

  // Tarjetas digitales: la plantilla y la fuente se leen del disco al generar
  // la imagen de cada tarjeta, así que deben viajar dentro de esas funciones.
  outputFileTracingIncludes: {
    "/api/tarjetas/**/*": ["./public/tarjetas/**/*"],
    "/t/**/*": ["./public/tarjetas/**/*"],
  },

  // Enrutado del dominio Previsión Familiar (un solo dominio para todo):
  //  - "/"           → landing pública de marketing (public/inicio.html), como antes.
  //  - "/cotizador"  → cotizador estático (asesores), como antes.
  //  - El resto de rutas (/login, /dashboard, /admin, …) las maneja NexoAgent.
  // Se usa `beforeFiles` para que "/" muestre la landing ANTES que la ruta de la app
  // (app/page.tsx), que de lo contrario redirige a /dashboard.
  async rewrites() {
    return {
      beforeFiles: [
        { source: "/", destination: "/inicio.html" },
        { source: "/cotizador", destination: "/cotizador/Cotizador.html" },
        { source: "/cotizador/", destination: "/cotizador/Cotizador.html" },
        { source: "/privacidad", destination: "/privacidad.html" },
        // Cotizador Líder: página oculta (no está enlazada desde ningún sitio; solo se entra por la URL).
        { source: "/cotizadorlider", destination: "/cotizadorlider/index.html" },
        { source: "/cotizadorlider/", destination: "/cotizadorlider/index.html" },
      ],
      afterFiles: [],
      fallback: [],
    };
  },

  // Headers de seguridad HTTP
  async headers() {
    return [
      // El cotizador es HTML estático: que el navegador siempre pida la versión
      // vigente (evita seguir usando una copia vieja tras cada actualización).
      ...["/cotizador", "/cotizador/:path*"].map((source) => ({
        source,
        headers: [{ key: "Cache-Control", value: "no-cache, must-revalidate" }],
      })),
      // Cotizador Líder: siempre la versión vigente y fuera de los buscadores (Google, Bing…).
      ...["/cotizadorlider", "/cotizadorlider/:path*"].map((source) => ({
        source,
        headers: [
          { key: "Cache-Control", value: "no-cache, must-revalidate" },
          { key: "X-Robots-Tag", value: "noindex, nofollow, noarchive, nosnippet" },
        ],
      })),
      // Recursos que casi nunca cambian: el navegador los guarda y no vuelve a pedirlos.
      // (Van DESPUÉS de la regla anterior: ante la misma cabecera gana la última.)
      {
        // supabase-js lleva la versión en el nombre del archivo → nunca cambia.
        source: "/cotizador/vendor/:path*",
        headers: [{ key: "Cache-Control", value: "public, max-age=31536000, immutable" }],
      },
      {
        // Librerías de Excel/PDF de la base de datos: una semana, y se revalidan en segundo plano.
        source: "/cotizador/crm/vendor/:path*",
        headers: [{ key: "Cache-Control", value: "public, max-age=604800, stale-while-revalidate=2592000" }],
      },
      ...["/logo.png", "/favicon-pf.png", "/landing/:path*"].map((source) => ({
        source,
        headers: [{ key: "Cache-Control", value: "public, max-age=86400, stale-while-revalidate=604800" }],
      })),
      {
        source: "/:path*",
        headers: [
          // Previene ataques de clickjacking
          {
            key: "X-Frame-Options",
            value: "DENY",
          },
          // Previene MIME type sniffing
          {
            key: "X-Content-Type-Options",
            value: "nosniff",
          },
          // Protección XSS en navegadores antiguos
          {
            key: "X-XSS-Protection",
            value: "1; mode=block",
          },
          // Control de referrer para privacidad
          {
            key: "Referrer-Policy",
            value: "strict-origin-when-cross-origin",
          },
          // Permissions Policy - restringe APIs del navegador
          {
            key: "Permissions-Policy",
            value: "camera=(), microphone=(), geolocation=(), interest-cohort=()",
          },
          // Content Security Policy (CSP)
          {
            key: "Content-Security-Policy",
            value: [
              "default-src 'self'",
              // jsdelivr y cdnjs los usa el cotizador (supabase-js y html2pdf).
              "script-src 'self' 'unsafe-eval' 'unsafe-inline' https://cdn.jsdelivr.net https://cdnjs.cloudflare.com",
              "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
              "font-src 'self' https://fonts.gstatic.com",
              "img-src 'self' data: https: blob:",
              // Supabase (auth/datos + realtime) lo usan el cotizador y, más adelante, el agente.
              // cdnjs lo usa html2pdf (generación de PDF de cotizaciones).
              // El correo del cotizador sale por el propio servidor (/api/correo → SMTP de Google Workspace).
              "connect-src 'self' https://api.anthropic.com https://www.googleapis.com https://oauth2.googleapis.com https://*.supabase.co wss://*.supabase.co https://cdnjs.cloudflare.com",
              "frame-ancestors 'none'",
              "base-uri 'self'",
              "form-action 'self'",
            ].join("; "),
          },
        ],
      },
    ];
  },
};

export default nextConfig;
