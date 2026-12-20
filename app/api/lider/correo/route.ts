import db from "@/lib/lider/db";
import { autorizarLider, esElevado, respuestaError } from "@/lib/lider/acceso";
import { registrar } from "@/lib/lider/acciones";
import {
  NOMBRE_REMITENTE,
  correoConfigurado,
  destinoEmisiones,
  explicarFallo,
  nombreArchivo,
  obtenerTransporte,
  remitente,
} from "@/lib/lider/correo";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 60;

/**
 * Envío de correo del Cotizador Líder, por SMTP de Gmail desde jedidiahnovasociedad@gmail.com.
 *  - tipo «cotizacion»: la cotización en PDF al cliente.
 *  - tipo «emision»:    la solicitud de emisión (PDF de la planilla) SOLO a la dirección de
 *                       suscripciones. El destino lo fija el servidor; el navegador no lo puede cambiar.
 * Solo lo pueden usar usuarios con acceso al Cotizador Líder.
 */

const EMAIL = /^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/;
const MAX_HTML = 300_000;
const MAX_PDF_BYTES = 3_000_000; // Vercel limita el cuerpo de la petición a ~4,5 MB.
const SIN_CACHE = { "Cache-Control": "no-store" };

function error(mensaje: string, status: number) {
  return Response.json({ status: "error", message: mensaje, error: mensaje }, { status, headers: SIN_CACHE });
}

/** Comprobación rápida desde el navegador de que el servicio está publicado y configurado. */
export function GET() {
  return Response.json(
    { servicio: "correo del cotizador líder", envio: "SMTP Gmail", configurado: correoConfigurado(), remitente: remitente() },
    { headers: SIN_CACHE },
  );
}

export async function POST(req: Request) {
  const u = await autorizarLider(req);
  if (u instanceof Response) return u;

  const smtp = obtenerTransporte();
  if (!smtp) {
    console.warn("[lider/correo] Falta LIDER_SMTP_PASS (contraseña de aplicación de Gmail): el correo no está activado.");
    return error("El envío de correos aún no está activado en el servidor (falta la clave de aplicación de Gmail). Avise al administrador.", 503);
  }

  const datos = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  const tipo = datos?.tipo === "emision" ? "emision" : "cotizacion";
  const subject = typeof datos?.subject === "string" ? datos.subject.replace(/[\r\n]+/g, " ").trim().slice(0, 250) : "";
  const html = typeof datos?.htmlBody === "string" ? datos.htmlBody : "";
  const text = html.replace(/<(style|script)[\s\S]*?<\/\1>/gi, "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();

  const to = tipo === "emision" ? destinoEmisiones() : typeof datos?.to === "string" ? datos.to.trim() : "";
  if (!EMAIL.test(to)) return error("El correo del destinatario no es válido.", 400);
  if (!subject) return error("Falta el asunto del correo.", 400);
  if (!html || html.length > MAX_HTML) return error("El contenido del correo no es válido.", 400);

  const attachments: { filename: string; content: Buffer; contentType: string }[] = [];
  const adjunto = datos?.adjunto as { nombre?: unknown; base64?: unknown } | undefined;
  if (adjunto && typeof adjunto.base64 === "string" && adjunto.base64) {
    const contenido = Buffer.from(adjunto.base64, "base64");
    if (contenido.length > MAX_PDF_BYTES) return error("El PDF es demasiado grande para enviarlo por correo.", 413);
    if (contenido.subarray(0, 5).toString("latin1") !== "%PDF-") return error("El adjunto no es un PDF válido.", 400);
    attachments.push({
      filename: nombreArchivo(adjunto.nombre, tipo === "emision" ? "Solicitud_Emision_Lider.pdf" : "Cotizacion_Lider.pdf"),
      content: contenido,
      contentType: "application/pdf",
    });
  }

  let info;
  try {
    info = await smtp.sendMail({
      from: { name: NOMBRE_REMITENTE, address: remitente() },
      to,
      // Las solicitudes de emisión se responden directamente al asesor que las envió.
      replyTo: tipo === "emision" && EMAIL.test(u.email) ? { name: u.nombre || u.email, address: u.email } : undefined,
      subject,
      html,
      text,
      attachments,
    });
  } catch (e) {
    console.error("[lider/correo] Fallo al enviar", tipo, "a", to, e);
    return error(explicarFallo(e), 502);
  }

  // Ya salió el correo: se anota en el registro (si esto falla, el envío igual se considera hecho).
  try {
    const id = typeof datos?.registroId === "string" ? datos.registroId.trim().slice(0, 40) : "";
    if (tipo === "cotizacion" && id) {
      await db.sql(
        `UPDATE lider.cotizaciones SET email_enviado=TRUE, fecha_email=now(), actualizado_en=now()
         WHERE id=$1 AND (owner_id=$2 OR $3::boolean)`,
        [id, u.id, esElevado(u)],
      );
    } else if (tipo === "emision" && id) {
      await db.sql(
        `UPDATE lider.emisiones SET estado='enviada', email_enviado=TRUE, fecha_email=now(), actualizado_en=now()
         WHERE id=$1 AND (owner_id=$2 OR $3::boolean)`,
        [id, u.id, esElevado(u)],
      );
    }
    await registrar(u, req, tipo === "emision" ? "emision.correo" : "cotizacion.correo", tipo === "emision" ? "emision" : "cotizacion", id, {
      destinatario: to,
      asunto: subject.slice(0, 120),
    });
  } catch (e) {
    console.error("[lider/correo] El correo salió, pero no se pudo anotar", e);
  }
  return Response.json({ status: "ok", id: info.messageId, to }, { headers: SIN_CACHE });
}
