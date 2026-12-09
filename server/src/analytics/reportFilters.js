const categories = {
  all: { label: 'All categories' },
  operations: { label: 'Clinic Operations', scopes: ['ANALYTICS_OPERATIONS'] },
  clinical: { label: 'Clinical Activity', scopes: ['ANALYTICS_CLINICAL'] },
  campus: { label: 'Campus Health', scopes: ['ANALYTICS_SURVEILLANCE'] },
  pharmacy: { label: 'Pharmacy', scopes: ['ANALYTICS_PHARMACY', 'ANALYTICS_DISPENSING'] },
  headcount: { label: 'Campus Headcount', scopes: ['ANALYTICS_HEADCOUNT'] },
};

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
function parseReportPeriod(period) {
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

export function selectReportFilters(req, res, next) {
  const { category = 'all', period } = req.query;
  if (typeof category !== 'string' || !Object.hasOwn(categories, category)) {
    return res.status(400).json({ error: 'Choose a valid report category.' });
  }
  const selection = period === undefined ? null : parseReportPeriod(period);
  if (period !== undefined && !selection) {
    return res.status(400).json({ error: 'Choose a valid date range, day, month, or year.' });
  }
  const { range, label: periodLabel } = selection ?? {};
  const { label, scopes: categoryScopes } = categories[category];
  const scopes = categoryScopes
    ? new Set(categoryScopes.filter(scope => req.analyticsScopes.has(scope)))
    : req.analyticsScopes;
  if (!scopes.size) {
    return res.status(403).json({ error: 'You no longer have access to this report category.', code: 'ANALYTICS_CATEGORY_DENIED' });
  }
  const details = [label, periodLabel ? `Activity period: ${periodLabel} (clinic calendar)` : 'Default reporting periods'];
  const snapshots = [
    scopes.has('ANALYTICS_HEADCOUNT') && 'campus headcount',
    scopes.has('ANALYTICS_SURVEILLANCE') && 'health-risk profiles',
    (scopes.has('ANALYTICS_PHARMACY') || scopes.has('ANALYTICS_DISPENSING')) && 'stock figures',
  ].filter(Boolean);
  if (periodLabel && snapshots.length) details.push(`Current data: ${snapshots.join(', ')}.`);
  req.analyticsReport = {
    scopes, range, period: periodLabel,
    details: req.query.category === undefined && period === undefined ? null : details,
  };
  next();
}
