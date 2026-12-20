/* ═══════════════════════════════════════════════════════════════════
   Cotizador Líder — núcleo: utilidades, sesión, API y navegación.
   Página oculta (solo se entra por /cotizadorlider). Todos los datos pasan por
   /api/lider, que comprueba la sesión y el permiso de cada acción en el servidor.
   ═══════════════════════════════════════════════════════════════════ */
'use strict';

const $ = (id) => document.getElementById(id);

/* Estado compartido de la aplicación. `cfg` son los parámetros (tarifa y reglas) que entrega el servidor. */
const LD = {
  cfg: null,          // parámetros: planes, precios, parentescos, carencias…
  me: null,           // { id, email, nombre, rol }
  cots: [],           // cotizaciones visibles para este usuario
  ems: [],            // emisiones visibles
  users: [],          // usuarios de Líder (solo coordinador y superadmin)
  correo: {},         // { configurado, remitente, destinoEmisiones }
  cargadoEn: 0,
  fAgente: '',        // filtro por agente (coordinador / superadmin)
};

/* ───────────── Utilidades ───────────── */
function esc(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
function fmt$(n) {
  if (n == null || isNaN(n)) return 'N/A';
  return '$ ' + Number(n).toLocaleString('es-VE', { minimumFractionDigits: n % 1 ? 2 : 0, maximumFractionDigits: 2 });
}
function fmtMonto(n) { return Number(n).toLocaleString('es-VE', { minimumFractionDigits: n % 1 ? 2 : 0, maximumFractionDigits: 2 }); }
function fmtDate(iso) {
  if (!iso) return '—';
  const d = new Date(String(iso).length <= 10 ? iso + 'T12:00:00' : iso);
  return isNaN(d.getTime()) ? '—' : d.toLocaleDateString('es-VE', { day: '2-digit', month: 'long', year: 'numeric' });
}
function fmtFechaCorta(iso) {
  if (!iso) return '—';
  const d = new Date(iso);
  return isNaN(d.getTime()) ? '—' : d.toLocaleDateString('es-VE', { day: '2-digit', month: 'short', year: 'numeric' });
}
function fmtFechaHora(iso) {
  if (!iso) return 'Nunca';
  const d = new Date(iso);
  return isNaN(d.getTime()) ? '—' : d.toLocaleDateString('es-VE', { day: '2-digit', month: 'short', year: 'numeric' }) + ' ' + d.toLocaleTimeString('es-VE', { hour: '2-digit', minute: '2-digit' });
}
function calcAge(dob) {
  if (!dob) return null;
  const t = new Date(), b = new Date(dob + 'T12:00:00');
  if (isNaN(b.getTime())) return null;
  let a = t.getFullYear() - b.getFullYear();
  if (t.getMonth() < b.getMonth() || (t.getMonth() === b.getMonth() && t.getDate() < b.getDate())) a--;
  return a < 0 ? 0 : a;
}
function slugArchivo(t) {
  return String(t || '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^A-Za-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 60);
}
const esElevado = () => !!LD.me && (LD.me.rol === 'superadmin' || LD.me.rol === 'coordinador');
const nombreRol = (r) => ({ superadmin: 'Superadmin', coordinador: 'Coordinador', agente: 'Agente' }[r] || r);

/* ── Fechas: teclado (dd/mm/aaaa) + calendario ── */
function pfIsoToDmy(iso) {
  if (!iso || typeof iso !== 'string') return '';
  const p = iso.split('-');
  return (p.length === 3 && p[0].length === 4) ? (p[2] + '/' + p[1] + '/' + p[0]) : '';
}
function pfDmyToIso(dmy) {
  if (!dmy) return '';
  const p = String(dmy).split('/');
  return (p.length === 3 && p[2] && p[2].length === 4) ? (p[2] + '-' + p[1] + '-' + p[0]) : '';
}
function pfCalcAgeFlexible(val) {
  if (!val) return null;
  return calcAge(val.indexOf('/') >= 0 ? pfDmyToIso(val) : val);
}
function pfOpenCalendar(textEl) {
  if (!textEl) return;
  const dp = document.createElement('input');
  dp.type = 'date';
  dp.setAttribute('aria-hidden', 'true');
  dp.tabIndex = -1;
  dp.style.cssText = 'position:fixed;left:-9999px;top:0;opacity:0;pointer-events:none';
  document.body.appendChild(dp);
  const cur = pfDmyToIso(textEl.value);
  if (cur) dp.value = cur;
  dp.addEventListener('change', () => {
    if (dp.value) {
      textEl.value = pfIsoToDmy(dp.value);
      textEl.dispatchEvent(new Event('input', { bubbles: true }));
      textEl.dispatchEvent(new Event('change', { bubbles: true }));
    }
    setTimeout(() => dp.remove(), 0);
  });
  try { dp.showPicker(); } catch (e) { dp.focus(); dp.click(); }
}
function plFmtDate(el) {
  let v = el.value.replace(/\D/g, '');
  if (v.length >= 2) v = v.slice(0, 2) + '/' + v.slice(2);
  if (v.length >= 5) v = v.slice(0, 5) + '/' + v.slice(5, 9);
  el.value = v;
}
function hoyDmy() {
  const d = new Date();
  return String(d.getDate()).padStart(2, '0') + '/' + String(d.getMonth() + 1).padStart(2, '0') + '/' + d.getFullYear();
}

/* ───────────── Avisos y pantalla de carga ───────────── */
function toast(msg, kind) {
  let t = $('pfToast');
  if (!t) {
    t = document.createElement('div');
    t.id = 'pfToast';
    t.setAttribute('role', 'status');
    t.setAttribute('aria-live', 'polite');
    t.style.cssText =
      'position:fixed;bottom:24px;right:24px;background:#2D5750;color:white;padding:12px 18px;border-radius:10px;' +
      'font-family:Inter,sans-serif;font-size:13px;font-weight:500;box-shadow:0 10px 30px rgba(0,0,0,.25);z-index:99999;' +
      'opacity:0;transition:opacity .25s;pointer-events:none;max-width:min(380px,calc(100vw - 32px))';
    document.body.appendChild(t);
  }
  t.textContent = msg;
  t.style.background = kind === 'err' ? '#991B1B' : (kind === 'ok' ? '#166534' : '#2D5750');
  t.style.opacity = '1';
  clearTimeout(t._tm);
  t._tm = setTimeout(() => { t.style.opacity = '0'; }, kind === 'err' ? 6000 : 3500);
}
function showLoading(msg) {
  let o = $('pfLoading');
  if (!o) {
    o = document.createElement('div');
    o.id = 'pfLoading';
    o.setAttribute('role', 'alert');
    o.style.cssText = 'position:fixed;inset:0;background:rgba(45,87,80,.55);z-index:99999;display:flex;align-items:center;justify-content:center;backdrop-filter:blur(3px)';
    o.innerHTML =
      '<div style="background:white;border-radius:14px;padding:20px 28px;display:flex;align-items:center;gap:14px;box-shadow:0 14px 44px rgba(0,0,0,.25);font-family:Inter,sans-serif">' +
      '<div style="width:22px;height:22px;border:3px solid #E5EDEB;border-top-color:#2BAA8A;border-radius:50%;animation:pfSpin .8s linear infinite"></div>' +
      '<div style="font-size:14px;color:#3D6E65;font-weight:500" id="pfLoadingMsg">Cargando…</div></div>' +
      '<style>@keyframes pfSpin{to{transform:rotate(360deg)}}</style>';
    document.body.appendChild(o);
  }
  $('pfLoadingMsg').textContent = msg || 'Cargando…';
  o.style.display = 'flex';
}
function hideLoading() { const o = $('pfLoading'); if (o) o.style.display = 'none'; }

/* ───────────── Supabase (solo para iniciar sesión) y API ───────────── */
const SB_CFG = window.SUPABASE_CONFIG || {};
// La misma clave de sesión que el cotizador principal: un Superadmin que ya inició sesión allá entra directo.
const supa = window.supabase.createClient(SB_CFG.url, SB_CFG.anonKey, {
  auth: { persistSession: true, autoRefreshToken: true, storageKey: 'pf_supa_session' },
});
let _supaAux = null;
function supaAux() {
  if (!_supaAux) _supaAux = window.supabase.createClient(SB_CFG.url, SB_CFG.anonKey, { auth: { persistSession: false, autoRefreshToken: false } });
  return _supaAux;
}

async function token() {
  const { data } = await supa.auth.getSession();
  return data && data.session ? data.session.access_token : '';
}

async function llamar(ruta, cuerpo, etiquetaError) {
  const tk = await token();
  if (!tk) { const e = new Error('Su sesión expiró. Inicie sesión de nuevo.'); e.status = 401; throw e; }
  const ctl = new AbortController();
  const corte = setTimeout(() => ctl.abort(), 45000);
  let res;
  try {
    res = await fetch(ruta, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + tk },
      body: JSON.stringify(cuerpo),
      signal: ctl.signal,
    });
  } catch (e) {
    const err = new Error(e && e.name === 'AbortError' ? 'El servidor tardó demasiado en responder.' : 'No se pudo conectar con el servidor. Verifique su conexión a internet.');
    err.status = 0;
    throw err;
  } finally { clearTimeout(corte); }
  const j = await res.json().catch(() => ({}));
  if (res.status === 401 && LD.me) {
    // La sesión caducó mientras se usaba la aplicación.
    LD.me = null;
    supa.auth.signOut().catch(() => {});
    mostrarLogin('Su sesión expiró. Inicie sesión de nuevo.');
  }
  if (!res.ok) {
    // «detalle» solo lo envía el servidor cuando quien consulta es Superadmin: la causa técnica de un error del servidor.
    const e = new Error((j.error || j.message || (etiquetaError || 'Error') + ' (HTTP ' + res.status + ')') + (j.detalle ? ' — Detalle técnico: ' + j.detalle : ''));
    e.status = res.status; e.codigo = j.codigo;
    throw e;
  }
  return j;
}
function api(action, datos) { return llamar('/api/lider', Object.assign({ action }, datos || {})); }
function apiCorreo(cuerpo) { return llamar('/api/lider/correo', cuerpo, 'Error del servidor de correo'); }
/** Registra en la actividad algo que ocurre solo en el navegador (p. ej. «PDF descargado»). Nunca interrumpe. */
function registrarActividad(evento, entidadId, detalle) {
  if (!LD.me) return;
  api('actividad.registrar', { evento, entidadId: entidadId || '', detalle: detalle || {} }).catch(() => {});
}

