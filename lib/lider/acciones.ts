import { createClient } from "@supabase/supabase-js";
import bcrypt from "bcryptjs";
import db from "@/lib/lider/db";
import {
  PARAMETROS,
  edadMaxima,
  esModalidad,
  esPago,
  esPlanKey,
  modalidadCfg,
  nombrePlan,
  precioDe,
  type Modalidad,
  type Pago,
  type PlanKey,
} from "@/lib/lider/parametros";
import { contextoPeticion, esElevado, type UsuarioLider } from "@/lib/lider/acceso";
import { estadoCorreo } from "@/lib/lider/correo";

/**
 * Acciones de la API del Cotizador Líder (POST /api/lider { action, ...datos }).
 * Cada acción valida los datos, comprueba el permiso del usuario y registra su actividad.
 * Ninguna confía en el navegador: los precios salen de la tarifa (lib/lider/parametros.ts).
 */

export class HttpError extends Error {
  status: number;
  extra?: Record<string, unknown>;
  constructor(status: number, message: string, extra?: Record<string, unknown>) {
    super(message);
    this.status = status;
    this.extra = extra;
  }
}

type Body = Record<string, unknown>;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Fila = Record<string, any>;
type Consulta = (texto: string, params?: unknown[]) => Promise<{ rowCount: number | null }>;

interface Ctx {
  u: UsuarioLider;
  body: Body;
  req: Request;
}

/* ───────────────────────── Validación ───────────────────────── */

const ETAPAS = ["lead", "contactado", "interesado", "descartado", "alcanzado"] as const;
const ID_COTIZACION = /^LD-[A-Z0-9]{4,12}$/;
const ID_EMISION = /^[A-Za-z0-9][A-Za-z0-9._\-/ ]{2,39}$/;
const EMAIL = /^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/;
const MAX_USUARIOS = 300;
const MAX_DETALLE_BYTES = 120_000;

function txt(v: unknown, max: number): string {
  return typeof v === "string" ? v.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, "").trim().slice(0, max) : "";
}

function obligatorio(v: unknown, max: number, etiqueta: string): string {
  const s = txt(v, max);
  if (!s) throw new HttpError(400, `Falta el campo «${etiqueta}».`);
  return s;
}

function numero(v: unknown): number {
  const n = typeof v === "number" ? v : Number(String(v ?? "").replace(",", "."));
  return Number.isFinite(n) ? n : NaN;
}

function idCotizacionNuevo(): string {
  return "LD-" + Date.now().toString(36).toUpperCase().slice(-8);
}

/* ───────────────────────── Convertidores a JSON del navegador ───────────────────────── */

/** Nombre del plan según la tarifa vigente: un cambio de nombre alcanza también a lo que ya estaba guardado. */
function nombreVigente(r: Fila): string {
  return esPlanKey(r.plan_key) && esModalidad(r.modalidad) ? nombrePlan(r.plan_key, r.modalidad) : (r.plan as string);
}

function dto(r: Fila) {
  return {
    id: r.id as string,
    fecha: r.fecha,
    agente: r.agente as string,
    planKey: r.plan_key as string,
    modalidad: r.modalidad as string,
    plan: nombreVigente(r),
    cobertura: Number(r.cobertura),
    pago: r.pago as string,
    formaPago: r.forma_pago as string,
    prima: Number(r.prima),
    titular: r.titular || {},
    afiliados: r.afiliados || [],
    etapa: r.etapa as string,
    notas: r.notas as string,
    paraEmitir: !!r.para_emitir,
    emailEnviado: !!r.email_enviado,
    fechaEmail: r.fecha_email,
    ownerId: r.owner_id as string,
    ownerNombre: r.owner_nombre as string,
    ownerEmail: r.owner_email as string,
  };
}

function dtoEmision(r: Fila, conDetalle: boolean) {
  const base = {
    id: r.id as string,
    cotizacionId: (r.cotizacion_id as string) || null,
    fecha: r.fecha as string,
    creado: r.creado_en,
    planKey: r.plan_key as string,
    modalidad: r.modalidad as string,
    plan: nombreVigente(r),
    cobertura: Number(r.cobertura),
    pago: r.pago as string,
    formaPago: r.forma_pago as string,
    prima: Number(r.prima),
    cuota: Number(r.cuota),
    titular: r.titular || {},
    notas: r.notas as string,
    agente: r.agente as string,
    estado: r.estado as string,
    emailEnviado: !!r.email_enviado,
    fechaEmail: r.fecha_email,
    ownerId: r.owner_id as string,
    ownerNombre: r.owner_nombre as string,
  };
  return conDetalle ? { ...base, detalle: r.detalle || {} } : base;
}

function dtoUsuario(r: Fila) {
  return {
    id: r.id as string,
    email: r.email as string,
    nombre: r.nombre as string,
    rol: r.rol as string,
    activo: !!r.activo,
    creadoEn: r.creado_en,
    ultimoAcceso: r.ultimo_acceso,
  };
}

/* ───────────────────────── Actividad ───────────────────────── */

/** Guarda lo que hizo el usuario (lo ven los superadmin). Nunca interrumpe la acción principal. */
export async function registrar(
  u: UsuarioLider,
  req: Request,
  accion: string,
  entidad = "",
  entidadId = "",
  detalle: Record<string, unknown> = {},
): Promise<void> {
  try {
    const { ip, navegador } = contextoPeticion(req);
    await db.sql(
      `INSERT INTO lider.actividad (user_id, user_nombre, user_email, user_rol, accion, entidad, entidad_id, detalle, ip, navegador)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8::jsonb,$9,$10)`,
      [u.id, u.nombre, u.email, u.rol, accion, entidad, entidadId, JSON.stringify(detalle), ip, navegador],
    );
  } catch (e) {
    console.error("[lider] no se pudo registrar la actividad", accion, e);
  }
}

