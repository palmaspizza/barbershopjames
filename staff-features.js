(() => {
  'use strict';

  const EMAILS = {
    james: 'james@palmacodes.cl',
    alberto: 'alberto@barberiajames.cl',
    owner: 'palmacodes@palmacodes.cl'
  };
  const ALBERTO_UID = 'F73qJEUW4iOdpld7FsG1tfYYO4i1';
  const CLOUD_NAME = 'dkszomv2f';
  const UPLOAD_PRESET = 'brbshopjames';
  const SERVICES = [
    'Barba Express', 'Barba Premium', 'Corte Clásico', 'Corte Degradado',
    'Corte Degradado + Lavado', 'Color Global', 'Visos', 'Rizos/Ondulaciones'
  ];
  const CHAT_USERS = {
    james: { email: EMAILS.james, name: 'James' },
    alberto: { email: EMAILS.alberto, name: 'Alberto' },
    palma: { email: EMAILS.owner, name: 'Palma Codes' }
  };
  const CHAT_PRIORITIES = {
    normal: { label: 'Normal', color: '#8a8f9c' },
    pendiente: { label: 'Pendiente', color: '#e4c14f' },
    importante: { label: 'Importante', color: '#f08a24' },
    urgente: { label: 'Urgente', color: '#ff4d4d' }
  };
  const URGENT_CHAT_MUTE_MS = 5 * 60 * 1000;
  const db = window.firebase && firebase.apps.length ? firebase.database() : null;
  const auth = window.firebase && firebase.apps.length ? firebase.auth() : null;
  let user = null;
  let role = '';
  let schedule = null;
  let paymentRequest = null;
  let paymentRequestLoaded = false;
  let selectedChat = '';
  let chatRef = null;
  let chatHandler = null;
  let chatChangedHandler = null;
  let currentMessages = new Set();
  let chatMessagesElement = null;
  let chatScrollHandler = null;
  let chatEscapeHandler = null;
  let bodyOverflowBeforeChat = null;
  let chatOldestKey = '';
  let chatHasMore = false;
  let chatLoadingOlder = false;
  let stopIdleDisconnect = null;
  let databaseOffline = false;
  let galleryState = { services: {}, extras: {} };
  let notificationSettings = {
    bookingAlerts: true,
    reminder4h: true,
    reminder1h: true,
    chatAlerts: true,
    quietEnabled: true,
    quietStart: '22:00',
    quietEnd: '08:00'
  };
  const reservationListeners = [];
  const featureListeners = [];
  const rescueListeners = [];
  const reminderTimers = new Map();
  const knownReservations = new Map();
  const notifiedChatMessageIds = new Set();
  const notifiedUrgentCustomerChats = new Set();
  let androidSyncTimer = null;
  let urgencyAudioContext = null;
  let urgencyAlarmInterval = null;
  let urgencyAlarmTimeout = null;
  let urgencyVibrationActive = false;
  let staffServiceWorkerPromise = null;
  let rescueCases = {};
  let rescueTickets = {};
  let rescueSelectedCaseId = '';
  let rescueMessagesRef = null;
  let rescueMessagesHandler = null;
  let rescueTimeoutTimer = null;

  function stopRescueListeners() {
    rescueListeners.forEach(({ reference, event, handler }) => reference.off(event, handler));
    rescueListeners.length = 0;
    if (rescueMessagesRef && rescueMessagesHandler) {
      rescueMessagesRef.off('child_added', rescueMessagesHandler);
    }
    rescueMessagesRef = null;
    rescueMessagesHandler = null;
    if (rescueTimeoutTimer !== null) window.clearTimeout(rescueTimeoutTimer);
    rescueTimeoutTimer = null;
    rescueCases = {};
    rescueTickets = {};
    rescueSelectedCaseId = '';
  }

  function stopFeatureListeners() {
    stopRescueListeners();
    featureListeners.forEach(({ reference, event, handler }) => reference.off(event, handler));
    featureListeners.length = 0;
    reservationListeners.forEach(({ reference, added, changed, removed }) => {
      reference.off('child_added', added);
      reference.off('child_changed', changed);
      reference.off('child_removed', removed);
    });
    reservationListeners.length = 0;
    if (chatRef && chatHandler) chatRef.off('child_added', chatHandler);
    if (chatRef && chatChangedHandler) chatRef.off('child_changed', chatChangedHandler);
    chatRef = null;
    chatHandler = null;
    chatChangedHandler = null;
    if (chatMessagesElement && chatScrollHandler) {
      chatMessagesElement.removeEventListener('scroll', chatScrollHandler);
    }
    chatMessagesElement = null;
    chatScrollHandler = null;
    chatOldestKey = '';
    chatHasMore = false;
    chatLoadingOlder = false;
    selectedChat = '';
    currentMessages.clear();
    if (stopIdleDisconnect) {
      stopIdleDisconnect();
      stopIdleDisconnect = null;
    }
    if (!databaseOffline) {
      try {
        db.goOffline();
        databaseOffline = true;
      } catch (error) {
        console.error('No se pudo cerrar la conexión Firebase al salir del panel:', error);
      }
    }
    reminderTimers.forEach(timer => window.clearTimeout(timer));
    reminderTimers.clear();
    knownReservations.clear();
    notifiedChatMessageIds.clear();
    notifiedUrgentCustomerChats.clear();
    stopUrgentAlarm();
    document.getElementById('jbUrgentChatAlert')?.remove();
    if (androidSyncTimer !== null) window.clearTimeout(androidSyncTimer);
    schedule = null;
    paymentRequest = null;
    paymentRequestLoaded = false;
    galleryState = { services: {}, extras: {} };
    notificationSettings = {
      bookingAlerts: true,
      reminder4h: true,
      reminder1h: true,
      chatAlerts: true,
      quietEnabled: true,
      quietStart: '22:00',
      quietEnd: '08:00'
    };
    ['jbWeeklyPaymentPanel', 'jbAlbertoPaymentGate', 'jbStaffChatDock', 'jbGalleryManager', 'jbReservationRescueDock']
      .forEach(id => document.getElementById(id)?.remove());
    document.getElementById('jbStaffChatStyles')?.remove();
    document.getElementById('jbReservationRescueStyles')?.remove();
    if (chatEscapeHandler) {
      document.removeEventListener('keydown', chatEscapeHandler);
      chatEscapeHandler = null;
    }
    if (bodyOverflowBeforeChat !== null) {
      document.body.style.overflow = bodyOverflowBeforeChat;
      bodyOverflowBeforeChat = null;
    }
  }

  function startIdleDisconnect() {
    let timer = null;
    const wake = () => {
      if (timer !== null) window.clearTimeout(timer);
      if (databaseOffline) {
        try {
          db.goOnline();
          databaseOffline = false;
        } catch (error) {
          console.error('No se pudo reactivar Firebase después de la inactividad:', error);
        }
      }
      timer = window.setTimeout(() => {
        try {
          db.goOffline();
          databaseOffline = true;
        } catch (error) {
          console.error('No se pudo desconectar Firebase por inactividad:', error);
        }
      }, 120000);
    };
    const activityEvents = ['pointerdown', 'keydown', 'touchstart', 'wheel'];
    activityEvents.forEach(eventName => document.addEventListener(eventName, wake, { passive: true }));
    document.addEventListener('visibilitychange', wake);
    window.addEventListener('focus', wake);
    wake();
    return () => {
      if (timer !== null) window.clearTimeout(timer);
      activityEvents.forEach(eventName => document.removeEventListener(eventName, wake));
      document.removeEventListener('visibilitychange', wake);
      window.removeEventListener('focus', wake);
    };
  }

  function node(tag, className, text) {
    const element = document.createElement(tag);
    if (className) element.className = className;
    if (text !== undefined) element.textContent = text;
    return element;
  }

  function showError(element, error, prefix) {
    console.error(prefix, error);
    if (element) element.textContent = `${prefix}: ${error && error.message ? error.message : 'error desconocido'}`;
  }

  function todayChile() {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'America/Santiago', year: 'numeric', month: '2-digit', day: '2-digit'
    }).formatToParts(new Date()).reduce((value, part) => {
      if (part.type !== 'literal') value[part.type] = part.value;
      return value;
    }, {});
    return `${parts.year}-${parts.month}-${parts.day}`;
  }

  function addDays(date, count) {
    const [year, month, day] = String(date).split('-').map(Number);
    return new Date(Date.UTC(year, month - 1, day + count)).toISOString().slice(0, 10);
  }

  function nextWeekday(date, weekday, strictlyNext) {
    const [year, month, day] = date.split('-').map(Number);
    const currentDay = new Date(Date.UTC(year, month - 1, day)).getUTCDay();
    let delta = (weekday - currentDay + 7) % 7;
    if (strictlyNext && delta === 0) delta = 7;
    return addDays(date, delta);
  }

  function formatDate(date) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(date || ''))) return 'sin fecha';
    const value = new Date(`${date}T12:00:00Z`);
    return value.toLocaleDateString('es-CL', {
      timeZone: 'America/Santiago', weekday: 'long', day: 'numeric', month: 'long', year: 'numeric'
    });
  }

  function money(value) {
    return `$${Number(value || 0).toLocaleString('es-CL')}`;
  }

  function serviceKey(name) {
    const value = String(name || '');
    if (/^corte cl.*sico$/i.test(value)) return 'corte-clasico';
    return value.normalize('NFD').replace(/[\u0300-\u036f]/g, '')
      .toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 80);
  }

  function determineRole(currentUser) {
    const email = String(currentUser.email || '').toLowerCase();
    if (email === EMAILS.alberto && currentUser.uid === ALBERTO_UID) return 'alberto';
    if (email === EMAILS.james) return 'james';
    if (email === EMAILS.owner) return 'owner';
    return '';
  }

  function attachPaymentPanel() {
    if (!['alberto', 'james'].includes(role)) return;
    const parent = role === 'alberto'
      ? document.querySelector('#admin-panel .admin-grid')
      : document.getElementById('card-estadisticas') ||
        document.querySelector('main') || document.body;
    if (!parent || document.getElementById('jbWeeklyPaymentPanel')) return;

    const card = node('section');
    card.id = 'jbWeeklyPaymentPanel';
    card.style.cssText = 'margin:18px 0;padding:18px;border:1px solid #6b522e;border-radius:14px;background:#17181d;color:#eee;';
    if (role === 'alberto') card.style.gridColumn = '1 / -1';
    card.setAttribute('aria-live', 'polite');
    const heading = node('h2', '', role === 'alberto' ? 'Pago semanal pendiente' : 'Pago semanal de Alberto');
    heading.style.cssText = 'margin:0 0 12px;color:#f1c887;font-size:1.15rem;';
    card.appendChild(heading);

    if (role !== 'alberto') {
      const help = node('p', '', 'Define el monto, el día de pago y los días máximos de atraso. Valor inicial sugerido: jueves y 1 día.');
      help.style.cssText = 'margin:0 0 12px;color:#c5c6cc;line-height:1.5;';
      card.appendChild(help);
      const form = node('form');
      form.style.cssText = 'display:grid;grid-template-columns:repeat(auto-fit,minmax(170px,1fr));gap:10px;align-items:end;';
      form.innerHTML = `
        <label>Monto semanal (CLP)<input id="jbWeeklyAmount" type="number" min="1" step="1" required></label>
        <label>Día de pago<select id="jbWeeklyWeekday"><option value="0">Domingo</option><option value="1">Lunes</option><option value="2">Martes</option><option value="3">Miércoles</option><option value="4">Jueves</option><option value="5">Viernes</option><option value="6">Sábado</option></select></label>
        <label>Máximo de atraso (días)<input id="jbWeeklyGrace" type="number" min="0" max="7" step="1" value="1" required></label>
        <label>Primer vencimiento<input id="jbWeeklyFirstDue" type="date" required></label>
        <button type="submit" style="min-height:42px;padding:9px 14px;border:0;border-radius:8px;background:#e4a64f;color:#21180a;font-weight:800;">Guardar calendario</button>`;
      form.querySelectorAll('label').forEach(label => {
        label.style.cssText = 'display:flex;flex-direction:column;gap:5px;color:#ddd;font-size:.86rem;';
        const input = label.querySelector('input,select');
        input.style.cssText = 'min-height:40px;padding:8px 10px;border-radius:8px;border:1px solid #56565c;background:#111216;color:#fff;font:inherit;';
      });
      card.appendChild(form);
      const status = node('p');
      status.id = 'jbWeeklyPaymentStatus';
      status.style.cssText = 'min-height:1.4em;margin:10px 0 0;color:#f1c887;';
      card.appendChild(status);
      form.addEventListener('submit', event => {
        event.preventDefault();
        void saveSchedule(form, status);
      });
    } else {
      const summary = node('div');
      summary.id = 'jbWeeklyPaymentSummary';
      summary.style.cssText = 'line-height:1.6;color:#e5e7eb;';
      card.appendChild(summary);
      const pay = node('button', '', 'Avisar a James: quiero pagar');
      pay.id = 'jbRequestWeeklyPayment';
      pay.type = 'button';
      pay.style.cssText = 'min-height:48px;margin-top:12px;padding:12px 18px;border:0;border-radius:10px;background:#25d366;color:#102117;font-weight:800;';
      pay.addEventListener('click', () => void requestPayment());
      card.appendChild(pay);
      const status = node('p');
      status.id = 'jbWeeklyPaymentStatus';
      status.style.cssText = 'min-height:1.4em;margin:10px 0 0;color:#f1c887;';
      card.appendChild(status);
    }

    parent.appendChild(card);
  }

  async function saveSchedule(form, status) {
    if (role !== 'james') {
      status.textContent = 'Solo James puede modificar el calendario de pago.';
      return;
    }
    if (!paymentRequestLoaded) {
      status.textContent = 'Espera a que se cargue el estado de la solicitud de pago.';
      return;
    }
    const amount = Number(form.querySelector('#jbWeeklyAmount').value);
    const weekday = Number(form.querySelector('#jbWeeklyWeekday').value);
    const graceDays = Number(form.querySelector('#jbWeeklyGrace').value);
    const firstDueDate = form.querySelector('#jbWeeklyFirstDue').value;
    const dateWeekday = firstDueDate
      ? new Date(`${firstDueDate}T12:00:00Z`).getUTCDay()
      : -1;
    if (!Number.isSafeInteger(amount) || amount <= 0 ||
        !Number.isInteger(weekday) || weekday < 0 || weekday > 6 ||
        !Number.isInteger(graceDays) || graceDays < 0 || graceDays > 7 ||
        !/^\d{4}-\d{2}-\d{2}$/.test(firstDueDate) || firstDueDate < todayChile() ||
        dateWeekday !== weekday) {
      status.textContent = 'Revisa el monto, el atraso (0 a 7 días) y que el primer vencimiento coincida con el día semanal elegido.';
      return;
    }
    try {
      const existing = schedule || {};
      const requested = paymentRequest && paymentRequest.requested;
      const supersedeRequest = requested && requested.status === 'requested' &&
        !isPaymentRequestApproved(requested.requestId) &&
        (Number(requested.amount) !== amount || requested.dueDate !== firstDueDate);
      const updates = {
        'barber_payments/schedule': {
          enabled: true,
          amount,
          weekday,
          graceDays,
          nextDueDate: firstDueDate,
          updatedAt: firebase.database.ServerValue.TIMESTAMP,
          updatedBy: user.email
        }
      };
      if (supersedeRequest) {
        updates['barber_payments/request/current/requested/status'] = 'superseded';
      }
      await db.ref().update(updates);
      status.textContent = `Calendario guardado: ${money(amount)} cada ${['domingo','lunes','martes','miércoles','jueves','viernes','sábado'][weekday]}.`;
      if (existing.nextDueDate && existing.nextDueDate !== firstDueDate) {
        status.textContent += ' Se actualizó el próximo vencimiento.';
      }
    } catch (error) {
      showError(status, error, 'No se pudo guardar el calendario');
    }
  }

  function isRequestApprovedForSchedule() {
    const requested = paymentRequest && paymentRequest.requested;
    const approved = paymentRequest && paymentRequest.approved;
    return Boolean(requested && approved && requested.requestId &&
      requested.dueDate === schedule?.nextDueDate &&
      requested.requestId === approved.requestId && approved.approved === true);
  }

  function isPaymentRequestApproved(requestId) {
    const approved = paymentRequest && paymentRequest.approved;
    return Boolean(approved && approved.approved === true && approved.requestId === requestId);
  }

  function renderPaymentState() {
    const status = document.getElementById('jbWeeklyPaymentStatus');
    if (!schedule || schedule.enabled !== true) {
      if (role === 'alberto') {
        const summary = document.getElementById('jbWeeklyPaymentSummary');
        if (summary) summary.textContent = 'James todavía no configura el calendario de pago.';
      }
      if (status && role === 'james') status.textContent = 'Aún no hay calendario semanal configurado.';
      updatePaymentGate(false);
      return;
    }

    const dueDate = String(schedule.nextDueDate || '');
    const graceEnd = addDays(dueDate, Number(schedule.graceDays) || 0);
    const approved = isRequestApprovedForSchedule();
    const requested = paymentRequest && paymentRequest.requested;
    const pendingRequest = requested && requested.dueDate === dueDate &&
      requested.status === 'requested' && !isPaymentRequestApproved(requested.requestId);
    if (role === 'alberto') {
      const summary = document.getElementById('jbWeeklyPaymentSummary');
      if (summary) {
        summary.replaceChildren(
          node('p', '', `Monto: ${money(schedule.amount)}`),
          node('p', '', `Vencimiento: ${formatDate(dueDate)}`),
          node('p', '', `Días de gracia: ${Number(schedule.graceDays) || 0} (hasta ${formatDate(graceEnd)})`),
          node('p', '', approved ? 'James aprobó el pago de este período.' :
            pendingRequest ? 'Aviso urgente enviado a James por el chat privado. El panel se habilitará cuando marque el pago como PAGADO.' :
              'Toca el botón para enviarle a James un aviso urgente por el chat privado.')
        );
        summary.querySelectorAll('p').forEach(paragraph => { paragraph.style.margin = '5px 0'; });
      }
    }

    if (role === 'james' && status) {
      status.textContent = `Próximo pago: ${money(schedule.amount)} · ${formatDate(dueDate)} · ${Number(schedule.graceDays) || 0} día(s) de gracia.`;
    }

    const overdue = dueDate && todayChile() > graceEnd && !approved;
    updatePaymentGate(overdue);
  }

  function updatePaymentGate(overdue) {
    if (role !== 'alberto') return;
    let gate = document.getElementById('jbAlbertoPaymentGate');
    if (!overdue) {
      gate?.remove();
      return;
    }
    if (!gate) {
      gate = node('section');
      gate.id = 'jbAlbertoPaymentGate';
      gate.setAttribute('role', 'alertdialog');
      gate.setAttribute('aria-modal', 'true');
      gate.style.cssText = 'position:fixed;inset:0;z-index:2147483000;display:flex;align-items:center;justify-content:center;padding:24px;background:rgba(5,6,9,.98);color:#fff;text-align:center;';
      const panel = node('div');
      panel.style.cssText = 'width:min(560px,100%);padding:26px;border:2px solid #e4a64f;border-radius:18px;background:#17181d;box-shadow:0 20px 70px #000;';
      panel.append(
        node('h1', '', 'Pago semanal vencido'),
        node('p', '', 'El plazo máximo de gracia ya terminó. El panel permanecerá bloqueado hasta que James apruebe el pago.'),
        node('p', '', `Monto: ${money(schedule && schedule.amount)} · Vencimiento: ${formatDate(schedule && schedule.nextDueDate)}`),
        node('p', '', 'Envía un aviso urgente a James desde aquí. El bloqueo se quitará cuando él marque PAGADO en el chat privado.')
      );
      panel.querySelectorAll('p').forEach(paragraph => {
        paragraph.style.cssText = 'line-height:1.55;color:#d7d7dc;';
      });
      const button = node('button', '', 'Avisar a James: quiero pagar');
      button.type = 'button';
      button.style.cssText = 'min-height:48px;padding:12px 18px;border:0;border-radius:10px;background:#25d366;color:#102117;font-weight:800;';
      button.addEventListener('click', () => void requestPayment());
      panel.appendChild(button);
      const state = node('p');
      state.id = 'jbPaymentGateStatus';
      state.style.cssText = 'min-height:1.4em;color:#f1c887;';
      panel.appendChild(state);
      gate.appendChild(panel);
      document.body.appendChild(gate);
    }
  }

  async function requestPayment() {
    const status = document.getElementById('jbWeeklyPaymentStatus') ||
      document.getElementById('jbPaymentGateStatus');
    if (!schedule || schedule.enabled !== true || role !== 'alberto') {
      if (status) status.textContent = 'No hay un pago semanal configurado. Contacta a James.';
      return;
    }
    if (!paymentRequestLoaded) {
      if (status) status.textContent = 'Espera a que se cargue el estado del pago e inténtalo otra vez.';
      return;
    }
    const dueDate = String(schedule.nextDueDate);
    const existing = paymentRequest && paymentRequest.requested;
    const requestId = existing && existing.dueDate === dueDate &&
      Number(existing.amount) === Number(schedule.amount) &&
      existing.status === 'requested' && !isPaymentRequestApproved(existing.requestId)
      ? existing.requestId
      : `${user.uid}_${Date.now()}`;
    const messageRef = db.ref('internal_staff_chats/alberto_james/messages').push();
    const requestPath = 'barber_payments/request/current/requested';
    const updates = {
      [`internal_staff_chats/alberto_james/messages/${messageRef.key}`]: {
        senderEmail: user.email,
        senderUid: user.uid,
        senderName: CHAT_USERS.alberto.name,
        recipientEmail: CHAT_USERS.james.email,
        text: `Quiero pagar el monto semanal de ${money(schedule.amount)} correspondiente al vencimiento ${formatDate(dueDate)}. James, por favor confirma cuando recibas el pago.`,
        priority: 'urgente',
        type: 'weekly_payment_request',
        paymentRequestId: requestId,
        amount: Number(schedule.amount),
        dueDate,
        paymentStatus: 'pending',
        createdAt: firebase.database.ServerValue.TIMESTAMP
      }
    };
    if (requestId !== (existing && existing.requestId)) {
      updates[requestPath] = {
        requestId,
        requestedByUid: user.uid,
        requestedByEmail: user.email,
        dueDate,
        amount: Number(schedule.amount),
        status: 'requested',
        requestedAt: firebase.database.ServerValue.TIMESTAMP
      };
    }
    try {
      await db.ref().update(updates);
      if (status) status.textContent = 'Aviso urgente enviado a James por el chat privado.';
    } catch (error) {
      showError(status, error, 'No se pudo enviar el aviso urgente a James');
    }
  }

  async function approvePayment(requestId, messageId) {
    const requested = paymentRequest && paymentRequest.requested;
    const status = document.getElementById('jbWeeklyPaymentStatus');
    if (!requested || role !== 'james' || requested.status !== 'requested' ||
      requested.requestId !== requestId || !schedule ||
      requested.dueDate !== schedule.nextDueDate ||
      Number(requested.amount) !== Number(schedule.amount) ||
      !/^[A-Za-z0-9_-]+$/.test(messageId || '')) {
      if (status) status.textContent = 'No hay una solicitud pendiente para aprobar.';
      return;
    }
    const messageRef = db.ref(`internal_staff_chats/alberto_james/messages/${messageId}`);
    let message;
    try {
      const snapshot = await messageRef.once('value');
      message = snapshot.val();
    } catch (error) {
      showError(status, error, 'No se pudo comprobar el mensaje de pago');
      return;
    }
    if (!message || message.type !== 'weekly_payment_request' ||
        message.paymentRequestId !== requested.requestId ||
        Number(message.amount) !== Number(requested.amount) ||
        message.dueDate !== requested.dueDate || message.paymentStatus === 'paid') {
      if (status) status.textContent = 'El mensaje no corresponde a una solicitud de pago pendiente.';
      return;
    }
    if (!window.confirm(`¿Confirmas que recibiste ${money(requested.amount)} de Alberto?`)) return;
    try {
      const nextDueDate = nextWeekday(requested.dueDate, Number(schedule.weekday), true);
      await db.ref().update({
        'barber_payments/request/current/approved': {
          requestId: requested.requestId,
          approved: true,
          approvedBy: user.email,
          approvedAt: firebase.database.ServerValue.TIMESTAMP
        },
        'barber_payments/schedule/nextDueDate': nextDueDate,
        'barber_payments/schedule/updatedAt': firebase.database.ServerValue.TIMESTAMP,
        'barber_payments/schedule/updatedBy': user.email,
        [`internal_staff_chats/alberto_james/messages/${messageId}/paymentStatus`]: 'paid',
        [`internal_staff_chats/alberto_james/messages/${messageId}/paidBy`]: user.email,
        [`internal_staff_chats/alberto_james/messages/${messageId}/paidAt`]: firebase.database.ServerValue.TIMESTAMP
      });
      if (status) status.textContent = `Pago aprobado. Próximo vencimiento: ${formatDate(nextDueDate)}.`;
    } catch (error) {
      showError(status, error, 'No se pudo aprobar el pago');
    }
  }

  function chatPairKey(left, right) {
    return [left, right].sort().join('_');
  }

  function setPreferenceButton(button, enabled) {
    if (!button) return;
    const active = enabled === true;
    button.setAttribute('aria-pressed', String(active));
    button.style.background = active ? '#173a26' : '#25262d';
    button.style.borderColor = active ? '#39c875' : '#494a52';
    button.style.color = active ? '#b5f3ca' : '#c8c9ce';
    const label = button.dataset.label || button.textContent;
    button.textContent = `${active ? '✓' : '○'} ${label} · ${active ? 'Activado' : 'Pausado'}`;
  }

  function userKey(email) {
    return Object.keys(CHAT_USERS).find(key => CHAT_USERS[key].email === email) || '';
  }

  function attachChat() {
    const ownKey = role === 'owner' ? 'palma' : role;
    const style = node('style');
    style.id = 'jbStaffChatStyles';
    style.textContent = `
      #jbStaffChatDock{position:fixed;right:20px;bottom:20px;z-index:2147482000;font:14px/1.45 system-ui,sans-serif}
      #jbStaffChatToggle{display:flex;align-items:center;gap:10px;padding:13px 18px;border:1px solid #f1c887;border-radius:999px;background:linear-gradient(135deg,#f1c887,#d99339);color:#21180a;font:800 14px/1 system-ui,sans-serif;box-shadow:0 8px 26px #0009;cursor:pointer}
      #jbStaffChatToggle:hover{filter:brightness(1.08);transform:translateY(-1px)}
      #jbStaffChatToggle:focus-visible,#jbStaffChatPanel button:focus-visible,#jbStaffChatPanel select:focus-visible,#jbStaffChatPanel textarea:focus-visible{outline:3px solid #ffe0a6;outline-offset:2px}
      #jbStaffChatPanel{position:fixed;inset:0;z-index:2147482001;display:flex;flex-direction:column;width:100vw;height:100vh;height:100dvh;max-height:100dvh;margin:0;border:0;border-radius:0;background:#111216;color:#eee;box-shadow:0 15px 50px #000b;overflow:hidden}
      #jbStaffChatPanel[hidden]{display:none}
      #jbStaffChatPanel .jb-chat-header{display:flex;align-items:center;justify-content:space-between;gap:16px;padding:14px clamp(16px,3vw,32px);background:#202127;border-bottom:1px solid #383941}
      #jbStaffChatPanel .jb-chat-title{display:grid;gap:2px;color:#f1c887}
      #jbStaffChatPanel .jb-chat-title small{color:#aaa;font-weight:500}
      #jbStaffChatPanel .jb-chat-close{width:42px;height:42px;border:1px solid #555;border-radius:50%;background:#15161b;color:#fff;font-size:26px;cursor:pointer}
      #jbStaffChatPanel .jb-chat-peer{display:flex;align-items:center;gap:12px;padding:12px clamp(16px,3vw,32px);background:#17181d}
      #jbStaffChatPanel .jb-chat-peer label{color:#c8c9ce;font-weight:700}
      #jbStaffChatPanel .jb-chat-peer select{min-width:min(360px,60vw);min-height:42px;padding:8px 10px;border:1px solid #494a52;border-radius:9px;background:#0e0f14;color:#fff;font:inherit}
      #jbStaffChatMessages{flex:1;min-height:0;overflow:auto;padding:16px clamp(16px,5vw,64px);display:flex;flex-direction:column;gap:10px}
      #jbStaffChatForm{display:grid;grid-template-columns:1fr auto;gap:10px;padding:12px clamp(16px,3vw,32px);border-top:1px solid #333;background:#17181d}
      #jbStaffChatPriority{grid-column:1/-1;display:flex;align-items:center;flex-wrap:wrap;gap:7px}
      #jbStaffChatPriority .jb-priority-label{margin-right:4px;color:#c8c9ce;font-weight:700}
      #jbStaffChatPriority button{min-height:36px;padding:7px 12px;border:1px solid #494a52;border-radius:999px;background:#25262d;color:#ddd;font:700 12px system-ui,sans-serif;cursor:pointer}
      #jbStaffChatText{min-height:54px;resize:vertical;padding:10px;border:1px solid #494a52;border-radius:9px;background:#0e0f14;color:#fff;font:inherit}
      #jbStaffChatSend{min-width:100px;padding:10px 16px;border:0;border-radius:9px;background:#e4a64f;color:#21180a;font-weight:900;cursor:pointer}
      #jbStaffChatPanel details{max-height:38vh;overflow:auto;padding:10px clamp(16px,3vw,32px);background:#202127}
      #jbStaffChatPanel summary{cursor:pointer;color:#f1c887;font-weight:800}
      #jbStaffChatPanel .jb-settings-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(210px,1fr));gap:8px;padding:10px 0}
      #jbStaffChatPanel .jb-setting-button,#jbStaffChatPanel .jb-quiet-toggle{min-height:40px;padding:8px 11px;border:1px solid #494a52;border-radius:9px;background:#25262d;color:#ddd;text-align:left;font:700 12px system-ui,sans-serif;cursor:pointer}
      #jbStaffChatPanel .jb-quiet-hours{display:flex;align-items:center;flex-wrap:wrap;gap:10px;padding:8px 0}
      #jbStaffChatPanel .jb-quiet-hours label{display:flex;align-items:center;gap:7px;color:#ddd}
      #jbStaffChatPanel input[type=time]{min-height:36px;padding:6px;border:1px solid #494a52;border-radius:7px;background:#0e0f14;color:#fff}
      #jbStaffChatPanel .jb-settings-help{margin:4px 0;color:#a6a7af;font-size:.82rem;line-height:1.5}
      #jbStaffChatPanel .jb-settings-action{min-height:40px;padding:8px 12px;border:0;border-radius:8px;background:#34363f;color:#fff;font-weight:800;cursor:pointer}
      #jbNotifyStatus{min-height:1.4em;margin:8px 0;color:#f1c887}
      @media(max-width:600px){#jbStaffChatDock{right:12px;bottom:12px}#jbStaffChatPanel .jb-chat-peer{align-items:flex-start;flex-direction:column}#jbStaffChatPanel .jb-chat-peer select{width:100%;min-width:0}#jbStaffChatForm{grid-template-columns:1fr}#jbStaffChatSend{min-height:46px}}
    `;
    document.head.appendChild(style);
    const dock = node('aside');
    dock.id = 'jbStaffChatDock';
    const toggle = node('button');
    toggle.type = 'button';
    toggle.id = 'jbStaffChatToggle';
    toggle.append(node('span', '', '💬'), node('span', '', 'Chat privado'));
    toggle.setAttribute('aria-expanded', 'false');
    dock.appendChild(toggle);
    const panel = node('section');
    panel.id = 'jbStaffChatPanel';
    panel.setAttribute('aria-label', 'Chat privado del equipo');
    panel.hidden = true;
    panel.innerHTML = `
      <header class="jb-chat-header">
        <div class="jb-chat-title"><strong>Mensajes privados del equipo</strong><small>Conversación segura entre el personal</small></div>
        <button type="button" class="jb-chat-close" id="jbStaffChatClose" aria-label="Cerrar chat">×</button>
      </header>
      <div class="jb-chat-peer"><label for="jbStaffChatPeer">Conversación</label><select id="jbStaffChatPeer"></select></div>
      <div id="jbStaffChatMessages" aria-live="polite"></div>
      <form id="jbStaffChatForm">
        <div id="jbStaffChatPriority" role="group" aria-label="Prioridad del mensaje">
          <span class="jb-priority-label">Prioridad:</span>
          <button type="button" data-priority="normal" aria-pressed="true">Normal</button>
          <button type="button" data-priority="pendiente" aria-pressed="false">Pendiente</button>
          <button type="button" data-priority="importante" aria-pressed="false">Importante</button>
          <button type="button" data-priority="urgente" aria-pressed="false">Urgente · alarma</button>
        </div>
        <textarea id="jbStaffChatText" maxlength="1200" rows="2" placeholder="Escribe un mensaje privado" required></textarea>
        <button type="submit" id="jbStaffChatSend">Enviar</button>
      </form>
      <details>
        <summary>Preferencias de avisos</summary>
        <p class="jb-settings-help">Activa los avisos que quieras recibir. Los avisos urgentes no se silencian.</p>
        <div class="jb-settings-grid">
          <button type="button" class="jb-setting-button" data-setting="bookingAlerts" data-label="Nuevas reservas" aria-pressed="true" role="switch">Nuevas reservas</button>
          <button type="button" class="jb-setting-button" data-setting="reminder4h" data-label="Recordatorio 4 horas antes" aria-pressed="true" role="switch">Recordatorio 4 horas antes</button>
          <button type="button" class="jb-setting-button" data-setting="reminder1h" data-label="Recordatorio 1 hora antes" aria-pressed="true" role="switch">Recordatorio 1 hora antes</button>
          <button type="button" class="jb-setting-button" data-setting="chatAlerts" data-label="Chat y avisos normales" aria-pressed="true" role="switch">Chat y avisos normales</button>
        </div>
        <strong style="color:#eee">Horario silencioso</strong>
        <p class="jb-settings-help">Pausa solo los avisos normales dentro de este horario. Las solicitudes urgentes siguen sonando.</p>
        <button type="button" class="jb-quiet-toggle" id="jbQuietEnabled" data-setting="quietEnabled" data-label="Horario silencioso" aria-pressed="true" role="switch">Horario silencioso</button>
        <div class="jb-quiet-hours">
          <label>Desde <input id="jbQuietStart" type="time" value="22:00"></label>
          <label>Hasta <input id="jbQuietEnd" type="time" value="08:00"></label>
        </div>
        <p class="jb-settings-help">Si la hora de inicio y término coinciden, el silencio queda desactivado aunque el botón esté activado.</p>
        <p id="jbNativeAlertStatus" class="jb-settings-help" hidden></p>
        <div class="jb-settings-grid">
          <button type="button" id="jbSaveNotifySettings" class="jb-settings-action">Guardar preferencias</button>
          <button type="button" id="jbEnableBrowserNotifications" class="jb-settings-action">Activar avisos locales</button>
        </div>
        <p id="jbNotifyStatus" role="status" aria-live="polite"></p>
        <p class="jb-settings-help">Los avisos web requieren que esta página esté conectada. Las alertas con la página cerrada dependen de la APK y de sus permisos de Android.</p>
      </details>`;
    dock.appendChild(panel);
    document.body.appendChild(dock);

    const peers = Object.keys(CHAT_USERS).filter(key => key !== ownKey);
    const peerSelect = panel.querySelector('#jbStaffChatPeer');
    peers.forEach(key => {
      const option = node('option', '', CHAT_USERS[key].name);
      option.value = key;
      peerSelect.appendChild(option);
    });
    const priorityButtons = Array.from(panel.querySelectorAll('[data-priority]'));
    const setPriority = value => priorityButtons.forEach(button => {
      const selected = button.dataset.priority === value;
      const priority = CHAT_PRIORITIES[button.dataset.priority];
      button.setAttribute('aria-pressed', String(selected));
      button.style.background = selected ? priority.color : '#25262d';
      button.style.borderColor = priority.color;
      button.style.color = selected ? '#111' : '#ddd';
    });
    priorityButtons.forEach(button => button.addEventListener('click', () => setPriority(button.dataset.priority)));
    setPriority('normal');
    panel.querySelectorAll('[data-setting]').forEach(button => {
      button.addEventListener('click', () => {
        setPreferenceButton(button, button.getAttribute('aria-pressed') !== 'true');
      });
    });
    listenForChatAlerts(ownKey, peers);
    const toggleChat = opening => {
      panel.hidden = !opening;
      toggle.hidden = opening;
      toggle.setAttribute('aria-expanded', String(opening));
      if (opening) {
        bodyOverflowBeforeChat = document.body.style.overflow;
        document.body.style.overflow = 'hidden';
      } else if (bodyOverflowBeforeChat !== null) {
        document.body.style.overflow = bodyOverflowBeforeChat;
        bodyOverflowBeforeChat = null;
      }
      if (opening) window.BarbershopAndroid?.detenerAlarmaChat?.();
      if (opening) renderChatThread(peerSelect.value);
      else stopChatThread();
    };
    toggle.addEventListener('click', () => toggleChat(true));
    panel.querySelector('#jbStaffChatClose').addEventListener('click', () => toggleChat(false));
    chatEscapeHandler = event => {
      if (event.key === 'Escape' && !panel.hidden) toggleChat(false);
    };
    document.addEventListener('keydown', chatEscapeHandler);
    peerSelect.addEventListener('change', () => renderChatThread(peerSelect.value));
    panel.querySelector('#jbStaffChatForm').addEventListener('submit', event => {
      event.preventDefault();
      void sendChatMessage(ownKey, peerSelect.value, panel.querySelector('#jbStaffChatText'));
    });
    panel.querySelector('#jbSaveNotifySettings').addEventListener('click', () => void saveNotificationSettings());
    panel.querySelector('#jbEnableBrowserNotifications').addEventListener('click', async () => {
      const status = panel.querySelector('#jbNotifyStatus');
      let soundReady = false;
      try {
        await unlockUrgencyAudio();
        soundReady = true;
      } catch (error) {
        console.warn('El sonido del navegador no se pudo activar:', error);
      }
      if (!('Notification' in window)) {
        status.textContent = 'Este navegador no permite avisos web. En la APK, inicia sesión como James para activar las alertas nativas.';
        return;
      }
      try {
        const permission = Notification.permission === 'default'
          ? await Notification.requestPermission()
          : Notification.permission;
        if (permission !== 'granted') {
          status.textContent = 'No se concedió el permiso de avisos; actívalo en los ajustes del navegador.';
          return;
        }
        await registerStaffServiceWorker();
        if (soundReady) playUrgentTone();
        status.textContent = `Avisos locales activados${soundReady ? ' y sonido probado' : ' (sin sonido del navegador)'}. Las notificaciones remotas en segundo plano aún no están configuradas; el permiso por sí solo no basta.`;
      } catch (error) {
        showError(status, error, 'No se pudieron activar los avisos');
      }
    });
    loadNotificationSettings(panel);

    window.jbAbrirChatEquipo = requestedPeer => {
      const peer = requestedPeer || window.BarbershopAndroid?.consumirChatPendiente?.();
      if (!peer || !peers.includes(peer)) return;
      peerSelect.value = peer;
      if (panel.hidden) toggleChat(true);
      else renderChatThread(peer);
    };
    window.jbSesionNativaCambio = () => {
      if (!user) return;
      const status = panel.querySelector('#jbNativeAlertStatus');
      status.hidden = false;
      if (!['james', 'owner'].includes(role)) {
        status.textContent = 'Las alertas nativas en segundo plano requieren una cuenta de equipo autorizada.';
      } else if (!window.BarbershopAndroid?.sesionNativaActiva) {
        status.textContent = 'Para alertas con la página minimizada, inicia sesión en la APK con esta cuenta.';
      } else {
        status.textContent = window.BarbershopAndroid.sesionNativaActiva(user.email)
          ? 'Alertas nativas de chat activas en este teléfono.'
          : 'Alertas nativas inactivas: revisa la sesión Firebase de la APK.';
      }
    };
    window.jbNativeLoginError = message => {
      const status = panel.querySelector('#jbNativeAlertStatus');
      status.hidden = false;
      status.textContent = `No se activó la sesión nativa: ${String(message || 'error desconocido')}`;
    };
    window.jbSesionNativaCambio();
    window.jbAbrirChatEquipo();
    return ownKey;
  }

  function renderChatThread(peerKey) {
    if (!user || !peerKey || !CHAT_USERS[peerKey]) return;
    const ownKey = role === 'owner' ? 'palma' : role;
    const key = chatPairKey(ownKey, peerKey);
    const messages = document.getElementById('jbStaffChatMessages');
    if (!messages) return;
    stopChatThread();
    selectedChat = key;
    chatRef = db.ref(`internal_staff_chats/${key}/messages`).orderByKey().limitToLast(60);
    currentMessages = new Set();
    chatOldestKey = '';
    chatHasMore = true;
    chatLoadingOlder = false;
    chatMessagesElement = messages;
    const openedAt = Date.now();
    const loading = node('p', '', 'Cargando conversación…');
    loading.dataset.chatLoading = 'true';
    messages.replaceChildren(loading);
    chatScrollHandler = () => {
      if (messages.scrollTop <= 24) void loadOlderChatMessages(key, messages);
    };
    messages.addEventListener('scroll', chatScrollHandler, { passive: true });
    chatHandler = snapshot => {
      const message = snapshot.val() || {};
      const id = snapshot.key;
      if (!id || currentMessages.has(id)) return;
      currentMessages.add(id);
      if (!chatOldestKey || id < chatOldestKey) chatOldestKey = id;
      messages.querySelector('[data-chat-loading]')?.remove();
      appendChatMessage(messages, message, id);
      if (message.senderEmail === user.email) return;
      if (Number(message.createdAt) >= openedAt) {
        notifyStaffChatMessage(key, id, message, message.senderName || 'tu equipo');
      }
    };
    chatRef.on('child_added', chatHandler, error => showError(messages, error, 'No se pudo cargar el chat'));
    chatChangedHandler = snapshot => {
      const id = snapshot.key;
      const existing = id && Array.from(messages.children)
        .find(item => item.dataset.messageId === id);
      if (!existing) return;
      existing.replaceWith(createChatMessage(snapshot.val() || {}, id));
    };
    chatRef.on('child_changed', chatChangedHandler, error => showError(messages, error, 'No se pudo actualizar el chat'));
  }

  function stopChatThread() {
    if (chatRef && chatHandler) chatRef.off('child_added', chatHandler);
    if (chatRef && chatChangedHandler) chatRef.off('child_changed', chatChangedHandler);
    chatRef = null;
    chatHandler = null;
    chatChangedHandler = null;
    if (chatMessagesElement && chatScrollHandler) {
      chatMessagesElement.removeEventListener('scroll', chatScrollHandler);
    }
    chatMessagesElement = null;
    chatScrollHandler = null;
    chatOldestKey = '';
    chatHasMore = false;
    chatLoadingOlder = false;
    selectedChat = '';
    currentMessages.clear();
  }

  async function loadOlderChatMessages(pairKey, messages) {
    const oldestKey = chatOldestKey;
    if (chatLoadingOlder || !chatHasMore || !oldestKey || selectedChat !== pairKey) return;
    chatLoadingOlder = true;
    const previousHeight = messages.scrollHeight;
    const previousTop = messages.scrollTop;
    try {
      const snapshot = await db.ref(`internal_staff_chats/${pairKey}/messages`)
        .orderByKey().endAt(oldestKey).limitToLast(61).once('value');
      if (selectedChat !== pairKey || chatMessagesElement !== messages) return;
      const older = [];
      snapshot.forEach(child => {
        if (!child.key || child.key === oldestKey || currentMessages.has(child.key)) return;
        const message = child.val();
        if (message) older.push({ id: child.key, message });
      });
      if (!older.length) {
        chatHasMore = false;
        return;
      }
      const fragment = document.createDocumentFragment();
      older.forEach(({ id, message }) => {
        currentMessages.add(id);
        fragment.appendChild(createChatMessage(message, id));
      });
      messages.prepend(fragment);
      chatOldestKey = older[0].id;
      chatHasMore = snapshot.numChildren() >= 61;
      messages.scrollTop = messages.scrollHeight - previousHeight + previousTop;
    } catch (error) {
      showError(messages, error, 'No se pudo cargar el historial anterior');
    } finally {
      chatLoadingOlder = false;
    }
  }

  function listenForChatAlerts(ownKey, peers) {
    const startedAt = Date.now();
    peers.forEach(peerKey => {
      const pairKey = chatPairKey(ownKey, peerKey);
      const reference = db.ref(`internal_staff_chats/${pairKey}/messages`).limitToLast(1);
      const handler = snapshot => {
        const message = snapshot.val() || {};
        const id = snapshot.key;
        if (!id || message.senderEmail === user.email ||
            Number(message.createdAt) < startedAt || notifiedChatMessageIds.has(id)) return;
        notifyStaffChatMessage(pairKey, id, message, message.senderName || CHAT_USERS[peerKey].name);
      };
      reference.on('child_added', handler, error => console.error(`No se pudo escuchar el chat ${pairKey}:`, error));
      featureListeners.push({ reference, event: 'child_added', handler });
    });
  }

  function notifyStaffChatMessage(pairKey, messageId, message, senderName) {
    if (notifiedChatMessageIds.has(messageId)) return;
    const urgent = message.priority === 'urgente';
    const panelHidden = document.hidden || document.querySelector('#jbStaffChatDock section')?.hidden;
    if (!urgent && (notificationSettings.chatAlerts === false || !panelHidden ||
        !('Notification' in window) || Notification.permission !== 'granted')) return;

    notifiedChatMessageIds.add(messageId);
    const title = urgent
      ? `Mensaje URGENTE de ${senderName}`
      : `Mensaje privado de ${senderName}`;
    const body = String(message.text || '').slice(0, 140);
    const muted = isUrgentChatMuted();
    if (urgent) {
      const ownKey = role === 'owner' ? 'palma' : role;
      const peerKey = pairKey.split('_').find(key => key !== ownKey);
      showUrgentChatBanner(senderName, body, () => {
        if (peerKey) window.jbAbrirChatEquipo?.(peerKey);
      });
      if (!muted) playUrgentAlarm();
    }
    void showStaffNotification(title, body, `team-chat-${pairKey}-${messageId}`, {
      urgent,
      silent: muted,
      data: { url: './admin.html', chatId: pairKey }
    });
  }

  function listenForUrgentCustomerChats() {
    if (role !== 'james' && role !== 'owner') return;
    const status = document.getElementById('jbNotifyStatus');
    const query = db.ref('chats')
      .orderByChild('requiereAtencion')
      .equalTo(true)
      .limitToLast(25);
    const handler = snapshot => {
      const chat = snapshot.val() || {};
      const chatId = snapshot.key;
      if (!chatId || chat.requiereAtencion !== true) return;
      const alertId = `${chatId}:${chat.requiereAtencionTs || 'active'}`;
      if (notifiedUrgentCustomerChats.has(alertId)) return;
      notifiedUrgentCustomerChats.add(alertId);
      const name = String(chat.nombreCliente || 'un cliente').slice(0, 100);
      const text = String(chat.ultimoMensaje || 'El chat necesita atención humana.').slice(0, 180);
      showUrgentChatBanner(name, text);
      const muted = isUrgentChatMuted();
      if (!muted) playUrgentAlarm();
      void showStaffNotification(`🔴 ${name} necesita atención`, text, `urgent-customer-${alertId}`, {
        urgent: true,
        silent: muted,
        data: { url: './admin.html', chatId }
      });
    };
    const errorHandler = error => showError(status, error, 'No se pudieron escuchar los chats urgentes');
    query.on('child_added', handler, errorHandler);
    query.on('child_changed', handler, errorHandler);
    featureListeners.push({ reference: query, event: 'child_added', handler });
    featureListeners.push({ reference: query, event: 'child_changed', handler });
  }

  function showUrgentChatBanner(name, message, onView) {
    let banner = document.getElementById('jbUrgentChatAlert');
    if (!banner) {
      banner = node('section');
      banner.id = 'jbUrgentChatAlert';
      banner.setAttribute('role', 'alert');
      banner.style.cssText = 'position:fixed;left:16px;bottom:92px;z-index:2147482001;display:flex;align-items:center;gap:12px;max-width:min(620px,calc(100vw - 32px));padding:14px 16px;border:2px solid #ff4d4d;border-radius:12px;background:#351416;color:#fff;box-shadow:0 8px 32px #000b;font:600 14px/1.4 system-ui,sans-serif;';
      document.body.appendChild(banner);
    }
    const text = node('p', '', `🔴 ${name}: ${message}`);
    text.style.cssText = 'margin:0;white-space:pre-wrap;overflow-wrap:anywhere;';
    const silence = node('button', '', 'Silenciar 5 min');
    silence.type = 'button';
    silence.style.cssText = 'flex:0 0 auto;padding:8px 10px;border:0;border-radius:8px;background:#f1c887;color:#21180a;font-weight:800;';
    silence.addEventListener('click', () => {
      stopUrgentAlarm();
      silenceUrgentChatForFiveMinutes();
      banner.remove();
    }, { once: true });
    const actions = [silence];
    if (typeof onView === 'function') {
      const view = node('button', '', 'Ver mensaje');
      view.type = 'button';
      view.style.cssText = 'flex:0 0 auto;padding:8px 10px;border:1px solid #f1c887;border-radius:8px;background:#22191a;color:#fff;font-weight:800;';
      view.addEventListener('click', () => {
        stopUrgentAlarm();
        banner.remove();
        onView();
      }, { once: true });
      actions.unshift(view);
    }
    banner.replaceChildren(text, ...actions);
  }

  function urgentChatMuteStorageKey() {
    return `jbUrgentChatMutedUntil:${user?.uid || 'team'}`;
  }

  function isUrgentChatMuted() {
    try {
      const localMutedUntil = Number(localStorage.getItem(urgentChatMuteStorageKey()) || 0);
      const nativeMutedUntil = Number(window.BarbershopAndroid?.chatSilenciadoHasta?.() || 0);
      const mutedUntil = Math.max(localMutedUntil, nativeMutedUntil);
      if (nativeMutedUntil > localMutedUntil) {
        localStorage.setItem(urgentChatMuteStorageKey(), String(nativeMutedUntil));
      }
      return mutedUntil > Date.now();
    } catch (error) {
      console.warn('No se pudo leer el silencio temporal del chat:', error);
      return false;
    }
  }

  function silenceUrgentChatForFiveMinutes() {
    const mutedUntil = Date.now() + URGENT_CHAT_MUTE_MS;
    try {
      localStorage.setItem(urgentChatMuteStorageKey(), String(mutedUntil));
    } catch (error) {
      console.warn('No se pudo guardar el silencio temporal en el navegador:', error);
    }
    window.BarbershopAndroid?.silenciarChatCincoMinutos?.();
  }

  window.jbSilenciarChatEquipoPorCincoMinutos = () => {
    stopUrgentAlarm();
    document.getElementById('jbUrgentChatAlert')?.remove();
    silenceUrgentChatForFiveMinutes();
  };

  async function registerStaffServiceWorker() {
    if (!('serviceWorker' in navigator) || !window.isSecureContext) return null;
    if (!staffServiceWorkerPromise) {
      staffServiceWorkerPromise = navigator.serviceWorker.register('./sw-recordatorios.js');
    }
    return staffServiceWorkerPromise;
  }

  async function unlockUrgencyAudio() {
    const AudioContextConstructor = window.AudioContext || window.webkitAudioContext;
    if (!AudioContextConstructor) throw new Error('Este navegador no admite sonido web.');
    if (!urgencyAudioContext) urgencyAudioContext = new AudioContextConstructor();
    await urgencyAudioContext.resume();
    if (urgencyAudioContext.state !== 'running') throw new Error('El navegador mantiene el sonido bloqueado.');
  }

  function playUrgentTone() {
    if (!urgencyAudioContext || urgencyAudioContext.state !== 'running') return;
    const now = urgencyAudioContext.currentTime;
    const oscillator = urgencyAudioContext.createOscillator();
    const gain = urgencyAudioContext.createGain();
    oscillator.type = 'triangle';
    oscillator.frequency.setValueAtTime(880, now);
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(0.12, now + 0.025);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.24);
    oscillator.connect(gain);
    gain.connect(urgencyAudioContext.destination);
    oscillator.start(now);
    oscillator.stop(now + 0.25);
  }

  function playUrgentAlarm() {
    stopUrgentAlarm();
    if (typeof navigator.vibrate === 'function' &&
        navigator.userActivation?.hasBeenActive) {
      urgencyVibrationActive = navigator.vibrate([0, 350, 180, 350, 180, 550]) !== false;
    }
    if (!urgencyAudioContext || urgencyAudioContext.state !== 'running') return;
    playUrgentTone();
    urgencyAlarmInterval = window.setInterval(playUrgentTone, 850);
    urgencyAlarmTimeout = window.setTimeout(stopUrgentAlarm, 7000);
  }

  function stopUrgentAlarm() {
    if (urgencyAlarmInterval !== null) window.clearInterval(urgencyAlarmInterval);
    if (urgencyAlarmTimeout !== null) window.clearTimeout(urgencyAlarmTimeout);
    urgencyAlarmInterval = null;
    urgencyAlarmTimeout = null;
    if (urgencyVibrationActive && typeof navigator.vibrate === 'function') {
      navigator.vibrate(0);
      urgencyVibrationActive = false;
    }
  }

  function appendChatMessage(container, message, id) {
    container.appendChild(createChatMessage(message, id));
    container.scrollTop = container.scrollHeight;
  }

  function createChatMessage(message, id) {
    const item = node('article');
    if (id) item.dataset.messageId = id;
    item.style.cssText = 'max-width:90%;align-self:' +
      (message.senderEmail === user.email ? 'flex-end' : 'flex-start') +
      ';padding:9px 11px;border-radius:12px;background:' +
      (message.senderEmail === user.email ? '#684d25' : '#292b34') + ';';
    const who = node('strong', '', String(message.senderName || 'Equipo'));
    const priority = CHAT_PRIORITIES[message.priority] || CHAT_PRIORITIES.normal;
    let badge = '';
    if (priority !== CHAT_PRIORITIES.normal) {
      badge = node('span', '', priority.label);
      badge.style.cssText = `margin-left:6px;padding:1px 7px;border-radius:99px;background:${priority.color};color:#111;font-size:.72rem;font-weight:800;`;
      item.style.border = `2px solid ${priority.color}`;
    }
    const text = node('p', '', String(message.text || ''));
    text.style.cssText = 'margin:4px 0;white-space:pre-wrap;overflow-wrap:anywhere;';
    const time = node('small', '', message.createdAt
      ? new Date(Number(message.createdAt)).toLocaleString('es-CL', { timeZone: 'America/Santiago' })
      : 'enviando…');
    time.style.color = '#b7b7bf';
    item.append(who, badge, text, time);
    if (message.type === 'weekly_payment_request') {
      const paymentState = node('p');
      paymentState.style.cssText = 'margin:8px 0 0;color:#d4d5da;font-size:.84rem;';
      const paid = message.paymentStatus === 'paid' || isPaymentRequestApproved(message.paymentRequestId);
      const currentRequest = paymentRequest && paymentRequest.requested;
      const obsolete = schedule &&
        (message.dueDate !== schedule.nextDueDate ||
          Number(message.amount) !== Number(schedule.amount) ||
          (currentRequest && currentRequest.requestId === message.paymentRequestId &&
            currentRequest.status !== 'requested'));
      if (paid) {
        paymentState.textContent = '✅ PAGADO por James';
        paymentState.style.color = '#6df29c';
        item.appendChild(paymentState);
      } else if (obsolete) {
        paymentState.textContent = 'Solicitud reemplazada por un calendario actualizado.';
        item.appendChild(paymentState);
      } else if (role === 'james' && message.recipientEmail === user.email) {
        const markPaid = node('button', '', 'PAGADO');
        markPaid.type = 'button';
        markPaid.style.cssText = 'min-height:44px;margin-top:9px;padding:10px 18px;border:0;border-radius:9px;background:#16c75b;color:#062c14;font-size:1rem;font-weight:900;box-shadow:0 0 16px #16c75b66;cursor:pointer;';
        markPaid.addEventListener('click', () => void approvePayment(message.paymentRequestId, id));
        item.appendChild(markPaid);
      }
    }
    return item;
  }

  async function sendChatMessage(ownKey, peerKey, input) {
    const text = String(input.value || '').trim();
    if (!text || text.length > 1200) return;
    const status = document.getElementById('jbNotifyStatus');
    const priorityButton = document.querySelector('#jbStaffChatPriority [data-priority][aria-pressed="true"]');
    const priority = CHAT_PRIORITIES[priorityButton && priorityButton.dataset.priority]
      ? priorityButton.dataset.priority
      : 'normal';
    try {
      const pairKey = chatPairKey(ownKey, peerKey);
      const messageRef = db.ref(`internal_staff_chats/${pairKey}/messages`).push();
      await messageRef.set({
        senderEmail: user.email,
        senderUid: user.uid,
        senderName: CHAT_USERS[ownKey].name,
        recipientEmail: CHAT_USERS[peerKey].email,
        text,
        priority,
        createdAt: firebase.database.ServerValue.TIMESTAMP
      });
      if (ownKey === 'palma' && peerKey === 'james' &&
          user.email === CHAT_USERS.palma.email) {
        publishPrivateMessageTvAlert();
      }
      input.value = '';
      document.querySelector('#jbStaffChatPriority [data-priority="normal"]')?.click();
      if (status) status.textContent = 'Mensaje enviado.';
    } catch (error) {
      showError(status, error, 'No se pudo enviar el mensaje');
    }
  }

  function publishPrivateMessageTvAlert() {
    const eventId = db.ref('tvpanel_alerts/private_messages').push().key;
    const alert = {
      eventId,
      eventType: 'private_message',
      sender: 'Palma',
      recipient: 'James',
      createdAt: firebase.database.ServerValue.TIMESTAMP
    };
    void db.ref('tvpanel_alerts').update({
      latest: alert,
      [`private_messages/${eventId}`]: alert
    }).catch(error => {
      console.error('No se pudo enviar la alerta privada de Palma al panel TV:', error);
    });
  }

  async function saveNotificationSettings() {
    const status = document.getElementById('jbNotifyStatus');
    const enabled = name => document.querySelector(`[data-setting="${name}"]`)?.getAttribute('aria-pressed') === 'true';
    const settings = {
      bookingAlerts: enabled('bookingAlerts'),
      reminder4h: enabled('reminder4h'),
      reminder1h: enabled('reminder1h'),
      chatAlerts: enabled('chatAlerts'),
      quietEnabled: enabled('quietEnabled'),
      quietStart: document.getElementById('jbQuietStart').value || '22:00',
      quietEnd: document.getElementById('jbQuietEnd').value || '08:00',
      updatedAt: firebase.database.ServerValue.TIMESTAMP
    };
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(settings.quietStart) ||
        !/^([01]\d|2[0-3]):[0-5]\d$/.test(settings.quietEnd)) {
      if (status) status.textContent = 'Indica horas válidas para el horario silencioso.';
      return;
    }
    try {
      await db.ref(`admin_notification_settings/${user.uid}`).set(settings);
      notificationSettings = { ...notificationSettings, ...settings };
      syncAndroidReservations();
      if (status) status.textContent = 'Preferencias guardadas para este usuario.';
    } catch (error) {
      showError(status, error, 'No se pudieron guardar las preferencias');
    }
  }

  function loadNotificationSettings(panel) {
    const reference = db.ref(`admin_notification_settings/${user.uid}`);
    const handler = snapshot => {
      const settings = snapshot.val() || {};
      notificationSettings = { ...notificationSettings, ...settings };
      ['bookingAlerts', 'reminder4h', 'reminder1h', 'chatAlerts'].forEach(name => {
        setPreferenceButton(panel.querySelector(`[data-setting="${name}"]`), settings[name] !== false);
      });
      setPreferenceButton(panel.querySelector('#jbQuietEnabled'), settings.quietEnabled !== false);
      panel.querySelector('#jbQuietStart').value = settings.quietStart || '22:00';
      panel.querySelector('#jbQuietEnd').value = settings.quietEnd || '08:00';
      knownReservations.forEach((record, key) => {
        scheduleReservationReminders(key, record.reservation, record.barber);
      });
      syncAndroidReservations();
    };
    reference.on('value', handler, error => showError(panel.querySelector('#jbNotifyStatus'), error, 'No se pudieron cargar las preferencias'));
    featureListeners.push({ reference, event: 'value', handler });
  }

  function chileLocalTime(date = new Date()) {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'America/Santiago',
      year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', hourCycle: 'h23'
    }).formatToParts(date).reduce((result, part) => {
      if (part.type !== 'literal') result[part.type] = part.value;
      return result;
    }, {});
    return parts;
  }

  function chileAppointmentTimestamp(date, time) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(date || '')) ||
        !/^([01]\d|2[0-3]):[0-5]\d$/.test(String(time || ''))) return null;
    const [year, month, day] = date.split('-').map(Number);
    const [hour, minute] = time.split(':').map(Number);
    let timestamp = Date.UTC(year, month - 1, day, hour, minute);
    for (let attempt = 0; attempt < 3; attempt += 1) {
      const local = chileLocalTime(new Date(timestamp));
      const observed = Date.UTC(
        Number(local.year), Number(local.month) - 1, Number(local.day),
        Number(local.hour), Number(local.minute)
      );
      const adjustment = Date.UTC(year, month - 1, day, hour, minute) - observed;
      if (!adjustment) break;
      timestamp += adjustment;
    }
    return timestamp;
  }

  function inQuietHours() {
    if (notificationSettings.quietEnabled === false) return false;
    const local = chileLocalTime();
    const now = Number(local.hour) * 60 + Number(local.minute);
    const [startHour, startMinute] = String(notificationSettings.quietStart || '22:00').split(':').map(Number);
    const [endHour, endMinute] = String(notificationSettings.quietEnd || '08:00').split(':').map(Number);
    const start = startHour * 60 + startMinute;
    const end = endHour * 60 + endMinute;
    return start === end ? false : start < end ? now >= start && now < end : now >= start || now < end;
  }

  async function showStaffNotification(title, body, tag, options = {}) {
    const urgent = options.urgent === true;
    if (!('Notification' in window) || Notification.permission !== 'granted' ||
        (!urgent && inQuietHours())) return false;
    const notificationOptions = {
      body,
      tag,
      requireInteraction: urgent,
      renotify: urgent,
      silent: options.silent === true,
      vibrate: options.silent === true ? [] : urgent ? [0, 350, 180, 350, 180, 550] : [400, 200, 400],
      data: options.data || { url: './admin.html' }
    };
    try {
      const registration = await registerStaffServiceWorker();
      if (registration && registration.showNotification) {
        await registration.showNotification(title, notificationOptions);
      } else {
        const notification = new Notification(title, notificationOptions);
        notification.onclick = () => {
          window.focus();
          notification.close();
        };
      }
      return true;
    } catch (error) {
      console.error('No se pudo mostrar el aviso del panel:', error);
      return false;
    }
  }

  function cancelReservationReminders(key) {
    for (const [timerKey, timer] of reminderTimers) {
      if (!timerKey.startsWith(`${key}:`)) continue;
      window.clearTimeout(timer);
      reminderTimers.delete(timerKey);
    }
  }

  function scheduleReservationReminders(key, reservation, barber) {
    cancelReservationReminders(key);
    if (!reservation || ['cancelada', 'cancelado', 'cancelled', 'no_asistio'].includes(
      String(reservation.estado || reservation.estadoServicio || '').toLowerCase()
    )) return;
    const appointment = chileAppointmentTimestamp(reservation.fecha, reservation.hora);
    if (!appointment) return;
    if (role === 'james' && window.BarbershopAndroid &&
        typeof window.BarbershopAndroid.syncReservations === 'function') return;
    const client = String(reservation.nombre || 'Cliente').trim();
    const service = String(reservation.servicios || reservation.servicio || '').trim();
    const details = [client, barber, reservation.hora, service].filter(Boolean).join(' · ');
    const firedKey = `jbStaffReminder:${user.uid}:${key}`;
    let fired = [];
    try {
      fired = JSON.parse(localStorage.getItem(firedKey) || '[]');
      if (!Array.isArray(fired)) fired = [];
    } catch (error) {
      console.warn('No se pudieron leer los recordatorios ya enviados:', error);
    }
    [4, 1].forEach(hours => {
      const preference = hours === 4 ? 'reminder4h' : 'reminder1h';
      const reminderId = `${hours}h`;
      const target = appointment - hours * 60 * 60 * 1000;
      const timerKey = `${key}:${reminderId}`;
      if (notificationSettings[preference] === false || fired.includes(reminderId) ||
          target <= Date.now() || target - Date.now() > 30 * 24 * 60 * 60 * 1000) return;
      const tick = () => {
        const remaining = target - Date.now();
        if (remaining > 0) {
          reminderTimers.set(timerKey, window.setTimeout(tick, Math.min(remaining, 2147000000)));
          return;
        }
        reminderTimers.delete(timerKey);
        fired.push(reminderId);
        try {
          localStorage.setItem(firedKey, JSON.stringify(fired));
        } catch (error) {
          console.warn('No se pudo guardar el estado del recordatorio:', error);
        }
        showStaffNotification(`Recordatorio: reserva en ${hours} h`, details, timerKey);
      };
      reminderTimers.set(timerKey, window.setTimeout(tick, Math.min(target - Date.now(), 2147000000)));
    });
  }

  function reservationIsActive(reservation) {
    return Boolean(reservation) &&
      !reservation.archivedAt &&
      !['cancelada', 'cancelado', 'cancelled', 'archivada', 'archivado', 'no_asistio', 'no asistió'].includes(
        String(reservation.estado || reservation.estadoServicio || '').toLowerCase()
      );
  }

  function notifyReservationLifecycle(action, reservation, barber, key) {
    if (!notificationSettings.bookingAlerts ||
        (role === 'james' && window.BarbershopAndroid)) return;
    const title = action === 'cancelada' ? 'Reserva cancelada' : 'Reserva reagendada';
    const body = [
      reservation.nombre || reservation.nombreCliente || 'Cliente',
      barber,
      reservation.fecha,
      reservation.hora,
      reservation.servicios || reservation.servicio
    ].filter(Boolean).join(' · ');
    const eventVersion = reservation.updatedAt || `${reservation.fecha || ''}:${reservation.hora || ''}`;
    void showStaffNotification(title, body, `booking-${action}-${key}-${eventVersion}`, {
      data: { url: './admin.html' }
    });
  }

  function watchReservationSource(path, barber) {
    const reference = db.ref(path);
    let initialized = false;
    const pending = [];
    const seen = new Set();
    const process = (snapshot, isNew) => {
      const id = snapshot.key;
      const reservation = snapshot.val();
      if (!id || !reservation) return;
      const key = `${path}:${id}`;
      const previous = knownReservations.get(key)?.reservation;
      knownReservations.set(key, { reservation, barber });
      scheduleReservationReminders(key, reservation, barber);
      if (!isNew && previous) {
        if (reservationIsActive(previous) && !reservationIsActive(reservation)) {
          notifyReservationLifecycle('cancelada', reservation, barber, key);
        } else if (reservationIsActive(previous) && reservationIsActive(reservation) &&
            (previous.fecha !== reservation.fecha || previous.hora !== reservation.hora)) {
          notifyReservationLifecycle('reagendada', reservation, barber, key);
        }
      }
      if (isNew && notificationSettings.bookingAlerts && reservationIsActive(reservation)) {
        const detail = {
          id,
          reservationPath: path,
          barber,
          name: String(reservation.nombre || 'Cliente'),
          date: String(reservation.fecha || ''),
          time: String(reservation.hora || ''),
          service: String(reservation.servicios || reservation.servicio || ''),
          phone: String(reservation.telefono || reservation.whatsapp || '')
        };
        if (role === 'james' && window.BarbershopAndroid &&
            typeof window.BarbershopAndroid.notifyNewReservation === 'function') {
          window.BarbershopAndroid.notifyNewReservation(JSON.stringify(detail));
        } else {
          showStaffNotification(
            'Nueva reserva',
            [detail.name, barber, detail.date, detail.time, detail.service].filter(Boolean).join(' · '),
            `booking-${key}`
          );
        }
      }
      syncAndroidReservations();
    };
    const added = snapshot => {
      if (!initialized) {
        pending.push(snapshot);
        return;
      }
      if (seen.has(snapshot.key)) return;
      seen.add(snapshot.key);
      process(snapshot, true);
    };
    const changed = snapshot => process(snapshot, false);
    const removed = snapshot => {
      const key = `${path}:${snapshot.key}`;
      const previous = knownReservations.get(key)?.reservation;
      if (reservationIsActive(previous)) {
        notifyReservationLifecycle('cancelada', previous, barber, key);
      }
      cancelReservationReminders(key);
      knownReservations.delete(key);
      syncAndroidReservations();
    };
    reference.on('child_added', added, error => console.error(`No se pudieron escuchar ${path}:`, error));
    reference.on('child_changed', changed, error => console.error(`No se pudieron actualizar ${path}:`, error));
    reference.on('child_removed', removed, error => console.error(`No se pudieron limpiar ${path}:`, error));
    reservationListeners.push({ reference, added, changed, removed });
    reference.once('value').then(snapshot => {
      snapshot.forEach(child => {
        seen.add(child.key);
        process(child, false);
      });
      initialized = true;
      pending.forEach(child => {
        if (seen.has(child.key)) return;
        seen.add(child.key);
        process(child, true);
      });
      syncAndroidReservations();
    }).catch(error => console.error(`No se pudieron cargar las reservas actuales de ${path}:`, error));
  }

  function syncAndroidReservations() {
    if (role !== 'james' || !window.BarbershopAndroid ||
        typeof window.BarbershopAndroid.syncReservations !== 'function') return;
    if (androidSyncTimer !== null) window.clearTimeout(androidSyncTimer);
    androidSyncTimer = window.setTimeout(() => {
      const reservations = [];
      knownReservations.forEach((record, key) => {
        if (!key.startsWith('reservas:')) return;
        const reservation = record.reservation || {};
        reservations.push({
          id: key.slice('reservas:'.length),
          name: String(reservation.nombre || reservation.nombreCliente || 'Cliente'),
          phone: String(reservation.telefono || reservation.whatsapp || ''),
          service: String(reservation.servicios || reservation.servicio || 'Servicio'),
          date: String(reservation.fecha || ''),
          time: String(reservation.hora || ''),
          status: String(reservation.estado || '')
        });
      });
      try {
        window.BarbershopAndroid.syncReservations(JSON.stringify({
          reservations,
          reminder4h: notificationSettings.reminder4h !== false,
          reminder1h: notificationSettings.reminder1h !== false,
          chatAlerts: notificationSettings.chatAlerts !== false
        }));
      } catch (error) {
        console.error('No se pudieron sincronizar recordatorios con Android:', error);
      }
    }, 350);
  }

  function startReservationAlerts() {
    if (role === 'james') {
      watchReservationSource('reservas', 'James');
      watchReservationSource('reservasalberto', 'Alberto');
    } else if (role === 'alberto') {
      watchReservationSource('reservasalberto', 'Alberto');
    }
  }

  async function reservationRescueApi(action, payload = {}) {
    if (!user || !auth.currentUser) throw new Error('Inicia sesión nuevamente para continuar.');
    const token = await auth.currentUser.getIdToken();
    const response = await fetch('/api/reservation-recovery', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`
      },
      body: JSON.stringify({ action, ...payload }),
      cache: 'no-store'
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) {
      const error = new Error(result.error || 'No se pudo completar la acción.');
      error.code = result.code || 'RESCUE_REQUEST_FAILED';
      throw error;
    }
    return result;
  }

  function attachReservationRescueManager() {
    if (!['james', 'owner'].includes(role) || document.getElementById('jbReservationRescueDock')) return;
    const style = node('style');
    style.id = 'jbReservationRescueStyles';
    style.textContent = `
      #jbReservationRescueDock{position:fixed;left:18px;bottom:18px;z-index:2147481900;font:14px/1.45 system-ui,sans-serif}
      #jbReservationRescueToggle{min-height:48px;padding:12px 17px;border:1px solid #ffd78e;border-radius:999px;background:#d99a45;color:#1c1408;font-weight:900;box-shadow:0 6px 24px #0009;cursor:pointer}
      #jbReservationRescuePanel{position:fixed;inset:0;z-index:2147481901;display:flex;flex-direction:column;overflow:hidden;background:#111216;color:#f5f2eb}
      #jbReservationRescuePanel[hidden]{display:none}
      #jbReservationRescuePanel header{display:flex;align-items:center;justify-content:space-between;gap:14px;padding:14px 20px;border-bottom:1px solid #383941;background:#202127}
      #jbReservationRescuePanel h2,#jbReservationRescuePanel h3{margin:0;color:#f1c887}
      #jbReservationRescuePanel button{min-height:42px;padding:9px 13px;border:1px solid #66502f;border-radius:9px;background:#28292f;color:#f5f2eb;font:700 14px system-ui,sans-serif;cursor:pointer}
      #jbReservationRescuePanel button.primary{background:#e4a64f;color:#21180a}
      #jbReservationRescuePanel button:disabled{opacity:.55;cursor:wait}
      #jbReservationRescueStatus{padding:9px 18px;color:#f1c887}
      #jbReservationRescueBody{display:grid;grid-template-columns:minmax(230px,340px) minmax(0,1fr);flex:1;min-height:0}
      #jbReservationRescueList{overflow:auto;border-right:1px solid #383941}
      #jbReservationRescueList button{display:grid;width:100%;height:auto;min-height:72px;gap:4px;padding:13px 15px;border:0;border-bottom:1px solid #383941;border-radius:0;text-align:left;background:#17181d}
      #jbReservationRescueList button[aria-current=true]{background:#342a1b}
      #jbReservationRescueList small,#jbReservationRescueDetail small{color:#c3c4ca}
      #jbReservationRescueDetail{overflow:auto;padding:18px}
      #jbReservationRescueDetail .rescue-summary{display:flex;flex-wrap:wrap;gap:8px;margin:12px 0}
      #jbReservationRescueDetail .rescue-summary span{padding:6px 9px;border:1px solid #45464d;border-radius:8px;background:#1a1b20}
      #jbReservationRescueMessages{display:flex;flex-direction:column;gap:8px;max-height:42vh;overflow:auto;margin:14px 0;padding:12px;border:1px solid #383941;border-radius:10px;background:#0d0e12}
      #jbReservationRescueMessages p{max-width:90%;margin:0;padding:9px 11px;border-radius:10px;background:#26272d;white-space:pre-wrap;overflow-wrap:anywhere}
      #jbReservationRescueMessages p.client{align-self:flex-end;background:#574322}
      #jbReservationRescuePanel form{display:grid;grid-template-columns:1fr auto;gap:8px}
      #jbReservationRescuePanel textarea{min-height:50px;padding:10px;border:1px solid #55565d;border-radius:9px;background:#0e0f14;color:#fff;font:inherit}
      #jbReservationRescueError{max-height:34vh;overflow:auto;padding:12px;border:1px solid #45464d;border-radius:9px;background:#0d0e12;color:#ffd9c9;white-space:pre-wrap;overflow-wrap:anywhere}
      #jbReservationRescueSwitch{display:flex;align-items:center;gap:8px;color:#eee;font-weight:700}
      @media(max-width:680px){#jbReservationRescueDock{left:10px;bottom:10px}#jbReservationRescueBody{grid-template-columns:1fr;grid-template-rows:minmax(150px,34vh) minmax(0,1fr)}#jbReservationRescueList{border-right:0;border-bottom:1px solid #383941}#jbReservationRescueDetail{padding:14px}#jbReservationRescuePanel header{padding:12px}#jbReservationRescuePanel form{grid-template-columns:1fr}}
    `;
    document.head.appendChild(style);

    const dock = node('aside');
    dock.id = 'jbReservationRescueDock';
    const toggle = node('button', '', '🆘 Rescates');
    toggle.type = 'button';
    toggle.id = 'jbReservationRescueToggle';
    dock.appendChild(toggle);
    const panel = node('section');
    panel.id = 'jbReservationRescuePanel';
    panel.hidden = true;
    panel.setAttribute('role', 'dialog');
    panel.setAttribute('aria-modal', 'true');
    panel.setAttribute('aria-label', 'Rescates de reservas');
    panel.innerHTML = `
      <header>
        <h2>${role === 'owner' ? 'Tickets de rescate' : 'Rescates de reservas'}</h2>
        <div style="display:flex;align-items:center;gap:12px;flex-wrap:wrap">
          ${role === 'owner' ? '<label id="jbReservationRescueSwitch"><input type="checkbox"> Sistema activo</label>' : ''}
          <button type="button" id="jbReservationRescueClose" aria-label="Cerrar rescates">Cerrar</button>
        </div>
      </header>
      <p id="jbReservationRescueStatus" role="status" aria-live="polite"></p>
      <div id="jbReservationRescueBody">
        <nav id="jbReservationRescueList" aria-label="Solicitudes pendientes"></nav>
        <section id="jbReservationRescueDetail"><p>Selecciona una solicitud para ver los detalles.</p></section>
      </div>`;
    dock.appendChild(panel);
    document.body.appendChild(dock);
    if (role === 'owner') {
      const chatHeader = document.querySelector('#jbStaffChatPanel .jb-chat-header');
      const chatClose = chatHeader && chatHeader.querySelector('#jbStaffChatClose');
      if (chatHeader && chatClose) {
        const shortcut = node('button', '', 'Tickets de rescate');
        shortcut.type = 'button';
        shortcut.style.cssText = 'min-height:40px;padding:8px 12px;border:1px solid #6b522e;border-radius:8px;background:#28292f;color:#f1c887;font-weight:800;cursor:pointer;';
        shortcut.addEventListener('click', () => toggle.click());
        chatHeader.insertBefore(shortcut, chatClose);
      }
    }

    const status = panel.querySelector('#jbReservationRescueStatus');
    const list = panel.querySelector('#jbReservationRescueList');
    const detail = panel.querySelector('#jbReservationRescueDetail');
    const featureSwitch = panel.querySelector('#jbReservationRescueSwitch input');
    let activeMessageIds = new Set();
    let selectedTicketId = '';

    function setStatus(message, isError = false) {
      status.textContent = message;
      status.style.color = isError ? '#ffb4a2' : '#f1c887';
    }

    function stopSelectedMessages() {
      if (rescueMessagesRef && rescueMessagesHandler) {
        rescueMessagesRef.off('child_added', rescueMessagesHandler);
        for (let index = rescueListeners.length - 1; index >= 0; index -= 1) {
          const item = rescueListeners[index];
          if (item.reference === rescueMessagesRef && item.event === 'child_added' &&
              item.handler === rescueMessagesHandler) {
            rescueListeners.splice(index, 1);
          }
        }
      }
      rescueMessagesRef = null;
      rescueMessagesHandler = null;
      activeMessageIds = new Set();
      if (rescueTimeoutTimer !== null) window.clearTimeout(rescueTimeoutTimer);
      rescueTimeoutTimer = null;
    }

    function addRescueListener(reference, event, handler, errorHandler) {
      reference.on(event, handler, errorHandler);
      rescueListeners.push({ reference, event, handler });
    }

    function readDateTime(value) {
      const date = String(value || '');
      return date ? date.replace('T', ' ') : '';
    }

    function caseStatus(record) {
      if (record.state === 'booked') return 'James agendó';
      if (record.state === 'in_progress') return 'James está respondiendo';
      return 'Esperando a James';
    }

    function renderQueue() {
      list.replaceChildren();
      if (role === 'owner') {
        const tickets = Object.entries(rescueTickets)
          .sort((left, right) =>
            Number(left[1].state !== 'pending') - Number(right[1].state !== 'pending') ||
            Number(right[1].createdAt || 0) - Number(left[1].createdAt || 0));
        if (!tickets.length) {
          list.appendChild(node('p', '', 'No hay tickets técnicos pendientes.'));
          return;
        }
        tickets.forEach(([id, ticket]) => {
          const button = node('button');
          button.type = 'button';
          button.setAttribute('aria-current', String(selectedTicketId === id));
          button.append(
            node('strong', '', `${ticket.isTest ? '[PRUEBA] ' : ''}${ticket.state === 'booked' ? 'James agendó' : 'Pendiente'} · ${id}`),
            node('small', '', new Date(Number(ticket.createdAt) || 0).toLocaleString('es-CL'))
          );
          button.addEventListener('click', () => renderTicketDetail(id));
          list.appendChild(button);
        });
        return;
      }

      const cases = Object.entries(rescueCases)
        .filter(([, record]) => record && record.state !== 'expired')
        .sort((left, right) =>
          Number(left[1].state === 'booked') - Number(right[1].state === 'booked') ||
          Number(right[1].lastActivityAt || 0) - Number(left[1].lastActivityAt || 0));
      if (!cases.length) {
        list.appendChild(node('p', '', 'No hay rescates activos.'));
        return;
      }
      cases.forEach(([id, record]) => {
        const customer = record.customer || {};
        const button = node('button');
        button.type = 'button';
        button.setAttribute('aria-current', String(rescueSelectedCaseId === id));
        button.append(
          node('strong', '', `${record.isTest ? '[PRUEBA] ' : ''}${customer.name || 'Cliente'} · ${caseStatus(record)}`),
          node('small', '', [customer.service, customer.date, customer.time].filter(Boolean).join(' · ') || 'Solicitud pendiente')
        );
        button.addEventListener('click', () => renderCaseDetail(id));
        list.appendChild(button);
      });
    }

    function attachCaseMessages(caseId, messagesElement) {
      stopSelectedMessages();
      const query = db.ref(`reservation_rescue/messages/${caseId}`).orderByChild('createdAt').limitToLast(60);
      rescueMessagesRef = query;
      rescueMessagesHandler = snapshot => {
        if (!snapshot.key || activeMessageIds.has(snapshot.key)) return;
        activeMessageIds.add(snapshot.key);
        const message = snapshot.val() || {};
        const item = node('p', message.sender === 'client' ? 'client' : '');
        item.textContent = message.text || '';
        messagesElement.appendChild(item);
        messagesElement.scrollTop = messagesElement.scrollHeight;
      };
      addRescueListener(query, 'child_added', rescueMessagesHandler, error =>
        setStatus('No se pudo cargar la conversación.', true));
    }

    function renderCaseDetail(caseId) {
      const record = rescueCases[caseId];
      if (!record) return;
      rescueSelectedCaseId = caseId;
      selectedTicketId = '';
      renderQueue();
      stopSelectedMessages();
      const customer = record.customer || {};
      detail.replaceChildren();
      detail.appendChild(node('h3', '', caseStatus(record)));
      const summary = node('div', 'rescue-summary');
      [
        customer.name && `Cliente: ${customer.name}`,
        customer.phone && `Teléfono: ${customer.phone}`,
        customer.service && `Servicio: ${customer.service}`,
        customer.barber && `Barbero: ${customer.barber}`,
        customer.date && `Fecha: ${customer.date}`,
        customer.time && `Hora: ${customer.time}`
      ].filter(Boolean).forEach(value => summary.appendChild(node('span', '', value)));
      detail.appendChild(summary);
      const messages = node('div');
      messages.id = 'jbReservationRescueMessages';
      detail.appendChild(messages);
      attachCaseMessages(caseId, messages);

      if (record.state !== 'booked') {
        const form = node('form');
        form.innerHTML = '<textarea maxlength="1000" rows="2" placeholder="Responde al cliente" required></textarea><button class="primary" type="submit">Enviar respuesta</button>';
        form.addEventListener('submit', async event => {
          event.preventDefault();
          const input = form.querySelector('textarea');
          const button = form.querySelector('button');
          const text = input.value.trim();
          if (!text) return;
          button.disabled = true;
          try {
            await reservationRescueApi('send_message', { caseId, text });
            input.value = '';
            setStatus('Respuesta enviada.');
          } catch (error) {
            setStatus('No se pudo enviar la respuesta. Revisa la conexión e inténtalo nuevamente.', true);
          } finally {
            button.disabled = false;
          }
        });
        detail.appendChild(form);
      }

      const actions = node('div', 'rescue-summary');
      if (role === 'james') {
        const reserve = node('button', 'primary', 'Reservar');
        reserve.type = 'button';
        reserve.addEventListener('click', () => {
          if (typeof window.jbReservationEditorOpenRescue !== 'function') {
            setStatus('No está disponible el editor de reservas en esta página.', true);
            return;
          }
          window.jbReservationEditorOpenRescue({
            caseId,
            customer,
            onSaved: async result => {
              await reservationRescueApi('booking_saved', {
                caseId,
                reservationId: result.reservationId,
                barber: result.barber,
                date: result.date,
                time: result.time
              });
              setStatus('Reserva confirmada y rescate actualizado.');
            }
          });
        });
        actions.appendChild(reserve);
        if (!record.firstStaffReplyAt && !record.outOfHours) {
          const elapsed = Date.now() - Number(record.createdAt || Date.now());
          if (elapsed >= 3 * 60 * 1000) {
            const whatsapp = makeRescueWhatsAppButton(customer);
            if (whatsapp) actions.appendChild(whatsapp);
          } else {
            rescueTimeoutTimer = window.setTimeout(() => {
              if (!panel.hidden && rescueSelectedCaseId === caseId) renderCaseDetail(caseId);
            }, 3 * 60 * 1000 - elapsed);
          }
        }
        const privateChat = node('button', '', 'Hablar con Palma Codes');
        privateChat.type = 'button';
        privateChat.addEventListener('click', () => window.jbAbrirChatEquipo?.('palma'));
        actions.appendChild(privateChat);
      }
      detail.appendChild(actions);
    }

    function makeRescueWhatsAppButton(customer) {
      const digits = String(customer.phone || '').replace(/\D/g, '');
      if (!/^569\d{8}$/.test(digits)) return null;
      const name = String(customer.name || 'cliente');
      const text = `Hola ${name}, soy James. Tuvimos un inconveniente con la agenda, ya lo estamos arreglando. Dime qué servicio, día y hora quieres y te reservo.`;
      const link = node('a');
      link.href = `https://wa.me/${digits}?text=${encodeURIComponent(text)}`;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      link.className = 'jb-rescue-whatsapp';
      link.textContent = 'Escribir por WhatsApp';
      link.style.cssText = 'display:inline-flex;align-items:center;min-height:42px;padding:9px 13px;border:1px solid #348a58;border-radius:9px;color:#b5f3ca;text-decoration:none;font-weight:800;';
      return link;
    }

    function renderTicketDetail(ticketId) {
      const ticket = rescueTickets[ticketId];
      if (!ticket) return;
      selectedTicketId = ticketId;
      rescueSelectedCaseId = '';
      renderQueue();
      stopSelectedMessages();
      detail.replaceChildren();
      detail.appendChild(node('h3', '', `${ticket.isTest ? '[PRUEBA] ' : ''}Ticket técnico · ${ticketId}`));
      const record = ticket.caseId && rescueCases[ticket.caseId];
      if (record) {
        const customer = record.customer || {};
        const summary = node('div', 'rescue-summary');
        [
          customer.name && `Cliente: ${customer.name}`,
          customer.phone && `Teléfono: ${customer.phone}`,
          customer.service && `Servicio: ${customer.service}`,
          customer.barber && `Barbero: ${customer.barber}`,
          customer.date && `Fecha: ${customer.date}`,
          customer.time && `Hora: ${customer.time}`,
          `Estado: ${caseStatus(record)}`
        ].filter(Boolean).forEach(value => summary.appendChild(node('span', '', value)));
        detail.appendChild(summary);
        const messages = node('div');
        messages.id = 'jbReservationRescueMessages';
        detail.appendChild(messages);
        attachCaseMessages(ticket.caseId, messages);
      }
      const error = node('pre');
      error.id = 'jbReservationRescueError';
      error.textContent = JSON.stringify(ticket.error || {}, null, 2);
      detail.appendChild(error);
      const actions = node('div', 'rescue-summary');
      const copy = node('button', '', 'Copiar error para Copilot');
      copy.type = 'button';
      copy.addEventListener('click', async () => {
        try {
          await navigator.clipboard.writeText(JSON.stringify(ticket.error || {}, null, 2));
          setStatus('Error técnico copiado sin datos personales del cliente.');
        } catch (copyError) {
          setStatus('No se pudo copiar automáticamente. Selecciona y copia el bloque de error.', true);
        }
      });
      const corrected = node('button', 'primary', 'Error corregido');
      corrected.type = 'button';
      corrected.addEventListener('click', async () => {
        if (!window.confirm('¿Cerrar este ticket y quitar el error técnico de la base de datos?')) return;
        corrected.disabled = true;
        try {
          await reservationRescueApi('ticket_corrected', { ticketId });
          setStatus('Ticket cerrado. El error técnico fue eliminado.');
          detail.replaceChildren(node('p', '', 'Ticket corregido y cerrado.'));
        } catch (error) {
          setStatus('No se pudo cerrar el ticket. Inténtalo nuevamente.', true);
          corrected.disabled = false;
        }
      });
      actions.append(copy, corrected);
      detail.appendChild(actions);
    }

    function startPanelListeners() {
      stopRescueListeners();
      const states = ['awaiting_james', 'in_progress', 'booked'];
      states.forEach(state => {
        const query = db.ref('reservation_rescue/conversations')
          .orderByChild('state').equalTo(state).limitToLast(100);
        const added = snapshot => {
          if (snapshot.key) rescueCases[snapshot.key] = snapshot.val() || {};
          renderQueue();
          if (rescueSelectedCaseId === snapshot.key) renderCaseDetail(snapshot.key);
          if (selectedTicketId && rescueTickets[selectedTicketId] &&
              rescueTickets[selectedTicketId].caseId === snapshot.key) renderTicketDetail(selectedTicketId);
        };
        const removed = snapshot => {
          if (snapshot.key) delete rescueCases[snapshot.key];
          renderQueue();
          if (rescueSelectedCaseId === snapshot.key) {
            rescueSelectedCaseId = '';
            detail.replaceChildren(node('p', '', 'Esta solicitud ya no está activa.'));
          }
        };
        addRescueListener(query, 'child_added', added, () => setStatus('No se pudieron cargar las solicitudes de rescate.', true));
        addRescueListener(query, 'child_changed', added, () => setStatus('No se pudieron actualizar las solicitudes.', true));
        addRescueListener(query, 'child_removed', removed, () => setStatus('No se pudieron actualizar las solicitudes.', true));
      });

      if (role === 'owner') {
        const ticketQuery = db.ref('reservation_rescue/errors').orderByChild('createdAt').limitToLast(100);
        const updateTicket = snapshot => {
          if (snapshot.key) rescueTickets[snapshot.key] = snapshot.val() || {};
          renderQueue();
          if (selectedTicketId === snapshot.key) renderTicketDetail(snapshot.key);
        };
        const removeTicket = snapshot => {
          if (snapshot.key) delete rescueTickets[snapshot.key];
          renderQueue();
          if (selectedTicketId === snapshot.key) {
            selectedTicketId = '';
            detail.replaceChildren(node('p', '', 'El ticket fue eliminado.'));
          }
        };
        addRescueListener(ticketQuery, 'child_added', updateTicket, () => setStatus('No se pudieron cargar los tickets técnicos.', true));
        addRescueListener(ticketQuery, 'child_changed', updateTicket, () => setStatus('No se pudieron actualizar los tickets técnicos.', true));
        addRescueListener(ticketQuery, 'child_removed', removeTicket, () => setStatus('No se pudieron actualizar los tickets técnicos.', true));

        const enabledRef = db.ref('reservation_rescue/enabled');
        const enabledHandler = snapshot => {
          const enabled = snapshot.val() === true;
          featureSwitch.checked = enabled;
          featureSwitch.disabled = false;
          setStatus(`Sistema de rescate ${enabled ? 'activo' : 'desactivado'}.`);
        };
        addRescueListener(enabledRef, 'value', enabledHandler, () => setStatus('No se pudo leer el interruptor del rescate.', true));
      }
      renderQueue();
    }

    toggle.addEventListener('click', () => {
      panel.hidden = false;
      toggle.hidden = true;
      startPanelListeners();
      if (featureSwitch) featureSwitch.disabled = true;
    });
    panel.querySelector('#jbReservationRescueClose').addEventListener('click', () => {
      panel.hidden = true;
      toggle.hidden = false;
      stopRescueListeners();
      detail.replaceChildren(node('p', '', 'Selecciona una solicitud para ver los detalles.'));
      setStatus('');
    });
    panel.addEventListener('click', event => {
      if (event.target === panel) panel.querySelector('#jbReservationRescueClose').click();
    });
    if (featureSwitch) {
      featureSwitch.addEventListener('change', async () => {
        featureSwitch.disabled = true;
        try {
          await db.ref('reservation_rescue/enabled').set(featureSwitch.checked);
          setStatus(`Sistema de rescate ${featureSwitch.checked ? 'activado' : 'desactivado'}.`);
        } catch (error) {
          setStatus('No se pudo cambiar el interruptor. Revisa la sesión y vuelve a intentar.', true);
        } finally {
          featureSwitch.disabled = false;
        }
      });
    }
  }

  async function compressSquare(file) {
    if (!file || !/^image\/(jpeg|png|webp|gif)$/.test(file.type)) {
      throw new Error('Selecciona una imagen JPG, PNG, WebP o GIF.');
    }
    if (file.size > 12 * 1024 * 1024) {
      throw new Error('La imagen supera el límite de 12 MB. Elige una foto más liviana.');
    }
    const objectUrl = URL.createObjectURL(file);
    try {
      const image = new Image();
      await new Promise((resolve, reject) => {
        image.onload = resolve;
        image.onerror = () => reject(new Error('No se pudo leer la imagen.'));
        image.src = objectUrl;
      });
      const side = Math.min(image.naturalWidth, image.naturalHeight);
      const sx = Math.floor((image.naturalWidth - side) / 2);
      const sy = Math.floor((image.naturalHeight - side) / 2);
      const outputSide = Math.min(800, side);
      const canvas = document.createElement('canvas');
      canvas.width = outputSide;
      canvas.height = outputSide;
      const context = canvas.getContext('2d');
      if (!context) throw new Error('No se pudo preparar la imagen.');
      context.drawImage(image, sx, sy, side, side, 0, 0, outputSide, outputSide);
      return await new Promise((resolve, reject) => canvas.toBlob(
        blob => blob ? resolve(blob) : reject(new Error('No se pudo comprimir la imagen.')),
        'image/jpeg',
        0.78
      ));
    } finally {
      URL.revokeObjectURL(objectUrl);
    }
  }

  function attachGalleryManager() {
    if (role !== 'james') return;
    const parent = document.getElementById('jbProductsSection') ||
      document.getElementById('adminPanel') || document.querySelector('main') || document.body;
    if (!parent || document.getElementById('jbGalleryManager')) return;
    const card = node('section');
    card.id = 'jbGalleryManager';
    card.style.cssText = 'margin:18px 0;padding:18px;border:1px solid #383941;border-radius:14px;background:#17181d;color:#eee;';
    card.innerHTML = `
      <h2 style="margin:0 0 8px;color:#f1c887">Imágenes de servicios y carrusel del TV</h2>
      <p style="color:#c5c6cc;line-height:1.5">Las fotos se recortan al centro en cuadrado, se reducen a un máximo de 800 × 800 y se comprimen en JPEG. Las imágenes de servicios aparecen en reservas y en el carrusel; se permiten hasta 10 fotos adicionales.</p>
      <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(180px,1fr));gap:10px;align-items:end">
        <label>Tipo<select id="jbGalleryType"><option value="service">Imagen de un servicio</option><option value="extra">Foto adicional del carrusel</option></select></label>
        <label id="jbGalleryServiceWrap">Servicio<select id="jbGalleryService"></select></label>
        <label>Imagen<input id="jbGalleryFile" type="file" accept="image/jpeg,image/png,image/webp,image/gif"></label>
        <label id="jbGalleryNameWrap" hidden>Nombre de la foto<input id="jbGalleryName" maxlength="100" placeholder="Ej. Corte clásico"></label>
        <button id="jbGalleryUpload" type="button" style="min-height:42px;padding:9px 14px;border:0;border-radius:8px;background:#e4a64f;color:#21180a;font-weight:800">Subir imagen</button>
      </div>
      <p id="jbGalleryStatus" role="status" aria-live="polite" style="min-height:1.4em;color:#f1c887"></p>
      <div id="jbGalleryList" style="display:grid;grid-template-columns:repeat(auto-fill,minmax(180px,1fr));gap:10px"></div>`;
    parent.appendChild(card);
    card.querySelectorAll('label').forEach(label => {
      label.style.cssText = 'display:flex;flex-direction:column;gap:5px;color:#ddd;font-size:.86rem;';
      label.querySelector('input,select')?.setAttribute('style', 'min-height:40px;padding:8px 10px;border-radius:8px;border:1px solid #56565c;background:#111216;color:#fff;font:inherit;');
    });
    const serviceSelect = card.querySelector('#jbGalleryService');
    SERVICES.forEach(name => {
      const option = node('option', '', name);
      option.value = serviceKey(name);
      option.dataset.name = name;
      serviceSelect.appendChild(option);
    });
    const type = card.querySelector('#jbGalleryType');
    const serviceWrap = card.querySelector('#jbGalleryServiceWrap');
    const nameWrap = card.querySelector('#jbGalleryNameWrap');
    type.addEventListener('change', () => {
      serviceWrap.hidden = type.value !== 'service';
      nameWrap.hidden = type.value !== 'extra';
    });
    card.querySelector('#jbGalleryUpload').addEventListener('click', () => void uploadGalleryImage(card));
    const galleryRef = db.ref('media_gallery');
    const galleryHandler = snapshot => {
      galleryState = snapshot.val() || { services: {}, extras: {} };
      renderGalleryList(card.querySelector('#jbGalleryList'));
    };
    galleryRef.on('value', galleryHandler, error => showError(card.querySelector('#jbGalleryStatus'), error, 'No se pudo cargar la galería'));
    featureListeners.push({ reference: galleryRef, event: 'value', handler: galleryHandler });
  }

  async function uploadCloudinaryImage(file) {
    const blob = await compressSquare(file);
    const data = new FormData();
    data.append('file', blob, 'barbershop-gallery.jpg');
    data.append('upload_preset', UPLOAD_PRESET);
    data.append('folder', 'barbershop-gallery');
    const response = await fetch(`https://api.cloudinary.com/v1_1/${CLOUD_NAME}/image/upload`, {
      method: 'POST',
      body: data
    });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error && result.error.message || `Cloudinary respondió ${response.status}.`);
    const imageUrl = String(result.secure_url || '');
    const publicId = String(result.public_id || '');
    if (!imageUrl.startsWith(`https://res.cloudinary.com/${CLOUD_NAME}/image/upload/`) ||
        !publicId.startsWith('barbershop-gallery/')) {
      throw new Error('El preset actual no permitió guardar en la carpeta barbershop-gallery. Ajusta el preset unsigned antes de subir.');
    }
    return { imageUrl, publicId };
  }

  async function saveGalleryImage(path, previousImage, file, name) {
    const uploaded = await uploadCloudinaryImage(file);
    const record = {
      name,
      imageUrl: uploaded.imageUrl,
      publicId: uploaded.publicId,
      updatedAt: firebase.database.ServerValue.TIMESTAMP
    };
    try {
      await db.ref(path).set(record);
    } catch (error) {
      try {
        await deleteCloudinaryAsset(uploaded);
      } catch (cleanupError) {
        console.error('No se pudo limpiar la imagen que falló al guardar en Firebase:', cleanupError);
        throw new Error(`${error.message} La imagen nueva quedó en Cloudinary y requiere limpieza manual.`);
      }
      throw error;
    }

    const previousIds = [...new Set([
      previousImage && previousImage.publicId,
      ...(Array.isArray(previousImage && previousImage.orphanedPublicIds)
        ? previousImage.orphanedPublicIds
        : [])
    ].filter(publicId => publicId && publicId !== uploaded.publicId))];
    const orphanedPublicIds = [];
    for (const publicId of previousIds) {
      try {
        await deleteCloudinaryAsset({ publicId });
      } catch (error) {
        console.error('No se pudo liberar una imagen previa de Cloudinary:', error);
        orphanedPublicIds.push(publicId);
      }
    }
    if (orphanedPublicIds.length) {
      await db.ref(path).update({ orphanedPublicIds });
    }
    return { cleanupPending: orphanedPublicIds.length > 0 };
  }

  async function uploadGalleryImage(card) {
    const status = card.querySelector('#jbGalleryStatus');
    const fileInput = card.querySelector('#jbGalleryFile');
    const file = fileInput.files[0];
    const type = card.querySelector('#jbGalleryType').value;
    const option = card.querySelector('#jbGalleryService').selectedOptions[0];
    const serviceName = option && option.dataset.name;
    const extraName = String(card.querySelector('#jbGalleryName').value || '').trim();
    if (!file) {
      status.textContent = 'Selecciona una imagen antes de subirla.';
      return;
    }
    if (type === 'service' && !option) {
      status.textContent = 'Selecciona el servicio al que pertenece esta imagen.';
      return;
    }
    if (type === 'extra' && Object.keys(galleryState.extras || {}).length >= 10) {
      status.textContent = 'El carrusel ya tiene 10 imágenes adicionales. Elimina una antes de agregar otra.';
      return;
    }
    const button = card.querySelector('#jbGalleryUpload');
    button.disabled = true;
    status.textContent = 'Comprimiendo y subiendo a Cloudinary…';
    try {
      let path;
      let previousImage = null;
      let name;
      if (type === 'service') {
        path = `media_gallery/services/${option.value}`;
        previousImage = galleryState.services && galleryState.services[option.value];
        name = serviceName;
      } else {
        if (extraName.length > 100) throw new Error('El nombre de la foto no puede superar 100 caracteres.');
        const extras = galleryState.extras || {};
        const slot = Array.from({ length: 10 }, (_, index) => String(index))
          .find(key => !Object.prototype.hasOwnProperty.call(extras, key));
        if (slot === undefined) throw new Error('El carrusel ya tiene 10 imágenes adicionales. Elimina una antes de agregar otra.');
        path = `media_gallery/extras/${slot}`;
        previousImage = extras[slot] || null;
        name = extraName || file.name.replace(/\.[^.]+$/, '').slice(0, 100);
      }
      const result = await saveGalleryImage(path, previousImage, file, name);
      fileInput.value = '';
      card.querySelector('#jbGalleryName').value = '';
      status.textContent = result.cleanupPending
        ? 'Imagen nueva guardada; hay fotos anteriores pendientes de eliminar en Cloudinary.'
        : 'Imagen comprimida y guardada. La TV y el selector de servicios la cargarán desde Firebase.';
    } catch (error) {
      showError(status, error, 'No se pudo subir la imagen');
    } finally {
      button.disabled = false;
    }
  }

  function renderGalleryList(container) {
    if (!container) return;
    container.replaceChildren();
    const entries = [
      ...Object.entries(galleryState.services || {}).map(([key, image]) => ({
        key, image, kind: 'service', path: `media_gallery/services/${key}`
      })),
      ...Object.entries(galleryState.extras || {}).map(([key, image]) => ({
        key, image, kind: 'extra', path: `media_gallery/extras/${key}`
      }))
    ];
    if (!entries.length) {
      container.appendChild(node('p', '', 'Todavía no hay fotos en el carrusel.'));
      return;
    }
    entries.forEach(({ image, kind, path }) => {
      const card = node('article');
      card.style.cssText = 'padding:9px;border:1px solid #34353b;border-radius:10px;background:#111216;';
      const preview = node('img');
      preview.src = image.imageUrl;
      preview.alt = image.name || 'Imagen de galería';
      preview.loading = 'lazy';
      preview.style.cssText = 'width:100%;aspect-ratio:1;object-fit:cover;border-radius:7px;';
      const title = node('p', '', `${kind === 'service' ? 'Servicio' : 'Adicional'} · ${image.name || 'Sin nombre'}`);
      title.style.cssText = 'margin:7px 0;font-size:.82rem;';
      if (Array.isArray(image.orphanedPublicIds) && image.orphanedPublicIds.length) {
        const cleanup = node('p', '', `${image.orphanedPublicIds.length} imagen(es) anterior(es) pendientes de liberar.`);
        cleanup.style.cssText = 'margin:0 0 7px;color:#f1c887;font-size:.78rem;';
        card.appendChild(cleanup);
      }
      const actions = node('div');
      actions.style.cssText = 'display:grid;gap:6px;margin-top:8px;';
      const replace = node('button', '', 'Cambiar imagen');
      replace.type = 'button';
      replace.style.cssText = 'width:100%;padding:8px;border:1px solid #746035;border-radius:7px;background:#2c261a;color:#ffe1a3;';
      replace.addEventListener('click', () => {
        const input = document.createElement('input');
        input.type = 'file';
        input.accept = 'image/jpeg,image/png,image/webp,image/gif';
        input.addEventListener('change', () => {
          if (input.files && input.files[0]) void replaceGalleryImage(path, image, input.files[0], replace);
        }, { once: true });
        input.click();
      });
      actions.appendChild(replace);
      if (kind === 'extra') {
        const nameInput = node('input');
        nameInput.type = 'text';
        nameInput.maxLength = 100;
        nameInput.value = image.name || '';
        nameInput.setAttribute('aria-label', `Nombre de ${image.name || 'foto adicional'}`);
        nameInput.style.cssText = 'width:100%;padding:8px;border:1px solid #56565c;border-radius:7px;background:#111216;color:#fff;';
        const saveName = node('button', '', 'Guardar nombre');
        saveName.type = 'button';
        saveName.style.cssText = 'width:100%;padding:8px;border:1px solid #56565c;border-radius:7px;background:#25262c;color:#eee;';
        saveName.addEventListener('click', () => void renameGalleryImage(path, nameInput.value));
        actions.append(nameInput, saveName);
      }
      const remove = node('button', '', 'Eliminar del carrusel');
      remove.type = 'button';
      remove.style.cssText = 'width:100%;padding:8px;border:1px solid #9a3c42;border-radius:7px;background:#381d20;color:#ffd9dc;';
      remove.addEventListener('click', () => void deleteGalleryImage(path, image));
      actions.appendChild(remove);
      card.append(preview, title, actions);
      container.appendChild(card);
    });
  }

  async function replaceGalleryImage(path, image, file, button) {
    const status = document.getElementById('jbGalleryStatus');
    if (button) button.disabled = true;
    if (status) status.textContent = 'Comprimiendo y cambiando imagen…';
    try {
      const result = await saveGalleryImage(path, image, file, image.name || 'Estilo destacado');
      if (status) {
        status.textContent = result.cleanupPending
          ? 'Imagen cambiada; hay fotos anteriores pendientes de eliminar en Cloudinary.'
          : 'Imagen cambiada y actualizada en la TV.';
      }
    } catch (error) {
      showError(status, error, 'No se pudo cambiar la imagen');
    } finally {
      if (button) button.disabled = false;
    }
  }

  async function renameGalleryImage(path, value) {
    const name = String(value || '').trim();
    const status = document.getElementById('jbGalleryStatus');
    if (!name || name.length > 100) {
      if (status) status.textContent = 'Escribe un nombre de hasta 100 caracteres.';
      return;
    }
    try {
      await db.ref(path).update({
        name,
        updatedAt: firebase.database.ServerValue.TIMESTAMP
      });
      if (status) status.textContent = 'Nombre actualizado y sincronizado con la TV.';
    } catch (error) {
      showError(status, error, 'No se pudo cambiar el nombre');
    }
  }

  async function deleteGalleryImage(path, image) {
    const confirmText = image.publicId
      ? `¿Eliminar "${image.name || 'esta imagen'}" de Cloudinary y del carrusel?`
      : `No se encontró el identificador de Cloudinary. ¿Quitar "${image.name || 'esta imagen'}" del carrusel?`;
    if (!window.confirm(confirmText)) return;
    const status = document.getElementById('jbGalleryStatus');
    try {
      const failedIds = [];
      for (const publicId of Array.isArray(image.orphanedPublicIds) ? image.orphanedPublicIds : []) {
        try {
          await deleteCloudinaryAsset({ publicId });
        } catch (error) {
          console.error('No se pudo eliminar una imagen anterior de Cloudinary:', error);
          failedIds.push(publicId);
        }
      }
      if (failedIds.length) {
        await db.ref(path).update({ orphanedPublicIds: failedIds });
        throw new Error('No se pudieron liberar las imágenes anteriores; el registro se conservó para intentarlo de nuevo.');
      }
      if (image.publicId) await deleteCloudinaryAsset(image);
      await db.ref(path).remove();
      if (status) status.textContent = image.publicId
        ? 'Imagen eliminada de Cloudinary y Firebase.'
        : 'Imagen retirada del carrusel; no se pudo borrar el archivo original de Cloudinary.';
    } catch (error) {
      showError(status, error, 'No se pudo eliminar la imagen');
    }
  }

  async function deleteCloudinaryAsset(image) {
    const token = await user.getIdToken();
    const response = await fetch('/api/cloudinary-delete', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ publicId: image.publicId, apiKey: firebase.app().options.apiKey })
    });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || `El servidor respondió ${response.status}.`);
  }

  function startRealtimePanels() {
    if (!['alberto', 'james'].includes(role)) return;
    const scheduleRef = db.ref('barber_payments/schedule');
    const scheduleHandler = snapshot => {
      schedule = snapshot.val() || null;
      const form = document.querySelector('#jbWeeklyPaymentPanel form');
      if (form && schedule && document.activeElement?.tagName !== 'INPUT') {
        form.querySelector('#jbWeeklyAmount').value = schedule.amount || '';
        form.querySelector('#jbWeeklyWeekday').value = String(Number.isInteger(schedule.weekday) ? schedule.weekday : 4);
        form.querySelector('#jbWeeklyGrace').value = String(Number.isInteger(schedule.graceDays) ? schedule.graceDays : 1);
        form.querySelector('#jbWeeklyFirstDue').value = schedule.nextDueDate || '';
      } else if (form && !schedule) {
        form.querySelector('#jbWeeklyWeekday').value = '4';
        form.querySelector('#jbWeeklyFirstDue').value = nextWeekday(todayChile(), 4, false);
      }
      renderPaymentState();
    };
    scheduleRef.on('value', scheduleHandler, error => showError(document.getElementById('jbWeeklyPaymentStatus'), error, 'No se pudo leer el calendario'));
    featureListeners.push({ reference: scheduleRef, event: 'value', handler: scheduleHandler });
    const requestRef = db.ref('barber_payments/request/current');
    const requestHandler = snapshot => {
      paymentRequest = snapshot.val() || null;
      paymentRequestLoaded = true;
      renderPaymentState();
    };
    requestRef.on('value', requestHandler, error => showError(document.getElementById('jbWeeklyPaymentStatus'), error, 'No se pudo leer la solicitud'));
    featureListeners.push({ reference: requestRef, event: 'value', handler: requestHandler });
  }

  function initialize(currentUser) {
    user = currentUser;
    role = determineRole(currentUser);
    if (!role) {
      console.error('Cuenta sin permiso para las funciones privadas de barbería:', currentUser.email);
      return;
    }
    attachPaymentPanel();
    attachChat();
    listenForUrgentCustomerChats();
    attachGalleryManager();
    startRealtimePanels();
    stopIdleDisconnect = startIdleDisconnect();
    startReservationAlerts();
  }

  if (!db || !auth) {
    console.error('No se pudo iniciar el módulo de equipo: Firebase no está inicializado.');
    return;
  }
  auth.onAuthStateChanged(currentUser => {
    if (!currentUser) {
      stopFeatureListeners();
      window.BarbershopAndroid?.cerrarSesionNativa?.();
      delete window.jbAbrirChatEquipo;
      delete window.jbSesionNativaCambio;
      delete window.jbNativeLoginError;
      delete window.jbSilenciarChatEquipoPorCincoMinutos;
      user = null;
      role = '';
      return;
    }
    if (user && user.uid === currentUser.uid) return;
    stopFeatureListeners();
    initialize(currentUser);
  }, error => console.error('No se pudo comprobar el usuario del panel:', error));
})();
