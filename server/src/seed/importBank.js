/* eslint-disable no-console, no-await-in-loop */
/**
 * Loads a JSON past-question bank (src/seed/banks/<name>.json) into the question bank.
 *   npm run import:bank -- english                        -> JAMB Use of English 2010-2018
 *   npm run import:bank -- biology                        -> JAMB Biology 2010-2018
 *   npm run import:bank -- mathematics                    -> JAMB Mathematics 2010-2018
 *   npm run import:bank -- physics                        -> JAMB Physics 2015-2018 additions (the 2010-2018 set is import:physics)
 *   npm run import:bank -- biology --remove-empty-topics  -> also deletes the subject's other topics that have no questions
 *
 * Bank format: { subject: 'ENG', source, topics: [{ name, questions: [
 *   { year, difficulty, text (HTML), options: { A, B, C, D } (HTML), answer, explanation?, image?, source? } ] }] }
 * An image is a path the web app serves, e.g. /questions/biology/<file>.png (client/public/questions/...).
 *
 * Safe to run more than once: a question whose text and options already exist under the subject is skipped.
 */
const path = require('path');
const config = require('../config/env');
const { connectDB, disconnectDB } = require('../config/db');
const { Subject, Topic, Question, User, AuditLog } = require('../models');
const { OPTION_KEYS, DIFFICULTIES } = require('../utils/constants');

const BANKS = { english: 'english.json', biology: 'biology.json', chemistry: 'chemistry.json', mathematics: 'mathematics.json', government: 'government.json', economics: 'economics.json', literature: 'literature.json', irs: 'irs.json', physics: 'physics.json' };

const keyOf = (text, options) => [text, ...OPTION_KEYS.map((k) => options[k])].map((s) => String(s).trim()).join('\u0001');

function check(bank) {
  if (!bank || typeof bank.subject !== 'string' || !Array.isArray(bank.topics)) throw new Error('Bank needs a subject code and a topics list.');
  bank.topics.forEach((topic) => {
    if (!topic.name || !Array.isArray(topic.questions)) throw new Error('Each topic needs a name and a questions list.');
    topic.questions.forEach((q, i) => {
      const where = `${topic.name} #${i + 1}${q.source ? ` (${q.source})` : ''}`;
      if (!Number.isInteger(q.year)) throw new Error(`${where}: bad year`);
      if (!DIFFICULTIES.includes(q.difficulty)) throw new Error(`${where}: bad difficulty "${q.difficulty}"`);
      if (!q.text || typeof q.text !== 'string' || q.text.length > 10000) throw new Error(`${where}: missing or too long text`);
      if (!q.options || OPTION_KEYS.some((k) => !q.options[k] || q.options[k].length > 2000)) throw new Error(`${where}: needs 4 options`);
      if (!OPTION_KEYS.includes(q.answer)) throw new Error(`${where}: bad answer "${q.answer}"`);
      if (q.image && !/^\/questions\/[\w/.-]+$/.test(q.image)) throw new Error(`${where}: bad image path`);
    });
  });
}

function loadBank(name) {
  const file = BANKS[name] ? path.join(__dirname, 'banks', BANKS[name]) : path.resolve(name);
  // eslint-disable-next-line global-require, import/no-dynamic-require
  return require(file);
}

async function importBank(bank, { removeEmptyTopics = false } = {}) {
  check(bank);
  const subject = await Subject.findOne({ code: bank.subject });
  if (!subject) throw new Error(`There is no subject with code ${bank.subject}. Add it under Subjects first.`);
  const admin = await User.findOne({ role: 'admin' }).sort({ createdAt: 1 });
  if (!admin) throw new Error('No admin account found. Run "npm run seed" first.');

  const existing = new Set((await Question.find({ subject: subject._id }).select('text options').lean()).map((q) => keyOf(q.text, q.options || {})));
  let added = 0;
  let skipped = 0;
  let topicsCreated = 0;

  for (const { name, questions } of bank.topics) {
    let topic = await Topic.findOne({ subject: subject._id, name }).collation({ locale: 'en', strength: 2 });
    if (!topic) {
      topic = await Topic.create({ subject: subject._id, name });
      topicsCreated += 1;
    }
    const now = new Date();
    const docs = questions
      .filter((q) => {
        const key = keyOf(q.text, q.options);
        if (existing.has(key)) {
          skipped += 1;
          return false;
        }
        existing.add(key);
        return true;
      })
      .map((q) => ({
        subject: subject._id,
        topic: topic._id,
        year: q.year,
        difficulty: q.difficulty,
        text: q.text,
        options: { A: q.options.A, B: q.options.B, C: q.options.C, D: q.options.D },
        correctAnswer: q.answer,
        explanation: q.explanation || '',
        ...(q.image ? { image: { url: q.image } } : {}),
        status: 'approved',
        createdBy: admin._id,
        approvedBy: admin._id,
        approvedAt: now,
      }));
    if (docs.length) await Question.insertMany(docs);
    added += docs.length;
    console.log(`  ${name}: ${docs.length} added${questions.length - docs.length ? `, ${questions.length - docs.length} already there` : ''}`);
  }

  let topicsRemoved = 0;
  if (removeEmptyTopics) {
    const keep = new Set(bank.topics.map((t) => t.name.toLowerCase()));
    const others = await Topic.find({ subject: subject._id }).lean();
    for (const t of others) {
      if (keep.has(t.name.toLowerCase())) continue;
      if (await Question.exists({ topic: t._id })) continue;
      await Topic.deleteOne({ _id: t._id });
      topicsRemoved += 1;
      console.log(`  Removed empty topic "${t.name}"`);
    }
  }

  const summary = `Imported ${added} ${bank.source || `${subject.name} past questions`} into ${bank.topics.length} ${subject.name} topics`;
  if (added || topicsCreated || topicsRemoved) {
    await AuditLog.create({ actor: admin._id, actorName: admin.name, actorRole: 'admin', action: 'question.import', entity: 'Subject', entityId: subject._id, summary: summary.slice(0, 500) });
  }
  console.log(`${summary} (${topicsCreated} topics created, ${skipped} questions already there, ${topicsRemoved} empty topics removed).`);
  return { added, skipped, topicsCreated, topicsRemoved };
}

if (require.main === module) {
  const name = process.argv.slice(2).find((a) => !a.startsWith('--'));
  if (!name) {
    console.error(`Usage: npm run import:bank -- <${Object.keys(BANKS).join('|')}|path/to/bank.json> [--remove-empty-topics]`);
    process.exitCode = 1;
  } else {
    connectDB(config.mongoUri)
      .then(() => importBank(loadBank(name), { removeEmptyTopics: process.argv.includes('--remove-empty-topics') }))
      .catch((err) => {
        console.error('Import failed:', err.message);
        process.exitCode = 1;
      })
      .finally(() => disconnectDB());
  }
}

module.exports = { importBank, loadBank };
