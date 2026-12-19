const mongoose = require('mongoose');
const { AUDIT_OUTCOMES } = require('../utils/constants');

const SENSITIVE_KEY_REGEX = /password|passwordhash|token|jwt|secret|authorization|cookie|apikey/i;
const MAX_DEPTH = 5;

const auditLogSchema = new mongoose.Schema({
  actorId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    default: null,
  },
  action: {
    type: String,
    required: true,
    trim: true,
  },
  resourceType: {
    type: String,
    required: true,
    trim: true,
  },
  resourceId: {
    type: String,
    default: null,
    trim: true,
  },
  outcome: {
    type: String,
    enum: AUDIT_OUTCOMES,
    required: true,
  },
  metadata: {
    type: mongoose.Schema.Types.Mixed,
    default: {},
  },
  timestamp: {
    type: Date,
    default: Date.now,
  },
});

auditLogSchema.index({ timestamp: -1 });
auditLogSchema.index({ actorId: 1, timestamp: -1 });
auditLogSchema.index({ action: 1, outcome: 1 });

const sanitizeMetadata = (value, seen = new WeakSet(), depth = 0) => {
  if (value === null || value === undefined) return value;
  if (typeof value !== 'object') return value;
  if (value instanceof Date) return value.toISOString();
  if (value instanceof mongoose.Types.ObjectId) return value.toString();
  if (depth >= MAX_DEPTH) return '[MaxDepth]';

  if (seen.has(value)) return '[Circular]';
  seen.add(value);

  if (Array.isArray(value)) {
    return value.map((item) => sanitizeMetadata(item, seen, depth + 1));
  }

  const sanitized = {};
  for (const [key, val] of Object.entries(value)) {
    if (SENSITIVE_KEY_REGEX.test(key)) {
      continue;
    }
    sanitized[key] = sanitizeMetadata(val, seen, depth + 1);
  }
  return sanitized;
};

const AuditLog = mongoose.model('AuditLog', auditLogSchema);

const logAudit = async ({
  actorId = null,
  action,
  resourceType,
  resourceId = null,
  outcome,
  metadata = {},
}) => {
  try {
    await AuditLog.create({
      actorId: actorId || null,
      action,
      resourceType,
      resourceId: resourceId !== null && resourceId !== undefined ? String(resourceId) : null,
      outcome,
      metadata: sanitizeMetadata(metadata),
    });
  } catch (err) {
    console.warn(`[AuditLog] Warning: Failed to record audit log — ${err.message}`);
  }
};

AuditLog.logAudit = logAudit;
AuditLog.sanitizeMetadata = sanitizeMetadata;

module.exports = AuditLog;
