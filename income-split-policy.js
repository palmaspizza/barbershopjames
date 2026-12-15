(function (root) {
  function parseAmount(value) {
    if (typeof value === 'number') return Number.isFinite(value) ? Math.max(0, Math.round(value)) : null;
    const digits = String(value == null ? '' : value).replace(/\D/g, '');
    return digits ? Number(digits) : null;
  }

  function normalizeText(value) {
    return String(value || '').normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLocaleLowerCase('es-CL')
      .trim();
  }

  function reservationProductAmount(reservation) {
    const recordedProduct = parseAmount(reservation && reservation.productoSubtotal);
    if (recordedProduct !== null) return recordedProduct;
    const product = reservation && reservation.producto;
    if (!product) return 0;
    if (typeof product === 'string' || typeof product === 'number') return parseAmount(product) || 0;

    const total = parseAmount(product.total || product.subtotal);
    if (total !== null) return total;
    const price = parseAmount(product.precioOferta || product.precio || product.price) || 0;
    const quantity = Math.max(1, Number(product.cantidad || product.quantity) || 1);
    return price * quantity;
  }

  function reservationServiceAmount(reservation) {
    const recordedService = parseAmount(reservation && reservation.serviciosSubtotal);
    if (recordedService !== null) return recordedService;
    const total = parseAmount(reservation && (reservation.total || reservation.precio));
    if (total !== null) return Math.max(0, total - reservationProductAmount(reservation));

    const services = root.JBBookingClient && root.JBBookingClient.SERVICES || [];
    const lookup = new Map(services.map(service => [normalizeText(service.name), Number(service.price) || 0]));
    const names = String(reservation && (reservation.servicios || reservation.servicio) || '')
      .split('+').map(name => normalizeText(name)).filter(Boolean);
    if (!names.length || names.some(name => !lookup.has(name))) return null;
    return names.reduce((sum, name) => sum + lookup.get(name), 0);
  }

  function splitPercentages(options) {
    const james = Number(options && options.jamesPct);
    const alberto = Number(options && options.albertoPct);
    if (Number.isFinite(james) && Number.isFinite(alberto) && james >= 0 &&
        alberto >= 0 && Math.round(james + alberto) === 100) {
      return { james, alberto };
    }
    return { james: 40, alberto: 60 };
  }

  function splitReservationIncome(reservation, splitEnabled, percentages = null) {
    const serviceAmount = reservationServiceAmount(reservation);
    if (serviceAmount === null) return null;

    const productAmount = reservationProductAmount(reservation);
    const isAlberto = normalizeText(reservation && reservation.barbero) === 'alberto';
    if (!isAlberto) {
      const totalAmount = parseAmount(reservation && (reservation.total || reservation.precio));
      return {
        serviceAmount,
        productAmount,
        james: totalAmount === null ? serviceAmount + productAmount : totalAmount,
        alberto: 0
      };
    }

    const shares = splitPercentages(percentages);
    const jamesServiceShare = splitEnabled ? Math.round(serviceAmount * shares.james / 100) : 0;
    return {
      serviceAmount,
      productAmount,
      james: jamesServiceShare,
      alberto: serviceAmount - jamesServiceShare + productAmount
    };
  }

  function isActiveReservation(reservation) {
    const states = [reservation && reservation.estado, reservation && reservation.financialEstado]
      .map(value => String(value || '').toLowerCase());
    return Boolean(reservation && !reservation.archivedAt && !reservation.financialArchivedAt &&
      !states.some(state => ['cancelada', 'cancelado'].includes(state)));
  }

  function isCompletedReservation(reservation) {
    return Boolean(reservation && reservation.estadoServicio === 'realizado');
  }

  function sumIncome(reservations, recipient, splitEnabled, datePrefix, completedOnly = false, percentages = null) {
    return Object.values(reservations || {}).reduce((sum, reservation) => {
      if (!isActiveReservation(reservation)) return sum;
      if (completedOnly && !isCompletedReservation(reservation)) return sum;
      if (datePrefix && !String(reservation.fecha || '').startsWith(datePrefix)) return sum;
      const shares = splitReservationIncome(reservation, splitEnabled, percentages);
      return sum + (shares ? shares[recipient] || 0 : 0);
    }, 0);
  }

  const policy = Object.freeze({
    isActiveReservation,
    isCompletedReservation,
    parseAmount,
    reservationProductAmount,
    reservationServiceAmount,
    splitPercentages,
    splitReservationIncome,
    sumIncome
  });

  root.JBIncomePolicy = policy;
  if (typeof module !== 'undefined' && module.exports) module.exports = policy;
})(typeof globalThis === 'object' ? globalThis : this);
