/* Página del cliente */
let PUB = withDefaults(null), ready = false;
let cart = store.get('art-cart', []);
let myOrders = store.get('art-orders', []);     // ids de pedidos de este celular
const orderData = {};
const C = () => PUB.config;

/* ---------- Render general ---------- */
function render(){
  const c = C(); applyColors(c);
  $$('[data-t]').forEach(e => e.textContent = c[e.dataset.t] || '');
  $('#announce').textContent = c.anuncio || ''; $('#announce').hidden = !c.anuncio;
  $$('[data-logo]').forEach(i => { const src = safeURL(c.logo); if(i.getAttribute('src') !== src){ i.hidden = false; i.onerror = () => { i.hidden = true; i.parentNode.dataset.f = (c.nombre || 'A').replace(/^el /i, '')[0]; if(!i.parentNode.querySelector('span')) i.parentNode.insertAdjacentHTML('beforeend', `<span>${esc(i.parentNode.dataset.f)}</span>`); }; i.onload = () => i.parentNode.querySelector('span')?.remove(); i.src = src; } });
  const v = $('#video'), vs = safeURL(c.video);
  if(v.dataset.src !== vs){ v.dataset.src = vs; v.classList.remove('ready'); v.oncanplay = () => { v.classList.add('ready'); v.play().catch(() => {}); }; v.src = vs; }
  $('#map').href = safeURL(c.mapa); $('#call').href = 'tel:' + String(c.telefono).replace(/[^\d+]/g, ''); $('#ig').href = safeURL(c.instagram);
  renderStatus(); renderSlides(); renderMenu(); renderArma(); renderCart();
}
function renderStatus(){
  const h = hours(C()), s = $('#status'); s.textContent = h.label; s.className = 'status' + (h.open ? ' open' : '');
  const today = nowCL().getDay();
  $('#hours').innerHTML = [1,2,3,4,5,6,0].map(i => { const d = C().horarios?.[DAYS[i]] || {}; return `<tr class="${i === today ? 'today' : ''}"><td>${DAY_NAMES[i]}</td><td>${d.abierto !== false ? esc(d.desde) + ' a ' + esc(d.hasta) : 'Cerrado'}</td></tr>`; }).join('');
}

/* ---------- Carrusel ---------- */
let slide = 0;
function renderSlides(){
  const list = sorted(PUB.slides).filter(s => s.activo !== false);
  $('#carousel').hidden = !list.length;
  $('#slides').innerHTML = list.map(s => { const p = PUB.products[s.producto];
    const art = safeURL(s.foto) ? img(s.foto) : p ? picture(PUB, p) : '';
    return `<article class="slide"><div class="txt"><h3>${esc(s.titulo)}</h3><p>${esc(s.texto)}</p>${p && usable(PUB, p) ? `<button class="btn" data-pid="${esc(s.producto)}">${esc(s.boton || 'Pedir')}</button>` : ''}</div><div class="art">${art}</div></article>`; }).join('');
  $('#dots').innerHTML = list.map((_, i) => `<button data-dot="${i}" aria-label="Ver promoción ${i + 1}"></button>`).join('');
  slide = Math.min(slide, Math.max(0, list.length - 1)); goSlide(slide, false);
}
function goSlide(i, smooth = true){
  const t = $('#slides'), n = t.children.length; if(!n) return;
  slide = (i + n) % n; t.scrollTo({left:t.children[slide].offsetLeft - t.children[0].offsetLeft, behavior:smooth ? 'smooth' : 'auto'});
  $$('#dots button').forEach((d, k) => d.classList.toggle('on', k === slide));
}
$('#carousel').addEventListener('click', e => { const b = e.target.closest('[data-car],[data-dot]'); if(!b) return; goSlide(b.dataset.dot != null ? +b.dataset.dot : slide + +b.dataset.car); });
$('#slides').addEventListener('scrollend', () => { const t = $('#slides'); slide = Math.round(t.scrollLeft / (t.clientWidth + 16)); $$('#dots button').forEach((d, k) => d.classList.toggle('on', k === slide)); });
setInterval(() => { const r = $('#carousel').getBoundingClientRect(); if(!document.hidden && !$('#carousel').matches(':hover,:focus-within') && r.bottom > 0 && r.top < innerHeight && !matchMedia('(prefers-reduced-motion:reduce)').matches) goSlide(slide + 1); }, 9000);

