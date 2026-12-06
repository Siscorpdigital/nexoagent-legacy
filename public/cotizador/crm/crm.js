/* crm.js — Base de datos de clientes del panel de Previsión Familiar (núcleo + pestaña Contactos).
   Réplica de la sección «Base de datos» de SISCORPDIGITAL, ajustada a los campos de Previsión Familiar:
   Nombres, Apellidos, Correo, Teléfono, Ciudad y Plan contratado.
   Se monta dentro de <div id="crm-root"> con PFCRM.mount(el). Los demás módulos
   (importar/exportar y correo) se cargan solo cuando hacen falta. */
(function () {
  'use strict';
  if (window.PFCRM) return;

  var SRC = (document.currentScript && document.currentScript.src) || '';
  var BASE = SRC ? SRC.replace(/[?#].*$/, '').replace(/[^\/]*$/, '') : '/cotizador/crm/';
  var VER = '8';

  var C = window.PFCRM = { mods: {}, version: VER, BASE: BASE, VER: VER };
  var R = { el: null };            // raíz montada
  C.root = function () { return R.el; };

  /* ---------------------------------------------------------------- utilidades */
  var ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return ESC[c]; }); }
  function num(n) { return Number(n || 0).toLocaleString('es-VE'); }
  function pad(n) { return String(n).padStart(2, '0'); }
  function fmtDate(ts) {
    if (!ts) return '—';
    var d = new Date(Number(ts));
    return d.toLocaleDateString('es-VE', { day: 'numeric', month: 'short', year: 'numeric' }) + ', ' + pad(d.getHours()) + ':' + pad(d.getMinutes());
  }
  function fmtDay(ts) { return ts ? new Date(Number(ts)).toLocaleDateString('es-VE', { day: 'numeric', month: 'short', year: 'numeric' }) : '—'; }
  function debounce(fn, ms) { var t; return function () { var a = arguments, s = this; clearTimeout(t); t = setTimeout(function () { fn.apply(s, a); }, ms); }; }
  function $(sel, root) { return (root || R.el).querySelector(sel); }
  function $$(sel, root) { return Array.prototype.slice.call((root || R.el).querySelectorAll(sel)); }
  function delegate(el, type, selector, fn) {
    el.addEventListener(type, function (e) { var t = e.target.closest ? e.target.closest(selector) : null; if (t && el.contains(t)) fn(e, t); });
  }
  var scriptCache = {};
  function loadScript(src) {
    if (!scriptCache[src]) {
      scriptCache[src] = new Promise(function (ok, fail) {
        var s = document.createElement('script');
        s.src = src; s.async = true;
        s.onload = function () { ok(); };
        s.onerror = function () { delete scriptCache[src]; fail(new Error('No se pudo cargar ' + src.replace(/^.*\//, ''))); };
        document.head.appendChild(s);
      });
    }
    return scriptCache[src];
  }
  function loadMod(name) {
    if (C.mods[name]) return Promise.resolve(C.mods[name]);
    return loadScript(BASE + 'crm-' + name + '.js?v=' + VER).then(function () {
      if (!C.mods[name]) throw new Error('Módulo ' + name + ' no disponible');
      return C.mods[name];
    });
  }
  function download(blob, filename) {
    var a = document.createElement('a');
    var url = URL.createObjectURL(blob);
    a.href = url; a.download = filename;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 4000);
  }
  function today() { var d = new Date(); return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }

  /* ---------------------------------------------------------------- iconos */
  var ICONS = {
    plus: 'M12 5v14M5 12h14', x: 'M6 6l12 12M18 6 6 18', search: 'M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM20 20l-4-4',
    upload: 'M12 16V4M7 9l5-5 5 5M4 20h16', download: 'M12 4v12M7 11l5 5 5-5M4 20h16', trash: 'M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13',
    edit: 'M12 20h9M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z', mail: 'M3 6h18v12H3zM3 7l9 6 9-6', send: 'M22 2 11 13M22 2l-7 20-4-9-9-4z',
    check: 'M20 6 9 17l-5-5', ban: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM5.6 5.6l12.8 12.8', file: 'M14 3H6a1 1 0 0 0-1 1v16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V8zM14 3v5h5',
    clock: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 7v5l3 2', pause: 'M8 5v14M16 5v14', play: 'M7 4v16l13-8z', eye: 'M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12zM12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6z',
    copy: 'M9 9h10v11H9zM5 15V4h10', left: 'M15 6l-6 6 6 6', right: 'M9 6l6 6-6 6', users: 'M16 20v-1a4 4 0 0 0-4-4H7a4 4 0 0 0-4 4v1M9.5 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7zM21 20v-1a4 4 0 0 0-3-3.9M16 4.1a3.5 3.5 0 0 1 0 6.8',
    alert: 'M12 3 2 20h20zM12 10v4M12 17h.01', info: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 11v5M12 8h.01', refresh: 'M21 12a9 9 0 1 1-2.6-6.4M21 3v5h-5',
    table: 'M3 5h18v14H3zM3 10h18M9 5v14', code: 'M8 8l-5 4 5 4M16 8l5 4-5 4M14 5l-4 14', filter: 'M4 5h16l-6 8v6l-4-2v-4z', phone: 'M4 4h4l2 5-2.5 1.5a11 11 0 0 0 6 6L15 14l5 2v4a1 1 0 0 1-1 1A16 16 0 0 1 3 5a1 1 0 0 1 1-1z',
    layers: 'M12 3 3 8l9 5 9-5zM3 13l9 5 9-5'
  };
  function ico(name, size) {
    return '<svg width="' + (size || 16) + '" height="' + (size || 16) + '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="' + (ICONS[name] || '') + '"/></svg>';
  }

  /* ---------------------------------------------------------------- API */
  // Token de la sesión del cotizador (Supabase). La página que monta el módulo puede dar el suyo con PFCRM.getToken.
  function sessionToken() {
    if (typeof C.getToken === 'function') { try { var t = C.getToken(); if (t) return t; } catch (e) { /* nada */ } }
    try { return (JSON.parse(localStorage.getItem('pf_supa_session') || 'null') || {}).access_token || ''; } catch (e) { return ''; }
  }
  function api(action, data) {
    return Promise.resolve(typeof C.freshToken === 'function' ? C.freshToken() : null).catch(function () { return null; }).then(function (tk) {
      return fetch('/api/crm', {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: 'Bearer ' + (tk || sessionToken()) },
        body: JSON.stringify(Object.assign({ action: action }, data || {}))
      });
    }).then(function (res) {
      return res.json().catch(function () { return null; }).then(function (j) {
        if (res.ok) return j;
        var msg = (j && j.error) || '';
        if (res.status === 401) msg = 'La sesión ha caducado. Vuelve a entrar al cotizador.';
        else if (res.status === 403) msg = msg || 'Solo los usuarios Superadmin pueden usar la base de datos.';
        else if (res.status === 404 || res.status === 405) msg = 'El servicio de base de datos no está disponible en este entorno.';
        else if (!msg) msg = 'Error del servidor (' + res.status + ').';
        var err = new Error(msg); err.status = res.status; err.data = j; throw err;
      });
    }, function () {
      var err = new Error('No hay conexión con el servidor. Revisa tu conexión a internet.'); err.status = 0; throw err;
    });
  }
  C.api = api;

  /* ---------------------------------------------------------------- avisos y diálogos */
  function toast(msg, kind) {
    if (!R.el) return;
    var host = $('#crm-toasts');
    if (!host) return;
    var t = document.createElement('div');
    t.className = 'crm-toast ' + (kind || 'ok');
    t.setAttribute('role', kind === 'err' ? 'alert' : 'status');
    t.innerHTML = '<span>' + ico(kind === 'err' ? 'alert' : 'check', 16) + '</span><div>' + esc(msg) + '</div>';
    host.appendChild(t);
    setTimeout(function () { t.classList.add('out'); setTimeout(function () { t.remove(); }, 300); }, kind === 'err' ? 7000 : 3800);
  }

  var modalStack = [];
  function openModal(o) {
    var host = $('#crm-modals');
    var el = document.createElement('div');
    el.className = 'crm-ovl' + (o.top ? ' top' : '');
    el.innerHTML = '<div class="crm-modal ' + (o.size || 'md') + '" role="dialog" aria-modal="true" aria-label="' + esc(o.title) + '">' +
      '<div class="crm-mh"><div><h2>' + esc(o.title) + '</h2>' + (o.sub ? '<p>' + esc(o.sub) + '</p>' : '') + '</div>' +
      '<button type="button" class="crm-x" data-close aria-label="Cerrar">' + ico('x', 18) + '</button></div>' +
      '<div class="crm-mb">' + (o.body || '') + '</div>' + (o.footer ? '<div class="crm-mf">' + o.footer + '</div>' : '') + '</div>';
    host.appendChild(el);
    var m = { el: el, onClose: o.onClose, canClose: o.canClose };
    modalStack.push(m);
    delegate(el, 'click', '[data-close]', function () { closeModal(m); });
    var first = el.querySelector('[data-autofocus]') || el.querySelector('input:not([type=hidden]),textarea,select');
    if (first && !o.noFocus) setTimeout(function () { try { first.focus(); } catch (e) { /* nada */ } }, 30);
    m.close = function () { closeModal(m); };
    return m;
  }
  function closeModal(m) {
    if (m.canClose && m.canClose() === false) return;
    var i = modalStack.indexOf(m);
    if (i >= 0) modalStack.splice(i, 1);
    if (m.el.parentNode) m.el.parentNode.removeChild(m.el);
    if (m.onClose) m.onClose();
  }
  function onKey(e) {
    if (e.key === 'Escape' && modalStack.length) { e.stopPropagation(); closeModal(modalStack[modalStack.length - 1]); }
  }
  // Confirmación: devuelve una promesa con true/false. `typeWord` obliga a escribir una palabra (acciones destructivas grandes).
  function confirmDlg(o) {
    return new Promise(function (resolve) {
      var done = false;
      var m = openModal({
        title: o.title, size: 'sm', top: true, noFocus: !o.typeWord,
        body: '<p class="crm-p">' + (o.html ? o.message : esc(o.message)) + '</p>' +
          (o.typeWord ? '<label class="crm-lbl">Escribe <b>' + esc(o.typeWord) + '</b> para confirmar<input class="crm-in" data-word autocomplete="off" data-autofocus></label>' : ''),
        footer: '<button type="button" class="crm-btn" data-close>Cancelar</button><button type="button" class="crm-btn ' + (o.danger ? 'danger' : 'pri') + '" data-ok' + (o.typeWord ? ' disabled' : '') + '>' + esc(o.okLabel || 'Aceptar') + '</button>',
        onClose: function () { if (!done) resolve(false); }
      });
      var ok = m.el.querySelector('[data-ok]');
      var w = m.el.querySelector('[data-word]');
      if (w) w.addEventListener('input', function () { ok.disabled = w.value.trim().toUpperCase() !== o.typeWord.toUpperCase(); });
      ok.addEventListener('click', function () { done = true; m.close(); resolve(true); });
      if (!o.typeWord) ok.focus();
    });
  }
  // Pide un texto: devuelve la cadena o null si se cancela.
  function askDlg(o) {
    return new Promise(function (resolve) {
      var done = false;
      var m = openModal({
        title: o.title, size: 'sm', top: true,
        body: (o.message ? '<p class="crm-p">' + esc(o.message) + '</p>' : '') + '<label class="crm-lbl">' + esc(o.label || '') + '<input class="crm-in" data-val type="' + (o.type || 'text') + '" value="' + esc(o.value || '') + '" placeholder="' + esc(o.placeholder || '') + '" data-autofocus></label><div class="crm-err" data-err hidden></div>',
        footer: '<button type="button" class="crm-btn" data-close>Cancelar</button><button type="button" class="crm-btn pri" data-ok>' + esc(o.okLabel || 'Aceptar') + '</button>',
        onClose: function () { if (!done) resolve(null); }
      });
      var inp = m.el.querySelector('[data-val]');
      function submit() {
        var v = inp.value.trim();
        if (!v) { var er = m.el.querySelector('[data-err]'); er.hidden = false; er.textContent = 'Este campo es obligatorio.'; return; }
        if (o.validate) { var msg = o.validate(v); if (msg) { var er2 = m.el.querySelector('[data-err]'); er2.hidden = false; er2.textContent = msg; return; } }
        done = true; m.close(); resolve(v);
      }
      m.el.querySelector('[data-ok]').addEventListener('click', submit);
      inp.addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); submit(); } });
    });
  }
  // Ejecuta una tarea larga con el botón bloqueado y un texto de progreso.
  function busy(btn, label, task) {
    if (!btn || btn.disabled) return Promise.resolve();
    var html = btn.innerHTML;
    btn.disabled = true; btn.innerHTML = '<span class="crm-spin"></span>' + esc(label);
    return Promise.resolve().then(task).then(function (r) { btn.disabled = false; btn.innerHTML = html; return r; },
      function (e) { btn.disabled = false; btn.innerHTML = html; throw e; });
  }
  C.esc = esc; C.num = num; C.fmtDate = fmtDate; C.fmtDay = fmtDay; C.debounce = debounce; C.$ = $; C.$$ = $$; C.delegate = delegate;
  C.ico = ico; C.toast = toast; C.openModal = openModal; C.confirm = confirmDlg; C.ask = askDlg; C.busy = busy; C.download = download;
  C.loadScript = loadScript; C.loadMod = loadMod; C.today = today; C.pad = pad;

  /* ---------------------------------------------------------------- estilos */
  var CSS = [
    '.crm{--k-ink:#2D5750;--k-ink2:#3D5A55;--k-ink3:#4F6B66;--k-line:rgba(45,87,80,.12);--k-bg2:#F4F7F6;--k-bg3:#E6F2EF;--k-blue:#0F6E6A;--k-green:#2BAA8A;--k-red:#C23B3B;--k-amber:#B07E00;padding:22px 28px 40px;color:var(--k-ink);font-size:14px;line-height:1.45;position:relative}',
    '.crm *{box-sizing:border-box}',
    '.crm button{font-family:inherit}',
    '.crm [hidden]{display:none!important}',
    '.crm-tabs{display:flex;gap:6px;flex-wrap:wrap;border-bottom:1px solid var(--k-line);margin-bottom:18px}',
    '.crm-tab{display:inline-flex;align-items:center;gap:8px;padding:11px 16px;border:0;background:none;cursor:pointer;font-size:14px;font-weight:600;color:var(--k-ink3);border-bottom:2px solid transparent;margin-bottom:-1px}',
    '.crm-tab:hover{color:var(--k-ink)}.crm-tab.on{color:var(--k-blue);border-bottom-color:var(--k-blue)}',
    '.crm-dot{width:8px;height:8px;border-radius:50%;background:#C9D2DD}.crm-dot.ok{background:var(--k-green)}.crm-dot.bad{background:#E25050}.crm-dot.warn{background:#E0A100}',
    '.crm-stats{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:12px;margin-bottom:16px}',
    '.crm-stat{background:#fff;border:1px solid var(--k-line);border-radius:14px;padding:14px 16px}',
    '.crm-stat b{display:block;font-family:Anton,sans-serif;font-weight:400;font-size:24px;letter-spacing:.01em}.crm-stat span{font-size:12.5px;color:var(--k-ink3)}',
    '.crm-card{background:#fff;border:1px solid var(--k-line);border-radius:16px;padding:18px 20px}',
    '.crm-bar{display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin-bottom:10px}',
    '.crm-filters{display:contents}.crm-only-m,.crm-btn.crm-only-m{display:none}',
    '.crm-search{position:relative;flex:1 1 280px;min-width:200px}.crm-search svg{position:absolute;left:12px;top:50%;transform:translateY(-50%);color:var(--k-ink3);pointer-events:none}',
    '.crm-search input{padding-left:36px}',
    '.crm-in[hidden]{display:none!important}',
    '.crm-in{width:100%;border:1px solid var(--k-line);border-radius:10px;padding:9px 12px;font-size:14px;background:#fff;color:var(--k-ink);min-height:38px}',
    'select.crm-in{padding-right:28px}.crm-bar .crm-in{width:auto}.crm-bar .crm-search .crm-in{width:100%}textarea.crm-in{resize:vertical;min-height:90px;line-height:1.5}',
    '.crm-btn{display:inline-flex;align-items:center;justify-content:center;gap:7px;padding:9px 15px;min-height:38px;border:1px solid var(--k-line);border-radius:999px;background:#fff;color:var(--k-ink2);font-size:13.5px;font-weight:600;cursor:pointer;white-space:nowrap;text-decoration:none}',
    '.crm-btn:hover{border-color:var(--k-blue);color:var(--k-blue)}.crm-btn.pri{background:var(--k-ink);border-color:var(--k-ink);color:#fff}.crm-btn.pri:hover{opacity:.9;color:#fff}',
    '.crm-btn.blue{background:var(--k-blue);border-color:var(--k-blue);color:#fff}.crm-btn.blue:hover{opacity:.92;color:#fff}.crm-btn.danger{background:#fff;border-color:rgba(194,59,59,.35);color:var(--k-red)}',
    '.crm-btn.danger:hover{background:var(--k-red);border-color:var(--k-red);color:#fff}.crm-btn.sm{padding:6px 11px;min-height:30px;font-size:12.5px}.crm-btn:disabled{opacity:.5;cursor:not-allowed}',
    '.crm-ib{display:inline-flex;align-items:center;justify-content:center;width:32px;height:32px;border:1px solid var(--k-line);border-radius:9px;background:#fff;color:var(--k-ink2);cursor:pointer}',
    '.crm-ib:hover{border-color:var(--k-blue);color:var(--k-blue)}.crm-ib.danger:hover{border-color:var(--k-red);color:var(--k-red)}',
    '.crm-row{display:flex;gap:8px;flex-wrap:wrap;align-items:center}.crm-grow{flex:1}',
    '.crm-selbar{display:flex;gap:10px;flex-wrap:wrap;align-items:center;background:rgba(23,129,125,.07);border:1px solid rgba(23,129,125,.2);border-radius:12px;padding:9px 14px;margin:10px 0;font-size:13.5px}',
    '.crm-link{background:none;border:0;padding:0;color:var(--k-blue);font-weight:600;cursor:pointer;font-size:inherit;text-decoration:underline}',
    '.crm-tw{background:#fff;border:1px solid var(--k-line);border-radius:14px;overflow:auto;max-width:100%}',
    '.crm-table{width:100%;border-collapse:collapse}',
    // Tablas que SIEMPRE caben en pantalla (sin scroll lateral): anchos proporcionales y el texto largo se parte.
    '.crm-table.fit{table-layout:fixed}.crm-table.fit th{white-space:normal;padding:10px 10px;vertical-align:bottom}.crm-table.fit td{padding:10px;overflow-wrap:anywhere}',
    '.crm-table.fit td .crm-badge,.crm-table.fit td .crm-btn{overflow-wrap:normal}',
    '.crm-table th.kc-chk,.crm-table td.kc-chk{padding-left:10px;padding-right:0}.crm-table th.kc-act,.crm-table td.kc-act{padding-left:4px;padding-right:8px}',
    '.kc-med b{font-weight:600;color:var(--k-ink)}.kc-center{font-weight:500;color:var(--k-ink)}.kc-ph{margin-top:3px}.kc-ph .crm-ph{display:inline-block;margin:0 10px 0 0}',
    '.kc-btns{display:flex;flex-direction:column;gap:6px;align-items:center}',
    '@media(min-width:1200px){.kc-btns{flex-direction:row;justify-content:flex-end;gap:6px}}',
    '.crm-table th{position:sticky;top:0;background:var(--k-bg2);text-align:left;font-size:11.5px;letter-spacing:.06em;text-transform:uppercase;color:var(--k-ink3);padding:10px 12px;border-bottom:1px solid var(--k-line);white-space:nowrap;font-weight:700}',
    '.crm-table th.sort{cursor:pointer;user-select:none}.crm-table th.sort:hover{color:var(--k-ink)}.crm-table th .ar{color:var(--k-blue)}',
    '.crm-table td{padding:10px 12px;border-bottom:1px solid var(--k-line);vertical-align:top;font-size:13.5px}',
    '.crm-table tr:last-child td{border-bottom:0}.crm-table tbody tr:hover td{background:#FAFCFE}.crm-table td.nm b{font-weight:600}',
    '.crm-sub{color:var(--k-ink3);font-size:12.5px}.crm-table td a{color:var(--k-blue)}',
    '.crm-ph{display:block;white-space:nowrap}.crm-notes{max-width:100%;color:var(--k-ink2);display:-webkit-box;-webkit-line-clamp:3;-webkit-box-orient:vertical;overflow:hidden}',
    '.crm-sr{position:absolute;width:1px;height:1px;margin:-1px;padding:0;overflow:hidden;clip:rect(0,0,0,0);white-space:nowrap;border:0}',
    '.crm :where(button,a,summary,[role="button"]):focus-visible{outline:3px solid #F2A020;outline-offset:2px}',
    '.crm-badge{display:inline-flex;align-items:center;gap:5px;padding:2px 9px;border-radius:999px;font-size:11.5px;font-weight:700;background:var(--k-bg3);color:var(--k-ink2);white-space:nowrap}',
    '.crm-badge.ok{background:rgba(31,190,134,.14);color:#0B6E4C}.crm-badge.bad{background:rgba(226,80,80,.12);color:var(--k-red)}.crm-badge.warn{background:rgba(224,161,0,.14);color:var(--k-amber)}.crm-badge.blue{background:rgba(23,129,125,.1);color:var(--k-blue)}',
    '.crm-pager{display:flex;gap:10px;align-items:center;justify-content:space-between;flex-wrap:wrap;margin-top:12px;font-size:13px;color:var(--k-ink3)}',
    '.crm-empty{text-align:center;padding:60px 20px;color:var(--k-ink3)}.crm-empty h2{font-family:"Cormorant Garamond",serif;font-weight:700;font-size:18px;color:var(--k-ink);margin:14px 0 6px}.crm-empty p{max-width:460px;margin:0 auto 18px}',
    '.crm-empty .ic{width:60px;height:60px;border-radius:16px;background:var(--k-bg3);color:var(--k-blue);display:inline-flex;align-items:center;justify-content:center}',
    '.crm-ovl{position:fixed;inset:0;z-index:200;background:rgba(28,43,40,.5);display:flex;align-items:center;justify-content:center;padding:20px;animation:crmfade .15s ease}.crm-ovl.top{z-index:240}',
    '@keyframes crmfade{from{opacity:0}to{opacity:1}}@keyframes crmspin{to{transform:rotate(360deg)}}',
    '.crm-modal{background:#fff;border-radius:20px;box-shadow:0 40px 90px -30px rgba(0,0,0,.5);width:100%;max-height:100%;display:flex;flex-direction:column;overflow:hidden}',
    '.crm-modal.sm{max-width:440px}.crm-modal.md{max-width:720px}.crm-modal.lg{max-width:980px}.crm-modal.xl{max-width:1240px;height:100%}',
    '.crm-mh{display:flex;justify-content:space-between;gap:12px;align-items:flex-start;padding:18px 22px;border-bottom:1px solid var(--k-line)}',
    '.crm-mh h2{margin:0;font-family:"Cormorant Garamond",serif;font-weight:700;font-size:19px;letter-spacing:-.01em}.crm-mh p{margin:3px 0 0;color:var(--k-ink3);font-size:13px}',
    '.crm-x{border:0;background:var(--k-bg2);width:34px;height:34px;border-radius:10px;cursor:pointer;color:var(--k-ink2);display:inline-flex;align-items:center;justify-content:center;flex-shrink:0}',
    '.crm-mb{padding:20px 22px;overflow:auto;flex:1;min-height:0}.crm-mf{display:flex;gap:10px;justify-content:flex-end;flex-wrap:wrap;align-items:center;padding:14px 22px;border-top:1px solid var(--k-line);background:var(--k-bg2)}',
    '.crm-mf .crm-grow{flex:1}.crm-p{margin:0 0 14px;color:var(--k-ink2);line-height:1.55}',
    '.crm-lbl{display:block;font-size:12.5px;font-weight:600;color:var(--k-ink);margin-bottom:12px}.crm-lbl .crm-in,.crm-lbl select,.crm-lbl textarea{margin-top:5px;font-weight:400}',
    '.crm-lbl small{font-weight:400;color:var(--k-ink3)}',
    '.crm-g2{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:0 14px}.crm-g3{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:0 14px}.crm-span{grid-column:1/-1}',
    '.crm-pv.wrap td{white-space:normal;overflow-wrap:anywhere}',
    // Un desplegable toma el ancho de su opción más larga (hay especialidades de más de 100 letras): se le pone tope.
    '.crm .crm-in,.crm-modal .crm-in{min-width:0;max-width:100%;text-overflow:ellipsis}.crm-g2>*,.crm-g3>*,.crm-lbl{min-width:0}',
    '.crm-bar>*{max-width:100%}.crm .crm-bar select.crm-in{max-width:230px}',
    '.crm-err{background:rgba(226,80,80,.08);border:1px solid rgba(226,80,80,.25);color:var(--k-red);border-radius:10px;padding:10px 13px;font-size:13.5px;margin:0 0 12px}',
    '.crm-note{background:rgba(23,129,125,.06);border:1px solid rgba(23,129,125,.18);color:var(--k-ink2);border-radius:10px;padding:10px 13px;font-size:13px;margin:0 0 14px}',
    '.crm-warn{background:rgba(224,161,0,.1);border:1px solid rgba(224,161,0,.35);color:#7A5900;border-radius:10px;padding:10px 13px;font-size:13px;margin:0 0 14px}',
    '.crm-h4{font-family:"Cormorant Garamond",serif;font-weight:700;font-size:15px;margin:0 0 4px}.crm-sec{border:1px solid var(--k-line);border-radius:14px;padding:16px 18px;margin-bottom:14px;background:#fff}.crm-sec>p{margin:0 0 12px;color:var(--k-ink3);font-size:13px}',
    '.crm-chk{display:flex;gap:9px;align-items:flex-start;font-size:13.5px;margin:6px 0;cursor:pointer}.crm-chk input{margin-top:3px;accent-color:var(--k-blue)}',
    '.crm-toasts{position:fixed;right:20px;bottom:20px;z-index:300;display:flex;flex-direction:column;gap:8px;max-width:calc(100vw - 40px)}',
    '.crm-toast{display:flex;gap:10px;align-items:flex-start;background:var(--k-ink);color:#fff;border-radius:12px;padding:11px 16px;font-size:13.5px;box-shadow:0 14px 40px -12px rgba(0,0,0,.5);animation:crmfade .2s ease;transition:opacity .3s}',
    '.crm-toast.err{background:#9B2C2C}.crm-toast.out{opacity:0}.crm-toast span{margin-top:1px;flex-shrink:0}',
    '.crm-spin{width:14px;height:14px;border:2px solid currentColor;border-right-color:transparent;border-radius:50%;display:inline-block;animation:crmspin .7s linear infinite}',
    '.crm-bartrack{height:9px;border-radius:999px;background:var(--k-bg3);overflow:hidden;display:flex}.crm-bartrack i{display:block;height:100%}',
    '.crm-drop{border:2px dashed rgba(23,129,125,.35);border-radius:16px;padding:34px 20px;text-align:center;background:rgba(23,129,125,.04);cursor:pointer;color:var(--k-ink2)}',
    '.crm-drop.over,.crm-drop:hover{background:rgba(23,129,125,.09);border-color:var(--k-blue)}.crm-drop b{display:block;color:var(--k-ink);font-size:15px;margin:8px 0 3px}',
    '.crm-map{width:100%;border-collapse:collapse}.crm-map td{padding:7px 8px;border-bottom:1px solid var(--k-line);vertical-align:middle;font-size:13px}.crm-map td:first-child{width:34%;font-weight:600}',
    '.crm-map td.sm{color:var(--k-ink3);max-width:220px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.crm-map .crm-in{min-height:34px;padding:6px 10px}',
    '.crm-map{table-layout:fixed}.crm-map td{overflow-wrap:anywhere}.crm-map td:nth-child(2){width:40%}.crm-map td.sm{width:26%}',
    '@media(max-width:640px){.crm-map td.sm{display:none}.crm-map td:first-child{width:42%}.crm-map td:nth-child(2){width:58%}.crm-map td{padding:6px 4px}}',
    '.crm-pv{overflow-x:hidden;overflow-y:auto;border:1px solid var(--k-line);border-radius:12px}.crm-pv table{border-collapse:collapse;width:100%;table-layout:fixed}.crm-pv th,.crm-pv td{padding:6px 8px;font-size:12px;border-bottom:1px solid var(--k-line);text-align:left;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.crm-pv th{background:var(--k-bg2);color:var(--k-ink3);font-size:11px;text-transform:uppercase;letter-spacing:.05em}',
    '.crm-kpis{display:grid;grid-template-columns:repeat(auto-fit,minmax(120px,1fr));gap:10px;margin:12px 0}.crm-kpi{border:1px solid var(--k-line);border-radius:12px;padding:10px 12px;background:var(--k-bg2)}.crm-kpi b{display:block;font-family:"Cormorant Garamond",serif;font-weight:700;font-size:20px}.crm-kpi span{font-size:12px;color:var(--k-ink3)}.crm-kpi small{display:block;font-size:11.5px;color:var(--k-ink3);margin-top:3px;line-height:1.35}',
    '.crm-code{font:12.5px/1.5 ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;tab-size:2;white-space:pre-wrap;overflow-wrap:anywhere;overflow-x:hidden}',
    '.crm-chips{display:flex;gap:6px;flex-wrap:wrap;margin:0 0 8px}.crm-chip{border:1px solid rgba(23,129,125,.25);background:rgba(23,129,125,.06);color:var(--k-blue);border-radius:999px;padding:3px 10px;font-size:12px;font-weight:600;cursor:pointer;font-family:ui-monospace,Menlo,Consolas,monospace}.crm-chip:hover{background:rgba(23,129,125,.14)}',
    '.crm-ed{display:grid;grid-template-columns:1fr 1fr;gap:16px;min-height:380px}.crm-ed>div{min-width:0;display:flex;flex-direction:column}.crm-ed textarea{flex:1;min-height:340px;resize:vertical}',
    '.crm-frame{flex:1;min-height:340px;border:1px solid var(--k-line);border-radius:12px;background:#fff;width:100%}.crm-frame.mobile{width:375px;max-width:100%;margin:0 auto}',
    '.crm-cards{display:grid;grid-template-columns:repeat(auto-fill,minmax(290px,1fr));gap:14px}',
    '.crm-tc{background:#fff;border:1px solid var(--k-line);border-radius:16px;padding:16px 18px;display:flex;flex-direction:column;gap:6px}.crm-tc h4{margin:0;font-family:"Cormorant Garamond",serif;font-weight:700;font-size:16px}.crm-tc .crm-row{margin-top:auto;padding-top:10px}',
    '.crm-sp{display:grid;grid-template-columns:auto 1fr;gap:6px 14px;font-size:13.5px}.crm-sp dt{color:var(--k-ink3)}.crm-sp dd{margin:0;font-weight:600}',
    '.crm-tl{border-left:3px solid var(--k-blue);background:rgba(23,129,125,.05);border-radius:0 10px 10px 0;padding:10px 14px;font-size:13.5px;margin-top:10px}',
    '.crm-sender{display:flex;gap:10px;align-items:center;justify-content:space-between;padding:10px 0;border-bottom:1px solid var(--k-line)}.crm-sender:last-child{border:0}',
    // Nada debe ensanchar la página: los textos largos (direcciones, nombres de variables) se parten donde haga falta.
    '.crm code,.crm b,.crm .crm-sub,.crm li{overflow-wrap:anywhere}.crm-sender>div{min-width:0}.crm-card{min-width:0}',
    '@media(max-width:860px){',
    // Contactos: una ficha por cliente
    '.crm-table.ct,.crm-table.ct tbody,.crm-table.ct thead{display:block}.crm-table.ct colgroup{display:none}',
    '.crm-table.ct thead tr{display:flex;align-items:center;padding:9px 14px;background:var(--k-bg2);border-bottom:1px solid var(--k-line)}',
    '.crm-table.ct thead th{display:none;padding:0;border:0;background:none}',
    '.crm-table.ct thead th.kc-chk{display:flex;align-items:center;gap:8px;position:static;text-transform:none;letter-spacing:0;font-size:12.5px;color:var(--k-ink2);padding:0}',
    '.crm-table.ct thead th.kc-chk::after{content:"Seleccionar la página";font-weight:600}',
    '.crm-table.ct tbody tr{display:grid;grid-template-columns:22px minmax(0,1fr) auto;column-gap:10px;row-gap:4px;padding:12px 14px;border-bottom:1px solid var(--k-line);grid-template-areas:"chk med act" ". con con" ". ubi ubi" ". not not" ". env env"}',
    '.crm-table.ct tbody tr:last-child{border-bottom:0}.crm-table.ct tbody tr:hover{background:#FAFCFE}',
    '.crm-table.ct td{display:block;padding:0;border:0;min-width:0}.crm-table.ct tbody tr:hover td{background:none}',
    '.crm-table.ct td.kc-chk{grid-area:chk;padding:2px 0 0}.crm-table.ct td.kc-med{grid-area:med}.crm-table.ct td.kc-con{grid-area:con}.crm-table.ct td.kc-ubi{grid-area:ubi}',
    '.crm-table.ct td.kc-not{grid-area:not}.crm-table.ct td.kc-env{grid-area:env}.crm-table.ct td.kc-act{grid-area:act;padding:0}',
    '.crm-table.ct .kc-btns{flex-direction:row}.crm-table.ct td.kc-not:empty,.crm-table.ct td.kc-not .crm-notes:empty{display:none}',
    // Resto de tablas (campañas, destinatarios…): cada fila pasa a ficha con etiquetas
    '.crm-table.stack,.crm-table.stack tbody{display:block}.crm-table.stack colgroup,.crm-table.stack thead{display:none}',
    '.crm-table.stack tbody tr{display:block;padding:12px 14px;border-bottom:1px solid var(--k-line)}.crm-table.stack tbody tr:last-child{border-bottom:0}',
    '.crm-table.stack td{display:flex;gap:10px;padding:3px 0;border:0}.crm-table.stack tbody tr:hover td{background:none}',
    '.crm-table.stack td::before{content:attr(data-l);flex:0 0 86px;color:var(--k-ink3);font-size:11.5px;font-weight:700;text-transform:uppercase;letter-spacing:.05em;padding-top:2px}',
    '.crm-table.stack td>*{min-width:0}',
    '}',
    '@media(max-width:900px){.crm{padding:16px 14px 30px}.crm-stats{grid-template-columns:repeat(2,minmax(0,1fr))}.crm-ed{grid-template-columns:minmax(0,1fr)}.crm-g3{grid-template-columns:repeat(2,minmax(0,1fr))}}',
    '@media(max-width:640px){.crm-only-m,.crm-btn.crm-only-m{display:inline-flex}.crm-filters{display:none;flex-direction:column;gap:8px;width:100%}.crm-filters.open{display:flex}.crm-filters .crm-in{width:100%!important;max-width:100%!important}.crm-g2,.crm-g3{grid-template-columns:minmax(0,1fr)}.crm-ovl{padding:0}.crm-modal,.crm-modal.xl{max-width:none;height:100%;border-radius:0}.crm-bar .crm-in{width:100%}.crm-toasts{left:14px;right:14px;bottom:90px}.crm-mh,.crm-mb,.crm-mf{padding-left:16px;padding-right:16px}}'
  ].join('\n');
  function injectCss() {
    if (document.getElementById('crm-css')) return;
    var s = document.createElement('style'); s.id = 'crm-css'; s.textContent = CSS; document.head.appendChild(s);
  }

  /* ---------------------------------------------------------------- estado */
  var S = C.S = { tab: 'contacts', facets: null, senders: null };
  var K = C.K = {
    rows: [], total: 0, page: 1, pageSize: 50, sort: 'name', dir: 'asc', seq: 0, loading: false, error: '',
    filters: { q: '', plan: '', ciudad: '', email: '', status: '', contacted: '' },
    sel: new Set(), allMatching: false
  };
  function activeFilters() {
    var f = {};
    Object.keys(K.filters).forEach(function (k) { if (K.filters[k]) f[k] = K.filters[k]; });
    return f;
  }
  function hasFilters() { return Object.keys(activeFilters()).length > 0; }
  C.activeFilters = activeFilters; C.hasFilters = hasFilters;

  // Objetivo de una acción masiva según la selección actual (null si no hay selección).
  function selectionTarget() {
    if (K.allMatching) return hasFilters() ? { filters: activeFilters() } : { all: true };
    if (K.sel.size) return { ids: Array.from(K.sel) };
    return null;
  }
  function selectionCount() { return K.allMatching ? K.total : K.sel.size; }
  C.selectionTarget = selectionTarget; C.selectionCount = selectionCount;

  /* ---------------------------------------------------------------- carcasa */
  var TABS = [
    { k: 'contacts', label: 'Contactos', icon: 'users' },
    { k: 'templates', label: 'Plantillas', icon: 'code' },
    { k: 'campaigns', label: 'Campañas', icon: 'send' },
    { k: 'delivery', label: 'Envío', icon: 'mail' }
  ];
  function shell() {
    return '<div class="crm" id="crm-app"><div class="crm-tabs" role="tablist">' + TABS.map(function (t) {
      return '<button type="button" role="tab" class="crm-tab" data-tab="' + t.k + '">' + ico(t.icon, 17) + t.label + (t.k === 'delivery' ? ' <span class="crm-dot" id="crm-deliv-dot"></span>' : '') + '</button>';
    }).join('') + '</div><div id="crm-body"></div><div id="crm-modals"></div><div class="crm-toasts" id="crm-toasts" aria-live="polite"></div></div>';
  }

  function setTab(k) {
    S.tab = k;
    $$('.crm-tab').forEach(function (b) { var on = b.getAttribute('data-tab') === k; b.classList.toggle('on', on); b.setAttribute('aria-selected', on ? 'true' : 'false'); });
    var body = $('#crm-body');
    if (k === 'contacts') { renderContacts(body); return; }
    body.innerHTML = '<div class="crm-empty"><span class="crm-spin"></span></div>';
    loadMod('mail').then(function (m) {
      if (S.tab !== k) return;
      m.render(k, body);
    }).catch(function (e) { body.innerHTML = '<div class="crm-err">' + esc(e.message) + '</div>'; });
  }
  C.setTab = setTab;

  function refreshDeliveryDot() {
    api('senders.status').then(function (r) {
      S.senders = r;
      var d = $('#crm-deliv-dot');
      if (d) d.className = 'crm-dot ' + (r.configured && r.smtpOk !== false ? 'ok' : 'bad');
    }, function () { /* sin información */ });
  }

  /* ---------------------------------------------------------------- pestaña Contactos */
  var SORT_OPTS = [['name', 'asc', 'Nombres (A-Z)'], ['name', 'desc', 'Nombres (Z-A)'], ['apellidos', 'asc', 'Apellidos (A-Z)'], ['recent', 'asc', 'Más recientes'], ['plan', 'asc', 'Plan contratado'], ['ciudad', 'asc', 'Ciudad'], ['contacted', 'asc', 'Último envío']];

  function renderContacts(body) {
    body.innerHTML =
      '<div class="crm-stats" id="k-stats"></div>' +
      '<div class="crm-bar"><div class="crm-search">' + ico('search', 16) + '<input id="k-q" class="crm-in" type="search" placeholder="Buscar por nombre, apellido, correo, teléfono, ciudad o notas…" autocomplete="off" aria-label="Buscar contactos"></div>' +
      '<button type="button" class="crm-btn crm-only-m" data-act="toggle-filters" aria-expanded="false">' + ico('filter', 15) + ' Filtros y orden</button>' +
      '<div class="crm-filters" id="k-filters"><select id="k-plan" class="crm-in" aria-label="Plan contratado"></select><select id="k-ciudad" class="crm-in" aria-label="Ciudad"></select>' +
      '<select id="k-email" class="crm-in" aria-label="Correo"><option value="">Correo: todos</option><option value="with">Con correo</option><option value="without">Sin correo</option></select>' +
      '<select id="k-status" class="crm-in" aria-label="Estado de envío"><option value="">Baja: todos</option><option value="active">Activos</option><option value="unsub">De baja</option></select>' +
      '<select id="k-contacted" class="crm-in" aria-label="Contactados"><option value="">Envíos: todos</option><option value="never">Nunca contactados</option><option value="yes">Ya contactados</option></select>' +
      '<select id="k-sort" class="crm-in" aria-label="Ordenar">' + SORT_OPTS.map(function (o, i) { return '<option value="' + i + '">' + o[2] + '</option>'; }).join('') + '</select>' +
      '<button type="button" class="crm-btn sm" data-act="clear-filters">Limpiar</button></div></div>' +
      '<div class="crm-row" style="margin-bottom:10px"><button type="button" class="crm-btn pri" data-act="new-contact">' + ico('plus') + ' Nuevo contacto</button>' +
      '<button type="button" class="crm-btn" data-act="import">' + ico('upload') + ' Importar archivo</button>' +
      '<button type="button" class="crm-btn" data-act="export">' + ico('download') + ' Exportar Excel / PDF</button>' +
      '<button type="button" class="crm-btn" data-act="plans">' + ico('layers') + ' Planes</button>' +
      '<span class="crm-grow"></span><button type="button" class="crm-btn blue" data-act="mail-from-contacts">' + ico('send') + ' Enviar correo</button></div>' +
      '<div id="k-selbar"></div><div class="crm-tw" id="k-tw"></div><div class="crm-pager" id="k-pager"></div>';
    syncInputs();
    renderStats(); renderFacetsInto();
    loadContacts();
    if (!S.facets) loadFacets();
  }

  function syncInputs() {
    var f = K.filters;
    $('#k-q').value = f.q; $('#k-plan').value = f.plan; $('#k-ciudad').value = f.ciudad; $('#k-email').value = f.email; $('#k-status').value = f.status; $('#k-contacted').value = f.contacted;
    var si = 0; SORT_OPTS.forEach(function (o, i) { if (o[0] === K.sort && o[1] === K.dir) si = i; });
    $('#k-sort').value = String(si);
  }

  function renderStats() {
    var el = $('#k-stats'); if (!el) return;
    var f = S.facets || {};
    function st(n, l) { return '<div class="crm-stat"><b>' + (n == null ? '—' : num(n)) + '</b><span>' + l + '</span></div>'; }
    el.innerHTML = st(f.total, 'Contactos en la base') + st(f.withEmail, 'Con correo electrónico') + st(f.never, 'Nunca contactados') + st(f.unsub, 'Dados de baja');
  }
  function renderFacetsInto() {
    var f = S.facets || { ciudades: [], plans: [] };
    var pl = $('#k-plan'), ci = $('#k-ciudad'); if (!pl || !ci) return;
    pl.innerHTML = '<option value="">Plan: todos</option>' + (f.plans || []).map(function (x) { return '<option value="' + esc(x.v) + '">' + esc(x.v) + (x.n ? ' (' + num(x.n) + ')' : '') + '</option>'; }).join('') +
      '<option value="__none">Sin plan' + (f.noPlan ? ' (' + num(f.noPlan) + ')' : '') + '</option>';
    pl.value = K.filters.plan;
    ci.innerHTML = '<option value="">Ciudad: todas</option>' + (f.ciudades || []).map(function (x) { return '<option value="' + esc(x.v) + '">' + esc(x.v) + ' (' + num(x.n) + ')</option>'; }).join('') +
      '<option value="__none">Sin ciudad' + (f.noCiudad ? ' (' + num(f.noCiudad) + ')' : '') + '</option>';
    ci.value = K.filters.ciudad;
    // Si el valor filtrado ya no existe (p. ej. se borró), se quita el filtro.
    if (K.filters.ciudad && ci.value !== K.filters.ciudad) K.filters.ciudad = '';
    if (K.filters.plan && pl.value !== K.filters.plan) K.filters.plan = '';
  }
  function loadFacets() {
    return api('contacts.facets').then(function (r) { S.facets = r; renderStats(); renderFacetsInto(); }, function () { /* se muestra en la tabla */ });
  }
  C.loadFacets = loadFacets;

  function loadContacts() {
    var seq = ++K.seq;
    K.loading = true; renderTable();
    return api('contacts.list', { filters: activeFilters(), sort: K.sort, dir: K.dir, page: K.page, pageSize: K.pageSize }).then(function (r) {
      if (seq !== K.seq) return;
      K.rows = r.rows; K.total = r.total; K.error = ''; K.loading = false;
      var pages = Math.max(1, Math.ceil(r.total / K.pageSize));
      if (K.page > pages) { K.page = pages; return loadContacts(); }
      renderTable(); renderSelBar(); renderPager();
    }, function (e) {
      if (seq !== K.seq) return;
      K.rows = []; K.total = 0; K.error = e.message; K.loading = false;
      renderTable(); renderSelBar(); renderPager();
    });
  }
  C.loadContacts = loadContacts;

  function phonesCell(r) {
    return r.telefono ? '<a class="crm-ph" href="tel:' + esc(String(r.telefono).replace(/[^\d+]/g, '')) + '">' + esc(r.telefono) + '</a>' : '';
  }
  function th(label, key, cls) {
    if (!key) return '<th' + (cls ? ' class="' + cls + '"' : '') + '>' + label + '</th>';
    var on = K.sort === key;
    return '<th class="sort ' + (cls || '') + '" data-sort="' + key + '" aria-sort="' + (on ? (K.dir === 'desc' ? 'descending' : 'ascending') : 'none') + '">' + label + (on ? ' <span class="ar">' + (K.dir === 'desc' ? '↓' : '↑') + '</span>' : '') + '</th>';
  }
  function renderTable() {
    var tw = $('#k-tw'); if (!tw) return;
    if (K.error) { tw.innerHTML = '<div class="crm-empty"><div class="ic">' + ico('alert', 26) + '</div><h2>No se pudo cargar la base de datos</h2><p>' + esc(K.error) + '</p><button type="button" class="crm-btn" data-act="retry">' + ico('refresh') + ' Reintentar</button></div>'; return; }
    if (!K.rows.length) {
      if (K.loading) { tw.innerHTML = '<div class="crm-empty"><span class="crm-spin"></span></div>'; return; }
      if (!hasFilters() && !(S.facets && S.facets.total)) {
        tw.innerHTML = '<div class="crm-empty"><div class="ic">' + ico('users', 28) + '</div><h2>Tu base de datos está vacía</h2><p>Añade contactos uno a uno o importa un archivo de Excel o CSV con cientos o miles de contactos de una vez.</p>' +
          '<div class="crm-row" style="justify-content:center"><button type="button" class="crm-btn pri" data-act="new-contact">' + ico('plus') + ' Nuevo contacto</button><button type="button" class="crm-btn" data-act="import">' + ico('upload') + ' Importar archivo</button></div></div>';
      } else {
        tw.innerHTML = '<div class="crm-empty"><div class="ic">' + ico('search', 26) + '</div><h2>Sin resultados</h2><p>Ningún contacto coincide con la búsqueda o los filtros actuales.</p><button type="button" class="crm-btn" data-act="clear-filters">Limpiar filtros</button></div>';
      }
      return;
    }
    var allOn = K.rows.length && K.rows.every(function (r) { return K.allMatching || K.sel.has(r.id); });
    var rows = K.rows.map(function (r) {
      var on = K.allMatching || K.sel.has(r.id);
      var badge = r.unsub ? ' <span class="crm-badge bad" title="' + (r.unsubReason === 'rebote' ? 'La dirección rebotó: no existe o no acepta correo' : r.unsubReason === 'spam' ? 'Marcó un correo como spam' : 'Se dio de baja o la diste de baja') + '">' + (r.unsubReason === 'rebote' ? 'Rebote' : r.unsubReason === 'spam' ? 'Spam' : 'Baja') + '</span>' : '';
      var phones = phonesCell(r);
      return '<tr data-id="' + esc(r.id) + '"><td class="kc-chk"><input type="checkbox" class="k-chk" aria-label="Seleccionar ' + esc(r.name || r.email) + '"' + (on ? ' checked' : '') + (K.allMatching ? ' disabled' : '') + '></td>' +
        // cliente: nombres y apellidos
        '<td class="kc-med"><b>' + esc(r.nombres || '') + '</b> ' + esc(r.apellidos || '') + (r.name ? '' : '<span class="crm-sub">(sin nombre)</span>') + badge + '</td>' +
        // contacto: correo y teléfonos
        '<td class="kc-con">' + (r.email ? '<a href="mailto:' + esc(r.email) + '">' + esc(r.email) + '</a>' : '') + (phones ? '<div class="kc-ph">' + phones + '</div>' : '') + (r.email || phones ? '' : '<span class="crm-sub">—</span>') + '</td>' +
        // ciudad y plan contratado
        '<td class="kc-ubi">' + (r.plan ? '<span class="crm-badge blue">' + esc(r.plan) + '</span>' : '<span class="crm-sub">Sin plan</span>') + (r.ciudad ? '<div class="crm-sub" style="margin-top:4px">' + esc(r.ciudad) + '</div>' : '') + '</td>' +
        '<td class="kc-not">' + (r.notes ? '<div class="crm-notes" title="' + esc(r.notes) + '">' + esc(r.notes) + '</div>' : '') + '</td>' +
        '<td class="kc-env crm-sub">' + (r.sentCount ? num(r.sentCount) + ' env.<br>' + fmtDay(r.lastSentAt) : 'Sin envíos') + '</td>' +
        '<td class="kc-act"><div class="kc-btns"><button type="button" class="crm-ib" data-act="edit-contact" title="Editar" aria-label="Editar">' + ico('edit', 15) + '</button>' +
        '<button type="button" class="crm-ib danger" data-act="del-contact" title="Eliminar" aria-label="Eliminar">' + ico('trash', 15) + '</button></div></td></tr>';
    }).join('');
    tw.innerHTML = '<table class="crm-table fit ct"><colgroup><col style="width:3.5%"><col style="width:21%"><col style="width:24.5%"><col style="width:19%"><col style="width:15%"><col style="width:8%"><col style="width:9%"></colgroup>' +
      '<thead><tr><th class="kc-chk"><input type="checkbox" id="k-all" aria-label="Seleccionar la página"' + (allOn ? ' checked' : '') + (K.allMatching ? ' disabled' : '') + '></th>' +
      th('Nombres y apellidos', 'name', 'kc-med') + th('Correo y teléfono', null, 'kc-con') + th('Plan y ciudad', 'plan', 'kc-ubi') + th('Notas', null, 'kc-not') + th('Envíos', 'contacted', 'kc-env') + th('<span class="crm-sr">Acciones</span>', null, 'kc-act') + '</tr></thead><tbody>' + rows + '</tbody></table>';
  }
  function renderSelBar() {
    var el = $('#k-selbar'); if (!el) return;
    var n = selectionCount();
    if (!n) { el.innerHTML = ''; return; }
    var pageAll = K.rows.length && K.rows.every(function (r) { return K.sel.has(r.id); });
    var txt = K.allMatching ? '<b>' + num(K.total) + '</b> contactos seleccionados (todos los resultados).' : '<b>' + num(n) + '</b> seleccionado' + (n === 1 ? '' : 's') + '.';
    var more = !K.allMatching && pageAll && K.total > K.rows.length ? ' <button type="button" class="crm-link" data-act="sel-all-matching">Seleccionar los ' + num(K.total) + ' resultados' + (hasFilters() ? ' del filtro' : '') + '</button>' : '';
    el.innerHTML = '<div class="crm-selbar"><span>' + txt + more + ' <button type="button" class="crm-link" data-act="sel-clear">Quitar selección</button></span><span class="crm-grow"></span>' +
      '<button type="button" class="crm-btn sm blue" data-act="mail-from-contacts">' + ico('send', 14) + ' Enviar correo</button>' +
      '<button type="button" class="crm-btn sm" data-act="export">' + ico('download', 14) + ' Exportar</button>' +
      '<button type="button" class="crm-btn sm" data-act="bulk-plan">' + ico('layers', 14) + ' Asignar plan</button>' +
      '<button type="button" class="crm-btn sm" data-act="bulk-unsub">' + ico('ban', 14) + ' Dar de baja</button>' +
      '<button type="button" class="crm-btn sm" data-act="bulk-resub">' + ico('check', 14) + ' Reactivar</button>' +
      '<button type="button" class="crm-btn sm danger" data-act="bulk-del">' + ico('trash', 14) + ' Eliminar</button></div>';
  }
  function renderPager() {
    var el = $('#k-pager'); if (!el) return;
    if (!K.total) { el.innerHTML = ''; return; }
    var pages = Math.max(1, Math.ceil(K.total / K.pageSize));
    var from = (K.page - 1) * K.pageSize + 1, to = Math.min(K.total, K.page * K.pageSize);
    el.innerHTML = '<span>' + num(from) + '–' + num(to) + ' de ' + num(K.total) + (hasFilters() ? ' (filtrados)' : '') + '</span><span class="crm-row">' +
      '<select id="k-ps" class="crm-in" style="width:auto" aria-label="Filas por página">' + [25, 50, 100, 200].map(function (n) { return '<option value="' + n + '"' + (n === K.pageSize ? ' selected' : '') + '>' + n + ' por página</option>'; }).join('') + '</select>' +
      '<button type="button" class="crm-ib" data-act="page-prev" aria-label="Página anterior"' + (K.page <= 1 ? ' disabled' : '') + '>' + ico('left', 16) + '</button>' +
      '<span>Página ' + K.page + ' de ' + num(pages) + '</span>' +
      '<button type="button" class="crm-ib" data-act="page-next" aria-label="Página siguiente"' + (K.page >= pages ? ' disabled' : '') + '>' + ico('right', 16) + '</button></span>';
  }

  /* ---- alta / edición de un contacto ---- */
  function openContact(row) {
    var c = row || {};
    var f = S.facets || { ciudades: [], plans: [] };
    function inp(k, label, extra) { return '<label class="crm-lbl">' + label + '<input class="crm-in" name="' + k + '" value="' + esc(c[k] || '') + '" ' + (extra || '') + '></label>'; }
    var m = openModal({
      title: row ? 'Editar contacto' : 'Nuevo contacto', size: 'md',
      sub: row ? (c.sentCount ? num(c.sentCount) + ' correo(s) enviado(s) · último: ' + fmtDate(c.lastSentAt) : 'Todavía no se le ha enviado ningún correo') : 'Se necesita al menos el nombre, un correo o un teléfono.',
      body: '<form id="k-form" novalidate><div class="crm-err" data-err hidden></div>' +
        '<datalist id="k-dl-ci">' + (f.ciudades || []).map(function (x) { return '<option value="' + esc(x.v) + '">'; }).join('') + '</datalist>' +
        '<div class="crm-g2">' + inp('nombres', 'Nombres *', 'data-autofocus autocomplete="off" maxlength="120"') + inp('apellidos', 'Apellidos', 'autocomplete="off" maxlength="120"') + '</div>' +
        '<div class="crm-g2">' + inp('email', 'Correo electrónico', 'type="email" inputmode="email" autocomplete="off" maxlength="254"') + inp('telefono', 'Teléfono', 'type="tel" inputmode="tel" maxlength="40" placeholder="0414-1234567"') + '</div>' +
        '<div class="crm-g2">' + inp('ciudad', 'Ciudad', 'list="k-dl-ci" maxlength="120"') +
          '<label class="crm-lbl">Plan contratado' + planSelect('data-plan name="plan"', row ? c.plan : (K.filters.plan !== '__none' ? K.filters.plan : ''), '— Sin plan —') + '</label></div>' +
        '<label class="crm-lbl">Notas <small>(opcional)</small><textarea class="crm-in" name="notes" rows="3" maxlength="5000" placeholder="Seguimiento, intereses, últimas conversaciones…">' + esc(c.notes || '') + '</textarea></label>' +
        (row ? '<label class="crm-chk"><input type="checkbox" name="unsub"' + (c.unsub ? ' checked' : '') + '><span><b>Dado de baja</b> — no recibirá más correos masivos.</span></label>' : '') + '</form>',
      footer: '<button type="button" class="crm-btn" data-close>Cancelar</button><button type="button" class="crm-btn pri" data-save>' + (row ? 'Guardar cambios' : 'Crear contacto') + '</button>'
    });
    var form = m.el.querySelector('#k-form');
    var errEl = m.el.querySelector('[data-err]');
    bindPlan(m.el);
    function save() {
      var pv = planValue(m.el);
      if (pv === null) { errEl.hidden = false; errEl.textContent = 'Escribe el nombre del nuevo plan.'; return; }
      var data = {}; ['nombres', 'apellidos', 'email', 'telefono', 'ciudad', 'notes'].forEach(function (k) { data[k] = form.elements[k].value; });
      data.plan = pv;
      if (row) data.id = row.id;
      errEl.hidden = true;
      return busy(m.el.querySelector('[data-save]'), 'Guardando…', function () {
        return api('contacts.save', { contact: data }).then(function (r) {
          if (row && form.elements.unsub && form.elements.unsub.checked !== !!row.unsub) return api('contacts.setUnsub', { target: { ids: [row.id] }, unsub: form.elements.unsub.checked });
        }).then(function () {
          m.close(); toast(row ? 'Contacto actualizado.' : 'Contacto creado.');
          loadFacets(); loadContacts();
        });
      }).catch(function (e) { errEl.hidden = false; errEl.textContent = e.message; errEl.scrollIntoView({ block: 'nearest' }); });
    }
    m.el.querySelector('[data-save]').addEventListener('click', save);
    form.addEventListener('submit', function (e) { e.preventDefault(); save(); });
    form.addEventListener('keydown', function (e) { if (e.key === 'Enter' && e.target.tagName === 'INPUT') { e.preventDefault(); save(); } });
  }

  /* ---- planes contratados ---- */
  function planNames() { return (((S.facets || {}).plans) || []).map(function (x) { return x.v; }); }
  // Selector de plan con «Crear nuevo»: al elegirlo aparece un cuadro para escribir el nombre.
  function planSelect(attrs, selected, emptyLabel) {
    var names = planNames();
    if (selected && names.indexOf(selected) < 0) names = names.concat([selected]);
    return '<select class="crm-in" ' + attrs + '><option value="">' + esc(emptyLabel) + '</option>' + names.map(function (n) { return '<option value="' + esc(n) + '"' + (n === selected ? ' selected' : '') + '>' + esc(n) + '</option>'; }).join('') +
      '<option value="__new">+ Crear nuevo plan…</option></select><input class="crm-in" data-newplan maxlength="80" placeholder="Nombre del nuevo plan" aria-label="Nombre del nuevo plan" hidden style="margin-top:6px">';
  }
  function bindPlan(scope) {
    var sel = scope.querySelector('select[data-plan]'), inp = scope.querySelector('[data-newplan]');
    if (sel && inp) sel.addEventListener('change', function () { inp.hidden = sel.value !== '__new'; if (!inp.hidden) inp.focus(); });
  }
  // Valor elegido: nombre del plan, '' (ninguno) o null si se pidió crear uno y no se escribió el nombre.
  function planValue(scope) {
    var sel = scope.querySelector('select[data-plan]'); if (!sel) return '';
    if (sel.value !== '__new') return sel.value;
    return scope.querySelector('[data-newplan]').value.trim() || null;
  }
  C.plan = { names: planNames, select: planSelect, bind: bindPlan, value: planValue };

  // Ventana para crear, renombrar y eliminar planes.
  function openPlans() {
    var m = openModal({
      title: 'Planes contratados', size: 'md', sub: 'La lista de planes con la que se clasifican los clientes. Puedes crear, renombrar o eliminar planes.',
      body: '<div class="crm-err" data-err hidden></div><form data-add class="crm-row" style="margin-bottom:12px;flex-wrap:nowrap"><input class="crm-in" data-name maxlength="80" placeholder="Nombre del nuevo plan" aria-label="Nombre del nuevo plan" data-autofocus>' +
        '<button type="submit" class="crm-btn pri" style="white-space:nowrap">' + ico('plus') + ' Crear plan</button></form><div data-list><span class="crm-spin"></span></div>',
      footer: '<span class="crm-grow"></span><button type="button" class="crm-btn pri" data-close>Cerrar</button>'
    });
    var el = m.el, err = el.querySelector('[data-err]');
    function fail(e) { err.hidden = false; err.textContent = e.message; }
    function paint() {
      var list = ((S.facets || {}).plans) || [];
      el.querySelector('[data-list]').innerHTML = list.length ? list.map(function (x) {
        return '<div class="crm-sender" data-i="' + esc(x.v) + '"><div><b>' + esc(x.v) + '</b><div class="crm-sub">' + num(x.n) + ' cliente' + (x.n === 1 ? '' : 's') + '</div></div><span class="crm-row" style="flex-wrap:nowrap">' +
          '<button type="button" class="crm-btn sm" data-ren>' + ico('edit', 13) + ' Renombrar</button><button type="button" class="crm-ib danger" data-delr title="Eliminar plan" aria-label="Eliminar plan">' + ico('trash', 14) + '</button></span></div>';
      }).join('') : '<div class="crm-sub">Todavía no hay planes.</div>';
    }
    function reload() { return loadFacets().then(function () { paint(); loadContacts(); }); }
    el.querySelector('[data-add]').addEventListener('submit', function (e) {
      e.preventDefault(); err.hidden = true;
      var inp = el.querySelector('[data-name]'), name = inp.value.trim();
      if (!name) return fail(new Error('Escribe el nombre del plan.'));
      api('plans.save', { name: name }).then(function (r) { inp.value = ''; toast('Plan «' + r.name + '» creado.'); return reload(); }).catch(fail);
    });
    delegate(el, 'click', '[data-ren]', function (e, btn) {
      var name = btn.closest('[data-i]').getAttribute('data-i'); err.hidden = true;
      askDlg({ title: 'Renombrar plan', label: 'Nuevo nombre', value: name, okLabel: 'Renombrar' }).then(function (nw) {
        if (!nw || nw === name) return;
        return api('plans.save', { name: nw, oldName: name }).then(function (r) {
          if (K.filters.plan === name) K.filters.plan = '';
          toast('Plan renombrado (' + num(r.updated) + ' cliente' + (r.updated === 1 ? '' : 's') + ').'); return reload();
        });
      }).catch(fail);
    });
    delegate(el, 'click', '[data-delr]', function (e, btn) {
      var row = btn.closest('[data-i]'), name = row.getAttribute('data-i'); err.hidden = true;
      var x = (((S.facets || {}).plans) || []).filter(function (i) { return i.v === name; })[0] || { n: 0 };
      confirmDlg({ title: 'Eliminar plan', danger: true, okLabel: 'Eliminar plan', message: '¿Eliminar el plan «' + name + '»? ' + (x.n ? num(x.n) + ' cliente' + (x.n === 1 ? ' quedará' : 's quedarán') + ' «Sin plan». No se borra ningún cliente.' : 'No tiene clientes.') }).then(function (ok) {
        if (!ok) return;
        return api('plans.delete', { name: name }).then(function () { if (K.filters.plan === name) K.filters.plan = ''; toast('Plan eliminado.'); return reload(); });
      }).catch(fail);
    });
    loadFacets().then(paint);
  }

  // Asignar un plan a los contactos seleccionados (o a todos los del filtro).
  function bulkPlan() {
    var t = selectionTarget(), n = selectionCount(); if (!t) return;
    var m = openModal({
      title: 'Asignar plan a ' + num(n) + ' contacto' + (n === 1 ? '' : 's'), size: 'sm', top: true,
      body: '<div class="crm-err" data-err hidden></div><label class="crm-lbl">Plan contratado' + planSelect('data-plan', '', '— Quitar el plan (sin plan) —') + '</label>',
      footer: '<button type="button" class="crm-btn" data-close>Cancelar</button><button type="button" class="crm-btn pri" data-ok>Asignar</button>'
    });
    bindPlan(m.el);
    m.el.querySelector('[data-ok]').addEventListener('click', function (e) {
      var err = m.el.querySelector('[data-err]'), v = planValue(m.el); err.hidden = true;
      if (v === null) { err.hidden = false; err.textContent = 'Escribe el nombre del nuevo plan.'; return; }
      busy(m.el.querySelector('[data-ok]'), 'Asignando…', function () { return api('contacts.setPlan', { target: t, plan: v }); }).then(function (r) {
        m.close(); toast(num(r.updated) + ' contacto' + (r.updated === 1 ? '' : 's') + (r.plan ? ' con el plan «' + r.plan + '».' : ' sin plan.')); afterChange();
      }, function (er) { err.hidden = false; err.textContent = er.message; });
    });
  }

  /* ---- acciones masivas ---- */
  function afterChange() { loadFacets(); loadContacts(); }
  function bulkDelete() {
    var t = selectionTarget(), n = selectionCount(); if (!t) return;
    var big = n > 50 || K.allMatching;
    confirmDlg({
      title: 'Eliminar ' + num(n) + ' contacto' + (n === 1 ? '' : 's'), danger: true, okLabel: 'Eliminar', typeWord: big ? 'ELIMINAR' : '',
      message: 'Se borrarán de la base de datos y se cancelarán sus envíos pendientes. Esta acción no se puede deshacer. Si quieres conservar una copia, exporta antes la base.'
    }).then(function (ok) {
      if (!ok) return;
      return api('contacts.delete', { target: t }).then(function (r) {
        K.sel.clear(); K.allMatching = false; toast(num(r.deleted) + ' contacto(s) eliminado(s).'); afterChange();
      }, function (e) { toast(e.message, 'err'); });
    });
  }
  function bulkUnsub(unsub) {
    var t = selectionTarget(), n = selectionCount(); if (!t) return;
    confirmDlg({
      title: (unsub ? 'Dar de baja a ' : 'Reactivar a ') + num(n) + ' contacto' + (n === 1 ? '' : 's'), okLabel: unsub ? 'Dar de baja' : 'Reactivar', danger: unsub,
      message: unsub ? 'Dejarán de recibir correos masivos y se omitirán sus envíos pendientes.' : 'Volverán a poder recibir correos masivos. Reactívalos solo si te han dado permiso para volver a escribirles.'
    }).then(function (ok) {
      if (!ok) return;
      return api('contacts.setUnsub', { target: t, unsub: unsub }).then(function (r) {
        toast(num(r.updated) + ' contacto(s) actualizado(s).'); afterChange();
      }, function (e) { toast(e.message, 'err'); });
    });
  }

  /* ---- eventos de la pestaña Contactos ---- */
  var ACT = {
    'new-contact': function () { openContact(null); },
    'edit-contact': function (el) { var id = el.closest('tr').getAttribute('data-id'); var r = K.rows.filter(function (x) { return x.id === id; })[0]; if (r) openContact(r); },
    'del-contact': function (el) {
      var id = el.closest('tr').getAttribute('data-id'); var r = K.rows.filter(function (x) { return x.id === id; })[0]; if (!r) return;
      confirmDlg({ title: 'Eliminar contacto', danger: true, okLabel: 'Eliminar', message: '¿Eliminar a «' + (r.name || r.email) + '» de la base de datos? Esta acción no se puede deshacer.' }).then(function (ok) {
        if (!ok) return;
        api('contacts.delete', { target: { ids: [id] } }).then(function () { K.sel.delete(id); toast('Contacto eliminado.'); afterChange(); }, function (e) { toast(e.message, 'err'); });
      });
    },
    'clear-filters': function () {
      Object.keys(K.filters).forEach(function (k) { K.filters[k] = ''; }); K.page = 1; K.allMatching = false; syncInputs(); renderFacetsInto(); loadContacts();
    },
    'retry': function () { loadFacets(); loadContacts(); },
    'toggle-filters': function (el) { var f = $('#k-filters'); var open = f.classList.toggle('open'); el.setAttribute('aria-expanded', open ? 'true' : 'false'); },
    'sel-all-matching': function () { K.allMatching = true; renderTable(); renderSelBar(); },
    'sel-clear': function () { K.sel.clear(); K.allMatching = false; renderTable(); renderSelBar(); },
    'page-prev': function () { if (K.page > 1) { K.page--; loadContacts(); } },
    'page-next': function () { K.page++; loadContacts(); },
    'bulk-del': bulkDelete,
    'bulk-unsub': function () { bulkUnsub(true); },
    'bulk-plan': function () { bulkPlan(); },
    'plans': function () { openPlans(); },
    'bulk-resub': function () { bulkUnsub(false); },
    'import': function (el) { busy(el, 'Cargando…', function () { return loadMod('io').then(function (m) { m.openImport(); }); }).catch(function (e) { toast(e.message, 'err'); }); },
    'export': function (el) { busy(el, 'Cargando…', function () { return loadMod('io').then(function (m) { m.openExport(); }); }).catch(function (e) { toast(e.message, 'err'); }); },
    'mail-from-contacts': function (el) {
      busy(el, 'Cargando…', function () {
        return loadMod('mail').then(function (m) {
          var t = selectionTarget();
          m.newCampaign(t ? { target: t, count: selectionCount() } : (hasFilters() ? { target: { filters: activeFilters() }, count: K.total } : null));
        });
      }).catch(function (e) { toast(e.message, 'err'); });
    }
  };

  function bindContacts(root) {
    var onFilter = debounce(function () { K.page = 1; K.allMatching = false; loadContacts(); }, 280);
    root.addEventListener('input', function (e) {
      var id = e.target.id;
      if (id === 'k-q') { K.filters.q = e.target.value.trim(); onFilter(); }
    });
    root.addEventListener('change', function (e) {
      var id = e.target.id, v = e.target.value;
      if (id === 'k-plan' || id === 'k-ciudad' || id === 'k-email' || id === 'k-status' || id === 'k-contacted') { K.filters[id.slice(2)] = v; K.page = 1; K.allMatching = false; loadContacts(); }
      else if (id === 'k-sort') { var o = SORT_OPTS[Number(v)]; K.sort = o[0]; K.dir = o[1]; K.page = 1; loadContacts(); }
      else if (id === 'k-ps') { K.pageSize = Number(v); K.page = 1; loadContacts(); }
      else if (id === 'k-all') {
        K.rows.forEach(function (r) { if (e.target.checked) K.sel.add(r.id); else K.sel.delete(r.id); });
        renderTable(); renderSelBar();
      } else if (e.target.classList && e.target.classList.contains('k-chk')) {
        var rid = e.target.closest('tr').getAttribute('data-id');
        if (e.target.checked) K.sel.add(rid); else K.sel.delete(rid);
        var all = $('#k-all'); if (all) all.checked = K.rows.every(function (r) { return K.sel.has(r.id); });
        renderSelBar();
      }
    });
    delegate(root, 'click', 'th[data-sort]', function (e, t) {
      var key = t.getAttribute('data-sort');
      if (K.sort === key) K.dir = K.dir === 'asc' ? 'desc' : 'asc'; else { K.sort = key; K.dir = 'asc'; }
      K.page = 1; syncInputs(); loadContacts();
    });
  }

  /* ---------------------------------------------------------------- montaje */
  var keyBound = false;
  C.mount = function (el) {
    if (!el) return;
    if (R.el === el && el.querySelector('#crm-app')) return;   // ya montado en este elemento
    R.el = el; injectCss();
    modalStack.length = 0;
    el.innerHTML = shell();
    delegate(el, 'click', '[data-tab]', function (e, t) { setTab(t.getAttribute('data-tab')); });
    delegate(el, 'click', '[data-act]', function (e, t) {
      var fn = ACT[t.getAttribute('data-act')];
      if (fn) { e.preventDefault(); fn(t, e); }
    });
    bindContacts(el);
    if (!keyBound) { document.addEventListener('keydown', onKey, true); keyBound = true; }
    setTab(S.tab || 'contacts');
    refreshDeliveryDot();
  };
  C.unmount = function () { R.el = null; modalStack.length = 0; };
  // Al cerrar sesión: no deja datos de contactos en memoria.
  C.reset = function () {
    C.unmount();
    K.rows = []; K.total = 0; K.page = 1; K.error = ''; K.sel.clear(); K.allMatching = false; K.seq++;
    Object.keys(K.filters).forEach(function (k) { K.filters[k] = ''; });
    S.facets = null; S.senders = null; S.tab = 'contacts';
    Object.keys(C.mods).forEach(function (k) { if (C.mods[k].reset) C.mods[k].reset(); });
  };
  C.refresh = function () {
    if (!R.el) return;
    S.facets = null; refreshDeliveryDot();
    if (S.tab === 'contacts') { loadFacets(); loadContacts(); } else setTab(S.tab);
  };
  // Los módulos añaden aquí sus acciones (data-act="…") para que funcionen dentro de la raíz.
  C.act = function (name, fn) { ACT[name] = fn; };
  C.refreshDeliveryDot = refreshDeliveryDot;
  C.afterContactsChange = afterChange;
})();