/* ───────────── Pantallas: inicio de sesión / sin acceso / aplicación ───────────── */
function ocultarTodo() {
  $('loginScreen').style.display = 'none';
  $('sinAcceso').classList.add('hidden');
  $('appMain').classList.add('hidden');
}
function mostrarLogin(msg) {
  ocultarTodo();
  hideLoading();
  $('loginScreen').style.display = 'flex';
  $('loginPass').value = '';
  if (msg) showLoginErr(msg, true); else hideLoginErr();
  setTimeout(() => { const el = $('loginEmail'); if (el && !el.value) el.focus(); }, 100);
}
function mostrarSinAcceso(titulo, msg) {
  ocultarTodo();
  hideLoading();
  $('sinAccesoTitulo').textContent = titulo;
  $('sinAccesoMsg').textContent = msg;
  $('sinAcceso').classList.remove('hidden');
}
function mostrarApp() {
  ocultarTodo();
  $('appMain').classList.remove('hidden');
}
function showLoginErr(msg, sinFoco) {
  $('loginErrMsg').textContent = msg;
  $('loginErr').classList.remove('hidden');
  if (!sinFoco) { $('loginPass').value = ''; $('loginPass').focus(); }
}
function hideLoginErr() { $('loginErr').classList.add('hidden'); }
function toggleLoginPass() { const i = $('loginPass'); i.type = i.type === 'password' ? 'text' : 'password'; }

