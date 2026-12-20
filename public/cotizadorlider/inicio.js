/* Cotizador Líder — arranque: si ya hay una sesión (por ejemplo, un Superadmin que entró al cotizador principal), se abre directo. */
'use strict';

(async function iniciarApp() {
  showLoading('Conectando…');
  try {
    const { data } = await supa.auth.getSession();
    if (!data || !data.session) { hideLoading(); mostrarLogin(''); return; }
    await entrar(false);
  } catch (e) {
    hideLoading();
    mostrarLogin('No se pudo conectar. Revise su conexión a internet e intente de nuevo.');
  }
})();
