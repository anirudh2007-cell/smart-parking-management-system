const mongoose = require('mongoose');
const ParkingArea = require('../models/ParkingArea');
const ParkingSlot = require('../models/ParkingSlot');
const { logAudit } = require('../models/AuditLog');
const { VEHICLE_TYPES, SLOT_STATUSES } = require('../utils/constants');

const AREA_SORT_WHITELIST = ['areaName', 'floor', 'capacity', 'createdAt'];
const SLOT_SORT_WHITELIST = ['slotCode', 'vehicleCategory', 'status', 'createdAt'];
const DISALLOWED_INITIAL_STATUSES = ['Occupied', 'Reserved'];

const escapeRegex = (str) => str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const createParkingArea = async (req, res, next) => {
  try {
    const { areaName, location, floor, capacity } = req.body;
    const numericCapacity = Number(capacity);

    if (!Number.isInteger(numericCapacity) || numericCapacity < 1) {
      return res.status(400).json({
        success: false,
        message: 'capacity must be a positive integer (>= 1).',
      });
    }

    const area = await ParkingArea.create({
      areaName: String(areaName).trim(),
      location: String(location).trim(),
      floor: String(floor).trim(),
      capacity: numericCapacity,
    });

    await logAudit({
      actorId: req.user.id,
      action: 'AREA_CREATE',
      resourceType: 'ParkingArea',
      resourceId: area._id,
      outcome: 'Success',
      metadata: { areaName: area.areaName, floor: area.floor, capacity: area.capacity },
    });

    return res.status(201).json({
      success: true,
      message: 'Parking area created successfully.',
      data: { area },
    });
  } catch (err) {
    if (err.code === 11000) {
      return res.status(409).json({
        success: false,
        message: 'A parking area with this areaName and floor already exists.',
      });
    }
    next(err);
  }
};

