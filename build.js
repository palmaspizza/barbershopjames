const fs = require('fs');
const old = JSON.parse(fs.readFileSync(__dirname + '/old.rules.json', 'utf8'));
const r = JSON.parse(JSON.stringify(old)); // copia profunda: todo lo actual queda intacto

// ---- Identidades (mismas expresiones que usan las reglas actuales) ----
const OWNER = "auth != null && (auth.token.email === 'james@palmacodes.cl' || auth.token.email === 'palmacodes@palmacodes.cl')";
const DEV = "auth != null && auth.token.email === 'palmacodes@palmacodes.cl'";
const ALBERTO = "auth != null && auth.uid === 'F73qJEUW4iOdpld7FsG1tfYYO4i1' && auth.token.email === 'alberto@barberiajames.cl'";
const STAFF = `(${OWNER}) || (${ALBERTO})`;
const OWNER_EXPR = `(${OWNER})`;
const ALBERTO_EXPR = `(${ALBERTO})`;

const DATE_RE = '/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/';
const TIME_RE = '/^([01][0-9]|2[0-3]):[0-5][0-9]$/';

// ============================================================
// 1) CAMBIO MÍNIMO A UNA REGLA EXISTENTE: bloqueos (James)
//    El bloqueo del bot nuevo trae {ownerUid, requestId, timestamp, expiresAt}
//    y luego {reservationId}. Antes solo se aceptaban reservaId/chatId.
//    Se amplía el .validate; el .write queda EXACTAMENTE igual.
// ============================================================
r.rules.bloqueos.$fecha.$hora['.validate'] =
  "!newData.exists() || (newData.hasChild('timestamp') && newData.child('timestamp').isNumber() && " +
  "(newData.hasChild('reservaId') || newData.hasChild('chatId') || newData.hasChild('reservationId') || " +
  "(newData.hasChild('ownerUid') && newData.hasChild('requestId'))))";

// ============================================================
// 2) NUEVO: reservasalberto
// ============================================================
const albertoImmutable = [
  'ownerUid', 'barbero', 'fecha', 'hora', 'nombre', 'telefono', 'servicios',
  'requestId', 'estadoServicio', 'acepta_contacto_whatsapp', 'origen', 'createdAt', 'duracionMinutos', 'medioPago'
].map(k => `newData.child('${k}').val() === data.child('${k}').val()`).join(' && ');

r.rules.reservasalberto = {
  '.read': STAFF,
  '.indexOn': ['fecha', 'ownerUid'],
  $reservaId: {
    // Staff lee todo; el cliente anónimo solo lee su propia reserva (o comprueba que el id está libre)
    '.read': `(${STAFF}) || (auth != null && (!data.exists() || data.child('ownerUid').val() === auth.uid))`,
    '.write':
      `(${STAFF}) || (auth != null && (` +
        // crear (cliente con sesión anónima): debe quedar a su nombre y ser de Alberto
        `(!data.exists() && newData.exists() && newData.child('ownerUid').val() === auth.uid && newData.child('barbero').val() === 'Alberto' && !newData.hasChild('medioPago')) || ` +
        // el dueño solo puede cancelar su reserva; nada más cambia
        `(data.exists() && newData.exists() && data.child('ownerUid').val() === auth.uid && ${albertoImmutable} && ` +
          `(newData.child('estado').val() === data.child('estado').val() || newData.child('estado').val() === 'cancelada'))` +
      `))`,
    '.validate':
      "newData.hasChildren(['nombre', 'fecha', 'hora', 'barbero', 'servicios']) && " +
      "newData.child('nombre').isString() && newData.child('nombre').val().length > 0 && newData.child('nombre').val().length <= 120 && " +
      `newData.child('fecha').isString() && newData.child('fecha').val().matches(${DATE_RE}) && ` +
      `newData.child('hora').isString() && newData.child('hora').val().matches(${TIME_RE}) && ` +
      "newData.child('barbero').val() === 'Alberto' && " +
      "newData.child('servicios').isString() && newData.child('servicios').val().length <= 300 && " +
      "(!newData.hasChild('telefono') || newData.child('telefono').isString()) && " +
      "(!newData.hasChild('estadoServicio') || newData.child('estadoServicio').isString()) && " +
      `((${STAFF}) || (newData.child('ownerUid').isString() && newData.child('requestId').isString() && ` +
        "newData.child('telefono').isString() && newData.child('telefono').val().matches(/^56[0-9]{9}$/) && " +
        "newData.child('acepta_contacto_whatsapp').isBoolean()))"
  }
};

