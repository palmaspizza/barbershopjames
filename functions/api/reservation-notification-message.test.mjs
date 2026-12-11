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

test('push messages never include customer data and open the admin panel', () => {
  for (const action of ['tomada', 'reagendada', 'cancelada']) {
    const notification = buildReservationNotification(action, 'Alberto', reservation);
    assert.match(notification.message, /para Alberto/);
    assert.doesNotMatch(notification.message, /Camila|56912345678|Corte Clásico|2026-12-03|17:00|\$10\.000/);
    assert.equal(notification.whatsappUrl, '');
    assert.equal(notification.whatsappClickUrl, 'https://barberiajames.cl/admin');
  }
});

test('uses distinct labels for reservation lifecycle notifications', () => {
  assert.match(buildReservationNotification('tomada', 'James', reservation).message, /^Nueva reserva/);
  assert.match(buildReservationNotification('reagendada', 'James', reservation).message, /^Reserva reagendada/);
  assert.match(buildReservationNotification('cancelada', 'James', reservation).message, /^Reserva cancelada/);
});
