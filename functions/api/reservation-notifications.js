import { buildReservationNotification } from './reservation-notification-message.mjs';
import { database } from './mi-reserva.js';
import { assertLocalFirebaseEmulators } from './firebase-emulator.js';

const ALBERTO_QR_HASH = 'e7d93963160a2c4485e50fc49ba9b3bfd2f64b83b6fbda55d788c235b7e02113';
const DEFAULT_FIREBASE_DATABASE_URL = 'https://jeisonstyle-1530f-default-rtdb.firebaseio.com';
const NTFY_TOPIC_JAMES = 'james-barber-shop-2026';
const NTFY_TOPIC_ALBERTO = 'alberto-james-barber-shop-2026';

function reservationRequest(env, collection, reservationId, idToken = '') {
  const emulatorHost = String(env.FIREBASE_DATABASE_EMULATOR_HOST || '').trim();
  if (emulatorHost) {
    const projectId = String(env.FIREBASE_EMULATOR_PROJECT_ID || '').trim();
    if (!/^(127\.0\.0\.1|localhost):9000$/.test(emulatorHost) ||
        !/^demo-[A-Za-z0-9-]+$/.test(projectId)) {
      throw new Error('Local Database emulation requires loopback and a demo-* project.');
    }
    const url = new URL(
      `http://${emulatorHost}/${collection}/${encodeURIComponent(reservationId)}.json`
    );
    url.searchParams.set('ns', `${projectId}-default-rtdb`);
    return { url, headers: { Authorization: 'Bearer owner' } };
  }
  const databaseUrl = (String(env.FIREBASE_DATABASE_URL || '').trim() ||
    DEFAULT_FIREBASE_DATABASE_URL).replace(/\/+$/, '');
  const url = new URL(
    `${databaseUrl}/${collection}/${encodeURIComponent(reservationId)}.json`
  );
  if (idToken) url.searchParams.set('auth', idToken);
  return { url, headers: {} };
}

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

async function hasMatchingSavedReservation(reservation, env, requiredOrigin = '', idToken = '') {
  const reservationId = String(reservation.reservaId || '').trim();
  if (!/^[A-Za-z0-9_-]{8,128}$/.test(reservationId)) return false;

  const barber = String(reservation.barbero || '').trim().toLowerCase();
  const reservationCollection = barber === 'alberto' ? 'reservasalberto' : 'reservas';
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 10000);
  try {
    // Las reglas exigen sesión para leer reservas: se usa el token de quien hace la acción.
    const databaseRequest = reservationRequest(env, reservationCollection, reservationId, idToken);
    const response = await fetch(databaseRequest.url, {
      headers: databaseRequest.headers,
      signal: controller.signal,
      cache: 'no-store'
    });
    if (!response.ok) throw new Error(`Firebase responded with HTTP ${response.status}`);
    const savedReservation = await response.json();
    if (!savedReservation || typeof savedReservation !== 'object' || Array.isArray(savedReservation)) return false;
    return (!requiredOrigin || savedReservation.origen === requiredOrigin) &&
      String(savedReservation.barbero || 'james').trim().toLowerCase() ===
        String(reservation.barbero || 'james').trim().toLowerCase() &&
      ['fecha', 'hora', 'nombre', 'servicios', 'telefono'].every(field =>
        String(savedReservation[field] ?? '') === String(reservation[field] ?? '')
      ) &&
      // Las reservas del chat no guardan "total": solo se compara si existe.
      (savedReservation.total == null ||
        String(savedReservation.total) === String(reservation.total ?? ''));
  } finally {
    clearTimeout(timeout);
  }
}

