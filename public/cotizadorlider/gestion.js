/* ═══════════════════════════════════════════════════════════════════
   Cotizador Líder — Cotizaciones (tablero por etapas) y detalle de cada una.
   ═══════════════════════════════════════════════════════════════════ */
'use strict';

const STAGES = ['lead', 'contactado', 'interesado', 'descartado', 'alcanzado'];
const STAGE_LABELS = { lead: 'Nuevo Lead', contactado: 'Contactado', interesado: 'Interesado', descartado: 'Descartado', alcanzado: 'Alcanzado' };
let _currentLead = null;

/** Valor anual de una cotización: el costo por el número de cuotas (anual = 1, mensual = 12). */
function annualValue(r) {
  const info = LD.cfg.pagos[r.pago];
  return (Number(r.prima) || 0) * (info ? info.cuotas : 1);
}
function fmtUSD(n) { return '$ ' + Number(n).toLocaleString('es-VE', { minimumFractionDigits: 2, maximumFractionDigits: 2 }); }

function calcPipelineStats(records) {
  const activos = records.filter((r) => r.etapa !== 'descartado');
  const totalAnual = activos.reduce((a, r) => a + annualValue(r), 0);
  const byStage = {};
  activos.forEach((r) => { byStage[r.etapa] = (byStage[r.etapa] || 0) + annualValue(r); });
  return { count: activos.length, totalAnual, totalComis: totalAnual * LD.cfg.comision.emisiones, byStage };
}

function renderPipeline() {
  poblarFiltroAgente();
  $('pipeSub').textContent = esElevado() ? 'Seguimiento de los prospectos y clientes de todo el equipo' : 'Gestione el seguimiento de sus prospectos y clientes';
  const q = ($('pipeSearch').value || '').toLowerCase();
  const todas = visibles(LD.cots);
  const filtradas = q ? todas.filter((r) => [r.id, r.plan, (r.titular || {}).nombres, (r.titular || {}).apellidos, (r.titular || {}).cedula, r.notas, r.ownerNombre].join(' ').toLowerCase().includes(q)) : todas;

  const stats = calcPipelineStats(filtradas);
  const descVal = filtradas.filter((r) => r.etapa === 'descartado').reduce((a, r) => a + annualValue(r), 0);
  const detalle = ['lead', 'contactado', 'interesado', 'alcanzado'].filter((s) => stats.byStage[s] > 0).map((s) =>
    '<span style="font-size:10px;color:rgba(255,255,255,.7)">' + esc(STAGE_LABELS[s]) + ': </span><span style="font-size:11px;color:white;font-weight:600">' + esc(fmtUSD(stats.byStage[s])) + '</span>'
  ).join('<span style="color:rgba(255,255,255,.3);margin:0 6px">|</span>');
  $('pipe-value-bar').innerHTML =
    '<div class="pv-stat"><div class="pv-lbl">💰 Valor Total del Pipeline</div><div class="pv-amt">' + esc(fmtUSD(stats.totalAnual)) + ' <span class="pv-sub">anual activo</span></div>' +
      (detalle ? '<div style="margin-top:4px;line-height:1.8">' + detalle + '</div>' : '') + '</div>' +
    '<div class="pv-sep"></div>' +
    '<div class="pv-stat"><div class="pv-lbl">🏅 Comisión Estimada</div><div class="pv-amt pv-comis">' + esc(fmtUSD(stats.totalComis)) + '</div>' +
      '<div style="font-size:10px;color:rgba(255,255,255,.6);margin-top:2px">' + Math.round(LD.cfg.comision.emisiones * 100) + '% sobre contratos nuevos y renovaciones</div></div>' +
    '<div class="pv-sep"></div>' +
    '<div class="pv-stat"><div class="pv-lbl">📋 Activos en pipeline</div><div class="pv-amt pv-count">' + stats.count + '</div></div>' +
    '<div class="pv-sep"></div>' +
    '<div class="pv-stat"><div class="pv-lbl">🔴 Descartados (excluidos)</div><div class="pv-amt" style="color:rgba(255,150,150,.9);font-size:18px">' + esc(fmtUSD(descVal)) + '</div></div>';

  STAGES.forEach((stage) => {
    const col = $('cards-' + stage);
    const cards = filtradas.filter((r) => r.etapa === stage);
    $('cnt-' + stage).textContent = cards.length;
    col.innerHTML = '';
    if (!cards.length) { col.innerHTML = '<div class="kc-empty">Sin registros</div>'; return; }
    cards.forEach((r) => {
      const t = r.titular || {};
      const nom = [t.nombres, t.apellidos].filter(Boolean).join(' ') || '(Sin nombre)';
      const card = document.createElement('div');
      card.className = 'kanban-card';
      card.tabIndex = 0;
      card.setAttribute('role', 'button');
      card.setAttribute('aria-label', 'Abrir la cotización de ' + nom);
      card.onclick = () => openLeadModal(r.id);
      card.onkeydown = (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openLeadModal(r.id); } };
      card.innerHTML =
        '<div class="kc-name" title="' + esc(nom) + '">' + esc(nom) + '</div>' +
        '<div class="kc-plan">' + esc(r.plan) + ' · $' + esc(fmtMonto(r.cobertura)) + '</div>' +
        '<div class="kc-prima">$ ' + esc(fmtMonto(r.prima)) + ' <span style="font-family:Inter,sans-serif;font-size:11px;font-weight:500;color:var(--muted)">/ ' + esc(r.formaPago.toLowerCase()) + '</span></div>' +
        (r.notas ? '<div class="kc-nota">📝 ' + esc(r.notas) + '</div>' : '') +
        (esElevado() ? '<div class="kc-date">👤 ' + esc(r.ownerNombre) + '</div>' : '') +
        '<div class="kc-date">🗓 ' + esc(fmtFechaCorta(r.fecha)) + (r.emailEnviado ? ' · ✉ enviada' : '') + '</div>';
      col.appendChild(card);
    });
  });
  updateSidebarBadges();
}

