/**
 * Parámetros del Cotizador Líder: tarifa, coberturas y reglas de afiliación.
 *
 * Fuente: «Planes Platinum, Platinum Premium y Platinum Especial — Presentación y
 * Esquema de Tarifas» (Ejecutivos e Intermediarios), Vigencia Oficial: Diciembre 2026,
 * páginas 6 a 16. «Esta tarifa solo puede ser comercializada por la Asociación
 * Cooperativa Líder de Seguros para Vehículos».
 *
 * Es la ÚNICA definición de la tarifa: el servidor la usa para calcular y validar los
 * precios y se la entrega al navegador (acción «bootstrap») para dibujar las pantallas,
 * las cotizaciones y las planillas. Para actualizar la tarifa basta con editar este archivo.
 */

export type PlanKey = "platinum" | "premium" | "especial";
export type Modalidad = "individual" | "grupo";
export type Pago = "anual" | "semestral" | "mensual";

export interface Precio {
  /** Costo comercial anual (USD). Es el pago único de la forma «Anual». */
  anual: number;
  /** Cuota semestral (USD): la mitad del costo anual (2 cuotas al año = 6 cuotas mensuales). */
  semestral: number;
  /** Cuota mensual (USD): 12 cuotas al año. */
  mensual: number;
}

/** Arma el precio de una combinación a partir del costo anual y la cuota mensual del documento. */
function precio(anual: number, mensual: number): Precio {
  return { anual, semestral: anual / 2, mensual };
}

export interface ModalidadCfg {
  nombre: string;
  /** Montos de cobertura disponibles (USD). */
  coberturas: number[];
  /** Precio por monto de cobertura. */
  precios: Record<number, Precio>;
  /** Máximo de personas afiliadas (incluye al titular). */
  maxPersonas: number;
}

export interface Beneficio {
  titulo: string;
  detalle: string;
  /** Valor destacado (por ejemplo «Ilimitada» o «2 servicios»). */
  valor: string;
}

export interface PlanCfg {
  key: PlanKey;
  nombre: string;
  descripcion: string;
  /** Beneficios del grupo familiar que el plan agrega sobre la asistencia funeraria. */
  beneficiosSalud: Beneficio[];
  modalidades: Record<Modalidad, ModalidadCfg>;
}

const MAX_PERSONAS = 6;

const MOD_INDIVIDUAL = "Individual";
const MOD_GRUPO = "Grupo Familiar";

