const { pool } = require('../config/db');
const crypto = require('crypto');

// GET /api/vehicles
const getVehicles = async (req, res, next) => {
  try {
    const { search, status } = req.query;

    let query = `
      SELECT v.id, v.vehicle_number as vehicleNumber, v.owner_name as ownerName,
             v.owner_phone as ownerPhone, v.driver_name as driverName, v.driver_phone as driverPhone,
             v.vehicle_type as vehicleType, v.registration_date as registrationDate,
             v.insurance_expiry as insuranceExpiry, v.permit_expiry as permitExpiry,
             v.status, v.fuel_capacity as fuelCapacity, v.created_at as createdAt,
             (
               (SELECT COUNT(*) FROM local_bookings WHERE vehicle_id = v.id) +
               (SELECT COUNT(*) FROM corporate_bookings WHERE vehicle_id = v.id)
             ) as totalTrips
      FROM vehicles v
      WHERE 1=1
    `;
    const params = [];

    if (search) {
      query += ` AND (v.vehicle_number LIKE ? OR v.owner_name LIKE ? OR v.driver_name LIKE ? OR v.vehicle_type LIKE ?)`;
      const searchPattern = `%${search}%`;
      params.push(searchPattern, searchPattern, searchPattern, searchPattern);
    }

    if (status && status !== 'All') {
      query += ` AND v.status = ?`;
      params.push(status);
    }

    query += ` ORDER BY v.status ASC, v.vehicle_number ASC`;

    const [rows] = await pool.query(query, params);
    
    const formatted = rows.map(r => ({
      ...r,
      totalTrips: parseInt(r.totalTrips || 0, 10),
    }));

    res.json({ success: true, count: formatted.length, data: formatted });
  } catch (error) {
    next(error);
  }
};

// GET /api/vehicles/:id
const getVehicleById = async (req, res, next) => {
  try {
    const { id } = req.params;
    const [rows] = await pool.query(
      `SELECT v.id, v.vehicle_number as vehicleNumber, v.owner_name as ownerName,
              v.owner_phone as ownerPhone, v.driver_name as driverName, v.driver_phone as driverPhone,
              v.vehicle_type as vehicleType, v.registration_date as registrationDate,
              v.insurance_expiry as insuranceExpiry, v.permit_expiry as permitExpiry,
              v.status, v.fuel_capacity as fuelCapacity, v.created_at as createdAt,
              (
                (SELECT COUNT(*) FROM local_bookings WHERE vehicle_id = v.id) +
                (SELECT COUNT(*) FROM corporate_bookings WHERE vehicle_id = v.id)
              ) as totalTrips
       FROM vehicles v
       WHERE v.id = ?`,
      [id]
    );

    if (rows.length === 0) {
      return res.status(404).json({ success: false, message: 'Vehicle not found.' });
    }

    const vehicle = {
      ...rows[0],
      totalTrips: parseInt(rows[0].totalTrips || 0, 10),
    };

    res.json({ success: true, data: vehicle });
  } catch (error) {
    next(error);
  }
};

