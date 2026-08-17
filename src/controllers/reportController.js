const { pool } = require('../config/db');
const { calculateNetProfit, calculateOutstandingBalance, calculateProfitMargin } = require('../utils/calculations');

// Helper to get date condition for queries
const getDateCondition = (field, range, customStart, customEnd) => {
  switch (range) {
    case 'Today':
      return { sql: ` AND ${field} = CURDATE()`, params: [] };
    case 'This Week':
      return { sql: ` AND ${field} >= DATE_SUB(CURDATE(), INTERVAL 7 DAY)`, params: [] };
    case 'This Month':
      return { sql: ` AND MONTH(${field}) = MONTH(CURDATE()) AND YEAR(${field}) = YEAR(CURDATE())`, params: [] };
    case 'This Year':
      return { sql: ` AND YEAR(${field}) = YEAR(CURDATE())`, params: [] };
    case 'Custom':
      if (customStart && customEnd) {
        return { sql: ` AND ${field} >= ? AND ${field} <= ?`, params: [customStart, customEnd] };
      }
      return { sql: '', params: [] };
    default:
      return { sql: '', params: [] };
  }
};

// GET /api/reports/summary
const getFinancialSummaryReport = async (req, res, next) => {
  try {
    const { range = 'This Month', startDate, endDate } = req.query;

    const lbDate = getDateCondition('booking_date', range, startDate, endDate);
    const expDate = getDateCondition('expense_date', range, startDate, endDate);

    // 1. Local Bookings Summary
    const [localRows] = await pool.query(
      `SELECT COUNT(*) as count, COALESCE(SUM(fare), 0) as totalFare, COALESCE(SUM(paid_amount), 0) as totalPaid 
       FROM local_bookings WHERE 1=1 ${lbDate.sql}`,
      lbDate.params
    );

    // 2. Corporate Bookings Summary
    const [corpRows] = await pool.query(
      `SELECT COUNT(*) as count, COALESCE(SUM(fare), 0) as totalFare, COALESCE(SUM(paid_amount), 0) as totalPaid 
       FROM corporate_bookings WHERE 1=1 ${lbDate.sql}`,
      lbDate.params
    );

    // 3. Expenses Summary
    const [expenseRows] = await pool.query(
      `SELECT COALESCE(SUM(amount), 0) as totalExpenses FROM expenses WHERE 1=1 ${expDate.sql}`,
      expDate.params
    );

    // 4. Active Vehicles
    const [vehicleRows] = await pool.query(
      'SELECT SUM(CASE WHEN status = "Active" THEN 1 ELSE 0 END) as activeCount FROM vehicles'
    );

    const totalLocalRev = parseFloat(localRows[0].totalFare);
    const totalCorpRev = parseFloat(corpRows[0].totalFare);
    const totalRevenue = totalLocalRev + totalCorpRev;

    const localCollected = parseFloat(localRows[0].totalPaid);
    const corpCollected = parseFloat(corpRows[0].totalPaid);
    const revenueCollected = localCollected + corpCollected;

    const totalExpenses = parseFloat(expenseRows[0].totalExpenses);
    const outstandingBalance = calculateOutstandingBalance(totalRevenue, revenueCollected);
    const netProfit = calculateNetProfit(revenueCollected, totalExpenses);
    const profitMarginPercentage = calculateProfitMargin(netProfit, totalRevenue);

    // 5. Category Breakdown
    const [categoryRows] = await pool.query(
      `SELECT category, COALESCE(SUM(amount), 0) as amount 
       FROM expenses 
       WHERE 1=1 ${expDate.sql}
       GROUP BY category 
       ORDER BY amount DESC`,
      expDate.params
    );

    const categoryBreakdown = categoryRows.map(c => {
      const amt = parseFloat(c.amount);
      const pct = totalExpenses > 0 ? parseFloat(((amt / totalExpenses) * 100).toFixed(1)) : 0;
      return {
        category: c.category,
        amount: amt,
        percentage: pct,
      };
    });

    // 6. Monthly Trends (Past 6 Months)
    const [monthlyTrendRows] = await pool.query(`
      SELECT 
        DATE_FORMAT(d.month_date, '%b') as month,
        DATE_FORMAT(d.month_date, '%Y-%m') as yearMonth,
        COALESCE(SUM(b.fare), 0) as revenue,
        COALESCE(SUM(e.amount), 0) as expense
      FROM (
        SELECT CURDATE() as month_date
        UNION SELECT DATE_SUB(CURDATE(), INTERVAL 1 MONTH)
        UNION SELECT DATE_SUB(CURDATE(), INTERVAL 2 MONTH)
        UNION SELECT DATE_SUB(CURDATE(), INTERVAL 3 MONTH)
        UNION SELECT DATE_SUB(CURDATE(), INTERVAL 4 MONTH)
        UNION SELECT DATE_SUB(CURDATE(), INTERVAL 5 MONTH)
      ) d
      LEFT JOIN (
        SELECT booking_date, fare FROM local_bookings
        UNION ALL
        SELECT booking_date, fare FROM corporate_bookings
      ) b ON DATE_FORMAT(b.booking_date, '%Y-%m') = DATE_FORMAT(d.month_date, '%Y-%m')
      LEFT JOIN expenses e ON DATE_FORMAT(e.expense_date, '%Y-%m') = DATE_FORMAT(d.month_date, '%Y-%m')
      GROUP BY d.month_date
      ORDER BY d.month_date ASC
    `);

    const monthlyTrends = monthlyTrendRows.map(m => {
      const rev = parseFloat(m.revenue);
      const exp = parseFloat(m.expense);
      return {
        month: m.month,
        revenue: rev,
        expense: exp,
        profit: parseFloat((rev - exp).toFixed(2)),
      };
    });

    // 7. Vehicle Utilization & Performance
    const [utilizationRows] = await pool.query(`
      SELECT 
        v.id, v.vehicle_number as vehicleNumber, v.driver_name as driverName, v.status,
        (
          (SELECT COUNT(*) FROM local_bookings WHERE vehicle_id = v.id) +
          (SELECT COUNT(*) FROM corporate_bookings WHERE vehicle_id = v.id)
        ) as tripsCount,
        (
          COALESCE((SELECT SUM(fare) FROM local_bookings WHERE vehicle_id = v.id), 0) +
          COALESCE((SELECT SUM(fare) FROM corporate_bookings WHERE vehicle_id = v.id), 0)
        ) as revenueGenerated,
        COALESCE((SELECT SUM(amount) FROM expenses WHERE vehicle_id = v.id), 0) as expensesIncurred
      FROM vehicles v
      ORDER BY revenueGenerated DESC, tripsCount DESC
    `);

    const vehicleUtilization = utilizationRows.map(u => ({
      vehicleNumber: u.vehicleNumber,
      driverName: u.driverName,
      tripsCount: parseInt(u.tripsCount || 0, 10),
      revenueGenerated: parseFloat(u.revenueGenerated || 0),
      expensesIncurred: parseFloat(u.expensesIncurred || 0),
      status: u.status,
    }));

    res.json({
      success: true,
      data: {
        summary: {
          totalRevenue,
          revenueCollected,
          outstandingBalance,
          totalExpenses,
          netProfit,
          profitMarginPercentage,
          totalBookings: parseInt(localRows[0].count, 10) + parseInt(corpRows[0].count, 10),
          localBookingsCount: parseInt(localRows[0].count, 10),
          corporateBookingsCount: parseInt(corpRows[0].count, 10),
          activeVehiclesCount: parseInt(vehicleRows[0].activeCount || 0, 10),
        },
        categories: categoryBreakdown,
        monthlyTrends,
        vehicleUtilization,
      },
    });
  } catch (error) {
    next(error);
  }
};

