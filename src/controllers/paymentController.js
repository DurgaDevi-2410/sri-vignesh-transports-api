const { pool } = require('../config/db');
const { getPaymentStatus } = require('../utils/calculations');
const crypto = require('crypto');

// GET /api/payments
const getPayments = async (req, res, next) => {
  try {
    const { search, method, startDate, endDate } = req.query;

    let query = `
      SELECT p.id, p.local_booking_id as localBookingId, p.corporate_booking_id as corporateBookingId,
             p.company_id as companyId, c.company_name as companyName,
             p.customer_name as customerName, p.amount, p.payment_date as paymentDate,
             p.payment_method as paymentMethod, p.reference_number as referenceNumber,
             p.notes, p.created_at as createdAt,
             COALESCE(lb.booking_number, cb.booking_number) as bookingNumber,
             CASE WHEN p.corporate_booking_id IS NOT NULL THEN 'Corporate' ELSE 'Local' END as nodeType,
             COALESCE(v_lb.vehicle_number, v_cb.vehicle_number) as asset,
             COALESCE(lb.fare, cb.fare) as netFare,
             COALESCE(lb.paid_amount, cb.paid_amount) as totalBookingPaid,
             COALESCE(lb.payment_status, cb.payment_status) as status
      FROM payments p
      LEFT JOIN local_bookings lb ON p.local_booking_id = lb.id
      LEFT JOIN vehicles v_lb ON lb.vehicle_id = v_lb.id
      LEFT JOIN corporate_bookings cb ON p.corporate_booking_id = cb.id
      LEFT JOIN vehicles v_cb ON cb.vehicle_id = v_cb.id
      LEFT JOIN companies c ON p.company_id = c.id
      WHERE 1=1
    `;
    const params = [];

    if (search) {
      query += ` AND (p.customer_name LIKE ? OR p.reference_number LIKE ? OR lb.booking_number LIKE ? OR cb.booking_number LIKE ?)`;
      const searchPattern = `%${search}%`;
      params.push(searchPattern, searchPattern, searchPattern, searchPattern);
    }

    if (method && method !== 'All') {
      query += ` AND p.payment_method = ?`;
      params.push(method);
    }

    if (startDate) {
      query += ` AND p.payment_date >= ?`;
      params.push(startDate);
    }

    if (endDate) {
      query += ` AND p.payment_date <= ?`;
      params.push(endDate);
    }

    query += ` ORDER BY p.payment_date DESC, p.created_at DESC`;

    const [rows] = await pool.query(query, params);

    // Build unified reconciliation entries for the client
    const [allLocals] = await pool.query(
      `SELECT lb.id as bookingId, lb.booking_number as bookingNumber, 'Local' as nodeType,
              lb.customer_name as client, v.vehicle_number as asset, lb.fare as netFare,
              lb.paid_amount as paidAmount, lb.booking_date as postingDate,
              lb.payment_status as status,
              (SELECT payment_method FROM payments WHERE local_booking_id = lb.id ORDER BY payment_date DESC LIMIT 1) as paymentMethod,
              (SELECT reference_number FROM payments WHERE local_booking_id = lb.id ORDER BY payment_date DESC LIMIT 1) as referenceNumber,
              (SELECT payment_date FROM payments WHERE local_booking_id = lb.id ORDER BY payment_date DESC LIMIT 1) as reconciledDate
       FROM local_bookings lb
       JOIN vehicles v ON lb.vehicle_id = v.id`
    );

    const [allCorps] = await pool.query(
      `SELECT cb.id as bookingId, cb.booking_number as bookingNumber, 'Corporate' as nodeType,
              c.company_name as client, v.vehicle_number as asset, cb.fare as netFare,
              cb.paid_amount as paidAmount, cb.booking_date as postingDate,
              cb.payment_status as status,
              (SELECT payment_method FROM payments WHERE corporate_booking_id = cb.id ORDER BY payment_date DESC LIMIT 1) as paymentMethod,
              (SELECT reference_number FROM payments WHERE corporate_booking_id = cb.id ORDER BY payment_date DESC LIMIT 1) as referenceNumber,
              (SELECT payment_date FROM payments WHERE corporate_booking_id = cb.id ORDER BY payment_date DESC LIMIT 1) as reconciledDate
       FROM corporate_bookings cb
       JOIN companies c ON cb.company_id = c.id
       JOIN vehicles v ON cb.vehicle_id = v.id`
    );

    const reconciliations = [...allLocals, ...allCorps].map((r, idx) => {
      const net = parseFloat(r.netFare || 0);
      const paid = parseFloat(r.paidAmount || 0);
      return {
        id: `rec-${idx + 1}`,
        bookingId: r.bookingId,
        bookingNumber: r.bookingNumber,
        nodeType: r.nodeType,
        client: r.client,
        asset: r.asset,
        netFare: net,
        paidAmount: paid,
        outstanding: Math.max(0, net - paid),
        postingDate: r.postingDate,
        status: r.status,
        paymentMethod: r.paymentMethod || 'Bank Transfer',
        referenceNumber: r.referenceNumber || '',
        reconciledDate: r.reconciledDate || null,
      };
    });

    const totalCollected = rows.reduce((s, r) => s + parseFloat(r.amount || 0), 0);

    res.json({
      success: true,
      count: rows.length,
      totalCollected: parseFloat(totalCollected.toFixed(2)),
      data: rows,
      reconciliations,
    });
  } catch (error) {
    next(error);
  }
};

