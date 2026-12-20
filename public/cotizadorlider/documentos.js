/* ═══════════════════════════════════════════════════════════════════
   Cotizador Líder — documentos: cotización y planilla en PDF, y cuerpos de correo.
   Todo texto que escribe una persona se pasa por esc() antes de entrar al HTML.
   ═══════════════════════════════════════════════════════════════════ */
'use strict';

const HTML2PDF_SRC = 'https://cdnjs.cloudflare.com/ajax/libs/html2pdf.js/0.10.1/html2pdf.bundle.min.js';
const LOGO_URL = location.origin + '/cotizadorlider/logo-pf.webp';
const FAVICON_URL = location.origin + '/favicon-pf.png';

/** Abre el documento en una ventana nueva (para imprimir o guardar como PDF). */
function abrirDocumento(html) {
  const w = window.open('', '_blank', 'width=900,height=750');
  if (!w) { toast('El navegador bloqueó la ventana del documento. Permita las ventanas emergentes para este sitio.', 'err'); return false; }
  w.document.write(html);
  w.document.close();
  return true;
}

/**
 * Convierte un documento HTML en un PDF (base64). Se dibuja en un iframe oculto con su propia copia de
 * html2pdf, para que sus estilos no se mezclen con los de la página.
 */
function htmlAPdfBase64(html) {
  return new Promise((resolve, reject) => {
    const ifr = document.createElement('iframe');
    ifr.setAttribute('aria-hidden', 'true');
    ifr.style.cssText = 'position:fixed;left:-12000px;top:0;width:820px;height:1160px;border:0;opacity:0;pointer-events:none';
    const limpiar = () => { if (ifr.parentNode) ifr.remove(); };
    const vence = setTimeout(() => { limpiar(); reject(new Error('No se pudo generar el PDF (tiempo agotado).')); }, 45000);
    ifr.onload = () => {
      const win = ifr.contentWindow, doc = ifr.contentDocument;
      const generar = async () => {
        try {
          doc.querySelectorAll('.no-print').forEach((el) => el.remove());
          const cont = doc.createElement('div');
          while (doc.body.firstChild) cont.appendChild(doc.body.firstChild);
          doc.body.style.padding = '0';
          doc.body.appendChild(cont);
          await Promise.all([...doc.images].map((img) => (img.complete ? null : new Promise((r) => { img.onload = img.onerror = r; }))));
          // Las opciones se crean dentro del iframe: html2pdf no reconoce arreglos de otra ventana.
          const opciones = win.JSON.parse(JSON.stringify({
            margin: [10, 10, 12, 10],
            image: { type: 'jpeg', quality: 0.88 },
            html2canvas: { scale: 1.6, useCORS: true, logging: false, backgroundColor: '#ffffff' },
            jsPDF: { unit: 'mm', format: 'a4', orientation: 'portrait', compress: true },
            pagebreak: { mode: ['css', 'legacy'], avoid: ['tr', '.kpi', '.benefit-row', '.wait-row', '.frow', '.sig-grid', '.header'] },
          }));
          const uri = await win.html2pdf().set(opciones).from(cont).outputPdf('datauristring');
          clearTimeout(vence); limpiar();
          resolve(String(uri).split(',')[1]);
        } catch (e) {
          clearTimeout(vence); limpiar();
          reject(new Error('No se pudo generar el PDF: ' + (e && e.message || e)));
        }
      };
      if (win.html2pdf) return generar();
      const sc = doc.createElement('script');
      sc.src = HTML2PDF_SRC;
      sc.onload = generar;
      sc.onerror = () => { clearTimeout(vence); limpiar(); reject(new Error('No se pudo cargar el generador de PDF. Verifique su conexión.')); };
      doc.head.appendChild(sc);
    };
    ifr.srcdoc = html;
    document.body.appendChild(ifr);
  });
}

const IMPRIMIR = '<script>setTimeout(function(){window.print()},500);<\/script>';

