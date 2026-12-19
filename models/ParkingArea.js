const mongoose = require('mongoose');

const parkingAreaSchema = new mongoose.Schema(
  {
    areaName: {
      type: String,
      required: true,
      trim: true,
    },
    location: {
      type: String,
      required: true,
      trim: true,
    },
    floor: {
      type: String,
      required: true,
      trim: true,
    },
    capacity: {
      type: Number,
      required: true,
      min: 1,
    },
  },
  {
    timestamps: true,
  }
);

parkingAreaSchema.index({ areaName: 1, floor: 1 }, { unique: true });

module.exports = mongoose.model('ParkingArea', parkingAreaSchema);