function mensajeLogin(error) {
  const m = String((error && error.message) || '').toLowerCase();
  if (m.includes('invalid')) return 'Usuario o correo, o contraseña, incorrectos.';
  if (m.includes('confirm')) return 'Su cuenta aún no está confirmada. Avise a su coordinador.';
  if (m.includes('rate') || m.includes('too many')) return 'Demasiados intentos. Espere unos minutos e intente de nuevo.';
  return (error && error.message) || 'No se pudo iniciar sesión.';
}

/** Igual que en el cotizador principal: si lo escrito no lleva «@», es un nombre de usuario y se busca su correo. */
async function correoDeAcceso(identificador) {
  if (identificador.includes('@')) return identificador.toLowerCase();
  // Se prueba tal como se escribió y, si no aparece, en minúsculas (el usuario puede estar guardado de cualquiera de las dos formas).
  for (const uname of new Set([identificador, identificador.toLowerCase()])) {
    const { data, error } = await supa.rpc('lookup_email_by_username', { uname });
    if (error) throw new Error('No se pudo comprobar el usuario. Intente con su correo electrónico.');
    if (data) return String(data).trim().toLowerCase();
  }
  throw new Error('El usuario no está registrado en el sistema.');
}

async function doLogin() {
  const ident = $('loginEmail').value.trim();
  const pass = $('loginPass').value;
  if (!ident || !pass) return showLoginErr('Ingrese su usuario o correo y su contraseña.');
  const btn = $('loginBtn');
  btn.disabled = true; btn.textContent = 'Ingresando…';
  try {
    const email = await correoDeAcceso(ident);
    const { error } = await supa.auth.signInWithPassword({ email, password: pass });
    if (error) throw new Error(mensajeLogin(error));
    await entrar(true);
  } catch (e) {
    showLoginErr(e.message || 'No se pudo iniciar sesión.');
  } finally {
    btn.disabled = false; btn.textContent = 'Ingresar al Cotizador';
  }
}

