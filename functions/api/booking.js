import { assertLocalFirebaseEmulators } from './firebase-emulator.js';

const DATABASE_URL = 'https://jeisonstyle-1530f-default-rtdb.firebaseio.com';
const PROJECT_ID = 'jeisonstyle-1530f';
const ALBERTO_UID = 'F73qJEUW4iOdpld7FsG1tfYYO4i1';
const ALBERTO_EMAIL = 'alberto@barberiajames.cl';
const ADMIN_EMAILS = new Set(['james@palmacodes.cl', 'palmacodes@palmacodes.cl']);
const TEMP_LOCK_TTL_MS = 15 * 60 * 1000;
const MAX_BODY_BYTES = 16 * 1024;
const SLOT_MINUTES = 15;
const BASE_SERVICES = [
  { name: 'Barba Express', price: 6000, duration: 20, alberto: true },
  { name: 'Barba Premium', price: 12000, duration: 60, alberto: true },
  { name: 'Corte Clásico', price: 10000, duration: 45, alberto: true },
  { name: 'Corte Degradado', price: 12000, duration: 45, alberto: true },
  { name: 'Corte Degradado + Lavado', price: 15000, duration: 60, alberto: false },
  { name: 'Color Global', price: 70000, duration: 60, alberto: false },
  { name: 'Visos', price: 50000, duration: 60, alberto: false },
  { name: 'Rizos/Ondulaciones', price: 50000, duration: 60, alberto: false }
];
let SERVICES = BASE_SERVICES.map(service => ({ ...service }));

let cachedAccessToken = null;
let cachedAccessTokenExpiresAt = 0;

function jsonResponse(status, body) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Cache-Control': 'no-store',
      'Content-Type': 'application/json; charset=utf-8',
      'X-Content-Type-Options': 'nosniff'
    }
  });
}

function httpError(status, message) {
  const error = new Error(message);
  error.status = status;
  return error;
}

function assertSameOrigin(request, required = false) {
  const origin = request.headers.get('Origin');
  if (!origin) {
    if (required) throw httpError(403, 'Origin is required.');
    return;
  }
  if (origin !== new URL(request.url).origin) throw httpError(403, 'Origin not allowed.');
}

function normalizeText(value) {
  return String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLocaleLowerCase('es-CL')
    .replace(/\s+/g, ' ')
    .trim();
}

function normalizeBarber(value) {
  const barber = String(value || '').trim().toLowerCase();
  if (barber === 'james') return 'James';
  if (barber === 'alberto') return 'Alberto';
  throw httpError(400, 'Selecciona un barbero válido.');
}

function normalizeBookingBarber(value) {
  const barber = String(value || '').trim().toLowerCase();
  if (['auto', 'todos', 'cualquiera', 'ambos'].includes(barber)) return 'auto';
  return normalizeBarber(value);
}

function normalizeDate(value) {
  const date = String(value || '');
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  if (!match) throw httpError(400, 'La fecha no es válida.');
  const parsed = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])));
  if (parsed.toISOString().slice(0, 10) !== date) throw httpError(400, 'La fecha no es válida.');
  const todayChile = new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Santiago' }).format(new Date());
  if (date < todayChile) throw httpError(400, 'No se pueden reservar fechas pasadas.');
  return date;
}

function todayInChile() {
  return new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Santiago' }).format(new Date());
}

function normalizeTime(value) {
  const time = String(value || '').slice(0, 5);
  if (!/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(time)) throw httpError(400, 'La hora no es válida.');
  return time;
}

function parseTime(value) {
  const time = String(value || '').slice(0, 5);
  if (!/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(time)) return null;
  const [hour, minute] = time.split(':').map(Number);
  return hour * 60 + minute;
}

function normalizePhone(value) {
  let digits = String(value || '').replace(/\D/g, '');
  if (digits.startsWith('00')) digits = digits.slice(2);
  if (/^9\d{8}$/.test(digits)) digits = `56${digits}`;
  if (!/^569\d{8}$/.test(digits)) throw httpError(400, 'Ingresa un teléfono chileno válido.');
  return digits;
}

function phoneSearchValues(phone) {
  const subscriber = phone.slice(2);
  const grouped = `9 ${subscriber.slice(1, 5)} ${subscriber.slice(5)}`;
  return [...new Set([
    phone,
    `+${phone}`,
    subscriber,
    grouped,
    `+56 ${grouped}`,
    `56 ${grouped}`
  ])];
}

function storedPhoneMatches(value, expected) {
  let digits = String(value || '').replace(/\D/g, '');
  if (digits.startsWith('00')) digits = digits.slice(2);
  if (/^9\d{8}$/.test(digits)) digits = `56${digits}`;
  return digits === expected;
}

async function lookupCustomerFirstName(env, phone) {
  const matches = new Map();
  for (const phoneValue of phoneSearchValues(phone)) {
    const result = await databaseRequest(env, 'clientes.json', {
      query: {
        orderBy: '"telefono"',
        equalTo: JSON.stringify(phoneValue)
      }
    });
    const profiles = result.value && typeof result.value === 'object' ? result.value : {};
    for (const [key, profile] of Object.entries(profiles)) {
      if (!profile || !storedPhoneMatches(profile.telefono, phone)) continue;
      const name = cleanText(profile.nombreDisplay || profile.nombre, 120);
      if (!name) continue;
      matches.set(key, {
        firstName: name.split(/\s+/)[0],
        lastActivity: Number(profile.ultimaActividad) || 0
      });
    }
  }
  const match = [...matches.values()].sort((left, right) => right.lastActivity - left.lastActivity)[0];
  return match ? { found: true, firstName: match.firstName } : { found: false, firstName: '' };
}

function cleanText(value, maxLength) {
  return String(value ?? '')
    .replace(/[\u0000-\u001f\u007f<>]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLength);
}

async function loadConfiguredServices(env) {
  try {
    const snapshot = await databaseRequest(env, 'config/servicios.json');
    const raw = snapshot.value;
    const overrides = Array.isArray(raw)
      ? raw
      : raw && typeof raw === 'object'
        ? Object.entries(raw).map(([key, value]) => value && typeof value === 'object'
            ? { ...value, _key: key }
            : null).filter(Boolean)
        : [];
    SERVICES = BASE_SERVICES.map(base => {
      const override = overrides.find(item => {
        const name = String(item.name || item.nombre || item.label || item._key || '');
        const normalizedName = normalizeText(name);
        const normalizedKey = normalizedName.replace(/[^a-z0-9]+/g, '-');
        const baseKey = normalizeText(base.name).replace(/[^a-z0-9]+/g, '-');
        return normalizedName === normalizeText(base.name) || normalizedKey === baseKey;
      });
      if (!override) return { ...base };
      const price = Number(override.price ?? override.precio);
      const duration = Number(override.duration ?? override.duracion ?? override.tiempo);
      return {
        ...base,
        price: Number.isFinite(price) && price >= 0 ? Math.round(price) : base.price,
        duration: Number.isFinite(duration) && duration >= 5 && duration <= 600
          ? Math.round(duration)
          : base.duration
      };
    });
  } catch (error) {
    if (!/permission denied|permission_denied/i.test(String(error && error.message || ''))) {
      console.warn('No se pudo cargar config/servicios:', error);
    }
    SERVICES = BASE_SERVICES.map(service => ({ ...service }));
  }
  return SERVICES;
}

async function normalizeServices(value, barber, env) {
  if (!Array.isArray(value) || value.length < 1 || value.length > 4) {
    throw httpError(400, 'Selecciona entre uno y cuatro servicios.');
  }
  if (env) await loadConfiguredServices(env);
  const catalog = new Map(SERVICES.map(service => [normalizeText(service.name), service]));
  const selected = value.map(item => {
    const name = cleanText(typeof item === 'string' ? item : item && (item.name || item.nombre), 120);
    const service = catalog.get(normalizeText(name));
    if (!service) throw httpError(400, 'Uno de los servicios seleccionados no está disponible.');
    if (barber === 'Alberto' && !service.alberto) {
      throw httpError(400, 'Alberto solo atiende servicios de corte y barba.');
    }
    return service;
  });
  if (new Set(selected.map(service => service.name)).size !== selected.length) {
    throw httpError(400, 'No repitas un servicio en la misma reserva.');
  }
  return selected;
}

