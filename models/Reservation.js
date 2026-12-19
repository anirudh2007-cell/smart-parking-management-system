const mongoose = require('mongoose');
const { RESERVATION_STATUSES } = require('../utils/constants');

const reservationSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    vehicleId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Vehicle',
      required: true,
    },
    slotId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'ParkingSlot',
      required: true,
    },
    startTime: {
      type: Date,
      required: true,
    },
    endTime: {
      type: Date,
      required: true,
      validate: {
        validator: function (value) {
          return this.startTime && value > this.startTime;
        },
        message: 'endTime must be after startTime.',
      },
    },
    status: {
      type: String,
      enum: RESERVATION_STATUSES,
      default: 'Confirmed',
    },
    qrToken: {
      type: String,
      unique: true,
      required: true,
    },
  },
  {
    timestamps: true,
  }
);

reservationSchema.index({ slotId: 1, status: 1, startTime: 1, endTime: 1 });
reservationSchema.index({ vehicleId: 1, status: 1, startTime: 1, endTime: 1 });

module.exports = mongoose.model('Reservation', reservationSchema);
