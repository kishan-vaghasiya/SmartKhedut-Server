const mongoose = require('mongoose');
const BusinessListing = require('../models/BusinessListing');
const BusinessEnquiry = require('../models/BusinessEnquiry');
const BusinessSavedListing = require('../models/BusinessSavedListing');
const User = require('../models/User');
const asyncHandler = require('../middleware/asyncHandler');
const { success, error } = require('../utils/apiResponse');
const { getPagination, buildPaginationMeta } = require('../utils/pagination');
const { toPublicUrl } = require('../utils/fileUrl');
const { notifyUser } = require('../services/notifyUser');
const C = require('../business/constants');

const OWNER_FIELDS = 'username location verified';
const isId = (v) => mongoose.Types.ObjectId.isValid(v);
const escapeRegex = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const toBool = (v) => v === true || v === 'true' || v === '1';
const toNum = (v) => (v === undefined || v === null || v === '' ? null : Number(v));
const publicNotExpired = () => ({ status: 'active', expiresAt: { $gt: new Date() } });

function serializeListing(req, doc, { savedIds = new Set(), includeContact = false } = {}) {
  const o = doc.toObject ? doc.toObject() : { ...doc };
  const owner = o.owner && o.owner._id ? o.owner : null;
  const ownerId = owner ? String(owner._id) : String(o.owner);
  delete o.quantityKg;
  delete o.pricePerKg;
  delete o.__v;
  return {
    ...o,
    photos: (o.photos || []).map((p) => toPublicUrl(req, p)),
    owner: owner
      ? {
          _id: ownerId,
          username: owner.username,
          location: owner.location || '',
          // `verified` is set by admins on the User; never inferred.
          verified: !!owner.verified,
        }
      : { _id: ownerId },
    businessName: o.businessName || (owner && owner.username) || '',
    isOwner: !!(req.user && String(req.user._id) === ownerId),
    isSaved: savedIds.has(String(o._id)),
    // Direct contact: only when the owner chose "call" / "whatsapp" on the listing AND the viewer is logged in.
    // With the default "in_app" preference the number stays hidden until an enquiry is accepted.
    contactMobile:
      includeContact && req.user && owner && String(req.user._id) !== ownerId && o.contactPreference !== 'in_app'
        ? owner.mobile || undefined
        : undefined,
  };
}

async function savedIdSet(req, listingIds) {
  if (!req.user || listingIds.length === 0) return new Set();
  const rows = await BusinessSavedListing.find({ user: req.user._id, listing: { $in: listingIds } }).select('listing');
  return new Set(rows.map((r) => String(r.listing)));
}

// ---------- Meta / stats ----------

// GET /api/business/meta
const getMeta = asyncHandler(async (_req, res) =>
  success(res, {
    message: 'Business Hub meta',
    data: {
      categories: C.CATEGORIES,
      businessTypes: C.BUSINESS_TYPES,
      units: C.UNITS,
      deliveryOptions: C.DELIVERY_OPTIONS,
      contactPreferences: C.CONTACT_PREFERENCES,
      enquiryStatuses: C.ENQUIRY_STATUSES,
    },
  }),
);

// GET /api/business/stats — real counts only
const getStats = asyncHandler(async (_req, res) => {
  const base = publicNotExpired();
  const weekAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);
  const [buyCount, sellCount, newThisWeek, ownerIds] = await Promise.all([
    BusinessListing.countDocuments({ ...base, type: 'buy' }),
    BusinessListing.countDocuments({ ...base, type: 'sell' }),
    BusinessListing.countDocuments({ ...base, createdAt: { $gte: weekAgo } }),
    BusinessListing.distinct('owner', base),
  ]);
  const verifiedBusinesses = ownerIds.length ? await User.countDocuments({ _id: { $in: ownerIds }, verified: true }) : 0;
  return success(res, {
    message: 'Business Hub stats',
    data: { buyRequirements: buyCount, stockListings: sellCount, verifiedBusinesses, newThisWeek },
  });
});

// ---------- Listings ----------

