const mysql = require('mysql2/promise');
const dotenv = require('dotenv');

dotenv.config();

const poolConfig = {
  host: process.env.DB_HOST || 'localhost',
  port: parseInt(process.env.DB_PORT || '3306', 10),
  user: process.env.DB_USER || 'root',
  password: process.env.DB_PASSWORD || '',
  database: process.env.DB_NAME || 'sri_vignesh_transports',
  waitForConnections: true,
  connectionLimit: 15,
  queueLimit: 0,
  enableKeepAlive: true,
  keepAliveInitialDelay: 10000,
  charset: 'utf8mb4',
  dateStrings: true,
};

// Enable SSL if required by Aiven Cloud MySQL
if (process.env.DB_SSL === 'true' || process.env.DB_PORT === '25060' || process.env.DB_HOST?.includes('aivencloud.com')) {
  poolConfig.ssl = {
    rejectUnauthorized: false,
  };
}

const pool = mysql.createPool(poolConfig);

// Test database connection
const testConnection = async () => {
  try {
    const connection = await pool.getConnection();
    console.log(`✅ [MySQL] Successfully connected to database: ${poolConfig.database} @ ${poolConfig.host}:${poolConfig.port}`);
    connection.release();
    return true;
  } catch (error) {
    console.error('❌ [MySQL] Database connection failed:', error.message);
    return false;
  }
};

module.exports = {
  pool,
  testConnection,
};
