const ALLOWED_EMAILS = new Set(['james@palmacodes.cl']);
const DEFAULT_CLOUD_NAME = 'dkszomv2f';
const MAX_BODY_BYTES = 4096;

function jsonResponse(status, body) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Cache-Control': 'no-store',
      'Content-Type': 'application/json; charset=utf-8',
      'X-Content-Type-Options': 'nosniff'
    }
  });
}

function hex(bytes) {
  return Array.from(new Uint8Array(bytes), value => value.toString(16).padStart(2, '0')).join('');
}

async function sha1(value) {
  const digest = await crypto.subtle.digest('SHA-1', new TextEncoder().encode(value));
  return hex(digest);
}

async function authenticate(request, apiKey) {
  const authorization = request.headers.get('Authorization') || '';
  const match = /^Bearer\s+([A-Za-z0-9._~-]+)$/.exec(authorization);
  if (!match) return null;
  const response = await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(apiKey)}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ idToken: match[1] })
  });
  if (!response.ok) return null;
  const result = await response.json();
  const account = Array.isArray(result.users) ? result.users[0] : null;
  const email = String(account && account.email || '').toLowerCase();
  return ALLOWED_EMAILS.has(email) ? email : null;
}

export async function onRequestPost({ request, env }) {
  const origin = request.headers.get('Origin');
  if (!origin || origin !== new URL(request.url).origin) {
    return jsonResponse(403, { error: 'Origen no autorizado.' });
  }
  if (['localhost', '127.0.0.1'].includes(new URL(request.url).hostname) ||
      String(env.FIREBASE_DATABASE_EMULATOR_HOST || '').trim()) {
    return jsonResponse(503, { error: 'Cloudinary está desactivado durante las pruebas locales.' });
  }
  const declaredLength = Number(request.headers.get('Content-Length') || 0);
  if (declaredLength > MAX_BODY_BYTES) return jsonResponse(413, { error: 'Solicitud demasiado grande.' });

  const cloudName = String(env.CLOUDINARY_CLOUD_NAME || DEFAULT_CLOUD_NAME);
  const apiKey = String(env.CLOUDINARY_API_KEY || '');
  const apiSecret = String(env.CLOUDINARY_API_SECRET || '');
  if (!apiKey || !apiSecret) {
    return jsonResponse(503, {
      error: 'Falta configurar CLOUDINARY_API_KEY y CLOUDINARY_API_SECRET como secretos del proyecto Pages.'
    });
  }

  let payload;
  try {
    const raw = await request.text();
    if (new TextEncoder().encode(raw).length > MAX_BODY_BYTES) {
      return jsonResponse(413, { error: 'Solicitud demasiado grande.' });
    }
    payload = JSON.parse(raw);
  } catch {
    return jsonResponse(400, { error: 'El cuerpo JSON no es válido.' });
  }

  const publicId = String(payload.publicId || '');
  const firebaseApiKey = String(payload.apiKey || '');
  if (!/^barbershop-gallery\/[A-Za-z0-9_-]{1,180}$/.test(publicId) || !firebaseApiKey) {
    return jsonResponse(400, { error: 'La imagen seleccionada no pertenece a la galería.' });
  }

  try {
    const email = await authenticate(request, firebaseApiKey);
    if (!email) return jsonResponse(403, { error: 'La cuenta no tiene permiso para eliminar imágenes.' });

    const timestamp = Math.floor(Date.now() / 1000);
    const signature = await sha1(`public_id=${publicId}&timestamp=${timestamp}${apiSecret}`);
    const form = new URLSearchParams({
      public_id: publicId,
      timestamp: String(timestamp),
      api_key: apiKey,
      signature
    });
    const response = await fetch(`https://api.cloudinary.com/v1_1/${encodeURIComponent(cloudName)}/image/destroy`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: form
    });
    const result = await response.json();
    if (!response.ok || result.result !== 'ok' && result.result !== 'not found') {
      return jsonResponse(502, { error: 'Cloudinary no confirmó la eliminación de la imagen.' });
    }
    return jsonResponse(200, { deleted: true });
  } catch (error) {
    console.error('Cloudinary deletion failed:', error);
    return jsonResponse(502, { error: 'No se pudo completar la eliminación con Cloudinary.' });
  }
}
