// Live Mandi Rates service.
//
// Talks to the official data.gov.in AGMARKNET API, keeps the API key on the
// server, caches one normalized dataset per state, and does all filtering,
// sorting, pagination, facets, comparison and trend extraction in memory so a
// single upstream fetch serves every user's filter combination.
//
// Nothing here invents data: values that are missing upstream stay null, and
// every response says whether it came from a fresh fetch, a fresh cache hit,
// or an expired cache served because the government API failed.

const crypto = require('node:crypto');
const {
  DEFAULT_STATE,
  PRICE_UNIT,
  STATE_CANDIDATES,
  QUICK_COMMODITIES,
  isVegetable,
  settings,
} = require('../config/mandi');

// ───────────────────────── errors ─────────────────────────

class MandiError extends Error {
  constructor(code, message, statusCode, extra = {}) {
    super(message);
    this.name = 'MandiError';
    this.code = code;
    this.statusCode = statusCode;
    Object.assign(this, extra);
  }
}

// ───────────────────────── dates ─────────────────────────

const DAY_MS = 24 * 60 * 60 * 1000;

// Mandi days are Indian days, so "today" is computed in IST (UTC+5:30).
function istToday(now = Date.now()) {
  return new Date(now + 330 * 60 * 1000).toISOString().slice(0, 10);
}

function shiftIsoDate(iso, days) {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d) + days * DAY_MS).toISOString().slice(0, 10);
}

function daysBetween(fromIso, toIso) {
  const a = Date.parse(`${fromIso}T00:00:00Z`);
  const b = Date.parse(`${toIso}T00:00:00Z`);
  return Math.round((b - a) / DAY_MS);
}

function isValidIsoDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

// AGMARKNET dates arrive as dd/mm/yyyy.
function parseArrivalDate(value) {
  if (typeof value !== 'string') return null;
  const text = value.trim();
  let match = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(text);
  if (match) {
    const iso = `${match[3]}-${match[2].padStart(2, '0')}-${match[1].padStart(2, '0')}`;
    return isValidIsoDate(iso) ? iso : null;
  }
  match = /^(\d{4})-(\d{2})-(\d{2})/.exec(text);
  if (match) {
    const iso = `${match[1]}-${match[2]}-${match[3]}`;
    return isValidIsoDate(iso) ? iso : null;
  }
  return null;
}

// data.gov.in responses may carry an `updated`/`updated_date` for the resource.
// It is used only when present and parseable; otherwise it stays null.
function parseSourceUpdated(payload) {
  const candidates = [payload.updated_date, payload.updated];
  for (const value of candidates) {
    if (value === undefined || value === null || value === '') continue;
    const asNumber = Number(value);
    const date = Number.isFinite(asNumber) && asNumber > 0
      ? new Date(asNumber < 1e12 ? asNumber * 1000 : asNumber)
      : new Date(value);
    if (!Number.isNaN(date.getTime())) return date.toISOString();
  }
  return null;
}

// ───────────────────────── normalization ─────────────────────────

const pick = (raw, ...names) => {
  for (const name of names) {
    if (raw[name] !== undefined && raw[name] !== null) return raw[name];
  }
  return undefined;
};

const clean = (value) => (typeof value === 'string' ? value.replace(/\s+/g, ' ').trim() : '');

function toPrice(value) {
  if (value === undefined || value === null) return null;
  const text = String(value).replace(/,/g, '').trim();
  if (!text || /^(na|n\/a|null|-+)$/i.test(text)) return null;
  const number = Number(text);
  return Number.isFinite(number) && number > 0 ? number : null;
}

