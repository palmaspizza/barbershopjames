import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const apiDirectory = dirname(fileURLToPath(import.meta.url));
const endpointPath = resolve(apiDirectory, 'reservation-notifications.js');
const helperUrl = pathToFileURL(resolve(apiDirectory, 'reservation-notification-message.mjs')).href;
const endpointSource = (await readFile(endpointPath, 'utf8'))
  .replace("'./reservation-notification-message.mjs'", `'${helperUrl}'`);
const endpointModule = await import(
  `data:text/javascript;base64,${Buffer.from(endpointSource).toString('base64')}`
);

const reservation = {
  reservaId: 'alberto-booking-123',
  origen: 'chat',
  barbero: 'Alberto',
  nombre: 'Camila Rojas',
  telefono: '56912345678',
  servicios: 'Corte Clásico',
  fecha: '2026-12-03',
  hora: '17:00',
  total: '$10.000'
};

async function postReservationNotification({ action = 'tomada', barbero = reservation.barbero } = {}) {
  return endpointModule.onRequestPost({
    request: new Request('https://barberiajames.cl/api/reservation-notifications', {
      method: 'POST',
      headers: {
        Origin: 'https://barberiajames.cl',
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        action,
        reservation: { ...reservation, barbero },
        qrToken: ''
      })
    }),
    env: {}
  });
}

test('notifies both Alberto topics without exposing customer data when saved reservation proves ownership', async () => {
  const originalFetch = globalThis.fetch;
  const notifications = [];
  globalThis.fetch = async (input, options = {}) => {
    const url = String(input);
    if (url.includes(`/reservasalberto/${reservation.reservaId}.json`)) {
      return new Response(JSON.stringify(reservation), { status: 200 });
    }
    if (url.startsWith('https://ntfy.sh/')) {
      notifications.push({ url, headers: options.headers, body: options.body });
      return new Response('', { status: 200 });
    }
    throw new Error(`Unexpected request: ${url}`);
  };

  try {
    const response = await postReservationNotification();
    assert.equal(response.status, 200);
    assert.deepEqual(
      notifications.map(notification => notification.url.split('/').pop()).sort(),
      ['alberto-james-barber-shop-2026', 'james-barber-shop-2026']
    );
    for (const notification of notifications) {
      assert.equal(notification.body, 'Nueva reserva para Alberto. Abre el panel para revisar los detalles.');
      assert.doesNotMatch(notification.body, /Camila|56912345678|Corte Clásico|2026-12-03|17:00/);
      assert.equal(notification.headers.Click, 'https://barberiajames.cl/admin');
    }
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('routes Alberto and James reservations and cancellations to exactly the requested topics', async () => {
  const originalFetch = globalThis.fetch;
  const cases = [
    { action: 'tomada', barbero: 'Alberto', expectedTopics: ['alberto-james-barber-shop-2026', 'james-barber-shop-2026'] },
    { action: 'reagendada', barbero: 'Alberto', expectedTopics: ['alberto-james-barber-shop-2026', 'james-barber-shop-2026'] },
    { action: 'cancelada', barbero: 'Alberto', expectedTopics: ['alberto-james-barber-shop-2026', 'james-barber-shop-2026'] },
    { action: 'tomada', barbero: 'James', expectedTopics: ['james-barber-shop-2026'] },
    { action: 'reagendada', barbero: 'James', expectedTopics: ['james-barber-shop-2026'] },
    { action: 'cancelada', barbero: 'James', expectedTopics: ['james-barber-shop-2026'] }
  ];

  try {
    for (const { action, barbero, expectedTopics } of cases) {
      const postedTopics = [];
      globalThis.fetch = async (input) => {
        const url = String(input);
        const collection = barbero === 'Alberto' ? 'reservasalberto' : 'reservas';
        if (url.includes(`/${collection}/${reservation.reservaId}.json`)) {
          return new Response(JSON.stringify({ ...reservation, barbero }), { status: 200 });
        }
        if (url.startsWith('https://ntfy.sh/')) {
          postedTopics.push(url.split('/').pop());
          return new Response('', { status: 200 });
        }
        throw new Error(`Unexpected request: ${url}`);
      };

      const response = await postReservationNotification({ action, barbero });
      assert.equal(response.status, 200, `${action} ${barbero}`);
      assert.deepEqual(postedTopics.sort(), [...expectedTopics].sort(), `${action} ${barbero}`);
    }
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('does not send an Alberto notification when the saved reservation does not match', async () => {
  const originalFetch = globalThis.fetch;
  let ntfyRequests = 0;
  globalThis.fetch = async (input) => {
    const url = String(input);
    if (url.includes(`/reservasalberto/${reservation.reservaId}.json`)) {
      return new Response(JSON.stringify({ ...reservation, telefono: '56999999999' }), { status: 200 });
    }
    if (url.startsWith('https://ntfy.sh/')) ntfyRequests += 1;
    throw new Error(`Unexpected request: ${url}`);
  };

  try {
    const response = await postReservationNotification();
    assert.equal(response.status, 403);
    assert.equal(ntfyRequests, 0);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('identifies the exact ntfy topic that fails while retaining successful delivery to the other topic', async () => {
  const originalFetch = globalThis.fetch;
  const postedTopics = [];
  globalThis.fetch = async (input, options = {}) => {
    const url = String(input);
    if (url.includes(`/reservasalberto/${reservation.reservaId}.json`)) {
      return new Response(JSON.stringify(reservation), { status: 200 });
    }
    if (url.startsWith('https://ntfy.sh/')) {
      const topic = url.split('/').pop();
      postedTopics.push(topic);
      return new Response('', { status: topic === 'alberto-james-barber-shop-2026' ? 503 : 200 });
    }
    throw new Error(`Unexpected request: ${url}`);
  };

  try {
    const response = await postReservationNotification();
    assert.equal(response.status, 502);
    assert.deepEqual(postedTopics.sort(), [
      'alberto-james-barber-shop-2026',
      'james-barber-shop-2026'
    ]);
    assert.deepEqual((await response.json()).failedTopics, [{
      topic: 'alberto-james-barber-shop-2026',
      status: 503,
      code: 'http_error'
    }]);
  } finally {
    globalThis.fetch = originalFetch;
  }
});
