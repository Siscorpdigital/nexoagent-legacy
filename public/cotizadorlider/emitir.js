/* ═══════════════════════════════════════════════════════════════════
   Cotizador Líder — Emitir (planilla), Por emitir y Emisiones.
   ═══════════════════════════════════════════════════════════════════ */
'use strict';

let plCotizacionId = null;   // cotización de la que viene la planilla (si viene de una)

/* ───────────── Selección de plan en la planilla ───────────── */
function plCombos() {
  const out = [];
  Object.keys(LD.cfg.planes).forEach((pk) => {
    ['individual', 'grupo'].forEach((m) => out.push({ valor: pk + '|' + m, nombre: nombreCombo(pk, m) }));
  });
  return out;
}
function plSeleccion() {
  const v = $('pl-plan').value;
  if (!v) return null;
  const [planKey, mod] = v.split('|');
  const cfg = LD.cfg.planes[planKey];
  return cfg && cfg.modalidades[mod] ? { planKey, mod, plan: cfg, modCfg: cfg.modalidades[mod] } : null;
}
function plFreq() { const r = document.querySelector('input[name=freq]:checked'); return r ? r.value : 'anual'; }

function plPlanChange() {
  const s = plSeleccion();
  const selCob = $('pl-cobertura');
  if (!s) { selCob.innerHTML = ''; }
  else {
    const actual = Number(selCob.value);
    selCob.innerHTML = s.modCfg.coberturas.map((c) => '<option value="' + c + '">$ ' + esc(fmtMonto(c)) + '</option>').join('');
    selCob.value = s.modCfg.coberturas.includes(actual) ? actual : (s.modCfg.coberturas.includes(2000) ? 2000 : s.modCfg.coberturas[0]);
  }
  plRenderGrupo(plLeerGrupo());
  plCostos();
}

function plCostos() {
  const s = plSeleccion();
  let anual = '', cuota = '';
  if (s) {
    const p = s.modCfg.precios[Number($('pl-cobertura').value)];
    if (p) { anual = fmtMonto(p.anual); cuota = fmtMonto(p[plFreq()]); }
  }
  $('pl-prima').value = anual;
  $('pl-cuota').value = cuota;
  const fq = plFreq();
  $('lbl-cuota').textContent = fq === 'anual' ? 'Pago Único Anual (USD)' : 'Cuota ' + LD.cfg.pagos[fq].label + ' (USD)';
  plBeneficios();
}

function plBeneficios() {
  const s = plSeleccion();
  const cfg = LD.cfg;
  $('pl-ben-plan').textContent = s ? nombreCombo(s.planKey, s.mod) : '—';
  $('pl-ben-cov').textContent = s && $('pl-cobertura').value ? '$ ' + fmtMonto(Number($('pl-cobertura').value)) : '—';
  $('pl-ben-servicios').innerHTML = cfg.serviciosFunerarios.map((x) => '<strong>' + esc(x.titulo) + ':</strong> ' + esc(x.detalle)).join('<br>');
  $('pl-ben-titular').innerHTML =
    '<div class="pl-ben-fijo"><span>Muerte Accidental <span class="pl-ben-nota">Solo Titular</span></span><b>$ ' + esc(fmtMonto(cfg.titular.muerteAccidental)) + '</b></div>' +
    '<div class="pl-ben-fijo"><span>Invalidez Total y Permanente <span class="pl-ben-nota">Solo Titular</span></span><b>$ ' + esc(fmtMonto(cfg.titular.invalidez)) + '</b></div>';
  const salud = s ? s.plan.beneficiosSalud : [];
  $('pl-ben-salud').innerHTML = !s
    ? '<div class="pl-ben-fijo"><span style="color:var(--muted)">Seleccione un plan</span></div>'
    : salud.length
      ? salud.map((b) => '<div class="pl-ben-fijo"><span>' + esc(b.titulo) + '</span><b>' + esc(b.valor) + '</b></div>').join('')
      : '<div class="pl-ben-fijo"><span style="color:var(--muted)">Este plan no incluye beneficios de salud adicionales.</span></div>';
}

function plVigencia() {
  const d = $('pl-vig-desde').value;
  if (d.length !== 10 || $('pl-vig-hasta').value) return;
  const iso = pfDmyToIso(d);
  if (!iso) return;
  const f = new Date(iso + 'T12:00:00');
  if (isNaN(f.getTime())) return;
  f.setFullYear(f.getFullYear() + 1);
  f.setDate(f.getDate() - 1);          // un año exacto: del 15/01/2027 al 14/01/2028
  $('pl-vig-hasta').value = pfIsoToDmy(f.toISOString().slice(0, 10));
}

function plEdadTomador() {
  const edad = pfCalcAgeFlexible($('pl-tom-fnac').value);
  $('pl-tom-edad').value = edad !== null ? edad : '';
  plSyncTitular();
}

