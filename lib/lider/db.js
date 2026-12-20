// lib/lider/db.js — conexión a PostgreSQL y tablas del Cotizador Líder.
//
// Igual que la base de datos de clientes (lib/crm/db.js), las tablas viven en un esquema propio
// («lider») y no en «public»:
//  - Supabase solo publica «public» en su API, así que estos datos (clientes, cotizaciones,
//    emisiones y actividad) no se pueden leer con la clave pública del navegador: todo pasa por
//    /api/lider, que verifica la sesión y el permiso de cada acción en el servidor.
//  - Se activa RLS sin políticas y se retiran los permisos de «anon» y «authenticated».
// Las tablas se crean solas la primera vez que se usan («IF NOT EXISTS»), con un candado para que
// dos instancias del servidor no lo hagan a la vez.
//
// Además agrega a «public.profiles» la columna «portal» (por defecto «principal»). Las cuentas del
// Cotizador Líder se marcan «lider» y así el cotizador principal, NexoAgent y la API de correo
// principal no las dejan entrar.
//
// Las cuentas de Líder comparten el inicio de sesión (Supabase Auth) con el cotizador principal, así
// que con su sesión podrían consultar la API pública de Supabase. Por eso, solo en Supabase, se agregan
// dos reglas a «public.profiles» (ver endurecerPerfiles): una cuenta de Líder únicamente ve su propio
// perfil, y nadie con sesión de usuario puede cambiarse la marca «portal».
import pg from "pg";

const CONNECTION_STRING = process.env.DATABASE_URL || process.env.POSTGRES_URL || "";

const g = globalThis;
let pool = g.__pfLiderPool;
if (!pool) {
  pool = new pg.Pool({ connectionString: CONNECTION_STRING, max: 3 });
  g.__pfLiderPool = pool;
}

