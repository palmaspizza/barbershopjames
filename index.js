import { buildPushPayload } from '@block65/webcrypto-web-push';
import { databaseRequestClient } from '../../../functions/api/mi-reserva.js';
import {
  chileWallClockToEpoch,
  isReminderDue,
  reminderDateRange,
  scheduleId
} from './schedule.js';

const BARBERS = [
  { name: 'James', path: 'reservas' },
  { name: 'Alberto', path: 'reservasalberto' }
];
const MAX_PUSH_ATTEMPTS = 2;
const MAX_SUBSCRIPTION_LOOKUPS = 6;
const MAX_STAFF_EVENTS_PER_CRON = 8;
const REMINDER_LEAD_MS = 3 * 60 * 60 * 1000;
const EVENT_LOOKBACK_MS = 10 * 60 * 1000;
const JAMES_EMAIL = 'james@palmacodes.cl';
const ALBERTO_EMAIL = 'alberto@barberiajames.cl';
const ALBERTO_UID = 'F73qJEUW4iOdpld7FsG1tfYYO4i1';
const PUSH_HOSTS = new Set([
  'fcm.googleapis.com',
  'push.services.mozilla.com',
  'updates.push.services.mozilla.com',
  'web.push.apple.com'
]);
const enc = new TextEncoder();

function activeReservation(reservation, barber) {
  return Boolean(reservation && !reservation.archivedAt &&
    !/^cancelad/i.test(String(reservation.estado || '')) &&
    String(reservation.barbero || '') === barber);
}

function reminderAlreadySent(reservation) {
  return reservation && (reservation.recordatorioEnviado === true ||
    ['enviado', 'automatico'].includes(String(reservation.recordatorioEstado || '')));
}

function latestSubscriptionEntries(subscriptions) {
  if (!subscriptions || typeof subscriptions !== 'object') return [];
  if (typeof subscriptions.endpoint === 'string') return [['active', subscriptions]];
  return Object.entries(subscriptions)
    .filter(([, subscription]) => subscription && typeof subscription.endpoint === 'string')
    .sort((left, right) =>
      Number(right[1].createdAt || 0) - Number(left[1].createdAt || 0))
    .slice(0, 1);
}

function validStaffOrigin(origin, env) {
  const allowed = String(env.ALLOWED_ORIGINS ||
    'https://barberiajames.cl,https://www.barberiajames.cl')
    .split(',').map(value => value.trim()).filter(Boolean);
  return Boolean(origin && allowed.includes(origin));
}

function jsonResponse(status, value, origin = '') {
  const headers = {
    'Cache-Control': 'no-store',
    'Content-Type': 'application/json; charset=utf-8',
    'X-Content-Type-Options': 'nosniff'
  };
  if (origin) {
    headers['Access-Control-Allow-Origin'] = origin;
    headers['Access-Control-Allow-Methods'] = 'POST, OPTIONS';
    headers['Access-Control-Allow-Headers'] = 'Authorization, Content-Type';
    headers.Vary = 'Origin';
  }
  return new Response(JSON.stringify(value), { status, headers });
}

function staffEventPayload(event, reservation, barber) {
  const messages = {
    new: 'Nueva reserva',
    rescheduled: 'Reserva reagendada',
    cancelled: 'Reserva cancelada',
    reminder: 'Recordatorio pendiente'
  };
  const name = String(reservation.nombre || reservation.nombreCliente || 'Cliente')
    .trim().split(/\s+/)[0].slice(0, 40);
  const details = [
    name,
    String(reservation.fecha || ''),
    String(reservation.hora || '').slice(0, 5),
    String(reservation.servicios || reservation.servicio || '').slice(0, 80)
  ].filter(Boolean).join(' · ');
  const reason = String(reservation.cancellationReason || '')
    .replace(/[\u0000-\u001f\u007f]+/g, ' ').trim().slice(0, 180);
  const topic = `s-${event.id.slice(-12)}-${event.key.slice(-8)}`;
  return {
    data: {
      title: messages[event.type] || 'Aviso de reserva',
      body: `${details} · ${barber}${event.type === 'cancelled' && reason ? ` · Motivo: ${reason}` : ''}`,
      url: 'https://barberiajames.cl/admin.html',
      tag: topic
    },
    options: { ttl: 86400, urgency: 'high', topic }
  };
}

