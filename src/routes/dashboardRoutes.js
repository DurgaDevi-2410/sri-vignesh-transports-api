const express = require('express');
const { getDashboardData } = require('../controllers/dashboardController');
const { authenticateJWT } = require('../middleware/authMiddleware');

const router = express.Router();

// GET /api/dashboard (Protected)
router.get('/', authenticateJWT, getDashboardData);

module.exports = router;
