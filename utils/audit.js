const AuditLog = require('../models/AuditLog');

// Fire-and-forget: a failed audit write must never break the request.
function audit(req, action, target = {}, meta = {}) {
  const actor = req.user || null;
  AuditLog.create({
    actor: actor ? actor._id : undefined,
    actorName: actor ? actor.name : meta.email || 'anonymous',
    actorRole: actor ? actor.role : undefined,
    action,
    targetType: target.type,
    targetId: target.id ? String(target.id) : undefined,
    targetLabel: target.label,
    ip: req.ip,
    meta: { ...meta, email: undefined },
  }).catch((err) => console.error('audit failed:', err.message));
}

module.exports = { audit };
