# Texto de personas en las pantallas (cotizador, Tarjetas, Base de datos)

Los nombres, cédulas, planes, notas y N° que escriben los asesores se guardan en la base de datos y los ven después otras
personas (administradores, Superadmin). Si ese texto se inserta como HTML sin protección, un asesor podría escribir código en el
nombre de un cliente y ejecutarlo en la sesión de quien abra la lista. Estas son las reglas para que no ocurra.

## Reglas

1. **Todo dato que no sea una constante del programa** (nombre, cédula, teléfono, correo, plan, N°, agente, notas, edades que
   vienen de la base…) pasa por `pfEsc()` antes de ir a `innerHTML`, a una plantilla de PDF/correo o a `document.write`.
   `pfEsc` está en `public/cotizador/esc.js`, que se carga **antes** que `db.js` y `app-patches.js`.
2. **Nunca poner datos dentro de un atributo de evento** (`onclick="fn('${id}')"`). Escapar con HTML no lo protege, porque el
   navegador decodifica el atributo antes de ejecutarlo. Se crea el botón y se le asigna `boton.onclick = () => fn(id)`
   (ver «Por emitir» y la lista de Emisiones). La excepción son los ids que valida el servidor y no admiten comillas
   (cotizaciones y emisiones del Cotizador Líder, ids de usuario `uuid`).
3. **Los archivos CSV** usan `pfCsvCell()`: antepone una comilla simple a lo que empiece por `=`, `@`, `+` o `-` (salvo
   números y teléfonos) para que Excel no lo trate como fórmula.
4. Las pantallas que solo usan `textContent` o `.value` no necesitan escape.

Tarjetas, Base de datos (CRM), Actividad Líder y el Cotizador Líder tienen su propio `esc()` local, con el mismo criterio.

## Cómo comprobarlo

Guardar en un cliente un nombre como `"><img src=x onerror="alert(1)">` y abrir, como administrador, el Historial, el Pipeline,
«Por emitir», Emisiones, Métricas, el panel de usuarios y los PDF/correos. Debe verse como texto, sin ejecutarse ni crear
elementos.
