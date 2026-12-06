// lib/crm/db.js — conexión a PostgreSQL y tablas de la base de datos de clientes.
//
// Las tablas viven en un esquema propio («crm») y no en «public»:
//  - Supabase solo publica «public» en su API, así que estos datos (correos y teléfonos de clientes)
//    no son accesibles con la clave pública del cotizador. Además se activa RLS sin políticas y se
//    retiran los permisos de los roles «anon» y «authenticated», por si algún día se publicara el esquema.
//  - Prisma gestiona «public»; este esquema no interfiere con sus migraciones.
// Las tablas se crean solas la primera vez que se usan (y se actualizan con «IF NOT EXISTS»).
import pg from "pg";

const CONNECTION_STRING = process.env.DATABASE_URL || process.env.POSTGRES_URL || "";

const g = globalThis;
let pool = g.__pfCrmPool;
if (!pool) {
  pool = new pg.Pool({ connectionString: CONNECTION_STRING, max: 3 });
  g.__pfCrmPool = pool;
}

const DDL = `
  CREATE SCHEMA IF NOT EXISTS crm;

  CREATE TABLE IF NOT EXISTS crm.contacts (
    id           TEXT PRIMARY KEY,
    nombres      TEXT NOT NULL DEFAULT '',
    apellidos    TEXT NOT NULL DEFAULT '',
    email        TEXT NOT NULL DEFAULT '',
    telefono     TEXT NOT NULL DEFAULT '',
    ciudad       TEXT NOT NULL DEFAULT '',
    plan         TEXT NOT NULL DEFAULT '',
    notes        TEXT NOT NULL DEFAULT '',
    search       TEXT NOT NULL DEFAULT '',
    unsub        BOOLEAN NOT NULL DEFAULT FALSE,
    unsub_at     BIGINT,
    unsub_reason TEXT NOT NULL DEFAULT '',
    unsub_token  TEXT NOT NULL,
    dedupe_key   TEXT,
    phone_key    TEXT,
    sent_count   INTEGER NOT NULL DEFAULT 0,
    last_sent_at BIGINT,
    created_at   BIGINT NOT NULL,
    updated_at   BIGINT NOT NULL
  );
  CREATE UNIQUE INDEX IF NOT EXISTS contacts_dedupe ON crm.contacts (dedupe_key) WHERE dedupe_key IS NOT NULL;
  CREATE INDEX IF NOT EXISTS contacts_phone_key ON crm.contacts (phone_key);
  CREATE INDEX IF NOT EXISTS contacts_ciudad ON crm.contacts (ciudad);
  CREATE INDEX IF NOT EXISTS contacts_plan ON crm.contacts (plan);
  CREATE INDEX IF NOT EXISTS contacts_created ON crm.contacts (created_at DESC);

  -- Planes contratados (la lista se administra desde el panel)
  CREATE TABLE IF NOT EXISTS crm.plans (
    key        TEXT PRIMARY KEY,
    name       TEXT NOT NULL,
    created_at BIGINT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS crm.templates (
    id         TEXT PRIMARY KEY,
    name       TEXT NOT NULL,
    subject    TEXT NOT NULL DEFAULT '',
    html       TEXT NOT NULL DEFAULT '',
    created_at BIGINT NOT NULL,
    updated_at BIGINT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS crm.campaigns (
    id            TEXT PRIMARY KEY,
    name          TEXT NOT NULL,
    sender        TEXT NOT NULL,
    sender_name   TEXT NOT NULL DEFAULT '',
    reply_to      TEXT NOT NULL DEFAULT '',
    subject       TEXT NOT NULL DEFAULT '',
    html          TEXT NOT NULL DEFAULT '',
    status        TEXT NOT NULL DEFAULT 'draft',
    target        JSONB NOT NULL DEFAULT '{}'::jsonb,
    schedule      JSONB NOT NULL DEFAULT '{}'::jsonb,
    total         INTEGER NOT NULL DEFAULT 0,
    last_error    TEXT NOT NULL DEFAULT '',
    track         BOOLEAN NOT NULL DEFAULT TRUE,
    created_by    TEXT NOT NULL DEFAULT '',
    created_at    BIGINT NOT NULL,
    updated_at    BIGINT NOT NULL,
    launched_at   BIGINT,
    finished_at   BIGINT
  );

  CREATE TABLE IF NOT EXISTS crm.queue (
    id            BIGSERIAL PRIMARY KEY,
    campaign_id   TEXT NOT NULL,
    contact_id    TEXT NOT NULL,
    to_email      TEXT NOT NULL,
    send_at       BIGINT NOT NULL,
    status        TEXT NOT NULL DEFAULT 'pending',
    attempts      INTEGER NOT NULL DEFAULT 0,
    error         TEXT NOT NULL DEFAULT '',
    claimed_at    BIGINT,
    sent_at       BIGINT,
    provider_id   TEXT NOT NULL DEFAULT '',
    delivered_at  BIGINT,
    bounced_at    BIGINT,
    bounce_type   TEXT NOT NULL DEFAULT '',
    complained_at BIGINT,
    opened_at     BIGINT,
    open_count    INTEGER NOT NULL DEFAULT 0,
    clicked_at    BIGINT,
    click_count   INTEGER NOT NULL DEFAULT 0,
    unsub_at      BIGINT
  );
  CREATE INDEX IF NOT EXISTS queue_due ON crm.queue (status, send_at);
  CREATE INDEX IF NOT EXISTS queue_campaign ON crm.queue (campaign_id, status);
  CREATE INDEX IF NOT EXISTS queue_contact ON crm.queue (contact_id);
  CREATE INDEX IF NOT EXISTS queue_provider ON crm.queue (provider_id) WHERE provider_id <> '';

  -- Clics por enlace (un registro por mensaje y enlace)
  CREATE TABLE IF NOT EXISTS crm.clicks (
    queue_id    BIGINT NOT NULL,
    campaign_id TEXT NOT NULL,
    url         TEXT NOT NULL,
    n           INTEGER NOT NULL DEFAULT 1,
    first_at    BIGINT NOT NULL,
    last_at     BIGINT NOT NULL,
    PRIMARY KEY (queue_id, url)
  );
  CREATE INDEX IF NOT EXISTS clicks_campaign ON crm.clicks (campaign_id);

  -- Ajustes internos (clave de firma de los enlaces, último evento del webhook)
  CREATE TABLE IF NOT EXISTS crm.meta (
    key        TEXT PRIMARY KEY,
    value      TEXT NOT NULL DEFAULT '',
    updated_at BIGINT NOT NULL DEFAULT 0
  );

  ALTER TABLE crm.contacts  ENABLE ROW LEVEL SECURITY;
  ALTER TABLE crm.plans     ENABLE ROW LEVEL SECURITY;
  ALTER TABLE crm.templates ENABLE ROW LEVEL SECURITY;
  ALTER TABLE crm.campaigns ENABLE ROW LEVEL SECURITY;
  ALTER TABLE crm.queue     ENABLE ROW LEVEL SECURITY;
  ALTER TABLE crm.clicks    ENABLE ROW LEVEL SECURITY;
  ALTER TABLE crm.meta      ENABLE ROW LEVEL SECURITY;
  DO $perm$ BEGIN
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
      REVOKE ALL ON SCHEMA crm FROM anon;
      REVOKE ALL ON ALL TABLES IN SCHEMA crm FROM anon;
    END IF;
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
      REVOKE ALL ON SCHEMA crm FROM authenticated;
      REVOKE ALL ON ALL TABLES IN SCHEMA crm FROM authenticated;
    END IF;
  END $perm$;

  -- Planes iniciales (una sola vez: un plan eliminado no «resucita»)
  DO $seed$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM crm.meta WHERE key = 'seed_plans') THEN
      INSERT INTO crm.plans (key, name, created_at) VALUES
        ('platinum individual', 'Platinum Individual', 1), ('platinum grupo familiar', 'Platinum Grupo Familiar', 2),
        ('platinum colectivo individual', 'Platinum Colectivo Individual', 3), ('platinum colectivo grupo', 'Platinum Colectivo Grupo', 4),
        ('plan adulto mayor', 'Plan Adulto Mayor', 5), ('plan especial a futuro', 'Plan Especial a Futuro', 6)
        ON CONFLICT (key) DO NOTHING;
      INSERT INTO crm.meta (key, value, updated_at) VALUES ('seed_plans', 'done', (extract(epoch from now()) * 1000)::bigint) ON CONFLICT (key) DO NOTHING;
    END IF;
  END $seed$;
`;

let ready = g.__pfCrmReady || null;
function ensure() {
  if (ready) return ready;
  ready = pool.query(DDL).catch((e) => { ready = null; g.__pfCrmReady = null; throw e; });
  g.__pfCrmReady = ready;
  return ready;
}

// Ejecuta una consulta SQL asegurando antes que existen las tablas.
export async function sql(text, params) {
  await ensure();
  return pool.query(text, params);
}

export function hasDB() { return !!CONNECTION_STRING; }

const db = { sql, hasDB };
export default db;
