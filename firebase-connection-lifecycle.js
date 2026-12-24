(function (global) {
  'use strict';

  const singleton = '__jbFirebaseConnectionLifecycle';
  const backgroundDelayMs = 30_000;
  if (global[singleton]) return;

  let pendingWrites = 0;
  let disconnectTimer = null;
  let disconnectDueAt = 0;
  let offline = false;
  let deferredDisconnect = false;

  function databases() {
    const sdk = global.firebase;
    if (!sdk || !Array.isArray(sdk.apps) || !sdk.apps.length || !sdk.database) return [];
    return sdk.apps.map(app => sdk.database(app));
  }

  function hasActiveWork() {
    return pendingWrites > 0 || global._jbConfirmandoReserva === true;
  }

  function clearDisconnectTimer() {
    if (disconnectTimer !== null) {
      global.clearTimeout(disconnectTimer);
      disconnectTimer = null;
    }
  }

  function goOnline() {
    clearDisconnectTimer();
    disconnectDueAt = 0;
    deferredDisconnect = false;
    databases().forEach(database => {
      try {
        database.goOnline();
      } catch (error) {
        console.error('No se pudo reactivar la conexión de Realtime Database:', error);
      }
    });
    offline = false;
  }

  function tryGoOffline() {
    disconnectTimer = null;
    if (global.document.visibilityState !== 'hidden') {
      deferredDisconnect = false;
      return;
    }
    if (hasActiveWork()) {
      disconnectTimer = global.setTimeout(tryGoOffline, 1000);
      return;
    }

    databases().forEach(database => {
      try {
        database.goOffline();
      } catch (error) {
        console.error('No se pudo pausar la conexión de Realtime Database:', error);
      }
    });
    offline = true;
    deferredDisconnect = false;
  }

  function scheduleDisconnect(delayMs) {
    clearDisconnectTimer();
    disconnectDueAt = Date.now() + delayMs;
    deferredDisconnect = true;
    disconnectTimer = global.setTimeout(tryGoOffline, delayMs);
  }

  function finishWrite() {
    pendingWrites = Math.max(0, pendingWrites - 1);
    if (deferredDisconnect && Date.now() >= disconnectDueAt && !hasActiveWork()) {
      clearDisconnectTimer();
      tryGoOffline();
    }
  }

  function wrapWrites(referencePrototype) {
    const requiredMethods = ['set', 'update', 'remove', 'transaction'];
    const optionalMethods = ['setPriority', 'setWithPriority'];
    const descriptors = new Map();

    for (const name of requiredMethods.concat(optionalMethods)) {
      let owner = referencePrototype;
      while (owner && !Object.prototype.hasOwnProperty.call(owner, name)) {
        owner = Object.getPrototypeOf(owner);
      }
      const descriptor = owner && Object.getOwnPropertyDescriptor(owner, name);
      if (requiredMethods.includes(name) &&
          (!descriptor || typeof descriptor.value !== 'function' ||
            descriptor.writable === false && descriptor.configurable === false)) {
        console.error(`No se pudo proteger la escritura Firebase "${name}"; no se pausará la conexión.`);
        return false;
      }
      if (descriptor && typeof descriptor.value === 'function') descriptors.set(name, { owner, descriptor });
    }

    try {
      descriptors.forEach(({ owner, descriptor }, name) => {
        Object.defineProperty(owner, name, {
          ...descriptor,
          value: function () {
            const result = descriptor.value.apply(this, arguments);
            if (!result || typeof result.then !== 'function') return result;

            pendingWrites += 1;
            if (offline) {
              databases().forEach(database => {
                try {
                  database.goOnline();
                } catch (error) {
                  console.error('No se pudo reactivar Firebase para completar una escritura:', error);
                }
              });
              offline = false;
              if (global.document.visibilityState === 'hidden') {
                deferredDisconnect = true;
                disconnectDueAt = Math.min(disconnectDueAt || Date.now(), Date.now());
              }
            }

            return result.then(
              value => {
                finishWrite();
                return value;
              },
              error => {
                finishWrite();
                throw error;
              }
            );
          }
        });
      });
      return true;
    } catch (error) {
      descriptors.forEach(({ owner, descriptor }, name) => {
        try {
          Object.defineProperty(owner, name, descriptor);
        } catch (restoreError) {
          console.error(`No se pudo restaurar el método Firebase "${name}":`, restoreError);
        }
      });
      console.error('No se pudo instrumentar el seguimiento de escrituras Firebase:', error);
      return false;
    }
  }

  function install() {
    if (global[singleton]) return true;
    const sdk = global.firebase;
    if (!sdk || !Array.isArray(sdk.apps) || !sdk.apps.length || !sdk.database) return false;

    try {
      const referencePrototype = Object.getPrototypeOf(sdk.database(sdk.apps[0]).ref());
      if (!wrapWrites(referencePrototype)) return false;
    } catch (error) {
      console.error('No se pudo instalar el control de conexiones Firebase:', error);
      return false;
    }

    global[singleton] = Object.freeze({
      get pendingWrites() { return pendingWrites; },
      get offline() { return offline; }
    });
    global.document.addEventListener('visibilitychange', () => {
      if (global.document.visibilityState === 'hidden') {
        scheduleDisconnect(backgroundDelayMs);
      } else {
        goOnline();
      }
    });
    if (global.document.visibilityState === 'hidden') scheduleDisconnect(backgroundDelayMs);
    return true;
  }

  if (!install()) {
    let attempts = 0;
    const retry = global.setInterval(() => {
      attempts += 1;
      if (install() || attempts >= 100) {
        global.clearInterval(retry);
        if (attempts >= 100 && !global[singleton]) {
          console.error('Firebase no se inicializó; el controlador no pausará conexiones.');
        }
      }
    }, 50);
  }
})(window);
