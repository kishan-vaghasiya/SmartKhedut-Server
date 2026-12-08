// Tests run against a local MOCK of the data.gov.in API. The fixture rows below
// are test data only; they are never used by the app.
const assert = require('node:assert/strict');
const http = require('node:http');
const { after, before, beforeEach, test } = require('node:test');
const express = require('express');

process.env.NODE_ENV = 'test';
process.env.DATA_GOV_API_KEY = 'test-key-1234567890';
process.env.MANDI_CACHE_TTL_SECONDS = '1800';
process.env.MANDI_MIN_REFRESH_SECONDS = '0';

const mandiRoutes = require('../src/routes/mandiRoutes');
const service = require('../src/services/mandiService');

const today = service.istToday();
const ago = (days) => service.shiftIsoDate(today, -days);
const dmy = (iso) => iso.split('-').reverse().join('/');

const row = (market, district, commodity, variety, min, max, modal, date, state = 'Gujarat') => ({
  state, district, market, commodity, variety, grade: 'FAQ',
  arrival_date: dmy(date), min_price: String(min), max_price: String(max), modal_price: String(modal),
});

const GUJARAT = [
  row('Rajkot', 'Rajkot', 'Groundnut', 'Bold', 5800, 6400, 6100, ago(0)),
  row('Gondal', 'Rajkot', 'Groundnut', 'Bold', 5600, 6300, 6000, ago(0)),
  row('Unjha', 'Mehsana', 'Cummin Seed(Jeera)', 'Other', 24000, 27000, 25500, ago(0)),
  row('Rajkot', 'Rajkot', 'Cotton', 'H-4', 6500, 7400, 7000, ago(1)),
  row('Rajkot', 'Rajkot', 'Wheat', 'Lokwan', 2300, 2700, 2500, ago(0)),
  row('Rajkot', 'Rajkot', 'Wheat', 'Lokwan', 2250, 2650, 2450, ago(1)),
  row('Rajkot', 'Rajkot', 'Wheat', 'Lokwan', 2200, 2600, 2400, ago(2)),
  row('Rajkot', 'Rajkot', 'Wheat', 'Lokwan', 2210, 2610, 2410, ago(2)), // duplicate key (same date)
  row('Surat', 'Surat', 'Chilly Capsicum', 'Other', 3000, 4000, 3500, ago(0)),
  row('Surat', 'Surat', 'Dry Chillies', 'Other', 9000, 12000, 10500, ago(0)),
  row('Surat', 'Surat', 'Tomato', 'Local', 0, 0, 0, ago(0)), // no usable price -> dropped
  { state: 'Gujarat', district: 'Surat', market: '', commodity: 'Onion', arrival_date: dmy(ago(0)), modal_price: '900' },
  row('Mahuva(Station Road)', 'Bhavnagar', 'Onion', 'Red', 700, 1100, 900, ago(9)),
  row('Visavadar', 'Junagadh', 'Groundnut', 'Bold', 5500, 6200, 5900, ago(0)),
  row('Visavadar', 'Junagadh', 'Cotton', 'H-4', 6600, 7500, 7100, ago(0)),
  row('Visavadar', 'Junagadh', 'Wheat', 'Lokwan', 2300, 2600, 2450, ago(0)),
  row('Visavadar', 'Junagadh', 'Tomato', 'Local', 800, 1600, 1200, ago(0)),
  row('Visavadar', 'Junagadh', 'Green Chilli', 'Other', 2500, 3500, 3000, ago(0)),
  row('Visavadar', 'Junagadh', 'Green Gram (Moong)(Whole)', 'Other', 7000, 7800, 7400, ago(0)),
  row('Veg Only Yard', 'Junagadh', 'Potato', 'Local', 900, 1200, 1000, ago(0)),
];

let upstream; let upstreamBase; let app; let appServer; let appBase;
let mode = 'ok'; let calls = []; let sourceUpdated = 1700000000;

