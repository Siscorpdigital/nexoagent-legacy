/* ═══════════════════════════════════════════════════════════════════
   Cotizador Líder — Configuración: usuarios del cotizador.
   Solo Coordinador y Superadmin. Desde aquí NO se pueden crear Admin ni Superadmin
   (el servidor también lo impide aunque se manipule esta pantalla).
   ═══════════════════════════════════════════════════════════════════ */
'use strict';

function renderUsuarios() {
  if (!esElevado()) return;
  const q = ($('cfgSearch').value || '').trim().toLowerCase();
  const lista = LD.users.filter((u) => !q || (u.nombre || '').toLowerCase().includes(q) || (u.email || '').toLowerCase().includes(q));
  $('cfg-count').textContent = LD.users.length;
  const tbody = $('cfgTbody'); tbody.innerHTML = '';
  $('cfgEmpty').classList.toggle('hidden', lista.length > 0);
  lista.forEach((u) => {
    const soyYo = LD.me && u.id === LD.me.id;
    const estado = u.activo ? '<span class="estado-pill ok">Activo</span>' : '<span class="estado-pill err">Inactivo</span>';
    const tr = document.createElement('tr');
    tr.innerHTML =
      '<td data-label="Nombre" style="font-size:13px"><strong>' + esc(u.nombre || '—') + '</strong>' + (soyYo ? ' <span class="rol-chip">usted</span>' : '') + '</td>' +
      '<td data-label="Correo" style="font-size:13px">' + esc(u.email) + '</td>' +
      '<td data-label="Rol"><span class="rol-badge ' + esc(u.rol) + '">' + esc(nombreRol(u.rol)) + '</span></td>' +
      '<td data-label="Estado">' + estado + '</td>' +
      '<td data-label="Último acceso" style="font-size:12px;color:var(--muted)">' + esc(fmtFechaHora(u.ultimoAcceso)) + '</td>' +
      '<td class="actions"><div class="tabla-acc">' +
        '<button class="bdel" style="width:28px;height:28px;font-size:13px;border-radius:5px" title="Editar" aria-label="Editar a ' + esc(u.nombre || u.email) + '" onclick="openUserModal(\'' + esc(u.id) + '\')">✏️</button>' +
        (soyYo ? '' : '<button class="bdel" style="width:28px;height:28px;font-size:13px;border-radius:5px" title="' + (u.activo ? 'Desactivar' : 'Activar') + '" aria-label="' + (u.activo ? 'Desactivar' : 'Activar') + ' a ' + esc(u.nombre || u.email) + '" onclick="toggleUserActive(\'' + esc(u.id) + '\')">' + (u.activo ? '🔒' : '🔓') + '</button>') +
      '</div></td>';
    tbody.appendChild(tr);
  });
}

function showUsrErr(msg) { $('usrErrMsg').textContent = msg; $('usrErr').classList.remove('hidden'); }

function openUserModal(id) {
  const u = id ? LD.users.find((x) => x.id === id) : null;
  const soyYo = !!u && LD.me && u.id === LD.me.id;
  $('usrId').value = u ? u.id : '';
  $('userModalTitulo').textContent = u ? 'Editar usuario' : 'Nuevo usuario';
  $('userModalSub').textContent = u ? 'Cambie el nombre, el rol o el estado de la cuenta.' : 'La persona entrará con su correo y la contraseña que usted le asigne.';
  $('usrNombre').value = u ? u.nombre : '';
  $('usrEmail').value = u ? u.email : '';
  $('usrEmail').readOnly = !!u;
  $('usrPass').value = '';
  $('usrPassWrap').style.display = u ? 'none' : '';
  $('usrRol').value = u ? u.rol : 'agente';
  $('usrRol').disabled = soyYo;
  $('usrEstadoWrap').style.display = u ? '' : 'none';
  $('usrActivo').checked = u ? !!u.activo : true;
  $('usrActivo').disabled = soyYo;
  $('usrErr').classList.add('hidden');
  $('usrGuardar').disabled = false;
  $('usrGuardar').textContent = 'Guardar usuario';
  $('userModal').classList.remove('hidden');
  setTimeout(() => $('usrNombre').focus(), 60);
}
function closeUserModal() { $('userModal').classList.add('hidden'); }
function closeUserModalBg(e) { if (e.target === $('userModal')) closeUserModal(); }

async function saveUser() {
  const id = $('usrId').value;
  const nombre = $('usrNombre').value.trim();
  const email = $('usrEmail').value.trim().toLowerCase();
  const pass = $('usrPass').value;
  const rol = $('usrRol').value;
  if (!nombre) return showUsrErr('El nombre es obligatorio.');
  if (!id) {
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return showUsrErr('Ingrese un correo electrónico válido.');
    if (pass.length < 8) return showUsrErr('La contraseña debe tener al menos 8 caracteres.');
    if (rol !== 'agente' && rol !== 'coordinador') return showUsrErr('Elija el rol Agente o Coordinador.');
  }
  $('usrErr').classList.add('hidden');
  const btn = $('usrGuardar'); btn.disabled = true; btn.textContent = 'Guardando…';
  try {
    if (!id) {
      const r = await api('users.create', { nombre, email, password: pass, rol });
      LD.users.unshift(r.usuario);
      toast(r.aviso ? 'Usuario creado. ' + r.aviso : 'Usuario creado', 'ok');
    } else {
      const antes = LD.users.find((x) => x.id === id) || {};
      const cambios = { id, nombre };
      if (rol !== antes.rol && !$('usrRol').disabled) cambios.rol = rol;
      if ($('usrActivo').checked !== !!antes.activo && !$('usrActivo').disabled) cambios.activo = $('usrActivo').checked;
      const r = await api('users.update', cambios);
      guardarLocal(LD.users, r.usuario);
      if (LD.me && r.usuario.id === LD.me.id) { LD.me.nombre = r.usuario.nombre; $('hdrUser').textContent = LD.me.nombre; }
      toast('Usuario actualizado', 'ok');
    }
    closeUserModal();
    renderUsuarios();
  } catch (e) {
    showUsrErr(e.message || 'No se pudo guardar el usuario.');
    btn.disabled = false; btn.textContent = 'Guardar usuario';
  }
}

async function toggleUserActive(id) {
  const u = LD.users.find((x) => x.id === id);
  if (!u) return;
  const accion = u.activo ? 'desactivar' : 'activar';
  if (u.activo && !confirm('¿Desactivar a ' + (u.nombre || u.email) + '? No podrá entrar al cotizador hasta que la active de nuevo.')) return;
  showLoading('Actualizando…');
  try {
    const r = await api('users.update', { id, activo: !u.activo });
    guardarLocal(LD.users, r.usuario);
    hideLoading();
    renderUsuarios();
    toast('Usuario ' + (r.usuario.activo ? 'activado' : 'desactivado'), 'ok');
  } catch (e) { hideLoading(); toast(e.message || 'No se pudo ' + accion + ' al usuario.', 'err'); }
}
