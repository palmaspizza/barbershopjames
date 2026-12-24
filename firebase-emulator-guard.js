(function (root) {
  'use strict';

  const host = root.location && root.location.hostname;
  if (host !== 'localhost' && host !== '127.0.0.1') return;

  const firebase = root.firebase;
  if (!firebase || typeof firebase.initializeApp !== 'function') {
    throw new Error('Firebase SDK must load before the local emulator guard.');
  }

  const originalInitializeApp = firebase.initializeApp;
  firebase.initializeApp = function (config, name) {
    const localConfig = {
      ...config,
      apiKey: 'demo-api-key',
      authDomain: '127.0.0.1',
      databaseURL: 'http://127.0.0.1:9000?ns=demo-jamesalberto-default-rtdb',
      projectId: 'demo-jamesalberto'
    };
    const app = originalInitializeApp.call(firebase, localConfig, name);
    app.auth().useEmulator('http://127.0.0.1:9099');
    app.database().useEmulator('127.0.0.1', 9000);
    return app;
  };
  root.JB_FIREBASE_EMULATOR_ACTIVE = true;
})(window);
