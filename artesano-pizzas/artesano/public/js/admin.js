/* Panel de administración */
let PUB = withDefaults(null), ORDERS = {}, CHATS = {}, view = 'orders', chatId = '', thread = [], unsubThread = null, started = false;
const unsubs = [];

/* ---------- Acceso ---------- */
$('#login').onsubmit = async e => {
  e.preventDefault(); unlockAudio(); $('#loginErr').textContent = '';
  if(!DB) return $('#loginErr').textContent = 'Sin conexión con el servidor. Recarga la página.';
  try { await DB.login(e.target.email.value.trim(), e.target.pass.value); }
  catch(err){ $('#loginErr').textContent = /network/i.test(err.code) ? 'Revisa tu internet.' : 'Correo o contraseña incorrectos.'; }
};
$('#logout').onclick = () => DB.logout().then(() => location.reload());
DB?.onAuth(async user => {
  if(!user){ $('#login').hidden = false; $('#app').hidden = true; return; }
  if(started) return;
  try {
    if(!DEMO && !CFG.adminUids.includes(user.uid) && !(await DB.get('admins/' + user.uid))){ await DB.logout(); return $('#loginErr').textContent = `Esta cuenta no es administradora. Agrega su UID en Firebase: ${CFG.root}/admins/${user.uid} = true`; }
    if(!(await DB.get('public/config'))) await DB.set('public', self.ART_SEED);      // primera vez: carga la carta
  } catch(err){ console.error(err); return $('#loginErr').textContent = 'No se pudo abrir el panel. Revisa las reglas de Firebase (ver LEEME).'; }
  started = true; $('#login').hidden = true; $('#app').hidden = false;
  unsubs.push(DB.on('public', v => { PUB = withDefaults(v); applyColors(PUB.config); $('#estado').value = PUB.config.estado; if(!['orders','chats','settings'].includes(view)) show(); }));
  let first = true;
  unsubs.push(DB.on('orders', v => {
    const next = v || {}, fresh = Object.keys(next).filter(id => !ORDERS[id] && next[id].status === 'recibido');
    ORDERS = next; badges();
    if(!first && fresh.length){ ring(); if(view !== 'orders') toast('¡Llegó un pedido nuevo!'); }
    first = false; if(view === 'orders') show();
  }));
  let firstC = true, seen = {};
  unsubs.push(DB.on('chats', v => {
    CHATS = v || {};
    const fresh = Object.entries(CHATS).some(([id, c]) => c.meta?.unread && c.meta.lastAt !== seen[id]);
    Object.entries(CHATS).forEach(([id, c]) => seen[id] = c.meta?.lastAt);
    if(!firstC && fresh) chime([988, 1319, 988], .5);
    firstC = false;
    if(view === 'chats' && CHATS[chatId]?.meta?.unread && !document.hidden) DB.update(`chats/${chatId}/meta`, {unread:false});
    badges(); if(view === 'chats') show();
  }));
  show(); autoSound();
});

/* ---------- Sonido y avisos ---------- */
let wake;
const ring = () => { chime([880, 1175, 1568, 880, 1175, 1568], .6, .18); navigator.vibrate?.([300, 100, 300]); };
const pending = () => Object.values(ORDERS).filter(o => o.status === 'recibido').length;
setInterval(() => { const n = pending(); if(n){ ring(); document.title = document.title.startsWith('(') ? 'Panel · El Artesano' : `(${n}) Pedido nuevo`; } else document.title = 'Panel · El Artesano'; }, 3500);
async function enableSound(){
  unlockAudio(); await new Promise(r => setTimeout(r, 100));
  chime();
  try { wake = await navigator.wakeLock?.request('screen'); } catch(e){}
  let msg = 'Sonido activado.';
  try {
    if(await subscribePush('push/admin')) msg = 'Sonido y notificaciones activados.';
    else if(!DEMO) msg = isIOS() ? 'Sonido activado. Para notificaciones en iPhone: Compartir → Agregar a inicio, y abre el panel desde ese ícono.' : 'Sonido activado. Las notificaciones están bloqueadas en este navegador.';
  } catch(e){ console.error(e); msg = 'Sonido activado. No se pudieron activar las notificaciones.'; }
  $('#soundBar').hidden = true; toast(msg);
}
const autoSound = () => { $('#soundBar').hidden = false; };
$('#soundBar').onclick = enableSound;
addEventListener('pointerdown', unlockAudio);
document.addEventListener('visibilitychange', async () => { if(!document.hidden){ unlockAudio(); try { if(wake) wake = await navigator.wakeLock.request('screen'); } catch(e){} } });
navigator.serviceWorker?.addEventListener('message', e => { if(e.data?.push && pending()) ring(); });

