/**
 * Official Server-Side Financial Calculations for Sri Vignesh Transports
 * Rules:
 * 1. Net Profit = Revenue Collected - Operational Expenses
 * 2. Outstanding Balance = Total Booking Fare - Total Payments Received
 * 3. Profit Margin % = (Net Profit / Total Revenue) * 100
 */

const calculateNetProfit = (revenueCollected, operationalExpenses) => {
  const rev = parseFloat(revenueCollected) || 0;
  const exp = parseFloat(operationalExpenses) || 0;
  return parseFloat((rev - exp).toFixed(2));
};

const calculateOutstandingBalance = (totalFare, totalPaid) => {
  const fare = parseFloat(totalFare) || 0;
  const paid = parseFloat(totalPaid) || 0;
  return parseFloat(Math.max(0, fare - paid).toFixed(2));
};

const calculateProfitMargin = (netProfit, totalRevenue) => {
  const profit = parseFloat(netProfit) || 0;
  const revenue = parseFloat(totalRevenue) || 0;
  if (revenue <= 0) return 0;
  return parseFloat(((profit / revenue) * 100).toFixed(1));
};

const getPaymentStatus = (fare, paidAmount) => {
  const f = parseFloat(fare) || 0;
  const p = parseFloat(paidAmount) || 0;
  if (p >= f && f > 0) return 'Paid';
  if (p > 0 && p < f) return 'Partial';
  return 'Pending';
};

module.exports = {
  calculateNetProfit,
  calculateOutstandingBalance,
  calculateProfitMargin,
  getPaymentStatus,
};
