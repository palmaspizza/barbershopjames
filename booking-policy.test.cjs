const assert = require('node:assert/strict');
const test = require('node:test');
const policy = require('./booking-policy.js');

test('allows James and Alberto to book overlapping time intervals', () => {
  const reservations = [{
    barbero: 'James',
    fecha: '2026-12-07',
    hora: '17:00',
    duracionMinutos: 60
  }];
  assert.equal(policy.hasReservationConflict(reservations, {
    barber: 'Alberto',
    date: '2026-12-07',
    time: '17:00',
    durationMinutes: 45
  }), false);
});

test('rejects overlapping appointments for the same barber but permits back-to-back bookings', () => {
  const reservations = [{
    barbero: 'Alberto',
    fecha: '2026-12-07',
    hora: '17:00',
    duracionMinutos: 45
  }];
  assert.equal(policy.hasReservationConflict(reservations, {
    barber: 'Alberto',
    date: '2026-12-07',
    time: '17:30',
    durationMinutes: 45
  }), true);
  assert.equal(policy.hasReservationConflict(reservations, {
    barber: 'Alberto',
    date: '2026-12-07',
    time: '17:45',
    durationMinutes: 45
  }), false);
});

test('uses configured Alberto hours without hard-coded weekday or closing-time limits', () => {
  assert.equal(policy.isAlbertoSlotAllowed('2026-12-07', '17:00', 60), true);
  assert.equal(policy.isAlbertoSlotAllowed('2026-12-06', '23:00', 60), true);
  assert.deepEqual(policy.albertoStartTimes('2026-12-07'), ['17:00', '18:00', '19:00', '20:00']);
  assert.deepEqual(
    policy.albertoStartTimes('2026-12-06', ['16:00', '17:30', '21:00', '23:00', '17:30']),
    ['16:00', '17:30', '21:00', '23:00']
  );
  assert.deepEqual(policy.albertoStartTimes('2026-12-06'), []);
  assert.deepEqual(policy.albertoStartTimes('invalid-date', ['17:00']), []);
});

test('allows only cut and beard services for Alberto', () => {
  for (const service of ['Corte Clásico', 'Corte Degradado', 'Barba Express', 'Barba Premium']) {
    assert.equal(policy.isAlbertoServiceAllowed(service), true);
  }
  for (const service of [
    'Corte Degradado + Lavado',
    'Corte global',
    'Color Global',
    'Visos',
    'Rizos/Ondulaciones',
    'Servicios de barbería'
  ]) {
    assert.equal(policy.isAlbertoServiceAllowed(service), false);
  }
});

test('creates quarter-hour lock keys covering the full service interval', () => {
  assert.deepEqual(
    policy.slotLockKeys('2026-12-07', 'Alberto', '17:05', 45),
    ['alberto_1700', 'alberto_1715', 'alberto_1730', 'alberto_1745']
  );
  assert.deepEqual(policy.parseSlotLockKey('alberto_1745'), {
    barber: 'alberto',
    time: '17:45'
  });
  assert.equal(policy.parseSlotLockKey('17_45'), null);
});

test('parallel barbers use independent lock namespaces and overlapping same-barber locks intersect', () => {
  const james = policy.slotLockKeys('2026-12-07', 'James', '17:00', 60);
  const alberto = policy.slotLockKeys('2026-12-07', 'Alberto', '17:00', 45);
  const jamesOverlap = policy.slotLockKeys('2026-12-07', 'James', '17:30', 45);
  const jamesBackToBack = policy.slotLockKeys('2026-12-07', 'James', '18:00', 45);
  assert.equal(james.some(key => alberto.includes(key)), false);
  assert.equal(james.some(key => jamesOverlap.includes(key)), true);
  assert.equal(james.some(key => jamesBackToBack.includes(key)), false);
});

test('derives combined service duration without double-counting named combinations', () => {
  const catalog = [
    { nombre: 'Corte Degradado + Lavado', tiempo: 60 },
    { nombre: 'Corte Degradado', tiempo: 45 },
    { nombre: 'Barba Express', tiempo: 20 }
  ];
  assert.equal(policy.serviceDuration('Corte Degradado + Lavado', catalog), 60);
  assert.equal(policy.serviceDuration('Corte Degradado + Barba Express', catalog), 65);
});