const DOC_CSS = `
*{box-sizing:border-box;margin:0;padding:0}
body{font-family:Arial,sans-serif;color:#1a1a1a;background:white;padding:18px;font-size:12px}
@page{size:A4;margin:11mm 13mm}
@media print{body{padding:0}.no-print{display:none!important}}
.header{display:flex;align-items:center;border-bottom:4px solid #F2A020;margin-bottom:10px;padding-bottom:12px}
.header-logo{padding-right:18px;border-right:2px solid #eee}
.header-logo img{height:54px;width:auto}
.header-title{padding:0 20px;flex:1}
.header-title h1{font-size:20px;color:#2D5750;font-weight:700;margin-bottom:3px}
.header-title p{font-size:10px;color:#777;text-transform:uppercase;letter-spacing:.1em}
.header-title p.s{text-transform:none;letter-spacing:0;color:#555;margin-top:3px}
.header-meta{text-align:right;font-size:11px;color:#555}
.header-meta strong{display:block;font-size:13px;color:#2D5750}
.comerc{background:#F4F7F6;border-left:3px solid #2BAA8A;padding:7px 12px;font-size:10.5px;color:#444;margin-bottom:14px;border-radius:0 6px 6px 0}
.section{margin-bottom:14px}
.section-title{font-size:9px;font-weight:700;letter-spacing:.14em;text-transform:uppercase;color:white;background:#2D5750;padding:5px 12px;border-radius:4px;display:inline-block;margin-bottom:9px}
.kpi-grid{display:flex;gap:9px;flex-wrap:wrap;margin-bottom:12px}
.kpi{flex:1;min-width:104px;text-align:center;padding:10px 8px;background:#F4F7F6;border-radius:8px;border:1px solid #ddd}
.kpi-lbl{font-size:9px;font-weight:700;text-transform:uppercase;letter-spacing:.08em;color:#777;margin-bottom:4px}
.kpi-val{font-size:18px;font-weight:900;color:#2D5750;font-family:Arial Black,sans-serif}
.kpi-val.orange{color:#B4610A}
.kpi-val.sm{font-size:12.5px}
.pagos-grid{display:flex;gap:8px;flex-wrap:wrap;margin-bottom:12px}
.pago{flex:1;min-width:120px;text-align:center;padding:10px 8px;border:1px solid #ddd;border-radius:8px;background:#fafafa}
.pago.act{border:2px solid #2D5750;background:#E6F7F3}
.pago .l{font-size:9px;font-weight:700;text-transform:uppercase;letter-spacing:.08em;color:#777;margin-bottom:3px}
.pago.act .l{color:#2D5750}
.pago .m{font-size:18px;font-weight:900;color:#2D5750;font-family:Arial Black,sans-serif}
.pago .s{font-size:9px;color:#888;margin-top:2px}
table{width:100%;border-collapse:collapse;font-size:11.5px}
th{background:#2D5750;color:white;padding:7px 10px;text-align:left;font-size:9.5px;text-transform:uppercase;letter-spacing:.08em}
td{padding:6px 10px;border-bottom:1px solid #eee;vertical-align:middle}
td.k{width:30%;font-weight:700;color:#555}
.benefit-row{display:flex;align-items:center;gap:10px;padding:7px 12px;border-bottom:1px solid #eee}
.benefit-label{flex:1;font-size:11.5px}
.benefit-label small{display:block;color:#777;font-size:10px;margin-top:1px}
.benefit-val{font-size:14px;font-weight:900;color:#2D5750;font-family:Arial Black,sans-serif;white-space:nowrap}
.wait-row{display:flex;align-items:flex-start;gap:10px;padding:6px 0;border-bottom:1px solid #eee;font-size:11.5px}
.nota{background:#F4F7F6;border-left:3px solid #2BAA8A;padding:9px 13px;border-radius:0 6px 6px 0;font-size:10.5px;color:#444;margin-bottom:12px}
.footer{margin-top:16px;padding-top:10px;border-top:2px solid #2D5750;display:flex;justify-content:space-between;gap:12px;font-size:9.5px;color:#777;flex-wrap:wrap}
.btn-print{background:#2D5750;color:white;border:none;padding:12px 32px;border-radius:8px;font-size:14px;font-weight:700;cursor:pointer;margin:6px auto 16px;display:block}
.fl{display:grid;grid-template-columns:1fr 1fr;gap:5px 14px;margin-bottom:8px}
.frow{display:flex;gap:6px;align-items:baseline;padding:4px 0;border-bottom:1px solid #f0f0f0}
.flbl{font-size:9.5px;font-weight:700;text-transform:uppercase;letter-spacing:.06em;color:#777;min-width:108px;flex-shrink:0}
.fval{font-size:11.5px;color:#1a1a1a;flex:1;border-bottom:1px solid #ccc;min-height:16px;padding-bottom:1px}
h2{font-size:10px;font-weight:700;letter-spacing:.14em;text-transform:uppercase;color:white;background:#2D5750;padding:5px 12px;border-radius:4px;display:inline-block;margin:12px 0 8px}
.sig-grid{display:grid;grid-template-columns:repeat(4,1fr);gap:12px;margin-top:6px}
.sig-box{text-align:center}
.sig-area{height:58px;border:1.5px dashed #ccc;border-radius:6px;background:#fafafa;margin-bottom:6px}
.sig-lbl{font-size:9px;font-weight:700;color:#2D5750}
.yn td{padding:6px 10px;border-bottom:1px solid #eee}
`;

