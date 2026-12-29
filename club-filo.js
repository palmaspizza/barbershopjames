/* Club Filo: puntos James Barbershop. 1 peso pagado = 1 punto. Cambia los premios aquí. */
(function (root) {
  'use strict';
  const PREMIOS = {
    chico: { visitas: 4, puntos: 40, texto: '$5.000 de descuento' },
    oro: { visitas: 5, puntos: 50, texto: 'Corte gratis (hasta $12.000)' }
  };
  const DIA = 864e5, VENCE = 180 * DIA, AUSENTE = 30 * DIA;
  function saldo(reclamos, canjes, ahora) {
    const hechos = Object.values(reclamos || {}).filter(r => r.ok && !r.anulado).map(r => ({ ts: r.ts, monto: r.monto }))
      .concat(Object.values(canjes || {})).sort((a, b) => a.ts - b.ts);
    const c = { puntos: 0, visitas: 0, ultima: 0 };
    hechos.forEach(h => {
      if (c.ultima && h.ts - c.ultima > VENCE) { c.puntos = 0; c.visitas = 0; }
      if (h.tipo) { c.puntos = Math.max(0, c.puntos - PREMIOS[h.tipo].puntos); c.visitas = 0; }
      else { c.puntos += Math.floor(h.monto / 1000); const dia = new Date(h.ts).toLocaleDateString('sv-SE', { timeZone: 'America/Santiago' }); if (dia !== c.dia) c.visitas += 1; c.dia = dia; c.ultima = h.ts; }
    });
    if (c.ultima && ahora - c.ultima > VENCE) { c.puntos = 0; c.visitas = 0; }
    return c;
  }
  function frase(c) {
    const falta = p => { const v = p.visitas - c.visitas; return v > 0 ? v + (v === 1 ? ' visita más' : ' visitas más') : (p.puntos - c.puntos) + ' puntos más'; };
    const ok = p => c.visitas >= p.visitas && c.puntos >= p.puntos;
    if (ok(PREMIOS.oro)) return '🎁 ¡Corte GRATIS listo!';
    if (ok(PREMIOS.chico)) return '💸 $5.000 listo · o ' + falta(PREMIOS.oro) + ' = 🎁';
    return falta(PREMIOS.chico) + ' = 💸 $5.000';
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

  const svg = d => '<svg viewBox="0 0 24 24" width="1.3em" height="1.3em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:-.25em;flex:0 0 auto">' + d + '</svg>';
  const REGALO = svg('<path d="M20 12v9H4v-9M2 7h20v5H2zM12 22V7M12 7H7.5a2.5 2.5 0 1 1 0-5C11 2 12 7 12 7zM12 7h4.500a2.500 2.500 0 1 0 0-5C13 2 12 7 12 7z"/>');
  const QR = svg('<path d="M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h3v3h-3zM21 14v.01M21 21h-4M21 17v4"/>');
  const PERSONA = svg('<circle cx="12" cy="8" r="4"/><path d="M4 21c0-4 3.600-7 8-7s8 3 8 7"/>');
  const html = (tag, clase, contenido) => el(tag, { className: clase, innerHTML: contenido });
  const PASOS = '<div class="cf-pasos"><span>' + PERSONA + 'Entra con Google</span><span>' + QR + 'Escanea en la TV</span><span>' + REGALO + 'Canjea tu premio</span></div>';
  const PREMIO = '<b class="cf-t">Tu corte puede salir <i>gratis</i></b><span>1 punto por cada $1.000</span><span>4 visitas y 40 puntos: $5.000 de descuento</span><span>5 visitas y 50 puntos: corte gratis</span>';
  function estilos() {
    document.head.append(el('style', { textContent:
      '.cf-t{font:800 1.5em/1.15 Georgia,serif;color:#fff}.cf-t i{color:#5fe3a6}' +
      '.cf-promo{position:relative;z-index:2;display:grid;gap:5px;margin-top:12px;padding:14px;border-radius:16px;border:2px solid #35d695;background:rgba(6,20,14,.94);color:#fff;font:600 14px/1.35 system-ui,sans-serif;text-align:left;animation:cfBrillo 2s ease-in-out infinite}' +
      '.cf-pasos{display:grid;grid-template-columns:repeat(3,1fr);gap:6px;margin:6px 0;text-align:center;color:#7ff0bd}.cf-pasos span{display:grid;justify-items:center;gap:4px;font-size:.85em}.cf-pasos svg{font-size:1.6em}' +
      '.cf-cta{display:flex;align-items:center;justify-content:center;gap:8px;width:100%;min-height:48px;border:0;border-radius:999px;background:linear-gradient(135deg,#17a86b,#0b6b45);color:#fff;text-shadow:none!important;font:800 15px system-ui,sans-serif;cursor:pointer}' +
      '.cf-fondo{position:absolute;inset:0;background-size:cover;background-position:center;opacity:0;transition:opacity 1.500s;pointer-events:none}' +
      '@keyframes cfBrillo{50%{box-shadow:0 0 22px 3px rgba(53,214,149,.7)}}@media(prefers-reduced-motion:reduce){.cf-promo,.cf-tv{animation:none!important}}' }));
  }
  // Carrusel de las mismas fotos de la TV, en tamaño moderado.
  function carrusel(cont, db) {
    const capas = [el('div', { className: 'cf-fondo' }), el('div', { className: 'cf-fondo' })];
    const velo = el('div'); velo.style.cssText = 'position:absolute;inset:0;background:linear-gradient(90deg,rgba(8,7,5,.75),rgba(8,7,5,.45));pointer-events:none';
    cont.prepend(...capas, velo);
    let fotos = [], n = 0;
    const pasar = () => {
      if (!fotos.length) return;
      const url = fotos[n % fotos.length], capa = capas[n % 2], img = new Image(); n++;
      img.onload = () => { capa.style.backgroundImage = 'url("' + url + '")'; capa.style.opacity = 1; capas[n % 2].style.opacity = 0; };
      img.src = url;
    };
    db.ref('media_gallery').on('value', s => {
      const g = s.val() || {};
      fotos = [...Object.values(g.services || {}), ...Object.values(g.extras || {})].map(x => x && x.imageUrl)
        .filter(u => /^https:\/\/res\.cloudinary\.com\//.test(u)).map(u => u.replace('/upload/', '/upload/f_auto,q_auto:good,c_limit,w_1000/'));
      pasar();
    }, e => console.warn('Club Filo fotos:', e));
    setInterval(pasar, 6000);
  }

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
        if (ultimo !== undefined && id && id !== ultimo && root.tvFuegos) root.tvFuegos();
        ultimo = id;
      });
      // La TV entra con una cuenta propia (sesión aparte, no toca el resto del panel).
      let app;
      try { app = firebase.app('jb-tv'); } catch (e) { app = firebase.initializeApp(firebase.app().options, 'jb-tv'); }
      const auth = app.auth(), db = app.database();
      estilos();
      const lienzo = el('div', { className: 'cf-qr' });
      const marco = html('div', 'cf-tv', '<div class="cf-logo"><img src="logo.jpg" alt="James"></div><div class="cf-info">' + PREMIO + PASOS + '</div>');
      marco.append(lienzo);
      document.head.append(el('style', { textContent:
        '.showreel-panel.cf-on>.showreel-content{display:none}.showreel-panel.cf-on{position:relative;overflow:hidden;flex-shrink:0;min-height:clamp(180px,25vh,300px)!important}' +
        '.cf-tv{position:relative;z-index:2;display:flex;align-items:center;gap:1.200vw;height:100%;padding:10px 14px;box-sizing:border-box;color:#fff;font:600 clamp(11px,.9vw,17px)/1.35 system-ui,sans-serif}' +
        '.cf-info{flex:1;min-width:0;display:grid;gap:2px;text-shadow:0 1px 4px #000}' +
        '.cf-logo{flex:0 0 auto;padding:5px;border-radius:50%;background:conic-gradient(#ffd36a,#7a5a1c,#fff3cc,#7a5a1c,#ffd36a);animation:cfBrillo 2s ease-in-out infinite}.cf-logo img{display:block;width:clamp(64px,7vw,130px);aspect-ratio:1;border-radius:50%;object-fit:cover}' +
        '.cf-qr{flex:0 0 auto;width:clamp(110px,10vw,170px);text-align:center;padding:8px;border-radius:12px;background:#fff3cc;color:#171106;font-weight:800}.cf-qr canvas,.cf-qr img{width:100%!important;height:auto!important}' }));
      const panelTv = document.querySelector('.showreel-panel');
      if (panelTv) { panelTv.classList.add('cf-on'); panelTv.append(marco); carrusel(panelTv, firebase.database()); }
      const esperarQr = () => { lienzo.textContent = 'El QR aparece aquí durante tu hora'; };
      esperarQr();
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
        }, e => console.error('Club Filo TV:', e));
      });
      let codigo = '', anterior = '', cambio = 0;
      function revisar() {
        if (!autorizada || !root.QRCode || !tvLastReservas) return;
        const ahora = horaActualMin(), activas = {};
        tvLastReservas.forEach(r => {
          const ini = h2m(r.hora), dur = Number(r.duracionMinutos || r.duracion) || 30;
          const monto = precio(r.servicios || r.servicio, (root.DEMO_BRAND || {}).services);
          if (r.fecha === hoyStr() && monto > 0 && ahora >= ini - 1440 && ahora <= ini + dur + 60 &&
              !/^cancelad/i.test(r.estado || '')) activas[r._key] = monto;
        });
        const nuevo = Date.now() - cambio > 180000;
        if (nuevo) { anterior = codigo || azar(); codigo = azar(); cambio = Date.now(); }
        db.ref('club/qr').set({ codigo, anterior, activas }).then(() => {
          if (!Object.keys(activas).length) esperarQr();
          else if (nuevo || !lienzo.querySelector('canvas, img')) {
            lienzo.replaceChildren();
            new QRCode(lienzo, { text: new URL('./agendar.html?club=' + codigo, location.href).href, width: 150, height: 150, colorDark: '#14120e', colorLight: '#fff3cc' });
          }
        }).catch(e => { esperarQr(); console.error('Club Filo TV:', e); });
      }
      document.head.append(el('script', { src: 'https://cdnjs.cloudflare.com/ajax/libs/qrcodejs/1.0.0/qrcode.min.js', onload: revisar }));
      setInterval(revisar, 20000);
    });
  }

  // ── Cliente: entra con Google y, si escaneó el QR, suma solo ──
  function cliente() {
    estilos();
    const v = ventana('Club Filo');
    const abrirClub = () => { v.caja.style.display = 'block'; };
    const fuego = root.jbFuegoReserva;
    const cta = () => { const b = html('button', 'cf-cta', REGALO + '<span>Quiero mi corte gratis</span>'); b.type = 'button'; b.onclick = abrirClub; return b; };
    const escudo = () => html('div', 'cf-seguro', svg('<path d="M12 3l8 3v6c0 5-3.500 8-8 9-4.500-1-8-4-8-9V6zM9 12l2 2 4-4"/>') + '<span><b>Por tu seguridad</b> entras con Google: cuida tus datos y tus puntos.</span>');
    const promo = () => { const n = html('div', 'cf-promo', PREMIO + PASOS); n.append(cta()); return n; };
    let ganado = null;
    function marcar() {
      document.querySelectorAll('.jbServItem').forEach(item => {
        const lista = (root.DEMO_BRAND || {}).services || [], texto = item.textContent.toLowerCase();
        const x = lista.filter(n => texto.includes(n.nombre.toLowerCase())).sort((a, b) => b.nombre.length - a.nombre.length)[0];
        let t = '';
        if (ganado && x) {
          if (ganado === 'oro' && /corte/i.test(x.nombre) && x.precio <= 12000) t = '🎁 GRATIS';
          else if (x.precio > 5000) t = '💸 -$5.000';
        }
        let tag = item.querySelector('.cf-tag');
        if (!t) { if (tag) tag.remove(); return; }
        if (!tag) { tag = el('span', { className: 'cf-tag' }); item.append(tag); }
        if (tag.textContent !== t) tag.textContent = t;
      });
    }
    const premio = c => { ganado = puede(c, 'oro') ? 'oro' : puede(c, 'chico') ? 'chico' : null; marcar(); };
    let turno;
    new MutationObserver(() => { clearTimeout(turno); turno = setTimeout(marcar, 250); }).observe(document.body, { childList: true, subtree: true });
    // Siempre visible: los puntos.
    v.abrir.className = 'cf-cta'; v.abrir.style.cssText = 'width:auto;padding:0 14px;border:2px solid #5fe3a6';
    const estado = texto => { v.abrir.innerHTML = REGALO + '<span></span>'; v.abrir.lastChild.textContent = texto; };
    estado('Gana un corte gratis');
    const volver = el('button', { type: 'button', textContent: '‹ Inicio', onclick: () => { const i = document.querySelector('[data-ir=inicio]'); if (i) i.click(); else if (window.jbMostrarVista) window.jbMostrarVista('inicio'); window.scrollTo(0, 0); } });
    const cabeza = el('div', { id: 'cf-header' }, volver, v.abrir);
    document.body.append(cabeza);
    document.head.append(el('style', { textContent:
      '#cf-header{position:fixed;left:0;right:0;top:0;z-index:2147482000;display:flex;justify-content:space-between;align-items:center;gap:8px;padding:calc(8px + env(safe-area-inset-top,0px)) 10px 8px;background:#050505;border-bottom:2px solid #35d695}' +
      '#cf-header>button:first-child{min-height:44px;padding:0 16px;border-radius:999px;border:2px solid #fff;background:#fff;color:#111;font:800 15px system-ui,sans-serif;text-shadow:none!important}' +
      '#cf-header #cf-abrir{position:static;margin:0;font-size:13px}' +
      'html body{padding-top:calc(64px + env(safe-area-inset-top,0px))!important}#jbFijo.ini{display:none!important}body:has(#jbChatPanel.jbOpen) #cf-header{display:none}#jbPortada .jbHero>p{display:none}' +
      '#misReservasSection#misReservasSection#misReservasSection{background:#0b0b0c!important;border:1px solid #777!important;border-radius:18px!important}' +
      'html body #misReservasSection#misReservasSection :is(h2,h3,label,summary,p){color:#fff!important;-webkit-text-fill-color:#fff!important;background:none!important}' +
      '.cf-seguro{display:flex;gap:10px;align-items:center;margin:8px 0;padding:12px;border-radius:12px;background:#0b6b45;border:2px solid #5fe3a6;color:#fff;text-align:left}.cf-seguro svg{font-size:2em}' +
      '.cf-meta{font-size:1.15em;font-weight:800;color:#5fe3a6}.cf-tag{display:inline-block;flex:0 0 auto;margin:0 8px;padding:5px 9px;border-radius:999px;background:#0e8a58;color:#fff;font:800 12px system-ui,sans-serif}' }));
    // Momentos clave: portada, mis reservas, dentro del chat y tras reservar.
    const hero = document.querySelector('#jbPortada .jbHero');
    if (hero) { hero.removeAttribute('role'); hero.append(promo()); }
    const mias = document.getElementById('misReservasSection');
    if (mias) mias.prepend(promo());
    const chat = document.getElementById('jbChatBody');
    if (chat) { const b = html('button', 'cf-cta', REGALO + '<span>Esta visita puede sumar puntos</span>'); b.type = 'button'; b.onclick = abrirClub; b.style.cssText = 'flex:0 0 auto;min-height:40px;border-radius:0;font-size:13px'; chat.before(b); }
    root.jbFuegoReserva = (...a) => {
      if (fuego) fuego(...a);
      setTimeout(() => {
        if (document.getElementById('cf-aviso')) return;
        const n = promo(); n.id = 'cf-aviso'; n.style.cssText = 'position:fixed;left:10px;right:10px;bottom:10px;max-width:420px;margin:auto;z-index:2147482400';
        const x = boton('Ahora no', () => n.remove(), true); n.append(x);
        n.querySelector('.cf-cta').addEventListener('click', () => n.remove());
        document.body.append(n);
      }, 5000);
    };
    const codigo = new URLSearchParams(location.search).get('club');
    if (codigo) v.caja.style.display = 'block';
    const aviso = el('p');
    const esperarAuth = setInterval(() => {
      const auth = root.JB_BOOKING_AUTH; if (!auth) return;
      clearInterval(esperarAuth);
      const db = auth.app.database();
      let refs = [], miembro, reclamos = {}, canjes = {}, visto, intentado = false;
      const fallo = e => { console.error('Club Filo:', e); aviso.textContent = 'No se pudo completar. Inténtalo de nuevo.'; };
      const conGoogle = () => auth.currentUser && auth.currentUser.email;
      async function entrar() {
        const sitio = document.getElementById('jbGoogleBackupButton');
        if (sitio && !sitio.hidden && !sitio.disabled) {
          v.caja.style.display = 'none';
          if (window.jbMostrarVista) window.jbMostrarVista('reservas');
          sitio.click(); return;
        }
        const g = new firebase.auth.GoogleAuthProvider(), u = auth.currentUser;
        try {
          // Se une a la sesión con la que reservó, para que sus reservas sigan siendo suyas.
          if (u && u.isAnonymous) await u.linkWithPopup(g); else await auth.signInWithPopup(g);
        } catch (e) {
          if (!e.credential) return fallo(e);
          let locales = []; try { locales = JSON.parse(localStorage.getItem('mis_reservas_jamesbarber') || '[]'); } catch (x) { console.warn(x); }
          if (u && u.isAnonymous && locales.some(r => r.fecha >= hoyChile()) &&
              !confirm('Ese Google ya tiene una cuenta. Si entras, la hora que reservaste sin cuenta podría dejar de verse aquí y no podrás cancelarla. ¿Entrar igual?')) return;
          await auth.signInWithCredential(e.credential).catch(fallo);
        }
        if (auth.currentUser) await auth.currentUser.getIdToken(true);
        escuchar();
      }
      async function sumar() {
        if (!codigo || intentado || !miembro) return;
        intentado = true;
        const uid = auth.currentUser.uid;
        aviso.textContent = 'Buscando tu reserva…';
        let ya = false;
        for (const nodo of ['reservas', 'reservasalberto']) {
          const mias = await db.ref(nodo).orderByChild('ownerUid').equalTo(uid).once('value').then(s => s.val() || {}, () => ({}));
          for (const [id, r] of Object.entries(mias).filter(([, r]) => r.fecha === hoyChile())) {
            const monto = await db.ref('club/qr/activas/' + id).once('value').then(s => s.val(), () => null);
            if (!monto) continue;
            try {
              await db.ref('club/reclamos/' + id).set({ uid, monto, codigo, barbero: nodo === 'reservas' ? 'James' : 'Alberto', nombre: miembro.nombre, ts: firebase.database.ServerValue.TIMESTAMP });
              aviso.textContent = '¡Listo! ' + fmt(Math.floor(monto / 1000)) + ' puntos quedan por confirmar cuando pagues.';
              v.caja.style.display = 'none';
              if (fuego) fuego();
              setTimeout(() => { v.caja.style.display = 'block'; }, 4500);
              return;
            } catch (e) { ya = true; console.warn('Club Filo:', e); }
          }
        }
        aviso.textContent = ya ? 'No se sumó: esta reserva ya dio puntos o el QR venció. Escanea de nuevo el de la TV.'
          : 'No encontramos tu reserva activa. Usa el mismo celular o cuenta con que reservaste, dentro de tu horario.';
      }
      function pintar() {
        v.cuerpo.replaceChildren(el('h3', { textContent: 'Club Filo' }), aviso);
        if (!conGoogle()) {
          premio({ visitas: 0, puntos: 0 }); estado('Gana un corte gratis');
          v.cuerpo.append(el('p', { textContent: '1 punto por cada $1.000. Súmalos escaneando el QR de la TV durante tu hora.' }), escudo(), boton('Entrar con Google', entrar));
          return;
        }
        if (miembro === undefined) return;
        if (!miembro) {
          const nombre = el('input', { placeholder: 'Tu nombre', value: auth.currentUser.displayName || '', maxLength: 60 });
          const fono = el('input', { placeholder: 'Tu WhatsApp: 9 1234 5678', type: 'tel', maxLength: 20 });
          const acepta = el('input', { type: 'checkbox' });
          v.cuerpo.append(nombre, fono, el('label', {}, acepta, 'Acepto recordatorios por WhatsApp'), el('br'), boton('Unirme', () => {
            if (!nombre.value.trim()) { aviso.textContent = 'Escribe tu nombre.'; return; }
            db.ref('club/miembros/' + auth.currentUser.uid).set({ nombre: nombre.value.trim(), telefono: fono.value.trim(),
              whatsapp: acepta.checked, creado: Date.now() }).catch(fallo);
          }));
          return;
        }
        const c = saldo(reclamos, canjes, Date.now());
        estado(fmt(c.puntos) + ' pts · ' + frase(c));
        const porConfirmar = Object.values(reclamos).filter(r => !r.ok && !r.anulado).reduce((t, r) => t + r.monto, 0);
        if (porConfirmar) v.cuerpo.append(el('p', { textContent: 'Por confirmar: ' + fmt(Math.floor(porConfirmar / 1000)) + ' puntos' }));
        v.cuerpo.append(el('p', { textContent: 'Hola, ' + miembro.nombre + '.' }),
          el('h3', { textContent: fmt(c.puntos) + ' puntos · ' + c.visitas + ' visitas' }),
          el('p', { className: 'cf-meta', textContent: frase(c) }),
          boton('Reservar hora', () => { v.caja.style.display = 'none'; const i = document.querySelector('[data-ir=inicio]'); if (i) i.click(); if (window.jbAbrirChatDesdeBanner) window.jbAbrirChatDesdeBanner(); }));
        premio(c);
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
            if (visto !== undefined && n > visto) { v.caja.style.display = 'none'; if (fuego) fuego(); }
            visto = n; pintar();
          }, fallo);
        }
        pintar();
      }
      let cuenta;
      auth.onIdTokenChanged(async u => {
        const clave = u ? u.uid + (u.email || '') : '';
        if (clave === cuenta) return;
        cuenta = clave;
        if (u && u.email) await u.getIdToken(true).catch(fallo);
        escuchar();
      });
    }, 300);
  }

  // ── Panel: avisos, canjes y corrección de errores ──
  function panel() {
    const STAFF = ['james@palmacodes.cl', 'palmacodes@palmacodes.cl', 'alberto@barberiajames.cl'];
    const v = ventana('Club Filo'); v.abrir.hidden = true;
    const banda = el('button', { type: 'button', hidden: true, onclick: () => { v.caja.style.display = 'block'; banda.remove(); } });
    banda.style.cssText = 'position:fixed;left:8px;right:8px;top:calc(8px + env(safe-area-inset-top,0px));z-index:2147482400;padding:14px;border-radius:12px;border:3px solid #fff;background:#c4161c;color:#fff;font:800 16px system-ui,sans-serif;cursor:pointer';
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
      return caja;
    }
    function pintar() {
      const ahora = Date.now(), q = buscar.value.trim().toLowerCase(), lista = Object.entries(miembros);
      const ausentes = lista.filter(([uid, m]) => {
        const ultima = saldo(suyos(uid), null, ahora).ultima;
        return m.whatsapp && fono(m.telefono).length === 8 && ultima && ahora - ultima > AUSENTE &&
          !(m.recordado > ultima) && !conHora.has(fono(m.telefono));
      });
      v.abrir.textContent = 'Club Filo' + (ausentes.length ? ' · ' + ausentes.length : '');
      banda.hidden = !ausentes.length;
      banda.textContent = '' + ausentes.length + ' cliente(s) llevan más de 30 días sin venir. Toca para recordarles.';
      zona.replaceChildren();
      Object.entries(pendientes).filter(([, t]) => ahora - t.ts < 864e5).forEach(([uid, t]) => {
        v.abrir.textContent = 'Club Filo · autorizar TV';
        zona.append(boton('Autorizar TV ' + t.numero, () => {
          if (confirm('¿La TV del local muestra el número ' + t.numero + '?')) db.ref('club/tvs/' + uid).set(true).then(() => db.ref('club/tv_pendientes/' + uid).remove()).catch(fallo);
        }));
      });
      if (elegido && miembros[elegido]) zona.append(ficha(elegido));
      if (q) lista.filter(([, m]) => m.nombre.toLowerCase().includes(q)).slice(0, 8)
        .forEach(([uid, m]) => zona.append(boton(m.nombre, () => { elegido = uid; buscar.value = ''; pintar(); }, true)));
      if (ausentes.length) zona.append(el('h3', { textContent: 'Recordar' }));
      ausentes.forEach(([uid, m]) => zona.append(boton('WhatsApp a ' + m.nombre, () => {
        const c = saldoDe(uid);
        const texto = 'Hola, ' + m.nombre + '. Te echamos de menos en James. Tienes ' + fmt(c.puntos) + ' puntos y ' + c.visitas +
          ' visitas en Club Filo. ' + falta(c)[1] + '. ¿Te reservo una hora?';
        root.open('https://wa.me/569' + fono(m.telefono) + '?text=' + encodeURIComponent(texto), '_blank', 'noopener');
        db.ref('club/miembros/' + uid + '/recordado').set(Date.now()).catch(fallo);
      })));
      const porAprobar = Object.entries(reclamos).filter(([, r]) => !r.ok && !r.anulado);
      if (porAprobar.length) {
        v.abrir.textContent = 'Club Filo · ' + porAprobar.length + ' por aprobar';
        zona.append(el('h3', { textContent: 'Por aprobar (solo si pagó)' }));
        porAprobar.forEach(([id, r]) => {
          const monto = el('input', { type: 'number', value: r.monto, min: 0, max: 200000 });
          zona.append(el('p', {}, ((miembros[r.uid] || {}).nombre || r.nombre || 'Cliente') + ' · ' + (r.barbero || 'James') + ' · ' + new Date(r.ts).toLocaleString('es-CL')), monto,
            boton('Aprobar', () => { const m = Number(monto.value); if (m > 0 && m <= 200000) db.ref('club/reclamos/' + id).update({ monto: m, ok: true }).catch(fallo); }),
            boton('Rechazar', () => { db.ref('club/reclamos/' + id + '/anulado').set(true).catch(fallo); }, true));
        });
      }
      zona.append(el('h3', { textContent: 'Últimas sumas aprobadas' }));
      Object.entries(reclamos).filter(([, r]) => r.ok || r.anulado).sort((a, b) => b[1].ts - a[1].ts).slice(0, 10).forEach(([id, r]) => {
        const texto = ((miembros[r.uid] || {}).nombre || r.nombre || 'Cliente') + ' · $' + fmt(r.monto) + ' · ' + new Date(r.ts).toLocaleString('es-CL');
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
      const esAlberto = u.email.toLowerCase() === 'alberto@barberiajames.cl';
      buscar.hidden = esAlberto; pendientes = {}; banda.hidden = true;
      if (esAlberto) {
        const q = db.ref('club/reclamos').orderByChild('barbero').equalTo('Alberto');
        refs = [q];
        q.on('value', s => { reclamos = s.val() || {}; pintar(); }, fallo);
        return;
      }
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
  const iniciar = () => {
    if (modo === 'tv') tv();
    else if (modo === 'panel') esperar(panel);
    else if (modo === 'cliente' && root.JB_TV !== true) esperar(cliente);
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', iniciar); else iniciar();
})(typeof window === 'object' ? window : globalThis);
