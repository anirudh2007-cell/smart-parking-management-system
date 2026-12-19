const User = require('../models/User');
const Vehicle = require('../models/Vehicle');
const ParkingArea = require('../models/ParkingArea');
const ParkingSlot = require('../models/ParkingSlot');
const Reservation = require('../models/Reservation');
const ParkingTransaction = require('../models/ParkingTransaction');
const ParkingCategory = require('../models/ParkingCategory');
const { logAudit } = require('../models/AuditLog');
const { getMongoStatus } = require('../config/mongodb');
const { pingMongoNative } = require('../config/mongoNative');
const { getSQLiteStatus } = require('../config/sqlite');
const { ROLES, SLOT_STATUSES } = require('../utils/constants');
const {
  createOrUpdateCategory,
  getAllCategoriesSQL,
  deleteCategorySQL,
  upsertAreaMirror,
  upsertAreaSlotSummary,
  getAreaCategorySummaries,
  getSQLiteTableCounts,
} = require('../services/sqliteService');

const getCurrentUserId = (req) => req.user.id || req.user._id;

const getDashboard = async (req, res, next) => {
  try {
    const [
      totalUsers,
      activeUsers,
      roleAgg,
      totalVehicles,
      activeVehicles,
      totalAreas,
      slotStatusAgg,
      totalReservations,
      activeReservations,
      totalTransactions,
      activeTransactions,
      closedTransactions,
      totalCategories,
    ] = await Promise.all([
      User.countDocuments(),
      User.countDocuments({ accountStatus: 'Active' }),
      User.aggregate([{ $group: { _id: '$role', count: { $sum: 1 } } }]),
      Vehicle.countDocuments(),
      Vehicle.countDocuments({ registrationStatus: 'Active' }),
      ParkingArea.countDocuments(),
      ParkingSlot.aggregate([{ $group: { _id: '$status', count: { $sum: 1 } } }]),
      Reservation.countDocuments(),
      Reservation.countDocuments({ status: { $in: ['Pending', 'Confirmed', 'CheckedIn'] } }),
      ParkingTransaction.countDocuments(),
      ParkingTransaction.countDocuments({ status: 'Active' }),
      ParkingTransaction.countDocuments({ status: 'Closed' }),
      ParkingCategory.countDocuments(),
    ]);

    const usersByRole = Object.fromEntries(ROLES.map((r) => [r, 0]));
    for (const row of roleAgg) {
      if (usersByRole[row._id] !== undefined) {
        usersByRole[row._id] = row.count;
      }
    }

    const slotsByStatus = Object.fromEntries(SLOT_STATUSES.map((s) => [s, 0]));
    let totalSlots = 0;
    for (const row of slotStatusAgg) {
      if (slotsByStatus[row._id] !== undefined) {
        slotsByStatus[row._id] = row.count;
      }
      totalSlots += row.count;
    }

    let sqliteData = {
      tableCounts: { parking_categories: 0, parking_areas_mirror: 0, area_slot_summaries: 0 },
      areaCategorySummaries: [],
    };
    try {
      const [tableCounts, areaCategorySummaries] = await Promise.all([
        getSQLiteTableCounts(),
        getAreaCategorySummaries(),
      ]);
      sqliteData = { tableCounts, areaCategorySummaries };
    } catch (sqlErr) {
      console.warn(`[AdminDashboard] SQLite read warning: ${sqlErr.message}`);
    }

    return res.status(200).json({
      success: true,
      data: {
        mongodb: {
          users: { total: totalUsers, active: activeUsers, byRole: usersByRole },
          vehicles: { total: totalVehicles, active: activeVehicles },
          parkingAreas: { total: totalAreas },
          parkingSlots: { total: totalSlots, byStatus: slotsByStatus },
          reservations: { total: totalReservations, active: activeReservations },
          parkingTransactions: {
            total: totalTransactions,
            active: activeTransactions,
            closed: closedTransactions,
          },
          parkingCategories: { total: totalCategories },
        },
        sqlite: sqliteData,
      },
    });
  } catch (err) {
    next(err);
  }
};

