import { database } from './mi-reserva.js';
import { assertLocalFirebaseEmulators } from './firebase-emulator.js';

const enc = new TextEncoder();
const ALBERTO_UID = 'F73qJEUW4iOdpld7FsG1tfYYO4i1';
const ALLOWED_PUSH_HOSTS = new Set([
  'fcm.googleapis.com',
  'push.services.mozilla.com',
  'updates.push.services.mozilla.com',
  'web.push.apple.com'
]);

const json = (status, body) => new Response(JSON.stringify(body), {
  status,
  headers: {
    'Cache-Control': 'no-store',
    'Content-Type': 'application/json; charset=utf-8',
    'X-Content-Type-Options': 'nosniff'
  }
});

function assertSameOrigin(request) {
  const origin = request.headers.get('Origin');
  if (!origin || origin !== new URL(request.url).origin) {
    const error = new Error('Origin not allowed.');
    error.status = 403;
    throw error;
  }
}

function decodeBase64Url(value) {
  const normalized = value.replace(/-/g, '+').replace(/_/g, '/');
  const padded = normalized + '='.repeat((4 - normalized.length % 4) % 4);
  return Uint8Array.from(atob(padded), character => character.charCodeAt(0));
}

function reservationCapability(key) {
  const parts = String(key || '').split('.');
  if (parts.length !== 3) return null;
  const [barber, id, signature] = parts;
  if (!['James', 'Alberto'].includes(barber) || !/^[A-Za-z0-9_-]{8,128}$/.test(id) ||
      !/^[A-Za-z0-9_-]{40,100}$/.test(signature)) return null;
  return { barber, id, signature };
}

async function verifyReservationCapability(key, env) {
  const capability = reservationCapability(key);
  if (!capability || !env.DEVICE_COOKIE_SECRET) return null;
  const cryptoKey = await crypto.subtle.importKey(
    'raw',
    enc.encode(env.DEVICE_COOKIE_SECRET),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['verify']
  );
  const valid = await crypto.subtle.verify(
    'HMAC',
    cryptoKey,
    decodeBase64Url(capability.signature),
    enc.encode(`link:${capability.barber}:${capability.id}`)
  );
  return valid ? capability : null;
}

function endpointIsSupported(endpoint) {
  try {
    const url = new URL(endpoint);
    return url.protocol === 'https:' && !url.username && !url.password &&
      ALLOWED_PUSH_HOSTS.has(url.hostname.toLowerCase());
  } catch {
    return false;
  }
}

async function endpointId(endpoint) {
  const digest = await crypto.subtle.digest('SHA-256', enc.encode(endpoint));
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
}

async function verifyStaffToken(idToken, env) {
  const apiKey = String(env.FIREBASE_API_KEY || '').trim();
  const emulatorHost = String(env.FIREBASE_AUTH_EMULATOR_HOST || '').trim();
  const emulatorProject = String(env.FIREBASE_EMULATOR_PROJECT_ID || '').trim();
  if ((!emulatorHost && !apiKey) || !idToken || idToken.length > 5000) return null;
  if (emulatorHost &&
      (!/^(127\.0\.0\.1|localhost):9099$/.test(emulatorHost) ||
        !/^demo-[A-Za-z0-9-]+$/.test(emulatorProject))) {
    throw new Error('Local Auth emulation requires loopback and a demo-* project.');
  }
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
  if (email === 'james@palmacodes.cl') return { barber: 'James' };
  if (email === 'alberto@barberiajames.cl' && user.localId === ALBERTO_UID) {
    return { barber: 'Alberto' };
  }
  return null;
}

function isActiveFutureReservation(reservation) {
  if (!reservation || reservation.archivedAt || /^cancelad/i.test(String(reservation.estado || ''))) {
    return false;
  }
  const date = String(reservation.fecha || '');
  const time = String(reservation.hora || '').slice(0, 5);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(time)) {
    return false;
  }
  const today = new Date().toLocaleDateString('sv-SE', { timeZone: 'America/Santiago' });
  if (date > today) return true;
  if (date < today) return false;
  const now = new Date().toLocaleTimeString('en-GB', {
    timeZone: 'America/Santiago',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23'
  });
  return time > now;
}

