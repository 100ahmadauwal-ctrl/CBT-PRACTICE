/* eslint-disable no-console, no-await-in-loop */
/**
 * Loads the JAMB Physics past questions (src/seed/physicsBank.js) into the question bank.
 *   npm run import:physics                        -> adds the 39 syllabus topics and any questions not already there
 *   npm run import:physics -- --remove-empty-topics -> also deletes other Physics topics that have no questions
 *
 * Safe to run more than once: a question whose text already exists under Physics is skipped.
 */
const config = require('../config/env');
const { connectDB, disconnectDB } = require('../config/db');
const { Subject, Topic, Question, User, AuditLog } = require('../models');
const bank = require('./physicsBank');

const DIFFICULTY = { e: 'easy', m: 'medium', h: 'hard' };
const KEYS = ['A', 'B', 'C', 'D'];

function check(topic, q, i) {
  const [year, diff, text, options, answer] = q;
  const where = `${topic} #${i + 1}`;
  if (!Number.isInteger(year)) throw new Error(`${where}: bad year`);
  if (!DIFFICULTY[diff]) throw new Error(`${where}: bad difficulty "${diff}"`);
  if (!text || typeof text !== 'string') throw new Error(`${where}: missing text`);
  if (!Array.isArray(options) || options.length !== 4 || options.some((o) => !o)) throw new Error(`${where}: needs 4 options`);
  if (!KEYS.includes(answer)) throw new Error(`${where}: bad answer "${answer}"`);
}

async function importPhysics({ removeEmptyTopics = false } = {}) {
  const subject = await Subject.findOne({ code: 'PHY' });
  if (!subject) throw new Error('There is no subject with code PHY. Add Physics under Subjects first.');
  const admin = await User.findOne({ role: 'admin' }).sort({ createdAt: 1 });
  if (!admin) throw new Error('No admin account found. Run "npm run seed" first.');

  bank.forEach(({ topic, questions }) => questions.forEach((q, i) => check(topic, q, i)));

  const existing = new Set((await Question.find({ subject: subject._id }).select('text').lean()).map((q) => q.text.trim()));
  let added = 0;
  let skipped = 0;
  let topicsCreated = 0;

  for (const { topic: name, questions } of bank) {
    let topic = await Topic.findOne({ subject: subject._id, name }).collation({ locale: 'en', strength: 2 });
    if (!topic) {
      topic = await Topic.create({ subject: subject._id, name });
      topicsCreated += 1;
    }
    const now = new Date();
    const docs = questions
      .filter(([, , text]) => {
        if (existing.has(text.trim())) {
          skipped += 1;
          return false;
        }
        existing.add(text.trim());
        return true;
      })
      .map(([year, diff, text, options, answer, explanation]) => ({
        subject: subject._id,
        topic: topic._id,
        year,
        difficulty: DIFFICULTY[diff],
        text,
        options: { A: options[0], B: options[1], C: options[2], D: options[3] },
        correctAnswer: answer,
        explanation: explanation || '',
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
    const keep = new Set(bank.map((t) => t.topic.toLowerCase()));
    const others = await Topic.find({ subject: subject._id }).lean();
    for (const t of others) {
      if (keep.has(t.name.toLowerCase())) continue;
      if (await Question.exists({ topic: t._id })) continue;
      await Topic.deleteOne({ _id: t._id });
      topicsRemoved += 1;
      console.log(`  Removed empty topic "${t.name}"`);
    }
  }

  const summary = `Imported ${added} JAMB Physics past questions into ${bank.length} topics`;
  if (added || topicsCreated || topicsRemoved) {
    await AuditLog.create({ actor: admin._id, actorName: admin.name, actorRole: 'admin', action: 'question.import', summary });
  }
  console.log(`${summary} (${topicsCreated} topics created, ${skipped} questions already there, ${topicsRemoved} empty topics removed).`);
  return { added, skipped, topicsCreated, topicsRemoved };
}

if (require.main === module) {
  connectDB(config.mongoUri)
    .then(() => importPhysics({ removeEmptyTopics: process.argv.includes('--remove-empty-topics') }))
    .catch((err) => {
      console.error('Import failed:', err.message);
      process.exitCode = 1;
    })
    .finally(() => disconnectDB());
}

module.exports = { importPhysics };