function serviceInterval(date, time, duration) {
  const [hour, minute] = time.split(':').map(Number);
  const start = hour * 60 + minute;
  return { date, start, end: start + duration };
}

export function occupiedDuration(duration) {
  const minutes = Number(duration);
  if (!Number.isFinite(minutes) || minutes <= 0) return 0;
  // Minutos de gracia: hasta 10 sobre la hora o media hora se perdonan;
  // si se pasa por más, se bloquea hasta la siguiente media hora.
  const extra = minutes % 30;
  if (extra === 0) return minutes;
  return extra <= 10 && minutes > 30 ? minutes - extra : minutes - extra + 30;
}

function overlaps(left, right) {
  return left.date === right.date && left.start < right.end && right.start < left.end;
}

function durationOf(reservation) {
  const saved = Number(reservation && (reservation.duracionMinutos || reservation.duracion));
  if (Number.isFinite(saved) && saved > 0) return saved;
  let remaining = normalizeText(reservation && (reservation.servicios || reservation.servicio));
  let total = 0;
  // De nombre más largo a más corto: "Corte Degradado + Lavado" no se cuenta dos veces.
  [...SERVICES].sort((left, right) => right.name.length - left.name.length).forEach(service => {
    const name = normalizeText(service.name);
    if (!remaining.includes(name)) return;
    total += service.duration;
    remaining = remaining.replace(name, ' ');
  });
  return total || 30;
}

function lockReservationId(lock) {
  return String(lock && (lock.reservationId || lock.reservaId) || '');
}

function lockKeys(date, barber, time, duration) {
  const [hour, minute] = time.split(':').map(Number);
  const start = Math.floor((hour * 60 + minute) / SLOT_MINUTES) * SLOT_MINUTES;
  const end = hour * 60 + minute + occupiedDuration(duration);
  const prefix = barber.toLowerCase();
  const keys = [];
  for (let point = start; point < end; point += SLOT_MINUTES) {
    const hh = String(Math.floor(point / 60)).padStart(2, '0');
    const mm = String(point % 60).padStart(2, '0');
    keys.push(`${prefix}_${hh}${mm}`);
  }
  return keys;
}

function databaseContext(env) {
  const emulatorHost = String(env.FIREBASE_DATABASE_EMULATOR_HOST || '').trim();
  if (emulatorHost) {
    if (!/^(127\.0\.0\.1|localhost):9000$/.test(emulatorHost)) {
      throw httpError(500, 'El emulador local debe usar 127.0.0.1:9000.');
    }
    const authToken = String(env.FIREBASE_DATABASE_AUTH_TOKEN || '').trim();
    if (!authToken) throw httpError(503, 'Falta un token de prueba local de Firebase Auth Emulator.');
    const projectId = String(env.FIREBASE_EMULATOR_PROJECT_ID || 'demo-jamesalberto').trim();
    if (!projectId.startsWith('demo-')) throw httpError(500, 'Las pruebas locales deben usar un proyecto demo.');
    return {
      emulator: true,
      baseUrl: `http://${emulatorHost}`,
      namespace: `${projectId}-default-rtdb`,
      token: authToken
    };
  }

  const configuredUrl = String(env.FIREBASE_DATABASE_URL || '').trim().replace(/\/+$/, '');
  if (configuredUrl !== DATABASE_URL) throw httpError(503, 'FIREBASE_DATABASE_URL no está configurado para el proyecto esperado.');
  if (!env.FIREBASE_SERVICE_ACCOUNT_EMAIL || !env.FIREBASE_SERVICE_ACCOUNT_PRIVATE_KEY) {
    throw httpError(503, 'Falta configurar la credencial de servicio en el entorno del servidor.');
  }
  return { emulator: false, baseUrl: configuredUrl };
}

function base64Url(value) {
  const bytes = typeof value === 'string' ? new TextEncoder().encode(value) : value;
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function pemToBytes(value) {
  const normalized = String(value || '').replace(/\\n/g, '\n');
  const match = /-----BEGIN PRIVATE KEY-----([\s\S]+?)-----END PRIVATE KEY-----/.exec(normalized);
  if (!match) throw httpError(503, 'La clave privada de servicio no tiene formato PKCS#8.');
  const binary = atob(match[1].replace(/\s/g, ''));
  return Uint8Array.from(binary, char => char.charCodeAt(0));
}

async function serviceAccountAccessToken(env) {
  const now = Math.floor(Date.now() / 1000);
  if (cachedAccessToken && cachedAccessTokenExpiresAt > now + 60) return cachedAccessToken;
  const email = String(env.FIREBASE_SERVICE_ACCOUNT_EMAIL || '').trim();
  const privateKey = String(env.FIREBASE_SERVICE_ACCOUNT_PRIVATE_KEY || '');
  const header = base64Url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const claims = base64Url(JSON.stringify({
    iss: email,
    scope: 'https://www.googleapis.com/auth/firebase.database https://www.googleapis.com/auth/userinfo.email',
    aud: 'https://oauth2.googleapis.com/token',
    iat: now,
    exp: now + 3600
  }));
  const unsigned = `${header}.${claims}`;
  const key = await crypto.subtle.importKey(
    'pkcs8',
    pemToBytes(privateKey),
    { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const signature = new Uint8Array(await crypto.subtle.sign(
    'RSASSA-PKCS1-v1_5',
    key,
    new TextEncoder().encode(unsigned)
  ));
  const assertion = `${unsigned}.${base64Url(signature)}`;
  const response = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion
    })
  });
  const payload = await response.json().catch(() => null);
  if (!response.ok || !payload || !payload.access_token) {
    throw httpError(503, 'No se pudo obtener acceso seguro a Firebase desde el servidor.');
  }
  cachedAccessToken = payload.access_token;
  cachedAccessTokenExpiresAt = now + Number(payload.expires_in || 3600);
  return cachedAccessToken;
}

async function databaseRequest(env, path, options = {}) {
  const context = databaseContext(env);
  const cleanPath = String(path || '')
    .replace(/^\/+|\/+$/g, '')
    .replace(/\.json$/i, '');
  const segments = cleanPath.split('/').filter(Boolean).map(encodeURIComponent);
  const url = new URL(`${context.baseUrl}/${segments.join('/')}.json`);
  const query = options.query || {};
  for (const [key, value] of Object.entries(query)) url.searchParams.set(key, value);
  const headers = { ...(options.headers || {}) };
  if (context.emulator) {
    url.searchParams.set('ns', context.namespace);
    headers.Authorization = `Bearer ${context.token}`;
  } else {
    url.searchParams.set('access_token', await serviceAccountAccessToken(env));
  }
  if (options.body !== undefined) headers['Content-Type'] = 'application/json';
  const response = await fetch(url, {
    method: options.method || 'GET',
    headers,
    body: options.body === undefined ? undefined : JSON.stringify(options.body),
    cache: 'no-store'
  });
  const text = await response.text();
  let value = null;
  try { value = text ? JSON.parse(text) : null; } catch { value = text; }
  if (!response.ok && response.status !== 412) {
    console.error('Firebase REST operation failed:', response.status, path);
    throw httpError(502, 'No se pudo completar la operación de reservas.');
  }
  return {
    ok: response.ok,
    status: response.status,
    value,
    etag: response.headers.get('ETag')
  };
}

async function readReservations(env, barber, date) {
  const path = barber === 'Alberto' ? 'reservasalberto' : 'reservas';
  const result = await databaseRequest(env, `${path}.json`, {
    query: { orderBy: '"fecha"', equalTo: JSON.stringify(date) }
  });
  const records = [];
  for (const [id, reservation] of Object.entries(result.value || {})) {
    if (!reservation || !reservation.fecha || !reservation.hora) continue;
    if (reservation.archivedAt ||
        ['cancelada', 'cancelado'].includes(String(reservation.estado || '').toLowerCase())) continue;
    if (barber === 'Alberto' && reservation.barbero !== 'Alberto') continue;
    records.push({ id, reservation });
  }
  return records;
}