const DDL = `
  CREATE SCHEMA IF NOT EXISTS lider;

  -- Usuarios del Cotizador Líder (la cuenta de acceso vive en Supabase Auth / public.profiles).
  CREATE TABLE IF NOT EXISTS lider.usuarios (
    id              UUID PRIMARY KEY,
    email           TEXT NOT NULL,
    nombre          TEXT NOT NULL DEFAULT '',
    rol             TEXT NOT NULL DEFAULT 'agente' CHECK (rol IN ('coordinador', 'agente')),
    activo          BOOLEAN NOT NULL DEFAULT TRUE,
    creado_por      UUID,
    creado_en       TIMESTAMPTZ NOT NULL DEFAULT now(),
    actualizado_en  TIMESTAMPTZ NOT NULL DEFAULT now(),
    ultimo_acceso   TIMESTAMPTZ,
    clave_temporal  BOOLEAN NOT NULL DEFAULT TRUE
  );
  -- «clave_temporal»: la contraseña la asignó otra persona (al crear la cuenta o al restablecerla) y todavía
  -- no la cambió quien la usa. Solo sirve para mostrarle un aviso recomendando cambiarla.
  ALTER TABLE lider.usuarios ADD COLUMN IF NOT EXISTS clave_temporal BOOLEAN NOT NULL DEFAULT TRUE;
  CREATE UNIQUE INDEX IF NOT EXISTS lider_usuarios_email ON lider.usuarios (lower(email));

  -- Cotizaciones (cada una es también un registro del tablero «Cotizaciones»).
  CREATE TABLE IF NOT EXISTS lider.cotizaciones (
    id              TEXT PRIMARY KEY,
    owner_id        UUID NOT NULL,
    owner_nombre    TEXT NOT NULL DEFAULT '',
    owner_email     TEXT NOT NULL DEFAULT '',
    agente          TEXT NOT NULL DEFAULT '',
    fecha           TIMESTAMPTZ NOT NULL DEFAULT now(),
    plan_key        TEXT NOT NULL,
    modalidad       TEXT NOT NULL,
    plan            TEXT NOT NULL,
    cobertura       NUMERIC NOT NULL,
    pago            TEXT NOT NULL,
    forma_pago      TEXT NOT NULL,
    prima           NUMERIC NOT NULL,
    titular         JSONB NOT NULL DEFAULT '{}'::jsonb,
    afiliados       JSONB NOT NULL DEFAULT '[]'::jsonb,
    etapa           TEXT NOT NULL DEFAULT 'lead',
    notas           TEXT NOT NULL DEFAULT '',
    para_emitir     BOOLEAN NOT NULL DEFAULT FALSE,
    email_enviado   BOOLEAN NOT NULL DEFAULT FALSE,
    fecha_email     TIMESTAMPTZ,
    creado_en       TIMESTAMPTZ NOT NULL DEFAULT now(),
    actualizado_en  TIMESTAMPTZ NOT NULL DEFAULT now()
  );
  CREATE INDEX IF NOT EXISTS lider_cot_owner ON lider.cotizaciones (owner_id, fecha DESC);
  CREATE INDEX IF NOT EXISTS lider_cot_fecha ON lider.cotizaciones (fecha DESC);
  CREATE INDEX IF NOT EXISTS lider_cot_por_emitir ON lider.cotizaciones (fecha DESC) WHERE para_emitir;

  -- Emisiones (solicitudes de plan contratado). «detalle» guarda la planilla completa.
  CREATE TABLE IF NOT EXISTS lider.emisiones (
    id              TEXT PRIMARY KEY,
    owner_id        UUID NOT NULL,
    owner_nombre    TEXT NOT NULL DEFAULT '',
    owner_email     TEXT NOT NULL DEFAULT '',
    cotizacion_id   TEXT,
    fecha           TEXT NOT NULL DEFAULT '',
    plan_key        TEXT NOT NULL,
    modalidad       TEXT NOT NULL,
    plan            TEXT NOT NULL,
    cobertura       NUMERIC NOT NULL,
    pago            TEXT NOT NULL,
    forma_pago      TEXT NOT NULL,
    prima           NUMERIC NOT NULL,
    cuota           NUMERIC NOT NULL,
    titular         JSONB NOT NULL DEFAULT '{}'::jsonb,
    detalle         JSONB NOT NULL DEFAULT '{}'::jsonb,
    notas           TEXT NOT NULL DEFAULT '',
    agente          TEXT NOT NULL DEFAULT '',
    estado          TEXT NOT NULL DEFAULT 'registrada',
    email_enviado   BOOLEAN NOT NULL DEFAULT FALSE,
    fecha_email     TIMESTAMPTZ,
    creado_en       TIMESTAMPTZ NOT NULL DEFAULT now(),
    actualizado_en  TIMESTAMPTZ NOT NULL DEFAULT now()
  );
  CREATE INDEX IF NOT EXISTS lider_em_owner ON lider.emisiones (owner_id, creado_en DESC);
  CREATE INDEX IF NOT EXISTS lider_em_creado ON lider.emisiones (creado_en DESC);

  -- Actividad: lo que hace cada persona en el cotizador (la ven los superadmin).
  CREATE TABLE IF NOT EXISTS lider.actividad (
    id          BIGSERIAL PRIMARY KEY,
    ts          TIMESTAMPTZ NOT NULL DEFAULT now(),
    user_id     UUID,
    user_nombre TEXT NOT NULL DEFAULT '',
    user_email  TEXT NOT NULL DEFAULT '',
    user_rol    TEXT NOT NULL DEFAULT '',
    accion      TEXT NOT NULL,
    entidad     TEXT NOT NULL DEFAULT '',
    entidad_id  TEXT NOT NULL DEFAULT '',
    detalle     JSONB NOT NULL DEFAULT '{}'::jsonb,
    ip          TEXT NOT NULL DEFAULT '',
    navegador   TEXT NOT NULL DEFAULT ''
  );
  CREATE INDEX IF NOT EXISTS lider_act_ts ON lider.actividad (ts DESC);
  CREATE INDEX IF NOT EXISTS lider_act_user ON lider.actividad (user_id, ts DESC);
  CREATE INDEX IF NOT EXISTS lider_act_accion ON lider.actividad (accion, ts DESC);

  ALTER TABLE lider.usuarios      ENABLE ROW LEVEL SECURITY;
  ALTER TABLE lider.cotizaciones  ENABLE ROW LEVEL SECURITY;
  ALTER TABLE lider.emisiones     ENABLE ROW LEVEL SECURITY;
  ALTER TABLE lider.actividad     ENABLE ROW LEVEL SECURITY;
  DO $perm$ BEGIN
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
      REVOKE ALL ON SCHEMA lider FROM anon;
      REVOKE ALL ON ALL TABLES IN SCHEMA lider FROM anon;
    END IF;
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
      REVOKE ALL ON SCHEMA lider FROM authenticated;
      REVOKE ALL ON ALL TABLES IN SCHEMA lider FROM authenticated;
    END IF;
  END $perm$;

  -- Marca de portal en los perfiles (principal = cotizador de siempre, lider = Cotizador Líder).
  DO $portal$ BEGIN
    IF to_regclass('public.profiles') IS NOT NULL THEN
      ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS portal TEXT NOT NULL DEFAULT 'principal';
    END IF;
  END $portal$;
`;

