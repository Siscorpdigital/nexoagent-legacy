/* ═══════════════════════════════════════════════════════════════════
   Cotizador Líder — Cotizar (pasos 1 a 3): plan, personas y resultado.
   La tarifa viene del servidor (LD.cfg): este archivo no tiene precios escritos.
   ═══════════════════════════════════════════════════════════════════ */
'use strict';

function nuevoEstado() {
  return {
    plan: 'platinum', mod: 'individual', cov: 2000, pago: 'anual', agent: '',
    titular: { nombres: '', apellidos: '', cedula: '', telefono: '', email: '' },
    ppl: [],
  };
}
let st = nuevoEstado();
let currentQuoteId = null;   // N° de la cotización mostrada en el paso 3
let quoteSaved = false;      // ¿ya está guardada en el servidor?
let _id = 0;

/* ───────────── Accesos rápidos a la tarifa ───────────── */
function planCfg() { return LD.cfg.planes[st.plan]; }
function modCfg() { return planCfg().modalidades[st.mod]; }
function isGroup() { return st.mod === 'grupo'; }
function maxPpl() { return modCfg().maxPersonas; }
function precioActual() { return modCfg().precios[st.cov]; }
function primaActual() { return precioActual()[st.pago]; }
function nombreCombo(planKey, mod) { const p = LD.cfg.planes[planKey]; return p.nombre + ' ' + p.modalidades[mod].nombre; }
function edadMax(rel) { const p = LD.cfg.parentescos.find((x) => x.rel === rel); return p ? p.maxAge : 85; }
function esFiliatorio(rel) { return LD.cfg.filiatorios.includes(rel); }

/* ───────────── Arranque ───────────── */
function iniciarCotizador() {
  st = nuevoEstado(); _id = 0; currentQuoteId = null; quoteSaved = false;
  $('quoteDate').value = new Date().toISOString().split('T')[0];
  $('agentName').value = LD.me.nombre;
  st.agent = LD.me.nombre;
  ['titNombres', 'titApellidos', 'titCedula', 'titTelefono', 'titEmail'].forEach((id) => { $(id).value = ''; $(id).classList.remove('field-err'); });
  ['err-titNombres', 'err-titApellidos', 'err-titCedula', 'err-titTelefono', 'err-titEmail'].forEach((id) => $(id).classList.add('hidden'));
  $('s3aviso').innerHTML = '';
  construirTarjetasPlan();
  construirTarjetasModalidad();
  renderStep1();
  addPerson('Titular');
  showStep(1);
}

/* ───────────── Paso 1: plan, modalidad, cobertura y pago ───────────── */
const FILAS_COMPARATIVA = [
  { t: 'Asistencia funeraria integral', fijo: 'Incluida' },
  { t: 'Accidentes personales (titular)', fijo: 'Incluida' },
  { t: 'Orientación médica 24/7', busca: /Orientación/ },
  { t: 'Asistencia médica domiciliaria (AMD)', busca: /AMD/ },
  { t: 'Traslados programados', busca: /Programados/ },
  { t: 'Traslados de emergencia', busca: /Emergencia/ },
];

function construirTarjetasPlan() {
  $('planCards').innerHTML = Object.keys(LD.cfg.planes).map((k) => {
    const pl = LD.cfg.planes[k];
    const desde = Math.min(...Object.values(pl.modalidades).flatMap((m) => Object.values(m.precios).map((p) => p.mensual)));
    const filas = FILAS_COMPARATIVA.map((f) => {
      if (f.fijo) return '<li><span>' + esc(f.t) + ' · ' + esc(f.fijo) + '</span></li>';
      const b = pl.beneficiosSalud.find((x) => f.busca.test(x.titulo));
      return b ? '<li><span>' + esc(f.t) + ' · <strong>' + esc(b.valor) + '</strong></span></li>' : '<li class="off"><span>' + esc(f.t) + '</span></li>';
    }).join('');
    return '<div class="pc" id="pc-' + k + '" data-plan="' + k + '" role="radio" aria-checked="false" tabindex="0" onclick="selPlan(\'' + k + '\')">' +
      '<div class="pc-chk"></div>' +
      '<div class="pc-name">' + esc(pl.nombre) + '</div>' +
      '<div class="pc-desc">' + esc(pl.descripcion) + '</div>' +
      '<ul class="pc-feat">' + filas + '</ul>' +
      '<div class="pc-desde">Desde <strong>$' + esc(fmtMonto(desde)) + '</strong> / mes</div>' +
      '</div>';
  }).join('');
}

