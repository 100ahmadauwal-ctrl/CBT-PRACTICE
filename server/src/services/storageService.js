const fs = require('fs/promises');
const fsSync = require('fs');
const path = require('path');
const crypto = require('crypto');
const cloudinary = require('cloudinary').v2;
const config = require('../config/env');
const StoredFile = require('../models/StoredFile');

const UPLOAD_DIR = path.resolve(__dirname, '../../uploads');
const EXT = { 'image/jpeg': '.jpg', 'image/png': '.png', 'image/webp': '.webp', 'image/gif': '.gif' };

if (config.cloudinary.enabled) {
  cloudinary.config({
    cloud_name: config.cloudinary.cloudName,
    api_key: config.cloudinary.apiKey,
    api_secret: config.cloudinary.apiSecret,
    secure: true,
  });
}

/** Serves an image stored in the database. The content of an id never changes, so browsers may keep it for a year. */
async function serveStoredFile(req, res, next) {
  try {
    const file = await StoredFile.findById(String(req.params.id)).select('+data mime').lean();
    if (!file) return res.status(404).json({ message: 'This image was not found.' });
    res.set({
      'Content-Type': file.mime,
      'Cache-Control': 'public, max-age=31536000, immutable',
      'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': "default-src 'none'",
    });
    return res.send(file.data.buffer ? Buffer.from(file.data.buffer) : file.data);
  } catch (err) {
    return next(err);
  }
}

/**
 * Stores an uploaded image. Uses Cloudinary when configured, otherwise the database (permanent:
 * hosting disks such as Render's free plan are wiped on restart). Served at /api/files/:id.
 * @returns {Promise<{url: string, publicId: string}>}
 */
async function uploadImage(file, folder = 'misc') {
  if (config.cloudinary.enabled) {
    const result = await new Promise((resolve, reject) => {
      const stream = cloudinary.uploader.upload_stream(
        { folder: `chalkline/${folder}`, resource_type: 'image', transformation: [{ width: 1400, crop: 'limit', quality: 'auto', fetch_format: 'auto' }] },
        (err, res) => (err ? reject(err) : resolve(res))
      );
      stream.end(file.buffer);
    });
    return { url: result.secure_url, publicId: result.public_id };
  }

  const id = `${crypto.randomUUID()}${EXT[file.mimetype] || ''}`;
  await StoredFile.create({ _id: id, folder, mime: file.mimetype, size: file.buffer.length, data: file.buffer });
  return { url: `/api/files/${id}`, publicId: `db:${id}` };
}

async function deleteImage(publicId) {
  if (!publicId) return;
  try {
    if (publicId.startsWith('db:')) {
      await StoredFile.deleteOne({ _id: publicId.slice(3) });
    } else if (publicId.startsWith('local:')) {
      const rel = publicId.slice(6);
      const full = path.resolve(UPLOAD_DIR, rel);
      if (full.startsWith(UPLOAD_DIR)) await fs.unlink(full);
    } else if (config.cloudinary.enabled) {
      await cloudinary.uploader.destroy(publicId);
    }
  } catch (err) {
    // The file may already be gone; nothing else to do.
  }
}

/**
 * The image as stored, or null when it was saved on the server disk and is gone (hosting disks
 * such as Render's free plan are wiped on restart). Screens then show their usual fallback.
 */
function liveImage(img) {
  if (!img?.url) return null;
  if (img.publicId?.startsWith('local:')) {
    const full = path.resolve(UPLOAD_DIR, img.publicId.slice(6));
    if (!full.startsWith(UPLOAD_DIR) || !fsSync.existsSync(full)) return null;
  }
  return img;
}

module.exports = { uploadImage, deleteImage, serveStoredFile, liveImage, UPLOAD_DIR };
