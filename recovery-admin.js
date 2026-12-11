(function () {
  'use strict';

  function allowed(user) {
    return user && ['james@palmacodes.cl', 'palmacodes@palmacodes.cl'].includes(String(user.email || '').toLowerCase());
  }

  function init() {
    if (!firebase || !firebase.auth) return;
    firebase.auth().onAuthStateChanged(user => {
      if (!allowed(user)) return;
      const params = new URLSearchParams(window.location.search);
      const deepUid = params.get('recoverApprove') === '1' ? params.get('uid') : '';
      const deepPhone = params.get('telefono') || '';
      const deepCode = params.get('codigo') || '';
      const card = document.createElement('div');
      card.id = 'jbRecoveryAdminPanel';
      card.style.cssText = 'position:fixed;right:18px;bottom:18px;z-index:100000;width:min(360px,calc(100vw - 36px));max-height:70vh;overflow:auto;background:#17191d;border:1px solid #4b4f55;border-radius:14px;padding:14px;color:#fff;';
      card.innerHTML = deepUid
        ? `<h3 style="margin:0 0 8px;">Aprobación solicitada</h3><div id="jbRecoveryAdminDeep" style="margin-bottom:10px;color:#c8c8c8;font-size:.86rem;">Número: ${deepPhone.replace(/[^0-9]/g,'')} · Código: ${deepCode.replace(/[^A-Z0-9]/g,'')}</div><div id="jbRecoveryAdminList"></div>`
        : '<h3 style="margin:0 0 8px;">Solicitudes de recuperación</h3><div id="jbRecoveryAdminList"></div>';
      if (!document.getElementById('jbRecoveryAdminPanel')) document.body.appendChild(card);
      firebase.database().ref('recuperaciones').orderByChild('estado').equalTo('pendiente').on('value', snapshot => {
        const list = card.querySelector('#jbRecoveryAdminList');
        list.innerHTML = '';
        snapshot.forEach(child => {
          const item = child.val();
          const uid = child.key;
          if (!item || Date.now() > Number(item.expiraEn || 0)) return;
          if (deepUid && uid !== deepUid) return;
          const row = document.createElement('div');
          row.style.cssText = 'border-top:1px solid #333;padding:10px 0;';
          row.innerHTML = `<div style="font-size:1.35rem;font-weight:800;">${String(item.telefono || '').replace(/[^\d]/g, '')}</div><div>Código: <b>${String(item.codigo || '').replace(/[^A-Z0-9]/g, '')}</b></div>`;
          const warning = document.createElement('p');
          warning.textContent = 'Aprueba solo si el mensaje te llegó desde el chat de este número.';
          warning.style.cssText = 'margin:8px 0 0;color:#c8c8c8;font-size:.86rem;line-height:1.35;';
          const verify = document.createElement('a');
          verify.target = '_blank';
          verify.rel = 'noopener noreferrer';
          verify.href = 'https://wa.me/' + String(item.telefono || '').replace(/\D/g, '');
          verify.textContent = 'Verificar cliente';
          verify.style.cssText = 'display:inline-block;margin:8px 6px 0 0;padding:8px;border-radius:8px;background:#0ea5e9;color:#fff;text-decoration:none;font-weight:800;';
          const approve = document.createElement('button');
          approve.textContent = 'Aprobar';
          approve.onclick = async () => {
            await firebase.database().ref('autorizados').child(item.telefono).child(uid).set(true);
            await child.ref.update({ estado: 'aprobada' });
          };
          approve.style.cssText = 'margin:8px 6px 0 0;padding:8px;border:0;border-radius:8px;background:#0ea5e9;color:#fff;font-weight:800;';
          const reject = document.createElement('button');
          reject.textContent = 'Rechazar';
          reject.onclick = () => child.ref.update({ estado: 'rechazada' });
          reject.style.cssText = 'margin:8px 6px 0 0;padding:8px;border:1px solid #777;border-radius:8px;background:#23262b;color:#fff;';
          const revoke = document.createElement('button');
          revoke.textContent = 'Quitar dispositivos';
          revoke.onclick = () => firebase.database().ref('autorizados').child(item.telefono).remove();
          revoke.style.cssText = 'margin:8px 6px 0 0;padding:8px;border:1px solid #777;border-radius:8px;background:#23262b;color:#fff;';
          row.append(warning, verify, approve, reject, revoke);
          list.appendChild(row);
        });
      });
    });
  }

  window.JBRecoveryAdmin = { init };
  init();
})();
