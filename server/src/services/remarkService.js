/**
 * Remarks printed on a student's result slip: a grade for each subject, an overall comment,
 * and the areas (subjects and topics) the student should work on, worked out from the
 * questions they got right and wrong in each topic.
 */

// Score out of 100 -> grade word
const GRADES = [
  [70, 'Excellent'],
  [60, 'Very good'],
  [50, 'Good'],
  [40, 'Fair'],
  [0, 'Weak'],
];
const gradeOf = (score) => GRADES.find(([min]) => (score || 0) >= min)[1];

const OVERALL = {
  Excellent: 'Excellent result. Keep up the good work and keep practising to stay at this level.',
  'Very good': 'Very good result. More work on the areas below will move you even higher.',
  Good: 'Good result, but there is room to improve. Give extra study time to the areas below.',
  Fair: 'Fair result. You need to work harder, especially on the areas listed below.',
  Weak: 'Weak result. Revise the topics below carefully and practise past questions every day.',
};

// A subject below this score is always listed as an area to improve
const SUBJECT_TARGET = 70;
// A topic is weak when fewer than half of its questions were right
const TOPIC_WEAK = 0.5;
const TOPICS_PER_SUBJECT = 3;

/**
 * subjects: [{ id, name, score, correct, total }]
 * topics: [{ subjectId, name, correct, total }] (questions without a topic are left out)
 * unanswered: number of questions the student left blank
 */
function buildRemarks({ subjects = [], topics = [], unanswered = 0 }) {
  const graded = subjects.map((s) => ({ ...s, grade: gradeOf(s.score) }));
  const average = graded.length ? Math.round(graded.reduce((sum, s) => sum + (s.score || 0), 0) / graded.length) : 0;
  const overall = OVERALL[gradeOf(average)];

  const sorted = [...graded].sort((a, b) => b.score - a.score);
  const best = sorted[0];
  const strongest = best && best.score >= 50 && (graded.length === 1 || best.score > sorted[sorted.length - 1].score) ? best : null;

  const improve = graded
    .map((s) => {
      const own = topics.filter((t) => String(t.subjectId) === String(s.id) && t.total > 0);
      const weak = own
        .map((t) => ({ ...t, rate: t.correct / t.total }))
        .filter((t) => t.rate < TOPIC_WEAK)
        // Weakest first; among equals, the topic with more questions matters more
        .sort((a, b) => a.rate - b.rate || b.total - a.total || a.name.localeCompare(b.name))
        .slice(0, TOPICS_PER_SUBJECT)
        .map(({ name, correct, total }) => ({ name, correct, total }));
      return { name: s.name, score: s.score, grade: s.grade, topics: weak, hasTopics: own.length > 0 };
    })
    .filter((s) => s.score < SUBJECT_TARGET || s.topics.length)
    .sort((a, b) => a.score - b.score);

  const tips = [];
  if (unanswered > 0) {
    tips.push(`You left ${unanswered} question${unanswered === 1 ? '' : 's'} unanswered. There is no penalty for a wrong answer, so attempt every question.`);
  }
  return { average, overall, strongest, subjects: graded, improve, tips };
}

module.exports = { buildRemarks, gradeOf, GRADES };