// POST /api/vehicles
const createVehicle = async (req, res, next) => {
  try {
    const {
      vehicleNumber, ownerName, ownerPhone, driverName, driverPhone,
      vehicleType, registrationDate, insuranceExpiry, permitExpiry,
      status, fuelCapacity
    } = req.body;

    if (!vehicleNumber || !ownerName || !ownerPhone || !driverName || !vehicleType) {
      return res.status(400).json({
        success: false,
        message: 'Vehicle number, owner details, driver name, and vehicle type are required.',
      });
    }

    const id = `veh-${crypto.randomUUID().slice(0, 8)}`;
    const formattedNumber = vehicleNumber.toUpperCase().trim();

    await pool.query(
      `INSERT INTO vehicles (id, vehicle_number, owner_name, owner_phone, driver_name, driver_phone,
                             vehicle_type, registration_date, insurance_expiry, permit_expiry, status, fuel_capacity)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        id, formattedNumber, ownerName, ownerPhone, driverName, driverPhone || null,
        vehicleType, registrationDate || null, insuranceExpiry || null, permitExpiry || null,
        status || 'Active', fuelCapacity || null
      ]
    );

    const [created] = await pool.query(
      'SELECT id, vehicle_number as vehicleNumber, owner_name as ownerName, owner_phone as ownerPhone, driver_name as driverName, driver_phone as driverPhone, vehicle_type as vehicleType, registration_date as registrationDate, insurance_expiry as insuranceExpiry, permit_expiry as permitExpiry, status, fuel_capacity as fuelCapacity FROM vehicles WHERE id = ?',
      [id]
    );

    res.status(201).json({
      success: true,
      message: 'Vehicle registered successfully.',
      data: {
        ...created[0],
        totalTrips: 0,
      },
    });
  } catch (error) {
    next(error);
  }
};

// PUT /api/vehicles/:id
const updateVehicle = async (req, res, next) => {
  try {
    const { id } = req.params;
    const {
      vehicleNumber, ownerName, ownerPhone, driverName, driverPhone,
      vehicleType, registrationDate, insuranceExpiry, permitExpiry,
      status, fuelCapacity
    } = req.body;

    const [existing] = await pool.query('SELECT * FROM vehicles WHERE id = ?', [id]);
    if (existing.length === 0) {
      return res.status(404).json({ success: false, message: 'Vehicle not found.' });
    }

    const current = existing[0];
    const formattedNumber = vehicleNumber ? vehicleNumber.toUpperCase().trim() : current.vehicle_number;

    await pool.query(
      `UPDATE vehicles SET
        vehicle_number = ?, owner_name = ?, owner_phone = ?, driver_name = ?, driver_phone = ?,
        vehicle_type = ?, registration_date = ?, insurance_expiry = ?, permit_expiry = ?,
        status = ?, fuel_capacity = ?
       WHERE id = ?`,
      [
        formattedNumber,
        ownerName || current.owner_name,
        ownerPhone || current.owner_phone,
        driverName || current.driver_name,
        driverPhone !== undefined ? driverPhone : current.driver_phone,
        vehicleType || current.vehicle_type,
        registrationDate || current.registration_date,
        insuranceExpiry !== undefined ? insuranceExpiry : current.insurance_expiry,
        permitExpiry !== undefined ? permitExpiry : current.permit_expiry,
        status || current.status,
        fuelCapacity !== undefined ? fuelCapacity : current.fuel_capacity,
        id
      ]
    );

    const [updated] = await pool.query(
      `SELECT v.id, v.vehicle_number as vehicleNumber, v.owner_name as ownerName,
              v.owner_phone as ownerPhone, v.driver_name as driverName, v.driver_phone as driverPhone,
              v.vehicle_type as vehicleType, v.registration_date as registrationDate,
              v.insurance_expiry as insuranceExpiry, v.permit_expiry as permitExpiry,
              v.status, v.fuel_capacity as fuelCapacity,
              (
                (SELECT COUNT(*) FROM local_bookings WHERE vehicle_id = v.id) +
                (SELECT COUNT(*) FROM corporate_bookings WHERE vehicle_id = v.id)
              ) as totalTrips
       FROM vehicles v WHERE v.id = ?`,
      [id]
    );

    res.json({
      success: true,
      message: 'Vehicle updated successfully.',
      data: {
        ...updated[0],
        totalTrips: parseInt(updated[0].totalTrips || 0, 10),
      },
    });
  } catch (error) {
    next(error);
  }
};

// DELETE /api/vehicles/:id
const deleteVehicle = async (req, res, next) => {
  try {
    const { id } = req.params;

    // Check if vehicle has bookings or expenses linked
    const [locals] = await pool.query('SELECT COUNT(*) as count FROM local_bookings WHERE vehicle_id = ?', [id]);
    const [corps] = await pool.query('SELECT COUNT(*) as count FROM corporate_bookings WHERE vehicle_id = ?', [id]);
    const [exps] = await pool.query('SELECT COUNT(*) as count FROM expenses WHERE vehicle_id = ?', [id]);

    const totalTied = locals[0].count + corps[0].count + exps[0].count;
    if (totalTied > 0) {
      return res.status(400).json({
        success: false,
        message: `Cannot delete vehicle. It is referenced in ${locals[0].count + corps[0].count} dispatches and ${exps[0].count} expense records. You can set its status to 'Inactive' instead.`,
      });
    }

    const [existing] = await pool.query('SELECT vehicle_number FROM vehicles WHERE id = ?', [id]);
    if (existing.length === 0) {
      return res.status(404).json({ success: false, message: 'Vehicle not found.' });
    }

    await pool.query('DELETE FROM vehicles WHERE id = ?', [id]);
    res.json({
      success: true,
      message: `Vehicle ${existing[0].vehicle_number} deleted successfully.`,
    });
  } catch (error) {
    next(error);
  }
};

module.exports = {
  getVehicles,
  getVehicleById,
  createVehicle,
  updateVehicle,
  deleteVehicle,
};