function construirTarjetasModalidad() {
  const descr = {
    individual: 'Para un solo titular. Cobertura de servicios funerarios hasta los 85 años.',
    grupo: 'Hasta ' + LD.cfg.maxPersonas + ' afiliados, titular incluido: cónyuge, padres, suegros, hijos, hermanos y nietos. Sin límite de permanencia.',
  };
  $('modCards').innerHTML = ['individual', 'grupo'].map((m) => {
    const covs = [...new Set(Object.values(LD.cfg.planes).flatMap((p) => p.modalidades[m].coberturas))].sort((a, b) => a - b);
    return '<div class="pc" id="mc-' + m + '" data-mod="' + m + '" role="radio" aria-checked="false" tabindex="0" onclick="selMod(\'' + m + '\')">' +
      '<div class="pc-chk"></div>' +
      '<div class="pc-badge' + (m === 'grupo' ? ' alt' : '') + '">' + (m === 'grupo' ? 'Familia' : 'Una persona') + '</div>' +
      '<div class="pc-name">' + esc(LD.cfg.planes.platinum.modalidades[m].nombre) + '</div>' +
      '<div class="pc-desc">' + esc(descr[m]) + '</div>' +
      '<div class="pc-covs">' + covs.map((c) => '<span class="pct">$' + esc(fmtMonto(c)) + '</span>').join('') + '</div>' +
      '</div>';
  }).join('');
}

function asegurarCobertura() {
  const covs = modCfg().coberturas;
  if (!covs.includes(st.cov)) st.cov = covs.includes(2000) ? 2000 : covs[0];
}

function renderStep1() {
  asegurarCobertura();
  document.querySelectorAll('#planCards .pc').forEach((el) => {
    const on = el.dataset.plan === st.plan;
    el.classList.toggle('sel', on); el.setAttribute('aria-checked', on ? 'true' : 'false');
  });
  document.querySelectorAll('#modCards .pc').forEach((el) => {
    const on = el.dataset.mod === st.mod;
    el.classList.toggle('sel', on); el.setAttribute('aria-checked', on ? 'true' : 'false');
  });
  renderCovPills();
  renderPayCards();
  renderResumen1();
}

function conservarFoco(contenedor, atributo, fn) {
  const act = document.activeElement;
  const clave = act && contenedor.contains(act) ? act.getAttribute(atributo) : null;
  fn();
  if (clave !== null) { const el = contenedor.querySelector('[' + atributo + '="' + clave + '"]'); if (el) el.focus(); }
}

function renderCovPills() {
  const w = $('covPills');
  conservarFoco(w, 'data-cov', () => {
    w.innerHTML = modCfg().coberturas.map((c) =>
      '<div class="pill' + (c === st.cov ? ' act' : '') + '" role="radio" aria-checked="' + (c === st.cov) + '" tabindex="0" data-cov="' + c + '" onclick="selCov(' + c + ')">$ ' + esc(fmtMonto(c)) + '</div>').join('');
  });
}

function renderPayCards() {
  const w = $('payCards');
  const precio = precioActual();
  conservarFoco(w, 'data-pago', () => {
    w.innerHTML = Object.keys(LD.cfg.pagos).map((k) => {
      const info = LD.cfg.pagos[k];
      return '<div class="pay-card' + (k === st.pago ? ' act' : '') + '" role="radio" aria-checked="' + (k === st.pago) + '" tabindex="0" data-pago="' + k + '" onclick="selPago(\'' + k + '\')">' +
        '<div class="pay-label">' + esc(info.label) + '</div>' +
        '<div class="pay-amount">' + esc(fmt$(precio[k])) + '</div>' +
        '<div class="pay-sub">' + esc(info.sub) + '</div></div>';
    }).join('');
  });
}

function renderResumen1() {
  const pi = LD.cfg.pagos[st.pago];
  const celda = (l, v) => '<div style="display:flex;flex-direction:column;gap:1px"><div class="csl">' + l + '</div><div class="csv">' + v + '</div></div>';
  $('s1resumen').innerHTML = '<div class="cstrip" aria-live="polite">' +
    celda('Su selección', esc(nombreCombo(st.plan, st.mod))) + '<div class="csep"></div>' +
    celda('Cobertura', '$ ' + esc(fmtMonto(st.cov))) + '<div class="csep"></div>' +
    celda('Forma de pago', esc(pi.label)) + '<div class="csep"></div>' +
    celda('Costo', esc(fmt$(primaActual()))) + '</div>';
}