// GET /api/business/listings?type=&search=&category=&location=&quality=&minQty=&maxQty=&minPrice=&maxPrice=&verified=&sort=&page=&limit=
const listListings = asyncHandler(async (req, res) => {
  const { page, limit, skip } = getPagination(req.query);
  const { type, search, category, location, quality, minQty, maxQty, minPrice, maxPrice, verified, sort, owner } = req.query;

  const filter = publicNotExpired();
  if (type && C.LISTING_TYPES.includes(type)) filter.type = type;
  if (category && C.CATEGORY_SLUGS.includes(category)) filter.category = category;
  if (owner && isId(owner)) filter.owner = owner;
  if (location) filter.location = new RegExp(escapeRegex(location), 'i');
  if (quality) filter.quality = new RegExp(escapeRegex(quality), 'i');
  if (search) {
    const rx = new RegExp(escapeRegex(search), 'i');
    filter.$and = [{ $or: [{ productName: rx }, { businessName: rx }, { description: rx }] }];
  }
  // Quantities / prices are entered in kg (see UNIT_TO_KG); listings in "piece" are excluded when these are used.
  if (minQty || maxQty) {
    filter.quantityKg = {};
    if (minQty) filter.quantityKg.$gte = Number(minQty);
    if (maxQty) filter.quantityKg.$lte = Number(maxQty);
  }
  if (minPrice || maxPrice) {
    filter.pricePerKg = {};
    if (minPrice) filter.pricePerKg.$gte = Number(minPrice);
    if (maxPrice) filter.pricePerKg.$lte = Number(maxPrice);
  }
  if (toBool(verified)) {
    const verifiedOwners = await User.find({ verified: true }).distinct('_id');
    filter.owner = filter.owner ? filter.owner : { $in: verifiedOwners };
  }

  const sortMap = {
    newest: { createdAt: -1 },
    quantity_high: { quantityKg: -1, createdAt: -1 },
    quantity_low: { quantityKg: 1, createdAt: -1 },
    price_low: { pricePerKg: 1, createdAt: -1 },
    price_high: { pricePerKg: -1, createdAt: -1 },
  };
  // Featured listings (admin-controlled) are placed first, then the chosen sort.
  const sortBy = { featured: -1, ...(sortMap[sort] || sortMap.newest) };

  const [docs, total] = await Promise.all([
    BusinessListing.find(filter).populate('owner', OWNER_FIELDS).sort(sortBy).skip(skip).limit(limit),
    BusinessListing.countDocuments(filter),
  ]);
  const savedIds = await savedIdSet(req, docs.map((d) => d._id));

  return success(res, {
    message: 'Listings fetched',
    data: docs.map((d) => serializeListing(req, d, { savedIds })),
    pagination: buildPaginationMeta({ page, limit, total }),
  });
});

// GET /api/business/listings/mine?type=&status=
const listMine = asyncHandler(async (req, res) => {
  const { page, limit, skip } = getPagination(req.query, { defaultLimit: 20 });
  const filter = { owner: req.user._id };
  if (req.query.type && C.LISTING_TYPES.includes(req.query.type)) filter.type = req.query.type;
  if (req.query.status && C.LISTING_STATUSES.includes(req.query.status)) filter.status = req.query.status;

  const [docs, total] = await Promise.all([
    BusinessListing.find(filter).populate('owner', OWNER_FIELDS).sort({ createdAt: -1 }).skip(skip).limit(limit),
    BusinessListing.countDocuments(filter),
  ]);
  return success(res, {
    message: 'Your listings fetched',
    data: docs.map((d) => serializeListing(req, d)),
    pagination: buildPaginationMeta({ page, limit, total }),
  });
});

// GET /api/business/listings/:id
const getListing = asyncHandler(async (req, res) => {
  if (!isId(req.params.id)) return error(res, { statusCode: 404, message: 'Listing not found' });
  const doc = await BusinessListing.findById(req.params.id).populate('owner', `${OWNER_FIELDS} mobile`);
  const isOwner = doc && req.user && String(doc.owner._id) === String(req.user._id);
  if (!doc || (!isOwner && (doc.status !== 'active' || doc.expiresAt <= new Date()))) {
    return error(res, { statusCode: 404, message: 'Listing not found' });
  }
  const savedIds = await savedIdSet(req, [doc._id]);
  let myEnquiry = null;
  if (req.user && !isOwner) {
    myEnquiry = await BusinessEnquiry.findOne({ listing: doc._id, from: req.user._id }).select('status createdAt');
  }
  return success(res, {
    message: 'Listing fetched',
    data: { ...serializeListing(req, doc, { savedIds, includeContact: true }), myEnquiry },
  });
});

