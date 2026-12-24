(() => {
  const DESCUENTO = 20000;
  const PAQUETE = 75000;
  const PAQUETE_LISTA = 150000;
  const JAMES_EMAIL = 'james@palmacodes.cl';
  const PROPUESTAS_PATH = 'james_proposals';
  const LEGACY_PATH = 'config/propuestas';
  const P = {
    visos: ['Agenda para visos y colores', 'No más trabajar de noche: bloquea las horas completas.', 40000, 'Bloquea las 3 o 4 horas, esconde las horas muy tarde y protege contra reservas falsas.'],
    aviso: ['Aviso si falla una reserva', 'Te enteras y puedes rescatar al cliente.', 35000, 'Te llega un aviso cuando hay un problema real y a mí otro para revisarlo.'],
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
    <h2>Propuestas para James</h2>
    <p class="jb-proposals-help">Toca «Me interesa» en una o varias mejoras. Si quieres todas, elige el paquete. Después pulsa el botón grande para enviar tu selección por el chat privado a Palma Codes.</p>
    <div class="jb-proposal-list" id="jbProposalList"></div>
    <p id="jbProposalSummary" class="jb-proposals-help" aria-live="polite"></p>
    <button type="button" class="jb-proposal-send" id="jbProposalSend" disabled>Enviar mi selección a Palma Codes</button>
    <p id="jbProposalStatus" class="jb-proposal-status" role="status" aria-live="polite"></p>`;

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

  function persistSelection() {
    if (!ref) return Promise.reject(new Error('No se pudo guardar la selección. Recarga el panel e inténtalo de nuevo.'));
    return ref.update({ interes: Object.fromEntries(keys.map(key => [key, selection.includes(key)])), paquete: packageSelected });
  }

  function selectedTotal() {
    return packageSelected
      ? PAQUETE
      : selection.reduce((sum, key) => sum + Math.max(P[key][2] - DESCUENTO, 0), 0);
  }

  function messageForRequest(id) {
    const lines = ['Hola Palma, James eligió estas propuestas:', ''];
    if (packageSelected) {
      lines.push(`- PAQUETE COMPLETO · ${$(PAQUETE)}`, '  Incluye las cuatro mejoras.');
    } else {
      selection.forEach(key => lines.push(`- ${P[key][0]} · ${$(Math.max(P[key][2] - DESCUENTO, 0))}`));
      lines.push('', `Total estimado: ${$(selectedTotal())}`);
    }
    lines.push('', 'Quiero conversar los detalles y cuándo empezar.', `Solicitud: ${id}`);
    return lines.join('\n');
  }

  async function sendSelection() {
    const status = section.querySelector('#jbProposalStatus');
    const sendButton = section.querySelector('#jbProposalSend');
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
      status.textContent = 'Listo. Tu selección se envió al chat privado de Palma Codes.';
    } catch (error) {
      status.textContent = error.message || 'No se pudo enviar la selección. Inténtalo otra vez.';
    } finally {
      sendButton.disabled = selection.length === 0;
    }
  }

  function toggleSelection(key) {
    if (key === 'paquete') {
      packageSelected = !packageSelected;
      selection = packageSelected ? [...keys] : [];
    } else {
      packageSelected = false;
      selection = selection.includes(key)
        ? selection.filter(item => item !== key)
        : [...selection, key];
    }
    void persistSelection().catch(error => {
      section.querySelector('#jbProposalStatus').textContent = error.message;
    });
    render();
  }

  function render() {
    if (!registered) return;
    const list = section.querySelector('#jbProposalList');
    const fragment = document.createDocumentFragment();
    keys.forEach((key, index) => {
      const [title, summary, price, details] = P[key];
      const selected = selection.includes(key);
      const card = el('article', null, 'jb-proposal-option');
      const heading = el('h3', `${index + 1}. ${title}`);
      const description = el('p', summary);
      const cost = el('p', `Precio normal ${$(price)} · con descuento ${$(Math.max(price - DESCUENTO, 0))}`, 'jb-proposal-price');
      const disclosure = el('details');
      disclosure.append(el('summary', 'Ver qué incluye'), el('p', `${details} Se paga en dos partes, coordinadas con Palma Codes.`));
      const choose = button(selected ? '✓ Ya me interesa' : 'Me interesa', () => toggleSelection(key));
      choose.setAttribute('aria-pressed', String(selected));
      choose.setAttribute('aria-label', `${selected ? 'Quitar' : 'Elegir'} ${title}`);
      card.append(heading, description, cost, disclosure, choose);
      fragment.append(card);
    });

    const packageCard = el('article', null, 'jb-proposal-option jb-proposal-package');
    const packagePrice = el('p', `Paquete de las cuatro · ${$(PAQUETE)} (antes ${$(PAQUETE_LISTA)})`, 'jb-proposal-price');
    const packageDescription = el('p', 'Todas las mejoras juntas. Se paga en dos partes de $37.500, coordinadas con Palma Codes.');
    const packageButton = button(packageSelected ? '✓ Paquete elegido' : 'Elegir el paquete completo', () => toggleSelection('paquete'));
    packageButton.setAttribute('aria-pressed', String(packageSelected));
    packageButton.setAttribute('aria-label', packageSelected ? 'Quitar el paquete completo' : 'Elegir las cuatro propuestas juntas');
    packageCard.append(el('h3', 'Paquete completo'), packagePrice, packageDescription, packageButton);
    fragment.append(packageCard);
    list.replaceChildren(fragment);

    const summary = section.querySelector('#jbProposalSummary');
    summary.textContent = selection.length
      ? `${packageSelected ? 'Paquete completo' : `${selection.length} ${selection.length === 1 ? 'mejora elegida' : 'mejoras elegidas'}`} · ${$(selectedTotal())}`
      : 'Todavía no elegiste ninguna propuesta.';
    section.querySelector('#jbProposalSend').disabled = selection.length === 0;
    if (section.querySelector('#jbProposalStatus').textContent === 'Todavía no elegiste ninguna propuesta.') {
      section.querySelector('#jbProposalStatus').textContent = '';
    }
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
      selection = keys.filter(key => interest[key] === true);
      packageSelected = value.paquete === true && selection.length === keys.length;
      render();
      if (migrationWarning) {
        status.textContent = 'No se pudieron revisar datos anteriores; las propuestas actuales están disponibles.';
      } else if (migrationCopiedLegacy) {
        status.textContent = 'Se recuperaron las propuestas anteriores. El respaldo original se conservó.';
      } else if (!selection.length) {
        status.textContent = '';
      }
    }, error => {
      console.error('No se pudieron cargar las propuestas:', error);
      status.textContent = loadErrorMessage(error);
    });
    section.querySelector('#jbProposalSend').addEventListener('click', sendSelection);
  });
})();