function selPlan(k) { st.plan = k; renderStep1(); }
function selMod(m) {
  st.mod = m;
  if (st.ppl.length > maxPpl()) st.ppl = st.ppl.slice(0, maxPpl());
  renderStep1();
}
function selCov(c) { st.cov = c; renderStep1(); }
function selPago(k) { st.pago = k; renderStep1(); }

// Las tarjetas y botones de opción se manejan también con el teclado (Enter o Espacio).
document.addEventListener('keydown', (e) => {
  if (e.key !== 'Enter' && e.key !== ' ') return;
  const t = e.target;
  if (t && t.getAttribute && t.getAttribute('role') === 'radio' && t.tagName !== 'INPUT') { e.preventDefault(); t.click(); }
});

/* ───────────── Navegación entre pasos ───────────── */
function showStep(n) {
  ['step1', 'step2', 'step3'].forEach((id, i) => $(id).classList.toggle('hidden', i + 1 !== n));
  [1, 2, 3].forEach((i) => {
    const s = $('si' + i);
    s.classList.remove('active', 'done');
    if (i === n) s.classList.add('active'); else if (i < n) s.classList.add('done');
    if (i < 3) $('sl' + i).classList.toggle('done', i < n);
  });
  window.scrollTo({ top: 0, behavior: 'smooth' });
}
function goS1() { showStep(1); }
function goS2() {
  if (!validateTitular()) return;
  st.agent = $('agentName').value.trim();
  st.titular = {
    nombres: $('titNombres').value.trim(), apellidos: $('titApellidos').value.trim(),
    cedula: $('titCedula').value.trim(), telefono: $('titTelefono').value.trim(),
    email: $('titEmail').value.trim().toLowerCase(),
  };
  if (st.ppl.length > maxPpl()) st.ppl = st.ppl.slice(0, maxPpl());
  // El titular de la lista es la misma persona del paso 1: se completa el nombre para no escribirlo dos veces.
  const t0 = st.ppl.find((p) => p.rel === 'Titular');
  const nombreTit = [st.titular.nombres, st.titular.apellidos].filter(Boolean).join(' ');
  if (t0 && !t0.name) t0.name = nombreTit;
  showStep(2);
  renderStrip();
  renderTable();
}
async function goS3() {
  if (!validate()) return;
  showStep(3);
  await renderResult();
}
function resetAll() {
  iniciarCotizador();
  navTo('cotizar');
}

/* ───────────── Paso 2: personas ───────────── */
function renderStrip() {
  const pi = LD.cfg.pagos[st.pago];
  const celda = (l, v) => '<div style="display:flex;flex-direction:column;gap:1px"><div class="csl">' + l + '</div><div class="csv">' + v + '</div></div>';
  $('s2strip').innerHTML =
    celda('Plan', esc(planCfg().nombre)) + '<div class="csep"></div>' +
    celda('Modalidad', esc(modCfg().nombre)) + '<div class="csep"></div>' +
    celda('Cobertura', '$ ' + esc(fmtMonto(st.cov))) + '<div class="csep"></div>' +
    celda('Forma de Pago', esc(pi.label)) + '<div class="csep"></div>' +
    celda('Costo', esc(fmt$(primaActual()))) + '<div class="csep"></div>' +
    celda('Máx. afiliados', maxPpl());

  let cap;
  if (isGroup()) {
    cap = '<div class="al info mt8"><span class="ai">ℹ️</span><span>Grupos de hasta <strong>' + maxPpl() + ' afiliados</strong>, titular incluido. Máximo <strong>' +
      LD.cfg.maxFiliatorios + ' vínculos filiatorios</strong> en total (Padre, Madre, Suegro o Suegra). <strong>Sin límite de permanencia.</strong></span></div>';
    $('s2-parentescos').classList.remove('hidden');
    renderParentescosRef();
  } else {
    cap = '<div class="al info mt8"><span class="ai">ℹ️</span><span>Modalidad <strong>Individual</strong>: solo aplica para el <strong>Titular</strong>, hasta los <strong>85 años</strong>. Los beneficios por accidente (muerte accidental e invalidez) aplican desde el primer día.</span></span></div>';
    $('s2-parentescos').classList.add('hidden');
  }
  $('s2capinfo').innerHTML = cap;
}

