(function (root) {
  const pendingSyncs = new Map();
  const LINK_REDIRECT_UID_KEY = 'jbGoogleLinkRedirectUid';
  const MIGRATION_UID_KEY = 'jbAnonymousMigrationUid';
  let initialized = false;
  let authObserversInstalled = false;
  let persistenceReady = false;
  let pendingCredential = null;
  let pendingMigration = null;

  function googleBackupReady() {
    return root.JB_GOOGLE_BACKUP_READY === true;
  }

  function normalizedEmail(value) {
    return String(value || '').trim().toLowerCase();
  }

  function isPermissionDeniedError(error) {
    return String(error && error.code || '').toUpperCase().includes('PERMISSION_DENIED') ||
      /permission_denied/i.test(String(error && error.message || ''));
  }

  function localReservationEntries() {
    try {
      const entries = JSON.parse(root.localStorage.getItem('mis_reservas_jamesbarber') || '[]');
      return Array.isArray(entries)
        ? entries.filter(entry => entry && entry.reservaId && entry.barbero).map(entry => ({
            reservationId: String(entry.reservaId),
            barber: String(entry.barbero)
          }))
        : [];
    } catch (error) {
      console.warn('No se pudieron leer las referencias locales de reservas:', error);
      return [];
    }
  }

  function rememberMigrationUid(uid) {
    try {
      root.localStorage.setItem(MIGRATION_UID_KEY, uid);
    } catch (error) {
      console.warn('No se pudo guardar el UID de migración:', error);
    }
  }

  const MIGRATION_CLIENT_KEY = 'jbAnonymousMigrationClienteId';
  const migrationDoneKey = uid => `jbMigrationDone_${uid}`;

  function rememberMigrationClienteId(clienteId) {
    try { root.localStorage.setItem(MIGRATION_CLIENT_KEY, String(clienteId || '')); }
    catch (error) { console.warn('No se pudo guardar el perfil de migración:', error); }
  }

  function readMigrationClienteId() {
    try { return String(root.localStorage.getItem(MIGRATION_CLIENT_KEY) || ''); }
    catch (error) { return ''; }
  }

  function migrationDone(uid) {
    try { return root.localStorage.getItem(migrationDoneKey(uid)) === '1'; }
    catch (error) { return false; }
  }

  function finishMigration(uid) {
    try {
      root.localStorage.setItem(migrationDoneKey(uid), '1');
      if (root.localStorage.getItem(MIGRATION_UID_KEY) === uid) {
        root.localStorage.removeItem(MIGRATION_UID_KEY);
        root.localStorage.removeItem(MIGRATION_CLIENT_KEY);
      }
    } catch (error) { console.warn('No se pudo cerrar la migración local:', error); }
  }

  function readMigrationUid() {
    try {
      return String(root.localStorage.getItem(MIGRATION_UID_KEY) || '');
    } catch (error) {
      console.warn('No se pudo leer el UID de migración:', error);
      return '';
    }
  }

  async function prepareAnonymousMigration(auth, user, targetEmail) {
    if (!(Boolean(user) && !user.email && !(user.providerData || []).length) || !user.uid) return null;
    const result = await root.JBBookingClient.listMine(
      databaseInstance(),
      auth,
      localReservationEntries()
    );
    const reservations = {};
    (result.reservations || []).forEach(reservation => {
      const id = String(reservation.reservationId || reservation.id || '');
      const barber = String(reservation.barber || reservation.barbero || '');
      if (!id || !['James', 'Alberto'].includes(barber)) return;
      reservations[id] = {
        sourceOwnerUid: user.uid,
        reservationId: id,
        barber,
        reservation
      };
    });
    const profile = localProfile();
    let profileSnapshot = null;
    if (profile.clienteId) {
      const snapshot = await databaseInstance()
        .ref(`clientes/${String(profile.clienteId)}`)
        .once('value');
      profileSnapshot = snapshot.val();
    }
    let chatId = '';
    try {
      chatId = String(root.localStorage.getItem('jbChatId') || '');
    } catch (error) {
      console.warn('No se pudo leer el chat de la sesión anónima:', error);
    }
    return {
      sourceUid: user.uid,
      targetEmail: normalizedEmail(targetEmail),
      reservations,
      profile: profileSnapshot,
      chatId,
      clienteId: String(profile.clienteId || '')
    };
  }

  async function createAnonymousMigrationClaim(migration) {
    if (!migration || !migration.sourceUid || !migration.targetEmail) {
      throw new Error('No se pudo validar la cuenta Google para migrar tus reservas.');
    }
    rememberMigrationUid(migration.sourceUid);
    rememberMigrationClienteId(migration.clienteId);
    const claim = {
      sourceUid: migration.sourceUid,
      targetEmail: migration.targetEmail,
      createdAt: Date.now(),
      reservations: migration.reservations || {},
      profile: migration.profile || null,
      chatId: migration.chatId || ''
    };
    try {
      await databaseInstance().ref(`account_migrations/${migration.sourceUid}`).set(claim);
    } catch (error) {
      if (!isPermissionDeniedError(error)) throw error;
      const existing = (await databaseInstance()
        .ref(`account_migrations/${migration.sourceUid}`)
        .once('value')).val();
      if (!existing ||
          existing.sourceUid !== migration.sourceUid ||
          normalizedEmail(existing.targetEmail) !== migration.targetEmail) {
        throw error;
      }
    }
  }

  // Pide al servidor que traspase de verdad las reservas del invitado a esta cuenta (con reintentos).
  async function requestServerMigration(user, sourceUid) {
    let lastError = null;
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        const response = await root.fetch('/api/migrate', {
          method: 'POST',
          credentials: 'same-origin',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            idToken: await user.getIdToken(attempt > 0),
            oldUid: sourceUid,
            clienteId: readMigrationClienteId()
          })
        });
        if (response.ok) return await response.json();
        const failure = new Error(`migrate ${response.status}`);
        if (response.status >= 400 && response.status < 500 && response.status !== 429) {
          failure.permanent = true;
          throw failure;
        }
        lastError = failure;
      } catch (error) {
        if (error && error.permanent) throw error;
        lastError = error;
      }
      await new Promise(resolve => root.setTimeout(resolve, 800 * (attempt + 1)));
    }
    throw lastError || new Error('migrate');
  }

  async function migrateFromUid(user, sourceUid, allowCopyFallback) {
    const claimSnapshot = await databaseInstance()
      .ref(`account_migrations/${sourceUid}`)
      .once('value');
    const claim = claimSnapshot.val();
    if (!claim ||
        claim.sourceUid !== sourceUid ||
        normalizedEmail(claim.targetEmail) !== normalizedEmail(user.email)) {
      return {};
    }
    // 1) Traspaso real: las reservas pasan a ser de esta cuenta (se pueden ver, cambiar y cancelar).
    try {
      await requestServerMigration(user, sourceUid);
      finishMigration(sourceUid);
      return {
        reservations: [],
        profile: claim.profile && typeof claim.profile === 'object' ? claim.profile : null,
        chatId: claim.chatId || ''
      };
    } catch (error) {
      console.error('No se pudo traspasar las reservas en el servidor; se reintentará:', error);
    }
    if (!allowCopyFallback) return {};
    // 2) Respaldo: si el servidor no responde, al menos se copian para verlas (se reintenta en la próxima visita).
    const reservations = claim.reservations && typeof claim.reservations === 'object'
      ? claim.reservations
      : {};
    const entries = Object.values(reservations).filter(entry =>
      entry &&
      entry.sourceOwnerUid === sourceUid &&
      entry.reservationId &&
      ['James', 'Alberto'].includes(entry.barber) &&
      entry.reservation
    );
    if (!entries.length && !claim.profile && !claim.chatId) return {};
    const updates = {};
    entries.forEach(entry => {
      updates[`users/${user.uid}/migratedReservations/${entry.reservationId}`] = entry;
      updates[`users/${user.uid}/bookings/${entry.reservationId}`] = {
        barber: entry.barber,
        reservationId: entry.reservationId,
        createdAt: Number(entry.reservation.createdAt || entry.reservation.timestamp) || Date.now()
      };
    });
    if (Object.keys(updates).length) await databaseInstance().ref().update(updates);
    if (claim.chatId) {
      const chatSnapshot = await databaseInstance()
        .ref(`chats/${claim.chatId}`)
        .once('value');
      const chat = chatSnapshot.val();
      if (chat && chat.clienteUid === sourceUid) {
        await databaseInstance().ref(`chats/${claim.chatId}`).update({
          clienteUid: user.uid
        });
      }
    }
    return {
      reservations: entries.map(entry => entry.reservation),
      profile: claim.profile && typeof claim.profile === 'object' ? claim.profile : null,
      chatId: claim.chatId || ''
    };
  }

  async function migrateAnonymousReservations(user) {
    if (!isGoogleUser(user)) return {};
    const sources = new Map();
    const remembered = readMigrationUid();
    if (remembered && !migrationDone(remembered)) sources.set(remembered, true);
    // Clientes que migraron con la versión anterior (solo copias): se traspasan solos al volver a entrar.
    try {
      const legacy = (await databaseInstance()
        .ref(`users/${user.uid}/migratedReservations`)
        .once('value')).val() || {};
      Object.values(legacy).forEach(entry => {
        const uid = String(entry && entry.sourceOwnerUid || '');
        if (uid && uid !== user.uid && !migrationDone(uid) && !sources.has(uid)) sources.set(uid, false);
      });
    } catch (error) {
      console.warn('No se pudieron revisar las migraciones anteriores:', error);
    }
    let result = {};
    for (const [sourceUid, allowCopyFallback] of sources) {
      try {
        const partial = await migrateFromUid(user, sourceUid, allowCopyFallback);
        result = {
          reservations: [...(result.reservations || []), ...(partial.reservations || [])],
          profile: result.profile || partial.profile || null,
          chatId: result.chatId || partial.chatId || ''
        };
      } catch (error) {
        console.error('No se pudo migrar desde la sesión anterior:', error);
      }
    }
    return result;
  }

  function googleBackupPausedError() {
    const error = new Error(
      'El respaldo Google está pausado hasta completar la migración verificada de reservas antiguas.'
    );
    error.code = 'GOOGLE_BACKUP_PAUSED';
    return error;
  }

  function authInstance() {
    return root.JB_BOOKING_AUTH;
  }

  function databaseInstance() {
    return root.JB_BOOKING_DB;
  }

  function isGoogleUser(user) {
    return Boolean(user && !user.isAnonymous &&
      Array.isArray(user.providerData) &&
      user.providerData.some(provider => provider.providerId === 'google.com'));
  }

  function setStatus(message, state) {
    const status = document.getElementById('jbGoogleBackupStatus');
    if (!status) return;
    status.textContent = message || '';
    if (state) status.dataset.state = state;
    else delete status.dataset.state;
  }

  function localProfile() {
    try {
      return JSON.parse(root.localStorage.getItem('jb_perfil') || 'null') || {};
    } catch (error) {
      console.warn('No se pudo leer el perfil local del cliente:', error);
      return {};
    }
  }

  function clientProfileIdStorageKey(uid) {
    return `jb_google_client_profile_${uid}`;
  }

  function validClientProfileId(uid, value) {
    const id = String(value || '');
    return (id === `uid_${uid}` || id.startsWith(`uid_${uid}_`)) &&
      /^[A-Za-z0-9_-]{1,256}$/.test(id);
  }

  // El perfil de la cuenta puede ser el que el invitado ya tenía (uid_<otro>_...): las reglas de
  // Firebase impiden usar un perfil ajeno, así que solo se acepta el formato.
  function validAccountProfileId(value) {
    return /^uid_[A-Za-z0-9_-]{1,252}$/.test(String(value || ''));
  }

  function rememberLinkRedirectUid(uid) {
    try {
      root.sessionStorage.setItem(LINK_REDIRECT_UID_KEY, uid);
    } catch (error) {
      console.warn('No se pudo guardar el estado temporal de vinculación Google:', error);
    }
  }

  function consumeLinkRedirectUid(uid) {
    let expectedUid = '';
    try {
      expectedUid = root.sessionStorage.getItem(LINK_REDIRECT_UID_KEY) || '';
      root.sessionStorage.removeItem(LINK_REDIRECT_UID_KEY);
    } catch (error) {
      console.warn('No se pudo recuperar el estado temporal de vinculación Google:', error);
    }
    return Boolean(uid && expectedUid && expectedUid === uid);
  }

  function hasGoogleProvider(user) {
    return Boolean(user && Array.isArray(user.providerData) &&
      user.providerData.some(provider => provider.providerId === 'google.com'));
  }

  async function loadAndIndexReservations(user) {
    const db = databaseInstance();
    const auth = authInstance();
    // 1) Referencias de este dispositivo + indice del UID (misma logica de antes).
    const result = await root.JBBookingClient.listMine(db, auth, localReservationEntries());
    const failures = [];
    const indexed = new Set();
    const indexReservation = async (id, barber, createdAt) => {
      if (!id || !['James', 'Alberto'].includes(barber) || indexed.has(id)) return;
      indexed.add(id);
      try {
        await db.ref(`users/${user.uid}/bookings/${id}`).update({
          barber,
          reservationId: id,
          createdAt: Number(createdAt) || Date.now()
        });
      } catch (error) {
        console.error(`No se pudo indexar la reserva ${id} en el perfil Google:`, error);
        failures.push(id);
      }
    };
    await Promise.all((result.reservations || []).map(reservation => indexReservation(
      String(reservation.reservationId || reservation.id || ''),
      String(reservation.barber || reservation.barbero || ''),
      reservation.createdAt || reservation.timestamp
    )));

    // 2) Reservas guardadas en el perfil del dispositivo (invitado) que se estan
    // vinculando a esta cuenta. Se recuperan por WhatsApp/clienteId y se indexan
    // en el perfil Google para verlas tambien desde otros telefonos.
    let recovered = [];
    try {
      const local = localProfile();
      const phone = String(local.telefono || '').replace(/\D/g, '');
      const clienteId = String(local.clienteId || '');
      const puedeBuscar = root.JBBookingClient && typeof root.JBBookingClient.listMineByContact === 'function';
      if (puedeBuscar && (/^569\d{8}$/.test(phone) || clienteId)) {
        const contact = await root.JBBookingClient.listMineByContact(db, auth, {
          phone,
          name: String(local.nombreDisplay || ''),
          clienteIds: clienteId ? [clienteId] : [],
          uids: [user.uid],
          localEntries: localReservationEntries()
        });
        recovered = contact.reservations || [];
        await Promise.all(recovered.map(reservation => indexReservation(
          String(reservation.reservationId || reservation.id || ''),
          String(reservation.barber || reservation.barbero || ''),
          reservation.createdAt || reservation.timestamp
        )));
      }
    } catch (error) {
      console.warn('No se pudieron recuperar las reservas del perfil local al vincular Google:', error);
    }

    if (typeof root.jbCargarMisReservasSeguras === 'function') {
      await root.jbCargarMisReservasSeguras();
    }
    if (failures.length) {
      throw new Error(`Google quedó vinculado, pero no se pudo actualizar el índice de ${failures.length} reserva(s). Tus citas siguen guardadas; vuelve a actualizar Mis Reservas.`);
    }
    const all = [...(result.reservations || []), ...recovered];
    return all.filter((r, i) => all.findIndex(x => x.reservationId === r.reservationId) === i);
  }

  async function syncGoogleAccount(user, options = {}) {
    if (!googleBackupReady()) throw googleBackupPausedError();
    if (!isGoogleUser(user)) return [];
    if (pendingSyncs.has(user.uid)) return pendingSyncs.get(user.uid);
    const pending = (async function () {
      const db = databaseInstance();
      const migration = await migrateAnonymousReservations(user);
      const profileRef = db.ref(`users/${user.uid}`);
      const snapshot = await profileRef.once('value');
      const existing = snapshot.val() || {};
      const provider = (user.providerData || []).find(item => item.providerId === 'google.com') || {};
      const local = localProfile();
      const clientProfileId = validAccountProfileId(existing.clientProfileId)
        ? existing.clientProfileId
        : validClientProfileId(user.uid, local.clienteId)
          ? local.clienteId
          : `uid_${user.uid}`;
      const profile = {
        uid: user.uid,
        email: String(user.email || provider.email || existing.email || ''),
        displayName: String(user.displayName || provider.displayName || existing.displayName || ''),
        photoURL: String(user.photoURL || provider.photoURL || existing.photoURL || ''),
        clientProfileId
      };
      const phone = String(
        user.phoneNumber ||
        (options.includeLocalPhone ? local.telefono : '') ||
        existing.phone ||
        ''
      ).trim();
      if (phone) profile.phone = phone;
      if (!existing.createdAt) profile.createdAt = Date.now();
      await profileRef.update(profile);
      if (migration.profile) {
        const existingClientProfile = (await db
          .ref(`clientes/${clientProfileId}`)
          .once('value')).val() || {};
        await db.ref(`clientes/${clientProfileId}`).update({
          ...migration.profile,
          ...existingClientProfile,
          clienteId: clientProfileId,
          clienteUid: user.uid,
          ultimaActividad: Date.now()
        });
      }
      root.localStorage.setItem(clientProfileIdStorageKey(user.uid), clientProfileId);
      if (typeof root.jbAdoptGoogleClientProfileId === 'function') {
        // Adopta el perfil del dispositivo (nombre, teléfono, clienteId) en lugar de
        // reemplazarlo; el perfil local queda respaldado en la cuenta Google.
        try { root.jbAdoptGoogleClientProfileId(user.uid, clientProfileId); }
        catch (error) { console.warn('No se pudo adoptar el perfil local en Google:', error); }
      }
      return loadAndIndexReservations(user);
    })();
    pendingSyncs.set(user.uid, pending);
    try {
      return await pending;
    } finally {
      if (pendingSyncs.get(user.uid) === pending) pendingSyncs.delete(user.uid);
    }
  }

  async function syncPhoneFromChat(user) {
    if (!googleBackupReady()) return false;
    if (!isGoogleUser(user)) return false;
    const phone = String(localProfile().telefono || '').trim();
    if (!phone) return false;
    await databaseInstance().ref(`users/${user.uid}`).update({ phone });
    return true;
  }

  function detectEmbeddedBrowser(userAgent) {
    const ua = String(userAgent ||
      (root.navigator && root.navigator.userAgent) || '');
    if (/\b(?:Instagram|FBAN|FBAV|FB_IAB|FBSS|FBIOS|FB4A|TikTok|BytedanceWebview|musical_ly|MicroMessenger|Snapchat|Pinterest|Threads|LinkedInApp|WhatsApp|Telegram|Discord)\b/i.test(ua) ||
        /\b(?:Line\/|LIFF|Twitter|WebView)\b/i.test(ua) ||
        /;\s*wv\)|\bwv\b/i.test(ua) ||
        (/Android/i.test(ua) && /Version\/4\.0/i.test(ua) && /Chrome\//i.test(ua))) {
      return true;
    }
    const iosWebKit = /\b(?:iPhone|iPad|iPod)\b/i.test(ua) && /AppleWebKit/i.test(ua);
    const knownIosBrowser = /\b(?:Safari|CriOS|FxiOS|EdgiOS|OPiOS|GSA|DuckDuckGo)\b/i.test(ua);
    return iosWebKit && !knownIosBrowser;
  }

  function externalBrowserMessage() {
    return 'Google no funciona dentro de algunos navegadores de redes sociales. Abre el menú ⋯ y elige «Abrir en Safari» o «Abrir en Chrome»; luego vuelve a Mis Reservas. También puedes reservar aquí como invitado.';
  }

  function isDisallowedUserAgent(error) {
    const detail = `${error && error.code || ''} ${error && error.message || ''}`;
    return /disallowed[_\s-]?useragent/i.test(detail);
  }

  function friendlyAuthError(error) {
    const code = String(error && error.code || '');
    if (isDisallowedUserAgent(error) || detectEmbeddedBrowser()) {
      return externalBrowserMessage();
    }
    if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
      return 'No se hizo ningún cambio. Puedes intentarlo nuevamente cuando quieras.';
    }
    if (code === 'auth/unauthorized-domain') {
      return 'Google todavía no está habilitado para este dominio. Puedes seguir reservando como invitado mientras se autoriza en Firebase.';
    }
    if (code === 'auth/network-request-failed') {
      return 'No pudimos conectar con Google. Revisa tu conexión e inténtalo otra vez; tus reservas como invitado siguen disponibles.';
    }
    if (code === 'auth/account-exists-with-different-credential' ||
        code === 'auth/credential-already-in-use' ||
        code === 'GOOGLE_GUEST_DATA_CONFLICT') {
      return 'Esa cuenta Google ya está asociada a otro perfil. No se mezclaron reservas. Usa la cuenta que ya tenía tus citas o continúa como invitado en este dispositivo.';
    }
    if (code === 'GOOGLE_MIGRATION_FAILED') {
      return 'No pudimos pasar tus reservas a tu cuenta Google. No se borró nada: siguen guardadas en este dispositivo. Inténtalo otra vez en un momento.';
    }
    if (code === 'GOOGLE_BACKUP_PAUSED') {
      return 'El respaldo con Google está pausado mientras migramos perfiles antiguos de forma segura. Tus reservas no se modificaron; continúa como invitado en este dispositivo.';
    }
    if (code === 'auth/popup-blocked') {
      return 'Tu navegador bloqueó la ventana de Google. Toca el botón otra vez o permite las ventanas emergentes.';
    }
    if (code === 'auth/operation-not-supported-in-this-environment') {
      return externalBrowserMessage();
    }
    if (code === 'auth/web-storage-unsupported' ||
        code === 'auth/unsupported-persistence-type' ||
        code === 'GOOGLE_PERSISTENCE_UNAVAILABLE') {
      return 'Este navegador no puede mantener guardada la sesión Google. Ábrelo en Safari o Chrome normal; mientras tanto, puedes reservar como invitado.';
    }
    return 'No se pudo completar el acceso con Google. Inténtalo más tarde o continúa como invitado.';
  }

  function explainError(error) {
    return friendlyAuthError(error);
  }

  // La cuenta Google ya existía (p. ej. usada en otro celular): se traspasan las reservas del invitado
  // automáticamente, sin pedir confirmaciones extra. Si algo falla ANTES de entrar, el invitado queda intacto.
  async function migrateIntoExistingGoogleAccount(auth, anonymousUser, error, button) {
    const targetEmail = normalizedEmail(error && error.email);
    if (!targetEmail || !error.credential) throw error;
    button.textContent = 'Pasando tus reservas…';
    setStatus('Esta cuenta Google ya existía. Estamos pasando tus reservas a tu cuenta…');
    const isGuest = Boolean(anonymousUser) && !anonymousUser.email && !(anonymousUser.providerData || []).length;
    if (isGuest) {
      const migration = await prepareAnonymousMigration(auth, anonymousUser, targetEmail);
      const hasReservations = Object.keys(migration.reservations || {}).length > 0;
      try {
        await createAnonymousMigrationClaim(migration);
      } catch (claimError) {
        console.error('No se pudo registrar la migración:', claimError);
        // Con reservas en juego no se entra: así el invitado sigue intacto y se puede reintentar.
        if (hasReservations) {
          const failure = new Error('No se pudo registrar la migración de reservas.');
          failure.code = 'GOOGLE_MIGRATION_FAILED';
          throw failure;
        }
      }
    }
    const signedIn = await auth.signInWithCredential(error.credential);
    const user = signedIn.user || auth.currentUser;
    await syncGoogleAccount(user);
  }

  async function continueWithGoogle(button) {
    const auth = authInstance();
    const status = document.getElementById('jbGoogleBackupStatus');
    if (!googleBackupReady()) {
      setStatus(friendlyAuthError(googleBackupPausedError()), 'warning');
      return;
    }
    if (!auth || !databaseInstance() || !root.firebase || !root.JBBookingClient) {
      setStatus('El respaldo con Google no está disponible en este momento.', 'error');
      return;
    }
    if (!persistenceReady) {
      setStatus(friendlyAuthError({ code: 'GOOGLE_PERSISTENCE_UNAVAILABLE' }), 'error');
      return;
    }
    button.disabled = true;
    button.textContent = 'Conectando…';
    setStatus('Abriendo Google…');
    try {
      const provider = new root.firebase.auth.GoogleAuthProvider();
      provider.setCustomParameters({ prompt: 'select_account' });
      let user = auth.currentUser;

      if (detectEmbeddedBrowser() && !isGoogleUser(user)) {
        if ((Boolean(user) && !user.email && !(user.providerData || []).length) && typeof user.linkWithRedirect === 'function') {
          rememberLinkRedirectUid(user.uid);
          await user.linkWithRedirect(provider);
        } else if (typeof auth.signInWithRedirect === 'function') {
          await auth.signInWithRedirect(provider);
        } else {
          setStatus(externalBrowserMessage(), 'warning');
          button.textContent = 'Continuar con Google';
          return;
        }
        return;
      }

      if (isGoogleUser(user)) {
        pendingCredential = null;
        await syncGoogleAccount(user);
      } else if (pendingCredential) {
        // Segundo toque: el cliente aceptó entrar teniendo citas como invitado.
        const credential = pendingCredential;
        pendingCredential = null;
        await createAnonymousMigrationClaim(pendingMigration);
        pendingMigration = null;
        const signedIn = await auth.signInWithCredential(credential);
        user = signedIn.user || auth.currentUser;
        await syncGoogleAccount(user);
      } else if (user && typeof user.linkWithPopup === 'function') {
        const linkingAnonymousSession = (Boolean(user) && !user.email && !(user.providerData || []).length);
        try {
          const linked = await user.linkWithPopup(provider);
          user = linked.user || auth.currentUser;
          await syncGoogleAccount(user, { includeLocalPhone: linkingAnonymousSession });
        } catch (error) {
          const alreadyInUse = error && error.code === 'auth/credential-already-in-use' && error.credential;
          if (!alreadyInUse) throw error;
          if (!normalizedEmail(error.email)) throw error;
          await migrateIntoExistingGoogleAccount(auth, user, error, button);
        }
      } else {
        try {
          const signedIn = await auth.signInWithPopup(provider);
          await syncGoogleAccount(signedIn.user || auth.currentUser);
        } catch (error) {
          if (error && error.code !== 'auth/popup-blocked' &&
              error.code !== 'auth/popup-closed-by-user') throw error;
          if (typeof auth.signInWithRedirect !== 'function') throw error;
          await auth.signInWithRedirect(provider);
          return;
        }
      }

      button.textContent = 'Google vinculado';
      setStatus('Google quedó vinculado. Tus reservas activas y pasadas aparecerán en Mis Reservas.', 'success');
    } catch (error) {
      console.error('No se pudo completar el respaldo con Google:', error);
      const alreadyLinked = isGoogleUser(auth.currentUser);
      setStatus(
        alreadyLinked
          ? `Google quedó vinculado, pero no se pudo completar la sincronización: ${friendlyAuthError(error)}`
          : explainError(error),
        error && (error.code === 'auth/popup-closed-by-user' ||
          error.code === 'auth/cancelled-popup-request') ? '' : 'error'
      );
      button.textContent = alreadyLinked ? 'Google vinculado' : 'Continuar con Google';
    } finally {
      button.disabled = !persistenceReady;
      if (status && status.dataset.state === 'success') button.textContent = 'Google vinculado';
    }
  }

  function showPostBookingOffer() {
    if (root.JB_TV) return;
    const body = document.getElementById('jbChatBody');
    if (!body) return;
    const previous = document.getElementById('jbGoogleBackupOffer');
    if (previous) previous.remove();
    const offer = document.createElement('div');
    offer.id = 'jbGoogleBackupOffer';
    offer.style.cssText = 'display:grid;gap:.55rem;max-width:94%;padding:.85rem 1rem;border:1px solid rgba(228,166,79,.5);border-radius:14px;background:#1a1b20;color:#eee;line-height:1.45;';
    const message = document.createElement('div');
    message.textContent = googleBackupReady()
      ? 'Guarda tus horas y consúltalas desde otro teléfono al entrar con la misma cuenta Google. Vincularla es opcional y tu reserva ya está confirmada.'
      : 'Tu reserva ya está confirmada. El respaldo Google está pausado mientras migramos perfiles antiguos de forma segura; conserva este dispositivo para consultar tus citas.';
    const link = document.createElement('a');
    link.href = '#misReservasSection';
    link.textContent = 'Ir a Mis Reservas';
    link.style.cssText = 'color:#e4a64f;font-weight:700;';
    offer.append(message, link);
    body.appendChild(offer);
    link.addEventListener('click', () => {
      root.setTimeout(() => {
        const button = document.getElementById('jbGoogleBackupButton');
        if (button) button.focus();
      }, 100);
    });
    if (typeof root.jbScrollBottom === 'function') root.jbScrollBottom();
  }

  function installAuthObservers(auth, button) {
    if (authObserversInstalled) return;
    authObserversInstalled = true;
    if (typeof auth.getRedirectResult === 'function') {
      auth.getRedirectResult().then(result => {
        if (result && result.user) {
          const includeLocalPhone = consumeLinkRedirectUid(result.user.uid);
          return syncGoogleAccount(result.user, { includeLocalPhone });
        }
        consumeLinkRedirectUid('');
        return null;
      }).then(() => {
        if (auth.currentUser && isGoogleUser(auth.currentUser)) {
          button.textContent = 'Google vinculado';
          setStatus('Google quedó vinculado. Tus reservas activas y pasadas aparecerán en Mis Reservas.', 'success');
        }
      }).catch(error => {
        consumeLinkRedirectUid('');
        if (error && error.code === 'auth/credential-already-in-use' && error.credential &&
            auth.currentUser && (Boolean(auth.currentUser) && !auth.currentUser.email && !(auth.currentUser.providerData || []).length)) {
          if (normalizedEmail(error.email)) {
            return migrateIntoExistingGoogleAccount(auth, auth.currentUser, error, button)
              .then(() => {
                button.textContent = 'Google vinculado';
                setStatus('Google quedó vinculado. Tus reservas activas y pasadas aparecerán en Mis Reservas.', 'success');
              })
              .catch(migrationError => {
                console.error('No se pudo completar la migración tras el retorno de Google:', migrationError);
                button.textContent = 'Continuar con Google';
                setStatus(explainError(migrationError), 'error');
              });
          }
        }
        console.error('No se pudo completar el retorno de Google:', error);
        setStatus(explainError(error), 'error');
      });
    }
    if (typeof root.addEventListener === 'function') {
      root.addEventListener('jb-perfil-actualizado', () => {
        void syncPhoneFromChat(auth.currentUser).catch(error => {
          console.error('No se pudo actualizar el teléfono del perfil Google desde el chat:', error);
          setStatus('No se pudo actualizar el teléfono del perfil Google. Tus reservas no se modificaron.', 'error');
        });
      });
    }
    if (typeof auth.onAuthStateChanged === 'function') {
      auth.onAuthStateChanged(user => {
        if (!isGoogleUser(user)) return;
        button.textContent = 'Google vinculado';
        void syncGoogleAccount(user).then(() => {
          setStatus('Google quedó vinculado. Tus reservas activas y pasadas aparecerán en Mis Reservas.', 'success');
        }).catch(error => {
          console.error('No se pudo sincronizar el perfil Google:', error);
          setStatus(explainError(error), 'error');
        });
      });
    }
  }

  function configurePersistence(auth, button) {
    const localPersistence = root.firebase &&
      root.firebase.auth &&
      root.firebase.auth.Auth &&
      root.firebase.auth.Auth.Persistence &&
      root.firebase.auth.Auth.Persistence.LOCAL;
    if (!localPersistence || typeof auth.setPersistence !== 'function') {
      button.disabled = true;
      setStatus(friendlyAuthError({ code: 'GOOGLE_PERSISTENCE_UNAVAILABLE' }), 'warning');
      installAuthObservers(auth, button);
      return;
    }
    button.disabled = true;
    let persistenceTask;
    try {
      // Firebase compat's LOCAL is the equivalent of browserLocalPersistence.
      persistenceTask = auth.setPersistence(localPersistence);
    } catch (error) {
      console.error('No se pudo configurar la persistencia local de Google:', error);
      setStatus(friendlyAuthError(error), 'warning');
      installAuthObservers(auth, button);
      return;
    }
    Promise.resolve(persistenceTask).then(() => {
      persistenceReady = true;
      button.disabled = false;
      installAuthObservers(auth, button);
      if (detectEmbeddedBrowser() && !isGoogleUser(auth.currentUser)) {
        setStatus(externalBrowserMessage(), 'warning');
      }
    }).catch(error => {
      console.error('No se pudo configurar la persistencia local de Google:', error);
      persistenceReady = false;
      button.disabled = true;
      installAuthObservers(auth, button);
      setStatus(friendlyAuthError(error), 'warning');
    });
  }

  function initialize() {
    if (initialized) return;
    initialized = true;
    const section = document.getElementById('jbGoogleBackup');
    const button = document.getElementById('jbGoogleBackupButton');
    if (root.JB_TV) {
      if (section) section.hidden = true;
      return;
    }
    if (!button) return;
    if (!googleBackupReady()) {
      button.disabled = true;
      button.textContent = 'Respaldo Google pausado';
      setStatus(friendlyAuthError(googleBackupPausedError()), 'warning');
      return;
    }
    button.addEventListener('click', () => void continueWithGoogle(button));
    const auth = authInstance();
    if (!auth) {
      button.disabled = true;
      setStatus('No se pudo inicializar Firebase Auth.', 'error');
      return;
    }
    configurePersistence(auth, button);
  }

  root.JBGoogleBackup = Object.freeze({
    initialize,
    showPostBookingOffer,
    syncGoogleAccount,
    syncPhoneFromChat,
    detectEmbeddedBrowser,
    friendlyAuthError
  });

  if (root.document) {
    if (root.document.readyState === 'loading') {
      root.document.addEventListener('DOMContentLoaded', initialize, { once: true });
    } else {
      initialize();
    }
  }
})(typeof globalThis === 'object' ? globalThis : this);