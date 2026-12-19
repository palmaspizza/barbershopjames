// Aviso breve para vincular Google: solo a quien aún no la tiene, máximo 3 veces (una por día).
// Nunca bloquea la página: cualquier error se ignora en silencio.
(() => {
  'use strict';
  try {
    if (window.JB_TV === true) return;
    const KEY = 'jb_google_prompt';
    const MAX_SHOWS = 3;
    const DELAY_MS = 7000;

    const read = () => { try { return JSON.parse(localStorage.getItem(KEY) || '{}') || {}; } catch (e) { return {}; } };
    const write = value => { try { localStorage.setItem(KEY, JSON.stringify(value)); } catch (e) { /* sin espacio */ } };
    const today = () => new Date().toLocaleDateString('sv-SE');
    const isGoogle = user => Boolean(user && !user.isAnonymous &&
      (user.providerData || []).some(provider => provider.providerId === 'google.com'));

    function build() {
      const box = document.createElement('div');
      box.id = 'jbGooglePrompt';
      box.setAttribute('role', 'dialog');
      box.setAttribute('aria-label', 'Guarda tu reserva con Google');
      box.style.cssText = 'position:fixed;left:12px;right:12px;bottom:calc(12px + env(safe-area-inset-bottom,0px));' +
        'z-index:2147483000;max-width:420px;margin:0 auto;padding:16px;border:1px solid rgba(228,166,79,.6);' +
        'border-radius:16px;background:#17181c;color:#f3efe6;box-shadow:0 10px 40px rgba(0,0,0,.6);' +
        'font:15px/1.4 system-ui,sans-serif;';
      box.innerHTML =
        '<strong style="display:block;font-size:1.05rem;color:#e4a64f;margin-bottom:8px">Guarda tu reserva con Google</strong>' +
        '<ul style="list-style:none;margin:0 0 12px;padding:0;display:grid;gap:5px">' +
        '<li>✔ Tu hora no se pierde si cambias de celular</li>' +
        '<li>✔ Mírala, cámbiala o cancélala desde cualquiera</li>' +
        '<li>✔ 1 toque, sin contraseñas</li></ul>' +
        '<button type="button" data-act="go" style="width:100%;min-height:48px;border:0;border-radius:12px;background:#e4a64f;color:#101114;font:700 1rem system-ui,sans-serif;cursor:pointer">Continuar con Google</button>' +
        '<button type="button" data-act="no" style="width:100%;margin-top:6px;min-height:40px;border:0;background:none;color:#aaa;font:inherit;cursor:pointer">Ahora no</button>' +
        '<div data-role="status" role="status" aria-live="polite" style="margin-top:6px;font-size:.85rem;color:#f0c879"></div>';
      return box;
    }

    function show() {
      if (document.getElementById('jbGooglePrompt')) return;
      const box = build();
      const status = box.querySelector('[data-role="status"]');
      const close = () => box.remove();
      box.querySelector('[data-act="no"]').addEventListener('click', close);
      box.querySelector('[data-act="go"]').addEventListener('click', () => {
        const button = document.getElementById('jbGoogleBackupButton');
        if (!button || button.disabled) {
          status.textContent = 'Entra a «Mis reservas» para vincular Google.';
          return;
        }
        const original = document.getElementById('jbGoogleBackupStatus');
        if (original && window.MutationObserver) {
          const mirror = () => {
            status.textContent = original.textContent || '';
            if (original.dataset.state === 'success') {
              write({ ...read(), linked: true });
              setTimeout(close, 2500);
            }
          };
          new MutationObserver(mirror).observe(original, { childList: true, characterData: true, subtree: true, attributes: true });
        }
        status.textContent = 'Abriendo Google…';
        button.click(); // mismo flujo de siempre, dentro del gesto del cliente (no lo bloquea el navegador)
      });
      document.body.appendChild(box);
    }

    function decide(user) {
      if (isGoogle(user)) { write({ ...read(), linked: true }); return; }
      const state = read();
      if (state.linked) return;
      if ((state.shown || 0) >= MAX_SHOWS || state.last === today()) return;
      try { if (window.JBGoogleBackup && window.JBGoogleBackup.detectEmbeddedBrowser()) return; } catch (e) { /* sigue */ }
      setTimeout(() => {
        const latest = window.JB_BOOKING_AUTH && window.JB_BOOKING_AUTH.currentUser;
        if (isGoogle(latest) || document.getElementById('jbVipSplash')) return;
        const fresh = read();
        write({ ...fresh, shown: (fresh.shown || 0) + 1, last: today() });
        show();
      }, DELAY_MS);
    }

    let tries = 0;
    const wait = setInterval(() => {
      const auth = window.JB_BOOKING_AUTH;
      if (auth && typeof auth.onAuthStateChanged === 'function') {
        clearInterval(wait);
        let first = true;
        auth.onAuthStateChanged(user => { if (first) { first = false; decide(user); } });
      } else if (++tries > 50) clearInterval(wait);
    }, 300);
  } catch (error) {
    console.warn('Aviso de Google no disponible:', error);
  }
})();
