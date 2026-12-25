/* Diseño original: este archivo solo ordena los botones flotantes y añade los accesos directos del chat. */
(() => {
  'use strict';
  const $ = s => document.querySelector(s);
  const estilo = document.createElement('style');
  const orden = document.createElement('style');
  estilo.textContent = `
  .jbt-ir{display:block;width:100%;margin-top:8px;min-height:52px;border:0;border-radius:12px;background:#22b573;color:#04210f;font:800 16px system-ui;cursor:pointer}
  #jbtAtajos{display:flex;gap:6px;overflow-x:auto;padding:6px 0}
  #jbtAtajos button{flex:0 0 auto;min-height:42px;border-radius:20px;border:1px solid #c9a45e;background:#1e1f25;color:#fff;padding:0 12px;cursor:pointer}`;
  document.head.append(estilo, orden);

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

  // Los botones van en filas de dos, abajo, y la página deja espacio para que no tapen nada.
  const BOTONES = ['#jbStaffChatToggle', '.lv-btn', '#jbStaffPushControl', '#jbReservationRescueToggle'];
  function ordenar() {
    atajos();
    const hay = BOTONES.filter(s => { const n = $(s); return n && n.getClientRects().length; });
    let css = '';
    hay.forEach((sel, i) => {
      const solo = i === hay.length - 1 && i % 2 === 0;
      const izquierda = solo || i % 2 === 0;
      const ancho = solo ? 'min(544px, calc(100vw - 16px))' : 'min(269px, calc(50vw - 11px))';
      css += `html body ${sel}{position:fixed!important;box-sizing:border-box!important;margin:0!important;right:auto!important;top:auto!important;`
        + `left:${izquierda ? 'max(8px, calc(50vw - 272px))' : 'calc(50vw + 3px)'}!important;width:${ancho}!important;`
        + `bottom:calc(${8 + Math.floor(i / 2) * 52}px + env(safe-area-inset-bottom,0px))!important;`
        + 'height:46px!important;min-height:46px!important;padding:0 6px!important;font-size:13px!important;line-height:1.15!important;justify-content:center;overflow:hidden}';
    });
    if (hay.length) css += `body{padding-bottom:${16 + Math.ceil(hay.length / 2) * 52}px!important}`;
    if (css !== orden.textContent) orden.textContent = css;
  }
  setInterval(ordenar, 700);
  ordenar();
})();