/** Reduce un objeto de detalle a valores simples y cortos (viene del navegador). */
function detalleSeguro(v: unknown): Record<string, string | number | boolean> {
  const salida: Record<string, string | number | boolean> = {};
  if (!v || typeof v !== "object") return salida;
  let n = 0;
  for (const [k, val] of Object.entries(v as Record<string, unknown>)) {
    if (n++ >= 12) break;
    if (typeof val === "string") salida[k.slice(0, 40)] = val.slice(0, 200);
    else if (typeof val === "number" && Number.isFinite(val)) salida[k.slice(0, 40)] = val;
    else if (typeof val === "boolean") salida[k.slice(0, 40)] = val;
  }
  return salida;
}

const EVENTOS_CLIENTE = new Set([
  "cotizacion.pdf",
  "emision.pdf",
  "sesion.cerrar",
  "clave.cambiar",
  "cotizacion.vista",
]);

/* ───────────────────────── Cotizaciones ───────────────────────── */

function validarAfiliados(v: unknown, plan: PlanKey, mod: Modalidad) {
  const cfg = modalidadCfg(plan, mod);
  if (!Array.isArray(v) || v.length < 1) throw new HttpError(400, "Agregue al menos una persona a la cotización.");
  if (v.length > cfg.maxPersonas) {
    throw new HttpError(400, `La modalidad ${cfg.nombre} admite hasta ${cfg.maxPersonas} persona(s).`);
  }
  const salida = v.map((raw) => {
    const p = (raw || {}) as Body;
    const rel = txt(p.rel, 20);
    const max = edadMaxima(rel);
    if (max == null) throw new HttpError(400, `Parentesco no válido: «${rel}».`);
    const edadN = p.age === null || p.age === undefined || p.age === "" ? null : Math.trunc(numero(p.age));
    if (edadN !== null && (!Number.isFinite(edadN) || edadN < 0 || edadN > 120)) throw new HttpError(400, "Edad no válida.");
    if (edadN !== null && edadN > max) {
      throw new HttpError(400, `La edad de ${rel} (${edadN} años) supera el máximo de ${max} años.`);
    }
    return { rel, name: txt(p.name, 100), sex: p.sex === "F" ? "F" : "M", age: edadN };
  });
  if (mod === "individual" && (salida.length !== 1 || salida[0].rel !== "Titular")) {
    throw new HttpError(400, "La modalidad Individual solo incluye al Titular.");
  }
  if (salida.filter((p) => p.rel === "Titular").length > 1) throw new HttpError(400, "Solo puede haber un Titular.");
  const filiatorios = salida.filter((p) => PARAMETROS.filiatorios.includes(p.rel)).length;
  if (filiatorios > PARAMETROS.maxFiliatorios) {
    throw new HttpError(400, `Máximo ${PARAMETROS.maxFiliatorios} personas entre Padre, Madre, Suegro y Suegra.`);
  }
  return salida;
}

/** Selección de plan validada: devuelve la combinación y su precio según la tarifa. */
function seleccionPlan(b: Body) {
  if (!esPlanKey(b.planKey)) throw new HttpError(400, "Plan no válido.");
  if (!esModalidad(b.modalidad)) throw new HttpError(400, "Modalidad no válida.");
  if (!esPago(b.pago)) throw new HttpError(400, "Forma de pago no válida.");
  const planKey: PlanKey = b.planKey;
  const modalidad: Modalidad = b.modalidad;
  const pago: Pago = b.pago;
  const cobertura = numero(b.cobertura);
  const precio = precioDe(planKey, modalidad, cobertura);
  if (!precio) throw new HttpError(400, "El monto de cobertura no está disponible para ese plan.");
  return {
    planKey,
    modalidad,
    pago,
    cobertura,
    precio,
    plan: nombrePlan(planKey, modalidad),
    formaPago: PARAMETROS.pagos[pago].label,
  };
}

async function cotizacionPropia(c: Ctx, id: string): Promise<Fila> {
  const r = await db.sql("SELECT * FROM lider.cotizaciones WHERE id = $1", [id]);
  const fila = r.rows[0] as Fila | undefined;
  if (!fila) throw new HttpError(404, "No se encontró la cotización.");
  if (fila.owner_id !== c.u.id && !esElevado(c.u)) throw new HttpError(403, "Esa cotización pertenece a otro usuario.");
  return fila;
}

async function cotSave(c: Ctx) {
  const b = c.body;
  const sel = seleccionPlan(b);
  const t = (b.titular || {}) as Body;
  const titular = {
    nombres: obligatorio(t.nombres, 80, "Nombres"),
    apellidos: obligatorio(t.apellidos, 80, "Apellidos"),
    cedula: obligatorio(t.cedula, 30, "Cédula"),
    telefono: obligatorio(t.telefono, 30, "Teléfono"),
    email: txt(t.email, 120).toLowerCase(),
  };
  if (!EMAIL.test(titular.email)) throw new HttpError(400, "El correo del titular no es válido.");
  const afiliados = validarAfiliados(b.afiliados, sel.planKey, sel.modalidad);
  const agente = txt(b.agente, 100) || c.u.nombre;
  const prima = sel.precio[sel.pago];
  const idSolicitado = typeof b.id === "string" ? b.id.trim().toUpperCase() : "";
  const id = ID_COTIZACION.test(idSolicitado) ? idSolicitado : idCotizacionNuevo();

  const ins = await db.sql(
    `INSERT INTO lider.cotizaciones
       (id, owner_id, owner_nombre, owner_email, agente, plan_key, modalidad, plan, cobertura, pago, forma_pago, prima, titular, afiliados)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13::jsonb,$14::jsonb)
     ON CONFLICT (id) DO NOTHING
     RETURNING *`,
    [id, c.u.id, c.u.nombre, c.u.email, agente, sel.planKey, sel.modalidad, sel.plan, sel.cobertura, sel.pago, sel.formaPago, prima,
      JSON.stringify(titular), JSON.stringify(afiliados)],
  );
  let fila = ins.rows[0] as Fila | undefined;
  let nueva = true;
  if (!fila) {
    // Ya existía (el usuario volvió atrás, cambió algo y vio de nuevo el resultado): se actualiza.
    nueva = false;
    await cotizacionPropia(c, id);
    const up = await db.sql(
      `UPDATE lider.cotizaciones SET agente=$2, plan_key=$3, modalidad=$4, plan=$5, cobertura=$6, pago=$7, forma_pago=$8,
              prima=$9, titular=$10::jsonb, afiliados=$11::jsonb, actualizado_en=now()
       WHERE id=$1 RETURNING *`,
      [id, agente, sel.planKey, sel.modalidad, sel.plan, sel.cobertura, sel.pago, sel.formaPago, prima,
        JSON.stringify(titular), JSON.stringify(afiliados)],
    );
    fila = up.rows[0] as Fila;
  }
  await registrar(c.u, c.req, nueva ? "cotizacion.crear" : "cotizacion.actualizar", "cotizacion", id, {
    cliente: `${titular.nombres} ${titular.apellidos}`,
    plan: sel.plan,
    cobertura: sel.cobertura,
    pago: sel.formaPago,
    prima,
  });
  return { cotizacion: dto(fila) };
}

