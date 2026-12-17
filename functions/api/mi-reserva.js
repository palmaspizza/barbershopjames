// Enlace personal por reserva: ver y cancelar SOLO esa cita, desde cualquier navegador.
const API_KEY = 'AIzaSyBHLlV9HDfa1v-Uz4YVcbt3vQGByhNFYus';
const DB = 'https://jeisonstyle-1530f-default-rtdb.firebaseio.com';
const NTFY = { James: ['james-barber-shop-2026'], Alberto: ['james-barber-shop-2026', 'alberto-james-barber-shop-2026'] };
const enc = new TextEncoder();
const b64 = data => btoa(String.fromCharCode(...new Uint8Array(data)))
  .replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const reply = (status, body) => new Response(JSON.stringify(body), {
  status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
const pathOf = barber => barber === 'Alberto' ? 'reservasalberto' : 'reservas';

async function sign(env, barber, id) {
  const key = await crypto.subtle.importKey('raw', enc.encode(env.DEVICE_COOKIE_SECRET),
    { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return b64(await crypto.subtle.sign('HMAC', key, enc.encode(`link:${barber}:${id}`)));
}

async function accessToken(env) {
  const pem = env.FIREBASE_PRIVATE_KEY.replace(/\\n/g, '\n').replace(/-----[^-]+-----|\s/g, '');
  const key = await crypto.subtle.importKey('pkcs8', Uint8Array.from(atob(pem), c => c.charCodeAt(0)),
    { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['sign']);
  const now = Math.floor(Date.now() / 1000);
  const part = value => b64(enc.encode(JSON.stringify(value)));
  const unsigned = `${part({ alg: 'RS256', typ: 'JWT' })}.${part({
    iss: env.FIREBASE_CLIENT_EMAIL, iat: now, exp: now + 3600, aud: 'https://oauth2.googleapis.com/token',
    scope: 'https://www.googleapis.com/auth/firebase.database https://www.googleapis.com/auth/userinfo.email' })}`;
  const jwt = `${unsigned}.${b64(await crypto.subtle.sign('RSASSA-PKCS1-v1_5', key, enc.encode(unsigned)))}`;
  const response = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: jwt })
  });
  if (!response.ok) throw new Error(`oauth ${response.status}`);
  return (await response.json()).access_token;
}

export async function database(env) {
  const token = await accessToken(env);
  return async (path, method = 'GET', body, query = '') => {
    const response = await fetch(`${DB}/${path}.json${query}`, {
      method, headers: { Authorization: `Bearer ${token}` }, body: body && JSON.stringify(body) });
    if (!response.ok) throw new Error(`db ${response.status} ${path}`);
    return response.json();
  };
}

async function isStaff(idToken, origin) {
  const response = await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${API_KEY}`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', Referer: `${origin}/` },
    body: JSON.stringify({ idToken: String(idToken || '') }) });
  const user = response.ok && (await response.json()).users?.[0];
  return Boolean(user && (['james@palmacodes.cl', 'palmacodes@palmacodes.cl'].includes(user.email) ||
    (user.localId === 'F73qJEUW4iOdpld7FsG1tfYYO4i1' && user.email === 'alberto@barberiajames.cl')));
}

// Búsqueda por WhatsApp + día de la semana, con límite de intentos.
async function find(request, env, phone, day) {
  const digits = String(phone || '').replace(/\D/g, '').slice(-8);
  if (digits.length !== 8 || !/^[0-6]$/.test(String(day))) return reply(400, { error: 'data' });
  const db = await database(env);
  const now = new Date().toISOString();
  const ip = request.headers.get('CF-Connecting-IP') || 'x';
  for (const [name, limit] of [[`ip|${ip}|${now.slice(0, 13)}`, 10], [`tel|${digits}|${now.slice(0, 10)}`, 8]]) {
    const path = `recovery_rate/${await sign(env, 'rate', name)}`;
    const count = (await db(path) || 0) + 1;
    if (count > limit) return reply(429, { error: 'limit' });
    await db(path, 'PUT', count);
  }
  const today = new Date().toLocaleDateString('sv-SE', { timeZone: 'America/Santiago' });
  const results = [];
  for (const barber of ['James', 'Alberto']) {
    const all = await db(pathOf(barber), 'GET', undefined, `?orderBy="fecha"&startAt="${today}"`)
      .catch(() => db(pathOf(barber)));
    for (const [id, r] of Object.entries(all || {})) {
      if (r.archivedAt || /^cancelad/i.test(r.estado || '') || !(r.fecha >= today)) continue;
      if (String(r.telefono || '').replace(/\D/g, '').slice(-8) !== digits) continue;
      if (new Date(`${r.fecha}T12:00:00Z`).getUTCDay() !== Number(day)) continue;
      results.push({ key: `${barber}.${id}.${await sign(env, barber, id)}`, label: `${r.fecha} ${r.hora} con ${barber}` });
    }
  }
  return reply(200, { results });
}

export async function onRequestPost({ request, env }) {
  const origin = new URL(request.url).origin;
  if (request.headers.get('Origin') !== origin) return reply(403, { error: 'origin' });
  if (!env.DEVICE_COOKIE_SECRET || !env.FIREBASE_CLIENT_EMAIL || !env.FIREBASE_PRIVATE_KEY) {
    return reply(503, { error: 'config' });
  }
  try {
    const { action, idToken, key, barber: askedBarber, id: askedId, phone, day } = await request.json();
    if (action === 'sign') {
      if (!await isStaff(idToken, origin)) return reply(403, { error: 'staff' });
      return reply(200, { signature: await sign(env, askedBarber, askedId) });
    }
    if (action === 'find') return find(request, env, phone, day);
    const [barber, id, signature] = String(key || '').split('.');
    if (!NTFY[barber] || !/^[A-Za-z0-9_-]{8,128}$/.test(id || '') || signature !== await sign(env, barber, id)) {
      return reply(404, { error: 'link' });
    }
    const db = await database(env);
    const r = await db(`${pathOf(barber)}/${id}`);
    const today = new Date().toLocaleDateString('sv-SE', { timeZone: 'America/Santiago' });
    if (!r || r.archivedAt || /^cancelad/i.test(r.estado || '') || r.fecha < today) return reply(404, { error: 'inactive' });
    const view = { nombre: String(r.nombre || '').split(' ')[0], barbero: barber,
      fecha: r.fecha, hora: r.hora, servicios: r.servicios };
    if (action !== 'cancel') return reply(200, view);

    const now = Date.now();
    const root = `${pathOf(barber)}/${id}`;
    const updates = {
      [`${root}/estado`]: 'cancelada', [`${root}/archivedAt`]: now, [`${root}/cancelledAt`]: now,
      [`${root}/archiveReason`]: 'cancelada_por_cliente',
      [`reservas_publicas/${r.fecha}/${id}`]: null,
      [`ocupacion_reservas/${r.fecha}/${barber.toLowerCase()}/${r.hora.slice(0, 5).replace(':', '')}`]: null,
      'tvpanel_alerts/latest': { eventId: `cancel_${id}_${now}`, eventType: 'cancelled', reservationId: id,
        date: r.fecha, time: r.hora.slice(0, 5), barber, createdAt: now }
    };
    const locks = barber === 'Alberto' ? 'bloqueosalberto' : 'bloqueos';
    for (const [slot, lock] of Object.entries(await db(`${locks}/${r.fecha}`) || {})) {
      if ([lock?.reservationId, lock?.reservaId, lock?.requestId].includes(id)) updates[`${locks}/${r.fecha}/${slot}`] = null;
    }
    // Un PATCH en la raíz aplica todos los cambios juntos o ninguno.
    await db('', 'PATCH', updates);
    await Promise.allSettled(NTFY[barber].map(topic => fetch(`https://ntfy.sh/${topic}`, {
      method: 'POST', headers: { Title: `Reserva cancelada - ${barber}`, Tags: 'calendar,scissors' },
      body: `${r.nombre} canceló ${r.fecha} ${r.hora} (${r.servicios})` })));
    return reply(200, { cancelled: true });
  } catch (error) {
    console.error('mi-reserva:', error);
    return reply(500, { error: 'server' });
  }
}
