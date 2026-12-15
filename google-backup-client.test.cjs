const assert = require('node:assert/strict');
const test = require('node:test');

const values = {
  'users/google-user-1': {
    uid: 'google-user-1',
    createdAt: 123
  }
};
const localValues = new Map([
  ['jb_perfil', JSON.stringify({ telefono: '+56912345678' })],
  ['mis_reservas_jamesbarber', JSON.stringify([
    { reservaId: 'localBookingRef01', barbero: 'James' }
  ])]
]);
const database = {
  ref(path) {
    return {
      once: async () => ({ val: () => values[path] || null }),
      update: async updates => {
        if (!path) {
          Object.entries(updates).forEach(([childPath, value]) => {
            values[childPath] = value;
          });
          return;
        }
        values[path] = { ...(values[path] || {}), ...updates };
      },
      set: async value => {
        values[path] = value;
      }
    };
  }
};
const auth = { currentUser: null };
const indexedReservations = [{
  reservationId: 'localBookingRef01',
  barber: 'James',
  createdAt: 456
}];
let listMineCalls = 0;
globalThis.JB_GOOGLE_BACKUP_READY = true;
globalThis.JB_BOOKING_AUTH = auth;
globalThis.JB_BOOKING_DB = database;
globalThis.JBBookingClient = {
  async listMine(db, currentAuth, entries) {
    assert.equal(db, database);
    assert.equal(currentAuth, auth);
    const localEntries = JSON.parse(localValues.get('mis_reservas_jamesbarber') || '[]')
      .map(entry => ({ reservationId: entry.reservaId, barber: entry.barbero }));
    assert.deepEqual(entries, localEntries);
    listMineCalls += 1;
    return {
      reservations: currentAuth.currentUser && currentAuth.currentUser.uid === 'google-user-1'
        ? indexedReservations
        : []
    };
  }
};
globalThis.localStorage = {
  getItem: key => localValues.get(key) || null,
  setItem: (key, value) => localValues.set(key, String(value))
};
require('./google-backup-client.js');

test('Google profile preserves creation time and indexes same-UID guest reservations', async () => {
  const user = {
    uid: 'google-user-1',
    email: 'client@example.com',
    displayName: 'Cliente',
    photoURL: 'https://example.com/avatar.png',
    phoneNumber: null,
    isAnonymous: false,
    providerData: [{
      providerId: 'google.com',
      email: 'client@example.com',
      displayName: 'Cliente',
      photoURL: 'https://example.com/avatar.png'
    }]
  };

  auth.currentUser = user;
  await JBGoogleBackup.syncGoogleAccount(user, { includeLocalPhone: true });

  assert.equal(values['users/google-user-1'].uid, 'google-user-1');
  assert.equal(values['users/google-user-1'].email, 'client@example.com');
  assert.equal(values['users/google-user-1'].displayName, 'Cliente');
  assert.equal(values['users/google-user-1'].photoURL, 'https://example.com/avatar.png');
  assert.equal(values['users/google-user-1'].phone, '+56912345678');
  assert.equal(values['users/google-user-1'].createdAt, 123);
  assert.equal(values['users/google-user-1'].points, undefined);
  assert.deepEqual(values['users/google-user-1/bookings/localBookingRef01'], {
    barber: 'James',
    reservationId: 'localBookingRef01',
    createdAt: 456
  });
  assert.equal(listMineCalls, 1);

  localValues.set('jb_perfil', JSON.stringify({ telefono: '56987654321' }));
  assert.equal(await JBGoogleBackup.syncPhoneFromChat(user), true);
  assert.equal(values['users/google-user-1'].phone, '56987654321');
});

test('a Google sign-in does not claim another local session phone by default', async () => {
  localValues.delete('mis_reservas_jamesbarber');
  const user = {
    uid: 'google-user-2',
    email: 'another-client@example.com',
    displayName: 'Otra persona',
    isAnonymous: false,
    providerData: [{
      providerId: 'google.com',
      email: 'another-client@example.com',
      displayName: 'Otra persona'
    }]
  };

  auth.currentUser = user;
  await JBGoogleBackup.syncGoogleAccount(user);

  assert.equal(values['users/google-user-2'].phone, undefined);
});

test('an existing Google account receives a verified copy of an anonymous user data', async () => {
  const sourceUid = 'anonymous-user-1';
  const googleUid = 'google-user-existing';
  const reservation = {
    nombre: 'Cliente',
    barbero: 'James',
    fecha: '2026-12-20',
    hora: '10:00',
    servicios: 'Corte',
    telefono: '56912345678',
    ownerUid: sourceUid,
    requestId: 'migratedBooking01',
    duracionMinutos: 30,
    estado: 'confirmada',
    createdAt: 456
  };
  localValues.set('jbAnonymousMigrationUid', sourceUid);
  values[`account_migrations/${sourceUid}`] = {
    sourceUid,
    targetEmail: 'existing@example.com',
    createdAt: 123,
    reservations: {
      migratedBooking01: {
        sourceOwnerUid: sourceUid,
        reservationId: 'migratedBooking01',
        barber: 'James',
        reservation
      }
    },
    profile: {
      clienteUid: sourceUid,
      clienteId: `uid_${sourceUid}_profile`,
      nombreDisplay: 'Cliente'
    },
    chatId: 'anonymous-chat-1'
  };
  values['chats/anonymous-chat-1'] = {
    clienteUid: sourceUid,
    mensajes: { first: { texto: 'Hola' } }
  };
  const user = {
    uid: googleUid,
    email: 'existing@example.com',
    displayName: 'Cliente',
    isAnonymous: false,
    providerData: [{ providerId: 'google.com', email: 'existing@example.com' }]
  };

  auth.currentUser = user;
  await JBGoogleBackup.syncGoogleAccount(user);

  assert.deepEqual(
    values[`users/${googleUid}/migratedReservations/migratedBooking01`].reservation,
    reservation
  );
  assert.equal(values[`users/${googleUid}/bookings/migratedBooking01`].reservationId,
    'migratedBooking01');
  assert.equal(values['chats/anonymous-chat-1'].clienteUid, googleUid);
  assert.equal(values[`clientes/uid_${googleUid}`].clienteUid, googleUid);
  assert.equal(values[`clientes/uid_${googleUid}`].nombreDisplay, 'Cliente');
});

