const { pool } = require('../config/db');
const { getPaymentStatus } = require('../utils/calculations');
const crypto = require('crypto');

// =============================================================================
// LOCAL BOOKINGS (Dispatches)
// =============================================================================

// GET /api/local-bookings
const getLocalBookings = async (req, res, next) => {
  try {
    const { search, status, paymentStatus, startDate, endDate } = req.query;

    let query = `
      SELECT lb.id, lb.booking_number as bookingNumber, lb.booking_date as bookingDate,
             lb.vehicle_id as vehicleId, v.vehicle_number as vehicleNumber, v.vehicle_type as vehicleType,
             v.driver_name as driverName, v.driver_phone as driverPhone,
             lb.customer_name as customerName, lb.customer_phone as customerPhone,
             lb.pickup_location as pickupLocation, lb.drop_location as dropLocation,
             lb.route, lb.fare, lb.paid_amount as paidAmount,
             lb.payment_status as paymentStatus, lb.booking_status as status,
             lb.notes, lb.created_at as createdAt, lb.updated_at as updatedAt
      FROM local_bookings lb
      JOIN vehicles v ON lb.vehicle_id = v.id
      WHERE 1=1
    `;
    const params = [];

    if (search) {
      query += ` AND (lb.booking_number LIKE ? OR lb.customer_name LIKE ? OR lb.customer_phone LIKE ? OR v.vehicle_number LIKE ? OR lb.route LIKE ?)`;
      const searchPattern = `%${search}%`;
      params.push(searchPattern, searchPattern, searchPattern, searchPattern, searchPattern);
    }

    if (status && status !== 'All') {
      query += ` AND lb.booking_status = ?`;
      params.push(status);
    }

    if (paymentStatus && paymentStatus !== 'All') {
      query += ` AND lb.payment_status = ?`;
      params.push(paymentStatus);
    }

    if (startDate) {
      query += ` AND lb.booking_date >= ?`;
      params.push(startDate);
    }

    if (endDate) {
      query += ` AND lb.booking_date <= ?`;
      params.push(endDate);
    }

    query += ` ORDER BY lb.booking_date DESC, lb.created_at DESC`;

    const [rows] = await pool.query(query, params);
    res.json({ success: true, count: rows.length, data: rows });
  } catch (error) {
    next(error);
  }
};

// GET /api/local-bookings/:id
const getLocalBookingById = async (req, res, next) => {
  try {
    const { id } = req.params;
    const [rows] = await pool.query(
      `SELECT lb.id, lb.booking_number as bookingNumber, lb.booking_date as bookingDate,
              lb.vehicle_id as vehicleId, v.vehicle_number as vehicleNumber, v.vehicle_type as vehicleType,
              v.driver_name as driverName, v.driver_phone as driverPhone,
              lb.customer_name as customerName, lb.customer_phone as customerPhone,
              lb.pickup_location as pickupLocation, lb.drop_location as dropLocation,
              lb.route, lb.fare, lb.paid_amount as paidAmount,
              lb.payment_status as paymentStatus, lb.booking_status as status,
              lb.notes, lb.created_at as createdAt
       FROM local_bookings lb
       JOIN vehicles v ON lb.vehicle_id = v.id
       WHERE lb.id = ?`,
      [id]
    );

    if (rows.length === 0) {
      return res.status(404).json({ success: false, message: 'Local booking not found.' });
    }

    res.json({ success: true, data: rows[0] });
  } catch (error) {
    next(error);
  }
};

