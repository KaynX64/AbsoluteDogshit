// Applies the incident archive permission to admin requests and preserves patient access checks.

import { requirePermission } from '../middleware/rbac.js';

// Administrative archive review is independent of operational responder duty.
// Live emergency access, pending work and filing retain their responder guards.
export const requireIncidentRecordsView = requirePermission('INCIDENT_RECORDS_VIEW');

// The documents route also serves a patient's own report to non-admin accounts.
// Require the incident archive grant for requests using an administrator account.
export function requireIncidentRecordsViewForAdmin(req, res, next) {
  if (req.user.roles?.includes('ADMIN')) return requireIncidentRecordsView(req, res, next);
  next();
}
