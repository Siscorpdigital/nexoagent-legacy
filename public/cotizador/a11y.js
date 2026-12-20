/* ═══════════════════════════════════════════════════════════════════
   Accesibilidad y comodidad de uso — se aplica sola, también al
   contenido que el cotizador dibuja después (tablas, modales, etc.).

   1. Cada campo queda enlazado a su etiqueta (clic en el texto = foco en
      el campo; los lectores de pantalla lo anuncian bien).
   2. Los campos que no tienen etiqueta visible (tabla del grupo familiar)
      reciben un nombre a partir de su columna y número de fila.
   3. Teléfonos y correos abren el teclado adecuado en el celular.
   4. Los diálogos se anuncian como tales y se cierran con Escape.
   5. Botones solo-ícono (×, 👁) tienen nombre; cabeceras de tabla vacías
      se anuncian como «Acciones».
   Todo es aditivo: no cambia el aspecto ni el comportamiento existente.
   ═══════════════════════════════════════════════════════════════════ */
(function () {
  'use strict';

  var seq = 0;
  var CAMPOS = 'input:not([type=hidden]):not([type=submit]):not([type=button]):not([type=image]):not([type=reset]),select,textarea';

  function texto(el) { return (el && el.textContent || '').replace(/\s+/g, ' ').replace(/\*/g, '').trim(); }

  function tieneNombre(c) {
    if (c.getAttribute('aria-label') || c.getAttribute('aria-labelledby') || c.getAttribute('title')) return true;
    return !!(c.labels && c.labels.length);
  }

  // Etiqueta "huérfana" (sin for) que corresponde a este campo, si es inequívoca.
  function etiquetaVecina(c) {
    var anc = c;
    var pa = c.parentElement;
    if (pa && /wrap|(^|\s)sw(\s|$)/i.test(pa.className) && pa.querySelectorAll(CAMPOS).length === 1) anc = pa;
    var prev = anc.previousElementSibling;
    if (prev && prev.tagName === 'LABEL' && !prev.htmlFor && !prev.querySelector(CAMPOS)) return prev;
    var cont = anc.parentElement;
    if (cont) {
      var ls = cont.querySelectorAll(':scope > label');
      var cs = cont.querySelectorAll(CAMPOS);
      if (ls.length === 1 && cs.length === 1 && !ls[0].htmlFor && !ls[0].querySelector(CAMPOS)) return ls[0];
    }
    return null;
  }

  // Campo dentro de una tabla: «Apellidos y Nombres (fila 2)».
  function nombreDeTabla(c) {
    var td = c.closest('td');
    if (!td) return '';
    var tabla = td.closest('table');
    if (!tabla) return '';
    var ths = tabla.querySelectorAll('thead th');
    var th = ths[td.cellIndex];
    var col = texto(th);
    var num = texto(td.parentElement.querySelector('.pl-td-num'));
    if (!col) return '';
    return num ? col + ' (fila ' + num + ')' : col;
  }

  // Fila de beneficios de la planilla: casilla «incluir» y monto en USD.
  function nombreDeBeneficio(c) {
    var fila = c.closest('.pl-ben-row');
    var desc = fila && fila.querySelector('.pl-ben-desc');
    var t = desc && desc.firstChild ? texto(desc.firstChild) : '';
    if (!t) return '';
    return t + (c.type === 'checkbox' ? ' (incluir)' : ' (monto en USD)');
  }

  function etiquetar(raiz) {
    var lista = raiz.querySelectorAll(CAMPOS);
    for (var i = 0; i < lista.length; i++) {
      var c = lista[i];
      if (c.getAttribute('data-pfa')) continue;
      c.setAttribute('data-pfa', '1');

      if (!tieneNombre(c)) {
        var et = etiquetaVecina(c);
        if (et) {
          if (!c.id) c.id = 'pf-c-' + (++seq);
          et.htmlFor = c.id;
        } else {
          var nombre = nombreDeTabla(c) || nombreDeBeneficio(c) || c.getAttribute('placeholder') || '';
          if (nombre) c.setAttribute('aria-label', nombre);
        }
      }

      // Teclado adecuado en el celular
      if (c.tagName === 'INPUT' && (c.type === 'text' || c.type === 'search') && !c.getAttribute('inputmode')) {
        var pista = (c.id + ' ' + c.className + ' ' + (c.getAttribute('placeholder') || '')).toLowerCase();
        if (/(^|[^a-z])(tel|telf|telefono|teléfono|celular|cel|phone|whats)/.test(pista)) {
          c.setAttribute('inputmode', 'tel');
          if (!c.getAttribute('autocomplete')) c.setAttribute('autocomplete', 'off');
        } else if (/(correo|mail)/.test(pista)) {
          c.setAttribute('inputmode', 'email');
        }
      }
    }
  }

  function otros(raiz) {
    var x, i;
    x = raiz.querySelectorAll('.modal-close:not([aria-label])');
    for (i = 0; i < x.length; i++) x[i].setAttribute('aria-label', 'Cerrar');
    x = raiz.querySelectorAll('.modal-eye:not([aria-label])');
    for (i = 0; i < x.length; i++) x[i].setAttribute('aria-label', 'Mostrar u ocultar la contraseña');
    // Ventanas emergentes: se anuncian como diálogo
    x = raiz.querySelectorAll('.modal-bg > .modal:not([role])');
    for (i = 0; i < x.length; i++) {
      var m = x[i];
      m.setAttribute('role', 'dialog');
      m.setAttribute('aria-modal', 'true');
      var t = m.querySelector('.modal-title');
      if (t) {
        if (!t.id) t.id = 'pf-t-' + (++seq);
        m.setAttribute('aria-labelledby', t.id);
      }
    }
    // Cabeceras de tabla sin texto (columna de botones)
    x = raiz.querySelectorAll('th');
    for (i = 0; i < x.length; i++) {
      if (!x[i].textContent.trim() && !x[i].getAttribute('aria-label') && !x[i].querySelector('input,button,select')) {
        var s = document.createElement('span');
        s.className = 'sr-only';
        s.textContent = 'Acciones';
        x[i].appendChild(s);
      }
    }
    // Avisos que aparecen y desaparecen: los lectores de pantalla deben leerlos
    var tt = raiz.querySelector('#pfToast:not([role])');
    if (tt) { tt.setAttribute('role', 'status'); tt.setAttribute('aria-live', 'polite'); }
  }

  function mejorar(raiz) { try { etiquetar(raiz); otros(raiz); } catch (e) { /* nunca debe romper la página */ } }

  var temporizador = null;
  function programar() {
    if (temporizador) return;
    temporizador = setTimeout(function () { temporizador = null; mejorar(document); }, 200);
  }

  // Escape cierra la ventana emergente que esté arriba del todo
  document.addEventListener('keydown', function (e) {
    if (e.key !== 'Escape' || e.defaultPrevented) return;
    var abiertos = document.querySelectorAll('.modal-bg:not(.hidden)');
    var m = abiertos[abiertos.length - 1];
    if (!m) return;
    var cerrar = m.querySelector('.modal-close');
    if (cerrar) { e.preventDefault(); cerrar.click(); }
  });

  function iniciar() {
    mejorar(document);
    if (window.MutationObserver) {
      new MutationObserver(programar).observe(document.body, { childList: true, subtree: true });
    }
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', iniciar);
  else iniciar();
})();
