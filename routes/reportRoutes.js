const express = require('express');
const { verifyToken, authorizeRoles } = require('../middleware/authMiddleware');
const { getSummary, getTransactionsReport, exportReports } = require('../controllers/reportController');
const { getAuditLogs } = require('../controllers/auditController');

const router = express.Router();

router.get('/reports/summary', verifyToken, authorizeRoles('admin', 'staff'), getSummary);
router.get('/reports/transactions', verifyToken, authorizeRoles('admin', 'staff'), getTransactionsReport);
router.get('/reports/export', verifyToken, authorizeRoles('admin'), exportReports);
router.get('/audit-logs', verifyToken, authorizeRoles('admin'), getAuditLogs);

module.exports = router;