function parseListingBody(body, type) {
  const errs = [];
  const out = {};
  const productName = (body.productName || '').trim();
  if (!productName) errs.push('Product name is required');
  out.productName = productName;

  if (!C.CATEGORY_SLUGS.includes(body.category)) errs.push('A valid category is required');
  out.category = body.category;

  if (!C.BUSINESS_TYPES.includes(body.businessType)) errs.push('A valid business type is required');
  out.businessType = body.businessType;

  const quantity = toNum(body.quantity);
  if (!(quantity > 0)) errs.push('Quantity must be greater than 0');
  out.quantity = quantity;

  if (!C.UNITS.includes(body.unit)) errs.push('A valid unit is required');
  out.unit = body.unit;

  const location = (body.location || '').trim();
  if (!location) errs.push('Location is required');
  out.location = location;

  out.businessName = (body.businessName || '').trim();
  out.quality = (body.quality || '').trim();
  out.description = (body.description || '').trim();
  out.negotiable = toBool(body.negotiable);
  out.price = null;
  if (!out.negotiable) {
    const price = toNum(body.price);
    if (type === 'sell' && !(price > 0)) errs.push('Enter a price or mark the listing as negotiable');
    if (price != null && !(price >= 0)) errs.push('Price is invalid');
    out.price = price;
  }
  out.deliveryOption = C.DELIVERY_OPTIONS.includes(body.deliveryOption) ? body.deliveryOption : 'both';
  out.contactPreference = C.CONTACT_PREFERENCES.includes(body.contactPreference) ? body.contactPreference : 'in_app';

  out.minQuantity = toNum(body.minQuantity);
  out.maxQuantity = toNum(body.maxQuantity);
  if (out.minQuantity != null && out.minQuantity < 0) errs.push('Minimum quantity is invalid');
  if (out.maxQuantity != null && out.maxQuantity < 0) errs.push('Maximum quantity is invalid');
  if (type === 'buy' && out.minQuantity != null && out.maxQuantity != null && out.minQuantity > out.maxQuantity) {
    errs.push('Minimum quantity cannot exceed maximum quantity');
  }
  if (type === 'sell' && out.minQuantity != null && out.minQuantity > quantity) {
    errs.push('Minimum order quantity cannot exceed available quantity');
  }

  if (type === 'buy') {
    if (body.deliveryDate) {
      const d = new Date(body.deliveryDate);
      if (Number.isNaN(d.getTime())) errs.push('Delivery date is invalid');
      else out.deliveryDate = d;
    } else out.deliveryDate = null;
  } else {
    out.packaging = (body.packaging || '').trim();
  }
  return { errs, out };
}

function relativeFromUrl(u) {
  try {
    return new URL(u).pathname;
  } catch (_e) {
    return u;
  }
}

// POST /api/business/listings (multipart; sell listings may include "photos")
const createListing = asyncHandler(async (req, res) => {
  const type = req.body.type;
  if (!C.LISTING_TYPES.includes(type)) return error(res, { statusCode: 400, message: 'type must be buy or sell' });
  const { errs, out } = parseListingBody(req.body, type);
  if (errs.length) return error(res, { statusCode: 400, message: errs[0], errors: errs });

  // Basic duplicate-submission guard: same owner/type/product/location posted within the last minute.
  const dupe = await BusinessListing.findOne({
    owner: req.user._id,
    type,
    productName: out.productName,
    location: out.location,
    createdAt: { $gt: new Date(Date.now() - 60 * 1000) },
  });
  if (dupe) return error(res, { statusCode: 409, message: 'This listing was just posted' });

  const files = type === 'sell' ? req.files || [] : [];
  const doc = await BusinessListing.create({
    ...out,
    type,
    owner: req.user._id,
    photos: files.map((f) => `/uploads/business/${f.filename}`),
  });
  await doc.populate('owner', OWNER_FIELDS);
  return success(res, { statusCode: 201, message: 'Listing created', data: serializeListing(req, doc) });
});