function renderParentescosRef() {
  const filas = [
    ['Titular', 'Hasta 85 años', '—'], ['Cónyuge', 'Hasta 85 años', '—'],
    ['Padre / Madre', 'Hasta 85 años', 'Máx. ' + LD.cfg.maxFiliatorios + ' en total entre Padre, Madre, Suegro y Suegra'],
    ['Suegro / Suegra', 'Hasta 85 años', ''],
    ['Hijo / Hija', 'Hasta 40 años', '—'], ['Hermano / Hermana', 'Hasta 40 años', '—'], ['Nieto / Nieta', 'Hasta 18 años', '—'],
  ];
  $('parRefBody').innerHTML = filas.map((f, i) => {
    if (i === 2) return '<tr><td>' + f[0] + '</td><td>' + f[1] + '</td><td rowspan="2" style="vertical-align:middle;background:var(--pf-orange-pale);color:var(--pf-slate-dk);font-weight:600;font-size:12px">' + f[2] + '</td></tr>';
    if (i === 3) return '<tr><td>' + f[0] + '</td><td>' + f[1] + '</td></tr>';
    return '<tr><td>' + (i === 0 ? '<strong>' + f[0] + '</strong>' : f[0]) + '</td><td>' + f[1] + '</td><td>' + f[2] + '</td></tr>';
  }).join('');
  $('parRefNota').innerHTML = '<span class="ai">⚠️</span><span>Máximo <strong>' + maxPpl() + ' afiliados</strong> por grupo · Máximo <strong>' + LD.cfg.maxFiliatorios + ' personas</strong> entre los vínculos filiatorios (Padre, Madre, Suegro, Suegra)</span>';
}

function addPerson(rel) {
  if (st.ppl.length >= maxPpl()) return;
  st.ppl.push({ id: ++_id, rel: rel || (st.ppl.length ? 'Cónyuge' : 'Titular'), name: '', sex: 'M', dob: '', age: null });
  renderTable();
}
function delPerson(id) {
  const p = st.ppl.find((x) => x.id === id);
  if (!p || p.rel === 'Titular') return;
  st.ppl = st.ppl.filter((x) => x.id !== id);
  renderTable();
}
function upd(id, f, v) {
  const p = st.ppl.find((x) => x.id === id);
  if (!p) return;
  p[f] = v;
  if (f === 'dob') p.age = calcAge(v);
  // Solo se actualiza lo que cambia (edad y avisos): no se redibuja la tabla mientras se escribe.
  const tag = $('age-' + id);
  if (tag) { tag.textContent = p.age !== null ? p.age : '—'; tag.className = ageTagClass(p); }
  renderAlerts();
}
function updDobText(id, dmy) { upd(id, 'dob', pfDmyToIso(dmy)); }

function ageTagClass(p) {
  if (p.age === null) return 'atag';
  return p.age > edadMax(p.rel) ? 'atag err' : 'atag';
}

function renderTable() {
  const tbody = $('ptbody'); tbody.innerHTML = '';
  const relOpts = (sel) => LD.cfg.parentescos.filter((r) => r.rel !== 'Titular')
    .map((r) => '<option value="' + esc(r.rel) + '"' + (r.rel === sel ? ' selected' : '') + '>' + esc(r.rel) + '</option>').join('');

  st.ppl.forEach((p) => {
    const esTit = p.rel === 'Titular';
    const tr = document.createElement('tr');
    tr.innerHTML =
      '<td data-label="Parentesco"><div class="sw">' +
        (esTit ? '<select class="fsel" disabled aria-label="Parentesco"><option>Titular</option></select>'
               : '<select class="fsel" aria-label="Parentesco de ' + esc(p.name || 'la persona') + '" onchange="upd(' + p.id + ',\'rel\',this.value)">' + relOpts(p.rel) + '</select>') +
      '</div></td>' +
      '<td data-label="Nombre"><input class="fi" type="text" value="' + esc(p.name) + '" placeholder="Nombre completo" aria-label="Nombre completo" maxlength="100" onchange="upd(' + p.id + ',\'name\',this.value)"></td>' +
      '<td data-label="Sexo"><div class="sw"><select class="fsel" aria-label="Sexo" onchange="upd(' + p.id + ',\'sex\',this.value)">' +
        '<option value="M"' + (p.sex === 'M' ? ' selected' : '') + '>M</option><option value="F"' + (p.sex === 'F' ? ' selected' : '') + '>F</option></select></div></td>' +
      '<td data-label="F. Nacimiento"><div class="pf-date-wrap"><input class="fi" type="text" inputmode="numeric" placeholder="dd/mm/aaaa" maxlength="10" aria-label="Fecha de nacimiento" value="' + esc(pfIsoToDmy(p.dob)) + '" oninput="plFmtDate(this)" onchange="updDobText(' + p.id + ', this.value)">' +
        '<button type="button" class="pf-cal-btn" title="Elegir en calendario" aria-label="Elegir la fecha en el calendario" onclick="pfOpenCalendar(this.previousElementSibling)">📅</button></div></td>' +
      '<td data-label="Edad"><span id="age-' + p.id + '" class="' + ageTagClass(p) + '">' + (p.age !== null ? p.age : '—') + '</span></td>' +
      '<td class="actions"><button class="bdel" onclick="delPerson(' + p.id + ')" title="Quitar" aria-label="Quitar a ' + esc(p.name || p.rel) + '" ' + (esTit ? 'disabled' : '') + '>×</button></td>';
    tbody.appendChild(tr);
  });

  const ba = $('btnAdd');
  ba.disabled = st.ppl.length >= maxPpl();
  ba.querySelector('.plus').style.background = ba.disabled ? 'var(--muted)' : 'var(--navy)';
  ba.style.display = isGroup() ? '' : 'none';
  renderAlerts();
}

