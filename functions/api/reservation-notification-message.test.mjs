import assert from 'node:assert/strict';
import test from 'node:test';
import { buildReservationNotification, normalizeWhatsAppPhone } from './reservation-notification-message.mjs';

const reservation = {
  nombre: 'Camila Rojas',
  telefono: '+56 9 1234 5678',
  servicios: 'Corte Clásico',
  fecha: '2026-12-03',
  hora: '17:00',
  total: '$10.000'
};

test('normalizes supported Chilean WhatsApp number formats', () => {
  assert.equal(normalizeWhatsAppPhone('+56 9 1234 5678'), '56912345678');
  assert.equal(normalizeWhatsAppPhone('912345678'), '56912345678');
  assert.equal(normalizeWhatsAppPhone('0056 9 1234 5678'), '56912345678');
  assert.equal(normalizeWhatsAppPhone('12345678'), '');
});

test('new reservation ntfy message contains client details and direct Alberto WhatsApp link', () => {
  const notification = buildReservationNotification('tomada', 'Alberto', reservation);
  const decodedUrl = decodeURIComponent(notification.whatsappUrl);

  assert.match(notification.message, /Cliente: Camila Rojas/);
  assert.match(notification.message, /Barbero: Alberto/);
  assert.match(notification.message, /Servicio: Corte Clásico/);
  assert.match(notification.message, /Fecha: 2026-12-03/);
  assert.match(notification.message, /Hora: 17:00/);
  assert.match(notification.message, /Total: \$10\.000/);
  assert.ok(notification.message.includes(notification.whatsappUrl));
  assert.match(notification.whatsappUrl, /^https:\/\/wa\.me\/56912345678\?text=/);
  assert.equal(notification.whatsappClickUrl, 'https://wa.me/56912345678');
  assert.match(decodedUrl, /soy Alberto de James Barbershop/);
  assert.doesNotMatch(notification.message, /barberiajames\.cl\/admin/);
});

test('cancellation ntfy message also provides direct WhatsApp contact rather than the admin panel', () => {
  const notification = buildReservationNotification('cancelada', 'Alberto', reservation);
  const decodedUrl = decodeURIComponent(notification.whatsappUrl);

  assert.match(notification.message, /Reserva cancelada/);
  assert.ok(notification.message.includes(notification.whatsappUrl));
  assert.match(decodedUrl, /cancelación de tu reserva de Corte Clásico/);
  assert.doesNotMatch(notification.message, /barberiajames\.cl\/admin/);
});

test('invalid phone is reported explicitly without creating a broken contact link', () => {
  const notification = buildReservationNotification('tomada', 'James', {
    ...reservation,
    telefono: '12345'
  });

  assert.equal(notification.whatsappUrl, '');
  assert.match(notification.message, /WhatsApp no disponible: número de cliente inválido/);
});
