const express = require('express');
const { verifyToken, authorizeRoles } = require('../middleware/authMiddleware');
const { requireFields, validateObjectId } = require('../middleware/validate');
const {
  getDashboard,
  createAdminParkingArea,
  updateAdminSlotStatus,
  getParkingCategories,
  createParkingCategory,
  updateParkingCategory,
  deleteParkingCategory,
  syncSQLiteSummary,
  getDbStatus,
} = require('../controllers/adminController');

const router = express.Router();

router.use('/admin', verifyToken, authorizeRoles('admin'));

router.get('/admin/dashboard', getDashboard);
router.post(
  '/admin/parking-areas',
  requireFields(['areaName', 'location', 'floor', 'capacity']),
  createAdminParkingArea
);
router.put(
  '/admin/parking-slots/:id/status',
  validateObjectId('id'),
  requireFields(['status']),
  updateAdminSlotStatus
);
router.get('/admin/parking-categories', getParkingCategories);
router.post('/admin/parking-categories', requireFields(['name']), createParkingCategory);
router.put('/admin/parking-categories/:id', validateObjectId('id'), updateParkingCategory);
router.delete('/admin/parking-categories/:id', validateObjectId('id'), deleteParkingCategory);
router.post('/admin/sqlite/summaries', syncSQLiteSummary);
router.get('/admin/db-status', getDbStatus);

module.exports = router;