const getParkingAreas = async (req, res, next) => {
  try {
    const { search, floor, sort, order } = req.query;
    const filter = {};

    if (search && typeof search === 'string' && search.trim() !== '') {
      const safePattern = new RegExp(escapeRegex(search.trim()), 'i');
      filter.$or = [{ areaName: safePattern }, { location: safePattern }];
    }
    if (floor && typeof floor === 'string' && floor.trim() !== '') {
      filter.floor = floor.trim();
    }

    const sortField = AREA_SORT_WHITELIST.includes(sort) ? sort : 'createdAt';
    const sortDirection = order === 'asc' ? 1 : -1;
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limit = Math.min(100, Math.max(1, parseInt(req.query.limit, 10) || 10));
    const skip = (page - 1) * limit;

    const [areas, total] = await Promise.all([
      ParkingArea.find(filter)
        .sort({ [sortField]: sortDirection })
        .skip(skip)
        .limit(limit),
      ParkingArea.countDocuments(filter),
    ]);

    return res.status(200).json({
      success: true,
      data: {
        areas,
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

const createParkingSlot = async (req, res, next) => {
  try {
    const { slotCode, areaId, vehicleCategory, status, maintenanceNote } = req.body;

    if (!mongoose.isValidObjectId(areaId)) {
      return res.status(400).json({
        success: false,
        message: 'Invalid areaId.',
      });
    }

    const area = await ParkingArea.findById(areaId);
    if (!area) {
      return res.status(404).json({
        success: false,
        message: 'Parking area not found.',
      });
    }

    if (!VEHICLE_TYPES.includes(vehicleCategory)) {
      return res.status(400).json({
        success: false,
        message: `Invalid vehicleCategory. Allowed values: ${VEHICLE_TYPES.join(', ')}`,
      });
    }

    const initialStatus = status || 'Available';
    if (!SLOT_STATUSES.includes(initialStatus)) {
      return res.status(400).json({
        success: false,
        message: `Invalid status. Allowed values: ${SLOT_STATUSES.join(', ')}`,
      });
    }
    if (DISALLOWED_INITIAL_STATUSES.includes(initialStatus)) {
      return res.status(400).json({
        success: false,
        message: `Cannot create a parking slot directly as '${initialStatus}'.`,
      });
    }

    const slot = await ParkingSlot.create({
      slotCode: String(slotCode).trim().toUpperCase(),
      areaId,
      vehicleCategory,
      status: initialStatus,
      maintenanceNote: maintenanceNote !== undefined ? String(maintenanceNote).trim() : '',
    });

    await logAudit({
      actorId: req.user.id,
      action: 'SLOT_CREATE',
      resourceType: 'ParkingSlot',
      resourceId: slot._id,
      outcome: 'Success',
      metadata: { slotCode: slot.slotCode, vehicleCategory: slot.vehicleCategory },
    });

    return res.status(201).json({
      success: true,
      message: 'Parking slot created successfully.',
      data: { slot },
    });
  } catch (err) {
    if (err.code === 11000) {
      return res.status(409).json({
        success: false,
        message: 'A parking slot with this slotCode already exists.',
      });
    }
    next(err);
  }
};

const getParkingSlots = async (req, res, next) => {
  try {
    const { areaId, vehicleCategory, status, search, sort, order } = req.query;
    const filter = {};

    if (areaId !== undefined && areaId !== '') {
      if (!mongoose.isValidObjectId(areaId)) {
        return res.status(400).json({
          success: false,
          message: 'Invalid areaId query parameter.',
        });
      }
      filter.areaId = areaId;
    }

    if (vehicleCategory && VEHICLE_TYPES.includes(vehicleCategory)) {
      filter.vehicleCategory = vehicleCategory;
    }
    if (status && SLOT_STATUSES.includes(status)) {
      filter.status = status;
    }
    if (search && typeof search === 'string' && search.trim() !== '') {
      filter.slotCode = new RegExp(escapeRegex(search.trim()), 'i');
    }

    const sortField = SLOT_SORT_WHITELIST.includes(sort) ? sort : 'createdAt';
    const sortDirection = order === 'asc' ? 1 : -1;
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limit = Math.min(100, Math.max(1, parseInt(req.query.limit, 10) || 10));
    const skip = (page - 1) * limit;

    const [slots, total] = await Promise.all([
      ParkingSlot.find(filter)
        .populate('areaId', 'areaName location floor')
        .sort({ [sortField]: sortDirection })
        .skip(skip)
        .limit(limit),
      ParkingSlot.countDocuments(filter),
    ]);

    return res.status(200).json({
      success: true,
      data: {
        slots,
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

const updateSlotStatus = async (req, res, next) => {
  try {
    const { status, maintenanceNote } = req.body;

    if (!SLOT_STATUSES.includes(status)) {
      return res.status(400).json({
        success: false,
        message: `Invalid status. Allowed values: ${SLOT_STATUSES.join(', ')}`,
      });
    }

    const slot = await ParkingSlot.findById(req.params.id);
    if (!slot) {
      return res.status(404).json({
        success: false,
        message: 'Parking slot not found.',
      });
    }

    if (slot.status === 'Occupied' && status !== 'Occupied') {
      return res.status(409).json({
        success: false,
        message: 'Cannot manually override an Occupied slot. Close its active parking transaction first.',
      });
    }

    const previousStatus = slot.status;
    slot.status = status;
    if (maintenanceNote !== undefined) {
      slot.maintenanceNote = String(maintenanceNote).trim();
    } else if (status === 'Available') {
      slot.maintenanceNote = '';
    }

    await slot.save();

    await logAudit({
      actorId: req.user.id,
      action: 'SLOT_STATUS_UPDATE',
      resourceType: 'ParkingSlot',
      resourceId: slot._id,
      outcome: 'Success',
      metadata: { previousStatus, newStatus: slot.status },
    });

    return res.status(200).json({
      success: true,
      message: 'Parking slot status updated successfully.',
      data: { slot },
    });
  } catch (err) {
    next(err);
  }
};

module.exports = {
  createParkingArea,
  getParkingAreas,
  createParkingSlot,
  getParkingSlots,
  updateSlotStatus,
};