before(async () => {
  upstream = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://x');
    calls.push(url);
    const state = url.searchParams.get('filters[state.keyword]');
    if (url.searchParams.get('api-key') !== 'test-key-1234567890') {
      res.writeHead(403).end(JSON.stringify({ message: 'Key not authorised' })); return;
    }
    if (mode === 'rate') { res.writeHead(429, { 'Retry-After': '30' }).end('{}'); return; }
    if (mode === 'down') { res.writeHead(503).end('maintenance'); return; }
    if (mode === 'html') { res.writeHead(200).end('<html>maintenance</html>'); return; }
    if (mode === 'badshape') { res.writeHead(200).end(JSON.stringify({ hello: 'world' })); return; }
    const all = state === 'Gujarat' ? GUJARAT : state === 'Kerala' ? [row('Kattappana', 'Idukki', 'Banana', 'Nendran', 40, 60, 50, ago(0), 'Kerala')] : [];
    const offset = Number(url.searchParams.get('offset'));
    const limit = Number(url.searchParams.get('limit'));
    res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify({
      total: all.length, count: all.slice(offset, offset + limit).length, limit: String(limit), offset: String(offset),
      updated: sourceUpdated, records: all.slice(offset, offset + limit),
    }));
  });
  await new Promise((r) => upstream.listen(0, r));
  upstreamBase = `http://127.0.0.1:${upstream.address().port}`;
  process.env.DATA_GOV_API_BASE_URL = upstreamBase;

  app = express();
  app.use('/api', mandiRoutes);
  appServer = http.createServer(app);
  await new Promise((r) => appServer.listen(0, r));
  appBase = `http://127.0.0.1:${appServer.address().port}/api`;
});

after(() => { upstream.close(); appServer.close(); });
beforeEach(() => { service.__resetForTests(); mode = 'ok'; calls = []; process.env.DATA_GOV_API_KEY = 'test-key-1234567890'; process.env.MANDI_CACHE_TTL_SECONDS = '1800'; });

const get = async (path) => {
  const res = await fetch(`${appBase}${path}`);
  return { status: res.status, body: await res.json(), headers: res.headers };
};

test('default list returns latest Gujarat rows, drops unusable and duplicate rows', async () => {
  const { status, body } = await get('/mandi-rates');
  assert.equal(status, 200);
  assert.equal(body.success, true);
  assert.equal(body.meta.state, 'Gujarat');
  assert.equal(body.meta.priceUnit.unit, 'quintal');
  assert.equal(body.meta.cache.status, 'fresh');
  assert.equal(body.meta.dataset.duplicatesRemoved, 1);
  assert.equal(body.meta.dataset.invalidRemoved, 2); // zero-price row + row without market
  // Wheat shows only its newest day for the series in "latest" mode
  const wheat = body.data.filter((r) => r.commodity === 'Wheat' && r.market === 'Rajkot');
  assert.equal(wheat.length, 1);
  assert.equal(wheat[0].priceDate, ago(0));
  assert.equal(body.meta.source.sourceUpdatedAt, new Date(1700000000 * 1000).toISOString());
  assert.ok(!('arrivalQuantity' in body.data[0]), 'no arrival quantity is ever invented');
});

test('second request is a cache hit and does not call upstream again', async () => {
  await get('/mandi-rates');
  const before = calls.length;
  const { body } = await get('/mandi-rates?commodity=Groundnut');
  assert.equal(body.meta.cache.status, 'hit');
  assert.equal(calls.length, before);
  assert.equal(body.data.length, 3);
});

