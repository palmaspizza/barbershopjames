export function normalizeWhatsAppPhone(value) {
  let digits = String(value ?? '').replace(/\D/g, '');
  if (digits.startsWith('00')) digits = digits.slice(2);
  if (/^569\d{8}$/.test(digits)) return digits;
  if (/^9\d{8}$/.test(digits)) return `56${digits}`;
  return '';
}

export function buildReservationNotification(action, barber, reservation) {
  const actionLabel = {
    tomada: 'Nueva reserva',
    reagendada: 'Reserva reagendada',
    cancelada: 'Reserva cancelada'
  }[action] || 'Actualización de reserva';
  return {
    message: `${actionLabel} para ${barber}. Abre el panel para revisar los detalles.`,
    whatsappUrl: '',
    whatsappClickUrl: 'https://barberiajames.cl/admin'
  };
}