async function loadDayConfiguration(env, date, barber) {
  const [configResult, closedResult, personalCloseResult, albertoWeekResult,
    albertoSundayResult, albertoSpecialResult] = await Promise.all([
    barber === 'James' ? databaseRequest(env, 'config.json') : Promise.resolve({ value: {} }),
    barber === 'James' ? databaseRequest(env, 'diasCerrados.json') : Promise.resolve({ value: {} }),
    barber === 'Alberto'
      ? databaseRequest(env, `agenda/Alberto/cierres/${date}.json`)
      : Promise.resolve({ value: false }),
    barber === 'Alberto'
      ? databaseRequest(env, 'agenda/Alberto/horarioSemana.json')
      : Promise.resolve({ value: null }),
    barber === 'Alberto'
      ? databaseRequest(env, 'agenda/Alberto/horarioDomingo.json')
      : Promise.resolve({ value: null }),
    barber === 'Alberto'
      ? databaseRequest(env, 'agenda/Alberto/horariosEspecificos.json')
      : Promise.resolve({ value: null })
  ]);
  const config = configResult.value || {};
  const dateParts = date.split('-').map(Number);
  const weekday = new Date(Date.UTC(dateParts[0], dateParts[1] - 1, dateParts[2])).getUTCDay();
  const closedByWeek = Array.isArray(config.diasSemanaCerrados) &&
    config.diasSemanaCerrados.some(day => Number(day) === weekday);
  let closedByDate = false;
  let openedByDate = false;
  const closedValues = closedResult.value || {};
  for (const [key, value] of Object.entries(closedValues)) {
    if (key !== date && String(value && value.fecha || value || '') !== date) continue;
    if (value && value.abierto === true) openedByDate = true;
    else closedByDate = true;
  }
  const personallyClosed = barber === 'Alberto' && personalCloseResult.value === true;
  const closed = barber === 'Alberto'
    ? personallyClosed
    : closedByDate || (closedByWeek && !openedByDate);
  const jamesSpecialHours = config.horariosEspecificos && config.horariosEspecificos[date];
  const albertoSpecialHours = albertoSpecialResult.value && albertoSpecialResult.value[date];
  const hours = barber === 'Alberto'
    ? Array.isArray(albertoSpecialHours) || albertoSpecialHours === false
      ? albertoSpecialHours
      : weekday === 0
        ? (albertoSundayResult.value === false
          ? []
          : Array.isArray(albertoSundayResult.value) ? albertoSundayResult.value : [])
        : (albertoWeekResult.value === false
          ? []
          : Array.isArray(albertoWeekResult.value) ? albertoWeekResult.value : ['17:00', '18:00', '19:00', '20:00'])
    : Array.isArray(jamesSpecialHours)
      ? jamesSpecialHours
      : weekday === 0
        ? config.horarioDomingo
        : config.horarioSemana;
  const normalizedHours = (Array.isArray(hours) ? hours : [])
    .map(value => String(value || '').slice(0, 5))
    .filter(value => /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value));
  return {
    closed,
    hours: [...new Set(normalizedHours)]
      .sort((left, right) => left.localeCompare(right))
  };
}

async function loadLocks(env, barber, date) {
  const path = barber === 'Alberto' ? 'bloqueosalberto' : 'bloqueos';
  const result = await databaseRequest(env, `${path}/${date}.json`);
  return result.value || {};
}

async function isConflict(env, barber, date, time, duration, exceptId = '', exceptRequestId = '') {
  const candidate = serviceInterval(date, time, occupiedDuration(duration));
  const [records, locks] = await Promise.all([
    readReservations(env, barber, date),
    loadLocks(env, barber, date)
  ]);
  const activeReservationIds = new Set(records.map(({ id }) => id));
  const reservationsById = new Map(records.map(({ id, reservation }) => [id, reservation]));
  for (const { id, reservation } of records) {
    if (id === exceptId) continue;
    const interval = serviceInterval(
      date,
      String(reservation.hora || '').slice(0, 5),
      occupiedDuration(durationOf(reservation))
    );
    if (overlaps(candidate, interval)) return true;
  }
  const now = Date.now();
  for (const [key, lock] of Object.entries(locks)) {
    if (!lock) continue;
    if (exceptRequestId && lock.requestId === exceptRequestId) continue;
    const lockBarber = key.startsWith('alberto_') ? 'Alberto' : key.startsWith('james_') ? 'James' : barber;
    if (lockBarber !== barber) continue;
    const slot = /_(\d{2})(\d{2})$/.exec(key);
    const legacy = /^(\d{2})[:-](\d{2})$/.exec(key);
    const match = slot || legacy;
    if (!match) continue;
    const reservationId = lockReservationId(lock);
    if (reservationId && (reservationId === exceptId || !activeReservationIds.has(reservationId))) continue;
    if (reservationId) {
      const reservation = reservationsById.get(reservationId);
      if (reservation && !lockKeys(
        date,
        barber,
        String(reservation.hora || '').slice(0, 5),
        durationOf(reservation)
      ).includes(key)) continue;
    }
    if (!reservationId) {
      const age = now - Number(lock.timestamp);
      if (!Number.isFinite(Number(lock.timestamp)) || age < -300000 || age > TEMP_LOCK_TTL_MS) continue;
    }
    const lockInterval = serviceInterval(
      date,
      `${match[1]}:${match[2]}`,
      slot ? SLOT_MINUTES : 60
    );
    if (overlaps(candidate, lockInterval)) return true;
  }
  return false;
}

async function availableHours(env, barber, date, services, product = null) {
  const { closed, hours } = await loadDayConfiguration(env, date, barber);
  if (closed) return [];
  const duration = services.reduce((sum, service) => sum + service.duration, 0);
  const totalDuration = duration + (product ? Number(product.durationMinutos) || 0 : 0);
  let releasedTimes = [];
  if (totalDuration <= 30) {
    const releases = (await databaseRequest(
      env,
      `liberaciones_horario/${date}/${barber.toLowerCase()}.json`
    )).value || {};
    const records = await readReservations(env, barber, date);
    const reservationsById = new Map(records.map(({ id, reservation }) => [id, reservation]));
    releasedTimes = Object.entries(releases)
      .filter(([key, release]) => {
        const time = String(release && release.hora || '').slice(0, 5);
        const reservation = reservationsById.get(String(release && release.reservationId || ''));
        const originStart = reservation && parseTime(reservation.hora);
        const releaseStart = parseTime(time);
        const actualDuration = reservation && durationOf(reservation);
        return key === time.replace(':', '') &&
          release.barbero === barber &&
          release.fecha === date &&
          Number(release.duracionMinutos) === 30 &&
          reservation && originStart !== null && releaseStart !== null &&
          releaseStart % 30 === 0 &&
          releaseStart >= originStart + actualDuration &&
          releaseStart + 30 <= 24 * 60;
      })
      .map(([, release]) => String(release.hora).slice(0, 5));
  }
  const candidateHours = [...new Set([...hours, ...releasedTimes])]
    .sort((left, right) => left.localeCompare(right));
  const nowChile = new Intl.DateTimeFormat('sv-SE', {
    timeZone: 'America/Santiago',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23'
  }).format(new Date());
  const todayChile = todayInChile();
  const available = [];
  const sortedConfiguredHours = [...hours].sort((left, right) => left.localeCompare(right));
  const configuredLastStart = sortedConfiguredHours.length
    ? parseTime(sortedConfiguredHours[sortedConfiguredHours.length - 1])
    : null;
  for (const time of candidateHours) {
    if (date === todayChile && time <= nowChile) continue;
    const start = parseTime(time);
    if (configuredLastStart !== null &&
        (start === null || start + totalDuration > configuredLastStart + 60)) continue;
    if (!await isConflict(env, barber, date, time, totalDuration)) available.push(time);
  }
  return available;
}

async function availableBarbersByHour(env, date, services, product = null) {
  const barbers = product ? ['James'] : ['James', 'Alberto'];
  const availableByBarber = await Promise.all(barbers.map(async barber => {
    if (barber === 'Alberto' && !services.every(service => service.alberto)) {
      return { barber, hours: [] };
    }
    return { barber, hours: await availableHours(env, barber, date, services, product) };
  }));
  const byHour = {};
  availableByBarber.forEach(({ barber, hours }) => {
    hours.forEach(hour => {
      if (!byHour[hour]) byHour[hour] = [];
      byHour[hour].push(barber);
    });
  });
  return {
    availableHours: Object.keys(byHour).sort((left, right) => left.localeCompare(right)),
    availableBarbersByHour: byHour
  };
}

