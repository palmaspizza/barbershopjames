const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const projectDir = __dirname;
const agendarHtml = fs.readFileSync(path.join(projectDir, 'agendar.html'), 'utf8');
const googleBackupSource = fs.readFileSync(
  path.join(projectDir, 'google-backup-client.js'),
  'utf8'
);

const profileHelperStart = agendarHtml.indexOf('function jbLeerIdPerfilGoogle(uid)');
const profileHelperEnd = agendarHtml.indexOf(
  '\n  async function jbPersistirPerfilSesion',
  profileHelperStart
);
assert.ok(profileHelperStart >= 0 && profileHelperEnd > profileHelperStart);
const profileHelperSource = agendarHtml.slice(profileHelperStart, profileHelperEnd);

function createStorage(values = {}) {
  const entries = new Map(Object.entries(values));
  return {
    getItem(key) {
      return entries.has(key) ? entries.get(key) : null;
    },
    setItem(key, value) {
      entries.set(key, String(value));
    },
    removeItem(key) {
      entries.delete(key);
    }
  };
}

function createProfileContext({ uid, clientId, google, storageValues = {} }) {
  const context = {
    jbSesionCliente: { clienteId: clientId },
    localStorage: createStorage(storageValues),
    crypto: { randomUUID: () => 'generated-profile-id' },
    CustomEvent: function CustomEvent() {},
    dispatchEvent() {},
    console: { warn() {} },
    JB_BOOKING_AUTH: {
      currentUser: {
        uid,
        providerData: google ? [{ providerId: 'google.com' }] : []
      }
    }
  };
  context.window = context;
  vm.createContext(context);
  vm.runInContext(
    `${profileHelperSource}\n` +
      'globalThis.ensureClientId = jbAsegurarIdPerfilCliente;',
    context
  );
  return context;
}

function createGoogleSyncContext({ users, user, localProfile }) {
  const localStorage = createStorage({
    jb_perfil: JSON.stringify(localProfile)
  });
  const adoptedIds = [];
  const database = {
    ref(pathName) {
      const [, uid, child] = pathName.split('/');
      return {
        async once(event) {
          assert.equal(event, 'value');
          return { val: () => child ? undefined : users[uid] || null };
        },
        async update(values) {
          users[uid] = { ...(users[uid] || {}), ...values };
        },
        async set() {
          throw new Error('No reservation indexes should be written in this test.');
        }
      };
    }
  };
  const context = {
    document: null,
    localStorage,
    JB_GOOGLE_BACKUP_READY: true,
    JB_BOOKING_DB: database,
    JB_BOOKING_AUTH: { currentUser: user },
    JBBookingClient: {
      async listMine() {
        return { reservations: [] };
      }
    },
    jbAdoptGoogleClientProfileId(uid, profileId) {
      adoptedIds.push([uid, profileId]);
    },
    console
  };
  vm.createContext(context);
  vm.runInContext(googleBackupSource, context);
  return { backup: context.JBGoogleBackup, localStorage, adoptedIds };
}

test('a linked Google account reuses one customer profile ID across devices', async () => {
  const uid = 'google-account-uid';
  const user = {
    uid,
    isAnonymous: false,
    providerData: [{ providerId: 'google.com' }],
    email: 'customer@example.com'
  };
  const users = {};
  const firstDevice = createGoogleSyncContext({
    users,
    user,
    localProfile: { clienteId: `uid_${uid}_first-device` }
  });

  await firstDevice.backup.syncGoogleAccount(user);
  assert.equal(users[uid].clientProfileId, `uid_${uid}_first-device`);

  const secondDevice = createGoogleSyncContext({
    users,
    user,
    localProfile: { clienteId: `uid_${uid}_second-device` }
  });
  await secondDevice.backup.syncGoogleAccount(user);

  assert.equal(users[uid].clientProfileId, `uid_${uid}_first-device`);
  assert.equal(
    secondDevice.localStorage.getItem(`jb_google_client_profile_${uid}`),
    `uid_${uid}_first-device`
  );
  assert.deepEqual(secondDevice.adoptedIds, [[uid, `uid_${uid}_first-device`]]);
});

test('Google profile identity is reused while guest profiles remain session-scoped', () => {
  const uid = 'google-account-uid';
  const googleContext = createProfileContext({
    uid,
    clientId: 'local_new-device',
    google: true,
    storageValues: {
      [`jb_google_client_profile_${uid}`]: `uid_${uid}_saved-profile`
    }
  });
  assert.equal(googleContext.ensureClientId(uid), `uid_${uid}_saved-profile`);

  const guestContext = createProfileContext({
    uid: 'anonymous-session-uid',
    clientId: 'local_guest-profile',
    google: false
  });
  assert.equal(
    guestContext.ensureClientId('anonymous-session-uid'),
    'uid_anonymous-session-uid_guest-profile'
  );
});
