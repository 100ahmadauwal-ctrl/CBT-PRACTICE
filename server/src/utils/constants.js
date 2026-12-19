module.exports = {
  ROLES: Object.freeze({ ADMIN: 'admin', STAFF: 'staff', STUDENT: 'student' }),
  OPTION_KEYS: Object.freeze(['A', 'B', 'C', 'D']),
  DIFFICULTIES: Object.freeze(['easy', 'medium', 'hard']),
  QUESTION_STATUSES: Object.freeze(['pending', 'approved', 'rejected']),
  SUBJECTS_PER_STUDENT: 4,
  // Answers that arrive this long after the timer ends are still accepted (network delay)
  SAVE_GRACE_MS: 15000,
  // Malpractice events a student's browser reports; each one counts as a warning
  VIOLATION_TYPES: Object.freeze([
    'tab_hidden', 'fullscreen_exit', 'window_blur', 'copy_attempt', 'paste_attempt',
    'print_attempt', 'screenshot_key', 'devtools',
  ]),
  // Default number of warnings after which an exam is submitted automatically (0 = never)
  DEFAULT_MAX_VIOLATIONS: 5,
  MAX_IMPORT_ROWS: 2000,
  // JAMB UTME format: 60 Use of English questions, 40 for every other subject,
  // each subject scored out of 100 (400 for four subjects), 2 hours for 180 questions.
  JAMB: Object.freeze({ ENGLISH_QUESTIONS: 60, OTHER_QUESTIONS: 40, SECONDS_PER_QUESTION: 40 }),
  // An exam may be published with an opening time this far in the past (clock differences, slow form)
  START_GRACE_MS: 5 * 60 * 1000,
};

/** Questions a subject has in a JAMB-format exam: 60 for Use of English (the compulsory subject), 40 otherwise. */
module.exports.jambQuestionCount = (subject) =>
  subject && (subject.isCompulsory || String(subject.code || "").toUpperCase() === "ENG")
    ? module.exports.JAMB.ENGLISH_QUESTIONS
    : module.exports.JAMB.OTHER_QUESTIONS;
