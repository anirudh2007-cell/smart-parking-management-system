const express = require('express');
const { verifyToken } = require('../middleware/authMiddleware');
const { requireFields, validateObjectId } = require('../middleware/validate');
const {
  getAvailableSlots,
  createReservation,
  getMyReservations,
  getReservationById,
  cancelReservation,
} = require('../controllers/reservationController');

const router = express.Router();

router.get('/parking-slots/available', verifyToken, getAvailableSlots);
router.post(
  '/reservations',
  verifyToken,
  requireFields(['vehicleId', 'slotId', 'startTime', 'endTime']),
  createReservation
);
// Keep /reservations/my strictly ABOVE /reservations/:id
router.get('/reservations/my', verifyToken, getMyReservations);
router.get('/reservations/:id', verifyToken, validateObjectId('id'), getReservationById);
router.patch('/reservations/:id/cancel', verifyToken, validateObjectId('id'), cancelReservation);

module.exports = router;
