const assert = require('node:assert/strict');
const test = require('node:test');

globalThis.JBBookingPolicy = require('./booking-policy.js');
require('./booking-client.js');

function nextFutureDateForWeekday(weekday) {
  const dateParts = Object.fromEntries(new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Santiago',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).formatToParts(new Date()).map(part => [part.type, part.value]));
  const date = new Date(Date.UTC(
    Number(dateParts.year),
    Number(dateParts.month) - 1,
    Number(dateParts.day) + 1
  ));
  while (date.getUTCDay() !== weekday) date.setUTCDate(date.getUTCDate() + 1);
  return date.toISOString().slice(0, 10);
}

const MONDAY_DATE = nextFutureDateForWeekday(1);
const TUESDAY_DATE = nextFutureDateForWeekday(2);
const WEDNESDAY_DATE = nextFutureDateForWeekday(3);

function fakeDatabase(values, failingPath, readError, readLog = []) {
  const read = path => {
    if (Object.prototype.hasOwnProperty.call(values, path)) return values[path];
    const parts = path.split('/');
    for (let index = parts.length - 1; index > 0; index -= 1) {
      const parentPath = parts.slice(0, index).join('/');
      if (!Object.prototype.hasOwnProperty.call(values, parentPath)) continue;
      return parts.slice(index).reduce((value, part) =>
        value && Object.prototype.hasOwnProperty.call(value, part) ? value[part] : null,
      values[parentPath]);
    }
    return null;
  };
  return {
    ref(path) {
      const query = {};
      const reference = {
        orderByChild(field) {
          query.orderByChild = field;
          return reference;
        },
        orderByKey() {
          query.orderByKey = true;
          return reference;
        },
        equalTo(value) {
          query.equalTo = value;
          return reference;
        },
        startAt(value) {
          query.startAt = value;
          return reference;
        },
        endAt(value) {
          query.endAt = value;
          return reference;
        },
        limitToLast(value) {
          query.limitToLast = value;
          return reference;
        },
        limitToFirst(value) {
          query.limitToFirst = value;
          return reference;
        },
        once: async () => {
          if (path === failingPath) throw readError;
          readLog.push({ path, ...query });
          let result = read(path);
          if (query.orderByChild || query.orderByKey) {
            let entries = Object.entries(result || {});
            const keyFor = ([key, value]) => query.orderByChild ? value && value[query.orderByChild] : key;
            if (query.equalTo !== undefined) {
              entries = entries.filter(entry => keyFor(entry) === query.equalTo);
            }
            if (query.startAt !== undefined) {
              entries = entries.filter(entry => keyFor(entry) >= query.startAt);
            }
            if (query.endAt !== undefined) {
              entries = entries.filter(entry => keyFor(entry) <= query.endAt);
            }
            if (query.limitToLast !== undefined) entries = entries.slice(-query.limitToLast);
            if (query.limitToFirst !== undefined) entries = entries.slice(0, query.limitToFirst);
            result = Object.fromEntries(entries);
          }
          return {
            val: () => result,
            forEach(callback) {
              Object.entries(result || {}).forEach(([key, value]) =>
                callback({ key, val: () => value })
              );
            }
          };
        }
      };
      return reference;
    }
  };
}

function fakeRealtimeDatabase(initialValues) {
  const values = { ...initialValues };
  const read = path => {
    if (Object.prototype.hasOwnProperty.call(values, path)) return values[path];
    const parts = String(path || '').split('/');
    for (let index = parts.length - 1; index > 0; index -= 1) {
      const parentPath = parts.slice(0, index).join('/');
      if (!Object.prototype.hasOwnProperty.call(values, parentPath)) continue;
      return parts.slice(index).reduce((value, part) =>
        value && Object.prototype.hasOwnProperty.call(value, part) ? value[part] : null,
      values[parentPath]);
    }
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
  };
  const write = (path, value) => {
    path = String(path || '');
    Object.keys(values).forEach(key => {
      if (key === path || key.startsWith(`${path}/`)) delete values[key];
    });
    if (value !== null) values[path] = value;
  };
  let pushCounter = 0;
  return {
    ref(path) {
      path = String(path || '');
      const query = {};
      const reference = {
        push() {
          pushCounter += 1;
          return { key: `generated_${Date.now()}_${pushCounter}` };
        },
        orderByChild(field) {
          query.orderByChild = field;
          return reference;
        },
        orderByKey() {
          query.orderByKey = true;
          return reference;
        },
        equalTo(value) {
          query.equalTo = value;
          return reference;
        },
        startAt(value) {
          query.startAt = value;
          return reference;
        },
        endAt(value) {
          query.endAt = value;
          return reference;
        },
        limitToLast(value) {
          query.limitToLast = value;
          return reference;
        },
        limitToFirst(value) {
          query.limitToFirst = value;
          return reference;
        },
        once: async () => {
          let result = read(path);
          if (query.orderByChild || query.orderByKey) {
            let entries = Object.entries(result || {});
            const keyFor = ([key, value]) => query.orderByChild ? value && value[query.orderByChild] : key;
            if (query.equalTo !== undefined) {
              entries = entries.filter(entry => keyFor(entry) === query.equalTo);
            }
            if (query.startAt !== undefined) {
              entries = entries.filter(entry => keyFor(entry) >= query.startAt);
            }
            if (query.endAt !== undefined) {
              entries = entries.filter(entry => keyFor(entry) <= query.endAt);
            }
            if (query.limitToLast !== undefined) entries = entries.slice(-query.limitToLast);
            if (query.limitToFirst !== undefined) entries = entries.slice(0, query.limitToFirst);
            result = Object.fromEntries(entries);
          }
          return {
            val: () => result,
            forEach(callback) {
              Object.entries(result || {}).forEach(([key, value]) =>
                callback({ key, val: () => value })
              );
            }
          };
        },
        update: async updates => {
          if (!path) {
            Object.entries(updates).forEach(([childPath, value]) => write(childPath, value));
            return;
          }
          const current = read(path) || {};
          write(path, { ...current, ...updates });
        },
        set: async value => write(path, value),
        remove: async () => write(path, null),
        transaction: async updater => {
          const current = read(path);
          const next = updater(current);
          if (next === undefined) return { committed: false, snapshot: { val: () => current } };
          write(path, next);
          return { committed: true, snapshot: { val: () => read(path) } };
        }
      };
      return reference;
    },
    read
  };
}

test('reservation prices prefer saved totals and derive missing totals from the service catalog', () => {
  assert.equal(JBBookingClient.getReservationTotal({ total: '$12.500', servicios: 'Corte Clásico' }), 12500);
  assert.equal(JBBookingClient.getReservationTotal({
    servicios: 'Corte Degradado + Lavado'
  }), 15000);
  assert.equal(JBBookingClient.getReservationTotal({
    servicios: 'Corte Clásico + Barba Express'
  }), 16000);
  assert.equal(JBBookingClient.getReservationTotal({
    servicios: 'Corte Clásico + Lavado + masaje capilar',
    promocion: {
      codigo: 'flyer25_diciembre_2026',
      extra: 'Lavado + masaje capilar',
      estado: 'usado'
    }
  }), 10000);
  assert.equal(JBBookingClient.getReservationTotal({ servicios: 'Servicio desconocido' }), null);
});

test('daily estimate includes derived prices when saved reservation totals are missing', () => {
  assert.equal(JBBookingClient.sumReservationTotals([
    { servicios: 'Corte Degradado' },
    { servicios: 'Barba Premium' },
    { total: 10000, servicios: 'Corte Clásico' },
    { servicios: 'Servicio desconocido' }
  ]), 34000);
});

test('canonical service names take precedence over presentation labels', () => {
  const services = JBBookingClient.normalizeServices([{
    label: 'Corte Clásico · $10.000',
    nombre: 'Corte Clásico'
  }], 'James');

  assert.deepEqual(services.map(service => service.name), ['Corte Clásico']);
});

test('legacy calendar service text parses canonical combinations without splitting service names', () => {
  assert.deepEqual(
    JBBookingClient.parseReservationServices('Corte Degradado + Lavado'),
    ['Corte Degradado + Lavado']
  );
  assert.deepEqual(
    JBBookingClient.parseReservationServices('Corte Clásico + Barba Express'),
    ['Corte Clásico', 'Barba Express']
  );
  assert.equal(JBBookingClient.parseReservationServices('Servicio desconocido'), null);
});

test('availability identifies a date before Chile today as PAST_DATE', async () => {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Santiago',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).formatToParts(new Date()).map(part => [part.type, part.value]));
  const yesterday = new Date(Date.UTC(
    Number(parts.year),
    Number(parts.month) - 1,
    Number(parts.day) - 1
  )).toISOString().slice(0, 10);

  await assert.rejects(
    JBBookingClient.getAvailability(fakeDatabase({}), yesterday, []),
    error => error.code === 'PAST_DATE'
  );
});

test('an unauthenticated client is rejected without creating an anonymous account', async () => {
  let signInCalls = 0;
  const auth = {
    currentUser: null,
    onAuthStateChanged(callback) {
      setImmediate(() => callback(null));
      return () => {};
    },
    async signInAnonymously() {
      signInCalls += 1;
      throw new Error('Anonymous account creation must not be attempted');
    }
  };

  await assert.rejects(
    JBBookingClient.ensureAuthenticated(auth),
    error => error.code === 'AUTH_REQUIRED'
  );
  assert.equal(signInCalls, 0);
});

test('restored anonymous session is reused before attempting another sign-in', async () => {
  let signInCalls = 0;
  const user = { uid: 'restored-anonymous-user', isAnonymous: true };
  const auth = {
    currentUser: null,
    onAuthStateChanged(callback) {
      setImmediate(() => {
        auth.currentUser = user;
        callback(user);
      });
      return () => {};
    },
    async signInAnonymously() {
      signInCalls += 1;
      throw new Error('Should not create another account');
    }
  };

  const result = await JBBookingClient.ensureAuthenticated(auth);

  assert.deepEqual(result, {
    uid: user.uid,
    email: '',
    isAnonymous: true,
    isLocal: false
  });
  assert.equal(signInCalls, 0);
});

test('combined availability includes James hours before Alberto starts', async () => {
  const date = TUESDAY_DATE;
  const result = await JBBookingClient.getAvailability(
    fakeDatabase({
      'config/horarioSemana': ['13:00', '14:00', '15:00', '16:00'],
      'config/horarioDomingo': [],
      'config/diasSemanaCerrados': [],
      'config/horariosEspecificos': {},
      diasCerrados: {},
      'agenda/Alberto/horarioSemana': ['17:00', '18:00', '19:00', '20:00'],
      'agenda/Alberto/horarioDomingo': [],
      'agenda/Alberto/horariosEspecificos': {},
      [`agenda/Alberto/cierres/${date}`]: false,
      [`bloqueos/${date}`]: {},
      [`bloqueosalberto/${date}`]: {}
    }),
    date,
    ['Corte Clásico']
  );

  assert.deepEqual(result.availableHours, [
    '13:00', '14:00', '15:00', '16:00', '17:00', '18:00', '19:00', '20:00'
  ]);
  assert.deepEqual(result.availableHoursByBarber, {
    James: ['13:00', '14:00', '15:00', '16:00'],
    Alberto: ['17:00', '18:00', '19:00', '20:00']
  });
});

test('availability scopes date-based reads and reuses the short-lived cache', async () => {
  const date = TUESDAY_DATE;
  const reads = [];
  const database = fakeDatabase({
    'config/horarioSemana': ['13:00'],
    'config/horarioDomingo': [],
    'config/diasSemanaCerrados': [],
    diasCerrados: {
      [`closed-${date}`]: { fecha: date, abierto: false },
      'old-closed-day': { fecha: '2000-01-01', abierto: false }
    },
    'agenda/Alberto/horarioSemana': [],
    'agenda/Alberto/horarioDomingo': [],
    [`agenda/Alberto/cierres/${date}`]: false,
    [`reservas_publicas/${date}`]: {},
    [`ocupacion_reservas/${date}`]: {}
  }, undefined, undefined, reads);

  const first = await JBBookingClient.getAvailability(database, date, ['Corte Clásico']);
  const firstReadCount = reads.length;
  const second = await JBBookingClient.getAvailability(database, date, ['Corte Clásico']);

  assert.deepEqual(first.availableHours, []);
  assert.deepEqual(second.availableHours, first.availableHours);
  assert.equal(reads.length, firstReadCount);
  assert.ok(reads.some(read => read.path === 'diasCerrados' &&
    read.orderByChild === 'fecha' && read.equalTo === date));
  assert.ok(!reads.some(read => read.path === 'diasCerrados' && !read.orderByChild));
  assert.ok(!reads.some(read => [
    'config/horariosEspecificos',
    'agenda/Alberto/horariosEspecificos'
  ].includes(read.path)));
});

test('availability remains queryable when public temporary occupancy reads are denied', async () => {
  const date = TUESDAY_DATE;
  const result = await JBBookingClient.getAvailability(
    fakeDatabase(
      { 'config/horarioSemana': ['13:00'] },
      `ocupacion_reservas/${date}`,
      Object.assign(new Error('permission_denied'), { code: 'PERMISSION_DENIED' })
    ),
    date,
    ['Corte Clásico']
  );

  assert.deepEqual(result.availableHours, ['13:00']);
  assert.deepEqual(result.availableHoursByBarber.James, ['13:00']);
});

test('availability uses an existing session and avoids private temporary lock reads', async () => {
  const date = TUESDAY_DATE;
  const auth = {
    currentUser: { uid: 'availability-customer', isAnonymous: true },
    onAuthStateChanged(callback) {
      setImmediate(() => callback(auth.currentUser));
      return () => {};
    }
  };
  const database = fakeDatabase({
    'config/horarioSemana': ['13:00'],
    'config/horarioDomingo': [],
    'config/diasSemanaCerrados': [],
    'config/horariosEspecificos': {},
    diasCerrados: {},
    'agenda/Alberto/horarioSemana': [],
    'agenda/Alberto/horarioDomingo': [],
    'agenda/Alberto/horariosEspecificos': {},
    [`agenda/Alberto/cierres/${date}`]: false,
    [`bloqueos/${date}`]: {},
    [`bloqueosalberto/${date}`]: {}
  });
  const originalRef = database.ref.bind(database);
  database.ref = path => {
    const reference = originalRef(path);
    return {
      ...reference,
      once: async (...args) => {
        assert.ok(auth.currentUser, `authentication must finish before reading ${path}`);
        assert.ok(!/^(bloqueos|bloqueosalberto)\//.test(path),
          `availability must not read private temporary locks: ${path}`);
        return reference.once(...args);
      }
    };
  };

  await JBBookingClient.getAvailability(database, date, ['Corte Clásico'], { auth });
});

test('auto booking balances using public confirmed reservations instead of private locks', async () => {
  const date = TUESDAY_DATE;
  const database = fakeRealtimeDatabase({
    'config/horarioSemana': ['18:00'],
    'config/horarioDomingo': [],
    'config/diasSemanaCerrados': [],
    'config/horariosEspecificos': {},
    diasCerrados: {},
    'agenda/Alberto/horarioSemana': ['18:00'],
    'agenda/Alberto/horarioDomingo': [],
    'agenda/Alberto/horariosEspecificos': {},
    [`agenda/Alberto/cierres/${date}`]: false,
    [`reservas_publicas/${date}/jamesBusy01`]: {
      barbero: 'James',
      fecha: date,
      hora: '13:00',
      servicios: 'Corte Clásico',
      duracionMinutos: 120,
      estado: 'confirmada',
      nombrePila: 'Ana',
      destello: false
    }
  });

  const result = await JBBookingClient.createReservation(
    database,
    { currentUser: { uid: 'balance-customer' } },
    {
      reservationId: 'balanceBooking01',
      barber: 'auto',
      date,
      time: '18:00',
      name: 'Ana Cliente',
      phone: '56912345678',
      services: ['Corte Clásico'],
      acceptsWhatsapp: true
    }
  );

  assert.equal(result.barber, 'Alberto');
});

test('public booking projections include only the customer first name', async () => {
  const date = MONDAY_DATE;
  const database = fakeRealtimeDatabase({
    'config/horarioSemana': ['18:00'],
    'config/horarioDomingo': [],
    'config/diasSemanaCerrados': [],
    'config/horariosEspecificos': {},
    diasCerrados: {},
    'agenda/Alberto/horarioSemana': ['18:00'],
    'agenda/Alberto/horarioDomingo': [],
    'agenda/Alberto/horariosEspecificos': {},
    [`agenda/Alberto/cierres/${date}`]: false,
    [`bloqueos/${date}`]: {},
    [`bloqueosalberto/${date}`]: {}
  });
  const auth = { currentUser: { uid: 'first-name-test' } };

  for (const [barber, id] of [
    ['James', 'jamesFirstNameTest01'],
    ['Alberto', 'albertoFirstNameTest01']
  ]) {
    const created = await JBBookingClient.createReservation(database, auth, {
      reservationId: id,
      barber,
      date,
      time: '18:00',
      name: 'María González',
      phone: '56912345678',
      services: ['Corte Clásico', 'Barba Express'],
      acceptsWhatsapp: false
    });

    const projection = database.read(`reservas_publicas/${date}/${id}`);
    const reservationPath = barber === 'Alberto' ? 'reservasalberto' : 'reservas';
    const reservation = database.read(`${reservationPath}/${id}`);
    assert.equal(projection.nombrePila, 'María');
    assert.equal(projection.nombre, undefined);
    assert.equal(projection.telefono, undefined);
    assert.equal(projection.total, undefined);
    assert.equal(created.total, 16000);
    assert.equal(reservation.servicios, 'Corte Clásico + Barba Express');
    assert.equal(reservation.duracionMinutos, 65);
    assert.equal(reservation.userId, auth.currentUser.uid);
    assert.equal(database.read(`users/${auth.currentUser.uid}/bookings/${id}`).reservationId, id);
  }
});

test('reservation lookup network errors are not treated as missing reservations', async () => {
  const id = 'reservationReadNetworkError01';
  const networkError = Object.assign(new Error('simulated lookup network failure'), {
    code: 'NETWORK_ERROR'
  });
  const baseDatabase = fakeRealtimeDatabase({});
  const database = {
    ref(path) {
      const normalizedPath = String(path || '');
      const reference = baseDatabase.ref(normalizedPath);
      if (normalizedPath !== `reservas/${id}`) return reference;
      return {
        ...reference,
        once: async () => { throw networkError; }
      };
    },
    read: baseDatabase.read
  };

  await assert.rejects(
    JBBookingClient.createReservation(database, { currentUser: { uid: 'lookup-network-customer' } }, {
      reservationId: id,
      barber: 'James',
      date: MONDAY_DATE,
      time: '18:00',
      name: 'Cliente de prueba',
      phone: '56912345678',
      services: ['Corte Clásico'],
      acceptsWhatsapp: true
    }),
    error => error === networkError
  );
  assert.equal(baseDatabase.read(`reservas/${id}`), null);
});

test('uncertain reservation writes are not reported as saved and retries reuse the same request ID', async () => {
  const date = MONDAY_DATE;
  const uid = 'uncertain-write-customer';
  const id = 'uncertainWriteBooking01';
  let simulateNetworkFailure = true;
  const baseDatabase = fakeRealtimeDatabase({
    'config/horarioSemana': ['18:00'],
    'config/horarioDomingo': [],
    'config/diasSemanaCerrados': [],
    'config/horariosEspecificos': {},
    diasCerrados: {},
    'agenda/Alberto/horarioSemana': [],
    'agenda/Alberto/horarioDomingo': [],
    'agenda/Alberto/horariosEspecificos': {}
  });
  const database = {
    ref(path) {
      const normalizedPath = String(path || '');
      const reference = baseDatabase.ref(normalizedPath);
      if (normalizedPath !== '') return reference;
      return {
        ...reference,
        async update(updates) {
          if (simulateNetworkFailure && updates[`reservas/${id}`]) {
            simulateNetworkFailure = false;
            const error = new Error('simulated network response loss');
            error.code = 'NETWORK_ERROR';
            throw error;
          }
          return reference.update(updates);
        }
      };
    },
    read: baseDatabase.read
  };
  const auth = { currentUser: { uid } };
  const payload = {
    reservationId: id,
    barber: 'James',
    date,
    time: '18:00',
    name: 'Cliente de prueba',
    phone: '56912345678',
    services: ['Corte Clásico'],
    acceptsWhatsapp: true
  };

  await assert.rejects(
    JBBookingClient.createReservation(database, auth, payload),
    error => error.code === 'RESERVATION_UNCERTAIN'
  );
  assert.equal(baseDatabase.read(`reservas/${id}`), null);
  assert.equal(baseDatabase.read(`reservas_publicas/${date}/${id}`), null);
  assert.equal(baseDatabase.read(`users/${uid}/bookings/${id}`), null);
  const locks = Object.values(baseDatabase.read(`bloqueos/${date}`) || {});
  assert.ok(locks.some(lock =>
    lock.requestId === id && !lock.reservationId && lock.expiresAt > Date.now()
  ));

  await assert.rejects(
    JBBookingClient.createReservation(database, auth, {
      ...payload,
      reservationId: 'differentRequestAttempt01',
      time: '19:00'
    }),
    error => error.code === 'RESERVATION_PENDING_UNCERTAIN'
  );
  assert.equal(baseDatabase.read('reservas/differentRequestAttempt01'), null);

  const recovered = await JBBookingClient.createReservation(database, auth, {
    ...payload,
    reservationId: 'newClientGeneratedId01'
  });
  assert.equal(recovered.reservationId, id);
  assert.ok(baseDatabase.read(`reservas/${id}`));
  assert.equal(baseDatabase.read('reservas/newClientGeneratedId01'), null);
  await assert.rejects(
    JBBookingClient.createReservation(database, auth, {
      ...payload,
      reservationId: 'nextReservationAttempt01',
      time: '19:00'
    }),
    error => error.code === 'SLOT_LOCKED'
  );
});

test('finalizes reservation occupancy when a Firebase transaction first supplies null', async () => {
  const date = MONDAY_DATE;
  const id = 'bookingNullTransaction01';
  const database = fakeRealtimeDatabase({
    'config/horarioSemana': ['18:00'],
    'config/horarioDomingo': [],
    'config/diasSemanaCerrados': [],
    'config/horariosEspecificos': {},
    diasCerrados: {},
    'agenda/Alberto/horarioSemana': [],
    'agenda/Alberto/horarioDomingo': [],
    'agenda/Alberto/horariosEspecificos': {},
    [`agenda/Alberto/cierres/${date}`]: false,
    [`bloqueos/${date}`]: {},
    [`bloqueosalberto/${date}`]: {}
  });
  const originalRef = database.ref.bind(database);
  database.ref = path => {
    path = String(path || '');
    const ref = originalRef(path);
    if (!path.startsWith('ocupacion_reservas/')) return ref;
    return {
      ...ref,
      transaction: async updater => {
        const current = database.read(path);
        if (!current) return ref.transaction(updater);
        const next = updater(null);
        if (next === undefined) {
          return { committed: false, snapshot: { val: () => current } };
        }
        await ref.set(next);
        return { committed: true, snapshot: { val: () => database.read(path) } };
      }
    };
  };
  const uid = 'null-transaction-customer';

  const result = await JBBookingClient.createReservation(
    database,
    { currentUser: { uid } },
    {
      reservationId: id,
      barber: 'James',
      date,
      time: '18:00',
      name: 'Cliente de prueba',
      phone: '56912345678',
      services: ['Corte Clásico'],
      acceptsWhatsapp: true
    }
  );

  assert.equal(result.reservationId, id);
  assert.equal(database.read(`reservas/${id}`).estado, 'confirmada');
  assert.equal(database.read(`ocupacion_reservas/${date}/james/1800`).reservationId, id);
});

test('promotion adds the flyer extra for free and records its one-time use', async () => {
  const date = MONDAY_DATE;
  const database = fakeRealtimeDatabase({
    'config/horarioSemana': ['18:00'],
    'config/horarioDomingo': [],
    'config/diasSemanaCerrados': [],
    'config/horariosEspecificos': {},
    diasCerrados: {},
    'agenda/Alberto/horarioSemana': [],
    'agenda/Alberto/horarioDomingo': [],
    'agenda/Alberto/horariosEspecificos': {},
    [`agenda/Alberto/cierres/${date}`]: false,
    [`bloqueos/${date}`]: {},
    [`bloqueosalberto/${date}`]: {}
  });
  const originalNow = Date.now;
  const originalCrypto = Object.getOwnPropertyDescriptor(globalThis, 'crypto');
  Date.now = () => Date.parse('2026-12-15T12:00:00-03:00');
  if (!globalThis.crypto) {
    Object.defineProperty(globalThis, 'crypto', {
      configurable: true,
      value: require('node:crypto').webcrypto
    });
  }

  try {
    const created = await JBBookingClient.createReservation(
      database,
      { currentUser: { uid: 'promotion-customer' } },
      {
        reservationId: 'promotionClaimTest01',
        barber: 'James',
        date,
        time: '18:00',
        name: 'María González',
        phone: '56912345678',
        services: ['Corte Clásico', 'Lavado + masaje capilar'],
        promotion: {
          code: 'flyer25_diciembre_2026',
          extra: 'Lavado + masaje capilar'
        },
        acceptsWhatsapp: false
      }
    );

    const reservation = database.read('reservas/promotionClaimTest01');
    const projection = database.read(`reservas_publicas/${date}/promotionClaimTest01`);
    const claim = Object.values(database.read('promociones_usadas'))[0];
    assert.equal(created.total, 10000);
    assert.equal(reservation.duracionMinutos, 65);
    assert.deepEqual(reservation.promocion, {
      codigo: 'flyer25_diciembre_2026',
      extra: 'Lavado + masaje capilar',
      estado: 'usado',
      duracionExtraMinutos: 20
    });
    assert.equal(projection.promocion.estado, 'usado');
    assert.equal(claim.estado, 'usado');
    assert.equal(claim.reservaId, 'promotionClaimTest01');
  } finally {
    Date.now = originalNow;
    if (originalCrypto) Object.defineProperty(globalThis, 'crypto', originalCrypto);
    else delete globalThis.crypto;
  }
});

test('TV promotion claims can be checked after phone entry and released when skipped', async () => {
  const originalNow = Date.now;
  const originalCrypto = Object.getOwnPropertyDescriptor(globalThis, 'crypto');
  Date.now = () => Date.parse('2026-12-15T12:00:00-03:00');
  if (!globalThis.crypto) {
    Object.defineProperty(globalThis, 'crypto', {
      configurable: true,
      value: require('node:crypto').webcrypto
    });
  }

  try {
    const database = fakeRealtimeDatabase({});
    const auth = { currentUser: { uid: 'tv-promotion-customer' } };
    const claim = await JBBookingClient.claimPromotionForSelection(
      database,
      auth,
      '+56 9 1234 5678',
      'tvPromoClaimTest01'
    );
    const hash = require('node:crypto')
      .createHash('sha256')
      .update('56912345678')
      .digest('hex');

    assert.equal(claim.phoneHash, hash);
    assert.equal(database.read(`promociones_usadas/${hash}`).estado, 'pendiente');
    await JBBookingClient.releasePromotionClaim(claim);
    assert.equal(database.read(`promociones_usadas/${hash}`), null);

    const deniedDatabase = {
      ref() {
        return {
          once: async () => {
            const error = new Error('Permission denied');
            error.code = 'PERMISSION_DENIED';
            throw error;
          },
          set: async () => {
            const error = new Error('Permission denied');
            error.code = 'PERMISSION_DENIED';
            throw error;
          }
        };
      }
    };
    await assert.rejects(
      JBBookingClient.claimPromotionForSelection(
        deniedDatabase,
        auth,
        '+56 9 1234 5678',
        'tvPromoClaimTest02'
      ),
      error => error.code === 'PROMOTION_ALREADY_USED' &&
        /Puedes completar la reserva sin el extra/.test(error.message)
    );
  } finally {
    Date.now = originalNow;
    if (originalCrypto) Object.defineProperty(globalThis, 'crypto', originalCrypto);
    else delete globalThis.crypto;
  }
});

test('promotion requires the selected flyer extra and a haircut', async () => {
  const promotion = {
    code: 'flyer25_diciembre_2026',
    extra: 'Perfilado de cejas'
  };
  await assert.rejects(
    JBBookingClient.getAvailability(
      fakeDatabase({}),
      MONDAY_DATE,
      ['Corte Clásico'],
      { promotion }
    ),
    error => error.code === 'PROMOTION_EXTRA_MISSING'
  );
  await assert.rejects(
    JBBookingClient.getAvailability(
      fakeDatabase({}),
      MONDAY_DATE,
      ['Perfilado de cejas'],
      { promotion }
    ),
    error => error.code === 'PROMOTION_REQUIRES_HAIRCUT'
  );
});

test('a beard service must be added to a primary service', async () => {
  const date = MONDAY_DATE;
  await assert.rejects(
    JBBookingClient.getAvailability(
      fakeDatabase({}),
      date,
      ['Barba Premium'],
      { barber: 'James' }
    ),
    error => error.code === 'BARBA_REQUIRES_PRIMARY_SERVICE'
  );
  await assert.rejects(
    JBBookingClient.getAvailability(
      fakeDatabase({}),
      date,
      ['Corte Clásico', 'Barba Express', 'Barba Premium'],
      { barber: 'James' }
    ),
    error => error.code === 'INVALID_SERVICES'
  );
  await assert.rejects(
    JBBookingClient.createReservation(
      fakeRealtimeDatabase({}),
      { currentUser: { uid: 'beard-only-test' } },
      {
        reservationId: 'beardOnlyRequest01',
        barber: 'James',
        date,
        time: '18:00',
        name: 'María González',
        phone: '56912345678',
        services: ['Barba Express'],
        acceptsWhatsapp: false
      }
    ),
    error => error.code === 'BARBA_REQUIRES_PRIMARY_SERVICE'
  );
});

test('combined availability counts shared hours once and drops a time only when both barbers are booked', async () => {
  const date = TUESDAY_DATE;
  const schedule = {
    'config/horarioSemana': ['14:00', '16:00', '17:00', '18:00'],
    'config/horarioDomingo': [],
    'config/diasSemanaCerrados': [],
    'config/horariosEspecificos': {},
    diasCerrados: {},
    'agenda/Alberto/horarioSemana': ['13:00', '14:00', '15:00', '17:00'],
    'agenda/Alberto/horarioDomingo': [],
    'agenda/Alberto/horariosEspecificos': {},
    [`agenda/Alberto/cierres/${date}`]: false,
    [`bloqueos/${date}`]: {},
    [`bloqueosalberto/${date}`]: {}
  };

  const initial = await JBBookingClient.getAvailability(
    fakeDatabase(schedule),
    date,
    ['Corte Clásico']
  );
  assert.deepEqual(initial.availableHours, ['13:00', '14:00', '15:00', '16:00', '17:00', '18:00']);
  assert.equal(initial.availableHours.length, 6);

  const bothBarbersBookedAt17 = {
    ...schedule,
    [`bloqueos/${date}`]: {
      james_1700: { reservationId: 'james-test' }
    },
    [`bloqueosalberto/${date}`]: {
      alberto_1700: { reservationId: 'alberto-test' }
    },
    [`reservas_publicas/${date}`]: {
      'james-test': {
        barbero: 'James',
        fecha: date,
        hora: '17:00',
        servicios: 'Corte Clásico',
        duracionMinutos: 45,
        estado: 'confirmada'
      },
      'alberto-test': {
        barbero: 'Alberto',
        fecha: date,
        hora: '17:00',
        servicios: 'Corte Clásico',
        duracionMinutos: 45,
        estado: 'confirmada'
      }
    }
  };
  const afterBooking = await JBBookingClient.getAvailability(
    fakeDatabase(bothBarbersBookedAt17),
    date,
    ['Corte Clásico']
  );
  assert.deepEqual(afterBooking.availableHours, ['13:00', '14:00', '15:00', '16:00', '18:00']);
  assert.equal(afterBooking.availableHours.length, 5);
});

test('does not invent availability when the emulator has no saved schedule', async () => {
  const date = MONDAY_DATE;
  const result = await JBBookingClient.getAvailability(
    fakeDatabase({}),
    date,
    ['Corte Clásico']
  );

  assert.deepEqual(result.availableHoursByBarber, { James: [], Alberto: [] });
  assert.deepEqual(result.scheduleConfiguredByBarber, { James: false, Alberto: false });
  assert.deepEqual(result.availableHours, []);
});

test('an explicitly empty James schedule stays closed while Alberto uses his saved schedule', async () => {
  const result = await JBBookingClient.getAvailability(
    fakeDatabase({
      'config/horarioSemana': [],
      'agenda/Alberto/horarioSemana': ['17:00', '18:00', '19:00', '20:00']
    }),
    MONDAY_DATE,
    ['Corte Clásico']
  );

  assert.deepEqual(result.availableHoursByBarber.James, []);
  assert.equal(result.scheduleConfiguredByBarber.James, true);
  assert.equal(result.scheduleConfiguredByBarber.Alberto, true);
  assert.deepEqual(result.availableHours, ['17:00', '18:00', '19:00', '20:00']);
});

test('public reservations block legacy bookings even when slot locks are missing', async () => {
  const date = TUESDAY_DATE;
  const result = await JBBookingClient.getAvailability(
    fakeDatabase({
      'config/horariosEspecificos': {
        [date]: ['13:00', '13:30', '14:00']
      },
      'agenda/Alberto/horarioSemana': ['13:30', '14:00'],
      [`agenda/Alberto/cierres/${date}`]: false,
      [`reservas_publicas/${date}`]: {
        legacyJamesBooking: {
          fecha: date,
          hora: '13:00',
          barbero: 'James',
          servicios: 'Corte Clásico',
          duracionMinutos: 45,
          estado: 'confirmada'
        }
      },
      [`bloqueos/${date}`]: {},
      [`bloqueosalberto/${date}`]: {}
    }),
    date,
    ['Corte Clásico']
  );

  assert.deepEqual(result.availableHoursByBarber.James, ['14:00']);
  assert.deepEqual(result.availableHoursByBarber.Alberto, ['13:30', '14:00']);
});

test('one inaccessible saved reservation does not prevent listing accessible reservations', async () => {
  const uid = 'customer-session-uid';
  const database = {
    ref(path) {
      return {
        once: async () => {
          if (path === 'reservasalberto/reservation_locked') {
            const error = new Error('permission_denied');
            error.code = 'PERMISSION_DENIED';
            throw error;
          }
          if (path === 'reservas/reservation_active') {
            return {
              val: () => ({
                ownerUid: uid,
                estado: 'confirmada',
                fecha: TUESDAY_DATE,
                hora: '13:00'
              })
            };
          }
          return { val: () => null };
        }
      };
    }
  };
  const result = await JBBookingClient.listMine(
    database,
    { currentUser: { uid } },
    [
      { reservationId: 'reservation_locked', barber: 'Alberto' },
      { reservationId: 'reservation_active', barber: 'James' },
      { reservationId: 'reservation_stale', barber: 'Alberto' }
    ]
  );

  assert.deepEqual(result.reservations.map(reservation => reservation.reservationId), [
    'reservation_active'
  ]);
  assert.deepEqual(result.inaccessibleEntries, [
    { id: 'reservation_locked', barber: 'Alberto' }
  ]);
  assert.deepEqual(result.staleEntries, [
    { id: 'reservation_stale', barber: 'Alberto' }
  ]);
});

test('Google owner can load indexed and past reservations on a device with no local references', async () => {
  const uid = 'google-account-uid';
  const database = fakeRealtimeDatabase({
    'reservas/pastGoogleBooking01': {
      ownerUid: uid,
      userId: uid,
      estado: 'confirmada',
      fecha: '2020-01-02',
      hora: '13:00',
      barbero: 'James'
    },
    'reservasalberto/futureGoogleBooking01': {
      ownerUid: uid,
      userId: uid,
      estado: 'confirmada',
      fecha: TUESDAY_DATE,
      hora: '17:00',
      barbero: 'Alberto'
    },
    'users/google-account-uid/bookings/futureGoogleBooking01': {
      barber: 'Alberto',
      reservationId: 'futureGoogleBooking01',
      createdAt: 123
    },
    'reservas/anotherCustomerBooking01': {
      ownerUid: 'different-account-uid',
      userId: 'different-account-uid',
      estado: 'confirmada',
      fecha: TUESDAY_DATE,
      hora: '14:00',
      barbero: 'James'
    }
  });

  const result = await JBBookingClient.listMine(
    database,
    { currentUser: { uid, isAnonymous: false, email: 'customer@example.com' } },
    []
  );

  assert.deepEqual(result.reservations.map(reservation => reservation.reservationId), [
    'pastGoogleBooking01',
    'futureGoogleBooking01'
  ]);
});

test('Google owner loads a verified anonymous reservation snapshot without reading the old UID', async () => {
  const uid = 'google-migrated-owner';
  const reservation = {
    nombre: 'Cliente',
    barbero: 'James',
    fecha: '2026-12-20',
    hora: '10:00',
    servicios: 'Corte',
    telefono: '56912345678',
    ownerUid: 'anonymous-old-owner',
    requestId: 'migratedBooking01',
    duracionMinutos: 30,
    estado: 'confirmada',
    createdAt: 456
  };
  const database = fakeRealtimeDatabase({
    [`users/${uid}/migratedReservations/migratedBooking01`]: {
      sourceOwnerUid: 'anonymous-old-owner',
      reservationId: 'migratedBooking01',
      barber: 'James',
      reservation
    },
    [`users/${uid}/bookings/migratedBooking01`]: {
      barber: 'James',
      reservationId: 'migratedBooking01',
      createdAt: 456
    }
  });
  const auth = {
    currentUser: { uid, isAnonymous: false },
    onAuthStateChanged(callback) {
      setImmediate(() => callback(auth.currentUser));
      return () => {};
    }
  };

  const result = await JBBookingClient.listMine(database, auth, []);

  assert.equal(result.reservations.length, 1);
  assert.equal(result.reservations[0].reservationId, 'migratedBooking01');
  assert.equal(result.reservations[0].ownerUid, 'anonymous-old-owner');
});

test('Alberto can create a staff reservation for his own agenda', async () => {
  const date = nextFutureDateForWeekday(2);
  const time = '18:00';
  const database = fakeRealtimeDatabase({
    'config/horarioSemana': [],
    'config/horarioDomingo': [],
    'config/diasSemanaCerrados': [],
    'config/horariosEspecificos': {},
    diasCerrados: {},
    'agenda/Alberto/horarioSemana': [time],
    'agenda/Alberto/horarioDomingo': [],
    'agenda/Alberto/horariosEspecificos': {},
    [`agenda/Alberto/cierres/${date}`]: false,
    'clientes/albertoClientProfile01': {
      nombreDisplay: 'Cliente Alberto',
      telefono: '',
      clienteUid: 'client-profile-user'
    }
  });
  const auth = {
    currentUser: {
      uid: 'F73qJEUW4iOdpld7FsG1tfYYO4i1',
      email: 'alberto@barberiajames.cl'
    }
  };

  const result = await JBBookingClient.createStaffReservation(database, auth, {
    barber: 'Alberto',
    date,
    time,
    services: ['Corte Clásico'],
    name: 'Cliente Alberto',
    phone: '',
    clienteId: 'albertoClientProfile01',
    acceptsWhatsapp: true
  });

  assert.equal(result.barber, 'Alberto');
  assert.equal(result.name, 'Cliente Alberto');
  const reservation = database.read(`reservasalberto/${result.reservationId}`);
  assert.equal(reservation.barbero, 'Alberto');
  assert.equal(reservation.ownerUid, auth.currentUser.uid);
  assert.equal(reservation.creadaPorRol, 'alberto');
  assert.equal(reservation.acepta_contacto_whatsapp, true);
  assert.equal(reservation.telefono, '');
  assert.equal(reservation.clienteId, 'albertoClientProfile01');
});

test("a Google account cannot cancel another user's reservation", async () => {
  const id = 'anotherCustomersBooking01';
  const database = fakeRealtimeDatabase({
    [`reservas/${id}`]: {
      ownerUid: 'reservation-owner-uid',
      userId: 'reservation-owner-uid',
      estado: 'confirmada',
      fecha: TUESDAY_DATE,
      hora: '13:00',
      barbero: 'James'
    }
  });

  await assert.rejects(
    JBBookingClient.cancelReservation(
      database,
      { currentUser: { uid: 'different-google-uid', isAnonymous: false } },
      'James',
      id
    ),
    error => error.code === 'PERMISSION_DENIED'
  );
  assert.equal(database.read(`reservas/${id}`).estado, 'confirmada');
});

test('customer cancellation preserves the canonical James reservation as a recoverable record', async () => {
  const date = MONDAY_DATE;
  const id = 'james-reservation-cancel';
  const customerUid = 'james-customer-session';
  const keys = JBBookingPolicy.slotLockKeys(date, 'James', '18:00', 45);
  const database = fakeRealtimeDatabase({
    [`reservas/${id}`]: {
      nombre: 'Cliente de prueba',
      barbero: 'James',
      fecha: date,
      hora: '18:00',
      servicios: 'Corte Clásico',
      duracionMinutos: 45,
      slotLockKeys: keys,
      ownerUid: customerUid,
      userId: customerUid,
      requestId: id,
      estado: 'confirmada'
    },
    [`reservas_publicas/${date}/${id}`]: {
      barbero: 'James',
      fecha: date,
      hora: '18:00',
      servicios: 'Corte Clásico',
      duracionMinutos: 45,
      estado: 'confirmada'
    },
    ...Object.fromEntries(keys.map(key => [
      `bloqueos/${date}/${key}`,
      { reservationId: id, ownerUid: customerUid, requestId: id }
    ])),
    [`ocupacion_reservas/${date}/james/1800`]: {
      reservationId: id,
      ownerUid: customerUid,
      requestId: id
    }
  });

  const result = await JBBookingClient.cancelReservation(
    database,
    { currentUser: { uid: customerUid, isAnonymous: true } },
    'James',
    id
  );

  assert.equal(result.ok, true);
  const retained = database.read(`reservas/${id}`);
  assert.ok(retained);
  assert.equal(retained.estado, 'cancelada');
  assert.equal(retained.archiveReason, 'cancelada_por_cliente');
  assert.ok(retained.archivedAt);
  assert.equal(database.read(`reservas_publicas/${date}/${id}`), null);
  keys.forEach(key => assert.equal(database.read(`bloqueos/${date}/${key}`), null));
  assert.equal(database.read(`ocupacion_reservas/${date}/james/1800`), null);
});

test('staff cancellation hides Alberto reservations and releases their public slot locks', async () => {
  const date = WEDNESDAY_DATE;
  const id = 'alberto-reservation-cancel';
  const customerUid = 'customer-session-uid';
  const keys = JBBookingPolicy.slotLockKeys(date, 'Alberto', '17:00', 45);
  const initialValues = {
    [`reservasalberto/${id}`]: {
      nombre: 'Cliente de prueba',
      barbero: 'Alberto',
      fecha: date,
      hora: '17:00',
      servicios: 'Corte Clásico',
      duracionMinutos: 45,
      ownerUid: customerUid,
      requestId: id,
      slotLockKeys: keys,
      estado: 'confirmada'
    },
    [`reservas_publicas/${date}/${id}`]: {
      barbero: 'Alberto',
      fecha: date,
      hora: '17:00',
      servicios: 'Corte Clásico',
      duracionMinutos: 45,
      estado: 'confirmada'
    },
    ...Object.fromEntries(keys.map(key => [
      `bloqueosalberto/${date}/${key}`,
      { reservationId: id, ownerUid: customerUid, requestId: id }
    ]))
  };
  const database = fakeRealtimeDatabase(initialValues);
  const unauthorized = { currentUser: { uid: 'untrusted-user', email: 'client@example.com' } };

  await assert.rejects(
    JBBookingClient.cancelReservation(database, unauthorized, 'Alberto', id, true),
    error => error.code === 'PERMISSION_DENIED'
  );
  assert.equal(database.read(`reservasalberto/${id}`).estado, 'confirmada');

  const albertoAuth = {
    currentUser: {
      uid: 'F73qJEUW4iOdpld7FsG1tfYYO4i1',
      email: 'alberto@barberiajames.cl'
    }
  };
  const result = await JBBookingClient.cancelReservation(database, albertoAuth, 'Alberto', id, true);

  assert.equal(result.ok, true);
  assert.equal(database.read(`reservasalberto/${id}`).estado, 'cancelada');
  assert.ok(database.read(`reservasalberto/${id}`).archivedAt);
  assert.equal(database.read(`reservas_publicas/${date}/${id}`), null);
  keys.forEach(key => assert.equal(database.read(`bloqueosalberto/${date}/${key}`), null));

  const customerView = await JBBookingClient.listMine(
    database,
    { currentUser: { uid: customerUid } },
    [{ reservationId: id, barber: 'Alberto' }]
  );
  assert.deepEqual(customerView.reservations, []);
  assert.deepEqual(customerView.staleEntries, [{ id, barber: 'Alberto' }]);
});

test('Alberto can only start a reschedule against his own reservations path', async () => {
  const reads = [];
  const database = {
    ref(path) {
      return {
        once: async () => {
          reads.push(path);
          return { val: () => null };
        }
      };
    }
  };
  const auth = {
    currentUser: {
      uid: 'F73qJEUW4iOdpld7FsG1tfYYO4i1',
      email: 'alberto@barberiajames.cl'
    }
  };

  await assert.rejects(
    JBBookingClient.rescheduleReservation(database, auth, 'James', 'reservation_123', TUESDAY_DATE, '13:00'),
    error => error.code === 'PERMISSION_DENIED'
  );
  assert.deepEqual(reads, []);

  await assert.rejects(
    JBBookingClient.rescheduleReservation(database, auth, 'Alberto', 'reservation_123', TUESDAY_DATE, '17:00'),
    error => error.code === 'RESERVATION_MISSING'
  );
  assert.deepEqual(reads, ['reservasalberto/reservation_123']);
});

test('Alberto can reschedule his reservation and the live schedule projection follows it', async () => {
  const date = TUESDAY_DATE;
  const id = 'reservation_123';
  const uid = 'F73qJEUW4iOdpld7FsG1tfYYO4i1';
  const oldKeys = JBBookingPolicy.slotLockKeys(date, 'Alberto', '17:00', 45);
  const initialValues = {
    'agenda/Alberto/horarioSemana': ['17:00', '18:00', '19:00'],
    [`reservasalberto/${id}`]: {
      barbero: 'Alberto',
      estado: 'confirmada',
      fecha: date,
      hora: '17:00',
      servicios: 'Corte Clásico',
      duracionMinutos: 45,
      slotLockKeys: oldKeys,
      ownerUid: uid,
      requestId: id
    },
    [`reservas_publicas/${date}/${id}`]: {
      barbero: 'Alberto',
      fecha: date,
      hora: '17:00',
      servicios: 'Corte Clásico',
      duracionMinutos: 45,
      estado: 'confirmada'
    }
  };
  oldKeys.forEach(key => {
    initialValues[`bloqueosalberto/${date}/${key}`] = {
      reservationId: id,
      ownerUid: uid,
      requestId: id
    };
  });
  const database = fakeRealtimeDatabase(initialValues);
  const auth = { currentUser: { uid, email: 'alberto@barberiajames.cl' } };

  const result = await JBBookingClient.rescheduleReservation(
    database,
    auth,
    'Alberto',
    id,
    date,
    '18:00'
  );

  assert.equal(result.ok, true);
  assert.equal(database.read(`reservasalberto/${id}`).hora, '18:00');
  assert.equal(database.read(`reservas_publicas/${date}/${id}`).hora, '18:00');
  assert.equal(database.read(`bloqueosalberto/${date}/${oldKeys[0]}`), null);
  assert.equal(database.read(`bloqueosalberto/${date}/alberto_1800`).reservationId, id);
});

test('a Google session recovers its reservations by WhatsApp without losing device references', async () => {
  const date = TUESDAY_DATE;
  const googleUid = 'google-customer-uid';
  const guestUid = 'guest-customer-uid';
  const phone = '56912345678';
  const database = fakeRealtimeDatabase({
    [`reservas/guestBooking01`]: {
      ownerUid: guestUid,
      userId: guestUid,
      estado: 'confirmada',
      fecha: date,
      hora: '13:00',
      barbero: 'James',
      nombre: 'Ana Pérez',
      telefono: phone,
      clienteId: 'uid_guest_profile'
    },
    [`reservas/otherPerson01`]: {
      ownerUid: 'other-uid',
      userId: 'other-uid',
      estado: 'confirmada',
      fecha: date,
      hora: '13:00',
      barbero: 'James',
      nombre: 'Diana Soto',
      telefono: phone,
      clienteId: 'uid_other_profile'
    }
  });
  const auth = { currentUser: { uid: googleUid, isAnonymous: false, email: 'ana@example.com' } };

  const result = await JBBookingClient.listMineByContact(database, auth, {
    phone,
    name: 'Ana Perez',
    clienteIds: ['uid_guest_profile'],
    localEntries: [{ reservationId: 'guestBooking01', barber: 'James' }]
  });

  // Same time & phone, different person (Diana) must never leak into Ana's list.
  assert.deepEqual(result.reservations.map(r => r.reservationId), ['guestBooking01']);
});

test('public reservation projection never stores forbidden null fields and exposes only the phone tail', async () => {
  const date = MONDAY_DATE;
  const database = fakeRealtimeDatabase({
    'config/horarioSemana': ['18:00'],
    'config/horarioDomingo': [],
    'config/diasSemanaCerrados': [],
    'config/horariosEspecificos': {},
    diasCerrados: {},
    'agenda/Alberto/horarioSemana': [],
    'agenda/Alberto/horarioDomingo': [],
    'agenda/Alberto/horariosEspecificos': {},
    [`agenda/Alberto/cierres/${date}`]: false,
    [`bloqueos/${date}`]: {},
    [`bloqueosalberto/${date}`]: {}
  });
  const auth = { currentUser: { uid: 'phone-tail-test' } };
  await JBBookingClient.createReservation(database, auth, {
    reservationId: 'phoneTailBooking01',
    barber: 'James',
    date,
    time: '18:00',
    name: 'Juan Pérez',
    phone: '56912345678',
    services: ['Corte Clásico'],
    acceptsWhatsapp: true
  });
  const projection = database.read(`reservas_publicas/${date}/phoneTailBooking01`);
  // Trailing four digits let the TV tell apart two customers with the same name/hour.
  assert.equal(projection.telefonoFinal, '5678');
  // The full phone and identity stay private.
  assert.equal(projection.telefono, undefined);
  assert.equal(projection.clienteId, undefined);
});