const LOCK_ID = 738221907;

// Reglas de seguridad sobre los perfiles (solo en Supabase). Las funciones se reemplazan siempre (no
// bloquean la tabla); la política y el disparador se crean solo si faltan.
//   - pf_es_lider(): ¿la persona que consulta es una cuenta de Líder? (SECURITY DEFINER: lee los perfiles
//     sin pasar por RLS, así la política no se llama a sí misma).
//   - Política RESTRICTIVE: una cuenta de Líder solo ve su propia fila. No cambia lo que ve nadie más.
//   - Disparador: «authenticated» y «anon» no pueden cambiar la columna «portal»; solo el servidor.
// Para deshacerlo:  DROP POLICY pf_lider_solo_su_perfil ON public.profiles;
//                   DROP TRIGGER pf_proteger_portal ON public.profiles;
const SQL_FUNCIONES_PERFILES = `
  CREATE OR REPLACE FUNCTION public.pf_es_lider() RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp
    AS $f$ SELECT COALESCE((SELECT p.portal = 'lider' FROM public.profiles p WHERE p.id = auth.uid()), false) $f$;
  REVOKE ALL ON FUNCTION public.pf_es_lider() FROM PUBLIC;
  GRANT EXECUTE ON FUNCTION public.pf_es_lider() TO authenticated;

  CREATE OR REPLACE FUNCTION public.pf_proteger_portal() RETURNS trigger
    LANGUAGE plpgsql SET search_path = public, pg_temp
    AS $f$ BEGIN
      IF NEW.portal IS DISTINCT FROM OLD.portal AND current_user IN ('authenticated', 'anon') THEN
        RAISE EXCEPTION 'La marca de portal solo la cambia el servidor.' USING ERRCODE = '42501';
      END IF;
      RETURN NEW;
    END $f$;
`;
const SQL_POLITICA_PERFILES = `
  CREATE POLICY pf_lider_solo_su_perfil ON public.profiles AS RESTRICTIVE FOR SELECT TO authenticated
    USING (id = (SELECT auth.uid()) OR NOT (SELECT public.pf_es_lider()))
`;
const SQL_DISPARADOR_PERFILES = `
  CREATE TRIGGER pf_proteger_portal BEFORE UPDATE OF portal ON public.profiles
    FOR EACH ROW EXECUTE FUNCTION public.pf_proteger_portal()
`;

/** Cuántos perfiles ve una sesión de usuario (rol «authenticated» de Supabase) con ese identificador. */
async function perfilesVisiblesPara(client, uid) {
  await client.query("SET LOCAL ROLE authenticated");
  try {
    await client.query("SELECT set_config('request.jwt.claims', $1, true), set_config('request.jwt.claim.sub', $2, true)", [
      JSON.stringify({ sub: uid, role: "authenticated" }),
      uid,
    ]);
    const r = await client.query("SELECT count(*)::int AS n FROM public.profiles");
    return r.rows[0].n;
  } finally {
    // Si la consulta falló, la transacción ya está abortada: se ignora este error para no ocultar el original.
    await client.query("RESET ROLE").catch(() => {});
  }
}

/**
 * Aplica las reglas de seguridad de los perfiles. Nunca lanza error ni interrumpe el arranque:
 * todo ocurre en una transacción con una autoprueba (un usuario normal debe ver exactamente los mismos
 * perfiles antes y después). Si algo falla o cambia lo que ve un usuario normal, se deshace y se avisa en el log.
 */
