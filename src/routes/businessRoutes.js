const express = require('express');
const c = require('../controllers/businessController');
const { protectUser, protectAdmin, attachUserIfPresent } = require('../middleware/auth');
const { businessUpload } = require('../middleware/upload');

const router = express.Router();

// ---- Public (optional login adds isOwner / isSaved flags) ----
router.get('/business/meta', c.getMeta);
router.get('/business/stats', c.getStats);
router.get('/business/partners', c.listPartners);
router.get('/business/partners/:id', attachUserIfPresent, c.getPartner);
router.get('/business/listings', attachUserIfPresent, c.listListings);

// ---- App user (protected). Static paths must come before /:id ----
router.get('/business/listings/mine', protectUser, c.listMine);
router.get('/business/listings/:id', attachUserIfPresent, c.getListing);
router.post('/business/listings', protectUser, businessUpload.array('photos'), c.createListing);
router.put('/business/listings/:id', protectUser, businessUpload.array('photos'), c.updateListing);
router.patch('/business/listings/:id/status', protectUser, c.setListingStatus);
router.delete('/business/listings/:id', protectUser, c.deleteListing);

router.get('/business/saved', protectUser, c.listSaved);
router.post('/business/saved', protectUser, c.saveListing);
router.delete('/business/saved/:listingId', protectUser, c.unsaveListing);

router.post('/business/enquiries', protectUser, c.createEnquiry);
router.get('/business/enquiries/sent', protectUser, c.listSentEnquiries);
router.get('/business/enquiries/received', protectUser, c.listReceivedEnquiries);
router.patch('/business/enquiries/:id', protectUser, c.updateEnquiry);

// ---- Admin moderation / monetisation flags ----
router.get('/admin/business/listings', protectAdmin, c.adminListListings);
router.patch('/admin/business/listings/:id', protectAdmin, c.adminUpdateListing);

module.exports = router;
