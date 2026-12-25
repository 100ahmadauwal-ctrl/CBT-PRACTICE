const { buildRemarks, gradeOf } = require('../src/services/remarkService');

test('grades each subject score out of 100', () => {
  expect([100, 70, 69, 60, 55, 40, 39, 0].map(gradeOf)).toEqual(['Excellent', 'Excellent', 'Very good', 'Very good', 'Good', 'Fair', 'Weak', 'Weak']);
});

test('lists weak subjects first, each with its weakest topics', () => {
  const subjects = [
    { id: 'eng', name: 'Use of English', score: 80 },
    { id: 'mth', name: 'Mathematics', score: 35 },
    { id: 'chm', name: 'Chemistry', score: 55 },
  ];
  const topics = [
    { subjectId: 'eng', name: 'Comprehension', correct: 9, total: 10 },
    { subjectId: 'mth', name: 'Calculus', correct: 0, total: 4 },
    { subjectId: 'mth', name: 'Statistics', correct: 1, total: 8 },
    { subjectId: 'mth', name: 'Algebra', correct: 1, total: 8 },
    { subjectId: 'mth', name: 'Geometry', correct: 2, total: 6 },
    { subjectId: 'mth', name: 'Sets', correct: 5, total: 6 },
    { subjectId: 'chm', name: 'Gas laws', correct: 6, total: 9 },
  ];
  const r = buildRemarks({ subjects, topics, unanswered: 1 });
  expect(r.average).toBe(57);
  expect(r.overall).toMatch(/^Good result/);
  expect(r.strongest.name).toBe('Use of English');
  expect(r.tips).toEqual(['You left 1 question unanswered. There is no penalty for a wrong answer, so attempt every question.']);
  // English (80) has no weak topic, so it is not listed; Chemistry is below 70 with no weak topic
  expect(r.improve.map((s) => s.name)).toEqual(['Mathematics', 'Chemistry']);
  // At most three topics, weakest first; equal rates put the topic with more questions first
  expect(r.improve[0].topics.map((t) => t.name)).toEqual(['Calculus', 'Algebra', 'Statistics']);
  expect(r.improve[1]).toMatchObject({ topics: [], hasTopics: true });
});

test('a strong result with no weak topic has nothing to improve', () => {
  const r = buildRemarks({
    subjects: [{ id: 'eng', name: 'Use of English', score: 90 }],
    topics: [{ subjectId: 'eng', name: 'Comprehension', correct: 9, total: 10 }],
  });
  expect(r.overall).toMatch(/^Excellent/);
  expect(r.improve).toEqual([]);
  expect(r.tips).toEqual([]);
});