/** Carga los datos del usuario y abre la aplicación. `explicito`: acaba de escribir su correo y contraseña. */
async function entrar(explicito) {
  showLoading('Cargando…');
  try {
    const d = await api('bootstrap');
    aplicarBootstrap(d);
    mostrarApp();
    hideLoading();
    if (explicito) api('sesion.iniciar').catch(() => {});
    return true;
  } catch (e) {
    hideLoading();
    if (e.status === 403) {
      if (explicito) {
        // Escribió credenciales de una cuenta que no es de este cotizador: no se deja la sesión abierta.
        await supa.auth.signOut().catch(() => {});
        mostrarLogin(e.message);
      } else if (e.codigo === 'desactivada') {
        await supa.auth.signOut().catch(() => {});
        mostrarLogin(e.message);
      } else {
        mostrarSinAcceso('Sin acceso', e.message);
      }
    } else if (e.status === 401) {
      mostrarLogin(explicito ? 'No se pudo validar su sesión. Intente de nuevo.' : '');
    } else {
      mostrarLogin('No se pudo cargar el cotizador. ' + (e.message || ''));
    }
    return false;
  }
}

function aplicarBootstrap(d) {
  LD.cfg = d.parametros;
  LD.me = d.me;
  LD.cots = d.cotizaciones || [];
  LD.ems = d.emisiones || [];
  LD.users = d.usuarios || [];
  LD.correo = d.correo || {};
  LD.cargadoEn = Date.now();

  $('hdrUser').textContent = LD.me.nombre;
  $('hdrRol').textContent = nombreRol(LD.me.rol);
  $('sbUser').textContent = LD.me.nombre + ' · ' + nombreRol(LD.me.rol);
  $('hdrDate').textContent = new Date().toLocaleDateString('es-VE', { weekday: 'short', day: '2-digit', month: 'short', year: 'numeric' });
  $('sbVersion').textContent = LD.cfg.version;
  $('navConfigWrap').classList.toggle('hidden', !esElevado());
  actualizarBannerClave();
  document.querySelectorAll('[data-filtro-agente]').forEach((el) => el.classList.toggle('hidden', !esElevado()));
  LD.fAgente = '';

  iniciarCotizador();
  iniciarPlanilla();
  navTo('cotizar');
  updateSidebarBadges();
}

/* ───────────── Cierre de sesión ───────────── */
function doLogout() { $('logoutConfirmModal').classList.remove('hidden'); }
function cancelLogout() { $('logoutConfirmModal').classList.add('hidden'); }
function confirmLogout() { $('logoutConfirmModal').classList.add('hidden'); cerrarSesionTotal(); }
async function cerrarSesionTotal() {
  showLoading('Cerrando sesión…');
  try { if (LD.me) await api('actividad.registrar', { evento: 'sesion.cerrar' }).catch(() => {}); } catch (e) { /* sin importancia */ }
  LD.me = null;
  await supa.auth.signOut().catch(() => {});
  try { sessionStorage.removeItem('ld_clave_aviso'); } catch (e) { /* sin importancia */ }
  LD.cots = []; LD.ems = []; LD.users = [];
  hideLoading();
  $('loginEmail').value = '';
  mostrarLogin('');
}

