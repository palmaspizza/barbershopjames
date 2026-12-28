/* Chat tipo WhatsApp: asistente automático + conversación en vivo con el dueño */
const chat = {live:false, started:false, unsub:null, msgs:[], log:[], typing:0};
const hm = t => new Date(t).toLocaleTimeString('es-CL', {hour:'2-digit', minute:'2-digit'});
const bubble = m => `<div class="m ${m.from === 'c' ? 'me' : ''}">${esc(m.text)}<small>${hm(m.at)}</small></div>`;
function paintChat(){
  const list = chat.live ? [{from:'a', text:'Estás hablando con la pizzería. Escribe tu pregunta y te respondemos aquí mismo.' + (hours(C()).open ? '' : ' Ahora el local está cerrado, así que la respuesta puede tardar.'), at:chat.liveAt}, ...chat.msgs] : chat.log;
  $('#msgs').innerHTML = list.map(bubble).join('') + (chat.typing && !chat.live ? '<div class="m typing"></div>' : '');
  $('#msgs').scrollTop = 1e9;
  $('#chatMode').textContent = chat.live ? 'Chat en vivo con el dueño' : 'Asistente automático';
  $('#quick').innerHTML = chat.live ? '<button data-bot>Volver al asistente</button>' :
    '<button class="owner" data-owner>Hablar con el dueño</button><button data-k="hora">Horario</button><button data-k="donde">¿Dónde están?</button>' + sorted(PUB.faqs).map(f => `<button data-faq="${esc(f.id)}">${esc(f.q)}</button>`).join('') + '<button data-k="carta">Ver la carta</button>';
}
function bot(text){ chat.typing++; paintChat(); setTimeout(() => { chat.typing--; chat.log.push({from:'a', text, at:Date.now()}); paintChat(); }, 700); }
const norm = s => String(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
function answer(text){
  const t = norm(text), c = C();
  if(/dueno|persona|humano|hablar|artesano|reclamo/.test(t)) return openLive();
  const f = sorted(PUB.faqs).find(f => String(f.claves || '').split(',').some(k => k.trim() && t.includes(norm(k.trim()))));
  if(f) return bot(f.a);
  if(/hora|abren|abierto|cierran|cerrado|atienden/.test(t)) return bot(`${hours(c).label}. Puedes ver todos los horarios al final de la página.`);
  if(/donde|direccion|ubica|llegar/.test(t)) return bot(`Estamos en ${c.direccion}.`);
  const p = sorted(PUB.products).find(p => t.includes(norm(p.nombre)));
  if(p) return bot(usable(PUB, p) ? `${p.nombre}: ${p.desc || ''} Cuesta ${CLP(fromPrice(PUB, p))}.` : `${p.nombre} no está disponible hoy.`);
  if(/^(hola|buenas|buenos)/.test(t)) return bot('¡Hola! ¿En qué te ayudamos?');
  bot('Esa no la sé. Toca "Hablar con el dueño" y te responde directamente.');
}
async function openLive(){
  if(!DB) return bot('No hay conexión en este momento. Puedes llamarnos al ' + C().telefono);
  try {
    await DB.guest(); chat.live = true; chat.liveAt = Date.now(); store.set('art-live', true); paintChat(); listen();
    if($('#chat').hidden === false) $('#chatInput').focus();
  } catch(e){ chat.live = false; bot('No pudimos abrir el chat en vivo. Llámanos al ' + C().telefono); }
}
function listen(){
  if(chat.unsub) return;
  let first = true;
  chat.unsub = DB.on(`chats/${DB.uid}/msgs`, v => {
    const list = Object.values(v || {}).sort((a, b) => a.at - b.at);
    const fresh = list.length > chat.msgs.length && list.at(-1)?.from === 'a';
    chat.msgs = list;
    if(fresh){
      const seen = store.get('art-seen', 0), last = list.at(-1).at;
      if(!first){ chime([988, 1319]); navigator.vibrate?.(150); }
      if(($('#chat').hidden || !chat.live) && last > seen) $('#chatBadge').hidden = false; else store.set('art-seen', last);
    }
    first = false; if(!$('#chat').hidden) paintChat();
  });
}
function openChat(live){
  $('#chat').hidden = false; $('#chatFab').hidden = true; $('#cartbar').style.visibility = 'hidden';
  if(!chat.started){ chat.started = true; chat.log.push({from:'a', text:`¡Hola! Soy el asistente de ${C().nombre}. Toca una pregunta o habla con el dueño.`, at:Date.now()}); }
  const unread = !$('#chatBadge').hidden; $('#chatBadge').hidden = true;
  if(live || unread || chat.live) openLive(); else paintChat();
  if(unread && chat.msgs.length) store.set('art-seen', chat.msgs.at(-1).at);
}
function closeChat(){ $('#chat').hidden = true; $('#chatFab').hidden = false; $('#cartbar').style.visibility = ''; }
$('#chatFab').onclick = () => openChat(false); $('#chatClose').onclick = closeChat;
addEventListener('keydown', e => e.key === 'Escape' && !$('#chat').hidden && closeChat());
$('#quick').addEventListener('click', e => {
  const b = e.target.closest('button'); if(!b) return;
  if('bot' in b.dataset){ chat.live = false; store.set('art-live', false); return paintChat(); }
  chat.log.push({from:'c', text:b.textContent, at:Date.now()});
  if('owner' in b.dataset) return openLive();
  if(b.dataset.faq) return bot(PUB.faqs[b.dataset.faq].a);
  if(b.dataset.k === 'hora') return bot(`${hours(C()).label}.`);
  if(b.dataset.k === 'donde') return bot(`Estamos en ${C().direccion}. Toca "Cómo llegar" al final de la página.`);
  closeChat(); $('#carta').scrollIntoView();
});
let asking = false;
$('#chatForm').addEventListener('submit', async e => {
  e.preventDefault(); const text = $('#chatInput').value.trim(); if(!text) return;
  $('#chatInput').value = ''; unlockAudio();
  if(!chat.live){ chat.log.push({from:'c', text, at:Date.now()}); paintChat(); return answer(text); }
  if(asking) return; asking = true;
  try {
    const me = store.get('art-me', {}), base = `chats/${DB.uid}`;
    await DB.push(base + '/msgs', {from:'c', text, at:Date.now()});
    await DB.update(base + '/meta', {name:me.name || 'Cliente ' + DB.uid.slice(-4), phone:me.phone || '', lastText:text.slice(0, 120), lastAt:Date.now(), unread:true});
    notify({type:'chat', uid:DB.uid});
  } catch(err){ toast('No se envió el mensaje. Inténtalo otra vez.'); $('#chatInput').value = text; }
  asking = false;
});
/* Si ya había conversado, sigue atento a las respuestas */
if(DB && (store.get('art-live', false) || myOrders.length)) DB.guest().then(() => { chat.liveAt = Date.now(); listen(); }).catch(() => {});