function renderAlerts() {
  const box = $('s2alerts'); box.innerHTML = '';
  st.ppl.forEach((p) => {
    if (p.age === null) return;
    const max = edadMax(p.rel);
    if (p.age > max) addAl(box, 'err', '⚠️', '<strong>' + esc(p.name || p.rel) + '</strong>: la edad de <strong>' + p.age + ' años</strong> supera el límite de <strong>' + max + ' años</strong> para el parentesco «' + esc(p.rel) + '».');
  });
  const fil = st.ppl.filter((p) => esFiliatorio(p.rel));
  if (fil.length > LD.cfg.maxFiliatorios) {
    addAl(box, 'err', '⚠️', 'Se han ingresado <strong>' + fil.length + ' vínculos filiatorios</strong> (Padre, Madre, Suegro, Suegra). El máximo permitido es <strong>' + LD.cfg.maxFiliatorios + ' en total</strong>.');
  }
  const sinFecha = st.ppl.filter((p) => !p.dob);
  if (sinFecha.length) {
    addAl(box, 'info', 'ℹ️', 'Falta la fecha de nacimiento de <strong>' + sinFecha.length + '</strong> persona(s): sin ella no se puede verificar la edad máxima de afiliación (se verificará al emitir).');
  }
}
function addAl(box, type, icon, html) {
  const d = document.createElement('div');
  d.className = 'al ' + type + ' mt8';
  d.innerHTML = '<span class="ai">' + icon + '</span><span>' + html + '</span>';
  box.appendChild(d);
}

function validate() {
  if (st.ppl.length === 0) { toast('Agregue al menos una persona.', 'err'); return false; }
  for (const p of st.ppl) {
    if (p.age !== null && p.age > edadMax(p.rel)) {
      toast('«' + (p.name || p.rel) + '» supera la edad máxima de ' + edadMax(p.rel) + ' años para el parentesco «' + p.rel + '».', 'err');
      $('s2alerts').scrollIntoView({ behavior: 'smooth', block: 'center' });
      return false;
    }
  }
  if (st.ppl.filter((p) => esFiliatorio(p.rel)).length > LD.cfg.maxFiliatorios) {
    toast('Máximo ' + LD.cfg.maxFiliatorios + ' personas entre Padre, Madre, Suegro y Suegra.', 'err');
    return false;
  }
  return true;
}

function validateTitular() {
  const campos = [
    { id: 'titNombres', err: 'err-titNombres', ok: (v) => v.length > 0 },
    { id: 'titApellidos', err: 'err-titApellidos', ok: (v) => v.length > 0 },
    { id: 'titCedula', err: 'err-titCedula', ok: (v) => v.length > 0 },
    { id: 'titTelefono', err: 'err-titTelefono', ok: (v) => v.length > 0 },
    { id: 'titEmail', err: 'err-titEmail', ok: (v) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v) },
  ];
  let ok = true;
  campos.forEach((f) => {
    const el = $(f.id), val = el.value.trim(), valido = f.ok(val);
    el.classList.toggle('field-err', !valido);
    $(f.err).classList.toggle('hidden', valido);
    el.setAttribute('aria-invalid', valido ? 'false' : 'true');
    if (!valido) ok = false;
  });
  if (!ok) { const e = document.querySelector('.field-err'); if (e) { e.scrollIntoView({ behavior: 'smooth', block: 'center' }); e.focus({ preventScroll: true }); } }
  return ok;
}

/* ───────────── Paso 3: resultado ───────────── */
function nuevoNumeroCotizacion() { return 'LD-' + Date.now().toString(36).toUpperCase().slice(-8); }