async function cotUpdate(c: Ctx) {
  const id = txt(c.body.id, 20);
  const antes = await cotizacionPropia(c, id);
  const sets: string[] = [];
  const params: unknown[] = [id];
  const eventos: [string, Record<string, unknown>][] = [];

  if (c.body.etapa !== undefined) {
    const etapa = txt(c.body.etapa, 20);
    if (!(ETAPAS as readonly string[]).includes(etapa)) throw new HttpError(400, "Etapa no válida.");
    if (etapa !== antes.etapa) {
      params.push(etapa);
      sets.push(`etapa=$${params.length}`);
      eventos.push(["cotizacion.etapa", { de: antes.etapa, a: etapa }]);
    }
  }
  if (c.body.notas !== undefined) {
    const notas = txt(c.body.notas, 2000);
    if (notas !== antes.notas) {
      params.push(notas);
      sets.push(`notas=$${params.length}`);
      eventos.push(["cotizacion.notas", {}]);
    }
  }
  if (c.body.paraEmitir !== undefined) {
    const v = !!c.body.paraEmitir;
    if (v !== !!antes.para_emitir) {
      params.push(v);
      sets.push(`para_emitir=$${params.length}`);
      eventos.push([v ? "cotizacion.por_emitir" : "cotizacion.quitar_por_emitir", {}]);
    }
  }
  let fila = antes;
  if (sets.length) {
    const r = await db.sql(`UPDATE lider.cotizaciones SET ${sets.join(", ")}, actualizado_en=now() WHERE id=$1 RETURNING *`, params);
    fila = r.rows[0] as Fila;
  }
  const t = (antes.titular || {}) as Body;
  for (const [accion, extra] of eventos) {
    await registrar(c.u, c.req, accion, "cotizacion", id, {
      cliente: `${t.nombres || ""} ${t.apellidos || ""}`.trim(),
      plan: antes.plan,
      ...extra,
    });
  }
  return { cotizacion: dto(fila) };
}

async function cotDelete(c: Ctx) {
  const id = txt(c.body.id, 20);
  const antes = await cotizacionPropia(c, id);
  await db.sql("DELETE FROM lider.cotizaciones WHERE id=$1", [id]);
  const t = (antes.titular || {}) as Body;
  await registrar(c.u, c.req, "cotizacion.eliminar", "cotizacion", id, {
    cliente: `${t.nombres || ""} ${t.apellidos || ""}`.trim(),
    plan: antes.plan,
    prima: Number(antes.prima),
  });
  return { ok: true };
}

/* ───────────────────────── Emisiones ───────────────────────── */

async function emisionPropia(c: Ctx, id: string): Promise<Fila> {
  const r = await db.sql("SELECT * FROM lider.emisiones WHERE id = $1", [id]);
  const fila = r.rows[0] as Fila | undefined;
  if (!fila) throw new HttpError(404, "No se encontró la emisión.");
  if (fila.owner_id !== c.u.id && !esElevado(c.u)) throw new HttpError(403, "Esa emisión pertenece a otro usuario.");
  return fila;
}

