const { pool } = require('../config/db');
const crypto = require('crypto');

// GET /api/expenses
const getExpenses = async (req, res, next) => {
  try {
    const { search, category, vehicleId, startDate, endDate } = req.query;

    let query = `
      SELECT e.id, e.expense_number as expenseNumber, e.expense_date as date,
             e.vehicle_id as vehicleId, v.vehicle_number as vehicleNumber, v.vehicle_type as vehicleType,
             e.category, e.description, e.amount, e.payment_method as paymentMethod,
             e.notes, e.created_at as createdAt, e.updated_at as updatedAt
      FROM expenses e
      JOIN vehicles v ON e.vehicle_id = v.id
      WHERE 1=1
    `;
    const params = [];

    if (search) {
      query += ` AND (e.expense_number LIKE ? OR e.description LIKE ? OR v.vehicle_number LIKE ? OR e.category LIKE ?)`;
      const searchPattern = `%${search}%`;
      params.push(searchPattern, searchPattern, searchPattern, searchPattern);
    }

    if (category && category !== 'All') {
      query += ` AND e.category = ?`;
      params.push(category);
    }

    if (vehicleId) {
      query += ` AND e.vehicle_id = ?`;
      params.push(vehicleId);
    }

    if (startDate) {
      query += ` AND e.expense_date >= ?`;
      params.push(startDate);
    }

    if (endDate) {
      query += ` AND e.expense_date <= ?`;
      params.push(endDate);
    }

    query += ` ORDER BY e.expense_date DESC, e.created_at DESC`;

    const [rows] = await pool.query(query, params);
    
    // Overall Stats
    const totalAmount = rows.reduce((sum, r) => sum + parseFloat(r.amount || 0), 0);

    res.json({
      success: true,
      count: rows.length,
      totalAmount: parseFloat(totalAmount.toFixed(2)),
      data: rows,
    });
  } catch (error) {
    next(error);
  }
};

// GET /api/expenses/:id
const getExpenseById = async (req, res, next) => {
  try {
    const { id } = req.params;
    const [rows] = await pool.query(
      `SELECT e.id, e.expense_number as expenseNumber, e.expense_date as date,
              e.vehicle_id as vehicleId, v.vehicle_number as vehicleNumber, v.vehicle_type as vehicleType,
              e.category, e.description, e.amount, e.payment_method as paymentMethod,
              e.notes, e.created_at as createdAt
       FROM expenses e
       JOIN vehicles v ON e.vehicle_id = v.id
       WHERE e.id = ?`,
      [id]
    );

    if (rows.length === 0) {
      return res.status(404).json({ success: false, message: 'Expense not found.' });
    }

    res.json({ success: true, data: rows[0] });
  } catch (error) {
    next(error);
  }
};

// POST /api/expenses
const createExpense = async (req, res, next) => {
  try {
    const {
      date, vehicleId, category, description,
      amount, paymentMethod, notes
    } = req.body;

    if (!vehicleId || !category || !description || amount === undefined) {
      return res.status(400).json({
        success: false,
        message: 'Vehicle ID, category, description, and amount are required.',
      });
    }

    const id = `exp-${crypto.randomUUID().slice(0, 8)}`;
    const randomSeq = Math.floor(100 + Math.random() * 900);
    const expenseNumber = `EXP-2026-${randomSeq}`;
    const numAmount = parseFloat(amount) || 0;

    await pool.query(
      `INSERT INTO expenses (id, expense_number, expense_date, vehicle_id, category, description, amount, payment_method, notes)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        id, expenseNumber, date || new Date().toISOString().split('T')[0],
        vehicleId, category, description, numAmount, paymentMethod || 'Cash', notes || null
      ]
    );

    const [created] = await pool.query(
      `SELECT e.id, e.expense_number as expenseNumber, e.expense_date as date,
              e.vehicle_id as vehicleId, v.vehicle_number as vehicleNumber,
              e.category, e.description, e.amount, e.payment_method as paymentMethod, e.notes
       FROM expenses e JOIN vehicles v ON e.vehicle_id = v.id WHERE e.id = ?`,
      [id]
    );

    res.status(201).json({
      success: true,
      message: 'Operational expense logged successfully.',
      data: created[0],
    });
  } catch (error) {
    next(error);
  }
};

// PUT /api/expenses/:id
const updateExpense = async (req, res, next) => {
  try {
    const { id } = req.params;
    const {
      date, vehicleId, category, description,
      amount, paymentMethod, notes
    } = req.body;

    const [existing] = await pool.query('SELECT * FROM expenses WHERE id = ?', [id]);
    if (existing.length === 0) {
      return res.status(404).json({ success: false, message: 'Expense not found.' });
    }

    const current = existing[0];
    const numAmount = amount !== undefined ? parseFloat(amount) : current.amount;

    await pool.query(
      `UPDATE expenses SET
        expense_date = ?, vehicle_id = ?, category = ?, description = ?,
        amount = ?, payment_method = ?, notes = ?
       WHERE id = ?`,
      [
        date || current.expense_date,
        vehicleId || current.vehicle_id,
        category || current.category,
        description || current.description,
        numAmount,
        paymentMethod || current.payment_method,
        notes !== undefined ? notes : current.notes,
        id
      ]
    );

    const [updated] = await pool.query(
      `SELECT e.id, e.expense_number as expenseNumber, e.expense_date as date,
              e.vehicle_id as vehicleId, v.vehicle_number as vehicleNumber,
              e.category, e.description, e.amount, e.payment_method as paymentMethod, e.notes
       FROM expenses e JOIN vehicles v ON e.vehicle_id = v.id WHERE e.id = ?`,
      [id]
    );

    res.json({
      success: true,
      message: 'Expense updated successfully.',
      data: updated[0],
    });
  } catch (error) {
    next(error);
  }
};

// DELETE /api/expenses/:id
const deleteExpense = async (req, res, next) => {
  try {
    const { id } = req.params;
    const [existing] = await pool.query('SELECT expense_number FROM expenses WHERE id = ?', [id]);
    if (existing.length === 0) {
      return res.status(404).json({ success: false, message: 'Expense not found.' });
    }

    await pool.query('DELETE FROM expenses WHERE id = ?', [id]);
    res.json({
      success: true,
      message: `Expense ${existing[0].expense_number} deleted successfully.`,
    });
  } catch (error) {
    next(error);
  }
};

module.exports = {
  getExpenses,
  getExpenseById,
  createExpense,
  updateExpense,
  deleteExpense,
};