/* ───────────── Grupo familiar ───────────── */
function plParOpts(sel, esTit) {
  const rels = esTit ? ['Titular'] : LD.cfg.parentescos.filter((p) => p.rel !== 'Titular').map((p) => p.rel);
  return rels.map((r) => '<option' + (r === sel ? ' selected' : '') + '>' + esc(r) + '</option>').join('');
}
function plFilaHtml(i, f) {
  const esTit = i === 0;
  return '<tr><td class="pl-td-num">' + (i + 1) + '</td>' +
    '<td><div class="pl-sel-wrap"><select class="pl-select pl-select-sm pl-par" aria-label="Parentesco de la persona ' + (i + 1) + '"' + (esTit ? ' disabled' : '') + ' onchange="plGrupoAlertas()">' + plParOpts(esTit ? 'Titular' : f.par, esTit) + '</select></div></td>' +
    '<td><input class="pl-input pl-nom" type="text" placeholder="Nombre completo" aria-label="Apellidos y nombres de la persona ' + (i + 1) + '" value="' + esc(f.nom || '') + '"></td>' +
    '<td><input class="pl-input pl-ci" type="text" placeholder="V-00.000.000" aria-label="Cédula de la persona ' + (i + 1) + '" value="' + esc(f.ci || '') + '"></td>' +
    '<td><div class="pf-date-wrap"><input class="pl-input pl-fnac" type="text" inputmode="numeric" placeholder="dd/mm/aaaa" maxlength="10" aria-label="Fecha de nacimiento de la persona ' + (i + 1) + '" value="' + esc(f.fnac || '') + '" oninput="plFmtDate(this)" onchange="plFnacChange(this)">' +
      '<button type="button" class="pf-cal-btn" title="Elegir en calendario" aria-label="Elegir la fecha en el calendario" onclick="pfOpenCalendar(this.previousElementSibling)">📅</button></div></td>' +
    '<td><input class="pl-input pl-age" type="text" readonly aria-label="Edad de la persona ' + (i + 1) + '" value="' + esc(f.edad == null ? '' : f.edad) + '" style="background:var(--cream);text-align:center"></td>' +
    '<td><div class="pl-sel-wrap"><select class="pl-select pl-select-sm pl-sex" aria-label="Sexo de la persona ' + (i + 1) + '"><option' + (f.sex === 'F' ? '' : ' selected') + '>M</option><option' + (f.sex === 'F' ? ' selected' : '') + '>F</option></select></div></td>' +
    '<td>' + (esTit ? '' : '<button type="button" class="bdel" title="Quitar" aria-label="Quitar a la persona ' + (i + 1) + '" onclick="plDelFamiliar(' + i + ')">×</button>') + '</td></tr>';
}
function plLeerGrupo() {
  return Array.from(document.querySelectorAll('#pl-grupo-tbody tr')).map((tr) => ({
    par: tr.querySelector('.pl-par').value, nom: tr.querySelector('.pl-nom').value, ci: tr.querySelector('.pl-ci').value,
    fnac: tr.querySelector('.pl-fnac').value, edad: tr.querySelector('.pl-age').value, sex: tr.querySelector('.pl-sex').value,
  }));
}
function plRenderGrupo(filas) {
  const s = plSeleccion();
  const max = s ? s.modCfg.maxPersonas : 1;
  filas = (filas || []).slice();
  if (!filas.length || filas[0].par !== 'Titular') filas.unshift({ par: 'Titular' });
  filas = filas.slice(0, max);
  $('pl-grupo-tbody').innerHTML = filas.map((f, i) => plFilaHtml(i, f)).join('');
  const grupo = !!s && s.mod === 'grupo';
  $('pl-add-fam').style.display = grupo && filas.length < max ? '' : 'none';
  $('pl-grupo-info').innerHTML = '<span class="ai">ℹ️</span><span>' + (!s ? 'Seleccione el plan para ver las condiciones de afiliación.'
    : grupo ? 'Hasta <strong>' + max + ' personas</strong>, titular incluido. Titular, cónyuge, padres y suegros hasta <strong>85 años</strong> (máx. ' + LD.cfg.maxFiliatorios + ' entre padres y suegros); hijos y hermanos hasta <strong>40</strong>; nietos hasta <strong>18</strong>.'
    : 'Modalidad <strong>Individual</strong>: solo el Titular, hasta <strong>85 años</strong>.') + '</span>';
  plGrupoAlertas();
}
function plAddFamiliar() {
  const filas = plLeerGrupo();
  const s = plSeleccion();
  if (!s || s.mod !== 'grupo') return;
  if (filas.length >= s.modCfg.maxPersonas) return;
  filas.push({ par: 'Cónyuge' });
  plRenderGrupo(filas);
}
function plDelFamiliar(i) {
  const filas = plLeerGrupo();
  filas.splice(i, 1);
  plRenderGrupo(filas);
}
function plFnacChange(el) {
  const tr = el.closest('tr');
  const edad = pfCalcAgeFlexible(el.value);
  tr.querySelector('.pl-age').value = edad !== null ? edad : '';
  plGrupoAlertas();
}
function plGrupoAlertas() {
  const box = $('pl-grupo-alertas');
  const msgs = [];
  const filas = plLeerGrupo();
  filas.forEach((f) => {
    const e = f.edad === '' ? null : Number(f.edad);
    if (e !== null && e > edadMax(f.par)) msgs.push('<strong>' + esc(f.nom || f.par) + '</strong>: ' + e + ' años supera el máximo de ' + edadMax(f.par) + ' años para «' + esc(f.par) + '».');
  });
  if (filas.filter((f) => esFiliatorio(f.par)).length > LD.cfg.maxFiliatorios) {
    msgs.push('Máximo ' + LD.cfg.maxFiliatorios + ' personas entre Padre, Madre, Suegro y Suegra.');
  }
  box.innerHTML = msgs.map((m) => '<div class="al err mt8"><span class="ai">⚠️</span><span>' + m + '</span></div>').join('');
  return msgs.length === 0;
}
/** Si el tomador es el titular, se copian sus datos a la primera fila (solo si está vacía). */
function plSyncTitular() {
  const tr = document.querySelector('#pl-grupo-tbody tr');
  const si = document.querySelector('input[name=tomAseg]:checked');
  if (!tr || !si || si.value !== 'Si') return;
  const poner = (sel, v) => { const el = tr.querySelector(sel); if (el && !el.value && v) el.value = v; };
  poner('.pl-nom', $('pl-tom-nombre').value.trim());
  poner('.pl-ci', $('pl-tom-ci').value.trim());
  poner('.pl-fnac', $('pl-tom-fnac').value.trim());
  poner('.pl-age', $('pl-tom-edad').value);
  plGrupoAlertas();
}

