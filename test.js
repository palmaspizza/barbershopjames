const fs = require('fs');
const { Sim } = require('./sim');
const OLD = JSON.parse(fs.readFileSync(__dirname + '/old.rules.json', 'utf8'));
const NEW = JSON.parse(fs.readFileSync(__dirname + '/new.rules.json', 'utf8'));
const now = Date.now();

const A = {
  none: null,
  anon1: { uid: 'ANON1', token: { firebase: { sign_in_provider: 'anonymous' } } },
  anon2: { uid: 'ANON2', token: { firebase: { sign_in_provider: 'anonymous' } } },
  james: { uid: 'JU', token: { email: 'james@palmacodes.cl' } },
  dev: { uid: 'DU', token: { email: 'palmacodes@palmacodes.cl' } },
  alberto: { uid: 'F73qJEUW4iOdpld7FsG1tfYYO4i1', token: { email: 'alberto@barberiajames.cl' } },
  fakeAlberto: { uid: 'OTHERUID', token: { email: 'alberto@barberiajames.cl' } },
  stranger: { uid: 'SU', token: { email: 'otro@gmail.com' } }
};

const D = '2026-12-10';
const mkAlb = (o = {}) => ({ nombre: 'Luis Perez', barbero: 'Alberto', fecha: D, hora: '17:00', telefono: '56911112222',
  acepta_contacto_whatsapp: true, servicios: 'Corte Clásico', duracionMinutos: 45, slotLockKeys: { 0: 'kA' },
  ownerUid: 'ANON1', requestId: 'RA1xxxxxxxx', origen: 'chat', estado: 'confirmada', createdAt: now, timestamp: now, ...o });
const mkJam = (o = {}) => ({ nombre: 'Pedro Soto', barbero: 'James', fecha: D, hora: '18:00', telefono: '56933334444',
  acepta_contacto_whatsapp: true, servicios: 'Corte Degradado', duracionMinutos: 45, slotLockKeys: { 0: 'kJ' },
  ownerUid: 'ANON1', requestId: 'RJ1xxxxxxxx', origen: 'chat', estado: 'confirmada', total: '$12.000', createdAt: now, timestamp: now, ...o });
const pub = (o = {}) => ({ barbero: 'Alberto', fecha: D, hora: '17:00', servicios: 'Corte Clásico', duracionMinutos: 45, estado: 'confirmada', nombrePila: 'Luis', ...o });

const DB = {
  reservas: { RJ1xxxxxxxx: mkJam() },
  reservasalberto: { RA1xxxxxxxx: mkAlb(), RA2xxxxxxxx: mkAlb({ ownerUid: 'ANON2', requestId: 'RA2xxxxxxxx', hora: '18:00' }) },
  bloqueos: { [D]: { kJ: { ownerUid: 'ANON1', requestId: 'RJ1xxxxxxxx', reservationId: 'RJ1xxxxxxxx', expiresAt: 0, timestamp: now - 1000 },
    '17_00': { reservaId: 'OLD1', timestamp: now - 1000 } } },
  bloqueosalberto: { [D]: {
    kA: { ownerUid: 'ANON1', requestId: 'RA1xxxxxxxx', reservationId: 'RA1xxxxxxxx', expiresAt: 0, timestamp: now - 1000 },
    kTemp2: { ownerUid: 'ANON2', requestId: 'RT2xxxxxxxx', timestamp: now - 1000, expiresAt: now + 600000 },
    kExp2: { ownerUid: 'ANON2', requestId: 'RE2xxxxxxxx', timestamp: now - 2000000, expiresAt: now - 1000 },
    kFin2: { ownerUid: 'ANON2', requestId: 'RA2xxxxxxxx', reservationId: 'RA2xxxxxxxx', expiresAt: 0, timestamp: now - 1000 } } },
  reservas_publicas: { [D]: { RA1xxxxxxxx: pub(), RA2xxxxxxxx: pub({ hora: '18:00', nombrePila: 'Ana' }), RJ1xxxxxxxx: pub({ barbero: 'James', hora: '18:00', nombrePila: 'Pedro' }) } },
  agenda: { Alberto: { horarioSemana: ['17:00', '18:00'], cierres: {} } },
  system_settings: { albertoRevenueSplit: { enabled: false } },
  reservas_financieras_alberto: { RA1xxxxxxxx: { total: 12000 } },
  productos_publicos: { P1: { nombre: 'Cera', precio: 5000, stock: 3, visible: true, ofrecerEnChat: true } },
  productos: { P1: { nombre: 'Cera', descripcion: 'x', precio: 5000, stock: 3, imagen: 'i', visible: true, ofrecerEnChat: true, masVendidoManual: false } },
  resenas: { RV1: { nombre: 'Juan', estrellas: 5, texto: 'Bueno', estado: 'pendiente', createdAt: now, clienteId: 'C1' } },
  clientes: { C1: { clienteId: 'C1', nombreDisplay: 'Juan', telefono: '56955556666' } },
  chats: { CH1: { clienteId: 'C1', mensajes: { a: 1 } } },
  liquidaciones_alberto: {
    L1: { de: 'alberto', a: 'james', monto: 48000, periodo: '2026-12', medio: 'transferencia', estado: 'pagado', creadoEn: now },
    L2: { de: 'alberto', a: 'james', monto: 10000, periodo: '2026-11', estado: 'confirmado', creadoEn: now - 1000, confirmadoEn: now },
    L3: { de: 'james', a: 'alberto', monto: 7000, periodo: '2026-12', estado: 'pagado', creadoEn: now }
  },
  config: { horarioSemana: ['10:00'] }
};

