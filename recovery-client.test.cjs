const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, 'recovery-client.js'), 'utf8');

function createRecoveryClient({ loader, cards = [], loadMessage = '', loadStatusHidden = false }) {
  const listeners = {};
  const button = {
    disabled: false,
    addEventListener: (type, listener) => { listeners[type] = listener; }
  };
  const status = { textContent: '' };
  const loadStatus = {
    textContent: loadMessage,
    classList: { contains: name => name === 'hidden' && loadStatusHidden }
  };
  const document = {
    readyState: 'complete',
    getElementById(id) {
      return {
        jbPhoneRecoveryOpen: button,
        jbPhoneRecoveryResults: status,
        sinReservas: loadStatus
      }[id] || null;
    },
    querySelectorAll: () => cards
  };
  const window = { jbCargarMisReservasSeguras: loader };
  const errors = [];
  vm.runInNewContext(source, {
    document,
    window,
    console: { error: (...args) => errors.push(args) }
  });

  return { button, errors, listeners, status, window };
}

test('refreshes only the current-device session and warns when no reservation is found', async () => {
  let loadCalls = 0;
  const client = createRecoveryClient({
    loader: async () => { loadCalls += 1; }
  });

  await client.window.JBDeviceReservationRecovery.refresh();

  assert.equal(loadCalls, 1);
  assert.match(client.status.textContent, /no encontramos reservas vinculadas a este dispositivo/i);
  assert.match(client.status.textContent, /no crees otra reserva hasta verificarla/i);
});

test('reports reservations rendered by the secure loader and surfaces lookup failures', async () => {
  const client = createRecoveryClient({
    loader: async () => {},
    cards: [{}]
  });

  await client.window.JBDeviceReservationRecovery.refresh();
  assert.match(client.status.textContent, /sesión segura de este dispositivo/i);

  const failedClient = createRecoveryClient({
    loader: async () => {
      throw new Error('offline');
    }
  });
  await failedClient.window.JBDeviceReservationRecovery.refresh();

  assert.match(failedClient.status.textContent, /no se pudieron consultar tus reservas/i);
  assert.equal(failedClient.errors.length, 1);
});

test('preserves the secure loader warning when reservation references cannot be verified', async () => {
  const message = 'No pudimos verificar 1 referencia de reserva. No significa que la cita esté cancelada.';
  const client = createRecoveryClient({
    loader: async () => {},
    loadMessage: message
  });

  await client.window.JBDeviceReservationRecovery.refresh();

  assert.equal(client.status.textContent, message);
});