/* ───────────── Beneficiarios y salud (filas fijas) ───────────── */
function plConstruirFilasFijas() {
  const inp = (extra) => '<input class="pl-input" type="text" ' + (extra || '') + ' style="width:100%;box-sizing:border-box">';
  $('pl-benef-tbody').innerHTML = [0, 1, 2].map((i) =>
    '<tr><td>' + inp('aria-label="Beneficiario ' + (i + 1) + ': nombre" placeholder="' + (i === 0 ? 'Nombre completo' : '') + '"') + '</td>' +
    '<td>' + inp('aria-label="Beneficiario ' + (i + 1) + ': cédula" placeholder="' + (i === 0 ? 'V-00.000.000' : '') + '"') + '</td>' +
    '<td>' + inp('aria-label="Beneficiario ' + (i + 1) + ': parentesco" placeholder="' + (i === 0 ? 'Cónyuge' : '') + '"') + '</td>' +
    '<td>' + inp('aria-label="Beneficiario ' + (i + 1) + ': teléfono" placeholder="' + (i === 0 ? '0414-0000000' : '') + '"') + '</td>' +
    '<td><input class="pl-input pl-input-center" type="text" inputmode="numeric" aria-label="Beneficiario ' + (i + 1) + ': porcentaje" placeholder="' + (i === 0 ? '100' : '') + '" style="width:100%;box-sizing:border-box"></td></tr>').join('');
  $('pl-salud-tbody').innerHTML = [0, 1, 2, 3, 4, 5, 6].map((i) =>
    '<tr><td>' + inp('aria-label="Detalle de salud ' + (i + 1) + ': nombre"') + '</td><td>' + inp('aria-label="Detalle de salud ' + (i + 1) + ': enfermedad o afección"') + '</td></tr>').join('');
}

/* ───────────── Arranque y limpieza ───────────── */
function iniciarPlanilla() {
  $('pl-plan').innerHTML = '<option value="">Seleccione…</option>' + plCombos().map((c) => '<option value="' + c.valor + '">' + esc(c.nombre) + '</option>').join('');
  $('pl-comercializador').textContent = LD.cfg.comercializador;
  plConstruirFilasFijas();
  resetPlanilla();
}

function initPlanilla() {
  if (!LD.cfg) return;
  if (!$('pl-fecha').value) $('pl-fecha').value = hoyDmy();
  if (!$('pl-nro').value) $('pl-nro').value = 'LD-SOL-' + Date.now().toString(36).toUpperCase().slice(-6);
  $('pl-footer-nro').textContent = $('pl-nro').value;
  if (!$('pl-agente').value) $('pl-agente').value = LD.me.nombre;
  if (!$('pl-int-nombre').value) $('pl-int-nombre').value = LD.me.nombre;
  const d = new Date();
  if (!$('pl-decl-dia').value) $('pl-decl-dia').value = d.getDate();
  if (!$('pl-decl-mes').value) $('pl-decl-mes').value = d.toLocaleDateString('es-VE', { month: 'long' });
  if (!$('pl-decl-año').value) $('pl-decl-año').value = d.getFullYear();
}

function resetPlanilla() {
  const wrap = $('planillaForm');
  wrap.querySelectorAll('input[type=text], input[type=tel], input[type=email], textarea').forEach((el) => { if (!el.readOnly || el.id === 'pl-prima' || el.id === 'pl-cuota' || el.id === 'pl-tom-edad') el.value = ''; });
  wrap.querySelectorAll('select').forEach((el) => { if (el.id !== 'pl-plan') el.selectedIndex = 0; });
  $('pl-plan').value = '';
  $('pl-cobertura').innerHTML = '';
  wrap.querySelectorAll('input[type=radio]').forEach((el) => { el.checked = el.defaultChecked; });
  $('pl-int-pct').value = '100%';
  plCotizacionId = null;
  plRenderGrupo([]);
  plCostos();
  initPlanilla();
}