const oldSim = new Sim(OLD, DB, now);
const newSim = new Sim(NEW, DB, now);
const run = (sim, actor, op) => ('r' in op) ? sim.read(A[actor], op.r) : sim.write(A[actor], op.w).ok;

let fails = 0, total = 0;
const expect = (label, actor, op, want) => {
  total++;
  const got = run(newSim, actor, op);
  if (got !== want) { fails++; console.log(`FALLA  [${actor}] ${label}: esperado ${want ? 'PERMITIR' : 'DENEGAR'}, obtuvo ${got ? 'PERMITIR' : 'DENEGAR'}` + (op.w ? ' :: ' + newSim.write(A[actor], op.w).reasons.join('; ') : '')); }
};

// ====================== PARTE 1: REGRESIÓN SISTEMA ACTUAL ======================
// Todo lo que las reglas VIEJAS permitían debe seguir permitido en las NUEVAS.
const regr = [];
const R = (label, actor, op) => regr.push({ label, actor, op });
const oldRes = (o = {}) => ({ nombre: 'Cli', fecha: D, hora: '19:00', telefono: '56977778888', acepta_contacto_whatsapp: true, servicios: 'Corte', ...o });
for (const actor of Object.keys(A)) {
  for (const p of ['reservas', 'bloqueos', 'bloqueos/' + D, 'clientes', 'config', 'diasCerrados', 'galeria', 'estadoBarberia', 'mensajeCierre', 'resenas_publicas', 'productos',
    'resenas', 'reservas_archivadas', 'chats', 'chats/CH1', 'metricas_experiencia', 'metricas_experiencia/estado/C1', 'webpush', 'adminRefresh', '']) R(`leer /${p}`, actor, { r: p });
}
for (const actor of Object.keys(A)) {
  R('crear reserva (TV/bot)', actor, { w: { 'reservas/N1': oldRes(), ['bloqueos/' + D + '/19_00']: { chatId: 'c1', reservaId: 'N1', timestamp: now } } });
  R('borrar reserva', actor, { w: { 'reservas/RJ1xxxxxxxx': null } });
  R('actualizar reserva (cancelar)', actor, { w: { 'reservas/RJ1xxxxxxxx/estado': 'cancelada' } });
  R('bloqueo viejo set', actor, { w: { ['bloqueos/' + D + '/20_00']: { chatId: 'c', timestamp: now } } });
  R('bloqueo borrar', actor, { w: { ['bloqueos/' + D + '/17_00']: null } });
  R('archivar (multi-ruta)', actor, { w: { 'reservas_archivadas/RJ1xxxxxxxx': { ...mkJam(), archiveReason: 'cancelada' }, 'reservas/RJ1xxxxxxxx': null } });
  R('crear cliente', actor, { w: { 'clientes/C9': { clienteId: 'C9', nombreDisplay: 'Zed', telefono: '56900000000' } } });
  R('actualizar cliente ultimaActividad', actor, { w: { 'clientes/C1/ultimaActividad': now } });
  R('actualizar telefono cliente', actor, { w: { 'clientes/C1/telefono': '56900000001' } });
  R('cortes cliente', actor, { w: { 'clientes/C1/cortes/x': { ts: now } } });
  R('crear chat', actor, { w: { 'chats/CH2': { clienteId: 'C1', a: 1 } } });
  R('actualizar chat', actor, { w: { 'chats/CH1/x': 1 } });
  R('reseña pendiente', actor, { w: { 'resenas/RV2': { nombre: 'A', estrellas: 4, texto: 'ok', estado: 'pendiente', createdAt: now } } });
  R('aprobar reseña auto (multi-ruta)', actor, { w: { 'resenas/RV1/estado': 'aprobada', 'resenas/RV1/aprobadaEn': now, 'resenas_publicas/RV1': { nombre: 'Juan', estrellas: 5, texto: 'Bueno', aprobadaEn: now } } });
  R('métricas estado', actor, { w: { 'metricas_experiencia/estado/C1': { a: 1 } } });
  R('métricas tiempos', actor, { w: { 'metricas_experiencia/tiempos/t1': { tiempoMs: 5 } } });
  R('métricas facilidad', actor, { w: { 'metricas_experiencia/facilidad/t1': { v: 5 } } });
  R('config escribir', actor, { w: { 'config/horarioSemana': ['10:00', '11:00'] } });
  R('config contadorAdmin', actor, { w: { 'config/contadorAdmin': 5 } });
  R('diasCerrados push', actor, { w: { 'diasCerrados/k1': { fecha: D } } });
  R('galeria push', actor, { w: { 'galeria/g1': { url: 'x' } } });
  R('estadoBarberia', actor, { w: { estadoBarberia: 'abierto' } });
  R('mensajeCierre', actor, { w: { mensajeCierre: 'hola' } });
  R('productos set', actor, { w: { 'productos/P2': { nombre: 'Gel', descripcion: 'd', precio: 3000, stock: 5, imagen: 'i', visible: true, ofrecerEnChat: false, masVendidoManual: false } } });
  R('productos stock -1', actor, { w: { 'productos/P1': { ...DB.productos.P1, stock: 2, lastReservationId: 'RP' } } });
  R('webpush remove', actor, { w: { webpush: null } });
  R('adminRefresh set', actor, { w: { adminRefresh: { id: 'x', sourceId: 's', requestedAt: now } } });
  R('clientes_merge_archive', actor, { w: { 'clientes_merge_archive/k': { a: 1 } } });
  R('raíz: cualquier cosa', actor, { w: { 'cualquier/cosa': 1 } });
}
let regressions = 0, widened = 0;
const widenedList = new Map();
for (const t of regr) {
  total++;
  const o = run(oldSim, t.actor, t.op), n = run(newSim, t.actor, t.op);
  if (o && !n) { regressions++; fails++; console.log(`REGRESIÓN [${t.actor}] ${t.label}: antes PERMITIDO, ahora DENEGADO`); }
  else if (!o && n) { widened++; widenedList.set(`${t.actor} :: ${t.label}`, 1); }
}