function badges(){
  const set = (k, n) => { const e = $(`[data-n=${k}]`); e.textContent = n; e.hidden = !n; };
  set('orders', pending()); set('chats', Object.values(CHATS).filter(c => c.meta?.unread).length);
}
$('#nav').onclick = e => { const b = e.target.closest('[data-v]'); if(!b) return; view = b.dataset.v; $$('#nav button').forEach(x => x.classList.toggle('on', x === b)); $('#view').innerHTML = ''; show(); };
$('#estado').onchange = e => save(() => DB.set('public/config/estado', e.target.value), 'Estado del local actualizado');
async function save(fn, ok){ try { await fn(); toast(ok); return true; } catch(e){ console.error(e); toast('No se pudo guardar. Revisa la conexión.'); return false; } }
function ask(msg, {input = false, ok = 'Confirmar', value = ''} = {}){
  return new Promise(res => {
    const d = $('#dAsk'), i = $('#askInput'); $('#askMsg').textContent = msg; $('#askOk').textContent = ok; i.hidden = !input; i.value = value;
    let out = null;
    d.onclick = e => { const b = e.target.closest('[data-r]'); if(b){ out = b.dataset.r === '1' ? (input ? i.value.trim() : true) : null; d.close(); } };
    d.onclose = () => res(out); d.showModal();
  });
}
const show = () => VIEWS[view]();

