import { parseReportPeriod } from '../utils/reportPeriod.js';

const categories = {
  all: { label: 'All categories' },
  operations: { label: 'Clinic Operations', scopes: ['ANALYTICS_OPERATIONS'] },
  clinical: { label: 'Clinical Activity', scopes: ['ANALYTICS_CLINICAL'] },
  campus: { label: 'Campus Health', scopes: ['ANALYTICS_SURVEILLANCE'] },
  pharmacy: { label: 'Pharmacy', scopes: ['ANALYTICS_PHARMACY', 'ANALYTICS_DISPENSING'] },
  headcount: { label: 'Campus Headcount', scopes: ['ANALYTICS_HEADCOUNT'] },
};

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
