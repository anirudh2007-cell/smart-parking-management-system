const mongoose = require('mongoose');
const AuditLog = require('../models/AuditLog');
const { AUDIT_OUTCOMES } = require('../utils/constants');

const SORT_WHITELIST = ['timestamp', 'action', 'outcome', 'resourceType'];

const escapeRegex = (str) => str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const getAuditLogs = async (req, res, next) => {
  try {
    const { action, actorId, resourceType, outcome, startDate, endDate, sort, order } = req.query;
    const filter = {};

    if (action !== undefined && action !== '') {
      filter.action = new RegExp(escapeRegex(String(action).trim()), 'i');
    }

    if (actorId !== undefined && actorId !== '') {
      if (!mongoose.isValidObjectId(actorId)) {
        return res.status(400).json({
          success: false,
          message: 'Invalid actorId query parameter.',
        });
      }
      filter.actorId = actorId;
    }

    if (resourceType !== undefined && resourceType !== '') {
      filter.resourceType = String(resourceType).trim();
    }

    if (outcome !== undefined && outcome !== '') {
      if (!AUDIT_OUTCOMES.includes(outcome)) {
        return res.status(400).json({
          success: false,
          message: `Invalid outcome. Allowed values: ${AUDIT_OUTCOMES.join(', ')}`,
        });
      }
      filter.outcome = outcome;
    }

    if ((startDate !== undefined && startDate !== '') || (endDate !== undefined && endDate !== '')) {
      filter.timestamp = {};
      if (startDate !== undefined && startDate !== '') {
        const start = new Date(startDate);
        if (Number.isNaN(start.getTime())) {
          return res.status(400).json({
            success: false,
            message: 'Invalid startDate query parameter.',
          });
        }
        filter.timestamp.$gte = start;
      }
      if (endDate !== undefined && endDate !== '') {
        const end = new Date(endDate);
        if (Number.isNaN(end.getTime())) {
          return res.status(400).json({
            success: false,
            message: 'Invalid endDate query parameter.',
          });
        }
        filter.timestamp.$lte = end;
      }
    }

    const sortField = SORT_WHITELIST.includes(sort) ? sort : 'timestamp';
    const sortDirection = order === 'asc' ? 1 : -1;
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limit = Math.min(100, Math.max(1, parseInt(req.query.limit, 10) || 20));
    const skip = (page - 1) * limit;

    const [logs, total] = await Promise.all([
      AuditLog.find(filter)
        .populate('actorId', 'name email role')
        .sort({ [sortField]: sortDirection })
        .skip(skip)
        .limit(limit),
      AuditLog.countDocuments(filter),
    ]);

    return res.status(200).json({
      success: true,
      data: {
        logs,
        pagination: {
          total,
          page,
          limit,
          totalPages: Math.ceil(total / limit) || 1,
        },
      },
    });
  } catch (err) {
    next(err);
  }
};

module.exports = {
  getAuditLogs,
};