function openLeadModal(id) {
  const r = LD.cots.find((x) => x.id === id);
  if (!r) return;
  _currentLead = { id: r.id, etapa: r.etapa, notas: r.notas || '' };
  const t = r.titular || {};
  const nom = [t.nombres, t.apellidos].filter(Boolean).join(' ') || '(Sin nombre)';
  $('lm-name').textContent = nom;
  $('lm-qid').textContent = r.id + (esElevado() ? ' · ' + r.ownerNombre : '');

  const wrap = $('lm-stages'); wrap.innerHTML = '';
  STAGES.forEach((s) => {
    const p = document.createElement('div');
    p.className = 'pill' + (r.etapa === s ? ' act' : '');
    p.textContent = STAGE_LABELS[s];
    p.tabIndex = 0; p.setAttribute('role', 'radio'); p.setAttribute('aria-checked', r.etapa === s ? 'true' : 'false');
    p.onclick = () => {
      wrap.querySelectorAll('.pill').forEach((x) => { x.classList.remove('act'); x.setAttribute('aria-checked', 'false'); });
      p.classList.add('act'); p.setAttribute('aria-checked', 'true');
      _currentLead.etapa = s;
    };
    wrap.appendChild(p);
  });

  const sr = (l, v) => '<div class="sr"><span class="srl">' + l + '</span><span class="srv">' + v + '</span></div>';
  $('lm-quote').innerHTML = sr('N° Cotización', esc(r.id)) + sr('Plan', esc(r.plan)) + sr('Cobertura', '$ ' + esc(fmtMonto(r.cobertura)) + ' USD') +
    sr('Costo', '<span style="font-family:Anton,sans-serif;font-size:16px">$ ' + esc(fmtMonto(r.prima)) + '</span>') + sr('Forma pago', esc(r.formaPago));
  $('lm-titular').innerHTML = sr('Nombre', esc(nom)) + sr('Cédula', esc(t.cedula || '—')) + sr('Teléfono', esc(t.telefono || '—')) +
    sr('Email', '<span style="font-size:12px">' + esc(t.email || '—') + '</span>');
  $('lm-notas').value = r.notas || '';
  $('leadModal').classList.remove('hidden');
}
function closeLeadModal() { $('leadModal').classList.add('hidden'); _currentLead = null; }
function closeLeadModalBg(e) { if (e.target === $('leadModal')) closeLeadModal(); }

async function saveLead() {
  if (!_currentLead) return;
  showLoading('Guardando…');
  try {
    const r = await api('cot.update', { id: _currentLead.id, etapa: _currentLead.etapa, notas: $('lm-notas').value.trim() });
    guardarLocal(LD.cots, r.cotizacion);
    hideLoading();
    closeLeadModal();
    renderPipeline();
    toast('Cambios guardados', 'ok');
  } catch (e) { hideLoading(); toast(e.message || 'No se pudo guardar.', 'err'); }
}

async function deleteLead() {
  if (!_currentLead) return;
  if (!confirm('¿Eliminar esta cotización del pipeline? Esta acción no se puede deshacer.')) return;
  const id = _currentLead.id;
  showLoading('Eliminando…');
  try {
    await api('cot.delete', { id });
    LD.cots = LD.cots.filter((x) => x.id !== id);
    hideLoading();
    closeLeadModal();
    renderPipeline();
    toast('Cotización eliminada', 'ok');
  } catch (e) { hideLoading(); toast(e.message || 'No se pudo eliminar.', 'err'); }
}

function emitirDesdeLead() {
  if (!_currentLead) return;
  const id = _currentLead.id;
  closeLeadModal();
  reopenForEmission(id);
}