/* ───────────── Aviso: la contraseña la asignó otra persona ───────────── */
// Se recomienda cambiarla (no es obligatorio). «×» lo oculta mientras dure esta sesión del navegador.
function avisoClaveCerrado() {
  try { return !!LD.me && sessionStorage.getItem('ld_clave_aviso') === LD.me.id; } catch (e) { return false; }
}
function actualizarBannerClave() {
  const b = $('claveBanner'); if (!b) return;
  b.classList.toggle('hidden', !(LD.me && LD.me.claveTemporal) || avisoClaveCerrado());
}
function cerrarBannerClave() {
  try { if (LD.me) sessionStorage.setItem('ld_clave_aviso', LD.me.id); } catch (e) { /* sin importancia */ }
  $('claveBanner').classList.add('hidden');
}

/* ───────────── Cambiar la contraseña propia ───────────── */
function openPwdModal() {
  ['pwdCurrent', 'pwdNew', 'pwdConfirm'].forEach((id) => { const e = $(id); if (e) { e.value = ''; e.type = 'password'; } });
  document.querySelectorAll('#pwdModal .modal-eye').forEach((b) => { b.textContent = '👁'; });
  $('pwdErr').style.display = 'none';
  $('pwdOk').style.display = 'none';
  const btn = $('pwdSubmitBtn'); btn.disabled = false; btn.textContent = 'Guardar';
  $('pwdModal').classList.remove('hidden');
  setTimeout(() => $('pwdCurrent').focus(), 50);
}
function closePwdModal() { $('pwdModal').classList.add('hidden'); }
function closePwdModalBg(e) { if (e.target === $('pwdModal')) closePwdModal(); }
function togglePwdVis(id, btn) {
  const inp = $(id); if (!inp) return;
  inp.type = inp.type === 'password' ? 'text' : 'password';
  if (btn) btn.textContent = inp.type === 'password' ? '👁' : '🙈';
}
function showPwdErr(msg) {
  $('pwdOk').style.display = 'none';
  const err = $('pwdErr'); err.textContent = msg; err.style.display = 'block';
}
async function submitPwdChange() {
  const cur = $('pwdCurrent').value, nw = $('pwdNew').value, conf = $('pwdConfirm').value;
  if (!cur) return showPwdErr('Ingrese su contraseña actual.');
  if (!nw) return showPwdErr('Ingrese la nueva contraseña.');
  if (nw.length < 8) return showPwdErr('La nueva contraseña debe tener al menos 8 caracteres.');
  if (nw !== conf) return showPwdErr('Las contraseñas no coinciden.');
  if (nw === cur) return showPwdErr('La nueva contraseña debe ser distinta de la actual.');
  const btn = $('pwdSubmitBtn');
  $('pwdErr').style.display = 'none';
  btn.disabled = true; btn.textContent = 'Guardando…';
  try {
    // La contraseña actual se verifica con un cliente auxiliar para no tocar la sesión vigente.
    const { error: vErr } = await supaAux().auth.signInWithPassword({ email: LD.me.email, password: cur });
    if (vErr) throw new Error('La contraseña actual es incorrecta.');
    // Solo se cierra la sesión auxiliar («local»). El valor por defecto de Supabase, «global», cerraría TODAS las
    // sesiones de la persona —también la actual— y el cambio de contraseña de abajo fallaría.
    try { await supaAux().auth.signOut({ scope: 'local' }); } catch (e) { /* sin importancia */ }
    const { error } = await supa.auth.updateUser({ password: nw });
    if (error) throw new Error(error.message);
    $('pwdOk').style.display = 'flex';
    ['pwdCurrent', 'pwdNew', 'pwdConfirm'].forEach((id) => { $(id).value = ''; });
    btn.textContent = 'Listo';
    registrarActividad('clave.cambiar');
    if (LD.me) LD.me.claveTemporal = false;
    actualizarBannerClave();
    setTimeout(closePwdModal, 1400);
  } catch (e) {
    showPwdErr(e.message || 'No se pudo cambiar la contraseña.');
    btn.disabled = false; btn.textContent = 'Guardar';
  }
}

/* ───────────── Navegación ───────────── */
const VIEWS = ['cotizar', 'emision', 'pipeline', 'poremitir', 'emisiones', 'config'];
let currentView = 'cotizar';

