const { liveImage } = require('./storageService');
const Setting = require('../models/Setting');

let cache = null;
let cachedAt = 0;
const TTL_MS = 30 * 1000;

async function getSettings() {
  if (cache && Date.now() - cachedAt < TTL_MS) return cache;
  let doc = await Setting.findOne({ key: 'global' }).lean();
  if (!doc) {
    try {
      doc = (await Setting.create({ key: 'global' })).toObject();
    } catch (err) {
      if (err.code !== 11000) throw err;
      doc = await Setting.findOne({ key: 'global' }).lean();
    }
  }
  cache = doc;
  cachedAt = Date.now();
  return doc;
}

function clearSettingsCache() {
  cache = null;
  cachedAt = 0;
}

function publicSettings(s) {
  return {
    schoolName: s.schoolName,
    schoolShortName: s.schoolShortName,
    motto: s.motto,
    address: s.address,
    logoUrl: liveImage(s.logo)?.url || null,
    requireSubscription: s.requireSubscription,
  };
}

module.exports = { getSettings, clearSettingsCache, publicSettings };
