// One-shot: gives every market category that has no picture yet its built-in
// AVSARA icon. Never overwrites an icon the admin already chose.
//
// Usage: npm run seed:icons
require('dotenv').config();
const mongoose = require('mongoose');
const connectDB = require('../config/db');
const { applyDefaultCategoryIcons, applyDefaultTradeCategoryIcons } = require('../utils/categoryDefaultIcons');

(async () => {
  await connectDB();
  const m = await applyDefaultCategoryIcons();
  const t = await applyDefaultTradeCategoryIcons();
  console.log(`Default icons applied: ${m} market categories, ${t} trade categories.`);
  await mongoose.connection.close();
  process.exit(0);
})().catch((err) => {
  console.error('Failed:', err);
  process.exit(1);
});