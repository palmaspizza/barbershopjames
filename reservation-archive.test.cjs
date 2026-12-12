const assert = require('node:assert/strict');
const test = require('node:test');
const { migrateOlderThan, threeMonthsBefore } = require('./reservation-archive.js');

function fakeDatabase(initialRecords, hooks = {}) {
  const values = {};
  Object.entries(initialRecords).forEach(([id, value]) => { values[`reservas/${id}`] = value; });

  function read(path) {
    if (Object.prototype.hasOwnProperty.call(values, path)) return values[path];
    const prefix = `${path}/`;
    const result = {};
    Object.entries(values).forEach(([key, value]) => {
      if (!key.startsWith(prefix)) return;
      const remainder = key.slice(prefix.length).split('/');
      let node = result;
      remainder.forEach((part, index) => {
        if (index === remainder.length - 1) node[part] = value;
        else node = node[part] || (node[part] = {});
      });
    });
    return Object.keys(result).length ? result : null;
  }

  function write(path, value) {
    Object.keys(values).forEach(key => {
      if (key === path || key.startsWith(`${path}/`)) delete values[key];
    });
    if (value !== null) values[path] = value;
  }

  function snapshot(path, value) {
    const entries = value && typeof value === 'object' && !Array.isArray(value)
      ? Object.entries(value)
      : [];
    return {
      key: path.split('/').pop(),
      ref: { path },
      val: () => value,
      forEach(callback) {
        entries.forEach(([key, childValue]) => callback({
          key,
          val: () => childValue
        }));
      }
    };
  }

  function reference(path) {
    const query = { orderBy: null, start: null, end: null, limit: Infinity };
    const ref = {
      orderByChild(key) { query.orderBy = key; return ref; },
      startAt(value) { query.start = value; return ref; },
      endAt(value) { query.end = value; return ref; },
      limitToFirst(value) { query.limit = value; return ref; },
      child(key) { return reference(`${path}/${key}`); },
      async once() {
        if (path === 'reservas' && query.orderBy) {
          const records = Object.entries(read(path) || {})
            .filter(([, reservation]) => {
              const date = reservation && reservation[query.orderBy];
              return (query.start === null || date >= query.start) &&
                (query.end === null || date <= query.end);
            })
            .sort(([idA, a], [idB, b]) =>
              String(a[query.orderBy]).localeCompare(String(b[query.orderBy])) || idA.localeCompare(idB)
            )
            .slice(0, query.limit);
          return snapshot(path, Object.fromEntries(records));
        }
        return snapshot(path, read(path));
      },
      async update(updates) {
        Object.entries(updates).forEach(([key, value]) => write(key, value));
      },
      async transaction(updater) {
        if (hooks.beforeTransaction) hooks.beforeTransaction(path, values);
        const current = read(path);
        const next = updater(current);
        if (next === undefined) return { committed: false, snapshot: snapshot(path, current) };
        write(path, next);
        return { committed: true, snapshot: snapshot(path, read(path)) };
      }
    };
    return ref;
  }

  return { ref: reference, read };
}

function reservation(fecha, nombre = 'Cliente') {
  return { nombre, fecha, hora: '11:00', servicios: 'Corte', barbero: 'James' };
}

test('three-month cutoff clamps to the last day of the target month', () => {
  assert.equal(threeMonthsBefore('2026-05-31'), '2026-02-28');
  assert.equal(threeMonthsBefore('2024-05-31'), '2024-02-29');
});

test('migration moves old reservations in batches and verifies active/archive counts', async () => {
  const db = fakeDatabase({
    old1: reservation('2026-05-01'),
    old2: reservation('2026-06-10'),
    cutoff: reservation('2026-09-12'),
    future: reservation('2026-09-13')
  });
  const progress = [];

  const result = await migrateOlderThan(db, '2026-09-12', {
    batchSize: 1,
    maxBatches: 10,
    archiveMetadata: { archivedAt: 123, archiveReason: 'retention_3_months' },
    onProgress: state => progress.push(state)
  });

  assert.deepEqual(result, { moved: 2, batches: 2, remaining: false, complete: true });
  assert.equal(db.read('reservas/old1'), null);
  assert.equal(db.read('reservas/old2'), null);
  assert.equal(db.read('reservas_archivadas/old1').archivedAt, 123);
  assert.equal(db.read('reservas_archivadas/old2').archiveReason, 'retention_3_months');
  assert.ok(db.read('reservas/cutoff'));
  assert.ok(db.read('reservas/future'));
  assert.equal(progress.length, 2);
});

test('migration preserves active data when an archive ID conflicts', async () => {
  const db = fakeDatabase({ old: reservation('2026-05-01') });
  await db.ref('reservas_archivadas').update({
    'reservas_archivadas/old': reservation('2026-05-01', 'Otra persona')
  });

  await assert.rejects(
    migrateOlderThan(db, '2026-09-12'),
    /Ya existe una reserva distinta/
  );
  assert.equal(db.read('reservas/old').nombre, 'Cliente');
});

test('migration retains an active record changed concurrently after the archive copy', async () => {
  const original = reservation('2026-05-01');
  const changed = { ...original, nombre: 'Actualizado' };
  let changedOnce = false;
  const db = fakeDatabase({ old: original }, {
    beforeTransaction(path, values) {
      if (path === 'reservas/old' && !changedOnce) {
        changedOnce = true;
        values[path] = changed;
      }
    }
  });

  await assert.rejects(
    migrateOlderThan(db, '2026-09-12'),
    /revisa el estado/
  );
  assert.equal(db.read('reservas/old').nombre, 'Actualizado');
  assert.equal(db.read('reservas_archivadas/old').nombre, 'Cliente');
});