/* ---------- Carta ---------- */
function renderMenu(){
  const cats = sorted(PUB.categories).map(c => ({...c, list:sorted(PUB.products).filter(p => p.cat === c.id && (catType(PUB, p) !== 'pizza' || sizesOf(PUB, p).length))})).filter(c => c.list.length);
  $('#tabs').innerHTML = cats.map((c, i) => `<button data-cat="${esc(c.id)}" class="${i ? '' : 'on'}">${esc(c.nombre)}</button>`).join('');
  $('#menu').innerHTML = cats.map(c => `<div class="cat" id="cat-${esc(c.id)}"><h3>${esc(c.nombre)}</h3><div class="grid">${c.list.map(p => {
    const ok = usable(PUB, p), multi = c.tipo === 'pizza' && sizesOf(PUB, p).length > 1;
    return `<button class="p${ok ? '' : ' off'}" data-pid="${esc(p.id)}" ${ok ? '' : 'disabled'}><span class="pic">${picture(PUB, p)}</span><span class="info">${p.destacado ? '<span class="tag">La más pedida</span>' : ''}<h4>${esc(p.nombre)}</h4><small>${esc(p.desc)}</small><span class="buy"><span class="price">${multi ? 'desde ' : ''}${CLP(fromPrice(PUB, p))}</span><span class="add">${ok ? 'Elegir' : 'Agotado'}</span></span></span></button>`; }).join('')}</div></div>`).join('');
  observe();
}
$('#tabs').addEventListener('click', e => { const b = e.target.closest('[data-cat]'); if(b) $('#cat-' + CSS.escape(b.dataset.cat)).scrollIntoView(); });
document.addEventListener('click', e => { const b = e.target.closest('[data-pid]'); if(b) openItem(b.dataset.pid); });

