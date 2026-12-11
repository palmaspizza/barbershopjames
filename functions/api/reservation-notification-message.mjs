export function normalizeWhatsAppPhone(value) {
  let digits = String(value ?? '').replace(/\D/g, '');
  if (digits.startsWith('00')) digits = digits.slice(2);
  if (/^569\d{8}$/.test(digits)) return digits;
  if (/^9\d{8}$/.test(digits)) return `56${digits}`;
  return '';
}

export function buildReservationNotification(action, barber, reservation) {
  const actionLabel = action === 'tomada' ? 'Nueva reserva' : 'Reserva cancelada';
  const phone = normalizeWhatsAppPhone(reservation.telefono);
  const nombre = String(reservation.nombre || 'Cliente').trim();
  const servicios = String(reservation.servicios || 'Servicio no informado').trim();
  const fecha = String(reservation.fecha || 'Fecha no informada').trim();
  const hora = String(reservation.hora || 'Hora no informada').slice(0, 5);
  const total = String(reservation.total || 'No informado').trim();
  const promocion = reservation.promocion && reservation.promocion.estado === 'usado'
    ? `🎁 Beneficio usado: ${String(reservation.promocion.extra || 'Extra gratis')}`
    : '';
  const whatsappContext = action === 'tomada'
    ? `tu reserva de ${servicios}`
    : `la cancelación de tu reserva de ${servicios}`;
  const whatsappText =
    `Hola ${nombre}, soy ${barber} de James Barbershop. ` +
    `Te escribo por ${whatsappContext} el ${fecha} a las ${hora}. ` +
    `Total: ${total}.`;
  const whatsappUrl = phone
    ? `https://wa.me/${phone}?text=${encodeURIComponent(whatsappText)}`
    : '';
  const whatsappClickUrl = phone ? `https://wa.me/${phone}` : '';
  const message = [
    `${action === 'tomada' ? '📅' : '❌'} ${actionLabel}`,
    `👤 Cliente: ${nombre}`,
    `💈 Barbero: ${barber}`,
    `✂️ Servicio: ${servicios}`,
    `📆 Fecha: ${fecha}`,
    `🕐 Hora: ${hora}`,
    promocion,
    `💰 Total: ${total}`,
    whatsappUrl
      ? `📲 WhatsApp directo (mensaje listo):\n${whatsappUrl}`
      : `⚠️ WhatsApp no disponible: número de cliente inválido (${String(reservation.telefono || 'sin número')}).`
  ].join('\n');

  return { message, whatsappUrl, whatsappClickUrl };
}