// PUT /api/business/listings/:id (owner)
const updateListing = asyncHandler(async (req, res) => {
  if (!isId(req.params.id)) return error(res, { statusCode: 404, message: 'Listing not found' });
  const doc = await BusinessListing.findById(req.params.id);
  if (!doc) return error(res, { statusCode: 404, message: 'Listing not found' });
  if (String(doc.owner) !== String(req.user._id)) {
    return error(res, { statusCode: 403, message: 'You can only edit your own listings' });
  }
  const { errs, out } = parseListingBody(req.body, doc.type);
  if (errs.length) return error(res, { statusCode: 400, message: errs[0], errors: errs });

  Object.assign(doc, out);
  if (doc.type === 'sell') {
    let keep = doc.photos;
    if (req.body.keepPhotos !== undefined) {
      let arr = [];
      try {
        arr = Array.isArray(req.body.keepPhotos) ? req.body.keepPhotos : JSON.parse(req.body.keepPhotos || '[]');
      } catch (_e) {
        arr = [];
      }
      const keepSet = new Set(arr.map(relativeFromUrl));
      keep = doc.photos.filter((p) => keepSet.has(p));
    }
    const added = (req.files || []).map((f) => `/uploads/business/${f.filename}`);
    doc.photos = [...keep, ...added].slice(0, 4);
  }
  await doc.save();
  await doc.populate('owner', OWNER_FIELDS);
  return success(res, { message: 'Listing updated', data: serializeListing(req, doc) });
});

// PATCH /api/business/listings/:id/status  { status: active|fulfilled|closed } (owner)
const setListingStatus = asyncHandler(async (req, res) => {
  const { status } = req.body;
  if (!['active', 'fulfilled', 'closed'].includes(status)) {
    return error(res, { statusCode: 400, message: 'status must be active, fulfilled or closed' });
  }
  if (!isId(req.params.id)) return error(res, { statusCode: 404, message: 'Listing not found' });
  const doc = await BusinessListing.findById(req.params.id);
  if (!doc) return error(res, { statusCode: 404, message: 'Listing not found' });
  if (String(doc.owner) !== String(req.user._id)) {
    return error(res, { statusCode: 403, message: 'You can only change your own listings' });
  }
  if (doc.status === 'hidden') return error(res, { statusCode: 403, message: 'This listing was hidden by an admin' });
  doc.status = status;
  if (status === 'active' && doc.expiresAt <= new Date()) {
    doc.expiresAt = new Date(Date.now() + C.LISTING_LIFETIME_MS);
  }
  await doc.save();
  await doc.populate('owner', OWNER_FIELDS);
  return success(res, { message: 'Listing updated', data: serializeListing(req, doc) });
});

// DELETE /api/business/listings/:id (owner)
const deleteListing = asyncHandler(async (req, res) => {
  if (!isId(req.params.id)) return error(res, { statusCode: 404, message: 'Listing not found' });
  const doc = await BusinessListing.findById(req.params.id);
  if (!doc) return error(res, { statusCode: 404, message: 'Listing not found' });
  if (String(doc.owner) !== String(req.user._id)) {
    return error(res, { statusCode: 403, message: 'You can only delete your own listings' });
  }
  await Promise.all([
    BusinessEnquiry.deleteMany({ listing: doc._id }),
    BusinessSavedListing.deleteMany({ listing: doc._id }),
    doc.deleteOne(),
  ]);
  return success(res, { message: 'Listing deleted' });
});

// ---------- Saved ----------

// GET /api/business/saved
const listSaved = asyncHandler(async (req, res) => {
  const rows = await BusinessSavedListing.find({ user: req.user._id })
    .sort({ createdAt: -1 })
    .populate({ path: 'listing', populate: { path: 'owner', select: OWNER_FIELDS } });
  const live = rows.map((r) => r.listing).filter((l) => l && l.status === 'active' && l.expiresAt > new Date());
  const savedIds = new Set(live.map((l) => String(l._id)));
  return success(res, { message: 'Saved listings', data: live.map((l) => serializeListing(req, l, { savedIds })) });
});