export const PARAMETROS = {
  version: "Diciembre 2026",
  moneda: "USD",
  comercializador: "Asociación Cooperativa Líder de Seguros para Vehículos",
  proveedor: {
    nombre: "Previsión Familiar y Asociados, C.A.",
    rif: "J-402246722",
    direccion: "Av. Francisco de Miranda, Torre Cemica, Piso 8, Chacao, Caracas",
    telefonos: "(0212) 263.9225 · 262.1253 · 261.0623",
    web: "www.previsionfamiliar.com.ve",
    instagram: "@previsionf",
  },
  /** La cotización conserva el formato del cotizador principal: válida por 10 días hábiles. */
  validezDiasHabiles: 10,
  /** Arancel de comisiones (página 17 y 6 del documento). */
  comision: { emisiones: 0.25, renovaciones: 0.25 },

  /**
   * Formas de pago, en el orden en que se muestran. «cuotas» es el número de pagos al año:
   * el valor anual de una cotización es siempre la cuota por el número de cuotas.
   * El documento trae el costo anual y la cuota mensual; la cuota semestral es la mitad del costo anual.
   */
  pagos: {
    anual: { label: "Anual", sub: "Pago único anual", cuotas: 1 },
    semestral: { label: "Semestral", sub: "Pago semestral (2 cuotas)", cuotas: 2 },
    mensual: { label: "Mensual", sub: "Pago mensual (12 cuotas)", cuotas: 12 },
  } as Record<Pago, { label: string; sub: string; cuotas: number }>,

  /** Beneficios del titular, sin costo adicional, en los 3 planes (página 6). */
  titular: {
    muerteAccidental: 1000,
    invalidez: 1000,
  },

  /** Alcance de la asistencia funeraria, igual en los 3 planes (página 5). */
  serviciosFunerarios: [
    { titulo: "Servicios funerarios", detalle: "Ataúd estándar, capilla 24 horas y cafetín." },
    { titulo: "Transporte y cortejo", detalle: "Traslado nacional y 2 vehículos de acompañamiento." },
    { titulo: "Permisos y cremación", detalle: "Gestiones oficiales, certificación y cremación." },
    { titulo: "Inhumación", detalle: "Cementerio con oficio religioso hasta cobertura." },
  ],

  /** Condiciones de afiliación y parentescos (página 11). */
  maxPersonas: MAX_PERSONAS,
  maxFiliatorios: 2,
  filiatorios: ["Padre", "Madre", "Suegro", "Suegra"],
  parentescos: [
    { rel: "Titular", maxAge: 85 },
    { rel: "Cónyuge", maxAge: 85 },
    { rel: "Padre", maxAge: 85 },
    { rel: "Madre", maxAge: 85 },
    { rel: "Suegro", maxAge: 85 },
    { rel: "Suegra", maxAge: 85 },
    { rel: "Hijo", maxAge: 40 },
    { rel: "Hija", maxAge: 40 },
    { rel: "Hermano", maxAge: 40 },
    { rel: "Hermana", maxAge: 40 },
    { rel: "Nieto", maxAge: 18 },
    { rel: "Nieta", maxAge: 18 },
  ],

  /** Plazos y períodos de carencia (página 12). */
  carencias: [
    { plazo: "Inmediata", concepto: "Causa accidental", detalle: "Desde el primer día.", inmediata: true },
    { plazo: "3 meses", concepto: "Cualquier causa", detalle: "Desde la inclusión.", inmediata: false },
    { plazo: "6 meses", concepto: "Preexistencias", detalle: "Declaradas en la solicitud.", inmediata: false },
    { plazo: "1 año", concepto: "Suicidio", detalle: "Contado desde la inclusión.", inmediata: false },
  ],

  planes: {
    platinum: {
      key: "platinum",
      nombre: "Platinum Líder",
      descripcion: "Asistencia funeraria integral y accidentes personales para el titular.",
      beneficiosSalud: [],
      modalidades: {
        individual: {
          nombre: MOD_INDIVIDUAL,
          coberturas: [2000],
          precios: { 2000: precio(72, 6) },
          maxPersonas: 1,
        },
        grupo: {
          nombre: MOD_GRUPO,
          coberturas: [1000, 2000, 3000],
          precios: {
            1000: precio(132, 11),
            2000: precio(180, 15),
            3000: precio(216, 18),
          },
          maxPersonas: MAX_PERSONAS,
        },
      },
    },
    premium: {
      key: "premium",
      nombre: "Platinum Premium Líder",
      descripcion: "Todo lo de Platinum Líder, más telemedicina 24/7 y 2 servicios de Asistencia Médica Domiciliaria.",
      beneficiosSalud: [
        {
          titulo: "Orientación Médica Telefónica 24/7",
          detalle: "Atención telefónica sin traslados, récipe digital y monitoreo remoto. 24 horas / 365 días.",
          valor: "Ilimitada",
        },
        {
          titulo: "Asistencia Médica Domiciliaria (AMD)",
          detalle: "Evaluación presencial en casa con medicación unidosis para urgencias controladas.",
          valor: "2 servicios",
        },
      ],
      modalidades: {
        individual: {
          nombre: MOD_INDIVIDUAL,
          coberturas: [2000],
          precios: { 2000: precio(96, 8) },
          maxPersonas: 1,
        },
        grupo: {
          nombre: MOD_GRUPO,
          coberturas: [1000, 2000, 3000],
          precios: {
            1000: precio(156, 13),
            2000: precio(204, 17),
            3000: precio(240, 20),
          },
          maxPersonas: MAX_PERSONAS,
        },
      },
    },
    especial: {
      key: "especial",
      nombre: "Platinum Especial Líder",
      descripcion:
        "Todo lo de Platinum Premium Líder, con telemedicina ilimitada, 8 AMD, 4 traslados programados y 4 de emergencia.",
      beneficiosSalud: [
        {
          titulo: "Orientación Médica Telefónica 24/7",
          detalle: "Atención telefónica sin traslados, récipe digital y monitoreo remoto. 24 horas / 365 días.",
          valor: "Ilimitada",
        },
        {
          titulo: "Asistencia Médica Domiciliaria (AMD)",
          detalle: "Evaluación presencial en casa con medicación unidosis para urgencias controladas.",
          valor: "8 servicios",
        },
        {
          titulo: "Traslados Programados",
          detalle: "Movilización planificada con coordinación previa según cita, en unidades equipadas. Para todos los afiliados activos.",
          valor: "4 anuales",
        },
        {
          titulo: "Traslados de Emergencia",
          detalle: "Respuesta inmediata y traslado prioritario ante urgencias médicas críticas, por grupo familiar.",
          valor: "4 anuales",
        },
      ],
      modalidades: {
        individual: {
          nombre: MOD_INDIVIDUAL,
          coberturas: [2000],
          precios: { 2000: precio(168, 14) },
          maxPersonas: 1,
        },
        grupo: {
          nombre: MOD_GRUPO,
          coberturas: [1000, 2000, 3000],
          // El documento rotula estas filas «Hasta 85 / 86 / 87 años»; se toma 85 en las tres
          // (límite de edad de titular, cónyuge, padres y suegros según la página 11).
          precios: {
            1000: precio(264, 22),
            2000: precio(312, 26),
            3000: precio(360, 30),
          },
          maxPersonas: MAX_PERSONAS,
        },
      },
    },
  } as Record<PlanKey, PlanCfg>,
};

