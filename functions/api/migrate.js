// Migración REAL de reservas: invitado -> cuenta Google.
// No copia nada: traspasa la propiedad (ownerUid) de las reservas, sus bloqueos de horario, el chat y el
// perfil del cliente a la cuenta Google, de modo que desde cualquier celular se pueda ver, cambiar y cancelar.
// Seguridad: el servidor NUNCA confía en lo que diga el navegador. Exige
//   1) un idToken válido de una cuenta Google con correo verificado, y
//   2) que el invitado antiguo haya dejado un "claim" en account_migrations/<uid> (solo esa sesión puede
//      escribirlo, las reglas lo impiden a cualquier otra) apuntando al MISMO correo de esa cuenta Google.
// Las reservas que se mueven se buscan en la base de datos por ownerUid real, no por lo que traiga el claim.
import { database } from './mi-reserva.js';
import { assertLocalFirebaseEmulators } from './firebase-emulator.js';

const API_KEY = 'AIzaSyBHLlV9HDfa1v-Uz4YVcbt3vQGByhNFYus';
const UID = /^[A-Za-z0-9_-]{6,128}$/;
const RESERVATION_ID = /^[A-Za-z0-9_-]{8,128}$/;
const PROFILE_ID = /^[A-Za-z0-9_-]{1,256}$/;
const CHAT_ID = /^[^.$#[\]/\s]{1,200}$/;
const BARBERS = ['James', 'Alberto'];

const reply = (status, body) => new Response(JSON.stringify(body), {
  status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
const normalizeEmail = value => String(value || '').trim().toLowerCase();
const reservationsPath = barber => barber === 'Alberto' ? 'reservasalberto' : 'reservas';
const locksPath = barber => barber === 'Alberto' ? 'bloqueosalberto' : 'bloqueos';
const isActive = r => Boolean(r) && !r.archivedAt && !/^cancelad/i.test(String(r.estado || ''));

async function lookupGoogleUser(idToken, origin, env) {
  const emulatorHost = String(env.FIREBASE_AUTH_EMULATOR_HOST || '').trim();
  const emulatorProject = String(env.FIREBASE_EMULATOR_PROJECT_ID || '').trim();
  if (emulatorHost &&
      (!/^(127\.0\.0\.1|localhost):9099$/.test(emulatorHost) ||
        !/^demo-[A-Za-z0-9-]+$/.test(emulatorProject))) {
    throw new Error('Local Auth emulation requires loopback and a demo-* project.');
  }
  const authUrl = emulatorHost
    ? `http://${emulatorHost}/identitytoolkit.googleapis.com/v1/accounts:lookup?key=demo-api-key`
    : `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${API_KEY}`;
  const response = await fetch(authUrl, {
    method: 'POST', headers: { 'Content-Type': 'application/json', Referer: `${origin}/` },
    body: JSON.stringify({ idToken: String(idToken || '') }) });
  const user = response.ok && (await response.json()).users?.[0];
  if (!user || !user.email || user.emailVerified === false) return null;
  if (!(user.providerUserInfo || []).some(provider => provider.providerId === 'google.com')) return null;
  return user;
}

// `db(path, method, body, query)` es el cliente de Realtime Database de mi-reserva.js (o uno falso en pruebas).
export async function migrate(db, { newUid, email, oldUid, clienteId }) {
  if (!UID.test(String(oldUid || ''))) return { status: 400, body: { error: 'uid' } };
  if (newUid === oldUid) return { status: 200, body: { ok: true, moved: 0, same: true } };

  const claim = await db(`account_migrations/${oldUid}`);
  if (!claim || claim.sourceUid !== oldUid || normalizeEmail(claim.targetEmail) !== normalizeEmail(email)) {
    return { status: 403, body: { error: 'claim' } };
  }
  if (claim.migratedTo && claim.migratedTo !== newUid) return { status: 409, body: { error: 'taken' } };

  const updates = {};
  const moved = [];
  const movedRows = [];
  const lockCache = new Map();
  const readLocks = async (barber, date) => {
    const key = `${barber}|${date}`;
    if (!lockCache.has(key)) lockCache.set(key, (await db(`${locksPath(barber)}/${date}`)) || {});
    return lockCache.get(key);
  };

  for (const barber of BARBERS) {
    const rows = (await db(reservationsPath(barber), 'GET', undefined,
      `?orderBy="ownerUid"&equalTo=${JSON.stringify(oldUid)}`)) || {};
    for (const [id, r] of Object.entries(rows)) {
      if (!RESERVATION_ID.test(id) || !r || r.ownerUid !== oldUid) continue;
      const root = `${reservationsPath(barber)}/${id}`;
      updates[`${root}/ownerUid`] = newUid;
      if (r.userId) updates[`${root}/userId`] = newUid;
      moved.push(id);
      movedRows.push({ id, barber, root, r });
      if (!isActive(r)) continue;
      updates[`users/${newUid}/bookings/${id}`] = {
        barber, reservationId: id, createdAt: Number(r.createdAt || r.timestamp) || Date.now() };
      updates[`users/${oldUid}/bookings/${id}`] = null;
      // Los bloqueos de horario también pasan a la nueva cuenta: las reglas exigen ser su dueño para cancelar.
      if (/^\d{4}-\d{2}-\d{2}$/.test(String(r.fecha || ''))) {
        const locks = await readLocks(barber, r.fecha);
        for (const [slot, lock] of Object.entries(locks)) {
          if (lock && lock.ownerUid === oldUid &&
              [lock.reservationId, lock.reservaId, lock.requestId].includes(id)) {
            updates[`${locksPath(barber)}/${r.fecha}/${slot}/ownerUid`] = newUid;
          }
        }
        const hhmm = String(r.hora || '').slice(0, 5).replace(':', '');
        if (/^\d{4}$/.test(hhmm)) {
          const occupancyPath = `ocupacion_reservas/${r.fecha}/${barber.toLowerCase()}/${hhmm}`;
          const occupancy = await db(occupancyPath);
          if (occupancy && occupancy.ownerUid === oldUid) updates[`${occupancyPath}/ownerUid`] = newUid;
        }
      }
    }
  }

  // Copias antiguas (versión anterior de "Migrar mis reservas"): se borran para que no tapen los datos reales.
  const legacy = (await db(`users/${newUid}/migratedReservations`)) || {};
  for (const [id, entry] of Object.entries(legacy)) {
    if (entry && entry.sourceOwnerUid === oldUid && RESERVATION_ID.test(id)) {
      updates[`users/${newUid}/migratedReservations/${id}`] = null;
    }
  }

  // Chat de la sesión anterior.
  const chatId = String(claim.chatId || '');
  if (CHAT_ID.test(chatId)) {
    const chat = await db(`chats/${chatId}`);
    if (chat && chat.clienteUid === oldUid) updates[`chats/${chatId}/clienteUid`] = newUid;
  }

  // Perfil del cliente: sin duplicados.
  let profileId = '';
  const oldProfileId = String(clienteId || (claim.profile && claim.profile.clienteId) || '');
  if (PROFILE_ID.test(oldProfileId)) {
    const oldProfile = await db(`clientes/${oldProfileId}`);
    if (oldProfile && oldProfile.clienteUid === oldUid) {
      const account = (await db(`users/${newUid}`)) || {};
      const target = String(account.clientProfileId || `uid_${newUid}`);
      const existing = target !== oldProfileId ? await db(`clientes/${target}`) : null;
      if (!account.clientProfileId && !existing && /^uid_[A-Za-z0-9_-]+$/.test(oldProfileId)) {
        // La cuenta Google no tenía perfil: el del invitado pasa a ser el de la cuenta (cero duplicados).
        updates[`clientes/${oldProfileId}/clienteUid`] = newUid;
        updates[`users/${newUid}/clientProfileId`] = oldProfileId;
        profileId = oldProfileId;
      } else {
        // La cuenta ya tenía perfil: las citas movidas quedan enlazadas a ese perfil.
        updates[`clientes/${oldProfileId}/clienteUid`] = newUid;
        if (target !== oldProfileId) updates[`clientes/${oldProfileId}/fusionadoEn`] = target;
        profileId = target;
        movedRows.forEach(({ root, r }) => {
          if (r.clienteId === oldProfileId && target !== oldProfileId) updates[`${root}/clienteId`] = target;
        });
      }
    }
  }

  updates[`account_migrations/${oldUid}/migratedTo`] = newUid;
  updates[`account_migrations/${oldUid}/migratedAt`] = Date.now();
  // Un PATCH en la raíz aplica todos los cambios juntos o ninguno.
  await db('', 'PATCH', updates);
  return { status: 200, body: { ok: true, moved: moved.length, reservations: moved, clientProfileId: profileId } };
}

export async function onRequestPost({ request, env }) {
  try {
    assertLocalFirebaseEmulators(request, env);
  } catch (error) {
    return reply(503, { error: 'local_emulator_required' });
  }
  const origin = new URL(request.url).origin;
  if (request.headers.get('Origin') !== origin) return reply(403, { error: 'origin' });
  if (!env.FIREBASE_CLIENT_EMAIL || !env.FIREBASE_PRIVATE_KEY) return reply(503, { error: 'config' });
  try {
    const { idToken, oldUid, clienteId } = await request.json();
    const user = await lookupGoogleUser(idToken, origin, env);
    if (!user) return reply(401, { error: 'token' });
    const db = await database(env);
    const { status, body } = await migrate(db, { newUid: user.localId, email: user.email, oldUid, clienteId });
    return reply(status, body);
  } catch (error) {
    console.error('migrate:', error);
    return reply(500, { error: 'server' });
  }
}