function clientCancellationPayload(event) {
  const reason = String(event.reservation.cancellationReason || '')
    .replace(/[\u0000-\u001f\u007f]+/g, ' ').trim().slice(0, 180) ||
    'No se informó un motivo.';
  const time = String(event.reservation.hora || '').slice(0, 5);
  const topic = `c-${event.id.slice(-14)}-${String(event.key).slice(-8)}`;
  return {
    data: {
      title: 'Tu reserva fue cancelada',
      body: `${event.barber} canceló tu hora${time ? ` de las ${time}` : ''}. Motivo: ${reason}`,
      url: 'https://barberiajames.cl/agendar',
      tag: topic
    },
    options: { ttl: 86400, urgency: 'high', topic }
  };
}

function isBarberCancellation(event) {
  return event && event.type === 'cancelled' &&
    ['cancelada_por_james', 'cancelada_por_alberto', 'eliminada_por_admin']
      .includes(String(event.reservation && event.reservation.archiveReason || ''));
}

function safePushEndpoint(endpoint) {
  try {
    const url = new URL(endpoint);
    return url.protocol === 'https:' && !url.username && !url.password &&
      PUSH_HOSTS.has(url.hostname.toLowerCase());
  } catch {
    return false;
  }
}

async function endpointHash(endpoint) {
  const digest = await crypto.subtle.digest('SHA-256', enc.encode(endpoint));
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
}

function queryForDateRange(range) {
  return `?${new URLSearchParams({
    orderBy: '"fecha"',
    startAt: JSON.stringify(range.start),
    endAt: JSON.stringify(range.end)
  })}`;
}

function isDueReservation(reservation, barber, nowMs) {
  if (!activeReservation(reservation, barber) || reminderAlreadySent(reservation)) return false;
  const start = chileWallClockToEpoch(reservation.fecha, reservation.hora);
  return start !== null && isReminderDue(start, nowMs);
}

async function claimEndpoint(dbRequest, path, nowMs) {
  const existing = await dbRequest(
    path,
    'GET',
    undefined,
    '',
    { 'X-Firebase-ETag': 'true' }
  );
  if (existing.value !== null) return false;
  const claim = await dbRequest(
    path,
    'PUT',
    { status: 'attempted', attemptedAt: nowMs },
    '',
    { 'If-Match': existing.etag || 'null_etag' }
  );
  return claim.status !== 412;
}

function publicReminder(reservation, barber, reservationId) {
  const startTime = String(reservation.hora || '').slice(0, 5);
  const topic = `r-${reservationId.slice(-14)}-${scheduleId(reservation.fecha, startTime).slice(-4)}`;
  return {
    data: {
      title: 'Recordatorio de tu reserva',
      body: `En aproximadamente 3 horas tienes hora con ${barber} a las ${startTime}.`,
      url: 'https://barberiajames.cl/mi-reserva',
      tag: topic
    },
    options: { ttl: 86400, urgency: 'normal', topic }
  };
}

async function removeExpiredSubscription(dbRequest, path, subscriptionId, endpoint) {
  const saved = await dbRequest(path, 'GET', undefined, '', { 'X-Firebase-ETag': 'true' });
  if (saved.value && saved.value.endpoint === endpoint) {
    await dbRequest(path, 'DELETE', undefined, '', { 'If-Match': saved.etag || 'null_etag' });
    return;
  }
  const legacyPath = `${path}/${subscriptionId}`;
  const legacy = await dbRequest(legacyPath, 'GET', undefined, '', { 'X-Firebase-ETag': 'true' });
  if (legacy.value && legacy.value.endpoint === endpoint) {
    await dbRequest(legacyPath, 'DELETE', undefined, '', { 'If-Match': legacy.etag || 'null_etag' });
  }
}

async function removeExpiredChild(dbRequest, path, endpoint) {
  const childPath = `${path}/${await endpointHash(endpoint)}`;
  const saved = await dbRequest(childPath, 'GET', undefined, '', { 'X-Firebase-ETag': 'true' });
  if (saved.value && saved.value.endpoint === endpoint) {
    await dbRequest(childPath, 'DELETE', undefined, '', { 'If-Match': saved.etag || 'null_etag' });
  }
}

