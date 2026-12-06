/* crm-io.js — importación masiva (Excel / CSV) y exportación (Excel / PDF / CSV) de la base de contactos. */
(function () {
  'use strict';
  var C = window.PFCRM;
  if (!C || C.mods.io) return;
  var esc = C.esc, num = C.num, api = C.api, toast = C.toast, openModal = C.openModal, ico = C.ico, busy = C.busy;
  var VENDOR = C.BASE + 'vendor/';

  /* ---------------------------------------------------------------- campos */
  var FIELDS = [
    { k: 'nombres', label: 'Nombres', req: true },
    { k: 'apellidos', label: 'Apellidos' },
    { k: 'nombre_completo', label: 'Nombre completo (solo si nombres y apellidos vienen juntos)', hint: 'Se separa en nombres y apellidos' },
    { k: 'email', label: 'Correo electrónico' },
    { k: 'telefono', label: 'Teléfono' },
    { k: 'ciudad', label: 'Ciudad' },
    { k: 'plan', label: 'Plan contratado' },
    { k: 'notes', label: 'Notas' }
  ];
  var HEAD = ['Nombres', 'Apellidos', 'Correo electrónico', 'Teléfono', 'Ciudad', 'Plan contratado', 'Notas'];
  var HEAD_KEYS = ['nombres', 'apellidos', 'email', 'telefono', 'ciudad', 'plan', 'notes'];

  var SYN = {
    nombres: ['nombre', 'nombres', 'primer nombre', 'nombre del cliente', 'first name', 'name', 'nombre titular', 'nombres del titular', 'nombre del titular', 'nombres titular'],
    apellidos: ['apellido', 'apellidos', 'last name', 'surname', 'apellidos del titular', 'apellido del titular', 'apellidos titular'],
    nombre_completo: ['nombre y apellido', 'nombre y apellidos', 'nombres y apellidos', 'apellidos y nombres', 'apellido y nombre', 'apellidos nombres', 'nombre completo', 'nombre apellido', 'full name', 'cliente', 'titular', 'tomador', 'contacto', 'razon social'],
    email: ['correo', 'correo electronico', 'correos', 'email', 'e mail', 'mail', 'correo e', 'direccion de correo', 'email 1', 'correo 1', 'emails'],
    telefono: ['telefono', 'telefonos', 'tel', 'telf', 'tlf', 'tlfno', 'celular', 'cel', 'movil', 'phone', 'telephone', 'whatsapp', 'fono', 'telefono celular', 'telefono movil', 'numero de telefono'],
    ciudad: ['ciudad', 'localidad', 'municipio', 'poblacion', 'city', 'ciudad de residencia', 'estado', 'region'],
    plan: ['plan', 'plan contratado', 'plan funerario', 'producto', 'tipo de plan', 'plan de servicio', 'servicio contratado', 'poliza'],
    notes: ['notas', 'notas comerciales', 'nota', 'observaciones', 'observacion', 'comentarios', 'comentario', 'notes', 'seguimiento']
  };
  function norm(s) { return String(s == null ? '' : s).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim(); }

  // Propone a qué campo corresponde cada columna según su encabezado.
  function autoMap(headers) {
    var map = {};
    FIELDS.forEach(function (f) { map[f.k] = -1; });
    var phoneRe = /(?:^|\s)(telefono|telefonos|tel|telf|tlf|tlfno|celular|cel|movil|phone|telephone|whatsapp|fono)(?:\s|$)/;
    headers.forEach(function (h, idx) {
      var n = norm(h); if (!n) return;
      var hit = null;
      Object.keys(SYN).forEach(function (k) { if (!hit && SYN[k].indexOf(n) >= 0) hit = k; });
      if (!hit) {
        if (/apellido/.test(n) && /nombre/.test(n)) hit = 'nombre_completo';
        else if (phoneRe.test(n)) hit = 'telefono';
        else if (/(correo|email|e mail|mail)/.test(n)) hit = 'email';
        else if (/^apellido/.test(n)) hit = 'apellidos';
        else if (/(ciudad|municipio|localidad)/.test(n)) hit = 'ciudad';
        else if (/^plan( |$)/.test(n)) hit = 'plan';
        else if (/(nota|observ|comentario)/.test(n)) hit = 'notes';
        else if (/^nombre/.test(n)) hit = 'nombres';
      }
      if (hit && map[hit] < 0) map[hit] = idx;
    });
    // Una sola columna «Nombre» sin columna de apellidos: se trata como nombre completo (se separa sola).
    if (map.nombres >= 0 && map.apellidos < 0 && map.nombre_completo < 0) { map.nombre_completo = map.nombres; map.nombres = -1; }
    return map;
  }

  /* ---------------------------------------------------------------- lectura de archivos */
  function decodeText(buf) {
    var u8 = new Uint8Array(buf);
    if (u8[0] === 0xFF && u8[1] === 0xFE) return new TextDecoder('utf-16le').decode(u8).replace(/^﻿/, '');
    try { return new TextDecoder('utf-8', { fatal: true }).decode(u8).replace(/^﻿/, ''); }
    catch (e) { return new TextDecoder('windows-1252').decode(u8); }   // CSV de Excel en español
  }
  function parseCSV(text) {
    var firstLine = text.slice(0, 4000).split(/\r?\n/)[0] || '';
    var best = ',', bestN = -1;
    [',', ';', '\t', '|'].forEach(function (d) {
      var n = 0, q = false;
      for (var i = 0; i < firstLine.length; i++) { var ch = firstLine[i]; if (ch === '"') q = !q; else if (!q && ch === d) n++; }
      if (n > bestN) { bestN = n; best = d; }
    });
    var rows = [], row = [], cell = '', q = false, i = 0, n = text.length;
    while (i < n) {
      var ch = text[i];
      if (q) {
        if (ch === '"') { if (text[i + 1] === '"') { cell += '"'; i += 2; continue; } q = false; i++; continue; }
        cell += ch; i++; continue;
      }
      if (ch === '"' && !cell) { q = true; i++; continue; }
      if (ch === best) { row.push(cell); cell = ''; i++; continue; }
      if (ch === '\r' || ch === '\n') {
        if (ch === '\r' && text[i + 1] === '\n') i++;
        row.push(cell); rows.push(row); row = []; cell = ''; i++; continue;
      }
      cell += ch; i++;
    }
    if (cell || row.length) { row.push(cell); rows.push(row); }
    return rows;
  }
  // Quita filas vacías y recuerda el número de fila original (para informar de errores).
  function pack(rawRows, offset) {
    var rows = [], nums = [], width = 0;
    rawRows.forEach(function (r, idx) {
      var cells = r.map(function (v) { return String(v == null ? '' : v).trim(); });
      if (cells.some(Boolean)) { rows.push(cells); nums.push(idx + 1 + (offset || 0)); if (cells.length > width) width = cells.length; }
    });
    rows.forEach(function (r) { while (r.length < width) r.push(''); });
    return { rows: rows, nums: nums, width: width };
  }
  function sheetRows(ws) {
    if (!ws || !ws['!ref']) return [];
    var rng = XLSX.utils.decode_range(ws['!ref']);
    var out = [];
    var lastRow = Math.min(rng.e.r, rng.s.r + 200000);
    for (var r = rng.s.r; r <= lastRow; r++) {
      var row = [];
      for (var c = rng.s.c; c <= rng.e.c; c++) {
        var cell = ws[XLSX.utils.encode_cell({ r: r, c: c })];
        var v = '';
        if (cell) {
          // Un teléfono guardado como número no debe salir como 5.84E+11.
          if (cell.t === 'n' && isFinite(cell.v) && Math.floor(cell.v) === cell.v && Math.abs(cell.v) < 1e21 && (!cell.z || cell.z === 'General' || /^0+$/.test(cell.z))) v = String(cell.v);
          else if (cell.w != null) v = String(cell.w);
          else if (cell.v != null) v = String(cell.v);
        }
        row.push(v);
      }
      out.push(row);
    }
    return out;
  }
  function ensureXlsx() { return window.XLSX ? Promise.resolve() : C.loadScript(VENDOR + 'xlsx.full.min.js'); }
  function ensurePdf() {
    if (window.jspdf && window.jspdf.jsPDF && window.jspdf.jsPDF.API && window.jspdf.jsPDF.API.autoTable) return Promise.resolve();
    return C.loadScript(VENDOR + 'jspdf.umd.min.js').then(function () { return C.loadScript(VENDOR + 'jspdf.plugin.autotable.min.js'); });
  }

  function readFile(file) {
    return new Promise(function (ok, fail) {
      var fr = new FileReader();
      fr.onload = function () { ok(fr.result); };
      fr.onerror = function () { fail(new Error('No se pudo leer el archivo.')); };
      fr.readAsArrayBuffer(file);
    }).then(function (buf) {
      var ext = (file.name.split('.').pop() || '').toLowerCase();
      if (['csv', 'txt', 'tsv'].indexOf(ext) >= 0) {
        var p = pack(parseCSV(decodeText(buf)));
        return [{ name: 'Datos', rows: p.rows, nums: p.nums }];
      }
      if (['xlsx', 'xls', 'xlsm', 'ods'].indexOf(ext) < 0) throw new Error('Formato no admitido. Usa un archivo Excel (.xlsx, .xls), OpenDocument (.ods) o CSV.');
      return ensureXlsx().then(function () {
        var wb;
        try { wb = XLSX.read(buf, { type: 'array', cellDates: false }); } catch (e) { throw new Error('No se pudo abrir el archivo: ¿está dañado o protegido con contraseña?'); }
        var sheets = [];
        wb.SheetNames.forEach(function (nm) {
          var p = pack(sheetRows(wb.Sheets[nm]));
          if (p.rows.length) sheets.push({ name: nm, rows: p.rows, nums: p.nums });
        });
        return sheets;
      });
    });
  }

  /* ---------------------------------------------------------------- descargas de ejemplo */
  function csvCell(v, isPhone) {
    var s = String(v == null ? '' : v);
    if (!isPhone && /^[=+\-@\t\r]/.test(s)) s = "'" + s;   // evita fórmulas al abrir el CSV en una hoja de cálculo
    return /[";\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  }
  function toCsv(head, rows, phoneCols) {
    return '﻿' + [head.map(function (h) { return csvCell(h, true); }).join(';')].concat(rows.map(function (r) {
      return r.map(function (v, i) { return csvCell(v, phoneCols.indexOf(i) >= 0); }).join(';');
    })).join('\r\n');
  }
  var SAMPLE = [
    ['María José', 'García López', 'maria.garcia@ejemplo.com', '0414-1112233', 'Caracas', 'Platinum Individual', 'Renovación en marzo.'],
    ['Juan Carlos', 'Pérez Soto', 'juan.perez@ejemplo.com', '0412-5550101', 'Valencia', 'Platinum Grupo Familiar', 'Incluir a los padres.']
  ];
  function downloadSample(kind) {
    if (kind === 'csv') { C.download(new Blob([toCsv(HEAD, SAMPLE, [3])], { type: 'text/csv;charset=utf-8' }), 'plantilla-contactos.csv'); return Promise.resolve(); }
    return ensureXlsx().then(function () {
      var ws = XLSX.utils.aoa_to_sheet([HEAD].concat(SAMPLE));
      ws['!cols'] = [22, 24, 32, 16, 18, 26, 40].map(function (w) { return { wch: w }; });
      var wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, ws, 'Contactos');
      C.download(new Blob([XLSX.write(wb, { bookType: 'xlsx', type: 'array' })], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), 'plantilla-contactos.xlsx');
    });
  }

  /* ---------------------------------------------------------------- asistente de importación */
  var CHUNK = 500;
  var IM = null;

  function openImport() {
    IM = { sheets: null, sheetIdx: 0, header: true, map: {}, mode: 'skip', plan: '', ciudad: '', fileName: '', running: false, cancel: false, result: null };
    var m = openModal({
      title: 'Importar contactos', size: 'lg',
      sub: 'Carga un archivo de Excel (.xlsx, .xls), OpenDocument (.ods) o CSV.',
      body: '', footer: '',
      canClose: function () {
        if (IM && IM.running) { toast('Hay una importación en curso. Espera a que termine o pulsa «Detener».', 'err'); return false; }
      },
      onClose: function () { if (IM && IM.result && IM.result.touched) C.afterContactsChange(); IM = null; }
    });
    IM.m = m;
    stepFile();
  }
  function setBody(html, footer) {
    var mb = IM.m.el.querySelector('.crm-mb'), mf = IM.m.el.querySelector('.crm-mf');
    mb.innerHTML = html;
    if (footer == null) { if (mf) mf.remove(); }
    else {
      if (!mf) { mf = document.createElement('div'); mf.className = 'crm-mf'; IM.m.el.querySelector('.crm-modal').appendChild(mf); }
      mf.innerHTML = footer;
    }
    return mb;
  }

  function stepFile(errMsg) {
    var mb = setBody(
      (errMsg ? '<div class="crm-err">' + esc(errMsg) + '</div>' : '') +
      '<div class="crm-drop" id="im-drop" tabindex="0" role="button" aria-label="Elegir archivo">' + ico('upload', 30) + '<b>Arrastra aquí tu archivo o haz clic para elegirlo</b><span>Excel, OpenDocument o CSV · hasta 100.000 filas</span>' +
      '<input type="file" id="im-file" accept=".xlsx,.xls,.xlsm,.ods,.csv,.tsv,.txt" hidden></div>' +
      '<div class="crm-sec" style="margin-top:16px"><div class="crm-h4">¿Cómo debe ser el archivo?</div><p>La primera fila debe tener los encabezados. Reconocemos automáticamente estas columnas (puedes ajustarlo en el siguiente paso):</p>' +
      '<p style="margin-bottom:10px"><b>' + HEAD.join(' · ') + '</b></p>' +
      '<p style="margin:0">Si el nombre completo viene en una sola columna, se separa solo en nombres y apellidos. Si una celda trae varios correos o teléfonos, se guarda el primero y el resto queda en las notas. Los contactos que ya existen (mismo correo, o mismo nombre y teléfono) no se duplican.</p>' +
      '<div class="crm-row" style="margin-top:12px"><button type="button" class="crm-btn sm" data-sample="xlsx">' + ico('download', 14) + ' Plantilla Excel</button><button type="button" class="crm-btn sm" data-sample="csv">' + ico('download', 14) + ' Plantilla CSV</button></div></div>',
      '<button type="button" class="crm-btn" data-close>Cancelar</button>');
    var drop = mb.querySelector('#im-drop'), inp = mb.querySelector('#im-file');
    drop.addEventListener('click', function () { inp.click(); });
    drop.addEventListener('keydown', function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); inp.click(); } });
    ['dragenter', 'dragover'].forEach(function (ev) { drop.addEventListener(ev, function (e) { e.preventDefault(); drop.classList.add('over'); }); });
    ['dragleave', 'drop'].forEach(function (ev) { drop.addEventListener(ev, function (e) { e.preventDefault(); drop.classList.remove('over'); }); });
    drop.addEventListener('drop', function (e) { var f = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0]; if (f) loadFile(f); });
    inp.addEventListener('change', function () { if (inp.files && inp.files[0]) loadFile(inp.files[0]); });
    C.delegate(mb, 'click', '[data-sample]', function (e, t) { busy(t, 'Generando…', function () { return downloadSample(t.getAttribute('data-sample')); }).catch(function (er) { toast(er.message, 'err'); }); });
  }

  function loadFile(file) {
    if (file.size > 40 * 1024 * 1024) { stepFile('El archivo es demasiado grande (máximo 40 MB). Divídelo en varios.'); return; }
    setBody('<div class="crm-empty"><span class="crm-spin"></span><p style="margin-top:14px">Leyendo «' + esc(file.name) + '»…</p></div>', null);
    readFile(file).then(function (sheets) {
      if (!sheets.length) throw new Error('El archivo no tiene datos.');
      IM.sheets = sheets; IM.fileName = file.name; IM.sheetIdx = 0; IM.header = true;
      IM.sheets.forEach(function (s) { if (s.rows.length > 100001) throw new Error('La hoja «' + s.name + '» tiene más de 100.000 filas. Divide el archivo en partes más pequeñas.'); });
      resetMap(); stepMap();
    }).catch(function (e) { stepFile(e.message); });
  }
  function sheet() { return IM.sheets[IM.sheetIdx]; }
  function headersOf() {
    var s = sheet();
    return IM.header ? s.rows[0] : s.rows[0].map(function (x, i) { return 'Columna ' + colName(i); });
  }
  function colName(i) { var s = ''; i++; while (i > 0) { var r = (i - 1) % 26; s = String.fromCharCode(65 + r) + s; i = Math.floor((i - 1) / 26); } return s; }
  function resetMap() { IM.map = IM.header ? autoMap(sheet().rows[0]) : (function () { var m = {}; FIELDS.forEach(function (f) { m[f.k] = -1; }); return m; })(); }
  function dataRows() { var s = sheet(); return IM.header ? s.rows.slice(1) : s.rows; }

  function buildRecords() {
    var s = sheet(), start = IM.header ? 1 : 0, recs = [], nums = [];
    for (var i = start; i < s.rows.length; i++) {
      var row = s.rows[i], o = {}, any = false;
      FIELDS.forEach(function (f) { var idx = IM.map[f.k]; o[f.k] = idx >= 0 ? (row[idx] || '') : ''; if (o[f.k]) any = true; });
      if (!any) continue;
      if (!o.plan && IM.plan) o.plan = IM.plan;   // plan elegido para los contactos que no lo traen
      if (!o.ciudad && IM.ciudad) o.ciudad = IM.ciudad;   // ciudad elegida para los contactos que no la traen
      if (o.nombre_completo && !o.nombres && !o.apellidos) { /* el servidor lo separa */ } else delete o.nombre_completo;
      recs.push(o); nums.push(s.nums[i]);
    }
    return { recs: recs, nums: nums };
  }

  function stepMap() {
    var s = sheet(), heads = headersOf(), rows = dataRows();
    var sample = function (idx) { for (var i = 0; i < rows.length && i < 25; i++) if (rows[i][idx]) return rows[i][idx]; return ''; };
    var opts = '<option value="-1">— No importar —</option>' + heads.map(function (h, i) { return '<option value="' + i + '">' + esc(colName(i) + ' · ' + (h || '(vacía)')) + '</option>'; }).join('');
    var mapRows = FIELDS.map(function (f) {
      return '<tr><td>' + esc(f.label) + (f.req ? ' <span style="color:#C23B3B">*</span>' : '') + '</td><td><select class="crm-in" data-map="' + f.k + '" aria-label="' + esc(f.label) + '">' + opts + '</select></td><td class="sm" data-sm="' + f.k + '"></td></tr>';
    }).join('');
    var mb = setBody(
      '<div class="crm-note"><b>' + esc(IM.fileName) + '</b> · ' + num(rows.length) + ' fila' + (rows.length === 1 ? '' : 's') + ' de datos' +
      (IM.sheets.length > 1 ? ' · Hoja: <select id="im-sheet" class="crm-in" style="width:auto;display:inline-block;min-height:30px;padding:3px 8px">' + IM.sheets.map(function (x, i) { return '<option value="' + i + '"' + (i === IM.sheetIdx ? ' selected' : '') + '>' + esc(x.name) + '</option>'; }).join('') + '</select>' : '') + '</div>' +
      '<label class="crm-chk"><input type="checkbox" id="im-header"' + (IM.header ? ' checked' : '') + '><span>La primera fila contiene los encabezados</span></label>' +
      '<div class="crm-sec" style="margin-top:12px"><div class="crm-h4">1. Relaciona las columnas</div><p>Elige qué columna de tu archivo corresponde a cada dato. Las que no elijas se ignoran.</p><table class="crm-map"><tbody>' + mapRows + '</tbody></table></div>' +
      '<div class="crm-sec"><div class="crm-h4">Plan y ciudad de los contactos</div><p>Si tu archivo no trae esas columnas, o hay filas sin ellas, se les asigna lo que elijas aquí. Sirve para importar de una vez un archivo de un solo plan o ciudad. Los planes nuevos que vengan en el archivo se crean solos.</p>' +
      '<label class="crm-lbl" style="max-width:340px">Plan para los contactos sin plan' + C.plan.select('data-plan id="im-plan"', IM.plan, '— No asignar ninguno —') + '</label>' +
      '<label class="crm-lbl" style="max-width:340px">Ciudad para los contactos sin ciudad<input id="im-ciudad" class="crm-in" maxlength="120" placeholder="Ej.: Caracas" value="' + esc(IM.ciudad) + '"></label></div>' +
      '<div class="crm-sec"><div class="crm-h4">2. Vista previa</div><div class="crm-pv" id="im-pv"></div><p id="im-count" style="margin:10px 0 0"></p></div>' +
      '<div class="crm-sec"><div class="crm-h4">3. Si el contacto ya existe</div>' +
      '<label class="crm-chk"><input type="radio" name="im-mode" value="skip"' + (IM.mode === 'skip' ? ' checked' : '') + '><span><b>Omitir</b> — no se toca el contacto que ya está en la base.</span></label>' +
      '<label class="crm-chk"><input type="radio" name="im-mode" value="update"' + (IM.mode === 'update' ? ' checked' : '') + '><span><b>Completar</b> — rellena los datos que le falten, añade los teléfonos nuevos y apunta las notas nuevas (nunca borra nada).</span></label></div>' +
      '<div class="crm-err" id="im-err" hidden></div>',
      '<button type="button" class="crm-btn" data-back>Elegir otro archivo</button><span class="crm-grow"></span><button type="button" class="crm-btn" data-close>Cancelar</button><button type="button" class="crm-btn pri" id="im-go">Importar</button>');
    Object.keys(IM.map).forEach(function (k) { var sel = mb.querySelector('[data-map="' + k + '"]'); if (sel) sel.value = String(IM.map[k]); });
    function refresh() {
      FIELDS.forEach(function (f) { var el = mb.querySelector('[data-sm="' + f.k + '"]'); var idx = IM.map[f.k]; el.textContent = idx >= 0 ? sample(idx) : ''; el.title = el.textContent; });
      var b = buildRecords();
      var pvFields = FIELDS.filter(function (f) { return IM.map[f.k] >= 0; });
      if (IM.plan && IM.map.plan < 0) pvFields.push(FIELDS.filter(function (f) { return f.k === 'plan'; })[0]);
      if (IM.ciudad && IM.map.ciudad < 0) pvFields.push(FIELDS.filter(function (f) { return f.k === 'ciudad'; })[0]);   // la ciudad elegida también se ve en la vista previa
      var pv = mb.querySelector('#im-pv');
      pv.innerHTML = pvFields.length ? '<table><thead><tr>' + pvFields.map(function (f) { return '<th>' + esc(f.label) + '</th>'; }).join('') + '</tr></thead><tbody>' +
        b.recs.slice(0, 5).map(function (r) { return '<tr>' + pvFields.map(function (f) { return '<td title="' + esc(r[f.k]) + '">' + esc(r[f.k]) + '</td>'; }).join('') + '</tr>'; }).join('') + '</tbody></table>' : '<p style="padding:12px;margin:0;color:#6B7686">Elige al menos una columna.</p>';
      var ok = IM.map.nombres >= 0 || IM.map.nombre_completo >= 0 || IM.map.email >= 0 || IM.map.telefono >= 0;
      mb.querySelector('#im-count').innerHTML = ok ? '<b>' + num(b.recs.length) + '</b> contacto' + (b.recs.length === 1 ? '' : 's') + ' listo' + (b.recs.length === 1 ? '' : 's') + ' para importar.' : '<span style="color:#C23B3B">Relaciona al menos el nombre, el correo o el teléfono.</span>';
      var go = IM.m.el.querySelector('#im-go'); go.disabled = !ok || !b.recs.length || C.plan.value(mb) === null;
      go.textContent = 'Importar ' + (ok ? num(b.recs.length) : '') + ' contactos';
    }
    C.plan.bind(mb);
    refresh();
    mb.addEventListener('input', function (e) {
      if (e.target.hasAttribute('data-newplan')) { IM.plan = e.target.value.trim(); refresh(); }
      else if (e.target.id === 'im-ciudad') { IM.ciudad = e.target.value.trim(); refresh(); }
    });
    mb.addEventListener('change', function (e) {
      var t = e.target;
      if (t.hasAttribute && t.hasAttribute('data-map')) { IM.map[t.getAttribute('data-map')] = Number(t.value); refresh(); }
      else if (t.id === 'im-header') { IM.header = t.checked; resetMap(); stepMap(); }
      else if (t.id === 'im-sheet') { IM.sheetIdx = Number(t.value); resetMap(); stepMap(); }
      else if (t.name === 'im-mode') IM.mode = t.value;
      else if (t.id === 'im-plan') { IM.plan = C.plan.value(mb) || ''; refresh(); }
    });
    var mf = IM.m.el.querySelector('.crm-mf');
    mf.querySelector('[data-back]').addEventListener('click', function () { IM.sheets = null; stepFile(); });
    mf.querySelector('#im-go').addEventListener('click', run);
  }

  function post(rows, offset) {
    return api('contacts.import', { rows: rows, mode: IM.mode, offset: offset }).catch(function (e) {
      if (e.status === 0 || e.status >= 500) return new Promise(function (r) { setTimeout(r, 1500); }).then(function () { return api('contacts.import', { rows: rows, mode: IM.mode, offset: offset }); });
      throw e;
    });
  }
  function run() {
    var b = buildRecords();
    if (!b.recs.length) return;
    var tot = { created: 0, updated: 0, skipped: 0, dupInFile: 0, invalidCount: 0, invalid: [] };
    var done = 0, n = b.recs.length;
    IM.running = true; IM.cancel = false;
    var mb = setBody('<div class="crm-p"><b id="im-ph">Importando…</b></div><div class="crm-bartrack" style="height:12px"><i id="im-bar" style="width:0;background:linear-gradient(90deg,#2D5750,#2BAA8A)"></i></div>' +
      '<p class="crm-sub" id="im-st" style="margin-top:10px"></p>', '<span class="crm-grow"></span><button type="button" class="crm-btn" id="im-stop">Detener</button>');
    var stopBtn = IM.m.el.querySelector('#im-stop');
    stopBtn.addEventListener('click', function () { IM.cancel = true; stopBtn.disabled = true; stopBtn.textContent = 'Deteniendo…'; });
    function paint() {
      mb.querySelector('#im-bar').style.width = Math.round(done / n * 100) + '%';
      mb.querySelector('#im-ph').textContent = 'Importando… ' + num(done) + ' de ' + num(n);
      mb.querySelector('#im-st').textContent = num(tot.created) + ' nuevos · ' + num(tot.updated) + ' actualizados · ' + num(tot.skipped + tot.dupInFile) + ' omitidos · ' + num(tot.invalidCount) + ' con error';
    }
    paint();
    var failure = '';
    (function next(i) {
      if (i >= n || IM.cancel) return finish();
      var part = b.recs.slice(i, i + CHUNK);
      return post(part, i).then(function (r) {
        tot.created += r.created; tot.updated += r.updated; tot.skipped += r.skipped; tot.dupInFile += r.dupInFile; tot.invalidCount += r.invalidCount;
        r.invalid.forEach(function (x) { if (tot.invalid.length < 300) tot.invalid.push({ row: b.nums[x.row - 1] || x.row, reason: x.reason }); });
        done = Math.min(n, i + part.length); paint();
        return next(i + CHUNK);
      }, function (e) { failure = e.message; return finish(); });
    })(0);
    function finish() {
      IM.running = false;
      IM.result = { touched: tot.created + tot.updated > 0 };
      stepReport(tot, done, n, failure, IM.cancel);
    }
  }

  function stepReport(tot, done, n, failure, cancelled) {
    var partial = done < n;
    var head = failure ? '<div class="crm-err"><b>La importación se interrumpió:</b> ' + esc(failure) + ' Lo ya importado se conserva; puedes volver a subir el archivo (los duplicados se omiten).</div>'
      : cancelled ? '<div class="crm-warn">Importación detenida: se procesaron ' + num(done) + ' de ' + num(n) + ' filas.</div>'
      : '<div class="crm-note">Importación terminada: se procesaron ' + num(done) + ' filas.</div>';
    var errTable = tot.invalid.length ? '<div class="crm-h4" style="margin-top:14px">Filas con error' + (tot.invalidCount > tot.invalid.length ? ' (primeras ' + tot.invalid.length + ' de ' + num(tot.invalidCount) + ')' : '') + '</div>' +
      '<div class="crm-pv wrap" style="max-height:220px"><table><thead><tr><th style="width:80px">Fila</th><th>Motivo</th></tr></thead><tbody>' + tot.invalid.map(function (x) { return '<tr><td>' + x.row + '</td><td style="white-space:normal">' + esc(x.reason) + '</td></tr>'; }).join('') + '</tbody></table></div>' : '';
    setBody(head + '<div class="crm-kpis"><div class="crm-kpi"><b>' + num(tot.created) + '</b><span>Contactos nuevos</span></div><div class="crm-kpi"><b>' + num(tot.updated) + '</b><span>Actualizados</span></div>' +
      '<div class="crm-kpi"><b>' + num(tot.skipped + tot.dupInFile) + '</b><span>Omitidos (ya existían o repetidos)</span></div><div class="crm-kpi"><b>' + num(tot.invalidCount) + '</b><span>Con error</span></div></div>' + errTable,
      (tot.invalid.length ? '<button type="button" class="crm-btn" data-errcsv>' + ico('download', 14) + ' Descargar errores (CSV)</button>' : '') + '<span class="crm-grow"></span><button type="button" class="crm-btn pri" data-close>Cerrar</button>');
    var ec = IM.m.el.querySelector('[data-errcsv]');
    if (ec) ec.addEventListener('click', function () { C.download(new Blob([toCsv(['Fila', 'Motivo'], tot.invalid.map(function (x) { return [x.row, x.reason]; }), [0])], { type: 'text/csv;charset=utf-8' }), 'errores-importacion.csv'); });
    if (IM.result.touched) C.afterContactsChange();
    IM.result.touched = false;
    if (partial) { /* el informe ya lo indica */ }
  }

  /* ---------------------------------------------------------------- exportación */
  function describeFilters(f) {
    var parts = [];
    if (f.q) parts.push('búsqueda «' + f.q + '»');
    if (f.plan) parts.push(f.plan === '__none' ? 'sin plan' : 'plan ' + f.plan);
    if (f.ciudad) parts.push(f.ciudad === '__none' ? 'sin ciudad' : 'ciudad ' + f.ciudad);
    if (f.email) parts.push(f.email === 'with' ? 'con correo' : 'sin correo');
    if (f.status) parts.push(f.status === 'unsub' ? 'dados de baja' : 'activos');
    if (f.contacted) parts.push(f.contacted === 'never' ? 'nunca contactados' : 'ya contactados');
    return parts.join(', ');
  }
  function openExport() {
    var sel = C.selectionTarget(), nSel = C.selectionCount();
    var filt = C.hasFilters();
    var total = (C.S.facets && C.S.facets.total) || C.K.total;
    var scope = sel ? 'sel' : (filt ? 'filter' : 'all');
    var m = openModal({
      title: 'Exportar base de datos', size: 'md', sub: 'Descarga los contactos en Excel, PDF o CSV.',
      body: '<div class="crm-err" data-err hidden></div>' +
        '<div class="crm-sec"><div class="crm-h4">¿Qué contactos?</div><div style="margin-top:8px">' +
        (sel ? '<label class="crm-chk"><input type="radio" name="ex-scope" value="sel"><span>La selección (<b>' + num(nSel) + '</b>)</span></label>' : '') +
        (filt ? '<label class="crm-chk"><input type="radio" name="ex-scope" value="filter"><span>Los resultados del filtro actual (<b>' + num(C.K.total) + '</b>) <span class="crm-sub">· ' + esc(describeFilters(C.activeFilters())) + '</span></span></label>' : '') +
        '<label class="crm-chk"><input type="radio" name="ex-scope" value="all"><span>Toda la base de datos (<b>' + num(total) + '</b>)</span></label></div></div>' +
        '<div class="crm-sec"><div class="crm-h4">Formato</div><div style="margin-top:8px">' +
        '<label class="crm-chk"><input type="radio" name="ex-fmt" value="xlsx" checked><span><b>Excel (.xlsx)</b> — para editar, filtrar o volver a importar.</span></label>' +
        '<label class="crm-chk"><input type="radio" name="ex-fmt" value="pdf"><span><b>PDF</b> — listado para imprimir o compartir (hasta 5.000 contactos).</span></label>' +
        '<label class="crm-chk"><input type="radio" name="ex-fmt" value="csv"><span><b>CSV</b> — texto separado por «;», compatible con cualquier programa.</span></label></div>' +
        '<label class="crm-chk" style="margin-top:12px"><input type="checkbox" id="ex-ctl"><span>Incluir también el estado de baja, los envíos realizados y la fecha de alta</span></label></div>' +
        '<p class="crm-sub" id="ex-st" style="margin:0"></p>',
      footer: '<button type="button" class="crm-btn" data-close>Cancelar</button><button type="button" class="crm-btn pri" id="ex-go">' + ico('download', 15) + ' Descargar</button>'
    });
    var el = m.el;
    el.querySelector('[name="ex-scope"][value="' + scope + '"]').checked = true;
    var errEl = el.querySelector('[data-err]'), st = el.querySelector('#ex-st');
    function val(name) { var x = el.querySelector('[name="' + name + '"]:checked'); return x ? x.value : ''; }
    el.querySelector('#ex-go').addEventListener('click', function (ev) {
      var sc = val('ex-scope'), fmt = val('ex-fmt'), ctl = el.querySelector('#ex-ctl').checked;
      var target = sc === 'sel' ? sel : sc === 'filter' ? { filters: C.activeFilters() } : { all: true };
      var count = sc === 'sel' ? nSel : sc === 'filter' ? C.K.total : total;
      var desc = sc === 'sel' ? 'Selección manual' : sc === 'filter' ? describeFilters(C.activeFilters()) : 'Toda la base de datos';
      errEl.hidden = true;
      if (!count) { errEl.hidden = false; errEl.textContent = 'No hay contactos que exportar.'; return; }
      if (fmt === 'pdf' && count > 5000) { errEl.hidden = false; errEl.textContent = 'El PDF admite hasta 5.000 contactos (hay ' + num(count) + '). Acota con filtros o exporta en Excel o CSV.'; return; }
      busy(ev.currentTarget, 'Exportando…', function () {
        return fetchAll(target, count, function (a, b) { st.textContent = 'Leyendo contactos… ' + num(a) + ' de ' + num(b); }).then(function (rows) {
          st.textContent = 'Generando archivo…';
          var base = 'clientes-prevision-familiar-' + C.today();
          if (fmt === 'csv') { C.download(buildCsv(rows, ctl), base + '.csv'); return; }
          if (fmt === 'xlsx') return ensureXlsx().then(function () { C.download(buildXlsx(rows, ctl), base + '.xlsx'); });
          return ensurePdf().then(function () { C.download(buildPdf(rows, ctl, desc), base + '.pdf'); });
        }).then(function () { toast('Exportación lista: se ha descargado el archivo.'); m.close(); });
      }).catch(function (e) { st.textContent = ''; errEl.hidden = false; errEl.textContent = e.message; });
    });
  }

  function fetchAll(target, count, progress) {
    var filters = target.ids ? { ids: target.ids } : (target.filters || {});
    var rows = [];
    function page(p) {
      return api('contacts.list', { filters: filters, sort: 'name', dir: 'asc', page: p, pageSize: 1000 }).then(function (r) {
        rows = rows.concat(r.rows); progress(rows.length, r.total);
        if (rows.length < r.total && r.rows.length && p < 200) return page(p + 1);
        return rows;
      });
    }
    return page(1);
  }

  function ctlCols(r) { return [r.unsub ? 'De baja' : 'Activo', r.sentCount || 0, r.lastSentAt ? new Date(r.lastSentAt).toISOString().slice(0, 10) : '', new Date(r.createdAt).toISOString().slice(0, 10)]; }
  var CTL_HEAD = ['Estado de envío', 'Correos enviados', 'Último envío', 'Fecha de alta'];
  function matrix(rows, ctl) {
    return [HEAD.concat(ctl ? CTL_HEAD : [])].concat(rows.map(function (r) { return HEAD_KEYS.map(function (k) { return r[k] || ''; }).concat(ctl ? ctlCols(r) : []); }));
  }
  function buildXlsx(rows, ctl) {
    var aoa = matrix(rows, ctl);
    var ws = XLSX.utils.aoa_to_sheet(aoa);
    ws['!cols'] = [22, 24, 32, 16, 18, 26, 50].concat(ctl ? [14, 14, 14, 14] : []).map(function (w) { return { wch: w }; });
    ws['!autofilter'] = { ref: XLSX.utils.encode_range({ s: { r: 0, c: 0 }, e: { r: aoa.length - 1, c: aoa[0].length - 1 } }) };
    var wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, ws, 'Clientes');
    return new Blob([XLSX.write(wb, { bookType: 'xlsx', type: 'array' })], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
  }
  function buildCsv(rows, ctl) {
    var aoa = matrix(rows, ctl);
    return new Blob([toCsv(aoa[0], aoa.slice(1), [3])], { type: 'text/csv;charset=utf-8' });
  }
  // jsPDF usa fuentes estándar: se sustituyen los caracteres que no tienen glifo.
  function pdfText(s) {
    return String(s == null ? '' : s).replace(/[\r\n]+/g, ' / ').replace(/€/g, 'EUR').replace(/[–—]/g, '-').replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/…/g, '...').replace(/•/g, '*')
      .replace(/[^ -~¡-ÿ]/g, function (ch) { var d = ch.normalize('NFD').replace(/[̀-ͯ]/g, ''); return /^[ -~]$/.test(d) ? d : '?'; });
  }
  function buildPdf(rows, ctl, desc) {
    var jsPDF = window.jspdf.jsPDF;
    var doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
    var W = doc.internal.pageSize.getWidth(), H = doc.internal.pageSize.getHeight();
    var now = new Date();
    doc.setFont('helvetica', 'bold'); doc.setFontSize(15); doc.setTextColor(45, 87, 80);
    doc.text('Base de datos de clientes', 10, 14);
    doc.setFont('helvetica', 'normal'); doc.setFontSize(8.5); doc.setTextColor(107, 118, 134);
    doc.text(pdfText('Previsión Familiar y Asociados, C.A. · RIF J-402246722 · ' + C.num(rows.length) + ' contacto' + (rows.length === 1 ? '' : 's') + ' · ' + now.toLocaleDateString('es-VE') + ' ' + C.pad(now.getHours()) + ':' + C.pad(now.getMinutes()) + (desc ? ' · ' + desc : '')), 10, 19.5, { maxWidth: W - 20 });
    var head = ['Nombres', 'Apellidos', 'Correo electrónico', 'Teléfono', 'Ciudad', 'Plan contratado', 'Notas'];
    if (ctl) head.push('Envíos');
    var body = rows.map(function (r) {
      var notes = r.notes && r.notes.length > 240 ? r.notes.slice(0, 237) + '...' : r.notes;
      var row = [r.nombres + (r.unsub ? ' (baja)' : ''), r.apellidos, r.email, r.telefono, r.ciudad, r.plan, notes].map(pdfText);
      if (ctl) row.push(r.sentCount ? r.sentCount + ' env.' : '-');
      return row;
    });
    doc.autoTable({
      startY: 24, head: [head.map(pdfText)], body: body,
      styles: { font: 'helvetica', fontSize: 7.2, cellPadding: 1.6, overflow: 'linebreak', valign: 'top', textColor: [38, 54, 74], lineColor: [226, 232, 240], lineWidth: 0.1 },
      headStyles: { fillColor: [45, 87, 80], textColor: 255, fontSize: 7.5, fontStyle: 'bold' },
      alternateRowStyles: { fillColor: [244, 247, 246] },
      columnStyles: ctl ? { 0: { cellWidth: 34 }, 1: { cellWidth: 36 }, 2: { cellWidth: 50 }, 3: { cellWidth: 27 }, 4: { cellWidth: 26 }, 5: { cellWidth: 36 }, 6: { cellWidth: 53 }, 7: { cellWidth: 15 } }
        : { 0: { cellWidth: 36 }, 1: { cellWidth: 38 }, 2: { cellWidth: 52 }, 3: { cellWidth: 28 }, 4: { cellWidth: 28 }, 5: { cellWidth: 38 }, 6: { cellWidth: 57 } },
      margin: { left: 10, right: 10, top: 14, bottom: 12 }
    });
    var pages = doc.getNumberOfPages();
    for (var p = 1; p <= pages; p++) {
      doc.setPage(p); doc.setFontSize(7.5); doc.setTextColor(107, 118, 134);
      doc.text('Página ' + p + ' de ' + pages, W - 10, H - 6, { align: 'right' });
      doc.text('Documento confidencial · contiene datos personales', 10, H - 6);
    }
    return doc.output('blob');
  }

  C.mods.io = { openImport: openImport, openExport: openExport, _autoMap: autoMap, _parseCSV: parseCSV };
})();