/* ---------- Pedidos ---------- */
/* Recalcula el precio con la carta actual para avisar si no coincide */
function mismatch(o){ let t = 0; for(const it of o.items){ const r = it.spec && priceItem(PUB, {...it.spec, added:it.spec.added || [], removed:it.spec.removed || []}); if(!r) return 0; t += r.unit * it.qty; } return t !== o.total ? t : 0; }
function orderCard(id, o){
  const i = FLOWST.indexOf(o.status), next = FLOWST[i + 1], ago = Math.max(0, Math.round((Date.now() - o.createdAt) / 60000)), m = o.status === 'recibido' && mismatch(o);
  return `<article class="order ${o.status === 'recibido' ? 'new' : ''}" data-id="${esc(id)}">
    <header><b>N° ${esc(o.num)}</b><span>hace ${ago} min</span></header>
    <p><b>${esc(o.name)}</b> · <a href="tel:${esc(String(o.phone).replace(/[^\d+]/g, ''))}">${esc(o.phone)}</a></p>
    <p>Retira: <b>${o.when === 'ya' ? 'lo antes posible' : 'a las ' + esc(o.when)}</b>${o.eta ? ` (estimado ${esc(o.eta)})` : ''}</p>
    <ul>${Object.values(o.items).map(it => `<li>${thumb(PUB, it.spec)}<div><b>${esc(it.qty)} × ${esc(it.title)}</b>${it.lines ? `<small>${Object.values(it.lines).map(esc).join('<br>')}</small>` : ''}</div></li>`).join('')}</ul>
    ${o.notes ? `<p class="note">“${esc(o.notes)}”</p>` : ''}
    <p>Total <b>${CLP(o.total)}</b> · ${esc(o.pay)}</p>
    ${m ? `<p class="note"><b>Ojo: con la carta actual son ${CLP(m)}. Revisa antes de aceptar.</b></p>` : ''}
    <div class="actions">${next ? `<button class="btn green" data-to="${next}">${STATUS[next].btn}</button>` : ''}${o.status === 'recibido' ? '<button class="btn alt" data-to="rechazado">Rechazar</button>' : ''}<button class="btn alt sm" data-chat="${esc(o.uid)}">Chat</button></div></article>`;
}
const day = t => new Date(t).toLocaleDateString('es-CL', {timeZone:'America/Santiago'});
const VIEWS = {
  orders(){
    const all = Object.entries(ORDERS).sort((a, b) => a[1].createdAt - b[1].createdAt), today = day(Date.now());
    const live = all.filter(([, o]) => !['entregado','rechazado'].includes(o.status));
    const done = all.filter(([, o]) => day(o.createdAt) === today && ['entregado','rechazado'].includes(o.status)).reverse();
    const sold = all.filter(([, o]) => day(o.createdAt) === today && o.status !== 'rechazado');
    const cols = [['recibido','Nuevos'],['preparando','Preparando'],['horno','En el horno'],['listo','Listos']];
    $('#view').innerHTML = `<div class="stats"><span><b>${sold.length}</b>pedidos hoy</span><span><b>${CLP(sold.reduce((s, [, o]) => s + o.total, 0))}</b>vendido hoy</span></div>
      <div class="board">${cols.map(([s, t]) => { const l = live.filter(([, o]) => o.status === s); return `<section class="col" data-s="${s}"><h3>${t} (${l.length})</h3>${l.map(([id, o]) => orderCard(id, o)).join('') || '<p class="empty">Sin pedidos.</p>'}</section>`; }).join('')}</div>
      <details><summary><b>Entregados y rechazados de hoy (${done.length})</b></summary><div class="cards">${done.map(([id, o]) => `<article class="order"><header><b>N° ${esc(o.num)}</b><span>${STATUS[o.status].t}</span></header><p>${esc(o.name)} · ${CLP(o.total)}</p></article>`).join('')}</div></details>`;
  },
  chats(){
    const list = Object.entries(CHATS).filter(([, c]) => c.meta).sort((a, b) => b[1].meta.lastAt - a[1].meta.lastAt);
    const draft = $('#reply')?.value || '', focus = document.activeElement?.id === 'reply';
    const m = CHATS[chatId]?.meta;
    $('#view').innerHTML = `<div class="chatwrap"><div class="clist">${list.map(([id, c]) => `<button data-open="${esc(id)}" class="${id === chatId ? 'on' : ''} ${c.meta.unread ? 'unread' : ''}">${esc(c.meta.name)}<small>${esc(c.meta.lastText)}</small></button>`).join('') || '<p class="empty">Todavía no hay conversaciones.</p>'}</div>
      <div class="thread">${chatId ? `<header><b>${esc(m?.name || 'Cliente')}</b>${m?.phone ? `<a href="tel:${esc(m.phone.replace(/[^\d+]/g, ''))}">${esc(m.phone)}</a>` : ''}</header>
      <div class="msgs">${thread.map(x => `<div class="m ${x.from === 'a' ? 'me' : ''}">${esc(x.text)}<small>${new Date(x.at).toLocaleString('es-CL', {day:'2-digit', month:'2-digit', hour:'2-digit', minute:'2-digit'})}</small></div>`).join('')}</div>
      <form id="replyForm"><input id="reply" maxlength="600" placeholder="Escribe tu respuesta" autocomplete="off"><button class="btn green">Enviar</button></form>` : '<p class="empty" style="padding:1rem">Elige una conversación.</p>'}</div></div>`;
    if($('#reply')){ $('#reply').value = draft; if(focus) $('#reply').focus(); $('.msgs').scrollTop = 1e9; }
  },
  products(){
    const cats = sorted(PUB.categories);
    $('#view').innerHTML = `${PUB.config.preciosRevisados ? '' : '<div class="alert">Los precios de los ingredientes y de “Arma tu pizza” son de ejemplo. Revísalos en Ingredientes y Ajustes. <button class="btn sm" data-reviewed>Ya los revisé</button></div>'}
    <div class="head"><h2 class="h">Carta</h2><div><button class="btn" data-new="products">+ Producto</button> <button class="btn alt" data-new="categories">+ Categoría</button></div></div>
    ${cats.map(c => `<div class="head"><h3>${esc(c.nombre)}</h3><button class="btn sm alt" data-edit="categories" data-id="${esc(c.id)}">Editar categoría</button></div><div class="cards">${sorted(PUB.products).filter(p => p.cat === c.id).map(p => card('products', p,
      picture(PUB, p), c.tipo === 'pizza' ? PUB.config.sizes.filter(s => +p.precios?.[s.id] > 0).map(s => `${s.nombre} ${CLP(p.precios[s.id])}`).join(' · ') || 'Sin precio: no se muestra' : CLP(p.precio), 'disponible')).join('') || '<p class="empty">Categoría vacía.</p>'}</div>`).join('')}`;
  },
  ingredients(){ simple('ingredients', 'Ingredientes', '+ Ingrediente', g => card('ingredients', g, iconSVG(iconKey(g.id, g)), PUB.config.sizes.map(s => `${s.nombre} +${CLP(g.precios?.[s.id])}`).join(' · '), 'disponible')); },
  slides(){ simple('slides', 'Carrusel de promociones', '+ Diapositiva', s => card('slides', {...s, nombre:s.titulo}, safeURL(s.foto) ? img(s.foto) : PUB.products[s.producto] ? picture(PUB, PUB.products[s.producto]) : '', s.texto, 'activo')); },
  faqs(){ simple('faqs', 'Preguntas del asistente', '+ Pregunta', f => card('faqs', {...f, nombre:f.q}, '', f.a)); },
  settings(){ renderSettings(); }
};
function card(col, o, pic, info, flag){
  const on = !flag || o[flag] !== false;
  return `<article class="card ${on ? '' : 'off'} ${pic ? '' : 'nopic'}">${pic ? `<span class="pic">${pic}</span>` : ''}<div><b>${esc(o.nombre)}</b><small>${esc(info)}</small></div>
    <div class="actions">${flag ? `<button class="btn sm ${on ? 'green' : 'alt'}" data-flag="${flag}" data-col="${col}" data-id="${esc(o.id)}">${flag === 'activo' ? (on ? 'Visible' : 'Oculto') : (on ? 'Disponible' : 'Agotado')}</button>` : ''}
    <button class="btn sm alt" data-edit="${col}" data-id="${esc(o.id)}">Editar</button><button class="btn sm alt" data-del="${col}" data-id="${esc(o.id)}">Eliminar</button></div></article>`;
}
function simple(col, title, add, fn){ $('#view').innerHTML = `<div class="head"><h2 class="h">${title}</h2><button class="btn" data-new="${col}">${add}</button></div><div class="cards">${sorted(PUB[col]).map(fn).join('') || '<p class="empty">Aún no hay nada aquí.</p>'}</div>`; }

