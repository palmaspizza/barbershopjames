(() => {
  'use strict';
  if (window.JB_TV === true) return;
  const watched = new WeakSet();
  const call = body => fetch('/api/device', {
    method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body), signal: AbortSignal.timeout?.(6000)
  }).then(response => response.ok ? response.json() : null);

  function watch(auth) {
    if (!auth || watched.has(auth)) return;
    watched.add(auth);
    auth.onAuthStateChanged(async user => {
      if (!user) return;
      try {
        await call({ action: 'save', idToken: await user.getIdToken() });
        await navigator.storage?.persist?.();
      } catch (error) { console.warn('No se pudo recordar el dispositivo:', error); }
    });
  }

  async function restore(auth) {
    watch(auth);
    try {
      const result = await call({ action: 'restore' });
      return result?.token ? await auth.signInWithCustomToken(result.token) : null;
    } catch (error) {
      console.warn('No se pudo recuperar la sesión de invitado:', error);
      return null;
    }
  }

  window.JBDevice = Object.freeze({ restore, watch });
  const start = () => watch(window.JB_BOOKING_AUTH);
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start, { once: true });
  else start();
})();
