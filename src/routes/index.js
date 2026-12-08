const express = require('express');
const authRoutes = require('./authRoutes');
const tradeRoutes = require('./tradeRoutes');
const marketRoutes = require('./marketRoutes');
const schemeRoutes = require('./schemeRoutes');
const adminRoutes = require('./adminRoutes');
const notificationRoutes = require('./notificationRoutes');
const newsRoutes = require('./newsRoutes');
const mandiRoutes = require('./mandiRoutes');
const appRatingRoutes = require('./appRatingRoutes');
const dailyUseRoutes = require('./dailyUseRoutes');
const savedPostRoutes = require('./savedPostRoutes');
const contactRequestRoutes = require('./contactRequestRoutes');
const businessRoutes = require('./businessRoutes');

const router = express.Router();

router.use(authRoutes);
router.use(tradeRoutes);
router.use(marketRoutes);
router.use(schemeRoutes);
router.use(adminRoutes);
router.use(notificationRoutes);
router.use(newsRoutes);
router.use(mandiRoutes);
router.use('/v1', appRatingRoutes);
router.use('/v1', contactRequestRoutes);
router.use(dailyUseRoutes);
router.use(savedPostRoutes);
router.use(businessRoutes);

router.get('/health', (_req, res) => res.json({ success: true, message: 'API is healthy' }));

module.exports = router;