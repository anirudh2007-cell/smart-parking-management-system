const ParkingSlot = require('../models/ParkingSlot');
const Reservation = require('../models/Reservation');
const { VEHICLE_TYPES } = require('../utils/constants');

const ACTIVE_RESERVATION_STATUSES = ['Pending', 'Confirmed', 'CheckedIn'];
const SLOT_SORT_WHITELIST = ['slotCode', 'vehicleCategory', 'status', 'createdAt'];

const escapeRegex = (str) => str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const parseTimeWindow = (startTime, endTime) => {
  const now = new Date();
  if ((startTime === undefined || startTime === '') && (endTime === undefined || endTime === '')) {
    return {
      startTime: now,
      endTime: new Date(now.getTime() + 60 * 60 * 1000),
    };
  }

  if (startTime === undefined || startTime === '' || endTime === undefined || endTime === '') {
    const err = new Error('Both startTime and endTime must be provided together.');
    err.statusCode = 400;
    throw err;
  }

  const start = new Date(startTime);
  const end = new Date(endTime);

  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) {
    const err = new Error('Invalid startTime or endTime date value.');
    err.statusCode = 400;
    throw err;
  }

  if (end <= start) {
    const err = new Error('endTime must be after startTime.');
    err.statusCode = 400;
    throw err;
  }

  return { startTime: start, endTime: end };
};

const hasOverlappingReservation = async ({
  slotId,
  startTime,
  endTime,
  excludeReservationId,
  session,
}) => {
  const query = {
    slotId,
    status: { $in: ACTIVE_RESERVATION_STATUSES },
    startTime: { $lt: endTime },
    endTime: { $gt: startTime },
  };
  if (excludeReservationId) {
    query._id = { $ne: excludeReservationId };
  }

  const findQuery = Reservation.findOne(query);
  if (session) findQuery.session(session);
  const existing = await findQuery;
  return Boolean(existing);
};

const hasOverlappingVehicleReservation = async ({
  vehicleId,
  startTime,
  endTime,
  excludeReservationId,
  session,
}) => {
  const query = {
    vehicleId,
    status: { $in: ACTIVE_RESERVATION_STATUSES },
    startTime: { $lt: endTime },
    endTime: { $gt: startTime },
  };
  if (excludeReservationId) {
    query._id = { $ne: excludeReservationId };
  }

  const findQuery = Reservation.findOne(query);
  if (session) findQuery.session(session);
  const existing = await findQuery;
  return Boolean(existing);
};

const getAvailableSlots = async ({
  areaId,
  vehicleCategory,
  search,
  startTime,
  endTime,
  sort,
  order,
  page,
  limit,
}) => {
  const timeWindow = parseTimeWindow(startTime, endTime);
  const now = new Date();

  const blockedSlotIds = await Reservation.distinct('slotId', {
    status: { $in: ACTIVE_RESERVATION_STATUSES },
    startTime: { $lt: timeWindow.endTime },
    endTime: { $gt: timeWindow.startTime },
  });

  const excludedStatuses = ['Under Maintenance', 'Out of Service'];
  if (timeWindow.startTime <= now) {
    excludedStatuses.push('Occupied');
  }

  const filter = {
    status: { $nin: excludedStatuses },
    _id: { $nin: blockedSlotIds },
  };

  if (areaId) {
    filter.areaId = areaId;
  }
  if (vehicleCategory && VEHICLE_TYPES.includes(vehicleCategory)) {
    filter.vehicleCategory = vehicleCategory;
  }
  if (search && typeof search === 'string' && search.trim() !== '') {
    filter.slotCode = new RegExp(escapeRegex(search.trim()), 'i');
  }

  const sortField = SLOT_SORT_WHITELIST.includes(sort) ? sort : 'slotCode';
  const sortDirection = order === 'desc' ? -1 : 1;
  const pageNum = Math.max(1, parseInt(page, 10) || 1);
  const limitNum = Math.min(100, Math.max(1, parseInt(limit, 10) || 10));
  const skip = (pageNum - 1) * limitNum;

  const [slots, total] = await Promise.all([
    ParkingSlot.find(filter)
      .populate('areaId', 'areaName location floor')
      .sort({ [sortField]: sortDirection })
      .skip(skip)
      .limit(limitNum),
    ParkingSlot.countDocuments(filter),
  ]);

  return {
    slots,
    timeWindow,
    pagination: {
      total,
      page: pageNum,
      limit: limitNum,
      totalPages: Math.ceil(total / limitNum) || 1,
    },
  };
};

module.exports = {
  ACTIVE_RESERVATION_STATUSES,
  parseTimeWindow,
  hasOverlappingReservation,
  hasOverlappingVehicleReservation,
  getAvailableSlots,
};
