// Configuration for the Live Mandi Rates feature.
//
// Data source: AGMARKNET daily prices published on the Open Government Data
// platform (data.gov.in) as "Current Daily Price of Various Commodities from
// Various Markets (Mandi)".
//   Endpoint : GET https://api.data.gov.in/resource/9ef84268-d588-465a-a308-a864a43d0070
//   Params   : api-key, format=json, offset, limit (<=1000), filters[<field>]=<value>
//   Keyword filters: filters[state.keyword], filters[district.keyword], ...
//   Record   : state, district, market, commodity, variety, grade,
//              arrival_date (dd/mm/yyyy), min_price, max_price, modal_price
// The record carries NO unit and NO arrival quantity. AGMARKNET publishes these
// prices in Rs. per Quintal, which is what we report as the documented unit.

const RESOURCE_ID = '9ef84268-d588-465a-a308-a864a43d0070';

const intEnv = (name, fallback) => {
  const value = Number.parseInt(process.env[name], 10);
  return Number.isFinite(value) && value >= 0 ? value : fallback;
};

// Read lazily so tests (and ops) can change env without a restart of the module.
const settings = () => ({
  baseUrl: (process.env.DATA_GOV_API_BASE_URL || 'https://api.data.gov.in/resource').replace(/\/+$/, ''),
  resourceId: process.env.DATA_GOV_MANDI_RESOURCE_ID || RESOURCE_ID,
  timeoutMs: intEnv('MANDI_UPSTREAM_TIMEOUT_MS', 12000),
  cacheTtlSeconds: intEnv('MANDI_CACHE_TTL_SECONDS', 30 * 60),
  staleMaxSeconds: intEnv('MANDI_STALE_MAX_SECONDS', 24 * 60 * 60),
  minRefreshSeconds: intEnv('MANDI_MIN_REFRESH_SECONDS', 60),
  statesTtlSeconds: intEnv('MANDI_STATES_TTL_SECONDS', 24 * 60 * 60),
  pageSize: 1000, // upstream per-request maximum
  maxUpstreamPages: intEnv('MANDI_MAX_UPSTREAM_PAGES', 80), // requests per state load
  upstreamConcurrency: intEnv('MANDI_UPSTREAM_CONCURRENCY', 4),
  maxCachedStates: 8,
});

const DEFAULT_STATE = 'Gujarat';

// The unit is not part of the record schema. AGMARKNET reports Rs./Quintal.
const PRICE_UNIT = Object.freeze({
  currency: 'INR',
  unit: 'quintal',
  label: 'Rs./Quintal',
  basis: 'documented-by-agmarknet', // not supplied per record by the API
});

// Candidate state names probed (limit=1) to find which states the dataset
// really serves. Spelling varies across AGMARKNET releases, so known variants
// are listed; only names that return rows are ever shown to the user.
const STATE_CANDIDATES = Object.freeze([
  'Andaman and Nicobar', 'Andhra Pradesh', 'Arunachal Pradesh', 'Assam', 'Bihar',
  'Chandigarh', 'Chattisgarh', 'Chhattisgarh', 'Dadra and Nagar Haveli', 'Goa',
  'Gujarat', 'Haryana', 'Himachal Pradesh', 'Jammu and Kashmir', 'Jharkhand',
  'Karnataka', 'Kerala', 'Keralam', 'Ladakh', 'Madhya Pradesh', 'Maharashtra',
  'Manipur', 'Meghalaya', 'Mizoram', 'NCT of Delhi', 'Delhi', 'Nagaland',
  'Odisha', 'Orissa', 'Pondicherry', 'Puducherry', 'Punjab', 'Rajasthan',
  'Sikkim', 'Tamil Nadu', 'Telangana', 'Tripura', 'Uttar Pradesh',
  'Uttarakhand', 'Uttrakhand', 'West Bengal',
]);

