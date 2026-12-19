const mongoose = require('mongoose');
const ParkingTransaction = require('../models/ParkingTransaction');
const Vehicle = require('../models/Vehicle');
const { logAudit } = require('../models/AuditLog');
const { TRANSACTION_STATUSES } = require('../utils/constants');
const { processEntry, processExit } = require('../services/parkingService');

const SORT_WHITELIST = ['entryTime', 'exitTime', 'durationMinutes', 'status', 'createdAt'];

const getCurrentUserId = (req) => req.user.id || req.user._id;

const populateTransaction = (query) =>
  query
    .populate('vehicleId', 'vehicleNumber vehicleType ownerId registrationStatus')
    .populate({
      path: 'slotId',
      select: 'slotCode vehicleCategory status maintenanceNote areaId',
      populate: { path: 'areaId', select: 'areaName location floor' },
    })
    .populate('entryStaffId', 'name email role')
    .populate('exitStaffId', 'name email role')
    .populate('reservationId', 'startTime endTime status qrToken');

const recordEntry = async (req, res, next) => {
  try {
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const transaction = await processEntry({
      reservationId: body.reservationId,
      vehicleId: body.vehicleId,
      slotId: body.slotId,
      staffId: getCurrentUserId(req),
    });

    await logAudit({
      actorId: getCurrentUserId(req),
      action: 'PARKING_ENTRY',
      resourceType: 'ParkingTransaction',
      resourceId: transaction._id,
      outcome: 'Success',
      metadata: {
        vehicleId: transaction.vehicleId?._id || transaction.vehicleId,
        slotId: transaction.slotId?._id || transaction.slotId,
        reservationId: transaction.reservationId?._id || transaction.reservationId || null,
      },
    });

    return res.status(201).json({
      success: true,
      message: 'Vehicle entry recorded successfully.',
      data: { transaction },
    });
  } catch (err) {
    next(err);
  }
};

const recordExit = async (req, res, next) => {
  try {
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const transaction = await processExit({
      transactionId: req.params.id,
      staffId: getCurrentUserId(req),
      nextSlotStatus: body.nextSlotStatus,
      maintenanceNote: body.maintenanceNote,
      exitNote: body.exitNote,
    });

    await logAudit({
      actorId: getCurrentUserId(req),
      action: 'PARKING_EXIT',
      resourceType: 'ParkingTransaction',
      resourceId: transaction._id,
      outcome: 'Success',
      metadata: {
        vehicleId: transaction.vehicleId?._id || transaction.vehicleId,
        slotId: transaction.slotId?._id || transaction.slotId,
        durationMinutes: transaction.durationMinutes,
        nextSlotStatus: body.nextSlotStatus || 'Available',
      },
    });

    return res.status(200).json({
      success: true,
      message: 'Vehicle exit recorded successfully.',
      data: { transaction },
    });
  } catch (err) {
    next(err);
  }
};

const getTransactions = async (req, res, next) => {
  try {
    const { vehicleId, slotId, status, startDate, endDate, sort, order } = req.query;
    const filter = {};

    if (req.user.role === 'user') {
      const ownedVehicles = await Vehicle.find({ ownerId: getCurrentUserId(req) }).select('_id');
      const ownedIds = ownedVehicles.map((v) => v._id);
      filter.vehicleId = { $in: ownedIds };
    } else {
      if (vehicleId !== undefined && vehicleId !== '') {
        if (!mongoose.isValidObjectId(vehicleId)) {
          return res.status(400).json({
            success: false,
            message: 'Invalid vehicleId query parameter.',
          });
        }
        filter.vehicleId = vehicleId;
      }
      if (slotId !== undefined && slotId !== '') {
        if (!mongoose.isValidObjectId(slotId)) {
          return res.status(400).json({
            success: false,
            message: 'Invalid slotId query parameter.',
          });
        }
        filter.slotId = slotId;
      }
    }

    if (status !== undefined && status !== '') {
      if (!TRANSACTION_STATUSES.includes(status)) {
        return res.status(400).json({
          success: false,
          message: `Invalid status. Allowed values: ${TRANSACTION_STATUSES.join(', ')}`,
        });
      }
      filter.status = status;
    }

    if ((startDate !== undefined && startDate !== '') || (endDate !== undefined && endDate !== '')) {
      filter.entryTime = {};
      if (startDate !== undefined && startDate !== '') {
        const start = new Date(startDate);
        if (Number.isNaN(start.getTime())) {
          return res.status(400).json({
            success: false,
            message: 'Invalid startDate query parameter.',
          });
        }
        filter.entryTime.$gte = start;
      }
      if (endDate !== undefined && endDate !== '') {
        const end = new Date(endDate);
        if (Number.isNaN(end.getTime())) {
          return res.status(400).json({
            success: false,
            message: 'Invalid endDate query parameter.',
          });
        }
        filter.entryTime.$lte = end;
      }
    }

    const sortField = SORT_WHITELIST.includes(sort) ? sort : 'entryTime';
    const sortDirection = order === 'asc' ? 1 : -1;
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limit = Math.min(100, Math.max(1, parseInt(req.query.limit, 10) || 10));
    const skip = (page - 1) * limit;

    const [transactions, total] = await Promise.all([
      populateTransaction(
        ParkingTransaction.find(filter)
          .sort({ [sortField]: sortDirection })
          .skip(skip)
          .limit(limit)
      ),
      ParkingTransaction.countDocuments(filter),
    ]);

    return res.status(200).json({
      success: true,
      data: {
        transactions,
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

const getTransactionById = async (req, res, next) => {
  try {
    const transaction = await populateTransaction(ParkingTransaction.findById(req.params.id));
    if (!transaction) {
      return res.status(404).json({
        success: false,
        message: 'Parking transaction not found.',
      });
    }

    const isStaffOrAdmin = req.user.role === 'staff' || req.user.role === 'admin';
    const ownerId =
      transaction.vehicleId && transaction.vehicleId.ownerId
        ? transaction.vehicleId.ownerId.toString()
        : null;
    const isOwner = ownerId && ownerId === getCurrentUserId(req).toString();

    if (!isStaffOrAdmin && !isOwner) {
      return res.status(403).json({
        success: false,
        message: 'Forbidden: you do not have permission to view this transaction.',
      });
    }

    return res.status(200).json({
      success: true,
      data: { transaction },
    });
  } catch (err) {
    next(err);
  }
};

module.exports = {
  recordEntry,
  recordExit,
  getTransactions,
  getTransactionById,
};
