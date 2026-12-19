const mongoose = require('mongoose');

const requireFields = (fieldsArray = []) => {
  return (req, res, next) => {
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const missing = fieldsArray.filter((field) => {
      const value = body[field];
      return value === undefined || value === null || (typeof value === 'string' && value.trim() === '');
    });

    if (missing.length > 0) {
      return res.status(400).json({
        success: false,
        message: `Missing required field(s): ${missing.join(', ')}`,
      });
    }

    next();
  };
};

const validateObjectId = (paramName = 'id') => {
  return (req, res, next) => {
    const id = req.params ? req.params[paramName] : undefined;
    if (!id || !mongoose.isValidObjectId(id)) {
      return res.status(400).json({
        success: false,
        message: `Invalid ObjectId for parameter '${paramName}'`,
      });
    }

    next();
  };
};

module.exports = {
  requireFields,
  validateObjectId,
};
