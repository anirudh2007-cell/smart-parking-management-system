const mongoose = require('mongoose');

const parkingCategorySchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: true,
      unique: true,
      trim: true,
    },
    description: {
      type: String,
      default: '',
      trim: true,
    },
    defaultHourlyRate: {
      type: Number,
      default: 0,
      min: 0,
    },
    maxDurationHours: {
      type: Number,
      default: 24,
      min: 1,
    },
    isActive: {
      type: Boolean,
      default: true,
    },
  },
  {
    timestamps: true,
  }
);

module.exports = mongoose.model('ParkingCategory', parkingCategorySchema);