test('filters: district, market, commodity group (aliases) and search', async () => {
  assert.equal((await get('/mandi-rates?district=Mehsana')).body.data.length, 1);
  assert.equal((await get('/mandi-rates?market=gondal')).body.data[0].market, 'Gondal');
  const cumin = await get('/mandi-rates?commodityGroup=cumin');
  assert.equal(cumin.body.data.length, 1);
  assert.equal(cumin.body.data[0].commodity, 'Cummin Seed(Jeera)');
  const chilli = await get('/mandi-rates?commodityGroup=chilli');
  assert.deepEqual(chilli.body.data.map((r) => r.commodity).sort(), ['Dry Chillies', 'Green Chilli']); // capsicum excluded
  assert.equal((await get(`/mandi-rates?q=${encodeURIComponent('મગફળી')}`)).body.data.length, 3); // Gujarati alias
  assert.equal((await get('/mandi-rates?q=gond')).body.data.length, 1);
});

test('date filters: today, yesterday, last7, custom and honest empty state', async () => {
  const t = await get('/mandi-rates?dateRange=today');
  assert.ok(t.body.data.every((r) => r.priceDate === ago(0)));
  const y = await get('/mandi-rates?dateRange=yesterday');
  assert.deepEqual(y.body.data.map((r) => r.commodity).sort(), ['Cotton', 'Wheat']);
  const w = await get('/mandi-rates?dateRange=last7');
  assert.ok(w.body.data.length > t.body.data.length);
  assert.ok(w.body.data.every((r) => r.priceDate >= ago(6)));
  const c = await get(`/mandi-rates?dateRange=custom&from=${ago(2)}&to=${ago(2)}`);
  assert.equal(c.body.data.length, 1);
  const none = await get(`/mandi-rates?dateRange=today&market=${encodeURIComponent('Mahuva(Station Road)')}`);
  assert.equal(none.body.data.length, 0);
  const notice = none.body.meta.notices.find((n) => n.code === 'NO_DATA_FOR_RANGE');
  assert.equal(notice.latestAvailableDate, ago(9));
});

test('outdated data is disclosed', async () => {
  const { body } = await get(`/mandi-rates?market=${encodeURIComponent('Mahuva(Station Road)')}`);
  const notice = body.meta.notices.find((n) => n.code === 'OUTDATED_DATA');
  assert.equal(notice.daysOld, 9);
});

test('sorting by modal price and latest date', async () => {
  const asc = (await get('/mandi-rates?sort=modal_asc')).body.data.map((r) => r.modalPrice);
  assert.deepEqual(asc, [...asc].sort((a, b) => a - b));
  const desc = (await get('/mandi-rates?sort=modal_desc')).body.data.map((r) => r.modalPrice);
  assert.deepEqual(desc, [...desc].sort((a, b) => b - a));
  const latest = (await get('/mandi-rates?sort=latest')).body.data.map((r) => r.priceDate);
  assert.deepEqual(latest, [...latest].sort().reverse());
});

test('pagination', async () => {
  const p1 = await get('/mandi-rates?limit=3&page=1');
  const p2 = await get('/mandi-rates?limit=3&page=2');
  assert.equal(p1.body.data.length, 3);
  assert.equal(p1.body.pagination.hasNextPage, true);
  assert.notEqual(p1.body.data[0].id, p2.body.data[0].id);
  assert.equal(p1.body.pagination.total, p2.body.pagination.total);
});

test('query validation returns 400 with INVALID_QUERY', async () => {
  for (const q of [
    'dateRange=nope', 'sort=price', 'limit=0', 'limit=500', 'page=abc', 'state=%00',
    'dateRange=custom', 'dateRange=custom&from=2026-13-40', 'from=2026-01-01',
    `dateRange=custom&from=${ago(1)}&to=${ago(3)}`, 'dateRange=custom&from=2026-01-01&to=2026-06-01',
    'commodityGroup=banana', 'q=' + 'x'.repeat(100), 'market=a&market=b',
  ]) {
    const { status, body } = await get(`/mandi-rates?${q}`);
    assert.equal(status, 400, q);
    assert.equal(body.code, 'INVALID_QUERY', q);
  }
});

