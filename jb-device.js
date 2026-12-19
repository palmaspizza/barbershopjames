(() => {
  'use strict';
  if (window.JB_TV === true) return;
  const watched = new WeakSet();
  // true si no se pudo consultar /api/device: entonces NO se sobrescribe la cookie del dispositivo.
  let restoreFailed = false;
  const call = body => fetch('/api/device', {
    method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body), signal: AbortSignal.timeout?.(6000)
  }).then(response => response.ok ? response.json() : null);

  function watch(auth) {
    if (!auth || watched.has(auth)) return;
    watched.add(auth);
    auth.onAuthStateChanged(async user => {
      if (!user) return;
      if (restoreFailed) return; // un fallo de red no debe reemplazar el uid que ya tenía las reservas
      try {
        await call({ action: 'save', idToken: await user.getIdToken() });
        await navigator.storage?.persist?.();
      } catch (error) { console.warn('No se pudo recordar el dispositivo:', error); }
    });
  }

  async function restore(auth) {
    watch(auth);
    // Una respuesta válida sin token = este navegador no tiene cookie. Un null/error = falló la consulta:
    // se reintenta una vez antes de crear un invitado nuevo (que dejaría las reservas en otro uid).
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const result = await call({ action: 'restore' });
        if (result) {
          restoreFailed = false;
          return result.token ? await auth.signInWithCustomToken(result.token) : null;
        }
      } catch (error) {
        console.warn('No se pudo recuperar la sesión de invitado:', error);
      }
      if (attempt === 0) await new Promise(resolve => setTimeout(resolve, 1500));
    }
    restoreFailed = true;
    return null;
  }

  window.JBDevice = Object.freeze({ restore, watch });
  const start = () => watch(window.JB_BOOKING_AUTH);
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start, { once: true });
  else start();
})();
