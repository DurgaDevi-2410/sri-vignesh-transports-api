const express = require('express');
const {
  getPayments,
  createPayment,
  reconcileBooking,
  deletePayment,
} = require('../controllers/paymentController');
const { authenticateJWT } = require('../middleware/authMiddleware');

const router = express.Router();

router.use(authenticateJWT);
router.get('/', getPayments);
router.post('/', createPayment);
router.put('/:id/reconcile', reconcileBooking);
router.delete('/:id', deletePayment);

module.exports = router;