async function getProduct(env, productId) {
  if (!/^[A-Za-z0-9_-]{1,128}$/.test(String(productId || ''))) {
    throw httpError(400, 'El producto seleccionado no es válido.');
  }
  const product = (await databaseRequest(env, `productos/${productId}.json`)).value;
  if (!product || product.visible !== true || product.ofrecerEnChat !== true ||
      Number(product.stock) < 1) {
    throw httpError(409, 'El producto seleccionado ya no está disponible.');
  }
  const price = Number(product.precioOferta) > 0 && Number(product.precioOferta) < Number(product.precio)
    ? Number(product.precioOferta)
    : Number(product.precio);
  if (!Number.isFinite(price) || price <= 0) throw httpError(409, 'El precio del producto no es válido.');
  return {
    id: String(productId),
    nombre: cleanText(product.nombre, 120),
    precio: price,
    imagen: cleanText(product.imagen, 1000),
    durationMinutos: Number(product.tiempo) || 0
  };
}

async function publicCatalog(env) {
  const result = await databaseRequest(env, 'productos.json');
  return Object.entries(result.value || {})
    .filter(([, product]) => product && product.visible === true && product.ofrecerEnChat === true)
    .map(([id, product]) => ({
      id,
      nombre: cleanText(product.nombre, 120),
      descripcion: cleanText(product.descripcion, 300),
      precio: Number(product.precio),
      precioOferta: Number(product.precioOferta) > 0 && Number(product.precioOferta) < Number(product.precio)
        ? Number(product.precioOferta)
        : 0,
      imagen: cleanText(product.imagen, 1000),
      disponible: Number(product.stock) > 0
    }))
    .filter(product => product.nombre && Number.isFinite(product.precio) && product.precio > 0);
}

async function publicTodaySchedule(env) {
  const date = todayInChile();
  const [james, alberto] = await Promise.all([
    readReservations(env, 'James', date),
    readReservations(env, 'Alberto', date)
  ]);
  return [...james, ...alberto]
    .map(({ reservation }) => ({
      fecha: date,
      hora: String(reservation.hora || '').slice(0, 5),
      barbero: reservation.barbero === 'Alberto' ? 'Alberto' : 'James',
      servicios: cleanText(reservation.servicios, 240),
      duracionMinutos: durationOf(reservation)
    }))
    .filter(reservation => reservation.hora && reservation.servicios)
    .sort((left, right) => left.hora.localeCompare(right.hora));
}

async function hashToken(token) {
  const digest = new Uint8Array(await crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode(String(token))
  ));
  return Array.from(digest, byte => byte.toString(16).padStart(2, '0')).join('');
}

function secureRandomToken() {
  return Array.from(crypto.getRandomValues(new Uint8Array(32)), byte =>
    byte.toString(16).padStart(2, '0')
  ).join('');
}

function equalHash(left, right) {
  if (typeof left !== 'string' || typeof right !== 'string' || left.length !== right.length) return false;
  let difference = 0;
  for (let index = 0; index < left.length; index += 1) {
    difference |= left.charCodeAt(index) ^ right.charCodeAt(index);
  }
  return difference === 0;
}

async function acquireLock(env, barber, date, key, requestId) {
  const lockPath = `${barber === 'Alberto' ? 'bloqueosalberto' : 'bloqueos'}/${date}/${key}`;
  for (let attempt = 0; attempt < 4; attempt += 1) {
    const current = await databaseRequest(env, lockPath, {
      headers: { 'X-Firebase-ETag': 'true' }
    });
    const lock = current.value;
    if (lock) {
      let stale = false;
      const reservationId = lockReservationId(lock);
      if (reservationId) {
        const reservationPath = barber === 'Alberto' ? 'reservasalberto' : 'reservas';
        const active = await databaseRequest(env, `${reservationPath}/${reservationId}.json`);
        stale = !active.value || active.value.archivedAt || active.value.fecha !== date ||
          ['cancelada', 'cancelado'].includes(String(active.value.estado || '').toLowerCase());
      } else {
        const age = Date.now() - Number(lock.timestamp);
        stale = !Number.isFinite(Number(lock.timestamp)) || age < -300000 || age > TEMP_LOCK_TTL_MS;
      }
      if (!stale) throw httpError(409, 'Ese horario acaba de ocuparse. Elige otra hora.');
    }
    const write = await databaseRequest(env, lockPath, {
      method: 'PUT',
      headers: { 'If-Match': current.etag || 'null_etag' },
      body: { requestId, timestamp: Date.now() }
    });
    if (write.ok) return;
    if (write.status !== 412) break;
  }
  throw httpError(409, 'No se pudo asegurar ese horario. Inténtalo con otra hora.');
}

async function releaseTemporaryLocks(env, barber, date, keys, requestId) {
  const prefix = barber === 'Alberto' ? 'bloqueosalberto' : 'bloqueos';
  await Promise.all((keys || []).map(async key => {
    const path = `${prefix}/${date}/${key}`;
    const current = await databaseRequest(env, path, { headers: { 'X-Firebase-ETag': 'true' } });
    if (!current.value || current.value.requestId !== requestId) return;
    await databaseRequest(env, path, {
      method: 'DELETE',
      headers: { 'If-Match': current.etag || 'null_etag' }
    });
  }));
}

async function finalizeLocks(env, barber, date, keys, requestId, reservationId) {
  const prefix = barber === 'Alberto' ? 'bloqueosalberto' : 'bloqueos';
  for (const key of keys) {
    const path = `${prefix}/${date}/${key}`;
    const current = await databaseRequest(env, path, { headers: { 'X-Firebase-ETag': 'true' } });
    if (!current.value || current.value.requestId !== requestId) {
      throw httpError(503, 'La reserva se guardó, pero no se pudieron confirmar todos sus bloqueos.');
    }
    const result = await databaseRequest(env, path, {
      method: 'PUT',
      headers: { 'If-Match': current.etag || 'null_etag' },
      body: { reservaId: reservationId, timestamp: Date.now() }
    });
    if (!result.ok) throw httpError(503, 'La reserva se guardó, pero no se pudieron confirmar todos sus bloqueos.');
  }
}

async function reserveProductStock(env, productId, reservationId) {
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const current = await databaseRequest(env, `productos/${productId}.json`, {
      headers: { 'X-Firebase-ETag': 'true' }
    });
    const product = current.value;
    if (!product || product.visible !== true || product.ofrecerEnChat !== true ||
        Number(product.stock) < 1) throw httpError(409, 'El producto seleccionado ya no está disponible.');
    if (product.lastReservationId === reservationId) return product;
    const updated = {
      ...product,
      stock: Number(product.stock) - 1,
      lastReservationId: reservationId
    };
    const result = await databaseRequest(env, `productos/${productId}.json`, {
      method: 'PUT',
      headers: { 'If-Match': current.etag || 'null_etag' },
      body: updated
    });
    if (result.ok) return updated;
    if (result.status !== 412) break;
  }
  throw httpError(409, 'No se pudo reservar el stock del producto.');
}

async function refundProductStock(env, productId, reservationId) {
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const current = await databaseRequest(env, `productos/${productId}.json`, {
      headers: { 'X-Firebase-ETag': 'true' }
    });
    const product = current.value;
    if (!product || product.lastRefundReservationId === reservationId) return;
    if (product.lastReservationId !== reservationId) {
      throw httpError(409, 'El inventario cambió y requiere revisión administrativa.');
    }
    const updated = {
      ...product,
      stock: Math.max(0, Number(product.stock) || 0) + 1,
      lastRefundReservationId: reservationId
    };
    const result = await databaseRequest(env, `productos/${productId}.json`, {
      method: 'PUT',
      headers: { 'If-Match': current.etag || 'null_etag' },
      body: updated
    });
    if (result.ok) return;
    if (result.status !== 412) break;
  }
  throw httpError(503, 'No se pudo devolver el producto al inventario.');
}

