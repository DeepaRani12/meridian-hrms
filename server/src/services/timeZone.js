export function formatDateInTimeZone(date, timeZone) {
  return new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(date);
}

export function localDateTimeToUtc(dateText, timeText, timeZone) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateText) || !/^\d{2}:\d{2}$/.test(timeText)) throw new Error('Invalid local date or time');
  const [year, month, day] = dateText.split('-').map(Number);
  const [hour, minute] = timeText.split(':').map(Number);
  const target = Date.UTC(year, month - 1, day, hour, minute);
  const check = new Date(target);
  if (check.getUTCFullYear() !== year || check.getUTCMonth() + 1 !== month || check.getUTCDate() !== day || hour > 23 || minute > 59) throw new Error('Invalid local date or time');
  let candidate = target;
  for (let iteration = 0; iteration < 4; iteration += 1) {
    const parts = new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(new Date(candidate));
    const map = Object.fromEntries(parts.map(({ type, value }) => [type, value]));
    const observed = Date.UTC(Number(map.year), Number(map.month) - 1, Number(map.day), Number(map.hour), Number(map.minute));
    const delta = target - observed;
    candidate += delta;
    if (delta === 0) {
      const format = (instant) => {
        const parts = new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(new Date(instant));
        const map = Object.fromEntries(parts.map(({ type, value }) => [type, value]));
        return `${map.year}-${map.month}-${map.day}T${map.hour}:${map.minute}`;
      };
      if (format(candidate) !== `${dateText}T${timeText}`) throw new Error('Invalid local time');
      for (const offset of [-120, -90, -60, -30, 30, 60, 90, 120]) {
        if (format(candidate + offset * 60_000) === `${dateText}T${timeText}`) throw new Error('Ambiguous local time');
      }
      return new Date(candidate);
    }
  }
  throw new Error('The local time is invalid or ambiguous in the configured timezone');
}