/* ---------- Personalizar un producto ---------- */
let cur = null;
function openItem(pid){
  const p = PUB.products[pid]; if(!usable(PUB, p)) return toast('Este producto no está disponible ahora');
  const pizza = catType(PUB, p) === 'pizza';
  cur = {pid, qty:1, added:[], removed:[], half:'', halfOn:false, size:pizza ? sizesOf(PUB, p)[0].id : '', option:String(p.opciones || '').split(',')[0].trim(), type:pizza ? 'pizza' : 'simple'};
  renderItem(); $('#dItem').showModal(); $('#iBody').scrollTop = 0;
}
const ingChip = (id, cls, attr, extra = '') => `<button type="button" class="chip ${cls}" ${attr}="${esc(id)}" aria-pressed="${cls === 'on' || cls === 'keep'}">${iconSVG(iconKey(id, PUB.ingredients[id]))}<span>${esc(PUB.ingredients[id].nombre)}</span>${extra}</button>`;
function renderItem(){
  const p = PUB.products[cur.pid]; if(!p) return $('#dItem').close();
  const pizza = cur.type === 'pizza', r = priceItem(PUB, cur);
  const top = $('#iBody').scrollTop;
  $('#iTitle').textContent = p.nombre;
  let h = `<div class="hero-pic">${picture(PUB, p)}${cur.half ? picture(PUB, PUB.products[cur.half]) : ''}</div><p>${esc(p.desc)}</p>`;
  if(pizza){
    const sz = sizesOf(PUB, p);
    if(sz.length > 1) h += `<h3>Tamaño</h3><div class="seg">${sz.map(s => `<button type="button" data-size="${esc(s.id)}" class="${s.id === cur.size ? 'on' : ''}">${esc(s.nombre)} ${CLP(p.precios[s.id])}<small>${esc(s.detalle)}</small></button>`).join('')}</div>`;
    const others = sorted(PUB.products).filter(q => q.id !== cur.pid && catType(PUB, q) === 'pizza' && usable(PUB, q) && +q.precios[cur.size] > 0);
    if(C().mitades.activo && others.length){
      h += `<h3>¿Cómo la quieres?</h3><div class="seg"><button type="button" data-half="0" class="${cur.halfOn ? '' : 'on'}">Entera</button><button type="button" data-half="1" class="${cur.halfOn ? 'on' : ''}">Mitad y mitad</button></div>`;
      if(cur.halfOn) h += `<label class="f">La otra mitad<select id="halfSel"><option value="" data-hide="1">Elige la segunda pizza</option>${others.map(q => `<option value="${esc(q.id)}" ${q.id === cur.half ? 'selected' : ''}>${esc(q.nombre)} (${CLP(q.precios[cur.size])})</option>`).join('')}</select><small>Se cobra ${C().mitades.regla === 'promedio' ? 'el promedio de las dos' : 'el precio de la mitad más cara'}.</small></label>`;
    }
    const base = [...new Set([...(p.ingredientes || []), ...(cur.half ? PUB.products[cur.half]?.ingredientes || [] : [])])].filter(i => PUB.ingredients[i]);
    if(base.length) h += `<h3>¿Quieres quitar algo?</h3><p class="muted">Desmarca lo que no quieres.</p><div class="opts">${base.map(i => ingChip(i, cur.removed.includes(i) ? 'no' : 'keep', 'data-rm')).join('')}</div>`;
    const extra = sorted(PUB.ingredients).filter(g => g.disponible !== false);
    h += `<h3>¿Agregar o cambiar algo?</h3><p class="muted">Si quitas uno y pones otro, solo pagas la diferencia.</p><div class="opts">${extra.map(g => ingChip(g.id, cur.added.includes(g.id) ? 'on' : '', 'data-add', ` <small>+${CLP(g.precios?.[cur.size])}</small>`)).join('')}</div>`;
  } else {
    const opts = String(p.opciones || '').split(',').map(s => s.trim()).filter(Boolean);
    if(opts.length) h += `<h3>Elige una opción</h3><div class="seg">${opts.map(o => `<button type="button" data-opt="${esc(o)}" class="${o === cur.option ? 'on' : ''}">${esc(o)}</button>`).join('')}</div>`;
  }
  h += `<h3>Cantidad</h3><div class="qty"><button type="button" data-q="-1" aria-label="Menos">−</button><span>${cur.qty}</span><button type="button" data-q="1" aria-label="Más">+</button></div>`;
  $('#iBody').innerHTML = h; $('#iBody').scrollTop = top;
  const need = cur.halfOn && !cur.half;
  $('#iAdd').disabled = !r || need;
  $('#iAdd').textContent = need ? 'Elige la segunda mitad' : r ? `Agregar al pedido · ${CLP(r.unit * cur.qty)}` : 'No disponible';
}
const toggle = (a, v) => a.includes(v) ? a.filter(x => x !== v) : [...a, v];
$('#iBody').addEventListener('click', e => {
  const b = e.target.closest('button'); if(!b) return; const d = b.dataset;
  if(d.size){ cur.size = d.size; if(cur.half && !(+PUB.products[cur.half].precios[d.size] > 0)) cur.half = ''; }
  else if(d.half != null){ cur.halfOn = d.half === '1'; if(!cur.halfOn){ cur.half = ''; cur.removed = cur.removed.filter(i => PUB.products[cur.pid].ingredientes?.includes(i)); } }
  else if(d.rm) cur.removed = toggle(cur.removed, d.rm);
  else if(d.add) cur.added = toggle(cur.added, d.add);
  else if(d.opt) cur.option = d.opt;
  else if(d.q) cur.qty = Math.min(20, Math.max(1, cur.qty + +d.q));
  renderItem();
});
$('#iBody').addEventListener('change', e => { if(e.target.id === 'halfSel'){ cur.half = e.target.value; renderItem(); } });
$('#iAdd').onclick = () => { const {qty, halfOn, ...spec} = cur, from = $('#iAdd').getBoundingClientRect(); $('#dItem').close(); addToCart(spec, qty, from); };