// El cliente que hizo la reserva demuestra que es suya con su sesión de Firebase.
async function verifyReservationOwner(payload, request, env) {
  const barber = String(payload.barber || '');
  const id = String(payload.reservationId || '');
  const idToken = String(payload.idToken || '');
  const apiKey = String(env.FIREBASE_API_KEY || '').trim();
  const emulator = String(env.FIREBASE_AUTH_EMULATOR_HOST || '').trim();
  if (!['James', 'Alberto'].includes(barber) || !/^[A-Za-z0-9_-]{8,128}$/.test(id) ||
      !idToken || idToken.length > 5000 || (!emulator && !apiKey)) return null;
  if (emulator && (!/^(127\.0\.0\.1|localhost):9099$/.test(emulator) ||
      !/^demo-[A-Za-z0-9-]+$/.test(String(env.FIREBASE_EMULATOR_PROJECT_ID || '')))) return null;
  const url = emulator
    ? `http://${emulator}/identitytoolkit.googleapis.com/v1/accounts:lookup?key=demo-api-key`
    : `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(apiKey)}`;
  const response = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Referer: `${new URL(request.url).origin}/` },
    body: JSON.stringify({ idToken })
  });
  const value = await response.json().catch(() => null);
  const uid = response.ok && value && value.users && value.users[0] && value.users[0].localId;
  if (!uid) return null;
  const databaseClient = await database(env);
  const path = barber === 'Alberto' ? 'reservasalberto' : 'reservas';
  const reservation = await databaseClient(`${path}/${id}`);
  return reservation && reservation.ownerUid === uid ? { barber, id } : null;
}

export async function onRequestGet({ request, env }) {
  try {
    assertLocalFirebaseEmulators(request, env);
  } catch {
    return json(503, { error: 'local_emulator_required' });
  }
  const publicKey = String(env.VAPID_PUBLIC_KEY || '').trim();
  if (!/^[A-Za-z0-9_-]{80,100}$/.test(publicKey)) {
    return json(503, { error: 'push_not_configured' });
  }
  const workerUrl = String(env.WEBPUSH_WORKER_URL || '').trim();
  if (workerUrl) {
    try {
      const url = new URL(workerUrl);
      const localWorker = Boolean(env.FIREBASE_DATABASE_EMULATOR_HOST) &&
        url.protocol === 'http:' &&
        ['127.0.0.1', 'localhost'].includes(url.hostname) &&
        url.port === '8790';
      if ((!localWorker && url.protocol !== 'https:') || url.username || url.password) {
        return json(503, { error: 'push_worker_not_configured' });
      }
    } catch {
      return json(503, { error: 'push_worker_not_configured' });
    }
  }
  return json(200, { publicKey, workerUrl });
}

