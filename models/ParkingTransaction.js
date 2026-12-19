const mongoose = require('mongoose');
const { TRANSACTION_STATUSES } = require('../utils/constants');

const parkingTransactionSchema = new mongoose.Schema(
  {
    reservationId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Reservation',
      default: null,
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
    entryStaffId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    exitStaffId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    entryTime: {
      type: Date,
      required: true,
      default: Date.now,
    },
    exitTime: {
      type: Date,
      default: null,
    },
    durationMinutes: {
      type: Number,
      default: null,
      min: 0,
    },
    status: {
      type: String,
      enum: TRANSACTION_STATUSES,
      default: 'Active',
    },
    exitNote: {
      type: String,
      default: '',
      trim: true,
    },
  },
  {
    timestamps: true,
  }
);

parkingTransactionSchema.index(
  { slotId: 1 },
  { unique: true, partialFilterExpression: { status: 'Active' } }
);
parkingTransactionSchema.index(
  { vehicleId: 1 },
  { unique: true, partialFilterExpression: { status: 'Active' } }
);
parkingTransactionSchema.index({ entryTime: -1, status: 1 });

module.exports = mongoose.model('ParkingTransaction', parkingTransactionSchema);