// ====================== PARTE 2: SISTEMA NUEVO ======================
const T = (label, actor, op, want) => expect(label, actor, op, want);
const W = w => ({ w }), Rd = r => ({ r });

// --- Cliente anónimo reservando con Alberto
T('anon crea reservasalberto propia', 'anon1', W({ 'reservasalberto/NEW1xxxxxxx': mkAlb({ requestId: 'NEW1xxxxxxx' }) }), true);
T('anon crea reservasalberto a nombre de otro uid', 'anon1', W({ 'reservasalberto/NEW2xxxxxxx': mkAlb({ ownerUid: 'ANON2' }) }), false);
T('anon crea reservasalberto con barbero James', 'anon1', W({ 'reservasalberto/NEW3xxxxxxx': mkAlb({ barbero: 'James' }) }), false);
T('anon crea sin consentimiento whatsapp bool', 'anon1', W({ 'reservasalberto/NEW4xxxxxxx': mkAlb({ acepta_contacto_whatsapp: 'si' }) }), false);
T('anon crea con teléfono inválido', 'anon1', W({ 'reservasalberto/NEW5xxxxxxx': mkAlb({ telefono: '12345' }) }), false);
T('anon crea sin autenticar (TV/none)', 'none', W({ 'reservasalberto/NEW6xxxxxxx': mkAlb({ ownerUid: 'x' }) }), false);
T('anon no pisa reserva existente de otro', 'anon1', W({ 'reservasalberto/RA2xxxxxxxx': mkAlb({ requestId: 'RA2xxxxxxxx' }) }), false);
T('anon lee su reserva', 'anon1', Rd('reservasalberto/RA1xxxxxxxx'), true);
T('anon NO lee reserva ajena', 'anon1', Rd('reservasalberto/RA2xxxxxxxx'), false);
T('anon comprueba id libre (no existe)', 'anon1', Rd('reservasalberto/LIBRE12345'), true);
T('anon NO lee colección reservasalberto', 'anon1', Rd('reservasalberto'), false);
T('none NO lee reserva', 'none', Rd('reservasalberto/RA1xxxxxxxx'), false);
const cancel = { estado: 'cancelada', archivedAt: now, archiveReason: 'cancelada_por_cliente', cancelledAt: now };
T('dueño cancela su reserva', 'anon1', W({ 'reservasalberto/RA1xxxxxxxx': { ...mkAlb(), ...cancel } }), true);
T('otro anon NO cancela', 'anon2', W({ 'reservasalberto/RA1xxxxxxxx': { ...mkAlb(), ...cancel } }), false);
T('dueño NO cambia hora', 'anon1', W({ 'reservasalberto/RA1xxxxxxxx': { ...mkAlb(), hora: '19:00' } }), false);
T('dueño NO se marca realizado', 'anon1', W({ 'reservasalberto/RA1xxxxxxxx/estadoServicio': 'realizado' }), false);
T('dueño NO cambia estado a otra cosa', 'anon1', W({ 'reservasalberto/RA1xxxxxxxx': { ...mkAlb(), estado: 'completada' } }), false);
T('dueño NO borra', 'anon1', W({ 'reservasalberto/RA1xxxxxxxx': null }), false);