async function sendStaffEvent(env, dbRequest, db, event, budget) {
  const subscriptionPath = `staff_push_subscriptions/${event.barber.toLowerCase()}`;
  const subscriptions = latestSubscriptionEntries(await db(subscriptionPath));
  const vapid = {
    subject: String(env.VAPID_SUBJECT || 'mailto:palmacodes@palmacodes.cl'),
    publicKey: String(env.VAPID_PUBLIC_KEY),
    privateKey: String(env.VAPID_PRIVATE_KEY)
  };
  let sent = 0;
  for (const [subscriptionId, subscription] of subscriptions) {
    if (budget.used >= budget.max) break;
    const endpoint = String(subscription && subscription.endpoint || '');
    const p256dh = String(subscription && subscription.keys && subscription.keys.p256dh || '');
    const auth = String(subscription && subscription.keys && subscription.keys.auth || '');
    if (!/^[a-f0-9]{64}$/.test(subscriptionId) || !safePushEndpoint(endpoint) ||
        !p256dh || !auth) continue;
    const claimPath =
      `staff_push_delivery_claims/${event.barber.toLowerCase()}/${event.key}/${subscriptionId}`;
    if (!await claimEndpoint(dbRequest, claimPath, Date.now())) continue;
    budget.used += 1;
    try {
      const request = await buildPushPayload(
        staffEventPayload(event, event.reservation, event.barber),
        {
          endpoint,
          expirationTime: Number.isFinite(subscription.expirationTime)
            ? subscription.expirationTime
            : null,
          keys: { p256dh, auth }
        },
        vapid
      );
      const response = await fetch(endpoint, {
        ...request,
        redirect: 'error',
        signal: AbortSignal.timeout(7000)
      });
      if (response.status === 404 || response.status === 410) {
        await removeExpiredChild(dbRequest, subscriptionPath, endpoint);
      }
      await db(claimPath, 'PATCH', {
        status: response.ok ? 'sent' : 'failed',
        responseStatus: response.status,
        completedAt: Date.now()
      });
      if (response.ok) sent += 1;
      else console.error('Staff push service rejected delivery:', response.status, event.key);
    } catch (error) {
      await db(claimPath, 'PATCH', { status: 'failed', completedAt: Date.now() })
        .catch(markError => console.error('Could not update staff push state:', markError));
      console.error('Staff Web Push attempt failed:', event.barber, event.key, error);
    }
  }
  return sent;
}

async function sendClientCancellation(env, dbRequest, db, event, budget) {
  if (!isBarberCancellation(event)) return 0;
  const subscriptionPath =
    `client_push_subscriptions/${event.barber.toLowerCase()}/${event.id}`;
  const subscriptions = latestSubscriptionEntries(await db(subscriptionPath));
  const vapid = {
    subject: String(env.VAPID_SUBJECT || 'mailto:palmacodes@palmacodes.cl'),
    publicKey: String(env.VAPID_PUBLIC_KEY),
    privateKey: String(env.VAPID_PRIVATE_KEY)
  };
  let sent = 0;
  for (const [subscriptionId, subscription] of subscriptions) {
    if (budget.used >= budget.max) break;
    const endpoint = String(subscription && subscription.endpoint || '');
    const p256dh = String(subscription && subscription.keys && subscription.keys.p256dh || '');
    const auth = String(subscription && subscription.keys && subscription.keys.auth || '');
    if (!safePushEndpoint(endpoint) || !p256dh || !auth) continue;
    const id = await endpointHash(endpoint);
    const claimPath =
      `client_push_cancellation_claims/${event.barber.toLowerCase()}/${event.id}/${event.key}/${id}`;
    if (!await claimEndpoint(dbRequest, claimPath, Date.now())) continue;
    budget.used += 1;
    try {
      const request = await buildPushPayload(
        clientCancellationPayload(event),
        {
          endpoint,
          expirationTime: Number.isFinite(subscription.expirationTime)
            ? subscription.expirationTime
            : null,
          keys: { p256dh, auth }
        },
        vapid
      );
      const response = await fetch(endpoint, {
        ...request,
        redirect: 'error',
        signal: AbortSignal.timeout(7000)
      });
      if (response.status === 404 || response.status === 410) {
        await removeExpiredSubscription(dbRequest, subscriptionPath, subscriptionId, endpoint);
      }
      await db(claimPath, 'PATCH', {
        status: response.ok ? 'sent' : 'failed',
        responseStatus: response.status,
        completedAt: Date.now()
      });
      if (response.ok) sent += 1;
      else console.error('Client cancellation push was rejected:', response.status, event.key);
    } catch (error) {
      await db(claimPath, 'PATCH', { status: 'failed', completedAt: Date.now() })
        .catch(markError => console.error('Could not update client cancellation push state:', markError));
      console.error('Client cancellation Web Push attempt failed:', event.barber, event.id, error);
    }
  }
  return sent;
}