function cabeceraDoc(titulo, subtitulo, derecha) {
  const P = LD.cfg.proveedor;
  return `<div class="header">
    <div class="header-logo"><img src="${LOGO_URL}" alt="Previsión Familiar"></div>
    <div class="header-title">
      <h1>Previsión Familiar</h1>
      <p>${titulo}</p>
      <p class="s">${esc(P.nombre)} · RIF: ${esc(P.rif)}</p>
    </div>
    <div class="header-meta">${derecha}</div>
  </div>
  <div class="comerc">Comercializa: <strong>${esc(LD.cfg.comercializador)}</strong> · ${subtitulo}</div>`;
}

function pieDoc(izq, der) {
  const P = LD.cfg.proveedor;
  return `<div class="footer">
    <span>${izq}</span><span>${der}</span>
    <span style="flex:1 1 100%">${esc(P.direccion)} · ${esc(P.telefonos)} · ${esc(P.web)} · ${esc(P.instagram)}</span>
  </div>`;
}

/* ═══════════════ COTIZACIÓN ═══════════════
   c = { qnum, fecha, agente, planKey, mod, planNombre, cov, pagoKey, prima, titular, ppl } */
function docCotizacion(c, imprimir) {
  const cfg = LD.cfg;
  const plan = cfg.planes[c.planKey];
  const precio = plan.modalidades[c.mod].precios[c.cov];
  const titNombre = [c.titular.nombres, c.titular.apellidos].filter(Boolean).join(' ') || '—';

  const pagos = Object.keys(cfg.pagos).map((k) => {
    const info = cfg.pagos[k];
    return `<div class="pago${k === c.pagoKey ? ' act' : ''}"><div class="l">${esc(info.label)}</div><div class="m">${esc(fmt$(precio[k]))}</div><div class="s">${esc(info.sub)}</div></div>`;
  }).join('');

  const personas = c.ppl.map((p) =>
    `<tr><td>${esc((p.name || '').trim() || p.rel)}</td><td>${esc(p.rel)}</td><td style="text-align:center">${p.sex === 'M' ? 'M' : 'F'}</td><td style="text-align:center">${p.age !== null && p.age !== undefined ? esc(p.age) + ' años' : '—'}</td></tr>`).join('');

  const servicios = cfg.serviciosFunerarios.map((s) =>
    `<div class="benefit-row"><span class="benefit-label"><strong>${esc(s.titulo)}</strong><small>${esc(s.detalle)}</small></span></div>`).join('');

  const salud = plan.beneficiosSalud.length
    ? plan.beneficiosSalud.map((b) =>
      `<div class="benefit-row"><span class="benefit-label"><strong>${esc(b.titulo)}</strong><small>${esc(b.detalle)}</small></span><span class="benefit-val">${esc(b.valor)}</span></div>`).join('')
    : '<div class="benefit-row"><span class="benefit-label">Este plan no incluye beneficios de salud adicionales. Compare con ${esc(cfg.planes.premium.nombre)} y ${esc(cfg.planes.especial.nombre)}.</span></div>';

  const carencias = cfg.carencias.map((w) =>
    `<div class="wait-row"><span>${w.inmediata ? '✅' : '⏳'}</span><span><strong>${esc(w.plazo)}</strong> — ${esc(w.concepto)}. ${esc(w.detalle)}</span></div>`).join('');

  const maxPor = {};
  cfg.parentescos.forEach((p) => { (maxPor[p.maxAge] = maxPor[p.maxAge] || []).push(p.rel); });
  const condiciones = c.mod === 'grupo'
    ? `<div class="wait-row"><span>•</span><span>Hasta <strong>${cfg.maxPersonas} personas</strong> afiliables, incluido el titular. Sin límite de permanencia.</span></div>
       <div class="wait-row"><span>•</span><span>Titular, cónyuge, padres y suegros (máx. ${cfg.maxFiliatorios} en total): hasta <strong>85 años</strong>.</span></div>
       <div class="wait-row"><span>•</span><span>Hijos y hermanos: hasta <strong>40 años</strong> · Nietos: hasta <strong>18 años</strong>.</span></div>`
    : `<div class="wait-row"><span>•</span><span>Modalidad Individual: solo el <strong>Titular</strong>, hasta <strong>85 años</strong>.</span></div>`;

  return `<!DOCTYPE html><html lang="es"><head><meta charset="UTF-8">
<title>Cotización PF — ${esc(c.qnum)}</title>
<link rel="icon" type="image/png" href="${FAVICON_URL}">
<style>${DOC_CSS}</style></head><body>
<div class="no-print"><button class="btn-print" onclick="window.print()">🖨 Imprimir / Guardar como PDF</button></div>
${cabeceraDoc('Cotización de Plan Contratado · Planes Platinum Líder', 'Tarifa vigente: ' + esc(cfg.version),
    `<strong>${esc(c.qnum)}</strong>${esc(c.fecha)}<br>Válida ${cfg.validezDiasHabiles} días hábiles`)}

<div class="section">
  <div class="section-title">Resumen del Plan</div>
  <div class="kpi-grid">
    <div class="kpi"><div class="kpi-lbl">Plan</div><div class="kpi-val sm">${esc(plan.nombre)}</div></div>
    <div class="kpi"><div class="kpi-lbl">Modalidad</div><div class="kpi-val sm">${esc(plan.modalidades[c.mod].nombre)}</div></div>
    <div class="kpi"><div class="kpi-lbl">Cobertura</div><div class="kpi-val">$${esc(fmtMonto(c.cov))}</div></div>
    <div class="kpi"><div class="kpi-lbl">Forma de Pago</div><div class="kpi-val sm">${esc(cfg.pagos[c.pagoKey].label)}</div></div>
    <div class="kpi"><div class="kpi-lbl">Costo Seleccionado</div><div class="kpi-val orange">$${esc(fmtMonto(c.prima))}</div></div>
    <div class="kpi"><div class="kpi-lbl">Agente</div><div class="kpi-val sm">${esc(c.agente || '—')}</div></div>
  </div>
</div>

<div class="section">
  <div class="section-title">Formas de Pago</div>
  <div class="pagos-grid">${pagos}</div>
</div>

<div class="section">
  <div class="section-title">Datos del Titular</div>
  <table>
    <tr><td class="k">Nombre completo</td><td>${esc(titNombre)}</td><td class="k">Cédula</td><td>${esc(c.titular.cedula || '—')}</td></tr>
    <tr><td class="k">Teléfono</td><td>${esc(c.titular.telefono || '—')}</td><td class="k">Correo</td><td>${esc(c.titular.email || '—')}</td></tr>
  </table>
</div>

<div class="section">
  <div class="section-title">Afiliados</div>
  <table><thead><tr><th>Nombre</th><th>Parentesco</th><th>Sexo</th><th>Edad</th></tr></thead><tbody>${personas}</tbody></table>
</div>

<div class="section">
  <div class="section-title">Beneficios del Titular · sin costo adicional</div>
  <div class="benefit-row"><span class="benefit-label"><strong>Muerte Accidental</strong><small>Indemnización inmediata por fallecimiento accidental.</small></span><span class="benefit-val">$${esc(fmtMonto(cfg.titular.muerteAccidental))}</span></div>
  <div class="benefit-row"><span class="benefit-label"><strong>Invalidez Total y Permanente</strong><small>Protección financiera directa.</small></span><span class="benefit-val">$${esc(fmtMonto(cfg.titular.invalidez))}</span></div>
</div>

<div class="section">
  <div class="section-title">Asistencia Funeraria Integral · cobertura hasta $${esc(fmtMonto(c.cov))}</div>
  ${servicios}
</div>

<div class="section">
  <div class="section-title">Beneficios de Salud del Grupo Familiar</div>
  ${salud}
  <div style="font-size:10px;color:#777;padding:6px 12px">Los beneficios adicionales del grupo familiar aplican según la modalidad contratada.</div>
</div>

<div class="section">
  <div class="section-title">Plazos y Períodos de Carencia</div>
  ${carencias}
</div>

<div class="section">
  <div class="section-title">Condiciones de Afiliación</div>
  ${condiciones}
</div>

<div class="nota">Esta cotización es de carácter referencial y no constituye un contrato. Los valores pueden ajustarse según evaluación al momento de la contratación. Tarifa vigente: ${esc(cfg.version)}. Esta tarifa solo puede ser comercializada por la ${esc(cfg.comercializador)}.</div>

${pieDoc(esc(cfg.proveedor.nombre) + ' · RIF: ' + esc(cfg.proveedor.rif), 'N° ' + esc(c.qnum) + ' · ' + esc(c.fecha))}
${imprimir ? IMPRIMIR : ''}
</body></html>`;
}

