const ALBERTO_QR_HASH = 'e7d93963160a2c4485e50fc49ba9b3bfd2f64b83b6fbda55d788c235b7e02113';

function privateResponse(body, status) {
  return new Response(body, {
    status,
    headers: {
      'Cache-Control': 'no-store',
      'Content-Type': 'text/plain; charset=utf-8',
      'Referrer-Policy': 'no-referrer',
      'X-Robots-Tag': 'noindex, nofollow, noarchive'
    }
  });
}

async function hashToken(token) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token));
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
}

export async function onRequest({ request, params, next }) {
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    return privateResponse('Method not allowed.', 405);
  }

  const token = String(params.token || '');
  if (!token || await hashToken(token) !== ALBERTO_QR_HASH) {
    return privateResponse('Este acceso QR no está disponible.', 404);
  }

  const target = new URL('/bot%20%2828%29.html', request.url);
  target.searchParams.set('barbero', 'alberto');
  target.searchParams.set('qr', token);

  const assetResponse = await next(new Request(target, request));
  const headers = new Headers(assetResponse.headers);
  headers.set('Cache-Control', 'no-store');
  headers.set('Referrer-Policy', 'no-referrer');
  headers.set('X-Robots-Tag', 'noindex, nofollow, noarchive');
  return new Response(assetResponse.body, {
    status: assetResponse.status,
    statusText: assetResponse.statusText,
    headers
  });
}
