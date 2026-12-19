module.exports = {
  ROLES: Object.freeze({ ADMIN: 'admin', STAFF: 'staff', STUDENT: 'student' }),
  OPTION_KEYS: Object.freeze(['A', 'B', 'C', 'D']),
  DIFFICULTIES: Object.freeze(['easy', 'medium', 'hard']),
  QUESTION_STATUSES: Object.freeze(['pending', 'approved', 'rejected']),
  SUBJECTS_PER_STUDENT: 4,
  // Answers that arrive this long after the timer ends are still accepted (network delay)
  SAVE_GRACE_MS: 15000,
  VIOLATION_TYPES: Object.freeze(['tab_hidden', 'fullscreen_exit', 'window_blur', 'copy_attempt']),
  MAX_IMPORT_ROWS: 2000,
};
