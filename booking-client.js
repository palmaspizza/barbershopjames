(function (root) {
  const POLICY = root.JBBookingPolicy;
  const LOCK_TTL_MS = 15 * 60 * 1000;
  const AUTH_RATE_LIMIT_COOLDOWN_MS = 10 * 60 * 1000;
  const authInitializationPromises = new WeakMap();
  const anonymousSignInPromises = new WeakMap();
  const authRateLimitCooldowns = new WeakMap();
  const SERVICES = [
    { name: 'Barba Express', price: 6000, duration: 20, group: 'barba', alberto: true },
    { name: 'Barba Premium', price: 12000, duration: 60, group: 'barba', alberto: true },
    { name: 'Corte Clásico', price: 10000, duration: 45, group: 'corte', alberto: true },
    { name: 'Corte Degradado', price: 12000, duration: 45, group: 'corte', alberto: true },
    { name: 'Corte Degradado + Lavado', price: 15000, duration: 60, group: 'corte', alberto: false },
    { name: 'Color Global', price: 70000, duration: 60, group: 'color', alberto: false },
    { name: 'Rizos/Ondulaciones', price: 50000, duration: 60, group: 'ondulaciones', alberto: false }
  ];
  const serviceMap = new Map(SERVICES.map(service => [normalizeText(service.name), service]));

  function normalizeText(value) {
    return String(value || '')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLocaleLowerCase('es-CL')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function fail(message, code) {
    const error = new Error(message);
    if (code) error.code = code;
    return error;
  }

  function authCooldownStorageKey(auth) {
    const projectId = auth.app && auth.app.options && auth.app.options.projectId;
    return `jb-anonymous-auth-cooldown:${projectId || 'default'}`;
  }

  function readAuthRateLimitCooldown(auth) {
    const memoryCooldown = authRateLimitCooldowns.get(auth) || 0;
    if (memoryCooldown > Date.now()) return memoryCooldown;
    const storage = root.localStorage;
    if (!storage) return 0;
    try {
      const storedCooldown = Number(storage.getItem(authCooldownStorageKey(auth))) || 0;
      if (storedCooldown > Date.now()) {
        authRateLimitCooldowns.set(auth, storedCooldown);
        return storedCooldown;
      }
    } catch (error) {
      console.warn('No se pudo leer el límite temporal de autenticación guardado:', error);
    }
    return 0;
  }

  function storeAuthRateLimitCooldown(auth, until) {
    authRateLimitCooldowns.set(auth, until);
    const storage = root.localStorage;
    if (!storage) return;
    try {
      storage.setItem(authCooldownStorageKey(auth), String(until));
    } catch (error) {
      console.warn('No se pudo guardar el límite temporal de autenticación:', error);
    }
  }

  function waitForInitialAuthState(auth) {
    let pending = authInitializationPromises.get(auth);
    if (pending) return pending;
    pending = new Promise((resolve, reject) => {
      let unsubscribe = () => {};
      unsubscribe = auth.onAuthStateChanged(
        user => {
          unsubscribe();
          resolve(user);
        },
        error => {
          unsubscribe();
          reject(error);
        }
      );
    });
    authInitializationPromises.set(auth, pending);
    pending.catch(() => {
      if (authInitializationPromises.get(auth) === pending) {
        authInitializationPromises.delete(auth);
      }
    });
    return pending;
  }

  function validateDate(value) {
    const date = String(value || '');
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
    if (!match) throw fail('La fecha no es válida.', 'INVALID_DATE');
    const parsed = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])));
    if (parsed.toISOString().slice(0, 10) !== date) {
      throw fail('La fecha no es válida.', 'INVALID_DATE');
    }
    if (date < chileDateTime().date) throw fail('No se pueden reservar fechas pasadas.', 'PAST_DATE');
    return date;
  }

  function validateTime(value) {
    const time = String(value || '').slice(0, 5);
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) throw fail('La hora no es válida.', 'INVALID_TIME');
    return time;
  }

  function chileDateTime() {
    const parts = new Intl.DateTimeFormat('sv-SE', {
      timeZone: 'America/Santiago',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23'
    }).formatToParts(new Date());
    const value = Object.fromEntries(parts.map(part => [part.type, part.value]));
    return { date: `${value.year}-${value.month}-${value.day}`, time: `${value.hour}:${value.minute}` };
  }

  function normalizeServices(value, barber) {
    if (!Array.isArray(value) || value.length < 1 || value.length > 4) {
      throw fail('Selecciona entre uno y cuatro servicios.', 'INVALID_SERVICES');
    }
    const selected = value.map(item => {
      const name = typeof item === 'string' ? item : item && (item.name || item.nombre || item.label);
      const service = serviceMap.get(normalizeText(name));
      if (!service) throw fail('Uno de los servicios seleccionados no está disponible.', 'INVALID_SERVICES');
      if (barber === 'Alberto' && !service.alberto) {
        throw fail('Alberto solo atiende servicios de corte y barba.', 'BARBER_SERVICE');
      }
      return service;
    });
    if (new Set(selected.map(service => service.name)).size !== selected.length) {
      throw fail('No repitas un servicio en la misma reserva.', 'INVALID_SERVICES');
    }
    return selected;
  }

  function validateNewServiceSelection(services) {
    const beardCount = services.filter(service => service.group === 'barba').length;
    if (beardCount > 1) {
      throw fail('Elige Barba Express o Barba Premium, no ambas.', 'INVALID_SERVICES');
    }
    if (!services.some(service => service.group !== 'barba')) {
      throw fail('La barba es un extra; agrega al menos un servicio principal.', 'BARBA_REQUIRES_PRIMARY_SERVICE');
    }
    return services;
  }

  function normalizePhone(value) {
    let digits = String(value || '').replace(/\D/g, '');
    if (digits.startsWith('00')) digits = digits.slice(2);
    if (/^9\d{8}$/.test(digits)) digits = `56${digits}`;
    if (!/^569\d{8}$/.test(digits)) throw fail('Ingresa un teléfono chileno válido.', 'INVALID_PHONE');
    return digits;
  }

  function cleanText(value, maxLength) {
    return String(value == null ? '' : value)
      .replace(/[\u0000-\u001f\u007f<>]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, maxLength);
  }

  function normalizedBarber(value) {
    return String(value || '').toLowerCase() === 'alberto' ? 'Alberto' : 'James';
  }

  function reservationPath(barber) {
    return barber === 'Alberto' ? 'reservasalberto' : 'reservas';
  }

  function lockPath(barber) {
    return barber === 'Alberto' ? 'bloqueosalberto' : 'bloqueos';
  }

  function activeReservation(reservation) {
    return Boolean(reservation && !reservation.archivedAt &&
      !['cancelada', 'cancelado'].includes(String(reservation.estado || '').toLowerCase()));
  }

  function readSnapshot(db, path) {
    return db.ref(path).once('value').then(snapshot => snapshot.val());
  }

  function isJamesClosed(config, closedDays, date, weekday) {
    const dateClosed = Object.entries(closedDays || {}).reduce((state, [key, value]) => {
      const matches = key === date || String(value && (value.fecha || value) || '') === date;
      if (!matches) return state;
      return value && value.abierto === true ? { ...state, opened: true } : { ...state, closed: true };
    }, { closed: false, opened: false });
    const weeklyClosed = Array.isArray(config.diasSemanaCerrados) &&
      config.diasSemanaCerrados.some(day => Number(day) === weekday);
    return dateClosed.closed || (weeklyClosed && !dateClosed.opened);
  }

  function hoursForJames(config, date, weekday) {
    const special = config.horariosEspecificos && config.horariosEspecificos[date];
    if (special === false) return [];
    const hours = Array.isArray(special)
      ? special
      : weekday === 0
        ? config.horarioDomingo
        : config.horarioSemana;
    return normalizeHours(hours);
  }

  function hoursForAlberto(week, sunday, specific, date, weekday) {
    const special = specific && specific[date];
    if (special === false) return [];
    if (Array.isArray(special)) return normalizeHours(special);
    if (weekday === 0) return sunday === false ? [] : normalizeHours(sunday);
    if (week === false) return [];
    return normalizeHours(week);
  }

  function normalizeHours(value) {
    if (!Array.isArray(value)) return [];
    return [...new Set(value.map(hour => String(hour || '').slice(0, 5))
      .filter(hour => /^([01]\d|2[0-3]):[0-5]\d$/.test(hour)))]
      .sort((left, right) => left.localeCompare(right));
  }

  function lockTime(key, barber) {
    const parsed = POLICY.parseSlotLockKey(key);
    if (parsed) return parsed.barber === barber.toLowerCase()
      ? { time: parsed.time, duration: POLICY.SLOT_MINUTES }
      : null;
    const legacy = /^([01]\d|2[0-3])[_-]([0-5]\d)$/.exec(String(key || ''));
    return legacy
      ? { time: `${legacy[1]}:${legacy[2]}`, duration: 60 }
      : null;
  }

  function lockIsActive(lock, ignoreRequestId, now) {
    if (!lock) return false;
    if (lock.requestId && lock.requestId === ignoreRequestId) return false;
    if (lock.reservationId || lock.reservaId) return true;
    const expiresAt = Number(lock.expiresAt);
    if (Number.isFinite(expiresAt) && expiresAt > 0) return expiresAt > now;
    const timestamp = Number(lock.timestamp);
    return Number.isFinite(timestamp) && now - timestamp >= -300000 && now - timestamp <= LOCK_TTL_MS;
  }

  function intervalsOverlap(date, timeA, durationA, timeB, durationB) {
    const left = POLICY.interval(date, timeA, durationA);
    const right = POLICY.interval(date, timeB, durationB);
    return POLICY.overlaps(left, right);
  }

  async function loadDayData(db, date) {
    const [horarioSemana, horarioDomingo, diasSemanaCerrados, jamesSpecific,
      closedDays, albertoWeek, albertoSunday, albertoSpecific,
      albertoClose, jamesLocks, albertoLocks, publicReservations] = await Promise.all([
      readSnapshot(db, 'config/horarioSemana'),
      readSnapshot(db, 'config/horarioDomingo'),
      readSnapshot(db, 'config/diasSemanaCerrados'),
      readSnapshot(db, 'config/horariosEspecificos'),
      readSnapshot(db, 'diasCerrados'),
      readSnapshot(db, 'agenda/Alberto/horarioSemana'),
      readSnapshot(db, 'agenda/Alberto/horarioDomingo'),
      readSnapshot(db, 'agenda/Alberto/horariosEspecificos'),
      readSnapshot(db, `agenda/Alberto/cierres/${date}`),
      readSnapshot(db, `bloqueos/${date}`),
      readSnapshot(db, `bloqueosalberto/${date}`),
      readSnapshot(db, `reservas_publicas/${date}`)
    ]);
    const parts = date.split('-').map(Number);
    const weekday = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2])).getUTCDay();
    const config = {
      horarioSemana,
      horarioDomingo,
      diasSemanaCerrados,
      horariosEspecificos: jamesSpecific
    };
    const jamesSpecial = jamesSpecific && jamesSpecific[date];
    const albertoSpecial = albertoSpecific && albertoSpecific[date];
    return {
      date,
      config,
      closedDays: closedDays || {},
      jamesClosed: isJamesClosed(config, closedDays || {}, date, weekday),
      jamesHours: hoursForJames(config, date, weekday),
      jamesScheduleConfigured: jamesSpecial === false || Array.isArray(jamesSpecial) ||
        (weekday === 0 ? Array.isArray(horarioDomingo) : Array.isArray(horarioSemana)),
      albertoClosed: albertoClose === true,
      albertoHours: hoursForAlberto(albertoWeek, albertoSunday, albertoSpecific, date, weekday),
      albertoScheduleConfigured: albertoSpecial === false || Array.isArray(albertoSpecial) ||
        (weekday === 0
          ? albertoSunday === false || Array.isArray(albertoSunday)
          : albertoWeek === false || Array.isArray(albertoWeek)),
      locks: { James: jamesLocks || {}, Alberto: albertoLocks || {} },
      publicReservations: publicReservations || {}
    };
  }

  function barberHasConflict(data, barber, date, time, duration, exceptId, ignoreRequestId) {
    const candidateInterval = POLICY.interval(date, time, duration);
    const now = Date.now();
    for (const [key, lock] of Object.entries(data.locks[barber] || {})) {
      const parsed = lockTime(key, barber);
      if (!parsed || (lock.reservationId || lock.reservaId) === exceptId ||
          !lockIsActive(lock, ignoreRequestId, now)) continue;
      if (POLICY.overlaps(
        candidateInterval,
        POLICY.interval(date, parsed.time, parsed.duration)
      )) return true;
    }
    for (const [id, reservation] of Object.entries(data.publicReservations || {})) {
      if (!reservation || id === exceptId ||
          normalizedBarber(reservation.barbero) !== barber ||
          reservation.archivedAt ||
          ['cancelada', 'cancelado', 'cancelada_por_cliente'].includes(
            String(reservation.estado || '').toLowerCase()
          )) continue;
      const reservationTime = String(reservation.hora || '').slice(0, 5);
      if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(reservationTime)) continue;
      const reservationDuration = Number(reservation.duracionMinutos) ||
        publicReservationDuration(reservation);
      if (POLICY.overlaps(
        candidateInterval,
        POLICY.interval(date, reservationTime, reservationDuration)
      )) return true;
    }
    return false;
  }

  function serviceDuration(services, product) {
    return services.reduce((sum, service) => sum + service.duration, 0) +
      (product ? Number(product.durationMinutos) || 0 : 0);
  }

  function publicReservationDuration(reservation) {
    const names = String(reservation.servicios || '').split(' + ').filter(Boolean);
    const knownServices = names.map(name => serviceMap.get(normalizeText(name)));
    if (knownServices.length && knownServices.every(Boolean)) {
      return serviceDuration(knownServices, null);
    }
    return 60;
  }

  function getAvailableHours(data, barber, services, product, options) {
    if (barber === 'James' ? data.jamesClosed : data.albertoClosed) return [];
    if (barber === 'Alberto' &&
        (product || !services.every(service => service.alberto))) return [];
    const scheduled = barber === 'James' ? data.jamesHours : data.albertoHours;
    const duration = serviceDuration(services, product);
    const now = chileDateTime();
    return scheduled.filter(time => {
      if (data.date === now.date && time <= now.time) return false;
      return !barberHasConflict(
        data,
        barber,
        data.date,
        time,
        duration,
        options.exceptId || '',
        options.ignoreRequestId || ''
      );
    });
  }

  async function getAvailability(db, dateValue, serviceNames, options = {}) {
    const date = validateDate(dateValue);
    const services = normalizeServices(serviceNames, 'James');
    if (!options.allowExistingServiceCombo) validateNewServiceSelection(services);
    const product = options.product || null;
    if (product && options.barber === 'Alberto') {
      throw fail('Los productos solo se pueden agregar a una reserva con James.', 'BARBER_PRODUCT');
    }
    const data = await loadDayData(db, date);
    const barbers = options.barber && options.barber !== 'auto'
      ? [normalizedBarber(options.barber)]
      : ['James', 'Alberto'];
    const availableByBarber = {};
    for (const barber of barbers) {
      const barberServices = normalizeServices(serviceNames, barber);
      availableByBarber[barber] = getAvailableHours(data, barber, barberServices, product, options);
    }
    const byHour = {};
    for (const [barber, hours] of Object.entries(availableByBarber)) {
      for (const hour of hours) (byHour[hour] || (byHour[hour] = [])).push(barber);
    }
    for (const hour of Object.keys(byHour)) byHour[hour].sort();
    const availableHours = Object.keys(byHour).sort((left, right) => left.localeCompare(right));
    return {
      date,
      availableHours,
      availableBarbersByHour: byHour,
      availableHoursByBarber: availableByBarber,
      scheduleConfiguredByBarber: Object.fromEntries(barbers.map(barber => [
        barber,
        barber === 'Alberto' ? data.albertoScheduleConfigured : data.jamesScheduleConfigured
      ]))
    };
  }

  async function ensureAuthenticated(auth) {
    if (!auth) throw fail('No se inicializó Firebase Authentication.', 'AUTH_MISSING');
    if (auth.currentUser) return auth.currentUser;
    const initialUser = await waitForInitialAuthState(auth);
    if (auth.currentUser || initialUser) return auth.currentUser || initialUser;

    const cooldownUntil = readAuthRateLimitCooldown(auth);
    if (cooldownUntil > Date.now()) {
      throw fail('Firebase bloqueó temporalmente las sesiones anónimas por demasiados intentos. Espera unos minutos antes de volver a intentar.', 'AUTH_RATE_LIMITED');
    }

    let pending = anonymousSignInPromises.get(auth);
    if (!pending) {
      pending = auth.signInAnonymously()
        .then(result => {
          if (!result || !result.user) throw fail('Firebase no entregó una sesión de reserva.', 'AUTH_FAILED');
          return result.user;
        })
        .catch(error => {
          if (error && error.code === 'auth/operation-not-allowed') {
            throw fail('Activa el inicio de sesión anónimo en Firebase Authentication para permitir reservas.', error.code);
          }
          if (error && error.code === 'auth/too-many-requests') {
            storeAuthRateLimitCooldown(auth, Date.now() + AUTH_RATE_LIMIT_COOLDOWN_MS);
            throw fail('Firebase bloqueó temporalmente las sesiones anónimas por demasiados intentos. Espera unos minutos antes de volver a intentar.', 'AUTH_RATE_LIMITED');
          }
          throw error;
        })
        .finally(() => {
          if (anonymousSignInPromises.get(auth) === pending) {
            anonymousSignInPromises.delete(auth);
          }
        });
      anonymousSignInPromises.set(auth, pending);
    }
    return pending;
  }

  function createReservationId(db, barber = 'James') {
    const id = db.ref(reservationPath(normalizedBarber(barber))).push().key;
    if (!id) throw fail('No se pudo preparar un identificador seguro para la reserva.', 'ID_GENERATION');
    return id;
  }

  async function readSingleReservation(db, barber, id) {
    const snapshot = await db.ref(`${reservationPath(barber)}/${id}`).once('value');
    return snapshot.val();
  }

  function reservationMatchesRequest(reservation, uid, requestId) {
    return Boolean(reservation && reservation.ownerUid === uid && reservation.requestId === requestId);
  }

  function reservationMatchesPayload(reservation, payload, barber, date, time, name, phone, services) {
    return reservation.fecha === date &&
      String(reservation.hora || '').slice(0, 5) === time &&
      cleanText(reservation.nombre, 120) === name &&
      String(reservation.telefono || '') === phone &&
      String(reservation.servicios || '') === services.map(service => service.name).join(' + ') &&
      (!payload.barber || String(payload.barber).toLowerCase() === 'auto' ||
        reservation.barbero === barber);
  }

  function isExpiredTemporaryLock(lock, now) {
    if (!lock || lock.reservationId || lock.reservaId) return false;
    const expiry = Number(lock.expiresAt);
    if (Number.isFinite(expiry) && expiry > 0) return expiry <= now;
    const timestamp = Number(lock.timestamp);
    return !Number.isFinite(timestamp) || now - timestamp > LOCK_TTL_MS || now - timestamp < -300000;
  }

  async function acquireLocks(db, barber, date, keys, requestId, uid) {
    const acquired = [];
    try {
      for (const key of keys) {
        const ref = db.ref(`${lockPath(barber)}/${date}/${key}`);
        const now = Date.now();
        const result = await ref.transaction(current => {
          if (current && !isExpiredTemporaryLock(current, now) &&
              !(current.ownerUid === uid && current.requestId === requestId && !current.reservationId)) {
            return;
          }
          return {
            ownerUid: uid,
            requestId,
            timestamp: now,
            expiresAt: now + LOCK_TTL_MS
          };
        });
        if (!result.committed) throw fail('Ese horario acaba de ocuparse. Elige otra hora.', 'SLOT_LOCKED');
        acquired.push(key);
      }
      return acquired;
    } catch (error) {
      await releaseTemporaryLocks(db, barber, date, acquired, requestId, uid);
      throw error;
    }
  }

  async function releaseTemporaryLocks(db, barber, date, keys, requestId, uid) {
    await Promise.all((keys || []).map(key =>
      db.ref(`${lockPath(barber)}/${date}/${key}`).transaction(current =>
        current && current.ownerUid === uid && current.requestId === requestId &&
          !current.reservationId && !current.reservaId
          ? null
          : undefined
      )
    ));
  }

  async function finalizeLocks(db, barber, date, keys, requestId, reservationId, uid) {
    for (const key of keys) {
      const ref = db.ref(`${lockPath(barber)}/${date}/${key}`);
      const cachedLock = (await ref.once('value')).val();
      const result = await ref.transaction(current => {
        const lock = current || cachedLock;
        if (!lock) return;
        if ((lock.reservationId || lock.reservaId) === reservationId) return lock;
        if (lock.ownerUid !== uid || lock.requestId !== requestId) return;
        if (lock.reservationId || lock.reservaId) return;
        return {
          ...lock,
          reservationId,
          expiresAt: 0,
          timestamp: Date.now()
        };
      });
      if (!result.committed) throw fail('La reserva se guardó, pero el bloqueo necesita revisión.', 'LOCK_FINALIZE');
    }
  }

  function reservationPayload(barber, date, time, name, phone, services, duration, keys, uid, requestId, payload) {
    const now = Date.now();
    const total = services.reduce((sum, service) => sum + service.price, 0);
    const reservation = {
      nombre: name,
      barbero: barber,
      fecha: date,
      hora: time,
      servicios: services.map(service => service.name).join(' + '),
      duracionMinutos: duration,
      slotLockKeys: keys,
      ownerUid: uid,
      requestId,
      telefono: phone,
      acepta_contacto_whatsapp: payload.acceptsWhatsapp === true,
      origen: payload.source === 'meson' ? 'meson' : 'chat',
      estado: 'confirmada',
      createdAt: now,
      timestamp: now
    };
    if (barber === 'James') reservation.total = `$${total.toLocaleString('es-CL')}`;
    return { reservation, total };
  }

  function publicReservationPayload(reservation) {
    const nombrePila = cleanText(reservation.nombre, 120).split(/\s+/)[0].slice(0, 40);
    return {
      barbero: reservation.barbero,
      fecha: reservation.fecha,
      hora: reservation.hora,
      servicios: reservation.servicios,
      duracionMinutos: reservation.duracionMinutos,
      estado: reservation.estado,
      nombrePila: nombrePila || 'Reserva'
    };
  }

  function publicReservationPath(date, id) {
    return `reservas_publicas/${date}/${id}`;
  }

  async function completeSavedReservation(db, reservation, barber, id, uid) {
    const date = reservation.fecha;
    const keys = Array.isArray(reservation.slotLockKeys) ? reservation.slotLockKeys : [];
    if (!keys.length) throw fail('La reserva guardada no tiene bloqueos asociados.', 'LOCKS_MISSING');
    let locks = await Promise.all(keys.map(key =>
      db.ref(`${lockPath(barber)}/${date}/${key}`).once('value').then(snapshot => snapshot.val()).catch(() => null)
    ));
    if (locks.some(lock => !lock || (lock.ownerUid !== uid && (lock.reservationId || lock.reservaId) !== id))) {
      await acquireLocks(db, barber, date, keys, reservation.requestId || id, uid);
    }
    await finalizeLocks(db, barber, date, keys, reservation.requestId || id, id, uid);
    await db.ref(publicReservationPath(date, id)).set(publicReservationPayload(reservation));
  }

  function loadDailyLoad(data, barber) {
    return Object.values(data.locks[barber] || {})
      .filter(lock => lockIsActive(lock, '', Date.now()))
      .length * POLICY.SLOT_MINUTES;
  }

  async function createReservation(db, auth, payload) {
    const user = await ensureAuthenticated(auth);
    const requestedBarber = String(payload.barber || payload.barbero || 'auto').toLowerCase();
    if (!['auto', 'james', 'alberto'].includes(requestedBarber)) {
      throw fail('La solicitud de profesional no es válida.', 'INVALID_BARBER');
    }
    const forcedBarber = requestedBarber === 'auto' ? '' : normalizedBarber(requestedBarber);
    const date = validateDate(payload.date || payload.fecha);
    const time = validateTime(payload.time || payload.hora);
    const services = normalizeServices(payload.services || payload.servicios, forcedBarber || 'James');
    const name = cleanText(payload.name || payload.nombre, 120);
    if (name.length < 2) throw fail('Ingresa tu nombre completo.', 'INVALID_NAME');
    const phone = normalizePhone(payload.phone || payload.telefono);
    if (payload.acceptsWhatsapp !== false && payload.acepta_contacto_whatsapp !== false &&
        payload.acceptsWhatsapp !== true && payload.acepta_contacto_whatsapp !== true) {
      throw fail('Confirma si aceptas que te contactemos por WhatsApp.', 'WHATSAPP_CONSENT');
    }
    if (payload.productId) throw fail('Por ahora los productos se pagan en el local; puedes reservar igual sin agregarlos a la cita.', 'PRODUCT_LOCAL_ONLY');
    const requestId = String(payload.reservationId || payload.requestId || createReservationId(db, forcedBarber || 'James'));
    if (!/^[A-Za-z0-9_-]{8,128}$/.test(requestId)) throw fail('No se pudo validar la reserva pendiente.', 'INVALID_REQUEST_ID');
    const existingRecords = await Promise.all(['James', 'Alberto'].map(async barber => ({
    barber,
    reservation: await readSingleReservation(db, barber, requestId).catch(() => null)
    })));
    const existingRecord = existingRecords.find(item =>
    reservationMatchesRequest(item.reservation, user.uid, requestId)
    );
    if (existingRecord) {
    const existing = existingRecord.reservation;
    if (!activeReservation(existing)) {
      throw fail('Esta solicitud ya fue cancelada. Inicia una reserva nueva para elegir otro horario.', 'REQUEST_ALREADY_CANCELLED');
    }
    if (!reservationMatchesPayload(
      existing, payload, existingRecord.barber, date, time, name, phone, services
    )) {
      throw fail('Ya existe una reserva con esta solicitud, pero los datos no coinciden. Revisa “Mis reservas” antes de intentar otra vez.', 'REQUEST_ALREADY_BOOKED');
    }
    await completeSavedReservation(db, existing, existingRecord.barber, requestId, user.uid);
      return {
        reservationId: requestId,
        barber: existing.barbero,
        date: existing.fecha,
        time: existing.hora,
        name: existing.nombre,
        services: String(existing.servicios || '').split(' + '),
        total: normalizeServices(String(existing.servicios || '').split(' + '), existing.barbero)
          .reduce((sum, service) => sum + service.price, 0),
        recovered: true
      };
    }

    validateNewServiceSelection(services);
    const data = await loadDayData(db, date);
    let candidates;
    if (forcedBarber) {
      candidates = [forcedBarber];
    } else {
      candidates = ['James', 'Alberto']
        .filter(barber => (barber === 'James' ? data.jamesHours : data.albertoHours).includes(time))
        .filter(barber => barber === 'James' || services.every(service => service.alberto));
      const loads = {};
      candidates.forEach(barber => { loads[barber] = loadDailyLoad(data, barber); });
      const rotation = [...date, ...time].reduce((sum, char) => sum + char.charCodeAt(0), 0) % 2;
      candidates.sort((left, right) =>
        loads[left] - loads[right] ||
        (left === (rotation === 0 ? 'James' : 'Alberto') ? -1 : 1)
      );
    }
    if (!candidates.length) throw fail('Ningún profesional tiene disponible ese horario.', 'SLOT_UNAVAILABLE');
    const duration = serviceDuration(services, null);
    const failures = [];
    for (const barber of candidates) {
      let acquired = [];
      let saved = false;
      let keepLocks = false;
      const path = `${reservationPath(barber)}/${requestId}`;
      const ref = db.ref(path);
      try {
        const available = getAvailableHours(data, barber, services, null, {});
        if (!available.includes(time)) {
          failures.push(fail('Ese horario ya no está disponible para ese profesional.', 'SLOT_LOCKED'));
          continue;
        }
        const keys = POLICY.slotLockKeys(date, barber, time, duration);
        acquired = await acquireLocks(db, barber, date, keys, requestId, user.uid);
        const checked = await getAvailability(db, date, services.map(service => service.name), {
          barber,
          ignoreRequestId: requestId
        });
        if (!checked.availableHours.includes(time)) {
          throw fail('Ese horario acaba de ocuparse. Elige otra hora.', 'SLOT_LOCKED');
        }
        let { reservation, total } = reservationPayload(
          barber, date, time, name, phone, services, duration, keys, user.uid, requestId, payload
        );
        try {
          await ref.set(reservation);
          saved = true;
        } catch (writeError) {
          const verification = await ref.once('value').catch(() => null);
          const stored = verification && verification.val();
          if (reservationMatchesRequest(stored, user.uid, requestId) &&
              reservationMatchesPayload(stored, payload, barber, date, time, name, phone, services)) {
            reservation = stored;
            saved = true;
          } else {
            if (writeError && String(writeError.code || '').includes('PERMISSION_DENIED')) {
              await releaseTemporaryLocks(db, barber, date, acquired, requestId, user.uid);
              acquired = [];
              throw writeError;
            } else {
              keepLocks = true;
              try {
                await finalizeLocks(db, barber, date, acquired, requestId, requestId, user.uid);
                saved = true;
              } catch (finalizeError) {
                console.error('No se pudo confirmar el resultado incierto de la escritura:', finalizeError);
              }
            }
            if (!saved) throw fail('Firebase no confirmó si guardó la reserva. No vuelvas a reservar; espera un momento y vuelve a intentar con esta misma sesión.', 'RESERVATION_UNCERTAIN');
          }
        }
        try {
          await completeSavedReservation(db, reservation, barber, requestId, user.uid);
        } catch (lockError) {
          console.error('La reserva quedó guardada, pero un bloqueo necesita revisión:', lockError);
          throw fail('La reserva se guardó, pero no se pudo confirmar su bloqueo. No vuelvas a reservar; espera un momento y vuelve a intentar o contacta al local.', 'LOCK_FINALIZE');
        }
        return {
          reservationId: requestId,
          barber,
          date,
          time,
          name,
          services: services.map(service => service.name),
          total
        };
      } catch (error) {
        if (!saved && !keepLocks) await releaseTemporaryLocks(db, barber, date, acquired, requestId, user.uid);
        if (error && error.code === 'SLOT_LOCKED') {
          failures.push(error);
          continue;
        }
        throw error;
      }
    }
    throw failures[failures.length - 1] || fail('Ese horario acaba de ocuparse. Elige otra hora.', 'SLOT_LOCKED');
  }

  async function listMine(db, auth, localEntries) {
    const user = await ensureAuthenticated(auth);
    const unique = new Map();
    (localEntries || []).forEach(entry => {
      const id = String(entry && (entry.reservationId || entry.reservaId) || '');
      const barber = normalizedBarber(entry && (entry.barber || entry.barbero));
      if (/^[A-Za-z0-9_-]{8,128}$/.test(id)) unique.set(`${barber}:${id}`, { id, barber });
    });
    const results = await Promise.all([...unique.values()].map(async ({ id, barber }) => {
      try {
        const reservation = await readSingleReservation(db, barber, id);
        if (!reservation || !activeReservation(reservation)) {
          return { status: 'stale', id, barber };
        }
        if (reservation.ownerUid !== user.uid) return { status: 'inaccessible', id, barber };
        return {
          status: 'active',
          reservation: { ...reservation, id, reservationId: id, barber }
        };
      } catch (error) {
        const code = String(error && error.code || '').toLowerCase();
        const message = String(error && error.message || '');
        if (code === 'permission_denied' || /permission_denied/i.test(message)) {
          return { status: 'inaccessible', id, barber };
        }
        throw error;
      }
    }));
    const reservations = results
      .filter(result => result.status === 'active')
      .map(result => result.reservation)
      .sort((left, right) =>
      `${left.date || left.fecha} ${left.time || left.hora}`.localeCompare(
        `${right.date || right.fecha} ${right.time || right.hora}`
      )
    );
    return {
      reservations,
      inaccessibleEntries: results
        .filter(result => result.status === 'inaccessible')
        .map(({ id, barber }) => ({ id, barber })),
      staleEntries: results
        .filter(result => result.status === 'stale')
        .map(({ id, barber }) => ({ id, barber }))
    };
  }

  async function cancelReservation(db, auth, barberValue, reservationId, staff = false) {
    const user = await ensureAuthenticated(auth);
    const barber = normalizedBarber(barberValue);
    const email = String(user.email || '').toLowerCase();
    const isOwner = ['james@palmacodes.cl', 'palmacodes@palmacodes.cl'].includes(email);
    const isAlberto = user.uid === 'F73qJEUW4iOdpld7FsG1tfYYO4i1' &&
      email === 'alberto@barberiajames.cl';
    if (staff && !(isOwner || (isAlberto && barber === 'Alberto'))) {
      throw fail('Esta cuenta no puede cancelar reservas desde el panel.', 'PERMISSION_DENIED');
    }
    const id = String(reservationId || '');
    if (!/^[A-Za-z0-9_-]{8,128}$/.test(id)) throw fail('El identificador de reserva no es válido.', 'INVALID_RESERVATION_ID');
    const ref = db.ref(`${reservationPath(barber)}/${id}`);
    const reservation = await readSingleReservation(db, barber, id);
    if (!reservation || !activeReservation(reservation)) throw fail('La reserva ya no está activa.', 'RESERVATION_MISSING');
    if (reservation.barbero && normalizedBarber(reservation.barbero) !== barber) {
      throw fail('La reserva no pertenece a la agenda seleccionada.', 'BARBER_MISMATCH');
    }
    if (barber === 'Alberto' && reservation.barbero !== 'Alberto') {
      throw fail('La reserva no pertenece a la agenda de Alberto.', 'BARBER_MISMATCH');
    }
    if (!staff && reservation.ownerUid !== user.uid) throw fail('No puedes cancelar esta reserva desde esta cuenta.', 'NOT_OWNER');
    const cancelledAt = Date.now();
    const updates = {
      estado: 'cancelada',
      archivedAt: cancelledAt,
      archiveReason: staff
        ? isAlberto ? 'cancelada_por_alberto' : 'cancelada_por_james'
        : 'cancelada_por_cliente',
      cancelledAt
    };
    await ref.update(updates);
    try {
      await db.ref(publicReservationPath(reservation.fecha, id)).remove();
    } catch (error) {
      console.error('No se pudo retirar la reserva cancelada del calendario público:', error);
      throw fail(
        'La reserva quedó marcada como cancelada, pero no se pudo retirar del calendario público. Avísale al administrador para actualizar la agenda.',
        'CANCEL_PUBLIC_CLEANUP'
      );
    }
    const keys = Array.isArray(reservation.slotLockKeys) && reservation.slotLockKeys.length
      ? reservation.slotLockKeys
      : POLICY.slotLockKeys(
          reservation.fecha,
          barber,
          reservation.hora,
          Number(reservation.duracionMinutos || reservation.duracion) || 30
        );
    const cleanup = await Promise.all(keys.map(key =>
      db.ref(`${lockPath(barber)}/${reservation.fecha}/${key}`).transaction(current =>
        current && ((current.reservationId || current.reservaId) === id ||
          (current.ownerUid === user.uid && current.requestId === id))
          ? null
          : current || null
      )
    ));
    if (cleanup.some(result => !result.committed)) {
      throw fail('La reserva quedó cancelada, pero parte de su horario sigue bloqueado. Avísale al administrador para liberarlo.', 'CANCEL_LOCK_CLEANUP');
    }
    return { ok: true, reservationId: id, barber };
  }

  async function rescheduleReservation(db, auth, barberValue, reservationId, dateValue, timeValue) {
    const user = await ensureAuthenticated(auth);
    const email = String(user.email || '').toLowerCase();
    const barber = normalizedBarber(barberValue);
    const isOwner = ['james@palmacodes.cl', 'palmacodes@palmacodes.cl'].includes(email);
    const isAlberto = user.uid === 'F73qJEUW4iOdpld7FsG1tfYYO4i1' &&
      email === 'alberto@barberiajames.cl';
    if (!isOwner && !(isAlberto && barber === 'Alberto')) {
      throw fail('Esta cuenta no puede reprogramar esta reserva.', 'PERMISSION_DENIED');
    }
    const id = String(reservationId || '');
    if (!/^[A-Za-z0-9_-]{8,128}$/.test(id)) {
      throw fail('El identificador de reserva no es válido.', 'INVALID_RESERVATION_ID');
    }
    const date = validateDate(dateValue);
    const time = validateTime(timeValue);
    const path = `${reservationPath(barber)}/${id}`;
    const ref = db.ref(path);
    const reservation = await ref.once('value').then(snapshot => snapshot.val());
    if (!reservation || !activeReservation(reservation)) throw fail('La reserva ya no está activa.', 'RESERVATION_MISSING');
    if (reservation.barbero !== barber) {
      throw fail('La reserva no pertenece a la agenda seleccionada.', 'RESERVATION_BARBER_MISMATCH');
    }
    if (reservation.estadoServicio === 'realizado') {
      throw fail('No se puede reprogramar un servicio ya realizado.', 'RESERVATION_COMPLETED');
    }
    const services = normalizeServices(String(reservation.servicios || '').split(' + '), barber);
    const duration = Number(reservation.duracionMinutos || reservation.duracion) || serviceDuration(services);
    const check = await getAvailability(db, date, services.map(service => service.name), {
      barber,
      exceptId: id,
      product: reservation.producto || null,
      allowExistingServiceCombo: true
    });
    if (!check.availableHours.includes(time)) throw fail('El nuevo horario no está disponible.', 'SLOT_UNAVAILABLE');
    const newKeys = POLICY.slotLockKeys(date, barber, time, duration);
    const oldKeys = Array.isArray(reservation.slotLockKeys)
      ? reservation.slotLockKeys
      : POLICY.slotLockKeys(reservation.fecha, barber, reservation.hora, duration);
    const requestId = reservation.fecha === date &&
      String(reservation.hora || '').slice(0, 5) === time &&
      String(reservation.requestId || '').startsWith(`${id}_move_`)
      ? reservation.requestId
      : `${id}_move_${Date.now()}`;
    const lockSnapshots = await Promise.all(newKeys.map(key =>
      db.ref(`${lockPath(barber)}/${date}/${key}`).once('value')
        .then(snapshot => ({ key, lock: snapshot.val() }))
    ));
    const keysToAcquire = lockSnapshots
      .filter(({ key, lock }) => {
        if ((lock && (lock.reservationId || lock.reservaId)) === id) return false;
        if (lock && lock.ownerUid === user.uid && lock.requestId === requestId &&
            !lock.reservationId && !lock.reservaId) return false;
        return true;
      })
      .map(({ key }) => key);
    const acquired = await acquireLocks(db, barber, date, keysToAcquire, requestId, user.uid);
    let reservationUpdated = false;
    try {
      const latest = await getAvailability(db, date, services.map(service => service.name), {
        barber,
        exceptId: id,
        ignoreRequestId: requestId,
        product: reservation.producto || null
      });
      if (!latest.availableHours.includes(time)) throw fail('El horario se ocupó mientras reprogramabas.', 'SLOT_LOCKED');
      try {
        await ref.update({ fecha: date, hora: time, slotLockKeys: newKeys, requestId });
        reservationUpdated = true;
      } catch (writeError) {
        const verification = await ref.once('value').catch(() => null);
        const updated = verification && verification.val();
        if (!updated || updated.fecha !== date || String(updated.hora || '').slice(0, 5) !== time ||
            updated.requestId !== requestId) throw writeError;
        reservationUpdated = true;
      }
      await finalizeLocks(db, barber, date, newKeys, requestId, id, user.uid);
      await db.ref(publicReservationPath(date, id)).set(publicReservationPayload({
        ...reservation,
        fecha: date,
        hora: time,
        slotLockKeys: newKeys
      }));
      if (date !== reservation.fecha) {
        await db.ref(publicReservationPath(reservation.fecha, id)).remove();
      }
      if (date !== reservation.fecha || oldKeys.some(key => !newKeys.includes(key))) {
        await Promise.all(oldKeys.filter(key => date !== reservation.fecha || !newKeys.includes(key)).map(key =>
          db.ref(`${lockPath(barber)}/${reservation.fecha}/${key}`).transaction(current =>
            current && ((current.reservationId || current.reservaId) === id ||
              (current.ownerUid === user.uid && current.requestId === id))
              ? null
              : undefined
          )
        ));
      }
      return { ok: true, reservationId: id, barber, date, time };
    } catch (error) {
      if (!reservationUpdated) {
        await releaseTemporaryLocks(db, barber, date, acquired, requestId, user.uid);
      }
      throw error;
    }
  }

  async function loadPublicProducts(db) {
    const value = await readSnapshot(db, 'productos_publicos');
    return Object.entries(value || {})
      .filter(([, product]) => product && product.visible === true && product.ofrecerEnChat === true)
      .map(([id, product]) => ({
        id,
        nombre: cleanText(product.nombre, 120),
        descripcion: cleanText(product.descripcion, 300),
        precio: Number(product.precio),
        precioOferta: Number(product.precioOferta) > 0 && Number(product.precioOferta) < Number(product.precio)
          ? Number(product.precioOferta)
          : 0,
        imagen: cleanText(product.imagen, 1000),
        disponible: Number(product.stock) > 0,
        masVendidoManual: product.masVendidoManual === true
      }))
      .filter(product => product.nombre && Number.isFinite(product.precio) && product.precio > 0);
  }

  async function getScheduleForDate(db, dateValue) {
    const date = validateDate(dateValue);
    const data = await loadDayData(db, date);
    const publicReservations = await readSnapshot(db, `reservas_publicas/${date}`);
    return {
      date,
      reservations: Object.entries(publicReservations || {})
        .map(([id, item]) => ({
          id,
          fecha: date,
          hora: String(item.hora || '').slice(0, 5),
          barbero: normalizedBarber(item.barbero),
          servicios: cleanText(item.servicios, 240),
          duracionMinutos: Number(item.duracionMinutos) || 30,
          estado: item.estado || 'confirmada'
        }))
        .filter(reservation => reservation.hora)
        .sort((left, right) => left.hora.localeCompare(right.hora))
    };
  }

  root.JBBookingClient = Object.freeze({
    SERVICES,
    acquireLocks,
    cancelReservation,
    createReservation,
    createReservationId,
    ensureAuthenticated,
    getAvailability,
    getScheduleForDate,
    loadPublicProducts,
    listMine,
    normalizeServices,
    rescheduleReservation,
    validateDate
  });
})(typeof globalThis === 'object' ? globalThis : this);