/* ═══════════════ PLANILLA DE EMISIÓN ═══════════════
   d = lo que devuelve leerPlanilla() */
function docPlanilla(d, imprimir) {
  const cfg = LD.cfg;
  const plan = cfg.planes[d.planKey];
  const yn = (v) => (v === 'S' ? '<span style="color:#166534;font-weight:700">Sí</span>' : '<span style="color:#991B1B;font-weight:700">No</span>');
  const T = d.tomador;

  const grupo = d.grupo.filter((r) => r.nom || r.par).map((r, i) => `<tr>
      <td style="text-align:center;font-weight:700;color:#2D5750;background:#f8f8f8">${i + 1}</td>
      <td>${esc(r.par)}</td><td>${esc(r.nom)}</td><td>${esc(r.ci)}</td><td>${esc(r.fnac)}</td>
      <td style="text-align:center">${esc(r.edad)}</td><td style="text-align:center">${esc(r.sex)}</td></tr>`).join('');

  const benef = d.beneficiarios.filter((b) => b.nom || b.ci).map((b) => `<tr><td>${esc(b.nom)}</td><td>${esc(b.ci)}</td><td>${esc(b.par)}</td><td>${esc(b.tel)}</td><td style="text-align:center">${esc(b.pct)}</td></tr>`).join('')
    || '<tr><td colspan="5" style="color:#aaa;text-align:center">—</td></tr>';

  const salud = d.salud.detalle.filter((r) => r.nom || r.enf).map((r) => `<tr><td>${esc(r.nom)}</td><td>${esc(r.enf)}</td></tr>`).join('')
    || '<tr><td colspan="2" style="color:#aaa;text-align:center">—</td></tr>';

  const beneSalud = plan.beneficiosSalud.length
    ? plan.beneficiosSalud.map((b) => `<tr><td>${esc(b.titulo)}</td><td style="text-align:center">✅</td><td style="text-align:center;font-weight:700">${esc(b.valor)}</td></tr>`).join('')
    : '<tr><td colspan="3" style="color:#777">Este plan no incluye beneficios de salud adicionales.</td></tr>';

  return `<!DOCTYPE html><html lang="es"><head><meta charset="UTF-8">
<title>Planilla Emisión — ${esc(d.nro)}</title>
<link rel="icon" type="image/png" href="${FAVICON_URL}">
<style>${DOC_CSS}</style></head><body>
<div class="no-print"><button class="btn-print" onclick="window.print()">🖨 Imprimir / Guardar como PDF</button></div>
${cabeceraDoc('Solicitud de Plan Contratado · Planes Platinum Líder', 'Accidentes personales y servicio funerario · Tarifa vigente: ' + esc(cfg.version),
    `<strong>${esc(d.nro)}</strong>${esc(d.fecha)}<br>${esc(d.tipoSol)}`)}

<h2>1. Datos del Plan Contratado</h2>
<div class="fl">
  <div class="frow"><span class="flbl">Plan</span><span class="fval">${esc(d.plan)}</span></div>
  <div class="frow"><span class="flbl">Cobertura (USD)</span><span class="fval">$${esc(fmtMonto(d.cobertura))}</span></div>
  <div class="frow"><span class="flbl">Vigencia desde</span><span class="fval">${esc(d.vigDesde)}</span></div>
  <div class="frow"><span class="flbl">Vigencia hasta</span><span class="fval">${esc(d.vigHasta)}</span></div>
  <div class="frow"><span class="flbl">Frecuencia de pago</span><span class="fval">${esc(cfg.pagos[d.freq].label)}</span></div>
  <div class="frow"><span class="flbl">Costo anual (USD)</span><span class="fval">$${esc(fmtMonto(d.prima))}</span></div>
  <div class="frow"><span class="flbl">Cuota ${esc(cfg.pagos[d.freq].label.toLowerCase())} (USD)</span><span class="fval">$${esc(fmtMonto(d.cuota))}</span></div>
  <div class="frow"><span class="flbl">N° de contrato</span><span class="fval">${esc(d.nContrato)}</span></div>
  <div class="frow"><span class="flbl">Agente / Asesor</span><span class="fval">${esc(d.agente)}</span></div>
</div>

<h2>2. Datos del Tomador</h2>
<div class="fl">
  <div class="frow"><span class="flbl">Apellidos y Nombres</span><span class="fval">${esc(T.nombre)}</span></div>
  <div class="frow"><span class="flbl">C.I. / Pasaporte</span><span class="fval">${esc(T.ci)}</span></div>
  <div class="frow"><span class="flbl">Estado Civil</span><span class="fval">${esc(T.ecivil)}</span></div>
  <div class="frow"><span class="flbl">Nacionalidad</span><span class="fval">${esc(T.nac)}</span></div>
  <div class="frow"><span class="flbl">F. Nacimiento</span><span class="fval">${esc(T.fnac)}</span></div>
  <div class="frow"><span class="flbl">Edad</span><span class="fval">${esc(T.edad)}</span></div>
  <div class="frow"><span class="flbl">Teléfono</span><span class="fval">${esc(T.tel)}</span></div>
  <div class="frow"><span class="flbl">Correo</span><span class="fval">${esc(T.email)}</span></div>
  <div class="frow"><span class="flbl">Profesión</span><span class="fval">${esc(T.prof)}</span></div>
  <div class="frow"><span class="flbl">Ingreso Anual</span><span class="fval">${esc(T.ingreso)}</span></div>
  <div class="frow" style="grid-column:span 2"><span class="flbl">Dirección</span><span class="fval">${esc(T.dir)}</span></div>
  <div class="frow"><span class="flbl">Estado</span><span class="fval">${esc(T.estado)}</span></div>
  <div class="frow"><span class="flbl">Municipio</span><span class="fval">${esc(T.muni)}</span></div>
  <div class="frow"><span class="flbl">Tomador = Titular</span><span class="fval">${esc(T.esTitular)}</span></div>
</div>

<h2>3. Grupo Familiar</h2>
<table>
  <thead><tr><th style="width:28px">#</th><th>Parentesco</th><th>Apellidos y Nombres</th><th>C.I.</th><th>F. Nacimiento</th><th>Edad</th><th>Sexo</th></tr></thead>
  <tbody>${grupo}</tbody>
</table>

<h2>4. Beneficios del Plan Contratado</h2>
<table>
  <thead><tr><th>Beneficio</th><th style="width:40px;text-align:center">✓</th><th style="width:120px;text-align:center">Monto / Alcance</th></tr></thead>
  <tbody>
    <tr><td>Asistencia Funeraria Integral — ${esc(d.plan)}</td><td style="text-align:center">✅</td><td style="text-align:center;font-weight:700">Hasta $${esc(fmtMonto(d.cobertura))}</td></tr>
    <tr><td>Muerte Accidental (solo Titular)</td><td style="text-align:center">✅</td><td style="text-align:center;font-weight:700">$${esc(fmtMonto(cfg.titular.muerteAccidental))}</td></tr>
    <tr><td>Invalidez Total y Permanente (solo Titular)</td><td style="text-align:center">✅</td><td style="text-align:center;font-weight:700">$${esc(fmtMonto(cfg.titular.invalidez))}</td></tr>
    ${beneSalud}
  </tbody>
</table>
<div class="cov" style="font-size:10px;color:#777;margin:-4px 0 8px">Los beneficios adicionales del grupo familiar aplican según la modalidad contratada.</div>
<table>
  <thead><tr><th colspan="5">Beneficiarios en caso de fallecimiento del Titular</th></tr><tr><th>Apellidos y Nombres</th><th>C.I.</th><th>Parentesco</th><th>Teléfono</th><th style="width:40px">%</th></tr></thead>
  <tbody>${benef}</tbody>
</table>

<h2>5. Declaración de Salud</h2>
<table class="yn">
  <tbody>
    <tr><td>1. ¿Se encuentra usted y su grupo familiar en buen estado de salud?</td><td style="width:60px;text-align:center">${yn(d.salud.s1)}</td></tr>
    <tr><td>2. ¿Estuvo en Control médico u Hospitalizado por Tratamiento o Intervención Quirúrgica en los últimos cinco (5) años?</td><td style="text-align:center">${yn(d.salud.s2)}</td></tr>
    <tr><td>3. ¿Padece de alguna Enfermedad o Afección?</td><td style="text-align:center">${yn(d.salud.s3)}</td></tr>
  </tbody>
</table>
<table style="margin-top:8px">
  <thead><tr><th style="width:35%">Nombre y Apellido</th><th>Enfermedad o Afección</th></tr></thead>
  <tbody>${salud}</tbody>
</table>

<h2>6. Forma de Pago</h2>
<div class="fl">
  <div class="frow"><span class="flbl">Instrumento</span><span class="fval">${esc(d.pago.instrumento)}</span></div>
  <div class="frow"><span class="flbl">Banco</span><span class="fval">${esc(d.pago.banco)}</span></div>
  <div class="frow"><span class="flbl">N° Referencia</span><span class="fval">${esc(d.pago.ref)}</span></div>
</div>

<h2>7. Intermediario</h2>
<div class="fl">
  <div class="frow" style="grid-column:span 2"><span class="flbl">Comercializa</span><span class="fval">${esc(cfg.comercializador)}</span></div>
  <div class="frow"><span class="flbl">Asesor</span><span class="fval">${esc(d.intermediario.nombre)}</span></div>
  <div class="frow"><span class="flbl">Código</span><span class="fval">${esc(d.intermediario.codigo)}</span></div>
  <div class="frow"><span class="flbl">% Participación</span><span class="fval">${esc(d.intermediario.pct)}</span></div>
</div>

<h2>8. Declaración</h2>
<p style="font-size:10.5px;line-height:1.6;text-align:justify;margin-bottom:8px">
  Yo, <strong>${esc(d.declaracion.nombre)}</strong>, en mi carácter de solicitante del plan contratado o en representación de este, declaro que la información aquí suministrada es exacta, sin omisión alguna de detalle, hecho o circunstancia con el propósito de aminorar el riesgo, en el entendido que esta servirá de base a <strong>Previsión Familiar</strong> para la emisión del contrato y el cobro del costo anual. Asimismo, doy fe que el dinero utilizado para el pago proviene de una fuente lícita, no teniendo relación alguna con dinero, capitales, bienes o valores producto de actividades o acciones derivadas de operaciones ilícitas.
</p>
<p style="font-size:10.5px;margin-bottom:12px">Fechado en <strong>${esc(d.declaracion.ciudad)}</strong>, el <strong>${esc(d.declaracion.dia)}</strong> de <strong>${esc(d.declaracion.mes)}</strong> de <strong>${esc(d.declaracion.anio)}</strong>.</p>

<h2>9. Firmas</h2>
<div class="sig-grid">
  <div class="sig-box"><div class="sig-area"></div><div class="sig-lbl">Firma y Huella del Tomador</div><div style="font-size:9px;color:#777">C.I.: ${esc(T.ci)}</div></div>
  <div class="sig-box"><div class="sig-area"></div><div class="sig-lbl">Firma del Asesor</div><div style="font-size:9px;color:#777">Código: ${esc(d.intermediario.codigo)}</div></div>
  <div class="sig-box"><div class="sig-area"></div><div class="sig-lbl">Sello Asoc. Coop. Líder</div><div style="font-size:9px;color:#777">Fecha: _____________</div></div>
  <div class="sig-box"><div class="sig-area"></div><div class="sig-lbl">Sello de Previsión Familiar</div><div style="font-size:9px;color:#777">Fecha: _____________</div></div>
</div>

<h2>10. Decisión del Suscriptor</h2>
<div class="fl">
  <div class="frow"><span class="flbl">Aceptable</span><span class="fval">${esc(d.decision.acep)}</span></div>
  <div class="frow"><span class="flbl">Plazos de espera</span><span class="fval">${esc(d.decision.esp)}</span></div>
  <div class="frow"><span class="flbl">Excl. temporales</span><span class="fval">${esc(d.decision.ext)}</span></div>
  <div class="frow"><span class="flbl">Excl. permanentes</span><span class="fval">${esc(d.decision.exp)}</span></div>
  <div class="frow" style="grid-column:span 2"><span class="flbl">Condiciones especiales</span><span class="fval">${esc(d.decision.cond)}</span></div>
</div>

${pieDoc(esc(cfg.proveedor.nombre) + ' · RIF: ' + esc(cfg.proveedor.rif) + ' · Planes Platinum Líder © 2026', 'N° Solicitud: ' + esc(d.nro))}
${imprimir ? IMPRIMIR : ''}
</body></html>`;
}

