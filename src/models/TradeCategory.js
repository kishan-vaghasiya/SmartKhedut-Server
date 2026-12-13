const mongoose = require('mongoose');

// "Type" dropdown shown in the app's New Product form (Trade tab).
const tradeCategorySchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true }, // Gujarati label, e.g. શાકભાજી
    nameEn: { type: String, required: true, trim: true }, // Vegetables
    nameHi: { type: String, default: '', trim: true }, // सब्जियां (optional, falls back to nameEn)
    namePa: { type: String, default: '', trim: true }, // ਸਬਜ਼ੀਆਂ (optional, falls back to nameHi/nameEn)
    nameMr: { type: String, default: '', trim: true }, // भाजीपाला (optional, falls back to nameHi/nameEn)
    slug: { type: String, required: true, unique: true, lowercase: true, trim: true }, // vegetables
    icon: { type: String, default: '🌾' }, // emoji fallback
    // Picture icon: built-in (/category-icons/trade/grains.jpg) or admin upload
    // (/uploads/category-icons/xyz.png). Empty => app uses its bundled picture.
    iconImage: { type: String, default: '', trim: true },
    active: { type: Boolean, default: true },
  },
  { timestamps: true },
);

module.exports = mongoose.model('TradeCategory', tradeCategorySchema);