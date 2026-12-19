const express = require('express');
const { verifyToken, authorizeRoles } = require('../middleware/authMiddleware');
const { validateObjectId } = require('../middleware/validate');
const {
  recordEntry,
  recordExit,
  getTransactions,
  getTransactionById,
} = require('../controllers/transactionController');

const router = express.Router();

router.post('/parking/entry', verifyToken, authorizeRoles('admin', 'staff'), recordEntry);
router.post(
  '/parking/:id/exit',
  verifyToken,
  authorizeRoles('admin', 'staff'),
  validateObjectId('id'),
  recordExit
);
router.get('/parking/transactions', verifyToken, getTransactions);
router.get('/parking/transactions/:id', verifyToken, validateObjectId('id'), getTransactionById);

module.exports = router;
