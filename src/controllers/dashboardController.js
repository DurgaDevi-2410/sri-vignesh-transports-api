const { pool } = require('../config/db');
const { calculateNetProfit, calculateOutstandingBalance, calculateProfitMargin } = require('../utils/calculations');

// GET /api/dashboard
const getDashboardData = async (req, res, next) => {
  try {
    // 1. Today's Local & Corporate Bookings
    const [todayLocalRows] = await pool.query(
      'SELECT COUNT(*) as count, COALESCE(SUM(fare), 0) as totalFare, COALESCE(SUM(paid_amount), 0) as paidAmount FROM local_bookings WHERE booking_date = CURDATE()'
    );
    const [todayCorpRows] = await pool.query(
      'SELECT COUNT(*) as count, COALESCE(SUM(fare), 0) as totalFare, COALESCE(SUM(paid_amount), 0) as paidAmount FROM corporate_bookings WHERE booking_date = CURDATE()'
    );

    // 2. Active Vehicles count
    const [vehicleRows] = await pool.query(
      'SELECT COUNT(*) as total, SUM(CASE WHEN status = "Active" THEN 1 ELSE 0 END) as activeCount FROM vehicles'
    );

    // 3. Today's Expenses
    const [todayExpenseRows] = await pool.query(
      'SELECT COALESCE(SUM(amount), 0) as totalExpense FROM expenses WHERE expense_date = CURDATE()'
    );

    // 4. Overall Financials for Outstanding Balance Calculation
    const [allLocalRows] = await pool.query(
      'SELECT COALESCE(SUM(fare), 0) as totalFare, COALESCE(SUM(paid_amount), 0) as totalPaid FROM local_bookings'
    );
    const [allCorpRows] = await pool.query(
      'SELECT COALESCE(SUM(fare), 0) as totalFare, COALESCE(SUM(paid_amount), 0) as totalPaid FROM corporate_bookings'
    );

    const totalFare = parseFloat(allLocalRows[0].totalFare) + parseFloat(allCorpRows[0].totalFare);
    const totalPaid = parseFloat(allLocalRows[0].totalPaid) + parseFloat(allCorpRows[0].totalPaid);
    const outstandingBalance = calculateOutstandingBalance(totalFare, totalPaid);

    // 5. This Month's Financials
    const [monthLocalRows] = await pool.query(
      'SELECT COALESCE(SUM(fare), 0) as fare, COALESCE(SUM(paid_amount), 0) as paid FROM local_bookings WHERE MONTH(booking_date) = MONTH(CURDATE()) AND YEAR(booking_date) = YEAR(CURDATE())'
    );
    const [monthCorpRows] = await pool.query(
      'SELECT COALESCE(SUM(fare), 0) as fare, COALESCE(SUM(paid_amount), 0) as paid FROM corporate_bookings WHERE MONTH(booking_date) = MONTH(CURDATE()) AND YEAR(booking_date) = YEAR(CURDATE())'
    );
    const [monthExpenseRows] = await pool.query(
      'SELECT COALESCE(SUM(amount), 0) as total FROM expenses WHERE MONTH(expense_date) = MONTH(CURDATE()) AND YEAR(expense_date) = YEAR(CURDATE())'
    );

    const monthRevenue = parseFloat(monthLocalRows[0].fare) + parseFloat(monthCorpRows[0].fare);
    const monthCollected = parseFloat(monthLocalRows[0].paid) + parseFloat(monthCorpRows[0].paid);
    const monthExpenses = parseFloat(monthExpenseRows[0].total);
    const monthNetProfit = calculateNetProfit(monthCollected, monthExpenses);
    const monthProfitMargin = calculateProfitMargin(monthNetProfit, monthRevenue);

    // 6. Recent Activity Feed (Mix of recent local dispatches, corporate trips, expenses)
    const [recentLocals] = await pool.query(
      `SELECT lb.id, 'dispatch' as type, lb.booking_number as title, 
              CONCAT(lb.customer_name, ' · ', lb.route) as subtitle,
              lb.fare as amount, lb.booking_status as status, lb.booking_date as date,
              lb.created_at
       FROM local_bookings lb ORDER BY lb.created_at DESC LIMIT 3`
    );

    const [recentCorps] = await pool.query(
      `SELECT cb.id, 'corporate' as type, cb.booking_number as title, 
              CONCAT(c.company_name, ' · ', cb.route) as subtitle,
              cb.fare as amount, cb.booking_status as status, cb.booking_date as date,
              cb.created_at
       FROM corporate_bookings cb 
       JOIN companies c ON cb.company_id = c.id
       ORDER BY cb.created_at DESC LIMIT 3`
    );

    const [recentExpenses] = await pool.query(
      `SELECT e.id, 'expense' as type, e.expense_number as title, 
              CONCAT(e.category, ' · ', v.vehicle_number) as subtitle,
              e.amount as amount, 'Logged' as status, e.expense_date as date,
              e.created_at
       FROM expenses e 
       JOIN vehicles v ON e.vehicle_id = v.id
       ORDER BY e.created_at DESC LIMIT 3`
    );

    const recentActivities = [...recentLocals, ...recentCorps, ...recentExpenses]
      .sort((a, b) => new Date(b.created_at) - new Date(a.created_at))
      .slice(0, 6);

    res.json({
      success: true,
      data: {
        todaySummary: {
          localBookingsCount: parseInt(todayLocalRows[0].count, 10),
          corporateBookingsCount: parseInt(todayCorpRows[0].count, 10),
          activeVehiclesCount: parseInt(vehicleRows[0].activeCount || 0, 10),
          totalVehiclesCount: parseInt(vehicleRows[0].total || 0, 10),
          todayRevenue: parseFloat(todayLocalRows[0].totalFare) + parseFloat(todayCorpRows[0].totalFare),
          todayCollected: parseFloat(todayLocalRows[0].paidAmount) + parseFloat(todayCorpRows[0].paidAmount),
          todayExpenses: parseFloat(todayExpenseRows[0].totalExpense),
          outstandingBalance,
        },
        monthlyFinancials: {
          totalRevenue: monthRevenue,
          revenueCollected: monthCollected,
          totalExpenses: monthExpenses,
          netProfit: monthNetProfit,
          profitMarginPercentage: monthProfitMargin,
        },
        recentActivities,
      },
    });
  } catch (error) {
    next(error);
  }
};

module.exports = {
  getDashboardData,
};