async function markReminderSent(db, item, nowMs) {
  const path = `${item.barber.path}/${item.id}`;
  const latest = await db(path);
  if (!isDueReservation(latest, item.barber.name, nowMs)) return false;
  const sentAt = Date.now();
  await db('', 'PATCH', {
    [`${path}/recordatorioEnviado`]: true,
    [`${path}/recordatorioEstado`]: 'enviado',
    [`${path}/recordatorioEnviadoAt`]: sentAt,
    [`reservas_publicas/${latest.fecha}/${item.id}/recordatorioEstado`]: 'enviado',
    [`reservas_publicas/${latest.fecha}/${item.id}/recordatorioEnviadoAt`]: sentAt
  });
  return true;
}

export async function runReminderCron(
  env,
  nowMs = Date.now(),
  budget = { used: 0, max: MAX_PUSH_ATTEMPTS }
) {
  const emulator = Boolean(String(env.FIREBASE_DATABASE_EMULATOR_HOST || '').trim());
  const required = [
    ...(emulator ? [] : ['FIREBASE_CLIENT_EMAIL', 'FIREBASE_PRIVATE_KEY']),
    'VAPID_PUBLIC_KEY',
    'VAPID_PRIVATE_KEY'
  ];
  const missing = required.filter(name => !String(env[name] || '').trim());
  if (missing.length) throw new Error(`Missing Worker configuration: ${missing.join(', ')}`);

  const dbRequest = await databaseRequestClient(env);
  const db = async (...args) => (await dbRequest(...args)).value;
  const range = reminderDateRange(nowMs);
  const query = queryForDateRange(range);
  const dueReservations = [];

  for (const barber of BARBERS) {
    const records = await db(barber.path, 'GET', undefined, query) || {};
    for (const [id, reservation] of Object.entries(records)) {
      if (!/^[A-Za-z0-9_-]{8,128}$/.test(id) ||
          !isDueReservation(reservation, barber.name, nowMs)) continue;
      dueReservations.push({ barber, id, reservation });
    }
  }

  dueReservations.sort((left, right) =>
    Math.abs(chileWallClockToEpoch(left.reservation.fecha, left.reservation.hora) -
      nowMs - REMINDER_LEAD_MS) -
    Math.abs(chileWallClockToEpoch(right.reservation.fecha, right.reservation.hora) -
      nowMs - REMINDER_LEAD_MS)
  );

  const vapid = {
    subject: String(env.VAPID_SUBJECT || 'mailto:palmacodes@palmacodes.cl'),
    publicKey: String(env.VAPID_PUBLIC_KEY),
    privateKey: String(env.VAPID_PRIVATE_KEY)
  };
  let reservationChecks = 0;
  let subscriptionLookups = 0;
  let pushAttempts = 0;
  let sent = 0;
  let expired = 0;
  let barberFallbacks = 0;

  for (const item of dueReservations) {
    if (reservationChecks >= MAX_SUBSCRIPTION_LOOKUPS ||
        budget.used >= budget.max) break;
    reservationChecks += 1;
    const latestReservation = await db(`${item.barber.path}/${item.id}`);
    if (!isDueReservation(latestReservation, item.barber.name, nowMs)) continue;
    item.reservation = latestReservation;
    const slot = scheduleId(item.reservation.fecha, item.reservation.hora);
    const subscriptionPath = `client_push_subscriptions/${item.barber.name.toLowerCase()}/${item.id}`;
    const subscriptions = latestSubscriptionEntries(await db(subscriptionPath));
    subscriptionLookups += 1;
    let clientPushAccepted = false;

    for (const [, subscription] of subscriptions) {
      if (budget.used >= budget.max) break;
      const endpoint = String(subscription && subscription.endpoint || '');
      const p256dh = String(subscription && subscription.keys && subscription.keys.p256dh || '');
      const auth = String(subscription && subscription.keys && subscription.keys.auth || '');
      if (!safePushEndpoint(endpoint) || !p256dh || !auth) continue;
      const subscriptionId = await endpointHash(endpoint);

      const claimPath =
        `client_push_reminder_claims/${item.barber.name.toLowerCase()}/${item.id}/${slot}/${subscriptionId}`;
      if (!await claimEndpoint(dbRequest, claimPath, nowMs)) continue;
      pushAttempts += 1;
      budget.used += 1;

      try {
        const request = await buildPushPayload(
          publicReminder(item.reservation, item.barber.name, item.id),
          {
            endpoint,
            expirationTime: Number.isFinite(subscription.expirationTime)
              ? subscription.expirationTime
              : null,
            keys: { p256dh, auth }
          },
          vapid
        );
        const response = await fetch(endpoint, {
          ...request,
          redirect: 'error',
          signal: AbortSignal.timeout(7000)
        });
        if (response.status === 404 || response.status === 410) {
          await removeExpiredSubscription(dbRequest, subscriptionPath, subscriptionId, endpoint);
          expired += 1;
          continue;
        }
        await db(claimPath, 'PATCH', {
          status: response.ok ? 'sent' : 'failed',
          responseStatus: response.status,
          completedAt: Date.now()
        });
        if (response.ok) {
          sent += 1;
          clientPushAccepted = true;
          try {
            await markReminderSent(db, item, nowMs);
          } catch (error) {
            console.error('Push was accepted but reminder state could not be saved:', item.id, error);
          }
        } else console.error('Push service rejected reminder delivery:', response.status, item.id);
      } catch (error) {
        await db(claimPath, 'PATCH', { status: 'failed', completedAt: Date.now() })
          .catch(markError => console.error('Could not update push attempt state:', markError));
        console.error('Web Push attempt failed:', item.barber.name, item.id, error);
      }
    }
    if (!clientPushAccepted && budget.used < budget.max) {
      const fallbackEvent = {
        type: 'reminder',
        id: item.id,
        barber: item.barber.name,
        key: `${item.id}-${slot}-reminder`,
        reservation: item.reservation
      };
      barberFallbacks += await sendStaffEvent(env, dbRequest, db, fallbackEvent, budget);
    }
  }

  return {
    queriedDateStart: range.start,
    queriedDateEnd: range.end,
    dueReservations: dueReservations.length,
    reservationChecks,
    subscriptionLookups,
    pushAttempts,
    sent,
    expired,
    barberFallbacks
  };
}

