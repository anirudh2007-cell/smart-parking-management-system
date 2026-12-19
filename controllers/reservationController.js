const crypto = require('crypto');
const mongoose = require('mongoose');
const Reservation = require('../models/Reservation');
const Vehicle = require('../models/Vehicle');
const ParkingSlot = require('../models/ParkingSlot');
const { logAudit } = require('../models/AuditLog');
const { VEHICLE_TYPES, RESERVATION_STATUSES } = require('../utils/constants');
const {
  ACTIVE_RESERVATION_STATUSES,
  parseTimeWindow,
  hasOverlappingReservation,
  hasOverlappingVehicleReservation,
  getAvailableSlots: findAvailableSlots,
} = require('../services/availabilityService');

const MY_SORT_WHITELIST = ['startTime', 'endTime', 'status', 'createdAt'];
const NON_CANCELLABLE_STATUSES = ['Cancelled', 'Completed', 'Expired', 'CheckedIn'];

const getAvailableSlots = async (req, res, next) => {
  try {
    const { areaId, vehicleCategory, search, startTime, endTime, sort, order, page, limit } =
      req.query;

    if (areaId !== undefined && areaId !== '' && !mongoose.isValidObjectId(areaId)) {
      return res.status(400).json({
        success: false,
        message: 'Invalid areaId query parameter.',
      });
    }

    if (vehicleCategory !== undefined && vehicleCategory !== '' && !VEHICLE_TYPES.includes(vehicleCategory)) {
      return res.status(400).json({
        success: false,
        message: `Invalid vehicleCategory. Allowed values: ${VEHICLE_TYPES.join(', ')}`,
      });
    }

    const result = await findAvailableSlots({
      areaId: areaId || undefined,
      vehicleCategory: vehicleCategory || undefined,
      search,
      startTime,
      endTime,
      sort,
      order,
      page,
      limit,
    });

    return res.status(200).json({
      success: true,
      data: result,
    });
  } catch (err) {
    next(err);
  }
};