/* ───────────── Lectura y carga de la planilla ───────────── */
function leerPlanilla() {
  const s = plSeleccion();
  const v = (id) => ($(id) ? $(id).value.trim() : '');
  const radio = (n) => { const r = document.querySelector('input[name="' + n + '"]:checked'); return r ? r.value : ''; };
  const freq = plFreq();
  const precio = s ? s.modCfg.precios[Number($('pl-cobertura').value)] : null;
  return {
    nro: v('pl-nro'), fecha: v('pl-fecha'), tipoSol: radio('tipoSol'),
    planKey: s ? s.planKey : '', mod: s ? s.mod : '', plan: s ? nombreCombo(s.planKey, s.mod) : '',
    cobertura: s ? Number($('pl-cobertura').value) : 0, freq,
    prima: precio ? precio.anual : 0, cuota: precio ? precio[freq] : 0,
    vigDesde: v('pl-vig-desde'), vigHasta: v('pl-vig-hasta'), nContrato: v('pl-ncontrato'), agente: v('pl-agente'),
    cotizacionId: plCotizacionId,
    tomador: {
      nombre: v('pl-tom-nombre'), ci: v('pl-tom-ci'), ecivil: v('pl-tom-ecivil'), nac: v('pl-tom-nac'), fnac: v('pl-tom-fnac'), edad: v('pl-tom-edad'),
      lnac: v('pl-tom-lnac'), dir: v('pl-tom-dir'), estado: v('pl-tom-estado'), muni: v('pl-tom-muni'), tel: v('pl-tom-tel'), email: v('pl-tom-email').toLowerCase(),
      prof: v('pl-tom-prof'), ingreso: v('pl-tom-ingreso'), esTitular: radio('tomAseg') === 'No' ? 'No' : 'Sí',
    },
    grupo: plLeerGrupo(),
    beneficiarios: Array.from(document.querySelectorAll('#pl-benef-tbody tr')).map((tr) => {
      const i = tr.querySelectorAll('input');
      return { nom: i[0].value.trim(), ci: i[1].value.trim(), par: i[2].value.trim(), tel: i[3].value.trim(), pct: i[4].value.trim() };
    }),
    salud: {
      s1: radio('s1'), s2: radio('s2'), s3: radio('s3'),
      detalle: Array.from(document.querySelectorAll('#pl-salud-tbody tr')).map((tr) => { const i = tr.querySelectorAll('input'); return { nom: i[0].value.trim(), enf: i[1].value.trim() }; }),
    },
    pago: { instrumento: radio('formaPago'), banco: v('pl-banco'), ref: v('pl-ref-pago') },
    intermediario: { nombre: v('pl-int-nombre'), codigo: v('pl-int-codigo'), pct: v('pl-int-pct') },
    declaracion: { nombre: v('pl-decl-nombre'), ciudad: v('pl-decl-ciudad'), dia: v('pl-decl-dia'), mes: v('pl-decl-mes'), anio: v('pl-decl-año') },
    decision: { acep: radio('dec-acep'), esp: radio('dec-esp'), ext: radio('dec-ext'), exp: radio('dec-exp'), cond: v('pl-dec-cond') },
  };
}

