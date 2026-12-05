import AuditEvent from '../models/AuditEvent.js';

export function recordAudit({ actor, subject, action, entityType, entityId, outcome = 'success', reasonCode, metadata = {} }) {
  return AuditEvent.create({ actor, subject, action, entityType, entityId, outcome, reasonCode, metadata });
}
