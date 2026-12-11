import assert from 'node:assert/strict';
import test from 'node:test';
import { generateKeyPairSync } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const apiDirectory = dirname(fileURLToPath(import.meta.url));
const endpointPath = resolve(apiDirectory, 'staff-chat-notifications.js');
const endpointSource = await readFile(endpointPath, 'utf8');
const endpointModule = await import(
  `data:text/javascript;base64,${Buffer.from(endpointSource).toString('base64')}`
);
const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const privateKeyPem = privateKey.export({ format: 'pem', type: 'pkcs8' }).toString();
const serviceAccount = JSON.stringify({
  project_id: 'jeisonstyle-1530f',
  client_email: 'push-sender@example.iam.gserviceaccount.com',
  private_key: privateKeyPem
});
const message = {
  senderEmail: 'james@palmacodes.cl',
  senderUid: 'james-uid',
  senderName: 'James',
  recipientEmail: 'palmacodes@palmacodes.cl',
  text: 'Hola',
  priority: 'normal',
  createdAt: Date.now()
};

function request({ origin = 'https://barbershopjames.pages.dev', body = {} } = {}) {
  return new Request('https://barbershopjames.pages.dev/api/staff-chat-notifications', {
    method: 'POST',
    headers: {
      Origin: origin,
      Authorization: 'Bearer firebase-id-token',
      'Content-Type': 'application/json'
    },
    body: JSON.stringify(body)
  });
}

function firebaseEnvironment() {
  return {
    FIREBASE_WEB_API_KEY: 'public-firebase-web-key',
    FIREBASE_SERVICE_ACCOUNT_JSON: serviceAccount,
    FIREBASE_DATABASE_URL: 'https://jeisonstyle-1530f-default-rtdb.firebaseio.com'
  };
}

test('rejects cross-origin calls before authentication', async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => {
    throw new Error('Fetch must not be called for a rejected origin');
  };
  try {
    const response = await endpointModule.onRequestPost({
      request: request({ origin: 'https://attacker.example', body: { pairKey: 'james_palma', messageId: 'message-1' } }),
      env: firebaseEnvironment()
    });
    assert.equal(response.status, 403);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('sends a high-priority FCM data message only for a verified private chat message', async () => {
  const originalFetch = globalThis.fetch;
  let sentMessage;
  globalThis.fetch = async (input, options = {}) => {
    const url = String(input);
    if (url.includes('accounts:lookup')) {
      return Response.json({ users: [{ localId: 'james-uid', email: 'james@palmacodes.cl' }] });
    }
    if (url.includes('/internal_staff_chats/james_palma/messages/message-1.json')) {
      return Response.json(message);
    }
    if (url.includes('/admin_push_tokens/palma.json')) {
      return Response.json({ device: { token: 'f'.repeat(160) } });
    }
    if (url === 'https://oauth2.googleapis.com/token') {
      return Response.json({ access_token: 'oauth-access-token' });
    }
    if (url.includes('fcm.googleapis.com/v1/projects/jeisonstyle-1530f/messages:send')) {
      sentMessage = JSON.parse(options.body);
      return Response.json({ name: 'projects/jeisonstyle-1530f/messages/1' });
    }
    throw new Error(`Unexpected request: ${url}`);
  };

  try {
    const response = await endpointModule.onRequestPost({
      request: request({ body: { pairKey: 'james_palma', messageId: 'message-1' } }),
      env: firebaseEnvironment()
    });
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { ok: true, sent: 1, failed: 0 });
    assert.equal(sentMessage.message.android.priority, 'HIGH');
    assert.equal(sentMessage.message.data.type, 'staff_chat');
    assert.equal(sentMessage.message.data.text, 'Hola');
    assert.equal(sentMessage.message.data.recipientEmail, 'palmacodes@palmacodes.cl');
    assert.equal(sentMessage.message.token, 'f'.repeat(160));
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('does not send a chat that was not written by the authenticated account', async () => {
  const originalFetch = globalThis.fetch;
  const requests = [];
  globalThis.fetch = async (input) => {
    const url = String(input);
    requests.push(url);
    if (url.includes('accounts:lookup')) {
      return Response.json({ users: [{ localId: 'attacker-uid', email: 'james@palmacodes.cl' }] });
    }
    if (url.includes('/internal_staff_chats/james_palma/messages/message-1.json')) {
      return Response.json(message);
    }
    throw new Error(`Unexpected request: ${url}`);
  };

  try {
    const response = await endpointModule.onRequestPost({
      request: request({ body: { pairKey: 'james_palma', messageId: 'message-1' } }),
      env: firebaseEnvironment()
    });
    assert.equal(response.status, 403);
    assert.equal(requests.some(url => url.includes('/admin_push_tokens/')), false);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('requires server-only FCM credentials when a recipient device is registered', async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async input => {
    if (String(input).includes('accounts:lookup')) {
      return Response.json({ users: [{ localId: 'james-uid', email: 'james@palmacodes.cl' }] });
    }
    if (String(input).includes('/internal_staff_chats/')) return Response.json(message);
    if (String(input).includes('/admin_push_tokens/')) {
      return Response.json({ device: { token: 'f'.repeat(160) } });
    }
    throw new Error(`Unexpected request: ${input}`);
  };
  try {
    const env = firebaseEnvironment();
    delete env.FIREBASE_SERVICE_ACCOUNT_JSON;
    const response = await endpointModule.onRequestPost({
      request: request({ body: { pairKey: 'james_palma', messageId: 'message-1' } }),
      env
    });
    assert.equal(response.status, 503);
  } finally {
    globalThis.fetch = originalFetch;
  }
});
