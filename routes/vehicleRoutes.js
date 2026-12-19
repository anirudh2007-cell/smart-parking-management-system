const express = require('express');
const { verifyToken } = require('../middleware/authMiddleware');
const { requireFields, validateObjectId } = require('../middleware/validate');
const {
  createVehicle,
  getVehicles,
  updateVehicle,
  deleteVehicle,
} = require('../controllers/vehicleController');

const router = express.Router();

router.post('/vehicles', verifyToken, requireFields(['vehicleNumber', 'vehicleType']), createVehicle);
router.get('/vehicles', verifyToken, getVehicles);
router.put('/vehicles/:id', verifyToken, validateObjectId('id'), updateVehicle);
router.delete('/vehicles/:id', verifyToken, validateObjectId('id'), deleteVehicle);

module.exports = router;