/* ---------- Arma tu pizza ---------- */
const mine = {type:'custom', size:'', added:[]};
function renderArma(){
  const a = C().arma, sz = C().sizes.filter(s => +a.base?.[s.id] > 0);
  $$('[data-arma]').forEach(e => e.hidden = !(a.activo && sz.length));
  if(!a.activo || !sz.length) return;
  if(!sz.some(s => s.id === mine.size)) mine.size = sz[0].id;
  mine.added = mine.added.filter(i => PUB.ingredients[i] && PUB.ingredients[i].disponible !== false);
  $('#armaTitle').textContent = a.titulo; $('#armaText').textContent = a.texto;
  $('#armaSizes').innerHTML = sz.map(s => `<button data-asize="${esc(s.id)}" class="${s.id === mine.size ? 'on' : ''}">${esc(s.nombre)} ${CLP(a.base[s.id])}<small>${esc(s.detalle)}</small></button>`).join('');
  $('#armaIngs').innerHTML = sorted(PUB.ingredients).filter(g => g.disponible !== false).map(g => ingChip(g.id, mine.added.includes(g.id) ? 'on' : '', 'data-ai', ` <small>+${CLP(g.precios?.[mine.size])}</small>`)).join('');
  const r = priceItem(PUB, mine), row = (t, v, i = '') => `<li><span>${i}${esc(t)}</span><span>${CLP(v)}</span></li>`;
  $('#armaList').innerHTML = row('Base con salsa de tomate', a.base[mine.size]) + mine.added.map(i => row(PUB.ingredients[i].nombre, PUB.ingredients[i].precios?.[mine.size], iconSVG(iconKey(i, PUB.ingredients[i])))).join('') + row('Total', r?.unit);
  $('#armaAdd').textContent = 'Agregar al pedido';
}
$('#arma').addEventListener('click', e => {
  const b = e.target.closest('button'); if(!b) return;
  if(b.dataset.asize) mine.size = b.dataset.asize;
  else if(b.dataset.ai){
    if(!mine.added.includes(b.dataset.ai) && mine.added.length >= C().arma.max) return toast(`Puedes elegir hasta ${C().arma.max} ingredientes`);
    mine.added = toggle(mine.added, b.dataset.ai);
  } else if(b.id === 'armaAdd'){ addToCart({...mine, added:[...mine.added]}, 1, b.getBoundingClientRect()); mine.added = []; }
  renderArma();
});

