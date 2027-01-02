/* Club Filo: puntos James Barbershop. 1 peso pagado = 1 punto. Cambia los premios aquí. */
(function (root) {
  'use strict';
  const PREMIOS = {
    chico: { visitas: 3, puntos: 30000, texto: '$5.000 de descuento' },
    oro: { visitas: 5, puntos: 50000, texto: 'Corte gratis (hasta $12.000)' }
  };
  const DIA = 864e5, VENCE = 180 * DIA, AUSENTE = 30 * DIA;
  function saldo(reclamos, canjes, ahora) {
    const hechos = Object.values(reclamos || {}).filter(r => !r.anulado).map(r => ({ ts: r.ts, monto: r.monto }))
      .concat(Object.values(canjes || {})).sort((a, b) => a.ts - b.ts);
    const c = { puntos: 0, visitas: 0, ultima: 0 };
    hechos.forEach(h => {
      if (c.ultima && h.ts - c.ultima > VENCE) { c.puntos = 0; c.visitas = 0; }
      if (h.tipo) { c.puntos = Math.max(0, c.puntos - PREMIOS[h.tipo].puntos); c.visitas = 0; }
      else { c.puntos += h.monto; c.visitas += 1; c.ultima = h.ts; }
    });
    if (c.ultima && ahora - c.ultima > VENCE) { c.puntos = 0; c.visitas = 0; }
    return c;
  }
  const puede = (c, tipo) => c.visitas >= PREMIOS[tipo].visitas && c.puntos >= PREMIOS[tipo].puntos;
  // Monto según la lista de precios (el nombre más largo primero: algunos servicios llevan «+»).
  function precio(servicios, lista) {
    let resto = String(servicios || '').toLowerCase(), total = 0;
    (lista || []).slice().sort((a, b) => b.nombre.length - a.nombre.length).forEach(x => {
      const n = x.nombre.toLowerCase();
      if (resto.includes(n)) { total += x.precio; resto = resto.replace(n, ' '); }
    });
    return total;
  }
  if (typeof module === 'object' && module.exports) { module.exports = { saldo, puede, precio, PREMIOS }; return; }
  if (root.JB_TV === true && !document.getElementById('tv-fuegos')) return;

  const el = (tag, props, ...hijos) => { const n = Object.assign(document.createElement(tag), props); n.append(...hijos.filter(Boolean)); return n; };
  const fmt = n => Number(n || 0).toLocaleString('es-CL');
  const boton = (texto, accion, suave) => el('button', { type: 'button', textContent: texto, onclick: accion, className: suave ? 'cf-b cf-s' : 'cf-b' });
  const falta = c => Object.values(PREMIOS).map(p => {
    const v = Math.max(0, p.visitas - c.visitas), s = Math.max(0, p.puntos - c.puntos);
    return p.texto + ': ' + (v || s ? 'faltan ' + [v && v + (v === 1 ? ' visita' : ' visitas'), s && fmt(s) + ' puntos'].filter(Boolean).join(' y ') : '¡disponible!');
  });
  const esperar = fn => { const t = setInterval(() => { if (root.firebase && firebase.apps.length) { clearInterval(t); fn(); } }, 300); };

  function ventana(etiqueta) {
    document.head.append(el('style', { textContent:
      '#cf-abrir{position:fixed;left:12px;bottom:calc(12px + env(safe-area-inset-bottom,0px));z-index:2147482000}' +
      '#cf-caja{position:fixed;inset:0;z-index:2147482500;background:#000c;display:none;overflow:auto;padding:16px}' +
      '#cf-caja>div{max-width:440px;margin:0 auto;background:#14120e;color:#fff;border:2px solid #d9b868;border-radius:16px;padding:18px;font:15px/1.45 system-ui,sans-serif}' +
      '#cf-caja h3{margin:14px 0 6px;color:#ffd36a}#cf-caja input,#cf-caja select{width:100%;box-sizing:border-box;margin:4px 0;padding:10px;border-radius:8px;border:1px solid #6b6252;background:#201d17;color:#fff}' +
      '#cf-caja input[type=checkbox]{width:auto;margin-right:8px}' +
      '.cf-b{min-height:44px;margin:4px 4px 0 0;padding:8px 16px;border-radius:999px;border:0;background:#d9b868;color:#171106;font:800 14px system-ui,sans-serif;cursor:pointer}' +
      '.cf-s{background:#14120e;color:#fff;border:1px solid #d9b868}.cf-b:disabled{opacity:.4}' }));
    const cuerpo = el('div'), caja = el('div', { id: 'cf-caja' });
    const abrir = boton(etiqueta, () => { caja.style.display = 'block'; }); abrir.id = 'cf-abrir';
    caja.append(el('div', {}, boton('Cerrar', () => { caja.style.display = 'none'; }, true), cuerpo));
    abrir.dataset.cf = caja.dataset.cf = '1';
    document.body.append(abrir, caja);
    return { cuerpo, abrir, caja };
  }

  const hoyChile = () => new Date().toLocaleDateString('sv-SE', { timeZone: 'America/Santiago' });
  const azar = () => Array.from(crypto.getRandomValues(new Uint8Array(10)), n => (n % 36).toString(36)).join('');

  // ── TV: QR que cambia cada 3 minutos + fuegos al canjear ──
  function tv() {
    esperar(() => {
      let ultimo;
      firebase.database().ref('club/evento').on('value', s => {
        const id = (s.val() || {}).id || null;
        if (ultimo !== undefined && id && id.startsWith('-') && id !== ultimo && root.tvFuegos) root.tvFuegos();
        ultimo = id;
      });
      // La TV entra con una cuenta propia (sesión aparte, no toca el resto del panel).
      let app;
      try { app = firebase.app('jb-tv'); } catch (e) { app = firebase.initializeApp(firebase.app().options, 'jb-tv'); }
      const auth = app.auth(), db = app.database();
      const marco = el('div'), lienzo = el('div');
      marco.style.cssText = 'position:fixed;right:14px;bottom:14px;z-index:2147482000;display:none;background:#14120e;border:3px solid #ffd36a;border-radius:16px;padding:12px;text-align:center;color:#ffd36a;font:800 15px system-ui,sans-serif';
      marco.append(el('div', { textContent: '✂️ Club Filo' }), lienzo, el('div', { textContent: 'Escanea y suma puntos' }));
      marco.dataset.cf = '1';
      document.body.append(marco);
      // Sin escribir nada en la TV: muestra un número y se autoriza desde el panel.
      let autorizada = false, permiso;
      const numero = String(1000 + Math.floor(Math.random() * 9000));
      auth.onAuthStateChanged(u => {
        if (!u) { auth.signInAnonymously().catch(e => console.error('Club Filo TV:', e)); return; }
        if (permiso) permiso.off();
        permiso = db.ref('club/tvs/' + u.uid);
        permiso.on('value', s => {
          autorizada = s.val() === true;
          const pendiente = db.ref('club/tv_pendientes/' + u.uid);
          if (autorizada) { pendiente.remove(); revisar(); return; }
          pendiente.set({ numero, ts: Date.now() }).catch(e => console.error('Club Filo TV:', e));
          lienzo.replaceChildren(); lienzo.textContent = 'Autoriza esta TV en el panel: ' + numero;
          marco.style.display = 'block';
        }, e => console.error('Club Filo TV:', e));
      });
      let codigo = '', anterior = '', cambio = 0;
      function revisar() {
        if (!autorizada || !root.QRCode || !tvLastReservas) return;
        if (!activo) { db.ref('club/qr').remove().catch(e => console.error('Club Filo TV:', e)); return; }
        const ahora = horaActualMin(), activas = {};
        tvLastReservas.forEach(r => {
          const ini = h2m(r.hora), dur = Number(r.duracionMinutos || r.duracion) || 30;
          const monto = precio(r.servicios || r.servicio, (root.DEMO_BRAND || {}).services);
          if (r.fecha === hoyStr() && monto > 0 && ahora >= ini - 60 && ahora <= ini + dur + 60 &&
              !/^cancelad/i.test(r.estado || '')) activas[r._key] = monto;
        });
        const nuevo = Date.now() - cambio > 180000;
        if (nuevo) { anterior = codigo || azar(); codigo = azar(); cambio = Date.now(); }
        db.ref('club/qr').set({ codigo, anterior, activas }).then(() => {
          marco.style.display = Object.keys(activas).length ? 'block' : 'none';
          if (nuevo || !lienzo.querySelector('canvas, img')) {
            lienzo.replaceChildren(); lienzo.style.cssText = 'background:#fff3cc;padding:8px;margin:8px 0;border-radius:8px';
            new QRCode(lienzo, { text: new URL('./agendar.html?club=' + codigo, location.href).href, width: 150, height: 150, colorDark: '#14120e', colorLight: '#fff3cc' });
          }
        }).catch(e => { marco.style.display = 'none'; console.error('Club Filo TV:', e); });
      }
      document.head.append(el('script', { src: 'https://cdnjs.cloudflare.com/ajax/libs/qrcodejs/1.0.0/qrcode.min.js', onload: revisar }));
      setInterval(revisar, 20000);
    });
  }

  // ── Cliente: entra con Google y, si escaneó el QR, suma solo ──
  function cliente() {
    const v = ventana('✂️ Club Filo');
    const codigo = new URLSearchParams(location.search).get('club');
    if (codigo) v.caja.style.display = 'block';
    const aviso = el('p');
    const esperarAuth = setInterval(() => {
      const base = root.JB_BOOKING_AUTH; if (!base) return;
      clearInterval(esperarAuth);
      let app;
      try { app = firebase.app('jb-club'); } catch (e) { app = firebase.initializeApp(base.app.options, 'jb-club'); }
      const auth = app.auth(), db = app.database();
      const ocho = t => String(t || '').replace(/\D/g, '').slice(-8);
      let refs = [], miembro, reclamos = {}, canjes = {}, visto, intentado = false;
      const fallo = e => { console.error('Club Filo:', e); aviso.textContent = 'No se pudo completar. Inténtalo de nuevo.'; };
      const conGoogle = () => auth.currentUser && !auth.currentUser.isAnonymous;
      function entrar() {
        auth.signInWithPopup(new firebase.auth.GoogleAuthProvider()).catch(fallo);
      }
      async function sumar() {
        if (!codigo || intentado || !miembro || ocho(miembro.telefono).length !== 8) return;
        intentado = true;
        const uid = auth.currentUser.uid;
        aviso.textContent = 'Buscando tu reserva…';
        const activas = await db.ref('club/qr/activas').once('value').then(s => s.val() || {}, e => { console.warn('Club Filo:', e); return null; });
        if (!activas) { fallo(new Error('sin acceso a las reservas activas')); return; }
        // Firebase solo acepta la reserva cuyo WhatsApp coincide con el del cliente.
        for (const [id, monto] of Object.entries(activas)) {
          try {
            await db.ref('club/reclamos/' + id).set({ uid, monto, codigo, fono: ocho(miembro.telefono), ts: firebase.database.ServerValue.TIMESTAMP });
          } catch (e) { continue; }
          aviso.textContent = '¡Sumaste ' + fmt(monto) + ' puntos!';
          v.caja.style.display = 'none';
          if (root.jbFuegoReserva) root.jbFuegoReserva();
          setTimeout(() => { v.caja.style.display = 'block'; }, 4500);
          return;
        }
        aviso.textContent = 'No se pudo sumar. Revisa que tu WhatsApp sea el mismo de la reserva, que estés en tu horario y escanea de nuevo el QR de la TV. Cada reserva suma una sola vez.';
      }
      function pintar() {
        v.cuerpo.replaceChildren(el('h3', { textContent: 'Club Filo' }), aviso);
        if (!conGoogle()) {
          v.cuerpo.append(el('p', { textContent: 'Cada peso es 1 punto. Súmalos escaneando el QR de la TV durante tu hora.' }), boton('Entrar con Google', entrar));
          return;
        }
        if (miembro === undefined) return;
        if (!miembro || ocho(miembro.telefono).length !== 8) {
          const nombre = el('input', { placeholder: 'Tu nombre', value: auth.currentUser.displayName || '', maxLength: 60 });
          const fono = el('input', { placeholder: 'El WhatsApp con que reservas: 9 1234 5678', type: 'tel', maxLength: 20 });
          const acepta = el('input', { type: 'checkbox' });
          v.cuerpo.append(nombre, fono, el('label', {}, acepta, 'Acepto recordatorios por WhatsApp'), el('br'), boton('Unirme', () => {
            if (!nombre.value.trim() || ocho(fono.value).length !== 8) { aviso.textContent = 'Escribe tu nombre y tu WhatsApp completo.'; return; }
            intentado = false;
            db.ref('club/miembros/' + auth.currentUser.uid).set({ nombre: nombre.value.trim(), telefono: fono.value.trim(),
              whatsapp: acepta.checked, creado: Date.now() }).catch(fallo);
          }));
          return;
        }
        const c = saldo(reclamos, canjes, Date.now());
        v.cuerpo.append(el('p', { textContent: 'Hola, ' + miembro.nombre + '. WhatsApp: ' + miembro.telefono }),
          el('h3', { textContent: fmt(c.puntos) + ' puntos · ' + c.visitas + ' visitas' }),
          ...falta(c).map(t => el('p', { textContent: t })));
      }
      function escuchar() {
        refs.forEach(r => r.off()); refs = []; miembro = undefined; reclamos = {}; canjes = {}; visto = undefined;
        if (conGoogle()) {
          const uid = auth.currentUser.uid;
          const m = db.ref('club/miembros/' + uid), r = db.ref('club/reclamos').orderByChild('uid').equalTo(uid), c = db.ref('club/canjes/' + uid);
          refs = [m, r, c];
          m.on('value', s => { miembro = s.val(); pintar(); sumar(); }, fallo);
          r.on('value', s => { reclamos = s.val() || {}; pintar(); }, fallo);
          c.on('value', s => {
            canjes = s.val() || {};
            const n = Object.keys(canjes).length;
            if (visto !== undefined && n > visto && root.jbFuegoReserva) { v.caja.style.display = 'none'; root.jbFuegoReserva(); }
            visto = n; pintar();
          }, fallo);
        }
        pintar();
      }
      auth.onAuthStateChanged(escuchar);
    }, 300);
  }

  // ── Panel: avisos, canjes y corrección de errores ──
  function panel() {
    const STAFF = ['james@palmacodes.cl', 'palmacodes@palmacodes.cl'];
    const v = ventana('✂️ Club Filo'); v.abrir.hidden = true;
    const banda = el('button', { type: 'button', hidden: true, onclick: () => { v.caja.style.display = 'block'; banda.remove(); } });
    banda.style.cssText = 'position:fixed;left:8px;right:8px;top:calc(8px + env(safe-area-inset-top,0px));z-index:2147482400;padding:14px;border-radius:12px;border:3px solid #fff;background:#c4161c;color:#fff;font:800 16px system-ui,sans-serif;cursor:pointer';
    banda.dataset.cf = '1';
    document.body.append(banda);
    const db = firebase.database();
    let pendientes = {}, miembros = {}, reclamos = {}, canjes = {}, elegido = '', conHora = new Set(), refs = [];
    const buscar = el('input', { placeholder: 'Buscar cliente por nombre', oninput: () => pintar() });
    const zona = el('div'), aviso = el('p');
    v.cuerpo.append(el('h3', { textContent: 'Club Filo' }), buscar, aviso, zona);
    const fallo = e => { console.error('Club Filo:', e); aviso.textContent = 'No se pudo: ' + e.message; };
    const fono = t => String(t || '').replace(/\D/g, '').slice(-8);
    const suyos = uid => Object.fromEntries(Object.entries(reclamos).filter(([, r]) => r.uid === uid));
    const saldoDe = uid => saldo(suyos(uid), canjes[uid], Date.now());
    function fuegos() {
      const video = el('video', { src: './fuego-reserva.mp4', muted: true, playsInline: true, autoplay: true });
      video.style.cssText = 'position:fixed;inset:0;width:100%;height:100%;object-fit:contain;background:#000d;z-index:2147483600;pointer-events:none';
      const quitar = () => video.remove();
      video.onended = video.onerror = quitar; setTimeout(quitar, 7000);
      document.body.append(video);
    }
    function canjear(uid, tipo) {
      if (!confirm('¿Canjear «' + PREMIOS[tipo].texto + '» para ' + miembros[uid].nombre + '?')) return;
      const id = db.ref('club/evento').push().key;
      db.ref('club/canjes/' + uid).transaction(actual => {
        const todos = actual || canjes[uid] || {};
        if (!puede(saldo(suyos(uid), todos, Date.now()), tipo)) return;
        return Object.assign({}, todos, { [id]: { tipo, ts: Date.now() } });
      }, undefined, false).then(r => {
        if (!r.committed) { aviso.textContent = 'Todavía no cumple los requisitos.'; return; }
        aviso.textContent = 'Canje hecho.'; fuegos();
        return db.ref('club/evento').set({ id, ts: Date.now() });
      }).catch(fallo);
    }
    function ficha(uid) {
      const m = miembros[uid], c = saldoDe(uid);
      const caja = el('div', {}, el('h3', { textContent: m.nombre }), el('p', { textContent: fmt(c.puntos) + ' puntos · ' + c.visitas + ' visitas' }));
      Object.keys(PREMIOS).forEach(tipo => { const b = boton('Canjear ' + PREMIOS[tipo].texto, () => canjear(uid, tipo)); b.disabled = !puede(c, tipo); caja.append(b); });
      caja.append(boton('Sumar visita a mano', () => {
        const n = Math.round(Number(prompt('Monto pagado por ' + m.nombre, '12000')));
        if (!(n > 0 && n <= 200000)) return;
        db.ref('club/reclamos').push({ uid, monto: n, codigo: 'manual', ts: Date.now() }).then(() => { aviso.textContent = 'Visita sumada.'; }).catch(fallo);
      }, true));
      return caja;
    }
    function pintar() {
      const ahora = Date.now(), q = buscar.value.trim().toLowerCase(), lista = Object.entries(miembros);
      const ausentes = lista.filter(([uid, m]) => {
        const ultima = saldo(suyos(uid), null, ahora).ultima;
        return m.whatsapp && fono(m.telefono).length === 8 && ultima && ahora - ultima > AUSENTE &&
          !(m.recordado > ultima) && !conHora.has(fono(m.telefono));
      });
      v.abrir.textContent = '✂️ Club Filo' + (ausentes.length ? ' · ' + ausentes.length : '');
      banda.hidden = !ausentes.length;
      banda.textContent = '🔔 ' + ausentes.length + ' cliente(s) llevan más de 30 días sin venir. Toca para recordarles.';
      zona.replaceChildren();
      Object.entries(pendientes).filter(([, t]) => ahora - t.ts < 864e5).forEach(([uid, t]) => {
        v.abrir.textContent = '✂️ Club Filo · autorizar TV';
        zona.append(boton('Autorizar TV ' + t.numero, () => {
          if (confirm('¿La TV del local muestra el número ' + t.numero + '?')) db.ref('club/tvs/' + uid).set(true).then(() => db.ref('club/tv_pendientes/' + uid).remove()).catch(fallo);
        }));
      });
      if (elegido && miembros[elegido]) zona.append(ficha(elegido));
      if (q) lista.filter(([, m]) => m.nombre.toLowerCase().includes(q)).slice(0, 8)
        .forEach(([uid, m]) => zona.append(boton(m.nombre, () => { elegido = uid; buscar.value = ''; pintar(); }, true)));
      if (ausentes.length) zona.append(el('h3', { textContent: '🔔 Recordar' }));
      ausentes.forEach(([uid, m]) => zona.append(boton('WhatsApp a ' + m.nombre, () => {
        const c = saldoDe(uid);
        const texto = 'Hola, ' + m.nombre + '. Te echamos de menos en James. Tienes ' + fmt(c.puntos) + ' puntos y ' + c.visitas +
          ' visitas en Club Filo. ' + falta(c)[1] + '. ¿Te reservo una hora?';
        root.open('https://wa.me/569' + fono(m.telefono) + '?text=' + encodeURIComponent(texto), '_blank', 'noopener');
        db.ref('club/miembros/' + uid + '/recordado').set(Date.now()).catch(fallo);
      })));
      zona.append(el('h3', { textContent: 'Últimas sumas por QR' }));
      Object.entries(reclamos).sort((a, b) => b[1].ts - a[1].ts).slice(0, 10).forEach(([id, r]) => {
        const texto = ((miembros[r.uid] || {}).nombre || 'Cliente') + ' · ' + fmt(r.monto) + ' · ' + new Date(r.ts).toLocaleString('es-CL');
        zona.append(el('p', {}, texto + (r.anulado ? ' (anulada) ' : ' '), r.anulado ? null : boton('Anular', () => {
          if (confirm('¿Anular estos puntos?')) db.ref('club/reclamos/' + id + '/anulado').set(true).catch(fallo);
        }, true)));
      });
    }
    firebase.auth().onAuthStateChanged(u => {
      refs.forEach(r => r.off()); refs = []; miembros = {}; reclamos = {}; canjes = {}; elegido = '';
      const ok = Boolean(u && STAFF.includes(String(u.email || '').toLowerCase()));
      v.abrir.hidden = !ok;
      if (!ok) { v.caja.style.display = 'none'; banda.hidden = true; zona.replaceChildren(); return; }
      const m = db.ref('club/miembros'), r = db.ref('club/reclamos'), c = db.ref('club/canjes');
      const t = db.ref('club/tv_pendientes');
      refs = [m, r, c, t];
      t.on('value', s => { pendientes = s.val() || {}; pintar(); }, fallo);
      m.on('value', s => { miembros = s.val() || {}; pintar(); }, fallo);
      r.on('value', s => { reclamos = s.val() || {}; pintar(); }, fallo);
      c.on('value', s => { canjes = s.val() || {}; pintar(); }, fallo);
      db.ref('reservas').orderByChild('fecha').startAt(hoyChile()).once('value').then(s => {
        conHora = new Set(Object.values(s.val() || {}).filter(x => !/^cancelad/i.test(x.estado || '')).map(x => fono(x.telefono)));
        pintar();
      }).catch(fallo);
    });
  }

  const modo = document.currentScript && document.currentScript.dataset.modo;
  // Interruptor general (se maneja desde el panel). Sin encender, todo queda oculto.
  let activo = false;
  function interruptor() {
    const ref = firebase.apps[0].database().ref('club/evento');
    let boton_ = null;
    if (modo === 'panel') {
      boton_ = boton('', () => {
        if (!confirm(activo ? '¿Ocultar el sistema de puntos en todos lados?' : '¿Mostrar el sistema de puntos?')) return;
        ref.set({ id: activo ? 'off' : 'on', ts: Date.now() }).catch(e => alert('No se pudo cambiar: ' + e.message));
      }, true);
      boton_.style.cssText = 'position:fixed;left:12px;bottom:calc(68px + env(safe-area-inset-bottom,0px));z-index:2147482000;background:#14120e;color:#fff;border:1px solid #d9b868;border-radius:999px;padding:10px 14px';
      boton_.hidden = true; document.body.append(boton_);
      firebase.auth().onAuthStateChanged(u => { boton_.hidden = !(u && ['james@palmacodes.cl', 'palmacodes@palmacodes.cl'].includes(String(u.email || '').toLowerCase())); });
    }
    ref.on('value', s => {
      const id = (s.val() || {}).id;
      activo = Boolean(id && id !== 'off');
      document.documentElement.classList.toggle('cf-on', activo);
      if (boton_) boton_.textContent = activo ? 'Puntos: ENCENDIDOS · ocultar' : 'Puntos: OCULTOS · activar';
    }, e => console.error('Club Filo:', e));
  }
  const iniciar = () => {
    document.head.append(el('style', { textContent: 'html:not(.cf-on) [data-cf]{display:none!important}' }));
    if (modo !== 'cliente' || root.JB_TV !== true) esperar(interruptor);
    if (modo === 'tv') tv();
    else if (modo === 'panel') esperar(panel);
    else if (modo === 'cliente' && root.JB_TV !== true) esperar(cliente);
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', iniciar); else iniciar();
})(typeof window === 'object' ? window : globalThis);