async function endurecerPerfiles(client) {
  try {
    const entorno = await client.query(`
      SELECT to_regclass('public.profiles') IS NOT NULL
         AND to_regproc('auth.uid') IS NOT NULL
         AND EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') AS supabase`);
    if (!entorno.rows[0].supabase) return;   // no es un proyecto de Supabase: nada que proteger

    await client.query("BEGIN");
    try {
      await client.query(SQL_FUNCIONES_PERFILES);
      const hay = await client.query(`
        SELECT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'profiles' AND policyname = 'pf_lider_solo_su_perfil') AS politica,
               EXISTS (SELECT 1 FROM pg_trigger WHERE tgrelid = 'public.profiles'::regclass AND tgname = 'pf_proteger_portal') AS disparador`);
      if (hay.rows[0].politica && hay.rows[0].disparador) { await client.query("COMMIT"); return; }

      // Autoprueba: una cuenta normal (no Líder) debe ver los mismos perfiles antes y después.
      const ref = (await client.query(
        "SELECT id FROM public.profiles WHERE COALESCE(portal, 'principal') <> 'lider' ORDER BY (rol = 'superadmin') DESC, id LIMIT 1",
      )).rows[0];
      const antes = ref ? await perfilesVisiblesPara(client, ref.id) : null;
      if (!hay.rows[0].politica) await client.query(SQL_POLITICA_PERFILES);
      if (!hay.rows[0].disparador) await client.query(SQL_DISPARADOR_PERFILES);
      if (ref) {
        const despues = await perfilesVisiblesPara(client, ref.id);
        if (despues !== antes) throw new Error(`la regla cambiaba lo que ve una cuenta normal (${antes} → ${despues})`);
      }
      // Si ya hay una cuenta de Líder, debe ver solo su propio perfil (si no, la tabla no tiene RLS activo).
      const lider = (await client.query("SELECT id FROM public.profiles WHERE portal = 'lider' LIMIT 1")).rows[0];
      if (lider) {
        const ve = await perfilesVisiblesPara(client, lider.id);
        if (ve > 1) console.warn("[lider] La tabla de perfiles no tiene RLS activo: una cuenta de Líder todavía ve " + ve + " perfiles.");
      }
      await client.query("COMMIT");
    } catch (e) {
      await client.query("ROLLBACK").catch(() => {});
      console.warn("[lider] No se aplicó la protección de la tabla de perfiles (se sigue sin ella):", e && e.message ? e.message : e);
    }
  } catch (e) {
    console.warn("[lider] No se pudo comprobar la protección de perfiles:", e && e.message ? e.message : e);
  }
}

async function crearTablas() {
  const client = await pool.connect();
  try {
    // Candado de sesión: si otra instancia está creando las tablas, esta espera y luego no hace nada.
    await client.query("SELECT pg_advisory_lock($1)", [LOCK_ID]);
    try {
      await client.query(DDL);
      await endurecerPerfiles(client);
    } finally {
      await client.query("SELECT pg_advisory_unlock($1)", [LOCK_ID]).catch(() => {});
    }
  } finally {
    client.release();
  }
}

let ready = g.__pfLiderReady || null;
function ensure() {
  if (ready) return ready;
  ready = crearTablas().catch((e) => { ready = null; g.__pfLiderReady = null; throw e; });
  g.__pfLiderReady = ready;
  return ready;
}

// Ejecuta una consulta SQL asegurando antes que existen las tablas.
export async function sql(text, params) {
  await ensure();
  return pool.query(text, params);
}

// Ejecuta varias consultas en una transacción (recibe una función que usa `q(text, params)`).
export async function transaccion(fn) {
  await ensure();
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const r = await fn((text, params) => client.query(text, params));
    await client.query("COMMIT");
    return r;
  } catch (e) {
    await client.query("ROLLBACK").catch(() => {});
    throw e;
  } finally {
    client.release();
  }
}

export function hasDB() { return !!CONNECTION_STRING; }

const db = { sql, transaccion, hasDB };
export default db;