/** Datos de la cotización mostrada (para PDF y correo). */
function datosCotizacion() {
  return {
    qnum: currentQuoteId || '—',
    fecha: fmtDate($('quoteDate').value),
    agente: st.agent || LD.me.nombre,
    planKey: st.plan, mod: st.mod, planNombre: nombreCombo(st.plan, st.mod),
    cov: st.cov, pagoKey: st.pago, prima: primaActual(),
    titular: st.titular,
    ppl: st.ppl.map((p) => ({ rel: p.rel, name: p.name, sex: p.sex, age: p.age })),
  };
}

async function renderResult() {
  const cfg = LD.cfg, pl = planCfg(), pi = cfg.pagos[st.pago], prima = primaActual(), precio = precioActual();
  if (!currentQuoteId) currentQuoteId = nuevoNumeroCotizacion();
  quoteSaved = false;

  $('s3qnum').textContent = currentQuoteId;
  $('s3valida').innerHTML = 'Válida <strong>' + cfg.validezDiasHabiles + ' días hábiles</strong>';
  $('s3sub').textContent = 'Resumen completo — válida por ' + cfg.validezDiasHabiles + ' días hábiles · Tarifa ' + cfg.version;
  $('s3vigencia').innerHTML = 'Cotización emitida el <strong>' + esc(fmtDate($('quoteDate').value)) + '</strong>. Vigencia de ' + cfg.validezDiasHabiles + ' días hábiles a partir de esta fecha.';

  $('s3total').textContent = fmtMonto(prima);
  $('s3heroLabel').textContent = 'Costo — ' + pi.label;
  $('s3period').textContent = pi.sub;
  $('s3ppill').textContent = nombreCombo(st.plan, st.mod);
  $('s3cov').textContent = '$ ' + fmtMonto(st.cov) + ' USD';

  $('s3breakdown').innerHTML = Object.keys(cfg.pagos).map((k) => {
    const info = cfg.pagos[k];
    return '<div class="pb-cell' + (k === st.pago ? ' highlight' : '') + '"><div class="pb-label">' + esc(info.label) + '</div><div class="pb-amt">' + esc(fmt$(precio[k])) + '</div><div class="pb-sub">' + esc(info.sub) + '</div></div>';
  }).join('');

  const sr = (l, v) => '<div class="sr"><span class="srl">' + l + '</span><span class="srv">' + v + '</span></div>';
  let c = sr('Plan', esc(pl.nombre)) + sr('Modalidad', esc(modCfg().nombre)) + sr('Cobertura', '$ ' + esc(fmtMonto(st.cov)) + ' USD') +
    sr('Forma de Pago', esc(pi.label) + ' — ' + esc(pi.sub)) + sr('Costo Seleccionado', esc(fmt$(prima)));
  if (st.agent) c += sr('Agente', esc(st.agent));
  c += sr('Fecha de emisión', esc(fmtDate($('quoteDate').value))) + sr('N° de cotización', esc(currentQuoteId));
  $('s3contract').innerHTML = c;

  const t = st.titular, nombre = [t.nombres, t.apellidos].filter(Boolean).join(' ');
  $('s3titular').innerHTML = sr('👤 Nombre completo', esc(nombre || '—')) + sr('🪪 Cédula de Identidad', esc(t.cedula || '—')) +
    sr('📱 Teléfono Celular', esc(t.telefono || '—')) + sr('📧 Correo Electrónico', esc(t.email || '—'));

  let ph = '';
  st.ppl.forEach((p) => {
    const nm = (p.name || '').trim() || p.rel, sx = p.sex === 'M' ? 'Masculino' : 'Femenino';
    const ag = p.age !== null ? p.age + ' años' : 'Edad no indicada', max = edadMax(p.rel);
    const warn = p.age !== null && p.age > max ? '<span style="color:var(--err);font-size:11px;margin-left:6px">⚠ Excede ' + max + ' años</span>' : '';
    ph += '<div class="sr" style="flex-direction:column;align-items:flex-start;gap:3px;padding:10px 16px"><div style="display:flex;justify-content:space-between;width:100%;align-items:center">' +
      '<strong style="font-size:13.5px">' + esc(nm) + warn + '</strong><span style="font-size:12px;color:var(--muted);font-style:italic">' + (isGroup() ? 'Prima grupal' : esc(fmt$(prima))) + '</span></div>' +
      '<div class="srs">' + esc(p.rel) + ' · ' + sx + ' · ' + ag + '</div></div>';
  });
  if (isGroup()) ph += '<div class="sr" style="background:var(--cream)"><strong style="font-size:13px">Costo total (' + esc(pi.label) + ')</strong><strong style="color:var(--navy);font-size:15px">' + esc(fmt$(prima)) + '</strong></div>';
  $('s3people').innerHTML = ph;

  $('s3benTitular').innerHTML =
    '<div class="ben-cell"><div class="ben-icon">🛡️</div><div class="ben-label">Muerte Accidental</div><div class="ben-amt">$ ' + esc(fmtMonto(cfg.titular.muerteAccidental)) + '</div></div>' +
    '<div class="ben-cell"><div class="ben-icon">♿</div><div class="ben-label">Invalidez Total y Permanente</div><div class="ben-amt">$ ' + esc(fmtMonto(cfg.titular.invalidez)) + '</div></div>';

  $('s3servicios').innerHTML = cfg.serviciosFunerarios.map((s) => '<div class="svc"><b>' + esc(s.titulo) + '</b><span>' + esc(s.detalle) + '</span></div>').join('');

  $('s3salud').innerHTML = pl.beneficiosSalud.length
    ? pl.beneficiosSalud.map((b) => '<div class="salud-row"><div><b>' + esc(b.titulo) + '</b><span class="d">' + esc(b.detalle) + '</span></div><div class="salud-val">' + esc(b.valor) + '</div></div>').join('')
    : '<div class="sin-salud">El plan <strong>' + esc(pl.nombre) + '</strong> no incluye beneficios de salud adicionales. <strong>' + esc(LD.cfg.planes.premium.nombre) + '</strong> agrega telemedicina 24/7 y 2 AMD; <strong>' + esc(LD.cfg.planes.especial.nombre) + '</strong> agrega telemedicina ilimitada, 8 AMD y traslados.</div>';

  $('s3carencias').innerHTML = cfg.carencias.map((w) =>
    '<div class="wr"><span class="wi">' + (w.inmediata ? '✅' : '⏳') + '</span><span><strong>' + esc(w.plazo) + '</strong> — ' + esc(w.concepto) + '. ' + esc(w.detalle) + '</span></div>').join('');

  $('s3condiciones').innerHTML = isGroup()
    ? '<div class="cc"><div class="cct">Grupo Familiar</div>' +
      '<div class="ci"><div class="cd"></div><span>Hasta <strong>' + cfg.maxPersonas + ' personas</strong> afiliables, incluido el titular</span></div>' +
      '<div class="ci"><div class="cd"></div><span><strong>Sin límite de permanencia</strong> en el plan</span></div>' +
      '<div class="ci"><div class="cd"></div><span>Máximo <strong>' + cfg.maxFiliatorios + ' personas</strong> entre Padre, Madre, Suegro y Suegra</span></div></div>' +
      '<div class="cc"><div class="cct">Edades máximas de afiliación</div>' +
      '<div class="ci"><div class="cd"></div><span>Titular, cónyuge, padres y suegros: <strong>85 años</strong></span></div>' +
      '<div class="ci"><div class="cd"></div><span>Hijos y hermanos: <strong>40 años</strong></span></div>' +
      '<div class="ci"><div class="cd"></div><span>Nietos: <strong>18 años</strong></span></div></div>'
    : '<div class="cc"><div class="cct">Modalidad Individual</div>' +
      '<div class="ci"><div class="cd"></div><span>Aplica únicamente al <strong>Titular</strong></span></div>' +
      '<div class="ci"><div class="cd"></div><span>Edad máxima de afiliación: <strong>85 años</strong></span></div></div>' +
      '<div class="cc"><div class="cct">Vigencia de la tarifa</div><div class="ci"><div class="cd"></div><span>Tarifa oficial: <strong>' + esc(cfg.version) + '</strong></span></div>' +
      '<div class="ci"><div class="cd"></div><span>Comercializa: ' + esc(cfg.comercializador) + '</span></div></div>';

  $('s3nota').textContent = 'Esta cotización es de carácter referencial y no constituye un contrato. Los valores pueden ajustarse según evaluación al momento de la contratación. Tarifa vigente: ' +
    cfg.version + '. Esta tarifa solo puede ser comercializada por la ' + cfg.comercializador + '.';

  await guardarCotizacion();
}