// ============================================================
// 3) NUEVO: bloqueosalberto (mismo esquema que bloqueos, pero con dueño)
// ============================================================
r.rules.bloqueosalberto = {
  '.read': true,
  $fecha: {
    $hora: {
      '.write':
        `(${STAFF}) || (auth != null && (` +
          // liberar: el dueño, o cualquier bloqueo temporal ya vencido
          `(data.exists() && !newData.exists() && (data.child('ownerUid').val() === auth.uid || ` +
            `(!data.hasChild('reservationId') && !data.hasChild('reservaId') && data.child('expiresAt').isNumber() && data.child('expiresAt').val() <= now))) || ` +
          // tomar / finalizar: debe quedar a nombre del que escribe, con marca de tiempo vigente
          `(newData.exists() && newData.child('ownerUid').val() === auth.uid && newData.hasChild('timestamp') && newData.child('timestamp').isNumber() && ` +
            `newData.child('timestamp').val() >= now - 900000 && newData.child('timestamp').val() <= now + 300000 && ` +
            `(!data.exists() || data.child('ownerUid').val() === auth.uid || ` +
              `(!data.hasChild('reservationId') && !data.hasChild('reservaId') && data.child('expiresAt').isNumber() && data.child('expiresAt').val() <= now)))` +
        `))`,
      '.validate':
        "!newData.exists() || (newData.hasChild('timestamp') && newData.child('timestamp').isNumber() && " +
        "newData.hasChild('ownerUid') && newData.child('ownerUid').isString() && " +
        "(!newData.hasChild('expiresAt') || newData.child('expiresAt').isNumber()))"
    }
  }
};

// ============================================================
// 4) NUEVO: reservas_publicas/{fecha}/{id}  (vista pública sin teléfono)
// ============================================================
const ownsReservation =
  "(root.child('reservas').child($reservaId).child('ownerUid').val() === auth.uid || " +
  "root.child('reservasalberto').child($reservaId).child('ownerUid').val() === auth.uid)";
r.rules.reservas_publicas = {
  '.read': true,
  $fecha: {
    $reservaId: {
      '.write':
        `(${OWNER}) || ` +
        // Alberto solo toca entradas de Alberto
        `(${ALBERTO_EXPR} && ((newData.exists() && newData.child('barbero').val() === 'Alberto') || (!newData.exists() && data.child('barbero').val() === 'Alberto'))) || ` +
        // el cliente solo publica / retira la vista de SU reserva
        `(auth != null && ${ownsReservation})`,
      '.validate':
        "!newData.exists() || (" +
        "newData.hasChildren(['barbero', 'fecha', 'hora', 'estado', 'nombrePila']) && " +
        "(newData.child('barbero').val() === 'James' || newData.child('barbero').val() === 'Alberto') && " +
        "newData.child('fecha').isString() && newData.child('fecha').val() === $fecha && " +
        `$fecha.matches(${DATE_RE}) && ` +
        `newData.child('hora').isString() && newData.child('hora').val().matches(${TIME_RE}) && ` +
        "newData.child('estado').isString() && " +
        "newData.child('nombrePila').isString() && newData.child('nombrePila').val().length <= 40 && " +
        "(!newData.hasChild('servicios') || (newData.child('servicios').isString() && newData.child('servicios').val().length <= 500)) && " +
        "(!newData.hasChild('duracionMinutos') || newData.child('duracionMinutos').isNumber()))"
    }
  }
};

// ============================================================
// 5) NUEVO: agenda/Alberto (horarios y cierres propios de Alberto)
// ============================================================
r.rules.agenda = {
  Alberto: {
    '.read': true,
    '.write': STAFF,
    cierres: {
      $fecha: {
        '.validate': `$fecha.matches(${DATE_RE}) && newData.val() === true`
      }
    }
  }
};

// ============================================================
// 6) NUEVO: system_settings (reparto 40/60 de Alberto)
//    Leen: James, Alberto y Palma Codes. Escribe: solo Palma Codes.
// ============================================================
r.rules.system_settings = {
  '.read': false,
  albertoRevenueSplit: {
    '.read': STAFF,
    '.write': DEV,
    '.validate': "newData.hasChild('enabled') && newData.child('enabled').isBoolean()"
  }
};

