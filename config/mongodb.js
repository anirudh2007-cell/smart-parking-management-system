const mongoose = require('mongoose');

const READY_STATE_MAP = {
  0: 'disconnected',
  1: 'connected',
  2: 'connecting',
  3: 'disconnecting',
};

const getMongoStatus = () => {
  return READY_STATE_MAP[mongoose.connection.readyState] || 'disconnected';
};

const connectMongoDB = async () => {
  const uri = process.env.MONGODB_URI;
  if (!uri) {
    console.warn('[MongoDB] Warning: MONGODB_URI is not set. Skipping connection.');
    return false;
  }

  try {
    await mongoose.connect(uri, { serverSelectionTimeoutMS: 5000 });
    console.log(`[MongoDB] Connected (${getMongoStatus()})`);
    return true;
  } catch (err) {
    console.warn(`[MongoDB] Warning: Failed to connect — ${err.message}. Server will continue booting.`);
    return false;
  }
};

module.exports = {
  connectMongoDB,
  getMongoStatus,
};
