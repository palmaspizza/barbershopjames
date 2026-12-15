(function (root, factory) {
  const policy = factory();
  if (typeof module === 'object' && module.exports) module.exports = policy;
  root.JBSettlementPolicy = policy;
})(typeof globalThis === 'object' ? globalThis : this, function () {
  const PAYMENT_METHODS = ['efectivo', 'transferencia', 'tarjeta'];
  const DEFAULT_DURATION_MINUTES = 45;
  const MAX_CARD_FEE = 0.2;

  function toMinutes(value) {
    const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(String(value || '').slice(0, 5));
    return match ? Number(match[1]) * 60 + Number(match[2]) : null;
  }

  function isDate(value) {
    return /^\d{4}-\d{2}-\d{2}$/.test(String(value || ''));
  }

  // ¿Ya terminó el servicio (inicio + duración) en la hora actual de Chile?
  function hasEnded(reservation, now) {
    const date = String(reservation && reservation.fecha || '');
    const start = toMinutes(reservation && reservation.hora);
    if (!isDate(date) || start === null || !now || !isDate(now.date)) return false;
    if (date < now.date) return true;
    if (date > now.date) return false;
    const nowMinutes = toMinutes(now.time);
    const duration = Number(reservation.duracionMinutos || reservation.duracion) || DEFAULT_DURATION_MINUTES;
    return nowMinutes !== null && start + duration <= nowMinutes;
  }

  function cardFeeFraction(percent) {
    const value = Number(percent);
    if (!Number.isFinite(value) || value <= 0) return 0;
    return Math.min(value / 100, MAX_CARD_FEE);
  }

  function isCardPayment(reservation) {
    return String(reservation && reservation.medioPago || '').toLowerCase() === 'tarjeta';
  }

  // Saldo entre barberos. Reglas:
  //  - Cuenta un servicio de Alberto desde `desde`, activo, no marcado "no_asistio", y ya
  //    realizado (marcado por la política) o terminado según la hora de Chile.
  //  - Efectivo/transferencia: el dinero lo tiene Alberto -> Alberto debe la parte de James.
  //  - Tarjeta (máquina de James): James debe la parte de Alberto, menos su parte de la comisión.
  //  - Solo los pagos CONFIRMADOS descuentan; los "pagado" quedan como pendientes.
  //  - Si el reparto está desactivado, la política entrega 0 para James y no hay deuda.
  function compute(options) {
    const { reservations, payments, policy, splitEnabled, now, desde } = options;
    const fee = cardFeeFraction(options.cardFeePercent);
    const result = {
      desde: isDate(desde) ? desde : null,
      services: 0, withoutValue: 0, cashCount: 0, cardCount: 0,
      owedByAlberto: 0, owedByJames: 0,
      confirmedFromAlberto: 0, confirmedFromJames: 0,
      pendingFromAlberto: 0, pendingFromJames: 0,
      balance: 0, debtor: null, amount: 0
    };
    if (!result.desde || !policy) return result;

    Object.values(reservations || {}).forEach(reservation => {
      if (!reservation || String(reservation.barbero || '').toLowerCase() !== 'alberto') return;
      if (!policy.isActiveReservation(reservation)) return;
      if (String(reservation.fecha || '') < result.desde) return;
      if (String(reservation.estadoServicio || '') === 'no_asistio') return;
      if (!policy.isCompletedReservation(reservation) && !hasEnded(reservation, now)) return;
      const split = policy.splitReservationIncome(reservation, splitEnabled === true, {
        jamesPct: options.jamesPct,
        albertoPct: options.albertoPct
      });
      if (!split || !Number.isFinite(split.james) || !Number.isFinite(split.alberto)) {
        result.withoutValue += 1;
        return;
      }
      result.services += 1;
      if (isCardPayment(reservation)) {
        result.cardCount += 1;
        result.owedByJames += Math.round(split.alberto * (1 - fee));
      } else {
        result.cashCount += 1;
        result.owedByAlberto += Math.round(split.james);
      }
    });

    const firstMonth = result.desde.slice(0, 7);
    Object.values(payments || {}).forEach(payment => {
      if (!payment || !Number.isFinite(Number(payment.monto)) || Number(payment.monto) <= 0) return;
      if (String(payment.periodo || '') < firstMonth) return;
      const amount = Number(payment.monto);
      const from = payment.de === 'alberto' ? 'Alberto' : payment.de === 'james' ? 'James' : null;
      if (!from) return;
      if (payment.estado === 'confirmado') result[`confirmedFrom${from}`] += amount;
      else if (payment.estado === 'pagado') result[`pendingFrom${from}`] += amount;
    });

    // Positivo: Alberto le debe a James. Negativo: James le debe a Alberto.
    result.balance = result.owedByAlberto - result.owedByJames -
      result.confirmedFromAlberto + result.confirmedFromJames;
    result.debtor = result.balance > 0 ? 'alberto' : result.balance < 0 ? 'james' : null;
    result.amount = Math.abs(result.balance);
    return result;
  }

  return { PAYMENT_METHODS, cardFeeFraction, compute, hasEnded, isCardPayment };
});
