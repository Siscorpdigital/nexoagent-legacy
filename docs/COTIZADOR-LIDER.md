# Cotizador Líder (página oculta)

Réplica del cotizador con otra tarifa, para el equipo de la Asociación Cooperativa Líder de Seguros para Vehículos.

- **Dirección:** `https://www.previsionfamiliar.com.ve/cotizadorlider` (no está enlazada desde ningún sitio, lleva `noindex` y la cabecera `X-Robots-Tag`; no hay `robots.txt` a propósito, para no publicar la dirección).
- **Código:** `public/cotizadorlider/` (pantallas), `app/api/lider/` (API), `lib/lider/` (tarifa, base de datos, permisos, correo).
- **Pantalla de seguimiento (solo Superadmin):** `/cotizador/actividad-lider.html`, con accesos en el menú, el encabezado del historial y el Panel de Administración del cotizador principal.

## Tarifa

Fuente única: `lib/lider/parametros.ts` (documento «Planes Platinum, Platinum Premium y Platinum Especial», páginas 6 a 16, vigencia Diciembre 2026). El servidor calcula siempre los precios; el navegador solo los muestra. Para actualizar la tarifa se edita ese archivo.

- **Nombres de los planes:** Platinum Líder, Platinum Premium Líder y Platinum Especial Líder (con la modalidad: «Platinum Premium Líder Grupo Familiar»). El nombre sale siempre de la tarifa vigente: un cambio de nombre alcanza también a las cotizaciones y emisiones ya guardadas.
- **Formas de pago:** Anual (pago único), Semestral (2 cuotas) y Mensual (12 cuotas), en ese orden y con Anual marcada por defecto. El documento trae el costo anual y la cuota mensual; la cuota semestral es la mitad del costo anual (= 6 cuotas mensuales). Para agregar otra forma de pago basta sumarla a `pagos` en `parametros.ts` (con su número de cuotas) y calcular su cuota en `precio()`; las pantallas, el PDF, los correos, el tablero y el servidor la toman de ahí.

## Quién entra

| Cuenta | Rol en Líder | Qué ve |
|---|---|---|
| Superadmin del cotizador principal (`profiles.rol = 'superadmin'`) | Superadmin | Todo, incluido «Configuración» |
| Usuario creado en «Configuración» como **Coordinador** | Coordinador | Datos de todo el equipo y «Configuración» |
| Usuario creado como **Agente** | Agente | Solo sus propias cotizaciones y emisiones |

- El inicio de sesión acepta **usuario o correo**, igual que el cotizador principal (si lo escrito no lleva «@», se busca el correo de ese usuario con la función `lookup_email_by_username` de Supabase). Los Superadmin entran con las mismas credenciales del cotizador principal.
- Desde «Configuración» solo se pueden crear Coordinadores y Agentes. El servidor rechaza cualquier otro rol (Admin, Superadmin…).
- Los usuarios no se borran: se desactivan (también se desactiva su perfil).
- Una cuenta de Líder no puede entrar al cotizador principal, a Base de datos, a Tarjetas, a NexoAgent ni a la API de correo principal.

## Contraseñas

- **Cambiar la propia:** cada persona la cambia desde «Mi cuenta → Cambiar contraseña» (menú lateral) o con el botón 🔑 de arriba. Pide la contraseña actual y la nueva (mínimo 8 caracteres). Al verificar la actual, el navegador usa un cliente auxiliar que se cierra con `signOut({ scope: 'local' })`: el valor por defecto de Supabase («global») cerraría todas las sesiones de la persona y el cambio fallaría. (La misma corrección está en `changeMyPassword` de `public/cotizador/db.js`.)
- **Aviso:** quien entra con una contraseña asignada por otra persona (cuenta recién creada o contraseña restablecida) ve un aviso que recomienda cambiarla. Se apaga solo cuando la cambia (`lider.usuarios.clave_temporal`); «×» lo oculta durante la sesión del navegador.
- **Olvidó la contraseña:** un Coordinador o un Superadmin va a Configuración → 🔑 de esa fila, escribe o genera una nueva (acción `users.password`) y se la entrega a la persona. No se puede restablecer la propia ni la de un Superadmin (su cuenta es la del cotizador principal).
- **Cómo se restablece:** Supabase solo permite cambiar la contraseña de otra persona con la clave de servicio, que este proyecto no usa. Por eso `cambiarClaveDeAcceso` (`lib/lider/acciones.ts`) escribe el hash bcrypt en `auth.users` con la conexión `DATABASE_URL`, lo COMPRUEBA con un inicio de sesión real (si falla, devuelve la contraseña anterior y avisa) y cierra todas las sesiones de esa persona. Si el rol de la conexión no puede escribir en `auth.users`, el servidor lo avisa («Avise al administrador del sistema») y la contraseña se cambia a mano en el editor SQL de Supabase: `update auth.users set encrypted_password = crypt('nueva', gen_salt('bf')) where email = '…';`. La contraseña nueva nunca se guarda en la actividad.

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

Cada acción importante queda en `lider.actividad` (quién, cuándo, qué y desde qué IP): inicios de sesión, cotizaciones (crear, modificar, etapa, notas, por emitir, eliminar, correo, PDF), emisiones y cambios de usuarios (incluido «restableció la contraseña de…»). Solo los Superadmin la consultan (`actividad.resumen` y `actividad.listar` en `/api/lider`, pantalla `actividad-lider.html`).

## Estado del sistema

Si `/api/lider` falla con un error del servidor, a un Superadmin se le muestra además la causa técnica («Detalle técnico: …»), recortada y sin direcciones de conexión; a los demás usuarios no.

En `/cotizador/actividad-lider.html` (solo Superadmin) hay un panel plegable «Estado del sistema» que revisa, sin cambiar nada, si el entorno real permite todo lo que usa el Cotizador Líder (acción `sistema.diagnostico`): conexión a la base de datos, permiso para restablecer contraseñas de otras personas (escritura en `auth.users`), registro y confirmación de correo de Supabase, protección de perfiles, correo y usuarios. Cada comprobación va por separado: si una falla por falta de permisos, las demás se informan igual. No devuelve claves ni direcciones de conexión.

## Pruebas

Contra un servidor de desarrollo con PostgreSQL, un Supabase simulado y un SMTP simulado: API (permisos, precios, validaciones, usuarios, actividad, correo), navegador (cotizar, emitir, gestión, configuración, móvil, accesibilidad con axe-core) y pantalla de actividad.