// Completa datos que el navegador puede no traer (teléfono, regalo, quién canceló).
async function readSavedDetails(reservation, barber, env, idToken) {
  const id = String(reservation.reservaId || '').trim();
  if (!idToken || !/^[A-Za-z0-9_-]{8,128}$/.test(id)) return {};
  const activeCollection = barber === 'Alberto' ? 'reservasalberto' : 'reservas';
  const archiveCollection = barber === 'Alberto'
    ? 'reservas_archivadas_alberto'
    : 'reservas_archivadas';
  try {
    let saved = null;
    for (const collection of [archiveCollection, activeCollection]) {
      const databaseRequest = reservationRequest(env, collection, id, idToken);
      const response = await fetch(databaseRequest.url, {
        headers: databaseRequest.headers,
        signal: AbortSignal.timeout(5000),
        cache: 'no-store'
      });
      if (response.ok) {
        saved = await response.json();
        if (saved) break;
      }
    }
    if (!saved) return {};
    return Object.fromEntries([
      'nombre', 'telefono', 'servicios', 'promocion', 'archiveReason', 'cancellationReason'
    ]
      .filter(field => saved[field]).map(field => [field, saved[field]]));
  } catch (error) {
    console.error('Could not read reservation details for the notification:', error);
    return {};
  }
}

async function publishNtfy(topic, title, message, actionUrl, token, priority) {
  const headers = {
    Title: title,
    Priority: priority,
    Tags: 'calendar,scissors'
  };
  if (actionUrl) headers.Click = new URL(actionUrl).href;
  if (token) headers.Authorization = `Bearer ${token}`;

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 10000);
  try {
    const result = await fetch(`https://ntfy.sh/${encodeURIComponent(topic)}`, {
      method: 'POST',
      headers,
      body: message,
      signal: controller.signal
    });
    if (!result.ok) {
      const error = new Error(`ntfy responded with HTTP ${result.status}`);
      error.status = result.status;
      throw error;
    }
  } finally {
    clearTimeout(timeout);
  }
}

// Reintenta solo cuando ntfy rechazó el mensaje (429 o 5xx), para no duplicar avisos.
async function sendNtfy(topic, title, message, actionUrl, token, priority) {
  const waits = [1500, 4000];
  for (let attempt = 0; ; attempt++) {
    try {
      return await publishNtfy(topic, title, message, actionUrl, token, priority);
    } catch (error) {
      const retry = error.status === 429 || error.status >= 500;
      if (!retry || attempt >= waits.length) throw error;
      await new Promise(resolve => setTimeout(resolve, waits[attempt]));
    }
  }
}