function aplicarPlanilla(d) {
  resetPlanilla();
  const set = (id, val) => { const e = $(id); if (e) e.value = val == null ? '' : val; };
  const radio = (n, val) => { const r = document.querySelector('input[name="' + n + '"][value="' + val + '"]'); if (r) r.checked = true; };
  plCotizacionId = d.cotizacionId || null;
  set('pl-nro', d.nro); set('pl-fecha', d.fecha); radio('tipoSol', d.tipoSol || 'Emisión');
  if (d.planKey && d.mod) { $('pl-plan').value = d.planKey + '|' + d.mod; plPlanChange(); }
  if (d.cobertura) $('pl-cobertura').value = d.cobertura;
  radio('freq', d.freq || 'anual'); plCostos();
  set('pl-vig-desde', d.vigDesde); set('pl-vig-hasta', d.vigHasta); set('pl-ncontrato', d.nContrato); set('pl-agente', d.agente);
  const T = d.tomador || {};
  set('pl-tom-nombre', T.nombre); set('pl-tom-ci', T.ci); set('pl-tom-ecivil', T.ecivil); set('pl-tom-nac', T.nac); set('pl-tom-fnac', T.fnac); set('pl-tom-edad', T.edad);
  set('pl-tom-lnac', T.lnac); set('pl-tom-dir', T.dir); set('pl-tom-estado', T.estado); set('pl-tom-muni', T.muni); set('pl-tom-tel', T.tel); set('pl-tom-email', T.email);
  set('pl-tom-prof', T.prof); set('pl-tom-ingreso', T.ingreso); radio('tomAseg', T.esTitular === 'No' ? 'No' : 'Si');
  if (d.grupo && d.grupo.length) plRenderGrupo(d.grupo);
  (d.beneficiarios || []).forEach((b, i) => {
    const tr = document.querySelectorAll('#pl-benef-tbody tr')[i]; if (!tr) return;
    const inp = tr.querySelectorAll('input'); inp[0].value = b.nom || ''; inp[1].value = b.ci || ''; inp[2].value = b.par || ''; inp[3].value = b.tel || ''; inp[4].value = b.pct || '';
  });
  const S = d.salud || {};
  ['s1', 's2', 's3'].forEach((k) => { if (S[k]) radio(k, S[k]); });
  (S.detalle || []).forEach((r, i) => {
    const tr = document.querySelectorAll('#pl-salud-tbody tr')[i]; if (!tr) return;
    const inp = tr.querySelectorAll('input'); inp[0].value = r.nom || ''; inp[1].value = r.enf || '';
  });
  const P = d.pago || {};
  if (P.instrumento) radio('formaPago', P.instrumento);
  set('pl-banco', P.banco); set('pl-ref-pago', P.ref);
  const I = d.intermediario || {};
  set('pl-int-nombre', I.nombre); set('pl-int-codigo', I.codigo); set('pl-int-pct', I.pct || '100%');
  const D = d.declaracion || {};
  set('pl-decl-nombre', D.nombre); set('pl-decl-ciudad', D.ciudad); set('pl-decl-dia', D.dia); set('pl-decl-mes', D.mes); set('pl-decl-año', D.anio);
  const X = d.decision || {};
  ['acep', 'esp', 'ext', 'exp'].forEach((k) => { if (X[k]) radio('dec-' + k, X[k]); });
  set('pl-dec-cond', X.cond);
  $('pl-footer-nro').textContent = $('pl-nro').value;
}

/** Rellena la planilla con los datos de una cotización (viene de «Por emitir», del tablero o del paso 3). */
function reopenForEmission(id) {
  const rec = LD.cots.find((r) => String(r.id) === String(id));
  if (!rec) return toast('No se encontró la cotización.', 'err');
  navTo('emision');
  resetPlanilla();
  plCotizacionId = rec.id;
  const t = rec.titular || {};
  $('pl-plan').value = rec.planKey + '|' + rec.modalidad;
  plPlanChange();
  $('pl-cobertura').value = rec.cobertura;
  const r = document.querySelector('input[name=freq][value="' + rec.pago + '"]'); if (r) r.checked = true;
  plCostos();
  $('pl-agente').value = rec.agente || LD.me.nombre;
  $('pl-int-nombre').value = rec.agente || LD.me.nombre;
  $('pl-tom-nombre').value = [t.apellidos, t.nombres].filter(Boolean).join(' ');
  $('pl-tom-ci').value = t.cedula || '';
  $('pl-tom-tel').value = t.telefono || '';
  $('pl-tom-email').value = t.email || '';
  $('pl-decl-nombre').value = $('pl-tom-nombre').value;
  const filas = (rec.afiliados || []).map((a, i) => ({
    par: a.rel, nom: a.name || (i === 0 ? [t.nombres, t.apellidos].filter(Boolean).join(' ') : ''),
    ci: a.rel === 'Titular' ? (t.cedula || '') : '', fnac: '', edad: a.age, sex: a.sex,
  }));
  plRenderGrupo(filas);
  toast('Planilla prellenada con la cotización ' + rec.id, 'ok');
}

/* ───────────── Validación y guardado ───────────── */
function marcarCampo(id, msg) {
  const el = $(id);
  if (el) { el.focus(); el.style.borderColor = 'var(--err)'; setTimeout(() => { el.style.borderColor = ''; }, 2500); }
  toast(msg, 'err');
  return msg;
}
function validarPlanilla() {
  const d = leerPlanilla();
  if (!d.planKey) return marcarCampo('pl-plan', 'Seleccione el plan y la modalidad.');
  if (!d.cobertura) return marcarCampo('pl-cobertura', 'Seleccione el monto de cobertura.');
  if (!/^[A-Za-z0-9][A-Za-z0-9._\-/ ]{2,39}$/.test(d.nro)) return marcarCampo('pl-nro', 'El N° de solicitud solo admite letras, números y . _ - / (mínimo 3 caracteres).');
  if (!d.vigDesde) return marcarCampo('pl-vig-desde', 'Campo obligatorio: Fecha de Vigencia Desde.');
  if (!d.vigHasta) return marcarCampo('pl-vig-hasta', 'Campo obligatorio: Fecha de Vigencia Hasta.');
  if (!d.tomador.nombre) return marcarCampo('pl-tom-nombre', 'Campo obligatorio: Apellidos y Nombres del Tomador.');
  if (!d.tomador.ci) return marcarCampo('pl-tom-ci', 'Campo obligatorio: Cédula de Identidad del Tomador.');
  if (!d.tomador.tel) return marcarCampo('pl-tom-tel', 'Campo obligatorio: Teléfono del Tomador.');
  if (!/^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/.test(d.tomador.email)) return marcarCampo('pl-tom-email', 'Ingrese un correo electrónico válido del Tomador.');
  if (!plGrupoAlertas()) { $('pl-grupo-alertas').scrollIntoView({ behavior: 'smooth', block: 'center' }); toast('Revise el grupo familiar: hay personas fuera de las condiciones de afiliación.', 'err'); return 'grupo'; }
  const conBenef = d.beneficiarios.filter((b) => b.nom);
  if (conBenef.length) {
    const suma = conBenef.reduce((a, b) => a + (parseFloat(String(b.pct).replace(',', '.')) || 0), 0);
    if (Math.abs(suma - 100) > 0.01) { $('pl-benef-tbody').scrollIntoView({ behavior: 'smooth', block: 'center' }); toast('La suma del porcentaje de los beneficiarios debe ser 100% (ahora es ' + suma + '%).', 'err'); return 'beneficiarios'; }
  }
  return null;
}