async function emSave(c: Ctx) {
  const b = c.body;
  const id = obligatorio(b.id, 40, "N° de solicitud");
  if (!ID_EMISION.test(id)) throw new HttpError(400, "El N° de solicitud solo admite letras, números y . _ - /");
  const sel = seleccionPlan(b);
  const t = (b.titular || {}) as Body;
  const titular = {
    nombres: obligatorio(t.nombres, 120, "Apellidos y nombres del tomador"),
    cedula: obligatorio(t.cedula, 30, "Cédula del tomador"),
    tel: obligatorio(t.tel, 30, "Teléfono del tomador"),
    email: txt(t.email, 120).toLowerCase(),
  };
  if (!EMAIL.test(titular.email)) throw new HttpError(400, "El correo del tomador no es válido.");
  const detalle = b.detalle && typeof b.detalle === "object" ? b.detalle : {};
  const detalleJson = JSON.stringify(detalle);
  if (detalleJson.length > MAX_DETALLE_BYTES) throw new HttpError(413, "La planilla es demasiado grande.");
  const fecha = txt(b.fecha, 20);
  const notas = txt(b.notas, 2000);
  const agente = txt(b.agente, 100) || c.u.nombre;
  const cotizacionId = typeof b.cotizacionId === "string" && ID_COTIZACION.test(b.cotizacionId) ? b.cotizacionId : null;
  const estado = b.estado === "enviada" ? "enviada" : "registrada";
  const prima = sel.precio.anual;
  const cuota = sel.precio[sel.pago];

  const r = await db.sql(
    `INSERT INTO lider.emisiones
       (id, owner_id, owner_nombre, owner_email, cotizacion_id, fecha, plan_key, modalidad, plan, cobertura, pago, forma_pago,
        prima, cuota, titular, detalle, notas, agente, estado)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15::jsonb,$16::jsonb,$17,$18,$19)
     ON CONFLICT (id) DO UPDATE SET
       cotizacion_id = EXCLUDED.cotizacion_id, fecha = EXCLUDED.fecha, plan_key = EXCLUDED.plan_key, modalidad = EXCLUDED.modalidad,
       plan = EXCLUDED.plan, cobertura = EXCLUDED.cobertura, pago = EXCLUDED.pago, forma_pago = EXCLUDED.forma_pago,
       prima = EXCLUDED.prima, cuota = EXCLUDED.cuota, titular = EXCLUDED.titular, detalle = EXCLUDED.detalle,
       notas = EXCLUDED.notas, agente = EXCLUDED.agente, actualizado_en = now()
     WHERE lider.emisiones.owner_id = $2 OR $20::boolean
     RETURNING *, (xmax = 0) AS nueva`,
    [id, c.u.id, c.u.nombre, c.u.email, cotizacionId, fecha, sel.planKey, sel.modalidad, sel.plan, sel.cobertura, sel.pago, sel.formaPago,
      prima, cuota, JSON.stringify(titular), detalleJson, notas, agente, estado, esElevado(c.u)],
  );
  const fila = r.rows[0] as Fila | undefined;
  if (!fila) throw new HttpError(409, "Ya existe una emisión con ese N° de solicitud (pertenece a otro usuario).");

  // La cotización de origen queda como «alcanzada» y sale de «Por emitir».
  if (cotizacionId) {
    await db.sql(
      `UPDATE lider.cotizaciones SET para_emitir=FALSE, etapa='alcanzado', actualizado_en=now()
       WHERE id=$1 AND (owner_id=$2 OR $3::boolean)`,
      [cotizacionId, c.u.id, esElevado(c.u)],
    );
  }
  await registrar(c.u, c.req, fila.nueva ? "emision.guardar" : "emision.actualizar", "emision", id, {
    cliente: titular.nombres,
    plan: sel.plan,
    cobertura: sel.cobertura,
    pago: sel.formaPago,
    costoAnual: prima,
    cotizacion: cotizacionId || "",
  });
  return { emision: dtoEmision(fila, false) };
}

async function emGet(c: Ctx) {
  const fila = await emisionPropia(c, txt(c.body.id, 40));
  return { emision: dtoEmision(fila, true) };
}

async function emDelete(c: Ctx) {
  const id = txt(c.body.id, 40);
  const antes = await emisionPropia(c, id);
  await db.sql("DELETE FROM lider.emisiones WHERE id=$1", [id]);
  const t = (antes.titular || {}) as Body;
  await registrar(c.u, c.req, "emision.eliminar", "emision", id, { cliente: String(t.nombres || ""), plan: antes.plan });
  return { ok: true };
}

/* ───────────────────────── Usuarios (Configuración) ───────────────────────── */

function soloElevados(c: Ctx) {
  if (!esElevado(c.u)) throw new HttpError(403, "No tiene permiso para administrar usuarios.");
}

async function usersList(c: Ctx) {
  soloElevados(c);
  const r = await db.sql("SELECT * FROM lider.usuarios ORDER BY (rol = 'coordinador') DESC, lower(nombre)");
  return { usuarios: r.rows.map(dtoUsuario) };
}

function mensajeRegistro(msg: string): { status: number; texto: string } {
  if (/already.*registered|already.*exists|exists/i.test(msg)) {
    return { status: 409, texto: "Ya existe una cuenta con ese correo (puede pertenecer al cotizador principal). Use otro correo." };
  }
  if (/password/i.test(msg) && /(short|least|weak|characters)/i.test(msg)) {
    return { status: 400, texto: "La contraseña es muy corta o débil. Use al menos 8 caracteres." };
  }
  if (/rate limit|too many|over_.*limit/i.test(msg)) {
    return { status: 429, texto: "Supabase limitó los registros por ahora. Espere unos minutos e intente de nuevo." };
  }
  if (/invalid.*email|email.*invalid/i.test(msg)) {
    return { status: 400, texto: "El correo no es válido." };
  }
  return { status: 502, texto: `No se pudo crear la cuenta: ${msg.slice(0, 200)}` };
}