/* ───────────── Guardado en el servidor ───────────── */
function cuerpoCotizacion() {
  return {
    id: currentQuoteId, agente: st.agent, planKey: st.plan, modalidad: st.mod, cobertura: st.cov, pago: st.pago,
    titular: st.titular,
    afiliados: st.ppl.map((p) => ({ rel: p.rel, name: p.name, sex: p.sex, age: p.age })),
  };
}
async function guardarCotizacion() {
  try {
    const r = await api('cot.save', cuerpoCotizacion());
    guardarLocal(LD.cots, r.cotizacion);
    quoteSaved = true;
    $('s3aviso').innerHTML = '';
    updateSidebarBadges();
    return true;
  } catch (e) {
    quoteSaved = false;
    $('s3aviso').innerHTML = '<div class="al warn" role="alert" style="margin-bottom:14px"><span class="ai">⚠️</span><span>No se pudo guardar la cotización en el sistema: ' + esc(e.message) +
      ' <button class="btn btn-o" style="height:30px;padding:0 12px;font-size:12px;margin-left:8px" onclick="reintentarGuardado()">Reintentar</button></span></div>';
    return false;
  }
}
async function reintentarGuardado() { if (await guardarCotizacion()) toast('Cotización guardada.', 'ok'); }
async function asegurarGuardada() { return quoteSaved || guardarCotizacion(); }