function cuerpoEmision(d) {
  return {
    id: d.nro, cotizacionId: d.cotizacionId, planKey: d.planKey, modalidad: d.mod, cobertura: d.cobertura, pago: d.freq, fecha: d.vigDesde,
    titular: { nombres: d.tomador.nombre, cedula: d.tomador.ci, tel: d.tomador.tel, email: d.tomador.email },
    notas: d.salud.detalle.filter((r) => r.nom || r.enf).map((r) => r.nom + ': ' + r.enf).join(' · ').slice(0, 1900),
    agente: d.agente || d.intermediario.nombre || LD.me.nombre,
    detalle: d,
  };
}

/** Guarda la emisión en el servidor. Devuelve la emisión guardada o null si falló (ya avisó). */
async function guardarEmision(d) {
  const r = await api('em.save', cuerpoEmision(d));
  guardarLocal(LD.ems, r.emision);
  if (d.cotizacionId) {
    const q = LD.cots.find((x) => x.id === d.cotizacionId);
    if (q) { q.etapa = 'alcanzado'; q.paraEmitir = false; }
  }
  updateSidebarBadges();
  return r.emision;
}

async function savePlanillaEmision() {
  if (validarPlanilla()) return;
  const d = leerPlanilla();
  showLoading('Guardando emisión…');
  try {
    await guardarEmision(d);
    hideLoading();
    toast('Emisión guardada: ' + d.nro, 'ok');
    resetPlanilla();
    navTo('emisiones');
  } catch (e) {
    hideLoading();
    toast(e.message || 'No se pudo guardar la emisión.', 'err');
  }
}

function downloadPdfPlanilla() {
  const d = leerPlanilla();
  if (!d.tomador.nombre && !d.planKey) return toast('Complete al menos el plan y el nombre del Tomador antes de generar el PDF.', 'err');
  if (!d.planKey) return toast('Seleccione el plan y la modalidad.', 'err');
  if (abrirDocumento(docPlanilla(d, true))) registrarActividad('emision.pdf', d.nro, { cliente: d.tomador.nombre, plan: d.plan });
}

async function emailPlanilla() {
  if (validarPlanilla()) return;
  const d = leerPlanilla();
  showPlanillaToast('sending');
  let guardada = false;
  try {
    await guardarEmision(d);          // primero se guarda: si el correo falla, no se pierde la planilla
    guardada = true;
    const pdf = await htmlAPdfBase64(docPlanilla(d, false));
    await apiCorreo({
      tipo: 'emision', registroId: d.nro,
      subject: 'Solicitud de Emisión Líder — ' + d.nro + ' | ' + d.tomador.nombre,
      htmlBody: correoEmisionHtml(d),
      adjunto: { nombre: 'Solicitud_Emision_' + slugArchivo(d.nro) + '_' + slugArchivo(d.tomador.nombre) + '.pdf', base64: pdf },
    });
    const em = LD.ems.find((x) => x.id === d.nro);
    if (em) { em.estado = 'enviada'; em.emailEnviado = true; em.fechaEmail = new Date().toISOString(); }
    showPlanillaToast('ok', LD.correo.destinoEmisiones);
    resetPlanilla();
    navTo('emisiones');
  } catch (err) {
    console.error('Email planilla error:', err);
    showPlanillaToast('error', (guardada ? 'La emisión quedó guardada, pero no se pudo enviar: ' : '') + (err && err.message));
  }
}