function normalizeRecord(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const state = clean(pick(raw, 'state', 'State'));
  const district = clean(pick(raw, 'district', 'District'));
  const market = clean(pick(raw, 'market', 'Market'));
  const commodity = clean(pick(raw, 'commodity', 'Commodity'));
  if (!market || !commodity) return null;

  const variety = clean(pick(raw, 'variety', 'Variety'));
  const grade = clean(pick(raw, 'grade', 'Grade'));
  const priceDate = parseArrivalDate(String(pick(raw, 'arrival_date', 'Arrival_Date') ?? ''));
  const minPrice = toPrice(pick(raw, 'min_price', 'Min_x0020_Price', 'Min_Price'));
  const maxPrice = toPrice(pick(raw, 'max_price', 'Max_x0020_Price', 'Max_Price'));
  const modalPrice = toPrice(pick(raw, 'modal_price', 'Modal_x0020_Price', 'Modal_Price'));
  if (minPrice === null && maxPrice === null && modalPrice === null) return null;

  const key = [state, district, market, commodity, variety, grade, priceDate || '']
    .map((part) => part.toLowerCase()).join('|');
  const seriesKey = [state, district, market, commodity, variety, grade]
    .map((part) => part.toLowerCase()).join('|');

  return {
    id: crypto.createHash('sha1').update(key).digest('hex').slice(0, 16),
    key,
    seriesKey,
    state,
    district,
    market,
    commodity,
    vegetable: isVegetable(commodity),
    variety: variety || null,
    grade: grade || null,
    minPrice,
    maxPrice,
    modalPrice,
    priceDate,
  };
}

function normalizeAndDedupe(rawRecords) {
  const seen = new Set();
  const records = [];
  let duplicatesRemoved = 0;
  let invalidRemoved = 0;
  for (const raw of rawRecords) {
    const record = normalizeRecord(raw);
    if (!record) { invalidRemoved += 1; continue; }
    if (seen.has(record.key)) { duplicatesRemoved += 1; continue; }
    seen.add(record.key);
    records.push(record);
  }
  return { records, duplicatesRemoved, invalidRemoved };
}

// ───────────────────────── upstream client ─────────────────────────

