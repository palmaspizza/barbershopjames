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
  #jbtBarra span{display:block;font-size:24px;line-height:1.2}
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
    const i = document.createElement('span');
    i.textContent = icono;
    b.append(i, texto);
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

  let firma = '';
  function pintar() {
    const dentro = visible($('#admin-panel')) || visible($('#panel-secreto'));
    const tapado = ['#jbAgendarClienteModal', '#jbStaffChatPanel', '#jbReservationRescuePanel', '.lv-box', '.lv-alarma']
      .some(s => visible($(s)));
    document.body.classList.toggle('jbt-on', dentro);
    barra.hidden = !dentro || tapado;
    if (!dentro) { hoja.hidden = true; return; }
    const agendar = $('#jbAgendarClienteCard');
    const puedeAgendar = agendar && !agendar.hidden && visible($('#admin-panel'));
    const hayAviso = avisos().some(([t]) => /\(\d+\)/.test(t) && /equipo|rescatar/.test(t));
    const nueva = `${puedeAgendar}|${hayAviso}`;
    if (nueva === firma) return;
    firma = nueva;
    barra.replaceChildren(
      boton('🏠', 'Inicio', () => { const s = secciones()[0]; if (s) s[1](); }),
      ...(puedeAgendar ? [boton('➕', 'Agendar', () => $('#jbAgendarClienteAbrir').click(), 'jbt-principal')] : []),
      boton('🔔', 'Avisos', () => abrirHoja('Avisos y chats', avisos()), hayAviso ? 'jbt-punto' : ''),
      boton('☰', 'Menú', () => abrirHoja('¿Qué quieres ver?', [...secciones(), ...volver()]))
    );
  }
  setInterval(pintar, 600);
  pintar();
})();