function timestampQuery(field, start, end) {
  return `?${new URLSearchParams({
    orderBy: JSON.stringify(field),
    startAt: String(start),
    endAt: String(end)
  })}`;
}

function recentTimestamp(value, start, end) {
  const timestamp = Number(value);
  return Number.isFinite(timestamp) && timestamp >= start && timestamp <= end;
}

async function verifyStaffIdentity(env, idToken) {
  const emulatorHost = String(env.FIREBASE_AUTH_EMULATOR_HOST || '').trim();
  const emulatorProject = String(env.FIREBASE_EMULATOR_PROJECT_ID || '').trim();
  if (env.FIREBASE_DATABASE_EMULATOR_HOST && !emulatorHost) {
    throw new Error('Local Database emulation requires the local Auth emulator too.');
  }
  if (emulatorHost &&
      (!/^(127\.0\.0\.1|localhost):9099$/.test(emulatorHost) ||
        !/^demo-[A-Za-z0-9-]+$/.test(emulatorProject))) {
    throw new Error('Local Auth emulation requires loopback and a demo-* project.');
  }
  const apiKey = String(env.FIREBASE_API_KEY || '').trim();
  if (!emulatorHost && !apiKey) throw new Error('Missing Worker configuration: FIREBASE_API_KEY');
  const authUrl = emulatorHost
    ? `http://${emulatorHost}/identitytoolkit.googleapis.com/v1/accounts:lookup?key=demo-api-key`
    : `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(apiKey)}`;
  const response = await fetch(authUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ idToken })
  });
  const value = await response.json().catch(() => null);
  const user = value && Array.isArray(value.users) ? value.users[0] : null;
  if (!response.ok || !user) return null;
  const email = String(user.email || '').toLowerCase();
  if (email === JAMES_EMAIL) return { barber: 'James' };
  if (email === ALBERTO_EMAIL && user.localId === ALBERTO_UID) {
    return { barber: 'Alberto' };
  }
  return null;
}

