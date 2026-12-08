const jwt = require('jsonwebtoken');
const { error } = require('../utils/apiResponse');
const User = require('../models/User');
const Admin = require('../models/Admin');

// Protects app-facing routes. Expects: Authorization: Bearer <token>
async function protectUser(req, res, next) {
  let decoded;
  try {
    const header = req.headers.authorization;
    if (!header || !header.startsWith('Bearer ')) {
      return error(res, { statusCode: 401, message: 'Not authorized, token missing' });
    }
    const token = header.split(' ')[1];
    decoded = jwt.verify(token, process.env.JWT_SECRET);
  } catch (err) {
    return error(res, { statusCode: 401, message: 'Not authorized, invalid or expired token' });
  }

  try {
    const user = await User.findById(decoded.id);
    if (!user) return error(res, { statusCode: 401, message: 'User not found' });
    if (user.status === 'deactivated') {
      return error(res, { statusCode: 403, message: 'Your account has been deactivated' });
    }
    req.user = user;
    return next();
  } catch (err) {
    return next(err);
  }
}

// Allows guests while attaching an active user when a valid app token is sent.
async function optionalUser(req, res, next) {
  const header = req.headers.authorization;
  if (!header) return next();
  if (!header.startsWith('Bearer ')) {
    return error(res, { statusCode: 401, message: 'Not authorized, invalid authorization header' });
  }

  let decoded;
  try {
    decoded = jwt.verify(header.split(' ')[1], process.env.JWT_SECRET);
  } catch (_err) {
    return error(res, { statusCode: 401, message: 'Not authorized, invalid or expired token' });
  }
  if (!decoded || typeof decoded.id !== 'string' || !decoded.id) {
    return error(res, { statusCode: 401, message: 'Not authorized, invalid user token' });
  }

  try {
    const user = await User.findById(decoded.id);
    if (!user) return error(res, { statusCode: 401, message: 'User not found' });
    if (user.status === 'deactivated') {
      return error(res, { statusCode: 403, message: 'Your account has been deactivated' });
    }
    req.user = user;
    return next();
  } catch (err) {
    return next(err);
  }
}

// Like protectUser, but does not fail the request when no/invalid token is
// supplied. Useful for public list endpoints that want to know `isOwner`.
async function attachUserIfPresent(req, _res, next) {
  try {
    const header = req.headers.authorization;
    if (header && header.startsWith('Bearer ')) {
      const token = header.split(' ')[1];
      const decoded = jwt.verify(token, process.env.JWT_SECRET);
      const user = await User.findById(decoded.id);
      if (user) req.user = user;
    }
  } catch (_err) {
    // ignore invalid token for optional auth
  }
  next();
}

// Protects admin-panel routes. Expects: Authorization: Bearer <adminToken>
async function protectAdmin(req, res, next) {
  let decoded;
  try {
    const header = req.headers.authorization;
    if (!header || !header.startsWith('Bearer ')) {
      return error(res, { statusCode: 401, message: 'Not authorized, token missing' });
    }
    const token = header.split(' ')[1];
    decoded = jwt.verify(token, process.env.ADMIN_JWT_SECRET);
  } catch (err) {
    return error(res, { statusCode: 401, message: 'Not authorized, invalid or expired admin token' });
  }

  try {
    const admin = await Admin.findById(decoded.id);
    if (!admin) return error(res, { statusCode: 401, message: 'Admin not found' });
    req.admin = admin;
    return next();
  } catch (err) {
    return next(err);
  }
}

module.exports = { protectUser, optionalUser, attachUserIfPresent, protectAdmin };
