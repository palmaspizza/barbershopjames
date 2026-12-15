const test = require('node:test');
const assert = require('node:assert/strict');

require('./booking-policy.js');
require('./booking-client.js');
const policy = require('./income-split-policy.js');

test('enabled split assigns 40 percent to James and 60 percent to Alberto', () => {
  const shares = policy.splitReservationIncome({
    barbero: 'Alberto',
    total: '$12.000',
    servicios: 'Corte Clásico'
  }, true);

  assert.deepEqual(shares, {
    serviceAmount: 12000,
    productAmount: 0,
    james: 4800,
    alberto: 7200
  });
});

test('disabled split leaves the full service amount with its barber', () => {
  const shares = policy.splitReservationIncome({
    barbero: 'Alberto',
    total: '$12.000',
    servicios: 'Corte Clásico'
  }, false);

  assert.equal(shares.james, 0);
  assert.equal(shares.alberto, 12000);
});

test('James keeps his service income and Alberto product sales are not split', () => {
  const james = policy.splitReservationIncome({
    barbero: 'James',
    total: '$12.000',
    servicios: 'Corte Clásico'
  }, true);
  const alberto = policy.splitReservationIncome({
    barbero: 'Alberto',
    total: '$15.000',
    servicios: 'Corte Clásico',
    producto: { precio: 3000 }
  }, true);

  assert.equal(james.james, 12000);
  assert.equal(alberto.serviceAmount, 12000);
  assert.equal(alberto.james, 4800);
  assert.equal(alberto.alberto, 10200);
});

test('income summaries omit canceled reservations and filter by month', () => {
  const reservations = {
    active: { barbero: 'Alberto', fecha: '2026-12-10', total: '$10.000' },
    canceled: { barbero: 'Alberto', fecha: '2026-12-11', total: '$10.000', estado: 'cancelada' },
    archived: { barbero: 'Alberto', fecha: '2026-12-12', total: '$10.000', archivedAt: 1 },
    otherMonth: { barbero: 'Alberto', fecha: '2027-01-02', total: '$10.000' }
  };

  assert.equal(policy.sumIncome(reservations, 'alberto', true, '2026-12'), 6000);
  assert.equal(policy.sumIncome(reservations, 'james', true, '2026-12'), 4000);
});

test('realized income includes only services explicitly marked completed', () => {
  const reservations = {
    completed: {
      barbero: 'Alberto',
      fecha: '2026-12-10',
      servicios: 'Corte Clásico',
      estadoServicio: 'realizado'
    },
    scheduled: {
      barbero: 'Alberto',
      fecha: '2026-12-11',
      servicios: 'Corte Clásico'
    }
  };

  assert.equal(policy.sumIncome(reservations, 'alberto', true, '2026-12', true), 6000);
  assert.equal(policy.sumIncome(reservations, 'james', true, '2026-12', true), 4000);
});

test('service value can be derived from the service catalog when total is absent', () => {
  const shares = policy.splitReservationIncome({
    barbero: 'Alberto',
    servicios: 'Corte Clásico'
  }, true);

  assert.equal(shares.serviceAmount, 10000);
  assert.equal(shares.alberto, 6000);
  assert.equal(shares.james, 4000);
});

test('ledger subtotals keep the 40 percent share limited to Alberto services', () => {
  const shares = policy.splitReservationIncome({
    barbero: 'Alberto',
    serviciosSubtotal: 10001,
    productoSubtotal: 3000,
    total: 13001
  }, true);

  assert.equal(shares.james, 4000);
  assert.equal(shares.alberto, 9001);
});

test('percentages can be configured while the default remains 40/60', () => {
  const custom = policy.splitReservationIncome({
    barbero: 'Alberto',
    servicios: 'Corte Clásico'
  }, true, { jamesPct: 35, albertoPct: 65 });

  assert.equal(custom.james, 3500);
  assert.equal(custom.alberto, 6500);
  assert.deepEqual(policy.splitPercentages({ jamesPct: 99, albertoPct: 99 }), {
    james: 40,
    alberto: 60
  });
});