test('filters endpoint exposes real districts, markets, commodities and quick groups', async () => {
  const { body } = await get('/mandi-rates/filters?state=Gujarat');
  assert.deepEqual(body.data.districts.map((d) => d.name), ['Bhavnagar', 'Junagadh', 'Mehsana', 'Rajkot', 'Surat']);
  assert.ok(body.data.markets.some((m) => m.name === 'Unjha' && m.district === 'Mehsana'));
  const keys = body.data.quickCommodities.map((g) => g.key);
  assert.ok(keys.includes('cumin') && keys.includes('chilli') && keys.includes('groundnut'));
  assert.ok(!keys.includes('soybean'), 'groups with no data in the dataset are not offered');
  assert.equal(body.data.latestDate, ago(0));
  const rajkot = await get('/mandi-rates/filters?state=Gujarat&district=Rajkot');
  assert.deepEqual(rajkot.body.data.markets.map((m) => m.name), ['Gondal', 'Rajkot']);
});

test('markets and commodities search endpoints', async () => {
  const m = await get('/mandi-rates/markets?district=Rajkot&q=gon');
  assert.deepEqual(m.body.data.map((x) => x.name), ['Gondal']);
  const c = await get('/mandi-rates/commodities?q=jeer');
  assert.equal(c.body.data[0].name, 'Cummin Seed(Jeera)');
});

test('states are discovered by probing, not hard-coded', async () => {
  const { body } = await get('/mandi-rates/states');
  assert.deepEqual(body.data.map((s) => s.name), ['Gujarat', 'Kerala']);
  assert.equal(body.meta.partial, false);
});

test('compare same commodity across markets', async () => {
  const { status, body } = await get('/mandi-rates/compare?commodity=Groundnut');
  assert.equal(status, 200);
  assert.deepEqual(body.data.map((r) => r.market), ['Visavadar', 'Gondal', 'Rajkot']);
  assert.equal(body.meta.summary.spread, 200);
  assert.equal((await get('/mandi-rates/compare')).status, 400);
});

test('trend needs at least 3 real dates, never fabricates', async () => {
  const list = (await get('/mandi-rates?commodity=Wheat')).body.data[0];
  const trend = await get(`/mandi-rates/trend?id=${list.id}`);
  assert.equal(trend.status, 200);
  assert.equal(trend.body.data.sufficient, true);
  assert.deepEqual(trend.body.data.points.map((p) => p.modalPrice), [2400, 2450, 2500]);

  const single = (await get('/mandi-rates?commodity=Cotton')).body.data[0];
  const t2 = await get(`/mandi-rates/trend?id=${single.id}`);
  assert.equal(t2.body.data.sufficient, false);
  assert.equal(t2.body.data.reason, 'INSUFFICIENT_HISTORY');
  assert.equal(t2.body.data.points.length, 1);

  assert.equal((await get('/mandi-rates/trend?id=zzzz')).status, 400);
  assert.equal((await get('/mandi-rates/trend?id=0123456789abcdef')).status, 404);
});

test('missing API key => 503 MANDI_NOT_CONFIGURED', async () => {
  process.env.DATA_GOV_API_KEY = 'YOUR_API_KEY';
  const { status, body } = await get('/mandi-rates');
  assert.equal(status, 503);
  assert.equal(body.code, 'MANDI_NOT_CONFIGURED');
  assert.doesNotMatch(JSON.stringify(body), /YOUR_API_KEY/);
});

test('upstream failures map to clear codes', async () => {
  mode = 'rate';
  let r = await get('/mandi-rates');
  assert.equal(r.status, 429);
  assert.equal(r.body.code, 'UPSTREAM_RATE_LIMITED');
  assert.equal(r.headers.get('retry-after'), '30');

  mode = 'down'; service.__resetForTests();
  r = await get('/mandi-rates');
  assert.equal(r.status, 502);
  assert.equal(r.body.code, 'UPSTREAM_UNAVAILABLE');

  mode = 'html'; service.__resetForTests();
  assert.equal((await get('/mandi-rates')).body.code, 'UPSTREAM_INVALID');
  mode = 'badshape'; service.__resetForTests();
  assert.equal((await get('/mandi-rates')).body.code, 'UPSTREAM_INVALID');

  mode = 'ok'; service.__resetForTests();
  process.env.DATA_GOV_API_KEY = 'wrong-key-wrong-key';
  assert.equal((await get('/mandi-rates')).body.code, 'UPSTREAM_AUTH');
});