async function usersCreate(c: Ctx) {
  soloElevados(c);
  const b = c.body;
  const email = txt(b.email, 120).toLowerCase();
  const nombre = obligatorio(b.nombre, 100, "Nombre");
  const password = typeof b.password === "string" ? b.password : "";
  const rol = txt(b.rol, 20);

  // Regla del negocio: desde este cotizador no se crean Admin ni Superadmin.
  if (rol !== "coordinador" && rol !== "agente") {
    throw new HttpError(400, "Desde aquí solo se pueden crear usuarios Coordinador o Agente. Los Admin y Superadmin no se crean en este cotizador.");
  }
  if (!EMAIL.test(email)) throw new HttpError(400, "Ingrese un correo electrónico válido.");
  if (password.length < 8) throw new HttpError(400, "La contraseña debe tener al menos 8 caracteres.");
  if (password.length > 72) throw new HttpError(400, "La contraseña es demasiado larga (máximo 72 caracteres).");

  const total = await db.sql("SELECT count(*)::int AS n FROM lider.usuarios");
  if ((total.rows[0]?.n ?? 0) >= MAX_USUARIOS) throw new HttpError(400, `Se alcanzó el máximo de ${MAX_USUARIOS} usuarios.`);
  const existe = await db.sql("SELECT 1 FROM lider.usuarios WHERE lower(email) = $1", [email]);
  if (existe.rowCount) throw new HttpError(409, "Ya existe un usuario con ese correo en el Cotizador Líder.");

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !anon) throw new HttpError(500, "La autenticación no está configurada.");

  // La cuenta de acceso se crea en Supabase Auth, igual que en el cotizador principal.
  const sb = createClient(url, anon, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data, error } = await sb.auth.signUp({ email, password, options: { data: { nombre, rol: "agente", portal: "lider" } } });
  if (error) {
    const m = mensajeRegistro(error.message || "");
    throw new HttpError(m.status, m.texto);
  }
  const nuevo = data.user;
  // Con la confirmación de correo activada, un correo ya registrado vuelve «sin identidades».
  if (!nuevo || (Array.isArray(nuevo.identities) && nuevo.identities.length === 0)) {
    throw new HttpError(409, "Ya existe una cuenta con ese correo (puede pertenecer al cotizador principal). Use otro correo.");
  }

  await db.transaccion(async (q: Consulta) => {
    // El perfil lo crea un disparador de Supabase; aquí se completa y se marca como del Cotizador Líder.
    // El rol en «profiles» siempre es «agente» (el mínimo): el rol real del Cotizador Líder vive en lider.usuarios.
    const up = await q(
      "UPDATE public.profiles SET nombre=$2, rol='agente', portal='lider', active=TRUE WHERE id=$1",
      [nuevo.id, nombre],
    );
    if (!up.rowCount) {
      await q(
        `INSERT INTO public.profiles (id, email, nombre, rol, active, portal) VALUES ($1,$2,$3,'agente',TRUE,'lider')
         ON CONFLICT (id) DO UPDATE SET nombre=EXCLUDED.nombre, rol='agente', portal='lider', active=TRUE`,
        [nuevo.id, email, nombre],
      );
    }
    await q(
      `INSERT INTO lider.usuarios (id, email, nombre, rol, creado_por) VALUES ($1,$2,$3,$4,$5)
       ON CONFLICT (id) DO UPDATE SET nombre=EXCLUDED.nombre, rol=EXCLUDED.rol, activo=TRUE, actualizado_en=now()`,
      [nuevo.id, email, nombre, rol, c.u.id],
    );
  });

  await registrar(c.u, c.req, "usuario.crear", "usuario", nuevo.id, { nombre, correo: email, rol });
  const fila = (await db.sql("SELECT * FROM lider.usuarios WHERE id=$1", [nuevo.id])).rows[0] as Fila;
  return {
    usuario: dtoUsuario(fila),
    aviso: data.session ? "" : "Supabase pide confirmar el correo antes del primer ingreso.",
  };
}

async function usersUpdate(c: Ctx) {
  soloElevados(c);
  const id = txt(c.body.id, 40);
  const r = await db.sql("SELECT * FROM lider.usuarios WHERE id=$1", [id]);
  const antes = r.rows[0] as Fila | undefined;
  if (!antes) throw new HttpError(404, "No se encontró el usuario.");
  const soyYo = id === c.u.id;

  const sets: string[] = [];
  const params: unknown[] = [id];
  const cambios: Record<string, unknown> = {};

  if (c.body.nombre !== undefined) {
    const nombre = obligatorio(c.body.nombre, 100, "Nombre");
    if (nombre !== antes.nombre) { params.push(nombre); sets.push(`nombre=$${params.length}`); cambios.nombre = nombre; }
  }
  if (c.body.rol !== undefined) {
    const rol = txt(c.body.rol, 20);
    if (rol !== "coordinador" && rol !== "agente") {
      throw new HttpError(400, "Solo se puede asignar el rol Coordinador o Agente.");
    }
    if (rol !== antes.rol) {
      if (soyYo) throw new HttpError(400, "No puede cambiar su propio rol.");
      params.push(rol); sets.push(`rol=$${params.length}`); cambios.rol = rol;
    }
  }
  let activoNuevo: boolean | null = null;
  if (c.body.activo !== undefined) {
    const activo = !!c.body.activo;
    if (activo !== !!antes.activo) {
      if (soyYo) throw new HttpError(400, "No puede desactivar su propia cuenta.");
      params.push(activo); sets.push(`activo=$${params.length}`); cambios.activo = activo; activoNuevo = activo;
    }
  }
  if (!sets.length) return { usuario: dtoUsuario(antes) };

  await db.transaccion(async (q: Consulta) => {
    await q(`UPDATE lider.usuarios SET ${sets.join(", ")}, actualizado_en=now() WHERE id=$1`, params);
    if (cambios.nombre !== undefined || activoNuevo !== null) {
      // Se refleja también en el perfil (la cuenta desactivada tampoco entra al cotizador principal).
      await q(
        "UPDATE public.profiles SET nombre=COALESCE($2, nombre), active=COALESCE($3, active) WHERE id=$1",
        [id, (cambios.nombre as string | undefined) ?? null, activoNuevo],
      );
    }
  });

  const accion = activoNuevo === null ? "usuario.editar" : activoNuevo ? "usuario.activar" : "usuario.desactivar";
  await registrar(c.u, c.req, accion, "usuario", id, { nombre: String(cambios.nombre ?? antes.nombre), correo: antes.email, ...cambios });
  const fila = (await db.sql("SELECT * FROM lider.usuarios WHERE id=$1", [id])).rows[0] as Fila;
  return { usuario: dtoUsuario(fila) };
}

/* ───────────────────────── Sesión y arranque ───────────────────────── */

function yo(u: UsuarioLider) {
  return { id: u.id, email: u.email, nombre: u.nombre, rol: u.rol };
}

