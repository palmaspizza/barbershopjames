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

function fakeDatabase(values, failingPath, readError) {
  return {
    ref(path) {
      return {
        once: async () => {
          if (path === failingPath) throw readError;
          return { val: () => values[path] || null };
        }
      };
    }
  };
}

function fakeRealtimeDatabase(initialValues) {
  const values = { ...initialValues };
  const read = path => {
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
  };
  const write = (path, value) => {
    Object.keys(values).forEach(key => {
      if (key === path || key.startsWith(`${path}/`)) delete values[key];
    });
    if (value !== null) values[path] = value;
  };
  return {
    ref(path) {
      return {
        once: async () => ({ val: () => read(path) }),
        update: async updates => {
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

test('concurrent authentication checks share one anonymous sign-in', async () => {
  let signInCalls = 0;
  const user = { uid: 'anonymous-user' };
  const auth = {
    currentUser: null,
    onAuthStateChanged(callback) {
      setImmediate(() => callback(null));
      return () => {};
    },
    async signInAnonymously() {
      signInCalls += 1;
      await new Promise(resolve => setImmediate(resolve));
      auth.currentUser = user;
      return { user };
    }
  };

  const users = await Promise.all([
    JBBookingClient.ensureAuthenticated(auth),
    JBBookingClient.ensureAuthenticated(auth),
    JBBookingClient.ensureAuthenticated(auth)
  ]);

  assert.equal(signInCalls, 1);
  assert.deepEqual(users, [
    { uid: user.uid, email: '', isAnonymous: true, isLocal: false },
    { uid: user.uid, email: '', isAnonymous: true, isLocal: false },
    { uid: user.uid, email: '', isAnonymous: true, isLocal: false }
  ]);
  assert.deepEqual(await JBBookingClient.ensureAuthenticated(auth), users[0]);
  assert.equal(signInCalls, 1);
});

test('restored anonymous session is reused before attempting another sign-in', async () => {
  let signInCalls = 0;
  const user = { uid: 'restored-anonymous-user' };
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

test('anonymous authentication rate limits prevent repeated requests', async () => {
  let signInCalls = 0;
  const previousStorage = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  const storageValues = new Map();
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: {
      getItem: key => storageValues.get(key) || null,
      setItem: (key, value) => storageValues.set(key, value)
    }
  });
  const createAuth = () => ({
    currentUser: null,
    app: { options: { projectId: 'auth-cooldown-test' } },
    onAuthStateChanged(callback) {
      setImmediate(() => callback(null));
      return () => {};
    },
    async signInAnonymously() {
      signInCalls += 1;
      const error = new Error('Too many requests');
      error.code = 'auth/too-many-requests';
      throw error;
    }
  });

  try {
    await assert.rejects(
      JBBookingClient.ensureAuthenticated(createAuth()),
      error => error.code === 'AUTH_RATE_LIMITED'
    );
    await assert.rejects(
      JBBookingClient.ensureAuthenticated(createAuth()),
      error => error.code === 'AUTH_RATE_LIMITED'
    );
    assert.equal(signInCalls, 1);
  } finally {
    if (previousStorage) Object.defineProperty(globalThis, 'localStorage', previousStorage);
    else delete globalThis.localStorage;
  }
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

test('availability authenticates and avoids private temporary lock reads', async () => {
  const date = TUESDAY_DATE;
  const auth = {
    currentUser: null,
    onAuthStateChanged(callback) {
      setImmediate(() => callback(null));
      return () => {};
    },
    async signInAnonymously() {
      await new Promise(resolve => setImmediate(resolve));
      auth.currentUser = { uid: 'availability-customer' };
      return { user: auth.currentUser };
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
  }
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
