import nodemailer from "nodemailer";

/**
 * Correo del Cotizador Líder: sale por SMTP de Gmail desde la cuenta
 * jedidiahnovasociedad@gmail.com (cotizaciones a clientes y solicitudes de emisión).
 *
 * Variables de entorno (Vercel):
 *   LIDER_SMTP_PASS     contraseña de aplicación de esa cuenta de Gmail (16 letras) — OBLIGATORIA
 *   LIDER_SMTP_USER     opcional, por defecto jedidiahnovasociedad@gmail.com
 *   LIDER_SMTP_HOST     opcional, por defecto smtp.gmail.com
 *   LIDER_SMTP_PORT     opcional, por defecto 465 (SSL)
 *   LIDER_CORREO_EMISION opcional, destino de las solicitudes de emisión
 *                        (por defecto suscripcion@previsionfamiliar.com.ve, igual que el cotizador principal)
 */

export const REMITENTE_POR_DEFECTO = "jedidiahnovasociedad@gmail.com";
export const NOMBRE_REMITENTE = "Previsión Familiar · Líder";

export function remitente(): string {
  return (process.env.LIDER_SMTP_USER || REMITENTE_POR_DEFECTO).trim();
}

export function destinoEmisiones(): string {
  return (process.env.LIDER_CORREO_EMISION || "suscripcion@previsionfamiliar.com.ve").trim();
}

export function correoConfigurado(): boolean {
  return !!process.env.LIDER_SMTP_PASS?.replace(/\s+/g, "");
}

/** Estado del correo que se entrega al navegador (sin datos sensibles). */
export function estadoCorreo() {
  return { configurado: correoConfigurado(), remitente: remitente(), destinoEmisiones: destinoEmisiones() };
}

let transporte: nodemailer.Transporter | null = null;

export function obtenerTransporte(): nodemailer.Transporter | null {
  // Google muestra la contraseña de aplicación en grupos con espacios; se aceptan igual.
  const pass = process.env.LIDER_SMTP_PASS?.replace(/\s+/g, "");
  if (!pass) return null;
  if (!transporte) {
    const port = Number(process.env.LIDER_SMTP_PORT || 465);
    transporte = nodemailer.createTransport({
      host: process.env.LIDER_SMTP_HOST?.trim() || "smtp.gmail.com",
      port,
      secure: port === 465,
      auth: { user: remitente(), pass },
      connectionTimeout: 15_000,
      greetingTimeout: 15_000,
      socketTimeout: 40_000,
    });
  }
  return transporte;
}

/** Nombre de archivo seguro para el adjunto. */
export function nombreArchivo(nombre: unknown, porDefecto: string): string {
  const limpio = String(nombre || "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^A-Za-z0-9._-]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 80);
  return (limpio || porDefecto).replace(/(\.pdf)?$/i, ".pdf");
}

/** Mensaje claro para los fallos típicos de SMTP con Gmail. */
export function explicarFallo(e: unknown): string {
  const err = e as { code?: string; responseCode?: number; response?: string; message?: string };
  const texto = `${err.response || ""} ${err.message || ""}`;
  if (err.code === "EAUTH" || err.responseCode === 535 || /Username and Password not accepted|BadCredentials|Application-specific password/i.test(texto)) {
    return "Gmail rechazó la contraseña de aplicación de la cuenta que envía. Genere una nueva y actualice LIDER_SMTP_PASS en Vercel.";
  }
  if (/Daily user sending limit|limit exceeded|5\.4\.5/i.test(texto)) {
    return "Se alcanzó el límite diario de envíos de Gmail para la cuenta que envía. Intente más tarde.";
  }
  if (err.code === "ETIMEDOUT" || err.code === "ECONNECTION" || err.code === "ESOCKET") {
    return "No se pudo conectar con el servidor de correo de Gmail. Intente de nuevo en unos minutos.";
  }
  return `El servidor de correo respondió: ${(err.response || err.message || "error desconocido").slice(0, 300)}`;
}