/* ---------- Carrito ---------- */
function addToCart(spec, qty, from){
  const key = JSON.stringify(spec), f = cart.find(i => i.key === key);
  f ? f.qty += qty : cart.push({key, spec, qty});
  renderCart();
  swarm(from, spec);
}
const cartLines = () => cart.map(i => ({...i, r:priceItem(PUB, i.spec)}));
const total = () => cartLines().reduce((s, i) => s + (i.r ? i.r.unit * i.qty : 0), 0);
function renderCart(){
  store.set('art-cart', cart);
  const lines = cartLines(), n = cart.reduce((s, i) => s + i.qty, 0);
  $('#count').textContent = n;
  $('#cartbar').hidden = !n; $('#cartbar').textContent = `Ver mi pedido · ${CLP(total())}`;
  $('#cartItems').innerHTML = lines.length ? lines.map((i, k) => `<div class="line">${thumb(PUB, i.spec)}<b>${i.r ? esc(i.r.title) : 'Producto ya no disponible'}</b><b>${i.r ? CLP(i.r.unit * i.qty) : ''}</b>${i.r?.lines.length ? `<small>${i.r.lines.map(esc).join('<br>')}</small>` : ''}<div class="qty"><button data-c="${k}" data-d="-1" aria-label="Quitar uno">−</button><span>${i.qty}</span><button data-c="${k}" data-d="1" aria-label="Agregar uno">+</button></div></div>`).join('') : '<p class="note">Tu pedido está vacío. Elige algo de la carta.</p>';
  $('#orderForm').hidden = !n;
  const h = hours(C()), f = $('#orderForm').elements, prevW = f.when.value, prevP = f.pay.value;
  f.when.innerHTML = (h.asap ? `<option value="ya">Lo antes posible</option>` : '') + h.slots.map(t => `<option value="${t}" data-short="${t}">Hoy a las ${t}</option>`).join('');
  f.pay.innerHTML = String(C().pagos).split(',').map(s => `<option>${esc(s.trim())}</option>`).join('');
  if([...f.when.options].some(o => o.value === prevW)) f.when.value = prevW;
  if([...f.pay.options].some(o => o.value === prevP)) f.pay.value = prevP;
  $('#total').textContent = CLP(total());
  $('#closedMsg').hidden = h.can; $('#closedMsg').textContent = `${h.label}. No estamos recibiendo pedidos en este momento.`;
  $('#send').disabled = !n || !h.can || lines.some(i => !i.r);
  if(!sending) $('#send').textContent = h.can ? 'Enviar pedido' : 'Cerrado: no se puede pedir ahora';
  if(!n) $('#sendErr').hidden = true;
}
$('#cartItems').addEventListener('click', e => { const b = e.target.closest('[data-c]'); if(!b) return; const i = cart[+b.dataset.c]; i.qty += +b.dataset.d; if(i.qty < 1) cart.splice(+b.dataset.c, 1); renderCart(); });
const openCart = () => { const me = store.get('art-me', {}), f = $('#orderForm').elements; f.name.value ||= me.name || ''; f.phone.value ||= me.phone || ''; renderCart(); $('#dCart').showModal(); };
$('#openCart').onclick = $('#cartbar').onclick = openCart;

/* ---------- Enviar pedido ---------- */
let sending = false;
$('#orderForm').addEventListener('input', e => e.target.classList.remove('bad'));
$('#send').onclick = async () => {
  if(sending) return;
  unlockAudio();
  const f = $('#orderForm').elements, name = f.name.value.trim(), phone = f.phone.value.trim();
  const badN = name.length < 2, badP = phone.replace(/\D/g, '').length < 8;
  f.name.classList.toggle('bad', badN); f.phone.classList.toggle('bad', badP);
  if(badN || badP){ (badN ? f.name : f.phone).focus(); return toast(badN ? 'Escribe tu nombre' : 'Escribe un teléfono de 8 o 9 números'); }
  renderCart(); if($('#send').disabled) return;
  if(!DB) return toast('No hay conexión. Revisa tu internet e inténtalo otra vez.');
  sending = true; $('#send').textContent = 'Enviando…'; $('#sendErr').hidden = true;
  let step = 'ingreso';
  try {
    const uid = await DB.guest(); step = 'número';
    const num = await DB.inc('counter').catch(err => { console.warn(err); return Date.now() % 10000; }); step = 'pedido';
    const items = cartLines().map(i => ({spec:i.spec, qty:i.qty, title:i.r.title, lines:i.r.lines, unit:i.r.unit}));
    const order = {uid, num, createdAt:Date.now(), name, phone, when:f.when.value, pay:f.pay.value, notes:f.notes.value.trim(), items, total:total(), status:'recibido'};
    const id = await DB.push('orders', order);
    store.set('art-me', {name, phone});
    myOrders = [...myOrders, id].slice(-5); store.set('art-orders', myOrders);
    cart = []; f.notes.value = ''; renderCart(); $('#dCart').close(); listen();
    orderData[id] = order; watchOrder(id); openTrack(id); explode(); chime([523, 659, 784, 1047]);
    notify({type:'order', id});
  } catch(e){ console.error(e); const box = $('#sendErr'); box.hidden = false; box.textContent = `No se pudo enviar tu pedido. Llámanos al ${C().telefono}. (Error en ${step}: ${e.code || e.message})`; box.scrollIntoView({block:'nearest'}); }
  sending = false; $('#send').textContent = 'Enviar pedido';
};

