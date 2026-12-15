const assert = require('node:assert/strict');
const fs = require('node:fs');
const test = require('node:test');

const tvPanel = fs.readFileSync('tvpanel2.html', 'utf8');
const reminders = fs.readFileSync('recordatorios.html', 'utf8');
const admin = fs.readFileSync('admin.html', 'utf8');

test('TV receives private Palma messages and renders reminder states', () => {
  assert.match(tvPanel, /tvpanel_alerts\/private_messages/);
  assert.match(tvPanel, /Palma te envió un mensaje/);
  assert.match(tvPanel, /recordatorioEstado/);
  assert.match(tvPanel, /Recordatorio no enviado/);
});

test('reminder page synchronizes pending, sent and unsent states', () => {
  assert.match(reminders, /markReminderStatus\(it, 'pendiente'/);
  assert.match(reminders, /markReminderStatus\(confirmed, 'enviado'/);
  assert.match(reminders, /markReminderStatus\(current\.it, 'sin_enviar'/);
});

test('admin booking exposes both barbers and a confirmed hour-activation action', () => {
  assert.match(admin, /id="jbAgendarBarbero"/);
  assert.match(admin, /option value="Alberto"/);
  assert.match(admin, /Sí, activar/);
  assert.match(admin, /Activarla solo para esta fecha/);
  assert.match(admin, /textContent = 'No'/);
  assert.match(admin, /jbAgendarWhatsapp'\)\.checked = true/);
  assert.match(admin, /jbAgendarClienteResultados/);
  assert.match(admin, /loadClientProfiles/);
  assert.match(admin, /phoneTail/);
  assert.match(admin, /statsCard\.insertAdjacentElement\('afterend', card\)/);
  assert.match(admin, /jamesPct/);
  assert.match(admin, /albertoPct/);
});
