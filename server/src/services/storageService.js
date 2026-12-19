const fs = require('fs/promises');
const path = require('path');
const crypto = require('crypto');
const cloudinary = require('cloudinary').v2;
const config = require('../config/env');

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

/**
 * Stores an uploaded image. Uses Cloudinary when configured, otherwise the local uploads folder.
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

  const dir = path.join(UPLOAD_DIR, folder);
  await fs.mkdir(dir, { recursive: true });
  const name = `${crypto.randomUUID()}${EXT[file.mimetype] || '.img'}`;
  await fs.writeFile(path.join(dir, name), file.buffer);
  return { url: `/uploads/${folder}/${name}`, publicId: `local:${folder}/${name}` };
}

async function deleteImage(publicId) {
  if (!publicId) return;
  try {
    if (publicId.startsWith('local:')) {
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

module.exports = { uploadImage, deleteImage, UPLOAD_DIR };