// --- Bloqueos de Alberto (cliente)
T('anon toma bloqueo libre', 'anon1', W({ ['bloqueosalberto/' + D + '/kNuevo']: { ownerUid: 'ANON1', requestId: 'RN1xxxxxxxx', timestamp: now, expiresAt: now + 900000 } }), true);
T('anon bloqueo con timestamp viejo', 'anon1', W({ ['bloqueosalberto/' + D + '/kNuevo']: { ownerUid: 'ANON1', requestId: 'RN1xxxxxxxx', timestamp: now - 3600000, expiresAt: now } }), false);
T('anon bloqueo a nombre de otro', 'anon1', W({ ['bloqueosalberto/' + D + '/kNuevo']: { ownerUid: 'ANON2', requestId: 'RN1xxxxxxxx', timestamp: now, expiresAt: now + 900000 } }), false);
T('anon NO pisa bloqueo activo de otro', 'anon1', W({ ['bloqueosalberto/' + D + '/kTemp2']: { ownerUid: 'ANON1', requestId: 'RN1xxxxxxxx', timestamp: now, expiresAt: now + 900000 } }), false);
T('anon NO pisa bloqueo finalizado de otro', 'anon1', W({ ['bloqueosalberto/' + D + '/kFin2']: { ownerUid: 'ANON1', requestId: 'RN1xxxxxxxx', timestamp: now, expiresAt: now + 900000 } }), false);
T('anon SÍ pisa bloqueo temporal vencido', 'anon1', W({ ['bloqueosalberto/' + D + '/kExp2']: { ownerUid: 'ANON1', requestId: 'RN1xxxxxxxx', timestamp: now, expiresAt: now + 900000 } }), true);
T('anon finaliza su bloqueo', 'anon2', W({ ['bloqueosalberto/' + D + '/kTemp2']: { ownerUid: 'ANON2', requestId: 'RT2xxxxxxxx', reservationId: 'RA2xxxxxxxx', timestamp: now, expiresAt: 0 } }), true);
T('anon libera su bloqueo', 'anon1', W({ ['bloqueosalberto/' + D + '/kA']: null }), true);
T('anon NO libera bloqueo activo ajeno', 'anon1', W({ ['bloqueosalberto/' + D + '/kTemp2']: null }), false);
T('anon NO libera bloqueo finalizado ajeno', 'anon1', W({ ['bloqueosalberto/' + D + '/kFin2']: null }), false);
T('anon libera bloqueo temporal vencido ajeno', 'anon1', W({ ['bloqueosalberto/' + D + '/kExp2']: null }), true);
T('sin sesión NO escribe bloqueosalberto', 'none', W({ ['bloqueosalberto/' + D + '/kZ']: { ownerUid: 'x', timestamp: now } }), false);
T('lectura pública bloqueosalberto', 'none', Rd('bloqueosalberto/' + D), true);

// --- Bloqueos James en formato nuevo (cliente anónimo del bot nuevo)
T('anon bloqueo James formato nuevo', 'anon1', W({ ['bloqueos/' + D + '/kJ2']: { ownerUid: 'ANON1', requestId: 'RN9xxxxxxxx', timestamp: now, expiresAt: now + 900000 } }), true);
T('anon finaliza bloqueo James formato nuevo', 'anon1', W({ ['bloqueos/' + D + '/kJ']: { ownerUid: 'ANON1', requestId: 'RJ1xxxxxxxx', reservationId: 'RJ1xxxxxxxx', timestamp: now, expiresAt: 0 } }), true);
T('bloqueo James sin identificador sigue denegado', 'anon1', W({ ['bloqueos/' + D + '/kJ3']: { timestamp: now } }), false);

// --- Reserva James desde bot nuevo (anónimo)
T('anon crea reserva James formato nuevo', 'anon1', W({ 'reservas/NJ1xxxxxxxx': mkJam({ requestId: 'NJ1xxxxxxxx' }) }), true);
T('anon cancela reserva James (update)', 'anon1', W({ 'reservas/RJ1xxxxxxxx': { ...mkJam(), ...cancel } }), true);

