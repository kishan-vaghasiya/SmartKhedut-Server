// Shared constants for the AVSARA Business Hub (B2B bulk marketplace).
const CATEGORIES = [
  { slug: 'grains', label: 'Grains & Cereals' },
  { slug: 'pulses', label: 'Pulses & Dal' },
  { slug: 'oilseeds', label: 'Oilseeds' },
  { slug: 'cotton', label: 'Cotton' },
  { slug: 'vegetables', label: 'Vegetables' },
  { slug: 'fruits', label: 'Fruits' },
  { slug: 'spices', label: 'Spices' },
  { slug: 'seeds', label: 'Seeds' },
  { slug: 'fertilizers', label: 'Fertilizers' },
  { slug: 'equipment', label: 'Agricultural Equipment' },
  { slug: 'livestock', label: 'Livestock' },
  { slug: 'other', label: 'Other Agricultural Products' },
];
const CATEGORY_SLUGS = CATEGORIES.map((c) => c.slug);

const BUSINESS_TYPES = ['farmer', 'trader', 'retailer', 'wholesaler', 'distributor', 'dealer', 'supplier'];
const UNITS = ['kg', 'quintal', 'MT', 'piece'];
// Multipliers used to normalise quantities/prices to kg so lists can be filtered and sorted across units.
const UNIT_TO_KG = { kg: 1, quintal: 100, MT: 1000 };
const LISTING_TYPES = ['buy', 'sell'];
const LISTING_STATUSES = ['active', 'fulfilled', 'closed', 'hidden'];
const DELIVERY_OPTIONS = ['delivery', 'pickup', 'both'];
const CONTACT_PREFERENCES = ['in_app', 'call', 'whatsapp'];
const ENQUIRY_STATUSES = ['pending', 'responded', 'accepted', 'closed'];
const LISTING_LIFETIME_MS = 60 * 24 * 60 * 60 * 1000; // 60 days

module.exports = {
  CATEGORIES,
  CATEGORY_SLUGS,
  BUSINESS_TYPES,
  UNITS,
  UNIT_TO_KG,
  LISTING_TYPES,
  LISTING_STATUSES,
  DELIVERY_OPTIONS,
  CONTACT_PREFERENCES,
  ENQUIRY_STATUSES,
  LISTING_LIFETIME_MS,
};
