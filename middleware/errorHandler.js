const fs = require('fs');
const path = require('path');

const logsDir = path.resolve(__dirname, '..', 'logs');
const errorLogPath = path.join(logsDir, 'error.log');

const notFoundHandler = (req, res, next) => {
  res.status(404).json({
    success: false,
    message: `Route not found: ${req.method} ${req.originalUrl}`,
  });
};

const errorHandler = (err, req, res, next) => {
  const statusCode = err.statusCode || err.status || 500;
  const message = err.message || 'Internal Server Error';

  const logEntry = {
    timestamp: new Date().toISOString(),
    method: req.method,
    path: req.originalUrl,
    statusCode,
    message,
  };

  try {
    fs.mkdirSync(logsDir, { recursive: true });
    fs.appendFileSync(errorLogPath, `${JSON.stringify(logEntry)}\n`, 'utf8');
  } catch (logErr) {
    console.warn(`[ErrorHandler] Failed to write error log: ${logErr.message}`);
  }

  const response = {
    success: false,
    message,
  };

  if (process.env.NODE_ENV !== 'production' && err.stack) {
    response.stack = err.stack;
  }

  res.status(statusCode).json(response);
};

module.exports = {
  notFoundHandler,
  errorHandler,
};
