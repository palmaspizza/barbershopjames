const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1']);

export function assertLocalFirebaseEmulators(request, env) {
  const isLocalRequest = LOCAL_HOSTS.has(new URL(request.url).hostname);
  const databaseHost = String(env.FIREBASE_DATABASE_EMULATOR_HOST || '').trim();
  const authHost = String(env.FIREBASE_AUTH_EMULATOR_HOST || '').trim();
  const projectId = String(env.FIREBASE_EMULATOR_PROJECT_ID || '').trim();
  const emulatorConfigured = Boolean(databaseHost || authHost);

  if (!isLocalRequest && emulatorConfigured) {
    throw new Error('Emulator configuration cannot be used from a non-local request.');
  }
  if (isLocalRequest && (!databaseHost || !authHost)) {
    throw new Error('Local requests require both Firebase emulators.');
  }
  if (emulatorConfigured &&
      (!/^(127\.0\.0\.1|localhost):9000$/.test(databaseHost) ||
        !/^(127\.0\.0\.1|localhost):9099$/.test(authHost) ||
        !/^demo-[A-Za-z0-9-]+$/.test(projectId))) {
    throw new Error('Firebase emulator hosts must be loopback and use a demo-* project.');
  }
}
