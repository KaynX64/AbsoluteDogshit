// Convert a calendar day, month, or year into an inclusive start and exclusive end.
function parsePeriod(period) {
  if (!/^\d{4}(?:-\d{2}(?:-\d{2})?)?$/.test(period)) return null;
  const [year, month, day] = period.split('-').map(Number);
  if (year < 1000 || year > 9998) return null;
  const start = new Date(Date.UTC(year, (month ?? 1) - 1, day ?? 1));
  if (!start.toISOString().startsWith(period)) return null;

  const end = new Date(start);
  if (day !== undefined) end.setUTCDate(end.getUTCDate() + 1);
  else if (month !== undefined) end.setUTCMonth(end.getUTCMonth() + 1);
  else end.setUTCFullYear(year + 1);
  return { start: start.toISOString().slice(0, 10), end: end.toISOString().slice(0, 10) };
}

// A custom period uses YYYY-MM-DD..YYYY-MM-DD and includes both dates.
export function parseReportPeriod(period) {
  if (typeof period !== 'string') return null;
  const [start, end, ...extra] = period.split('..');
  if (end === undefined) {
    const range = parsePeriod(start);
    return range && { range, label: start };
  }
  if (extra.length || start.length !== 10 || end.length !== 10 || start > end) return null;
  const firstDay = parsePeriod(start);
  const lastDay = parsePeriod(end);
  if (!firstDay || !lastDay) return null;
  return { range: { start: firstDay.start, end: lastDay.end }, label: `${start} to ${end}` };
}