/* ---------- Seguimiento ---------- */
let tracking = null; const watched = new Set();
function watchOrder(id){
  if(watched.has(id) || !DB) return; watched.add(id);
  DB.on('orders/' + id, o => {
    if(!o) return;
    const prev = orderData[id]?.status; orderData[id] = o;
    if(prev && prev !== o.status){ chime(o.status === 'listo' ? [784, 1047, 1319, 1568] : [660, 880]); navigator.vibrate?.([200, 100, 200]); toast(STATUS[o.status]?.t || ''); }
    renderTrack();
  });
}
const activeOrders = () => myOrders.filter(id => { const o = orderData[id]; return o && Date.now() - o.createdAt < 12 * 36e5 && !['entregado','rechazado'].includes(o.status); });
function renderTrack(){
  const act = activeOrders(), strip = $('#trackStrip');
  strip.hidden = !act.length;
  if(act.length){ const o = orderData[act.at(-1)]; strip.textContent = `Pedido N° ${o.num}: ${STATUS[o.status].t}. Toca para ver`; strip.dataset.id = act.at(-1); }
  const o = orderData[tracking]; if(!o) return;
  const i = FLOWST.indexOf(o.status), rej = o.status === 'rechazado', ios = isIOS();
  let alerts;
  if(['listo','entregado','rechazado'].includes(o.status)) alerts = '';
  else if(ios || !pushOK()) alerts = '<p class="note">Deja esta página abierta o vuelve cuando quieras: el estado se actualiza solo.</p>';
  else if(Notification.permission === 'granted') alerts = '<p class="note">Te avisaremos en tu celular cuando cambie el estado.</p>';
  else if(Notification.permission === 'denied') alerts = '<p class="note">Los avisos están bloqueados. Puedes seguir el estado en esta pantalla.</p>';
  else alerts = '<button class="btn wide green" id="wantPush">Avisarme cuando esté listo</button>';
  $('#tTitle').textContent = o.status === 'recibido' ? '¡Pedido enviado!' : 'Tu pedido';
  $('#tBody').innerHTML = `<p class="num">N° ${esc(o.num)}</p>${o.eta && i > 0 && i < 3 ? `<p class="note"><b>Hora estimada: ${esc(o.eta)}</b></p>` : ''}
    ${rej ? `<p class="warn">${STATUS.rechazado.t}. ${esc(o.reason || STATUS.rechazado.s)}</p>` : `<ol class="tracker">${FLOWST.slice(0, 4).map((s, k) => `<li class="${k < i || o.status === 'entregado' ? 'done' : k === i ? 'now' : ''}"><b>${STATUS[s].t}</b>${k === i ? STATUS[s].s : ''}</li>`).join('')}</ol>`}
    ${alerts}
    <div class="note">${o.items.map(it => `<div class="done-line">${thumb(PUB, it.spec)}<div><b>${esc(it.qty)} × ${esc(it.title)}</b>${it.lines ? `<br><small>${Object.values(it.lines).map(esc).join('<br>')}</small>` : ''}</div></div>`).join('')}Total: <b>${CLP(o.total)}</b> · ${esc(o.pay)}<br>Retiro: ${o.when === 'ya' ? 'lo antes posible' : 'hoy a las ' + esc(o.when)}<br>${esc(C().direccion)}</div>
    <button class="btn alt wide" id="askOwner">Tengo una duda sobre mi pedido</button>`;
}
function openTrack(id){ tracking = id; renderTrack(); if(!$('#dTrack').open) $('#dTrack').showModal(); }
$('#trackStrip').onclick = e => openTrack(e.currentTarget.dataset.id);
$('#tBody').addEventListener('click', async e => {
  if(e.target.id === 'wantPush'){ try { const ok = await subscribePush('push/customers/' + DB.uid); toast(ok ? 'Listo, te avisaremos' : 'No se activaron los avisos'); } catch(err){ toast('No se pudieron activar los avisos'); } renderTrack(); }
  if(e.target.id === 'askOwner'){ $('#dTrack').close(); openChat(true); }
});

