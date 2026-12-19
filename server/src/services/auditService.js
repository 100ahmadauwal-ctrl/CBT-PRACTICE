const AuditLog = require('../models/AuditLog');
const config = require('../config/env');

/**
 * Records an action. Never throws: a failed audit write must not break the request.
 * @param {import('express').Request|null} req
 */
async function audit(req, { action, entity, entityId, summary, meta, actor } = {}) {
  try {
    const who = actor || req?.user;
    await AuditLog.create({
      actor: who?._id,
      actorName: who ? `${who.name} (${who.regNumber})` : 'System',
      actorRole: who?.role || 'system',
      action,
      entity,
      entityId: entityId ? String(entityId) : undefined,
      summary,
      meta,
      ip: req?.ip,
    });
  } catch (err) {
    if (!config.isTest) {
      // eslint-disable-next-line no-console
      console.error('Audit log write failed:', err.message);
    }
  }
}

module.exports = { audit };