const createAdminParkingArea = async (req, res, next) => {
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

    let sqliteMirrored = false;
    try {
      await upsertAreaMirror({
        mongoAreaId: area._id,
        areaName: area.areaName,
        location: area.location,
        floor: area.floor,
        capacity: area.capacity,
      });
      sqliteMirrored = true;
    } catch (sqlErr) {
      console.warn(`[AdminAreaCreate] SQLite mirror warning: ${sqlErr.message}`);
    }

    await logAudit({
      actorId: getCurrentUserId(req),
      action: 'ADMIN_AREA_CREATE',
      resourceType: 'ParkingArea',
      resourceId: area._id,
      outcome: 'Success',
      metadata: { areaName: area.areaName, floor: area.floor, capacity: area.capacity },
    });

    return res.status(201).json({
      success: true,
      message: 'Parking area created successfully.',
      data: { area, sqliteMirrored },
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

const updateAdminSlotStatus = async (req, res, next) => {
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
        message: 'Occupied slot cannot be manually overridden while an active parking transaction exists',
      });
    }

    if (status !== 'Occupied') {
      const hasActiveTx = await ParkingTransaction.exists({
        slotId: slot._id,
        status: 'Active',
      });
      if (hasActiveTx) {
        return res.status(409).json({
          success: false,
          message: 'Occupied slot cannot be manually overridden while an active parking transaction exists',
        });
      }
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
      actorId: getCurrentUserId(req),
      action: 'ADMIN_SLOT_STATUS_UPDATE',
      resourceType: 'ParkingSlot',
      resourceId: slot._id,
      outcome: 'Success',
      metadata: {
        previousStatus,
        newStatus: slot.status,
        maintenanceNote: slot.maintenanceNote,
      },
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

const getParkingCategories = async (req, res, next) => {
  try {
    const [categories, sqliteCategories, relationalSummaries] = await Promise.all([
      ParkingCategory.find().sort({ name: 1 }),
      getAllCategoriesSQL().catch(() => []),
      getAreaCategorySummaries().catch(() => []),
    ]);

    return res.status(200).json({
      success: true,
      data: {
        categories,
        sqliteCategories,
        relationalSummaries,
      },
    });
  } catch (err) {
    next(err);
  }
};

const createParkingCategory = async (req, res, next) => {
  try {
    const { name, description, defaultHourlyRate, maxDurationHours } = req.body;

    const rate = defaultHourlyRate !== undefined ? Number(defaultHourlyRate) : 0;
    const maxHours = maxDurationHours !== undefined ? Number(maxDurationHours) : 24;

    if (Number.isNaN(rate) || rate < 0) {
      return res.status(400).json({
        success: false,
        message: 'defaultHourlyRate must be a non-negative number.',
      });
    }
    if (Number.isNaN(maxHours) || maxHours < 1) {
      return res.status(400).json({
        success: false,
        message: 'maxDurationHours must be at least 1.',
      });
    }

    const category = await ParkingCategory.create({
      name: String(name).trim(),
      description: description !== undefined ? String(description).trim() : '',
      defaultHourlyRate: rate,
      maxDurationHours: maxHours,
    });

    let sqliteMirrored = false;
    try {
      await createOrUpdateCategory({
        name: category.name,
        description: category.description,
        defaultHourlyRate: category.defaultHourlyRate,
        maxDurationHours: category.maxDurationHours,
      });
      sqliteMirrored = true;
    } catch (sqlErr) {
      console.warn(`[AdminCategoryCreate] SQLite mirror warning: ${sqlErr.message}`);
    }

    await logAudit({
      actorId: getCurrentUserId(req),
      action: 'ADMIN_CATEGORY_CREATE',
      resourceType: 'ParkingCategory',
      resourceId: category._id,
      outcome: 'Success',
      metadata: { name: category.name },
    });

    return res.status(201).json({
      success: true,
      message: 'Parking category created successfully.',
      data: { category, sqliteMirrored },
    });
  } catch (err) {
    if (err.code === 11000) {
      return res.status(409).json({
        success: false,
        message: 'A parking category with this name already exists.',
      });
    }
    next(err);
  }
};

const updateParkingCategory = async (req, res, next) => {
  try {
    const category = await ParkingCategory.findById(req.params.id);
    if (!category) {
      return res.status(404).json({
        success: false,
        message: 'Parking category not found.',
      });
    }

    if (req.body.description !== undefined) {
      category.description = String(req.body.description).trim();
    }
    if (req.body.defaultHourlyRate !== undefined) {
      const rate = Number(req.body.defaultHourlyRate);
      if (Number.isNaN(rate) || rate < 0) {
        return res.status(400).json({
          success: false,
          message: 'defaultHourlyRate must be a non-negative number.',
        });
      }
      category.defaultHourlyRate = rate;
    }
    if (req.body.maxDurationHours !== undefined) {
      const maxHours = Number(req.body.maxDurationHours);
      if (Number.isNaN(maxHours) || maxHours < 1) {
        return res.status(400).json({
          success: false,
          message: 'maxDurationHours must be at least 1.',
        });
      }
      category.maxDurationHours = maxHours;
    }
    if (req.body.isActive !== undefined) {
      category.isActive = Boolean(req.body.isActive);
    }

    await category.save();

    try {
      await createOrUpdateCategory({
        name: category.name,
        description: category.description,
        defaultHourlyRate: category.defaultHourlyRate,
        maxDurationHours: category.maxDurationHours,
      });
    } catch (sqlErr) {
      console.warn(`[AdminCategoryUpdate] SQLite mirror warning: ${sqlErr.message}`);
    }

    await logAudit({
      actorId: getCurrentUserId(req),
      action: 'ADMIN_CATEGORY_UPDATE',
      resourceType: 'ParkingCategory',
      resourceId: category._id,
      outcome: 'Success',
      metadata: { name: category.name, isActive: category.isActive },
    });

    return res.status(200).json({
      success: true,
      message: 'Parking category updated successfully.',
      data: { category },
    });
  } catch (err) {
    next(err);
  }
};

const deleteParkingCategory = async (req, res, next) => {
  try {
    const category = await ParkingCategory.findById(req.params.id);
    if (!category) {
      return res.status(404).json({
        success: false,
        message: 'Parking category not found.',
      });
    }

    const name = category.name;
    await category.deleteOne();

    try {
      await deleteCategorySQL(name);
    } catch (sqlErr) {
      console.warn(`[AdminCategoryDelete] SQLite delete warning: ${sqlErr.message}`);
    }

    await logAudit({
      actorId: getCurrentUserId(req),
      action: 'ADMIN_CATEGORY_DELETE',
      resourceType: 'ParkingCategory',
      resourceId: category._id,
      outcome: 'Success',
      metadata: { name },
    });

    return res.status(200).json({
      success: true,
      message: 'Parking category deleted successfully.',
    });
  } catch (err) {
    next(err);
  }
};

const syncSQLiteSummary = async (req, res, next) => {
  try {
    const [areas, categories, slotAgg] = await Promise.all([
      ParkingArea.find(),
      ParkingCategory.find(),
      ParkingSlot.aggregate([
        {
          $group: {
            _id: { areaId: '$areaId', vehicleCategory: '$vehicleCategory' },
            totalSlots: { $sum: 1 },
            availableSlots: {
              $sum: { $cond: [{ $eq: ['$status', 'Available'] }, 1, 0] },
            },
          },
        },
      ]),
    ]);

    for (const area of areas) {
      await upsertAreaMirror({
        mongoAreaId: area._id,
        areaName: area.areaName,
        location: area.location,
        floor: area.floor,
        capacity: area.capacity,
      });
    }

    const categoryNames = new Set();
    for (const cat of categories) {
      await createOrUpdateCategory({
        name: cat.name,
        description: cat.description,
        defaultHourlyRate: cat.defaultHourlyRate,
        maxDurationHours: cat.maxDurationHours,
      });
      categoryNames.add(cat.name);
    }

    let syncedRows = 0;
    for (const row of slotAgg) {
      const catName = row._id.vehicleCategory;
      if (!categoryNames.has(catName)) {
        continue;
      }
      await upsertAreaSlotSummary({
        mongoAreaId: row._id.areaId,
        categoryName: catName,
        totalSlots: row.totalSlots,
        availableSlots: row.availableSlots,
      });
      syncedRows += 1;
    }

    const summaries = await getAreaCategorySummaries();

    return res.status(200).json({
      success: true,
      data: {
        syncedRows,
        summaries,
      },
    });
  } catch (err) {
    next(err);
  }
};

const getDbStatus = async (req, res, next) => {
  try {
    const [nativePing, sqliteTableCounts] = await Promise.all([
      pingMongoNative(),
      getSQLiteTableCounts().catch(() => null),
    ]);

    return res.status(200).json({
      success: true,
      data: {
        mongoose: {
          status: getMongoStatus(),
        },
        mongoNative: nativePing,
        sqlite: {
          status: getSQLiteStatus(),
          tableCounts: sqliteTableCounts,
        },
      },
    });
  } catch (err) {
    next(err);
  }
};

module.exports = {
  getDashboard,
  createAdminParkingArea,
  updateAdminSlotStatus,
  getParkingCategories,
  createParkingCategory,
  updateParkingCategory,
  deleteParkingCategory,
  syncSQLiteSummary,
  getDbStatus,
};
