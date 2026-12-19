const mongoose = require('mongoose');
const ParkingTransaction = require('../models/ParkingTransaction');
const ParkingSlot = require('../models/ParkingSlot');
const Vehicle = require('../models/Vehicle');
const Reservation = require('../models/Reservation');

const ALLOWED_EXIT_SLOT_STATUSES = ['Available', 'Under Maintenance', 'Out of Service'];

class ServiceError extends Error {
  constructor(statusCode, message) {
    super(message);
    this.statusCode = statusCode;
  }
}

const populateTransactionQuery = (query) =>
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

const processEntry = async ({ reservationId, vehicleId, slotId, staffId }) => {
  const hasReservation = reservationId !== undefined && reservationId !== null && reservationId !== '';
  const hasWalkInIds = vehicleId !== undefined && vehicleId !== null && vehicleId !== '' && slotId !== undefined && slotId !== null && slotId !== '';

  if (!hasReservation && !hasWalkInIds) {
    throw new ServiceError(400, 'Provide either reservationId or both vehicleId and slotId.');
  }

  if (hasReservation && !mongoose.isValidObjectId(reservationId)) {
    throw new ServiceError(400, 'Invalid reservationId.');
  }
  if (vehicleId !== undefined && vehicleId !== null && vehicleId !== '' && !mongoose.isValidObjectId(vehicleId)) {
    throw new ServiceError(400, 'Invalid vehicleId.');
  }
  if (slotId !== undefined && slotId !== null && slotId !== '' && !mongoose.isValidObjectId(slotId)) {
    throw new ServiceError(400, 'Invalid slotId.');
  }

  let reservation = null;
  let targetVehicleId = vehicleId;
  let targetSlotId = slotId;

  if (hasReservation) {
    reservation = await Reservation.findById(reservationId);
    if (!reservation) {
      throw new ServiceError(404, 'Reservation not found.');
    }
    if (!['Pending', 'Confirmed'].includes(reservation.status)) {
      throw new ServiceError(409, `Reservation cannot be checked in from status '${reservation.status}'.`);
    }
    if (vehicleId && vehicleId.toString() !== reservation.vehicleId.toString()) {
      throw new ServiceError(400, 'Provided vehicleId does not match the reservation.');
    }
    if (slotId && slotId.toString() !== reservation.slotId.toString()) {
      throw new ServiceError(400, 'Provided slotId does not match the reservation.');
    }
    targetVehicleId = reservation.vehicleId;
    targetSlotId = reservation.slotId;
  }

  const vehicle = await Vehicle.findById(targetVehicleId);
  if (!vehicle) {
    throw new ServiceError(404, 'Vehicle not found.');
  }
  if (vehicle.registrationStatus !== 'Active') {
    throw new ServiceError(400, 'Vehicle registration is not Active.');
  }

  const slot = await ParkingSlot.findById(targetSlotId);
  if (!slot) {
    throw new ServiceError(404, 'Parking slot not found.');
  }
  if (['Occupied', 'Under Maintenance', 'Out of Service'].includes(slot.status)) {
    throw new ServiceError(409, `Parking slot is currently '${slot.status}'.`);
  }
  if (vehicle.vehicleType !== slot.vehicleCategory) {
    throw new ServiceError(400, 'Vehicle type does not match parking slot category.');
  }

  if (!reservation) {
    if (slot.status === 'Reserved') {
      throw new ServiceError(409, 'Walk-in entry denied: parking slot is currently Reserved.');
    }
    const now = new Date();
    const oneMinLater = new Date(now.getTime() + 60 * 1000);
    const overlappingRes = await Reservation.exists({
      slotId: slot._id,
      status: { $in: ['Pending', 'Confirmed', 'CheckedIn'] },
      startTime: { $lt: oneMinLater },
      endTime: { $gt: now },
    });
    if (overlappingRes) {
      throw new ServiceError(409, 'Walk-in entry denied: slot has an active overlapping reservation.');
    }
  }

  const existingActive = await ParkingTransaction.exists({
    status: 'Active',
    $or: [{ vehicleId: vehicle._id }, { slotId: slot._id }],
  });
  if (existingActive) {
    throw new ServiceError(409, 'An active parking transaction already exists for this vehicle or slot.');
  }

  const priorStatus = slot.status;
  const allowedPriorStatuses = reservation ? ['Available', 'Reserved'] : ['Available'];

  const lockedSlot = await ParkingSlot.findOneAndUpdate(
    { _id: slot._id, status: { $in: allowedPriorStatuses } },
    { $set: { status: 'Occupied' } },
    { returnDocument: 'after' }
  );
  if (!lockedSlot) {
    throw new ServiceError(409, 'Slot is no longer available for entry.');
  }

  let createdTransaction = null;
  try {
    createdTransaction = await ParkingTransaction.create({
      reservationId: reservation ? reservation._id : null,
      vehicleId: vehicle._id,
      slotId: slot._id,
      entryStaffId: staffId,
      entryTime: new Date(),
      status: 'Active',
    });

    if (reservation) {
      const updatedReservation = await Reservation.findOneAndUpdate(
        { _id: reservation._id, status: { $in: ['Pending', 'Confirmed'] } },
        { $set: { status: 'CheckedIn' } },
        { returnDocument: 'after' }
      );
      if (!updatedReservation) {
        await ParkingTransaction.deleteOne({ _id: createdTransaction._id });
        await ParkingSlot.findByIdAndUpdate(slot._id, { $set: { status: priorStatus } });
        throw new ServiceError(409, 'Reservation status changed before check-in could complete.');
      }
    }
  } catch (err) {
    if (!(err instanceof ServiceError)) {
      if (createdTransaction) {
        await ParkingTransaction.deleteOne({ _id: createdTransaction._id }).catch(() => {});
      }
      await ParkingSlot.findByIdAndUpdate(slot._id, { $set: { status: priorStatus } }).catch(() => {});
      if (err.code === 11000) {
        throw new ServiceError(409, 'An active parking transaction already exists for this vehicle or slot.');
      }
    }
    throw err;
  }

  return populateTransactionQuery(ParkingTransaction.findById(createdTransaction._id));
};

