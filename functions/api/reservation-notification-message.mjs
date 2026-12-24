export function normalizeWhatsAppPhone(value) {
  // Acepta 9..., 09..., 569..., +569..., 0056 9... (mismo criterio que el sitio).
  let digits = String(value ?? '').replace(/\D/g, '');
  if (digits.startsWith('00')) digits = digits.slice(2);
  if (digits.startsWith('56')) digits = digits.slice(2);
  digits = digits.replace(/^0+/, '');
  return /^9\d{8}$/.test(digits) ? `56${digits}` : '';
}

const PANEL_URL = 'https://barberiajames.cl/admin';

function cleanLine(value, maxLength = 200) {
  return String(value ?? '').replace(/[\u0000-\u001f\u007f]+/g, ' ').trim().slice(0, maxLength);
}

function formatDate(value) {
  const date = new Date(`${value}T12:00:00Z`);
  if (Number.isNaN(date.getTime())) return cleanLine(value, 20);
  return new Intl.DateTimeFormat('es-CL', {
    weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC'
  }).format(date);
}

const CANCELLED_BY = {
  cancelada_por_cliente: 'el cliente',
  cancelada_por_james: 'James (panel)',
  cancelada_por_alberto: 'Alberto (panel)',
  eliminada_por_admin: 'administración (eliminada en el panel)'
};

export function buildReservationNotification(action, barber, reservation) {
  const actionLabel = {
    tomada: 'Nueva reserva',
    reagendada: 'Reserva reagendada',
    cancelada: 'Reserva cancelada'
  }[action] || 'Actualización de reserva';

  const nombre = cleanLine(reservation.nombre, 120) || 'Sin nombre';
  const phone = normalizeWhatsAppPhone(reservation.telefono);
  const when = `${formatDate(reservation.fecha)} a las ${cleanLine(reservation.hora, 5)}`;
  const before = reservation.anterior;
  const extra = cleanLine(reservation.promocion && reservation.promocion.extra, 80);

  let whatsappUrl = '';
  if (phone) {
    const reason = {
      tomada: `tu reserva del ${when}`,
      reagendada: `el cambio de tu reserva para el ${when}`,
      cancelada: `la cancelación de tu reserva del ${when}`
    }[action] || 'tu reserva';
    const text = `Hola ${nombre}, te escribimos de James Barbershop por ${reason}.`;
    whatsappUrl = `https://wa.me/${phone}?text=${encodeURIComponent(text)}`;
  }

  const lines = [
    `${actionLabel} para ${barber}`,
    `👤 Cliente: ${nombre}`,
    `📱 Teléfono: ${phone ? `+${phone}` : 'No informado'}`,
    before && before.fecha && before.hora
      ? `↩️ Antes: ${formatDate(before.fecha)} a las ${cleanLine(before.hora, 5)}`
      : '',
    `📅 ${action === 'reagendada' ? 'Ahora' : 'Hora'}: ${when}`,
    `✂️ Servicio: ${cleanLine(reservation.servicios, 500)}`,
    extra ? `🎁 Regalo: ${extra}` : '',
    reservation.total && reservation.total !== 'No informado'
      ? `💰 Total: ${cleanLine(reservation.total, 60)}` : '',
    action === 'cancelada' && CANCELLED_BY[reservation.archiveReason]
      ? `❌ Canceló: ${CANCELLED_BY[reservation.archiveReason]}` : '',
    action === 'cancelada' && cleanLine(reservation.cancellationReason, 200)
      ? `📝 Motivo: ${cleanLine(reservation.cancellationReason, 200)}` : '',
    whatsappUrl ? `📲 WhatsApp: ${whatsappUrl}` : '',
    `🗂 Panel: ${PANEL_URL}`
  ];

  return {
    message: lines.filter(Boolean).join('\n'),
    whatsappUrl,
    whatsappClickUrl: whatsappUrl || PANEL_URL
  };
}