/* ---------- Clics ---------- */
$('#view').addEventListener('click', async e => {
  const b = e.target.closest('button'); if(!b) return; const d = b.dataset;
  if(d.to){
    const id = b.closest('.order').dataset.id, o = ORDERS[id], patch = {status:d.to, updatedAt:Date.now()};
    if(d.to === 'rechazado'){ const why = await ask(`¿Rechazar el pedido N° ${o.num}? Escribe el motivo, el cliente lo verá.`, {input:true, ok:'Rechazar', value:'Sin stock de un ingrediente.'}); if(why === null) return; patch.reason = why; }
    if(d.to === 'preparando'){
      const min = await ask(`Aceptar pedido N° ${o.num}. ¿En cuántos minutos estará listo?`, {input:true, ok:'Aceptar', value:String(PUB.config.prep)}); if(min === null) return;
      const n = nowCL(); patch.eta = o.when !== 'ya' ? o.when : hhmm(n.getHours() * 60 + n.getMinutes() + (+min || PUB.config.prep));
    }
    b.disabled = true;
    if(await save(() => DB.update('orders/' + id, patch), `Pedido ${o.num}: ${STATUS[d.to].t}`)) notify({type:'status', id});
  }
  else if(d.chat) openThread(d.chat, true);
  else if(d.open) openThread(d.open);
  else if(d.new) editor(d.new);
  else if(d.edit) editor(d.edit, d.id);
  else if(d.flag) save(() => DB.set(`public/${d.col}/${d.id}/${d.flag}`, PUB[d.col][d.id][d.flag] === false), 'Actualizado');
  else if(d.del){
    const o = PUB[d.del][d.id], name = o.nombre || o.titulo || o.q;
    if(await ask(`¿Eliminar “${name}”? No se puede deshacer.`, {ok:'Eliminar'})) save(() => DB.set(`public/${d.del}/${d.id}`, null), 'Eliminado');
  }
  else if('reviewed' in d) save(() => DB.set('public/config/preciosRevisados', true), 'Listo');
});
function openThread(uid, jump){
  chatId = uid; thread = [];
  if(jump){ view = 'chats'; $$('#nav button').forEach(x => x.classList.toggle('on', x.dataset.v === 'chats')); $('#view').innerHTML = ''; }
  unsubThread?.();
  unsubThread = DB.on(`chats/${uid}/msgs`, v => { thread = Object.values(v || {}).sort((a, b) => a.at - b.at); if(view === 'chats') show(); if(CHATS[uid]?.meta?.unread && !document.hidden) DB.update(`chats/${uid}/meta`, {unread:false}); });
  show();
}
$('#view').addEventListener('submit', async e => {
  if(e.target.id !== 'replyForm') return; e.preventDefault();
  const i = $('#reply'), text = i.value.trim(); if(!text) return; i.value = '';
  const ok = await save(async () => {
    await DB.push(`chats/${chatId}/msgs`, {from:'a', text, at:Date.now()});
    await DB.update(`chats/${chatId}/meta`, {name:CHATS[chatId]?.meta?.name || ORDERS[Object.keys(ORDERS).find(k => ORDERS[k].uid === chatId)]?.name || 'Cliente', lastText:'Tú: ' + text.slice(0, 100), lastAt:Date.now(), unread:false});
  }, 'Enviado');
  if(ok) notify({type:'chat', uid:chatId}); else $('#reply').value = text;
});