// ============================================================
// 7) NUEVO: reservas_financieras_alberto (solo James y Palma Codes)
// ============================================================
r.rules.reservas_financieras_alberto = {
  '.read': OWNER,
  '.write': OWNER
};

// ============================================================
// 8) NUEVO: productos_publicos (vista pública de productos)
// ============================================================
r.rules.productos_publicos = {
  '.read': true,
  $productId: {
    '.write': OWNER,
    '.validate':
      "!newData.exists() || (newData.hasChildren(['nombre', 'precio', 'stock', 'visible', 'ofrecerEnChat']) && " +
      "newData.child('nombre').isString() && newData.child('nombre').val().length <= 120 && " +
      "(!newData.hasChild('descripcion') || (newData.child('descripcion').isString() && newData.child('descripcion').val().length <= 500)) && " +
      "newData.child('precio').isNumber() && newData.child('precio').val() >= 0 && " +
      "(!newData.hasChild('precioOferta') || (newData.child('precioOferta').isNumber() && newData.child('precioOferta').val() >= 0)) && " +
      "(!newData.hasChild('imagen') || newData.child('imagen').isString()) && " +
      "newData.child('stock').isNumber() && newData.child('stock').val() >= 0 && " +
      "newData.child('visible').isBoolean() && newData.child('ofrecerEnChat').isBoolean() && " +
      "(!newData.hasChild('masVendidoManual') || newData.child('masVendidoManual').isBoolean()))"
  }
};

// ============================================================
// 9) NUEVO: liquidaciones_alberto (registro de pagos entre James y Alberto)
//    El sistema NO mueve dinero: solo guarda "pagué $X" (lo crea el pagador) y
//    "recibido" (lo confirma el receptor). Lo leen James, Alberto y Palma Codes.
//    de: quien paga; a: quien recibe. Confirmado = inmutable (solo Palma Codes por raíz).
// ============================================================
const LIQ_PAGADOR = `((newData.child('de').val() === 'alberto' && ${ALBERTO_EXPR}) || (newData.child('de').val() === 'james' && ${OWNER_EXPR}))`;
const LIQ_RECEPTOR = `((data.child('de').val() === 'alberto' && ${OWNER_EXPR}) || (data.child('de').val() === 'james' && ${ALBERTO_EXPR}))`;
const LIQ_INMUTABLES = ['de', 'a', 'monto', 'periodo', 'medio', 'nota', 'creadoEn']
  .map(k => `newData.child('${k}').val() === data.child('${k}').val()`).join(' && ');
r.rules.liquidaciones_alberto = {
  '.read': `(${STAFF})`,
  $liqId: {
    '.write':
      `(!data.exists() && newData.exists() && newData.child('estado').val() === 'pagado' && ${LIQ_PAGADOR} && ` +
      `newData.child('creadoEn').isNumber() && newData.child('creadoEn').val() >= now - 300000 && newData.child('creadoEn').val() <= now + 300000) || ` +
      `(data.exists() && newData.exists() && data.child('estado').val() === 'pagado' && newData.child('estado').val() === 'confirmado' && ` +
      `${LIQ_RECEPTOR} && newData.child('confirmadoEn').isNumber() && ${LIQ_INMUTABLES})`,
    '.validate':
      "!newData.exists() || (newData.hasChildren(['de', 'a', 'monto', 'periodo', 'estado', 'creadoEn']) && " +
      "(newData.child('de').val() === 'alberto' || newData.child('de').val() === 'james') && " +
      "(newData.child('a').val() === 'alberto' || newData.child('a').val() === 'james') && " +
      "newData.child('a').val() !== newData.child('de').val() && " +
      "newData.child('monto').isNumber() && newData.child('monto').val() > 0 && newData.child('monto').val() <= 100000000 && " +
      "newData.child('periodo').isString() && newData.child('periodo').val().length <= 40 && " +
      "(!newData.hasChild('medio') || (newData.child('medio').isString() && newData.child('medio').val().length <= 30)) && " +
      "(!newData.hasChild('nota') || (newData.child('nota').isString() && newData.child('nota').val().length <= 200)) && " +
      "(newData.child('estado').val() === 'pagado' || newData.child('estado').val() === 'confirmado') && " +
      "newData.child('creadoEn').isNumber() && (!newData.hasChild('confirmadoEn') || newData.child('confirmadoEn').isNumber()))"
  }
};

fs.writeFileSync(__dirname + '/new.rules.json', JSON.stringify(r, null, 2) + '\n');
console.log('OK -> new.rules.json');
