const { pool } = require('../config/db');
const crypto = require('crypto');

// GET /api/companies
const getCompanies = async (req, res, next) => {
  try {
    const { search } = req.query;

    let query = `
      SELECT c.id, c.company_name as name, c.primary_contact as primaryContact,
             c.phone, c.email, c.gstin, c.address, c.city, c.state, c.pincode,
             c.created_at as createdAt, c.updated_at as updatedAt,
             COUNT(cb.id) as totalBookingsCount,
             SUM(CASE WHEN cb.booking_status IN ('Pending', 'Confirmed') THEN 1 ELSE 0 END) as activeBookingsCount,
             COALESCE(SUM(cb.fare), 0) as totalBilled
      FROM companies c
      LEFT JOIN corporate_bookings cb ON c.id = cb.company_id
      WHERE 1=1
    `;
    const params = [];

    if (search) {
      query += ` AND (c.company_name LIKE ? OR c.primary_contact LIKE ? OR c.phone LIKE ? OR c.city LIKE ? OR c.gstin LIKE ?)`;
      const searchPattern = `%${search}%`;
      params.push(searchPattern, searchPattern, searchPattern, searchPattern, searchPattern);
    }

    query += ` GROUP BY c.id ORDER BY c.company_name ASC`;

    const [rows] = await pool.query(query, params);
    
    // Format numeric totals
    const formatted = rows.map(r => ({
      ...r,
      totalBookingsCount: parseInt(r.totalBookingsCount, 10),
      activeBookingsCount: parseInt(r.activeBookingsCount || 0, 10),
      totalBilled: parseFloat(r.totalBilled || 0),
    }));

    res.json({ success: true, count: formatted.length, data: formatted });
  } catch (error) {
    next(error);
  }
};

// GET /api/companies/:id
const getCompanyById = async (req, res, next) => {
  try {
    const { id } = req.params;
    const [rows] = await pool.query(
      `SELECT c.id, c.company_name as name, c.primary_contact as primaryContact,
              c.phone, c.email, c.gstin, c.address, c.city, c.state, c.pincode,
              c.created_at as createdAt,
              COUNT(cb.id) as totalBookingsCount,
              SUM(CASE WHEN cb.booking_status IN ('Pending', 'Confirmed') THEN 1 ELSE 0 END) as activeBookingsCount,
              COALESCE(SUM(cb.fare), 0) as totalBilled
       FROM companies c
       LEFT JOIN corporate_bookings cb ON c.id = cb.company_id
       WHERE c.id = ?
       GROUP BY c.id`,
      [id]
    );

    if (rows.length === 0) {
      return res.status(404).json({ success: false, message: 'Company not found.' });
    }

    const company = {
      ...rows[0],
      totalBookingsCount: parseInt(rows[0].totalBookingsCount, 10),
      activeBookingsCount: parseInt(rows[0].activeBookingsCount || 0, 10),
      totalBilled: parseFloat(rows[0].totalBilled || 0),
    };

    res.json({ success: true, data: company });
  } catch (error) {
    next(error);
  }
};

// POST /api/companies
const createCompany = async (req, res, next) => {
  try {
    const {
      name, companyName, primaryContact, phone, email,
      gstin, address, city, state, pincode
    } = req.body;

    const finalName = name || companyName;
    if (!finalName || !primaryContact || !phone || !city) {
      return res.status(400).json({
        success: false,
        message: 'Company name, primary contact, phone number, and city are required.',
      });
    }

    const id = `cmp-${crypto.randomUUID().slice(0, 8)}`;

    await pool.query(
      `INSERT INTO companies (id, company_name, primary_contact, phone, email, gstin, address, city, state, pincode)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        id, finalName, primaryContact, phone, email || null,
        gstin || null, address || null, city, state || 'Tamil Nadu', pincode || null
      ]
    );

    const [created] = await pool.query('SELECT id, company_name as name, primary_contact as primaryContact, phone, email, gstin, address, city, state, pincode FROM companies WHERE id = ?', [id]);

    res.status(201).json({
      success: true,
      message: 'Company registered successfully.',
      data: {
        ...created[0],
        totalBookingsCount: 0,
        activeBookingsCount: 0,
        totalBilled: 0,
      },
    });
  } catch (error) {
    next(error);
  }
};

// PUT /api/companies/:id
const updateCompany = async (req, res, next) => {
  try {
    const { id } = req.params;
    const {
      name, companyName, primaryContact, phone, email,
      gstin, address, city, state, pincode
    } = req.body;

    const [existing] = await pool.query('SELECT * FROM companies WHERE id = ?', [id]);
    if (existing.length === 0) {
      return res.status(404).json({ success: false, message: 'Company not found.' });
    }

    const current = existing[0];
    const finalName = name || companyName || current.company_name;

    await pool.query(
      `UPDATE companies SET
        company_name = ?, primary_contact = ?, phone = ?, email = ?,
        gstin = ?, address = ?, city = ?, state = ?, pincode = ?
       WHERE id = ?`,
      [
        finalName,
        primaryContact || current.primary_contact,
        phone || current.phone,
        email !== undefined ? email : current.email,
        gstin !== undefined ? gstin : current.gstin,
        address !== undefined ? address : current.address,
        city || current.city,
        state || current.state,
        pincode !== undefined ? pincode : current.pincode,
        id
      ]
    );

    const [updated] = await pool.query(
      `SELECT c.id, c.company_name as name, c.primary_contact as primaryContact,
              c.phone, c.email, c.gstin, c.address, c.city, c.state, c.pincode,
              COUNT(cb.id) as totalBookingsCount,
              SUM(CASE WHEN cb.booking_status IN ('Pending', 'Confirmed') THEN 1 ELSE 0 END) as activeBookingsCount,
              COALESCE(SUM(cb.fare), 0) as totalBilled
       FROM companies c
       LEFT JOIN corporate_bookings cb ON c.id = cb.company_id
       WHERE c.id = ?
       GROUP BY c.id`,
      [id]
    );

    res.json({
      success: true,
      message: 'Company updated successfully.',
      data: {
        ...updated[0],
        totalBookingsCount: parseInt(updated[0].totalBookingsCount, 10),
        activeBookingsCount: parseInt(updated[0].activeBookingsCount || 0, 10),
        totalBilled: parseFloat(updated[0].totalBilled || 0),
      },
    });
  } catch (error) {
    next(error);
  }
};

// DELETE /api/companies/:id
const deleteCompany = async (req, res, next) => {
  try {
    const { id } = req.params;

    // Check if corporate bookings are tied to this company
    const [bookings] = await pool.query('SELECT COUNT(*) as count FROM corporate_bookings WHERE company_id = ?', [id]);
    if (bookings[0].count > 0) {
      return res.status(400).json({
        success: false,
        message: `Cannot delete company. ${bookings[0].count} historical corporate bookings are associated with this client.`,
      });
    }

    const [existing] = await pool.query('SELECT company_name FROM companies WHERE id = ?', [id]);
    if (existing.length === 0) {
      return res.status(404).json({ success: false, message: 'Company not found.' });
    }

    await pool.query('DELETE FROM companies WHERE id = ?', [id]);
    res.json({
      success: true,
      message: `Company ${existing[0].company_name} deleted successfully.`,
    });
  } catch (error) {
    next(error);
  }
};

module.exports = {
  getCompanies,
  getCompanyById,
  createCompany,
  updateCompany,
  deleteCompany,
};
