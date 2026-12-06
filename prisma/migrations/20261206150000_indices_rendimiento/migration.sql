-- Índices de rendimiento. Postgres no crea índices sobre las claves foráneas por sí solo:
-- sin estos, cada pantalla de conversaciones, CRM o agenda recorría la tabla entera.
-- Todo con IF NOT EXISTS: se puede aplicar más de una vez sin riesgo.

-- Último mensaje de cada conversación y conteos de mensajes por conversación.
CREATE INDEX IF NOT EXISTS "Mensaje_conversacionId_creadoEn_idx" ON "Mensaje" ("conversacionId", "creadoEn");

-- Listados y contadores de conversaciones por empresa (pendientes en modo humano, más recientes).
CREATE INDEX IF NOT EXISTS "Conversacion_empresaId_modoHumano_idx" ON "Conversacion" ("empresaId", "modoHumano");
CREATE INDEX IF NOT EXISTS "Conversacion_empresaId_actualizadoEn_idx" ON "Conversacion" ("empresaId", "actualizadoEn");
CREATE INDEX IF NOT EXISTS "Conversacion_contactoId_idx" ON "Conversacion" ("contactoId");

-- Agenda y ficha de contacto.
CREATE INDEX IF NOT EXISTS "Cita_empresaId_inicio_idx" ON "Cita" ("empresaId", "inicio");
CREATE INDEX IF NOT EXISTS "Cita_contactoId_idx" ON "Cita" ("contactoId");

-- Base de conocimiento.
CREATE INDEX IF NOT EXISTS "Documento_empresaId_idx" ON "Documento" ("empresaId");
CREATE INDEX IF NOT EXISTS "DocumentoChunk_empresaId_idx" ON "DocumentoChunk" ("empresaId");
CREATE INDEX IF NOT EXISTS "DocumentoChunk_documentoId_idx" ON "DocumentoChunk" ("documentoId");