async function bootstrap(c: Ctx) {
  const elevado = esElevado(c.u);
  const filtro = elevado ? "" : "WHERE owner_id = $1";
  const params = elevado ? [] : [c.u.id];
  const [cots, ems, users, propia] = await Promise.all([
    db.sql(`SELECT * FROM lider.cotizaciones ${filtro} ORDER BY fecha DESC LIMIT 1500`, params),
    db.sql(`SELECT * FROM lider.emisiones ${filtro} ORDER BY creado_en DESC LIMIT 1500`, params),
    elevado
      ? db.sql("SELECT * FROM lider.usuarios ORDER BY (rol = 'coordinador') DESC, lower(nombre)")
      : Promise.resolve({ rows: [] as Fila[] }),
    // Los Superadmin entran con su cuenta del cotizador principal: no tienen fila aquí ni contraseña asignada.
    c.u.rol === "superadmin"
      ? Promise.resolve({ rows: [] as Fila[] })
      : db.sql("SELECT clave_temporal FROM lider.usuarios WHERE id = $1", [c.u.id]),
  ]);
  return {
    me: { ...yo(c.u), claveTemporal: !!(propia.rows[0] as Fila | undefined)?.clave_temporal },
    parametros: PARAMETROS,
    correo: estadoCorreo(),
    cotizaciones: (cots.rows as Fila[]).map(dto),
    emisiones: (ems.rows as Fila[]).map((r) => dtoEmision(r, false)),
    usuarios: (users.rows as Fila[]).map(dtoUsuario),
  };
}

async function refrescar(c: Ctx) {
  const d = await bootstrap(c);
  return { cotizaciones: d.cotizaciones, emisiones: d.emisiones, usuarios: d.usuarios };
}

async function sesionIniciar(c: Ctx) {
  await db.sql("UPDATE lider.usuarios SET ultimo_acceso = now() WHERE id = $1", [c.u.id]);
  await registrar(c.u, c.req, "sesion.iniciar", "sesion", "", {});
  return { ok: true };
}

async function actividadRegistrar(c: Ctx) {
  const evento = txt(c.body.evento, 40);
  if (!EVENTOS_CLIENTE.has(evento)) throw new HttpError(400, "Evento no válido.");
  const entidad = evento.split(".")[0];
  await registrar(c.u, c.req, evento, entidad, txt(c.body.entidadId, 40), detalleSeguro(c.body.detalle));
  // Quien cambia su propia contraseña deja de ver el aviso «su contraseña la asignó otra persona».
  if (evento === "clave.cambiar") {
    await db.sql("UPDATE lider.usuarios SET clave_temporal = FALSE, actualizado_en = now() WHERE id = $1", [c.u.id]);
  }
  return { ok: true };
}

/**
 * Cambia la contraseña de acceso de OTRA persona (la reciben los usuarios que olvidaron la suya).
 * Supabase solo lo permite con la clave de servicio, que este proyecto no usa; por eso el hash se escribe
 * directamente en auth.users (con la misma conexión a la base de datos que ya usa todo lo demás) y luego
 * se COMPRUEBA con un inicio de sesión real: si la persona no entra con la contraseña nueva, se devuelve
 * la anterior y se avisa, así nunca queda una cuenta con una contraseña desconocida. Al final se cierran
 * todas las sesiones que esa persona tuviera abiertas.
 */
async function cambiarClaveDeAcceso(id: string, email: string, password: string): Promise<void> {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !anon) throw new HttpError(500, "La autenticación no está configurada.");

  // bcryptjs escribe «$2b$»; GoTrue (Go) escribe «$2a$». Son equivalentes, pero así queda igual que lo que guarda Supabase.
  const nuevoHash = (await bcrypt.hash(password, 10)).replace(/^\$2b\$/, "$2a$");
  let anterior = "";
  try {
    const sel = await db.sql("SELECT encrypted_password FROM auth.users WHERE id = $1", [id]);
    if (!sel.rowCount) throw new HttpError(404, "No se encontró la cuenta de acceso de esa persona.");
    anterior = String((sel.rows[0] as Fila).encrypted_password ?? "");
    const up = await db.sql("UPDATE auth.users SET encrypted_password = $2, updated_at = now() WHERE id = $1", [id, nuevoHash]);
    if (!up.rowCount) throw new HttpError(404, "No se encontró la cuenta de acceso de esa persona.");
  } catch (e) {
    if (e instanceof HttpError) throw e;
    console.error("[lider] no se pudo escribir la contraseña en auth.users", e);
    throw new HttpError(
      500,
      "No se pudo cambiar la contraseña desde aquí (la base de datos no permitió el cambio). Avise al administrador del sistema.",
    );
  }

  const sb = createClient(url, anon, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data, error } = await sb.auth.signInWithPassword({ email, password });
  if (error || !data.session) {
    await db
      .sql("UPDATE auth.users SET encrypted_password = $2, updated_at = now() WHERE id = $1", [id, anterior])
      .catch((e: unknown) => console.error("[lider] no se pudo devolver la contraseña anterior", e));
    console.error("[lider] la contraseña nueva no inició sesión; se devolvió la anterior:", error?.message);
    throw new HttpError(
      502,
      "No se pudo comprobar la nueva contraseña, así que se dejó la anterior." + (error?.message ? ` (${error.message.slice(0, 120)})` : ""),
    );
  }
  // «global» cierra todas las sesiones de esa persona (también esta, que solo sirvió para comprobar).
  await sb.auth.signOut({ scope: "global" }).catch(() => {});
}

