(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.JBReservationArchive = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;
  const MIN_DATE = '0000-01-01';
  const ARCHIVE_METADATA_KEYS = new Set(['archivedAt', 'archiveReason']);

  function isValidDate(value) {
    const match = DATE_PATTERN.exec(String(value || ''));
    if (!match) return false;
    const year = Number(match[1]);
    const month = Number(match[2]);
    const day = Number(match[3]);
    const date = new Date(Date.UTC(year, month - 1, day));
    return date.getUTCFullYear() === year &&
      date.getUTCMonth() === month - 1 &&
      date.getUTCDate() === day;
  }

  function threeMonthsBefore(dateValue) {
    if (!isValidDate(dateValue)) throw new TypeError('La fecha base debe tener formato YYYY-MM-DD.');
    const [year, month, day] = dateValue.split('-').map(Number);
    const monthIndex = year * 12 + month - 1 - 3;
    const targetYear = Math.floor(monthIndex / 12);
    const targetMonth = monthIndex - targetYear * 12;
    const lastDay = new Date(Date.UTC(targetYear, targetMonth + 1, 0)).getUTCDate();
    return `${String(targetYear).padStart(4, '0')}-${String(targetMonth + 1).padStart(2, '0')}-${String(Math.min(day, lastDay)).padStart(2, '0')}`;
  }

  function normalize(value, root = true) {
    if (Array.isArray(value)) return value.map(item => normalize(item, false));
    if (value && typeof value === 'object') {
      return Object.keys(value).sort().reduce((result, key) => {
        if (root && ARCHIVE_METADATA_KEYS.has(key)) return result;
        result[key] = normalize(value[key], false);
        return result;
      }, {});
    }
    return value;
  }

  function sameReservation(left, right) {
    return JSON.stringify(normalize(left)) === JSON.stringify(normalize(right));
  }

  function readSnapshotValue(snapshot) {
    return snapshot && typeof snapshot.val === 'function' ? snapshot.val() : null;
  }

  function createError(message, result) {
    const error = new Error(message);
    error.result = result;
    return error;
  }

  async function migrateOlderThan(db, cutoff, options = {}) {
    if (!db || typeof db.ref !== 'function') throw new TypeError('Se requiere una conexión válida a Realtime Database.');
    if (!isValidDate(cutoff)) throw new TypeError('El corte debe tener formato YYYY-MM-DD.');

    const batchSize = Math.max(1, Math.min(100, Number(options.batchSize) || 50));
    const maxBatches = Math.max(1, Number(options.maxBatches) || 20);
    const archiveMetadata = options.archiveMetadata || {};
    const onProgress = typeof options.onProgress === 'function' ? options.onProgress : () => {};
    let moved = 0;
    let batches = 0;

    while (batches < maxBatches) {
      const snapshot = await db.ref('reservas')
        .orderByChild('fecha')
        .startAt(MIN_DATE)
        .endAt(cutoff)
        .limitToFirst(batchSize)
        .once('value');
      const candidates = [];
      let invalidDateId = null;

      snapshot.forEach(child => {
        const reservation = child.val();
        if (!reservation || !isValidDate(reservation.fecha)) {
          invalidDateId = child.key;
          return;
        }
        if (reservation.fecha < cutoff) candidates.push({ id: child.key, reservation });
      });

      if (invalidDateId) {
        throw createError(`La reserva ${invalidDateId} tiene una fecha inválida; se detuvo la migración sin borrarla.`, {
          moved, batches, blockedId: invalidDateId
        });
      }
      if (!candidates.length) break;

      candidates.forEach(({ id, reservation }) => {
        if (typeof reservation.nombre !== 'string' || !reservation.nombre ||
            typeof reservation.hora !== 'string' || !reservation.hora) {
          throw createError(`La reserva ${id} no cumple los campos obligatorios para archivarse; se detuvo sin borrarla.`, {
            moved, batches, blockedId: id
          });
        }
      });

      const archiveSnapshots = await Promise.all(candidates.map(({ id }) =>
        db.ref(`reservas_archivadas/${id}`).once('value')
      ));
      const updates = {};
      candidates.forEach(({ id, reservation }, index) => {
        const existing = readSnapshotValue(archiveSnapshots[index]);
        if (existing && !sameReservation(existing, reservation)) {
          throw createError(`Ya existe una reserva distinta con el ID ${id} en el archivo; no se sobrescribió ni se borró.`, {
            moved, batches, blockedId: id
          });
        }
        if (!existing) {
          updates[`reservas_archivadas/${id}`] = {
            ...reservation,
            ...archiveMetadata
          };
        }
      });

      if (Object.keys(updates).length) await db.ref().update(updates);

      const verifiedArchiveSnapshots = await Promise.all(candidates.map(({ id }) =>
        db.ref(`reservas_archivadas/${id}`).once('value')
      ));
      const archiveMatches = candidates.map(({ reservation }, index) =>
        sameReservation(readSnapshotValue(verifiedArchiveSnapshots[index]), reservation)
      );
      if (archiveMatches.some(matches => !matches)) {
        const failedIndex = archiveMatches.findIndex(matches => !matches);
        throw createError(`No se verificó la copia archivada de ${candidates[failedIndex].id}; se conservaron las reservas activas.`, {
          moved, batches, blockedId: candidates[failedIndex].id
        });
      }

      const deleteResults = await Promise.all(candidates.map(({ id, reservation }) =>
        db.ref(`reservas/${id}`).transaction(current => {
          if (!current || !sameReservation(current, reservation)) return;
          return null;
        })
      ));
      const postWriteSnapshots = await Promise.all(candidates.map(({ id }) => Promise.all([
        db.ref(`reservas/${id}`).once('value'),
        db.ref(`reservas_archivadas/${id}`).once('value')
      ])));
      const verifiedMoves = candidates.filter((candidate, index) =>
        deleteResults[index] && deleteResults[index].committed &&
        readSnapshotValue(postWriteSnapshots[index][0]) === null &&
        sameReservation(readSnapshotValue(postWriteSnapshots[index][1]), candidate.reservation)
      ).length;
      moved += verifiedMoves;
      batches++;

      if (verifiedMoves !== candidates.length) {
        const failedIndex = candidates.findIndex((candidate, index) =>
          !deleteResults[index] || !deleteResults[index].committed ||
          readSnapshotValue(postWriteSnapshots[index][0]) !== null ||
          !sameReservation(readSnapshotValue(postWriteSnapshots[index][1]), candidate.reservation)
        );
        throw createError(`Se movieron ${verifiedMoves} de ${candidates.length} registros del lote ${batches}; revisa el estado antes de continuar.`, {
          moved, batches, blockedId: candidates[Math.max(0, failedIndex)].id
        });
      }

      onProgress({ moved, batches, batchSize });
      if (candidates.length < batchSize) break;
    }

    const remainingSnapshot = await db.ref('reservas')
      .orderByChild('fecha')
      .startAt(MIN_DATE)
      .endAt(cutoff)
      .limitToFirst(batchSize)
      .once('value');
    let remaining = false;
    remainingSnapshot.forEach(child => {
      const reservation = child.val();
      if (reservation && isValidDate(reservation.fecha) && reservation.fecha < cutoff) remaining = true;
    });

    return { moved, batches, remaining, complete: !remaining };
  }

  return { isValidDate, threeMonthsBefore, migrateOlderThan };
});
