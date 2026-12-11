const DEFAULT_FIREBASE_DATABASE_URL = 'https://jeisonstyle-1530f-default-rtdb.firebaseio.com';
const ALLOWED_ACCOUNTS = {
  'james@palmacodes.cl': 'james',
  'palmacodes@palmacodes.cl': 'palma'
};
const MAX_MESSAGE_AGE_MS = 5 * 60 * 1000;

function jsonResponse(status, body) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Cache-Control': 'no-store',
      'Content-Type': 'application/json; charset=utf-8'
    }
  });
}

function encodeBase64Url(bytes) {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/=/g, '').replace(/\+/g, '-').replace(/\//g, '_');
}

function encodeJsonBase64Url(value) {
  return encodeBase64Url(new TextEncoder().encode(JSON.stringify(value)));
}

function decodePrivateKey(value) {
  const body = String(value || '')
    .replace(/-----BEGIN PRIVATE KEY-----/g, '')
    .replace(/-----END PRIVATE KEY-----/g, '')
    .replace(/\s/g, '');
  const binary = atob(body);
  return Uint8Array.from(binary, character => character.charCodeAt(0));
}

async function createGoogleAccessToken(serviceAccount) {
  const issuedAt = Math.floor(Date.now() / 1000);
  const unsignedAssertion = [
    encodeJsonBase64Url({ alg: 'RS256', typ: 'JWT' }),
    encodeJsonBase64Url({
      iss: serviceAccount.client_email,
      scope: 'https://www.googleapis.com/auth/firebase.messaging',
      aud: 'https://oauth2.googleapis.com/token',
      iat: issuedAt,
      exp: issuedAt + 3600
    })
  ].join('.');
  const signingKey = await crypto.subtle.importKey(
    'pkcs8',
    decodePrivateKey(serviceAccount.private_key),
    { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const signature = await crypto.subtle.sign(
    'RSASSA-PKCS1-v1_5',
    signingKey,
    new TextEncoder().encode(unsignedAssertion)
  );
  const assertion = `${unsignedAssertion}.${encodeBase64Url(new Uint8Array(signature))}`;
  const response = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion
    })
  });
  if (!response.ok) throw new Error(`Google OAuth responded with HTTP ${response.status}`);
  const tokenData = await response.json();
  if (typeof tokenData.access_token !== 'string' || !tokenData.access_token) {
    throw new Error('Google OAuth did not return an access token');
  }
  return tokenData.access_token;
}

async function firebaseRequest(databaseUrl, path, idToken) {
  const url = `${databaseUrl}/${path}.json?auth=${encodeURIComponent(idToken)}`;
  const response = await fetch(url, { cache: 'no-store' });
  if (!response.ok) throw new Error(`Firebase responded with HTTP ${response.status}`);
  return response.json();
}

async function lookupUser(idToken, apiKey) {
  const response = await fetch(
    `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(apiKey)}`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ idToken })
    }
  );
  if (!response.ok) return null;
  const result = await response.json();
  return Array.isArray(result.users) ? result.users[0] || null : null;
}

