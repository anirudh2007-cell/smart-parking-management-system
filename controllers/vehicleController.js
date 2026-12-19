const mongoose = require('mongoose');
const Vehicle = require('../models/Vehicle');
const { logAudit } = require('../models/AuditLog');
const { VEHICLE_TYPES } = require('../utils/constants');

const VEHICLE_NUMBER_REGEX = /^[A-Z0-9-]{4,15}$/;
const SORT_WHITELIST = ['vehicleNumber', 'vehicleType', 'createdAt'];
const REGISTRATION_STATUSES = ['Active', 'Inactive'];

const escapeRegex = (str) => str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const createVehicle = async (req, res, next) => {
  try {
    const normalizedNumber = String(req.body.vehicleNumber).trim().toUpperCase();
    if (!VEHICLE_NUMBER_REGEX.test(normalizedNumber)) {
      return res.status(400).json({
        success: false,
        message: 'Invalid vehicleNumber. Must be 4-15 alphanumeric characters or hyphens.',
      });
    }

    const { vehicleType, registrationStatus } = req.body;
    if (!VEHICLE_TYPES.includes(vehicleType)) {
      return res.status(400).json({
        success: false,
        message: `Invalid vehicleType. Allowed values: ${VEHICLE_TYPES.join(', ')}`,
      });
    }

    const status = registrationStatus || 'Active';
    if (!REGISTRATION_STATUSES.includes(status)) {
      return res.status(400).json({
        success: false,
        message: `Invalid registrationStatus. Allowed values: ${REGISTRATION_STATUSES.join(', ')}`,
      });
    }

    const vehicle = await Vehicle.create({
      vehicleNumber: normalizedNumber,
      vehicleType,
      ownerId: req.user.id,
      registrationStatus: status,
    });

    await logAudit({
      actorId: req.user.id,
      action: 'VEHICLE_CREATE',
      resourceType: 'Vehicle',
      resourceId: vehicle._id,
      outcome: 'Success',
      metadata: { vehicleNumber: vehicle.vehicleNumber, vehicleType: vehicle.vehicleType },
    });

    return res.status(201).json({
      success: true,
      message: 'Vehicle registered successfully.',
      data: { vehicle },
    });
  } catch (err) {
    if (err.code === 11000) {
      return res.status(409).json({
        success: false,
        message: 'A vehicle with this vehicleNumber already exists.',
      });
    }
    next(err);
  }
};

const getVehicles = async (req, res, next) => {
  try {
    const { vehicleType, registrationStatus, ownerId, search, sort, order } = req.query;
    const filter = {};

    if (req.user.role === 'user') {
      filter.ownerId = req.user.id;
    } else if (ownerId !== undefined && ownerId !== '') {
      if (!mongoose.isValidObjectId(ownerId)) {
        return res.status(400).json({
          success: false,
          message: 'Invalid ownerId query parameter.',
        });
      }
      filter.ownerId = ownerId;
    }

    if (vehicleType && VEHICLE_TYPES.includes(vehicleType)) {
      filter.vehicleType = vehicleType;
    }
    if (registrationStatus && REGISTRATION_STATUSES.includes(registrationStatus)) {
      filter.registrationStatus = registrationStatus;
    }
    if (search && typeof search === 'string' && search.trim() !== '') {
      filter.vehicleNumber = new RegExp(escapeRegex(search.trim()), 'i');
    }

    const sortField = SORT_WHITELIST.includes(sort) ? sort : 'createdAt';
    const sortDirection = order === 'asc' ? 1 : -1;
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limit = Math.min(100, Math.max(1, parseInt(req.query.limit, 10) || 10));
    const skip = (page - 1) * limit;

    const [vehicles, total] = await Promise.all([
      Vehicle.find(filter)
        .populate('ownerId', 'name email role')
        .sort({ [sortField]: sortDirection })
        .skip(skip)
        .limit(limit),
      Vehicle.countDocuments(filter),
    ]);

    return res.status(200).json({
      success: true,
      data: {
        vehicles,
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

const updateVehicle = async (req, res, next) => {
  try {
    const vehicle = await Vehicle.findById(req.params.id);
    if (!vehicle) {
      return res.status(404).json({
        success: false,
        message: 'Vehicle not found.',
      });
    }

    const isOwner = vehicle.ownerId.toString() === req.user.id.toString();
    if (!isOwner && req.user.role !== 'admin') {
      return res.status(403).json({
        success: false,
        message: 'Forbidden: you do not have permission to update this vehicle.',
      });
    }

    if (req.body.vehicleNumber !== undefined) {
      const normalizedNumber = String(req.body.vehicleNumber).trim().toUpperCase();
      if (!VEHICLE_NUMBER_REGEX.test(normalizedNumber)) {
        return res.status(400).json({
          success: false,
          message: 'Invalid vehicleNumber. Must be 4-15 alphanumeric characters or hyphens.',
        });
      }
      vehicle.vehicleNumber = normalizedNumber;
    }

    if (req.body.vehicleType !== undefined) {
      if (!VEHICLE_TYPES.includes(req.body.vehicleType)) {
        return res.status(400).json({
          success: false,
          message: `Invalid vehicleType. Allowed values: ${VEHICLE_TYPES.join(', ')}`,
        });
      }
      vehicle.vehicleType = req.body.vehicleType;
    }

    if (req.body.registrationStatus !== undefined) {
      if (!REGISTRATION_STATUSES.includes(req.body.registrationStatus)) {
        return res.status(400).json({
          success: false,
          message: `Invalid registrationStatus. Allowed values: ${REGISTRATION_STATUSES.join(', ')}`,
        });
      }
      vehicle.registrationStatus = req.body.registrationStatus;
    }

    await vehicle.save();

    await logAudit({
      actorId: req.user.id,
      action: 'VEHICLE_UPDATE',
      resourceType: 'Vehicle',
      resourceId: vehicle._id,
      outcome: 'Success',
      metadata: { vehicleNumber: vehicle.vehicleNumber, vehicleType: vehicle.vehicleType },
    });

    return res.status(200).json({
      success: true,
      message: 'Vehicle updated successfully.',
      data: { vehicle },
    });
  } catch (err) {
    if (err.code === 11000) {
      return res.status(409).json({
        success: false,
        message: 'A vehicle with this vehicleNumber already exists.',
      });
    }
    next(err);
  }
};

const deleteVehicle = async (req, res, next) => {
  try {
    const vehicle = await Vehicle.findById(req.params.id);
    if (!vehicle) {
      return res.status(404).json({
        success: false,
        message: 'Vehicle not found.',
      });
    }

    const isOwner = vehicle.ownerId.toString() === req.user.id.toString();
    if (!isOwner && req.user.role !== 'admin') {
      return res.status(403).json({
        success: false,
        message: 'Forbidden: you do not have permission to delete this vehicle.',
      });
    }

    await vehicle.deleteOne();

    await logAudit({
      actorId: req.user.id,
      action: 'VEHICLE_DELETE',
      resourceType: 'Vehicle',
      resourceId: vehicle._id,
      outcome: 'Success',
      metadata: { vehicleNumber: vehicle.vehicleNumber },
    });

    return res.status(200).json({
      success: true,
      message: 'Vehicle deleted successfully.',
    });
  } catch (err) {
    next(err);
  }
};

module.exports = {
  createVehicle,
  getVehicles,
  updateVehicle,
  deleteVehicle,
};
