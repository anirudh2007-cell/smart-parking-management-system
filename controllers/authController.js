const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const User = require('../models/User');
const { logAudit } = require('../models/AuditLog');
const { ROLES } = require('../utils/constants');

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const SORT_WHITELIST = ['name', 'email', 'role', 'createdAt'];

const escapeRegex = (str) => str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const toSafeUser = (user) => ({
  id: user._id || user.id,
  name: user.name,
  email: user.email,
  role: user.role,
  accountStatus: user.accountStatus,
  createdAt: user.createdAt,
  updatedAt: user.updatedAt,
});

const signToken = (user) => {
  return jwt.sign(
    { userId: user._id, role: user.role },
    process.env.JWT_SECRET,
    { expiresIn: process.env.JWT_EXPIRES_IN || '1d' }
  );
};

const register = async (req, res, next) => {
  try {
    const { name, email, password } = req.body;
    const normalizedEmail = String(email).trim().toLowerCase();

    if (!EMAIL_REGEX.test(normalizedEmail)) {
      return res.status(400).json({
        success: false,
        message: 'Please provide a valid email address.',
      });
    }

    if (typeof password !== 'string' || password.length < 6) {
      return res.status(400).json({
        success: false,
        message: 'Password must be at least 6 characters long.',
      });
    }

    const existingUser = await User.findOne({ email: normalizedEmail });
    if (existingUser) {
      return res.status(409).json({
        success: false,
        message: 'An account with this email already exists.',
      });
    }

    const passwordHash = await bcrypt.hash(password, 10);

    const user = await User.create({
      name: String(name).trim(),
      email: normalizedEmail,
      passwordHash,
      role: 'user',
      accountStatus: 'Active',
    });

    const token = signToken(user);

    await logAudit({
      actorId: user._id,
      action: 'REGISTER_USER',
      resourceType: 'User',
      resourceId: user._id,
      outcome: 'Success',
      metadata: { role: user.role },
    });

    return res.status(201).json({
      success: true,
      message: 'User registered successfully.',
      data: {
        user: toSafeUser(user),
        token,
      },
    });
  } catch (err) {
    if (err.code === 11000) {
      return res.status(409).json({
        success: false,
        message: 'An account with this email already exists.',
      });
    }
    next(err);
  }
};

const login = async (req, res, next) => {
  try {
    const { email, password } = req.body;
    const normalizedEmail = String(email).trim().toLowerCase();

    const user = await User.findOne({ email: normalizedEmail }).select('+passwordHash');
    if (!user) {
      await logAudit({
        actorId: null,
        action: 'LOGIN_FAILURE',
        resourceType: 'User',
        outcome: 'Failure',
        metadata: { email: normalizedEmail, reason: 'invalid_credentials' },
      });
      return res.status(401).json({
        success: false,
        message: 'Invalid email or password',
      });
    }

    const isMatch = await bcrypt.compare(String(password), user.passwordHash);
    if (!isMatch) {
      await logAudit({
        actorId: user._id,
        action: 'LOGIN_FAILURE',
        resourceType: 'User',
        resourceId: user._id,
        outcome: 'Failure',
        metadata: { email: normalizedEmail, reason: 'invalid_credentials' },
      });
      return res.status(401).json({
        success: false,
        message: 'Invalid email or password',
      });
    }

    if (user.accountStatus !== 'Active') {
      await logAudit({
        actorId: user._id,
        action: 'LOGIN_FAILURE',
        resourceType: 'User',
        resourceId: user._id,
        outcome: 'Failure',
        metadata: { email: normalizedEmail, reason: 'account_suspended' },
      });
      return res.status(403).json({
        success: false,
        message: 'Account is suspended or inactive.',
      });
    }

    const token = signToken(user);

    await logAudit({
      actorId: user._id,
      action: 'LOGIN_SUCCESS',
      resourceType: 'User',
      resourceId: user._id,
      outcome: 'Success',
    });

    return res.status(200).json({
      success: true,
      message: 'Login successful.',
      data: {
        user: toSafeUser(user),
        token,
      },
    });
  } catch (err) {
    next(err);
  }
};

const getProfile = async (req, res) => {
  return res.status(200).json({
    success: true,
    data: {
      user: toSafeUser(req.user),
    },
  });
};

const getAllUsers = async (req, res, next) => {
  try {
    const { role, accountStatus, search, sort, order } = req.query;

    const filter = {};
    if (role && ROLES.includes(role)) {
      filter.role = role;
    }
    if (accountStatus === 'Active' || accountStatus === 'Suspended') {
      filter.accountStatus = accountStatus;
    }
    if (search && typeof search === 'string' && search.trim() !== '') {
      const safePattern = new RegExp(escapeRegex(search.trim()), 'i');
      filter.$or = [{ name: safePattern }, { email: safePattern }];
    }

    const sortField = SORT_WHITELIST.includes(sort) ? sort : 'createdAt';
    const sortDirection = order === 'asc' ? 1 : -1;

    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limit = Math.min(100, Math.max(1, parseInt(req.query.limit, 10) || 10));
    const skip = (page - 1) * limit;

    const [users, total] = await Promise.all([
      User.find(filter)
        .sort({ [sortField]: sortDirection })
        .skip(skip)
        .limit(limit),
      User.countDocuments(filter),
    ]);

    return res.status(200).json({
      success: true,
      data: {
        users: users.map(toSafeUser),
        pagination: {
          total,
          page,
          limit,
          totalPages: Math.ceil(total / limit) || 1,
        },
      },
    });
  } catch (err) {
    next(err);
  }
};

module.exports = {
  register,
  login,
  getProfile,
  getAllUsers,
};
