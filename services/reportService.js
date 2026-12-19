const mongoose = require('mongoose');
const ParkingArea = require('../models/ParkingArea');
const ParkingSlot = require('../models/ParkingSlot');
const Reservation = require('../models/Reservation');
const ParkingTransaction = require('../models/ParkingTransaction');
const { SLOT_STATUSES, TRANSACTION_STATUSES } = require('../utils/constants');

const SORT_WHITELIST = ['entryTime', 'exitTime', 'durationMinutes', 'status', 'createdAt'];

const buildTransactionFilter = ({ status, startDate, endDate, vehicleId, slotId } = {}) => {
  const filter = {};

  if (status !== undefined && status !== '') {
    if (!TRANSACTION_STATUSES.includes(status)) {
      const err = new Error(`Invalid status. Allowed values: ${TRANSACTION_STATUSES.join(', ')}`);
      err.statusCode = 400;
      throw err;
    }
    filter.status = status;
  }

  if (vehicleId !== undefined && vehicleId !== '') {
    if (!mongoose.isValidObjectId(vehicleId)) {
      const err = new Error('Invalid vehicleId query parameter.');
      err.statusCode = 400;
      throw err;
    }
    filter.vehicleId = new mongoose.Types.ObjectId(vehicleId);
  }

  if (slotId !== undefined && slotId !== '') {
    if (!mongoose.isValidObjectId(slotId)) {
      const err = new Error('Invalid slotId query parameter.');
      err.statusCode = 400;
      throw err;
    }
    filter.slotId = new mongoose.Types.ObjectId(slotId);
  }

  if ((startDate !== undefined && startDate !== '') || (endDate !== undefined && endDate !== '')) {
    filter.entryTime = {};
    if (startDate !== undefined && startDate !== '') {
      const start = new Date(startDate);
      if (Number.isNaN(start.getTime())) {
        const err = new Error('Invalid startDate query parameter.');
        err.statusCode = 400;
        throw err;
      }
      filter.entryTime.$gte = start;
    }
    if (endDate !== undefined && endDate !== '') {
      const end = new Date(endDate);
      if (Number.isNaN(end.getTime())) {
        const err = new Error('Invalid endDate query parameter.');
        err.statusCode = 400;
        throw err;
      }
      filter.entryTime.$lte = end;
    }
  }

  return filter;
};

const getUsageSummary = async () => {
  const areaAgg = await ParkingSlot.aggregate([
    {
      $group: {
        _id: { areaId: '$areaId', status: '$status' },
        count: { $sum: 1 },
      },
    },
    {
      $group: {
        _id: '$_id.areaId',
        statuses: { $push: { status: '$_id.status', count: '$count' } },
        totalSlots: { $sum: '$count' },
      },
    },
    {
      $lookup: {
        from: ParkingArea.collection.name,
        localField: '_id',
        foreignField: '_id',
        as: 'area',
      },
    },
    { $unwind: { path: '$area', preserveNullAndEmptyArrays: true } },
    { $sort: { 'area.areaName': 1, 'area.floor': 1 } },
  ]);

  const overallStatusCounts = Object.fromEntries(SLOT_STATUSES.map((s) => [s, 0]));
  let totalSlots = 0;

  const areas = areaAgg.map((row) => {
    const statusCounts = Object.fromEntries(SLOT_STATUSES.map((s) => [s, 0]));
    for (const item of row.statuses) {
      if (statusCounts[item.status] !== undefined) {
        statusCounts[item.status] = item.count;
        overallStatusCounts[item.status] += item.count;
      }
    }
    totalSlots += row.totalSlots;
    const occupied = statusCounts.Occupied || 0;
    const occupancyPercent =
      row.totalSlots > 0 ? Math.round((occupied / row.totalSlots) * 10000) / 100 : 0;

    return {
      areaId: row._id,
      areaName: row.area?.areaName || 'Unknown',
      location: row.area?.location || '',
      floor: row.area?.floor || '',
      capacity: row.area?.capacity || 0,
      statusCounts,
      totalSlots: row.totalSlots,
      occupancyPercent,
    };
  });

  const [activeReservations, txStatsAgg] = await Promise.all([
    Reservation.countDocuments({ status: { $in: ['Pending', 'Confirmed', 'CheckedIn'] } }),
    ParkingTransaction.aggregate([
      {
        $group: {
          _id: null,
          activeCount: { $sum: { $cond: [{ $eq: ['$status', 'Active'] }, 1, 0] } },
          closedCount: { $sum: { $cond: [{ $eq: ['$status', 'Closed'] }, 1, 0] } },
          averageDurationMinutes: {
            $avg: { $cond: [{ $eq: ['$status', 'Closed'] }, '$durationMinutes', null] },
          },
        },
      },
    ]),
  ]);

  const txStats = txStatsAgg[0] || {
    activeCount: 0,
    closedCount: 0,
    averageDurationMinutes: null,
  };

  const overallOccupancyPercent =
    totalSlots > 0 ? Math.round(((overallStatusCounts.Occupied || 0) / totalSlots) * 10000) / 100 : 0;

  return {
    totals: {
      totalAreas: areas.length,
      totalSlots,
      occupancyPercent: overallOccupancyPercent,
      slotStatusCounts: overallStatusCounts,
      activeReservations,
      transactions: {
        activeCount: txStats.activeCount || 0,
        closedCount: txStats.closedCount || 0,
        averageDurationMinutes:
          txStats.averageDurationMinutes !== null && txStats.averageDurationMinutes !== undefined
            ? Math.round(txStats.averageDurationMinutes * 100) / 100
            : 0,
      },
    },
    areas,
  };
};

