/**
 * The cache instances, kept apart from the models so the models can register their
 * change hooks here without a circular require. Loaders live in refData.js.
 */
const { TtlCache } = require('./memoryCache');

const MIN = 60 * 1000;

module.exports = {
  // Signed-in user, checked on every request. Short TTL: sign-outs, suspensions and
  // new logins made through this server clear it at once.
  users: new TtlCache({ ttlMs: 20 * 1000, max: 20000 }),
  // Each student's subject ids (changed only by an admin)
  combos: new TtlCache({ ttlMs: 5 * MIN, max: 20000 }),
  // Small reference tables (one entry each: the whole table as a map)
  subjects: new TtlCache({ ttlMs: 10 * MIN, max: 1 }),
  classes: new TtlCache({ ttlMs: 10 * MIN, max: 1 }),
  topics: new TtlCache({ ttlMs: 10 * MIN, max: 1 }),
  // Question content and keys by id (server memory only; keys are never sent to students)
  questions: new TtlCache({ ttlMs: 15 * MIN, max: 10000 }),
  // Practice counts per subject (topics, years, total)
  practiceStats: new TtlCache({ ttlMs: 10 * MIN, max: 500 }),
};
