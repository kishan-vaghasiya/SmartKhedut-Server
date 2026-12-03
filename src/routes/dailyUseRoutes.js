const express = require('express');
const { protectUser } = require('../middleware/auth');
const { getPreferences, updatePreferences, sendTestDigest } = require('../controllers/preferenceController');
const { runJob } = require('../controllers/cronController');

const router = express.Router();

// App user
router.get('/user/preferences', protectUser, getPreferences);
router.put('/user/preferences', protectUser, updatePreferences);
router.post('/user/digest/test', protectUser, sendTestDigest);

// External scheduler
router.post('/internal/cron/:job', runJob);

module.exports = router;