async function rateLimit(env, request) {
  if (env.FIREBASE_DATABASE_EMULATOR_HOST) return;
  const ip = String(request.headers.get('CF-Connecting-IP') || '').trim();
  if (!ip) throw httpError(429, 'No se pudo validar el origen de la solicitud.');
  const hourBucket = Math.floor(Date.now() / 3600000);
  const ipHash = (await hashToken(`${env.RATE_LIMIT_SALT || ''}:${ip}`)).slice(0, 32);
  const path = `booking_rate_limits/${hourBucket}/${ipHash}`;
  await databaseRequest(env, `booking_rate_limits/${hourBucket - 48}.json`, { method: 'DELETE' });
  for (let attempt = 0; attempt < 4; attempt += 1) {
    const current = await databaseRequest(env, path, { headers: { 'X-Firebase-ETag': 'true' } });
    const count = Number(current.value && current.value.count) || 0;
    if (count >= 12) throw httpError(429, 'Se alcanzó el límite temporal de reservas. Inténtalo más tarde.');
    const result = await databaseRequest(env, path, {
      method: 'PUT',
      headers: { 'If-Match': current.etag || 'null_etag' },
      body: { count: count + 1, updatedAt: Date.now() }
    });
    if (result.ok) return;
    if (result.status !== 412) break;
  }
  throw httpError(503, 'No se pudo aplicar el límite de seguridad de reservas.');
}

async function incrementLookupLimit(env, path, limit) {
  for (let attempt = 0; attempt < 4; attempt += 1) {
    const current = await databaseRequest(env, path, { headers: { 'X-Firebase-ETag': 'true' } });
    const count = Number(current.value && current.value.count) || 0;
    if (count >= limit) {
      throw httpError(429, 'Se alcanzó el límite temporal de consultas de perfil. Inténtalo más tarde.');
    }
    const result = await databaseRequest(env, path, {
      method: 'PUT',
      headers: { 'If-Match': current.etag || 'null_etag' },
      body: { count: count + 1, updatedAt: Date.now() }
    });
    if (result.ok) return;
    if (result.status !== 412) break;
  }
  throw httpError(503, 'No se pudo aplicar el límite de consultas de perfiles.');
}

async function rateLimitCustomerLookup(env, request, phone) {
  if (env.FIREBASE_DATABASE_EMULATOR_HOST) return;
  const ip = String(request.headers.get('CF-Connecting-IP') || '').trim();
  if (!ip) throw httpError(429, 'No se pudo validar el origen de la consulta.');
  const hourBucket = Math.floor(Date.now() / 3600000);
  const prefix = `customer_profile_lookup_limits/${hourBucket}`;
  const salt = env.RATE_LIMIT_SALT || '';
  const ipHash = (await hashToken(`${salt}:customer-lookup-ip:${ip}`)).slice(0, 32);
  const phoneHash = (await hashToken(`${salt}:customer-lookup-phone:${phone}`)).slice(0, 32);
  await databaseRequest(env, `customer_profile_lookup_limits/${hourBucket - 48}.json`, { method: 'DELETE' });
  await incrementLookupLimit(env, `${prefix}/ip_${ipHash}`, 120);
  await incrementLookupLimit(env, `${prefix}/phone_${phoneHash}`, 5);
}

async function readJsonBody(request) {
  const declaredLength = Number(request.headers.get('Content-Length') || 0);
  if (declaredLength > MAX_BODY_BYTES) throw httpError(413, 'La solicitud es demasiado grande.');
  const raw = await request.text();
  if (new TextEncoder().encode(raw).length > MAX_BODY_BYTES) throw httpError(413, 'La solicitud es demasiado grande.');
  try {
    return JSON.parse(raw);
  } catch {
    throw httpError(400, 'El cuerpo JSON no es válido.');
  }
}

async function createReservationForBarber(env, payload, {
  barber, date, time, name, phone, services, product, total
}) {
  const duration = services.reduce((sum, service) => sum + service.duration, 0);
  const hours = await availableHours(env, barber, date, services, product);
  if (!hours.includes(time)) throw httpError(409, 'Ese día u horario ya no está disponible para ese profesional.');
  const keys = lockKeys(date, barber, time, duration + (product ? product.durationMinutos : 0));
  const requestId = secureRandomToken();
  const reservationId = crypto.randomUUID().replace(/-/g, '');
  const cancelToken = secureRandomToken();
  const cancelHash = await hashToken(cancelToken);
  const acquired = [];
  let productReserved = false;

  try {
    if (await isConflict(env, barber, date, time, duration + (product ? product.durationMinutos : 0))) {
      throw httpError(409, 'Ese horario acaba de ocuparse. Elige otra hora.');
    }
    for (const key of keys) {
      await acquireLock(env, barber, date, key, requestId);
      acquired.push(key);
    }
    if (product) {
      await reserveProductStock(env, product.id, reservationId);
      productReserved = true;
    }

    const serviceNames = services.map(service => service.name);
    const reservation = {
      nombre: name,
      barbero: barber,
      fecha: date,
      hora: time,
      servicios: serviceNames.join(' + '),
      duracionMinutos: duration + (product ? product.durationMinutos : 0),
      slotLockKeys: keys,
      telefono: phone,
      acepta_contacto_whatsapp: payload.acceptsWhatsapp === true || payload.acepta_contacto_whatsapp === true,
      origen: payload.source === 'meson' ? 'meson' : 'chat',
      createdAt: Date.now(),
      timestamp: Date.now()
    };
    if (product) {
      reservation.producto = product;
      reservation.total = `$${total.toLocaleString('es-CL')}`;
    }
    if (barber === 'James') reservation.total = `$${total.toLocaleString('es-CL')}`;

    const reservationPath = barber === 'Alberto' ? 'reservasalberto' : 'reservas';
    const updates = {
      [`${reservationPath}/${reservationId}`]: reservation,
      [`reservation_cancel_tokens/${barber.toLowerCase()}/${reservationId}`]: {
        hash: cancelHash,
        createdAt: Date.now()
      }
    };
    if (barber === 'Alberto') {
      updates[`reservas_financieras_alberto/${reservationId}`] = {
        reservaId: reservationId,
        serviciosSubtotal: total,
        productoSubtotal: 0,
        total,
        estado: 'confirmada',
        createdAt: Date.now()
      };
    }
    await databaseRequest(env, '.json', { method: 'PATCH', body: updates });
    await finalizeLocks(env, barber, date, acquired, requestId, reservationId);
    return {
      reservationId,
      barber,
      date,
      time,
      name,
      phone,
      services: serviceNames,
      durationMinutes: reservation.duracionMinutos,
      total,
      product: product ? { id: product.id, name: product.nombre, price: product.precio } : null,
      cancellationToken: cancelToken
    };
  } catch (error) {
    if (productReserved) {
      try { await refundProductStock(env, product.id, reservationId); }
      catch (refundError) {
        console.error('Stock rollback failed after booking error:', refundError);
        throw httpError(503, 'No se confirmó la reserva y el inventario requiere revisión administrativa.');
      }
    }
    try { await releaseTemporaryLocks(env, barber, date, acquired, requestId); }
    catch (cleanupError) {
      console.error('Temporary booking locks could not be released:', cleanupError);
    }
    throw error;
  }
}

async function reservationLoad(env, barber, date) {
  const records = await readReservations(env, barber, date);
  return {
    count: records.length,
    minutes: records.reduce((sum, { reservation }) => sum + durationOf(reservation), 0)
  };
}

