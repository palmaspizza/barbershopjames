(() => {
  const PAQUETE = 90000;
  const TIKTOK = 7000;
  const DESCUENTO = 20000; // Saldo a favor de James: se resta una sola vez al total.
  const HISTORIA = { puntos: 0, visos: 1, aviso: 2, perfiles: 3 };
  const JAMES_EMAIL = 'james@palmacodes.cl';
  const PROPUESTAS_PATH = 'james_proposals';
  const LEGACY_PATH = 'config/propuestas';
  const P = {
    visos: ['Agenda para visos y colores', 'No más trabajar de noche: bloquea las horas completas.', 40000, 'Bloquea las 3 o 4 horas, esconde las horas muy tarde y protege contra reservas falsas.'],
    aviso: ['Ayuda y chat si falla una reserva', 'El cliente te pide ayuda y respondes con botones.', 50000, 'Te llega un aviso cuando hay un problema real y a mí otro para revisarlo.'],
    puntos: ['Club de puntos', 'Tus clientes vuelven por sus premios.', 40000, 'Código QR en la tele, entran con Google y tú eliges los premios y descuentos.'],
    perfiles: ['Perfiles y reseñas', 'Que más gente te encuentre y confíe.', 35000, 'Instagram y Google Maps ordenados. TikTok opcional (+$7.000). No incluye grabar videos.']
  };
  const keys = Object.keys(P);
  const $ = value => '$' + Number(value).toLocaleString('es-CL');
  const el = (tag, text, className) => {
    const node = document.createElement(tag);
    if (text) node.textContent = text;
    if (className) node.className = className;
    return node;
  };
  const button = (text, onClick, className = '') => {
    const node = el('button', text, className);
    node.type = 'button';
    node.addEventListener('click', onClick);
    return node;
  };
  const section = el('section');
  section.id = 'jbAdminProposalsSection';
  section.className = 'card jb-admin-proposals';
  section.hidden = true;
  section.innerHTML = `
    <style>
      #jbAdminProposalsSection{grid-column:1/-1}
      #jbAdminProposalsSection .jb-proposals-help{color:#c5c6cc;line-height:1.55}
      #jbAdminProposalsSection .jb-proposal-list{display:grid;gap:12px}
      #jbAdminProposalsSection .jb-proposal-option{display:grid;gap:8px;padding:16px;border:1px solid #444852;border-left:5px solid #c9a45e;border-radius:10px;background:#191c23}
      #jbAdminProposalsSection .jb-proposal-option h3{margin:0;color:#e8d3a0}
      #jbAdminProposalsSection .jb-proposal-option p{margin:0;line-height:1.5}
      #jbAdminProposalsSection .jb-proposal-price{font-size:1.2rem;font-weight:800;color:#e8d3a0}
      #jbAdminProposalsSection .jb-proposal-option button,#jbAdminProposalsSection .jb-proposal-send{width:100%;min-height:56px;padding:12px 16px;border:2px solid #c9a45e;border-radius:9px;background:#c9a45e;color:#171209;font:700 1rem inherit;cursor:pointer}
      #jbAdminProposalsSection .jb-proposal-option button[aria-pressed=false]{background:#22252c;color:#fff}
      #jbAdminProposalsSection .jb-proposal-option button:focus-visible,#jbAdminProposalsSection .jb-proposal-send:focus-visible{outline:3px solid #fff;outline-offset:3px}
      #jbAdminProposalsSection .jb-proposal-option details summary{min-height:44px;padding:10px 0;color:#e8d3a0;font-weight:700;cursor:pointer}
      #jbAdminProposalsSection .jb-proposal-send:disabled{opacity:.5;cursor:not-allowed}
      #jbAdminProposalsSection .jb-proposal-status{min-height:1.5em;color:#e8d3a0}
      #jbAdminProposalsSection .jb-proposal-package{border-left-color:#8ef000}
    </style>
    <style>
      #jbAdminProposalsSection .jb-paso{display:grid;gap:12px;font-size:1.2rem;line-height:1.45}
      #jbAdminProposalsSection .jb-paso button,#jbAdminProposalsSection .jb-paso input{box-sizing:border-box;width:100%;min-height:64px;padding:12px;border:2px solid #c9a45e;border-radius:10px;background:#22252c;color:#fff;font:700 1.15rem system-ui}
      #jbAdminProposalsSection .jb-paso button.si{background:#c9a45e;color:#171209}
    </style>
    <h2>Propuestas para James</h2>
    <div class="jb-paso" id="jbPaso"></div>
    <p id="jbProposalStatus" class="jb-proposal-status" role="status" aria-live="polite"></p>`;

  /* Historia animada a pantalla completa, reutilizada de paquetedepropuestas.html. */
  let visor = null;
  const cerrarHistoria = () => { if (visor) visor.remove(); visor = null; };
  const COLOR = { visos: '#ff7a45', aviso: '#2f8cff', puntos: '#ffd470', perfiles: '#b07cff' };
  function historia(key) {
    const f = el('iframe');
    f.title = 'Cómo funciona';
    f.allow = 'autoplay';
    f.src = `paquetedepropuestas.html?v=5&historia=${HISTORIA[key]}`;
    f.style.cssText = `width:100%;height:min(600px,75vh);border:4px solid ${COLOR[key]};border-radius:16px;background:#f4f2ee`;
    return f;
  }
  function verHistoria(key) {
    cerrarHistoria();
    visor = el('iframe');
    visor.title = 'Cómo funciona';
    visor.allow = 'autoplay';
    visor.src = `paquetedepropuestas.html?historia=${HISTORIA[key]}`;
    visor.style.cssText = 'position:fixed;inset:0;width:100%;height:100%;border:0;z-index:2147483000;background:#f4f2ee';
    document.body.appendChild(visor);
  }
  window.addEventListener('message', event => {
    if (event.origin === location.origin && event.data === 'jbCerrarHistoria') cerrarHistoria();
  });

  let ref = null;
  let selection = [];
  let packageSelected = false;
  let currentUser = null;
  let registered = false;
  let migrationWarning = false;
  let migrationCopiedLegacy = false;

  function loadErrorMessage(error) {
    const code = String(error?.code || '').toLowerCase();
    const message = String(error?.message || '').toLowerCase();
    if (code.includes('permission_denied') || message.includes('permission denied')) {
      return 'Firebase rechazó el acceso a Propuestas. Publica las reglas actualizadas de james_proposals e ingresa con la cuenta de James.';
    }
    return 'No se pudieron cargar las propuestas. Revisa la conexión e inténtalo de nuevo.';
  }

  let paso = 'inicio';
  let datos = { tiktok: false, fecha: '', forma: '', hora: '' };

  function persistSelection() {
    if (!ref) return Promise.reject(new Error('No se pudo guardar. Recarga el panel.'));
    return ref.update({ interes: Object.fromEntries(keys.map(key => [key, selection.includes(key)])), paquete: packageSelected });
  }

  const suma = () => selection.reduce((total, key) => total + P[key][2], 0);
  const selectedTotal = () => (packageSelected ? PAQUETE : suma()) + (datos.tiktok ? TIKTOK : 0) - DESCUENTO;
  const lista = () => (packageSelected ? 'Paquete con las 4 mejoras, en este orden: ' : 'En este orden: ') + selection.map((key, i) => `${i + 1}) ${P[key][0]}`).join(', ');

  function messageForRequest(id) {
    const total = selectedTotal();
    const mitad = Math.ceil(total / 2);
    return [
      'Hola Palma, soy James. Quiero:',
      lista() + (datos.tiktok ? ' + TikTok' : ''),
      `Descuento a tu favor ya restado: ${$(DESCUENTO)}`,
      `Total: ${$(total)}`,
      `50% al iniciar: ${$(mitad)} (${datos.fecha})`,
      `50% al entregar: ${$(total - mitad)}`,
      `Pago: ${datos.forma}`,
      `Conversar: ${datos.hora}`,
      `Solicitud: ${id}`
    ].join('\n');
  }

  async function sendSelection() {
    const status = section.querySelector('#jbProposalStatus');
    const sendButton = section.querySelector('#jbProposalSend');
    sendButton.disabled = true;
    if (!selection.length) {
      status.textContent = 'Primero marca una propuesta o el paquete completo.';
      return;
    }
    if (currentUser?.email?.toLowerCase() !== JAMES_EMAIL) {
      status.textContent = 'Esta sección solo está disponible para James.';
      return;
    }
    if (typeof window.jbEnviarMensajeChatEquipo !== 'function') {
      status.textContent = 'El chat privado no está disponible. Recarga el panel e inténtalo de nuevo.';
      return;
    }

    sendButton.disabled = true;
    status.textContent = 'Enviando tu selección por el chat privado…';
    try {
      const requestRef = ref.child('solicitudes').push();
      const request = {
        paquete: packageSelected,
        propuestas: [...selection],
        estado: 'seleccion_guardada',
        por: currentUser.email,
        creadoAt: firebase.database.ServerValue.TIMESTAMP
      };
      await requestRef.set(request);
      const sent = await window.jbEnviarMensajeChatEquipo('palma', messageForRequest(requestRef.key));
      if (sent !== true) throw new Error('No se confirmó el envío al chat. Tu selección quedó guardada; vuelve a pulsar para intentarlo otra vez.');
      await requestRef.update({
        estado: 'enviado_chat_privado',
        enviadoAt: firebase.database.ServerValue.TIMESTAMP
      });
      status.textContent = '';
      ir('listo');
    } catch (error) {
      status.textContent = error.message || 'No se pudo enviar la selección. Inténtalo otra vez.';
    } finally {
      sendButton.disabled = selection.length === 0;
    }
  }

  function ir(nuevo) {
    paso = nuevo;
    section.querySelector('#jbProposalStatus').textContent = '';
    render();
    section.scrollIntoView({ block: 'start' });
  }

  const NIVEL = ['🔴 1.º · La más urgente', '🟠 2.º · Muy importante', '🟡 3.º · Importante', '🟢 4.º · Puede esperar'];
  let abierta = '';
  function elegir(key) {
    selection = selection.includes(key) ? selection.filter(k => k !== key) : [...selection, key];
    packageSelected = selection.length === keys.length;
    void persistSelection().catch(error => { section.querySelector('#jbProposalStatus').textContent = error.message; });
    render();
  }
  // Precio original tachado y, grande, lo que queda con los $20.000 que se le deben a James.
  function precios(etiqueta, normal) {
    const caja = el('div');
    caja.style.cssText = 'display:grid;justify-items:center;gap:2px;padding:8px;border-radius:10px;color:#f5f2eb;background:#0f1a14';
    const antes = el('s', `Antes ${$(normal)}`);
    antes.style.cssText = 'color:#ff8a80;font-size:1.3rem;text-decoration-thickness:3px';
    const ahora = el('strong', $(normal - DESCUENTO));
    ahora.style.cssText = 'color:#5cf29a;font-size:2.4rem';
    caja.append(el('span', etiqueta), antes, ahora);
    return caja;
  }
  const INCLUYE = {
    visos: ['📅 La página cierra solas las 3 o 4 horas', '🌙 Esconde las horas muy tarde', '🛡️ Ayuda a frenar reservas falsas'],
    aviso: ['🆘 Botón de ayuda cuando algo falla', '🔔 Alarma en tu celular', '👆 Respuestas con un toque y botón para agendar', '🔧 Yo recibo el detalle del error'],
    puntos: ['📺 Código en tu tele', '📱 El cliente entra con Google', '🎁 Tú eliges premios y descuentos'],
    perfiles: ['📸 Instagram ordenado', '📍 Google Maps ordenado', '⭐ Reseñas para dar confianza', '🎬 No incluye grabar videos']
  };
  function incluye(key) {
    const caja = el('div');
    caja.style.cssText = 'display:grid;gap:6px';
    caja.append(el('strong', 'Qué incluye:'));
    INCLUYE[key].forEach(linea => {
      const fila = el('div', linea);
      fila.style.cssText = 'padding:8px 10px;border-radius:8px;background:#262a33';
      caja.append(fila);
    });
    return caja;
  }
  function tarjeta(key) {
    const [titulo, resumen, precio] = P[key];
    const lugar = selection.indexOf(key);
    const card = el('article');
    card.style.cssText = `display:grid;gap:10px;padding:14px;border-radius:14px;color:#f5f2eb;background:#191c23;border:3px solid ${lugar < 0 ? '#444852' : COLOR[key]}`;
    const nombre = el('h3', titulo);
    nombre.style.cssText = `margin:0;color:${COLOR[key]}`;
    card.append(nombre);
    if (lugar >= 0) card.append(el('strong', NIVEL[lugar]));
    card.append(el('span', resumen), incluye(key), precios('Si eliges solo esta:', precio),
      button(lugar < 0 ? `✅ La quiero (será la ${selection.length + 1}.ª)` : 'Quitar', () => elegir(key), lugar < 0 ? 'si' : ''),
      button(abierta === key ? 'Cerrar explicación' : '▶ Cómo funciona', () => { abierta = abierta === key ? '' : key; render(); }));
    if (abierta === key) card.append(historia(key));
    return card;
  }
  function seguir() {
    if (!selection.length) { section.querySelector('#jbProposalStatus').textContent = 'Primero toca «La quiero» en una mejora.'; return; }
    abierta = '';
    ir(!packageSelected && suma() > PAQUETE ? 'oferta' : despuesDeElegir());
  }
  const despuesDeElegir = () => selection.includes('perfiles') ? 'tiktok' : 'fecha';

  function render() {
    if (!registered) return;
    const box = section.querySelector('#jbPaso');
    const texto = value => el('p', value);
    const si = (value, action) => button(value, action, 'si');
    const opciones = (pregunta, campo, valores, siguiente) =>
      [texto(pregunta), ...valores.map(v => button(v, () => { datos[campo] = v; ir(siguiente); }))];
    let nodos;
    if (paso === 'lista') {
      const orden = [...selection, ...keys.filter(k => !selection.includes(k))];
      nodos = [texto('Toca primero la que más necesitas. Así quedan en orden de importancia.'), ...orden.map(tarjeta),
        selection.length ? precios('Todo lo que elegiste:', selectedTotal() + DESCUENTO) : texto('Todavía no eliges ninguna.'), si('Seguir ▶', seguir), button('◀ Volver', () => ir('inicio'))];
    } else if (paso === 'oferta') {
      nodos = [texto(`Con tu descuento, lo que elegiste queda en ${$(suma() - DESCUENTO)}. Las 4 mejoras quedan en ${$(PAQUETE - DESCUENTO)}.`),
        si('Quiero las 4 y pago menos', () => { selection = [...keys]; packageSelected = true; void persistSelection().catch(() => {}); ir('tiktok'); }),
        button('No, solo lo que elegí', () => ir(despuesDeElegir())), button('◀ Volver', () => ir('lista'))];
    } else if (paso === 'tiktok') {
      const poner = v => () => { datos.tiktok = v; ir('fecha'); };
      nodos = [texto(`¿También ordeno tu TikTok? Son ${$(TIKTOK)} más.`), button('Sí', poner(true)), button('No', poner(false)), button('◀ Volver', () => ir('lista'))];
    } else if (paso === 'fecha') {
      const fecha = el('input');
      fecha.type = 'date';
      fecha.min = new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Santiago' }).format(new Date());
      fecha.setAttribute('aria-label', 'Otro día');
      fecha.addEventListener('change', () => {
        if (!fecha.value) return;
        datos.fecha = 'el ' + fecha.value.split('-').reverse().join('-');
        ir('forma');
      });
      nodos = [...opciones('¿Cuándo pagas la primera mitad para empezar?', 'fecha', ['Hoy', 'En una semana', 'En la quincena', 'A fin de mes'], 'forma'),
        texto('O elige otro día:'), fecha, button('◀ Volver', () => ir('lista'))];
    } else if (paso === 'forma') {
      nodos = [...opciones('¿Cómo quieres pagar?', 'forma', ['Transferencia', 'Efectivo'], 'hora'), button('◀ Volver', () => ir('fecha'))];
    } else if (paso === 'hora') {
      nodos = [...opciones('¿Cuándo podemos conversar?', 'hora', ['En la mañana', 'En la tarde', 'En la noche'], 'resumen'), button('◀ Volver', () => ir('forma'))];
    } else if (paso === 'resumen') {
      const total = selectedTotal();
      const enviar = si('📨 Enviar a Palma Codes', sendSelection);
      enviar.id = 'jbProposalSend';
      nodos = [texto('Revisa. Si está bien, toca Enviar.'), texto(lista() + (datos.tiktok ? ' + TikTok' : '')), precios(`Total, restando los ${$(DESCUENTO)} que te debo:`, total + DESCUENTO),
        texto(`Al empezar (${datos.fecha}): ${$(Math.ceil(total / 2))}`), texto(`Al entregar: ${$(total - Math.ceil(total / 2))}`),
        texto(`${datos.forma}. Conversar ${datos.hora.toLowerCase()}.`), enviar, button('◀ Volver', () => ir('hora')), button('Empezar de nuevo', () => ir('inicio'))];
    } else if (paso === 'listo') {
      nodos = [texto('✅ Listo. Ya le llegó a Palma Codes. No tienes que hacer nada más.'), button('Volver al principio', () => ir('inicio'))];
    } else if (paso === 'nada') {
      nodos = [texto('No elegiste ninguna. No se envió nada.'), button('Ver otra vez', () => ir('inicio'))];
    } else {
      nodos = [texto('Mira las 4 mejoras juntas y toca primero la más importante.'), texto(`A lo que elijas le resto ${$(DESCUENTO)} que te debo. Las 4 juntas quedan en ${$(PAQUETE - DESCUENTO)}. Siempre en 2 partes: la mitad al empezar y la mitad al entregar.`),
        si('Empezar ▶', () => { selection = []; packageSelected = false; datos = { tiktok: false, fecha: '', forma: '', hora: '' }; ir('lista'); })];
    }
    box.replaceChildren(...nodos);
  }

  async function migrateLegacyData() {
    const current = await ref.once('value');
    if (current.exists()) return;

    const legacy = firebase.database().ref(LEGACY_PATH);
    let previous;
    try {
      previous = await legacy.once('value');
    } catch (error) {
      migrationWarning = true;
      console.warn('No se pudieron revisar los datos antiguos de Propuestas:', error);
      return;
    }
    if (!previous.exists()) return;

    await ref.set(previous.val());
    migrationCopiedLegacy = true;
  }

  function disableSection() {
    cerrarHistoria();
    paso = 'inicio';
    if (ref) ref.off();
    ref = null;
    currentUser = null;
    if (registered) {
      window.jbAdminUnregisterSection?.('propuestas');
      registered = false;
    }
  }

  firebase.auth().onAuthStateChanged(async user => {
    disableSection();
    if (!user || String(user.email || '').toLowerCase() !== JAMES_EMAIL) return;

    currentUser = user;
    const grid = document.querySelector('#admin-panel .admin-grid');
    if (!grid || typeof window.jbAdminRegisterSection !== 'function') return;
    grid.appendChild(section);
    section.hidden = false;
    registered = window.jbAdminRegisterSection('propuestas', '💡 Propuestas', section);
    if (!registered) {
      section.hidden = true;
      return;
    }

    render();
    ref = firebase.database().ref(PROPUESTAS_PATH);
    const status = section.querySelector('#jbProposalStatus');
    migrationWarning = false;
    migrationCopiedLegacy = false;
    status.textContent = 'Cargando tus propuestas…';
    try {
      await migrateLegacyData();
    } catch (error) {
      console.error('No se pudieron trasladar los datos antiguos de Propuestas:', error);
      status.textContent = loadErrorMessage(error);
      return;
    }
    ref.on('value', snapshot => {
      const value = snapshot.val() || {};
      const interest = value.interes || {};
      selection = [...selection.filter(key => interest[key] === true), ...keys.filter(key => interest[key] === true && !selection.includes(key))];
      packageSelected = value.paquete === true && selection.length === keys.length;
      if (paso === 'inicio') render();
      if (status.textContent === 'Cargando tus propuestas…') status.textContent = '';
    }, error => {
      console.error('No se pudieron cargar las propuestas:', error);
      status.textContent = loadErrorMessage(error);
    });
  });
})();
