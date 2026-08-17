const express = require('express');
const {
  getLocalBookings,
  getLocalBookingById,
  createLocalBooking,
  updateLocalBooking,
  deleteLocalBooking,
  getCorporateBookings,
  getCorporateBookingById,
  createCorporateBooking,
  updateCorporateBooking,
  deleteCorporateBooking,
} = require('../controllers/bookingController');
const { authenticateJWT } = require('../middleware/authMiddleware');

const localRouter = express.Router();
const corporateRouter = express.Router();

// Local Dispatches Routes
localRouter.use(authenticateJWT);
localRouter.get('/', getLocalBookings);
localRouter.get('/:id', getLocalBookingById);
localRouter.post('/', createLocalBooking);
localRouter.put('/:id', updateLocalBooking);
localRouter.delete('/:id', deleteLocalBooking);

// Corporate Fleet Bookings Routes
corporateRouter.use(authenticateJWT);
corporateRouter.get('/', getCorporateBookings);
corporateRouter.get('/:id', getCorporateBookingById);
corporateRouter.post('/', createCorporateBooking);
corporateRouter.put('/:id', updateCorporateBooking);
corporateRouter.delete('/:id', deleteCorporateBooking);

module.exports = {
  localRouter,
  corporateRouter,
};