const getTransactionReport = async ({
  status,
  vehicleId,
  slotId,
  startDate,
  endDate,
  sort,
  order,
  page,
  limit,
} = {}) => {
  const filter = buildTransactionFilter({ status, startDate, endDate, vehicleId, slotId });

  const sortField = SORT_WHITELIST.includes(sort) ? sort : 'entryTime';
  const sortDirection = order === 'asc' ? 1 : -1;
  const pageNum = Math.max(1, parseInt(page, 10) || 1);
  const limitNum = Math.min(100, Math.max(1, parseInt(limit, 10) || 10));
  const skip = (pageNum - 1) * limitNum;

  const [transactions, total, summaryAgg] = await Promise.all([
    ParkingTransaction.find(filter)
      .populate('vehicleId', 'vehicleNumber vehicleType')
      .populate({
        path: 'slotId',
        select: 'slotCode vehicleCategory areaId',
        populate: { path: 'areaId', select: 'areaName floor' },
      })
      .populate('entryStaffId', 'name email role')
      .populate('exitStaffId', 'name email role')
      .sort({ [sortField]: sortDirection })
      .skip(skip)
      .limit(limitNum),
    ParkingTransaction.countDocuments(filter),
    ParkingTransaction.aggregate([
      { $match: filter },
      {
        $group: {
          _id: null,
          totalTransactions: { $sum: 1 },
          activeCount: { $sum: { $cond: [{ $eq: ['$status', 'Active'] }, 1, 0] } },
          closedCount: { $sum: { $cond: [{ $eq: ['$status', 'Closed'] }, 1, 0] } },
          averageDurationMinutes: {
            $avg: { $cond: [{ $eq: ['$status', 'Closed'] }, '$durationMinutes', null] },
          },
        },
      },
    ]),
  ]);

  const agg = summaryAgg[0] || {
    totalTransactions: 0,
    activeCount: 0,
    closedCount: 0,
    averageDurationMinutes: null,
  };

  return {
    summary: {
      totalTransactions: agg.totalTransactions || 0,
      activeCount: agg.activeCount || 0,
      closedCount: agg.closedCount || 0,
      averageDurationMinutes:
        agg.averageDurationMinutes !== null && agg.averageDurationMinutes !== undefined
          ? Math.round(agg.averageDurationMinutes * 100) / 100
          : 0,
    },
    transactions,
    pagination: {
      total,
      page: pageNum,
      limit: limitNum,
      totalPages: Math.ceil(total / limitNum) || 1,
    },
  };
};

const createTransactionExportCursor = (filter = {}) => {
  return ParkingTransaction.find(filter)
    .sort({ entryTime: -1 })
    .populate('vehicleId', 'vehicleNumber vehicleType')
    .populate({
      path: 'slotId',
      select: 'slotCode vehicleCategory areaId',
      populate: { path: 'areaId', select: 'areaName floor' },
    })
    .populate('entryStaffId', 'name email role')
    .populate('exitStaffId', 'name email role')
    .lean()
    .cursor();
};

module.exports = {
  buildTransactionFilter,
  getUsageSummary,
  getTransactionReport,
  createTransactionExportCursor,
};
