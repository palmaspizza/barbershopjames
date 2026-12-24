// Ofrece el recordatorio Web Push al cliente justo después de confirmar su reserva.
(function () {
  const client = window.JBBookingClient;
  if (!client || typeof client.createReservation !== 'function' || window.JB_TV) return;

  const supported = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
  const isIOS = () => /iPhone|iPad|iPod/i.test(navigator.userAgent) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const installed = () => navigator.standalone === true || matchMedia('(display-mode: standalone)').matches;

  const keyBytes = value => {
    const padded = value.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - value.length % 4) % 4);
    return Uint8Array.from(atob(padded), c => c.charCodeAt(0));
  };

  async function subscribe(reservation) {
    const auth = window.JB_BOOKING_AUTH || window.firebase.auth();
    const config = await (await fetch('/api/push-subscriptions', { cache: 'no-store' })).json();
    if (!config.publicKey) throw new Error('push_not_configured');
    await navigator.serviceWorker.register('/sw-recordatorios.js', { scope: '/' });
    const registration = await navigator.serviceWorker.ready;
    const key = keyBytes(config.publicKey);
    let subscription = await registration.pushManager.getSubscription();
    if (subscription) {
      const current = new Uint8Array(subscription.options.applicationServerKey || []);
      if (current.length !== key.length || !current.every((b, i) => b === key[i])) {
        await subscription.unsubscribe();
        subscription = null;
      }
    }
    if (!subscription) {
      subscription = await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
    }
    const response = await fetch('/api/push-subscriptions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'subscribe',
        idToken: await auth.currentUser.getIdToken(),
        barber: reservation.barber,
        reservationId: reservation.reservationId,
        subscription: subscription.toJSON()
      })
    });
    if (!response.ok) throw new Error('HTTP ' + response.status);
  }

  function card(message, actionLabel, action) {
    document.getElementById('jbAvisoPush')?.remove();
    const box = document.createElement('div');
    box.id = 'jbAvisoPush';
    box.setAttribute('role', 'dialog');
    box.style.cssText = 'position:fixed;left:12px;right:12px;bottom:calc(12px + env(safe-area-inset-bottom,0px));' +
      'max-width:420px;margin:0 auto;z-index:2147483000;background:#151310;color:#fff;border:2px solid #d9b868;' +
      'border-radius:20px;padding:18px;font:600 17px/1.4 system-ui,sans-serif;text-align:center;box-shadow:0 8px 30px #000a';
    const text = document.createElement('p');
    text.textContent = message;
    text.style.margin = '0 0 12px';
    box.append(text);
    const button = (label, primary, onClick) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = label;
      b.style.cssText = 'display:block;width:100%;min-height:52px;margin-top:8px;border-radius:999px;cursor:pointer;' +
        'font:800 17px system-ui,sans-serif;' + (primary
          ? 'background:#d9b868;color:#171106;border:0' : 'background:transparent;color:#fff;border:1px solid #6b6252');
      b.onclick = () => onClick(b);
      box.append(b);
    };
    if (action) button(actionLabel, true, action);
    button(action ? 'Ahora no' : 'Entendido', false, () => box.remove());
    document.body.append(box);
  }

  async function offer(reservation) {
    if (isIOS() && !installed()) {
      card('Para recibir el recordatorio en iPhone: toca Compartir, luego «Añadir a pantalla de inicio» y reserva desde ese icono.');
      return;
    }
    if (!supported() || Notification.permission === 'denied') return;
    if (Notification.permission === 'granted') { await subscribe(reservation); return; }
    card('¿Quieres que te avisemos 3 horas antes de tu hora?', 'Sí, avisarme', async button => {
      button.disabled = true;
      try {
        if (await Notification.requestPermission() !== 'granted') {
          document.getElementById('jbAvisoPush')?.remove();
          return;
        }
        await subscribe(reservation);
        card('Listo, te avisaremos en este dispositivo.');
      } catch (error) {
        console.warn('No se pudo activar el recordatorio:', error);
        card('Tu hora está reservada, pero no se pudo activar el aviso.');
      }
    });
  }

  // El cliente original está congelado: se reemplaza por una copia.
  const create = client.createReservation;
  window.JBBookingClient = Object.assign({}, client, { createReservation: async function (...args) {
    const result = await create.apply(client, args);
    // El aviso nunca debe afectar a la reserva.
    if (result && result.reservationId && result.barber) {
      setTimeout(() => offer(result).catch(error => console.warn('Recordatorio no disponible:', error)), 800);
    }
    return result;
  } });
})();
