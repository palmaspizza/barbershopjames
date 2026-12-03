const { timingSafeEqual } = require('node:crypto');

const ALLOWED_ORIGINS = new Set([
  'https://barberiajames.cl',
  'https://www.barberiajames.cl',
  'https://barbershopjames.netlify.app'
]);

function response(statusCode, body) {
  return {
    statusCode,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store'
    },
    body: JSON.stringify(body)
  };
}

function cleanText(value, maxLength, fallback) {
  const text = String(value || '').trim().replace(/[\u0000-\u001f\u007f]/g, ' ');
  return text.slice(0, maxLength) || fallback;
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

exports.handler = async event => {
  if (event.httpMethod !== 'POST') return response(405, { error: 'Method not allowed.' });

  const requestHeaders = event.headers || {};
  const origin = requestHeaders.origin || requestHeaders.Origin;
  if (!ALLOWED_ORIGINS.has(origin)) return response(403, { error: 'Origin not allowed.' });

  let payload;
  try {
    payload = JSON.parse(event.body || '{}');
  } catch {
    return response(400, { error: 'Invalid JSON payload.' });
  }

  const reservation = payload && payload.reservation;
  const action = payload && payload.action;
  if (!reservation || typeof reservation !== 'object' || !['tomada', 'cancelada'].includes(action)) {
    return response(400, { error: 'Invalid reservation notification.' });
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
  if (!fechaValida || !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(hora) ||
      !nombre || !servicios) {
    return response(400, { error: 'Reservation details are incomplete or invalid.' });
  }

  const barberValue = String(reservation.barbero || '').trim().toLowerCase();
  if (barberValue && !['alberto', 'james'].includes(barberValue)) {
    return response(400, { error: 'Unknown barber for reservation notification.' });
  }
  const barber = barberValue === 'alberto' ? 'Alberto' : 'James';
  const jamesTopic = process.env.NTFY_TOPIC_JAMES || 'james-barber-shop-2026';
  const albertoTopic = process.env.NTFY_TOPIC_ALBERTO;
  if (barber === 'Alberto' &&
      (!albertoTopic || !/^[A-Za-z0-9_-]{32,128}$/.test(albertoTopic) || albertoTopic === jamesTopic)) {
    return response(503, { error: 'Alberto ntfy channel is not configured.' });
  }
  if (barber === 'Alberto' && action === 'tomada') {
    const expectedToken = Buffer.from(process.env.JB_ALBERTO_QR_TOKEN || '');
    const suppliedToken = Buffer.from(String(payload.qrToken || ''));
    if (!expectedToken.length) {
      return response(503, { error: 'Alberto QR verification is not configured.' });
    }
    if (expectedToken.length !== suppliedToken.length || !timingSafeEqual(expectedToken, suppliedToken)) {
      return response(403, { error: 'Alberto reservations require a valid QR access token.' });
    }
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
    '🔒 Panel de administración: https://barbershopjames.netlify.app/admin'
  ].join('\n');
  const title = `${actionLabel} - ${barber}`;
  const topics = barber === 'Alberto' ? [jamesTopic, albertoTopic] : [jamesTopic];
  const results = await Promise.allSettled(
    topics.map(topic => sendNtfy(topic, title, message, whatsapp.url))
  );
  const failures = results.filter(result => result.status === 'rejected');
  if (failures.length) {
    console.error('One or more ntfy notifications failed:', failures.map(result => result.reason));
    return response(502, { error: 'One or more ntfy notifications could not be delivered.' });
  }

  return response(200, { ok: true });
};
