// Recuerda al invitado con una cookie HttpOnly firmada y le devuelve su MISMO uid.
const API_KEY = 'AIzaSyBHLlV9HDfa1v-Uz4YVcbt3vQGByhNFYus';
const NAME = '__Host-jb_device';
const AGE = 400 * 24 * 3600;
const enc = new TextEncoder();
const b64 = data => btoa(String.fromCharCode(...new Uint8Array(data)))
  .replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const unb64 = text => Uint8Array.from(atob(text.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
const reply = (status, body, cookie) => new Response(JSON.stringify(body), {
  status,
  headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...(cookie !== undefined && {
    'Set-Cookie': `${NAME}=${cookie}; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=${cookie ? AGE : 0}` }) }
});
const hmacKey = env => crypto.subtle.importKey('raw', enc.encode(env.DEVICE_COOKIE_SECRET),
  { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify']);

async function readCookie(request, env) {
  const match = (request.headers.get('Cookie') || '').match(new RegExp(`(?:^|; )${NAME}=([^;]+)`));
  if (!match) return null;
  const [uid, expires, signature] = match[1].split('.');
  if (!signature || Number(expires) < Date.now() / 1000) return null;
  const valid = await crypto.subtle.verify('HMAC', await hmacKey(env), unb64(signature), enc.encode(`${uid}.${expires}`));
  return valid ? uid : null;
}

async function customToken(uid, env) {
  const pem = env.FIREBASE_PRIVATE_KEY.replace(/\\n/g, '\n').replace(/-----[^-]+-----|\s/g, '');
  const key = await crypto.subtle.importKey('pkcs8', Uint8Array.from(atob(pem), c => c.charCodeAt(0)),
    { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['sign']);
  const now = Math.floor(Date.now() / 1000);
  const part = value => b64(enc.encode(JSON.stringify(value)));
  const unsigned = `${part({ alg: 'RS256', typ: 'JWT' })}.${part({
    iss: env.FIREBASE_CLIENT_EMAIL, sub: env.FIREBASE_CLIENT_EMAIL, uid, iat: now, exp: now + 3600,
    aud: 'https://identitytoolkit.googleapis.com/google.identity.identitytoolkit.v1.IdentityToolkit' })}`;
  return `${unsigned}.${b64(await crypto.subtle.sign('RSASSA-PKCS1-v1_5', key, enc.encode(unsigned)))}`;
}

export async function onRequestPost({ request, env }) {
  const origin = new URL(request.url).origin;
  if (request.headers.get('Origin') !== origin) return reply(403, { error: 'origin' });
  const isLocalRequest = ['localhost', '127.0.0.1'].includes(new URL(request.url).hostname);
  const emulatorHost = String(env.FIREBASE_AUTH_EMULATOR_HOST || '').trim();
  if (isLocalRequest && !emulatorHost) return reply(503, { error: 'local_emulator_required' });
  if (emulatorHost) {
    const projectId = String(env.FIREBASE_EMULATOR_PROJECT_ID || '').trim();
    if (!/^(127\.0\.0\.1|localhost):9099$/.test(emulatorHost) ||
        !/^demo-[A-Za-z0-9-]+$/.test(projectId)) {
      return reply(503, { error: 'local_emulator_config' });
    }
    return reply(200, { token: null, saved: false, emulator: true });
  }
  if (!env.DEVICE_COOKIE_SECRET || !env.FIREBASE_CLIENT_EMAIL || !env.FIREBASE_PRIVATE_KEY) {
    return reply(503, { error: 'config' });
  }
  try {
    const { action, idToken } = await request.json();
    if (action === 'restore') {
      const uid = await readCookie(request, env);
      return reply(200, { token: uid ? await customToken(uid, env) : null });
    }
    const response = await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${API_KEY}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Referer: `${origin}/` },
      body: JSON.stringify({ idToken: String(idToken || '') })
    });
    const user = response.ok && (await response.json()).users?.[0];
    if (!user) return reply(401, { error: 'token' });
    // Solo invitados: nunca se recuerdan cuentas con correo (Google o personal).
    if (user.email || user.providerUserInfo?.length) return reply(200, { saved: false }, '');
    const value = `${user.localId}.${Math.floor(Date.now() / 1000) + AGE}`;
    const signature = b64(await crypto.subtle.sign('HMAC', await hmacKey(env), enc.encode(value)));
    return reply(200, { saved: true }, `${value}.${signature}`);
  } catch (error) {
    console.error('device:', error);
    return reply(500, { error: 'device' });
  }
}