// --- reservas_publicas
T('anon publica vista de su reserva Alberto', 'anon1', W({ ['reservas_publicas/' + D + '/RA1xxxxxxxx']: pub() }), true);
T('anon publica vista de su reserva James', 'anon1', W({ ['reservas_publicas/' + D + '/RJ1xxxxxxxx']: pub({ barbero: 'James', hora: '18:00' }) }), true);
T('anon NO publica vista de reserva ajena', 'anon1', W({ ['reservas_publicas/' + D + '/RA2xxxxxxxx']: pub() }), false);
T('anon NO publica id inexistente', 'anon1', W({ ['reservas_publicas/' + D + '/INEXISTENTE1']: pub() }), false);
T('anon retira su vista', 'anon1', W({ ['reservas_publicas/' + D + '/RA1xxxxxxxx']: null }), true);
T('anon NO retira vista ajena', 'anon1', W({ ['reservas_publicas/' + D + '/RA2xxxxxxxx']: null }), false);
T('vista con fecha distinta a la ruta', 'anon1', W({ ['reservas_publicas/' + D + '/RA1xxxxxxxx']: pub({ fecha: '2026-12-11' }) }), false);
T('vista con barbero inválido', 'anon1', W({ ['reservas_publicas/' + D + '/RA1xxxxxxxx']: pub({ barbero: 'Otro' }) }), false);
T('vista sin nombrePila', 'james', W({ ['reservas_publicas/' + D + '/RA1xxxxxxxx']: { ...pub(), nombrePila: undefined } }), false);
T('James escribe cualquier vista', 'james', W({ ['reservas_publicas/' + D + '/Z1']: pub({ barbero: 'James' }) }), true);
T('Alberto escribe vista de Alberto', 'alberto', W({ ['reservas_publicas/' + D + '/RA2xxxxxxxx']: pub({ hora: '18:00' }) }), true);
T('Alberto retira vista de Alberto', 'alberto', W({ ['reservas_publicas/' + D + '/RA2xxxxxxxx']: null }), true);
T('Alberto NO escribe vista de James', 'alberto', W({ ['reservas_publicas/' + D + '/Z2']: pub({ barbero: 'James' }) }), false);
T('Alberto NO retira vista de James', 'alberto', W({ ['reservas_publicas/' + D + '/RJ1xxxxxxxx']: null }), false);
T('lectura pública reservas_publicas', 'none', Rd('reservas_publicas/' + D), true);
T('James sincroniza vistas de hoy (multi-ruta)', 'james', W({ ['reservas_publicas/' + D + '/RA1xxxxxxxx']: pub(), ['reservas_publicas/' + D + '/RJ1xxxxxxxx']: null }), true);
T('sin sesión NO escribe reservas_publicas', 'none', W({ ['reservas_publicas/' + D + '/Z3']: pub() }), false);

// --- Staff sobre reservasalberto
T('Alberto lee colección', 'alberto', Rd('reservasalberto'), true);
T('James lee colección', 'james', Rd('reservasalberto'), true);
T('Palma Codes lee colección', 'dev', Rd('reservasalberto'), true);
T('anon2 NO lee colección', 'anon2', Rd('reservasalberto'), false);
T('Alberto marca servicio realizado', 'alberto', W({ 'reservasalberto/RA1xxxxxxxx/estadoServicio': 'realizado' }), true);
T('Alberto quita la marca', 'alberto', W({ 'reservasalberto/RA1xxxxxxxx/estadoServicio': null }), true);
T('James marca servicio realizado', 'james', W({ 'reservasalberto/RA1xxxxxxxx/estadoServicio': 'realizado' }), true);
T('Alberto cancela (staff)', 'alberto', W({ 'reservasalberto/RA2xxxxxxxx/estado': 'cancelada', 'reservasalberto/RA2xxxxxxxx/archivedAt': now, 'reservasalberto/RA2xxxxxxxx/archiveReason': 'cancelada_por_alberto', 'reservasalberto/RA2xxxxxxxx/cancelledAt': now }), true);
T('Alberto reprograma', 'alberto', W({ 'reservasalberto/RA2xxxxxxxx/fecha': '2026-12-11', 'reservasalberto/RA2xxxxxxxx/hora': '19:00', 'reservasalberto/RA2xxxxxxxx/slotLockKeys': { 0: 'kQ' }, 'reservasalberto/RA2xxxxxxxx/requestId': 'RA2xxxxxxxx_move_1' }), true);
T('James reprograma Alberto', 'james', W({ 'reservasalberto/RA2xxxxxxxx/fecha': '2026-12-11', 'reservasalberto/RA2xxxxxxxx/hora': '19:00' }), true);
T('Alberto toma bloqueo de reprogramación', 'alberto', W({ ['bloqueosalberto/2026-12-11/kQ']: { ownerUid: A.alberto.uid, requestId: 'RA2xxxxxxxx_move_1', timestamp: now, expiresAt: now + 900000 } }), true);
T('Alberto libera bloqueo ajeno finalizado (staff)', 'alberto', W({ ['bloqueosalberto/' + D + '/kFin2']: null }), true);
T('falso Alberto (otro uid) NO lee colección', 'fakeAlberto', Rd('reservasalberto'), false);
T('falso Alberto NO marca realizado', 'fakeAlberto', W({ 'reservasalberto/RA1xxxxxxxx/estadoServicio': 'realizado' }), false);
T('extraño autenticado NO lee colección', 'stranger', Rd('reservasalberto'), false);

