function getPagination(query = {}, { defaultLimit = 20, maxLimit = 100 } = {}) {
  const page = Math.max(1, parseInt(query.page, 10) || 1);
  const limit = Math.min(maxLimit, Math.max(1, parseInt(query.limit, 10) || defaultLimit));
  return { page, limit, skip: (page - 1) * limit };
}

function pageResult(items, total, { page, limit }) {
  return { items, total, page, limit, pages: Math.max(1, Math.ceil(total / limit)) };
}

async function paginate(Model, filter, query, { sort = { createdAt: -1 }, populate, select } = {}) {
  const p = getPagination(query);
  let q = Model.find(filter).sort(sort).skip(p.skip).limit(p.limit);
  if (select) q = q.select(select);
  if (populate) [].concat(populate).forEach((pp) => { q = q.populate(pp); });
  const [items, total] = await Promise.all([q.lean(), Model.countDocuments(filter)]);
  return pageResult(items, total, p);
}

const escapeRegex = (s = '') => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const searchRegex = (q) => (q && String(q).trim() ? new RegExp(escapeRegex(String(q).trim()), 'i') : null);

module.exports = { getPagination, pageResult, paginate, escapeRegex, searchRegex };
