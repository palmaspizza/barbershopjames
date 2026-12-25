/* Tema móvil de Barbería James. Para volver al diseño anterior, quita su <script> de admin.html. */
(() => {
  'use strict';
  const css = `
  :root{--jbt-oro:#d4a94f;--jbt-fondo:#101114;--jbt-caja:#1a1c21;--jbt-linea:#343842}
  body.jbt-on{background:var(--jbt-fondo)!important;overflow-x:hidden;padding-bottom:calc(96px + env(safe-area-inset-bottom,0px))!important}
  body.jbt-on::before{content:"";position:fixed;left:0;right:0;top:0;height:5px;z-index:4000;background:repeating-linear-gradient(135deg,#c8102e 0 12px,#fff 12px 24px,#1d4f91 24px 36px,#fff 36px 48px)}
  .jbt-on #admin-panel .card,.jbt-on #panel-secreto section{background:var(--jbt-caja)!important;border:1px solid var(--jbt-linea)!important;border-radius:16px!important;box-shadow:none!important;min-width:0;max-width:100%}
  .jbt-on :is(#admin-panel,#panel-secreto) :is(input:not([type=checkbox]):not([type=radio]),select,textarea){min-height:48px;font-size:16px!important;max-width:100%}
  .jbt-on :is(#admin-panel,#panel-secreto,#jbAgendarClienteModal) input:is([type=checkbox],[type=radio]){width:24px;height:24px;flex:0 0 24px;accent-color:var(--jbt-oro)}
  .jbt-on :is(#admin-panel,#panel-secreto,#jbAgendarClienteModal) button{min-height:46px;touch-action:manipulation}
  .jbt-on #jbStaffChatToggle,.jbt-on #jbStaffPushControl,.jbt-on #jbReservationRescueToggle,.jbt-on .lv-btn{display:none!important}
  #jbtBarra{position:fixed;left:50%;transform:translateX(-50%);bottom:0;width:min(640px,100%);z-index:5000;display:grid;grid-auto-flow:column;grid-auto-columns:1fr;gap:6px;padding:8px 8px calc(8px + env(safe-area-inset-bottom,0px));background:#15161a;border-top:2px solid var(--jbt-oro,#d4a94f);box-sizing:border-box}
  #jbtBarra button,#jbtHoja button{position:relative;border:0;border-radius:14px;cursor:pointer;font:700 15px system-ui,sans-serif;color:#f5f2eb;background:transparent;min-height:62px}
  #jbtBarra svg{display:block;width:38px;height:38px;margin:0 auto 2px}
  #jbtBarra .jbt-punto::before{content:"NUEVO";position:absolute;top:0;left:50%;background:#ff3b30;border-radius:9px;padding:1px 6px;font-size:10px}
  .jbt-on :is(#admin-panel,#panel-secreto) h2{color:#ffd470!important;border-left:6px solid #2f8cff;padding-left:10px}
  .jbt-ir{display:block;width:100%;margin-top:8px;min-height:56px;border:0;border-radius:12px;background:#22b573;color:#04210f;font:800 17px system-ui;cursor:pointer}
  #jbtAtajos{display:flex;gap:6px;overflow-x:auto;padding:6px 0}
  #jbtAtajos button{flex:0 0 auto;min-height:42px;border-radius:20px;border:2px solid #2f8cff;background:#14233a;color:#fff;padding:0 12px;font:700 14px system-ui}
  @media (min-width:1100px){
    body.jbt-on{padding-left:124px!important;padding-bottom:20px!important}
    #jbtBarra{left:0;top:0;transform:none;width:116px;grid-auto-flow:row;grid-auto-rows:min-content;align-content:center;border-top:0;border-right:2px solid #d4a94f}
    .jbt-on #admin-panel{max-width:1500px;margin-left:auto;margin-right:auto}
  }
  #jbtBarra .jbt-principal{background:#d4a94f;color:#1c1406}
  #jbtBarra .jbt-punto::after{content:"";position:absolute;top:6px;right:22%;width:12px;height:12px;border-radius:50%;background:#ff4d4f}
  #jbtHoja{position:fixed;inset:0;z-index:5001;background:#000b;display:flex;align-items:flex-end;justify-content:center}
  #jbtHoja>div{width:min(640px,100%);max-height:85vh;max-height:85dvh;overflow-y:auto;background:#1a1c21;border-radius:22px 22px 0 0;padding:16px 14px calc(16px + env(safe-area-inset-bottom,0px));display:grid;gap:10px;box-sizing:border-box}
  #jbtHoja h2{margin:0;color:#e8d3a0;font:700 22px Georgia,serif;text-align:center}
  #jbtHoja button{background:#262931;border:1px solid #3d424d;text-align:left;padding:0 18px;font-size:18px}
  #jbtHoja .jbt-cerrar{text-align:center;background:transparent}
  #jbtBarra[hidden],#jbtHoja[hidden]{display:none}
  @media (max-width:900px){
    .jbt-on #jbAdminStickyTop #jbAdminNav,.jbt-on #jbAdminSidebarToggle,.jbt-on .pc-section-nav{display:none!important}
    .jbt-on #admin-panel .admin-grid{display:flex!important;flex-direction:column;gap:14px}
    .jbt-on #admin-panel,.jbt-on #panel-secreto{padding-left:10px!important;padding-right:10px!important;box-sizing:border-box;max-width:100vw}
    .jbt-on #admin-panel .card{width:100%!important;padding:16px!important;box-sizing:border-box}
    .jbt-on :is(#admin-panel,#panel-secreto) table{display:block;overflow-x:auto;max-width:100%}
    .jbt-on :is(#admin-panel,#panel-secreto) img{max-width:100%}
  }`;
  const estilo = document.createElement('style');
  estilo.textContent = css;
  document.head.appendChild(estilo);

  const $ = s => document.querySelector(s);
  const visible = n => !!n && n.getClientRects().length > 0 && getComputedStyle(n).visibility !== 'hidden';
  const barra = document.createElement('nav');
  barra.id = 'jbtBarra';
  barra.hidden = true;
  barra.setAttribute('aria-label', 'Menú principal');
  const hoja = document.createElement('div');
  hoja.id = 'jbtHoja';
  hoja.hidden = true;
  document.body.append(barra, hoja);

  const boton = (icono, texto, accion, clase) => {
    const b = document.createElement('button');
    b.type = 'button';
    if (clase) b.className = clase;
    b.innerHTML = icono;
    b.append(texto);
    b.onclick = accion;
    return b;
  };
  function abrirHoja(titulo, opciones) {
    const caja = document.createElement('div');
    const h = document.createElement('h2');
    h.textContent = titulo;
    caja.append(h);
    opciones.forEach(([texto, accion]) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = texto;
      b.onclick = () => { hoja.hidden = true; accion(); };
      caja.append(b);
    });
    const cerrar = document.createElement('button');
    cerrar.type = 'button';
    cerrar.className = 'jbt-cerrar';
    cerrar.textContent = 'Cerrar';
    cerrar.onclick = () => { hoja.hidden = true; };
    caja.append(cerrar);
    hoja.replaceChildren(caja);
    hoja.hidden = false;
  }
  hoja.onclick = e => { if (e.target === hoja) hoja.hidden = true; };

  // Cada opción pulsa el botón original, así la función sigue siendo la misma.
  const avisos = () => [
    ['#jbStaffChatToggle', '💬 Chat privado del equipo'],
    ['.lv-btn', '🟢 Chat de clientes'],
    ['#jbReservationRescueToggle', '🆘 Reservas por rescatar'],
    ['#jbStaffPushControl', '🔔 Activar avisos en este equipo']
  ].map(([sel, nombre]) => [$(sel), nombre]).filter(([n]) => n && !n.hidden)
    .map(([n, nombre]) => {
      const numero = (n.textContent.match(/[1-9]\d*/) || [])[0];
      return [numero ? `${nombre} (${numero})` : nombre, () => n.click()];
    });
  const secciones = () => {
    const nav = visible($('#panel-secreto')) ? $('.pc-section-nav') : $('#jbAdminNav');
    return nav ? [...nav.querySelectorAll('button')].filter(b => !b.hidden)
      .map(b => [b.textContent.trim(), () => { b.click(); window.scrollTo(0, 0); }]) : [];
  };
  const volver = () => [...document.querySelectorAll('#panel-secreto .admin-header button')]
    .filter(b => !b.closest('.pc-section-nav')).map(b => [b.textContent.trim(), () => b.click()]);

  const svg = c => `<svg viewBox="0 0 48 48" aria-hidden="true">${c}</svg>`;
  const ICONOS = {
    inicio: svg('<path d="M9 22h30v20H9z" fill="#f4e3bd"/><path d="M4 24 24 6l20 18z" fill="#c8102e"/><path d="M20 28h9v14h-9z" fill="#1d4f91"/><circle cx="27" cy="35" r="1.5" fill="#ffd470"/><path d="M12 28h5v6h-5z" fill="#6fc3ff"/>'),
    agendar: svg('<rect x="6" y="9" width="36" height="33" rx="6" fill="#fff"/><path d="M6 15a6 6 0 0 1 6-6h24a6 6 0 0 1 6 6v5H6z" fill="#c8102e"/><path d="M15 5v9M33 5v9" stroke="#444" stroke-width="4" stroke-linecap="round"/><circle cx="24" cy="31" r="8" fill="#22b573"/><path d="M24 27v8M20 31h8" stroke="#fff" stroke-width="3" stroke-linecap="round"/>'),
    equipo: svg('<path d="M4 8h28v20H16l-9 8v-8H4z" fill="#2f8cff"/><path d="M20 18h24v19h-4v7l-8-7H20z" fill="#ffd470"/><path d="M26 27h.1M32 27h.1M38 27h.1" stroke="#5a3d00" stroke-width="4" stroke-linecap="round"/>'),
    clientes: svg('<circle cx="19" cy="17" r="10" fill="#e9b08a"/><path d="M9 15q1-11 11-11t10 10q-8-6-21 1z" fill="#3a2418"/><path d="M4 44q2-16 15-16t15 16z" fill="#8e5bd9"/><circle cx="36" cy="32" r="10" fill="#22b573"/><path d="M31 32h10M36 27v10" stroke="#fff" stroke-width="3"/>'),
    menu: svg('<rect x="6" y="6" width="16" height="16" rx="4" fill="#ff7a45"/><rect x="26" y="6" width="16" height="16" rx="4" fill="#2f8cff"/><rect x="6" y="26" width="16" height="16" rx="4" fill="#22b573"/><rect x="26" y="26" width="16" height="16" rx="4" fill="#ffd470"/>')
  };
  const sinEmoji = t => t.replace(/^[^\p{L}\p{N}¿]+/u, '');

  /* Accesos directos: Palma Codes envía "Ir a: Sección" y quien lo recibe ve un botón. */
  function irA(nombre) {
    const x = $('#jbStaffChatClose');
    if (x) x.click();
    const b = [...document.querySelectorAll('#jbAdminNav button')].find(n => n.textContent.includes(nombre));
    if (b) b.click(); else alert(`No encontré la sección "${nombre}" en esta cuenta.`);
  }
  function atajos() {
    const mensajes = $('#jbStaffChatMessages'), texto = $('#jbStaffChatText'), form = $('#jbStaffChatForm');
    if (!mensajes || !texto || !form) return;
    mensajes.querySelectorAll('*').forEach(n => {
      if (n.children.length || n.dataset.jbtIr) return;
      const m = n.textContent.match(/Ir a: (Propuestas|Reservas|Estadísticas|Horarios|Productos|Fotos y TV|Reseñas|Cuenta y ayuda)/);
      if (!m) return;
      n.dataset.jbtIr = '1';
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'jbt-ir';
      b.textContent = `Toca aquí para ver ${m[1]} ➜`;
      b.onclick = () => irA(m[1]);
      n.after(b);
    });
    const user = window.firebase && firebase.apps.length && firebase.auth().currentUser;
    if (!user || user.email !== 'palmacodes@palmacodes.cl' || $('#jbtAtajos')) return;
    const fila = document.createElement('div');
    fila.id = 'jbtAtajos';
    ['Propuestas', 'Reservas', 'Horarios', 'Reseñas', 'Fotos y TV'].forEach(s => {
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = `Enviar acceso: ${s}`;
      b.onclick = () => { texto.value = `Mira esto. Ir a: ${s}`; texto.dispatchEvent(new Event('input', { bubbles: true })); form.requestSubmit(); };
      fila.append(b);
    });
    form.prepend(fila);
  }

  let firma = '';
  function pintar() {
    const dentro = visible($('#admin-panel')) || visible($('#panel-secreto'));
    const tapado = ['#jbAgendarClienteModal', '#jbStaffChatPanel', '#jbReservationRescuePanel', '.lv-box', '.lv-alarma']
      .some(s => visible($(s)));
    document.body.classList.toggle('jbt-on', dentro);
    barra.hidden = !dentro || tapado;
    atajos();
    if (!dentro) { hoja.hidden = true; return; }
    const agendar = $('#jbAgendarClienteCard');
    const puedeAgendar = agendar && !agendar.hidden && visible($('#admin-panel'));
    const equipo = $('#jbStaffChatToggle'), clientes = $('.lv-btn');
    const nuevoEquipo = equipo && /[1-9]/.test(equipo.textContent);
    const nuevoCliente = clientes && /nuevo/i.test(clientes.textContent);
    const hayClientes = clientes && !clientes.hidden;
    const nueva = [puedeAgendar, !!equipo, hayClientes, nuevoEquipo, nuevoCliente].join();
    if (nueva === firma) return;
    firma = nueva;
    barra.replaceChildren(
      boton(ICONOS.inicio, 'Inicio', () => { const s = secciones()[0]; if (s) s[1](); }),
      ...(puedeAgendar ? [boton(ICONOS.agendar, 'Agendar', () => $('#jbAgendarClienteAbrir').click(), 'jbt-principal')] : []),
      ...(equipo ? [boton(ICONOS.equipo, 'Equipo', () => equipo.click(), nuevoEquipo ? 'jbt-punto' : '')] : []),
      ...(hayClientes ? [boton(ICONOS.clientes, 'Clientes', () => clientes.click(), nuevoCliente ? 'jbt-punto' : '')] : []),
      boton(ICONOS.menu, 'Menú', () => abrirHoja('¿Qué quieres ver?',
        [...secciones(), ...avisos().filter(([t]) => /rescatar|Activar/.test(t)), ...volver()].map(([t, a]) => [sinEmoji(t), a])))
    );
  }
  setInterval(pintar, 600);
  pintar();
})();