function recentEventTimestamp(timestamp, nowMs) {
  return recentTimestamp(timestamp, nowMs - EVENT_LOOKBACK_MS, nowMs + 60_000);
}

async function readVerifiedEvent(db, payload, barber, nowMs) {
  const id = String(payload.reservationId || '');
  if (!/^[A-Za-z0-9_-]{8,128}$/.test(id)) return null;
  let reservation;
  let timestamp;
  if (payload.type === 'cancelled') {
    const archivePath = barber === 'Alberto' ? 'reservas_archivadas_alberto' : 'reservas_archivadas';
    reservation = await db(`${archivePath}/${id}`);
    if (!reservation || !reservation.cancelledAt) {
      const activePath = barber === 'Alberto' ? 'reservasalberto' : 'reservas';
      reservation = await db(`${activePath}/${id}`);
    }
    timestamp = Number(reservation && reservation.cancelledAt);
    if (!reservation || String(reservation.barbero || '') !== barber ||
        !['cancelada', 'cancelado'].includes(String(reservation.estado || '').toLowerCase()) ||
        !recentEventTimestamp(timestamp, nowMs)) return null;
  } else {
    const path = barber === 'Alberto' ? 'reservasalberto' : 'reservas';
    reservation = await db(`${path}/${id}`);
    const field = payload.type === 'new' ? 'createdAt' : 'rescheduledAt';
    timestamp = Number(reservation && reservation[field]);
    if (!activeReservation(reservation, barber) ||
        !recentEventTimestamp(timestamp, nowMs) ||
        (payload.timestamp && Number(payload.timestamp) !== timestamp)) return null;
  }
  const key = `${payload.type}-${id}-${timestamp}`;
  return { type: payload.type, id, barber, key, reservation };
}

export async function runStaffEventCron(
  env,
  nowMs = Date.now(),
  budget = { used: 0, max: MAX_PUSH_ATTEMPTS }
) {
  const dbRequest = await databaseRequestClient(env);
  const db = async (...args) => (await dbRequest(...args)).value;
  const start = nowMs - EVENT_LOOKBACK_MS;
  const end = nowMs + 60_000;
  const candidates = [];
  for (const barber of BARBERS) {
    const archivedPath = barber.name === 'Alberto'
      ? 'reservas_archivadas_alberto'
      : 'reservas_archivadas';
    const activePath = barber.path;
    const [created, rescheduled, cancelled, cancelledActive] = await Promise.all([
      db(barber.path, 'GET', undefined, timestampQuery('createdAt', start, end)),
      db(barber.path, 'GET', undefined, timestampQuery('rescheduledAt', start, end)),
      db(archivedPath, 'GET', undefined, timestampQuery('cancelledAt', start, end)),
      db(activePath, 'GET', undefined, timestampQuery('cancelledAt', start, end))
    ]);
    Object.entries(created || {}).forEach(([id, reservation]) => {
      if (activeReservation(reservation, barber.name) &&
          recentTimestamp(reservation.createdAt, start, end)) {
        candidates.push({
          type: 'new', id, barber: barber.name,
          key: `new-${id}-${Number(reservation.createdAt)}`,
          reservation, timestamp: Number(reservation.createdAt)
        });
      }
    });
    Object.entries(rescheduled || {}).forEach(([id, reservation]) => {
      if (activeReservation(reservation, barber.name) &&
          recentTimestamp(reservation.rescheduledAt, start, end)) {
        candidates.push({
          type: 'rescheduled', id, barber: barber.name,
          key: `rescheduled-${id}-${Number(reservation.rescheduledAt)}`,
          reservation, timestamp: Number(reservation.rescheduledAt)
        });
      }
    });
    Object.entries(cancelled || {}).forEach(([id, reservation]) => {
      if (reservation && String(reservation.barbero || '') === barber.name &&
          recentTimestamp(reservation.cancelledAt, start, end)) {
        candidates.push({
          type: 'cancelled', id, barber: barber.name,
          key: `cancelled-${id}-${Number(reservation.cancelledAt)}`,
          reservation, timestamp: Number(reservation.cancelledAt)
        });
      }
    });
    Object.entries(cancelledActive || {}).forEach(([id, reservation]) => {
      if (reservation &&
          ['cancelada', 'cancelado'].includes(String(reservation.estado || '').toLowerCase()) &&
          String(reservation.barbero || '') === barber.name &&
          recentTimestamp(reservation.cancelledAt, start, end)) {
        candidates.push({
          type: 'cancelled', id, barber: barber.name,
          key: `cancelled-${id}-${Number(reservation.cancelledAt)}`,
          reservation, timestamp: Number(reservation.cancelledAt)
        });
      }
    });
  }
  const uniqueCandidates = new Map(candidates.map(event => [event.key, event]));
  const orderedCandidates = [...uniqueCandidates.values()]
    .sort((left, right) => left.timestamp - right.timestamp);
  let eventsChecked = 0;
  let sent = 0;
  for (const event of orderedCandidates.slice(0, MAX_STAFF_EVENTS_PER_CRON)) {
    if (budget.used >= budget.max) break;
    eventsChecked += 1;
    sent += await sendStaffEvent(env, dbRequest, db, event, budget);
    if (event.type === 'cancelled' && budget.used < budget.max) {
      sent += await sendClientCancellation(env, dbRequest, db, event, budget);
    }
  }
  return { candidateEvents: orderedCandidates.length, eventsChecked, sent };
}

