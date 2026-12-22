/* eslint-disable no-console, no-await-in-loop */
/**
 * Loads a set of live-exam questions (src/seed/exam-sets/<name>.js) into an exam bank.
 *   npm run import:exam-set -- week1-art-social
 *
 * Set format: { bank, bankDescription?, source?, subjects: [{ code, balanceAnswers?, questions: [
 *   [topicName, text (HTML), [A, B, C, D] (HTML), answer, explanation?] ] }] }
 *
 * Every question is saved approved and exam-only, in the named bank (created if it does not exist).
 * Topics must already exist under the subject: a name that does not match stops the import before anything is saved.
 * balanceAnswers: true moves each correct option to an evenly spread letter, the same on every run.
 * Safe to run more than once: a question already in the bank with the same text and options is skipped.
 */
const path = require('path');
const config = require('../config/env');
const { connectDB, disconnectDB } = require('../config/db');
const { Subject, Topic, Question, QuestionBank, User, AuditLog } = require('../models');
const { OPTION_KEYS } = require('../utils/constants');

const keyOf = (text, options) => [text, ...[...options].sort()].map((s) => String(s).trim()).join('\u0001');

// Small seeded random number generator, so the answer spread is the same on every run.
function seeded(seedText) {
  let h = 2166136261;
  for (const ch of seedText) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
  return () => {
    h = (h + 0x6d2b79f5) | 0;
    let t = Math.imul(h ^ (h >>> 15), 1 | h);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Letters A-D, as evenly as the count allows, in a fixed shuffled order. */
function answerSpread(count, seedText) {
  const letters = Array.from({ length: count }, (_, i) => OPTION_KEYS[i % OPTION_KEYS.length]);
  const rand = seeded(seedText);
  for (let i = letters.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rand() * (i + 1));
    [letters[i], letters[j]] = [letters[j], letters[i]];
  }
  return letters;
}

/** Puts the correct option at `target`; the others keep their order. */
function moveAnswer(options, answer, target) {
  const correct = options[OPTION_KEYS.indexOf(answer)];
  const others = options.filter((_, i) => i !== OPTION_KEYS.indexOf(answer));
  const out = [...others];
  out.splice(OPTION_KEYS.indexOf(target), 0, correct);
  return out;
}

function prepare(set) {
  if (!set || !set.bank || !Array.isArray(set.subjects)) throw new Error('A set needs a bank name and a subjects list.');
  return set.subjects.map(({ code, balanceAnswers, questions }) => {
    if (!code || !Array.isArray(questions)) throw new Error('Each subject needs a code and a questions list.');
    const spread = balanceAnswers ? answerSpread(questions.length, `${set.bank}|${code}`) : null;
    const items = questions.map(([topic, text, options, answer, explanation], i) => {
      const where = `${code} #${i + 1}`;
      if (!topic || !text || text.length > 10000) throw new Error(`${where}: missing topic or text`);
      if (!Array.isArray(options) || options.length !== 4 || options.some((o) => !o || o.length > 2000)) throw new Error(`${where}: needs 4 options`);
      if (new Set(options).size !== 4) throw new Error(`${where}: two options are the same`);
      if (!OPTION_KEYS.includes(answer)) throw new Error(`${where}: bad answer "${answer}"`);
      const finalOptions = spread ? moveAnswer(options, answer, spread[i]) : options;
      return { topic, text, options: finalOptions, answer: spread ? spread[i] : answer, explanation: explanation || '' };
    });
    return { code, items };
  });
}

async function importExamSet(set) {
  const subjects = prepare(set);
  const admin = await User.findOne({ role: 'admin' }).sort({ createdAt: 1 });
  if (!admin) throw new Error('No admin account found. Run "npm run seed" first.');

  // Check every subject and topic before saving anything.
  const resolved = [];
  for (const { code, items } of subjects) {
    const subject = await Subject.findOne({ code });
    if (!subject) throw new Error(`There is no subject with code ${code}.`);
    const topics = await Topic.find({ subject: subject._id }).lean();
    const byName = new Map(topics.map((t) => [t.name.trim().toLowerCase(), t._id]));
    const missing = [...new Set(items.map((q) => q.topic))].filter((n) => !byName.has(n.trim().toLowerCase()));
    if (missing.length) throw new Error(`${subject.name} has no topic named ${missing.map((n) => `"${n}"`).join(', ')}.`);
    resolved.push({ subject, items, byName });
  }

  let bank = await QuestionBank.findOne({ name: set.bank }).collation({ locale: 'en', strength: 2 });
  let bankCreated = false;
  if (!bank) {
    bank = await QuestionBank.create({ name: set.bank, description: set.bankDescription || '', createdBy: admin._id });
    bankCreated = true;
  }

  const now = new Date();
  let added = 0;
  let skipped = 0;
  for (const { subject, items, byName } of resolved) {
    const existing = new Set(
      (await Question.find({ subject: subject._id, bank: bank._id }).select('text options').lean())
        .map((q) => keyOf(q.text, OPTION_KEYS.map((k) => (q.options || {})[k]))),
    );
    const docs = [];
    for (const q of items) {
      const key = keyOf(q.text, q.options);
      if (existing.has(key)) {
        skipped += 1;
        continue;
      }
      existing.add(key);
      docs.push({
        subject: subject._id,
        topic: byName.get(q.topic.trim().toLowerCase()),
        difficulty: 'medium',
        text: q.text,
        options: Object.fromEntries(OPTION_KEYS.map((k, i) => [k, q.options[i]])),
        correctAnswer: q.answer,
        explanation: q.explanation,
        examOnly: true,
        bank: bank._id,
        status: 'approved',
        createdBy: admin._id,
        approvedBy: admin._id,
        approvedAt: now,
      });
    }
    if (docs.length) await Question.insertMany(docs);
    added += docs.length;
    const letters = OPTION_KEYS.map((k) => `${k} ${items.filter((q) => q.answer === k).length}`).join(', ');
    console.log(`  ${subject.name}: ${docs.length} added${items.length - docs.length ? `, ${items.length - docs.length} already there` : ''} (answers ${letters})`);
  }

  const summary = `Imported ${added} live-exam questions${set.source ? ` (${set.source})` : ''} into the exam bank "${bank.name}"`;
  if (added || bankCreated) {
    await AuditLog.create({ actor: admin._id, actorName: admin.name, actorRole: 'admin', action: 'question.import', entity: 'QuestionBank', entityId: bank._id, summary: summary.slice(0, 500) });
  }
  console.log(`${summary}${bankCreated ? ' (bank created)' : ''}, ${skipped} already there.`);
  return { added, skipped, bankCreated, bankId: bank._id };
}

function loadSet(name) {
  const file = /[\\/]/.test(name) ? path.resolve(name) : path.join(__dirname, 'exam-sets', `${name}.js`);
  // eslint-disable-next-line global-require, import/no-dynamic-require
  return require(file);
}

if (require.main === module) {
  const name = process.argv.slice(2).find((a) => !a.startsWith('--'));
  if (!name) {
    console.error('Usage: npm run import:exam-set -- <name in src/seed/exam-sets | path/to/set.js>');
    process.exitCode = 1;
  } else {
    connectDB(config.mongoUri)
      .then(() => importExamSet(loadSet(name)))
      .catch((err) => {
        console.error('Import failed:', err.message);
        process.exitCode = 1;
      })
      .finally(() => disconnectDB());
  }
}

module.exports = { importExamSet, loadSet, answerSpread, moveAnswer, prepare };
