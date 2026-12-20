/**
 * Small in-process caches for data that is read on almost every request but rarely changes
 * (the signed-in user, subjects, classes, topics, question text). Each cache is cleared by
 * model hooks when the data changes in this process (see watchModel), and entries also expire
 * after a short time, so a change made elsewhere (another server, a script) shows within the TTL.
 *
 * Calls for the same key that arrive together share one database query, which matters when
 * hundreds of students start the same exam at the same moment.
 */
const caches = new Set();

class TtlCache {
  constructor({ ttlMs, max = 10000 }) {
    this.ttlMs = ttlMs;
    this.max = max;
    this.map = new Map();
    this.pending = new Map();
    // generation: bumped when everything is cleared (loads under way are then not stored).
    // version: bumped on any removal, for callers that fill the cache themselves (see refData).
    this.generation = 0;
    this.version = 0;
    caches.add(this);
  }

  get(key) {
    const hit = this.map.get(key);
    if (!hit) return undefined;
    if (hit.expires < Date.now()) {
      this.map.delete(key);
      return undefined;
    }
    return hit.value;
  }

  set(key, value) {
    if (this.map.size >= this.max) {
      // Drop the oldest tenth (Map keeps insertion order)
      const drop = Math.ceil(this.max / 10);
      for (const k of this.map.keys()) {
        this.map.delete(k);
        if (this.map.size <= this.max - drop) break;
      }
    }
    this.map.set(key, { value, expires: Date.now() + this.ttlMs });
  }

  delete(key) {
    this.map.delete(key);
    this.pending.delete(key);
    this.version += 1;
  }

  clear() {
    this.map.clear();
    this.pending.clear();
    this.generation += 1;
    this.version += 1;
  }

  /** Cached value, or the loader's result (one query for callers that arrive together). */
  async wrap(key, loader) {
    const hit = this.get(key);
    if (hit !== undefined) return hit;
    if (this.pending.has(key)) return this.pending.get(key);
    const generation = this.generation;
    const promise = (async () => {
      try {
        const value = await loader();
        // Not stored if the cache was cleared while loading (the value may be stale)
        if (generation === this.generation && this.pending.get(key) === promise) this.set(key, value);
        return value;
      } finally {
        if (this.pending.get(key) === promise) this.pending.delete(key);
      }
    })();
    this.pending.set(key, promise);
    return promise;
  }
}

/** Empties every cache (tests, and after bulk changes). */
function clearAllCaches() {
  caches.forEach((c) => c.clear());
}

const QUERY_HOOKS = ['updateOne', 'updateMany', 'findOneAndUpdate', 'findOneAndDelete', 'findOneAndReplace', 'replaceOne', 'deleteOne', 'deleteMany'];

/**
 * Calls onChange(id) after any write to the model: the document id when it is known,
 * or null when many documents may have changed (the caller should then clear everything).
 */
function watchModel(schema, onChange) {
  const idFromFilter = (query) => {
    const id = query.getFilter?.()._id;
    return id && (typeof id === 'string' || id._bsontype === 'ObjectId' || id._bsontype === 'ObjectID') ? String(id) : null;
  };
  schema.post('save', (doc) => onChange(String(doc._id)));
  schema.post('insertMany', () => onChange(null));
  schema.post('deleteOne', { document: true, query: false }, (doc) => onChange(String(doc._id)));
  QUERY_HOOKS.forEach((hook) => {
    schema.post(hook, { document: false, query: true }, function after() {
      const multi = hook === 'updateMany' || hook === 'deleteMany';
      onChange(multi ? null : idFromFilter(this));
    });
  });
  schema.post('bulkWrite', () => onChange(null));
}

module.exports = { TtlCache, clearAllCaches, watchModel };