const processExit = async ({ transactionId, staffId, nextSlotStatus, maintenanceNote, exitNote }) => {
  const targetSlotStatus = nextSlotStatus || 'Available';
  if (!ALLOWED_EXIT_SLOT_STATUSES.includes(targetSlotStatus)) {
    throw new ServiceError(
      400,
      `Invalid nextSlotStatus. Allowed values: ${ALLOWED_EXIT_SLOT_STATUSES.join(', ')}`
    );
  }

  const existing = await ParkingTransaction.findById(transactionId);
  if (!existing) {
    throw new ServiceError(404, 'Parking transaction not found.');
  }
  if (existing.status !== 'Active') {
    throw new ServiceError(409, 'Transaction is already closed.');
  }

  const exitTime = new Date();
  const durationMinutes = Math.max(
    1,
    Math.ceil((exitTime.getTime() - existing.entryTime.getTime()) / 60000)
  );

  const closed = await ParkingTransaction.findOneAndUpdate(
    { _id: transactionId, status: 'Active' },
    {
      $set: {
        status: 'Closed',
        exitTime,
        durationMinutes,
        exitStaffId: staffId,
        exitNote: (exitNote || '').trim(),
      },
    },
    { returnDocument: 'after' }
  );
  if (!closed) {
    throw new ServiceError(409, 'Transaction is already closed.');
  }

  if (existing.reservationId) {
    await Reservation.findOneAndUpdate(
      { _id: existing.reservationId, status: 'CheckedIn' },
      { $set: { status: 'Completed' } }
    );
  }

  const slotUpdate = { status: targetSlotStatus };
  if (targetSlotStatus === 'Available') {
    slotUpdate.maintenanceNote = '';
  } else {
    slotUpdate.maintenanceNote = (maintenanceNote || '').trim();
  }
  await ParkingSlot.findByIdAndUpdate(existing.slotId, { $set: slotUpdate });

  return populateTransactionQuery(ParkingTransaction.findById(closed._id));
};

module.exports = {
  ServiceError,
  processEntry,
  processExit,
};
