const fs = require('fs');
const path = require('path');
const MarketCategory = require('../models/MarketCategory');
const TradeCategory = require('../models/TradeCategory');

const ICON_DIR = path.join(__dirname, '..', '..', 'public', 'category-icons');
const ICON_URL_BASE = '/category-icons';

// Built-in AVSARA icon for every market category. Matched by slug (from the
// English name) OR by the Gujarati name, so categories the admin renamed a
// little still get the right picture.
const DEFAULTS = [
  { file: 'cow.png', slugs: ['cow'], names: ['ગાય'] },
  { file: 'buffalo.png', slugs: ['buffalo'], names: ['ભેંસ'] },
  { file: 'ox_bull.png', slugs: ['ox', 'bull', 'bullock'], names: ['બળદ'] },
  { file: 'horse.png', slugs: ['horse'], names: ['ઘોડા'] },
  { file: 'sheep_goat.png', slugs: ['sheep-goat', 'goat', 'sheep'], names: ['ઘેટાં-બકરાં'] },
  { file: 'camel.png', slugs: ['camel'], names: ['ઊંટ'] },
  { file: 'poultry.png', slugs: ['poultry', 'hen', 'chicken'], names: ['મરઘાં'] },
  { file: 'dogs.png', slugs: ['dog', 'dogs'], names: ['કૂતરા'] },
  { file: 'farm_produce.png', slugs: ['crop-produce', 'crop', 'produce', 'farm-produce'], names: ['ખેત પેદાશ'] },
  { file: 'peanuts.png', slugs: ['seeds', 'seed'], names: ['બિયારણ'] },
  { file: 'organic_farming.png', slugs: ['organic'], names: ['ઓર્ગેનિક'] },
  { file: 'nursery_plants.png', slugs: ['nursery', 'plants'], names: ['નર્સરી'] },
  { file: 'tractor.png', slugs: ['tractor'], names: ['ટ્રેક્ટર'] },
  { file: 'mini_tractor.png', slugs: ['mini-tractor', 'minitractor'], names: ['મીની ટ્રેક.', 'મીની ટ્રેક્ટર'] },
  { file: 'trolley.png', slugs: ['trolley'], names: ['ટ્રોલી'] },
  { file: 'rotavator.png', slugs: ['rotavator'], names: ['રોટાવેટર'] },
  { file: 'thresher.png', slugs: ['thresher'], names: ['થ્રેસર'] },
  { file: 'sowing_machine.png', slugs: ['sowing', 'sowing-machine'], names: ['ઓરણી'] },
  { file: 'chaff_cutter.png', slugs: ['chaff-cutter', 'chaffcutter'], names: ['ચાફ કટર'] },
  { file: 'drip_irrigation.png', slugs: ['drip-irrigation', 'drip'], names: ['ડ્રિપ'] },
  { file: 'farm_tools.png', slugs: ['tools', 'tool'], names: ['ઓજાર'] },
  { file: 'two_wheeler.png', slugs: ['two-wheeler', 'twowheeler', 'bike'], names: ['ટુ વ્હીલર'] },
  { file: 'car.png', slugs: ['four-wheeler', 'fourwheeler', 'car'], names: ['ફોર વ્હીલ'] },
  { file: 'rickshaw.png', slugs: ['rickshaw'], names: ['રીક્ષા'] },
  { file: 'truck.png', slugs: ['other-vehicle', 'truck', 'vehicle'], names: ['અન્ય વાહન'] },
  { file: 'power_tiller_saneda.png', slugs: ['saneda'], names: ['સનેડા'] },
];

// Built-in pictures for the Trade tab chips (Vegetables, Grains, ...).
const TRADE_DEFAULTS = [
  { file: 'vegetables.jpg', slugs: ['vegetables', 'vegetable'], names: ['શાકભાજી'] },
  { file: 'grains.jpg', slugs: ['grains', 'grain'], names: ['અનાજ'] },
  { file: 'oilseeds.jpg', slugs: ['oilseeds', 'oilseed'], names: ['તેલીબિયાં'] },
  { file: 'cotton.jpg', slugs: ['cotton'], names: ['કપાસ'] },
  { file: 'fruits.jpg', slugs: ['fruits', 'fruit'], names: ['ફળો'] },
  { file: 'pulses.jpg', slugs: ['pulses', 'pulse'], names: ['કઠોળ'] },
  { file: 'spices.jpg', slugs: ['spices', 'spice'], names: ['મસાલા'] },
];

function defaultTradeIconFor(category) {
  const slug = (category.slug || '').toLowerCase();
  const name = (category.name || '').trim();
  const hit = TRADE_DEFAULTS.find((d) => d.slugs.includes(slug) || d.names.includes(name));
  return hit ? `${ICON_URL_BASE}/trade/${hit.file}` : '';
}

function defaultIconFor(category) {
  const slug = (category.slug || '').toLowerCase();
  const name = (category.name || '').trim();
  const hit = DEFAULTS.find((d) => d.slugs.includes(slug) || d.names.includes(name));
  return hit ? `${ICON_URL_BASE}/${hit.file}` : '';
}

// Sets `iconImage` ONLY where it is still empty, so an icon the admin
// uploaded or picked is never overwritten. Safe to run on every boot.
async function applyDefaultCategoryIcons() {
  const empty = await MarketCategory.find({ $or: [{ iconImage: '' }, { iconImage: null }, { iconImage: { $exists: false } }] });
  let updated = 0;
  for (const cat of empty) {
    const url = defaultIconFor(cat);
    if (url) {
      cat.iconImage = url;
      await cat.save();
      updated += 1;
    }
  }
  return updated;
}

async function applyDefaultTradeCategoryIcons() {
  const empty = await TradeCategory.find({ $or: [{ iconImage: '' }, { iconImage: null }, { iconImage: { $exists: false } }] });
  let updated = 0;
  for (const cat of empty) {
    const url = defaultTradeIconFor(cat);
    if (url) {
      cat.iconImage = url;
      await cat.save();
      updated += 1;
    }
  }
  return updated;
}

// The built-in icon library shown in the admin panel's icon picker.
function listBuiltInIcons(sub = '') {
  const dir = sub ? path.join(ICON_DIR, sub) : ICON_DIR;
  if (!fs.existsSync(dir)) return [];
  return fs
    .readdirSync(dir)
    .filter((f) => /\.(png|jpe?g)$/i.test(f))
    .sort()
    .map((f) => ({
      key: f.replace(/\.(png|jpe?g)$/i, ''),
      label: f.replace(/\.(png|jpe?g)$/i, '').replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase()),
      url: `${ICON_URL_BASE}${sub ? `/${sub}` : ''}/${f}`,
    }));
}

// Only these two prefixes may be stored in `iconImage` (blocks arbitrary URLs).
function isAllowedIconPath(value) {
  return typeof value === 'string' && /^\/(category-icons(\/trade)?|uploads\/category-icons)\/[\w.\-]+\.(png|jpe?g|webp)$/i.test(value);
}

module.exports = { DEFAULTS, TRADE_DEFAULTS, defaultIconFor, defaultTradeIconFor, applyDefaultCategoryIcons, applyDefaultTradeCategoryIcons, listBuiltInIcons, isAllowedIconPath };