// POST /api/payments (Record Payment & Reconcile Booking)
const createPayment = async (req, res, next) => {
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();

    const {
      bookingId, bookingNumber, nodeType, client, customerName,
      amount, paymentDate, paymentMethod, referenceNumber, notes
    } = req.body;

    const numAmount = parseFloat(amount) || 0;
    if (numAmount <= 0) {
      await connection.rollback();
      return res.status(400).json({ success: false, message: 'Payment amount must be greater than 0.' });
    }

    const id = `pay-${crypto.randomUUID().slice(0, 8)}`;
    const finalClient = client || customerName || 'Valued Customer';
    const isCorporate = nodeType === 'Corporate';

    let localBookingId = null;
    let corporateBookingId = null;
    let companyId = null;

    if (bookingId) {
      if (isCorporate) {
        corporateBookingId = bookingId;
        const [cbRows] = await connection.query('SELECT company_id, fare, paid_amount FROM corporate_bookings WHERE id = ? FOR UPDATE', [bookingId]);
        if (cbRows.length > 0) {
          companyId = cbRows[0].company_id;
          const newPaid = parseFloat(cbRows[0].paid_amount) + numAmount;
          const newStatus = getPaymentStatus(cbRows[0].fare, newPaid);
          await connection.query('UPDATE corporate_bookings SET paid_amount = ?, payment_status = ? WHERE id = ?', [newPaid, newStatus, bookingId]);
        }
      } else {
        localBookingId = bookingId;
        const [lbRows] = await connection.query('SELECT fare, paid_amount FROM local_bookings WHERE id = ? FOR UPDATE', [bookingId]);
        if (lbRows.length > 0) {
          const newPaid = parseFloat(lbRows[0].paid_amount) + numAmount;
          const newStatus = getPaymentStatus(lbRows[0].fare, newPaid);
          await connection.query('UPDATE local_bookings SET paid_amount = ?, payment_status = ? WHERE id = ?', [newPaid, newStatus, bookingId]);
        }
      }
    }

    await connection.query(
      `INSERT INTO payments 
       (id, local_booking_id, corporate_booking_id, company_id, customer_name, amount, payment_date, payment_method, reference_number, notes)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        id, localBookingId, corporateBookingId, companyId, finalClient,
        numAmount, paymentDate || new Date().toISOString().split('T')[0],
        paymentMethod || 'Bank Transfer', referenceNumber || null, notes || null
      ]
    );

    await connection.commit();

    res.status(201).json({
      success: true,
      message: 'Payment recorded and booking ledger reconciled successfully.',
      data: {
        id,
        bookingId,
        amount: numAmount,
        paymentDate: paymentDate || new Date().toISOString().split('T')[0],
        paymentMethod: paymentMethod || 'Bank Transfer',
        referenceNumber,
      },
    });
  } catch (error) {
    await connection.rollback();
    next(error);
  } finally {
    connection.release();
  }
};

// PUT /api/payments/:id/reconcile (Mark full balance as reconciled)
const reconcileBooking = async (req, res, next) => {
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const { id } = req.params; // bookingId or recId

    // Try finding in local bookings first
    const [local] = await connection.query('SELECT id, fare, paid_amount FROM local_bookings WHERE id = ? OR booking_number = ?', [id, id]);
    if (local.length > 0) {
      const fare = parseFloat(local[0].fare);
      const remaining = Math.max(0, fare - parseFloat(local[0].paid_amount));
      await connection.query('UPDATE local_bookings SET paid_amount = fare, payment_status = "Paid" WHERE id = ?', [local[0].id]);
      if (remaining > 0) {
        const payId = `pay-${crypto.randomUUID().slice(0, 8)}`;
        await connection.query(
          `INSERT INTO payments (id, local_booking_id, customer_name, amount, payment_date, payment_method, notes)
           VALUES (?, ?, 'Reconciled Account', ?, CURDATE(), 'Bank Transfer', 'Full ledger balance reconciliation')`,
          [payId, local[0].id, remaining]
        );
      }
      await connection.commit();
      return res.json({ success: true, message: 'Local booking reconciled and marked as Paid.' });
    }

    // Try finding in corporate bookings
    const [corp] = await connection.query('SELECT id, company_id, fare, paid_amount FROM corporate_bookings WHERE id = ? OR booking_number = ?', [id, id]);
    if (corp.length > 0) {
      const fare = parseFloat(corp[0].fare);
      const remaining = Math.max(0, fare - parseFloat(corp[0].paid_amount));
      await connection.query('UPDATE corporate_bookings SET paid_amount = fare, payment_status = "Paid" WHERE id = ?', [corp[0].id]);
      if (remaining > 0) {
        const payId = `pay-${crypto.randomUUID().slice(0, 8)}`;
        await connection.query(
          `INSERT INTO payments (id, corporate_booking_id, company_id, customer_name, amount, payment_date, payment_method, notes)
           VALUES (?, ?, ?, 'Reconciled Account', ?, CURDATE(), 'Bank Transfer', 'Full ledger balance reconciliation')`,
          [payId, corp[0].id, corp[0].company_id, remaining]
        );
      }
      await connection.commit();
      return res.json({ success: true, message: 'Corporate booking reconciled and marked as Paid.' });
    }

    await connection.rollback();
    res.status(404).json({ success: false, message: 'Booking entry for reconciliation not found.' });
  } catch (error) {
    await connection.rollback();
    next(error);
  } finally {
    connection.release();
  }
};

// DELETE /api/payments/:id
const deletePayment = async (req, res, next) => {
  try {
    const { id } = req.params;
    const [existing] = await pool.query('SELECT id FROM payments WHERE id = ?', [id]);
    if (existing.length === 0) {
      return res.status(404).json({ success: false, message: 'Payment record not found.' });
    }

    await pool.query('DELETE FROM payments WHERE id = ?', [id]);
    res.json({ success: true, message: 'Payment record deleted successfully.' });
  } catch (error) {
    next(error);
  }
};

module.exports = {
  getPayments,
  createPayment,
  reconcileBooking,
  deletePayment,
};
