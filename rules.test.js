const { initializeTestEnvironment, assertFails, assertSucceeds } = require('@firebase/rules-unit-testing');
const assert = require('assert').strict;
const fs = require('fs');
const path = require('path');
const { describe, it, before, after, beforeEach } = require('node:test');
const bookingClientDirectory = __dirname;
globalThis.JBBookingPolicy = require(path.join(bookingClientDirectory, 'booking-policy.js'));
require(path.join(bookingClientDirectory, 'booking-client.js'));
const JBBookingClient = globalThis.JBBookingClient;

function futureDateInSantiago(daysAhead) {
  const dateParts = Object.fromEntries(new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Santiago',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).formatToParts(new Date()).map(part => [part.type, part.value]));
  const date = new Date(Date.UTC(
    Number(dateParts.year),
    Number(dateParts.month) - 1,
    Number(dateParts.day) + daysAhead
  ));
  return date.toISOString().slice(0, 10);
}

describe('Barbershop James database rules', () => {
  let testEnv;

  before(async () => {
    testEnv = await initializeTestEnvironment({
      projectId: 'barbershop-rules-test',
      database: { rules: fs.readFileSync(path.join(__dirname, 'database.rules.json'), 'utf8') }
    });
  });

  after(async () => {
    await testEnv.cleanup();
  });

  beforeEach(async () => {
    await testEnv.clearDatabase();
  });

  it('deniega lecturas privadas sin sesion', async () => {
    const unauth = testEnv.unauthenticatedContext().database();
    await assertFails(unauth.ref('/reservas').get());
    await assertFails(unauth.ref('/reservasalberto').get());
    await assertFails(unauth.ref('/clientes').get());
    await assertFails(unauth.ref('/chats').get());
  });

  it('permite disponibilidad publica pero no datos privados', async () => {
    const unauth = testEnv.unauthenticatedContext().database();
    const client = testEnv.authenticatedContext('client', { email: null }).database();
    await assertSucceeds(unauth.ref('/reservas_publicas/2026-12-10').get());
    await assertSucceeds(unauth.ref('/productos_publicos').get());
    await assertSucceeds(unauth.ref('/config/horarioSemana').get());
    await assertFails(unauth.ref('/reservas').get());
    await assertFails(unauth.ref('/reservasalberto').get());
    await assertFails(unauth.ref('/clientes').get());
    await assertFails(unauth.ref('/bloqueos/2026-12-10').get());
    await assertFails(unauth.ref('/bloqueosalberto/2026-12-10').get());
    await assertSucceeds(client.ref('/bloqueos/2026-12-10').get());
    await assertSucceeds(client.ref('/bloqueosalberto/2026-12-10').get());
  });

  it('expone solo el indicador publico de TV dentro de los cargos', async () => {
    const unauth = testEnv.unauthenticatedContext().database();
    const james = testEnv.authenticatedContext('james', { email: 'james@palmacodes.cl' }).database();
    await assertSucceeds(unauth.ref('/config/asistente_cargos/panel-tv-premium-2026').get());
    await assertFails(unauth.ref('/config/asistente_cargos').get());
    await assertFails(unauth.ref('/config/asistente_cargos/otro-cargo').get());
    await assertFails(unauth.ref('/config/asistente_cargos/panel-tv-premium-2026').set(true));
    await assertSucceeds(james.ref('/config/asistente_cargos/panel-tv-premium-2026').set(true));
  });

  it('limita el flujo de pagos semanales a Alberto y James y reemplaza solicitudes obsoletas', async () => {
    const now = Date.now();
    const james = testEnv.authenticatedContext('james', { email: 'james@palmacodes.cl' }).database();
    const alberto = testEnv.authenticatedContext(
      'F73qJEUW4iOdpld7FsG1tfYYO4i1',
      { email: 'alberto@barberiajames.cl' }
    ).database();
    const owner = testEnv.authenticatedContext('owner', { email: 'palmacodes@palmacodes.cl' }).database();
    const client = testEnv.authenticatedContext('client', { email: null }).database();
    const schedulePath = '/barber_payments/schedule';
    const requestPath = '/barber_payments/request/current/requested';
    const messagePath = '/internal_staff_chats/alberto_james/messages';

    await assertSucceeds(james.ref(schedulePath).set({
      enabled: true, amount: 20000, weekday: 4, graceDays: 1,
      nextDueDate: '2026-12-10', updatedAt: now, updatedBy: 'james@palmacodes.cl'
    }));
    await assertSucceeds(alberto.ref(schedulePath).get());
    await assertFails(client.ref(schedulePath).get());
    await assertFails(alberto.ref(schedulePath).update({ amount: 1 }));

    await assertSucceeds(alberto.ref(requestPath).set({
      requestId: 'pay-1', requestedByUid: 'F73qJEUW4iOdpld7FsG1tfYYO4i1',
      requestedByEmail: 'alberto@barberiajames.cl', dueDate: '2026-12-10',
      amount: 20000, requestedAt: now, status: 'requested'
    }));
    await assertFails(alberto.ref(requestPath).update({ status: 'superseded' }));
    const oldMessage = {
      senderEmail: 'alberto@barberiajames.cl',
      senderUid: 'F73qJEUW4iOdpld7FsG1tfYYO4i1',
      senderName: 'Alberto',
      recipientEmail: 'james@palmacodes.cl',
      text: 'Quiero pagar el monto semanal.',
      priority: 'urgente',
      type: 'weekly_payment_request',
      paymentRequestId: 'pay-1',
      amount: 20000,
      dueDate: '2026-12-10',
      paymentStatus: 'pending',
      createdAt: now
    };
    await assertSucceeds(alberto.ref(`${messagePath}/m1`).set(oldMessage));
    await assertFails(alberto.ref('/barber_payments/request/current/approved').set({
      requestId: 'pay-1', approved: true, approvedBy: 'alberto@barberiajames.cl', approvedAt: now
    }));

    await assertSucceeds(james.ref().update({
      'barber_payments/schedule': {
        enabled: true, amount: 25000, weekday: 5, graceDays: 1,
        nextDueDate: '2026-12-11', updatedAt: now + 1, updatedBy: 'james@palmacodes.cl'
      },
      'barber_payments/request/current/requested/status': 'superseded'
    }));
    await assertSucceeds(alberto.ref(requestPath).set({
      requestId: 'pay-2', requestedByUid: 'F73qJEUW4iOdpld7FsG1tfYYO4i1',
      requestedByEmail: 'alberto@barberiajames.cl', dueDate: '2026-12-11',
      amount: 25000, requestedAt: now + 2, status: 'requested'
    }));
    await assertSucceeds(alberto.ref(`${messagePath}/m2`).set({
      ...oldMessage, paymentRequestId: 'pay-2', amount: 25000,
      dueDate: '2026-12-11', createdAt: now + 2
    }));

    await assertSucceeds(james.ref('/barber_payments/request/current/approved').set({
      requestId: 'pay-2', approved: true, approvedBy: 'james@palmacodes.cl', approvedAt: now + 3
    }));
    await assertSucceeds(james.ref(`${messagePath}/m2`).update({
      paymentStatus: 'paid', paidBy: 'james@palmacodes.cl', paidAt: now + 3
    }));
    await assertFails(alberto.ref('/barber_payments/request/current/approved').set({
      requestId: 'pay-2', approved: true, approvedBy: 'alberto@barberiajames.cl', approvedAt: now + 4
    }));
    await assertSucceeds(owner.ref('/barber_payments/request/current').get());
  });

  it('cliente autenticado puede adquirir su bloqueo sin apropiarse del de otro', async () => {
    const client = testEnv.authenticatedContext('client', { email: null }).database();
    const other = testEnv.authenticatedContext('other', { email: null }).database();
    const lockRef = client.ref('/bloqueos/2026-12-10/james_1300');
    const lock = {
      ownerUid: 'client',
      requestId: 'request_123',
      timestamp: Date.now(),
      expiresAt: Date.now() + 15 * 60 * 1000
    };

    await assertSucceeds(lockRef.set(lock));
    await assertFails(other.ref('/bloqueos/2026-12-10/james_1300').set({
      ...lock,
      ownerUid: 'other'
    }));
  });

  it('requiere autenticacion para leer ocupacion y evita que otro cliente tome el mismo inicio', async () => {
    const unauth = testEnv.unauthenticatedContext().database();
    const client = testEnv.authenticatedContext('client', { email: null }).database();
    const other = testEnv.authenticatedContext('other', { email: null }).database();
    const occupancyRef = client.ref('/ocupacion_reservas/2026-12-10/james/1300');
    const occupancy = {
      ownerUid: 'client',
      requestId: 'request_123',
      timestamp: Date.now(),
      expiresAt: Date.now() + 15 * 60 * 1000
    };

    await assertFails(unauth.ref('/ocupacion_reservas/2026-12-10/james/1300').get());
    await assertSucceeds(client.ref('/ocupacion_reservas/2026-12-10/james/1300').get());
    await assertSucceeds(occupancyRef.set(occupancy));
    await assertFails(other.ref('/ocupacion_reservas/2026-12-10/james/1300').set({
      ...occupancy,
      ownerUid: 'other',
      requestId: 'request_456'
    }));
    await assertSucceeds(occupancyRef.update({
      ...occupancy,
      reservationId: 'request_123',
      expiresAt: 0
    }));
    await assertFails(occupancyRef.update({
      ...occupancy,
      reservationId: 'request_456',
      expiresAt: 0
    }));
  });

  it('cliente anonimo crea reserva propia y no lee la de otro', async () => {
    const alice = testEnv.authenticatedContext('alice', { email: null }).database();
    const bob = testEnv.authenticatedContext('bob', { email: null }).database();
    await assertSucceeds(alice.ref('/reservas/r1').set({
      nombre: 'Ana', barbero: 'James', fecha: '2026-12-10', hora: '10:00',
      servicios: 'Corte', ownerUid: 'alice', requestId: 'r1',
      telefono: '56911111111', duracionMinutos: 30, slotLockKeys: ['10:00'],
      estado: 'confirmada', acepta_contacto_whatsapp: false
    }));
    await assertSucceeds(alice.ref('/reservas/r1').get());
    await assertFails(bob.ref('/reservas/r1').get());
  });

  it('Google puede guardar su perfil y chat sin permitir acceso a otros usuarios', async () => {
    const google = testEnv.authenticatedContext('google-user', {
      email: 'client@example.com',
      firebase: { sign_in_provider: 'google.com' }
    }).database();
    const other = testEnv.authenticatedContext('other-user', {
      email: 'other@example.com',
      firebase: { sign_in_provider: 'google.com' }
    }).database();

    await assertSucceeds(google.ref('/users/google-user').update({
      uid: 'google-user',
      email: 'client@example.com',
      displayName: 'Cliente',
      createdAt: Date.now()
    }));
    await assertSucceeds(google.ref('/chats/google-chat').update({
      clienteUid: 'google-user',
      ultimaActividad: Date.now()
    }));
    await assertSucceeds(google.ref('/chats/google-chat').get());
    await assertFails(other.ref('/users/google-user').get());
    await assertFails(other.ref('/chats/google-chat').get());
  });

  it('migración anónima copia reservas, perfil y chat solo al correo autorizado', async () => {
    const oldUid = 'anonymous-old-user';
    const googleUid = 'google-migrated-user';
    const anonymous = testEnv.authenticatedContext(oldUid, {
      email: null,
      firebase: { sign_in_provider: 'anonymous' }
    }).database();
    const google = testEnv.authenticatedContext(googleUid, {
      email: 'migrated@example.com',
      firebase: { sign_in_provider: 'google.com' }
    }).database();
    const other = testEnv.authenticatedContext('other-google-user', {
      email: 'other@example.com',
      firebase: { sign_in_provider: 'google.com' }
    }).database();
    const reservation = {
      nombre: 'Cliente',
      barbero: 'James',
      fecha: futureDateInSantiago(2),
      hora: '10:00',
      servicios: 'Corte',
      telefono: '56912345678',
      ownerUid: oldUid,
      requestId: 'migratedBooking01',
      duracionMinutos: 30,
      estado: 'confirmada'
    };
    const claim = {
      sourceUid: oldUid,
      targetEmail: 'migrated@example.com',
      createdAt: Date.now(),
      reservations: {
        migratedBooking01: {
          sourceOwnerUid: oldUid,
          reservationId: 'migratedBooking01',
          barber: 'James',
          reservation
        }
      },
      profile: {
        clienteUid: oldUid,
        clienteId: `uid_${oldUid}_profile`,
        nombreDisplay: 'Cliente'
      },
      chatId: 'anonymous-chat'
    };

    await assertSucceeds(anonymous.ref(`/account_migrations/${oldUid}`).set(claim));
    await assertSucceeds(google.ref(`/account_migrations/${oldUid}`).get());
    await assertFails(other.ref(`/account_migrations/${oldUid}`).get());
    await assertSucceeds(google.ref(`/users/${googleUid}/migratedReservations/migratedBooking01`).set(
      claim.reservations.migratedBooking01
    ));
    await assertFails(other.ref(`/users/${googleUid}/migratedReservations/migratedBooking01`).set(
      claim.reservations.migratedBooking01
    ));

    await assertSucceeds(anonymous.ref('/chats/anonymous-chat').set({
      clienteUid: oldUid,
      mensajes: { first: { texto: 'Hola' } }
    }));
    await assertSucceeds(google.ref('/chats/anonymous-chat').get());
    await assertSucceeds(google.ref('/chats/anonymous-chat').update({
      clienteUid: googleUid
    }));
    await assertFails(other.ref('/chats/anonymous-chat').get());
  });

  it('cliente publica solo una proyeccion segura asociada a su reserva', async () => {
    const alice = testEnv.authenticatedContext('alice', { email: null }).database();
    await assertSucceeds(alice.ref('/reservas/r2').set({
      nombre: 'Ana', barbero: 'James', fecha: '2026-12-10', hora: '10:00',
      servicios: 'Corte', ownerUid: 'alice', requestId: 'r2',
      telefono: '56911111111', duracionMinutos: 30, slotLockKeys: ['10:00'],
      estado: 'confirmada', acepta_contacto_whatsapp: false
    }));
    const projectionRef = alice.ref('/reservas_publicas/2026-12-10/r2');
    await assertSucceeds(projectionRef.set({
      barbero: 'James', fecha: '2026-12-10', hora: '10:00', servicios: 'Corte',
      duracionMinutos: 30, estado: 'confirmada', nombrePila: 'Ana', destello: false
    }));
    await assertSucceeds(projectionRef.update({
      recordatorioEstado: 'pendiente',
      recordatorioPendienteAt: Date.now()
    }));
    await assertFails(projectionRef.update({ recordatorioEstado: 'desconocido' }));
    await assertFails(projectionRef.update({ telefono: '56911111111' }));
    await assertFails(alice.ref('/reservas_publicas').push().set({
      nombre: 'Ana', telefono: '56911111111', fecha: '2026-12-10'
    }));
  });

  it('cliente puede usar el regalo en su reserva y proyeccion publica durante la promocion', async function () {
    const now = Date.now();
    const promotionStartsAt = Date.parse('2026-12-11T00:00:00-03:00');
    const promotionEndsAt = Date.parse('2026-12-26T00:00:00-03:00');
    if (now < promotionStartsAt || now >= promotionEndsAt) this.skip();

    const uid = 'promotion-client';
    const reservationId = 'promo_booking_001';
    const phoneHash = 'a'.repeat(64);
    const client = testEnv.authenticatedContext(uid, { email: null }).database();
    const claimRef = client.ref(`/promociones_usadas/${phoneHash}`);
    const promotion = {
      codigo: 'flyer25_diciembre_2026',
      extra: 'Barba Express',
      estado: 'usado'
    };

    await assertSucceeds(claimRef.set({
      ...promotion,
      telefonoHash: phoneHash,
      ownerUid: uid,
      requestId: reservationId,
      estado: 'pendiente',
      claimedAt: now
    }));
    await assertSucceeds(client.ref(`/reservas/${reservationId}`).set({
      nombre: 'Ana Rojas',
      barbero: 'James',
      fecha: '2026-12-12',
      hora: '18:00',
      servicios: 'Corte Clásico + Barba Express',
      duracionMinutos: 65,
      slotLockKeys: ['james_1800'],
      ownerUid: uid,
      requestId: reservationId,
      telefono: '56912345678',
      acepta_contacto_whatsapp: true,
      estado: 'confirmada',
      promocion: { ...promotion, duracionExtraMinutos: 20 }
    }));
    await assertSucceeds(client.ref(`/reservas_publicas/2026-12-12/${reservationId}`).set({
      barbero: 'James',
      fecha: '2026-12-12',
      hora: '18:00',
      servicios: 'Corte Clásico + Barba Express',
      duracionMinutos: 65,
      estado: 'confirmada',
      promocion: promotion,
      nombrePila: 'Ana',
      producto: '',
      destello: false,
      recordatorioTvId: ''
    }));
    await assertSucceeds(claimRef.update({
      estado: 'usado',
      reservaId: reservationId,
      usedAt: now
    }));

    const anotherClient = testEnv.authenticatedContext('another-promotion-client', { email: null }).database();
    await assertFails(anotherClient.ref(`/promociones_usadas/${phoneHash}`).set({
      ...promotion,
      telefonoHash: phoneHash,
      ownerUid: 'another-promotion-client',
      requestId: 'promo_booking_002',
      estado: 'pendiente',
      claimedAt: now
    }));
  });

  it('flujo real del cliente crea reserva, aplica regalo y publica la proyeccion con las reglas activas', async function () {
    const now = Date.now();
    if (now < Date.parse('2026-12-11T00:00:00-03:00') ||
        now >= Date.parse('2026-12-26T00:00:00-03:00')) this.skip();

    const uid = 'real-promotion-client';
    const reservationId = 'promo_booking_real_001';
    const date = futureDateInSantiago(2);
    const time = '18:00';
    const client = testEnv.authenticatedContext(uid, { email: null });
    const database = client.database();
    const previousFirebase = globalThis.firebase;
    globalThis.firebase = { database: { ServerValue: { TIMESTAMP: Date.now() } } };

    try {
      await testEnv.withSecurityRulesDisabled(async context => {
        const admin = context.database();
        await admin.ref('config/horarioSemana').set([time]);
        await admin.ref('config/horarioDomingo').set([time]);
        await admin.ref('config/diasSemanaCerrados').set([]);
        await admin.ref('config/horariosEspecificos').set({});
        await admin.ref('diasCerrados').set({});
        await admin.ref('agenda/Alberto/horarioSemana').set([]);
        await admin.ref('agenda/Alberto/horarioDomingo').set([]);
        await admin.ref('agenda/Alberto/horariosEspecificos').set({});
        await admin.ref(`agenda/Alberto/cierres/${date}`).set(false);
      });

      const result = await JBBookingClient.createReservation(database, {
        currentUser: { uid }
      }, {
        barber: 'James',
        reservationId,
        date,
        time,
        name: 'Ana Rojas',
        phone: '56912345678',
        services: ['Corte Clásico', 'Barba Express'],
        promotion: {
          code: 'flyer25_diciembre_2026',
          extra: 'Barba Express'
        },
        acceptsWhatsapp: true
      });

      assert.equal(result.reservationId, reservationId);
      assert.equal(result.total, 10000);
      assert.equal(result.promotion.extra, 'Barba Express');
      const reservation = (await database.ref(`/reservas/${reservationId}`).once('value')).val();
      assert.equal(reservation.promocion.estado, 'usado');
      const projection = (await database.ref(
        `/reservas_publicas/${date}/${reservationId}`
      ).once('value')).val();
      assert.equal(projection.promocion.extra, 'Barba Express');
      const phoneHash = require('crypto')
        .createHash('sha256')
        .update('56912345678')
        .digest('hex');
      const claim = (await database.ref(`/promociones_usadas/${phoneHash}`).once('value')).val();
      assert.equal(claim.estado, 'usado');
      assert.equal(claim.reservaId, reservationId);
    } finally {
      if (previousFirebase === undefined) delete globalThis.firebase;
      else globalThis.firebase = previousFirebase;
    }
  });

  it('solo el propietario o staff puede cancelar', async () => {
    const alice = testEnv.authenticatedContext('alice', { email: null }).database();
    const bob = testEnv.authenticatedContext('bob', { email: null }).database();
    await assertSucceeds(alice.ref('/reservas/r1').set({
      nombre: 'Ana', barbero: 'James', fecha: '2026-12-10', hora: '10:00',
      servicios: 'Corte', ownerUid: 'alice', requestId: 'r1',
      telefono: '56911111111', duracionMinutos: 30, slotLockKeys: ['10:00'],
      estado: 'confirmada', acepta_contacto_whatsapp: false
    }));
    await assertSucceeds(alice.ref('/reservas/r1/estado').set('cancelada'));
    await assertFails(bob.ref('/reservas/r1/estado').set('cancelada'));
  });

  it('staff conserva acceso completo a reservas y chats', async () => {
    const staff = testEnv.authenticatedContext('staff1', { email: 'james@palmacodes.cl' }).database();
    const unauth = testEnv.unauthenticatedContext().database();
    await assertSucceeds(staff.ref('/reservas/r1').set({ ownerUid: 'alice', estado: 'confirmada' }));
    await assertSucceeds(staff.ref('/reservas/r1').update({ estado: 'cancelada' }));
    await assertSucceeds(staff.ref('/chats/c1').set({ requiereAtencion: true }));
    await assertSucceeds(staff.ref('/tvpanel_alerts/private_messages/private-1').set({
      eventId: 'private-1',
      eventType: 'private_message',
      sender: 'Palma',
      recipient: 'James',
      createdAt: Date.now()
    }));
    await assertSucceeds(unauth.ref('/tvpanel_alerts/private_messages/private-1').get());
  });

  it('alertas lee reservas y chats, pero solo escribe recordatorios TV', async () => {
    const james = testEnv.authenticatedContext('james', { email: 'james@palmacodes.cl' }).database();
    const alertas = testEnv.authenticatedContext('alertas', { email: 'alertas@palmacodes.cl' }).database();
    await assertSucceeds(james.ref('/reservas/r1').set({
      barbero: 'James', fecha: '2026-12-10', estado: 'confirmada'
    }));
    await assertSucceeds(james.ref('/reservas_publicas/2026-12-10/r1').set({
      barbero: 'James', fecha: '2026-12-10', hora: '10:00', servicios: 'Corte',
      duracionMinutos: 30, estado: 'confirmada', nombrePila: 'Ana', destello: false,
      promocion: { codigo: 'flyer25_diciembre_2026', extra: 'Barba Express', estado: 'usado' },
      producto: 'Cera Premium', recordatorioTvId: ''
    }));
    await assertFails(james.ref('/reservas_publicas/2026-12-10/invalid').set({
      barbero: 'James', fecha: '2026-12-10', hora: '10:00', servicios: 'Corte',
      duracionMinutos: 30, estado: 'confirmada', nombrePila: 'Ana', destello: false,
      telefono: '56911111111'
    }));
    await assertSucceeds(alertas.ref('/reservas/r1').get());
    await assertSucceeds(alertas.ref('/chats/c1').get());
    await assertFails(alertas.ref('/recuperaciones/u1').get());
    await assertSucceeds(alertas.ref('/reservas/r1/recordatorioTvId').set('r1|2026-12-10|10:00'));
    await assertSucceeds(alertas.ref('/reservas/r1/recordatorioTvAt').set(Date.now()));
    await assertSucceeds(alertas.ref('/reservas_publicas/2026-12-10/r1').update({
      recordatorioTvId: 'r1|2026-12-10|10:00',
      recordatorioTvAt: Date.now(),
      destello: true
    }));
    await assertFails(alertas.ref('/reservas_publicas/2026-12-10/r1').update({ nombrePila: 'Otro' }));
    await assertFails(alertas.ref('/reservas/r1/nombre').set('Otro'));
  });

  it('Alberto puede consultar cuentas y registrar o confirmar solo pagos permitidos', async () => {
    const now = Date.now();
    const james = testEnv.authenticatedContext('james', { email: 'james@palmacodes.cl' }).database();
    const palma = testEnv.authenticatedContext('palma', { email: 'palmacodes@palmacodes.cl' }).database();
    const alberto = testEnv.authenticatedContext(
      'F73qJEUW4iOdpld7FsG1tfYYO4i1',
      { email: 'alberto@barberiajames.cl' }
    ).database();
    await assertSucceeds(james.ref('/config/liquidacion').set({
      desde: '2026-12-01', comisionTarjetaPct: 0, jamesPct: 40, albertoPct: 60
    }));
    await assertFails(james.ref('/config/liquidacion').set({
      desde: '2026-12-01', comisionTarjetaPct: 0, jamesPct: 45, albertoPct: 60
    }));
    await assertSucceeds(james.ref('/liquidaciones_alberto/por-confirmar').set({
      de: 'james', a: 'alberto', monto: 10000, periodo: '2026-12',
      medio: 'transferencia', estado: 'pagado', creadoEn: now
    }));
    await assertSucceeds(palma.ref('/config/liquidacion').set({
      desde: '2026-12-01', comisionTarjetaPct: 3, jamesPct: 35, albertoPct: 65
    }));
    await assertSucceeds(palma.ref('/liquidaciones_alberto/palma-payment').set({
      de: 'alberto', a: 'james', monto: 12000, periodo: '2026-12',
      medio: 'efectivo', estado: 'pagado', creadoEn: now
    }));

    await assertSucceeds(alberto.ref('/config/liquidacion').get());
    await assertSucceeds(alberto.ref('/clientes/client1').get());
    await assertFails(alberto.ref('/config').get());
    await assertFails(alberto.ref('/config/liquidacion').set({
      desde: '2026-12-01', comisionTarjetaPct: 5, jamesPct: 40, albertoPct: 60
    }));
    await assertSucceeds(alberto.ref('/liquidaciones_alberto').get());

    const outgoing = alberto.ref('/liquidaciones_alberto').push();
    await assertSucceeds(outgoing.set({
      de: 'alberto', a: 'james', monto: 5000, periodo: '2026-12',
      medio: 'efectivo', estado: 'pagado', creadoEn: now
    }));
    await assertFails(outgoing.update({ monto: 1 }));
    await assertFails(alberto.ref('/liquidaciones_alberto').push().set({
      de: 'james', a: 'alberto', monto: 5000, periodo: '2026-12',
      medio: 'efectivo', estado: 'pagado', creadoEn: now
    }));
    await assertSucceeds(alberto.ref('/liquidaciones_alberto/por-confirmar').update({
      estado: 'confirmado', confirmadoEn: now + 1
    }));
    await assertFails(alberto.ref('/liquidaciones_alberto/por-confirmar').update({ monto: 1 }));
    await assertSucceeds(james.ref('/liquidaciones_alberto').get());
  });

  it('Alberto puede marcar y quitar No asistió en sus servicios', async () => {
    const client = testEnv.authenticatedContext('client1', { email: null }).database();
    const alberto = testEnv.authenticatedContext(
      'F73qJEUW4iOdpld7FsG1tfYYO4i1',
      { email: 'alberto@barberiajames.cl' }
    ).database();
    await assertSucceeds(client.ref('/reservasalberto/r1').set({
      nombre: 'Ana', barbero: 'Alberto', fecha: '2026-12-10', hora: '10:00',
      servicios: 'Corte', ownerUid: 'client1', requestId: 'r1',
      telefono: '56911111111', duracionMinutos: 30, slotLockKeys: ['10:00'],
      estado: 'confirmada', acepta_contacto_whatsapp: false
    }));

    await assertSucceeds(alberto.ref('/reservasalberto/r1/estadoServicio').set('no_asistio'));
    await assertSucceeds(alberto.ref('/reservasalberto/r1/estadoServicio').remove());
  });

  it('Alberto puede agendar su propia reserva y registrar recordatorios', async () => {
    const alberto = testEnv.authenticatedContext(
      'F73qJEUW4iOdpld7FsG1tfYYO4i1',
      { email: 'alberto@barberiajames.cl' }
    ).database();
    const date = futureDateInSantiago(2);
    const reservationId = 'albertoStaffBooking01';
    const reservation = {
      nombre: 'Cliente Alberto',
      barbero: 'Alberto',
      fecha: date,
      hora: '18:00',
      servicios: 'Corte Clásico',
      telefono: '',
      ownerUid: 'F73qJEUW4iOdpld7FsG1tfYYO4i1',
      requestId: reservationId,
      duracionMinutos: 45,
      slotLockKeys: { alberto_1800: true },
      estado: 'confirmada',
      acepta_contacto_whatsapp: true
    };

    await assertSucceeds(alberto.ref(`/reservasalberto/${reservationId}`).set(reservation));
    await assertSucceeds(alberto.ref(`/ocupacion_reservas/${date}/alberto/1800`).set({
      ownerUid: 'F73qJEUW4iOdpld7FsG1tfYYO4i1',
      requestId: reservationId,
      timestamp: Date.now(),
      expiresAt: Date.now() + 900000,
      reservationId
    }));
    await assertSucceeds(alberto.ref(`/citas_staff/phonehash/${reservationId}`).set({
      barber: 'Alberto',
      fecha: date,
      creadaAt: Date.now()
    }));
    await assertSucceeds(alberto.ref(`/reservasalberto/${reservationId}/recordatorioEstado`).set('pendiente'));
    await assertSucceeds(alberto.ref(`/reservasalberto/${reservationId}/recordatorioPendienteAt`).set(Date.now()));
  });

  it('el flujo antiguo de recuperación por teléfono ya no permite solicitudes ni autorizaciones', async () => {
    const owner = testEnv.authenticatedContext('u1', { email: null }).database();
    const james = testEnv.authenticatedContext('james', { email: 'james@palmacodes.cl' }).database();
    const alberto = testEnv.authenticatedContext('F73qJEUW4iOdpld7FsG1tfYYO4i1', { email: 'alberto@barberiajames.cl' }).database();
    await assertFails(owner.ref('/recuperaciones/u1').set({ estado: 'pendiente' }));
    await assertFails(owner.ref('/recuperaciones/u1').get());
    await assertFails(james.ref('/recuperaciones/u1').set({ estado: 'pendiente' }));
    await assertFails(james.ref('/autorizados/56911111111/u1').set(true));
    await assertFails(alberto.ref('/autorizados/56911111111/u1').set(true));
  });

  it('Google sincroniza perfil e índices propios sin acceder a cuentas ni reservas ajenas', async () => {
    const uid = 'google-client-uid';
    const otherUid = 'another-google-client';
    const google = testEnv.authenticatedContext(uid, { email: 'client@example.com' }).database();
    const other = testEnv.authenticatedContext(otherUid, { email: 'other@example.com' }).database();
    const profile = google.ref(`/users/${uid}`);

    await assertSucceeds(profile.update({
      uid,
      email: 'client@example.com',
      displayName: 'Cliente',
      photoURL: 'https://example.com/avatar.png',
      phone: '56912345678',
      createdAt: Date.now()
    }));
    await assertFails(profile.update({ createdAt: Date.now() + 1 }));
    await assertFails(profile.child('points').set(100));
    await assertFails(other.ref(`/users/${uid}`).get());
    await assertFails(other.ref(`/users/${uid}/bookings/booking_google_1`).set({
      barber: 'James',
      reservationId: 'booking_google_1',
      createdAt: Date.now()
    }));

    await assertSucceeds(profile.child('bookings/booking_google_1').set({
      barber: 'James',
      reservationId: 'booking_google_1',
      createdAt: Date.now()
    }));
    await assertSucceeds(google.ref('/reservas/booking_google_1').set({
      nombre: 'Cliente',
      barbero: 'James',
      fecha: futureDateInSantiago(2),
      hora: '10:00',
      servicios: 'Corte',
      telefono: '56912345678',
      userId: uid,
      ownerUid: uid,
      requestId: 'booking_google_1',
      duracionMinutos: 30,
      slotLockKeys: { james_1000: true },
      estado: 'confirmada',
      acepta_contacto_whatsapp: false
    }));
    await assertSucceeds(google.ref('/reservasalberto/booking_google_2').set({
      nombre: 'Cliente',
      barbero: 'Alberto',
      fecha: futureDateInSantiago(2),
      hora: '11:00',
      servicios: 'Corte',
      telefono: '56912345678',
      userId: uid,
      ownerUid: uid,
      requestId: 'booking_google_2',
      duracionMinutos: 30,
      slotLockKeys: { alberto_1100: true },
      estado: 'confirmada',
      acepta_contacto_whatsapp: false
    }));

    const jamesBookings = await google.ref('/reservas')
      .orderByChild('ownerUid')
      .equalTo(uid)
      .get();
    const albertoBookings = await google.ref('/reservasalberto')
      .orderByChild('ownerUid')
      .equalTo(uid)
      .get();
    assert.equal(jamesBookings.hasChild('booking_google_1'), true);
    assert.equal(albertoBookings.hasChild('booking_google_2'), true);
    await assertFails(google.ref('/reservas').get());
    await assertFails(other.ref('/reservas')
      .orderByChild('ownerUid')
      .equalTo(uid)
      .get());
    await assertFails(other.ref('/reservasalberto/booking_google_2').get());

    const publicReservation = google.ref(
      `/reservas_publicas/${futureDateInSantiago(2)}/booking_google_1`
    );
    await assertSucceeds(publicReservation.set({
      barbero: 'James',
      fecha: futureDateInSantiago(2),
      hora: '10:00',
      servicios: 'Corte',
      duracionMinutos: 30,
      estado: 'confirmada',
      nombrePila: 'Cliente',
      destello: false
    }));
    const cancelledAt = Date.now();
    await assertSucceeds(google.ref('/reservas/booking_google_1').update({
      estado: 'cancelada',
      archivedAt: cancelledAt,
      archiveReason: 'cancelada_por_cliente',
      cancelledAt
    }));
    await assertFails(other.ref('/reservas/booking_google_1/estado').set('cancelada'));
    await assertSucceeds(publicReservation.remove());
  });

  it('Palma conserva el acceso global sin extenderlo a James ni Alberto', async () => {
    const palma = testEnv.authenticatedContext(
      'palma',
      { email: 'palmacodes@palmacodes.cl' }
    ).database();
    const james = testEnv.authenticatedContext(
      'james',
      { email: 'james@palmacodes.cl' }
    ).database();
    const alberto = testEnv.authenticatedContext(
      'F73qJEUW4iOdpld7FsG1tfYYO4i1',
      { email: 'alberto@barberiajames.cl' }
    ).database();

    await assertSucceeds(palma.ref('/root_access_probe').set(true));
    await assertSucceeds(palma.ref('/reservas').get());
    await assertFails(james.ref('/root_access_probe').set(true));
    await assertFails(alberto.ref('/root_access_probe').set(true));
  });
});