function showPlanillaToast(estado, dest) {
  const old = $('planilla-toast'); if (old) old.remove();
  const t = document.createElement('div');
  t.id = 'planilla-toast';
  t.setAttribute('role', 'status');
  t.style.cssText = 'position:fixed;bottom:28px;left:50%;transform:translateX(-50%);z-index:9000;border-radius:12px;padding:16px 24px;display:flex;align-items:center;gap:12px;' +
    "font-family:'Inter',sans-serif;font-size:14px;font-weight:500;box-shadow:0 8px 32px rgba(0,0,0,.18);animation:toastIn .3s ease;min-width:min(300px,calc(100vw - 24px));max-width:min(480px,calc(100vw - 24px))";
  if (estado === 'sending') {
    t.style.background = 'var(--pf-slate-dk)'; t.style.color = 'white';
    t.innerHTML = '<div style="width:22px;height:22px;border:3px solid rgba(255,255,255,.3);border-top-color:white;border-radius:50%;animation:spin .7s linear infinite;flex-shrink:0"></div><span>Guardando y enviando la planilla al área de suscripciones…</span>';
  } else if (estado === 'ok') {
    t.style.background = 'var(--ok-bg,#F0FDF4)'; t.style.border = '1.5px solid #86EFAC'; t.style.color = 'var(--ok,#166534)';
    t.innerHTML = '<span style="font-size:22px;flex-shrink:0">✅</span><div><strong>Enviado correctamente al Área de Suscripciones de Previsión Familiar</strong><div style="font-size:12px;opacity:.95;margin-top:2px">' + esc(dest || 'suscripcion@previsionfamiliar.com.ve') + '</div></div>';
    setTimeout(() => { if (t.parentNode) t.remove(); }, 5500);
  } else {
    t.style.background = 'var(--err-bg,#FEF2F2)'; t.style.border = '1.5px solid #FECACA'; t.style.color = 'var(--err,#991B1B)';
    t.innerHTML = '<span style="font-size:22px;flex-shrink:0">❌</span><div><strong>Error al enviar</strong><div style="font-size:12px;opacity:.95;margin-top:2px">' + esc(dest || 'Verifique la conexión e intente nuevamente.') + '</div></div>';
    setTimeout(() => { if (t.parentNode) t.remove(); }, 12000);
  }
  document.body.appendChild(t);
}

// Cuando el tomador es el titular, sus datos se copian a la primera fila del grupo familiar.
document.addEventListener('change', (e) => {
  const id = e.target && e.target.id;
  if (id === 'pl-tom-nombre' || id === 'pl-tom-ci' || (e.target && e.target.name === 'tomAseg')) plSyncTitular();
  if (id === 'pl-tom-nombre' && !$('pl-decl-nombre').value) $('pl-decl-nombre').value = e.target.value;
  if (id === 'pl-tom-ci') { const f = $('pl-firma-ci-tom'); if (f) f.textContent = 'C.I.: ' + (e.target.value || '___________________'); }
  if (id === 'pl-nro') $('pl-footer-nro').textContent = e.target.value;
});

/* ═══════════════ POR EMITIR ═══════════════ */
// Seguridad: los N° que van dentro de onclick="fn('ID')" en estas listas los valida el servidor (cotizaciones: LD-XXXX; emisiones: letras,
// números y . _ - /), así que nunca traen comillas. Si esa regla cambiara, habría que pasar a addEventListener, como en el cotizador principal.
function renderPorEmitir() {
  poblarFiltroAgente();
  const q = ($('peSearch').value || '').toLowerCase();
  const recs = visibles(LD.cots).filter((r) => r.paraEmitir);
  const filtradas = q ? recs.filter((r) => [r.id, r.plan, (r.titular || {}).nombres, (r.titular || {}).apellidos, (r.titular || {}).cedula].join(' ').toLowerCase().includes(q)) : recs;
  const tbody = $('poremitirTbody');
  tbody.innerHTML = '';
  $('poremitirEmpty').classList.toggle('hidden', filtradas.length > 0);
  filtradas.forEach((r) => {
    const t = r.titular || {};
    const nom = [t.nombres, t.apellidos].filter(Boolean).join(' ') || '—';
    const tr = document.createElement('tr');
    tr.innerHTML =
      '<td data-label="N° Cotización" style="font-size:12.5px;font-weight:700;color:var(--pf-slate-dk)">' + esc(r.id) + (esElevado() ? '<div class="dueño">' + esc(r.ownerNombre) + '</div>' : '') + '</td>' +
      '<td data-label="Fecha" style="font-size:12.5px">' + esc(fmtFechaCorta(r.fecha)) + '</td>' +
      '<td data-label="Titular" style="font-size:13px"><strong>' + esc(nom) + '</strong><div style="font-size:11px;color:var(--muted)">' + esc(t.cedula || '—') + '</div></td>' +
      '<td data-label="Plan / Cobertura" style="font-size:12.5px">' + esc(r.plan) + '<div style="font-size:11px;color:var(--muted)">Cob. $' + esc(fmtMonto(r.cobertura)) + ' · ' + esc(r.formaPago) + '</div></td>' +
      '<td data-label="Costo" style="font-family:Anton,sans-serif;font-size:17px;color:var(--pf-slate-dk)">$' + esc(fmtMonto(r.prima)) + '</td>' +
      '<td class="actions"><div class="tabla-acc">' +
        '<button class="btn btn-p" style="height:30px;padding:0 12px;font-size:12px" onclick="reopenForEmission(\'' + esc(r.id) + '\')">📄 Emitir</button>' +
        '<button class="btn btn-o" style="height:30px;padding:0 10px;font-size:12px" onclick="unmarkEmissionUI(\'' + esc(r.id) + '\')">Quitar</button>' +
      '</div></td>';
    tbody.appendChild(tr);
  });
  updateSidebarBadges();
}