async function createReservation(env, request, payload) {
  await rateLimit(env, request);
  const requestedBarber = normalizeBookingBarber(payload.barber || payload.barbero);
  const date = normalizeDate(payload.date || payload.fecha);
  const time = normalizeTime(payload.time || payload.hora);
  const name = cleanText(payload.name || payload.nombre, 120);
  if (!name) throw httpError(400, 'Ingresa un nombre válido.');
  const phone = normalizePhone(payload.phone || payload.telefono);
  const services = await normalizeServices(
    payload.services || payload.servicios,
    requestedBarber === 'Alberto' ? 'Alberto' : 'James',
    env
  );
  const product = payload.productId
    ? requestedBarber === 'Alberto'
      ? (() => { throw httpError(400, 'Los productos solo se pueden agregar a una reserva con James.'); })()
      : await getProduct(env, payload.productId)
    : null;
  const total = services.reduce((sum, service) => sum + service.price, 0) + (product ? product.precio : 0);
  let candidates;

  if (requestedBarber === 'auto') {
    const availability = await availableBarbersByHour(env, date, services, product);
    candidates = availability.availableBarbersByHour[time] || [];
    if (!candidates.length) throw httpError(409, 'Ningún profesional tiene disponible ese horario. Elige otra hora.');
    const scores = await Promise.all(candidates.map(async barber => ({
      barber,
      ...(await reservationLoad(env, barber, date))
    })));
    const rotation = [...date, ...time].reduce((sum, char) => sum + char.charCodeAt(0), 0) % 2;
    candidates = scores
      .sort((left, right) =>
        left.count - right.count ||
        left.minutes - right.minutes ||
        (left.barber === (rotation === 0 ? 'James' : 'Alberto') ? -1 : 1)
      )
      .map(score => score.barber);
  } else {
    candidates = [requestedBarber];
  }

  let lastConflict = null;
  for (const barber of candidates) {
    try {
      return await createReservationForBarber(env, payload, {
        barber, date, time, name, phone, services, product, total
      });
    } catch (error) {
      if (requestedBarber === 'auto' && error.status === 409) {
        lastConflict = error;
        continue;
      }
      throw error;
    }
  }
  throw lastConflict || httpError(409, 'Ese horario acaba de ocuparse. Elige otra hora.');
}

async function customerReservations(env, entries) {
  if (!Array.isArray(entries) || entries.length > 20) throw httpError(400, 'La lista de reservas no es válida.');
  const output = [];
  for (const entry of entries) {
    if (!entry || !/^[A-Za-z0-9_-]{8,128}$/.test(String(entry.reservationId || '')) ||
        typeof entry.cancellationToken !== 'string' || entry.cancellationToken.length < 32 ||
        entry.cancellationToken.length > 200) continue;
    let barber;
    try { barber = normalizeBarber(entry.barber); } catch { continue; }
    const cancelPath = `reservation_cancel_tokens/${barber.toLowerCase()}/${entry.reservationId}`;
    const cancelRecord = (await databaseRequest(env, cancelPath)).value;
    if (!cancelRecord || !equalHash(cancelRecord.hash, await hashToken(entry.cancellationToken))) continue;
    const activePath = barber === 'Alberto' ? 'reservasalberto' : 'reservas';
    const reservation = (await databaseRequest(env, `${activePath}/${entry.reservationId}.json`)).value;
    if (!reservation || reservation.archivedAt ||
        ['cancelada', 'cancelado'].includes(String(reservation.estado || '').toLowerCase())) continue;
    output.push({
      reservationId: entry.reservationId,
      barber,
      name: reservation.nombre || '',
      phone: reservation.telefono || '',
      date: reservation.fecha || '',
      time: reservation.hora || '',
      services: reservation.servicios || '',
      total: barber === 'James' ? reservation.total || '' : ''
    });
  }
  return output;
}

async function cancelReservation(env, payload) {
  const barber = normalizeBarber(payload.barber || payload.barbero);
  const id = String(payload.reservationId || '').trim();
  const token = String(payload.cancellationToken || '');
  if (!/^[A-Za-z0-9_-]{8,128}$/.test(id) || token.length < 32 || token.length > 200) {
    throw httpError(400, 'La autorización de cancelación no es válida.');
  }
  const cancelPath = `reservation_cancel_tokens/${barber.toLowerCase()}/${id}`;
  const cancelRecord = (await databaseRequest(env, cancelPath)).value;
  if (!cancelRecord || !equalHash(cancelRecord.hash, await hashToken(token))) {
    throw httpError(403, 'No se pudo verificar el control de esta reserva.');
  }
  const activePath = barber === 'Alberto' ? 'reservasalberto' : 'reservas';
  const reservation = (await databaseRequest(env, `${activePath}/${id}.json`)).value;
  if (!reservation || reservation.barbero !== barber || reservation.archivedAt ||
      ['cancelada', 'cancelado'].includes(String(reservation.estado || '').toLowerCase())) {
    throw httpError(404, 'La reserva ya no está activa.');
  }
  const lockPath = barber === 'Alberto' ? 'bloqueosalberto' : 'bloqueos';
  const locks = await loadLocks(env, barber, reservation.fecha);
  const cancelledAt = Date.now();
  const updates = {
    [`${barber === 'Alberto' ? 'reservas_archivadas_alberto' : 'reservas_archivadas'}/${id}`]: barber === 'Alberto'
      ? {
          nombre: reservation.nombre || '',
          barbero: 'Alberto',
          fecha: reservation.fecha,
          hora: reservation.hora,
          servicios: reservation.servicios || '',
          duracionMinutos: durationOf(reservation),
          telefono: reservation.telefono || '',
          ownerUid: reservation.ownerUid || '',
          acepta_contacto_whatsapp: reservation.acepta_contacto_whatsapp === true,
          createdAt: Number(reservation.createdAt || reservation.timestamp) || Date.now(),
          estado: 'cancelada',
          cancelledAt,
          archivedAt: cancelledAt,
          archiveReason: 'cancelada_por_cliente'
        }
      : {
          ...reservation,
          estado: 'cancelada',
          cancelledAt,
          archivedAt: cancelledAt,
          archiveReason: 'cancelada_por_cliente'
        },
    [`${activePath}/${id}`]: null,
    [cancelPath]: null,
    [`reservas_publicas/${reservation.fecha}/${id}`]: null
  };
  for (const [key, lock] of Object.entries(locks)) {
    if (lock && lockReservationId(lock) === id) updates[`${lockPath}/${reservation.fecha}/${key}`] = null;
  }
  if (barber === 'Alberto') {
    updates[`reservas_financieras_alberto/${id}/estado`] = 'cancelada';
    updates[`reservas_financieras_alberto/${id}/cancelledAt`] = cancelledAt;
  }
  await databaseRequest(env, '.json', { method: 'PATCH', body: updates });
  if (reservation.producto && reservation.producto.id) {
    await refundProductStock(env, reservation.producto.id, id);
  }
  return { ok: true, reservationId: id, barber };
}

async function cancelAlbertoReservationAsStaff(env, request, payload) {
  const authorization = request.headers.get('Authorization') || '';
  const idToken = authorization.startsWith('Bearer ') ? authorization.slice(7) : '';
  const user = await lookupUser(env, idToken);
  const barber = normalizeBarber(payload.barber || payload.barbero);
  if (barber !== 'Alberto' || !['admin', 'alberto'].includes(user.role)) {
    throw httpError(403, 'Esta cuenta no puede cancelar esta reserva.');
  }
  const cancellationReason = cleanText(payload.cancellationReason || payload.reason, 200);
  if (cancellationReason.length < 3) {
    throw httpError(400, 'Escribe un motivo breve para cancelar la reserva.');
  }
  const id = String(payload.reservationId || '').trim();
  if (!/^[A-Za-z0-9_-]{8,128}$/.test(id)) throw httpError(400, 'El identificador de la reserva no es válido.');
  const reservation = (await databaseRequest(env, `reservasalberto/${id}.json`)).value;
  if (!reservation || reservation.barbero !== 'Alberto' || reservation.archivedAt ||
      ['cancelada', 'cancelado'].includes(String(reservation.estado || '').toLowerCase())) {
    throw httpError(404, 'La reserva ya no está activa.');
  }
  const locks = await loadLocks(env, 'Alberto', reservation.fecha);
  const cancelledAt = Date.now();
  const updates = {
    [`reservas_archivadas_alberto/${id}`]: {
      nombre: reservation.nombre || '',
      barbero: 'Alberto',
      ownerUid: reservation.ownerUid || '',
      fecha: reservation.fecha,
      hora: reservation.hora,
      servicios: reservation.servicios || '',
      duracionMinutos: durationOf(reservation),
      telefono: reservation.telefono || '',
      acepta_contacto_whatsapp: reservation.acepta_contacto_whatsapp === true,
      createdAt: Number(reservation.createdAt || reservation.timestamp) || Date.now(),
      estado: 'cancelada',
      cancelledAt,
      archivedAt: cancelledAt,
      archiveReason: user.role === 'alberto' ? 'cancelada_por_alberto' : 'cancelada_por_james',
      cancellationReason
    },
    [`reservasalberto/${id}`]: null,
    [`reservation_cancel_tokens/alberto/${id}`]: null,
    [`reservas_publicas/${reservation.fecha}/${id}`]: null,
    [`reservas_financieras_alberto/${id}/estado`]: 'cancelada',
    [`reservas_financieras_alberto/${id}/cancelledAt`]: cancelledAt
  };
  for (const [key, lock] of Object.entries(locks)) {
    if (lock && lockReservationId(lock) === id) updates[`bloqueosalberto/${reservation.fecha}/${key}`] = null;
  }
  await databaseRequest(env, '.json', { method: 'PATCH', body: updates });
  return { ok: true, reservationId: id, barber: 'Alberto' };
}

