/* Chat en vivo entre clientes (agendar) y James (panel). Todo vive en /envivo. */
(() => {
  'use strict';
  const JAMES = 'james@palmacodes.cl';
  const PAGINA = 5, DIAS = 7;
  const esTv = !!document.getElementById('tv-kiosk-launcher');
  const esPanel = esTv || !!document.getElementById('admin-panel');
  // El chat de reservas que se abre dentro de la TV no debe contarse como un cliente.
  if (!esPanel && new URLSearchParams(location.search).get('embed') === 'tv') return;
  const auth = esPanel ? firebase.auth() : window.JB_BOOKING_AUTH;
  const db = esPanel ? firebase.database() : window.JB_BOOKING_DB;
  if (!auth || !db) return;
  const TS = firebase.database.ServerValue.TIMESTAMP;
  const conn = Math.random().toString(36).slice(2, 10);
  const visible = () => document.visibilityState === 'visible';
  const fallo = e => console.error('Chat en vivo:', e);

  const el = (tag, cls, text) => {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text !== undefined) n.textContent = text;
    return n;
  };
  const style = el('style');
  style.textContent = `
  .lv-btn{position:fixed;z-index:100000;right:16px;bottom:calc(92px + env(safe-area-inset-bottom,0px));min-height:56px;padding:0 22px;border-radius:30px;border:2px solid #33d17a;background:#111216;color:#fff;font:700 16px Inter,sans-serif;box-shadow:0 8px 30px #0009;cursor:pointer}
  .lv-dot{display:inline-block;width:12px;height:12px;border-radius:50%;background:#33d17a;margin-right:9px}
  .lv-off .lv-dot{background:#777}
  .lv-box{position:fixed;z-index:100001;right:0;top:0;bottom:0;width:min(420px,100vw);display:flex;flex-direction:column;background:#111216;color:#f5f2eb;border-left:1px solid #c9a45e;font:15px Inter,sans-serif;padding:env(safe-area-inset-top,0px) 0 env(safe-area-inset-bottom,0px)}
  .lv-btn[hidden],.lv-box[hidden]{display:none}
  .lv-head{display:flex;justify-content:space-between;align-items:center;gap:10px;padding:14px;border-bottom:1px solid #2b2b2b}
  .lv-head button,.lv-send button,.lv-more{min-height:44px;border:0;border-radius:8px;padding:0 14px;background:#c9a45e;color:#21180a;font-weight:700;cursor:pointer}
  .lv-note{padding:8px 14px;color:#b9b4a8;font-size:13px}
  .lv-list{flex:1;overflow-y:auto;padding:12px;display:flex;flex-direction:column;gap:8px}
  .lv-msg{max-width:85%;padding:9px 12px;border-radius:12px;background:#23242a;white-space:pre-wrap;overflow-wrap:anywhere}
  .lv-mine{align-self:flex-end;background:#c9a45e;color:#21180a}
  .lv-send{display:flex;gap:8px;padding:10px}
  .lv-send input{flex:1;min-width:0;min-height:44px;border-radius:8px;border:1px solid #444;background:#08090c;color:#fff;padding:0 12px;font-size:16px}
  .lv-row{text-align:left;padding:12px;border-radius:10px;border:1px solid #2b2b2b;background:#18191d;color:#f5f2eb;cursor:pointer;line-height:1.5}
  .lv-new{border-color:#33d17a;border-width:2px}
  .lv-box button:focus,.lv-box input:focus,.lv-btn:focus{outline:4px solid #fff;outline-offset:-2px}
  body.tv-chat-open .lv-btn{display:none}`;
  document.head.appendChild(style);

  const boton = el('button', 'lv-btn');
  boton.type = 'button';
  boton.hidden = true;
  const caja = el('section', 'lv-box');
  caja.hidden = true;
  document.body.append(boton, caja);
  const rotulo = (texto) => { boton.replaceChildren(el('span', 'lv-dot'), document.createTextNode(texto)); };

  function cabecera(titulo, accion, alPulsar) {
    const head = el('div', 'lv-head');
    const b = el('button', '', accion);
    b.type = 'button';
    b.onclick = alPulsar;
    head.append(el('strong', '', titulo), b);
    return head;
  }

  /* Conversación: escucha solo los últimos 5 y trae de a 5 hacia arriba. */
  function abrirChat(uid, yo, lista, alEnviar) {
    const base = db.ref(`envivo/chats/${uid}`);
    const msgs = base.child('mensajes');
    const vistos = new Set();
    let primero = null, cargando = false, quedan = true, query = null, onAdd = null;
    const mas = el('button', 'lv-more', 'Ver anteriores');
    mas.type = 'button';
    mas.hidden = true;

    const nodo = (key, m) => {
      const d = el('div', 'lv-msg' + (m.de === yo ? ' lv-mine' : ''), String(m.texto || ''));
      d.dataset.key = key;
      return d;
    };
    const poner = (key, m) => {
      if (!m || vistos.has(key)) return;
      vistos.add(key);
      if (!primero || key < primero) primero = key;
      const despues = [...lista.querySelectorAll('.lv-msg')].find(n => n.dataset.key > key);
      lista.insertBefore(nodo(key, m), despues || null);
    };
    async function anteriores() {
      if (cargando || !quedan || !primero) return;
      cargando = true;
      try {
        const alto = lista.scrollHeight;
        const snap = await msgs.orderByKey().endAt(primero).limitToLast(PAGINA + 1).once('value');
        const antes = vistos.size;
        snap.forEach(c => { poner(c.key, c.val()); });
        quedan = vistos.size - antes >= PAGINA;
        mas.hidden = !quedan;
        lista.scrollTop += lista.scrollHeight - alto;
      } catch (e) { fallo(e); }
      cargando = false;
    }
    function escuchar() {
      if (query) return;
      lista.replaceChildren(mas);
      vistos.clear();
      primero = null;
      quedan = true;
      query = msgs.orderByKey().limitToLast(PAGINA);
      onAdd = query.on('child_added', s => {
        poner(s.key, s.val());
        mas.hidden = !quedan || vistos.size < PAGINA;
        lista.scrollTop = lista.scrollHeight;
      }, fallo);
    }
    function parar() {
      if (query) query.off('child_added', onAdd);
      query = null;
      lista.replaceChildren();
    }
    mas.onclick = anteriores;
    lista.onscroll = () => { if (lista.scrollTop < 30) anteriores(); };
    escuchar();

    const form = el('form', 'lv-send');
    const input = el('input');
    input.maxLength = 1000;
    input.placeholder = 'Escribe un mensaje';
    const enviar = el('button', '', 'Enviar');
    form.append(input, enviar);
    form.onsubmit = async event => {
      event.preventDefault();
      const texto = input.value.trim();
      if (!texto) return;
      input.value = '';
      try {
        await base.update({ [`mensajes/${msgs.push().key}`]: { de: yo, texto, t: TS }, ultimaActividad: TS });
        await alEnviar();
      } catch (e) {
        fallo(e);
        input.value = texto;
      }
    };
    return { uid, form, parar, escuchar };
  }

  /* ---------------- Cliente ---------------- */
  function cliente() {
    let jamesEn = false, uid = null, mio = null, enviado = '', chat = null, avisoRef = null, aviso = 0;
    const jamesRef = db.ref('envivo/james');
    const datos = () => {
      let s = null;
      try { s = typeof jbSesionCliente !== 'undefined' ? jbSesionCliente : null; } catch (e) { s = null; }
      const leer = k => { try { return localStorage.getItem(k) || ''; } catch (e) { return ''; } };
      return {
        nombre: String((s && s.nombreDisplay) || leer('mi_nombre_barberia') || 'Visitante').slice(0, 120),
        telefono: String((s && s.telefono) || leer('jb_tel') || '').slice(0, 32)
      };
    };
    const visto = () => { try { return Number(localStorage.getItem('jbLiveVisto') || 0); } catch (e) { return 0; } };
    const marcarVisto = () => { try { localStorage.setItem('jbLiveVisto', String(aviso)); } catch (e) { /* opcional */ } };
    const pintar = () => {
      boton.hidden = !jamesEn || !caja.hidden;
      rotulo(aviso > visto() ? 'James te escribió' : 'Hablar con James ahora');
    };
    async function sesion() {
      if (auth.currentUser) return auth.currentUser;
      await new Promise(ok => { const off = auth.onAuthStateChanged(() => { setTimeout(() => off(), 0); ok(); }); });
      return auth.currentUser || window.JBBookingClient.ensureAuthenticated(auth);
    }
    async function presentarse(forzar) {
      if (!jamesEn || !visible()) return;
      try {
        const user = await sesion();
        if (!jamesEn || !visible() || !user) return;
        if (uid !== user.uid) {
          retirar();
          uid = user.uid;
          avisoRef = db.ref(`envivo/avisos/${uid}`);
          avisoRef.on('value', s => {
            aviso = Number(s.val() || 0);
            if (chat) marcarVisto();
            pintar();
          }, fallo);
        }
        const actual = datos();
        const firma = JSON.stringify(actual);
        if (!forzar && mio && firma === enviado) return;
        mio = db.ref(`envivo/clientes/${uid}/${conn}`);
        await mio.onDisconnect().remove();
        await mio.update({ ...actual, t: TS });
        enviado = firma;
      } catch (e) { fallo(e); }
    }
    function retirar() {
      if (mio) mio.remove().catch(fallo);
      mio = null;
    }
    const cerrar = () => {
      if (chat) chat.parar();
      chat = null;
      caja.hidden = true;
      pintar();
    };
    boton.onclick = async () => {
      await presentarse(false);
      if (!uid) return;
      const lista = el('div', 'lv-list');
      caja.replaceChildren(cabecera('James, tu barbero', 'Cerrar', cerrar),
        el('div', 'lv-note', 'Por ahora la barbería no puede contactarte por WhatsApp. Si necesitas algo, conversemos aquí.'), lista);
      caja.hidden = false;
      chat = abrirChat(uid, 'cliente', lista, async () => { if (mio) await mio.update({ msg: TS }); });
      caja.append(chat.form);
      marcarVisto();
      pintar();
    };
    const alCambiar = s => {
      jamesEn = s.exists();
      if (jamesEn) presentarse(false); else retirar();
      pintar();
    };
    jamesRef.on('value', alCambiar, fallo);
    db.ref('.info/connected').on('value', s => { if (s.val()) presentarse(true); });
    setInterval(() => presentarse(false), 15000);
    document.addEventListener('visibilitychange', () => {
      if (visible()) {
        presentarse(true);
        if (chat) chat.escuchar();
      } else {
        retirar();
        if (chat) chat.parar();
      }
    });
  }

  /* ---------------- James ---------------- */
  function panel() {
    const gente = new Map();
    let activo = false, chat = null, ref = null, primeraCarga = true, audio = null, limpio = false;
    const presencia = db.ref(`envivo/james/${conn}`);
    const clientesRef = db.ref('envivo/clientes');
    document.addEventListener('pointerdown', () => {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!audio && AC) audio = new AC();
      if (audio) audio.resume();
    });
    if (esTv) window.addEventListener('keydown', () => {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!audio && AC) audio = new AC();
      if (audio) audio.resume();
    }, { capture: true, once: true });
    function sonar() {
      if (!audio) return;
      const o = audio.createOscillator(), g = audio.createGain();
      o.frequency.value = 880;
      g.gain.setValueAtTime(0.25, audio.currentTime);
      g.gain.exponentialRampToValueAtTime(0.001, audio.currentTime + 0.6);
      o.connect(g).connect(audio.destination);
      o.start();
      o.stop(audio.currentTime + 0.6);
    }
    async function reserva(c) {
      const hoy = new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Santiago' }).format(new Date());
      const buscar = async (path, campo, valor) => {
        const s = await db.ref(path).orderByChild(campo).equalTo(valor).once('value');
        return Object.values(s.val() || {});
      };
      try {
        let lista = [...await buscar('reservas', 'ownerUid', c.uid), ...await buscar('reservasalberto', 'ownerUid', c.uid)];
        const tel = c.telefono.replace(/\D/g, '');
        if (!lista.length && tel) lista = await buscar('reservas', 'telefono', tel);
        const r = lista.filter(x => x && x.fecha >= hoy && !x.archivedAt && !/^cancelad/i.test(x.estado || ''))
          .sort((a, b) => (a.fecha + a.hora).localeCompare(b.fecha + b.hora))[0];
        if (!r) return 'Sin reserva próxima';
        const dias = Math.round((Date.parse(r.fecha) - Date.parse(hoy)) / 86400000);
        const dia = dias === 0 ? 'Hoy' : dias === 1 ? 'Mañana' : r.fecha.split('-').reverse().join('-');
        return `Reserva: ${dia} a las ${r.hora}`;
      } catch (e) {
        fallo(e);
        return 'No se pudo consultar la reserva';
      }
    }
    function pintar() {
      const n = [...gente.values()].filter(c => c.en).length;
      const nuevos = [...gente.values()].some(c => c.nuevo);
      // En la TV el botón se ve siempre: sin sesión sirve para entrar.
      boton.hidden = (!activo && !esTv) || !caja.hidden;
      document.body.classList.toggle('lv-abierto', !caja.hidden);
      if (esTv && activo && anunciado === caja.hidden) {
        anunciado = !caja.hidden;
        if (anunciado) conectar(); else presencia.remove().catch(fallo);
      }
      boton.classList.toggle('lv-off', !n);
      rotulo(esTv && !activo ? 'Chat de clientes: entrar · tecla 0'
        : esTv && errorTv ? `Chat con error: ${errorTv}`
        : `${nuevos ? 'Mensaje nuevo · ' : ''}Clientes conectados: ${n}${esTv ? ' · tecla 0' : ''}`);
      if (!activo) return;
      if (!caja.hidden && !chat) lista();
      const estado = chat && caja.querySelector('.lv-note');
      if (estado) estado.textContent = describir(gente.get(chat.uid));
    }
    // La TV la ve todo el local: del teléfono solo se muestran los últimos 4 dígitos.
    const telefono = t => !t ? 'Sin WhatsApp' : esTv ? `••••${t.slice(-4)}` : t;
    const describir = c => [c.en ? '🟢 Conectado' : '⚪ Desconectado', telefono(c.telefono), c.reserva || 'Buscando reserva…'].join(' · ');
    const cerrar = () => {
      if (chat) chat.parar();
      chat = null;
      caja.hidden = true;
      pintar();
    };
    let errorTv = '';
    let anunciado = false, reposo = null;
    // Sin tocar nada por 5 minutos, la TV cierra el chat y James deja de figurar en línea.
    const actividad = () => {
      clearTimeout(reposo);
      if (esTv) reposo = setTimeout(() => { if (!caja.hidden) cerrar(); }, 5 * 60000);
    };
    window.addEventListener('keydown', actividad, true);
    window.addEventListener('pointerdown', actividad, true);
    const falloTv = e => {
      fallo(e);
      errorTv = /permission/i.test(String((e && (e.code || e.message)) || '')) ? 'faltan las reglas en Firebase' : 'sin conexión';
      pintar();
    };
    function entrar() {
      const form = el('form', 'lv-send');
      form.style.flexDirection = 'column';
      const clave = el('input');
      clave.type = 'password';
      clave.placeholder = 'Contraseña de James';
      clave.required = true;
      clave.style.flex = 'none';
      const enviar = el('button', '', 'Entrar');
      const estado = el('div', 'lv-note', `Cuenta: ${JAMES}`);
      form.append(clave, enviar, estado);
      form.onsubmit = async ev => {
        ev.preventDefault();
        estado.textContent = 'Entrando…';
        try {
          await auth.signInWithEmailAndPassword(JAMES, clave.value);
        } catch (e) {
          estado.textContent = `No se pudo entrar (${e.code || e.message})`;
        }
      };
      caja.replaceChildren(cabecera('Chat de clientes', 'Cerrar', cerrar), form);
      caja.hidden = false;
      pintar();
      clave.focus();
    }
    function lista() {
      const cont = el('div', 'lv-list');
      const enfocado = document.activeElement && document.activeElement.dataset.uid;
      [...gente.values()].sort((a, b) => b.en - a.en).forEach(c => {
        const fila = el('button', 'lv-row' + (c.nuevo ? ' lv-new' : ''));
        fila.type = 'button';
        fila.dataset.uid = c.uid;
        fila.append(el('strong', '', c.nombre), el('br'), document.createTextNode(describir(c)));
        fila.onclick = () => conversar(c);
        cont.append(fila);
      });
      if (!gente.size) cont.append(el('div', 'lv-note', 'No hay clientes conectados.'));
      caja.replaceChildren(cabecera('Clientes', 'Cerrar', cerrar), cont);
      if (esTv) (cont.querySelector(`[data-uid="${enfocado}"]`) || cont.querySelector('button') || caja.querySelector('button')).focus();
    }
    function conversar(c) {
      c.nuevo = false;
      const msgs = el('div', 'lv-list');
      caja.replaceChildren(cabecera(c.nombre, 'Volver', () => { chat.parar(); chat = null; pintar(); }),
        el('div', 'lv-note', describir(c)), msgs);
      chat = abrirChat(c.uid, 'james', msgs, () => db.ref(`envivo/avisos/${c.uid}`).set(TS));
      caja.append(chat.form);
      if (esTv) chat.form.querySelector('input').focus();
    }
    boton.onclick = () => { if (esTv && !activo) return entrar(); caja.hidden = false; pintar(); };

    /* Control remoto: 0 abre, flechas mueven, OK elige o escribe, Atrás vuelve. */
    if (esTv) window.addEventListener('keydown', e => {
      if (document.body.classList.contains('tv-chat-open')) return;
      const k = e.key || '', ok = k === 'Enter' || e.keyCode === 13 || e.keyCode === 23;
      if (caja.hidden) {
        if (k === '0' || (ok && e.target === boton)) {
          e.stopImmediatePropagation(); e.preventDefault();
          if (!e.repeat) boton.click();
        }
        return;
      }
      e.stopImmediatePropagation();
      const foco = document.activeElement;
      const escribiendo = foco && foco.tagName === 'INPUT' && foco.value;
      if (['Escape', 'BrowserBack', 'Back', 'GoBack', 'XF86Back'].includes(k) || e.keyCode === 4 || (k === 'Backspace' && !escribiendo)) {
        e.preventDefault();
        if (!e.repeat) caja.querySelector('.lv-head button').click();
      } else if (k === 'ArrowUp' || k === 'ArrowDown') {
        e.preventDefault();
        const items = [...caja.querySelectorAll('button:not([hidden]),input')];
        const i = items.indexOf(foco);
        items[(i + (k === 'ArrowDown' ? 1 : -1) + items.length) % items.length].focus();
      } else if (e.keyCode === 23 && foco && foco.tagName === 'BUTTON') {
        e.preventDefault(); foco.click();
      }
    }, true);

    function alCambiar(snap) {
      const datos = snap.val() || {};
      const ahora = Date.now();
      let avisar = false;
      Object.entries(datos).forEach(([uid, conexiones]) => {
        const v = Object.values(conexiones);
        const ultimo = v.sort((a, b) => (b.t || 0) - (a.t || 0))[0] || {};
        const msg = Math.max(0, ...v.map(x => x.msg || 0));
        let c = gente.get(uid);
        const llega = !c || (!c.en && ahora - c.salio > 60000);
        const escribio = c ? msg > c.msg : !primeraCarga && msg > 0;
        if (!c) { c = { uid, msg: 0 }; gente.set(uid, c); }
        const cambio = c.telefono !== String(ultimo.telefono || '');
        Object.assign(c, { en: true, nombre: ultimo.nombre || 'Visitante', telefono: String(ultimo.telefono || ''), msg: Math.max(msg, c.msg) });
        if (cambio) reserva(c).then(texto => { c.reserva = texto; pintar(); });
        if (escribio && !(chat && chat.uid === uid)) c.nuevo = true;
        if (escribio || (llega && !primeraCarga)) avisar = true;
      });
      gente.forEach((c, uid) => { if (c.en && !datos[uid]) { c.en = false; c.salio = ahora; } });
      primeraCarga = false;
      if (avisar) sonar();
      pintar();
    }
    async function limpiar() {
      if (limpio) return;
      limpio = true;
      try {
        const s = await db.ref('envivo/chats').orderByChild('ultimaActividad').endAt(Date.now() - DIAS * 86400000).once('value');
        const borrar = [];
        s.forEach(c => { borrar.push(db.ref(`envivo/chats/${c.key}`).remove(), db.ref(`envivo/avisos/${c.key}`).remove()); });
        await Promise.all(borrar);
      } catch (e) { fallo(e); }
    }
    async function conectar() {
      // La TV queda siempre encendida: solo cuenta como James con el chat abierto.
      const atendiendo = () => activo && visible() && (!esTv || !caja.hidden);
      if (!atendiendo()) return;
      try {
        await presencia.onDisconnect().remove();
        if (!atendiendo()) return;
        await presencia.set(true);
        if (!atendiendo()) await presencia.remove();
      } catch (e) { falloTv(e); }
    }
    function escuchar() {
      if (ref || !activo || !visible()) return;
      ref = clientesRef;
      errorTv = '';
      ref.on('value', alCambiar, falloTv);
      conectar();
      if (chat) chat.escuchar();
      limpiar();
    }
    function pausar() {
      if (ref) ref.off('value', alCambiar);
      ref = null;
      if (chat) chat.parar();
      presencia.remove().catch(() => {});
    }
    db.ref('.info/connected').on('value', s => { if (s.val()) conectar(); });
    document.addEventListener('visibilitychange', () => { if (visible()) escuchar(); else pausar(); });
    auth.onAuthStateChanged(user => {
      const esJames = !!user && String(user.email || '').toLowerCase() === JAMES;
      if (esJames === activo) return;
      activo = esJames;
      if (activo) {
        if (esTv && !caja.hidden && !chat) caja.replaceChildren();
        escuchar();
      } else {
        pausar();
        cerrar();
        gente.clear();
        primeraCarga = true;
      }
      pintar();
    });
    if (esTv) pintar();
  }

  if (esPanel) panel(); else cliente();
})();