/* ═══════════════ CUERPOS DE CORREO ═══════════════ */
const CELDA_K = 'padding:9px 14px;border:1px solid #DDD;font-weight:700;color:#2D5750;width:40%';
const CELDA_V = 'padding:9px 14px;border:1px solid #DDD';

function marcoCorreo(subtitulo, cuerpo) {
  return `<div style="font-family:Arial,sans-serif;max-width:600px;margin:0 auto;color:#1a1a1a">
  <div style="background:#2D5750;padding:22px 28px;border-bottom:4px solid #F2A020">
    <h1 style="font-family:Georgia,serif;color:white;margin:0;font-size:22px">Previsión Familiar</h1>
    <p style="color:rgba(255,255,255,.75);margin:4px 0 0;font-size:12px;letter-spacing:.1em;text-transform:uppercase">${subtitulo}</p>
  </div>
  <div style="padding:22px 28px;background:white">${cuerpo}</div>
  <div style="background:#2D5750;padding:12px 28px;text-align:center">
    <p style="color:rgba(255,255,255,.7);font-size:11px;margin:0">Previsión Familiar · Planes Platinum Líder © 2026 · Comercializa: ${esc(LD.cfg.comercializador)}</p>
  </div>
</div>`;
}

function correoCotizacionHtml(c, extra) {
  const cfg = LD.cfg;
  const titNombre = [c.titular.nombres, c.titular.apellidos].filter(Boolean).join(' ') || 'Cliente';
  const pagoInfo = cfg.pagos[c.pagoKey];
  const filas = [
    ['N° de Cotización', esc(c.qnum)],
    ['Plan', esc(c.planNombre)],
    ['Cobertura', '$ ' + esc(fmtMonto(c.cov)) + ' USD'],
    ['Costo', '<strong style="font-size:16px;color:#B4610A">' + esc(fmt$(c.prima)) + '</strong>'],
    ['Forma de Pago', esc(pagoInfo.label) + ' — ' + esc(pagoInfo.sub)],
    ['Asesor', esc(c.agente || 'Previsión Familiar')],
  ].map((f, i) => `<tr${i % 2 === 0 ? ' style="background:#F4F7F6"' : ''}><td style="${CELDA_K}">${f[0]}</td><td style="${CELDA_V}">${f[1]}</td></tr>`).join('');
  return marcoCorreo('Cotización de Plan Contratado', `
    <p>Estimado/a <strong>${esc(titNombre)}</strong>,</p>
    <p style="color:#444;font-size:14px">Adjunto encontrará su cotización completa en PDF. A continuación, el resumen:</p>
    <table style="width:100%;border-collapse:collapse;margin:16px 0;font-size:14px">${filas}</table>
    ${extra ? '<p style="font-size:14px;background:#F0F7F6;padding:12px 16px;border-left:3px solid #2BAA8A;border-radius:4px">' + esc(extra).replace(/\n/g, '<br>') + '</p>' : ''}
    <p style="font-size:12px;color:#777;margin-top:24px;padding-top:16px;border-top:1px solid #eee">
      Esta cotización es de carácter referencial y no constituye un contrato. Los valores pueden ajustarse según evaluación al momento de la contratación. Tarifa vigente: ${esc(cfg.version)}.
    </p>`);
}

