const ALBERTO_QR_HASH = 'e7d93963160a2c4485e50fc49ba9b3bfd2f64b83b6fbda55d788c235b7e02113';
const DEFAULT_FIREBASE_DATABASE_URL = 'https://jeisonstyle-1530f-default-rtdb.firebaseio.com';

function jsonResponse(status, body) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Cache-Control': 'no-store',
      'Content-Type': 'application/json; charset=utf-8'
    }
  });
}

function cleanText(value, maxLength, fallback) {
  const text = String(value ?? '').trim().replace(/[\u0000-\u001f\u007f]/g, ' ');
  return text.slice(0, maxLength) || fallback;
}

async function hasValidAlbertoToken(token) {
  if (!token || token.length > 200) return false;
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token));
  const hash = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
  return hash === ALBERTO_QR_HASH;
}

async function hasMatchingTvKioskReservation(reservation, env) {
  const reservationId = String(reservation.reservaId || '').trim();
  if (!/^[A-Za-z0-9_-]{8,128}$/.test(reservationId)) return false;

  const databaseUrl = (String(env.FIREBASE_DATABASE_URL || '').trim() || DEFAULT_FIREBASE_DATABASE_URL)
    .replace(/\/+$/, '');
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 10000);
  try {
    const response = await fetch(
      `${databaseUrl}/reservas/${encodeURIComponent(reservationId)}.json`,
      { signal: controller.signal, cache: 'no-store' }
    );
    if (!response.ok) throw new Error(`Firebase responded with HTTP ${response.status}`);
    const savedReservation = await response.json();
    if (!savedReservation || typeof savedReservation !== 'object' || Array.isArray(savedReservation)) return false;
    return savedReservation.origen === 'meson' &&
      ['barbero', 'fecha', 'hora', 'nombre', 'servicios', 'telefono', 'total'].every(field =>
        String(savedReservation[field] ?? '') === String(reservation[field] ?? '')
      );
  } finally {
    clearTimeout(timeout);
  }
}

function makeWhatsappDetails(reservation, barber) {
  let phone = String(reservation.telefono || '').replace(/\D/g, '');
  if (/^9\d{8}$/.test(phone)) phone = `56${phone}`;
  if (!/^\d{8,15}$/.test(phone)) return { url: '', message: '' };

  const name = cleanText(reservation.nombre, 120, 'hola').split(/\s+/)[0];
  const message = [
    `Hola ${name}, soy ${barber} de Barbería James. Te escribo por tu reserva 💈`,
    '',
    `📅 Fecha: ${reservation.fecha}`,
    `🕐 Hora: ${reservation.hora}`,
    `✂️ Servicio: ${cleanText(reservation.servicios, 500, '—')}`,
    `💰 Total: ${cleanText(reservation.total, 80, '—')}`
  ].join('\n');

  return {
    url: `https://wa.me/${phone}?text=${encodeURIComponent(message)}`,
    message
  };
}

async function sendNtfy(topic, title, message, actionUrl) {
  const headers = {
    Title: title,
    Priority: 'high',
    Tags: 'calendar,scissors'
  };
  if (actionUrl) headers.Click = actionUrl;

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 10000);
  try {
    const result = await fetch(`https://ntfy.sh/${encodeURIComponent(topic)}`, {
      method: 'POST',
      headers,
      body: message,
      signal: controller.signal
    });
    if (!result.ok) throw new Error(`ntfy responded with HTTP ${result.status}`);
  } finally {
    clearTimeout(timeout);
  }
}