const createReservation = async (req, res, next) => {
  try {
    const { vehicleId, slotId, startTime, endTime } = req.body;

    if (!mongoose.isValidObjectId(vehicleId) || !mongoose.isValidObjectId(slotId)) {
      return res.status(400).json({
        success: false,
        message: 'Invalid vehicleId or slotId.',
      });
    }

    const timeWindow = parseTimeWindow(startTime, endTime);
    const now = new Date();
    if (timeWindow.startTime.getTime() < now.getTime() - 60 * 1000) {
      return res.status(400).json({
        success: false,
        message: 'startTime cannot be in the past.',
      });
    }

    const vehicle = await Vehicle.findById(vehicleId);
    if (!vehicle) {
      return res.status(404).json({
        success: false,
        message: 'Vehicle not found.',
      });
    }

    const isVehicleOwner = vehicle.ownerId.toString() === req.user.id.toString();
    if (!isVehicleOwner && req.user.role !== 'admin') {
      return res.status(403).json({
        success: false,
        message: 'Forbidden: you do not own this vehicle.',
      });
    }

    if (vehicle.registrationStatus !== 'Active') {
      return res.status(400).json({
        success: false,
        message: 'Vehicle registration is not Active.',
      });
    }

    const slot = await ParkingSlot.findById(slotId);
    if (!slot) {
      return res.status(404).json({
        success: false,
        message: 'Parking slot not found.',
      });
    }

    if (slot.status === 'Under Maintenance' || slot.status === 'Out of Service') {
      return res.status(409).json({
        success: false,
        message: `Parking slot is currently ${slot.status}.`,
      });
    }

    if (vehicle.vehicleType !== slot.vehicleCategory) {
      return res.status(400).json({
        success: false,
        message: 'Vehicle type does not match parking slot category',
      });
    }

    const [slotConflict, vehicleConflict] = await Promise.all([
      hasOverlappingReservation({
        slotId,
        startTime: timeWindow.startTime,
        endTime: timeWindow.endTime,
      }),
      hasOverlappingVehicleReservation({
        vehicleId,
        startTime: timeWindow.startTime,
        endTime: timeWindow.endTime,
      }),
    ]);

    if (slotConflict) {
      await logAudit({
        actorId: req.user.id,
        action: 'RESERVATION_CONFLICT',
        resourceType: 'Reservation',
        outcome: 'Failure',
        metadata: { slotId, vehicleId, reason: 'slot_overlap' },
      });
      return res.status(409).json({
        success: false,
        message: 'Parking slot is already reserved during the requested time window.',
      });
    }

    if (vehicleConflict) {
      await logAudit({
        actorId: req.user.id,
        action: 'RESERVATION_CONFLICT',
        resourceType: 'Reservation',
        outcome: 'Failure',
        metadata: { slotId, vehicleId, reason: 'vehicle_overlap' },
      });
      return res.status(409).json({
        success: false,
        message: 'This vehicle already has an overlapping active reservation.',
      });
    }

    const reservationOwnerId = req.user.role === 'admin' ? vehicle.ownerId : req.user.id;

    const reservation = await Reservation.create({
      userId: reservationOwnerId,
      vehicleId,
      slotId,
      startTime: timeWindow.startTime,
      endTime: timeWindow.endTime,
      status: 'Confirmed',
      qrToken: crypto.randomUUID(),
    });

    // Post-insert race check (works on both standalone MongoDB and replica sets)
    const [slotRace, vehicleRace] = await Promise.all([
      Reservation.find({
        slotId,
        status: { $in: ACTIVE_RESERVATION_STATUSES },
        startTime: { $lt: timeWindow.endTime },
        endTime: { $gt: timeWindow.startTime },
      })
        .sort({ createdAt: 1, _id: 1 })
        .select('_id')
        .limit(2),
      Reservation.find({
        vehicleId,
        status: { $in: ACTIVE_RESERVATION_STATUSES },
        startTime: { $lt: timeWindow.endTime },
        endTime: { $gt: timeWindow.startTime },
      })
        .sort({ createdAt: 1, _id: 1 })
        .select('_id')
        .limit(2),
    ]);

    const lostSlotRace = slotRace.length > 1 && slotRace[0]._id.toString() !== reservation._id.toString();
    const lostVehicleRace =
      vehicleRace.length > 1 && vehicleRace[0]._id.toString() !== reservation._id.toString();

    if (lostSlotRace || lostVehicleRace) {
      await Reservation.deleteOne({ _id: reservation._id });
      await logAudit({
        actorId: req.user.id,
        action: 'RESERVATION_CONFLICT',
        resourceType: 'Reservation',
        outcome: 'Failure',
        metadata: { slotId, vehicleId, reason: lostSlotRace ? 'slot_race' : 'vehicle_race' },
      });
      return res.status(409).json({
        success: false,
        message: lostSlotRace
          ? 'Parking slot was just reserved by another request.'
          : 'This vehicle already has an overlapping active reservation.',
      });
    }

    const twentyFourHoursFromNow = new Date(now.getTime() + 24 * 60 * 60 * 1000);
    if (slot.status === 'Available' && timeWindow.startTime <= twentyFourHoursFromNow) {
      await ParkingSlot.findOneAndUpdate(
        { _id: slotId, status: 'Available' },
        { $set: { status: 'Reserved' } }
      );
    }

    const populated = await Reservation.findById(reservation._id)
      .populate('vehicleId', 'vehicleNumber vehicleType registrationStatus')
      .populate({
        path: 'slotId',
        select: 'slotCode vehicleCategory status areaId',
        populate: { path: 'areaId', select: 'areaName location floor' },
      });

    await logAudit({
      actorId: req.user.id,
      action: 'RESERVATION_CREATE',
      resourceType: 'Reservation',
      resourceId: reservation._id,
      outcome: 'Success',
      metadata: { slotId, vehicleId },
    });

    return res.status(201).json({
      success: true,
      message: 'Reservation created successfully.',
      data: { reservation: populated },
    });
  } catch (err) {
    next(err);
  }
};