// --- agenda/Alberto
T('anon lee agenda Alberto', 'anon1', Rd('agenda/Alberto/horarioSemana'), true);
T('sin sesión lee agenda Alberto', 'none', Rd('agenda/Alberto/cierres'), true);
T('Alberto guarda horario semana', 'alberto', W({ 'agenda/Alberto/horarioSemana': ['17:00', '18:00', '19:00'] }), true);
T('Alberto guarda horario cerrado (false)', 'alberto', W({ 'agenda/Alberto/horarioDomingo': false }), true);
T('Alberto horario específico del día', 'alberto', W({ ['agenda/Alberto/horariosEspecificos/' + D]: ['17:00'] }), true);
T('Alberto cierra un día', 'alberto', W({ ['agenda/Alberto/cierres/' + D]: true }), true);
T('Alberto reabre un día', 'alberto', W({ ['agenda/Alberto/cierres/' + D]: null }), true);
T('cierre con valor inválido', 'alberto', W({ ['agenda/Alberto/cierres/' + D]: 'si' }), false);
T('cierre con fecha inválida', 'alberto', W({ 'agenda/Alberto/cierres/mañana': true }), false);
T('James edita agenda de Alberto', 'james', W({ 'agenda/Alberto/horarioSemana': ['17:00'] }), true);
T('Palma Codes edita agenda de Alberto', 'dev', W({ 'agenda/Alberto/horarioSemana': ['17:00'] }), true);
T('anon NO edita agenda', 'anon1', W({ 'agenda/Alberto/horarioSemana': ['03:00'] }), false);
T('falso Alberto NO edita agenda', 'fakeAlberto', W({ 'agenda/Alberto/horarioSemana': ['03:00'] }), false);

// --- Alberto NO debe poder tocar lo de James
T('Alberto NO escribe config', 'alberto', W({ 'config/horarioSemana': ['03:00'] }), false);
T('Alberto NO escribe diasCerrados', 'alberto', W({ 'diasCerrados/k': { fecha: D } }), false);
T('Alberto NO escribe galeria', 'alberto', W({ 'galeria/g': { url: 'x' } }), false);
T('Alberto NO escribe productos', 'alberto', W({ 'productos/P9': { nombre: 'x', descripcion: '', precio: 1, stock: 1, imagen: '', visible: true, ofrecerEnChat: false, masVendidoManual: false } }), false);
T('Alberto NO escribe productos_publicos', 'alberto', W({ 'productos_publicos/P1': { nombre: 'x', precio: 1, stock: 1, visible: true, ofrecerEnChat: false } }), false);
T('Alberto NO lee reservas_archivadas', 'alberto', Rd('reservas_archivadas'), false);
T('Alberto NO lee reseñas internas', 'alberto', Rd('resenas'), false);
T('Alberto NO lee chats (colección)', 'alberto', Rd('chats'), false);
T('Alberto NO lee métricas', 'alberto', Rd('metricas_experiencia'), false);
T('Alberto NO lee webpush', 'alberto', Rd('webpush'), false);
T('Alberto NO escribe adminRefresh', 'alberto', W({ adminRefresh: { id: 'x', sourceId: 's', requestedAt: now } }), false);
T('Alberto NO lee finanzas', 'alberto', Rd('reservas_financieras_alberto'), false);
T('Alberto NO escribe finanzas', 'alberto', W({ 'reservas_financieras_alberto/x': { a: 1 } }), false);
T('Alberto lee config (público)', 'alberto', Rd('config/horarioSemana'), true);
T('Alberto lee reservas (público)', 'alberto', Rd('reservas'), true);

// --- system_settings (reparto 40/60)
T('Palma Codes escribe reparto', 'dev', W({ 'system_settings/albertoRevenueSplit': { enabled: true, updatedAt: now, updatedBy: 'palmacodes@palmacodes.cl' } }), true);
T('James NO escribe reparto', 'james', W({ 'system_settings/albertoRevenueSplit': { enabled: true } }), false);
T('Alberto NO escribe reparto', 'alberto', W({ 'system_settings/albertoRevenueSplit': { enabled: true } }), false);
T('reparto con valor no booleano', 'dev', W({ 'system_settings/albertoRevenueSplit': { enabled: 'si' } }), false);
T('Alberto lee reparto', 'alberto', Rd('system_settings/albertoRevenueSplit'), true);
T('James lee reparto', 'james', Rd('system_settings/albertoRevenueSplit'), true);
T('Palma Codes lee reparto', 'dev', Rd('system_settings/albertoRevenueSplit'), true);
T('anon NO lee reparto', 'anon1', Rd('system_settings/albertoRevenueSplit'), false);
T('sin sesión NO lee reparto', 'none', Rd('system_settings/albertoRevenueSplit'), false);