async function lookupUser(env, idToken) {
  if (!idToken || idToken.length > 5000) throw httpError(401, 'Inicia sesión con una cuenta autorizada.');
  const emulatorHost = String(env.FIREBASE_AUTH_EMULATOR_HOST || '').trim();
  const authHost = emulatorHost
    ? `http://${emulatorHost}/identitytoolkit.googleapis.com/v1/accounts:lookup`
    : 'https://identitytoolkit.googleapis.com/v1/accounts:lookup';
  if (emulatorHost && !/^(127\.0\.0\.1|localhost):9099$/.test(emulatorHost)) {
    throw httpError(500, 'El Auth Emulator local debe usar 127.0.0.1:9099.');
  }
  const apiKey = emulatorHost ? 'demo-api-key' : String(env.FIREBASE_API_KEY || '').trim();
  if (!apiKey) throw httpError(503, 'FIREBASE_API_KEY no está configurada en el servidor.');
  const response = await fetch(`${authHost}?key=${encodeURIComponent(apiKey)}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ idToken })
  });
  const value = await response.json().catch(() => null);
  const user = value && Array.isArray(value.users) ? value.users[0] : null;
  if (!response.ok || !user) throw httpError(401, 'La sesión ya no es válida.');
  const email = String(user.email || '').toLowerCase();
  if (email === ALBERTO_EMAIL && user.localId === ALBERTO_UID) {
    return { role: 'alberto', uid: user.localId, email };
  }
  if (ADMIN_EMAILS.has(email)) return { role: 'admin', uid: user.localId, email };
  throw httpError(403, 'Esta cuenta no puede administrar reservas.');
}

function releaseBarberForUser(user) {
  if (user.email === 'james@palmacodes.cl') return 'James';
  if (user.role === 'alberto' && user.uid === ALBERTO_UID &&
      user.email === ALBERTO_EMAIL) return 'Alberto';
  throw httpError(403, 'Solo puedes liberar horas de tu propia agenda.');
}

async function manageReleasedSlot(env, request, payload, undo = false) {
  const authorization = request.headers.get('Authorization') || '';
  const idToken = authorization.startsWith('Bearer ') ? authorization.slice(7) : '';
  const user = await lookupUser(env, idToken);
  const barber = releaseBarberForUser(user);
  const id = String(payload.reservationId || '').trim();
  if (!/^[A-Za-z0-9_-]{8,128}$/.test(id)) {
    throw httpError(400, 'El identificador de la reserva no es válido.');
  }
  const time = normalizeTime(payload.time);
  const reservationPath = barber === 'Alberto' ? 'reservasalberto' : 'reservas';
  const reservation = (await databaseRequest(env, `${reservationPath}/${id}.json`)).value;
  const releaseDate = String(payload.date || reservation && reservation.fecha || '');
  const dateParts = /^(\d{4})-(\d{2})-(\d{2})$/.exec(releaseDate);
  if (!dateParts || new Date(Date.UTC(
    Number(dateParts[1]), Number(dateParts[2]) - 1, Number(dateParts[3])
  )).toISOString().slice(0, 10) !== releaseDate) {
    throw httpError(400, 'La fecha de liberación no es válida.');
  }
  const releasePath =
    `liberaciones_horario/${releaseDate}/${barber.toLowerCase()}/${time.replace(':', '')}`;

  if (undo) {
    const saved = await databaseRequest(env, `${releasePath}.json`, {
      headers: { 'X-Firebase-ETag': 'true' }
    });
    if (!saved.value || saved.value.reservationId !== id ||
        saved.value.barbero !== barber || saved.value.hora !== time) {
      throw httpError(404, 'La liberación ya no existe en tu agenda.');
    }
    const lockDate = normalizeDate(saved.value.fecha);
    const keys = lockKeys(lockDate, barber, time, 30);
    const requestId = `undo_${secureRandomToken()}`;
    const acquired = [];
    try {
      for (const key of keys) {
        await acquireLock(env, barber, lockDate, key, requestId);
        acquired.push(key);
      }
      if (await isConflict(env, barber, lockDate, time, 30, '', requestId)) {
        throw httpError(409, 'Esa media hora ya fue reservada; no se puede deshacer.');
      }
      const current = await databaseRequest(env, `${releasePath}.json`, {
        headers: { 'X-Firebase-ETag': 'true' }
      });
      if (!current.value || current.value.reservationId !== id ||
          current.value.barbero !== barber || current.value.hora !== time) {
        throw httpError(409, 'La liberación cambió mientras la deshacías. Actualiza la agenda.');
      }
      const deleted = await databaseRequest(env, `${releasePath}.json`, {
        method: 'DELETE',
        headers: { 'If-Match': current.etag || 'null_etag' }
      });
      if (!deleted.ok) {
        throw httpError(409, 'La liberación cambió mientras la deshacías. Actualiza la agenda.');
      }
      return { ok: true, barber, time, date: lockDate, released: false };
    } finally {
      if (acquired.length) await releaseTemporaryLocks(env, barber, lockDate, acquired, requestId);
    }
  }

  if (!reservation || reservation.barbero !== barber || reservation.archivedAt ||
      /^cancelad/i.test(String(reservation.estado || '')) ||
      reservation.estadoServicio === 'realizado') {
    throw httpError(404, 'La reserva de origen ya no está activa en tu agenda.');
  }
  const date = normalizeDate(reservation.fecha);
  const appointmentStart = parseTime(reservation.hora);
  const releaseStart = parseTime(time);
  const serviceDuration = durationOf(reservation);
  if (String(payload.date || date) !== date || appointmentStart === null ||
      releaseStart === null || releaseStart % 30 !== 0 ||
      releaseStart < appointmentStart + serviceDuration ||
      releaseStart + 30 > 24 * 60) {
    throw httpError(400, 'La media hora debe comenzar después del servicio y durar 30 minutos.');
  }
  const nowChile = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'America/Santiago',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23'
  }).format(new Date());
  if (date === todayInChile() && time <= nowChile) {
    throw httpError(400, 'No se pueden liberar horas que ya pasaron.');
  }
  const schedule = await loadDayConfiguration(env, date, barber);
  if (schedule.closed) throw httpError(409, 'La agenda está cerrada ese día.');
  if (schedule.hours.includes(time)) {
    throw httpError(409, 'Esa hora ya está abierta en la agenda; no necesita liberación.');
  }
  if (await isConflict(env, barber, date, time, 30, id)) {
    throw httpError(409, 'La media hora se cruza con otra reserva o bloqueo.');
  }
  const current = await databaseRequest(env, `${releasePath}.json`, {
    headers: { 'X-Firebase-ETag': 'true' }
  });
  if (current.value) {
    if (current.value.reservationId === id && current.value.barbero === barber) {
      return { ok: true, barber, time, date, released: true };
    }
    throw httpError(409, 'Esa media hora ya tiene una liberación activa.');
  }
  const createdAt = Date.now();
  const written = await databaseRequest(env, `${releasePath}.json`, {
    method: 'PUT',
    headers: { 'If-Match': current.etag || 'null_etag' },
    body: {
      reservationId: id,
      barbero: barber,
      fecha: date,
      hora: time,
      duracionMinutos: 30,
      createdAt
    }
  });
  if (!written.ok) throw httpError(409, 'La agenda cambió mientras liberabas la hora. Actualiza e inténtalo otra vez.');
  return { ok: true, barber, time, date, released: true };
}

async function rescheduleReservation(env, request, payload) {
  const authorization = request.headers.get('Authorization') || '';
  const idToken = authorization.startsWith('Bearer ') ? authorization.slice(7) : '';
  const user = await lookupUser(env, idToken);
  if (user.role !== 'admin') throw httpError(403, 'Solo James o Palma Codes pueden reprogramar reservas.');
  const barber = normalizeBarber(payload.barber || payload.barbero);
  const id = String(payload.reservationId || '').trim();
  if (!/^[A-Za-z0-9_-]{8,128}$/.test(id)) throw httpError(400, 'El identificador de la reserva no es válido.');
  const date = normalizeDate(payload.date || payload.fecha);
  const time = normalizeTime(payload.time || payload.hora);
  const path = barber === 'Alberto' ? 'reservasalberto' : 'reservas';
  const current = (await databaseRequest(env, `${path}/${id}.json`)).value;
  if (!current || current.barbero !== barber) throw httpError(404, 'La reserva ya no está activa.');
  await normalizeServices(String(current.servicios || '').split(' + '), barber, env);
  const duration = durationOf(current);
  const { closed, hours } = await loadDayConfiguration(env, date, barber);
  if (closed || !hours.includes(time)) {
    throw httpError(409, 'El nuevo horario no está disponible en la agenda.');
  }
  if (await isConflict(env, barber, date, time, duration, id)) {
    throw httpError(409, 'El nuevo horario acaba de ocuparse.');
  }
  const newKeys = lockKeys(date, barber, time, duration);
  const oldKeys = Array.isArray(current.slotLockKeys) && current.slotLockKeys.length
    ? current.slotLockKeys
    : lockKeys(current.fecha, barber, current.hora, duration);
  const keysToAcquire = date === current.fecha
    ? newKeys.filter(key => !oldKeys.includes(key))
    : newKeys;
  const requestId = secureRandomToken();
  const acquired = [];
  try {
    for (const key of keysToAcquire) {
      await acquireLock(env, barber, date, key, requestId);
      acquired.push(key);
    }
    const oldLocks = await loadLocks(env, barber, current.fecha);
    const oldPublicPath = `reservas_publicas/${current.fecha}/${id}`;
    const publicReservation = (await databaseRequest(env, `${oldPublicPath}.json`)).value;
    const updatedAt = Date.now();
    const updates = {
      [`${path}/${id}/fecha`]: date,
      [`${path}/${id}/hora`]: time,
      [`${path}/${id}/slotLockKeys`]: newKeys,
      [`${path}/${id}/updatedAt`]: updatedAt,
      [`${path}/${id}/rescheduledAt`]: updatedAt,
      [`${path}/${id}/recordatorioEnviado`]: false,
      [`${path}/${id}/recordatorioEstado`]: 'sin_enviar',
      [`${path}/${id}/recordatorioEnviadoAt`]: null,
      [`${path}/${id}/recordatorioPendienteAt`]: null
    };
    if (publicReservation) {
      const nextPublic = {
        ...publicReservation,
        fecha: date,
        hora: time,
        recordatorioEstado: 'sin_enviar'
      };
      delete nextPublic.recordatorioEnviadoAt;
      delete nextPublic.recordatorioPendienteAt;
      updates[`reservas_publicas/${date}/${id}`] = nextPublic;
      if (current.fecha !== date) updates[oldPublicPath] = null;
    }
    for (const [key, lock] of Object.entries(oldLocks)) {
      if (lock && lockReservationId(lock) === id && !newKeys.includes(key)) {
        updates[`${barber === 'Alberto' ? 'bloqueosalberto' : 'bloqueos'}/${current.fecha}/${key}`] = null;
      }
    }
    await databaseRequest(env, '.json', { method: 'PATCH', body: updates });
    await finalizeLocks(env, barber, date, acquired, requestId, id);
    return { ok: true, reservationId: id, barber, date, time };
  } catch (error) {
    try { await releaseTemporaryLocks(env, barber, date, acquired, requestId); }
    catch (cleanupError) { console.error('Reschedule lock cleanup failed:', cleanupError); }
    throw error;
  }
}

export async function onRequestGet({ request, env }) {
  try {
    assertLocalFirebaseEmulators(request, env);
    assertSameOrigin(request);
    const url = new URL(request.url);
    if (url.searchParams.get('screen') === 'today') {
      return jsonResponse(200, { reservations: await publicTodaySchedule(env) });
    }
    if (url.searchParams.get('catalog') === '1') {
      await loadConfiguredServices(env);
      const products = await publicCatalog(env);
      return jsonResponse(200, {
        services: SERVICES.map(({ name, price, duration, alberto }) => ({ name, price, duration, alberto })),
        products
      });
    }
    const barber = normalizeBookingBarber(url.searchParams.get('barber'));
    const date = normalizeDate(url.searchParams.get('date'));
    const names = String(url.searchParams.get('services') || '').split('|').filter(Boolean);
    const services = await normalizeServices(names, barber === 'Alberto' ? 'Alberto' : 'James', env);
    const productId = url.searchParams.get('productId');
    const product = productId
      ? barber !== 'Alberto'
        ? await getProduct(env, productId)
        : (() => { throw httpError(400, 'Los productos solo se pueden agregar a una reserva con James.'); })()
      : null;
    if (barber === 'auto') {
      const availability = await availableBarbersByHour(env, date, services, product);
      return jsonResponse(200, { barber, date, ...availability });
    }
    const available = await availableHours(env, barber, date, services, product);
    return jsonResponse(200, {
      barber,
      date,
      availableHours: available,
      availableBarbersByHour: Object.fromEntries(available.map(hour => [hour, [barber]]))
    });
  } catch (error) {
    const status = Number.isInteger(error.status) ? error.status : 500;
    if (status >= 500) console.error('Booking availability failed:', error);
    return jsonResponse(status, { error: status === 500 ? 'No se pudo consultar la disponibilidad.' : error.message });
  }
}

export async function onRequestPost({ request, env }) {
  try {
    assertLocalFirebaseEmulators(request, env);
    assertSameOrigin(request, true);
    if (!request.headers.get('Content-Type')?.toLowerCase().includes('application/json')) {
      throw httpError(415, 'Se requiere application/json.');
    }
    const payload = await readJsonBody(request);
    if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
      throw httpError(400, 'La solicitud no es válida.');
    }
    if (payload.action === 'create') {
      const result = await createReservation(env, request, payload);
      return jsonResponse(201, result);
    }
    if (payload.action === 'lookupCustomerName') {
      const phone = normalizePhone(payload.phone);
      await rateLimitCustomerLookup(env, request, phone);
      return jsonResponse(200, await lookupCustomerFirstName(env, phone));
    }
    if (payload.action === 'listMine') {
      const reservations = await customerReservations(env, payload.entries);
      return jsonResponse(200, { reservations });
    }
    if (payload.action === 'cancel') {
      const result = await cancelReservation(env, payload);
      return jsonResponse(200, result);
    }
    if (payload.action === 'cancelStaff') {
      const result = await cancelAlbertoReservationAsStaff(env, request, payload);
      return jsonResponse(200, result);
    }
    if (payload.action === 'releaseSlot') {
      return jsonResponse(200, await manageReleasedSlot(env, request, payload));
    }
    if (payload.action === 'undoSlotRelease') {
      return jsonResponse(200, await manageReleasedSlot(env, request, payload, true));
    }
    if (payload.action === 'reschedule') {
      const result = await rescheduleReservation(env, request, payload);
      return jsonResponse(200, result);
    }
    throw httpError(400, 'La acción solicitada no es válida.');
  } catch (error) {
    const status = Number.isInteger(error.status) ? error.status : 500;
    if (status >= 500) console.error('Booking operation failed:', error);
    return jsonResponse(status, { error: status === 500 ? 'No se pudo completar la operación.' : error.message });
  }
}
