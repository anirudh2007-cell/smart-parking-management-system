require('dotenv').config();

const bcrypt = require('bcryptjs');
const mongoose = require('mongoose');
const { connectMongoDB } = require('../config/mongodb');
const { db: sqliteDb, initSQLite } = require('../config/sqlite');
const User = require('../models/User');
const ParkingCategory = require('../models/ParkingCategory');
const ParkingArea = require('../models/ParkingArea');
const ParkingSlot = require('../models/ParkingSlot');
const Vehicle = require('../models/Vehicle');
const {
  createOrUpdateCategory,
  upsertAreaMirror,
  upsertAreaSlotSummary,
} = require('../services/sqliteService');

const DEMO_USERS = [
  { name: 'Demo Admin', email: 'admin@smartparking.demo', role: 'admin', password: 'AdminPassword123!' },
  { name: 'Demo Gate Staff', email: 'staff@smartparking.demo', role: 'staff', password: 'StaffPassword123!' },
  { name: 'Aarav Demo', email: 'driver1@smartparking.demo', role: 'user', password: 'DriverPassword123!' },
  { name: 'Meera Demo', email: 'driver2@smartparking.demo', role: 'user', password: 'DriverPassword123!' },
];

const DEMO_CATEGORIES = [
  { name: 'Two-Wheeler', description: 'Motorcycles and scooters', defaultHourlyRate: 20, maxDurationHours: 24 },
  { name: 'Four-Wheeler', description: 'Standard cars and sedans', defaultHourlyRate: 50, maxDurationHours: 24 },
  { name: 'EV', description: 'Electric vehicle charging bays', defaultHourlyRate: 60, maxDurationHours: 12 },
  { name: 'Heavy', description: 'SUVs, vans, and heavy vehicles', defaultHourlyRate: 80, maxDurationHours: 24 },
];

const DEMO_AREAS = [
  { areaName: 'Block A', location: 'North Campus Gate', floor: 'Ground', capacity: 10 },
  { areaName: 'Block B', location: 'South Campus Gate', floor: 'First', capacity: 10 },
];

const DEMO_SLOTS = [
  { slotCode: 'A1-01', areaKey: 'Block A|Ground', vehicleCategory: 'Four-Wheeler' },
  { slotCode: 'A1-02', areaKey: 'Block A|Ground', vehicleCategory: 'Four-Wheeler' },
  { slotCode: 'A1-03', areaKey: 'Block A|Ground', vehicleCategory: 'Two-Wheeler' },
  { slotCode: 'A1-04', areaKey: 'Block A|Ground', vehicleCategory: 'EV' },
  { slotCode: 'B1-01', areaKey: 'Block B|First', vehicleCategory: 'Four-Wheeler' },
  { slotCode: 'B1-02', areaKey: 'Block B|First', vehicleCategory: 'Heavy' },
];

const closeSQLite = () =>
  new Promise((resolve) => {
    sqliteDb.close(() => resolve());
  });

const seed = async () => {
  try {
    await initSQLite();
    const mongoConnected = await connectMongoDB();
    if (!mongoConnected) {
      console.error('[Seed] Error: MongoDB is not connected. Start MongoDB or check MONGODB_URI in .env.');
      process.exitCode = 1;
      return;
    }

    // 1. Seed Users
    const userMap = {};
    for (const u of DEMO_USERS) {
      let existing = await User.findOne({ email: u.email });
      if (!existing) {
        const passwordHash = await bcrypt.hash(u.password, 10);
        existing = await User.create({
          name: u.name,
          email: u.email,
          passwordHash,
          role: u.role,
          accountStatus: 'Active',
        });
        console.log(`[Seed] Created user: ${u.email} (${u.role})`);
      } else {
        console.log(`[Seed] User exists: ${u.email}`);
      }
      userMap[u.email] = existing;
    }

    // 2. Seed Parking Categories (MongoDB + SQLite)
    for (const cat of DEMO_CATEGORIES) {
      let existing = await ParkingCategory.findOne({ name: cat.name });
      if (!existing) {
        existing = await ParkingCategory.create(cat);
        console.log(`[Seed] Created category: ${cat.name}`);
      }
      await createOrUpdateCategory(cat);
    }

    // 3. Seed Parking Areas (MongoDB + SQLite)
    const areaMap = {};
    for (const area of DEMO_AREAS) {
      let existing = await ParkingArea.findOne({ areaName: area.areaName, floor: area.floor });
      if (!existing) {
        existing = await ParkingArea.create(area);
        console.log(`[Seed] Created area: ${area.areaName} (${area.floor})`);
      }
      areaMap[`${area.areaName}|${area.floor}`] = existing;
      await upsertAreaMirror({
        mongoAreaId: existing._id,
        areaName: existing.areaName,
        location: existing.location,
        floor: existing.floor,
        capacity: existing.capacity,
      });
    }

    // 4. Seed Parking Slots
    for (const s of DEMO_SLOTS) {
      const area = areaMap[s.areaKey];
      const existing = await ParkingSlot.findOne({ slotCode: s.slotCode });
      if (!existing) {
        await ParkingSlot.create({
          slotCode: s.slotCode,
          areaId: area._id,
          vehicleCategory: s.vehicleCategory,
          status: 'Available',
        });
        console.log(`[Seed] Created slot: ${s.slotCode}`);
      }
    }

    // 5. Seed Vehicles
    const demoVehicles = [
      { vehicleNumber: 'TS09DM0001', vehicleType: 'Four-Wheeler', ownerEmail: 'driver1@smartparking.demo' },
      { vehicleNumber: 'TS09DM0002', vehicleType: 'Four-Wheeler', ownerEmail: 'driver2@smartparking.demo' },
    ];
    for (const v of demoVehicles) {
      const existing = await Vehicle.findOne({ vehicleNumber: v.vehicleNumber });
      if (!existing) {
        await Vehicle.create({
          vehicleNumber: v.vehicleNumber,
          vehicleType: v.vehicleType,
          ownerId: userMap[v.ownerEmail]._id,
          registrationStatus: 'Active',
        });
        console.log(`[Seed] Created vehicle: ${v.vehicleNumber}`);
      }
    }

    // 6. Recompute SQLite area_slot_summaries
    const slotAgg = await ParkingSlot.aggregate([
      {
        $group: {
          _id: { areaId: '$areaId', vehicleCategory: '$vehicleCategory' },
          totalSlots: { $sum: 1 },
          availableSlots: {
            $sum: { $cond: [{ $eq: ['$status', 'Available'] }, 1, 0] },
          },
        },
      },
    ]);
    for (const row of slotAgg) {
      await upsertAreaSlotSummary({
        mongoAreaId: row._id.areaId,
        categoryName: row._id.vehicleCategory,
        totalSlots: row.totalSlots,
        availableSlots: row.availableSlots,
      });
    }

    console.log('\n[Seed] Completed successfully. Demo credentials:');
    for (const u of DEMO_USERS) {
      console.log(`  - ${u.role.padEnd(5)} | ${u.email} | ${u.password}`);
    }
  } catch (err) {
    console.error('[Seed] Error:', err.message);
    process.exitCode = 1;
  } finally {
    await mongoose.connection.close().catch(() => {});
    await closeSQLite();
  }
};

seed();