async function saveForEmissionUI() {
  if (!currentQuoteId) return toast('Genere primero una cotización.', 'err');
  try {
    if (!(await asegurarGuardada())) return;
    const r = await api('cot.update', { id: currentQuoteId, paraEmitir: true });
    guardarLocal(LD.cots, r.cotizacion);
    updateSidebarBadges();
    toast('Cotización guardada para emitir más tarde.', 'ok');
  } catch (e) { toast(e.message || 'No se pudo guardar.', 'err'); }
}

async function emitirAhora() {
  if (!currentQuoteId) return toast('Genere primero una cotización.', 'err');
  if (!(await asegurarGuardada())) return;
  reopenForEmission(currentQuoteId);
}

/* ───────────── PDF y correo de la cotización ───────────── */
function downloadPdfCotizacion() {
  const c = datosCotizacion();
  if (abrirDocumento(docCotizacion(c, true))) {
    registrarActividad('cotizacion.pdf', c.qnum, { cliente: [c.titular.nombres, c.titular.apellidos].filter(Boolean).join(' '), plan: c.planNombre });
  }
}

function openEmailModal() {
  $('emTo').value = st.titular.email || '';
  $('emMsg').value = '';
  $('em-err-to').style.display = 'none';
  $('emTo').classList.remove('err');
  $('em-remitente').textContent = LD.correo.remitente || 'jedidiahnovasociedad@gmail.com';
  $('em-sin-config').classList.toggle('hidden', LD.correo.configurado !== false);
  showEmailForm();
  $('emailModal').classList.remove('hidden');
  setTimeout(() => $('emTo').focus(), 80);
}
function closeEmailModal() { $('emailModal').classList.add('hidden'); showEmailForm(); }
function closeEmailModalBg(e) { if (e.target === $('emailModal')) closeEmailModal(); }
function showEmailForm() {
  $('em-form').classList.remove('hidden');
  $('em-sending').classList.add('hidden');
  $('em-ok').classList.add('hidden');
  $('em-error').classList.add('hidden');
  $('em-send-btn').disabled = false;
  $('em-btn-txt').textContent = 'Enviar PDF';
}

async function sendEmail() {
  const para = $('emTo').value.trim();
  const valido = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(para);
  $('em-err-to').style.display = valido ? 'none' : 'block';
  $('emTo').classList.toggle('err', !valido);
  if (!valido) return;

  $('em-form').classList.add('hidden');
  $('em-sending').classList.remove('hidden');
  $('em-send-btn').disabled = true;

  try {
    if (!(await asegurarGuardada())) throw new Error('No se pudo guardar la cotización en el sistema. Intente de nuevo.');
    const c = datosCotizacion();
    const titNombre = [c.titular.nombres, c.titular.apellidos].filter(Boolean).join(' ') || 'Cliente';
    const subject = 'Cotización Previsión Familiar — ' + c.qnum + ' | ' + titNombre;
    const htmlBody = correoCotizacionHtml(c, $('emMsg').value.trim());
    const pdf = await htmlAPdfBase64(docCotizacion(c, false));
    await apiCorreo({
      tipo: 'cotizacion', to: para, subject, htmlBody, registroId: c.qnum,
      adjunto: { nombre: 'Cotizacion_' + slugArchivo(c.qnum) + '_' + slugArchivo(titNombre) + '.pdf', base64: pdf },
    });
    const rec = LD.cots.find((r) => r.id === c.qnum);
    if (rec) { rec.emailEnviado = true; rec.fechaEmail = new Date().toISOString(); }
    $('em-sending').classList.add('hidden');
    $('em-ok').classList.remove('hidden');
    $('em-ok-addr').textContent = para;
  } catch (err) {
    console.error('Email error:', err);
    $('em-sending').classList.add('hidden');
    $('em-error').classList.remove('hidden');
    $('em-err-detail').textContent = (err && err.message) || 'Error al enviar. Verifique la conexión.';
  }
}