// POST /api/business/saved { listingId }
const saveListing = asyncHandler(async (req, res) => {
  const { listingId } = req.body;
  if (!isId(listingId) || !(await BusinessListing.exists({ _id: listingId }))) {
    return error(res, { statusCode: 404, message: 'Listing not found' });
  }
  await BusinessSavedListing.updateOne(
    { user: req.user._id, listing: listingId },
    { $setOnInsert: { user: req.user._id, listing: listingId } },
    { upsert: true },
  );
  return success(res, { statusCode: 201, message: 'Listing saved' });
});

// DELETE /api/business/saved/:listingId
const unsaveListing = asyncHandler(async (req, res) => {
  if (isId(req.params.listingId)) {
    await BusinessSavedListing.deleteOne({ user: req.user._id, listing: req.params.listingId });
  }
  return success(res, { message: 'Listing removed from saved' });
});

// ---------- Business partners ----------

async function buildPartners(match) {
  const rows = await BusinessListing.aggregate([
    { $match: { ...publicNotExpired(), ...match } },
    { $sort: { createdAt: -1 } },
    {
      $group: {
        _id: '$owner',
        businessName: { $first: '$businessName' },
        businessType: { $first: '$businessType' },
        location: { $first: '$location' },
        categories: { $addToSet: '$category' },
        stockListings: { $sum: { $cond: [{ $eq: ['$type', 'sell'] }, 1, 0] } },
        buyRequirements: { $sum: { $cond: [{ $eq: ['$type', 'buy'] }, 1, 0] } },
        lastActive: { $max: '$createdAt' },
      },
    },
    { $sort: { lastActive: -1 } },
  ]);
  const users = await User.find({ _id: { $in: rows.map((r) => r._id) } }).select(OWNER_FIELDS + ' createdAt');
  const byId = new Map(users.map((u) => [String(u._id), u]));
  return rows
    .filter((r) => byId.has(String(r._id)))
    .map((r) => {
      const u = byId.get(String(r._id));
      return {
        _id: String(r._id),
        businessName: r.businessName || u.username,
        ownerName: u.username,
        businessType: r.businessType,
        location: r.location || u.location || '',
        categories: r.categories,
        stockListings: r.stockListings,
        buyRequirements: r.buyRequirements,
        lastActive: r.lastActive,
        memberSince: u.createdAt,
        verified: !!u.verified,
      };
    });
}

// GET /api/business/partners?verified=true&limit=
const listPartners = asyncHandler(async (req, res) => {
  const limit = Math.min(Number(req.query.limit) || 10, 30);
  let partners = await buildPartners({});
  if (toBool(req.query.verified)) partners = partners.filter((p) => p.verified);
  // verified businesses first
  partners.sort((a, b) => Number(b.verified) - Number(a.verified));
  return success(res, { message: 'Business partners', data: partners.slice(0, limit) });
});

// GET /api/business/partners/:id — profile; never includes phone number
const getPartner = asyncHandler(async (req, res) => {
  if (!isId(req.params.id)) return error(res, { statusCode: 404, message: 'Business not found' });
  const [partner] = await buildPartners({ owner: new mongoose.Types.ObjectId(req.params.id) });
  if (!partner) return error(res, { statusCode: 404, message: 'Business not found' });
  const docs = await BusinessListing.find({ ...publicNotExpired(), owner: req.params.id })
    .populate('owner', OWNER_FIELDS)
    .sort({ createdAt: -1 })
    .limit(30);
  const savedIds = await savedIdSet(req, docs.map((d) => d._id));
  const listings = docs.map((d) => serializeListing(req, d, { savedIds }));
  return success(res, {
    message: 'Business profile',
    data: {
      ...partner,
      stock: listings.filter((l) => l.type === 'sell'),
      requirements: listings.filter((l) => l.type === 'buy'),
    },
  });
});

// ---------- Enquiries ----------