export async function onRequestPost({ request, env }) {
  const origin = request.headers.get('Origin');
  if (!origin || origin !== new URL(request.url).origin) {
    return jsonResponse(403, { error: 'Origin not allowed.' });
  }

  let payload;
  try {
    payload = await request.json();
  } catch {
    return jsonResponse(400, { error: 'Invalid JSON payload.' });
  }

  const reservation = payload && payload.reservation;
  const action = payload && payload.action;
  if (!reservation || typeof reservation !== 'object' || Array.isArray(reservation) ||
      !['tomada', 'cancelada'].includes(action)) {
    return jsonResponse(400, { error: 'Invalid reservation notification.' });
  }

  const fecha = String(reservation.fecha || '');
  const hora = String(reservation.hora || '').slice(0, 5);
  const telefonoTexto = cleanText(reservation.telefono, 32, 'No disponible');
  const nombre = cleanText(reservation.nombre, 120, '');
  const servicios = cleanText(reservation.servicios, 500, '');
  const fechaPartes = /^(\d{4})-(\d{2})-(\d{2})$/.exec(fecha);
  const fechaDate = fechaPartes
    ? new Date(Date.UTC(Number(fechaPartes[1]), Number(fechaPartes[2]) - 1, Number(fechaPartes[3])))
    : null;
  const fechaValida = Boolean(fechaDate && fechaDate.toISOString().slice(0, 10) === fecha);
  if (!fechaValida || !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(hora) || !nombre || !servicios) {
    return jsonResponse(400, { error: 'Reservation details are incomplete or invalid.' });
  }

  const barberValue = String(reservation.barbero || '').trim().toLowerCase();
  if (barberValue && !['alberto', 'james'].includes(barberValue)) {
    return jsonResponse(400, { error: 'Unknown barber for reservation notification.' });
  }
  const barber = barberValue === 'alberto' ? 'Alberto' : 'James';
  const isTvKioskReservation = String(reservation.origen || '').trim().toLowerCase() === 'meson';
  if (isTvKioskReservation && action === 'tomada') {
    let matchesSavedReservation = false;
    try {
      matchesSavedReservation = await hasMatchingTvKioskReservation(reservation, env);
    } catch (error) {
      console.error('Could not verify the saved TV kiosk reservation:', error);
      return jsonResponse(503, { error: 'Could not verify the saved TV kiosk reservation.' });
    }
    if (!matchesSavedReservation) {
      return jsonResponse(403, { error: 'The TV kiosk reservation could not be verified.' });
    }
  }
  const jamesTopic = String(env.NTFY_TOPIC_JAMES || '').trim();
  const albertoTopic = String(env.NTFY_TOPIC_ALBERTO || '').trim();
  const validTopic = topic => /^[A-Za-z0-9_-]{32,64}$/.test(topic);
  if (!validTopic(jamesTopic) || !validTopic(albertoTopic) || albertoTopic === jamesTopic) {
    return jsonResponse(503, {
      error: 'NTFY_TOPIC_JAMES and NTFY_TOPIC_ALBERTO must be distinct 32-64 character values using only letters, numbers, underscores, or hyphens.'
    });
  }
  if (barber === 'Alberto' && action === 'tomada' && !isTvKioskReservation &&
      !await hasValidAlbertoToken(String(payload.qrToken || ''))) {
    return jsonResponse(403, { error: 'Alberto reservations require a valid QR access token.' });
  }

  const actionLabel = action === 'tomada' ? 'Nueva reserva' : 'Reserva cancelada';
  const whatsapp = makeWhatsappDetails(reservation, barber);
  const message = [
    `${action === 'tomada' ? '📅' : '❌'} ${actionLabel}${barber === 'Alberto' ? ' con Alberto' : ''}`,
    `💈 Barbero: ${barber}`,
    `👤 Cliente: ${nombre}`,
    `📱 WhatsApp: ${telefonoTexto}`,
    `📅 Fecha: ${fecha}`,
    `🕐 Hora: ${hora}`,
    `✂️ Servicio: ${servicios}`,
    `💰 Total: ${cleanText(reservation.total, 80, '—')}`,
    whatsapp.message
      ? `💬 Mensaje listo para enviar por WhatsApp:\n${whatsapp.message}\n🔗 Abrir chat: ${whatsapp.url}`
      : '⚠️ No se pudo crear el enlace de WhatsApp: revisa el teléfono del cliente.',
    '🔒 Panel de administración: https://barberiajames.cl/admin'
  ].join('\n');
  const title = `${actionLabel} - ${barber}`;
  const topics = barber === 'Alberto' ? [jamesTopic, albertoTopic] : [jamesTopic];
  const results = await Promise.allSettled(
    topics.map(topic => sendNtfy(topic, title, message, whatsapp.url))
  );
  const failures = results.filter(result => result.status === 'rejected');
  if (failures.length) {
    console.error('One or more ntfy notifications failed:', failures.map(result => result.reason));
    return jsonResponse(502, { error: 'One or more ntfy notifications could not be delivered.' });
  }

  return jsonResponse(200, { ok: true });
}