async function unmarkEmissionUI(id) {
  try {
    const r = await api('cot.update', { id, paraEmitir: false });
    guardarLocal(LD.cots, r.cotizacion);
    renderPorEmitir();
    toast('Quitada de «Por emitir».', 'ok');
  } catch (e) { toast(e.message || 'No se pudo quitar.', 'err'); }
}

/* ═══════════════ EMISIONES ═══════════════ */
function renderEmisiones() {
  poblarFiltroAgente();
  const q = ($('emSearch').value || '').toLowerCase();
  const ems = visibles(LD.ems);
  const filtradas = q ? ems.filter((e) => [e.id, e.plan, (e.titular || {}).nombres, (e.titular || {}).cedula, e.agente].join(' ').toLowerCase().includes(q)) : ems;
  const tbody = $('emisionesTbody');
  tbody.innerHTML = '';
  $('emisionesEmpty').classList.toggle('hidden', filtradas.length > 0);
  filtradas.forEach((e) => {
    const t = e.titular || {};
    const estado = e.estado === 'enviada'
      ? '<span class="estado-pill ok">✉ Enviada</span>'
      : '<span class="estado-pill gris">Registrada</span>';
    const tr = document.createElement('tr');
    tr.innerHTML =
      '<td data-label="N° Solicitud" style="font-size:12.5px;font-weight:700;color:var(--pf-slate-dk)">' + esc(e.id) + (esElevado() ? '<div class="dueño">' + esc(e.ownerNombre) + '</div>' : '') + '</td>' +
      '<td data-label="Vigencia desde" style="font-size:12.5px">' + esc(e.fecha || '—') + '</td>' +
      '<td data-label="Titular" style="font-size:13px"><strong>' + esc(t.nombres || '—') + '</strong><div style="font-size:11px;color:var(--muted)">' + esc(t.cedula || '—') + '</div></td>' +
      '<td data-label="Plan / Cobertura" style="font-size:12.5px">' + esc(e.plan) + '<div style="font-size:11px;color:var(--muted)">Cob. $' + esc(fmtMonto(e.cobertura)) + '</div></td>' +
      '<td data-label="Costo anual" style="font-family:Anton,sans-serif;font-size:17px;color:var(--pf-slate-dk)">$' + esc(fmtMonto(e.prima)) + '</td>' +
      '<td data-label="Pago" style="font-size:12.5px">' + esc(e.formaPago) + '<div style="font-size:11px;color:var(--muted)">$' + esc(fmtMonto(e.cuota)) + '</div></td>' +
      '<td data-label="Estado">' + estado + '</td>' +
      '<td class="actions"><div class="tabla-acc">' +
        '<button class="bdel" style="width:28px;height:28px;font-size:13px;border-radius:5px" title="Abrir en la planilla" aria-label="Abrir la emisión ' + esc(e.id) + ' en la planilla" onclick="abrirEmision(\'' + esc(e.id) + '\')">✏️</button>' +
        '<button class="bdel" style="width:28px;height:28px;font-size:13px;border-radius:5px" title="Ver / descargar PDF" aria-label="Ver el PDF de la emisión ' + esc(e.id) + '" onclick="pdfEmision(\'' + esc(e.id) + '\')">📄</button>' +
        '<button class="bdel" style="width:28px;height:28px;font-size:13px;border-radius:5px" title="Eliminar" aria-label="Eliminar la emisión ' + esc(e.id) + '" onclick="deleteEmision(\'' + esc(e.id) + '\')">🗑️</button>' +
      '</div></td>';
    tbody.appendChild(tr);
  });
  updateSidebarBadges();
}

async function abrirEmision(id) {
  showLoading('Abriendo emisión…');
  try {
    const r = await api('em.get', { id });
    hideLoading();
    navTo('emision');
    aplicarPlanilla(Object.assign({}, r.emision.detalle, { cotizacionId: r.emision.cotizacionId || (r.emision.detalle || {}).cotizacionId || null }));
    toast('Emisión ' + id + ' abierta. Puede corregirla y guardarla de nuevo.', 'ok');
  } catch (e) { hideLoading(); toast(e.message || 'No se pudo abrir la emisión.', 'err'); }
}

async function pdfEmision(id) {
  showLoading('Preparando PDF…');
  try {
    const r = await api('em.get', { id });
    hideLoading();
    const d = r.emision.detalle;
    if (!d || !d.planKey) return toast('Esta emisión no tiene la planilla completa para generar el PDF.', 'err');
    if (abrirDocumento(docPlanilla(d, true))) registrarActividad('emision.pdf', id, { cliente: d.tomador && d.tomador.nombre, plan: d.plan });
  } catch (e) { hideLoading(); toast(e.message || 'No se pudo generar el PDF.', 'err'); }
}

async function deleteEmision(id) {
  if (!confirm('¿Eliminar la emisión ' + id + '? Esta acción no se puede deshacer.')) return;
  showLoading('Eliminando…');
  try {
    await api('em.delete', { id });
    LD.ems = LD.ems.filter((e) => e.id !== id);
    hideLoading();
    renderEmisiones();
    toast('Emisión eliminada', 'ok');
  } catch (e) { hideLoading(); toast(e.message || 'No se pudo eliminar.', 'err'); }
}
