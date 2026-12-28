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

  /* Interruptor general (interruptor.html): solo el valor false apaga chat, ayuda e informes. */
  let encendido = false;
  const oyentes = [];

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
  body.tv-chat-open .lv-btn{display:none}
  .lv-box{z-index:2147483000;height:100vh;height:100dvh}
  @media (max-width:760px){.lv-box{width:100%;border-left:0}}
  .lv-chips{display:flex;flex-wrap:wrap;gap:6px;padding:8px 10px 0;max-height:28vh;overflow-y:auto}
  .lv-chips button{min-height:40px;padding:6px 12px;border-radius:20px;border:1px solid #c9a45e;background:#1e1f25;color:#f5f2eb;cursor:pointer}
  .lv-agendar{margin:8px 10px 0;min-height:56px;border:0;border-radius:12px;background:#33d17a;color:#06210f;font:800 18px Inter,sans-serif;cursor:pointer}
  .lv-alarma{position:fixed;inset:0;z-index:2147483600;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:18px;padding:24px;text-align:center;color:#fff;font:800 24px Inter,sans-serif;animation:lvpulso .8s infinite alternate}
  .lv-alarma button{width:min(320px,100%);min-height:64px;border:0;border-radius:14px;font:800 20px Inter,sans-serif;background:#fff;color:#7a0d0d;cursor:pointer}
  @keyframes lvpulso{from{background:#c4161c}to{background:#4d0508}}
  .lv-send[hidden]{display:none}
  .lv-aviso-tv{position:fixed;top:2vh;left:50%;transform:translateX(-50%);z-index:2147483600;display:flex;flex-direction:column;align-items:center;gap:4px;padding:1.4vh 2.4vw;border-radius:18px;border:3px solid #ffd000;background:#111216;color:#fff;font:600 max(15px,1.2vw) Inter,sans-serif;box-shadow:0 10px 40px #000b}
  .lv-aviso-tv strong{font-size:max(20px,2vw);color:#ffd000}
  .lv-tv.lv-box{width:max(420px,44vw);font-size:max(16px,1.35vw)}
  .lv-tv .lv-chips{max-height:44vh}
  .lv-tv .lv-chips button,.lv-tv .lv-head button,.lv-tv .lv-dictar,.lv-tv .lv-send input,.lv-tv .lv-send button,.lv-tv .lv-note{font-size:max(15px,1.25vw)}
  .lv-dictar{margin:8px 10px;width:calc(100% - 20px);min-height:56px;border:0;border-radius:12px;background:#c9a45e;color:#21180a;font-weight:800;cursor:pointer}
  .lv-escribe .lv-head{order:-2}.lv-escribe .lv-pie{order:-1}
  .lv-box button:focus,.lv-alarma button:focus{outline:5px solid #fff;box-shadow:0 0 0 9px #000}`;
  document.head.appendChild(style);

  const boton = el('button', 'lv-btn');
  boton.type = 'button';
  boton.hidden = true;
  const caja = el('section', 'lv-box');
  caja.hidden = true;
  if (esTv) caja.classList.add('lv-tv');
  document.body.append(boton, caja);
  function acomodar() {
    if (boton.hidden) return;
    let abajo = 92;
    const otros = [...document.querySelectorAll('button,a,[role="button"]')].filter(n => {
      if (n === boton || caja.contains(n)) return false;
      const q = n.getBoundingClientRect();
      if (!q.width || (q.width > 320 && n.id !== 'jbFijo') || q.bottom < innerHeight / 2) return false;
      for (let p = n; p && p !== document.body; p = p.parentElement) if (getComputedStyle(p).position === 'fixed') return true;
      return false;
    }).map(n => n.getBoundingClientRect()).sort((a, b) => b.bottom - a.bottom);
    const alto = boton.offsetHeight, izq = innerWidth - 16 - boton.offsetWidth;
    otros.forEach(q => {
      const arriba = innerHeight - abajo - alto;
      if (q.right > izq && q.top < arriba + alto + 8 && q.bottom > arriba - 8) abajo = innerHeight - q.top + 12;
    });
    boton.style.bottom = `${Math.min(abajo, innerHeight - alto - 12)}px`;
  }
  setInterval(acomodar, 600); // también en la web: no tapar «Reservar hora»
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
      if (!await mandar(texto)) input.value = texto;
    };
    async function mandar(texto) {
      try {
        const id = msgs.push().key;
        await base.update({ [`mensajes/${id}`]: { de: yo, texto, t: TS }, ultimaActividad: TS });
        await alEnviar(id);
        return true;
      } catch (e) {
        fallo(e);
        return false;
      }
    }
    const chips = el('div', 'lv-chips');
    const rapidas = yo === 'james'
      ? ['Sí', 'No', 'Hola, ¿en qué te ayudo?', 'Dame un minuto', '¿Qué servicio quieres?', '¿Para hoy o mañana?', '¿A qué hora te acomoda?', 'Sí, tengo esa hora', 'No me queda esa hora', 'Yo te agendo, dame un momento', '¡Te espero!', '¿Qué error te sale?']
      : ['Quiero agendar', 'La página me da un error', 'No me aparecen horas', 'Cambiar o cancelar mi hora', 'Voy atrasado', 'Corte', 'Barba', 'Corte y barba', 'Para hoy', 'Para mañana', 'En la mañana', 'En la tarde', 'Sí', 'No', 'Gracias'];
    rapidas.forEach((texto, i) => {
      const numero = esTv && i < 9 ? i + 1 : 0;
      const b = el('button', '', numero ? `${numero} · ${texto}` : texto);
      if (numero) b.dataset.n = numero;
      b.type = 'button';
      b.onclick = () => mandar(texto);
      chips.append(b);
    });
    const pie = el('div', 'lv-pie');
    pie.append(chips);
    if (esTv) {
      // El teclado del televisor (con su micrófono) solo se abre con este botón.
      const dictar = el('button', 'lv-dictar', '0 · 🎤 Teclado / voz del TV');
      dictar.type = 'button';
      form.hidden = true;
      dictar.onclick = () => { form.hidden = false; caja.classList.add('lv-escribe'); input.focus(); };
      form.addEventListener('submit', () => { form.hidden = true; caja.classList.remove('lv-escribe'); dictar.focus(); });
      pie.append(dictar);
    }
    pie.append(form);
    return { uid, form: pie, parar, escuchar, mandar };
  }

  /* ---------------- Ayuda cuando falla el agendamiento ---------------- */
  function ayuda(chatJames) {
    const registros = [];
    const limpiar = v => String(v)
      .replace(/[\w.+-]+@[\w-]+\.[\w.]+/g, '[correo]')
      .replace(/(password|contrase\u00f1a|token|key|authorization)(["'\s:=]+)[^\s"',}]+/gi, '$1$2[oculto]')
      .replace(/eyJ[\w.-]{20,}|AIza[\w-]{20,}/g, '[clave]')
      .replace(/(\+?56[\s-]?)?\b9[\s-]?\d{4}[\s-]?\d{4}\b/g, '[telefono]');
    const texto = x => {
      if (x instanceof Error) return `${x.name} ${x.code || ''}: ${x.message}\n${x.stack || ''}`;
      try { return typeof x === 'object' ? JSON.stringify(x) : String(x); } catch (e) { return String(x); }
    };
    const anotar = (tipo, partes) => {
      registros.push(limpiar(`${new Date().toISOString().slice(11, 19)} ${tipo} ${partes.map(texto).join(' ')}`).slice(0, 900));
      if (registros.length > 30) registros.shift();
    };
    ['error', 'warn'].forEach(tipo => {
      const original = console[tipo].bind(console);
      console[tipo] = (...partes) => { anotar(tipo, partes); original(...partes); };
    });
    window.addEventListener('error', e => anotar('excepcion', [e.message, `${e.filename}:${e.lineno}`]));
    window.addEventListener('unhandledrejection', e => anotar('promesa', [e.reason]));

    const PASOS = [['#jbConfirmarReservaBtn', 'Confirmar'], ['.jbNombreInput', 'Tus datos'], ['.jbAgenda', 'Elegir hora'], ['.jbDiaFila', 'Elegir día'], ['#jbOferta', 'Extras'], ['.jbServItem', 'Elegir servicio']];
    const aLaVista = sel => [...document.querySelectorAll(sel)].some(n => n.getClientRects().length);
    const paso = () => (PASOS.find(p => aLaVista(p[0])) || [])[1] || '';

    /* Informe técnico: solo lo puede leer Palma Codes. Si no hay red, se guarda y se reintenta. */
    const COLA = 'jbInformes';
    const leerCola = () => { try { return JSON.parse(localStorage.getItem(COLA) || '[]'); } catch (e) { return []; } };
    const guardarCola = c => { try { localStorage.setItem(COLA, JSON.stringify(c.slice(-5))); } catch (e) { /* opcional */ } };
    async function enviarCola() {
      const cola = leerCola();
      if (!encendido || !cola.length) return;
      try {
        const user = auth.currentUser || await window.JBBookingClient.ensureAuthenticated(auth);
        while (cola.length) {
          await db.ref('errores_web').push({ ...cola[0], uid: user.uid, t: TS });
          cola.shift();
          guardarCola(cola);
        }
      } catch (e) { /* queda en la cola; no se registra para no crear un ciclo */ }
    }
    const enviados = new Set();
    function informar(motivo, error) {
      if (!encendido) return;
      const clave = `${motivo}|${error ? error.code || error.message : ''}`;
      if (enviados.has(clave) || enviados.size >= 5) return;
      enviados.add(clave);
      guardarCola([...leerCola(), {
        motivo: motivo.slice(0, 200),
        paso: paso() || 'Fuera de la reserva',
        error: limpiar(error ? texto(error) : 'Sin error detectado').slice(0, 2000),
        registros: registros.join('\n').slice(-6000) || 'Sin registros',
        equipo: `${navigator.userAgent} | ${innerWidth}x${innerHeight} | ${navigator.onLine ? 'con red' : 'sin red'}`.slice(0, 400)
      }]);
      enviarCola();
    }
    window.addEventListener('online', enviarCola);
    setTimeout(enviarCola, 4000);
    oyentes.push(() => { if (encendido) enviarCola(); else enlace.hidden = true; });

    /* La ayuda solo se ofrece si la hora actual está activada en el horario de James.
       Cada hora activada cubre 60 minutos (12:00 vale hasta las 12:59). */
    let abierto = false, revisado = 0;
    async function revisarHorario() {
      revisado = Date.now();
      try {
        const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', {
          timeZone: 'America/Santiago', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23'
        }).formatToParts(new Date()).map(x => [x.type, x.value]));
        const fecha = `${p.year}-${p.month}-${p.day}`;
        const ahora = Number(p.hour) * 60 + Number(p.minute);
        const dia = new Date(`${fecha}T12:00:00Z`).getUTCDay();
        const leer = async ref => (await ref.once('value')).val();
        const [especial, semana, cerradosSemana, cierre, porFecha] = await Promise.all([
          leer(db.ref(`config/horariosEspecificos/${fecha}`)),
          leer(db.ref(dia === 0 ? 'config/horarioDomingo' : 'config/horarioSemana')),
          leer(db.ref('config/diasSemanaCerrados')),
          leer(db.ref(`diasCerrados/${fecha}`)),
          leer(db.ref('diasCerrados').orderByChild('fecha').equalTo(fecha))
        ]);
        const cierres = [cierre, ...Object.values(porFecha || {})].filter(x => x != null);
        const cerrado = cierres.some(x => x.abierto !== true) ||
          (Array.isArray(cerradosSemana) && cerradosSemana.some(d => Number(d) === dia) && !cierres.some(x => x.abierto === true));
        const horas = especial === false ? [] : Array.isArray(especial) ? especial : Object.values(semana || {});
        abierto = !cerrado && horas.some(h => {
          const [hh, mm] = String(h).split(':').map(Number);
          const inicio = hh * 60 + mm;
          return ahora >= inicio && ahora < inicio + 60;
        });
      } catch (e) { abierto = false; fallo(e); }
    }

    async function preguntar(error) {
      if (!encendido) return;
      await revisarHorario();
      if (!abierto) return;
      chatJames.cerrar();
      const lista = el('div', 'lv-list');
      const elegir = motivo => {
        informar(motivo, error);
        if (chatJames.disponible()) {
          chatJames.abrir(`Necesito ayuda para agendar: ${motivo}${paso() ? ` (paso: ${paso()})` : ''}`);
        } else {
          lista.replaceChildren(el('div', 'lv-note', 'James no está disponible ahora. Cierra este aviso e inténtalo de nuevo.'));
        }
      };
      lista.append(el('div', 'lv-note', error ? 'Algo falló al agendar. ¿Qué te pasó?' : '¿Qué te pasó?'));
      ['No me deja confirmar', 'No veo horas', 'La página se queda cargando', 'No entiendo qué hacer', 'Otro problema'].forEach(m => {
        const b = el('button', '', m);
        b.type = 'button';
        b.style.cssText = 'display:block;width:100%;margin:8px 0;min-height:48px';
        b.onclick = () => elegir(m);
        lista.append(b);
      });
      caja.replaceChildren(cabecera('Ayuda para agendar', 'Cerrar', () => { caja.hidden = true; }), lista);
      caja.hidden = false;
    }

    const enlace = el('button', '', 'No puedo reservar · Pedir ayuda');
    enlace.type = 'button';
    enlace.hidden = true;
    enlace.style.cssText = 'position:fixed;z-index:100000;left:10px;bottom:calc(8px + env(safe-area-inset-bottom,0px));min-height:44px;padding:10px 16px;border-radius:24px;border:2px solid #fff;background:#c4161c;color:#fff;font:700 15px system-ui';
    enlace.onclick = () => preguntar(null);
    document.body.append(enlace);
    setInterval(() => {
      if (encendido && paso() && Date.now() - revisado > 60000) revisarHorario();
      enlace.hidden = !encendido || !abierto || !paso() || !caja.hidden;
    }, 800);

    /* Fallas detectables: error al cargar horas o al guardar, o más de 15 segundos esperando. */
    const DEL_CLIENTE = /^(INVALID_(NAME|PHONE|SERVICES|DATE|TIME|PROMOTION)|PROMOTION_(ALREADY_USED|CLOSED|EXTRA_MISSING|REQUIRES)|PAST_DATE|BARBA|BARBER|SLOT_|PRODUCT_|WHATSAPP_|REQUEST_ALREADY)/;
    const original = window.JBBookingClient;
    if (!original) return;
    const vigilar = (nombre, etiqueta) => (...args) => {
      const lento = setTimeout(() => {
        const e = new Error(`${etiqueta}: más de 15 segundos sin respuesta`);
        informar('Carga pegada', e);
        preguntar(e);
      }, 15000);
      return Promise.resolve(original[nombre](...args)).then(
        r => { clearTimeout(lento); return r; },
        e => {
          clearTimeout(lento);
          if (!DEL_CLIENTE.test(String((e && e.code) || ''))) {
            anotar('falla', [etiqueta, e]);
            informar(`Falló: ${etiqueta}`, e);
            preguntar(e);
          }
          throw e;
        });
    };
    window.JBBookingClient = Object.freeze({
      ...original,
      createReservation: vigilar('createReservation', 'guardar la reserva'),
      getAvailability: vigilar('getAvailability', 'cargar las horas')
    });
  }

  /* ---------------- Cliente ---------------- */
  function cliente() {
    let enMemoria = false;
    const pidio = () => { try { return enMemoria || sessionStorage.getItem('jbAyuda') === '1'; } catch (e) { return enMemoria; } };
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
      // Sin botón permanente: a James se llega por «¿No puedes agendar?» o cuando él escribe.
      boton.hidden = !encendido || !caja.hidden || !(aviso > visto());
      rotulo('James te escribió');
    };
    /* Notificación al celular de James; si falla, el mensaje igual queda en el chat. */
    async function avisarPush(messageId) {
      try {
        const config = await (await fetch('/api/push-subscriptions', { cache: 'no-store' })).json();
        if (!config.workerUrl) return;
        await fetch(`${String(config.workerUrl).replace(/\/+$/, '')}/chat`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${await auth.currentUser.getIdToken()}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({ messageId })
        });
      } catch (e) { fallo(e); }
    }
    async function sesion() {
      if (auth.currentUser) return auth.currentUser;
      await new Promise(ok => { const off = auth.onAuthStateChanged(() => { setTimeout(() => off(), 0); ok(); }); });
      return auth.currentUser || window.JBBookingClient.ensureAuthenticated(auth);
    }
    async function presentarse(forzar) {
      if (!encendido || !jamesEn || !visible() || !pidio()) return;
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
            else if (encendido && aviso > visto()) abrirConversacion();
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
    const abrirConversacion = async motivo => {
      try { sessionStorage.setItem('jbAyuda', '1'); } catch (e) { /* opcional */ }
      enMemoria = true;
      await presentarse(false);
      if (!uid) return;
      const lista = el('div', 'lv-list');
      caja.replaceChildren(cabecera('James, tu barbero', 'Cerrar', cerrar),
        el('div', 'lv-note', 'Por ahora la barbería no puede contactarte por WhatsApp. Si necesitas algo, conversemos aquí.'), lista);
      caja.hidden = false;
      chat = abrirChat(uid, 'cliente', lista, async id => {
        avisarPush(id);
        if (mio) await mio.update({ msg: TS });
      });
      caja.append(chat.form);
      if (motivo) await chat.mandar(motivo);
      marcarVisto();
      pintar();
    };
    oyentes.push(() => {
      if (encendido) presentarse(true); else { retirar(); cerrar(); }
      pintar();
    });
    boton.onclick = () => abrirConversacion();
    ayuda({ abrir: abrirConversacion, disponible: () => jamesEn, cerrar: () => cerrar() });
    const alCambiar = s => {
      // Las páginas antiguas que quedaron abiertas no llevan "v2-" y se ignoran.
      jamesEn = Object.keys(s.val() || {}).some(k => k.startsWith('v2-'));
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
    // El prefijo deja ver en Firebase qué equipo marca a James en línea.
    const equipo = esTv ? 'tv' : /; wv\)/.test(navigator.userAgent) ? 'app' : /Android|iPhone|iPad/.test(navigator.userAgent) ? 'celular' : 'pc';
    const presencia = db.ref(`envivo/james/v2-${equipo}-${conn}`);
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
    let alarmaEl = null, repetir = null, finAlarma = null;
    function callar() {
      clearInterval(repetir);
      if (navigator.userActivation?.hasBeenActive &&
          typeof navigator.vibrate === 'function') navigator.vibrate(0);
      clearTimeout(finAlarma);
      if (alarmaEl) alarmaEl.remove();
      alarmaEl = null;
    }
    function alarma(c) {
      callar();
      if (!encendido) return;
      if (esTv) {
        // La TV la ve todo el local: ni nombre, ni mensaje, ni órdenes para nadie.
        alarmaEl = el('div', 'lv-aviso-tv');
        alarmaEl.setAttribute('role', 'status');
        alarmaEl.append(el('strong', '', '💬 Atención en línea pendiente'), el('span', '', 'Chat de clientes · tecla 0'));
        document.body.append(alarmaEl);
        let toques = 0;
        sonar();
        repetir = setInterval(() => { if (++toques < 3) sonar(); else clearInterval(repetir); }, 900);
        finAlarma = setTimeout(callar, 60000);
        return;
      }
      alarmaEl = el('div', 'lv-alarma');
      alarmaEl.setAttribute('role', 'alertdialog');
      const ver = el('button', '', 'Responder');
      const no = el('button', '', 'Silenciar');
      ver.type = no.type = 'button';
      ver.onclick = () => { callar(); if (chat) chat.parar(); chat = null; caja.hidden = false; conversar(c); pintar(); };
      no.onclick = callar;
      alarmaEl.append(el('div', '', `💬 ${c.nombre} te escribió`), ver, no);
      document.body.append(alarmaEl);
      let veces = 0;
      const timbre = () => {
        if (veces++ > 40) return clearInterval(repetir);
        sonar(); setTimeout(sonar, 300);
        if (navigator.userActivation?.hasBeenActive &&
            typeof navigator.vibrate === 'function') navigator.vibrate([400, 150, 400]);
      };
      timbre();
      repetir = setInterval(timbre, 1500);
    }
    /* Abre el agendador del panel con los datos del cliente ya puestos. */
    let porAgendar = null;
    function agendar(c) {
      porAgendar = c;
      cerrar();
      document.getElementById('jbAgendarClienteAbrir').click();
      document.getElementById('jbAgendarNombre').value = c.nombre === 'Visitante' ? '' : c.nombre;
      document.getElementById('jbAgendarTelefono').value = c.telefono;
    }
    window.addEventListener('jb-staff-reserva-creada', e => {
      const c = porAgendar, d = e.detail || {};
      const fin = v => String(v || '').replace(/\D/g, '').slice(-8);
      if (!c || !(fin(c.telefono) ? fin(c.telefono) === fin(d.phone) : c.nombre === d.name)) return;
      porAgendar = null;
      const texto = `✅ Listo, quedaste agendado el ${d.date.split('-').reverse().join('-')} a las ${d.time} (${d.services.join(' + ')}).`;
      db.ref(`envivo/chats/${c.uid}`).update({ [`mensajes/${db.ref(`envivo/chats/${c.uid}/mensajes`).push().key}`]: { de: 'james', texto, t: TS }, ultimaActividad: TS })
        .then(() => db.ref(`envivo/avisos/${c.uid}`).set(TS)).catch(fallo);
    });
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
      if (!encendido) { boton.hidden = true; return; }
      const n = [...gente.values()].filter(c => c.en).length;
      const nuevos = [...gente.values()].some(c => c.nuevo);
      // En la TV el botón se ve siempre: sin sesión sirve para entrar.
      boton.hidden = (!activo && !esTv) || !caja.hidden;
      document.body.classList.toggle('lv-abierto', !caja.hidden);
      if (esTv && activo) {
        const quiere = !caja.hidden || enTv();
        if (quiere !== anunciado) {
          anunciado = quiere;
          if (quiere) conectar(); else presencia.remove().catch(fallo);
        }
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
    const enTv = () => { try { return Number(localStorage.getItem('jbTvAtiende') || 0) > Date.now(); } catch (e) { return false; } };
    if (esTv) setInterval(() => { if (anunciado && caja.hidden && !enTv()) pintar(); }, 60000);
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
      caja.classList.remove('lv-escribe');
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
      if (esTv) {
        const b = el('button', 'lv-dictar', enTv() ? '0 · 🟢 Atendiendo en la TV (apagar)' : '0 · ⚪ Atender desde la TV');
        b.type = 'button';
        b.dataset.uid = 'atender';
        b.onclick = () => {
          try { localStorage.setItem('jbTvAtiende', enTv() ? '0' : String(Date.now() + 9 * 3600000)); } catch (e) { fallo(e); }
          pintar();
        };
        cont.before(b);
        [...cont.querySelectorAll('.lv-row')].slice(0, 9).forEach((fila, i) => { fila.dataset.n = i + 1; fila.prepend(`${i + 1} · `); });
      }
      if (esTv) (caja.querySelector(`[data-uid="${enfocado}"]`) || cont.querySelector('button') || caja.querySelector('button')).focus();
    }
    function conversar(c) {
      caja.classList.remove('lv-escribe');
      c.nuevo = false;
      const msgs = el('div', 'lv-list');
      caja.replaceChildren(cabecera(c.nombre, 'Volver', () => { chat.parar(); chat = null; pintar(); }),
        el('div', 'lv-note', describir(c)), msgs);
      chat = abrirChat(c.uid, 'james', msgs, () => db.ref(`envivo/avisos/${c.uid}`).set(TS));
      caja.append(chat.form);
      if (esTv) chat.form.querySelector('.lv-dictar').focus();
      if (document.getElementById('jbAgendarClienteAbrir')) {
        const b = el('button', 'lv-agendar', '📅 Agendar a este cliente');
        b.type = 'button';
        b.onclick = () => agendar(c);
        chat.form.prepend(b);
      }
    }
    boton.onclick = () => { if (esTv && !activo) return entrar(); caja.hidden = false; pintar(); };

    /* Control remoto: 0 abre, números responden, flechas mueven, OK elige, Atrás vuelve. */
    if (esTv) window.jbChatTecla = e => {
      if (!encendido || document.body.classList.contains('tv-chat-open')) return;
      // Algunos controles de TV mandan solo el código del número, sin e.key.
      const c = e.keyCode, num = c >= 48 && c <= 57 ? c - 48 : c >= 96 && c <= 105 ? c - 96 : -1;
      const k = (!e.key || e.key === 'Unidentified') && num >= 0 ? String(num) : e.key || '', ok = k === 'Enter' || c === 13 || c === 23;
      const atras = ['Escape', 'BrowserBack', 'Back', 'GoBack', 'XF86Back'].includes(k) || e.keyCode === 4;
      const foco = document.activeElement;
      const mover = (raiz, paso) => {
        const items = [...raiz.querySelectorAll('button,input')].filter(n => n.offsetParent !== null || n.getClientRects().length);
        if (items.length) items[(items.indexOf(foco) + paso + items.length) % items.length].focus();
      };
      const tragar = () => { e.stopImmediatePropagation(); e.preventDefault(); };
      if (alarmaEl && k === '0') callar(); // el aviso no bloquea el control
      if (caja.hidden) {
        if (k === '0' || (ok && e.target === boton)) { tragar(); if (!e.repeat) boton.click(); }
        return;
      }
      e.stopImmediatePropagation();
      if (foco && foco.tagName === 'INPUT' && caja.contains(foco)) {
        if (atras || (k === 'Backspace' && !foco.value)) {
          e.preventDefault();
          const dictar = caja.querySelector('.lv-dictar');
          if (dictar && caja.classList.contains('lv-escribe')) {
            foco.form.hidden = true;
            caja.classList.remove('lv-escribe');
            dictar.focus();
          } else caja.querySelector('.lv-head button').click();
        }
        return;
      }
      if (atras || k === 'Backspace') {
        e.preventDefault();
        if (!e.repeat) caja.querySelector('.lv-head button').click();
      } else if (/^[0-9]$/.test(k)) {
        e.preventDefault();
        const destino = caja.querySelector(k === '0' ? '.lv-dictar' : `[data-n="${k}"]`);
        if (destino && !e.repeat) destino.click();
      } else if (k.startsWith('Arrow')) {
        e.preventDefault();
        mover(caja, k === 'ArrowDown' || k === 'ArrowRight' ? 1 : -1);
      } else if (ok && foco && foco.tagName === 'BUTTON') {
        e.preventDefault();
        if (!e.repeat) foco.click();
      }
    };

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
        // Al abrir desde la notificación, un mensaje de hace menos de 2 minutos también suena.
        const escribio = c ? msg > c.msg : msg > 0 && (!primeraCarga || ahora - msg < 120000);
        if (!c) { c = { uid, msg: 0 }; gente.set(uid, c); }
        const cambio = c.telefono !== String(ultimo.telefono || '');
        Object.assign(c, { en: true, nombre: ultimo.nombre || 'Visitante', telefono: String(ultimo.telefono || ''), msg: Math.max(msg, c.msg) });
        if (cambio) reserva(c).then(texto => { c.reserva = texto; pintar(); });
        if (escribio && !(chat && chat.uid === uid)) c.nuevo = true;
        if (escribio && !(chat && chat.uid === uid)) alarma(c);
        else if (escribio || (llega && !primeraCarga)) avisar = true;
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
      const atendiendo = () => encendido && activo && visible() && (!esTv || !caja.hidden || enTv());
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
        callar();
        cerrar();
        gente.clear();
        primeraCarga = true;
      }
      pintar();
    });
    oyentes.push(() => {
      if (encendido) conectar();
      else { callar(); cerrar(); anunciado = false; presencia.remove().catch(fallo); }
      pintar();
    });
    if (esTv) pintar();
  }

  if (esPanel) panel(); else cliente();
  const cambiar = valor => { encendido = valor; oyentes.forEach(f => f()); };
  // Si no se puede leer (reglas sin publicar), el chat sigue como antes.
  db.ref('sistema/chatActivo').on('value', s => cambiar(s.val() !== false), e => { fallo(e); cambiar(true); });
})();
