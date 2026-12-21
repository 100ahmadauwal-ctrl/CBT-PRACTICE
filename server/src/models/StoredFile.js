const mongoose = require('mongoose');

/**
 * An uploaded image (school logo, question diagram) kept in the database when Cloudinary is not set up.
 * Hosting disks such as Render's free plan are wiped on every restart, so files saved there disappear;
 * the database keeps them permanently. The id is a random UUID, so addresses cannot be guessed.
 */
const storedFileSchema = new mongoose.Schema(
  {
    _id: { type: String, required: true },
    folder: { type: String, required: true, maxlength: 40 },
    mime: { type: String, required: true },
    size: { type: Number, required: true },
    data: { type: Buffer, required: true, select: false },
  },
  { timestamps: { createdAt: true, updatedAt: false } }
);

module.exports = mongoose.model('StoredFile', storedFileSchema);