/* ---------- Ingredientes en movimiento ---------- */
const calm = () => matchMedia('(prefers-reduced-motion:reduce)').matches;
const rand = (a, b) => a + Math.random() * (b - a);
let layerTimer, coachTimer;
function layer(ms){
  const l = $('#boom');
  try { if(l.matches(':popover-open')) l.hidePopover(); l.showPopover(); } catch(e){}
  clearTimeout(layerTimer); layerTimer = setTimeout(() => { l.replaceChildren(); try { l.hidePopover(); } catch(e){} }, ms);
  return l;
}
function flyer(l, key, size){ const e = document.createElement('span'); e.className = 'fly'; e.style.width = e.style.height = size + 'px'; e.innerHTML = iconSVG(key); l.append(e); return e; }
function keysFor(spec){
  const p = PUB.products[spec?.pid], ids = [...(spec?.added || []), ...(p?.ingredientes || [])].filter(i => !(spec?.removed || []).includes(i));
  const keys = [...new Set(ids.map(i => iconKey(i, PUB.ingredients[i])))];
  return keys.length ? keys : ['tomate', 'mozzarella', 'hoja', 'pepperoni', 'aceituna'];
}
/* Enjambre de ingredientes que vuela desde el botón tocado hasta "Mi pedido" */
function swarm(from, spec){
  if(!from || C().celebracion === false || calm() || !document.body.animate) return coach();
  const to = $('#openCart').getBoundingClientRect(), keys = keysFor(spec), l = layer(1900);
  const x0 = from.left + from.width / 2, y0 = from.top + from.height / 2, x1 = to.left + to.width / 2, y1 = to.top + to.height / 2;
  for(let n = 0; n < 26; n++){
    const size = rand(22, 36), e = flyer(l, keys[n % keys.length], size);
    const sx = x0 + rand(-from.width / 3, from.width / 3), sy = y0 + rand(-20, 20), cx = (sx + x1) / 2 + rand(-170, 170), cy = Math.min(sy, y1 + 220) + rand(-130, 90);
    const wave = rand(8, 26), ph = rand(0, 6.28), spin = rand(-220, 220);
    const frames = Array.from({length:19}, (_, k) => { const t = k / 18, u = 1 - t, buzz = Math.sin(t * 15 + ph) * wave * u;
      const x = u * u * sx + 2 * u * t * cx + t * t * x1 + buzz, y = u * u * sy + 2 * u * t * cy + t * t * y1 + Math.cos(t * 13 + ph) * wave * u * .7;
      return {transform:`translate(${x - size / 2}px,${y - size / 2}px) rotate(${spin * t}deg) scale(${t < .12 ? .4 + t * 5 : t > .75 ? 1 - (t - .75) * 2.6 : 1})`, opacity:t > .96 ? 0 : 1}; });
    e.animate(frames, {duration:rand(850, 1150), delay:n * 18, easing:'cubic-bezier(.45,.05,.4,1)', fill:'both'});
  }
  setTimeout(coach, 1150);
}
/* Señala dónde quedó el pedido */
function coach(){
  const btn = $('#openCart'); $('.coach')?.remove(); clearTimeout(coachTimer);
  btn.classList.remove('here'); void btn.offsetWidth; btn.classList.add('here');
  const r = btn.getBoundingClientRect(), c = document.createElement('button');
  c.className = 'coach'; c.textContent = 'Lo guardamos aquí. Toca “Mi pedido” para terminar.';
  document.body.append(c);
  const left = Math.max(8, Math.min(innerWidth - c.offsetWidth - 8, r.right - c.offsetWidth));
  c.style.top = r.bottom + 12 + 'px'; c.style.left = left + 'px';
  c.style.setProperty('--arrow', Math.max(8, left + c.offsetWidth - (r.left + r.width / 2) - 8) + 'px');
  const end = () => { c.remove(); btn.classList.remove('here'); };
  c.onclick = () => { end(); openCart(); };
  coachTimer = setTimeout(end, 5000);
}
/* Explosión al confirmar el pedido */
function explode(){
  if(C().celebracion === false || calm() || !document.body.animate) return;
  const l = layer(1900), keys = ['pepperoni', 'hoja', 'tomate', 'aceituna', 'mozzarella', 'champinon', 'pimenton', 'choclo'], cx = innerWidth / 2, cy = innerHeight * .42;
  for(let n = 0; n < 60; n++){
    const size = rand(24, 40), e = flyer(l, keys[n % keys.length], size), a = rand(0, 6.28), d = rand(90, Math.max(innerWidth, innerHeight) * .55), spin = rand(-260, 260);
    const at = (k, fall) => `translate(${cx + Math.cos(a) * d * k - size / 2}px,${cy + Math.sin(a) * d * k + fall - size / 2}px) rotate(${spin * k}deg)`;
    e.animate([{transform:at(0, 0), opacity:1}, {transform:at(.85, 0), opacity:1, offset:.45}, {transform:at(1, 130), opacity:0}], {duration:rand(1200, 1700), easing:'cubic-bezier(.15,.7,.4,1)', fill:'both'});
  }
}