// GET /api/reports/revenue
const getRevenueReport = async (req, res, next) => {
  try {
    const { range = 'This Month' } = req.query;
    const dateCond = getDateCondition('booking_date', range);

    const [locals] = await pool.query(`SELECT SUM(fare) as localRev, SUM(paid_amount) as localPaid FROM local_bookings WHERE 1=1 ${dateCond.sql}`);
    const [corps] = await pool.query(`SELECT SUM(fare) as corpRev, SUM(paid_amount) as corpPaid FROM corporate_bookings WHERE 1=1 ${dateCond.sql}`);

    const totalRev = parseFloat(locals[0].localRev || 0) + parseFloat(corps[0].corpRev || 0);
    const totalCollected = parseFloat(locals[0].localPaid || 0) + parseFloat(corps[0].corpPaid || 0);

    res.json({
      success: true,
      data: {
        range,
        totalRevenue: totalRev,
        revenueCollected: totalCollected,
        outstanding: Math.max(0, totalRev - totalCollected),
        localRevenue: parseFloat(locals[0].localRev || 0),
        corporateRevenue: parseFloat(corps[0].corpRev || 0),
      },
    });
  } catch (error) {
    next(error);
  }
};

// GET /api/reports/expenses
const getExpenseReport = async (req, res, next) => {
  try {
    const { range = 'This Month' } = req.query;
    const dateCond = getDateCondition('expense_date', range);

    const [rows] = await pool.query(`
      SELECT category, COUNT(*) as count, SUM(amount) as total 
      FROM expenses 
      WHERE 1=1 ${dateCond.sql}
      GROUP BY category 
      ORDER BY total DESC
    `);

    res.json({ success: true, data: { range, categories: rows } });
  } catch (error) {
    next(error);
  }
};

// GET /api/reports/vehicles
const getVehiclePerformanceReport = async (req, res, next) => {
  try {
    const [rows] = await pool.query(`
      SELECT v.vehicle_number as vehicleNumber, v.driver_name as driverName, v.vehicle_type as vehicleType, v.status,
             (SELECT COUNT(*) FROM local_bookings WHERE vehicle_id = v.id) as localTrips,
             (SELECT COUNT(*) FROM corporate_bookings WHERE vehicle_id = v.id) as corpTrips,
             (
               COALESCE((SELECT SUM(fare) FROM local_bookings WHERE vehicle_id = v.id), 0) +
               COALESCE((SELECT SUM(fare) FROM corporate_bookings WHERE vehicle_id = v.id), 0)
             ) as totalRevenue,
             COALESCE((SELECT SUM(amount) FROM expenses WHERE vehicle_id = v.id), 0) as totalExpenses
      FROM vehicles v
      ORDER BY totalRevenue DESC
    `);

    res.json({ success: true, data: rows });
  } catch (error) {
    next(error);
  }
};

module.exports = {
  getFinancialSummaryReport,
  getRevenueReport,
  getExpenseReport,
  getVehiclePerformanceReport,
};
