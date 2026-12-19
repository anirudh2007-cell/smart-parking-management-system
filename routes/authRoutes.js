const express = require('express');
const { requireFields } = require('../middleware/validate');
const { verifyToken, authorizeRoles } = require('../middleware/authMiddleware');
const {
  register,
  login,
  getProfile,
  getAllUsers,
} = require('../controllers/authController');

const router = express.Router();

router.post('/auth/register', requireFields(['name', 'email', 'password']), register);
router.post('/auth/login', requireFields(['email', 'password']), login);
router.get('/users/profile', verifyToken, getProfile);
router.get('/users', verifyToken, authorizeRoles('admin'), getAllUsers);

module.exports = router;