/* Un cliente escribió en el chat en vivo: avisa a James (como máximo una vez por minuto y cliente). */
async function handleChatMessage(request, env) {
  const origin = request.headers.get('Origin') || '';
  if (!validStaffOrigin(origin, env)) return jsonResponse(403, { error: 'origin_not_allowed' });
  if (request.method === 'OPTIONS') return jsonResponse(200, { ok: true }, origin);
  if (request.method !== 'POST') return jsonResponse(405, { error: 'method_not_allowed' }, origin);
  const authorization = request.headers.get('Authorization') || '';
  const idToken = authorization.startsWith('Bearer ') ? authorization.slice(7) : '';
  if (!idToken || idToken.length > 5000) return jsonResponse(401, { error: 'authentication_required' }, origin);
  const lookup = await fetch(
    `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(String(env.FIREBASE_API_KEY || '').trim())}`,
    { method: 'POST', headers: { 'Content-Type': 'application/json', Referer: `${origin}/` }, body: JSON.stringify({ idToken }) }
  );
  const value = await lookup.json().catch(() => null);
  const uid = lookup.ok && value && value.users && value.users[0] && value.users[0].localId;
  if (!uid || !/^[A-Za-z0-9_-]{1,128}$/.test(uid)) return jsonResponse(403, { error: 'session_invalid' }, origin);
  const payload = await request.json().catch(() => null);
  const messageId = String(payload && payload.messageId || '');
  if (!/^[A-Za-z0-9_-]{8,64}$/.test(messageId)) return jsonResponse(400, { error: 'invalid_message' }, origin);

  const dbRequest = await databaseRequestClient(env);
  const db = async (...args) => (await dbRequest(...args)).value;
  // El aviso se arma con lo guardado en la base, no con lo que diga el navegador.
  const message = await db(`envivo/chats/${uid}/mensajes/${messageId}`);
  if (!message || message.de !== 'cliente' || Date.now() - Number(message.t || 0) > 120000) {
    return jsonResponse(404, { error: 'message_not_current' }, origin);
  }
  const subscriptionPath = 'staff_push_subscriptions/james';
  const vapid = {
    subject: String(env.VAPID_SUBJECT || 'mailto:palmacodes@palmacodes.cl'),
    publicKey: String(env.VAPID_PUBLIC_KEY),
    privateKey: String(env.VAPID_PRIVATE_KEY)
  };
  const minute = Math.floor(Date.now() / 60000);
  let sent = 0;
  for (const [subscriptionId, subscription] of latestSubscriptionEntries(await db(subscriptionPath))) {
    const endpoint = String(subscription.endpoint || '');
    const keys = subscription.keys || {};
    if (!/^[a-f0-9]{64}$/.test(subscriptionId) || !safePushEndpoint(endpoint) ||
        !keys.p256dh || !keys.auth) continue;
    const claimPath = `staff_push_delivery_claims/james/chat-${uid}-${minute}/${subscriptionId}`;
    if (!await claimEndpoint(dbRequest, claimPath, Date.now())) continue;
    const push = await buildPushPayload({
      data: {
        title: '💬 Un cliente te escribió',
        body: String(message.texto || '').slice(0, 180),
        url: `${origin}/admin.html`,
        tag: `chat-${uid.slice(0, 20)}-${minute}`
      },
      options: { ttl: 600, urgency: 'high' }
    }, { endpoint, expirationTime: null, keys: { p256dh: keys.p256dh, auth: keys.auth } }, vapid);
    const response = await fetch(endpoint, { ...push, redirect: 'error', signal: AbortSignal.timeout(7000) });
    if (response.status === 404 || response.status === 410) {
      await removeExpiredChild(dbRequest, subscriptionPath, endpoint);
    }
    await db(claimPath, 'PATCH', { status: response.ok ? 'sent' : 'failed', completedAt: Date.now() });
    if (response.ok) sent += 1;
  }
  return jsonResponse(200, { ok: true, sent }, origin);
}

