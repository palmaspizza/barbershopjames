(function (root, factory) {
  const policy = factory();
  if (typeof module === 'object' && module.exports) module.exports = policy;
  root.JBBookingPolicy = policy;
})(typeof globalThis === 'object' ? globalThis : this, function () {
  const SLOT_MINUTES = 15;
  const ALBERTO_SERVICE_DENY = /lavado|global|color|visos?|rizos|ondulaciones|permanente/;
  const ALBERTO_SERVICE_ALLOW = /\b(corte|barba)\b/;

  function normalizeText(value) {
    return String(value || '')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLocaleLowerCase('es-CL')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function normalizeBarber(value) {
    return normalizeText(value) === 'alberto' ? 'alberto' : 'james';
  }

  function isAlbertoServiceAllowed(value) {
    const name = normalizeText(value);
    return !ALBERTO_SERVICE_DENY.test(name) && ALBERTO_SERVICE_ALLOW.test(name);
  }

  function parseTime(value) {
    const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(String(value || '').slice(0, 5));
    return match ? Number(match[1]) * 60 + Number(match[2]) : null;
  }

  function toDateUtc(date) {
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(date || ''));
    if (!match) return null;
    const value = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]), 12));
    return value.toISOString().slice(0, 10) === date ? value : null;
  }

  function interval(date, time, durationMinutes, bufferMinutes) {
    const start = parseTime(time);
    const validDate = toDateUtc(date);
    const duration = Number(durationMinutes);
    const buffer = Number(bufferMinutes) || 0;
    if (!validDate || start === null || !Number.isFinite(duration) || duration <= 0 ||
        !Number.isFinite(buffer) || buffer < 0) return null;
    return { date, start, end: start + duration + buffer };
  }

  function occupiedDuration(durationMinutes) {
    const duration = Number(durationMinutes);
    if (!Number.isFinite(duration) || duration <= 0) return 0;
    // Minutos de gracia: hasta 10 sobre la hora o media hora se perdonan;
    // si se pasa por más, se bloquea hasta la siguiente media hora.
    const extra = duration % 30;
    if (extra === 0) return duration;
    return extra <= 10 && duration > 30 ? duration - extra : duration - extra + 30;
  }

  function occupiedInterval(date, time, durationMinutes, bufferMinutes) {
    return interval(date, time, occupiedDuration(durationMinutes), bufferMinutes);
  }

  function overlaps(left, right) {
    return Boolean(left && right && left.date === right.date &&
      left.start < right.end && right.start < left.end);
  }

  function isReleasedSlotValid(reservation, date, time, durationMinutes = 30) {
    if (!reservation || reservation.archivedAt ||
        /^cancelad/i.test(String(reservation.estado || '')) ||
        String(reservation.fecha || '') !== date ||
        Number(durationMinutes) !== 30) return false;
    const appointmentStart = parseTime(reservation.hora);
    const releaseStart = parseTime(time);
    const appointmentDuration = Number(reservation.duracionMinutos || reservation.duracion);
    if (appointmentStart === null || releaseStart === null ||
        !Number.isFinite(appointmentDuration) || appointmentDuration <= 0 ||
        releaseStart % 30 !== 0 || releaseStart + 30 > 24 * 60) return false;
    return releaseStart >= appointmentStart + appointmentDuration;
  }

  function isAlbertoDateAllowed(date) {
    return Boolean(toDateUtc(date));
  }

  function albertoStartTimes(date, configuredHours) {
    const parsedDate = toDateUtc(date);
    if (!parsedDate) return [];
    const hours = Array.isArray(configuredHours)
      ? configuredHours
      : parsedDate.getUTCDay() === 0
        ? []
        : ['17:00', '18:00', '19:00', '20:00'];
    return [...new Set(hours.map(hour => String(hour || '').slice(0, 5))
      .filter(hour => parseTime(hour) !== null))]
      .sort((left, right) => left.localeCompare(right));
  }

  function isAlbertoSlotAllowed(date, time, durationMinutes, bufferMinutes) {
    const value = interval(date, time, durationMinutes, bufferMinutes);
    return Boolean(value && isAlbertoDateAllowed(date));
  }

  function chileDateAndMinutes(now = new Date()) {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'America/Santiago',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23'
    }).formatToParts(now).reduce((result, part) => {
      if (part.type !== 'literal') result[part.type] = part.value;
      return result;
    }, {});
    return {
      date: `${parts.year}-${parts.month}-${parts.day}`,
      minutes: Number(parts.hour) * 60 + Number(parts.minute)
    };
  }

  function isAlbertoBookingTimeAllowed(date, time, now = new Date()) {
    const start = parseTime(time);
    if (start === null || !toDateUtc(date)) return false;
    const current = chileDateAndMinutes(now);
    if (date < current.date) return false;
    if (date > current.date) return true;
    const leadMinutes = start >= 17 * 60 ? 60 : 6 * 60;
    return start - current.minutes >= leadMinutes;
  }

  function hasReservationConflict(reservations, candidate) {
    const candidateInterval = occupiedInterval(
      candidate.date,
      candidate.time,
      candidate.durationMinutes,
      candidate.bufferMinutes
    );
    if (!candidateInterval) return true;
    return (reservations || []).some(reservation => {
      if (!reservation || normalizeBarber(reservation.barbero) !== normalizeBarber(candidate.barber)) return false;
      const reservationInterval = occupiedInterval(
        reservation.fecha || reservation.date,
        reservation.hora || reservation.time,
        reservation.duracionMinutos || reservation.duracion || 30,
        reservation.bufferMinutos
      );
      return overlaps(candidateInterval, reservationInterval);
    });
  }

  function slotLockKeys(date, barber, time, durationMinutes, bufferMinutes) {
    const value = interval(date, time, occupiedDuration(durationMinutes), bufferMinutes);
    if (!value) throw new Error('Fecha, hora o duración de reserva inválida.');
    const firstSlot = Math.floor(value.start / SLOT_MINUTES) * SLOT_MINUTES;
    const keys = [];
    for (let minute = firstSlot; minute < value.end; minute += SLOT_MINUTES) {
      const hour = String(Math.floor(minute / 60)).padStart(2, '0');
      const remainder = String(minute % 60).padStart(2, '0');
      keys.push(`${normalizeBarber(barber)}_${hour}${remainder}`);
    }
    return keys;
  }

  function parseSlotLockKey(key) {
    const match = /^(james|alberto)_(?:([01]\d|2[0-3])([0-5]\d))$/.exec(String(key || ''));
    return match
      ? { barber: match[1], time: `${match[2]}:${match[3]}` }
      : null;
  }

  function serviceDuration(services, catalog, fallbackMinutes) {
    const text = normalizeText(services);
    if (!text) return Number(fallbackMinutes) || 30;
    let remaining = text;
    let total = 0;
    const ordered = (catalog || [])
      .map(service => ({
        name: normalizeText(service.label || service.nombre),
        duration: Number(service.tiempo) || 0
      }))
      .filter(service => service.name && service.duration > 0)
      .sort((left, right) => right.name.length - left.name.length);
    ordered.forEach(service => {
      if (!remaining.includes(service.name)) return;
      total += service.duration;
      remaining = remaining.replace(service.name, ' ');
    });
    return total || Number(fallbackMinutes) || 30;
  }

  return {
    SLOT_MINUTES,
    albertoStartTimes,
    hasReservationConflict,
    interval,
    isAlbertoDateAllowed,
    isAlbertoBookingTimeAllowed,
    isAlbertoServiceAllowed,
    isAlbertoSlotAllowed,
    isReleasedSlotValid,
    normalizeBarber,
    occupiedDuration,
    occupiedInterval,
    overlaps,
    parseSlotLockKey,
    parseTime,
    serviceDuration,
    slotLockKeys
  };
});