function serializeEnquiry(req, e, perspective) {
  const o = e.toObject ? e.toObject() : { ...e };
  const listing = o.listing && o.listing._id ? o.listing : null;
  const other = perspective === 'sent' ? o.to : o.from;
  const accepted = o.status === 'accepted';
  return {
    _id: String(o._id),
    status: o.status,
    quantity: o.quantity,
    unit: o.unit,
    offeredPrice: o.offeredPrice,
    message: o.message,
    response: o.response,
    createdAt: o.createdAt,
    updatedAt: o.updatedAt,
    listing: listing
      ? {
          _id: String(listing._id),
          type: listing.type,
          productName: listing.productName,
          quantity: listing.quantity,
          unit: listing.unit,
          location: listing.location,
          status: listing.status,
        }
      : null,
    counterparty:
      other && other._id
        ? {
            _id: String(other._id),
            username: other.username,
            location: other.location || '',
            verified: !!other.verified,
            // Phone number is only shared once the listing owner has accepted the enquiry.
            mobile: accepted ? other.mobile : undefined,
          }
        : null,
  };
}

const ENQUIRY_POPULATE = [
  { path: 'listing', select: 'type productName quantity unit location status' },
  { path: 'from', select: OWNER_FIELDS + ' mobile' },
  { path: 'to', select: OWNER_FIELDS + ' mobile' },
];

// POST /api/business/enquiries { listingId, quantity?, unit?, offeredPrice?, message }
const createEnquiry = asyncHandler(async (req, res) => {
  const { listingId, message } = req.body;
  if (!isId(listingId)) return error(res, { statusCode: 404, message: 'Listing not found' });
  const listing = await BusinessListing.findById(listingId);
  if (!listing || listing.status !== 'active' || listing.expiresAt <= new Date()) {
    return error(res, { statusCode: 404, message: 'Listing is no longer available' });
  }
  if (String(listing.owner) === String(req.user._id)) {
    return error(res, { statusCode: 400, message: 'You cannot send an enquiry on your own listing' });
  }
  const text = (message || '').trim();
  if (text.length < 5) return error(res, { statusCode: 400, message: 'Please write a short message (min 5 characters)' });
  const quantity = toNum(req.body.quantity);
  if (quantity != null && !(quantity > 0)) return error(res, { statusCode: 400, message: 'Quantity must be greater than 0' });
  const offeredPrice = toNum(req.body.offeredPrice);
  if (offeredPrice != null && !(offeredPrice >= 0)) return error(res, { statusCode: 400, message: 'Price is invalid' });

  if (await BusinessEnquiry.exists({ listing: listing._id, from: req.user._id })) {
    return error(res, { statusCode: 409, message: 'You have already sent an enquiry on this listing' });
  }
  const enquiry = await BusinessEnquiry.create({
    listing: listing._id,
    from: req.user._id,
    to: listing.owner,
    quantity,
    unit: C.UNITS.includes(req.body.unit) ? req.body.unit : listing.unit,
    offeredPrice,
    message: text.slice(0, 500),
  });

  // Best-effort push to the listing owner; failures never fail the request.
  try {
    const owner = await User.findById(listing.owner);
    await notifyUser({
      user: owner,
      title: 'New enquiry on your listing',
      body: `${req.user.username} sent an enquiry about ${listing.productName}`,
      type: 'business_enquiry',
      data: { enquiryId: String(enquiry._id), listingId: String(listing._id) },
    });
  } catch (_e) {
    // ignore
  }
  await enquiry.populate(ENQUIRY_POPULATE);
  return success(res, { statusCode: 201, message: 'Enquiry sent', data: serializeEnquiry(req, enquiry, 'sent') });
});

// GET /api/business/enquiries/sent | /received
const listEnquiries = (perspective) =>
  asyncHandler(async (req, res) => {
    const { page, limit, skip } = getPagination(req.query, { defaultLimit: 20 });
    const filter = perspective === 'sent' ? { from: req.user._id } : { to: req.user._id };
    if (req.query.status && C.ENQUIRY_STATUSES.includes(req.query.status)) filter.status = req.query.status;
    const [docs, total] = await Promise.all([
      BusinessEnquiry.find(filter).populate(ENQUIRY_POPULATE).sort({ createdAt: -1 }).skip(skip).limit(limit),
      BusinessEnquiry.countDocuments(filter),
    ]);
    return success(res, {
      message: 'Enquiries fetched',
      data: docs.map((d) => serializeEnquiry(req, d, perspective)),
      pagination: buildPaginationMeta({ page, limit, total }),
    });
  });

