/* Utilidades de seguridad para mostrar texto escrito por personas.
   Se carga antes que el resto de los scripts del cotizador. */
(function (w) {
  'use strict';

  var MAPA = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;', '`': '&#96;' };

  /** Convierte texto en HTML inofensivo: sirve dentro de etiquetas y de atributos entre comillas.
   *  Nunca debe usarse dentro de un atributo de evento (onclick="…"): ahí hay que usar listeners. */
  w.pfEsc = function (s) {
    return String(s == null ? '' : s).replace(/[&<>"'`]/g, function (c) { return MAPA[c]; });
  };

  /** Celda de CSV entre comillas. Neutraliza las fórmulas de Excel (=, @, o + y - que no sean un número). */
  w.pfCsvCell = function (v) {
    var s = String(v == null ? '' : v);
    if (/^[=@\t\r]/.test(s) || (/^[+-]/.test(s) && !/^[+-]?[\d\s().,-]+$/.test(s))) s = "'" + s;
    return '"' + s.replace(/"/g, '""') + '"';
  };
})(window);