const getMyReservations = async (req, res, next) => {
  try {
    const { status, sort, order } = req.query;
    const filter = { userId: req.user.id };

    if (status !== undefined && status !== '') {
      if (!RESERVATION_STATUSES.includes(status)) {
        return res.status(400).json({
          success: false,
          message: `Invalid status. Allowed values: ${RESERVATION_STATUSES.join(', ')}`,
        });
      }
      filter.status = status;
    }

    const sortField = MY_SORT_WHITELIST.includes(sort) ? sort : 'createdAt';
    const sortDirection = order === 'asc' ? 1 : -1;
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limit = Math.min(100, Math.max(1, parseInt(req.query.limit, 10) || 10));
    const skip = (page - 1) * limit;

    const [reservations, total] = await Promise.all([
      Reservation.find(filter)
        .populate('vehicleId', 'vehicleNumber vehicleType')
        .populate({
          path: 'slotId',
          select: 'slotCode vehicleCategory status areaId',
          populate: { path: 'areaId', select: 'areaName location floor' },
        })
        .sort({ [sortField]: sortDirection })
        .skip(skip)
        .limit(limit),
      Reservation.countDocuments(filter),
    ]);

    return res.status(200).json({
      success: true,
      data: {
        reservations,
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

const getReservationById = async (req, res, next) => {
  try {
    const reservation = await Reservation.findById(req.params.id)
      .populate('userId', 'name email role')
      .populate('vehicleId', 'vehicleNumber vehicleType registrationStatus')
      .populate({
        path: 'slotId',
        select: 'slotCode vehicleCategory status areaId',
        populate: { path: 'areaId', select: 'areaName location floor' },
      });

    if (!reservation) {
      return res.status(404).json({
        success: false,
        message: 'Reservation not found.',
      });
    }

    const ownerId = reservation.userId._id ? reservation.userId._id.toString() : reservation.userId.toString();
    const isAllowed =
      ownerId === req.user.id.toString() ||
      req.user.role === 'staff' ||
      req.user.role === 'admin';

    if (!isAllowed) {
      return res.status(403).json({
        success: false,
        message: 'Forbidden: you do not have permission to view this reservation.',
      });
    }

    return res.status(200).json({
      success: true,
      data: { reservation },
    });
  } catch (err) {
    next(err);
  }
};

const cancelReservation = async (req, res, next) => {
  try {
    const reservation = await Reservation.findById(req.params.id);
    if (!reservation) {
      return res.status(404).json({
        success: false,
        message: 'Reservation not found.',
      });
    }

    const isAllowed =
      reservation.userId.toString() === req.user.id.toString() ||
      req.user.role === 'staff' ||
      req.user.role === 'admin';

    if (!isAllowed) {
      return res.status(403).json({
        success: false,
        message: 'Forbidden: you do not have permission to cancel this reservation.',
      });
    }

    if (NON_CANCELLABLE_STATUSES.includes(reservation.status)) {
      return res.status(409).json({
        success: false,
        message: `Reservation cannot be cancelled because its status is '${reservation.status}'.`,
      });
    }

    reservation.status = 'Cancelled';
    await reservation.save();

    const now = new Date();
    const remainingActive = await Reservation.exists({
      slotId: reservation.slotId,
      _id: { $ne: reservation._id },
      status: { $in: ['Pending', 'Confirmed'] },
      endTime: { $gt: now },
    });

    if (!remainingActive) {
      await ParkingSlot.findOneAndUpdate(
        { _id: reservation.slotId, status: 'Reserved' },
        { $set: { status: 'Available' } }
      );
    }

    await logAudit({
      actorId: req.user.id,
      action: 'RESERVATION_CANCEL',
      resourceType: 'Reservation',
      resourceId: reservation._id,
      outcome: 'Success',
      metadata: { slotId: reservation.slotId, vehicleId: reservation.vehicleId },
    });

    return res.status(200).json({
      success: true,
      message: 'Reservation cancelled successfully.',
      data: { reservation },
    });
  } catch (err) {
    next(err);
  }
};

module.exports = {
  getAvailableSlots,
  createReservation,
  getMyReservations,
  getReservationById,
  cancelReservation,
};