/* ---------- Animaciones y detalles ---------- */
const io = new IntersectionObserver(es => es.forEach(e => { if(e.isIntersecting){ e.target.classList.add('in'); io.unobserve(e.target); } }), {threshold:.08});
const observe = () => $$('.rv:not(.in)').forEach(e => io.observe(e));
addEventListener('scroll', () => { const cats = $$('.cat'); const c = [...cats].reverse().find(x => x.getBoundingClientRect().top < innerHeight * .4) || cats[0]; if(!c) return;
  $$('#tabs button').forEach(b => { const on = 'cat-' + b.dataset.cat === c.id; if(on && !b.classList.contains('on')) b.parentNode.scrollTo({left:b.offsetLeft - 60, behavior:'smooth'}); b.classList.toggle('on', on); }); }, {passive:true});
$$('dialog').forEach(d => d.addEventListener('click', e => { if(e.target === d || e.target.closest('[data-close]')) d.close(); }));
const big = on => { document.documentElement.classList.toggle('big', on); $('#bigText').setAttribute('aria-pressed', on); store.set('art-big', on); };
$('#bigText').onclick = () => big(!document.documentElement.classList.contains('big')); big(store.get('art-big', false));
addEventListener('pointerdown', unlockAudio, {once:true});
$$('.steps, .local > div, .title, .carousel').forEach(e => e.classList.add('rv'));

/* ---------- Inicio ---------- */
function update(pub){ PUB = withDefaults(pub); ready = true; render(); if($('#dItem').open) renderItem(); renderTrack(); observe(); }
render(); observe();
if(DB){
  DB.on('public', update, () => toast('No pudimos cargar la carta actualizada'));
  if(myOrders.length) DB.guest().then(() => myOrders.forEach(watchOrder)).catch(() => {});
} else toast('Sin conexión. Recarga la página para pedir.');
setInterval(() => { renderStatus(); if(!$('#dCart').open) renderCart(); }, 60000);
