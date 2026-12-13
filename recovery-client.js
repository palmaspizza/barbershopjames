(() => {
  'use strict';

  if (window.JB_TV === true) return;
  let loading = false;

  function normalizarTelefono(valor) {
    let limpio = String(valor || '').trim().replace(/[^\d]/g, '');
    if (limpio.startsWith('00')) limpio = limpio.slice(2);
    if (/^9\d{8}$/.test(limpio)) return `56${limpio}`;
    if (limpio.startsWith('56') && limpio.length === 11) return limpio;
    return '';
  }

  // Busca reservas por el WhatsApp escrito y las agrega a "Mis reservas"
  // (útil cuando entras como invitado desde otro celular).
  async function buscarPorTelefono(telefono, status) {
    const phone = normalizarTelefono(telefono);
    if (!phone) {
      if (status) status.textContent = 'Escribe un WhatsApp chileno válido (ej: 9 1234 5678).';
      return;
    }
    if (status) status.textContent = 'Buscando tus reservas con ese número…';
    try {
      const auth = window.JB_BOOKING_AUTH;
      const db = window.JB_BOOKING_DB;
      if (!window.JBBookingClient || !window.JBBookingClient.listMineByContact || !db || !auth) {
        throw new Error('La búsqueda por número no está disponible ahora.');
      }
      const perfil = (() => {
        try { return JSON.parse(localStorage.getItem('jb_perfil') || 'null') || {}; }
        catch (error) { return {}; }
      })();
      const result = await window.JBBookingClient.listMineByContact(db, auth, {
        phone,
        name: String(perfil.nombreDisplay || ''),
        clienteIds: perfil.clienteId ? [String(perfil.clienteId)] : [],
        localEntries: (() => {
          try {
            return (JSON.parse(localStorage.getItem('mis_reservas_jamesbarber') || '[]') || [])
              .filter(item => item && item.reservaId && item.barbero)
              .map(item => ({ reservationId: String(item.reservaId), barber: String(item.barbero) }));
          } catch (error) { return []; }
        })()
      });
      const encontradas = (result && result.reservations) || [];
      // Se guardan como referencias locales para que "Mis reservas" las muestre siempre.
      if (encontradas.length) {
        let locales = [];
        try { locales = JSON.parse(localStorage.getItem('mis_reservas_jamesbarber') || '[]') || []; }
        catch (error) { locales = []; }
        const ids = new Set(locales.map(item => item && item.reservaId));
        encontradas.forEach(reservation => {
          const id = reservation.reservationId;
          if (!id || ids.has(id)) return;
          ids.add(id);
          locales.push({
            reservaId: id,
            nombre: reservation.nombre || '',
            barbero: reservation.barber || reservation.barbero || '',
            fecha: reservation.fecha,
            hora: reservation.hora,
            servicios: reservation.servicios,
            total: reservation.total,
            timestamp: Date.now()
          });
        });
        try { localStorage.setItem('mis_reservas_jamesbarber', JSON.stringify(locales)); } catch (error) { }
      }
      if (typeof window.jbCargarMisReservasSeguras === 'function') {
        await window.jbCargarMisReservasSeguras();
      }
      if (status) {
        status.textContent = encontradas.length
          ? `Encontramos ${encontradas.length} reserva${encontradas.length === 1 ? '' : 's'} con ese número. Ya aparecen en «Mis reservas».`
          : 'No encontramos reservas activas con ese número. Esto no confirma que tu cita esté cancelada; escríbenos por WhatsApp para verificarla.';
      }
    } catch (error) {
      console.error('No se pudo buscar por número:', error);
      if (status) status.textContent = 'No se pudo buscar con ese número ahora. No se modificó ningún dato; inténtalo más tarde.';
    }
  }

  function mostrarBuscadorPorNumero(status) {
    if (!status) return;
    try {
    if (document.getElementById('jbPhoneRecoveryForm')) return;
    if (typeof document.createElement !== 'function') return;
    const form = document.createElement('div');
    form.id = 'jbPhoneRecoveryForm';
    form.style.cssText = 'display:flex;flex-direction:column;gap:8px;margin-top:6px;';
    const ayuda = document.createElement('p');
    ayuda.style.cssText = 'margin:0;font-size:.82rem;color:#c5c2bb;line-height:1.4;';
    ayuda.textContent = '¿Entraste desde otro teléfono? Escribe tu WhatsApp para recuperar tus reservas.';
    const input = document.createElement('input');
    input.type = 'tel';
    input.inputMode = 'tel';
    input.placeholder = '+56 9 1234 5678';
    input.autocomplete = 'tel';
    input.maxLength = 20;
    input.className = 'jbNombreInput';
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'btn-buscar-reservas';
    btn.textContent = 'Buscar mis reservas con este número';
    let ocupado = false;
    const ejecutar = async () => {
      if (ocupado) return;
      ocupado = true;
      btn.disabled = true;
      try { await buscarPorTelefono(input.value, status); }
      finally { ocupado = false; btn.disabled = false; }
    };
    btn.addEventListener('click', ejecutar);
    input.addEventListener('keydown', event => { if (event.key === 'Enter') { event.preventDefault(); ejecutar(); } });
    form.append(ayuda, input, btn);
    if (status.parentNode) status.parentNode.insertBefore(form, status.nextSibling);
    setTimeout(() => { try { input.focus(); } catch (error) { } }, 80);
    } catch (error) {
      console.warn('No se pudo mostrar la búsqueda por número:', error);
    }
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
      refresh: () => refresh(null, status),
      buscarPorTelefono: telefono => buscarPorTelefono(telefono, status)
    });
    button.addEventListener('click', () => void refresh(button, status));
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', start, { once: true });
  } else {
    start();
  }
})();
