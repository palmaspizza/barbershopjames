const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const adminHtml = fs.readFileSync(path.join(__dirname, 'admin.html'), 'utf8');
const helperStart = adminHtml.indexOf('async function jbConsultarReservasPorClientes(');
const helperEnd = adminHtml.indexOf('\nasync function jbConsultarClientesFiltrados()', helperStart);
assert.ok(helperStart >= 0 && helperEnd > helperStart, 'client reservation lookup helper exists');
const helperSource = adminHtml.slice(helperStart, helperEnd);

function createHistoryLookup(reservations) {
  const queries = [];
  const db = {
    ref(pathName) {
      const query = { path: pathName };
      const reference = {
        orderByChild(field) {
          query.field = field;
          return reference;
        },
        equalTo(value) {
          query.value = value;
          return reference;
        },
        limitToLast(value) {
          query.limit = value;
          return reference;
        },
        async once(event) {
          assert.equal(event, 'value');
          assert.ok(query.value, 'history query must be scoped to a client');
          assert.equal(query.limit, 100);
          queries.push({ ...query });
          const entries = Object.entries(reservations[pathName] || {})
            .filter(([, reservation]) => reservation[query.field] === query.value)
            .slice(-query.limit);
          return {
            forEach(callback) {
              entries.forEach(([key, value]) => callback({
                key,
                val: () => value
              }));
            }
          };
        }
      };
      return reference;
    }
  };
  const context = { db };
  vm.createContext(context);
  vm.runInContext(
    `${helperSource}\nglobalThis.lookup = jbConsultarReservasPorClientes;`,
    context
  );
  return { lookup: context.lookup, queries };
}

test('client directory retrieves reservations indexed to each matching profile', async () => {
  const historyLookup = createHistoryLookup({
    reservas: {
      'booking-johnny': {
        clienteId: 'profile-johnny',
        fecha: '2026-11-17',
        hora: '17:00'
      },
      'booking-other': {
        clienteId: 'profile-other',
        fecha: '2026-11-18',
        hora: '12:00'
      },
      'booking-google-owner': {
        clienteId: 'legacy-profile-id',
        ownerUid: 'google-owner-uid',
        fecha: '2026-11-19',
        hora: '10:00'
      }
    }
  });

  const result = await historyLookup.lookup([
    { id: 'local-profile' },
    { id: 'profile-johnny', cliente: { clienteUid: 'google-owner-uid' } }
  ]);

  assert.deepEqual(JSON.parse(JSON.stringify(result)), {
    'booking-johnny': {
      clienteId: 'profile-johnny',
      fecha: '2026-11-17',
      hora: '17:00'
    },
    'booking-google-owner': {
      clienteId: 'legacy-profile-id',
      ownerUid: 'google-owner-uid',
      fecha: '2026-11-19',
      hora: '10:00'
    }
  });
  assert.deepEqual(historyLookup.queries.map(({ field, value }) => [field, value]), [
    ['clienteId', 'local-profile'],
    ['clienteId', 'profile-johnny'],
    ['ownerUid', 'google-owner-uid']
  ]);
});

test('client directory does not read reservations when no profiles matched', async () => {
  const historyLookup = createHistoryLookup({ reservas: {} });

  assert.deepEqual(JSON.parse(JSON.stringify(await historyLookup.lookup([]))), {});
  assert.deepEqual(historyLookup.queries, []);
});
