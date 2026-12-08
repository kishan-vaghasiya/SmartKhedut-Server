const asyncHandler = require('../middleware/asyncHandler');
const { buildPaginationMeta } = require('../utils/pagination');
const { DEFAULT_STATE, DATE_RANGES, SORTS, CATEGORIES, QUICK_COMMODITIES } = require('../config/mandi');
const mandi = require('../services/mandiService');

const MAX_RANGE_DAYS = 31;
const MAX_TEXT = 80;

class ValidationError extends Error {}

// ── query validation ────────────────────────────────────────────────────────

function text(query, name, { max = MAX_TEXT } = {}) {
  const value = query[name];
  if (value === undefined) return undefined;
  if (typeof value !== 'string') throw new ValidationError(`${name} must be a single text value`);
  const trimmed = value.trim();
  if (!trimmed) return undefined;
  if (trimmed.length > max) throw new ValidationError(`${name} must be at most ${max} characters`);
  if (/[\u0000-\u001f\u007f]/.test(trimmed)) throw new ValidationError(`${name} contains invalid characters`);
  return trimmed;
}

function oneOf(query, name, allowed, fallback) {
  const value = text(query, name);
  if (value === undefined) return fallback;
  if (!allowed.includes(value)) throw new ValidationError(`${name} must be one of: ${allowed.join(', ')}`);
  return value;
}

function integer(query, name, { min, max, fallback }) {
  const value = query[name];
  if (value === undefined || value === '') return fallback;
  if (typeof value !== 'string' || !/^\d+$/.test(value)) throw new ValidationError(`${name} must be a whole number`);
  const number = Number.parseInt(value, 10);
  if (number < min || number > max) throw new ValidationError(`${name} must be between ${min} and ${max}`);
  return number;
}

function flag(query, name) {
  const value = text(query, name);
  if (value === undefined) return false;
  if (!['true', 'false', '1', '0'].includes(value)) throw new ValidationError(`${name} must be true or false`);
  return value === 'true' || value === '1';
}