export const PLAN_KEYS = Object.keys(PARAMETROS.planes) as PlanKey[];
export const MODALIDADES: Modalidad[] = ["individual", "grupo"];
export const PAGOS: Pago[] = ["anual", "semestral", "mensual"];

export function esPlanKey(v: unknown): v is PlanKey {
  return typeof v === "string" && (PLAN_KEYS as string[]).includes(v);
}
export function esModalidad(v: unknown): v is Modalidad {
  return v === "individual" || v === "grupo";
}
export function esPago(v: unknown): v is Pago {
  return v === "anual" || v === "semestral" || v === "mensual";
}

export function modalidadCfg(plan: PlanKey, mod: Modalidad): ModalidadCfg {
  return PARAMETROS.planes[plan].modalidades[mod];
}

/** Nombre para mostrar de una combinación, por ejemplo «Platinum Premium Líder Grupo Familiar». */
export function nombrePlan(plan: PlanKey, mod: Modalidad): string {
  return `${PARAMETROS.planes[plan].nombre} ${modalidadCfg(plan, mod).nombre}`;
}

/** Precio (anual, semestral y mensual) de una combinación, o null si el monto de cobertura no existe. */
export function precioDe(plan: PlanKey, mod: Modalidad, cobertura: number): Precio | null {
  return modalidadCfg(plan, mod).precios[cobertura] ?? null;
}

/** Importe de una cuota según la forma de pago. */
export function primaDe(plan: PlanKey, mod: Modalidad, cobertura: number, pago: Pago): number | null {
  const p = precioDe(plan, mod, cobertura);
  return p ? p[pago] : null;
}

export function edadMaxima(rel: string): number | null {
  return PARAMETROS.parentescos.find((p) => p.rel === rel)?.maxAge ?? null;
}
