const express = require('express');
const cors = require('cors');
const { getMongoStatus } = require('./config/mongodb');
const { getSQLiteStatus } = require('./config/sqlite');
const { notFoundHandler, errorHandler } = require('./middleware/errorHandler');
const authRoutes = require('./routes/authRoutes');
const vehicleRoutes = require('./routes/vehicleRoutes');
const reservationRoutes = require('./routes/reservationRoutes');
const slotRoutes = require('./routes/slotRoutes');
const transactionRoutes = require('./routes/transactionRoutes');
const reportRoutes = require('./routes/reportRoutes');
const adminRoutes = require('./routes/adminRoutes');

const app = express();

app.use(cors());
app.use(express.json());

app.use((req, res, next) => {
  const start = Date.now();
  res.on('finish', () => {
    const duration = Date.now() - start;
    console.log(`${req.method} ${req.originalUrl} ${res.statusCode} ${duration}ms`);
  });
  next();
});

app.get('/api/health', (req, res) => {
  res.status(200).json({
    success: true,
    status: 'OK',
    services: {
      mongodb: getMongoStatus(),
      sqlite: getSQLiteStatus(),
    },
    timestamp: new Date().toISOString(),
  });
});

// Route mounts for Members 1–6 (uncomment as implemented)
// Member 1: Auth & User Management
app.use('/api', authRoutes);

// Member 2: Vehicle & Parking Inventory Management
app.use('/api', vehicleRoutes);
// NOTE: Member 3 (reservationRoutes) MUST be mounted BEFORE slotRoutes to avoid route shadowing
// Member 3: Bookings & Reservations
app.use('/api', reservationRoutes);
app.use('/api', slotRoutes);

// Member 4: Vehicle Entry/Exit & Transactions
app.use('/api', transactionRoutes);

// Member 5: Reports, Audit Logs & File/Stream Processing
app.use('/api', reportRoutes);

// Member 6: Admin Management & Database Integration
app.use('/api', adminRoutes);

app.use(notFoundHandler);
app.use(errorHandler);

module.exports = app;
