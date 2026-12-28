/* Funciones compartidas entre la tienda y el panel */
const CFG = self.ART_CONFIG;
const DEMO = new URLSearchParams(location.search).has('demo');
const $ = (s, el = document) => el.querySelector(s), $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = t => String(t ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const CLP = n => '$' + Math.round(+n || 0).toLocaleString('es-CL');
const sorted = o => Object.entries(o || {}).map(([id, v]) => ({...v, id})).sort((a, b) => (a.orden || 0) - (b.orden || 0));
const store = { get(k, d){ try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch(e){ return d; } }, set(k, v){ try { localStorage.setItem(k, JSON.stringify(v)); } catch(e){} } };
const uidGen = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const isIOS = () => /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const safeURL = u => /^(https?:|data:image\/|blob:|[\w./-]+$)/i.test(String(u || '')) ? String(u) : '';
function toast(m){ let t = $('#toast'); if(!t){ t = document.createElement('div'); t.id = 'toast'; t.setAttribute('role','status'); document.body.append(t); }
  const d = $$('dialog[open]').pop(); (d || document.body).append(t); t.textContent = m; t.className = 'on'; clearTimeout(toast.t); toast.t = setTimeout(() => t.className = '', 2800); }

/* Completa la configuración guardada con los valores iniciales */
function withDefaults(pub){
  const S = self.ART_SEED;
  if(!pub || !pub.config) return structuredClone(S);
  const c = {...S.config, ...pub.config};
  for(const k of ['mitades','arma','colores']) c[k] = {...S.config[k], ...(pub.config[k] || {})};
  c.sizes = Object.values(c.sizes || []);
  return {config:c, categories:pub.categories || {}, products:pub.products || {}, ingredients:pub.ingredients || {}, slides:pub.slides || {}, faqs:pub.faqs || {}};
}
function applyColors(c){ const r = document.documentElement.style; for(const [k, v] of Object.entries(c.colores || {})) if(/^#[0-9a-f]{6}$/i.test(v)) r.setProperty('--' + k, v); }

/* ---------- Horario (hora de Chile) ---------- */
const DAYS = ['dom','lun','mar','mie','jue','vie','sab'];
const DAY_NAMES = ['Domingo','Lunes','Martes','Miércoles','Jueves','Viernes','Sábado'];
const nowCL = () => new Date(new Date().toLocaleString('en-US', {timeZone:'America/Santiago'}));
const mins = t => { const [h, m] = String(t || '0:0').split(':').map(Number); return h * 60 + (m || 0); };
const hhmm = m => String(Math.floor(m / 60) % 24).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0');
function hours(c, now = nowCL()){
  const d = c.horarios?.[DAYS[now.getDay()]] || {}, n = now.getHours() * 60 + now.getMinutes();
  const from = mins(d.desde); let to = mins(d.hasta); if(to <= from) to += 1440;
  const prep = +c.prep || 0, last = to - (+c.ultimo || 0);
  if(c.estado === 'cerrado') return {open:false, can:false, label:'Cerrado por ahora', slots:[], asap:false};
  const forced = c.estado === 'abierto';
  const open = forced || (d.abierto !== false && n >= from && n < to);
  const asap = open && (forced || n <= last);
  const slots = [];
  if(d.abierto !== false) for(let t = Math.ceil(Math.max(n + prep, from + prep) / 15) * 15; t <= to; t += 15) slots.push(hhmm(t));
  const can = asap || (!open && n < from && slots.length > 0);
  let label = open ? (forced ? 'Abierto ahora' : `Abierto hasta las ${d.hasta}`) : (d.abierto !== false && n < from ? `Abre hoy a las ${d.desde}` : 'Cerrado por hoy');
  return {open, can, asap, slots, label};
}

/* ---------- Precios ---------- */
const sizesOf = (pub, p) => pub.config.sizes.filter(s => +p.precios?.[s.id] > 0);
const catType = (pub, p) => pub.categories[p.cat]?.tipo || 'simple';
const fromPrice = (pub, p) => catType(pub, p) === 'pizza' ? Math.min(...sizesOf(pub, p).map(s => +p.precios[s.id])) : +p.precio;
const usable = (pub, p) => p && p.disponible !== false && (catType(pub, p) === 'pizza' ? sizesOf(pub, p).length > 0 : +p.precio > 0);
/* Al cambiar un ingrediente por otro solo se cobra la diferencia */
function swapCost(removed, added){
  const r = [...removed].sort((a, b) => b - a), a = [...added].sort((x, y) => y - x);
  return a.reduce((s, v, i) => s + Math.max(0, v - (r[i] || 0)), 0);
}
/* spec -> {title, lines, unit, art} o null si ya no está disponible */
function priceItem(pub, spec){
  const C = pub.config, ing = pub.ingredients, size = C.sizes.find(s => s.id === spec.size);
  const ip = id => +ing[id]?.precios?.[spec.size] || 0, nm = id => ing[id]?.nombre || id;
  const okIng = ids => ids.every(id => ing[id] && ing[id].disponible !== false);
  const added = spec.added || [], removed = spec.removed || [], lines = [];
  if(spec.type === 'custom'){
    const base = +C.arma.base?.[spec.size] || 0;
    if(!C.arma.activo || !base || !size || !okIng(added) || added.length > C.arma.max) return null;
    lines.push(added.length ? 'Con: ' + added.map(nm).join(', ') : 'Solo salsa de tomate');
    return {title:`Pizza a tu gusto (${size.nombre})`, lines, unit:base + added.reduce((s, id) => s + ip(id), 0)};
  }
  const p = pub.products[spec.pid]; if(!usable(pub, p)) return null;
  if(catType(pub, p) !== 'pizza'){
    if(spec.option) lines.push(spec.option);
    return {title:p.nombre, lines, unit:+p.precio};
  }
  if(!size || !(+p.precios?.[spec.size] > 0) || !okIng(added)) return null;
  let base = +p.precios[spec.size], title = `Pizza ${p.nombre}`;
  if(spec.half){
    const q = pub.products[spec.half];
    if(!C.mitades.activo || !usable(pub, q) || !(+q.precios?.[spec.size] > 0)) return null;
    const b2 = +q.precios[spec.size];
    base = C.mitades.regla === 'promedio' ? Math.round((base + b2) / 2) : Math.max(base, b2);
    title = `Mitad ${p.nombre} / Mitad ${q.nombre}`;
  }
  if(removed.length) lines.push('Sin: ' + removed.map(nm).join(', '));
  if(added.length) lines.push('Agregar: ' + added.map(nm).join(', '));
  return {title:`${title} (${size.nombre})`, lines, unit:base + swapCost(removed.map(ip), added.map(ip))};
}

/* ---------- Fotos ---------- */
const img = (src, alt = '') => safeURL(src) ? `<img src="${esc(src)}" alt="${esc(alt)}" loading="lazy" onerror="this.remove()">` : '';
/* Foto del producto; las promociones sin foto muestran las pizzas que incluyen */
function picture(pub, p){
  if(safeURL(p.foto)) return img(p.foto, p.nombre);
  const duo = (p.incluye || []).slice(0, 2).map(id => img(pub.products[id]?.foto)).join('');
  return duo && catType(pub, p) === 'promo' ? `<span class="duo">${duo}</span>` : '';
}

/* Miniatura de lo pedido */
function thumb(pub, spec = {}){
  if(spec.type === 'custom') return `<span class="thumb icons">${Object.values(spec.added || []).slice(0, 4).map(id => iconSVG(iconKey(id, pub.ingredients[id]))).join('') || iconSVG('tomate')}</span>`;
  const p = pub.products[spec.pid]; if(!p) return `<span class="thumb icons">${iconSVG('otro')}</span>`;
  const q = spec.half && pub.products[spec.half];
  if(q && safeURL(p.foto) && safeURL(q.foto)) return `<span class="thumb half">${img(p.foto)}${img(q.foto)}</span>`;
  const pic = picture(pub, p);
  return pic ? `<span class="thumb">${pic}</span>` : `<span class="thumb icons">${iconSVG('otro')}</span>`;
}

const STATUS = {
  recibido:  {t:'Pedido recibido', s:'El artesano lo está revisando.', btn:''},
  preparando:{t:'Preparando tu pedido', s:'Aceptado. Ya estamos con la masa.', btn:'Aceptar y preparar'},
  horno:     {t:'En el horno', s:'Se está dorando sobre la piedra.', btn:'Pasar al horno'},
  listo:     {t:'Listo para retirar', s:'Pasa a buscarlo al mostrador.', btn:'Marcar listo'},
  entregado: {t:'Entregado', s:'Buen provecho.', btn:'Marcar entregado'},
  rechazado: {t:'No pudimos tomar tu pedido', s:'Escríbenos por el chat.', btn:''}
};
const FLOWST = ['recibido','preparando','horno','listo','entregado'];

/* ---------- Datos: Firebase (o modo demo local con ?demo) ---------- */
const DB = (() => {
  if(DEMO){
    const K = 'art-demo', subs = new Set(), read = () => store.get(K, {});
    const at = (o, p) => p.split('/').filter(Boolean).reduce((x, k) => x?.[k], o);
    const write = (p, v) => { const all = read(), ks = p.split('/').filter(Boolean), last = ks.pop(); let o = all; for(const k of ks) o = o[k] = (o[k] && typeof o[k] === 'object') ? o[k] : {};
      if(v === null || v === undefined) delete o[last]; else o[last] = v; store.set(K, all); };
    const emit = () => subs.forEach(s => { const v = at(read(), s.p) ?? null, j = JSON.stringify(v); if(j !== s.j){ s.j = j; s.cb(v); } });
    addEventListener('storage', e => e.key === K && emit());
    let authCb = () => {}, user = null;
    const api = { uid:null,
      on(p, cb){ const s = {p, cb, j:undefined}; subs.add(s); setTimeout(emit); return () => subs.delete(s); },
      async get(p){ return at(read(), p) ?? null; },
      async set(p, v){ write(p, v); emit(); }, async update(p, o){ for(const [k, v] of Object.entries(o)) write(p + '/' + k, v); emit(); },
      async push(p, v){ const id = uidGen(); write(p + '/' + id, v); emit(); return id; },
      async inc(p){ const n = (at(read(), p) || 0) + 1; write(p, n); return n; },
      async guest(){ api.uid = store.get('art-demo-uid') || uidGen(); store.set('art-demo-uid', api.uid); return api.uid; },
      async login(){ user = {uid:'admin'}; api.uid = 'admin'; authCb(user); }, async logout(){ user = null; authCb(null); },
      onAuth(cb){ authCb = cb; setTimeout(() => cb(user)); }, async token(){ return ''; } };
    return api;
  }
  if(!self.firebase) return null;
  const app = firebase.initializeApp(CFG.firebase, /admin/.test(location.pathname) ? 'artesano-admin' : 'artesano-web');
  const auth = app.auth(), db = app.database(), ref = p => db.ref(CFG.root + '/' + p);
  const api = { uid:null,
    on(p, cb, err){ const r = ref(p), f = r.on('value', s => cb(s.val()), e => err && err(e)); return () => r.off('value', f); },
    async get(p){ return (await ref(p).get()).val(); },
    set:(p, v) => ref(p).set(v), update:(p, o) => ref(p).update(o),
    async push(p, v){ const r = ref(p).push(); await r.set(v); return r.key; },
    async inc(p){ const r = ref(p), f = r.on('value', () => {}, () => {});   // se escucha para que la transacción parta del valor real
      try { await r.get(); return (await r.transaction(n => (n || 0) + 1)).snapshot.val(); } finally { r.off('value', f); } },
    async guest(){
      await new Promise(res => { const off = auth.onAuthStateChanged(() => { off(); res(); }); });
      if(!auth.currentUser) await auth.signInAnonymously();
      return api.uid = auth.currentUser.uid;
    },
    login:(e, p) => auth.signInWithEmailAndPassword(e, p), logout:() => auth.signOut(),
    onAuth(cb){ auth.onAuthStateChanged(u => { api.uid = u?.uid || null; cb(u && !u.isAnonymous ? u : null); }); },
    async token(){ return auth.currentUser ? auth.currentUser.getIdToken() : ''; } };
  return api;
})();

/* ---------- Notificaciones push ---------- */
const pushOK = () => 'serviceWorker' in navigator && 'PushManager' in self && 'Notification' in self;
const b64u = s => Uint8Array.from(atob((s + '==='.slice((s.length + 3) % 4)).replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
async function subscribePush(path){
  if(DEMO || !pushOK()) return false;
  if(await Notification.requestPermission() !== 'granted') return false;
  const reg = await navigator.serviceWorker.register('sw.js'); await navigator.serviceWorker.ready;
  const sub = await reg.pushManager.getSubscription() || await reg.pushManager.subscribe({userVisibleOnly:true, applicationServerKey:b64u(CFG.vapidPublic)});
  const hash = [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(sub.endpoint)))].slice(0, 12).map(b => b.toString(16).padStart(2, '0')).join('');
  await DB.set(`${path}/${hash}`, sub.toJSON());
  return true;
}
async function notify(body){
  if(DEMO) return;
  try { await fetch(CFG.pushUrl, {method:'POST', headers:{'Content-Type':'application/json', Authorization:'Bearer ' + await DB.token()}, body:JSON.stringify(body), keepalive:true}); } catch(e){}
}

/* ---------- Sonido (sin archivos) ---------- */
let AC;
function unlockAudio(){ try { AC ||= new (self.AudioContext || self.webkitAudioContext)(); AC.resume(); } catch(e){} }
function chime(notes = [880, 1175, 1568], vol = .35, step = .16){
  if(!AC || AC.state !== 'running') return false;
  notes.forEach((f, i) => { const o = AC.createOscillator(), g = AC.createGain(), t = AC.currentTime + i * step;
    o.type = 'triangle'; o.frequency.value = f; g.gain.setValueAtTime(.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + .02); g.gain.exponentialRampToValueAtTime(.0001, t + .5);
    o.connect(g).connect(AC.destination); o.start(t); o.stop(t + .55); });
  return true;
}