async function usersPassword(c: Ctx) {
  soloElevados(c);
  const id = txt(c.body.id, 40);
  if (!/^[0-9a-f-]{36}$/i.test(id)) throw new HttpError(400, "Usuario no válido.");
  const password = typeof c.body.password === "string" ? c.body.password : "";
  if (password.length < 8) throw new HttpError(400, "La contraseña debe tener al menos 8 caracteres.");
  if (password.length > 72) throw new HttpError(400, "La contraseña es demasiado larga (máximo 72 caracteres).");
  if (id === c.u.id) {
    throw new HttpError(400, "Su propia contraseña se cambia con «Cambiar contraseña», que le pide la contraseña actual.");
  }
  const r = await db.sql("SELECT id, email, nombre FROM lider.usuarios WHERE id = $1", [id]);
  const u = r.rows[0] as Fila | undefined;
  if (!u) throw new HttpError(404, "No se encontró a ese usuario.");

  await cambiarClaveDeAcceso(id, String(u.email), password);
  await db.sql("UPDATE lider.usuarios SET clave_temporal = TRUE, actualizado_en = now() WHERE id = $1", [id]);
  await registrar(c.u, c.req, "usuario.clave", "usuario", id, { nombre: String(u.nombre), correo: String(u.email) });
  return { ok: true };
}

/* ───────────────────────── Actividad (solo Superadmin) ───────────────────────── */

function soloSuperadmin(c: Ctx) {
  if (c.u.rol !== "superadmin") throw new HttpError(403, "Solo los usuarios Superadmin pueden ver la actividad del Cotizador Líder.");
}

async function actividadListar(c: Ctx) {
  soloSuperadmin(c);
  const b = c.body;
  const where: string[] = [];
  const params: unknown[] = [];
  // Cada «?» de la condición se reemplaza por el número del parámetro recién agregado.
  const add = (cond: string, valor: unknown) => { params.push(valor); where.push(cond.split("?").join(`$${params.length}`)); };

  const usuario = txt(b.usuario, 40);
  if (usuario && /^[0-9a-f-]{36}$/i.test(usuario)) add("user_id = ?", usuario);
  const grupo = txt(b.grupo, 20);
  if (grupo && /^[a-z_]+$/.test(grupo)) add("accion LIKE ?", grupo + ".%");
  const desde = txt(b.desde, 10);
  if (/^\d{4}-\d{2}-\d{2}$/.test(desde)) add("ts >= (?::date)::timestamptz", desde);
  const hasta = txt(b.hasta, 10);
  if (/^\d{4}-\d{2}-\d{2}$/.test(hasta)) add("ts < ((?::date) + 1)::timestamptz", hasta);
  const q = txt(b.q, 60);
  if (q) add("(user_nombre ILIKE ? OR user_email ILIKE ? OR entidad_id ILIKE ? OR detalle::text ILIKE ?)", "%" + q.replace(/[%_\\]/g, (m) => "\\" + m) + "%");
  const antes = numero(b.antes);
  if (Number.isFinite(antes) && antes > 0) add("id < ?", Math.trunc(antes));
  const limite = Math.min(200, Math.max(10, Math.trunc(numero(b.limite)) || 50));

  const cond = where.length ? "WHERE " + where.join(" AND ") : "";
  const r = await db.sql(
    `SELECT id, ts, user_id, user_nombre, user_email, user_rol, accion, entidad, entidad_id, detalle, ip
     FROM lider.actividad ${cond} ORDER BY id DESC LIMIT ${limite + 1}`,
    params,
  );
  const filas = r.rows as Fila[];
  const hayMas = filas.length > limite;
  const eventos = filas.slice(0, limite).map((e) => ({
    id: Number(e.id),
    ts: e.ts,
    usuarioId: e.user_id as string | null,
    usuario: e.user_nombre as string,
    correo: e.user_email as string,
    rol: e.user_rol as string,
    accion: e.accion as string,
    entidad: e.entidad as string,
    entidadId: e.entidad_id as string,
    detalle: e.detalle || {},
    ip: e.ip as string,
  }));
  return { eventos, siguiente: hayMas ? eventos[eventos.length - 1].id : null };
}

async function actividadResumen(c: Ctx) {
  soloSuperadmin(c);
  const dias = Math.min(90, Math.max(1, Math.trunc(numero(c.body.dias)) || 30));
  const [tot, usr, hoy] = await Promise.all([
    db.sql(
      `SELECT
         count(*)::int AS acciones,
         count(*) FILTER (WHERE accion = 'cotizacion.crear')::int AS cotizaciones,
         count(*) FILTER (WHERE accion = 'emision.guardar')::int AS emisiones,
         count(*) FILTER (WHERE accion IN ('cotizacion.correo', 'emision.correo'))::int AS correos,
         count(*) FILTER (WHERE accion = 'sesion.iniciar')::int AS ingresos,
         count(DISTINCT user_id)::int AS usuarios_activos
       FROM lider.actividad WHERE ts >= now() - make_interval(days => $1)`,
      [dias],
    ),
    db.sql(
      `WITH act AS (
         SELECT user_id, max(user_nombre) AS nombre, max(user_email) AS email, max(user_rol) AS rol,
                count(*)::int AS acciones,
                count(*) FILTER (WHERE accion = 'cotizacion.crear')::int AS cotizaciones,
                count(*) FILTER (WHERE accion = 'emision.guardar')::int AS emisiones,
                count(*) FILTER (WHERE accion IN ('cotizacion.correo', 'emision.correo'))::int AS correos,
                max(ts) AS ultima
         FROM lider.actividad WHERE user_id IS NOT NULL AND ts >= now() - make_interval(days => $1) GROUP BY user_id
       )
       SELECT COALESCE(u.id, a.user_id) AS id, COALESCE(u.nombre, a.nombre) AS nombre, COALESCE(u.email, a.email) AS email,
              COALESCE(u.rol, a.rol) AS rol, u.activo, u.ultimo_acceso,
              COALESCE(a.acciones, 0) AS acciones, COALESCE(a.cotizaciones, 0) AS cotizaciones,
              COALESCE(a.emisiones, 0) AS emisiones, COALESCE(a.correos, 0) AS correos, a.ultima
       FROM lider.usuarios u FULL OUTER JOIN act a ON a.user_id = u.id
       ORDER BY COALESCE(a.acciones, 0) DESC, lower(COALESCE(u.nombre, a.nombre))`,
      [dias],
    ),
    db.sql("SELECT count(*)::int AS acciones FROM lider.actividad WHERE ts >= date_trunc('day', now())"),
  ]);
  const t = (tot.rows[0] || {}) as Fila;
  return {
    dias,
    totales: {
      acciones: t.acciones || 0,
      cotizaciones: t.cotizaciones || 0,
      emisiones: t.emisiones || 0,
      correos: t.correos || 0,
      ingresos: t.ingresos || 0,
      usuariosActivos: t.usuarios_activos || 0,
      accionesHoy: (hoy.rows[0] as Fila)?.acciones || 0,
    },
    usuarios: (usr.rows as Fila[]).map((u) => ({
      id: u.id as string,
      nombre: (u.nombre as string) || "",
      correo: (u.email as string) || "",
      rol: (u.rol as string) || "",
      activo: u.activo === null || u.activo === undefined ? null : !!u.activo,
      ultimoAcceso: u.ultimo_acceso,
      ultimaActividad: u.ultima,
      acciones: u.acciones as number,
      cotizaciones: u.cotizaciones as number,
      emisiones: u.emisiones as number,
      correos: u.correos as number,
    })),
  };
}

