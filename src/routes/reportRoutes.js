const express = require('express');
const {
  getFinancialSummaryReport,
  getRevenueReport,
  getExpenseReport,
  getVehiclePerformanceReport,
} = require('../controllers/reportController');
const { authenticateJWT } = require('../middleware/authMiddleware');

const router = express.Router();

router.use(authenticateJWT);

// Financial summary report for main mobile reports screen
router.get('/summary', getFinancialSummaryReport);

// Individual report endpoints
router.get('/revenue', getRevenueReport);
router.get('/expenses', getExpenseReport);
router.get('/profit', getFinancialSummaryReport);
router.get('/bookings', getFinancialSummaryReport);
router.get('/vehicles', getVehiclePerformanceReport);
router.get('/companies', getFinancialSummaryReport);
router.get('/payments', getFinancialSummaryReport);

module.exports = router;
