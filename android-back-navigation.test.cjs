const assert = require('node:assert/strict');
const fs = require('node:fs');
const test = require('node:test');

const admin = fs.readFileSync('admin.html', 'utf8');
const agendar = fs.readFileSync('agendar.html', 'utf8');

test('Android back closes the active modal before returning to the previous section', () => {
  assert.match(admin, /window\.JBHandleAndroidBack/);
  assert.match(admin, /window\.onBackPressed/);
  assert.match(admin, /jbAdminSectionBackStack/);
  assert.match(admin, /topModal\(\)/);
});

test('booking page exposes Android back handling for modals and chat', () => {
  assert.match(agendar, /window\.JBHandleAndroidBack/);
  assert.match(agendar, /window\.onBackPressed/);
  assert.match(agendar, /jbCerrarChatDesdeHistorial/);
});