// PATCH /api/business/enquiries/:id { status: responded|accepted|closed, response? }
// Receiver: responded / accepted / closed.  Sender: closed only (withdraw).
const updateEnquiry = asyncHandler(async (req, res) => {
  if (!isId(req.params.id)) return error(res, { statusCode: 404, message: 'Enquiry not found' });
  const enquiry = await BusinessEnquiry.findById(req.params.id);
  if (!enquiry) return error(res, { statusCode: 404, message: 'Enquiry not found' });
  const uid = String(req.user._id);
  const isReceiver = String(enquiry.to) === uid;
  const isSender = String(enquiry.from) === uid;
  if (!isReceiver && !isSender) return error(res, { statusCode: 403, message: 'Not allowed' });

  const { status, response } = req.body;
  const allowed = isReceiver ? ['responded', 'accepted', 'closed'] : ['closed'];
  if (!allowed.includes(status)) return error(res, { statusCode: 400, message: `status must be one of: ${allowed.join(', ')}` });
  if (enquiry.status === 'closed') return error(res, { statusCode: 400, message: 'This enquiry is already closed' });

  enquiry.status = status;
  if (isReceiver && typeof response === 'string') enquiry.response = response.trim().slice(0, 500);
  await enquiry.save();

  if (isReceiver && status !== 'closed') {
    try {
      const sender = await User.findById(enquiry.from);
      await notifyUser({
        user: sender,
        title: status === 'accepted' ? 'Your enquiry was accepted' : 'Your enquiry got a response',
        body: 'Open Business Hub to view the reply.',
        type: 'business_enquiry',
        data: { enquiryId: String(enquiry._id) },
      });
    } catch (_e) {
      // ignore
    }
  }
  await enquiry.populate(ENQUIRY_POPULATE);
  return success(res, { message: 'Enquiry updated', data: serializeEnquiry(req, enquiry, isReceiver ? 'received' : 'sent') });
});

// ---------- Admin ----------

// PATCH /api/admin/business/listings/:id { status?, featured?, premium? }
const adminUpdateListing = asyncHandler(async (req, res) => {
  if (!isId(req.params.id)) return error(res, { statusCode: 404, message: 'Listing not found' });
  const doc = await BusinessListing.findById(req.params.id);
  if (!doc) return error(res, { statusCode: 404, message: 'Listing not found' });
  const { status, featured, premium } = req.body;
  if (status !== undefined) {
    if (!C.LISTING_STATUSES.includes(status)) return error(res, { statusCode: 400, message: 'Invalid status' });
    doc.status = status;
  }
  if (featured !== undefined) doc.featured = toBool(featured);
  if (premium !== undefined) doc.premium = toBool(premium);
  await doc.save();
  return success(res, { message: 'Listing updated', data: doc });
});

// GET /api/admin/business/listings?type=&status=&page=
const adminListListings = asyncHandler(async (req, res) => {
  const { page, limit, skip } = getPagination(req.query);
  const filter = {};
  if (req.query.type && C.LISTING_TYPES.includes(req.query.type)) filter.type = req.query.type;
  if (req.query.status && C.LISTING_STATUSES.includes(req.query.status)) filter.status = req.query.status;
  const [docs, total] = await Promise.all([
    BusinessListing.find(filter).populate('owner', OWNER_FIELDS + ' mobile').sort({ createdAt: -1 }).skip(skip).limit(limit),
    BusinessListing.countDocuments(filter),
  ]);
  return success(res, {
    message: 'Listings fetched',
    data: docs,
    pagination: buildPaginationMeta({ page, limit, total }),
  });
});

module.exports = {
  getMeta,
  getStats,
  listListings,
  listMine,
  getListing,
  createListing,
  updateListing,
  setListingStatus,
  deleteListing,
  listSaved,
  saveListing,
  unsaveListing,
  listPartners,
  getPartner,
  createEnquiry,
  listSentEnquiries: listEnquiries('sent'),
  listReceivedEnquiries: listEnquiries('received'),
  updateEnquiry,
  adminUpdateListing,
  adminListListings,
};