async function handleStaffEvent(request, env) {
  const origin = request.headers.get('Origin') || '';
  if (!validStaffOrigin(origin, env)) return jsonResponse(403, { error: 'origin_not_allowed' });
  if (request.method === 'OPTIONS') {
    return new Response(null, {
      status: 204,
      headers: {
        'Access-Control-Allow-Origin': origin,
        'Access-Control-Allow-Methods': 'POST, OPTIONS',
        'Access-Control-Allow-Headers': 'Authorization, Content-Type',
        'Access-Control-Max-Age': '600',
        Vary: 'Origin'
      }
    });
  }
  if (request.method !== 'POST') return jsonResponse(405, { error: 'method_not_allowed' }, origin);
  const authorization = request.headers.get('Authorization') || '';
  const idToken = authorization.startsWith('Bearer ') ? authorization.slice(7) : '';
  if (!idToken || idToken.length > 5000) return jsonResponse(401, { error: 'authentication_required' }, origin);
  const staff = await verifyStaffIdentity(env, idToken);
  if (!staff) return jsonResponse(403, { error: 'staff_account_required' }, origin);
  const payload = await request.json().catch(() => null);
  if (!payload || !['new', 'rescheduled', 'cancelled'].includes(payload.type)) {
    return jsonResponse(400, { error: 'invalid_event' }, origin);
  }
  if (String(payload.barber || '') !== staff.barber) {
    return jsonResponse(403, { error: 'agenda_not_allowed' }, origin);
  }
  const dbRequest = await databaseRequestClient(env);
  const db = async (...args) => (await dbRequest(...args)).value;
  const event = await readVerifiedEvent(db, payload, staff.barber, Date.now());
  if (!event) return jsonResponse(404, { error: 'event_not_current' }, origin);
  const budget = { used: 0, max: MAX_PUSH_ATTEMPTS };
  let sent = await sendStaffEvent(env, dbRequest, db, event, budget);
  if (event.type === 'cancelled' && budget.used < budget.max) {
    sent += await sendClientCancellation(env, dbRequest, db, event, budget);
  }
  return jsonResponse(200, { ok: true, sent }, origin);
}

export {
  isDueReservation,
  latestSubscriptionEntries,
  queryForDateRange,
  readVerifiedEvent,
  reminderAlreadySent,
  timestampQuery,
  clientCancellationPayload,
  isBarberCancellation
};

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (!['/events', '/chat'].includes(url.pathname)) return jsonResponse(404, { error: 'not_found' });
    try {
      if (url.pathname === '/chat') return await handleChatMessage(request, env);
      return await handleStaffEvent(request, env);
    } catch (error) {
      console.error('Staff Web Push event failed:', error);
      return jsonResponse(503, { error: 'staff_push_unavailable' });
    }
  },
  async scheduled(_controller, env, context) {
    context.waitUntil((async () => {
      const budget = { used: 0, max: MAX_PUSH_ATTEMPTS };
      const reminderResult = await runReminderCron(env, Date.now(), budget);
      const eventResult = await runStaffEventCron(env, Date.now(), budget);
      console.log('Web Push cron completed:', { reminderResult, eventResult });
    })().catch(error => console.error('Web Push cron failed:', error)));
  }
};