export async function onRequestPost({ request, env }) {
  try {
    assertLocalFirebaseEmulators(request, env);
  } catch (error) {
    return jsonResponse(503, { error: 'local_emulator_required' });
  }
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
      !['tomada', 'reagendada', 'cancelada'].includes(action)) {
    return jsonResponse(400, { error: 'Invalid reservation notification.' });
  }

  const fecha = String(reservation.fecha || '');
  const hora = String(reservation.hora || '').slice(0, 5);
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
  const notificationReservation = {
    ...reservation,
    barbero: barber,
    nombre,
    servicios,
    fecha,
    hora,
    telefono: cleanText(reservation.telefono, 40, ''),
    total: cleanText(reservation.total, 60, 'No informado')
  };
  const isTvKioskReservation = String(reservation.origen || '').trim().toLowerCase() === 'meson';
  let validAlbertoQrToken = false;
  if (action === 'tomada' && barber === 'Alberto' && !isTvKioskReservation) {
    try {
      validAlbertoQrToken = await hasValidAlbertoToken(String(payload.qrToken || ''));
    } catch (error) {
      console.error('Could not validate the Alberto QR token; checking the saved reservation instead:', error);
    }
  }
  if (action === 'tomada' &&
      (isTvKioskReservation || (barber === 'Alberto' && !validAlbertoQrToken))) {
    let matchesSavedReservation = false;
    try {
      matchesSavedReservation = await hasMatchingSavedReservation(
        notificationReservation,
        env,
        isTvKioskReservation ? 'meson' : '',
        String(payload.idToken || '')
      );
    } catch (error) {
      console.error('Could not verify the saved reservation before notifying:', error);
      return jsonResponse(503, { error: 'Could not verify the saved reservation.' });
    }
    if (isTvKioskReservation && !matchesSavedReservation) {
      return jsonResponse(403, { error: 'The TV kiosk reservation could not be verified.' });
    }
    if (barber === 'Alberto' && !isTvKioskReservation &&
        !validAlbertoQrToken && !matchesSavedReservation) {
      return jsonResponse(403, { error: 'The Alberto reservation could not be verified.' });
    }
  }
  if (action === 'reagendada') {
    let matchesSavedReservation = false;
    try {
      matchesSavedReservation = await hasMatchingSavedReservation(
        notificationReservation, env, '', String(payload.idToken || ''));
    } catch (error) {
      console.error('Could not verify the saved reservation before notifying:', error);
      return jsonResponse(503, { error: 'Could not verify the saved reservation.' });
    }
    if (!matchesSavedReservation) {
      return jsonResponse(403, { error: 'The rescheduled reservation could not be verified.' });
    }
  }

  // Una cancelación solo se avisa si la base confirma que esa reserva fue cancelada.
  let marker = '';
  let db;
  if (action === 'cancelada') {
    const id = String(reservation.reservaId || reservation.id || '');
    if (!/^[A-Za-z0-9_-]{8,128}$/.test(id)) return jsonResponse(400, { error: 'Missing reservation id.' });
    let saved;
    let alreadySent;
    try {
      db = await database(env);
      marker = `notified_cancel/${barber}_${id}`;
      const archivePath = barber === 'Alberto'
        ? `reservas_archivadas_alberto/${id}`
        : `reservas_archivadas/${id}`;
      const activePath = `${barber === 'Alberto' ? 'reservasalberto' : 'reservas'}/${id}`;
      saved = await db(archivePath) || await db(activePath);
      alreadySent = await db(marker);
    } catch (error) {
      console.error('Could not verify the cancellation:', error);
      return jsonResponse(503, { error: 'Could not verify the cancellation.' });
    }
    const cancelled = saved && (saved.archivedAt || /^cancelad/i.test(String(saved.estado || '')));
    if (!cancelled || saved.fecha !== fecha || String(saved.hora || '').slice(0, 5) !== hora) {
      return jsonResponse(403, { error: 'The cancellation could not be verified.' });
    }
    if (alreadySent) return jsonResponse(200, { ok: true, duplicate: true });
    // El aviso se arma con los datos guardados, no con los que envía el navegador.
    for (const field of ['nombre', 'telefono', 'servicios', 'total']) {
      if (saved[field] !== undefined) notificationReservation[field] = cleanText(saved[field], 500, '');
    }
  }

  const actionLabel = action === 'tomada'
    ? 'Nueva reserva'
    : action === 'reagendada' ? 'Reserva reagendada' : 'Reserva cancelada';
  const details = await readSavedDetails(
    notificationReservation, barber, env, String(payload.idToken || ''));
  const notification = buildReservationNotification(action, barber, { ...notificationReservation, ...details });
  // Prioridad alta solo para cambios de horas de hoy, para no saturar.
  const today = new Date().toLocaleDateString('sv-SE', { timeZone: 'America/Santiago' });
  const priority = action !== 'tomada' && fecha === today ? 'high' : 'default';
  const title = `${actionLabel} - ${barber}`;
  if (String(env.FIREBASE_DATABASE_EMULATOR_HOST || '').trim()) {
    if (marker && db) await db(marker, 'PUT', Date.now());
    return jsonResponse(200, { ok: true, delivery: 'suppressed_in_emulator' });
  }
  const topics = [barber === 'Alberto' ? NTFY_TOPIC_ALBERTO : NTFY_TOPIC_JAMES];
  const results = await Promise.allSettled(
    topics.map(topic => sendNtfy(topic, title, notification.message, notification.whatsappClickUrl,
      String(env.NTFY_TOKEN || '').trim(), priority))
  );
  const failures = results.flatMap((result, index) => {
    if (result.status !== 'rejected') return [];
    const error = result.reason;
    return [{
      topic: topics[index],
      status: Number.isInteger(error && error.status) ? error.status : null,
      code: error && error.name === 'AbortError' ? 'timeout' : error && error.status ? 'http_error' : 'network_error'
    }];
  });
  if (failures.length) {
    console.error('One or more ntfy notifications failed:', failures);
    return jsonResponse(502, {
      error: 'One or more ntfy notifications could not be delivered.',
      failedTopics: failures
    });
  }

  if (marker) await db(marker, 'PUT', Date.now()).catch(error => console.error('Marker not saved:', error));
  return jsonResponse(200, { ok: true });
}
