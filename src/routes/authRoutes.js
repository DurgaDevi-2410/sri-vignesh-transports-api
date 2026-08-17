const express = require('express');
const { login, getMe, changePassword, registerUser } = require('../controllers/authController');
const { authenticateJWT, authorizeRoles } = require('../middleware/authMiddleware');

const router = express.Router();

// POST /api/auth/login
router.post('/login', login);

// GET /api/auth/me (Protected)
router.get('/me', authenticateJWT, getMe);

// POST /api/auth/change-password (Protected)
router.post('/change-password', authenticateJWT, changePassword);

// POST /api/auth/register (Protected - Administrator only)
router.post('/register', authenticateJWT, authorizeRoles('Administrator'), registerUser);

module.exports = router;