export async function onRequestPost({ request, env }) {
  if (request.method !== 'POST') return jsonResponse(405, { error: 'Method not allowed.' });
  const origin = request.headers.get('Origin');
  if (!origin || origin !== new URL(request.url).origin) {
    return jsonResponse(403, { error: 'Origin not allowed.' });
  }

  const authorization = request.headers.get('Authorization') || '';
  const tokenMatch = /^Bearer\s+([A-Za-z0-9._~-]+)$/.exec(authorization);
  if (!tokenMatch || tokenMatch[1].length > 5000) {
    return jsonResponse(401, { error: 'Authentication required.' });
  }
  if (!env.FIREBASE_WEB_API_KEY) {
    return jsonResponse(503, { error: 'Push chat requires FIREBASE_WEB_API_KEY in Pages environment.' });
  }

  let payload;
  try {
    payload = await request.json();
  } catch {
    return jsonResponse(400, { error: 'Invalid JSON payload.' });
  }
  const pairKey = String(payload?.pairKey || '');
  const messageId = String(payload?.messageId || '');
  if (pairKey !== 'james_palma' || !/^[A-Za-z0-9_-]{1,128}$/.test(messageId)) {
    return jsonResponse(400, { error: 'Invalid staff chat message reference.' });
  }

  const user = await lookupUser(tokenMatch[1], env.FIREBASE_WEB_API_KEY);
  const senderEmail = String(user?.email || '').trim().toLowerCase();
  const senderRole = ALLOWED_ACCOUNTS[senderEmail];
  if (!user?.localId || !senderRole) return jsonResponse(403, { error: 'Account is not authorized.' });

  const databaseUrl = (String(env.FIREBASE_DATABASE_URL || '').trim() || DEFAULT_FIREBASE_DATABASE_URL)
    .replace(/\/+$/, '');
  let message;
  let recipientTokens;
  try {
    message = await firebaseRequest(
      databaseUrl,
      `internal_staff_chats/${pairKey}/messages/${encodeURIComponent(messageId)}`,
      tokenMatch[1]
    );
    if (!message || typeof message !== 'object' || Array.isArray(message)) {
      return jsonResponse(404, { error: 'Chat message not found.' });
    }
    if (String(message.senderEmail || '').trim().toLowerCase() !== senderEmail ||
        String(message.senderUid || '') !== user.localId ||
        !['james@palmacodes.cl', 'palmacodes@palmacodes.cl'].includes(
          String(message.recipientEmail || '').trim().toLowerCase()
        )) {
      return jsonResponse(403, { error: 'Message ownership could not be verified.' });
    }
    const createdAt = Number(message.createdAt);
    if (!Number.isFinite(createdAt) || createdAt > Date.now() + 30_000 ||
        Date.now() - createdAt > MAX_MESSAGE_AGE_MS) {
      return jsonResponse(403, { error: 'Message is too old for push delivery.' });
    }

    const recipientEmail = String(message.recipientEmail).trim().toLowerCase();
    const recipientRole = ALLOWED_ACCOUNTS[recipientEmail];
    if (!recipientRole || recipientRole === senderRole) {
      return jsonResponse(403, { error: 'Invalid message recipient.' });
    }
    recipientTokens = await firebaseRequest(
      databaseUrl,
      `admin_push_tokens/${recipientRole}`,
      tokenMatch[1]
    );
  } catch (error) {
    console.error('Could not verify staff chat push request:', error);
    return jsonResponse(503, { error: 'Could not verify the message or recipient devices.' });
  }

  const tokens = Object.values(recipientTokens && typeof recipientTokens === 'object' ? recipientTokens : {})
    .map(record => record && typeof record.token === 'string' ? record.token : '')
    .filter(token => token.length >= 100 && token.length <= 4096)
    .slice(0, 10);
  if (!tokens.length) return jsonResponse(200, { ok: true, sent: 0, reason: 'No registered app devices.' });

  let serviceAccount;
  try {
    serviceAccount = JSON.parse(String(env.FIREBASE_SERVICE_ACCOUNT_JSON || ''));
  } catch {
    return jsonResponse(503, { error: 'Push chat requires FIREBASE_SERVICE_ACCOUNT_JSON in Pages secrets.' });
  }
  if (!serviceAccount?.project_id || !serviceAccount.client_email || !serviceAccount.private_key) {
    return jsonResponse(503, { error: 'Firebase service account configuration is incomplete.' });
  }

  try {
    const accessToken = await createGoogleAccessToken(serviceAccount);
    const text = String(message.text || '').trim().slice(0, 400) || 'Tienes un mensaje nuevo.';
    const data = {
      type: 'staff_chat',
      pairKey,
      messageId,
      senderName: String(message.senderName || 'Equipo').slice(0, 80),
      senderEmail,
      recipientEmail: String(message.recipientEmail).trim().toLowerCase(),
      text,
      priority: String(message.priority || 'normal').slice(0, 20)
    };
    const sends = await Promise.all(tokens.map(async token => {
      const response = await fetch(
        `https://fcm.googleapis.com/v1/projects/${encodeURIComponent(serviceAccount.project_id)}/messages:send`,
        {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${accessToken}`,
            'Content-Type': 'application/json'
          },
          body: JSON.stringify({
            message: {
              token,
              android: { priority: 'HIGH', ttl: '3600s' },
              data
            }
          })
        }
      );
      return { ok: response.ok, status: response.status };
    }));
    const sent = sends.filter(result => result.ok).length;
    const failures = sends.filter(result => !result.ok).map(result => result.status);
    if (failures.length) {
      console.error('Some FCM staff chat messages failed:', failures);
      if (!sent) return jsonResponse(502, { error: 'FCM could not deliver to any registered device.' });
    }
    return jsonResponse(200, { ok: true, sent, failed: failures.length });
  } catch (error) {
    console.error('FCM staff chat delivery failed:', error);
    return jsonResponse(502, { error: 'FCM could not deliver the staff chat notification.' });
  }
}