test('expired cache is served as STALE (and labelled) when upstream is down', async () => {
  process.env.MANDI_CACHE_TTL_SECONDS = '0';
  const fresh = await get('/mandi-rates');
  assert.equal(fresh.body.meta.cache.status, 'fresh');
  mode = 'down';
  const stale = await get('/mandi-rates');
  assert.equal(stale.status, 200);
  assert.equal(stale.body.meta.cache.status, 'stale');
  assert.equal(stale.body.meta.cache.stale, true);
  assert.equal(stale.body.meta.cache.staleReason, 'UPSTREAM_UNAVAILABLE');
  assert.ok(stale.body.meta.notices.some((n) => n.code === 'STALE_CACHE'));
  assert.equal(stale.body.data.length, fresh.body.data.length);
});

test('concurrent identical requests share one upstream fetch', async () => {
  await Promise.all([get('/mandi-rates'), get('/mandi-rates?q=wheat'), get('/mandi-rates/filters')]);
  assert.equal(calls.filter((u) => u.searchParams.get('filters[state.keyword]') === 'Gujarat').length, 1);
});

test('refresh=true bypasses a fresh cache; the API key never appears in responses', async () => {
  await get('/mandi-rates');
  const n = calls.length;
  const r = await get('/mandi-rates?refresh=true');
  assert.equal(r.body.meta.cache.status, 'fresh');
  assert.equal(calls.length, n + 1);
  assert.doesNotMatch(JSON.stringify(r.body), /test-key-1234567890/);
});

test('APMC directory: every market listed by district with crop counts, vegetables excluded from counts', async () => {
  const { body } = await get('/mandi-rates/markets?state=Gujarat&category=crops');
  const vis = body.data.find((m) => m.name === 'Visavadar');
  assert.equal(vis.district, 'Junagadh');
  assert.equal(vis.cropCount, 4); // Groundnut, Cotton, Wheat, Green Gram
  assert.equal(vis.vegetableCount, 2); // Tomato, Green Chilli
  assert.equal(vis.latestDate, ago(0));
  const vegOnly = body.data.find((m) => m.name === 'Veg Only Yard');
  assert.equal(vegOnly.cropCount, 0, 'vegetable-only yards are still listed');
  const districts = [...new Set(body.data.map((m) => m.district))];
  assert.deepEqual(districts, [...districts].sort());
});

test('opening Visavadar with category=crops shows cotton/groundnut/wheat/moong but no vegetables', async () => {
  const { body } = await get('/mandi-rates?market=Visavadar&district=Junagadh&category=crops&limit=50');
  assert.deepEqual(body.data.map((r) => r.commodity).sort(), ['Cotton', 'Green Gram (Moong)(Whole)', 'Groundnut', 'Wheat']);
  assert.ok(body.data.every((r) => r.category === 'crop'));
  const all = await get('/mandi-rates?market=Visavadar&limit=50');
  assert.equal(all.body.data.length, 6);
  const veg = await get('/mandi-rates?market=Visavadar&category=vegetables');
  assert.deepEqual(veg.body.data.map((r) => r.commodity).sort(), ['Green Chilli', 'Tomato']);
  assert.equal((await get('/mandi-rates?category=fruits')).status, 400);
});

test('crop chips and commodity facets follow the category', async () => {
  const crops = (await get('/mandi-rates/filters?category=crops')).body.data;
  assert.ok(!crops.commodities.some((c) => c.name === 'Tomato'));
  assert.ok(!crops.quickCommodities.some((g) => g.key === 'tomato'));
  const all = (await get('/mandi-rates/filters')).body.data;
  assert.ok(all.quickCommodities.some((g) => g.key === 'tomato'));
});
