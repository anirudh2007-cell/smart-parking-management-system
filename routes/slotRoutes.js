const express = require('express');
const { verifyToken, authorizeRoles } = require('../middleware/authMiddleware');
const { requireFields, validateObjectId } = require('../middleware/validate');
const {
  createParkingArea,
  getParkingAreas,
  createParkingSlot,
  getParkingSlots,
  updateSlotStatus,
} = require('../controllers/slotController');

const router = express.Router();

router.post(
  '/parking-areas',
  verifyToken,
  authorizeRoles('admin'),
  requireFields(['areaName', 'location', 'floor', 'capacity']),
  createParkingArea
);
router.get('/parking-areas', verifyToken, getParkingAreas);

router.post(
  '/parking-slots',
  verifyToken,
  authorizeRoles('admin'),
  requireFields(['slotCode', 'areaId', 'vehicleCategory']),
  createParkingSlot
);
router.get('/parking-slots', verifyToken, getParkingSlots);

router.patch(
  '/parking-slots/:id/status',
  verifyToken,
  authorizeRoles('admin', 'staff'),
  validateObjectId('id'),
  requireFields(['status']),
  updateSlotStatus
);

module.exports = router;
