/* crm-mail.js — plantillas de correo, campañas (con cronograma) y estado del envío. */
(function () {
  'use strict';
  var C = window.PFCRM;
  if (!C || C.mods.mail) return;
  var esc = C.esc, num = C.num, api = C.api, toast = C.toast, openModal = C.openModal, ico = C.ico, busy = C.busy, confirmDlg = C.confirm;
  var $ = C.$;

  /* ---------------------------------------------------------------- datos comunes */
  // Remitentes permitidos: los mismos que acepta el servidor (lib/crm/core.js). Si el servidor informa
  // otra lista (variable CRM_SENDERS), se usa esa.
  var SENDERS = [
    ['comercializacion@previsionfamiliar.com.ve', 'Previsión Familiar'], ['no_responder@previsionfamiliar.com.ve', 'Previsión Familiar']
  ];
  function syncSenders() {
    var list = C.S.senders && C.S.senders.senders;
    if (list && list.length) SENDERS = list.map(function (x) { return [x.email, x.name]; });
  }
  syncSenders();
  var DEFAULT_SENDER = function () { return SENDERS[0][0]; };
  var TOKENS = [
    ['nombre', 'Primer nombre'], ['nombres', 'Nombres'], ['apellidos', 'Apellidos'], ['nombre_completo', 'Nombre completo'], ['email', 'Correo'], ['telefono', 'Teléfono'],
    ['ciudad', 'Ciudad'], ['plan', 'Plan contratado'], ['remitente', 'Nombre del remitente'], ['remitente_email', 'Correo del remitente'], ['direccion_postal', 'Datos de la empresa (pie)'], ['baja', 'Enlace de baja']
  ];
  var TOKEN_NAMES = TOKENS.map(function (t) { return t[0]; });
  var TOKEN_RE = /\{\{\s*([a-zA-Z_]+)\s*(?:\|([^{}]*))?\}\}/g;
  var SAMPLE = { nombre: 'María', nombres: 'María José', apellidos: 'García López', nombre_completo: 'María José García López', email: 'maria.garcia@ejemplo.com', telefono: '0414-1112233', ciudad: 'Caracas', plan: 'Platinum Individual', baja: '#', direccion_postal: 'Previsión Familiar y Asociados, C.A. · RIF: J-402246722 · Caracas, Venezuela' };
  var FOOTER = '<div style="margin-top:28px;padding-top:16px;border-top:1px solid #e5e9f0;font:12px/1.5 Arial,Helvetica,sans-serif;color:#7a8696;text-align:center"><p style="margin:0 0 6px">Recibes este mensaje porque eres cliente de Previsión Familiar o nos solicitaste información.<br>Si no deseas recibir más comunicaciones, <a href="{{baja}}" style="color:#7a8696;text-decoration:underline">date de baja aquí</a>.</p><p style="margin:0">{{remitente}} · {{remitente_email}}<br>{{direccion_postal}}</p></div>';

  function render(tpl, ctx, html) {
    return String(tpl || '').replace(TOKEN_RE, function (m, name, fb) {
      var v = ctx[name.toLowerCase()]; v = v == null ? '' : String(v);
      if (!v && fb != null) v = String(fb).trim();
      return html ? esc(v) : v.replace(/[\r\n]+/g, ' ').trim();
    });
  }
  function hasUnsubLink(html) { return /href\s*=\s*["']\s*\{\{\s*baja\s*(\|[^{}]*)?\}\}/i.test(html); }
  function withFooter(html) {
    if (hasUnsubLink(html)) return html;
    return /<\/body>/i.test(html) ? html.replace(/<\/body>/i, FOOTER + '</body>') : html + FOOTER;
  }
  function unknownTokens(text) {
    var out = [];
    String(text || '').replace(TOKEN_RE, function (m, n) { n = n.toLowerCase(); if (TOKEN_NAMES.indexOf(n) < 0 && out.indexOf(n) < 0) out.push(n); return m; });
    return out;
  }
  function senderName(email) { var s = SENDERS.filter(function (x) { return x[0] === email; })[0]; return s ? s[1] : ''; }
  function decodeBuf(buf) {
    var u8 = new Uint8Array(buf);
    try { return new TextDecoder('utf-8', { fatal: true }).decode(u8).replace(/^﻿/, ''); } catch (e) { return new TextDecoder('windows-1252').decode(u8); }
  }
  function pickHtmlFile(cb) {
    var inp = document.createElement('input'); inp.type = 'file'; inp.accept = '.html,.htm,.txt,text/html';
    inp.onchange = function () {
      var f = inp.files && inp.files[0]; if (!f) return;
      if (f.size > 400000) { toast('El archivo es demasiado grande (máximo 400 KB).', 'err'); return; }
      var fr = new FileReader(); fr.onload = function () { cb(decodeBuf(fr.result), f.name); }; fr.onerror = function () { toast('No se pudo leer el archivo.', 'err'); }; fr.readAsArrayBuffer(f);
    };
    inp.click();
  }

  var EXAMPLE = '<!DOCTYPE html>\n<html lang="es">\n<head>\n<meta charset="utf-8">\n<meta name="viewport" content="width=device-width,initial-scale=1">\n<title>{{remitente}}</title>\n</head>\n' +
    '<body style="margin:0;padding:0;background:#EEF4F2">\n<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:#EEF4F2">\n<tr><td align="center" style="padding:24px 12px">\n' +
    '<table role="presentation" width="600" cellspacing="0" cellpadding="0" style="width:100%;max-width:600px;background:#ffffff;border-radius:14px;overflow:hidden">\n' +
    '  <tr><td style="background:#2D5750;border-bottom:4px solid #F2A020;padding:22px 28px;font:700 21px Georgia,serif;color:#ffffff">Previsión Familiar</td></tr>\n' +
    '  <tr><td style="padding:30px 28px;font:16px/1.6 Arial,Helvetica,sans-serif;color:#1c2b29">\n' +
    '    <p style="margin:0 0 14px">Hola {{nombre|}},</p>\n' +
    '    <p style="margin:0 0 14px">Gracias por confiar en Previsión Familiar. Queremos contarte las novedades de tu {{plan|plan de previsión}} y los beneficios que tienes disponibles para ti y tu familia en {{ciudad|tu ciudad}}.</p>\n' +
    '    <p style="margin:0 0 22px">Si tienes alguna pregunta, responde a este correo y un asesor te atenderá.</p>\n' +
    '    <p style="margin:0 0 26px"><a href="https://www.previsionfamiliar.com.ve" style="display:inline-block;background:#2BAA8A;color:#ffffff;text-decoration:none;font-weight:700;padding:13px 26px;border-radius:999px">Conocer más</a></p>\n' +
    '    <p style="margin:0">Un saludo,<br><b>{{remitente}}</b></p>\n  </td></tr>\n</table>\n' +
    '<!-- El pie con el enlace de baja se añade solo al final de cada correo. -->\n</td></tr>\n</table>\n</body>\n</html>\n';

  /* ---------------------------------------------------------------- zonas horarias */
  function tzOffset(ms, tz) {
    var o = {};
    new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric' })
      .formatToParts(new Date(ms)).forEach(function (p) { o[p.type] = p.value; });
    return Date.UTC(+o.year, o.month - 1, +o.day, +o.hour % 24, +o.minute, +o.second) - Math.floor(ms / 1000) * 1000;
  }
  // "2026-12-01T09:00" en el huso `tz` -> instante UTC en ms.
  function zonedToEpoch(local, tz) {
    var m = /^(\d{4})-(\d\d)-(\d\d)T(\d\d):(\d\d)/.exec(local || '');
    if (!m) return NaN;
    var asUtc = Date.UTC(+m[1], m[2] - 1, +m[3], +m[4], +m[5]), t = asUtc;
    for (var i = 0; i < 3; i++) t = asUtc - tzOffset(t, tz);
    return t;
  }
  function fmtTz(ms, tz) {
    return new Date(ms).toLocaleString('es-VE', { timeZone: tz, weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
  }
  var BROWSER_TZ = (function () { try { return Intl.DateTimeFormat().resolvedOptions().timeZone || 'America/Caracas'; } catch (e) { return 'America/Caracas'; } })();
  var TZS = ['America/Caracas', 'America/Bogota', 'America/Panama', 'America/Lima', 'America/Santiago', 'America/Mexico_City', 'America/New_York', 'Europe/Madrid', 'UTC'];
  if (TZS.indexOf(BROWSER_TZ) < 0) TZS.unshift(BROWSER_TZ);

  /* ---------------------------------------------------------------- editor de mensaje (HTML + vista previa) */
  // Crea el editor dentro de `host`. `subjectEl` (opcional) también recibe los campos de combinación.
  function messageEditor(host, opt) {
    opt = opt || {};
    host.innerHTML = '<div class="crm-chips" data-chips>' + TOKENS.map(function (t) { return '<button type="button" class="crm-chip" data-tok="' + t[0] + '" title="' + esc(t[1]) + '">{{' + t[0] + '}}</button>'; }).join('') + '</div>' +
      '<p class="crm-sub" style="margin:0 0 10px">Haz clic en un campo para insertarlo donde está el cursor. Con <code>{{nombre|doctor/a}}</code> indicas qué poner si el dato está vacío. El enlace de baja se añade solo al final.</p>' +
      '<div class="crm-ed"><div><div class="crm-row" style="margin-bottom:6px"><b style="font-size:12.5px">Código HTML</b><span class="crm-grow"></span>' +
      '<button type="button" class="crm-btn sm" data-ed="file">' + ico('file', 13) + ' Cargar .html</button><button type="button" class="crm-btn sm" data-ed="example">Insertar ejemplo</button></div>' +
      '<textarea class="crm-in crm-code" data-ed="html" spellcheck="false" placeholder="Pega aquí el HTML de tu correo, carga un archivo .html o inserta el ejemplo…" aria-label="Código HTML del mensaje"></textarea><div data-ed="warn" style="margin-top:8px"></div></div>' +
      '<div><div class="crm-row" style="margin-bottom:6px"><b style="font-size:12.5px">Vista previa</b><span class="crm-grow"></span>' +
      '<button type="button" class="crm-btn sm" data-ed="desk">Escritorio</button><button type="button" class="crm-btn sm" data-ed="mob">Móvil</button></div>' +
      '<iframe class="crm-frame" data-ed="frame" sandbox="allow-same-origin" title="Vista previa del correo"></iframe></div></div>';
    var ta = host.querySelector('[data-ed="html"]'), frame = host.querySelector('[data-ed="frame"]'), warn = host.querySelector('[data-ed="warn"]');
    var last = ta, listeners = [];
    var sctx = Object.assign({}, SAMPLE, { remitente: opt.senderName ? opt.senderName() : 'Tu empresa', remitente_email: opt.senderEmail ? opt.senderEmail() : 'info@tudominio.com' });
    function update() {
      sctx.remitente = opt.senderName ? opt.senderName() : 'Tu empresa'; sctx.remitente_email = opt.senderEmail ? opt.senderEmail() : 'info@tudominio.com';
      if (C.S.senders && C.S.senders.postalAddress) sctx.direccion_postal = C.S.senders.postalAddress;
      var html = ta.value;
      frame.srcdoc = html.trim() ? render(withFooter(html), sctx, true) : '<p style="font:14px Arial;color:#6B7686;padding:24px">La vista previa aparecerá aquí.</p>';
      var msgs = [], unk = unknownTokens(html + ' ' + (opt.subjectEl ? opt.subjectEl.value : ''));
      if (unk.length) msgs.push('<div class="crm-err" style="margin:0 0 6px">Campos que no existen: ' + unk.map(function (t) { return '<code>{{' + esc(t) + '}}</code>'; }).join(', ') + '.</div>');
      if (/<script[\s>]/i.test(html)) msgs.push('<div class="crm-warn" style="margin:0 0 6px">Los programas de correo ignoran el JavaScript (<code>&lt;script&gt;</code>); no funcionará.</div>');
      if (/<img[^>]+src=["']data:/i.test(html)) msgs.push('<div class="crm-warn" style="margin:0 0 6px">Las imágenes incrustadas (data:) no se ven en muchos programas de correo; usa imágenes alojadas en una URL pública.</div>');
      var kb = Math.round(new Blob([html]).size / 1024);
      if (kb > 95) msgs.push('<div class="crm-warn" style="margin:0 0 6px">El HTML pesa ' + kb + ' KB: Gmail recorta los mensajes de más de 102 KB.</div>');
      warn.innerHTML = msgs.join('');
      listeners.forEach(function (f) { f(); });
    }
    var upd = C.debounce(update, 250);
    ta.addEventListener('input', upd); ta.addEventListener('focus', function () { last = ta; });
    if (opt.subjectEl) { opt.subjectEl.addEventListener('focus', function () { last = opt.subjectEl; }); opt.subjectEl.addEventListener('input', upd); }
    C.delegate(host, 'click', '[data-tok]', function (e, t) {
      var tok = '{{' + t.getAttribute('data-tok') + '}}', f = last || ta;
      var s = f.selectionStart == null ? f.value.length : f.selectionStart, en = f.selectionEnd == null ? s : f.selectionEnd;
      f.value = f.value.slice(0, s) + tok + f.value.slice(en); f.focus(); f.setSelectionRange(s + tok.length, s + tok.length);
      f.dispatchEvent(new Event('input', { bubbles: true }));
    });
    C.delegate(host, 'click', '[data-ed]', function (e, t) {
      var a = t.getAttribute('data-ed');
      if (a === 'file') pickHtmlFile(function (txt, name) { ta.value = txt; update(); toast('Cargado «' + name + '».'); });
      else if (a === 'example') {
        if (ta.value.trim()) confirmDlg({ title: 'Reemplazar el contenido', message: 'Se sustituirá el HTML actual por el ejemplo.', okLabel: 'Reemplazar' }).then(function (ok) { if (ok) { ta.value = EXAMPLE; update(); } });
        else { ta.value = EXAMPLE; update(); }
      } else if (a === 'mob') frame.classList.add('mobile');
      else if (a === 'desk') frame.classList.remove('mobile');
    });
    update();
    return {
      get: function () { return ta.value; },
      set: function (v) { ta.value = v || ''; update(); },
      refresh: update,
      onChange: function (f) { ta.addEventListener('input', f); listeners.push(f); }
    };
  }

  /* ---------------------------------------------------------------- envío de prueba */
  function testSend(get) {
    var d = get();
    if (!d.html.trim()) { toast('Escribe el mensaje antes de enviar una prueba.', 'err'); return; }
    var saved = '';
    try { saved = localStorage.getItem('crm_test_to') || ''; } catch (e) { /* sin almacenamiento */ }
    var m = openModal({
      title: 'Enviar correo de prueba', size: 'sm', top: true, sub: 'Se envía una copia con datos de ejemplo (María García López).',
      body: '<div class="crm-err" data-err hidden></div><label class="crm-lbl">Enviar a<input class="crm-in" type="email" data-to value="' + esc(saved) + '" placeholder="tu@correo.com" data-autofocus></label>',
      footer: '<button type="button" class="crm-btn" data-close>Cancelar</button><button type="button" class="crm-btn pri" data-go>' + ico('send', 14) + ' Enviar prueba</button>'
    });
    var err = m.el.querySelector('[data-err]');
    m.el.querySelector('[data-go]').addEventListener('click', function (ev) {
      var to = m.el.querySelector('[data-to]').value.trim();
      err.hidden = true;
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(to)) { err.hidden = false; err.textContent = 'Escribe un correo válido.'; return; }
      busy(ev.currentTarget, 'Enviando…', function () {
        return api('send.test', { to: to, sender: d.sender, senderName: d.senderName, replyTo: d.replyTo, subject: d.subject, html: d.html });
      }).then(function () {
        try { localStorage.setItem('crm_test_to', to); } catch (e) { /* nada */ }
        toast('Prueba enviada a ' + to + '. Revisa también la carpeta de spam.'); m.close();
      }, function (e) { err.hidden = false; err.textContent = e.message; });
    });
  }

  /* ---------------------------------------------------------------- plantillas */
  var TP = { list: null };
  function renderTemplates(body) {
    body.innerHTML = '<div class="crm-row" style="margin-bottom:14px"><button type="button" class="crm-btn pri" data-m="tpl-new">' + ico('plus') + ' Nueva plantilla</button>' +
      '<button type="button" class="crm-btn" data-m="tpl-file">' + ico('upload') + ' Subir archivo .html</button><span class="crm-grow"></span>' +
      '<span class="crm-sub">Guarda aquí tus correos en HTML para reutilizarlos en los envíos masivos.</span></div><div id="tp-list"><div class="crm-empty"><span class="crm-spin"></span></div></div>';
    loadTemplates();
  }
  function loadTemplates() {
    return api('templates.list').then(function (r) { TP.list = r.templates; paintTemplates(); }, function (e) {
      var el = $('#tp-list'); if (el) el.innerHTML = '<div class="crm-empty"><div class="ic">' + ico('alert', 26) + '</div><h3>No se pudieron cargar las plantillas</h3><p>' + esc(e.message) + '</p><button type="button" class="crm-btn" data-m="tpl-retry">Reintentar</button></div>';
    });
  }
  function paintTemplates() {
    var el = $('#tp-list'); if (!el) return;
    if (!TP.list.length) {
      el.innerHTML = '<div class="crm-empty"><div class="ic">' + ico('code', 28) + '</div><h3>Todavía no tienes plantillas</h3><p>Crea una plantilla en HTML, sube un archivo .html o parte del ejemplo incluido. Podrás personalizarla con el nombre, el plan o la ciudad de cada cliente.</p>' +
        '<div class="crm-row" style="justify-content:center"><button type="button" class="crm-btn pri" data-m="tpl-new">' + ico('plus') + ' Nueva plantilla</button><button type="button" class="crm-btn" data-m="tpl-file">' + ico('upload') + ' Subir archivo .html</button></div></div>';
      return;
    }
    el.innerHTML = '<div class="crm-cards">' + TP.list.map(function (t) {
      return '<div class="crm-tc" data-id="' + esc(t.id) + '"><h4>' + esc(t.name) + '</h4><div class="crm-sub">Asunto: ' + (t.subject ? esc(t.subject) : '<i>sin asunto</i>') + '</div>' +
        '<div class="crm-sub">' + Math.max(1, Math.round(t.size / 1024)) + ' KB · actualizada ' + C.fmtDay(t.updatedAt) + '</div>' +
        '<div class="crm-row"><button type="button" class="crm-btn sm blue" data-m="tpl-use">' + ico('send', 13) + ' Usar</button><button type="button" class="crm-btn sm" data-m="tpl-edit">' + ico('edit', 13) + ' Editar</button>' +
        '<button type="button" class="crm-ib" data-m="tpl-dup" title="Duplicar" aria-label="Duplicar">' + ico('copy', 14) + '</button><button type="button" class="crm-ib danger" data-m="tpl-del" title="Eliminar" aria-label="Eliminar">' + ico('trash', 14) + '</button></div></div>';
    }).join('') + '</div>';
  }
  function openTemplate(id, preset) {
    var load = id ? api('templates.get', { id: id }).then(function (r) { return r.template; }) : Promise.resolve(preset || { name: '', subject: '', html: '' });
    load.then(function (t) {
      var m = openModal({
        title: id ? 'Editar plantilla' : 'Nueva plantilla', size: 'xl',
        body: '<div class="crm-err" data-err hidden></div><div class="crm-g2"><label class="crm-lbl">Nombre de la plantilla *<input class="crm-in" data-name maxlength="120" value="' + esc(t.name) + '" placeholder="Ej.: Novedades del plan Platinum" data-autofocus></label>' +
          '<label class="crm-lbl">Asunto del correo<input class="crm-in" data-subject maxlength="300" value="' + esc(t.subject) + '" placeholder="Ej.: {{nombre|Hola}}, novedades de tu plan"></label></div><div data-editor></div>',
        footer: '<button type="button" class="crm-btn" data-test>' + ico('send', 14) + ' Enviar prueba</button><span class="crm-grow"></span><button type="button" class="crm-btn" data-close>Cancelar</button><button type="button" class="crm-btn pri" data-save>Guardar plantilla</button>'
      });
      var el = m.el, nameEl = el.querySelector('[data-name]'), subjEl = el.querySelector('[data-subject]'), err = el.querySelector('[data-err]');
      var ed = messageEditor(el.querySelector('[data-editor]'), { subjectEl: subjEl, senderName: function () { return senderName(DEFAULT_SENDER()); }, senderEmail: function () { return DEFAULT_SENDER(); } });
      ed.set(t.html || '');
      el.querySelector('[data-test]').addEventListener('click', function () {
        testSend(function () { return { sender: DEFAULT_SENDER(), senderName: '', replyTo: '', subject: subjEl.value, html: ed.get() }; });
      });
      el.querySelector('[data-save]').addEventListener('click', function (ev) {
        err.hidden = true;
        if (!nameEl.value.trim()) { err.hidden = false; err.textContent = 'Ponle un nombre a la plantilla.'; nameEl.focus(); return; }
        busy(ev.currentTarget, 'Guardando…', function () { return api('templates.save', { id: id || undefined, name: nameEl.value, subject: subjEl.value, html: ed.get() }); }).then(function () {
          toast('Plantilla guardada.'); m.close(); if (C.S.tab === 'templates') loadTemplates();
        }, function (e) { err.hidden = false; err.textContent = e.message; });
      });
    }, function (e) { toast(e.message, 'err'); });
  }

  /* ---------------------------------------------------------------- campañas: lista */
  var STATUS = {
    draft: ['Borrador', ''], scheduled: ['Programada', 'blue'], sending: ['Enviando', 'blue'], paused: ['Pausada', 'warn'], done: ['Completada', 'ok'], cancelled: ['Cancelada', 'bad']
  };
  function badge(st) { var s = STATUS[st] || [st, '']; return '<span class="crm-badge ' + s[1] + '">' + s[0] + '</span>'; }
  function progress(c) {
    var k = c.counts || { pending: 0, sent: 0, error: 0, skipped: 0, cancelled: 0 }, tot = Math.max(1, k.pending + k.sent + k.error + k.skipped + k.cancelled);
    var w = function (n) { return (n / tot * 100).toFixed(2) + '%'; };
    return '<div class="crm-bartrack" title="' + num(k.sent) + ' enviados · ' + num(k.pending) + ' pendientes · ' + num(k.error) + ' con error"><i style="width:' + w(k.sent) + ';background:#1FBE86"></i><i style="width:' + w(k.error) + ';background:#E25050"></i><i style="width:' + w(k.skipped + k.cancelled) + ';background:#C9D2DD"></i></div>' +
      '<div class="crm-sub" style="margin-top:4px">' + num(k.sent) + ' de ' + num(c.total || tot) + ' enviados' + (k.error ? ' · <span style="color:#C23B3B">' + num(k.error) + ' con error</span>' : '') + '</div>';
  }
  // Métricas: base de los porcentajes = entregados (si el webhook ya informa) o enviados sin rebotes.
  function pct(n, base) { return base > 0 ? (n / base * 100).toFixed(1).replace('.', ',').replace(/,0$/, '') + ' %' : '—'; }
  function engBase(c) { var s = c.stats || {}, k = c.counts || {}; return s.delivered > 0 ? s.delivered : Math.max(0, (k.sent || 0) - (s.bounced || 0)); }
  function miniStats(c) {
    var s = c.stats, k = c.counts; if (!s || !k || !k.sent) return '';
    if (c.track === false) return '<div class="crm-sub" style="margin-top:2px">Sin medición de aperturas ni clics</div>';
    var b = engBase(c);
    return '<div class="crm-sub" style="margin-top:2px">Abiertos <b>' + pct(s.opened, b) + '</b> · Clics <b>' + pct(s.clicked, b) + '</b>' + (s.bounced ? ' · ' + num(s.bounced) + ' rebote' + (s.bounced === 1 ? '' : 's') : '') + (s.unsubscribed ? ' · ' + num(s.unsubscribed) + ' baja' + (s.unsubscribed === 1 ? '' : 's') : '') + '</div>';
  }
  var CP = { list: null, timer: null };
  function renderCampaigns(body) {
    body.innerHTML = '<div class="crm-row" style="margin-bottom:14px"><button type="button" class="crm-btn pri" data-m="camp-new">' + ico('plus') + ' Nueva campaña</button><span class="crm-grow"></span>' +
      '<span class="crm-sub">Programa envíos masivos con tandas, horarios y fecha de inicio.</span></div><div id="cp-list"><div class="crm-empty"><span class="crm-spin"></span></div></div>';
    loadCampaigns();
  }
  function loadCampaigns() {
    clearTimeout(CP.timer);
    return api('campaigns.list').then(function (r) {
      CP.list = r.campaigns; paintCampaigns();
      if (C.S.tab === 'campaigns' && CP.list.some(function (c) { return c.status === 'scheduled' || c.status === 'sending'; })) {
        CP.timer = setTimeout(function () { if (C.S.tab === 'campaigns' && $('#cp-list')) loadCampaigns(); }, 15000);
      }
    }, function (e) {
      var el = $('#cp-list'); if (el) el.innerHTML = '<div class="crm-empty"><div class="ic">' + ico('alert', 26) + '</div><h3>No se pudieron cargar las campañas</h3><p>' + esc(e.message) + '</p><button type="button" class="crm-btn" data-m="camp-retry">Reintentar</button></div>';
    });
  }
  function scheduleText(s) {
    if (!s) return '';
    var t = s.mode === 'at' && s.startAt ? 'Inicio ' + fmtTz(s.startAt, s.tz || 'America/Caracas') : 'Inicio inmediato';
    if (s.batchSize) t += ' · ' + s.batchSize + ' cada ' + s.intervalMin + ' min';
    if (s.window) t += ' · ' + s.window.fromHour + ':00–' + s.window.toHour + ':00' + (s.window.weekdaysOnly ? ' (lun-vie)' : '');
    return t;
  }
  function paintCampaigns() {
    var el = $('#cp-list'); if (!el) return;
    if (!CP.list.length) {
      el.innerHTML = '<div class="crm-empty"><div class="ic">' + ico('send', 28) + '</div><h3>Todavía no hay campañas</h3><p>Una campaña elige los destinatarios, el remitente y el mensaje, y se envía ahora o según el cronograma que programes.</p><button type="button" class="crm-btn pri" data-m="camp-new">' + ico('plus') + ' Nueva campaña</button></div>';
      return;
    }
    el.innerHTML = '<div class="crm-tw"><table class="crm-table fit stack"><colgroup><col style="width:26%"><col style="width:19%"><col style="width:13%"><col style="width:22%"><col style="width:9%"><col style="width:11%"></colgroup><thead><tr><th>Campaña</th><th>Remitente</th><th>Estado</th><th>Progreso</th><th>Creada</th><th class="kc-act"></th></tr></thead><tbody>' +
      CP.list.map(function (c) {
        return '<tr data-id="' + esc(c.id) + '"><td class="nm" data-l="Campaña"><div><b>' + esc(c.name) + '</b><div class="crm-sub">' + esc(c.subject || '(sin asunto)') + '</div></div></td><td data-l="Remitente"><div>' + esc(c.senderName) + '<div class="crm-sub">' + esc(c.sender) + '</div></div></td>' +
          '<td data-l="Estado"><div>' + badge(c.status) + (c.lastError ? '<div class="crm-sub" style="color:#C23B3B">' + esc(c.lastError) + '</div>' : '') + '</div></td><td data-l="Progreso"><div style="flex:1">' + (c.status === 'draft' ? '<span class="crm-sub">Sin lanzar</span>' : progress(c) + miniStats(c)) + '</div></td>' +
          '<td class="crm-sub" data-l="Creada">' + C.fmtDay(c.createdAt) + '</td><td class="kc-act" data-l="" style="white-space:nowrap"><button type="button" class="crm-btn sm" data-m="camp-open">' + (c.status === 'draft' ? 'Editar' : 'Ver') + '</button></td></tr>';
      }).join('') + '</tbody></table></div>';
  }

  /* ---------------------------------------------------------------- campañas: detalle */
  var DET = null;
  function openCampaign(id) {
    api('campaigns.get', { id: id }).then(function (r) {
      var c = r.campaign;
      if (c.status === 'draft') { wizard(null, c); return; }
      DET = { id: id, status: '', rpage: 1, rstatus: '', timer: null, links: r.links || [], wh: r.webhook || {} };
      var m = openModal({ title: c.name, size: 'lg', body: '<div data-det></div>', footer: '<div data-actions class="crm-row" style="width:100%"></div>', onClose: function () { clearTimeout(DET && DET.timer); DET = null; } });
      DET.m = m;
      paintDetail(c);
      C.delegate(m.el, 'click', '[data-d]', function (e, t) { detAction(t.getAttribute('data-d'), t); });
      m.el.addEventListener('change', function (e) { if (e.target.id === 'det-st') { DET.rstatus = e.target.value; DET.rpage = 1; loadRecipients(); } });
      loadRecipients();
      poll();
    }, function (e) { toast(e.message, 'err'); });
  }
  function poll() {
    if (!DET) return;
    clearTimeout(DET.timer);
    DET.timer = setTimeout(function () {
      if (!DET) return;
      api('campaigns.get', { id: DET.id }).then(function (r) {
        if (!DET) return;
        DET.links = r.links || []; DET.wh = r.webhook || {};
        if (['scheduled', 'sending', 'paused'].indexOf(r.campaign.status) >= 0) { paintDetail(r.campaign); loadRecipients(true); }
        else { DET.c = r.campaign; paintResults(); }   // terminada: solo se refrescan los resultados (siguen llegando aperturas)
        poll();
      }, function () { poll(); });
    }, ['scheduled', 'sending', 'paused'].indexOf(DET.status) >= 0 ? 8000 : 30000);
  }
  function paintDetail(c) {
    if (!DET) return;
    DET.c = c; DET.status = c.status;
    var k = c.counts || { pending: 0, sent: 0, error: 0, skipped: 0, cancelled: 0 }, el = DET.m.el;
    el.querySelector('[data-det]').innerHTML =
      '<div class="crm-row" style="margin-bottom:10px">' + badge(c.status) + '<span class="crm-sub">' + esc(c.senderName) + ' &lt;' + esc(c.sender) + '&gt;</span></div>' +
      (c.lastError ? '<div class="crm-err">' + esc(c.lastError) + '</div>' : '') +
      '<div class="crm-kpis"><div class="crm-kpi"><b>' + num(c.total) + '</b><span>Destinatarios</span></div><div class="crm-kpi"><b style="color:#12805A">' + num(k.sent) + '</b><span>Enviados</span></div><div class="crm-kpi"><b>' + num(k.pending) + '</b><span>Pendientes</span></div>' +
      '<div class="crm-kpi"><b style="color:#C23B3B">' + num(k.error) + '</b><span>Con error</span></div><div class="crm-kpi"><b>' + num(k.skipped + k.cancelled) + '</b><span>Omitidos / cancelados</span></div></div>' + progress(c) +
      '<div data-res></div>' +
      '<dl class="crm-sp" style="margin:14px 0"><dt>Asunto</dt><dd>' + esc(c.subject) + '</dd><dt>Responder a</dt><dd>' + esc(c.replyTo || '—') + '</dd><dt>Programación</dt><dd>' + esc(scheduleText(c.schedule)) + '</dd><dt>Lanzada</dt><dd>' + C.fmtDate(c.launchedAt) + '</dd>' +
      (c.finishedAt ? '<dt>Finalizada</dt><dd>' + C.fmtDate(c.finishedAt) + '</dd>' : '') + '</dl>' +
      '<div class="crm-row" style="margin:16px 0 8px"><b class="crm-h4" style="margin:0">Destinatarios</b><span class="crm-grow"></span><select id="det-st" class="crm-in" style="width:auto" aria-label="Filtrar por estado"><option value="">Todos</option><option value="sent">Enviados</option><option value="pending">Pendientes</option><option value="error">Con error</option><option value="skipped">Omitidos</option><option value="cancelled">Cancelados</option><optgroup label="Por actividad"><option value="opened">Abrieron</option><option value="unopened">Sin abrir</option><option value="clicked">Hicieron clic</option><option value="bounced">Rebotaron</option><option value="complained">Marcaron spam</option><option value="unsubscribed">Se dieron de baja</option></optgroup></select></div>' +
      '<div data-rec></div>';
    el.querySelector('#det-st').value = DET.rstatus;
    paintResults();
    var canPause = c.status === 'scheduled' || c.status === 'sending', canCancel = canPause || c.status === 'paused';
    el.querySelector('[data-actions]').innerHTML =
      (canPause ? '<button type="button" class="crm-btn" data-d="pause">' + ico('pause', 14) + ' Pausar</button>' : '') +
      (c.status === 'paused' ? '<button type="button" class="crm-btn blue" data-d="resume">' + ico('play', 14) + ' Reanudar</button>' : '') +
      (canCancel ? '<button type="button" class="crm-btn danger" data-d="cancel">Cancelar campaña</button>' : '<button type="button" class="crm-btn danger" data-d="delete">' + ico('trash', 14) + ' Eliminar</button>') +
      '<span class="crm-grow"></span><button type="button" class="crm-btn" data-d="dup">' + ico('copy', 14) + ' Duplicar</button><button type="button" class="crm-btn pri" data-close>Cerrar</button>';
    if (DET.recHtml) el.querySelector('[data-rec]').innerHTML = DET.recHtml;
  }
  function tile(val, label, sub, color) {
    return '<div class="crm-kpi"><b' + (color ? ' style="color:' + color + '"' : '') + '>' + val + '</b><span>' + label + '</span>' + (sub ? '<small>' + sub + '</small>' : '') + '</div>';
  }
  function paintResults() {
    if (!DET || !DET.c) return;
    var host = DET.m.el.querySelector('[data-res]'); if (!host) return;
    var c = DET.c, s = c.stats, k = c.counts || {}, links = DET.links || [], wh = DET.wh || {};
    if (!s || !k.sent) { host.innerHTML = ''; return; }
    var hook = s.delivered > 0 || s.bounced > 0 || s.complained > 0, track = c.track !== false, base = engBase(c);
    var needHook = wh.configured ? 'esperando avisos de Resend' : 'requiere el webhook';
    var html = '<div class="crm-h4" style="margin:18px 0 0">Resultados</div><div class="crm-kpis">' +
      tile(hook ? num(s.delivered) : '—', 'Entregados', hook ? pct(s.delivered, k.sent) + ' de los enviados' : needHook) +
      tile(track ? num(s.opened) : '—', 'Abiertos', track ? pct(s.opened, base) + (s.opens > s.opened ? ' · ' + num(s.opens) + ' aperturas' : '') : 'medición desactivada', '#17817D') +
      tile(track ? num(s.clicked) : '—', 'Hicieron clic', track ? pct(s.clicked, base) + (s.clicks > s.clicked ? ' · ' + num(s.clicks) + ' clics' : '') : 'medición desactivada', '#12805A') +
      tile(track ? num(Math.max(0, base - s.opened)) : '—', 'Sin abrir', track ? pct(Math.max(0, base - s.opened), base) + ' · sin leer o borrados' : 'medición desactivada') +
      tile(hook ? num(s.bounced) : '—', 'Rebotados', hook ? pct(s.bounced, k.sent) + (s.hardBounced ? ' · ' + num(s.hardBounced) + (s.hardBounced === 1 ? ' definitivo' : ' definitivos') : '') : needHook, s.bounced ? '#C23B3B' : '') +
      tile(hook ? num(s.complained) : '—', 'Marcaron spam', hook ? pct(s.complained, base) : needHook, s.complained ? '#C23B3B' : '') +
      tile(num(s.unsubscribed), 'Bajas', pct(s.unsubscribed, base)) + '</div>';
    if (!hook) html += '<div class="crm-note">' + (wh.configured ? 'El webhook de Resend está configurado pero todavía no ha llegado ningún aviso de esta campaña.' : 'Para ver <b>entregados, rebotes y spam</b> conecta el webhook de Resend (pestaña «Envío», apartado «Cómo dejarlo listo»). Aperturas, clics y bajas ya se miden sin configurar nada.') + '</div>';
    html += '<details class="crm-note" style="margin-top:0"><summary style="cursor:pointer;font-weight:700">Cómo leer estos números</summary><ul style="margin:8px 0 0;padding-left:18px;line-height:1.6">' +
      '<li><b>Abiertos</b> es una cifra orientativa: Apple Mail y algunos antivirus abren los correos solos (suben el dato) y los programas que bloquean imágenes no se cuentan (lo bajan). Un clic cuenta también como apertura.</li>' +
      '<li><b>Clics</b>: algunos filtros de seguridad de empresas siguen los enlaces nada más recibir el correo, así que puede haber clics que no son de una persona.</li>' +
      '<li><b>Sin abrir</b> agrupa a quien lo dejó sin leer y a quien lo borró: ningún correo avisa de que se ha borrado, por eso no se puede medir por separado.</li>' +
      '<li><b>Spam</b> solo lo comunican algunos proveedores (Gmail, por ejemplo, no lo hace), así que la cifra real es mayor o igual.</li>' +
      '<li><b>Rebotados</b>: los definitivos (la dirección no existe) y quienes marcan spam se excluyen automáticamente de futuras campañas.</li></ul></details>';
    if (track && links.length) {
      html += '<div class="crm-h4" style="margin:16px 0 6px">Enlaces más pulsados</div><div class="crm-tw" style="max-height:220px"><table class="crm-table fit"><colgroup><col style="width:68%"><col style="width:16%"><col style="width:16%"></colgroup><thead><tr><th>Enlace</th><th style="text-align:right">Personas</th><th style="text-align:right">Clics</th></tr></thead><tbody>' +
        links.map(function (l) { var u = String(l.url); return '<tr><td><span title="' + esc(u) + '">' + esc(u.replace(/^https?:\/\//i, '')) + '</span></td><td style="text-align:right">' + num(l.uniques) + '</td><td style="text-align:right">' + num(l.clicks) + '</td></tr>'; }).join('') + '</tbody></table></div>';
    } else if (track && s.opened === 0 && s.clicked === 0 && k.sent) {
      html += '<div class="crm-sub" style="margin-top:6px">Todavía no se ha registrado ninguna apertura ni clic.</div>';
    }
    host.innerHTML = html;
  }
  function activityChips(x) {
    var a = [];
    if (x.complained) a.push(['Spam', 'bad']);
    if (x.bounced) a.push([x.bounced === 'permanent' || x.bounced === 'suppressed' ? 'Rebotó' : 'Rebote temporal', 'bad']);
    if (x.unsubscribed) a.push(['Baja', 'warn']);
    if (x.clicked) a.push(['Clic' + (x.clickCount > 1 ? ' ×' + x.clickCount : ''), 'ok']);
    if (x.opened) a.push(['Abierto' + (x.openCount > 1 ? ' ×' + x.openCount : ''), 'blue']);
    else if (x.delivered && !x.bounced) a.push(['Entregado', '']);
    return a.map(function (b) { return '<span class="crm-badge ' + b[1] + '">' + b[0] + '</span>'; }).join(' ');
  }
  function loadRecipients(silent) {
    if (!DET) return;
    var id = DET.id;
    return api('campaigns.recipients', { id: id, page: DET.rpage, status: DET.rstatus }).then(function (r) {
      if (!DET || DET.id !== id) return;
      var pages = Math.max(1, Math.ceil(r.total / r.pageSize));
      var st = { pending: ['Pendiente', 'blue'], sending: ['Enviando', 'blue'], sent: ['Enviado', 'ok'], error: ['Error', 'bad'], skipped: ['Omitido', ''], cancelled: ['Cancelado', ''] };
      DET.recHtml = r.rows.length ? '<div class="crm-tw" style="max-height:340px"><table class="crm-table fit stack"><colgroup><col style="width:17%"><col style="width:24%"><col style="width:11%"><col style="width:20%"><col style="width:14%"><col style="width:14%"></colgroup><thead><tr><th>Contacto</th><th>Correo</th><th>Estado</th><th>Actividad</th><th>Programado</th><th>Detalle</th></tr></thead><tbody>' +
        r.rows.map(function (x) { var s = st[x.status] || [x.status, '']; return '<tr><td data-l="Contacto">' + esc(x.name || '—') + '</td><td data-l="Correo">' + esc(x.email) + '</td><td data-l="Estado"><span class="crm-badge ' + s[1] + '">' + s[0] + '</span></td><td data-l="Actividad"><div style="display:flex;flex-wrap:wrap;gap:4px">' + (activityChips(x) || '<span class="crm-sub">—</span>') + '</div></td><td class="crm-sub" data-l="Programado">' + C.fmtDate(x.sentAt || x.sendAt) + '</td><td class="crm-sub" data-l="Detalle">' + esc(x.error) + '</td></tr>'; }).join('') +
        '</tbody></table></div><div class="crm-pager"><span>' + num(r.total) + ' en total</span><span class="crm-row"><button type="button" class="crm-ib" data-d="rprev"' + (r.page <= 1 ? ' disabled' : '') + ' aria-label="Anterior">' + ico('left', 16) + '</button><span>Página ' + r.page + ' de ' + pages + '</span><button type="button" class="crm-ib" data-d="rnext"' + (r.page >= pages ? ' disabled' : '') + ' aria-label="Siguiente">' + ico('right', 16) + '</button></span></div>'
        : '<div class="crm-sub" style="padding:14px 0">No hay destinatarios con este filtro.</div>';
      var host = DET.m.el.querySelector('[data-rec]'); if (host) host.innerHTML = DET.recHtml;
    }, function (e) { if (!silent) toast(e.message, 'err'); });
  }
  function detAction(a, btn) {
    if (!DET) return;
    var id = DET.id, c = DET.c;
    if (a === 'rprev') { DET.rpage = Math.max(1, DET.rpage - 1); return loadRecipients(); }
    if (a === 'rnext') { DET.rpage++; return loadRecipients(); }
    function run(op, msg) { return busy(btn, '…', function () { return api('campaigns.action', { id: id, op: op }); }).then(function (r) { if (DET) paintDetail(r.campaign); toast(msg); poll(); loadCampaignsIfOpen(); }, function (e) { toast(e.message, 'err'); }); }
    if (a === 'pause') return run('pause', 'Campaña pausada: no se enviará nada hasta que la reanudes.');
    if (a === 'resume') return run('resume', 'Campaña reanudada.');
    if (a === 'cancel') return confirmDlg({ title: 'Cancelar campaña', danger: true, okLabel: 'Cancelar campaña', message: 'Se cancelarán los envíos que aún no han salido (' + num((c.counts || {}).pending) + '). Los ya enviados no se pueden recuperar.' }).then(function (ok) { if (ok) run('cancel', 'Campaña cancelada.'); });
    if (a === 'delete') return confirmDlg({ title: 'Eliminar campaña', danger: true, okLabel: 'Eliminar', message: 'Se borrará la campaña y su historial de envíos. Esta acción no se puede deshacer.' }).then(function (ok) {
      if (!ok) return;
      api('campaigns.delete', { id: id }).then(function () { toast('Campaña eliminada.'); DET.m.close(); loadCampaignsIfOpen(); }, function (e) { toast(e.message, 'err'); });
    });
    if (a === 'dup') { var cc = c; DET.m.close(); wizard(null, Object.assign({}, cc, { id: null, name: cc.name + ' (copia)', status: 'draft' })); }
  }
  function loadCampaignsIfOpen() { if (C.S.tab === 'campaigns' && $('#cp-list')) loadCampaigns(); }

  /* ---------------------------------------------------------------- campañas: asistente */
  var W = null;
  function defaultSchedule() { return { mode: 'now', startLocal: '', tz: BROWSER_TZ, batch: false, batchSize: 50, intervalMin: 30, windowOn: false, fromHour: 9, toHour: 18, weekdaysOnly: true }; }
  function newCampaign(opts) {
    opts = opts || {};
    syncSenders();
    var init = { name: '', sender: DEFAULT_SENDER(), senderName: '', replyTo: '', subject: '', html: '', target: opts.target || { all: true }, count: opts.count, schedule: defaultSchedule() };
    if (opts.template) {
      api('templates.get', { id: opts.template }).then(function (r) { init.subject = r.template.subject; init.html = r.template.html; init.name = r.template.name; init.templateId = opts.template; wizard(init); }, function (e) { toast(e.message, 'err'); });
      return;
    }
    wizard(init);
  }
  // `init`: datos de partida (campaña nueva o borrador cargado del servidor).
  function wizard(init, draft) {
    var src = draft || init;
    var target = src.target || { all: true };
    var sch = Object.assign(defaultSchedule(), (src.schedule && src.schedule.ui) || {});
    W = {
      id: draft && draft.id ? draft.id : null, dirty: false, force: false, seq: 0,
      mode: target.none ? 'none' : (target.ids ? 'ids' : (target.filters ? 'filter' : 'all')), extra: target.extra || '', ids: target.ids || [], idsCount: src.count || (target.ids ? target.ids.length : 0),
      filters: Object.assign({ q: '', plan: '', ciudad: '', contacted: '' }, target.filters || {}), schedule: sch
    };
    var senderOpts = SENDERS.map(function (s) { return '<option value="' + s[0] + '">' + esc(s[0]) + ' — ' + esc(s[1]) + '</option>'; }).join('');
    var m = openModal({
      title: draft && draft.id ? 'Editar borrador' : 'Nueva campaña de correo', size: 'xl', sub: 'Elige los destinatarios, el mensaje y cuándo enviarlo.',
      canClose: function () {
        if (!W || W.force || !W.dirty) return true;
        confirmDlg({ title: 'Descartar cambios', danger: true, okLabel: 'Descartar', message: 'Hay cambios sin guardar. ¿Cerrar sin guardar el borrador?' }).then(function (ok) { if (ok) { W.force = true; m.close(); } });
        return false;
      },
      onClose: function () { W = null; },
      body: '<div class="crm-err" data-err hidden></div>' +
        '<label class="crm-lbl" style="max-width:520px">Nombre de la campaña (solo para ti) *<input class="crm-in" data-f="name" maxlength="120" placeholder="Ej.: Renovación plan Platinum — Caracas" data-autofocus></label>' +
        // 1. Destinatarios
        '<div class="crm-sec"><div class="crm-h4">1. Destinatarios</div><p>Recibirán el correo los contactos que tengan correo electrónico y no se hayan dado de baja.</p>' +
        '<label class="crm-chk"><input type="radio" name="w-mode" value="all"><span>Todos los contactos</span></label>' +
        '<label class="crm-chk"><input type="radio" name="w-mode" value="filter"><span>Solo los que cumplan estos filtros</span></label>' +
        '<div class="crm-g3" data-filters style="margin:6px 0 4px 26px"><label class="crm-lbl">Búsqueda<input class="crm-in" data-w="q" placeholder="Nombre, apellido, notas…"></label>' +
        '<label class="crm-lbl">Plan contratado<select class="crm-in" data-w="plan"></select></label>' +
        '<label class="crm-lbl">Ciudad<select class="crm-in" data-w="ciudad"></select></label>' +
        '<label class="crm-lbl">Envíos previos<select class="crm-in" data-w="contacted"><option value="">Da igual</option><option value="never">Solo los que nunca han recibido un correo</option><option value="yes">Solo los que ya recibieron alguno</option></select></label></div>' +
        (W.mode === 'ids' ? '<label class="crm-chk"><input type="radio" name="w-mode" value="ids"><span>La selección que hiciste en la tabla (<b>' + num(W.ids.length) + '</b> contactos)</span></label>' : '') +
        '<label class="crm-chk"><input type="radio" name="w-mode" value="none"><span>Ninguno de la base de datos: solo los correos que escriba aquí abajo</span></label>' +
        '<div style="margin-top:14px"><label class="crm-lbl">Añadir otros correos <small>(opcional · personas que no están en tu base de datos)</small>' +
        '<textarea class="crm-in" data-ex rows="3" maxlength="200000" placeholder="uno@ejemplo.com, otro@ejemplo.com&#10;También puede pegar una columna de Excel o escribir «Nombre &lt;correo@dominio.com&gt;»"></textarea></label>' +
        '<div class="crm-sub" data-ex-info style="margin-top:6px;line-height:1.5"></div></div>' +
        '<div class="crm-tl" data-aud>Calculando destinatarios…</div></div>' +
        // 2. Remitente
        '<div class="crm-sec"><div class="crm-h4">2. Remitente</div><p>Desde qué dirección sale el correo.</p><div class="crm-g3">' +
        '<label class="crm-lbl">Enviar desde *<select class="crm-in" data-f="sender">' + senderOpts + '</select></label>' +
        '<label class="crm-lbl">Nombre que verá el destinatario<input class="crm-in" data-f="senderName" maxlength="80"></label>' +
        '<label class="crm-lbl">Responder a <small>(opcional)</small><input class="crm-in" type="email" data-f="replyTo" placeholder="Si es distinto del remitente"></label></div><div data-sender-note></div></div>' +
        // 3. Mensaje
        '<div class="crm-sec"><div class="crm-h4">3. Mensaje</div><div class="crm-g2"><label class="crm-lbl">Asunto *<input class="crm-in" data-f="subject" maxlength="300" placeholder="Ej.: {{nombre|Hola}}, novedades de tu plan"></label>' +
        '<label class="crm-lbl">Partir de una plantilla<select class="crm-in" data-tpl><option value="">— Escribir desde cero —</option></select></label></div><div data-editor></div>' +
        '<div class="crm-row" style="margin-top:10px"><button type="button" class="crm-btn sm" data-w-act="savetpl">' + ico('code', 13) + ' Guardar este mensaje como plantilla</button><button type="button" class="crm-btn sm" data-w-act="test">' + ico('send', 13) + ' Enviar prueba</button></div>' +
        '<label class="crm-chk" style="margin-top:12px"><input type="checkbox" data-f="track"><span><b>Medir aperturas y clics</b> — añade una imagen invisible y hace pasar los enlaces por previsionfamiliar.com.ve para saber cuántos abren y pulsan. Desmárcalo si prefieres no medir. El enlace de baja nunca se modifica.</span></label></div>' +
        // 4. Programación
        '<div class="crm-sec"><div class="crm-h4">4. Cuándo enviar</div><p>Envía de golpe o reparte los envíos en el tiempo (recomendable en listas grandes para cuidar la reputación del dominio).</p>' +
        '<label class="crm-chk"><input type="radio" name="w-when" value="now"><span>Empezar en cuanto lance la campaña</span></label>' +
        '<label class="crm-chk"><input type="radio" name="w-when" value="at"><span>Programar el inicio para una fecha y hora</span></label>' +
        '<div class="crm-g3" style="margin:4px 0 6px 26px"><label class="crm-lbl">Fecha y hora de inicio<input class="crm-in" type="datetime-local" data-s="startLocal"></label>' +
        '<label class="crm-lbl">Zona horaria<select class="crm-in" data-s="tz">' + TZS.map(function (z) { return '<option>' + esc(z) + '</option>'; }).join('') + '</select></label></div>' +
        '<label class="crm-chk"><input type="checkbox" data-s="batch"><span>Enviar por tandas</span></label>' +
        '<div class="crm-g3" style="margin:4px 0 6px 26px"><label class="crm-lbl">Correos por tanda<input class="crm-in" type="number" min="1" max="500" data-s="batchSize"></label><label class="crm-lbl">Minutos entre tandas<input class="crm-in" type="number" min="1" max="1440" data-s="intervalMin"></label></div>' +
        '<label class="crm-chk"><input type="checkbox" data-s="windowOn"><span>Enviar solo dentro de un horario</span></label>' +
        '<div class="crm-g3" style="margin:4px 0 6px 26px"><label class="crm-lbl">Desde las<select class="crm-in" data-s="fromHour">' + hours(0, 23) + '</select></label><label class="crm-lbl">Hasta las<select class="crm-in" data-s="toHour">' + hours(1, 24) + '</select></label>' +
        '<label class="crm-chk" style="align-self:end;padding-bottom:12px"><input type="checkbox" data-s="weekdaysOnly"><span>Solo de lunes a viernes</span></label></div>' +
        '<div class="crm-tl" data-tl>—</div></div>',
      footer: '<span class="crm-sub" data-saved></span><span class="crm-grow"></span><button type="button" class="crm-btn" data-close>Cerrar</button><button type="button" class="crm-btn" data-w-act="draft">Guardar borrador</button><button type="button" class="crm-btn blue" data-w-act="launch">' + ico('send', 14) + ' Programar y enviar</button>'
    });
    W.m = m;
    var el = m.el;
    function F(n) { return el.querySelector('[data-f="' + n + '"]'); }
    // valores iniciales
    F('name').value = (src.name || '');
    F('sender').value = src.sender || DEFAULT_SENDER();
    F('senderName').value = src.senderName || senderName(F('sender').value);
    F('replyTo').value = src.replyTo || '';
    F('subject').value = src.subject || '';
    F('track').checked = src.track !== false;
    el.querySelector('[name="w-mode"][value="' + W.mode + '"]').checked = true;
    el.querySelector('[data-ex]').value = W.extra || '';
    // Opciones de plan y ciudad según la base. Un valor guardado que ya no exista se conserva
    // (no coincide con nadie): si se perdiera, un borrador filtrado podría acabar enviándose a todos.
    function fillFacetSelects(values) {
      var fc = C.S.facets || {}, vals = function (list) { return (list || []).map(function (x) { return [x.v, x.v]; }); };
      [['plan', 'Todos', vals(fc.plans).concat([['__none', 'Sin plan']]), 'Sin plan'], ['ciudad', 'Todas', vals(fc.ciudades).concat([['__none', 'Sin ciudad']]), 'Sin ciudad']].forEach(function (d) {
        var sel = el.querySelector('[data-w="' + d[0] + '"]'); if (!sel) return;
        var cur = values ? (values[d[0]] || '') : sel.value;
        var opts = [['', d[1]]].concat(d[2]);
        if (cur && !opts.some(function (o) { return o[0] === cur; })) opts.push([cur, cur === '__none' ? d[3] : cur]);
        sel.innerHTML = opts.map(function (o) { return '<option value="' + esc(o[0]) + '">' + esc(o[1]) + '</option>'; }).join('');
        sel.value = cur;
      });
    }
    fillFacetSelects(W.filters);
    Object.keys(W.filters).forEach(function (k) { var x = el.querySelector('[data-w="' + k + '"]'); if (x) x.value = W.filters[k] || ''; });
    el.querySelector('[name="w-when"][value="' + W.schedule.mode + '"]').checked = true;
    Object.keys(W.schedule).forEach(function (k) {
      var x = el.querySelector('[data-s="' + k + '"]'); if (!x) return;
      if (x.type === 'checkbox') x.checked = !!W.schedule[k]; else x.value = W.schedule[k];
    });
    var ed = messageEditor(el.querySelector('[data-editor]'), { subjectEl: F('subject'), senderName: function () { return F('senderName').value || senderName(F('sender').value); }, senderEmail: function () { return F('sender').value; } });
    ed.set(src.html || '');
    W.ed = ed;
    // plantillas disponibles
    (TP.list ? Promise.resolve() : api('templates.list').then(function (r) { TP.list = r.templates; }).catch(function () { TP.list = []; })).then(function () {
      var sel = el.querySelector('[data-tpl]'); if (!sel) return;
      (TP.list || []).forEach(function (t) { var o = document.createElement('option'); o.value = t.id; o.textContent = t.name; sel.appendChild(o); });
      if (src.templateId) sel.value = src.templateId;
    });
    if (!C.S.senders) api('senders.status').then(function (r) { C.S.senders = r; senderNote(); }, function () { /* sin datos */ });
    if (!C.S.facets) C.loadFacets().then(function () { if (W) fillFacetSelects(); });

    function senderNote() {
      var note = el.querySelector('[data-sender-note]'), s = C.S.senders; if (!note) return;
      if (!s) { note.innerHTML = ''; return; }
      var cur = (s.senders || []).filter(function (x) { return x.email === F('sender').value; })[0];
      var html = '';
      if (!s.configured) html = '<div class="crm-warn">El envío todavía no está configurado (falta la clave de Resend). Puedes preparar y guardar la campaña, pero no lanzarla. Mira la pestaña «Envío».</div>';
      else if (cur && cur.status === 'nokey') html = '<div class="crm-warn">No hay clave de Resend para el dominio de <b>' + esc(cur.email) + '</b>. Añade <code>' + esc(cur.keyVar) + '</code> (o la clave general <code>RESEND_API_KEY</code>) en Vercel. Mira la pestaña «Envío».</div>';
      else if (cur && (cur.status === 'missing' || cur.status === 'pending' || cur.status === 'failed' || cur.status === 'temporary_failure')) html = '<div class="crm-warn">El dominio de <b>' + esc(cur.email) + '</b> ' + (cur.status === 'missing' ? 'no está dado de alta en Resend' : 'aún no está verificado en Resend') + '. Verifícalo en resend.com/domains antes de lanzar la campaña.</div>';
      note.innerHTML = html;
    }
    senderNote();

    /* --- lectura de formulario --- */
    // Filtros del formulario; los que vienen de la tabla de contactos y no tienen campo aquí (correo, baja…) se conservan.
    function curFilters() { var o = {}; Object.keys(W.filters).forEach(function (k) { var inp = el.querySelector('[data-w="' + k + '"]'); var v = String(inp ? inp.value : (W.filters[k] || '')).trim(); if (v) o[k] = v; }); return o; }
    function curTarget() {
      var mode = el.querySelector('[name="w-mode"]:checked').value;
      var t;
      if (mode === 'ids') t = { ids: W.ids };
      else if (mode === 'filter') t = { filters: curFilters() };   // sin ningún filtro elegido NO significa «todos»
      else if (mode === 'none') t = { none: true };
      else t = { all: true };
      var ex = el.querySelector('[data-ex]').value;
      if (ex.trim()) t.extra = ex;   // correos escritos a mano (no están en la base)
      return t;
    }
    // Resumen de lo que se ha escrito en «Añadir otros correos».
    function extraSummary(ex) {
      if (!ex || !(ex.valid || ex.invalidCount)) return '';
      var p = [], pl = function (n, one, many) { return num(n) + ' ' + (n === 1 ? one : many); };
      if (ex.fresh) p.push('<b>' + pl(ex.fresh, 'correo nuevo', 'correos nuevos') + '</b> (se guardará' + (ex.fresh === 1 ? '' : 'n') + ' en tu base de datos: hace falta para que funcione su enlace de baja)');
      if (ex.inBase) p.push(pl(ex.inBase, 'ya está', 'ya están') + ' en tu base');
      if (ex.inBaseUnsub) p.push(pl(ex.inBaseUnsub, 'se dio', 'se dieron') + ' de baja antes y no recibirá' + (ex.inBaseUnsub === 1 ? '' : 'n') + ' nada');
      if (ex.duplicates) p.push(pl(ex.duplicates, 'repetido', 'repetidos'));
      var html = p.join(' · ');
      if (ex.invalidCount) html += (html ? '<br>' : '') + '<span style="color:#C23B3B">' + pl(ex.invalidCount, 'no es válido', 'no son válidos') + ': ' + ex.invalid.map(function (x) { return '«' + esc(x) + '»'; }).join(', ') + (ex.invalidCount > ex.invalid.length ? '…' : '') + '</span>';
      return html;
    }
    function curSchedule() {
      var s = {}; el.querySelectorAll('[data-s]').forEach(function (x) { var k = x.getAttribute('data-s'); s[k] = x.type === 'checkbox' ? x.checked : (x.type === 'number' ? Number(x.value) : x.value); });
      s.mode = el.querySelector('[name="w-when"]:checked').value;
      return s;
    }
    function schedulePayload() {
      var s = curSchedule();
      return {
        mode: s.mode, startAt: s.mode === 'at' ? zonedToEpoch(s.startLocal, s.tz) : null, tz: s.tz, batch: !!s.batch, batchSize: s.batch ? s.batchSize : 0, intervalMin: s.batch ? s.intervalMin : 0,
        window: s.windowOn ? { enabled: true, fromHour: s.fromHour, toHour: s.toHour, weekdaysOnly: !!s.weekdaysOnly } : null, ui: s
      };
    }
    function payload() {
      return { id: W.id || undefined, name: F('name').value, sender: F('sender').value, senderName: F('senderName').value, replyTo: F('replyTo').value, subject: F('subject').value, html: ed.get(), track: F('track').checked, target: curTarget(), schedule: schedulePayload() };
    }
    function syncVisibility() {
      var mode = el.querySelector('[name="w-mode"]:checked').value, s = curSchedule();
      el.querySelector('[data-filters]').style.opacity = mode === 'filter' ? '1' : '.45';
      el.querySelectorAll('[data-w]').forEach(function (x) { x.disabled = mode !== 'filter'; });
      el.querySelector('[data-s="startLocal"]').disabled = s.mode !== 'at';
      ['batchSize', 'intervalMin'].forEach(function (k) { el.querySelector('[data-s="' + k + '"]').disabled = !s.batch; });
      ['fromHour', 'toHour', 'weekdaysOnly'].forEach(function (k) { el.querySelector('[data-s="' + k + '"]').disabled = !s.windowOn; });
    }
    var refreshPreview = C.debounce(function () {
      var seq = ++W.seq, s = schedulePayload(), aud = el.querySelector('[data-aud]'), tl = el.querySelector('[data-tl]');
      if (s.mode === 'at' && !isFinite(s.startAt)) { tl.textContent = 'Elige la fecha y hora de inicio.'; }
      api('campaigns.preview', { target: curTarget(), schedule: s }).then(function (r) {
        if (!W || seq !== W.seq) return;
        var c = r.counts, noneMode = el.querySelector('[name="w-mode"]:checked').value === 'none';
        aud.innerHTML = '<b>' + num(c.eligible) + '</b> destinatario' + (c.eligible === 1 ? '' : 's') + ' recibirá' + (c.eligible === 1 ? '' : 'n') + ' el correo' +
          '<span class="crm-sub">' + (noneMode ? '' : ' · coinciden ' + num(c.total) + ' en tu base' + (c.noEmail ? ' · ' + num(c.noEmail) + ' sin correo' : '') + (c.unsub ? ' · ' + num(c.unsub) + ' de baja' : '')) + (c.extraEligible ? ' · ' + num(c.extraEligible) + ' añadido' + (c.extraEligible === 1 ? '' : 's') + ' a mano' : '') + '</span>';
        el.querySelector('[data-ex-info]').innerHTML = extraSummary(r.extra);
        if (el.querySelector('[name="w-mode"]:checked').value === 'filter' && !Object.keys(curFilters()).length) aud.innerHTML = '<b>Elige al menos un filtro</b> (plan, ciudad…), o marca «Todos los contactos».' + (c.extraEligible ? ' <span class="crm-sub">· ' + num(c.extraEligible) + ' añadidos a mano</span>' : '');
        W.eligible = c.eligible;
        if (r.scheduleError) tl.innerHTML = '<span style="color:#C23B3B">' + esc(r.scheduleError) + '</span>';
        else if (r.timeline) {
          var tz = s.tz;
          tl.innerHTML = '<b>Primer envío:</b> ' + esc(fmtTz(r.timeline.first, tz)) + '<br><b>Último envío:</b> ' + esc(fmtTz(r.timeline.last, tz)) + (r.timeline.batches > 1 ? ' <span class="crm-sub">· ' + num(r.timeline.batches) + ' tandas</span>' : '') + ' <span class="crm-sub">(' + esc(tz) + ')</span>';
        } else tl.textContent = c.eligible ? '—' : 'No hay destinatarios con correo y sin baja con estos criterios.';
      }, function (e) { if (W && seq === W.seq) aud.innerHTML = '<span style="color:#C23B3B">' + esc(e.message) + '</span>'; });
    }, 350);
    function changed() { W.dirty = true; syncVisibility(); refreshPreview(); }
    syncVisibility(); refreshPreview(); W.dirty = false;
    el.addEventListener('input', function (e) { if (e.target.closest('.crm-mb')) { W.dirty = true; if (e.target.hasAttribute('data-w') || e.target.hasAttribute('data-s') || e.target.hasAttribute('data-ex')) changed(); } });
    el.addEventListener('change', function (e) {
      var t = e.target; W.dirty = true;
      if (t.name === 'w-mode' || t.name === 'w-when' || t.hasAttribute('data-w') || t.hasAttribute('data-s')) changed();
      else if (t.getAttribute('data-f') === 'sender') { var prev = F('senderName').value; if (!prev || SENDERS.some(function (s) { return s[1] === prev; })) F('senderName').value = senderName(t.value); senderNote(); ed.refresh(); }
      else if (t.hasAttribute('data-tpl')) {
        if (!t.value) return;
        var go = function () { api('templates.get', { id: t.value }).then(function (r) { ed.set(r.template.html); if (r.template.subject) F('subject').value = r.template.subject; if (!F('name').value) F('name').value = r.template.name; ed.refresh(); }, function (er) { toast(er.message, 'err'); }); };
        if (ed.get().trim()) confirmDlg({ title: 'Cargar plantilla', message: 'Se reemplazará el mensaje actual por el de la plantilla.', okLabel: 'Cargar' }).then(function (ok) { if (ok) go(); else t.value = ''; }); else go();
      }
    });
    F('senderName').addEventListener('input', function () { ed.refresh(); });

    /* --- acciones --- */
    var errEl = el.querySelector('[data-err]');
    function fail(msg) { errEl.hidden = false; errEl.textContent = msg; errEl.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); }
    function validate(forLaunch) {
      var p = payload();
      if (!p.name.trim()) { F('name').focus(); return 'Ponle un nombre a la campaña.'; }
      if (!forLaunch) return '';
      if (p.target.filters && !Object.keys(p.target.filters).length && !p.target.extra) return 'Elige al menos un filtro (plan, ciudad…), o marca «Todos los contactos».';
      if (!p.subject.trim()) { F('subject').focus(); return 'Falta el asunto del correo.'; }
      if (!p.html.trim()) return 'El mensaje está vacío.';
      var unk = unknownTokens(p.html + ' ' + p.subject); if (unk.length) return 'El mensaje usa campos que no existen: ' + unk.map(function (t) { return '{{' + t + '}}'; }).join(', ') + '.';
      if (p.schedule.mode === 'at' && !isFinite(p.schedule.startAt)) return 'Elige la fecha y hora de inicio.';
      return '';
    }
    function saveDraft() {
      return api('campaigns.save', payload()).then(function (r) { W.id = r.campaign.id; W.dirty = false; el.querySelector('[data-saved]').textContent = 'Borrador guardado ' + new Date().toLocaleTimeString('es-VE', { hour: '2-digit', minute: '2-digit' }); return r.campaign; });
    }
    C.delegate(el, 'click', '[data-w-act]', function (e, btn) {
      var a = btn.getAttribute('data-w-act'); errEl.hidden = true;
      if (a === 'test') { var p = payload(); testSend(function () { return { sender: p.sender, senderName: p.senderName, replyTo: p.replyTo, subject: p.subject, html: ed.get() }; }); return; }
      if (a === 'savetpl') {
        if (!ed.get().trim()) { toast('Escribe el mensaje antes de guardarlo como plantilla.', 'err'); return; }
        C.ask({ title: 'Guardar como plantilla', label: 'Nombre de la plantilla', value: F('name').value, okLabel: 'Guardar' }).then(function (nm) {
          if (!nm) return;
          api('templates.save', { name: nm, subject: F('subject').value, html: ed.get() }).then(function () { TP.list = null; toast('Plantilla «' + nm + '» guardada.'); }, function (er) { toast(er.message, 'err'); });
        });
        return;
      }
      if (a === 'draft') {
        var v = validate(false); if (v) return fail(v);
        busy(btn, 'Guardando…', saveDraft).then(function () { toast('Borrador guardado.'); loadCampaignsIfOpen(); }, function (er) { fail(er.message); });
        return;
      }
      if (a === 'launch') {
        var v2 = validate(true); if (v2) return fail(v2);
        busy(btn, 'Preparando…', function () {
          return saveDraft().then(function () { return api('campaigns.preview', { target: curTarget(), schedule: schedulePayload() }); }).then(function (pv) {
            if (pv.scheduleError) throw new Error(pv.scheduleError);
            if (pv.extra && pv.extra.invalidCount) throw new Error(pv.extra.invalidCount + ' dirección' + (pv.extra.invalidCount === 1 ? '' : 'es') + ' de «Añadir otros correos» no ' + (pv.extra.invalidCount === 1 ? 'es válida' : 'son válidas') + ': ' + pv.extra.invalid.join(', ') + '. Corrígelas o bórralas antes de enviar.');
            if (!pv.counts.eligible) throw new Error('No hay destinatarios con correo y sin baja con estos criterios.');
            var s = schedulePayload(), tl = pv.timeline;
            return confirmDlg({
              title: 'Confirmar envío', okLabel: 'Programar y enviar', html: true,
              message: 'Se enviará <b>«' + esc(F('subject').value) + '»</b> a <b>' + num(pv.counts.eligible) + '</b> destinatario' + (pv.counts.eligible === 1 ? '' : 's') + ' desde <b>' + esc(F('sender').value) + '</b>.<br><br>' +
                (pv.extra && pv.extra.fresh ? 'Se guardarán <b>' + num(pv.extra.fresh) + '</b> correo' + (pv.extra.fresh === 1 ? '' : 's') + ' nuevo' + (pv.extra.fresh === 1 ? '' : 's') + ' en tu base de datos (hace falta para su enlace de baja).<br><br>' : '') +
                (tl ? 'Primer envío: <b>' + esc(fmtTz(tl.first, s.tz)) + '</b><br>Último envío: <b>' + esc(fmtTz(tl.last, s.tz)) + '</b><br><br>' : '') + 'Podrás pausarla o cancelarla desde la lista de campañas. Los correos ya enviados no se pueden recuperar.'
            });
          }).then(function (ok) {
            if (!ok) return null;
            return api('campaigns.launch', { id: W.id }).then(function (r) { return r; });
          });
        }).then(function (r) {
          if (!r) { loadCampaignsIfOpen(); return; }
          W.force = true; m.close(); C.setTab('campaigns');
          toast('Campaña programada: ' + num(r.campaign.total) + ' correos. Primer envío: ' + fmtTz(r.first, schedulePayload().tz) + '.');
          if (r.restricted) toast('Aviso: tu clave de Resend es de solo envío, así que no se pudo comprobar que el dominio esté verificado.', 'err');
          C.refreshDeliveryDot();
        }, function (er) { fail(er.message); });
      }
    });
  }
  function hours(a, b) { var o = ''; for (var h = a; h <= b; h++) o += '<option value="' + h + '">' + C.pad(h) + ':00</option>'; return o; }

  /* ---------------------------------------------------------------- pestaña Envío */
  function renderDelivery(body) {
    body.innerHTML = '<div class="crm-empty"><span class="crm-spin"></span></div>';
    api('senders.status').then(function (s) {
      C.S.senders = s; syncSenders(); C.refreshDeliveryDot();
      if (C.S.tab !== 'delivery') return;
      function row(ok, title, detail) { return '<div class="crm-sender"><div><b>' + title + '</b><div class="crm-sub">' + detail + '</div></div><span class="crm-badge ' + (ok === true ? 'ok' : ok === false ? 'bad' : 'warn') + '">' + (ok === true ? 'Listo' : ok === false ? 'Falta' : 'Opcional') + '</span></div>'; }
      var own = (s.senders || []).filter(function (x) { return x.keySource === 'own'; }).length;
      var stl = { verified: ['Verificado', 'ok'], pending: ['Pendiente', 'warn'], not_started: ['Pendiente', 'warn'], failed: ['Falló', 'bad'], temporary_failure: ['Fallo temporal', 'warn'], missing: ['No registrado', 'bad'], nokey: ['Sin clave', 'bad'], unknown: ['Sin comprobar', ''] };
      body.innerHTML =
        '<div class="crm-g2" style="gap:16px;align-items:start"><div class="crm-card"><div class="crm-h4">Estado del servicio de envío</div><p class="crm-sub" style="margin:0 0 6px">Los correos salen a través de Resend.</p>' +
        row(s.configured, 'Claves de Resend (RESEND_API_KEY y RESEND_API_KEY_&lt;DOMINIO&gt;)', s.configured ? ((s.generalKey ? 'Clave general configurada' : 'Sin clave general') + ' · ' + num(own) + ' dominio' + (own === 1 ? '' : 's') + ' con clave propia.' + (s.restricted ? ' Alguna clave es de solo envío (no permite comprobar sus dominios desde aquí).' : '') + (s.error ? ' Resend respondió: ' + esc(s.error) : '')) : 'Añádela en Vercel (ver pasos abajo).') +
        row(true, 'Medición de aperturas y clics', 'Activa por defecto en cada campaña, sin configurar nada (se puede desactivar campaña a campaña).') +
        row(s.webhook && s.webhook.secret ? true : null, 'Avisos de Resend: entregados, rebotes y spam (RESEND_WEBHOOK_SECRET)', s.webhook && s.webhook.secret ? (num(s.webhook.accounts) + ' cuenta' + (s.webhook.accounts === 1 ? '' : 's') + ' de Resend · ' + (s.webhook.last ? 'Conectado · último aviso recibido el ' + esc(C.fmtDate(s.webhook.last)) + '.' : 'todavía no ha llegado ningún aviso (llegarán en cuanto salga un correo).')) : 'Sin esto las campañas no muestran entregados, rebotes ni spam. Pasos abajo.') +
        row(s.cronSecret ? true : null, 'Protección del proceso automático (CRON_SECRET)', s.cronSecret ? 'Definida.' : 'No es obligatoria, pero la recomendamos.') +
        '<div class="crm-sender"><div><b>Cola de envíos</b><div class="crm-sub">' + num(s.pending) + ' pendiente' + (s.pending === 1 ? '' : 's') + ' · ' + num(s.due) + ' listo' + (s.due === 1 ? '' : 's') + ' para salir ahora</div></div>' +
        '<button type="button" class="crm-btn sm blue" data-m="queue-run"' + (s.configured ? '' : ' disabled') + '>' + ico('play', 13) + ' Procesar ahora</button></div>' +
        '<p class="crm-sub" style="margin:10px 0 0">Los envíos programados salen solos: el servidor revisa la cola cada pocos minutos. «Procesar ahora» sirve para adelantar lo que ya toca enviar.</p></div>' +
        '<div class="crm-card"><div class="crm-h4">Remitentes</div><p class="crm-sub" style="margin:0 0 6px">Cada dirección necesita su dominio verificado en Resend (SPF y DKIM).</p>' +
        s.senders.map(function (x) { var b = stl[x.status] || [x.status, '']; return '<div class="crm-sender"><div><b>' + esc(x.email) + '</b><div class="crm-sub">' + esc(x.name) + ' · ' + (x.keySource === 'own' ? 'clave propia' : x.keySource === 'general' ? 'clave general' : 'añade <code>' + esc(x.keyVar) + '</code>') + '</div></div><span class="crm-badge ' + b[1] + '">' + b[0] + '</span></div>'; }).join('') +
        '<p class="crm-sub" style="margin:10px 0 0"><a href="https://resend.com/domains" target="_blank" rel="noopener">Gestionar dominios en Resend ↗</a></p></div></div>' +
        '<div class="crm-card" style="margin-top:16px"><div class="crm-h4">Cómo dejarlo listo</div><ol style="margin:8px 0 0;padding-left:20px;line-height:1.7;color:var(--k-ink2)">' +
        '<li>Crea una cuenta en <a href="https://resend.com" target="_blank" rel="noopener">resend.com</a> y añade cada dominio desde el que vayas a enviar. Resend te da los registros DNS (SPF, DKIM) que debes copiar en tu proveedor de dominios; espera a que aparezcan como «Verificado».</li>' +
        '<li>En Resend, crea una <b>API Key</b>. Con permiso «Acceso total» este panel puede además comprobar el estado de los dominios; con «Solo envío» también funciona.</li>' +
        '<li>En Vercel → tu proyecto → Settings → Environment Variables, añade <code>RESEND_API_KEY</code> con esa clave y, si quieres proteger el proceso automático, <code>CRON_SECRET</code> con un texto largo aleatorio. Después, vuelve a desplegar.</li>' +
        '<li>Vuelve a esta pestaña: «Clave de Resend» debe aparecer como <b>Listo</b>. Envía una prueba a tu correo desde Plantillas o Campañas antes del primer envío real.</li>' +
        '<li><b>Dominios repartidos en varias cuentas de Resend:</b> una clave solo envía desde los dominios de su cuenta. Deja en <code>RESEND_API_KEY</code> la clave de la cuenta principal y, para cada dominio que esté en otra cuenta, añade su clave propia con el nombre <code>RESEND_API_KEY_&lt;DOMINIO&gt;</code>, con el dominio en mayúsculas y «_» en lugar de «.» (ej.: <code>RESEND_API_KEY_NEXOMEDAPP_COM</code>). Cada remitente de la derecha indica el nombre exacto que le corresponde. Crea además un webhook en <b>cada</b> cuenta (misma dirección) y guarda el secreto de la segunda como <code>RESEND_WEBHOOK_SECRET_2</code>.</li>' +
        '<li><b>Entregados, rebotes y spam</b> (opcional, recomendado): en Resend → <b>Webhooks</b> → Add Webhook, pon la dirección <code>' + esc((s.webhook && s.webhook.url) || '') + '</code>, marca <code>email.delivered</code>, <code>email.bounced</code>, <code>email.complained</code> y <code>email.suppressed</code>, y copia el <i>Signing Secret</i> (empieza por <code>whsec_</code>). En Vercel añádelo como <code>RESEND_WEBHOOK_SECRET</code> y vuelve a desplegar. Las aperturas, los clics y las bajas no lo necesitan.</li></ol>' +
        '<div class="crm-note" style="margin:14px 0 0"><b>Buenas prácticas:</b> escribe solo a clientes y personas que te dieron su correo, usa tandas pequeñas al principio (50–100 al día) y auméntalas poco a poco, y atiende las bajas: cada correo lleva su enlace de baja y quien lo pulsa queda excluido de todas las campañas. Los planes de Resend tienen límites diarios y mensuales de envío; consúltalos antes de lanzar listas grandes.</div></div>';
    }, function (e) { body.innerHTML = '<div class="crm-empty"><div class="ic">' + ico('alert', 26) + '</div><h3>No se pudo comprobar el servicio</h3><p>' + esc(e.message) + '</p><button type="button" class="crm-btn" data-m="deliv-retry">Reintentar</button></div>'; });
  }

  /* ---------------------------------------------------------------- eventos */
  var M = {
    'tpl-new': function () { openTemplate(null); },
    'tpl-retry': function () { loadTemplates(); },
    'tpl-file': function () { pickHtmlFile(function (txt, name) { openTemplate(null, { name: name.replace(/\.[^.]+$/, ''), subject: '', html: txt }); }); },
    'tpl-edit': function (t) { openTemplate(t.closest('[data-id]').getAttribute('data-id')); },
    'tpl-use': function (t) { newCampaign({ template: t.closest('[data-id]').getAttribute('data-id') }); },
    'tpl-dup': function (t) {
      var id = t.closest('[data-id]').getAttribute('data-id');
      api('templates.get', { id: id }).then(function (r) { return api('templates.save', { name: r.template.name + ' (copia)', subject: r.template.subject, html: r.template.html }); }).then(function () { toast('Plantilla duplicada.'); loadTemplates(); }, function (e) { toast(e.message, 'err'); });
    },
    'tpl-del': function (t) {
      var id = t.closest('[data-id]').getAttribute('data-id'), tp = (TP.list || []).filter(function (x) { return x.id === id; })[0];
      confirmDlg({ title: 'Eliminar plantilla', danger: true, okLabel: 'Eliminar', message: '¿Eliminar «' + (tp ? tp.name : '') + '»? Las campañas ya creadas conservan su propia copia del mensaje.' }).then(function (ok) {
        if (ok) api('templates.delete', { id: id }).then(function () { toast('Plantilla eliminada.'); loadTemplates(); }, function (e) { toast(e.message, 'err'); });
      });
    },
    'camp-new': function () { newCampaign(null); },
    'camp-retry': function () { loadCampaigns(); },
    'camp-open': function (t) { openCampaign(t.closest('[data-id]').getAttribute('data-id')); },
    'deliv-retry': function () { C.setTab('delivery'); },
    'queue-run': function (t) {
      busy(t, 'Procesando…', function () { return api('queue.run'); }).then(function (r) {
        toast(r.note ? r.note : 'Cola procesada: ' + num(r.sent) + ' enviados, ' + num(r.errors) + ' con error' + (r.paused && r.paused.length ? ', ' + num(r.paused.length) + ' campaña(s) pausada(s)' : '') + '. Quedan ' + num(r.pending) + ' pendientes.', r.errors || r.note ? 'err' : 'ok');
        renderDelivery($('#crm-body'));
      }, function (e) { toast(e.message, 'err'); });
    }
  };
  var bound = false;
  function bind() {
    if (bound) return; bound = true;
    document.addEventListener('click', function (e) {
      var t = e.target.closest ? e.target.closest('[data-m]') : null;
      if (!t || !C.root() || !C.root().contains(t)) return;
      var fn = M[t.getAttribute('data-m')]; if (fn) { e.preventDefault(); fn(t); }
    });
  }
  bind();

  C.mods.mail = {
    render: function (tab, body) { if (tab === 'templates') renderTemplates(body); else if (tab === 'campaigns') renderCampaigns(body); else renderDelivery(body); },
    newCampaign: newCampaign,
    reset: function () { TP.list = null; CP.list = null; clearTimeout(CP.timer); },
    _zonedToEpoch: zonedToEpoch, _render: render, _unknownTokens: unknownTokens
  };
})();