// --- reservas_financieras_alberto
T('James lee finanzas', 'james', Rd('reservas_financieras_alberto'), true);
T('Palma Codes lee finanzas', 'dev', Rd('reservas_financieras_alberto'), true);
T('anon NO lee finanzas', 'anon1', Rd('reservas_financieras_alberto'), false);
T('James escribe finanzas', 'james', W({ 'reservas_financieras_alberto/RA1xxxxxxxx': { total: 1 } }), true);

// --- productos_publicos
const pp = (o = {}) => ({ nombre: 'Cera', descripcion: 'd', precio: 5000, precioOferta: 0, imagen: 'img', stock: 3, visible: true, ofrecerEnChat: true, masVendidoManual: false, ...o });
T('anon lee productos_publicos', 'anon1', Rd('productos_publicos'), true);
T('sin sesión lee productos_publicos', 'none', Rd('productos_publicos'), true);
T('James publica producto', 'james', W({ 'productos_publicos/P1': pp() }), true);
T('James retira producto público', 'james', W({ 'productos_publicos/P1': null }), true);
T('Palma Codes publica producto', 'dev', W({ 'productos_publicos/P2': pp() }), true);
T('anon NO escribe productos_publicos', 'anon1', W({ 'productos_publicos/P1': pp({ precio: 1 }) }), false);
T('sin sesión NO escribe productos_publicos', 'none', W({ 'productos_publicos/P1': pp() }), false);
T('producto público inválido (stock negativo)', 'james', W({ 'productos_publicos/P1': pp({ stock: -1 }) }), false);
T('producto público sin nombre', 'james', W({ 'productos_publicos/P1': { precio: 1, stock: 1, visible: true, ofrecerEnChat: false } }), false);

// --- Roles de James y Palma Codes en cosas del sistema nuevo
T('James lee reservas_archivadas', 'james', Rd('reservas_archivadas'), true);
T('James lee reseñas', 'james', Rd('resenas'), true);
T('James NO lee la raíz', 'james', Rd(''), false);
T('Palma Codes lee la raíz', 'dev', Rd(''), true);
T('Palma Codes escribe clientes_merge_archive', 'dev', W({ 'clientes_merge_archive/k': { a: 1 } }), true);
T('James NO escribe clientes_merge_archive', 'james', W({ 'clientes_merge_archive/k': { a: 1 } }), false);
T('James escribe adminRefresh? (no, solo dev)', 'james', W({ adminRefresh: { id: 'x', sourceId: 's', requestedAt: now } }), false);
T('Palma Codes escribe adminRefresh', 'dev', W({ adminRefresh: { id: 'x', sourceId: 's', requestedAt: now } }), true);
T('James lee adminRefresh', 'james', Rd('adminRefresh'), true);
T('James reprograma reserva James (update fecha/hora)', 'james', W({ 'reservas/RJ1xxxxxxxx/fecha': '2026-12-12', 'reservas/RJ1xxxxxxxx/hora': '10:00', 'reservas/RJ1xxxxxxxx/slotLockKeys': { 0: 'kz' } }), true);
T('James cancela reserva James (staff)', 'james', W({ 'reservas/RJ1xxxxxxxx/estado': 'cancelada', 'reservas/RJ1xxxxxxxx/archivedAt': now }), true);
T('James retira vista pública al archivar (multi-ruta)', 'james', W({ 'reservas_archivadas/RJ1xxxxxxxx': { ...mkJam(), archivedAt: now, archiveReason: 'eliminada' }, 'reservas/RJ1xxxxxxxx': null }), true);
T('James toma bloqueo James con reservaId', 'james', W({ ['bloqueos/' + D + '/19_30']: { reservaId: 'NEW', timestamp: now } }), true);
T('James contador admin', 'james', W({ 'config/contadorAdmin': 3 }), true);
T('James escribe reloadSignal', 'james', W({ 'config/reloadSignal': now }), true);
T('Palma Codes webpush', 'dev', W({ webpush: null }), true);
T('Palma Codes config/asistente_cargos', 'dev', W({ 'config/asistente_cargos/panel-tv-premium-2026': { estado: 'pendiente', fechaLimite: D } }), true);
T('sin sesión (TV) lee asistente_cargos', 'none', Rd('config/asistente_cargos/panel-tv-premium-2026'), true);