function stateParam(query) {
  const state = text(query, 'state', { max: 60 }) || DEFAULT_STATE;
  if (!/^[\p{L}\p{N} .,&()'’-]+$/u.test(state)) throw new ValidationError('state contains invalid characters');
  return state;
}

function commodityGroupParam(query) {
  const key = text(query, 'commodityGroup', { max: 30 });
  if (key === undefined) return undefined;
  if (!QUICK_COMMODITIES.some((group) => group.key === key.toLowerCase())) {
    throw new ValidationError(`commodityGroup must be one of: ${QUICK_COMMODITIES.map((g) => g.key).join(', ')}`);
  }
  return key.toLowerCase();
}

function dateParams(query) {
  const dateRange = oneOf(query, 'dateRange', DATE_RANGES, 'latest');
  const from = text(query, 'from', { max: 10 });
  const to = text(query, 'to', { max: 10 });
  if (dateRange !== 'custom') {
    if (from || to) throw new ValidationError('from and to can only be used with dateRange=custom');
    return { dateRange };
  }
  if (!from) throw new ValidationError('from is required when dateRange=custom (YYYY-MM-DD)');
  if (!mandi.isValidIsoDate(from)) throw new ValidationError('from must be a valid date in YYYY-MM-DD format');
  if (to && !mandi.isValidIsoDate(to)) throw new ValidationError('to must be a valid date in YYYY-MM-DD format');
  const end = to || from;
  if (end < from) throw new ValidationError('to must not be before from');
  if (mandi.daysBetween(from, end) + 1 > MAX_RANGE_DAYS) {
    throw new ValidationError(`Custom date range can cover at most ${MAX_RANGE_DAYS} days`);
  }
  return { dateRange, from, to: end };
}

function listParams(query) {
  const page = integer(query, 'page', { min: 1, max: 10000, fallback: 1 });
  const limit = integer(query, 'limit', { min: 1, max: 100, fallback: 20 });
  return {
    state: stateParam(query),
    district: text(query, 'district'),
    market: text(query, 'market'),
    commodity: text(query, 'commodity'),
    commodityGroup: commodityGroupParam(query),
    variety: text(query, 'variety'),
    category: oneOf(query, 'category', CATEGORIES, 'all'),
    q: text(query, 'q', { max: 60 }),
    sort: oneOf(query, 'sort', SORTS, 'default'),
    refresh: flag(query, 'refresh'),
    ...dateParams(query),
    page,
    limit,
    skip: (page - 1) * limit,
  };
}

// ── responses ───────────────────────────────────────────────────────────────

function sendError(res, err) {
  if (err instanceof ValidationError) {
    return res.status(400).json({ success: false, code: 'INVALID_QUERY', message: err.message, data: [] });
  }
  if (err instanceof mandi.MandiError) {
    if (err.retryAfterSeconds) res.set('Retry-After', String(err.retryAfterSeconds));
    const body = { success: false, code: err.code, message: err.message, data: [] };
    if (err.retryAfterSeconds) body.retryAfterSeconds = err.retryAfterSeconds;
    if (err.code !== 'MANDI_NOT_CONFIGURED') console.error('[Mandi]', err.code, err.message);
    else console.error('[Mandi] DATA_GOV_API_KEY is missing or still a placeholder');
    return res.status(err.statusCode).json(body);
  }
  return null;
}

// Wrap so validation and upstream errors become JSON; anything else goes to the
// shared error handler.
const handle = (fn) => asyncHandler(async (req, res, next) => {
  try {
    await fn(req, res);
  } catch (err) {
    if (!sendError(res, err)) next(err);
  }
});

// ── handlers ────────────────────────────────────────────────────────────────

const getRates = handle(async (req, res) => {
  const params = listParams(req.query);
  const { items, total, meta } = await mandi.listRates(params);
  res.json({
    success: true,
    message: 'Mandi rates fetched successfully',
    data: items,
    pagination: buildPaginationMeta({ page: params.page, limit: params.limit, total }),
    meta,
  });
});

const getFilters = handle(async (req, res) => {
  const data = await mandi.getFilters({
    state: stateParam(req.query),
    district: text(req.query, 'district'),
    category: oneOf(req.query, 'category', CATEGORIES, 'all'),
    refresh: flag(req.query, 'refresh'),
  });
  res.json({
    success: true,
    message: 'Mandi filters fetched successfully',
    data: { ...data, dateRanges: DATE_RANGES, sorts: SORTS },
  });
});

const getStates = handle(async (req, res) => {
  const result = await mandi.getStates({ refresh: flag(req.query, 'refresh') });
  res.json({
    success: true,
    message: 'Mandi states fetched successfully',
    data: result.states,
    meta: {
      partial: Boolean(result.partial),
      stale: Boolean(result.stale),
      cached: Boolean(result.cached),
      checkedAt: new Date(result.fetchedAt).toISOString(),
    },
  });
});

const getCommodities = handle(async (req, res) => {
  const result = await mandi.searchCommodities({
    state: stateParam(req.query),
    district: text(req.query, 'district'),
    category: oneOf(req.query, 'category', CATEGORIES, 'all'),
    q: text(req.query, 'q', { max: 60 }),
  });
  res.json({
    success: true,
    message: 'Mandi commodities fetched successfully',
    data: result.items,
    quickCommodities: result.quickCommodities,
    meta: result.meta,
  });
});

const getMarkets = handle(async (req, res) => {
  const result = await mandi.searchMarkets({
    state: stateParam(req.query),
    district: text(req.query, 'district'),
    q: text(req.query, 'q', { max: 60 }),
    refresh: flag(req.query, 'refresh'),
  });
  res.json({
    success: true,
    message: 'Mandi markets fetched successfully',
    data: result.items,
    meta: result.meta,
  });
});

const getDiagnostics = handle(async (req, res) => {
  const data = await mandi.getDiagnostics({ state: stateParam(req.query), refresh: flag(req.query, 'refresh') });
  res.json({ success: true, message: 'Mandi data diagnostics', data });
});

const getCompare = handle(async (req, res) => {
  const params = listParams(req.query);
  if (!params.commodity && !params.commodityGroup) {
    throw new ValidationError('commodity or commodityGroup is required');
  }
  const limit = Math.min(params.limit, 50);
  const { items, total, meta } = await mandi.compareCommodity({ ...params, limit, skip: 0 });
  res.json({ success: true, message: 'Mandi comparison fetched successfully', data: items, total, meta });
});

const getTrend = handle(async (req, res) => {
  const id = text(req.query, 'id', { max: 40 });
  if (!id || !/^[a-f0-9]{16}$/.test(id)) throw new ValidationError('id must be a price record id from /mandi-rates');
  const result = await mandi.getTrend({ state: stateParam(req.query), id });
  res.json({
    success: true,
    message: result.sufficient ? 'Price trend fetched successfully' : 'Not enough history to show a price trend',
    data: result,
  });
});

module.exports = { getRates, getFilters, getStates, getCommodities, getMarkets, getCompare, getTrend, getDiagnostics };
