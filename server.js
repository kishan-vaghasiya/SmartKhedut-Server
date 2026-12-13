require('dotenv').config();
const express = require('express');
const cors = require('cors');
const morgan = require('morgan');
const path = require('path');
const connectDB = require('./src/config/db');
const { getFirebaseAdmin } = require('./src/config/firebase');
const { startScheduler } = require('./src/jobs/scheduler');
const { applyDefaultCategoryIcons, applyDefaultTradeCategoryIcons } = require('./src/utils/categoryDefaultIcons');
const apiRoutes = require('./src/routes');
const { errorHandler, notFound } = require('./src/middleware/errorHandler');

const app = express();

getFirebaseAdmin(); // logs a clear warning at boot if push notifications aren't configured yet

app.use(cors());
app.use(express.json());
app.use(express.urlencoded({ extended: true }));
if (process.env.NODE_ENV !== 'test') app.use(morgan('dev'));

// Serve uploaded photos: /uploads/trade/xyz.jpg, /uploads/market/xyz.jpg
app.use('/uploads', express.static(path.join(__dirname, 'uploads')));
// Built-in agri marketplace icons (committed in the repo, survive redeploys)
app.use('/category-icons', express.static(path.join(__dirname, 'public', 'category-icons'), { maxAge: '7d' }));

app.get('/', (_req, res) => {
  res.json({ success: true, message: 'SmartKhedut API is running', docs: '/api/health' });
});

app.use('/api', apiRoutes);

app.use(notFound);
app.use(errorHandler);

const PORT = process.env.PORT || 3000;

if (process.env.NODE_ENV !== 'test') {
  connectDB().then(async () => {
    // Fill the picture icon on categories that don't have one yet (idempotent).
    try {
      const n = (await applyDefaultCategoryIcons()) + (await applyDefaultTradeCategoryIcons());
      if (n) console.log(`Default category icons applied to ${n} categories`);
    } catch (e) {
      console.warn('Could not apply default category icons:', e.message);
    }
    startScheduler();
    app.listen(PORT, () => {
      console.log(`Server running on http://localhost:${PORT}`);
    });
  });
}

module.exports = app;