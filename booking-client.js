(function (root) {
  const POLICY = root.JBBookingPolicy;
  const LOCK_TTL_MS = 15 * 60 * 1000;
  const PENDING_RESERVATION_INTENT_PREFIX = 'jb-booking-pending-v1:';
  const AVAILABILITY_CACHE_TTL_MS = 15 * 1000;
  const SCHEDULE_CACHE_TTL_MS = 60 * 1000;
  const SCHEDULE_SESSION_CACHE_PREFIX = 'jb-booking-schedule-v1';
  const authInitializationPromises = new WeakMap();
  const pendingReservationIntents = new Map();
  const availabilityCaches = new WeakMap();
  let availabilityCacheGeneration = 0;
  const BASE_SERVICES = [
    { name: 'Barba Express', price: 6000, duration: 20, group: 'barba', alberto: true },
    { name: 'Barba Premium', price: 12000, duration: 60, group: 'barba', alberto: true },
    { name: 'Corte Clásico', price: 10000, duration: 45, group: 'corte', alberto: true },
    { name: 'Corte Degradado', price: 12000, duration: 45, group: 'corte', alberto: true },
    { name: 'Corte Degradado + Lavado', price: 15000, duration: 60, group: 'corte', alberto: false },
    { name: 'Color Global', price: 70000, duration: 60, group: 'color', alberto: false },
    { name: 'Visos', price: 50000, duration: 60, group: 'color', alberto: false },
    { name: 'Rizos/Ondulaciones', price: 50000, duration: 60, group: 'ondulaciones', alberto: false }
  ];
  let SERVICES = BASE_SERVICES.map(service => ({ ...service }));
  let serviceMap = new Map(SERVICES.map(service => [normalizeText(service.name), service]));
  let configuredServicesLoadedForDatabase = null;
  let configuredServicesLoadedAt = 0;
  const STAFF_SOURCE = 'admin_james';
  const STAFF_OWNER_EMAILS = ['james@palmacodes.cl', 'palmacodes@palmacodes.cl'];
  const ALBERTO_UID = 'F73qJEUW4iOdpld7FsG1tfYYO4i1';
  const ALBERTO_EMAIL = 'alberto@barberiajames.cl';
  const PROMOTION = {
    code: 'flyer25_diciembre_2026',
    startsAt: Date.parse('2026-12-11T00:00:00-03:00'),
    endsAt: Date.parse('2026-12-26T00:00:00-03:00'),
    extraDuration: 20,
    extras: ['Barba Express', 'Perfilado de cejas', 'Lavado + masaje capilar']
  };
  const reservationServiceNames = [...new Set([
    ...SERVICES.map(service => service.name),
    ...PROMOTION.extras
  ])].sort((left, right) => right.length - left.length);

  function normalizeText(value) {
    return String(value || '')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLocaleLowerCase('es-CL')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function configuredServiceNameKey(value) {
    return normalizeText(String(value || '').replace(/[^a-zA-Z0-9]+/g, '-'))
      .replace(/\s+/g, '-');
  }

  function mergeConfiguredServices(raw) {
    const overrides = [];
    if (Array.isArray(raw)) {
      raw.forEach(value => {
        if (value && typeof value === 'object') overrides.push(value);
      });
    } else if (raw && typeof raw === 'object') {
      Object.entries(raw).forEach(([key, value]) => {
        if (value && typeof value === 'object') {
          overrides.push({ ...value, _key: key });
        }
      });
    }

    const merged = BASE_SERVICES.map(base => {
      const override = overrides.find(item => {
        const name = String(item.name || item.nombre || item.label || item._key || '');
        return normalizeText(name) === normalizeText(base.name) ||
          configuredServiceNameKey(name) === configuredServiceNameKey(base.name);
      });
      if (!override) return { ...base };
      const price = Number(override.price ?? override.precio);
      const duration = Number(override.duration ?? override.duracion ?? override.tiempo);
      return {
        ...base,
        price: Number.isFinite(price) && price >= 0 ? Math.round(price) : base.price,
        duration: Number.isFinite(duration) && duration >= 5 && duration <= 600
          ? Math.round(duration)
          : base.duration
      };
    });
    SERVICES.splice(0, SERVICES.length, ...merged);
    serviceMap = new Map(SERVICES.map(service => [normalizeText(service.name), service]));
    if (typeof root.dispatchEvent === 'function' &&
        typeof root.CustomEvent === 'function') {
      root.dispatchEvent(new root.CustomEvent('jb-service-catalog-updated', {
        detail: { services: getServiceCatalog() }
      }));
    }
  }

  const watchedCatalogs = new WeakSet();
  function watchServiceCatalog(db) {
    if (watchedCatalogs.has(db)) return;
    const ref = db.ref('config/servicios');
    if (!ref || typeof ref.on !== 'function') return;
    watchedCatalogs.add(db);
    ref.on('value', snapshot => {
      mergeConfiguredServices(snapshot.val());
      configuredServicesLoadedForDatabase = db;
      configuredServicesLoadedAt = Date.now();
    }, error => {
      watchedCatalogs.delete(db);
      console.warn('Se perdió la sincronización de servicios:', error);
    });
  }

  // Duración de una reserva: primero la guardada; si no existe, el catálogo vigente.
  function reservationDuration(reservation, fallback = 30) {
    const saved = Number(reservation && (reservation.duracionMinutos || reservation.duracion));
    if (Number.isFinite(saved) && saved > 0) return saved;
    return POLICY.serviceDuration(
      reservation && (reservation.servicios || reservation.servicio),
      SERVICES.map(service => ({ nombre: service.name, tiempo: service.duration })),
      fallback
    );
  }

  async function refreshServiceCatalog(db, forceRefresh = false) {
    if (!db || typeof db.ref !== 'function') return SERVICES;
    watchServiceCatalog(db);
    const now = Date.now();
    if (!forceRefresh && configuredServicesLoadedForDatabase === db &&
        now - configuredServicesLoadedAt < SCHEDULE_CACHE_TTL_MS) {
      return SERVICES;
    }
    try {
      const snapshot = await db.ref('config/servicios').once('value');
      mergeConfiguredServices(snapshot.val());
    } catch (error) {
      if (!/permission_denied/i.test(String(error && error.message || ''))) {
        console.warn('No se pudo cargar la personalización de servicios:', error);
      }
    }
    configuredServicesLoadedForDatabase = db;
    configuredServicesLoadedAt = now;
    return SERVICES;
  }

  function getServiceCatalog() {
    return SERVICES.map(service => ({ ...service }));
  }

  function canonicalServiceName(value) {
    if (typeof value === 'string') return value.trim();
    return cleanText(
      value && (value.name || value.nombre || value.canonicalName || value.label),
      120
    );
  }

  function parseReservationServices(value) {
    if (Array.isArray(value)) {
      return value.map(canonicalServiceName).filter(Boolean);
    }
    const text = String(value || '').replace(/🎁/g, '').replace(/\s+GRATIS\b/gi, '').trim();
    if (!text) return [];
    const names = [];
    let remaining = text;
    while (remaining) {
      const match = reservationServiceNames.find(name => {
        const prefix = remaining.slice(0, name.length);
        const hasBoundary = remaining.length === name.length ||
          /^\s*\+\s*/.test(remaining.slice(name.length));
        return hasBoundary && normalizeText(prefix) === normalizeText(name);
      });
      if (!match) return null;
      names.push(match);
      remaining = remaining.slice(match.length).replace(/^\s*\+\s*/, '').trim();
    }
    return names;
  }

  function getReservationTotal(reservation) {
    if (!reservation || typeof reservation !== 'object') return null;
    const stored = [reservation.total, reservation.precio, reservation.serviciosSubtotal]
      .find(value => value !== null && value !== undefined && String(value).trim() !== '');
    if (typeof stored === 'number' && Number.isFinite(stored) && stored >= 0) {
      return Math.round(stored);
    }
    if (stored !== undefined) {
      const digits = String(stored).replace(/[^\d]/g, '');
      if (digits) return Number(digits);
    }

    const names = parseReservationServices(
      reservation.servicios || reservation.servicio || reservation.services
    );
    if (!names || !names.length) return null;
    const promotion = reservation.promocion || reservation.promotion;
    const promoExtra = promotion &&
      promotion.estado === 'usado' &&
      (promotion.codigo || promotion.code) === PROMOTION.code &&
      PROMOTION.extras.includes(String(promotion.extra || ''))
      ? String(promotion.extra)
      : '';
    let total = 0;
    for (const name of names) {
      if (promoExtra && normalizeText(name) === normalizeText(promoExtra)) continue;
      const service = serviceMap.get(normalizeText(name));
      if (!service) {
        if (promoExtra && normalizeText(name) === normalizeText(promoExtra)) continue;
        return null;
      }
      total += service.price;
    }
    const product = reservation.producto && typeof reservation.producto === 'object'
      ? Number(reservation.producto.precio || reservation.producto.price) || 0
      : 0;
    return total + product;
  }

  function sumReservationTotals(reservations) {
    return Object.values(reservations || {}).reduce((sum, reservation) => {
      const total = getReservationTotal(reservation);
      return sum + (Number.isFinite(total) ? total : 0);
    }, 0);
  }

  function fail(message, code) {
    const error = new Error(message);
    if (code) error.code = code;
    return error;
  }

  function isPermissionDeniedError(error) {
    return String(error && error.code || '').toUpperCase().includes('PERMISSION_DENIED') ||
      /permission_denied/i.test(String(error && error.message || ''));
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

  function normalizePromotion(value) {
    if (!value) return null;
    const code = String(value.codigo || value.code || '');
    const extra = String(value.extra || value.extraNombre || '');
    if (code !== PROMOTION.code || !PROMOTION.extras.includes(extra)) {
      throw fail('El beneficio seleccionado no es válido.', 'INVALID_PROMOTION');
    }
    return { code, extra, duration: PROMOTION.extraDuration };
  }

  function normalizeServices(value, barber, promotion = null) {
    if (!Array.isArray(value) || value.length < 1 || value.length > 4) {
      throw fail('Selecciona entre uno y cuatro servicios.', 'INVALID_SERVICES');
    }
    const selected = value.map(item => {
      const name = canonicalServiceName(item);
      const isPromotionExtra = Boolean(promotion && normalizeText(name) === normalizeText(promotion.extra));
      let service = serviceMap.get(normalizeText(name));
      if (!service && isPromotionExtra) {
        service = {
          name: promotion.extra,
          price: 0,
          duration: promotion.duration,
          group: promotion.extra === 'Barba Express' ? 'barba' : 'promo-extra',
          alberto: promotion.extra === 'Barba Express'
        };
      }
      if (!service) throw fail('Uno de los servicios seleccionados no está disponible.', 'INVALID_SERVICES');
      if (barber === 'Alberto' && !service.alberto) {
        throw fail('Alberto solo atiende servicios de corte y barba.', 'BARBER_SERVICE');
      }
      return isPromotionExtra
        ? { ...service, price: 0, duration: promotion.duration }
        : service;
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
    if (!services.some(service => service.group !== 'barba' && service.group !== 'promo-extra')) {
      throw fail('La barba es un extra; agrega al menos un servicio principal.', 'BARBA_REQUIRES_PRIMARY_SERVICE');
    }
    return services;
  }

  function validatePromotionEligibility(promotion, services) {
    if (!promotion) return null;
    if (!services.some(service => normalizeText(service.name) === normalizeText(promotion.extra))) {
      throw fail('Agrega el extra gratuito elegido para usar este beneficio.', 'PROMOTION_EXTRA_MISSING');
    }
    if (!services.some(service => service.group === 'corte')) {
      throw fail('El regalo se puede usar al reservar un corte.', 'PROMOTION_REQUIRES_HAIRCUT');
    }
    return promotion;
  }

  function promotionWindowIsOpen() {
    const now = Date.now();
    return now >= PROMOTION.startsAt && now < PROMOTION.endsAt;
  }

  async function hashPhone(phone) {
    if (!root.crypto || !root.crypto.subtle || typeof root.TextEncoder !== 'function') {
      throw fail('No se pudo proteger el número para validar el beneficio. Abre la página segura e inténtalo otra vez.', 'PROMOTION_HASH_UNAVAILABLE');
    }
    const digest = await root.crypto.subtle.digest('SHA-256', new root.TextEncoder().encode(phone));
    return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
  }

  // Acepta 9..., 09..., 569..., +569..., 0056 9... y siempre devuelve 569XXXXXXXX.
  // La forma canónica no cambia, así que los hashes de promociones_usadas ya guardados siguen valiendo.
  function normalizePhone(value) {
    let digits = String(value || '').replace(/\D/g, '');
    if (digits.startsWith('00')) digits = digits.slice(2);
    if (digits.startsWith('56')) digits = digits.slice(2);
    digits = digits.replace(/^0+/, '');
    if (!/^9\d{8}$/.test(digits)) throw fail('Ingresa un teléfono chileno válido.', 'INVALID_PHONE');
    return `56${digits}`;
  }

  function normalizeOptionalPhone(value) {
    const raw = String(value || '').trim();
    return raw ? normalizePhone(raw) : '';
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
      !/^cancelad/i.test(String(reservation.estado || '')));
  }

  function cacheForDatabase(db) {
    if (!db || (typeof db !== 'object' && typeof db !== 'function')) return null;
    let cache = availabilityCaches.get(db);
    if (!cache) {
      cache = new Map();
      availabilityCaches.set(db, cache);
    }
    return cache;
  }

  function sessionCachePrefix(db) {
    const options = db && db.app && db.app.options || {};
    const databaseId = options.databaseURL || options.projectId || 'default';
    return `${SCHEDULE_SESSION_CACHE_PREFIX}:${encodeURIComponent(databaseId)}:`;
  }

  function readSessionCache(db, key) {
    try {
      const storage = root.sessionStorage;
      if (!storage) return null;
      const stored = JSON.parse(storage.getItem(`${sessionCachePrefix(db)}${encodeURIComponent(key)}`) || 'null');
      if (!stored || !Number.isFinite(stored.expiresAt) || stored.expiresAt <= Date.now() ||
          !Object.prototype.hasOwnProperty.call(stored, 'value')) {
        return null;
      }
      return stored;
    } catch (error) {
      console.warn('No se pudo leer la caché temporal de horarios:', error);
      return null;
    }
  }

  function writeSessionCache(db, key, value, ttlMs) {
    try {
      const storage = root.sessionStorage;
      if (storage) {
        storage.setItem(`${sessionCachePrefix(db)}${encodeURIComponent(key)}`, JSON.stringify({
          value,
          expiresAt: Date.now() + ttlMs
        }));
      }
    } catch (error) {
      console.warn('No se pudo guardar la caché temporal de horarios:', error);
    }
  }

  function clearSessionCache(db) {
    try {
      const storage = root.sessionStorage;
      if (!storage) return;
      const prefix = db ? sessionCachePrefix(db) : `${SCHEDULE_SESSION_CACHE_PREFIX}:`;
      for (let index = storage.length - 1; index >= 0; index -= 1) {
        const key = storage.key(index);
        if (key && key.startsWith(prefix)) storage.removeItem(key);
      }
    } catch (error) {
      console.warn('No se pudo limpiar la caché temporal de horarios:', error);
    }
  }

  function invalidateAvailabilityCache(db, clearPersisted = true) {
    availabilityCacheGeneration += 1;
    if (db) availabilityCaches.delete(db);
    if (clearPersisted) clearSessionCache(db || null);
  }

  function readCachedValue(db, key, reader, ttlMs, forceRefresh = false, persist = false) {
    if (!ttlMs) return reader();
    const cache = cacheForDatabase(db);
    if (!cache) return reader();
    const now = Date.now();
    const cached = cache.get(key);
    if (!forceRefresh && cached && cached.generation === availabilityCacheGeneration) {
      if (cached.promise) return cached.promise;
      if (cached.expiresAt > now) return Promise.resolve(cached.value);
    }
    if (!forceRefresh && persist) {
      const stored = readSessionCache(db, key);
      if (stored) {
        cache.set(key, {
          value: stored.value,
          expiresAt: stored.expiresAt,
          generation: availabilityCacheGeneration,
          promise: null
        });
        return Promise.resolve(stored.value);
      }
    }

    const entry = {
      value: undefined,
      expiresAt: 0,
      generation: availabilityCacheGeneration,
      promise: null
    };
    entry.promise = Promise.resolve().then(reader).then(value => {
      const entryIsCurrent = cache.get(key) === entry &&
        entry.generation === availabilityCacheGeneration;
      if (entryIsCurrent) {
        entry.value = value;
        entry.expiresAt = Date.now() + ttlMs;
        entry.promise = null;
        if (persist) writeSessionCache(db, key, value, ttlMs);
      }
      return value;
    }).catch(error => {
      if (cache.get(key) === entry) cache.delete(key);
      throw error;
    });
    cache.set(key, entry);
    return entry.promise;
  }

  function readSnapshot(db, path, ttlMs = 0, forceRefresh = false, persist = false) {
    return readCachedValue(
      db,
      `path:${path}`,
      () => db.ref(path).once('value').then(snapshot => snapshot.val()),
      ttlMs,
      forceRefresh,
      persist
    );
  }

  function readClosedDaysForDate(db, date, forceRefresh) {
    return readCachedValue(
      db,
      `query:diasCerrados:fecha:${date}`,
      () => db.ref('diasCerrados')
        .orderByChild('fecha')
        .equalTo(date)
        .once('value')
        .then(snapshot => snapshot.val()),
      forceRefresh ? 0 : AVAILABILITY_CACHE_TTL_MS,
      forceRefresh
    );
  }

  async function readReservationOccupancy(db, date, forceRefresh) {
    try {
      return await readSnapshot(
        db,
        `ocupacion_reservas/${date}`,
        forceRefresh ? 0 : AVAILABILITY_CACHE_TTL_MS,
        forceRefresh
      );
    } catch (error) {
      const code = String(error && error.code || '').toLowerCase();
      const message = String(error && error.message || '');
      if (code !== 'permission_denied' && !/permission_denied|permission denied/i.test(message)) {
        throw error;
      }
      console.warn(
        `No se pudo leer la ocupación temporal de ${date}; se usará la disponibilidad pública.`,
        error
      );
      return null;
    }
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

  // Bloqueos y ocupaciones: son lo mismo que revisa la confirmación, así que la lista
  // de horas debe tacharlos igual. Si apuntan a una reserva que ya no está publicada se
  // intenta borrarlos (las reglas solo lo permiten si de verdad quedaron huérfanos).
  async function readHeld(db, path, forceRefresh) {
    try {
      const snapshot = await readSnapshot(db, path, forceRefresh ? 0 : AVAILABILITY_CACHE_TTL_MS, forceRefresh);
      return JSON.parse(JSON.stringify(snapshot || {}));
    } catch (error) {
      console.warn(`No se pudo leer ${path}.`, error);
      return {};
    }
  }

  async function releaseOrphans(db, auth, path, entries, published) {
    const user = auth && auth.currentUser;
    // Nunca desde una sesión del local: tiene permiso para borrar cualquier bloqueo.
    if (!user || /@(palmacodes|barberiajames)\.cl$/i.test(String(user.email || ''))) return;
    await Promise.all(Object.entries(entries).map(async ([key, entry]) => {
      const id = entry && entry.reservationId;
      if (!id || published[id] || Date.now() - Number(entry.timestamp || 0) < 120000) return;
      try {
        await db.ref(`${path}/${key}`).remove();
        delete entries[key];
      } catch (error) { /* sigue vigente: se muestra como tomada */ }
    }));
  }

  async function loadDayData(db, date, options = {}) {
    const forceRefresh = options.forceRefresh === true;
    const scheduleTtl = forceRefresh ? 0 : SCHEDULE_CACHE_TTL_MS;
    const availabilityTtl = forceRefresh ? 0 : AVAILABILITY_CACHE_TTL_MS;
    const [horarioSemana, horarioDomingo, diasSemanaCerrados, jamesSpecific,
      closedDaysByDate, closedDayByKey, albertoWeek, albertoSunday, albertoSpecific,
      albertoClose, publicReservations, reservationOccupancy, slotReleases] = await Promise.all([
      readSnapshot(db, 'config/horarioSemana', scheduleTtl, forceRefresh, true),
      readSnapshot(db, 'config/horarioDomingo', scheduleTtl, forceRefresh, true),
      readSnapshot(db, 'config/diasSemanaCerrados', scheduleTtl, forceRefresh, true),
      readSnapshot(db, `config/horariosEspecificos/${date}`, availabilityTtl, forceRefresh),
      readClosedDaysForDate(db, date, forceRefresh),
      readSnapshot(db, `diasCerrados/${date}`, availabilityTtl, forceRefresh),
      readSnapshot(db, 'agenda/Alberto/horarioSemana', scheduleTtl, forceRefresh, true),
      readSnapshot(db, 'agenda/Alberto/horarioDomingo', scheduleTtl, forceRefresh, true),
      readSnapshot(db, `agenda/Alberto/horariosEspecificos/${date}`, availabilityTtl, forceRefresh),
      readSnapshot(db, `agenda/Alberto/cierres/${date}`, availabilityTtl, forceRefresh),
      readSnapshot(db, `reservas_publicas/${date}`, availabilityTtl, forceRefresh),
      readReservationOccupancy(db, date, forceRefresh),
      readSnapshot(db, `liberaciones_horario/${date}`, availabilityTtl, forceRefresh)
    ]);
    const [jamesLocks, albertoLocks] = await Promise.all(['James', 'Alberto']
      .map(barber => readHeld(db, `${lockPath(barber)}/${date}`, forceRefresh)));
    const seats = JSON.parse(JSON.stringify(reservationOccupancy || {}));
    await Promise.all([['James', jamesLocks], ['Alberto', albertoLocks]].map(async ([barber, locks]) => {
      const published = publicReservations || {};
      // Solo las claves que la confirmación revisa (james_HHMM / alberto_HHMM).
      Object.keys(locks).forEach(key => { if (!POLICY.parseSlotLockKey(key)) delete locks[key]; });
      await releaseOrphans(db, options.auth, `${lockPath(barber)}/${date}`, locks, published);
      await releaseOrphans(db, options.auth, `ocupacion_reservas/${date}/${barber.toLowerCase()}`,
        seats[barber.toLowerCase()] || {}, published);
    }));
    const jamesSpecificForDate = jamesSpecific == null ? {} : { [date]: jamesSpecific };
    const albertoSpecificForDate = albertoSpecific == null ? {} : { [date]: albertoSpecific };
    const closedDays = { ...(closedDaysByDate || {}) };
    if (closedDayByKey != null) closedDays[date] = closedDayByKey;
    const parts = date.split('-').map(Number);
    const weekday = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2])).getUTCDay();
    const config = {
      horarioSemana,
      horarioDomingo,
      diasSemanaCerrados,
      horariosEspecificos: jamesSpecificForDate
    };
    const jamesSpecial = jamesSpecific;
    const albertoSpecial = albertoSpecific;
    const reservationById = { James: {}, Alberto: {} };
    Object.entries(publicReservations || {}).forEach(([id, item]) => {
      if (item) reservationById[normalizedBarber(item.barbero)][id] = item;
    });
    return {
      reservationById,
      date,
      config,
      closedDays: closedDays || {},
      jamesClosed: isJamesClosed(config, closedDays || {}, date, weekday),
      jamesHours: hoursForJames(config, date, weekday),
      jamesScheduleConfigured: jamesSpecial === false || Array.isArray(jamesSpecial) ||
        (weekday === 0 ? Array.isArray(horarioDomingo) : Array.isArray(horarioSemana)),
      albertoClosed: albertoClose === true,
      albertoHours: hoursForAlberto(albertoWeek, albertoSunday, albertoSpecificForDate, date, weekday),
      albertoScheduleConfigured: albertoSpecial === false || Array.isArray(albertoSpecial) ||
        (weekday === 0
          ? albertoSunday === false || Array.isArray(albertoSunday)
          : albertoWeek === false || Array.isArray(albertoWeek)),
      locks: { James: jamesLocks, Alberto: albertoLocks },
      slotReleases: slotReleases || {},
      publicReservations: publicReservations || {},
      reservations: { James: publicReservations || {}, Alberto: publicReservations || {} },
      reservationOccupancy: seats
    };
  }

  // ¿La reserva real citada existe, está activa y es de ese día?
  function liveReservation(data, barber, id, date) {
    const reservation = data.reservationById && data.reservationById[barber]
      ? data.reservationById[barber][id]
      : undefined;
    if (!reservation) return false;
    if (reservation.__unverified) return true;
    return activeReservation(reservation) && String(reservation.fecha || '') === date;
  }

  // Una vista pública solo vale si la reserva real existe, está activa y coincide
  // en fecha, profesional y hora. Si no, es un residuo y se ignora.
  function publicViewIsLive(data, id, item) {
    const barber = normalizedBarber(item && item.barbero);
    const reservation = data.reservationById && data.reservationById[barber]
      ? data.reservationById[barber][id]
      : undefined;
    if (!reservation) return false;
    if (reservation.__unverified) return true;
    return activeReservation(reservation) &&
      String(reservation.fecha || '') === data.date &&
      String(reservation.hora || '').slice(0, 5) === String(item.hora || '').slice(0, 5);
  }

  function activeSlotRelease(data, barber, time) {
    const release = data.slotReleases &&
      data.slotReleases[barber.toLowerCase()] &&
      data.slotReleases[barber.toLowerCase()][String(time || '').replace(':', '')];
    if (!release || release.barbero !== barber || release.fecha !== data.date ||
        String(release.hora || '').slice(0, 5) !== String(time || '').slice(0, 5) ||
        Number(release.duracionMinutos) !== 30 ||
        !liveReservation(data, barber, String(release.reservationId || ''), data.date)) return false;
    const reservation = data.reservationById[barber][release.reservationId];
    return POLICY.isReleasedSlotValid(reservation, data.date, time, 30);
  }

  function scheduledTimes(data, barber, duration) {
    const configured = barber === 'James' ? data.jamesHours : data.albertoHours;
    const released = Number(duration) <= 30
      ? Object.values(data.slotReleases &&
          data.slotReleases[barber.toLowerCase()] || {})
          .map(release => String(release && release.hora || '').slice(0, 5))
          .filter(time => activeSlotRelease(data, barber, time))
      : [];
    return [...new Set([...configured, ...released])]
      .sort((left, right) => left.localeCompare(right));
  }

  function barberHasConflict(data, barber, date, time, duration, exceptId, ignoreRequestId) {
    const candidateInterval = POLICY.occupiedInterval(date, time, duration);
    const now = Date.now();
    const occupancy = data.reservationOccupancy &&
      (data.reservationOccupancy[barber] || data.reservationOccupancy[barber.toLowerCase()]);
    if (occupancy && occupancy[String(time).slice(0, 5).replace(':', '')]) {
      const seat = occupancy[String(time).slice(0, 5).replace(':', '')];
      const seatReservationId = String(seat.reservationId || '');
      const seatExpired = !seatReservationId &&
        Number(seat.expiresAt) > 0 && Number(seat.expiresAt) <= now;
      const seatBelongsToCurrentReservation = Boolean(exceptId &&
        (seatReservationId === exceptId || seat.requestId === exceptId));
      const seatBelongsToCurrentRequest = Boolean(ignoreRequestId &&
        seat.requestId === ignoreRequestId);
      if (!seatExpired && !seatBelongsToCurrentReservation && !seatBelongsToCurrentRequest) return true;
    }
    for (const [key, lock] of Object.entries(data.locks[barber] || {})) {
      const parsed = lockTime(key, barber);
      if (!parsed || (lock.reservationId || lock.reservaId) === exceptId ||
          !lockIsActive(lock, ignoreRequestId, now)) continue;
      const reservationId = String(lock.reservationId || lock.reservaId || '');
      const reservation = reservationId && data.reservationById &&
        data.reservationById[barber] && data.reservationById[barber][reservationId];
      if (reservation && !POLICY.slotLockKeys(
        date,
        barber,
        String(reservation.hora || '').slice(0, 5),
        Number(reservation.duracionMinutos) || publicReservationDuration(reservation)
      ).includes(key)) continue;
      if (POLICY.overlaps(
        candidateInterval,
        POLICY.interval(date, parsed.time, parsed.duration)
      )) return true;
    }
    // Reservas reales (/reservas = James, /reservasalberto = Alberto): ocupan la hora
    // aunque les falte el bloqueo o la vista pública (reservas del admin o del sistema actual).
    for (const [id, reservation] of Object.entries(data.reservations[barber] || {})) {
      if (!reservation || normalizedBarber(reservation.barbero) !== barber ||
          id === exceptId || !activeReservation(reservation) ||
          String(reservation.fecha || '') !== date ||
          (ignoreRequestId && (id === ignoreRequestId || reservation.requestId === ignoreRequestId))) continue;
      const reservationTime = String(reservation.hora || '').slice(0, 5);
      if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(reservationTime)) continue;
      const reservationDuration = Number(reservation.duracionMinutos || reservation.duracion) ||
        publicReservationDuration(reservation);
      if (POLICY.overlaps(
        candidateInterval,
        POLICY.occupiedInterval(date, reservationTime, reservationDuration)
      )) return true;
    }
    for (const [id, reservation] of Object.entries(data.publicReservations || {})) {
      if (!reservation || id === exceptId ||
          normalizedBarber(reservation.barbero) !== barber ||
          reservation.archivedAt ||
          /^cancelad/i.test(String(reservation.estado || '')) ||
          !publicViewIsLive(data, id, reservation)) continue;
      const reservationTime = String(reservation.hora || '').slice(0, 5);
      if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(reservationTime)) continue;
      const reservationDuration = Number(reservation.duracionMinutos) ||
        publicReservationDuration(reservation);
      if (POLICY.overlaps(
        candidateInterval,
        POLICY.occupiedInterval(date, reservationTime, reservationDuration)
      )) return true;
    }
    return false;
  }

  function serviceDuration(services, product) {
    return services.reduce((sum, service) => sum + service.duration, 0) +
      (product ? Number(product.durationMinutos) || 0 : 0);
  }

  function startFitsWithinConfiguredSchedule(data, barber, time, duration) {
    const start = POLICY.parseTime(time);
    const scheduled = barber === 'James' ? data.jamesHours : data.albertoHours;
    const hours = POLICY.normalizeHours
      ? POLICY.normalizeHours(scheduled)
      : normalizeHours(scheduled);
    if (start === null || !hours.length) return false;
    const lastStart = POLICY.parseTime(hours[hours.length - 1]);
    if (lastStart === null) return false;
    const closingTime = lastStart + 60;
    return start + Number(duration) <= closingTime;
  }

  function publicReservationDuration(reservation) {
    return reservationDuration(reservation, 60);
  }

  function getAvailableHours(data, barber, services, product, options) {
    if (barber === 'James' ? data.jamesClosed : data.albertoClosed) return [];
    if (barber === 'Alberto' &&
        (product || !services.every(service => service.alberto))) return [];
    const duration = serviceDuration(services, product);
    const scheduled = scheduledTimes(data, barber, duration);
    const now = chileDateTime();
    return scheduled.filter(time => {
      if (data.date === now.date && time <= now.time) return false;
      if (!startFitsWithinConfiguredSchedule(data, barber, time, duration)) return false;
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

  // Horas que el profesional tiene ABIERTAS ese día (sin descontar reservas):
  // sirve para mostrar la unión de horarios y marcar como tomadas las ocupadas.
  function getScheduledHours(data, barber, services, product) {
    if (barber === 'James' ? data.jamesClosed : data.albertoClosed) return [];
    if (barber === 'Alberto' &&
        (product || !services.every(service => service.alberto))) return [];
    const scheduled = scheduledTimes(data, barber, serviceDuration(services, product));
    const now = chileDateTime();
    return scheduled.filter(time => !(data.date === now.date && time <= now.time));
  }

  function isWithinSchedule(hours, time, duration) {
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(String(time || '')) ||
        !Number.isFinite(Number(duration)) || Number(duration) <= 0) return false;
    const requested = Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));
    return normalizeHours(hours).some(start => {
      const startMinute = Number(start.slice(0, 2)) * 60 + Number(start.slice(3, 5));
      return requested >= startMinute && requested < startMinute + duration;
    });
  }

  async function isBusinessOpenNow(db, options = {}) {
    const now = chileDateTime();
    const requestedServices = options.services || ['Corte Clásico'];
    const data = await loadDayData(db, now.date);
    const barbers = options.barber && options.barber !== 'auto'
      ? [normalizedBarber(options.barber)]
      : ['James', 'Alberto'];
    return {
      date: now.date,
      time: now.time,
      open: barbers.some(barber => {
        let services;
        try {
          services = normalizeServices(requestedServices, barber);
        } catch (error) {
          if (error && error.code === 'BARBER_SERVICE') return false;
          throw error;
        }
        const hours = barber === 'Alberto' ? data.albertoHours : data.jamesHours;
        const closed = barber === 'Alberto' ? data.albertoClosed : data.jamesClosed;
        return !closed && isWithinSchedule(hours, now.time, serviceDuration(services, null));
      })
    };
  }

  async function getAvailability(db, dateValue, serviceNames, options = {}) {
    if (options.auth) await ensureAuthenticated(options.auth);
    await refreshServiceCatalog(db, options.forceRefresh === true);
    const date = validateDate(dateValue);
    const promotion = normalizePromotion(options.promotion || options.promocion);
    const services = normalizeServices(serviceNames, 'James', promotion);
    validatePromotionEligibility(promotion, services);
    if (!options.allowExistingServiceCombo) validateNewServiceSelection(services);
    const product = options.product || null;
    if (product && options.barber === 'Alberto') {
      throw fail('Los productos solo se pueden agregar a una reserva con James.', 'BARBER_PRODUCT');
    }
    const data = await loadDayData(db, date, { forceRefresh: options.forceRefresh === true, auth: options.auth });
    const barbers = options.barber && options.barber !== 'auto'
      ? [normalizedBarber(options.barber)]
      : ['James', 'Alberto'];
    const availableByBarber = {};
    const scheduledByBarber = {};
    for (const barber of barbers) {
      let barberServices = null;
      try {
        barberServices = normalizeServices(serviceNames, barber, promotion);
        validatePromotionEligibility(promotion, barberServices);
      } catch (error) {
        // En modo automático, un profesional que no hace esos servicios simplemente
        // no aporta horas (no debe romper la consulta de los demás).
        if (!(error && error.code === 'BARBER_SERVICE' && barbers.length > 1)) throw error;
      }
      availableByBarber[barber] = barberServices
        ? getAvailableHours(data, barber, barberServices, product, options)
        : [];
      scheduledByBarber[barber] = barberServices
        ? getScheduledHours(data, barber, barberServices, product)
        : [];
    }
    const scheduledHours = [...new Set(Object.values(scheduledByBarber).flat())]
      .sort((left, right) => left.localeCompare(right));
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
      scheduledHours,
      scheduledHoursByBarber: scheduledByBarber,
      scheduleConfiguredByBarber: Object.fromEntries(barbers.map(barber => [
        barber,
        barber === 'Alberto' ? data.albertoScheduleConfigured : data.jamesScheduleConfigured
      ]))
    };
  }

  // Una sola creación de sesión de invitado aunque varias funciones la pidan a la vez.
  const guestSignInPromises = new WeakMap();

  function signInAsGuest(auth) {
    let pending = guestSignInPromises.get(auth);
    if (pending) return pending;
    pending = Promise.resolve(globalThis.JBDevice && globalThis.JBDevice.restore(auth))
      .then(restored => restored || auth.signInAnonymously());
    guestSignInPromises.set(auth, pending);
    const clear = () => guestSignInPromises.delete(auth);
    pending.then(clear, clear);
    return pending;
  }

  // Reutiliza la sesión existente (Google o invitado). Si no hay ninguna, crea
  // una de invitado: las reglas de Firebase exigen auth != null para reservar.
  async function ensureAuthenticated(auth) {
    if (!auth) throw fail('No se pudo conectar. Recarga la página.', 'AUTH_REQUIRED');
    if (typeof auth.onAuthStateChanged === 'function') {
      await waitForInitialAuthState(auth);
    }
    let user = auth.currentUser;
    if (!user && typeof auth.signInAnonymously === 'function') {
      try {
        const credential = await signInAsGuest(auth);
        user = auth.currentUser || (credential && credential.user);
      } catch (error) {
        console.error('No se pudo crear la sesión de invitado:', error && error.code, error);
        throw fail('No pudimos iniciar tu sesión de invitado. Revisa tu conexión o continúa con Google.', 'AUTH_REQUIRED');
      }
    }
    if (!user || !user.uid) {
      throw fail('Inicia sesión con Google para continuar.', 'AUTH_REQUIRED');
    }
    return {
      uid: user.uid,
      email: String(user.email || ''),
      isAnonymous: user.isAnonymous === true,
      isLocal: false
    };
  }

  // Staff (James, Alberto, Palma Codes): exige la sesión real de email del panel.
  // Nunca crea sesiones; si no hay una iniciada, falla.
  async function ensureStaffSession(auth) {
    if (!auth) throw fail('Inicia sesión con tu cuenta del panel.', 'AUTH_REQUIRED');
    let user = auth.currentUser;
    if (!user) user = await waitForInitialAuthState(auth);
    user = auth.currentUser || user;
    if (!user || !user.email) throw fail('Inicia sesión con tu cuenta del panel.', 'AUTH_REQUIRED');
    return user;
  }

  function createReservationId(db, barber = 'James') {
    const id = db.ref(reservationPath(normalizedBarber(barber))).push().key;
    if (!id) throw fail('No se pudo preparar un identificador seguro para la reserva.', 'ID_GENERATION');
    return id;
  }

  function reservationIntentFingerprint(uid, requestedBarber, date, time, name, phone, services, promotion, acceptsWhatsapp) {
    const serialized = JSON.stringify([
      uid,
      requestedBarber,
      date,
      time,
      name,
      phone,
      services.map(service => service.name),
      promotion ? [promotion.code, promotion.extra, promotion.duration] : null,
      acceptsWhatsapp
    ]);
    let first = 2166136261;
    let second = 2654435761;
    for (let index = 0; index < serialized.length; index += 1) {
      const code = serialized.charCodeAt(index);
      first = Math.imul(first ^ code, 16777619) >>> 0;
      second = Math.imul(second ^ code, 2246822519) >>> 0;
    }
    return `${serialized.length}:${first.toString(36)}:${second.toString(36)}`;
  }

  function pendingReservationStorageKey(uid) {
    return `${PENDING_RESERVATION_INTENT_PREFIX}${uid}`;
  }

  function readPendingReservationIntent(uid) {
    const inMemory = pendingReservationIntents.get(uid);
    if (inMemory && inMemory.status === 'pending') return inMemory;
    if (inMemory) pendingReservationIntents.delete(uid);

    let storage;
    try {
      storage = root.localStorage || null;
    } catch (error) {
      const pendingError = fail(
        'No pudimos verificar una solicitud de reserva anterior en este dispositivo. No hagas otra reserva todavía; contacta al local.',
        'RESERVATION_PENDING_UNCERTAIN'
      );
      pendingError.cause = error;
      throw pendingError;
    }
    if (!storage || typeof storage.getItem !== 'function') {
      if (root.document) {
        throw fail(
          'Este navegador no permite verificar solicitudes de reserva pendientes. Habilita el almacenamiento del sitio antes de reservar.',
          'REQUEST_STORAGE_UNAVAILABLE'
        );
      }
      return null;
    }

    const key = pendingReservationStorageKey(uid);
    let serialized;
    try {
      serialized = storage.getItem(key);
    } catch (error) {
      const pendingError = fail(
        'No pudimos verificar una solicitud de reserva anterior en este dispositivo. No hagas otra reserva todavía; contacta al local.',
        'RESERVATION_PENDING_UNCERTAIN'
      );
      pendingError.cause = error;
      throw pendingError;
    }
    if (!serialized) return null;

    let pending;
    try {
      pending = JSON.parse(serialized);
    } catch (error) {
      const pendingError = fail(
        'Hay una solicitud de reserva anterior que no se pudo verificar. No hagas otra reserva todavía; contacta al local.',
        'RESERVATION_PENDING_UNCERTAIN'
      );
      pendingError.cause = error;
      throw pendingError;
    }
    if (pending && pending.status === 'resolved') {
      try {
        storage.removeItem(key);
      } catch (error) {
        console.warn('No se pudo limpiar una solicitud ya resuelta:', error);
      }
      return null;
    }
    if (!pending || pending.status !== 'pending' ||
        !/^[A-Za-z0-9_-]{8,128}$/.test(String(pending.reservationId || '')) ||
        typeof pending.fingerprint !== 'string') {
      throw fail(
        'Hay una solicitud de reserva anterior que no se pudo verificar. No hagas otra reserva todavía; contacta al local.',
        'RESERVATION_PENDING_UNCERTAIN'
      );
    }
    pendingReservationIntents.set(uid, pending);
    return pending;
  }

  function savePendingReservationIntent(uid, reservationId, fingerprint) {
    const pending = {
      status: 'pending',
      reservationId,
      fingerprint,
      updatedAt: Date.now()
    };
    pendingReservationIntents.set(uid, pending);

    let storage;
    try {
      storage = root.localStorage || null;
      if ((!storage || typeof storage.setItem !== 'function') && root.document) {
        throw new Error('localStorage no está disponible.');
      }
      if (storage && typeof storage.setItem === 'function') {
        storage.setItem(pendingReservationStorageKey(uid), JSON.stringify(pending));
      }
    } catch (error) {
      pendingReservationIntents.delete(uid);
      const storageError = fail(
        'No se envió la reserva: este navegador no pudo guardar el identificador de reintento. Habilita el almacenamiento del sitio y vuelve a intentar.',
        'REQUEST_STORAGE_UNAVAILABLE'
      );
      storageError.cause = error;
      throw storageError;
    }
  }

  function clearPendingReservationIntent(uid, reservationId) {
    const inMemory = pendingReservationIntents.get(uid);
    if (inMemory && inMemory.reservationId === reservationId) {
      pendingReservationIntents.set(uid, { ...inMemory, status: 'resolved' });
    }
    try {
      const storage = root.localStorage;
      if (!storage || typeof storage.getItem !== 'function') return;
      const key = pendingReservationStorageKey(uid);
      const serialized = storage.getItem(key);
      if (!serialized) {
        pendingReservationIntents.delete(uid);
        return;
      }
      const stored = JSON.parse(serialized);
      if (stored.reservationId !== reservationId) return;
      storage.setItem(key, JSON.stringify({ ...stored, status: 'resolved' }));
      storage.removeItem(key);
      pendingReservationIntents.delete(uid);
    } catch (error) {
      console.error('No se pudo limpiar el identificador local de reserva resuelta:', error);
    }
  }

  async function readSingleReservation(db, barber, id) {
    const snapshot = await db.ref(`${reservationPath(barber)}/${id}`).once('value');
    return snapshot.val();
  }

  function reservationMatchesRequest(reservation, uid, requestId) {
    return Boolean(reservation && reservation.ownerUid === uid && reservation.requestId === requestId);
  }

  function reservationMatchesPayload(reservation, payload, barber, date, time, name, phone, services, promotion = null) {
    const savedPromotion = reservation.promocion || null;
    return reservation.fecha === date &&
      String(reservation.hora || '').slice(0, 5) === time &&
      cleanText(reservation.nombre, 120) === name &&
      String(reservation.telefono || '') === phone &&
      String(reservation.servicios || '') === services.map(service => service.name).join(' + ') &&
      String(savedPromotion && (savedPromotion.extra || savedPromotion.extraNombre) || '') ===
        String(promotion && promotion.extra || '') &&
      (!payload.barber || String(payload.barber).toLowerCase() === 'auto' ||
        reservation.barbero === barber);
  }

  function promotionServerTimestamp() {
    const serverValue = root.firebase && root.firebase.database &&
      root.firebase.database.ServerValue && root.firebase.database.ServerValue.TIMESTAMP;
    return serverValue || Date.now();
  }

  async function claimPromotion(db, user, phone, promotion, requestId) {
    if (!promotionWindowIsOpen()) {
      throw fail('Este beneficio se puede reservar entre el 11 y el 25 de diciembre de 2026.', 'PROMOTION_CLOSED');
    }
    const phoneHash = await hashPhone(phone);
    const ref = db.ref(`promociones_usadas/${phoneHash}`);
    const usedError = () => fail('El beneficio no está disponible para este WhatsApp; puede que ya se haya usado o que todavía no esté habilitado. Puedes completar la reserva sin el extra.', 'PROMOTION_ALREADY_USED');
    const newClaim = {
      codigo: promotion.code,
      extra: promotion.extra,
      telefonoHash: phoneHash,
      ownerUid: user.uid,
      requestId,
      estado: 'pendiente',
      claimedAt: promotionServerTimestamp()
    };
    // El regalo es de UN solo uso por WhatsApp. Antes se escribía con set(): si las reglas de Firebase no
    // bloqueaban el reemplazo, cada intento "reclamaba" el regalo de nuevo. Ahora la comprobación es
    // atómica en el propio cliente (transacción) y las reglas siguen siendo la segunda barrera.
    const mine = claim => Boolean(claim && claim.estado === 'pendiente' && claim.ownerUid === user.uid);
    const sameRequest = claim => mine(claim) && claim.requestId === requestId;
    const staleMine = claim => mine(claim) && !(Number(claim.claimedAt) >= Date.now() - LOCK_TTL_MS);
    let seen;
    try {
      seen = (await ref.once('value')).val();
    } catch (error) {
      if (!isPermissionDeniedError(error)) throw error;
      seen = undefined; // no se puede leer: se deja decidir a las reglas del servidor
    }
    if (seen && !sameRequest(seen)) {
      if (!staleMine(seen)) throw usedError();
      // Apartado antiguo propio: solo se retoma si su reserva nunca llegó a existir.
      for (const barber of ['James', 'Alberto']) {
        try {
          if (await readSingleReservation(db, barber, seen.requestId)) throw usedError();
        } catch (error) {
          if (error && error.code === 'PROMOTION_ALREADY_USED') throw error;
          if (!isPermissionDeniedError(error)) throw error;
        }
      }
    }
    try {
      if (seen === undefined) {
        await ref.set(newClaim);
      } else {
        const outcome = await ref.transaction(current => {
          if (current && !sameRequest(current) && !staleMine(current)) return undefined; // ya usado u ocupado: cancelar
          return newClaim;
        }, undefined, false);
        if (!outcome.committed) throw usedError();
      }
    } catch (error) {
      if (error && error.code === 'PROMOTION_ALREADY_USED') throw error;
      if (isPermissionDeniedError(error) ||
          String(error && error.code || '').toUpperCase().includes('PERMISSION_DENIED')) {
        throw usedError();
      }
      throw error;
    }
    return { ref, phoneHash };
  }

  async function claimPromotionForSelection(db, auth, phone, requestId) {
    const user = await ensureAuthenticated(auth);
    const id = String(requestId || '');
    if (!/^[A-Za-z0-9_-]{8,128}$/.test(id)) {
      throw fail('No se pudo preparar la selección del beneficio.', 'INVALID_REQUEST_ID');
    }
    return claimPromotion(db, user, normalizePhone(phone), {
      code: PROMOTION.code,
      extra: PROMOTION.extras[0],
      duration: PROMOTION.extraDuration
    }, id);
  }

  // Consulta, sin apartar nada, si este WhatsApp todavía puede usar el regalo.
  // Devuelve 'disponible', 'usada' o 'desconocida' (no se pudo comprobar).
  async function getPromotionAvailability(db, auth, phone, requestId) {
    try {
      const user = await ensureAuthenticated(auth);
      const phoneHash = await hashPhone(normalizePhone(phone));
      try {
        const claim = (await db.ref(`promociones_usadas/${phoneHash}`).once('value')).val();
        if (!claim) return 'disponible';
        if (claim.estado !== 'pendiente') return 'usada';
        // Las reglas solo dejan retomar un apartado a la misma sesión.
        if (claim.ownerUid !== user.uid) return 'ocupada';
        if (requestId && claim.requestId === requestId) return 'disponible';
        if (Number(claim.claimedAt) >= Date.now() - LOCK_TTL_MS) return 'ocupada';
        // Apartado antiguo propio: si su reserva existe, el regalo ya se usó.
        for (const barber of ['James', 'Alberto']) {
          try {
            if (await readSingleReservation(db, barber, claim.requestId)) return 'usada';
          } catch (error) {
            if (!isPermissionDeniedError(error)) throw error;
          }
        }
        return 'disponible';
      } catch (error) {
        if (!isPermissionDeniedError(error)) throw error;
        // Un registro que nunca existe también se rechaza si las reglas nuevas aún no
        // están publicadas: en ese caso no se oculta el regalo a nadie.
        await db.ref(`promociones_usadas/${'0'.repeat(64)}`).once('value');
        return 'usada';
      }
    } catch (error) {
      console.info('No se pudo comprobar el regalo por adelantado:', error && error.message);
      return 'desconocida';
    }
  }

  async function releasePromotionClaim(claim) {
    if (!claim) return;
    await claim.ref.remove();
  }

  async function finalizePromotionClaim(claim, promotion, reservationId) {
    if (!claim) return;
    await claim.ref.update({
      codigo: promotion.code,
      extra: promotion.extra,
      estado: 'usado',
      reservaId: reservationId,
      usedAt: promotionServerTimestamp()
    });
  }

  function isExpiredTemporaryLock(lock, now) {
    if (!lock || lock.reservationId || lock.reservaId) return false;
    const expiry = Number(lock.expiresAt);
    if (Number.isFinite(expiry) && expiry > 0) return expiry <= now;
    const timestamp = Number(lock.timestamp);
    return !Number.isFinite(timestamp) || now - timestamp > LOCK_TTL_MS || now - timestamp < -300000;
  }

  // Si el bloqueo apunta a una reserva inexistente, cancelada, archivada o de otra
  // fecha, es un residuo: se borra para que la hora no quede "ocupada" sin motivo.
  // (Las reglas solo permiten este borrado en ese caso.)
  async function clearOrphanLock(db, barber, date, ref) {
    try {
      const lock = (await ref.once('value')).val();
      const reservationId = lock && (lock.reservationId || lock.reservaId);
      if (!reservationId) return;
      const reservation = (await db.ref(`${reservationPath(barber)}/${reservationId}`).once('value')).val();
      if (reservation && activeReservation(reservation) && String(reservation.fecha || '') === date) return;
      await ref.transaction(current => {
        const value = current || lock;
        return (value.reservationId || value.reservaId) === reservationId ? null : undefined;
      });
    } catch (error) {
      console.warn('No se pudo limpiar un bloqueo huérfano:', error);
    }
  }

  async function acquireLocks(db, barber, date, keys, requestId, uid) {
    const acquired = [];
    try {
      for (const key of keys) {
        const ref = db.ref(`${lockPath(barber)}/${date}/${key}`);
        await clearOrphanLock(db, barber, date, ref);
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
    await Promise.all((keys || []).map(async key => {
      const ref = db.ref(`${lockPath(barber)}/${date}/${key}`);
      const cached = (await ref.once('value')).val();
      return ref.transaction(current => {
        const lock = current || cached;
        return lock && lock.ownerUid === uid && lock.requestId === requestId &&
          !lock.reservationId && !lock.reservaId
          ? null
          : undefined;
      });
    }));
  }

  function reservationOccupancyPath(barber, date, time) {
    return `ocupacion_reservas/${date}/${barber.toLowerCase()}/${String(time).slice(0, 5).replace(':', '')}`;
  }

  // Si la ocupación apunta a una reserva inexistente, cancelada, archivada o de otra hora,
  // es un residuo: se borra para que la hora no quede ocupada sin motivo.
  async function clearOrphanOccupancy(db, barber, date, time, ref) {
    try {
      const seat = (await ref.once('value')).val();
      const reservationId = seat && String(seat.reservationId || '');
      if (!reservationId) return;
      if (Date.now() - Number(seat.timestamp || 0) < 120000) return;
      const reservation = (await db.ref(`${reservationPath(barber)}/${reservationId}`).once('value')).val();
      if (reservation && activeReservation(reservation) && String(reservation.fecha || '') === date &&
          String(reservation.hora || '').slice(0, 5) === String(time).slice(0, 5)) return;
      await ref.transaction(current => {
        const value = current || seat;
        return String(value && value.reservationId || '') === reservationId ? null : undefined;
      });
    } catch (error) {
      console.warn('No se pudo limpiar una ocupación huérfana:', error);
    }
  }

  async function claimReservationOccupancy(db, barber, date, time, requestId, uid) {
    const ref = db.ref(reservationOccupancyPath(barber, date, time));
    await clearOrphanOccupancy(db, barber, date, time, ref);
    const now = Date.now();
    const result = await ref.transaction(current => {
      if (current && (current.reservationId === requestId ||
          (current.ownerUid === uid && current.requestId === requestId))) return current;
      if (current && !isExpiredTemporaryLock(current, now)) return;
      return {
        ownerUid: uid,
        requestId,
        timestamp: now,
        expiresAt: now + LOCK_TTL_MS
      };
    });
    if (!result.committed) throw fail('Ese horario acaba de ocuparse. Elige otra hora.', 'SLOT_LOCKED');
  }

  async function finalizeReservationOccupancy(db, barber, date, time, requestId, uid) {
    const ref = db.ref(reservationOccupancyPath(barber, date, time));
    // La primera llamada de transaction() puede recibir null aunque el dato exista.
    const cached = (await ref.once('value')).val();
    const result = await ref.transaction(current => {
      const slot = current || cached;
      if (!slot || slot.ownerUid !== uid || slot.requestId !== requestId) return;
      if (slot.reservationId === requestId) return slot;
      return {
        ...slot,
        reservationId: requestId,
        expiresAt: 0,
        timestamp: Date.now()
      };
    });
    if (!result.committed) {
      throw fail('La reserva se guardó, pero no se pudo confirmar su ocupación.', 'OCCUPANCY_FINALIZE');
    }
  }

  async function releaseReservationOccupancy(db, barber, date, time, requestId, uid) {
    const ref = db.ref(reservationOccupancyPath(barber, date, time));
    const cached = (await ref.once('value')).val();
    await ref.transaction(current => {
      const slot = current || cached;
      return slot && slot.ownerUid === uid && slot.requestId === requestId &&
        !slot.reservationId
        ? null
        : undefined;
    });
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
    const clienteId = cleanText(payload.clienteId, 80);
    const reservation = {
      nombre: name,
      barbero: barber,
      fecha: date,
      hora: time,
      servicios: services.map(service => service.name).join(' + '),
      duracionMinutos: duration,
      slotLockKeys: keys,
      ownerUid: uid,
      userId: uid,
      requestId,
      telefono: phone,
      acepta_contacto_whatsapp: payload.acceptsWhatsapp === true,
      origen: payload.source === 'meson' ? 'meson' : 'chat',
      estado: 'confirmada',
      createdAt: now,
      timestamp: now
    };
    if (clienteId) reservation.clienteId = clienteId;
    const promotion = normalizePromotion(payload.promotion || payload.promocion);
    if (promotion) {
      reservation.promocion = {
        codigo: promotion.code,
        extra: promotion.extra,
        estado: 'usado',
        duracionExtraMinutos: promotion.duration
      };
    }
    return { reservation, total };
  }

  // Últimos 4 dígitos del WhatsApp: permite distinguir en el panel TV/clientes
  // con el mismo nombre y hora. No se expone el número completo ni la identidad.
  function phoneTail(reservation) {
    const digits = String(reservation.telefono || '').replace(/\D/g, '');
    return digits.length >= 4 ? digits.slice(-4) : '';
  }

  function publicReservationPayload(reservation) {
    const nombrePila = cleanText(reservation.nombre, 120).split(/\s+/)[0].slice(0, 40);
    const reminderStatus = ['pendiente', 'enviado', 'sin_enviar'].includes(
      String(reservation.recordatorioEstado || '')
    ) ? String(reservation.recordatorioEstado) : '';
    return {
      barbero: reservation.barbero,
      fecha: reservation.fecha,
      hora: reservation.hora,
      servicios: reservation.servicios,
      duracionMinutos: reservation.duracionMinutos,
      estado: reservation.estado,
      promocion: reservation.promocion
        ? {
            codigo: String(reservation.promocion.codigo || '').slice(0, 60),
            extra: String(reservation.promocion.extra || '').slice(0, 80),
            estado: String(reservation.promocion.estado || '').slice(0, 20)
          }
        : null,
      nombrePila: nombrePila || 'Reserva',
      producto: reservation.producto && reservation.producto.nombre
        ? String(reservation.producto.nombre).slice(0, 80)
        : '',
      ...(reminderStatus ? {
        recordatorioEstado: reminderStatus,
        ...(Number(reservation.recordatorioPendienteAt) > 0
          ? { recordatorioPendienteAt: Number(reservation.recordatorioPendienteAt) }
          : {}),
        ...(Number(reservation.recordatorioEnviadoAt) > 0
          ? { recordatorioEnviadoAt: Number(reservation.recordatorioEnviadoAt) }
          : {})
      } : {}),
      destello: Boolean(reservation.recordatorioTvId),
      recordatorioTvId: reservation.recordatorioTvId || '',
      recordatorioTvAt: Number(reservation.recordatorioTvAt) || null,
      ...(phoneTail(reservation) ? { telefonoFinal: phoneTail(reservation) } : {})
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
    await finalizeReservationOccupancy(db, barber, date, reservation.hora, reservation.requestId || id, uid);
    await db.ref(publicReservationPath(date, id)).set(publicReservationPayload(reservation));
  }

  function userBookingIndexPath(uid, id) {
    return `users/${uid}/bookings/${id}`;
  }

  function userBookingIndexEntry(barber, id, createdAt) {
    return {
      barber,
      reservationId: id,
      createdAt: Number(createdAt) || Date.now()
    };
  }

  async function saveUserBookingIndex(db, uid, barber, id, createdAt, phoneHash = '') {
    // update() y no set(): conserva el phoneHash que vincula las citas agendadas por James.
    await db.ref(userBookingIndexPath(uid, id)).update({
      ...userBookingIndexEntry(barber, id, createdAt),
      ...(phoneHash ? { phoneHash } : {})
    });
  }

  function loadDailyLoad(data, barber) {
    return Object.values(data.publicReservations || {}).reduce((minutes, reservation) => {
      if (!reservation || normalizedBarber(reservation.barbero) !== barber ||
          !activeReservation(reservation)) return minutes;
      return minutes + (Number(reservation.duracionMinutos) ||
        publicReservationDuration(reservation));
    }, 0);
  }

  async function createReservation(db, auth, payload) {
    const user = await ensureAuthenticated(auth);
    await refreshServiceCatalog(db, true);
    const requestedBarber = String(payload.barber || payload.barbero || 'auto').toLowerCase();
    if (!['auto', 'james', 'alberto'].includes(requestedBarber)) {
      throw fail('La solicitud de profesional no es válida.', 'INVALID_BARBER');
    }
    const forcedBarber = requestedBarber === 'auto' ? '' : normalizedBarber(requestedBarber);
    const date = validateDate(payload.date || payload.fecha);
    const time = validateTime(payload.time || payload.hora);
    const promotion = normalizePromotion(payload.promotion || payload.promocion);
    const services = normalizeServices(payload.services || payload.servicios, forcedBarber || 'James', promotion);
    validatePromotionEligibility(promotion, services);
    const name = cleanText(payload.name || payload.nombre, 120);
    if (name.length < 2) throw fail('Ingresa tu nombre completo.', 'INVALID_NAME');
    const phone = normalizePhone(payload.phone || payload.telefono);
    if (payload.acceptsWhatsapp !== false && payload.acepta_contacto_whatsapp !== false &&
        payload.acceptsWhatsapp !== true && payload.acepta_contacto_whatsapp !== true) {
      throw fail('Confirma si aceptas que te contactemos por WhatsApp.', 'WHATSAPP_CONSENT');
    }
    if (payload.productId) throw fail('Por ahora los productos se pagan en el local; puedes reservar igual sin agregarlos a la cita.', 'PRODUCT_LOCAL_ONLY');
    const proposedRequestId = String(payload.reservationId || payload.requestId || createReservationId(db, forcedBarber || 'James'));
    if (!/^[A-Za-z0-9_-]{8,128}$/.test(proposedRequestId)) throw fail('No se pudo validar la reserva pendiente.', 'INVALID_REQUEST_ID');
    const acceptsWhatsapp = payload.acceptsWhatsapp === true || payload.acepta_contacto_whatsapp === true;
    const fingerprint = reservationIntentFingerprint(
      user.uid,
      requestedBarber,
      date,
      time,
      name,
      phone,
      services,
      promotion,
      acceptsWhatsapp
    );
    const pendingRequest = readPendingReservationIntent(user.uid);
    if (pendingRequest && pendingRequest.fingerprint !== fingerprint) {
      throw fail(
        'Hay una solicitud anterior cuyo resultado aún se está verificando. Vuelve a intentar con los mismos datos o contacta al local antes de hacer otra reserva.',
        'RESERVATION_PENDING_UNCERTAIN'
      );
    }
    const requestId = pendingRequest ? pendingRequest.reservationId : proposedRequestId;
    const existingRecords = await Promise.all(['James', 'Alberto'].map(async barber => {
      try {
        return { barber, reservation: await readSingleReservation(db, barber, requestId) };
      } catch (error) {
        if (isPermissionDeniedError(error)) return { barber, reservation: null };
        throw error;
      }
    }));
    const existingRecord = existingRecords.find(item =>
    reservationMatchesRequest(item.reservation, user.uid, requestId)
    );
    if (existingRecord) {
    const existing = existingRecord.reservation;
    if (!activeReservation(existing)) {
      clearPendingReservationIntent(user.uid, requestId);
      throw fail('Esta solicitud ya fue cancelada. Inicia una reserva nueva para elegir otro horario.', 'REQUEST_ALREADY_CANCELLED');
    }
    if (!reservationMatchesPayload(
      existing, payload, existingRecord.barber, date, time, name, phone, services, promotion
    )) {
      throw fail('Ya existe una reserva con esta solicitud, pero los datos no coinciden. Revisa “Mis reservas” antes de intentar otra vez.', 'REQUEST_ALREADY_BOOKED');
    }
    savePendingReservationIntent(user.uid, requestId, fingerprint);
    try {
      await completeSavedReservation(db, existing, existingRecord.barber, requestId, user.uid);
      await saveUserBookingIndex(
        db, user.uid, existingRecord.barber, requestId, existing.createdAt
      );
    } catch (error) {
      const recoveryError = fail(
        'Encontramos la reserva guardada, pero falta completar su verificación. No reserves otra vez; reintenta con los mismos datos o contacta al local.',
        'RESERVATION_RECOVERY'
      );
      recoveryError.cause = error;
      throw recoveryError;
    }
      clearPendingReservationIntent(user.uid, requestId);
      return {
        reservationId: requestId,
        barber: existing.barbero,
        date: existing.fecha,
        time: existing.hora,
        name: existing.nombre,
        services: services.map(service => service.name),
        total: services.reduce((sum, service) => sum + service.price, 0),
        promotion: existing.promocion || null,
        recovered: true
      };
    }

    validateNewServiceSelection(services);
    if (promotion && !promotionWindowIsOpen()) {
      throw fail('Este beneficio se puede reservar entre el 11 y el 25 de diciembre de 2026.', 'PROMOTION_CLOSED');
    }
    let promoClaim = null;
    let keepPromoClaim = false;
    try {
    if (promotion) promoClaim = await claimPromotion(db, user, phone, promotion, requestId);
    savePendingReservationIntent(user.uid, requestId, fingerprint);
    invalidateAvailabilityCache(db); // tras un intento fallido la lista se vuelve a leer
    const data = await loadDayData(db, date, { forceRefresh: true, auth });
    let candidates;
    if (forcedBarber) {
      candidates = [forcedBarber];
    } else {
      candidates = ['James', 'Alberto']
        .filter(barber => scheduledTimes(data, barber, duration).includes(time))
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
      let occupancyClaimed = false;
      let saved = false;
      let keepLocks = false;
      const path = `${reservationPath(barber)}/${requestId}`;
      const ref = db.ref(path);
      try {
        const available = getAvailableHours(data, barber, services, null, { ignoreRequestId: requestId });
        if (!available.includes(time)) {
          failures.push(fail('Ese horario ya no está disponible para ese profesional.', 'SLOT_LOCKED'));
          continue;
        }
        const keys = POLICY.slotLockKeys(date, barber, time, duration);
        acquired = await acquireLocks(db, barber, date, keys, requestId, user.uid);
        await claimReservationOccupancy(db, barber, date, time, requestId, user.uid);
        occupancyClaimed = true;
        const checked = await getAvailability(db, date, services.map(service => service.name), {
          barber,
          ignoreRequestId: requestId,
          promotion,
          forceRefresh: true
        });
        if (!checked.availableHours.includes(time)) {
          throw fail('Ese horario acaba de ocuparse. Elige otra hora.', 'SLOT_LOCKED');
        }
        let { reservation, total } = reservationPayload(
          barber, date, time, name, phone, services, duration, keys, user.uid, requestId, payload
        );
        try {
          await db.ref().update({
            [path]: reservation,
            [userBookingIndexPath(user.uid, requestId)]: userBookingIndexEntry(
              barber, requestId, reservation.createdAt
            )
          });
          saved = true;
        } catch (writeError) {
          const verification = await ref.once('value').catch(() => null);
          const stored = verification && verification.val();
          if (reservationMatchesRequest(stored, user.uid, requestId) &&
              reservationMatchesPayload(stored, payload, barber, date, time, name, phone, services, promotion)) {
            reservation = stored;
            saved = true;
          } else {
            if (isPermissionDeniedError(writeError)) {
              await releaseTemporaryLocks(db, barber, date, acquired, requestId, user.uid);
              acquired = [];
              throw writeError;
            } else {
              keepLocks = true;
              throw fail(
                'Firebase no confirmó si guardó la reserva. No hagas otra reserva con datos distintos; vuelve a intentar con los mismos datos o contacta al local para verificarla.',
                'RESERVATION_UNCERTAIN'
              );
            }
          }
        }
        invalidateAvailabilityCache(db);
        try {
          await completeSavedReservation(db, reservation, barber, requestId, user.uid);
        } catch (lockError) {
          console.error('La reserva quedó guardada, pero un bloqueo necesita revisión:', lockError);
          throw fail('La reserva se guardó, pero no se pudo confirmar su bloqueo. No vuelvas a reservar; espera un momento y vuelve a intentar o contacta al local.', 'LOCK_FINALIZE');
        }
        if (promoClaim) {
          keepPromoClaim = true;
          try {
            await finalizePromotionClaim(promoClaim, promotion, requestId);
          } catch (claimError) {
            console.error('La reserva quedó guardada, pero no se pudo finalizar el registro del beneficio:', claimError);
            throw fail('Tu reserva quedó guardada con el regalo, pero el registro de uso necesita revisión. No repitas la reserva; revisa Mis reservas o contacta al local.', 'PROMOTION_FINALIZE');
          }
        }
        clearPendingReservationIntent(user.uid, requestId);
        return {
          reservationId: requestId,
          barber,
          date,
          time,
          name,
          services: services.map(service => service.name),
          total,
          promotion: reservation.promocion || null
        };
      } catch (error) {
        if (!saved && !keepLocks) await releaseTemporaryLocks(db, barber, date, acquired, requestId, user.uid);
        if (!saved && occupancyClaimed) {
          await releaseReservationOccupancy(db, barber, date, time, requestId, user.uid);
        }
        if (error && error.code === 'SLOT_LOCKED') {
          failures.push(error);
          continue;
        }
        throw error;
      }
    }
    throw failures[failures.length - 1] || fail('Ese horario acaba de ocuparse. Elige otra hora.', 'SLOT_LOCKED');
    } catch (error) {
      const errorCode = String(error && error.code || '');
      let keepPendingRequest = [
        'RESERVATION_UNCERTAIN',
        'LOCK_FINALIZE',
        'PROMOTION_FINALIZE',
        'PROMOTION_RELEASE_FAILED',
        'RESERVATION_RECOVERY'
      ].includes(errorCode);
      const keepPromotionClaim = [
        'RESERVATION_UNCERTAIN',
        'LOCK_FINALIZE',
        'PROMOTION_FINALIZE'
      ].includes(errorCode);
      let promotionReleaseError = null;
      if (promoClaim && !keepPromoClaim &&
          !keepPromotionClaim) {
        try {
          await releasePromotionClaim(promoClaim);
        } catch (releaseError) {
          console.error('No se pudo liberar el beneficio tras fallar la reserva:', releaseError);
          keepPendingRequest = true;
          promotionReleaseError = fail('No se confirmó la reserva y el bloqueo del beneficio no pudo liberarse. No intentes reservarlo otra vez; contacta al local para recuperarlo.', 'PROMOTION_RELEASE_FAILED');
          promotionReleaseError.cause = releaseError;
        }
      } else if (promoClaim && keepPromotionClaim) {
        keepPromoClaim = true;
      }
      if (!keepPendingRequest) clearPendingReservationIntent(user.uid, requestId);
      if (promotionReleaseError) throw promotionReleaseError;
      throw error;
    }
  }

  // Verifica referencias ya resueltas (por UID o por contacto) aplicando el
  // filtro de propiedad indicado. No consulta el índice del UID salvo que
  // withUserIndex sea true.
  async function resolveReservations(
    db, user, entries, isOwnReservation, withUserIndex, includeCancelled = false
  ) {
    const unique = new Map();
    const remember = (idValue, barberValue, reservation = null) => {
      const id = String(idValue || '');
      const barber = normalizedBarber(barberValue);
      if (!/^[A-Za-z0-9_-]{8,128}$/.test(id)) return;
      const key = `${barber}:${id}`;
      const previous = unique.get(key);
      unique.set(key, { id, barber, reservation: reservation || (previous && previous.reservation) || null });
    };
    (entries || []).forEach(entry => {
      const id = String(entry && (entry.reservationId || entry.reservaId) || '');
      remember(id, entry && (entry.barber || entry.barbero), entry && entry.reservation);
    });

    if (withUserIndex) {
      const indexSnapshot = await db.ref(`users/${user.uid}/bookings`).once('value');
      const index = indexSnapshot.val() || {};
      Object.entries(index).forEach(([id, entry]) => {
        remember(id, entry && (entry.barber || entry.barbero));
      });
    }

    const results = await Promise.all([...unique.values()].map(async ({ id, barber, reservation: queriedReservation }) => {
      try {
        const reservation = queriedReservation || await readSingleReservation(db, barber, id);
        if (!isOwnReservation(reservation, id, barber)) {
          return { status: 'stale', id, barber };
        }
        const cancelled = Boolean(reservation &&
          ['cancelada', 'cancelado'].includes(String(reservation.estado || '').toLowerCase()));
        if (!reservation || (!activeReservation(reservation) && !(includeCancelled && cancelled))) {
          return { status: 'stale', id, barber };
        }
        if (reservation.barbero && normalizedBarber(reservation.barbero) !== barber) {
          return { status: 'stale', id, barber };
        }
        return {
          status: cancelled ? 'cancelled' : 'active',
          reservation: {
            ...reservation,
            id,
            reservationId: id,
            barber,
            reservationStatus: cancelled ? 'cancelled' : 'active'
          }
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
      .filter(result => result.status === 'active' || result.status === 'cancelled')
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

  async function listMine(db, auth, localEntries) {
    const user = await ensureAuthenticated(auth);
    // Las reservas que agendó James (origen admin_james) llegan aquí solo si las reglas
    // dejaron leerlas (índice propio vinculado por WhatsApp), así que se aceptan como propias.
    const migratedSnapshot = await db.ref(`users/${user.uid}/migratedReservations`).once('value');
    const migratedReservations = migratedSnapshot.val() || {};
    const migratedKeys = new Set();
    const migratedEntries = Object.entries(migratedReservations).map(([id, entry]) => {
      const barber = normalizedBarber(entry && entry.barber);
      if (!entry || !entry.reservation || !['James', 'Alberto'].includes(barber)) return null;
      migratedKeys.add(`${barber}:${id}`);
      return {
        reservationId: id,
        barber,
        reservation: entry.reservation
      };
    }).filter(Boolean);
    const ownUid = (reservation, id, barber) => Boolean(reservation &&
      ((reservation.ownerUid === user.uid &&
        (!reservation.userId || reservation.userId === user.uid)) ||
        reservation.origen === STAFF_SOURCE ||
        migratedKeys.has(`${barber}:${id}`)));
    const indexEntries = [];
    await Promise.all(['James', 'Alberto'].map(async barber => {
      let query = db.ref(reservationPath(barber));
      if (typeof query.orderByChild === 'function') {
        query = query.orderByChild('ownerUid').equalTo(user.uid);
      }
      const snapshot = await query.once('value');
      Object.entries(snapshot.val() || {}).forEach(([id, reservation]) => {
        if (ownUid(reservation)) indexEntries.push({ reservationId: id, barber, reservation });
      });
    }));
    await Promise.all([
      ['reservas_archivadas', 'James'],
      ['reservas_archivadas_alberto', 'Alberto']
    ].map(async ([path, barber]) => {
      const snapshot = await db.ref(path).orderByChild('ownerUid').equalTo(user.uid).once('value');
      Object.entries(snapshot.val() || {}).forEach(([id, reservation]) => {
        if (ownUid(reservation, id, barber)) {
          indexEntries.push({ reservationId: id, barber, reservation });
        }
      });
    }));
    return resolveReservations(
      db,
      user,
      // Las copias antiguas (migratedEntries) van antes: si existe la reserva real, esa es la que manda.
      [...(localEntries || []), ...migratedEntries, ...indexEntries],
      ownUid,
      true,
      true
    );
  }

  // Recupera reservas por el WhatsApp o el clienteId con el que se hicieron,
  // aunque la sesión actual (Google, invitado en otro dispositivo) no las tenga
  // en su índice. Los datos privados siguen protegidos por las reglas: aquí solo
  // se devuelven las reservas activas que cumplan el mismo filtro de propiedad
  // que usa Mis Reservas (titular con nombre relacionado o clienteId propio).
  async function listMineByContact(db, auth, options = {}) {
    const user = await ensureAuthenticated(auth);
    // Referencias guardadas en este dispositivo: siempre se suman, nunca se pierden.
    const localEntries = (options.localEntries || [])
      .map(entry => ({ reservationId: entry && (entry.reservationId || entry.reservaId), barber: entry && (entry.barber || entry.barbero) }))
      .filter(entry => entry.reservationId);
    const phone = String(options.phone || '').replace(/\D/g, '');
    const ownerName = normalizeText(options.name || '');
    const ownClienteIds = new Set(
      (options.clienteIds || []).map(id => String(id || '')).filter(Boolean)
    );
    if (!/^569\d{8}$/.test(phone) && !ownClienteIds.size) return listMine(db, auth, localEntries);
    const namesRelated = (left, right) => {
      const a = normalizeText(left).split(' ').filter(Boolean);
      const b = normalizeText(right).split(' ').filter(Boolean);
      if (!a.length || !b.length) return false;
      const [short, long] = a.length <= b.length ? [a, b] : [b, a];
      return short.every(word => long.includes(word));
    };
    const held = (reservation) => {
      if (!reservation || !activeReservation(reservation)) return false;
      if (reservation.origen === STAFF_SOURCE &&
          /^569\d{8}$/.test(phone) &&
          String(reservation.telefono || '').replace(/\D/g, '') === phone) return true;
      if (reservation.clienteId && ownClienteIds.has(String(reservation.clienteId))) return true;
      return Boolean(ownerName) && namesRelated(reservation.nombre, ownerName);
    };
    const entries = new Map(localEntries.map(entry =>
      [`${normalizedBarber(entry.barber)}:${entry.reservationId}`, entry]
    ));
    // Citas que James agendó con este WhatsApp: se vinculan solas a esta sesión.
    if (/^569\d{8}$/.test(phone)) {
      const staffEntries = await claimStaffReservations(db, user, phone);
      staffEntries.forEach(entry => {
        entries.set(`${normalizedBarber(entry.barber)}:${entry.reservationId}`, entry);
      });
    }
    for (const barber of ['James', 'Alberto']) {
      let query = db.ref(reservationPath(barber));
      try {
        if (typeof query.orderByChild === 'function') {
          query = query.orderByChild('telefono').equalTo(phone);
        }
        const snapshot = await query.once('value');
        Object.entries(snapshot.val() || {}).forEach(([id, reservation]) => {
          if (held(reservation)) entries.set(`${barber}:${id}`, { reservationId: id, barber, reservation });
        });
      } catch (error) {
        if (!isPermissionDeniedError(error)) throw error;
      }
    }
    // Cuenta ya lista (Google): su propia reserva; invitado que aún no la registró:
    // la que se acaba de crear en este flujo. Otra persona con el mismo WhatsApp,
    // con otro clienteId/nombre, queda fuera.
    const userIds = new Set(options.uids || []);
    const isOwnReservation = (reservation) => Boolean(reservation &&
      (held(reservation) ||
        (userIds.size && userIds.has(String(reservation.ownerUid || ''))) ||
        (reservation.ownerUid === user.uid &&
          (!reservation.userId || reservation.userId === user.uid))));
    return resolveReservations(db, user, [...entries.values()], isOwnReservation, false);
  }

  async function cancelReservation(db, auth, barberValue, reservationId, staff = false, reason = '') {
    const user = staff ? await ensureStaffSession(auth) : await ensureAuthenticated(auth);
    const barber = normalizedBarber(barberValue);
    const email = String(user.email || '').toLowerCase();
    const isOwner = ['james@palmacodes.cl', 'palmacodes@palmacodes.cl'].includes(email);
    const isAlberto = user.uid === 'F73qJEUW4iOdpld7FsG1tfYYO4i1' &&
      email === 'alberto@barberiajames.cl';
    if (staff && !(isOwner || (isAlberto && barber === 'Alberto'))) {
      throw fail('Esta cuenta no puede cancelar reservas desde el panel.', 'PERMISSION_DENIED');
    }
    const cancellationReason = cleanText(reason, 200);
    if (staff && cancellationReason.length < 3) {
      throw fail('Escribe un motivo breve para cancelar la reserva.', 'CANCELLATION_REASON_REQUIRED');
    }
    const id = String(reservationId || '');
    if (!/^[A-Za-z0-9_-]{8,128}$/.test(id)) throw fail('El identificador de reserva no es válido.', 'INVALID_RESERVATION_ID');
    const ref = db.ref(`${reservationPath(barber)}/${id}`);
    const reservation = await readSingleReservation(db, barber, id);
    if (!reservation || !activeReservation(reservation)) throw fail('La reserva ya no está activa.', 'RESERVATION_MISSING');
    if (reservation.barbero && normalizedBarber(reservation.barbero) !== barber) {
      throw fail('La reserva no pertenece a la agenda seleccionada.', 'BARBER_MISMATCH');
    }
    // Las citas que agendó James se autorizan en las reglas (vínculo por WhatsApp).
    if (!staff && reservation.origen !== STAFF_SOURCE && (reservation.ownerUid !== user.uid ||
        (reservation.userId && reservation.userId !== user.uid))) {
      throw fail('Esta reserva no pertenece a la cuenta actual.', 'PERMISSION_DENIED');
    }
    if (barber === 'Alberto' && reservation.barbero !== 'Alberto') {
      throw fail('La reserva no pertenece a la agenda de Alberto.', 'BARBER_MISMATCH');
    }
    // Las reglas de Realtime Database también exigen la UID dueña para cancelar.
    const cancelledAt = Date.now();
    const updates = {
      estado: 'cancelada',
      archivedAt: cancelledAt,
      archiveReason: staff
        ? isAlberto ? 'cancelada_por_alberto' : 'cancelada_por_james'
        : 'cancelada_por_cliente',
      ...(staff ? { cancellationReason } : {}),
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
    try {
      await db.ref(reservationOccupancyPath(barber, reservation.fecha, reservation.hora)).remove();
    } catch (error) {
      console.error('No se pudo retirar la ocupación pública de la reserva cancelada:', error);
      throw fail(
        'La reserva quedó cancelada, pero su horario público sigue ocupado. Avísale al administrador para liberar el horario.',
        'CANCEL_OCCUPANCY_CLEANUP'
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
          (current.ownerUid === (reservation.ownerUid || user.uid) && current.requestId === id))
          ? null
          : current || null
      )
    ));
    if (cleanup.some(result => !result.committed)) {
      throw fail('La reserva quedó cancelada, pero parte de su horario sigue bloqueado. Avísale al administrador para liberarlo.', 'CANCEL_LOCK_CLEANUP');
    }
    invalidateAvailabilityCache(db);
    return { ok: true, reservationId: id, barber };
  }

  async function rescheduleReservation(db, auth, barberValue, reservationId, dateValue, timeValue) {
    const user = await ensureStaffSession(auth);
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
    // El extra de regalo (p. ej. "Lavado + masaje capilar") se interpreta con el mismo
    // analizador de servicios y conserva su promoción al validar la disponibilidad.
    const savedServices = parseReservationServices(reservation.servicios) ||
      String(reservation.servicios || '').split(' + ');
    const savedPromotion = reservation.promocion &&
      (reservation.promocion.codigo || reservation.promocion.code) === PROMOTION.code
      ? reservation.promocion
      : null;
    const services = normalizeServices(savedServices, barber, normalizePromotion(savedPromotion));
    const duration = Number(reservation.duracionMinutos || reservation.duracion) || serviceDuration(services);
    const check = await getAvailability(db, date, services.map(service => service.name), {
      barber,
      exceptId: id,
      product: reservation.producto || null,
      promotion: savedPromotion,
      allowExistingServiceCombo: true,
      forceRefresh: true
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
    let occupancyClaimed = false;
    let reservationUpdated = false;
    try {
      await claimReservationOccupancy(db, barber, date, time, id, user.uid);
      occupancyClaimed = true;
      const latest = await getAvailability(db, date, services.map(service => service.name), {
        barber,
        exceptId: id,
        ignoreRequestId: requestId,
        product: reservation.producto || null,
        promotion: savedPromotion,
        allowExistingServiceCombo: true,
        forceRefresh: true
      });
      if (!latest.availableHours.includes(time)) throw fail('El horario se ocupó mientras reprogramabas.', 'SLOT_LOCKED');
      try {
        const rescheduledAt = Date.now();
        await ref.update({
          fecha: date,
          hora: time,
          slotLockKeys: newKeys,
          requestId,
          updatedAt: rescheduledAt,
          rescheduledAt,
          recordatorioEnviado: false,
          recordatorioEstado: 'sin_enviar',
          recordatorioEnviadoAt: null,
          recordatorioPendienteAt: null
        });
        reservationUpdated = true;
      } catch (writeError) {
        const verification = await ref.once('value').catch(() => null);
        const updated = verification && verification.val();
        if (!updated || updated.fecha !== date || String(updated.hora || '').slice(0, 5) !== time ||
            updated.requestId !== requestId) throw writeError;
        reservationUpdated = true;
      }
      invalidateAvailabilityCache(db);
      await finalizeLocks(db, barber, date, newKeys, requestId, id, user.uid);
      await finalizeReservationOccupancy(db, barber, date, time, id, user.uid);
      await db.ref(publicReservationPath(date, id)).set(publicReservationPayload({
        ...reservation,
        fecha: date,
        hora: time,
        slotLockKeys: newKeys,
        recordatorioEnviado: false,
        recordatorioEstado: 'sin_enviar',
        recordatorioEnviadoAt: null,
        recordatorioPendienteAt: null
      }));
      if (date !== reservation.fecha) {
        await db.ref(publicReservationPath(reservation.fecha, id)).remove();
      }
      if (date !== reservation.fecha || String(reservation.hora || '').slice(0, 5) !== time) {
        await db.ref(reservationOccupancyPath(barber, reservation.fecha, reservation.hora)).remove();
      }
      if (date !== reservation.fecha || oldKeys.some(key => !newKeys.includes(key))) {
        await Promise.all(oldKeys.filter(key => date !== reservation.fecha || !newKeys.includes(key)).map(async key => {
          const oldRef = db.ref(`${lockPath(barber)}/${reservation.fecha}/${key}`);
          // La primera llamada de transaction() puede recibir null aunque el bloqueo exista.
          const cached = (await oldRef.once('value')).val();
          return oldRef.transaction(current => {
            const lock = current || cached;
            return lock && ((lock.reservationId || lock.reservaId) === id ||
              (lock.ownerUid === user.uid && lock.requestId === id))
              ? null
              : undefined;
          });
        }));
      }
      return { ok: true, reservationId: id, barber, date, time };
    } catch (error) {
      if (!reservationUpdated) {
        await releaseTemporaryLocks(db, barber, date, acquired, requestId, user.uid);
        if (occupancyClaimed) {
          await releaseReservationOccupancy(db, barber, date, time, id, user.uid);
        }
      }
      throw error;
    }
  }

  // ─────────────────────────────────────────────────────────────────────────────
  // Reservas agendadas por James desde el panel (origen 'admin_james').
  // La reserva se vincula al cliente por su WhatsApp:
  //  1) si ya existe un perfil /clientes con ese teléfono, la reserva queda a nombre de la sesión
  //     de ese perfil (invitado o Google) y aparece en "Mis reservas" como si la hubiera hecho él;
  //  2) además se publica un índice citas_staff/{hash del teléfono}/{id} sin datos personales,
  //     para que cualquier dispositivo/sesión del cliente la reclame al identificarse con su WhatsApp.
  // ─────────────────────────────────────────────────────────────────────────────
  async function findClientProfileByPhone(db, phone) {
    const variants = [phone, `+${phone}`, phone.slice(2)];
    let best = null;
    for (const variant of variants) {
      try {
        const snapshot = await db.ref('clientes').orderByChild('telefono').equalTo(variant).once('value');
        snapshot.forEach(child => {
          const profile = child.val();
          if (!profile || typeof profile !== 'object') return;
          const candidate = {
            id: String(child.key || ''),
            uid: String(profile.clienteUid || ''),
            name: cleanText(profile.nombreDisplay, 120),
            last: Number(profile.ultimaActividad) || 0
          };
          if (!/^[A-Za-z0-9_-]{1,256}$/.test(candidate.id)) return;
          if (!best || candidate.last > best.last) best = candidate;
        });
      } catch (error) {
        console.warn('No se pudo buscar el perfil del cliente por WhatsApp:', error);
      }
      if (best) break;
    }
    return best;
  }

  async function claimStaffReservations(db, user, phone) {
    const found = [];
    try {
      const phoneHash = await hashPhone(phone);
      const snapshot = await db.ref(`citas_staff/${phoneHash}`).once('value');
      const today = chileDateTime().date;
      for (const [id, entry] of Object.entries(snapshot.val() || {})) {
        if (!entry || !/^[A-Za-z0-9_-]{8,128}$/.test(id)) continue;
        if (String(entry.fecha || '') < today) continue;
        const barber = normalizedBarber(entry.barber);
        found.push({ reservationId: id, barber });
        try {
          await saveUserBookingIndex(db, user.uid, barber, id, entry.creadaAt, phoneHash);
        } catch (error) {
          if (!isPermissionDeniedError(error)) console.warn('No se pudo guardar el vínculo de la cita agendada:', error);
        }
      }
    } catch (error) {
      if (!isPermissionDeniedError(error)) console.info('No se pudieron buscar citas agendadas por el local:', error && error.message);
    }
    return found;
  }

  async function createStaffReservation(db, auth, payload) {
    const user = await ensureStaffSession(auth);
    await refreshServiceCatalog(db, true);
    const email = String(user.email || '').toLowerCase();
    const isOwner = STAFF_OWNER_EMAILS.includes(email);
    const isAlberto = user.uid === ALBERTO_UID && email === ALBERTO_EMAIL;
    if (!isOwner && !isAlberto) {
      throw fail('Esta cuenta no puede agendar clientes desde el panel.', 'PERMISSION_DENIED');
    }
    const barber = normalizedBarber(payload.barber || payload.barbero || 'James');
    if (isAlberto && barber !== 'Alberto') {
      throw fail('Alberto solo puede agendar reservas para Alberto.', 'PERMISSION_DENIED');
    }
    const date = validateDate(payload.date || payload.fecha);
    const time = validateTime(payload.time || payload.hora);
    const services = validateNewServiceSelection(
      normalizeServices(payload.services || payload.servicios, barber, null)
    );
    const name = cleanText(payload.name || payload.nombre, 120);
    if (name.length < 2) throw fail('Ingresa el nombre del cliente.', 'INVALID_NAME');
    let phone = normalizeOptionalPhone(payload.phone || payload.telefono);
    const note = cleanText(payload.note || payload.nota, 500);
    const acceptsWhatsapp = payload.acceptsWhatsapp === true;
    const selectedClientId = cleanText(payload.clienteId || payload.clientProfileId, 80);
    const id = createReservationId(db, barber);
    const duration = serviceDuration(services, null);
    const path = `${reservationPath(barber)}/${id}`;

    const data = await loadDayData(db, date, { forceRefresh: true });
    if (!getAvailableHours(data, barber, services, null, {}).includes(time)) {
      throw fail(`Ese horario no está disponible para ${barber} (cerrado, ocupado o fuera de su horario).`, 'SLOT_UNAVAILABLE');
    }

    const keys = POLICY.slotLockKeys(date, barber, time, duration);
    let acquired = [];
    let occupancyClaimed = false;
    let saved = false;
    let reservation;
    let link = null;
    try {
      acquired = await acquireLocks(db, barber, date, keys, id, user.uid);
      await claimReservationOccupancy(db, barber, date, time, id, user.uid);
      occupancyClaimed = true;
      const recheck = await loadDayData(db, date, { forceRefresh: true });
      if (!getAvailableHours(recheck, barber, services, null, { ignoreRequestId: id }).includes(time)) {
        throw fail('Ese horario acaba de ocuparse. Elige otra hora.', 'SLOT_LOCKED');
      }
      link = phone
        ? await findClientProfileByPhone(db, phone)
        : selectedClientId
          ? await db.ref(`clientes/${selectedClientId}`).once('value').then(snapshot => {
              const profile = snapshot.val();
              if (!profile) return null;
              return {
                id: selectedClientId,
                name: cleanText(profile.nombreDisplay || profile.nombre, 120),
                uid: cleanText(profile.clienteUid || profile.ownerUid, 128),
                phone: normalizeOptionalPhone(profile.telefono)
              };
            })
          : null;
      if (!phone && link && link.phone) phone = link.phone;
      ({ reservation } = reservationPayload(
        barber, date, time, name, phone, services, duration, keys, user.uid, id,
        { acceptsWhatsapp, clienteId: link && !link.id.startsWith('local_') ? link.id : '' }
      ));
      reservation.origen = STAFF_SOURCE;
      reservation.creadaPor = email;
      reservation.creadaPorRol = isAlberto ? 'alberto' : 'james';
      if (barber === 'James') reservation.agendadaPorJames = true;
      if (note) reservation.notaAdmin = note;
      if (barber === 'James' && link && link.uid) {
        reservation.ownerUid = link.uid;
        reservation.userId = link.uid;
        reservation.vinculo = 'perfil';
      } else {
        reservation.ownerUid = user.uid;
        reservation.userId = user.uid;
        reservation.vinculo = 'pendiente_whatsapp';
      }
      await db.ref(path).set(reservation);
      saved = true;
    } catch (error) {
      if (!saved) {
        try { await releaseTemporaryLocks(db, barber, date, acquired, id, user.uid); }
        catch (releaseError) { console.warn('No se pudieron liberar los bloqueos temporales:', releaseError); }
        if (occupancyClaimed) {
          try { await releaseReservationOccupancy(db, barber, date, time, id, user.uid); }
          catch (releaseError) { console.warn('No se pudo liberar la ocupación temporal:', releaseError); }
        }
      }
      throw error;
    }
    invalidateAvailabilityCache(db);
    try {
      await completeSavedReservation(db, reservation, barber, id, user.uid);
    } catch (lockError) {
      console.error('La reserva quedó guardada, pero un bloqueo necesita revisión:', lockError);
      throw fail('La reserva se guardó, pero no se pudo confirmar su bloqueo. No la vuelvas a crear; revisa el calendario.', 'LOCK_FINALIZE');
    }

    // Vínculos con el cliente: mejor esfuerzo, la reserva ya quedó guardada.
    const warnings = [];
    try {
      if (phone) {
        const phoneHash = await hashPhone(phone);
        await db.ref(`citas_staff/${phoneHash}/${id}`).set({
          barber,
          fecha: date,
          creadaAt: reservation.createdAt
        });
      }
    } catch (error) {
      console.warn('No se pudo publicar el vínculo por WhatsApp:', error);
      warnings.push('No se pudo publicar el vínculo por WhatsApp (revisa las reglas de Firebase: citas_staff).');
    }
    if (link && link.uid) {
      try {
        await saveUserBookingIndex(db, link.uid, barber, id, reservation.createdAt);
      } catch (error) {
        console.warn('No se pudo guardar el índice en el perfil del cliente:', error);
        warnings.push('No se pudo añadir la cita al índice del cliente; se vinculará cuando abra la agenda.');
      }
    }
    return {
      reservationId: id,
      barber,
      date,
      time,
      name,
      phone,
      services: services.map(service => service.name),
      total: services.reduce((sum, service) => sum + service.price, 0),
      linked: Boolean(link && link.uid),
      linkedName: link ? link.name : '',
      warnings
    };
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
    return {
      date,
      reservations: Object.entries(data.publicReservations || {})
        .filter(([id, item]) => item && publicViewIsLive(data, id, item))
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

  if (root.document && typeof root.document.addEventListener === 'function') {
    root.document.addEventListener('visibilitychange', () => {
      if (root.document.visibilityState === 'visible') {
        invalidateAvailabilityCache(null, false);
      }
    });
  }

  root.JBBookingClient = Object.freeze({
    SERVICES,
    acquireLocks,
    getServiceCatalog,
    refreshServiceCatalog,
    reservationDuration,
    cancelReservation,
    claimPromotionForSelection,
    claimStaffReservations,
    createReservation,
    createStaffReservation,
    createReservationId,
    ensureAuthenticated,
    ensureStaffSession,
    invalidateAvailabilityCache,
    getReservationTotal,
    sumReservationTotals,
    getAvailability,
    getScheduleForDate,
    getPromotionAvailability,
    isBusinessOpenNow,
    isWithinSchedule,
    loadPublicProducts,
    listMine,
    listMineByContact,
    normalizeServices,
    parseReservationServices,
    getCanonicalServiceName: canonicalServiceName,
    releasePromotionClaim,
    rescheduleReservation,
    validateDate
  });
})(typeof globalThis === 'object' ? globalThis : this);