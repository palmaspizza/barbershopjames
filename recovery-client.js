(() => {
  'use strict';

  if (window.JB_TV === true) return;
  let loading = false;

  // Mismo criterio que agendar.html: 9..., 09..., 569..., +569..., 0056 9...
  function normalizarTelefono(valor) {
    let d = String(valor == null ? '' : valor).replace(/\D/g, '');
    if (d.startsWith('00')) d = d.slice(2);
    if (d.startsWith('56')) d = d.slice(2);
    d = d.replace(/^0+/, '');
    return /^9\d{8}$/.test(d) ? '56' + d : '';
  }

  // Citas halladas por WhatsApp: se recuerdan en este dispositivo para no tener que buscarlas de nuevo.
  const CLAVE_GUARDADAS = 'jb_reserva_keys';
  const leerGuardadas = () => {
    try { const v = JSON.parse(localStorage.getItem(CLAVE_GUARDADAS) || '[]'); return Array.isArray(v) ? v : []; }
    catch (error) { return []; }
  };
  const escribirGuardadas = lista => {
    try { localStorage.setItem(CLAVE_GUARDADAS, JSON.stringify(lista.slice(-20))); } catch (error) { /* sin espacio */ }
  };
  const idDeKey = key => String(key || '').split('.')[1] || '';
  const guardar = item => {
    const lista = leerGuardadas().filter(x => idDeKey(x.key) !== idDeKey(item.key));
    lista.push({ key: item.key, label: item.label });
    escribirGuardadas(lista);
  };
  const olvidar = key => escribirGuardadas(leerGuardadas().filter(x => idDeKey(x.key) !== idDeKey(key)));

  // Busca por WhatsApp + día de la cita, desde cualquier dispositivo.
  function mostrarBuscadorPorNumero(status) {
    if (!status || !status.parentNode || document.getElementById('jbPhoneRecoveryForm')) return;
    const box = document.createElement('details');
    box.id = 'jbPhoneRecoveryForm';
    box.style.cssText = 'margin-top:12px;text-align:center;';
    box.innerHTML = '<summary style="cursor:pointer;color:#c9a45e;font-weight:700">¿No ves tu reserva? Búscala aquí</summary>' +
      '<input type="tel" inputmode="tel" autocomplete="tel" maxlength="20" class="jbNombreInput" placeholder="Tu WhatsApp: 9 1234 5678" style="margin-top:10px;width:100%;box-sizing:border-box">' +
      '<select class="jbNombreInput" style="margin-top:8px;width:100%;box-sizing:border-box;background:#1b1c20;color:#fff"><option value="">¿Qué día es tu hora?</option>' +
      ['Lunes','Martes','Miércoles','Jueves','Viernes','Sábado','Domingo'].map((d, i) => `<option value="${(i + 1) % 7}">${d}</option>`).join('') +
      '</select><button type="button" class="btn-buscar-reservas" style="margin-top:8px">Buscar mi reserva</button><div role="status"></div>';
    status.parentNode.insertBefore(box, status.nextSibling);
    const [input, day, button, list] = ['input', 'select', 'button', 'div'].map(q => box.querySelector(q));
    const api = body => fetch('/api/mi-reserva', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const boton = (texto, accion) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'btn-buscar-reservas';
      b.style.marginTop = '6px';
      b.textContent = texto;
      b.onclick = () => accion(b);
      return b;
    };
    const tarjeta = item => {
      const card = document.createElement('div');
      card.style.cssText = 'margin-top:10px;padding:12px;border:1px solid #c9a45e;border-radius:10px;';
      const texto = document.createElement('p');
      texto.textContent = item.label;
      let confirmado = false;
      const cambiarYCancelar = [
        boton('Cambiar mi hora', () => {
          sessionStorage.setItem('jb_reagendar', item.key);
          texto.textContent = 'Elige tu nueva hora en el chat. La actual (' + item.label + ') se mantiene hasta que confirmes.';
          if (typeof window.jbAbrirChatDesdeBanner === 'function') window.jbAbrirChatDesdeBanner();
          else location.href = '/agendar#cambiar-hora';
        }),
        boton('Cancelar', async b => {
          if (!confirmado) { confirmado = true; b.textContent = 'Toca otra vez para cancelar'; return; }
          b.disabled = true;
          try {
            if (!(await api({ action: 'cancel', key: item.key })).ok) throw new Error('cancel');
            olvidar(item.key);
            card.textContent = 'Tu hora quedó cancelada.';
          } catch (error) { b.disabled = false; b.textContent = 'No se pudo. Reintentar'; }
        })];
      cambiarYCancelar[1].style.cssText += ';margin-left:8px;background:transparent;color:#ff8a8a;border:1px solid #ff8a8a;text-shadow:none';
      card.append(texto, ...cambiarYCancelar);
      return card;
    };
    // Reservas que este dispositivo ya encontró antes por WhatsApp: se verifican en el servidor y se muestran solas.
    (async () => {
      const guardadas = leerGuardadas();
      if (!guardadas.length) return;
      const vivas = [];
      for (const saved of guardadas) {
        try {
          const response = await api({ action: 'view', key: saved.key });
          if (response.status === 404) { olvidar(saved.key); continue; }
          if (!response.ok) { vivas.push(tarjeta(saved)); continue; }
          const view = await response.json();
          vivas.push(tarjeta({ key: saved.key, label: `${view.fecha} ${view.hora} con ${view.barbero}` }));
        } catch (error) { vivas.push(tarjeta(saved)); }
      }
      if (vivas.length && !list.children.length) { list.replaceChildren(...vivas); box.open = true; }
    })();
    button.onclick = async () => {
      const phone = normalizarTelefono(input.value);
      if (!phone || day.value === '') {
        list.textContent = phone || !input.value.trim() ? 'Escribe tu WhatsApp y elige el día.' : 'Revisa tu número. Ejemplo: 9 1234 5678';
        return;
      }
      button.disabled = true;
      list.textContent = 'Buscando…';
      try {
        const response = await api({ action: 'find', phone, day: day.value });
        if (response.status === 429) { list.textContent = 'Demasiados intentos. Prueba más tarde o escríbenos.'; return; }
        if (!response.ok) throw new Error(response.status);
        const { results } = await response.json();
        if (results.length) { results.forEach(guardar); list.replaceChildren(...results.map(tarjeta)); }
        else list.textContent = 'No encontramos una hora con esos datos. Revisa el día o escríbenos por WhatsApp.';
      } catch (error) {
        list.textContent = 'No se pudo buscar ahora. Inténtalo de nuevo.';
      } finally { button.disabled = false; }
    };
  }

  async function refresh(button, status) {
    if (loading || !status) return;
    loading = true;
    if (button) button.disabled = true;
    status.textContent = 'Buscando las reservas guardadas en este dispositivo…';

    try {
      if (typeof window.jbCargarMisReservasSeguras !== 'function') {
        throw new Error('No se pudo iniciar la consulta de reservas de este dispositivo.');
      }

      await window.jbCargarMisReservasSeguras();
      const loadStatus = document.getElementById('sinReservas');
      const loadMessage = String(loadStatus && loadStatus.textContent || '').trim();
      const loadStatusVisible = loadStatus
        && !loadStatus.classList.contains('hidden');
      if (loadStatusVisible && /^(No se pudieron consultar tus reservas:|No pudimos verificar \d+)/i.test(loadMessage)) {
        status.textContent = loadMessage;
        return;
      }

      const reservationCount = document.querySelectorAll(
        '#listaReservasCliente .reserva-card-cliente'
      ).length;
      status.textContent = reservationCount
        ? 'Listo. Mostramos las reservas vinculadas a la sesión segura de este dispositivo.'
        : 'No encontramos reservas vinculadas a este dispositivo. Esto no confirma que la cita esté cancelada; no crees otra reserva hasta verificarla. Si reservaste desde otro teléfono, búscalas con tu WhatsApp aquí abajo.';
      if (!reservationCount) mostrarBuscadorPorNumero(status);
    } catch (error) {
      console.error('No se pudieron actualizar las reservas de este dispositivo:', error);
      status.textContent = 'No se pudieron consultar tus reservas ahora. No se modificó ningún dato; inténtalo más tarde.';
    } finally {
      loading = false;
      if (button) button.disabled = false;
    }
  }

  function start() {
    const button = document.getElementById('jbPhoneRecoveryOpen');
    const status = document.getElementById('jbPhoneRecoveryResults');
    if (!button || !status) return;

    window.JBDeviceReservationRecovery = Object.freeze({
      refresh: () => refresh(null, status)
    });
    button.addEventListener('click', () => void refresh(button, status));
    mostrarBuscadorPorNumero(status);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', start, { once: true });
  } else {
    start();
  }
})();
