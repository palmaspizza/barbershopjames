/* Cloudflare Pages: envía las notificaciones push. Ruta: POST /api/notify
   Variables: VAPID_PUBLIC, VAPID_PRIVATE, VAPID_SUBJECT, BOT_EMAIL, BOT_PASSWORD */
const API_KEY = 'AIzaSyCtSuzBd0O_v_uD4fdkneJX9gJNOAeJkMc';
const DB = 'https://verde-bandito-default-rtdb.firebaseio.com/artesano';
const TEXT = {preparando:'Aceptamos tu pedido y ya lo estamos preparando', horno:'Tu pizza está en el horno', listo:'¡Tu pedido está listo para retirar!', entregado:'Pedido entregado. ¡Buen provecho!', rechazado:'No pudimos tomar tu pedido. Míralo en la página'};

const te = new TextEncoder();
export const b64u = b => btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
export const unb64 = s => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
const cat = (...a) => { const out = new Uint8Array(a.reduce((n, x) => n + x.length, 0)); let i = 0; for(const x of a){ out.set(x, i); i += x.length; } return out; };
const hkdf = async (salt, ikm, info, len) => new Uint8Array(await crypto.subtle.deriveBits({name:'HKDF', hash:'SHA-256', salt, info}, await crypto.subtle.importKey('raw', ikm, 'HKDF', false, ['deriveBits']), len * 8));

/* Cifrado Web Push (RFC 8291, aes128gcm) */
export async function encrypt(sub, payload){
  const ua = unb64(sub.keys.p256dh), auth = unb64(sub.keys.auth), salt = crypto.getRandomValues(new Uint8Array(16));
  const kp = await crypto.subtle.generateKey({name:'ECDH', namedCurve:'P-256'}, true, ['deriveBits']);
  const as = new Uint8Array(await crypto.subtle.exportKey('raw', kp.publicKey));
  const uaKey = await crypto.subtle.importKey('raw', ua, {name:'ECDH', namedCurve:'P-256'}, false, []);
  const shared = new Uint8Array(await crypto.subtle.deriveBits({name:'ECDH', public:uaKey}, kp.privateKey, 256));
  const ikm = await hkdf(auth, shared, cat(te.encode('WebPush: info\0'), ua, as), 32);
  const cek = await hkdf(salt, ikm, te.encode('Content-Encoding: aes128gcm\0'), 16);
  const nonce = await hkdf(salt, ikm, te.encode('Content-Encoding: nonce\0'), 12);
  const key = await crypto.subtle.importKey('raw', cek, 'AES-GCM', false, ['encrypt']);
  const body = new Uint8Array(await crypto.subtle.encrypt({name:'AES-GCM', iv:nonce}, key, cat(te.encode(payload), new Uint8Array([2]))));
  return cat(salt, new Uint8Array([0, 0, 16, 0, as.length]), as, body);
}
/* Firma VAPID (RFC 8292) */
export async function vapid(endpoint, env){
  const pub = unb64(env.VAPID_PUBLIC);
  const key = await crypto.subtle.importKey('jwk', {kty:'EC', crv:'P-256', d:env.VAPID_PRIVATE, x:b64u(pub.slice(1, 33)), y:b64u(pub.slice(33, 65))}, {name:'ECDSA', namedCurve:'P-256'}, false, ['sign']);
  const enc = o => b64u(te.encode(JSON.stringify(o)));
  const data = enc({typ:'JWT', alg:'ES256'}) + '.' + enc({aud:new URL(endpoint).origin, exp:Math.floor(Date.now() / 1000) + 12 * 3600, sub:env.VAPID_SUBJECT});
  const sig = await crypto.subtle.sign({name:'ECDSA', hash:'SHA-256'}, key, te.encode(data));
  return `vapid t=${data}.${b64u(sig)}, k=${env.VAPID_PUBLIC}`;
}
const PUSH_HOSTS = /(^|\.)(googleapis\.com|push\.services\.mozilla\.com|notify\.windows\.com|push\.apple\.com)$/;

const read = async (path, token) => { const r = await fetch(`${DB}/${path}.json?auth=${encodeURIComponent(token)}`); return r.ok ? {ok:true, v:await r.json()} : {ok:false}; };
async function botToken(env){
  const r = await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=${API_KEY}`, {method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify({email:env.BOT_EMAIL, password:env.BOT_PASSWORD, returnSecureToken:true})});
  if(!r.ok) throw new Error('bot login'); return (await r.json()).idToken;
}
async function send(env, bot, path, msg){
  const subs = (await read(path, bot)).v || {};
  await Promise.all(Object.entries(subs).map(async ([k, sub]) => {
    try {
      if(!PUSH_HOSTS.test(new URL(sub.endpoint).hostname)) return;
      const r = await fetch(sub.endpoint, {method:'POST', headers:{Authorization:await vapid(sub.endpoint, env), 'Content-Encoding':'aes128gcm', 'Content-Type':'application/octet-stream', TTL:'3600', Urgency:'high'}, body:await encrypt(sub, JSON.stringify(msg))});
      if(r.status === 404 || r.status === 410) await fetch(`${DB}/${path}/${k}.json?auth=${encodeURIComponent(bot)}`, {method:'DELETE'});
    } catch(e){ console.log('push', e.message); }
  }));
}
export async function notify(request, env){
  const token = (request.headers.get('Authorization') || '').replace(/^Bearer /, '');
  const {type, id, uid} = await request.json().catch(() => ({}));
  const safe = s => /^[\w-]{4,128}$/.test(s || '');
  if(!token || !safe(type === 'chat' ? uid : id)) return new Response('bad request', {status:400});
  /* Se lee con el permiso de quien llama: las reglas de Firebase deciden si puede */
  const isAdmin = (await read('push/admin', token)).ok;
  let target, msg;
  if(type === 'order' || type === 'status'){
    const o = (await read('orders/' + id, token)).v;
    if(!o) return new Response('forbidden', {status:403});
    if(type === 'order'){
      if(o.status !== 'recibido' || Date.now() - o.createdAt > 10 * 60000) return new Response('ignored');
      target = 'push/admin';
      msg = {title:`Pedido nuevo N° ${o.num}`, body:`${o.name} · $${Number(o.total).toLocaleString('es-CL')}`, url:'admin.html', tag:'order-' + id, sticky:true};
    } else {
      if(!isAdmin || !TEXT[o.status]) return new Response('forbidden', {status:403});
      target = 'push/customers/' + o.uid;
      msg = {title:`Pedido N° ${o.num}`, body:TEXT[o.status], url:'./', tag:'order-' + id};
    }
  } else if(type === 'chat'){
    const m = (await read(`chats/${uid}/meta`, token)).v;
    if(!m) return new Response('forbidden', {status:403});
    target = isAdmin ? 'push/customers/' + uid : 'push/admin';
    msg = isAdmin ? {title:'El Artesano te respondió', body:String(m.lastText).replace(/^Tú: /, ''), url:'./', tag:'chat'} : {title:`Mensaje de ${m.name}`, body:String(m.lastText), url:'admin.html', tag:'chat-' + uid};
  } else return new Response('bad request', {status:400});
  await send(env, await botToken(env), target, msg);
  return new Response('ok');
}
export default {
  async fetch(request, env){
    if(new URL(request.url).pathname !== '/api/notify') return env.ASSETS.fetch(request);
    if(request.method !== 'POST') return new Response('method', {status:405});
    try { return await notify(request, env); } catch(e){ console.log(e.message); return new Response('error', {status:500}); }
  }
};
