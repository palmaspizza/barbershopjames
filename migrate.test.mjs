import test from 'node:test';
import assert from 'node:assert/strict';
import { migrate } from './migrate.js';

// Base de datos falsa en memoria con la misma interfaz que database(env).
function fakeDb(initial) {
  const root = structuredClone(initial);
  const get = path => path.split('/').filter(Boolean).reduce((n, k) => (n == null ? n : n[k]), root);
  const set = (path, value) => {
    const keys = path.split('/').filter(Boolean);
    let node = root;
    keys.slice(0, -1).forEach(k => { node = node[k] = node[k] ?? {}; });
    if (value === null) delete node[keys.at(-1)]; else node[keys.at(-1)] = value;
  };
  const db = async (path, method = 'GET', body, query = '') => {
    if (method === 'PATCH') { Object.entries(body).forEach(([p, v]) => set(p, v)); return body; }
    const value = get(path) ?? null;
    const m = /orderBy="(\w+)"&equalTo=(".*")/.exec(query);
    if (m && value) return Object.fromEntries(Object.entries(value).filter(([, r]) => r[m[1]] === JSON.parse(m[2])));
    return value;
  };
  db.root = root;
  return db;
}

const OLD = 'oldAnonUid1234', NEW = 'googleUid5678', MAIL = 'cliente@gmail.com';
const reserva = (extra = {}) => ({ nombre: 'Juan Perez', barbero: 'James', fecha: '2026-12-28', hora: '10:30',
  servicios: 'Corte', telefono: '56912345678', ownerUid: OLD, userId: OLD, requestId: 'res_abcdef12',
  duracionMinutos: 30, estado: 'confirmada', createdAt: 1, slotLockKeys: ['k1'], clienteId: `uid_${OLD}_x`, ...extra });
const base = () => ({
  account_migrations: { [OLD]: { sourceUid: OLD, targetEmail: MAIL, createdAt: 1, chatId: 'chat1', reservations: {} } },
  reservas: { res_abcdef12: reserva(), res_cancel01: reserva({ estado: 'cancelada', archivedAt: 5 }),
    res_ajena001: reserva({ ownerUid: 'otro', userId: 'otro' }) },
  bloqueos: { '2026-12-28': { k1: { ownerUid: OLD, requestId: 'res_abcdef12', reservationId: 'res_abcdef12' },
    k2: { ownerUid: 'otro', requestId: 'zzz' } } },
  ocupacion_reservas: { '2026-12-28': { james: { '1030': { ownerUid: OLD, requestId: 'res_abcdef12' } } } },
  chats: { chat1: { clienteUid: OLD } },
  clientes: { [`uid_${OLD}_x`]: { clienteUid: OLD, nombreDisplay: 'Juan', telefono: '56912345678' } },
  users: { [NEW]: { migratedReservations: { res_abcdef12: { sourceOwnerUid: OLD, reservation: reserva() } } } }
});

test('traspasa solo lo del invitado y reutiliza su perfil (sin duplicados)', async () => {
  const db = fakeDb(base());
  const { status, body } = await migrate(db, { newUid: NEW, email: MAIL, oldUid: OLD, clienteId: `uid_${OLD}_x` });
  assert.equal(status, 200);
  assert.deepEqual(body.reservations.sort(), ['res_abcdef12', 'res_cancel01']);
  const r = db.root;
  assert.equal(r.reservas.res_abcdef12.ownerUid, NEW);
  assert.equal(r.reservas.res_abcdef12.userId, NEW);
  assert.equal(r.reservas.res_ajena001.ownerUid, 'otro');           // la de otra persona no se toca
  assert.equal(r.bloqueos['2026-12-28'].k1.ownerUid, NEW);
  assert.equal(r.bloqueos['2026-12-28'].k2.ownerUid, 'otro');
  assert.equal(r.ocupacion_reservas['2026-12-28'].james['1030'].ownerUid, NEW);
  assert.equal(r.chats.chat1.clienteUid, NEW);
  assert.equal(r.users[NEW].bookings.res_abcdef12.barber, 'James');
  assert.equal(r.users[NEW].bookings.res_cancel01, undefined);       // las canceladas no se indexan
  assert.deepEqual(r.users[NEW].migratedReservations ?? {}, {});        // copias viejas eliminadas
  assert.equal(r.users[NEW].clientProfileId, `uid_${OLD}_x`);
  assert.equal(r.clientes[`uid_${OLD}_x`].clienteUid, NEW);
  assert.equal(r.account_migrations[OLD].migratedTo, NEW);
});

test('si la cuenta ya tenía perfil, las citas se enlazan a ese perfil', async () => {
  const data = base();
  data.users[NEW].clientProfileId = `uid_${NEW}`;
  data.clientes[`uid_${NEW}`] = { clienteUid: NEW, nombreDisplay: 'Juan' };
  const db = fakeDb(data);
  const { body } = await migrate(db, { newUid: NEW, email: MAIL, oldUid: OLD, clienteId: `uid_${OLD}_x` });
  assert.equal(body.clientProfileId, `uid_${NEW}`);
  assert.equal(db.root.reservas.res_abcdef12.clienteId, `uid_${NEW}`);
  assert.equal(db.root.clientes[`uid_${OLD}_x`].fusionadoEn, `uid_${NEW}`);
});

test('rechaza otro correo, claim inexistente o cuenta ya traspasada a otra persona', async () => {
  let db = fakeDb(base());
  assert.equal((await migrate(db, { newUid: NEW, email: 'otro@gmail.com', oldUid: OLD })).status, 403);
  assert.equal(db.root.reservas.res_abcdef12.ownerUid, OLD);
  assert.equal((await migrate(db, { newUid: NEW, email: MAIL, oldUid: 'sinclaim1234' })).status, 403);
  const data = base(); data.account_migrations[OLD].migratedTo = 'alguienMas999';
  assert.equal((await migrate(fakeDb(data), { newUid: NEW, email: MAIL, oldUid: OLD })).status, 409);
  assert.equal((await migrate(db, { newUid: NEW, email: MAIL, oldUid: '../x' })).status, 400);
});

test('es idempotente: repetirlo no rompe nada', async () => {
  const db = fakeDb(base());
  await migrate(db, { newUid: NEW, email: MAIL, oldUid: OLD, clienteId: `uid_${OLD}_x` });
  const again = await migrate(db, { newUid: NEW, email: MAIL, oldUid: OLD, clienteId: `uid_${OLD}_x` });
  assert.equal(again.status, 200);
  assert.equal(again.body.moved, 0);
  assert.equal(db.root.reservas.res_abcdef12.ownerUid, NEW);
});