/* ---------- Subida de fotos y videos ---------- */
const cloud = () => ({cloud:PUB.config.cloud || CFG.cloudinary.cloud, preset:PUB.config.preset || CFG.cloudinary.preset});
function resize(file, max = 700){
  return new Promise((res, rej) => { const img = new Image();
    img.onload = () => { const k = Math.min(1, max / Math.max(img.width, img.height)), c = document.createElement('canvas'); c.width = img.width * k; c.height = img.height * k;
      const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); x.drawImage(img, 0, 0, c.width, c.height); URL.revokeObjectURL(img.src); res(c.toDataURL('image/jpeg', .8)); };
    img.onerror = rej; img.src = URL.createObjectURL(file); });
}
async function upload(file, kind){
  const c = cloud();
  if(c.cloud && c.preset && !DEMO){
    const fd = new FormData(); fd.append('file', file); fd.append('upload_preset', c.preset);
    const r = await fetch(`https://api.cloudinary.com/v1_1/${encodeURIComponent(c.cloud)}/${kind}/upload`, {method:'POST', body:fd});
    if(!r.ok) throw new Error('Cloudinary: revisa el nombre de la nube y el preset en Ajustes');
    return (await r.json()).secure_url.replace('/upload/', '/upload/f_auto,q_auto/');
  }
  if(kind === 'video') throw new Error('Para subir videos completa Cloudinary en Ajustes');
  return resize(file);
}