/* ───────────────────────── Estado del sistema (solo Superadmin) ───────────────────────── */

/**
 * Revisa, sin cambiar nada, si el entorno real permite todo lo que usa el Cotizador Líder: restablecer contraseñas,
 * crear usuarios, la protección de perfiles y el correo. Cada comprobación va por separado: si una falla (por ejemplo,
 * por falta de permisos), el resto se informa igual y esa queda como «null» (no se pudo comprobar).
 */
async function sistemaDiagnostico(c: Ctx) {
  soloSuperadmin(c);
  async function una<T>(texto: string, forma: (f: Fila) => T): Promise<T | null> {
    try {
      return forma(((await db.sql(texto)).rows[0] || {}) as Fila);
    } catch (e) {
      console.warn("[lider] diagnóstico: no se pudo comprobar:", e instanceof Error ? e.message : e);
      return null;
    }
  }
  const conexion = await una("SELECT current_user AS usuario", (f) => ({ usuario: String(f.usuario || "") }));
  // Cambiar la contraseña de otra persona = escribir en la columna encrypted_password de auth.users.
  const auth = await una(
    `SELECT to_regclass('auth.users') IS NOT NULL AS tabla,
            COALESCE(has_column_privilege(current_user, to_regclass('auth.users'), 'encrypted_password', 'UPDATE'), false) AS escribir`,
    (f) => ({ tabla: !!f.tabla, escribir: !!f.escribir }),
  );
  const perfiles = await una(
    `SELECT to_regclass('public.profiles') IS NOT NULL AS tabla,
            EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'profiles' AND column_name = 'portal') AS columna_portal,
            COALESCE((SELECT relrowsecurity FROM pg_class WHERE oid = to_regclass('public.profiles')), false) AS rls,
            EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'profiles' AND policyname = 'pf_lider_solo_su_perfil') AS politica,
            EXISTS (SELECT 1 FROM pg_trigger WHERE tgrelid = to_regclass('public.profiles') AND tgname = 'pf_proteger_portal') AS disparador`,
    (f) => ({ tabla: !!f.tabla, columnaPortal: !!f.columna_portal, rls: !!f.rls, politica: !!f.politica, disparador: !!f.disparador }),
  );
  const lider = await una(
    `SELECT count(*)::int AS total, (count(*) FILTER (WHERE rol = 'coordinador'))::int AS coordinadores, (count(*) FILTER (WHERE activo))::int AS activos
       FROM lider.usuarios`,
    (f) => ({ total: Number(f.total) || 0, coordinadores: Number(f.coordinadores) || 0, activos: Number(f.activos) || 0 }),
  );

  // Ajustes públicos de Supabase Auth (se consultan con la clave pública, como lo haría cualquier navegador).
  let supabase: { consultado: boolean; registroAbierto?: boolean; entradaInmediata?: boolean } = { consultado: false };
  try {
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    if (url && anon) {
      const r = await fetch(`${url}/auth/v1/settings`, { headers: { apikey: anon }, signal: AbortSignal.timeout(6000), cache: "no-store" });
      if (r.ok) {
        const j = (await r.json()) as Record<string, unknown>;
        supabase = { consultado: true, registroAbierto: j.disable_signup !== true, entradaInmediata: j.mailer_autoconfirm === true };
      }
    }
  } catch (e) {
    console.warn("[lider] diagnóstico: no se pudo consultar a Supabase:", e instanceof Error ? e.message : e);
  }

  return { conexion, auth, perfiles, lider, supabase, correo: estadoCorreo() };
}

/* ───────────────────────── Despacho ───────────────────────── */

const ACCIONES: Record<string, (c: Ctx) => Promise<unknown>> = {
  bootstrap,
  refrescar,
  "sesion.iniciar": sesionIniciar,
  "actividad.registrar": actividadRegistrar,
  "cot.save": cotSave,
  "cot.update": cotUpdate,
  "cot.delete": cotDelete,
  "em.save": emSave,
  "em.get": emGet,
  "em.delete": emDelete,
  "users.list": usersList,
  "users.create": usersCreate,
  "users.update": usersUpdate,
  "users.password": usersPassword,
  "actividad.listar": actividadListar,
  "actividad.resumen": actividadResumen,
  "sistema.diagnostico": sistemaDiagnostico,
};

export async function ejecutar(body: Body, u: UsuarioLider, req: Request): Promise<unknown> {
  const accion = typeof body.action === "string" ? body.action : "";
  const fn = ACCIONES[accion];
  if (!fn) throw new HttpError(400, "Acción no reconocida.");
  return fn({ u, body, req });
}