export async function onRequestPost({ request, env }) {
  try {
    assertLocalFirebaseEmulators(request, env);
    assertSameOrigin(request);
    const contentLength = Number(request.headers.get('Content-Length') || 0);
    if (contentLength > 12000) return json(413, { error: 'payload_too_large' });

    const body = await request.text();
    if (new TextEncoder().encode(body).length > 12000) {
      return json(413, { error: 'payload_too_large' });
    }
    let payload;
    try {
      payload = JSON.parse(body);
    } catch {
      return json(400, { error: 'invalid_json' });
    }
    const action = String(payload.action || '');
    if (['staff_subscribe', 'staff_unsubscribe'].includes(action)) {
      const staff = await verifyStaffToken(payload.idToken, env);
      if (!staff) return json(403, { error: 'staff_account_required' });
      const databaseClient = await database(env);
      const endpoint = String(
        action === 'staff_subscribe'
          ? payload.subscription && payload.subscription.endpoint
          : payload.endpoint || ''
      );
      if (endpoint.length > 2048 || !endpointIsSupported(endpoint)) {
        return json(400, { error: 'invalid_endpoint' });
      }
      const endpointKey = await endpointId(endpoint);
      const path = `staff_push_subscriptions/${staff.barber.toLowerCase()}/${endpointKey}`;
      if (action === 'staff_unsubscribe') {
        await databaseClient(path, 'DELETE');
        return json(200, { ok: true, subscribed: false });
      }
      const subscription = payload.subscription;
      const p256dh = String(subscription && subscription.keys && subscription.keys.p256dh || '');
      const auth = String(subscription && subscription.keys && subscription.keys.auth || '');
      if (!/^[A-Za-z0-9_-]{80,100}$/.test(p256dh) ||
          !/^[A-Za-z0-9_-]{16,64}$/.test(auth)) {
        return json(400, { error: 'invalid_subscription' });
      }
      await databaseClient(path, 'PUT', {
        endpoint,
        expirationTime: Number.isFinite(subscription.expirationTime)
          ? subscription.expirationTime
          : null,
        keys: { p256dh, auth },
        createdAt: Date.now()
      });
      return json(200, { ok: true, subscribed: true });
    }

    const capability = payload && payload.key
      ? await verifyReservationCapability(payload.key, env)
      : await verifyReservationOwner(payload || {}, request, env);
    if (!capability) return json(404, { error: 'reservation_link_invalid' });
    if (!['subscribe', 'unsubscribe', 'status'].includes(action)) {
      return json(400, { error: 'invalid_action' });
    }

    const databaseClient = await database(env);
    const reservationPath = capability.barber === 'Alberto' ? 'reservasalberto' : 'reservas';
    const subscriptionPath =
      `client_push_subscriptions/${capability.barber.toLowerCase()}/${capability.id}`;
    if (action === 'status') {
      const endpoint = String(payload.endpoint || '');
      if (!endpointIsSupported(endpoint) || endpoint.length > 2048) {
        return json(400, { error: 'invalid_endpoint' });
      }
      const saved = await databaseClient(subscriptionPath);
      const legacySaved = saved && saved[await endpointId(endpoint)];
      return json(200, {
        ok: true,
        subscribed: Boolean(saved && (saved.endpoint === endpoint || legacySaved))
      });
    }
    if (action === 'unsubscribe') {
      const endpoint = String(payload.endpoint || '');
      if (!endpointIsSupported(endpoint) || endpoint.length > 2048) {
        return json(400, { error: 'invalid_endpoint' });
      }
      const saved = await databaseClient(subscriptionPath);
      if (saved && saved.endpoint === endpoint) {
        await databaseClient(subscriptionPath, 'DELETE');
      } else {
        await databaseClient(`${subscriptionPath}/${await endpointId(endpoint)}`, 'DELETE');
      }
      return json(200, { ok: true, subscribed: false });
    }

    const publicKey = String(env.VAPID_PUBLIC_KEY || '').trim();
    if (!/^[A-Za-z0-9_-]{80,100}$/.test(publicKey)) {
      return json(503, { error: 'push_not_configured' });
    }
    const reservation = await databaseClient(`${reservationPath}/${capability.id}`);
    if (!isActiveFutureReservation(reservation) ||
        String(reservation.barbero || '') !== capability.barber) {
      return json(410, { error: 'reservation_inactive' });
    }

    const subscription = payload.subscription;
    const endpoint = String(subscription && subscription.endpoint || '');
    const p256dh = String(subscription && subscription.keys && subscription.keys.p256dh || '');
    const auth = String(subscription && subscription.keys && subscription.keys.auth || '');
    if (endpoint.length > 2048 || !endpointIsSupported(endpoint) ||
        !/^[A-Za-z0-9_-]{80,100}$/.test(p256dh) ||
        !/^[A-Za-z0-9_-]{16,64}$/.test(auth)) {
      return json(400, { error: 'invalid_subscription' });
    }

    await databaseClient(subscriptionPath, 'PUT', {
      endpoint,
      expirationTime: Number.isFinite(subscription.expirationTime)
        ? subscription.expirationTime
        : null,
      keys: { p256dh, auth },
      createdAt: Date.now()
    });
    return json(200, { ok: true, subscribed: true });
  } catch (error) {
    if (Number.isInteger(error && error.status)) return json(error.status, { error: 'request_rejected' });
    console.error('Client Web Push subscription request failed:', error);
    return json(503, { error: 'push_subscription_unavailable' });
  }
}