/* ---------- Editor genérico ---------- */
const opt = (o, v) => o.map(([k, t]) => `<option value="${esc(k)}" ${k === v ? 'selected' : ''}>${esc(t)}</option>`).join('');
const F = {
  text:(k, l, v, x = '') => `<label class="f">${l}<input name="${k}" value="${esc(v)}" ${x}></label>`,
  num:(k, l, v) => `<label class="f">${l}<input name="${k}" type="number" inputmode="numeric" min="0" value="${esc(v ?? '')}"></label>`,
  area:(k, l, v) => `<label class="f">${l}<textarea name="${k}">${esc(v)}</textarea></label>`,
  check:(k, l, v) => `<label class="check"><input type="checkbox" name="${k}" ${v ? 'checked' : ''}>${l}</label>`,
  select:(k, l, o, v) => `<label class="f">${l}<select name="${k}">${opt(o, v)}</select></label>`,
  pick:(k, l, o, v = []) => `<b>${l}</b><div class="pick">${o.map(([id, t]) => `<label><input type="checkbox" name="${k}" value="${esc(id)}" ${v.includes(id) ? 'checked' : ''}>${esc(t)}</label>`).join('')}</div>`,
  photo:(k, l, v) => `<label class="f">${l}${safeURL(v) ? `<img class="preview-img" src="${esc(v)}" alt="">` : ''}<input type="file" accept="image/*" data-up="${k}"><input type="hidden" name="${k}" value="${esc(v || '')}"></label>${v ? `<button type="button" class="btn sm alt" data-clear="${k}">Quitar foto</button>` : ''}`
};
let editing = null;
function editor(col, id){
  const o = id ? PUB[col][id] : {}, sizes = PUB.config.sizes;
  const prodOpts = [['','Ninguno'], ...sorted(PUB.products).map(p => [p.id, p.nombre])];
  const prices = () => `<div class="two">${sizes.map(s => F.num('p_' + s.id, `Precio ${esc(s.nombre)}`, o.precios?.[s.id])).join('')}</div>`;
  const forms = {
    products:() => {
      const catId = o.cat || sorted(PUB.categories)[0]?.id;
      return F.select('cat', 'Categoría', sorted(PUB.categories).map(c => [c.id, c.nombre]), catId) + F.text('nombre', 'Nombre', o.nombre) + F.area('desc', 'Descripción', o.desc) + F.photo('foto', 'Foto', o.foto)
        + `<div data-for="pizza">${prices()}<p class="muted">Deja en blanco o en 0 un tamaño que no vendes.</p>${F.pick('ingredientes', 'Ingredientes que trae', sorted(PUB.ingredients).map(g => [g.id, g.nombre]), o.ingredientes)}</div>`
        + `<div data-for="simple promo">${F.num('precio', 'Precio', o.precio)}${F.text('opciones', 'Opciones para elegir (separadas por coma)', o.opciones, 'placeholder="Sin gas, Con gas"')}</div>`
        + `<div data-for="promo">${F.select('inc1', 'Dibujo: primera pizza', prodOpts, o.incluye?.[0])}${F.select('inc2', 'Dibujo: segunda pizza', prodOpts, o.incluye?.[1])}</div>`
        + F.check('disponible', 'Disponible', o.disponible !== false) + F.check('destacado', 'Marcar como “La más pedida”', o.destacado) + F.num('orden', 'Orden en la carta', o.orden);
    },
    categories:() => F.text('nombre', 'Nombre', o.nombre) + F.select('tipo', 'Tipo', [['pizza','Pizzas (tamaños e ingredientes)'],['promo','Promociones (precio fijo)'],['simple','Productos simples']], o.tipo || 'simple') + F.num('orden', 'Orden', o.orden),
    ingredients:() => F.text('nombre', 'Nombre', o.nombre) + prices() + `<label class="f">Icono<select name="icono">${Object.entries(ICONS).map(([k, v]) => `<option value="${k}" data-icon="${k}" ${k === iconKey(id, o) ? 'selected' : ''}>${esc(v[0])}</option>`).join('')}</select></label>` + F.check('disponible', 'Disponible', o.disponible !== false) + F.num('orden', 'Orden', o.orden),
    slides:() => F.text('titulo', 'Título', o.titulo) + F.text('texto', 'Texto', o.texto) + F.select('producto', 'Producto que se pide con el botón', prodOpts, o.producto) + F.text('boton', 'Texto del botón', o.boton || 'Pedir') + F.photo('foto', 'Foto (opcional)', o.foto) + F.check('activo', 'Visible', o.activo !== false) + F.num('orden', 'Orden', o.orden),
    faqs:() => F.text('q', 'Pregunta', o.q) + F.area('a', 'Respuesta', o.a) + F.text('claves', 'Palabras clave (separadas por coma)', o.claves) + F.num('orden', 'Orden', o.orden)
  };
  editing = {col, id};
  $('#eTitle').textContent = (id ? 'Editar ' : 'Nuevo: ') + {products:'producto', categories:'categoría', ingredients:'ingrediente', slides:'diapositiva', faqs:'pregunta'}[col];
  $('#eForm').innerHTML = forms[col](); typeFields(); $('#dEdit').showModal(); $('#eForm').scrollTop = 0;
}
function typeFields(){ const s = $('#eForm [name=cat]'); if(!s) return; const t = PUB.categories[s.value]?.tipo || 'simple'; $$('#eForm [data-for]').forEach(d => d.hidden = !d.dataset.for.split(' ').includes(t)); }
let uploading = 0;
async function handleFile(input, form){
  const file = input.files[0]; if(!file) return;
  const kind = input.accept.startsWith('video') ? 'video' : 'image';
  uploading++; toast('Subiendo…');
  try { const url = await upload(file, kind); form.querySelector(`input[type=hidden][name="${input.dataset.up}"], input[type=text][name="${input.dataset.up}"]`).value = url; toast('Archivo listo. Ahora toca Guardar.'); }
  catch(e){ toast(e.message || 'No se pudo subir'); input.value = ''; }
  uploading--;
}
$('#eForm').addEventListener('change', e => { if(e.target.name === 'cat') typeFields(); if(e.target.dataset.up) handleFile(e.target, $('#eForm')); });
$('#eForm').addEventListener('click', e => { const k = e.target.dataset.clear; if(k){ $(`#eForm [name=${k}]`).value = ''; e.target.previousElementSibling.querySelector('img')?.remove(); e.target.remove(); } });
$('#eForm').onsubmit = async e => {
  e.preventDefault(); if(uploading) return toast('Espera a que termine de subir');
  const {col, id} = editing, fd = new FormData(e.target), v = k => String(fd.get(k) ?? '').trim();
  const o = id ? {...PUB[col][id]} : {};
  delete o.id;
  $$('#eForm [name]').forEach(el => {
    const k = el.name; if(/^(p_|inc\d)/.test(k) || k === 'ingredientes') return;
    o[k] = el.type === 'checkbox' ? el.checked : el.type === 'number' ? +el.value || 0 : el.value.trim();
  });
  if(!(o.nombre || o.titulo || o.q)) return toast('Falta el nombre o título');
  if(col === 'products' || col === 'ingredients') o.precios = Object.fromEntries(PUB.config.sizes.map(s => [s.id, +v('p_' + s.id) || 0]));
  if(col === 'products'){
    const t = PUB.categories[o.cat]?.tipo;
    o.ingredientes = fd.getAll('ingredientes'); o.incluye = [v('inc1'), v('inc2')].filter(Boolean);
    if(t === 'pizza' ? !Object.values(o.precios).some(n => n > 0) : !(o.precio > 0)) return toast('Falta el precio');
  }
  if(!o.orden) o.orden = Object.keys(PUB[col]).length + 1;
  const key = id || uidGen();
  if(await save(() => DB.set(`public/${col}/${key}`, o), 'Guardado')) $('#dEdit').close();
};
$$('dialog').forEach(d => d.querySelectorAll('[data-close]').forEach(b => b.onclick = () => d.close()));

