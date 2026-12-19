require('dotenv').config();

const app = require('./app');
const { connectMongoDB } = require('./config/mongodb');
const { initSQLite } = require('./config/sqlite');

const PORT = process.env.PORT || 5000;

const startServer = async () => {
  try {
    await initSQLite();
  } catch (err) {
    console.warn(`[Server] Continuing without SQLite: ${err.message}`);
  }

  await connectMongoDB();

  app.listen(PORT, () => {
    console.log(`[Server] Smart Parking Management System running on port ${PORT}`);
  });
};

startServer();