// POST /api/local-bookings
const createLocalBooking = async (req, res, next) => {
  try {
    const {
      bookingDate, vehicleId, customerName, customerPhone,
      pickupLocation, dropLocation, route, fare, paidAmount,
      paymentStatus, status, notes
    } = req.body;

    const id = `lb-${crypto.randomUUID().slice(0, 8)}`;
    const randomSeq = Math.floor(100 + Math.random() * 900);
    const bookingNumber = `LD-2026-${randomSeq}`;

    const numFare = parseFloat(fare) || 0;
    const numPaid = parseFloat(paidAmount) || 0;
    const calcPaymentStatus = paymentStatus || getPaymentStatus(numFare, numPaid);
    const bookingStatus = status || 'Pending';
    const computedRoute = route || `${pickupLocation} ➔ ${dropLocation}`;

    await pool.query(
      `INSERT INTO local_bookings 
       (id, booking_number, booking_date, vehicle_id, customer_name, customer_phone,
        pickup_location, drop_location, route, fare, paid_amount, payment_status, booking_status, notes)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        id, bookingNumber, bookingDate || new Date().toISOString().split('T')[0],
        vehicleId, customerName, customerPhone || null, pickupLocation, dropLocation,
        computedRoute, numFare, numPaid, calcPaymentStatus, bookingStatus, notes || null
      ]
    );

    // If initial payment recorded with booking, log in payments ledger
    if (numPaid > 0) {
      const paymentId = `pay-${crypto.randomUUID().slice(0, 8)}`;
      await pool.query(
        `INSERT INTO payments (id, local_booking_id, customer_name, amount, payment_date, payment_method, notes)
         VALUES (?, ?, ?, ?, CURDATE(), 'Cash', 'Advance booking payment')`,
        [paymentId, id, customerName, numPaid]
      );
    }

    const [created] = await pool.query(
      `SELECT lb.id, lb.booking_number as bookingNumber, lb.booking_date as bookingDate,
              lb.vehicle_id as vehicleId, v.vehicle_number as vehicleNumber,
              lb.customer_name as customerName, lb.customer_phone as customerPhone,
              lb.pickup_location as pickupLocation, lb.drop_location as dropLocation,
              lb.route, lb.fare, lb.paid_amount as paidAmount,
              lb.payment_status as paymentStatus, lb.booking_status as status, lb.notes
       FROM local_bookings lb JOIN vehicles v ON lb.vehicle_id = v.id WHERE lb.id = ?`,
      [id]
    );

    res.status(201).json({
      success: true,
      message: 'Local booking dispatch created successfully.',
      data: created[0],
    });
  } catch (error) {
    next(error);
  }
};

// PUT /api/local-bookings/:id
const updateLocalBooking = async (req, res, next) => {
  try {
    const { id } = req.params;
    const {
      bookingDate, vehicleId, customerName, customerPhone,
      pickupLocation, dropLocation, route, fare, paidAmount,
      paymentStatus, status, notes
    } = req.body;

    const [existing] = await pool.query('SELECT * FROM local_bookings WHERE id = ?', [id]);
    if (existing.length === 0) {
      return res.status(404).json({ success: false, message: 'Local booking not found.' });
    }

    const current = existing[0];
    const numFare = fare !== undefined ? parseFloat(fare) : current.fare;
    const numPaid = paidAmount !== undefined ? parseFloat(paidAmount) : current.paid_amount;
    const calcPaymentStatus = paymentStatus || getPaymentStatus(numFare, numPaid);

    await pool.query(
      `UPDATE local_bookings SET
        booking_date = ?, vehicle_id = ?, customer_name = ?, customer_phone = ?,
        pickup_location = ?, drop_location = ?, route = ?, fare = ?, paid_amount = ?,
        payment_status = ?, booking_status = ?, notes = ?
       WHERE id = ?`,
      [
        bookingDate || current.booking_date,
        vehicleId || current.vehicle_id,
        customerName || current.customer_name,
        customerPhone !== undefined ? customerPhone : current.customer_phone,
        pickupLocation || current.pickup_location,
        dropLocation || current.drop_location,
        route || current.route,
        numFare,
        numPaid,
        calcPaymentStatus,
        status || current.booking_status,
        notes !== undefined ? notes : current.notes,
        id
      ]
    );

    const [updated] = await pool.query(
      `SELECT lb.id, lb.booking_number as bookingNumber, lb.booking_date as bookingDate,
              lb.vehicle_id as vehicleId, v.vehicle_number as vehicleNumber,
              lb.customer_name as customerName, lb.customer_phone as customerPhone,
              lb.pickup_location as pickupLocation, lb.drop_location as dropLocation,
              lb.route, lb.fare, lb.paid_amount as paidAmount,
              lb.payment_status as paymentStatus, lb.booking_status as status, lb.notes
       FROM local_bookings lb JOIN vehicles v ON lb.vehicle_id = v.id WHERE lb.id = ?`,
      [id]
    );

    res.json({
      success: true,
      message: 'Local booking updated successfully.',
      data: updated[0],
    });
  } catch (error) {
    next(error);
  }
};

// DELETE /api/local-bookings/:id
const deleteLocalBooking = async (req, res, next) => {
  try {
    const { id } = req.params;
    const [existing] = await pool.query('SELECT booking_number FROM local_bookings WHERE id = ?', [id]);
    if (existing.length === 0) {
      return res.status(404).json({ success: false, message: 'Local booking not found.' });
    }

    await pool.query('DELETE FROM local_bookings WHERE id = ?', [id]);
    res.json({
      success: true,
      message: `Local booking ${existing[0].booking_number} deleted successfully.`,
    });
  } catch (error) {
    next(error);
  }
};

// =============================================================================
// CORPORATE BOOKINGS (Enterprise Fleet)
// =============================================================================

// GET /api/corporate-bookings
const getCorporateBookings = async (req, res, next) => {
  try {
    const { search, companyId, vehicleId, status, paymentStatus, startDate, endDate } = req.query;

    let query = `
      SELECT cb.id, cb.booking_number as bookingNumber, cb.booking_date as bookingDate,
             cb.company_id as companyId, c.company_name as companyName,
             cb.vehicle_id as vehicleId, v.vehicle_number as vehicleNumber, v.vehicle_type as vehicleType,
             cb.driver_name as driverName, cb.driver_phone as driverPhone,
             cb.customer_name as customerName, cb.customer_phone as customerPhone,
             cb.pickup_location as pickupLocation, cb.drop_location as dropLocation,
             cb.route, cb.fare, cb.paid_amount as paidAmount,
             cb.payment_status as paymentStatus, cb.booking_status as status,
             cb.notes, cb.created_at as createdAt, cb.updated_at as updatedAt
      FROM corporate_bookings cb
      JOIN companies c ON cb.company_id = c.id
      JOIN vehicles v ON cb.vehicle_id = v.id
      WHERE 1=1
    `;
    const params = [];

    if (search) {
      query += ` AND (cb.booking_number LIKE ? OR c.company_name LIKE ? OR cb.customer_name LIKE ? OR v.vehicle_number LIKE ? OR cb.route LIKE ?)`;
      const searchPattern = `%${search}%`;
      params.push(searchPattern, searchPattern, searchPattern, searchPattern, searchPattern);
    }

    if (companyId) {
      query += ` AND cb.company_id = ?`;
      params.push(companyId);
    }

    if (vehicleId) {
      query += ` AND cb.vehicle_id = ?`;
      params.push(vehicleId);
    }

    if (status && status !== 'All') {
      query += ` AND cb.booking_status = ?`;
      params.push(status);
    }

    if (paymentStatus && paymentStatus !== 'All') {
      query += ` AND cb.payment_status = ?`;
      params.push(paymentStatus);
    }

    if (startDate) {
      query += ` AND cb.booking_date >= ?`;
      params.push(startDate);
    }

    if (endDate) {
      query += ` AND cb.booking_date <= ?`;
      params.push(endDate);
    }

    query += ` ORDER BY cb.booking_date DESC, cb.created_at DESC`;

    const [rows] = await pool.query(query, params);
    res.json({ success: true, count: rows.length, data: rows });
  } catch (error) {
    next(error);
  }
};

// GET /api/corporate-bookings/:id
const getCorporateBookingById = async (req, res, next) => {
  try {
    const { id } = req.params;
    const [rows] = await pool.query(
      `SELECT cb.id, cb.booking_number as bookingNumber, cb.booking_date as bookingDate,
              cb.company_id as companyId, c.company_name as companyName,
              cb.vehicle_id as vehicleId, v.vehicle_number as vehicleNumber, v.vehicle_type as vehicleType,
              cb.driver_name as driverName, cb.driver_phone as driverPhone,
              cb.customer_name as customerName, cb.customer_phone as customerPhone,
              cb.pickup_location as pickupLocation, cb.drop_location as dropLocation,
              cb.route, cb.fare, cb.paid_amount as paidAmount,
              cb.payment_status as paymentStatus, cb.booking_status as status,
              cb.notes, cb.created_at as createdAt
       FROM corporate_bookings cb
       JOIN companies c ON cb.company_id = c.id
       JOIN vehicles v ON cb.vehicle_id = v.id
       WHERE cb.id = ?`,
      [id]
    );

    if (rows.length === 0) {
      return res.status(404).json({ success: false, message: 'Corporate booking not found.' });
    }

    res.json({ success: true, data: rows[0] });
  } catch (error) {
    next(error);
  }
};

// POST /api/corporate-bookings
const createCorporateBooking = async (req, res, next) => {
  try {
    const {
      bookingDate, companyId, vehicleId, driverName, driverPhone,
      customerName, customerPhone, pickupLocation, dropLocation, route,
      fare, paidAmount, paymentStatus, status, notes
    } = req.body;

    const id = `cb-${crypto.randomUUID().slice(0, 8)}`;
    const randomSeq = Math.floor(100 + Math.random() * 900);
    const bookingNumber = `CB-2026-${randomSeq}`;

    const numFare = parseFloat(fare) || 0;
    const numPaid = parseFloat(paidAmount) || 0;
    const calcPaymentStatus = paymentStatus || getPaymentStatus(numFare, numPaid);
    const bookingStatus = status || 'Pending';
    const computedRoute = route || `${pickupLocation} ➔ ${dropLocation}`;

    await pool.query(
      `INSERT INTO corporate_bookings 
       (id, booking_number, booking_date, company_id, vehicle_id, driver_name, driver_phone,
        customer_name, customer_phone, pickup_location, drop_location, route, fare, paid_amount,
        payment_status, booking_status, notes)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        id, bookingNumber, bookingDate || new Date().toISOString().split('T')[0],
        companyId, vehicleId, driverName || null, driverPhone || null,
        customerName || null, customerPhone || null, pickupLocation, dropLocation,
        computedRoute, numFare, numPaid, calcPaymentStatus, bookingStatus, notes || null
      ]
    );

    if (numPaid > 0) {
      const paymentId = `pay-${crypto.randomUUID().slice(0, 8)}`;
      await pool.query(
        `INSERT INTO payments (id, corporate_booking_id, company_id, customer_name, amount, payment_date, payment_method, notes)
         VALUES (?, ?, ?, ?, CURDATE(), 'Bank Transfer', 'Corporate advance settlement')`,
        [paymentId, id, companyId, customerName || 'Corporate Client', numPaid]
      );
    }

    const [created] = await pool.query(
      `SELECT cb.id, cb.booking_number as bookingNumber, cb.booking_date as bookingDate,
              cb.company_id as companyId, c.company_name as companyName,
              cb.vehicle_id as vehicleId, v.vehicle_number as vehicleNumber,
              cb.customer_name as customerName, cb.customer_phone as customerPhone,
              cb.pickup_location as pickupLocation, cb.drop_location as dropLocation,
              cb.route, cb.fare, cb.paid_amount as paidAmount,
              cb.payment_status as paymentStatus, cb.booking_status as status, cb.notes
       FROM corporate_bookings cb
       JOIN companies c ON cb.company_id = c.id
       JOIN vehicles v ON cb.vehicle_id = v.id
       WHERE cb.id = ?`,
      [id]
    );

    res.status(201).json({
      success: true,
      message: 'Corporate fleet booking created successfully.',
      data: created[0],
    });
  } catch (error) {
    next(error);
  }
};