test('detects embedded browsers but accepts external iOS browsers', () => {
  assert.equal(JBGoogleBackup.detectEmbeddedBrowser('Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1'), false);
  assert.equal(JBGoogleBackup.detectEmbeddedBrowser('Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.1 (KHTML, like Gecko) Mobile/15E148 Instagram 320.0.0'), true);
  assert.equal(JBGoogleBackup.detectEmbeddedBrowser('Mozilla/5.0 (Linux; Android 14; Pixel) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/120.0.0.0 Mobile Safari/537.36 wv'), true);
  assert.equal(JBGoogleBackup.detectEmbeddedBrowser('Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/120.0.0.0 Mobile/15E148 Safari/604.1'), false);
});

test('maps common Google sign-in errors to Spanish guidance', () => {
  assert.match(JBGoogleBackup.friendlyAuthError({ code: 'auth/unauthorized-domain' }), /habilitado para este dominio/);
  assert.match(JBGoogleBackup.friendlyAuthError({ code: 'auth/network-request-failed' }), /conectar con Google/);
  assert.match(JBGoogleBackup.friendlyAuthError({ code: 'auth/popup-closed-by-user' }), /No se hizo ningún cambio/);
  assert.match(JBGoogleBackup.friendlyAuthError({ code: 'auth/account-exists-with-different-credential' }), /No se mezclaron reservas/);
  assert.match(JBGoogleBackup.friendlyAuthError({ code: 'auth/internal-error', message: 'disallowed_useragent' }), /Abrir en Safari|Abrir en Chrome/);
});

test('uses local persistence and starts popup synchronously on click with redirect fallback', async () => {
  const originalDocument = globalThis.document;
  const originalFirebase = globalThis.firebase;
  const originalAddEventListener = globalThis.addEventListener;
  const originalSessionStorage = globalThis.sessionStorage;
  const originalUserAgent = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  let clickHandler;
  let popupStarted = false;
  let redirectStarted = false;
  let redirectResultChecked = false;
  let persistenceValue;
  const status = { dataset: {} };
  const button = {
    disabled: false,
    textContent: 'Continuar con Google',
    addEventListener(eventName, handler) {
      assert.equal(eventName, 'click');
      clickHandler = handler;
    }
  };
  globalThis.document = {
    getElementById(id) {
      if (id === 'jbGoogleBackupButton') return button;
      if (id === 'jbGoogleBackupStatus') return status;
      return null;
    }
  };
  const setUserAgent = userAgent => Object.defineProperty(globalThis, 'navigator', {
    configurable: true,
    value: { userAgent }
  });
  setUserAgent('Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36');
  globalThis.addEventListener = () => {};
  globalThis.sessionStorage = {
    getItem: () => null,
    removeItem: () => {},
    setItem: () => {}
  };
  globalThis.firebase = {
    auth: {
      Auth: { Persistence: { LOCAL: 'local' } },
      GoogleAuthProvider: class {
        setCustomParameters() {}
      }
    }
  };
  Object.assign(auth, {
    currentUser: null,
    setPersistence(value) {
      persistenceValue = value;
      return Promise.resolve();
    },
    getRedirectResult() {
      redirectResultChecked = true;
      return Promise.resolve(null);
    },
    onAuthStateChanged() {},
    signInWithPopup() {
      popupStarted = true;
      const error = new Error('popup blocked');
      error.code = 'auth/popup-blocked';
      return Promise.reject(error);
    },
    signInWithRedirect() {
      redirectStarted = true;
      return Promise.resolve();
    }
  });

  try {
    JBGoogleBackup.initialize();
    assert.equal(button.disabled, true);
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(persistenceValue, 'local');
    assert.equal(button.disabled, false);
    assert.equal(redirectResultChecked, true);

    setUserAgent('Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.1 (KHTML, like Gecko) Mobile/15E148 Instagram 320.0.0');
    clickHandler();
    assert.equal(popupStarted, false);
    assert.equal(redirectStarted, true);
    assert.equal(status.dataset.state, undefined);

    setUserAgent('Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36');
    clickHandler();
    assert.equal(popupStarted, true);
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(redirectStarted, true);
    assert.equal(button.disabled, false);
  } finally {
    globalThis.document = originalDocument;
    globalThis.firebase = originalFirebase;
    globalThis.addEventListener = originalAddEventListener;
    globalThis.sessionStorage = originalSessionStorage;
    if (originalUserAgent) {
      Object.defineProperty(globalThis, 'navigator', originalUserAgent);
    } else {
      delete globalThis.navigator;
    }
  }
});
