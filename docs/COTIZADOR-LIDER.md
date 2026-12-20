# Cotizador Líder (página oculta)

Réplica del cotizador con otra tarifa, para el equipo de la Asociación Cooperativa Líder de Seguros para Vehículos.

- **Dirección:** `https://www.previsionfamiliar.com.ve/cotizadorlider` (no está enlazada desde ningún sitio, lleva `noindex` y la cabecera `X-Robots-Tag`; no hay `robots.txt` a propósito, para no publicar la dirección).
- **Código:** `public/cotizadorlider/` (pantallas), `app/api/lider/` (API), `lib/lider/` (tarifa, base de datos, permisos, correo).
- **Pantalla de seguimiento (solo Superadmin):** `/cotizador/actividad-lider.html`, con accesos en el menú, el encabezado del historial y el Panel de Administración del cotizador principal.

## Tarifa

Fuente única: `lib/lider/parametros.ts` (documento «Planes Platinum, Platinum Premium y Platinum Especial», páginas 6 a 16, vigencia Diciembre 2026). El servidor calcula siempre los precios; el navegador solo los muestra. Para actualizar la tarifa se edita ese archivo.

## Quién entra

| Cuenta | Rol en Líder | Qué ve |
|---|---|---|
| Superadmin del cotizador principal (`profiles.rol = 'superadmin'`) | Superadmin | Todo, incluido «Configuración» |
| Usuario creado en «Configuración» como **Coordinador** | Coordinador | Datos de todo el equipo y «Configuración» |
| Usuario creado como **Agente** | Agente | Solo sus propias cotizaciones y emisiones |

- Desde «Configuración» solo se pueden crear Coordinadores y Agentes. El servidor rechaza cualquier otro rol (Admin, Superadmin…).
- Los usuarios no se borran: se desactivan (también se desactiva su perfil).
- Una cuenta de Líder no puede entrar al cotizador principal, a Base de datos, a Tarjetas, a NexoAgent ni a la API de correo principal.

## Datos

- Esquema propio `lider` en la misma base de datos (`DATABASE_URL`): `usuarios`, `cotizaciones`, `emisiones`, `actividad`. Se crea solo la primera vez que se usa (`lib/lider/db.js`). RLS activado y sin permisos para `anon`/`authenticated`: todo pasa por `/api/lider`, que valida la sesión y el permiso de cada acción.
- Se agrega la columna `public.profiles.portal` (`principal` por defecto, `lider` para las cuentas de Líder).
- Las cuentas de Líder comparten el inicio de sesión (Supabase Auth) con el cotizador principal, así que, solo en Supabase, se agregan dos reglas a `public.profiles` (con autoprueba; si algo falla se deshacen y se avisa en el log):
  - `pf_lider_solo_su_perfil`: una cuenta de Líder solo ve su propio perfil.
  - `pf_proteger_portal`: nadie con sesión de usuario puede cambiar la columna `portal`.
  - Para quitarlas: `DROP POLICY pf_lider_solo_su_perfil ON public.profiles; DROP TRIGGER pf_proteger_portal ON public.profiles;`

## Correo

Sale desde `jedidiahnovasociedad@gmail.com` por SMTP de Gmail (cotizaciones al cliente y solicitudes de emisión). Las solicitudes de emisión siempre van al destino fijado en el servidor, con «Responder a» el correo del asesor.

Variables de entorno (Vercel):

| Variable | Obligatoria | Valor |
|---|---|---|
| `LIDER_SMTP_PASS` | Sí | Contraseña de aplicación de 16 letras de la cuenta de Gmail |
| `LIDER_CORREO_EMISION` | No | Destino de las solicitudes de emisión (por defecto `suscripcion@previsionfamiliar.com.ve`) |
| `LIDER_SMTP_USER` | No | Por defecto `jedidiahnovasociedad@gmail.com` |
| `LIDER_SMTP_HOST` / `LIDER_SMTP_PORT` | No | `smtp.gmail.com` / `465` |

Comprobación: `GET /api/lider/correo` debe responder `"configurado": true`.

## Actividad

Cada acción importante queda en `lider.actividad` (quién, cuándo, qué y desde qué IP): inicios de sesión, cotizaciones (crear, modificar, etapa, notas, por emitir, eliminar, correo, PDF), emisiones y cambios de usuarios. Solo los Superadmin la consultan (`actividad.resumen` y `actividad.listar` en `/api/lider`, pantalla `actividad-lider.html`).

## Pruebas

Contra un servidor de desarrollo con PostgreSQL, un Supabase simulado y un SMTP simulado: API (permisos, precios, validaciones, usuarios, actividad, correo), navegador (cotizar, emitir, gestión, configuración, móvil, accesibilidad con axe-core) y pantalla de actividad.