/* ---------- Ajustes ---------- */
function renderSettings(){
  const c = PUB.config, sz = c.sizes;
  const set = (t, body) => `<fieldset><legend>${t}</legend>${body}</fieldset>`;
  $('#view').innerHTML = `<form id="sForm" novalidate>
  ${set('Textos de la página', `<div class="two">${F.text('nombre', 'Nombre', c.nombre)}${F.text('bajada', 'Bajada', c.bajada)}${F.text('lema', 'Lema', c.lema)}${F.text('titulo', 'Título principal', c.titulo)}</div>${F.area('subtitulo', 'Texto bajo el título', c.subtitulo)}${F.text('anuncio', 'Aviso destacado arriba (vacío = sin aviso)', c.anuncio)}${F.text('valoracion', 'Valoración', c.valoracion)}${F.check('celebracion', 'Animaciones de ingredientes (al agregar y al enviar el pedido)', c.celebracion !== false)}`)}
  ${set('Logo, video y colores', `${F.photo('logo', 'Logo (se muestra redondo)', c.logo)}<label class="f">Video de portada<input type="text" name="video" value="${esc(c.video)}"><input type="file" accept="video/*" data-up="video"><small>Puedes dejar “video.mp4” o subir uno nuevo.</small></label><div class="two">${[['tomate','Color de botones'],['verde','Color de cabecera'],['flama','Color de acento'],['fondo','Color de fondo']].map(([k, l]) => `<label class="f">${l}<input type="color" name="col_${k}" value="${esc(c.colores[k])}"></label>`).join('')}</div>`)}
  ${set('Contacto', `${F.text('direccion', 'Dirección', c.direccion)}${F.text('mapa', 'Enlace de Google Maps', c.mapa)}<div class="two">${F.text('telefono', 'Teléfono', c.telefono)}${F.text('instagram', 'Instagram', c.instagram)}</div>`)}
  ${set('Horarios', [1,2,3,4,5,6,0].map(i => { const d = c.horarios?.[DAYS[i]] || {}; return `<div class="hrow"><label class="check"><input type="checkbox" name="o_${DAYS[i]}" ${d.abierto !== false ? 'checked' : ''}>${DAY_NAMES[i].slice(0, 3)}</label><input type="time" name="a_${DAYS[i]}" value="${esc(d.desde)}" aria-label="Abre"><input type="time" name="b_${DAYS[i]}" value="${esc(d.hasta)}" aria-label="Cierra"></div>`; }).join('') + `<div class="two">${F.num('prep', 'Minutos de preparación', c.prep)}${F.num('ultimo', 'Último pedido: minutos antes del cierre', c.ultimo)}</div>${F.text('pagos', 'Formas de pago (separadas por coma)', c.pagos)}`)}
  ${set('Tamaños de pizza', sz.map((s, i) => `<div class="two">${F.text('sn_' + i, 'Nombre', s.nombre)}${F.text('sd_' + i, 'Detalle (cm, trozos)', s.detalle)}</div>`).join(''))}
  ${set('Mitad y mitad', F.check('m_activo', 'Permitir pizzas por mitades', c.mitades.activo) + F.select('m_regla', 'Precio', [['mayor','La mitad más cara'],['promedio','Promedio de las dos']], c.mitades.regla))}
  ${set('Arma tu pizza', F.check('ar_activo', 'Mostrar “Arma tu pizza”', c.arma.activo) + F.text('ar_titulo', 'Título', c.arma.titulo) + F.text('ar_texto', 'Explicación', c.arma.texto) + `<div class="two">${sz.map(s => F.num('ar_b_' + s.id, `Precio base ${esc(s.nombre)} (0 = no se ofrece)`, c.arma.base?.[s.id])).join('')}${F.num('ar_max', 'Máximo de ingredientes', c.arma.max)}</div>`)}
  ${set('Cloudinary (fotos y videos)', `<div class="two">${F.text('cloud', 'Nombre de la nube (cloud name)', c.cloud || CFG.cloudinary.cloud)}${F.text('preset', 'Upload preset (sin firma)', c.preset || CFG.cloudinary.preset)}</div><p class="muted">Sin estos datos las fotos se guardan comprimidas en Firebase y no se pueden subir videos.</p>`)}
  <button class="btn green wide">Guardar ajustes</button></form>`;
  $('#sForm').onchange = e => { if(e.target.dataset.up) handleFile(e.target, $('#sForm')); };
  $('#sForm').onclick = e => { const k = e.target.dataset.clear; if(k){ $(`#sForm [name=${k}]`).value = ''; e.target.remove(); toast('Toca Guardar para quitarla'); } };
  $('#sForm').onsubmit = async e => {
    e.preventDefault(); if(uploading) return toast('Espera a que termine de subir');
    const f = e.target.elements, v = k => f[k].value.trim(), patch = {};
    for(const k of ['nombre','bajada','lema','titulo','subtitulo','anuncio','valoracion','logo','video','direccion','mapa','telefono','instagram','pagos','cloud','preset']) patch[k] = v(k);
    patch.celebracion = f.celebracion.checked; patch.prep = +v('prep') || 0; patch.ultimo = +v('ultimo') || 0;
    patch.colores = Object.fromEntries(['tomate','verde','flama','fondo'].map(k => [k, v('col_' + k)]));
    patch.horarios = Object.fromEntries(DAYS.map(d => [d, {abierto:f['o_' + d].checked, desde:v('a_' + d), hasta:v('b_' + d)}]));
    patch.sizes = sz.map((s, i) => ({id:s.id, nombre:v('sn_' + i) || s.nombre, detalle:v('sd_' + i)}));
    patch.mitades = {activo:f.m_activo.checked, regla:v('m_regla')};
    patch.arma = {activo:f.ar_activo.checked, titulo:v('ar_titulo'), texto:v('ar_texto'), max:+v('ar_max') || 6, base:Object.fromEntries(sz.map(s => [s.id, +v('ar_b_' + s.id) || 0]))};
    if(await save(() => DB.update('public/config', patch), 'Ajustes guardados')) renderSettings();
  };
}
setInterval(() => { if(view === 'orders' && started && !$('dialog[open]') && !$('#view details[open]')) show(); }, 60000);