// --- liquidaciones_alberto (registro de pagos entre barberos)
const liq = (o = {}) => ({ de: 'alberto', a: 'james', monto: 48000, periodo: '2026-12', medio: 'efectivo', estado: 'pagado', creadoEn: now, ...o });
for (const actor of ['james', 'dev', 'alberto']) T('lee liquidaciones', actor, Rd('liquidaciones_alberto'), true);
for (const actor of ['none', 'anon1', 'fakeAlberto', 'stranger']) T('NO lee liquidaciones', actor, Rd('liquidaciones_alberto'), false);
T('Alberto registra pago suyo a James', 'alberto', W({ 'liquidaciones_alberto/N1': liq() }), true);
T('falso Alberto NO registra', 'fakeAlberto', W({ 'liquidaciones_alberto/N1': liq() }), false);
T('James NO registra pago "de Alberto"', 'james', W({ 'liquidaciones_alberto/N1': liq() }), false);
T('James registra pago suyo a Alberto', 'james', W({ 'liquidaciones_alberto/N2': liq({ de: 'james', a: 'alberto' }) }), true);
T('Alberto NO registra pago "de James"', 'alberto', W({ 'liquidaciones_alberto/N2': liq({ de: 'james', a: 'alberto' }) }), false);
T('anónimo NO registra', 'anon1', W({ 'liquidaciones_alberto/N1': liq() }), false);
T('sin sesión NO registra', 'none', W({ 'liquidaciones_alberto/N1': liq() }), false);
T('monto 0 inválido', 'alberto', W({ 'liquidaciones_alberto/N1': liq({ monto: 0 }) }), false);
T('monto negativo inválido', 'alberto', W({ 'liquidaciones_alberto/N1': liq({ monto: -5 }) }), false);
T('monto texto inválido', 'alberto', W({ 'liquidaciones_alberto/N1': liq({ monto: '1000' }) }), false);
T('de = a inválido', 'alberto', W({ 'liquidaciones_alberto/N1': liq({ a: 'alberto' }) }), false);
T('nace ya confirmado: NO', 'alberto', W({ 'liquidaciones_alberto/N1': liq({ estado: 'confirmado', confirmadoEn: now }) }), false);
T('creadoEn retroactivo: NO', 'alberto', W({ 'liquidaciones_alberto/N1': liq({ creadoEn: now - 86400000 }) }), false);
T('sin periodo inválido', 'alberto', W({ 'liquidaciones_alberto/N1': { de: 'alberto', a: 'james', monto: 1, estado: 'pagado', creadoEn: now } }), false);
T('James confirma pago de Alberto', 'james', W({ 'liquidaciones_alberto/L1/estado': 'confirmado', 'liquidaciones_alberto/L1/confirmadoEn': now }), true);
T('Palma Codes confirma pago de Alberto', 'dev', W({ 'liquidaciones_alberto/L1/estado': 'confirmado', 'liquidaciones_alberto/L1/confirmadoEn': now }), true);
T('Alberto NO confirma su propio pago', 'alberto', W({ 'liquidaciones_alberto/L1/estado': 'confirmado', 'liquidaciones_alberto/L1/confirmadoEn': now }), false);
T('falso Alberto NO confirma', 'fakeAlberto', W({ 'liquidaciones_alberto/L3/estado': 'confirmado', 'liquidaciones_alberto/L3/confirmadoEn': now }), false);
T('Alberto confirma pago de James', 'alberto', W({ 'liquidaciones_alberto/L3/estado': 'confirmado', 'liquidaciones_alberto/L3/confirmadoEn': now }), true);
T('James NO confirma su propio pago', 'james', W({ 'liquidaciones_alberto/L3/estado': 'confirmado', 'liquidaciones_alberto/L3/confirmadoEn': now }), false);
T('confirmar cambiando el monto: NO', 'james', W({ 'liquidaciones_alberto/L1/estado': 'confirmado', 'liquidaciones_alberto/L1/confirmadoEn': now, 'liquidaciones_alberto/L1/monto': 1 }), false);
T('confirmar sin confirmadoEn: NO', 'james', W({ 'liquidaciones_alberto/L1/estado': 'confirmado' }), false);
T('editar monto sin confirmar: NO', 'james', W({ 'liquidaciones_alberto/L1/monto': 1 }), false);
T('editar monto pagado (el pagador): NO', 'alberto', W({ 'liquidaciones_alberto/L1/monto': 1 }), false);
T('confirmado no se edita', 'james', W({ 'liquidaciones_alberto/L2/monto': 1 }), false);
T('confirmado no se reabre', 'james', W({ 'liquidaciones_alberto/L2/estado': 'pagado' }), false);
T('James NO borra liquidación', 'james', W({ 'liquidaciones_alberto/L1': null }), false);
T('Alberto NO borra liquidación', 'alberto', W({ 'liquidaciones_alberto/L1': null }), false);
T('Palma Codes borra liquidación', 'dev', W({ 'liquidaciones_alberto/L1': null }), true);

console.log(`\nPruebas ejecutadas: ${total}`);
console.log(`Regresiones (permitido antes → denegado ahora): ${regressions}`);
console.log(`Ampliaciones sobre operaciones del sistema actual (antes denegado → ahora permitido): ${widened}`);
for (const k of widenedList.keys()) console.log('   + ' + k);
console.log(`Fallos totales: ${fails}`);
process.exit(fails ? 1 : 0);