// PUT /api/corporate-bookings/:id
const updateCorporateBooking = async (req, res, next) => {
  try {
    const { id } = req.params;
    const {
      bookingDate, companyId, vehicleId, driverName, driverPhone,
      customerName, customerPhone, pickupLocation, dropLocation, route,
      fare, paidAmount, paymentStatus, status, notes
    } = req.body;

    const [existing] = await pool.query('SELECT * FROM corporate_bookings WHERE id = ?', [id]);
    if (existing.length === 0) {
      return res.status(404).json({ success: false, message: 'Corporate booking not found.' });
    }

    const current = existing[0];
    const numFare = fare !== undefined ? parseFloat(fare) : current.fare;
    const numPaid = paidAmount !== undefined ? parseFloat(paidAmount) : current.paid_amount;
    const calcPaymentStatus = paymentStatus || getPaymentStatus(numFare, numPaid);

    await pool.query(
      `UPDATE corporate_bookings SET
        booking_date = ?, company_id = ?, vehicle_id = ?, driver_name = ?, driver_phone = ?,
        customer_name = ?, customer_phone = ?, pickup_location = ?, drop_location = ?, route = ?,
        fare = ?, paid_amount = ?, payment_status = ?, booking_status = ?, notes = ?
       WHERE id = ?`,
      [
        bookingDate || current.booking_date,
        companyId || current.company_id,
        vehicleId || current.vehicle_id,
        driverName !== undefined ? driverName : current.driver_name,
        driverPhone !== undefined ? driverPhone : current.driver_phone,
        customerName !== undefined ? customerName : current.customer_name,
        customerPhone !== undefined ? customerPhone : current.customer_phone,
        pickupLocation || current.pickup_location,
        dropLocation || current.drop_location,
        route || current.route,
        numFare,
        numPaid,
        calcPaymentStatus,
        status || current.booking_status,
        notes !== undefined ? notes : current.notes,
        id
      ]
    );

    const [updated] = await pool.query(
      `SELECT cb.id, cb.booking_number as bookingNumber, cb.booking_date as bookingDate,
              cb.company_id as companyId, c.company_name as companyName,
              cb.vehicle_id as vehicleId, v.vehicle_number as vehicleNumber,
              cb.customer_name as customerName, cb.customer_phone as customerPhone,
              cb.pickup_location as pickupLocation, cb.drop_location as dropLocation,
              cb.route, cb.fare, cb.paid_amount as paidAmount,
              cb.payment_status as paymentStatus, cb.booking_status as status, cb.notes
       FROM corporate_bookings cb
       JOIN companies c ON cb.company_id = c.id
       JOIN vehicles v ON cb.vehicle_id = v.id
       WHERE cb.id = ?`,
      [id]
    );

    res.json({
      success: true,
      message: 'Corporate booking updated successfully.',
      data: updated[0],
    });
  } catch (error) {
    next(error);
  }
};

// DELETE /api/corporate-bookings/:id
const deleteCorporateBooking = async (req, res, next) => {
  try {
    const { id } = req.params;
    const [existing] = await pool.query('SELECT booking_number FROM corporate_bookings WHERE id = ?', [id]);
    if (existing.length === 0) {
      return res.status(404).json({ success: false, message: 'Corporate booking not found.' });
    }

    await pool.query('DELETE FROM corporate_bookings WHERE id = ?', [id]);
    res.json({
      success: true,
      message: `Corporate booking ${existing[0].booking_number} deleted successfully.`,
    });
  } catch (error) {
    next(error);
  }
};

module.exports = {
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
};