// Quick commodity groups. AGMARKNET commodity names are not the everyday names
// (e.g. "Cummin Seed(Jeera)", "Dry Chillies", "Soyabean"), so each group is a
// matcher run over the names that actually exist in the fetched dataset.
const QUICK_COMMODITIES = Object.freeze([
  { key: 'wheat', label: 'Wheat', test: (n) => /^wheat/i.test(n), aliases: ['wheat', 'ઘઉં', 'गेहूं', 'गेहूँ'] },
  { key: 'cotton', label: 'Cotton', test: (n) => /^cotton/i.test(n), aliases: ['cotton', 'કપાસ', 'कपास'] },
  { key: 'groundnut', label: 'Groundnut', test: (n) => /^groundnut/i.test(n), aliases: ['groundnut', 'peanut', 'મગફળી', 'मूंगफली'] },
  { key: 'cumin', label: 'Cumin', test: (n) => /cum+in|jeera|^cumin/i.test(n), aliases: ['cumin', 'jeera', 'જીરું', 'જીરૂ', 'जीरा'] },
  { key: 'mustard', label: 'Mustard', test: (n) => /^mustard|rapeseed/i.test(n), aliases: ['mustard', 'રાયડો', 'સરસવ', 'सरसों', 'सरसो'] },
  { key: 'rice', label: 'Rice', test: (n) => /^rice\b/i.test(n), aliases: ['rice', 'ચોખા', 'चावल'] },
  { key: 'maize', label: 'Maize', test: (n) => /^maize/i.test(n), aliases: ['maize', 'corn', 'મકાઈ', 'मक्का'] },
  { key: 'onion', label: 'Onion', test: (n) => /^onion/i.test(n), aliases: ['onion', 'ડુંગળી', 'प्याज'] },
  { key: 'potato', label: 'Potato', test: (n) => /^potato/i.test(n), aliases: ['potato', 'બટાકા', 'બટાટા', 'आलू'] },
  { key: 'tomato', label: 'Tomato', test: (n) => /^tomato/i.test(n), aliases: ['tomato', 'ટામેટા', 'टमाटर'] },
  // "Chilly Capsicum" is AGMARKNET's name for capsicum, not chilli.
  { key: 'chilli', label: 'Chilli', test: (n) => /chill(i|y|ies)/i.test(n) && !/capsicum/i.test(n), aliases: ['chilli', 'chili', 'chilly', 'મરચાં', 'મરચું', 'मिर्च'] },
  { key: 'soybean', label: 'Soybean', test: (n) => /soy(a)?\s?bean/i.test(n), aliases: ['soybean', 'soyabean', 'soya', 'સોયાબીન', 'सोयाबीन'] },
]);

// The dataset has no commodity-group field, so vegetables are recognised by
// AGMARKNET commodity name. Dry spices, pulses and grains that share a word
// (Dry Chillies, Green Gram, Coriander seed, Peas(Dry), Cowpea(Lobia)) are NOT
// vegetables and must stay visible, so patterns are deliberately specific.
const VEGETABLE_PATTERNS = Object.freeze([
  /^(tomato|potato|onion|brinjal|cabbage|cauliflower|carrot|beetroot|radish|raddish|spinach|capsicum|drumstick|pumpkin|cucumb|cucumber|garlic|broccoli|lettuce|turnip|mushroom|mashroom|amaranthus|mint|beans?\b|french beans|frasbean|bhindi|bitter ?gou?rd|bottle ?gou?rd|ridge ?gou?rd|ridgeguard|sponge ?gou?rd|snake ?gou?rd|snakeguard|ash ?gou?rd|ashgourd|tinda|round gourd|pointed gou?rd|ivy gou?rd|tondli|little gou?rd|colocasia|arbi|elephant|yam|sweet potato|sweet pumpkin|knool|cluster beans|bunch beans|leafy|spring onion|chilly capsicum|curry leaf|parval|kundru|suran)/i,
  /^green (chilli|chilly|chillies|peas|avare|ginger|cucumber)/i,
  /^peas?\s*\(?\s*wet/i,
  /^cowpea\s*\(?\s*veg/i,
  /^(coriander|methi|fenugreek)\s*\(?\s*leaves/i,
  /^ginger\s*\(?\s*green/i,
  /^onion green/i,
]);
const isVegetable = (name) => VEGETABLE_PATTERNS.some((pattern) => pattern.test(String(name || '').trim()));

const CATEGORIES = Object.freeze(['all', 'crops', 'vegetables']);

const DATE_RANGES = Object.freeze(['latest', 'today', 'yesterday', 'last7', 'custom']);
const SORTS = Object.freeze(['default', 'modal_asc', 'modal_desc', 'latest']);

module.exports = {
  RESOURCE_ID,
  DEFAULT_STATE,
  PRICE_UNIT,
  STATE_CANDIDATES,
  QUICK_COMMODITIES,
  isVegetable,
  CATEGORIES,
  DATE_RANGES,
  SORTS,
  settings,
};
