const ZONE = 'America/Santiago';
const REMINDER_LEAD_MS = 3 * 60 * 60 * 1000;
const REMINDER_WINDOW_MS = 5 * 60 * 1000;

const dateTimeFormatter = new Intl.DateTimeFormat('en-CA', {
  timeZone: ZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23'
});

function localParts(epochMs) {
  return Object.fromEntries(dateTimeFormatter.formatToParts(new Date(epochMs))
    .filter(part => part.type !== 'literal')
    .map(part => [part.type, Number(part.value)]));
}

function partsMatch(left, right) {
  return left.year === right.year && left.month === right.month && left.day === right.day &&
    left.hour === right.hour && left.minute === right.minute;
}

export function chileWallClockToEpoch(date, time) {
  const dateMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(date || ''));
  const timeMatch = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(String(time || '').slice(0, 5));
  if (!dateMatch || !timeMatch) return null;

  const target = {
    year: Number(dateMatch[1]),
    month: Number(dateMatch[2]),
    day: Number(dateMatch[3]),
    hour: Number(timeMatch[1]),
    minute: Number(timeMatch[2])
  };
  const naiveEpoch = Date.UTC(
    target.year, target.month - 1, target.day, target.hour, target.minute
  );
  const candidates = new Set();
  for (const sampleOffset of [-36, 0, 36]) {
    const sampleEpoch = naiveEpoch + sampleOffset * 60 * 60 * 1000;
    const sampleLocal = localParts(sampleEpoch);
    const sampleAsUtc = Date.UTC(
      sampleLocal.year, sampleLocal.month - 1, sampleLocal.day,
      sampleLocal.hour, sampleLocal.minute
    );
    const epoch = naiveEpoch - (sampleAsUtc - sampleEpoch);
    if (partsMatch(localParts(epoch), target)) candidates.add(epoch);
  }
  return candidates.size ? Math.min(...candidates) : null;
}

export function chileDateAt(epochMs) {
  const parts = localParts(epochMs);
  return `${String(parts.year).padStart(4, '0')}-${String(parts.month).padStart(2, '0')}-${String(parts.day).padStart(2, '0')}`;
}

export function reminderDateRange(nowMs) {
  return {
    start: chileDateAt(nowMs + REMINDER_LEAD_MS - REMINDER_WINDOW_MS),
    end: chileDateAt(nowMs + REMINDER_LEAD_MS + REMINDER_WINDOW_MS)
  };
}

export function isReminderDue(startEpochMs, nowMs) {
  return Number.isFinite(startEpochMs) &&
    Math.abs(startEpochMs - nowMs - REMINDER_LEAD_MS) <= REMINDER_WINDOW_MS;
}

export function scheduleId(date, time) {
  return `${date}_${String(time || '').slice(0, 5).replace(':', '')}`;
}
