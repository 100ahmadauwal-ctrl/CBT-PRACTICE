/**
 * Cached reads of data that almost every page needs. See caches.js and memoryCache.js.
 */
const mongoose = require('mongoose');
const User = require('../models/User');
const Subject = require('../models/Subject');
const Class = require('../models/Class');
const Topic = require('../models/Topic');
const Question = require('../models/Question');
const caches = require('./caches');
const { idOf } = require('../utils/time');

const AUTH_FIELDS = '+tokenVersion +activeSessionId';

/** The user for the auth check (a shared read-only document: never modify or save it). */
function getAuthUser(id) {
  return caches.users.wrap(String(id), () => User.findById(id).select(AUTH_FIELDS));
}

const tableLoader = (Model, select) => async () => {
  const docs = await Model.find().select(select).lean();
  return new Map(docs.map((d) => [String(d._id), d]));
};

/** id -> record for the whole table. An unknown id reloads it (the record may be brand new). */
async function getMap(cache, loader, ids = []) {
  let map = await cache.wrap('all', loader);
  const unknown = ids.some((id) => id && mongoose.isValidObjectId(idOf(id)) && !map.has(idOf(id)));
  // At most one reload every few seconds, so ids of deleted records cannot keep forcing reloads
  if (unknown && Date.now() - (cache.reloadedAt || 0) > 5000) {
    cache.reloadedAt = Date.now();
    cache.clear();
    map = await cache.wrap('all', loader);
  }
  return map;
}

const loadSubjects = tableLoader(Subject, '-__v');
const loadClasses = tableLoader(Class, 'name');
const loadTopics = tableLoader(Topic, 'name subject');

const subjectMap = (ids) => getMap(caches.subjects, loadSubjects, ids);
const classMap = (ids) => getMap(caches.classes, loadClasses, ids);
const topicMap = (ids) => getMap(caches.topics, loadTopics, ids);

/** Subjects for these ids, in the same order, as { _id, name, code, isCompulsory }. Unknown ids are skipped. */
async function subjectsByIds(ids, fields = ['name', 'code', 'isCompulsory']) {
  const map = await subjectMap(ids);
  return ids
    .map((id) => map.get(idOf(id)))
    .filter(Boolean)
    .map((s) => Object.fromEntries([['_id', s._id], ...fields.map((f) => [f, s[f]])]));
}

/** { _id, name } for a class id, or null. */
async function classRef(id) {
  if (!id) return null;
  const map = await classMap([id]);
  const c = map.get(idOf(id));
  return c ? { _id: c._id, name: c.name } : null;
}

/**
 * Same as populate('subjects.subject', 'name code') on lean exams, from the cached table.
 * Changes the exams in place and returns them.
 */
async function withSubjectNames(exams) {
  const list = Array.isArray(exams) ? exams : [exams];
  const ids = list.flatMap((e) => (e.subjects || []).map((s) => s.subject));
  const map = await subjectMap(ids);
  list.forEach((e) =>
    (e.subjects || []).forEach((s) => {
      const doc = map.get(idOf(s.subject));
      s.subject = doc ? { _id: doc._id, name: doc.name, code: doc.code } : null;
    })
  );
  return exams;
}

/* ----------------------------- Questions ----------------------------- */

const QUESTION_FIELDS = 'text options image subject topic year status examOnly +correctAnswer +explanation';
const QUESTION_PROJECTION = Object.fromEntries(QUESTION_FIELDS.split(' ').map((f) => [f.replace('+', ''), 1]));
const pendingQuestions = new Map(); // id -> promise of a batch load

/**
 * id -> question (with its key and explanation) for the given ids.
 * Questions found in the cache are not read again; the rest come in one query, and
 * requests that arrive together for the same questions share it.
 */
async function getQuestions(ids) {
  const out = new Map();
  const missing = [];
  const waits = [];
  for (const raw of ids) {
    const id = idOf(raw);
    if (out.has(id)) continue;
    const hit = caches.questions.get(id);
    if (hit !== undefined) out.set(id, hit);
    else if (pendingQuestions.has(id)) waits.push(pendingQuestions.get(id).then((m) => m.has(id) && out.set(id, m.get(id))));
    else missing.push(id);
  }
  if (missing.length) {
    const version = caches.questions.version;
    const batch = Question.find({ _id: { $in: missing } })
      .select(QUESTION_FIELDS)
      .lean()
      .then((docs) => {
        const m = new Map(docs.map((d) => [String(d._id), d]));
        if (version === caches.questions.version) m.forEach((d, id) => caches.questions.set(id, d));
        return m;
      })
      .finally(() => missing.forEach((id) => pendingQuestions.get(id) === batch && pendingQuestions.delete(id)));
    missing.forEach((id) => pendingQuestions.set(id, batch));
    waits.push(batch.then((m) => m.forEach((d, id) => out.set(id, d))));
  }
  await Promise.all(waits);
  return out;
}

/**
 * Puts questions read elsewhere (with all of QUESTION_FIELDS) into the cache.
 * `readStarted` is questionsVersion() taken before the read: if a question changed meanwhile, nothing is kept.
 */
function primeQuestions(docs, readStarted) {
  if (readStarted !== caches.questions.version) return;
  docs.forEach((d) => caches.questions.set(String(d._id), d));
}
const questionsVersion = () => caches.questions.version;

module.exports = { primeQuestions, questionsVersion, QUESTION_PROJECTION, getAuthUser, subjectMap, classMap, topicMap, subjectsByIds, classRef, withSubjectNames, getQuestions };
