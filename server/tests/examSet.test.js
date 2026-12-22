const { startDb, stopDb, clearDb, createUser, models } = require('./helpers');
const { importExamSet, loadSet, answerSpread, moveAnswer } = require('../src/seed/importExamSet');

const { Subject, Topic, Question, QuestionBank } = models;

beforeAll(startDb);
afterAll(stopDb);
beforeEach(clearDb);

const set = loadSet('week1-art-social');

async function setup({ skipTopic } = {}) {
  await createUser({ name: 'Admin', regNumber: 'ADMIN', role: 'admin' });
  for (const { code, questions } of set.subjects) {
    const subject = await Subject.create({ name: code, code });
    const names = [...new Set(questions.map((q) => q[0]))].filter((n) => n !== skipTopic);
    await Topic.insertMany(names.map((name) => ({ subject: subject._id, name })));
    // A practice question with the same text must not stop the exam copy being added.
    const [, text, options] = questions[0];
    await Question.create({ subject: subject._id, text, options: { A: options[0], B: options[1], C: options[2], D: options[3] }, correctAnswer: 'A', status: 'approved' });
  }
}

describe('exam question sets', () => {
  test('answer spread is even and stable, and moving an answer keeps the right option', () => {
    const spread = answerSpread(40, 'x|IRS');
    expect(spread).toEqual(answerSpread(40, 'x|IRS'));
    ['A', 'B', 'C', 'D'].forEach((k) => expect(spread.filter((l) => l === k)).toHaveLength(10));
    expect(moveAnswer(['right', 'w1', 'w2', 'w3'], 'A', 'C')).toEqual(['w1', 'w2', 'right', 'w3']);
    expect(moveAnswer(['w1', 'right', 'w2', 'w3'], 'B', 'D')).toEqual(['w1', 'w2', 'w3', 'right']);
  });

  test('imports the week 1 set into its own bank as approved exam questions, once', async () => {
    await setup();
    const first = await importExamSet(set);
    expect(first).toMatchObject({ added: 160, skipped: 0, bankCreated: true });

    const bank = await QuestionBank.findById(first.bankId).lean();
    expect(bank.name).toBe(set.bank);
    const saved = await Question.find({ bank: bank._id }).select('+correctAnswer').populate('subject topic').lean();
    expect(saved).toHaveLength(160);
    expect(saved.every((q) => q.examOnly && q.status === 'approved')).toBe(true);

    for (const { code, balanceAnswers, questions } of set.subjects) {
      const mine = saved.filter((q) => q.subject.code === code);
      expect(mine).toHaveLength(40);
      // The correct option text is the one the source marked correct.
      questions.forEach(([topic, text, options, answer]) => {
        const q = mine.find((m) => m.text === text);
        expect(q.topic.name).toBe(topic);
        expect(q.options[q.correctAnswer]).toBe(options['ABCD'.indexOf(answer)]);
      });
      const counts = ['A', 'B', 'C', 'D'].map((k) => mine.filter((q) => q.correctAnswer === k).length);
      if (balanceAnswers) expect(counts).toEqual([10, 10, 10, 10]);
    }

    const again = await importExamSet(set);
    expect(again).toMatchObject({ added: 0, skipped: 160, bankCreated: false });
    expect(await Question.countDocuments({ bank: bank._id })).toBe(160);
  });

  test('stops before saving anything when a topic is missing', async () => {
    await setup({ skipTopic: 'Economics as a Science' });
    await expect(importExamSet(set)).rejects.toThrow('has no topic named "Economics as a Science"');
    expect(await Question.countDocuments({ examOnly: true })).toBe(0);
    expect(await QuestionBank.countDocuments()).toBe(0);
  });
});

describe('literature 2015-style set', () => {
  test('has 40 well-formed questions on existing Literature topics, answers spread evenly', () => {
    const lit = loadSet('literature-2015-style');
    const [{ code, items }] = require('../src/seed/importExamSet').prepare(lit);
    expect(code).toBe('LIT');
    expect(items).toHaveLength(40);
    const known = new Set(require('../src/seed/banks/literature.json').topics.map((t) => t.name));
    items.forEach((q) => expect(known.has(q.topic)).toBe(true));
    expect(new Set(items.map((q) => q.text)).size).toBe(40);
    ['A', 'B', 'C', 'D'].forEach((k) => expect(items.filter((q) => q.answer === k)).toHaveLength(10));
  });
});