function getApiKey() {
  const key = process.env.DATA_GOV_API_KEY;
  if (!key || /^(YOUR_|CHANGE|REPLACE)/i.test(key) || key.trim().length < 10) {
    throw new MandiError(
      'MANDI_NOT_CONFIGURED',
      'Mandi rates are not configured on the server (DATA_GOV_API_KEY is missing).',
      503,
    );
  }
  return key.trim();
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function requestPageOnce(filters, offset, limit) {
  const { baseUrl, resourceId, timeoutMs } = settings();
  const params = new URLSearchParams({
    'api-key': getApiKey(),
    format: 'json',
    offset: String(offset),
    limit: String(limit),
  });
  for (const [field, value] of Object.entries(filters)) params.set(`filters[${field}]`, value);

  let response;
  try {
    response = await fetch(`${baseUrl}/${resourceId}?${params.toString()}`, {
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (err) {
    if (err.name === 'TimeoutError' || err.name === 'AbortError') {
      throw new MandiError('UPSTREAM_TIMEOUT', 'The government mandi service took too long to respond.', 504);
    }
    throw new MandiError('UPSTREAM_UNREACHABLE', 'Could not reach the government mandi service.', 502);
  }

  if (response.status === 401 || response.status === 403) {
    throw new MandiError(
      'UPSTREAM_AUTH',
      'The government mandi service rejected the server API key.',
      502,
    );
  }
  if (response.status === 429) {
    const retryAfter = Number.parseInt(response.headers.get('retry-after'), 10);
    throw new MandiError(
      'UPSTREAM_RATE_LIMITED',
      'The government mandi service is rate limiting requests. Please try again shortly.',
      429,
      { retryAfterSeconds: Number.isFinite(retryAfter) ? retryAfter : 60 },
    );
  }
  if (!response.ok) {
    throw new MandiError('UPSTREAM_UNAVAILABLE', `The government mandi service returned HTTP ${response.status}.`, 502, {
      retryable: response.status >= 500,
    });
  }

  let payload;
  try {
    payload = JSON.parse(await response.text());
  } catch {
    throw new MandiError('UPSTREAM_INVALID', 'The government mandi service returned an unreadable response.', 502);
  }
  if (!payload || typeof payload !== 'object') {
    throw new MandiError('UPSTREAM_INVALID', 'The government mandi service returned an unexpected response.', 502);
  }
  if (payload.status === 'error' || payload.error) {
    const message = String(payload.message || payload.error || '');
    if (/key|authori[sz]/i.test(message)) {
      throw new MandiError('UPSTREAM_AUTH', 'The government mandi service rejected the server API key.', 502);
    }
    throw new MandiError('UPSTREAM_UNAVAILABLE', 'The government mandi service reported an error.', 502);
  }
  if (!Array.isArray(payload.records)) {
    throw new MandiError('UPSTREAM_INVALID', 'The government mandi service response had no records list.', 502);
  }
  return payload;
}

// One retry for timeouts / network faults / 5xx. Never retries auth or 429.
async function requestPage(filters, offset, limit) {
  try {
    return await requestPageOnce(filters, offset, limit);
  } catch (err) {
    const retryable = err.code === 'UPSTREAM_TIMEOUT'
      || err.code === 'UPSTREAM_UNREACHABLE'
      || (err.code === 'UPSTREAM_UNAVAILABLE' && err.retryable);
    if (!retryable) throw err;
    await sleep(400);
    return requestPageOnce(filters, offset, limit);
  }
}

async function fetchStateDataset(state) {
  const { pageSize, maxUpstreamPages, upstreamConcurrency } = settings();
  const filters = { 'state.keyword': state };
  const first = await requestPage(filters, 0, pageSize);
  const upstreamTotal = Number(first.total);
  const total = Number.isFinite(upstreamTotal) ? upstreamTotal : first.records.length;

  // The server may return fewer rows than asked for (a per-key cap, for example
  // 10 per request). Page by what it ACTUALLY returned, not by what we asked.
  const upstreamPageSize = Math.max(first.records.length, 1);
  const capped = first.records.length < Math.min(total, pageSize);
  const pagesNeeded = Math.ceil(total / upstreamPageSize);
  const pages = Math.min(Math.max(pagesNeeded, 1), maxUpstreamPages);
  if (capped) {
    console.warn(`[Mandi] upstream returned ${first.records.length} rows per request (asked ${pageSize}); `
      + `paging ${pages} of ${pagesNeeded} requests for ${state}. Check the data.gov.in key limits.`);
  }

  const raw = [...first.records];
  const offsets = [];
  for (let page = 1; page < pages; page += 1) offsets.push(page * upstreamPageSize);
  for (let i = 0; i < offsets.length; i += upstreamConcurrency) {
    const batch = offsets.slice(i, i + upstreamConcurrency).map((offset) => requestPage(filters, offset, pageSize));
    const results = await Promise.all(batch);
    results.forEach((payload) => raw.push(...payload.records));
  }

  const { records, duplicatesRemoved, invalidRemoved } = normalizeAndDedupe(raw);
  return {
    state,
    records,
    upstreamTotal: total,
    rowsFetched: raw.length,
    upstreamPageSize,
    capped,
    truncated: total > raw.length,
    duplicatesRemoved,
    invalidRemoved,
    sourceUpdatedAt: parseSourceUpdated(first),
    fetchedAt: Date.now(),
  };
}

// ───────────────────────── cache ─────────────────────────

const datasetCache = new Map(); // lower-case state → dataset (insertion order = LRU order)
const inflight = new Map();
let statesCache = null;
let statesInflight = null;

function canonicalState(input) {
  const wanted = clean(input || DEFAULT_STATE).toLowerCase();
  return STATE_CANDIDATES.find((name) => name.toLowerCase() === wanted) || clean(input || DEFAULT_STATE);
}

function cacheDescriptor(dataset, status, extra = {}) {
  const ageSeconds = Math.max(0, Math.round((Date.now() - dataset.fetchedAt) / 1000));
  return {
    status, // 'fresh' | 'hit' | 'stale'
    stale: status === 'stale',
    fetchedAt: new Date(dataset.fetchedAt).toISOString(),
    ageSeconds,
    ...extra,
  };
}

async function getDataset(state, { forceRefresh = false } = {}) {
  const { cacheTtlSeconds, staleMaxSeconds, minRefreshSeconds, maxCachedStates } = settings();
  const cacheKey = state.toLowerCase();
  const cached = datasetCache.get(cacheKey);
  const ageSeconds = cached ? (Date.now() - cached.fetchedAt) / 1000 : Infinity;

  if (cached) {
    const withinTtl = ageSeconds < cacheTtlSeconds;
    const refreshThrottled = forceRefresh && ageSeconds < minRefreshSeconds;
    if ((withinTtl && !forceRefresh) || refreshThrottled) {
      datasetCache.delete(cacheKey);
      datasetCache.set(cacheKey, cached);
      return { dataset: cached, cache: cacheDescriptor(cached, 'hit', { refreshThrottled }) };
    }
  }

  if (!inflight.has(cacheKey)) {
    inflight.set(cacheKey, fetchStateDataset(state).finally(() => inflight.delete(cacheKey)));
  }

  try {
    const dataset = await inflight.get(cacheKey);
    datasetCache.delete(cacheKey);
    datasetCache.set(cacheKey, dataset);
    while (datasetCache.size > maxCachedStates) datasetCache.delete(datasetCache.keys().next().value);
    return { dataset, cache: cacheDescriptor(dataset, 'fresh') };
  } catch (err) {
    if (cached && ageSeconds < staleMaxSeconds && err instanceof MandiError) {
      return {
        dataset: cached,
        cache: cacheDescriptor(cached, 'stale', { staleReason: err.code }),
      };
    }
    throw err;
  }
}

// ───────────────────────── selection ─────────────────────────

const norm = (value) => String(value || '').trim().toLowerCase();

function quickGroup(key) {
  return QUICK_COMMODITIES.find((group) => group.key === norm(key)) || null;
}

function matchesSearch(record, q) {
  const needle = norm(q);
  if (!needle) return true;
  const haystack = `${record.commodity} ${record.variety || ''} ${record.market} ${record.district}`.toLowerCase();
  if (haystack.includes(needle)) return true;
  // Gujarati / Hindi / common names map onto the AGMARKNET commodity names.
  return QUICK_COMMODITIES.some((group) => group.aliases.some((alias) => {
    const a = alias.toLowerCase();
    return needle.length >= 2 && (a === needle || a.startsWith(needle) || needle.startsWith(a))
      && group.test(record.commodity);
  }));
}

function resolveRange({ dateRange = 'latest', from, to }, now = Date.now()) {
  const today = istToday(now);
  switch (dateRange) {
    case 'today': return { mode: 'range', from: today, to: today };
    case 'yesterday': { const y = shiftIsoDate(today, -1); return { mode: 'range', from: y, to: y }; }
    case 'last7': return { mode: 'range', from: shiftIsoDate(today, -6), to: today };
    case 'custom': return { mode: 'range', from, to: to || from };
    default: return { mode: 'latest', from: null, to: null };
  }
}

function applyNonDateFilters(records, opts) {
  const district = norm(opts.district);
  const market = norm(opts.market);
  const commodity = norm(opts.commodity);
  const variety = norm(opts.variety);
  const group = opts.commodityGroup ? quickGroup(opts.commodityGroup) : null;
  return records.filter((record) => {
    if (district && norm(record.district) !== district) return false;
    if (market && norm(record.market) !== market) return false;
    if (commodity && norm(record.commodity) !== commodity) return false;
    if (variety && norm(record.variety) !== variety) return false;
    if (group && !group.test(record.commodity)) return false;
    if (opts.category === 'crops' && record.vegetable) return false;
    if (opts.category === 'vegetables' && !record.vegetable) return false;
    if (opts.q && !matchesSearch(record, opts.q)) return false;
    return true;
  });
}

function latestPerSeries(records) {
  const best = new Map();
  for (const record of records) {
    const current = best.get(record.seriesKey);
    if (!current || (record.priceDate || '') > (current.priceDate || '')) best.set(record.seriesKey, record);
  }
  return [...best.values()];
}

const byText = (a, b) => String(a).localeCompare(String(b), 'en', { sensitivity: 'base' });

function sortRecords(records, sort) {
  const list = [...records];
  const modal = (r) => r.modalPrice;
  switch (sort) {
    case 'modal_asc':
      return list.sort((a, b) => (modal(a) ?? Infinity) - (modal(b) ?? Infinity) || byText(a.market, b.market));
    case 'modal_desc':
      return list.sort((a, b) => (modal(b) ?? -Infinity) - (modal(a) ?? -Infinity) || byText(a.market, b.market));
    case 'latest':
      return list.sort((a, b) => (b.priceDate || '').localeCompare(a.priceDate || '')
        || (modal(b) ?? 0) - (modal(a) ?? 0));
    default:
      return list.sort((a, b) => byText(a.commodity, b.commodity)
        || byText(a.market, b.market) || byText(a.variety || '', b.variety || ''));
  }
}

function selectRecords(records, opts) {
  const range = resolveRange(opts);
  const base = applyNonDateFilters(records, opts);
  let rows;
  if (range.mode === 'latest') {
    rows = latestPerSeries(base);
  } else {
    rows = base.filter((r) => r.priceDate && r.priceDate >= range.from && r.priceDate <= range.to);
  }
  const newestAny = base.reduce((max, r) => ((r.priceDate || '') > max ? r.priceDate : max), '') || null;
  return { rows: sortRecords(rows, opts.sort), range, matchedBeforeDate: base.length, newestAny };
}

function publicRecord(record) {
  const {
    id, state, district, market, commodity, variety, grade, minPrice, maxPrice, modalPrice, priceDate, vegetable,
  } = record;
  return {
    id,
    state,
    district,
    market,
    commodity,
    category: vegetable ? 'vegetable' : 'crop',
    variety,
    grade,
    minPrice,
    maxPrice,
    modalPrice,
    priceDate,
  };
}

function buildNotices({ cache, dataset, rows, range, matchedBeforeDate, newestAny }) {
  const notices = [];
  if (cache.stale) notices.push({ code: 'STALE_CACHE', reason: cache.staleReason, fetchedAt: cache.fetchedAt });
  if (dataset.truncated) notices.push({ code: 'TRUNCATED', fetched: dataset.rowsFetched, total: dataset.upstreamTotal });
  if (!rows.length && range.mode === 'range' && matchedBeforeDate > 0) {
    notices.push({ code: 'NO_DATA_FOR_RANGE', latestAvailableDate: newestAny });
  }
  if (rows.length) {
    const newest = rows.reduce((max, r) => ((r.priceDate || '') > max ? r.priceDate : max), '');
    if (newest) {
      const daysOld = daysBetween(newest, istToday());
      if (daysOld > 2) notices.push({ code: 'OUTDATED_DATA', newestPriceDate: newest, daysOld });
    }
  }
  return notices;
}

function datasetInfo(dataset) {
  return {
    rowsFetched: dataset.rowsFetched,
    upstreamTotal: dataset.upstreamTotal,
    upstreamPageSize: dataset.upstreamPageSize,
    capped: dataset.capped,
    truncated: dataset.truncated,
  };
}

function sourceMeta(dataset) {
  const { resourceId } = settings();
  return {
    name: 'AGMARKNET via data.gov.in (Government of India)',
    resourceId,
    sourceUpdatedAt: dataset.sourceUpdatedAt, // null when the API did not say
    fetchedAt: new Date(dataset.fetchedAt).toISOString(),
  };
}

// ───────────────────────── public operations ─────────────────────────

async function listRates(opts) {
  const state = canonicalState(opts.state);
  const { dataset, cache } = await getDataset(state, { forceRefresh: opts.refresh });
  const selected = selectRecords(dataset.records, opts);
  const total = selected.rows.length;
  const items = selected.rows.slice(opts.skip, opts.skip + opts.limit).map(publicRecord);
  const modals = selected.rows.map((r) => r.modalPrice).filter((v) => v !== null);

  return {
    items,
    total,
    meta: {
      state,
      priceUnit: PRICE_UNIT,
      range: { mode: selected.range.mode, from: selected.range.from, to: selected.range.to },
      summary: modals.length
        ? { lowestModal: Math.min(...modals), highestModal: Math.max(...modals) }
        : null,
      dataset: {
        ...datasetInfo(dataset),
        duplicatesRemoved: dataset.duplicatesRemoved,
        invalidRemoved: dataset.invalidRemoved,
      },
      cache,
      source: sourceMeta(dataset),
      notices: buildNotices({ cache, dataset, ...selected }),
    },
  };
}

function facetsFor(records, { district, category = 'all' } = {}) {
  const districts = new Map();
  const markets = new Map(); // every APMC is listed, whatever the category
  const commodities = new Map();
  const dates = new Set();
  const wantedDistrict = norm(district);

  for (const r of records) {
    if (r.district) districts.set(r.district, (districts.get(r.district) || 0) + 1);
    if (r.priceDate) dates.add(r.priceDate);
    if (wantedDistrict && norm(r.district) !== wantedDistrict) continue;

    const marketKey = `${r.market}|${r.district}`;
    const entry = markets.get(marketKey)
      || { name: r.market, district: r.district, count: 0, vegetableCount: 0, latestDate: null, cropNames: new Set() };
    entry.count += 1;
    if (r.vegetable) entry.vegetableCount += 1; else entry.cropNames.add(r.commodity);
    if (r.priceDate && (!entry.latestDate || r.priceDate > entry.latestDate)) entry.latestDate = r.priceDate;
    markets.set(marketKey, entry);

    if (category === 'crops' && r.vegetable) continue;
    if (category === 'vegetables' && !r.vegetable) continue;
    commodities.set(r.commodity, (commodities.get(r.commodity) || 0) + 1);
  }

  const quickCommodities = QUICK_COMMODITIES.map((group) => {
    const names = [...commodities.keys()].filter((name) => group.test(name));
    const count = names.reduce((sum, name) => sum + commodities.get(name), 0);
    return { key: group.key, label: group.label, commodities: names, count };
  }).filter((group) => group.count > 0);

  return {
    districts: [...districts].map(([name, count]) => ({ name, count })).sort((a, b) => byText(a.name, b.name)),
    markets: [...markets.values()]
      .map(({ cropNames, ...rest }) => ({ ...rest, cropCount: cropNames.size }))
      .sort((a, b) => byText(a.district, b.district) || byText(a.name, b.name)),
    commodities: [...commodities].map(([name, count]) => ({ name, count })).sort((a, b) => byText(a.name, b.name)),
    quickCommodities,
    dates: [...dates].sort().reverse(),
  };
}

async function getFilters({ state, district, category, refresh }) {
  const resolved = canonicalState(state);
  const { dataset, cache } = await getDataset(resolved, { forceRefresh: refresh });
  const facets = facetsFor(dataset.records, { district, category });
  return {
    state: resolved,
    ...facets,
    latestDate: facets.dates[0] || null,
    meta: { cache, source: sourceMeta(dataset), truncated: dataset.truncated, dataset: datasetInfo(dataset) },
  };
}

async function searchCommodities({ state, district, category, q }) {
  const { dataset, cache } = await getDataset(canonicalState(state));
  const facets = facetsFor(dataset.records, { district, category });
  const needle = norm(q);
  const names = needle
    ? facets.commodities.filter((c) => c.name.toLowerCase().includes(needle)
      || QUICK_COMMODITIES.some((g) => g.test(c.name) && g.aliases.some((a) => a.toLowerCase().startsWith(needle) || needle.startsWith(a.toLowerCase()))))
    : facets.commodities;
  return { items: names, quickCommodities: facets.quickCommodities, meta: { cache, source: sourceMeta(dataset) } };
}

async function searchMarkets({ state, district, q, refresh }) {
  const { dataset, cache } = await getDataset(canonicalState(state), { forceRefresh: refresh });
  const facets = facetsFor(dataset.records, { district });
  const needle = norm(q);
  const markets = needle
    ? facets.markets.filter((m) => m.name.toLowerCase().includes(needle) || m.district.toLowerCase().includes(needle))
    : facets.markets;
  return { items: markets, meta: { cache, source: sourceMeta(dataset), dataset: datasetInfo(dataset) } };
}

async function compareCommodity(opts) {
  const state = canonicalState(opts.state);
  const { dataset, cache } = await getDataset(state, { forceRefresh: opts.refresh });
  const selected = selectRecords(dataset.records, { ...opts, sort: 'modal_asc' });
  const rows = selected.rows.filter((r) => r.modalPrice !== null);
  const items = rows.slice(0, opts.limit).map(publicRecord);
  const summary = rows.length
    ? {
      marketCount: new Set(rows.map((r) => r.market)).size,
      lowest: publicRecord(rows[0]),
      highest: publicRecord(rows[rows.length - 1]),
      spread: rows[rows.length - 1].modalPrice - rows[0].modalPrice,
    }
    : null;
  return {
    items,
    total: rows.length,
    meta: {
      state,
      priceUnit: PRICE_UNIT,
      range: { mode: selected.range.mode, from: selected.range.from, to: selected.range.to },
      summary,
      cache,
      source: sourceMeta(dataset),
      notices: buildNotices({ cache, dataset, ...selected, rows }),
    },
  };
}

const MIN_TREND_POINTS = 3;

async function getTrend(opts) {
  const state = canonicalState(opts.state);
  const { dataset, cache } = await getDataset(state);
  const anchor = dataset.records.find((r) => r.id === opts.id);
  if (!anchor) {
    throw new MandiError('RECORD_NOT_FOUND', 'That price record is no longer in the dataset. Refresh and try again.', 404);
  }

  // A series is one market + commodity + variety + grade, so every point is
  // like-for-like. Records were de-duplicated per date when normalized.
  const points = dataset.records
    .filter((r) => r.seriesKey === anchor.seriesKey && r.priceDate)
    .map((r) => ({ date: r.priceDate, minPrice: r.minPrice, maxPrice: r.maxPrice, modalPrice: r.modalPrice }))
    .sort((a, b) => a.date.localeCompare(b.date));

  const sufficient = points.filter((p) => p.modalPrice !== null).length >= MIN_TREND_POINTS;
  return {
    series: {
      market: anchor.market,
      district: anchor.district,
      commodity: anchor.commodity,
      variety: anchor.variety,
      grade: anchor.grade,
    },
    points,
    sufficient,
    reason: sufficient ? null : 'INSUFFICIENT_HISTORY',
    minPoints: MIN_TREND_POINTS,
    meta: { state, priceUnit: PRICE_UNIT, cache, source: sourceMeta(dataset) },
  };
}

// Which states does the dataset actually serve? Probed with limit=1 requests
// (documented keyword filter) and cached, so users only see states with data.
async function probeStates() {
  const { statesTtlSeconds } = settings();
  const deadline = Date.now() + 20000;
  const found = [];
  let partial = false;
  let fatal = null;
  const queue = [...STATE_CANDIDATES];

  async function worker() {
    while (queue.length && !fatal) {
      if (Date.now() > deadline) { partial = true; return; }
      const name = queue.shift();
      try {
        const payload = await requestPageOnce({ 'state.keyword': name }, 0, 1);
        const total = Number(payload.total);
        if (Number.isFinite(total) ? total > 0 : payload.records.length > 0) {
          found.push({ name, recordCount: Number.isFinite(total) ? total : null });
        }
      } catch (err) {
        if (['MANDI_NOT_CONFIGURED', 'UPSTREAM_AUTH', 'UPSTREAM_RATE_LIMITED'].includes(err.code)) {
          fatal = err;
          return;
        }
        partial = true;
      }
    }
  }
  await Promise.all(Array.from({ length: 5 }, worker));

  if (fatal) throw fatal;
  if (!found.length) {
    throw new MandiError('UPSTREAM_UNAVAILABLE', 'Could not determine which states have mandi data.', 502);
  }
  found.sort((a, b) => (a.name === DEFAULT_STATE ? -1 : b.name === DEFAULT_STATE ? 1 : byText(a.name, b.name)));
  statesCache = { states: found, partial, fetchedAt: Date.now(), ttlMs: partial ? 5 * 60 * 1000 : statesTtlSeconds * 1000 };
  return statesCache;
}

// What did the government API actually give us? Used to debug "too few APMCs".
async function getDiagnostics({ state, refresh }) {
  const resolved = canonicalState(state);
  const { dataset, cache } = await getDataset(resolved, { forceRefresh: refresh });
  const facets = facetsFor(dataset.records);
  return {
    state: resolved,
    ...datasetInfo(dataset),
    recordsKept: dataset.records.length,
    invalidRemoved: dataset.invalidRemoved,
    duplicatesRemoved: dataset.duplicatesRemoved,
    districts: facets.districts.length,
    markets: facets.markets.length,
    commodities: facets.commodities.length,
    dates: facets.dates.slice(0, 10),
    cache,
    source: sourceMeta(dataset),
  };
}

async function getStates({ refresh = false } = {}) {
  if (statesCache && !refresh && Date.now() - statesCache.fetchedAt < statesCache.ttlMs) {
    return { ...statesCache, cached: true };
  }
  if (!statesInflight) statesInflight = probeStates().finally(() => { statesInflight = null; });
  try {
    return { ...(await statesInflight), cached: false };
  } catch (err) {
    if (statesCache) return { ...statesCache, cached: true, stale: true };
    throw err;
  }
}

function __resetForTests() {
  datasetCache.clear();
  inflight.clear();
  statesCache = null;
  statesInflight = null;
}

module.exports = {
  MandiError,
  listRates,
  getFilters,
  searchCommodities,
  searchMarkets,
  compareCommodity,
  getTrend,
  getStates,
  getDiagnostics,
  // exported for unit tests and the controller's validators
  istToday,
  shiftIsoDate,
  isValidIsoDate,
  daysBetween,
  parseArrivalDate,
  normalizeRecord,
  canonicalState,
  __resetForTests,
};
