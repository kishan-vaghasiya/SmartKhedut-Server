const mongoose = require('mongoose');
const ContactRequest = require('../models/ContactRequest');
const asyncHandler = require('../middleware/asyncHandler');
const { success, error } = require('../utils/apiResponse');
const { getPagination, buildPaginationMeta } = require('../utils/pagination');

const topics = ['mandi', 'bug', 'account', 'other'];
const statuses = ['new', 'in_progress', 'resolved'];
const mobilePattern = /^[6-9]\d{9}$/;
const emailPattern = /^[A-Z0-9.!#$%&'*+/=?^_`{|}~-]+@(?:[A-Z0-9](?:[A-Z0-9-]{0,61}[A-Z0-9])?\.)+[A-Z]{2,63}$/i;

function isValidEmail(value) {
  if (value.length > 254 || !emailPattern.test(value)) return false;
  const localPart = value.split('@')[0];
  return localPart.length <= 64
    && !localPart.startsWith('.')
    && !localPart.endsWith('.')
    && !localPart.includes('..');
}

function validateSubmission(body) {
  const errors = [];
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return ['request body must be a JSON object'];
  }

  const name = typeof body.name === 'string' ? body.name.trim() : '';
  if (typeof body.name !== 'string' || name.length < 2 || name.length > 100) {
    errors.push('name must be between 2 and 100 characters');
  }

  const contact = typeof body.contact === 'string' ? body.contact.trim() : '';
  if (!mobilePattern.test(contact) && !isValidEmail(contact)) {
    errors.push('contact must be a valid Indian 10-digit mobile number or email address');
  }

  if (!topics.includes(body.topic)) {
    errors.push('topic must be one of mandi, bug, account, other');
  }

  if (typeof body.message !== 'string' || !body.message.trim()) {
    errors.push('message is required');
  } else if (body.message.length > 2000) {
    errors.push('message must not exceed 2000 characters');
  }

  return errors;
}

function isValidDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

function escapeRegex(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

const submitContactRequest = asyncHandler(async (req, res) => {
  const validationErrors = validateSubmission(req.body);
  if (validationErrors.length) {
    return error(res, {
      statusCode: 400,
      message: 'Validation failed',
      errors: validationErrors,
    });
  }

  const { name, contact, topic, message } = req.body;
  const request = await ContactRequest.create({
    name: name.trim(),
    contact: contact.trim(),
    topic,
    message: message.trim(),
    user: req.user ? req.user._id : null,
    status: 'new',
  });

  return res.status(201).json({
    success: true,
    data: {
      id: request._id,
      status: request.status,
      createdAt: request.createdAt,
    },
  });
});

const adminListContactRequests = asyncHandler(async (req, res) => {
  const filter = {};
  const validationErrors = [];

  if (req.query.status !== undefined) {
    if (!statuses.includes(req.query.status)) validationErrors.push('status filter is invalid');
    else filter.status = req.query.status;
  }
  if (req.query.topic !== undefined) {
    if (!topics.includes(req.query.topic)) validationErrors.push('topic filter is invalid');
    else filter.topic = req.query.topic;
  }

  for (const field of ['from', 'to']) {
    if (req.query[field] !== undefined && !isValidDate(req.query[field])) {
      validationErrors.push(`${field} must be a valid YYYY-MM-DD date`);
    }
  }
  if (req.query.from && req.query.to && req.query.from > req.query.to) {
    validationErrors.push('from must be on or before to');
  }

  for (const field of ['page', 'limit']) {
    if (req.query[field] !== undefined
      && !/^[1-9]\d*$/.test(req.query[field])) {
      validationErrors.push(`${field} must be a positive integer`);
    }
  }

  if (req.query.search !== undefined
    && (typeof req.query.search !== 'string' || req.query.search.length > 100)) {
    validationErrors.push('search must be 100 characters or fewer');
  }

  if (validationErrors.length) {
    return error(res, {
      statusCode: 400,
      message: 'Invalid contact request filters',
      errors: validationErrors,
    });
  }

  if (req.query.from || req.query.to) {
    filter.createdAt = {};
    if (req.query.from) filter.createdAt.$gte = new Date(`${req.query.from}T00:00:00.000Z`);
    if (req.query.to) {
      filter.createdAt.$lt = new Date(`${req.query.to}T00:00:00.000Z`);
      filter.createdAt.$lt.setUTCDate(filter.createdAt.$lt.getUTCDate() + 1);
    }
  }
  if (req.query.search) {
    const search = new RegExp(escapeRegex(req.query.search.trim()), 'i');
    filter.$or = [{ name: search }, { contact: search }, { topic: search }, { message: search }];
  }

  const { page, limit, skip } = getPagination(req.query, { maxLimit: 50 });
  const [requests, total] = await Promise.all([
    ContactRequest.find(filter)
      .select('name contact topic message status user createdAt updatedAt')
      .populate('user', 'username mobile')
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit),
    ContactRequest.countDocuments(filter),
  ]);

  return success(res, {
    message: 'Contact requests retrieved',
    data: requests,
    pagination: buildPaginationMeta({ page, limit, total }),
  });
});

const adminUpdateContactRequest = asyncHandler(async (req, res) => {
  if (!req.body || typeof req.body !== 'object' || Array.isArray(req.body)
    || !statuses.includes(req.body.status)) {
    return error(res, {
      statusCode: 400,
      message: 'status must be one of new, in_progress, resolved',
    });
  }

  if (!mongoose.isValidObjectId(req.params.id)) {
    return error(res, { statusCode: 400, message: 'Invalid contact request id' });
  }

  const request = await ContactRequest.findByIdAndUpdate(
    req.params.id,
    { $set: { status: req.body.status } },
    { new: true, runValidators: true },
  ).select('status updatedAt');

  if (!request) {
    return error(res, { statusCode: 404, message: 'Contact request not found' });
  }

  return success(res, {
    message: 'Contact request status updated',
    data: { id: request._id, status: request.status, updatedAt: request.updatedAt },
  });
});

module.exports = {
  submitContactRequest,
  adminListContactRequests,
  adminUpdateContactRequest,
};