function correoEmisionHtml(d) {
  const cfg = LD.cfg;
  const filas = [
    ['N° Solicitud', esc(d.nro)],
    ['Tomador', '<strong>' + esc(d.tomador.nombre) + '</strong>'],
    ['Cédula', esc(d.tomador.ci || 'N/D')],
    ['Teléfono', esc(d.tomador.tel || 'N/D')],
    ['Email Tomador', esc(d.tomador.email || 'N/D')],
    ['Plan', esc(d.plan)],
    ['Cobertura', '$ ' + esc(fmtMonto(d.cobertura)) + ' USD'],
    ['Costo Anual', '<strong style="font-size:16px;color:#B4610A">$ ' + esc(fmtMonto(d.prima)) + ' USD</strong>'],
    ['Frecuencia de Pago', esc(cfg.pagos[d.freq].label) + ' ($ ' + esc(fmtMonto(d.cuota)) + ')'],
    ['Asesor', esc(d.agente || d.intermediario.nombre || 'N/D')],
    ['Vigencia', esc(d.vigDesde) + ' al ' + esc(d.vigHasta)],
  ].map((f, i) => `<tr${i % 2 === 0 ? ' style="background:#F4F7F6"' : ''}><td style="${CELDA_K}">${f[0]}</td><td style="${CELDA_V}">${f[1]}</td></tr>`).join('');
  return marcoCorreo('Solicitud de Emisión de Plan Contratado', `
    <p style="font-size:15px">Nueva solicitud de emisión recibida desde el <strong>Cotizador Líder</strong>. La planilla completa va adjunta en PDF.</p>
    <table style="width:100%;border-collapse:collapse;margin:14px 0;font-size:14px">${filas}</table>
    <p style="font-size:12px;color:#777;margin-top:20px;padding-top:14px;border-top:1px solid #eee">
      Solicitud enviada automáticamente por el sistema. Asesor responsable: <strong>${esc(d.agente || d.intermediario.nombre || 'N/D')}</strong> · Comercializa: ${esc(cfg.comercializador)}.<br>
      Puede responder a este correo: la respuesta llegará directamente al asesor.
    </p>`);
}
