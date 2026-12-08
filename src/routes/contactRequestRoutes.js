const express = require('express');
const {
  submitContactRequest,
  adminListContactRequests,
  adminUpdateContactRequest,
} = require('../controllers/contactRequestController');
const { optionalUser, protectAdmin } = require('../middleware/auth');

const router = express.Router();

router.post('/contact-requests', optionalUser, submitContactRequest);
router.get('/admin/contact-requests', protectAdmin, adminListContactRequests);
router.patch('/admin/contact-requests/:id', protectAdmin, adminUpdateContactRequest);

module.exports = router;
