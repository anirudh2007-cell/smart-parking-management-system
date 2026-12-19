const mongoose = require('mongoose');
const { VEHICLE_TYPES, SLOT_STATUSES } = require('../utils/constants');

const parkingSlotSchema = new mongoose.Schema(
  {
    slotCode: {
      type: String,
      required: true,
      unique: true,
      uppercase: true,
      trim: true,
    },
    areaId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'ParkingArea',
      required: true,
    },
    vehicleCategory: {
      type: String,
      enum: VEHICLE_TYPES,
      required: true,
    },
    status: {
      type: String,
      enum: SLOT_STATUSES,
      default: 'Available',
    },
    maintenanceNote: {
      type: String,
      default: '',
      trim: true,
    },
  },
  {
    timestamps: true,
  }
);

module.exports = mongoose.model('ParkingSlot', parkingSlotSchema);