function navTo(view) {
  if (view === 'config' && !esElevado()) view = 'cotizar';
  currentView = view;
  VIEWS.forEach((v) => {
    const el = $('view-' + v);
    if (el) el.classList.toggle('hidden', v !== view);
    const nav = $('nav-' + v);
    if (nav) { nav.classList.toggle('active', v === view); if (v === view) nav.setAttribute('aria-current', 'page'); else nav.removeAttribute('aria-current'); }
  });
  closeSidebar();
  window.scrollTo({ top: 0 });
  // Los coordinadores ven el trabajo de todo el equipo: si los datos son viejos, se actualizan al abrir la lista.
  const lista = view === 'pipeline' || view === 'poremitir' || view === 'emisiones';
  if (lista && esElevado() && Date.now() - LD.cargadoEn > 30000) refrescarDatos(false);
  if (view === 'pipeline') renderPipeline();
  if (view === 'poremitir') renderPorEmitir();
  if (view === 'emisiones') renderEmisiones();
  if (view === 'emision') initPlanilla();
  if (view === 'config') renderUsuarios();
}
function toggleSidebar() {
  const sb = $('sidebar'), ov = $('sbOverlay');
  const abierto = sb.classList.contains('open');
  sb.classList.toggle('open', !abierto);
  ov.classList.toggle('hidden', abierto);
}
function closeSidebar() { $('sidebar').classList.remove('open'); $('sbOverlay').classList.add('hidden'); }

/* ───────────── Datos compartidos ───────────── */
let _refrescando = false;
async function refrescarDatos(avisar) {
  if (_refrescando || !LD.me) return;
  _refrescando = true;
  try {
    const d = await api('refrescar');
    LD.cots = d.cotizaciones || [];
    LD.ems = d.emisiones || [];
    LD.users = d.usuarios || [];
    LD.cargadoEn = Date.now();
    if (currentView === 'pipeline') renderPipeline();
    if (currentView === 'poremitir') renderPorEmitir();
    if (currentView === 'emisiones') renderEmisiones();
    if (currentView === 'config') renderUsuarios();
    updateSidebarBadges();
    if (avisar) toast('Lista actualizada', 'ok');
  } catch (e) {
    if (avisar) toast(e.message || 'No se pudo actualizar.', 'err');
  } finally { _refrescando = false; }
}

/** Filtro por agente (coordinador y superadmin). */
function visibles(lista) {
  if (!esElevado() || !LD.fAgente) return lista;
  return lista.filter((r) => r.ownerId === LD.fAgente);
}
function poblarFiltroAgente() {
  if (!esElevado()) return;
  const mapa = new Map();
  LD.cots.concat(LD.ems).forEach((r) => { if (r.ownerId && !mapa.has(r.ownerId)) mapa.set(r.ownerId, r.ownerNombre || '—'); });
  const opts = '<option value="">Todos los agentes</option>' +
    [...mapa.entries()].sort((a, b) => a[1].localeCompare(b[1], 'es')).map(([id, n]) => '<option value="' + esc(id) + '"' + (id === LD.fAgente ? ' selected' : '') + '>' + esc(n) + '</option>').join('');
  document.querySelectorAll('[data-filtro-agente] select').forEach((s) => { s.innerHTML = opts; s.value = LD.fAgente; });
}
function cambiarAgente(v) {
  LD.fAgente = v || '';
  if (currentView === 'pipeline') renderPipeline();
  if (currentView === 'poremitir') renderPorEmitir();
  if (currentView === 'emisiones') renderEmisiones();
  updateSidebarBadges();
}

function updateSidebarBadges() {
  const cots = visibles(LD.cots);
  $('sb-badge-pipeline').textContent = cots.filter((r) => r.etapa !== 'descartado' && r.etapa !== 'alcanzado').length;
  $('sb-badge-poremitir').textContent = cots.filter((r) => r.paraEmitir).length;
  $('sb-badge-emisiones').textContent = visibles(LD.ems).length;
}

/* Reemplazo local de un registro devuelto por el servidor */
function guardarLocal(lista, fila) {
  const i = lista.findIndex((r) => r.id === fila.id);
  if (i >= 0) lista[i] = fila; else lista.unshift(fila);
}
