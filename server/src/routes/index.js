const express = require('express');
const { requireAuth, requireAuthAllowPasswordChange, authorize } = require('../middleware/auth');
const validate = require('../middleware/validate');
const { authLimiter } = require('../middleware/rateLimit');
const { imageUpload, sheetUpload, captureUpload } = require('../middleware/upload');
const { requireSubscription } = require('../middleware/subscription');
const { idParam, z, objectId, optionalId } = require('../validators/common');

const auth = require('../controllers/authController');
const users = require('../controllers/userController');
const academic = require('../controllers/academicController');
const questions = require('../controllers/questionController');
const exams = require('../controllers/examController');
const student = require('../controllers/studentController');
const practice = require('../controllers/practiceController');
const analytics = require('../controllers/analyticsController');
const leaderboard = require('../controllers/leaderboardController');
const comms = require('../controllers/communicationController');
const admin = require('../controllers/adminController');

const av = require('../validators/authValidators');
const uv = require('../validators/userValidators');
const acv = require('../validators/academicValidators');
const qv = require('../validators/questionValidators');
const ev = require('../validators/examValidators');
const sv = require('../validators/studentValidators');
const mv = require('../validators/miscValidators');

const router = express.Router();
const ADMIN = authorize('admin');
const STAFF_OR_ADMIN = authorize('admin', 'staff');
const STUDENT = authorize('student');
const studentParam = z.object({ studentId: objectId });
const attemptParam = z.object({ attemptId: objectId });

/* Auth */
router.post('/auth/login', authLimiter, validate({ body: av.login }), auth.login);
router.post('/auth/refresh', auth.refresh);
router.post('/auth/logout', auth.logout);
router.get('/auth/me', requireAuthAllowPasswordChange, auth.me);
router.post('/auth/change-password', requireAuthAllowPasswordChange, validate({ body: av.changePassword }), auth.changePassword);
router.post('/auth/forgot-password', authLimiter, validate({ body: av.forgotPassword }), auth.forgotPassword);
router.post('/auth/reset-password', authLimiter, validate({ body: av.resetPassword }), auth.resetPassword);

/* Public school branding for the login page */
router.get('/settings/public', admin.publicSettings);

/* Everything below needs a signed-in user who has changed the default password */
router.use(requireAuth);

/* Settings, audit log */
router.get('/settings', ADMIN, admin.getSettings);
router.patch('/settings', ADMIN, validate({ body: mv.settingsBody }), admin.updateSettings);
router.post('/settings/logo', ADMIN, imageUpload.single('file'), admin.uploadLogo);
router.get('/audit-logs', ADMIN, validate({ query: mv.auditQuery }), admin.auditLogs);

/* Profile */
router.patch('/profile', validate({ body: uv.profileUpdate }), admin.updateProfile);
router.post('/profile/avatar', imageUpload.single('file'), admin.uploadAvatar);

/* Users (admin) */
router.get('/users', ADMIN, validate({ query: uv.listUsers }), users.list);
router.get('/users/import/template', ADMIN, users.importTemplate);
router.post('/users/import', ADMIN, sheetUpload.single('file'), validate({ body: uv.importUsers }), users.importUsers);
router.post('/users', ADMIN, validate({ body: uv.createUser }), users.create);
router.get('/users/:id', ADMIN, validate({ params: idParam }), users.get);
router.patch('/users/:id', ADMIN, validate({ params: idParam, body: uv.updateUser }), users.update);
router.post('/users/:id/suspend', ADMIN, validate({ params: idParam }), users.suspend);
router.post('/users/:id/reactivate', ADMIN, validate({ params: idParam }), users.reactivate);
router.post('/users/:id/reset-password', ADMIN, validate({ params: idParam, body: uv.resetUserPassword }), users.resetPassword);
router.delete('/users/:id', ADMIN, validate({ params: idParam }), users.remove);

/* Classes */
router.get('/classes', STAFF_OR_ADMIN, academic.listClasses);
router.post('/classes', ADMIN, validate({ body: acv.classBody }), academic.createClass);
router.patch('/classes/:id', ADMIN, validate({ params: idParam, body: acv.classBody }), academic.updateClass);
router.delete('/classes/:id', ADMIN, validate({ params: idParam }), academic.deleteClass);

/* Subjects and topics */
router.get('/subjects', academic.listSubjects);
router.post('/subjects', ADMIN, validate({ body: acv.subjectBody }), academic.createSubject);
router.patch('/subjects/:id', ADMIN, validate({ params: idParam, body: acv.subjectBody.partial() }), academic.updateSubject);
router.delete('/subjects/:id', ADMIN, validate({ params: idParam }), academic.deleteSubject);
router.get('/topics', validate({ query: acv.topicQuery }), academic.listTopics);
router.post('/topics', STAFF_OR_ADMIN, validate({ body: acv.topicBody }), academic.createTopic);
router.patch('/topics/:id', ADMIN, validate({ params: idParam, body: acv.topicUpdate }), academic.updateTopic);
router.delete('/topics/:id', ADMIN, validate({ params: idParam }), academic.deleteTopic);

/* Subject combinations (admin only) */
router.get('/combinations', ADMIN, validate({ query: acv.combinationQuery }), academic.listCombinations);
router.post('/combinations/bulk', ADMIN, validate({ body: acv.bulkCombination }), academic.bulkSetCombination);
router.put('/combinations/:studentId', ADMIN, validate({ params: studentParam, body: acv.setCombination }), academic.setStudentCombination);
router.get('/combinations/:studentId/history', ADMIN, validate({ params: studentParam }), academic.combinationHistory);

/* Question bank */
router.get('/questions', STAFF_OR_ADMIN, validate({ query: qv.listQuestions }), questions.list);
router.get('/questions/counts', STAFF_OR_ADMIN, questions.counts);
router.get('/questions/import/template', STAFF_OR_ADMIN, questions.importTemplate);
router.post('/questions/import', STAFF_OR_ADMIN, sheetUpload.single('file'), questions.importQuestions);
router.post('/questions/image', STAFF_OR_ADMIN, imageUpload.single('file'), questions.uploadImage);
router.post('/questions/bulk-approve', ADMIN, validate({ body: qv.bulkIds }), questions.bulkApprove);
router.post('/questions/bulk-bank', ADMIN, validate({ body: qv.bulkBank }), questions.bulkBank);
router.post('/questions', STAFF_OR_ADMIN, validate({ body: qv.questionBody }), questions.create);
router.get('/questions/:id', STAFF_OR_ADMIN, validate({ params: idParam }), questions.get);
router.put('/questions/:id', STAFF_OR_ADMIN, validate({ params: idParam, body: qv.questionBody.partial() }), questions.update);
router.delete('/questions/:id', STAFF_OR_ADMIN, validate({ params: idParam }), questions.remove);
router.post('/questions/:id/approve', ADMIN, validate({ params: idParam }), questions.approve);
router.post('/questions/:id/reject', ADMIN, validate({ params: idParam, body: qv.rejectQuestion }), questions.reject);

/* Exam banks: named collections of live-exam questions (admin manages, staff can file questions in them) */
router.get('/question-banks', STAFF_OR_ADMIN, questions.listBanks);
router.post('/question-banks', ADMIN, validate({ body: qv.bankBody }), questions.createBank);
router.put('/question-banks/:id', ADMIN, validate({ params: idParam, body: qv.bankBody }), questions.updateBank);
router.delete('/question-banks/:id', ADMIN, validate({ params: idParam }), questions.deleteBank);

/* Exams (admin manages, staff can view their classes' results) */
router.get('/exams', STAFF_OR_ADMIN, validate({ query: ev.listExams }), exams.list);
router.post('/exams', ADMIN, validate({ body: ev.examBody }), exams.create);
router.get('/exams/question-pool', ADMIN, exams.questionPool);
router.get('/exams/:id', STAFF_OR_ADMIN, validate({ params: idParam }), exams.get);
router.put('/exams/:id', ADMIN, validate({ params: idParam, body: ev.examBody }), exams.update);
router.delete('/exams/:id', ADMIN, validate({ params: idParam }), exams.remove);
router.post('/exams/:id/publish', ADMIN, validate({ params: idParam }), exams.publish);
router.post('/exams/:id/unpublish', ADMIN, validate({ params: idParam }), exams.unpublish);
router.post('/exams/:id/close', ADMIN, validate({ params: idParam }), exams.close);
router.get('/exams/:id/monitor', ADMIN, validate({ params: idParam }), exams.monitor);
router.patch('/exams/:id/supervision', ADMIN, validate({ params: idParam, body: ev.supervisionBody }), exams.supervision);
router.patch('/exams/:id/attempts/:attemptId/supervision', ADMIN, validate({ params: ev.attemptParams, body: ev.attemptSupervisionBody }), exams.attemptSupervision);
router.get('/exams/:id/results', STAFF_OR_ADMIN, validate({ params: idParam, query: ev.resultsQuery }), exams.results);
router.get('/exams/:id/results/export', STAFF_OR_ADMIN, validate({ params: idParam, query: ev.resultsQuery }), exams.exportResults);
router.post('/exams/:id/release', ADMIN, validate({ params: idParam, body: ev.releaseBody }), exams.release);
router.post('/exams/:id/unrelease', ADMIN, validate({ params: idParam, body: ev.releaseBody }), exams.unrelease);
router.get('/exams/:id/attempts/:attemptId/slip', STAFF_OR_ADMIN, validate({ params: ev.attemptParams }), exams.resultSlip);
router.delete('/exams/:id/attempts/:attemptId', ADMIN, validate({ params: ev.attemptParams }), exams.resetAttempt);
router.post('/exams/:id/attempts/:attemptId/submit', ADMIN, validate({ params: ev.attemptParams }), exams.forceSubmit);
router.get('/exams/:id/attempts/:attemptId/events', ADMIN, validate({ params: ev.attemptParams }), exams.attemptEvents);
router.get('/exams/:id/attempts/:attemptId/captures', ADMIN, validate({ params: ev.attemptParams }), exams.attemptCaptures);
router.get('/exams/:id/captures/:captureId', ADMIN, validate({ params: z.object({ id: objectId, captureId: objectId }) }), exams.captureFile);

/* Student: set exams and results */
router.get('/student/dashboard', STUDENT, student.dashboard);
router.get('/student/exams', STUDENT, student.listExams);
router.get('/student/exams/:id', STUDENT, validate({ params: idParam }), student.getExam);
router.post('/student/exams/:id/start', STUDENT, validate({ params: idParam, body: sv.examStart }), student.startExam);
router.put('/student/attempts/:attemptId/answers', STUDENT, validate({ params: attemptParam, body: sv.saveAnswers }), student.saveAnswers);
// POST alias so the browser can send a final save with navigator.sendBeacon when the page closes
router.post('/student/attempts/:attemptId/answers', STUDENT, validate({ params: attemptParam, body: sv.saveAnswers }), student.saveAnswers);
router.post(
  '/student/attempts/:attemptId/captures',
  STUDENT,
  captureUpload.single('file'),
  validate({ params: attemptParam, body: sv.examCapture }),
  student.uploadCapture
);
router.get('/student/attempts/:attemptId/rules', STUDENT, validate({ params: attemptParam }), student.attemptRules);
router.post('/student/attempts/:attemptId/events', STUDENT, validate({ params: attemptParam, body: sv.examEvent }), student.logEvent);
router.post('/student/attempts/:attemptId/submit', STUDENT, validate({ params: attemptParam, body: sv.saveAnswers }), student.submitExam);
router.get('/student/results', STUDENT, student.listResults);
router.get('/student/results/:attemptId', STUDENT, validate({ params: attemptParam }), student.getResult);
router.get('/student/results/:attemptId/slip', STUDENT, validate({ params: attemptParam }), student.resultSlip);

/* Student: practice, mock exams, bookmarks */
router.get('/practice/meta', STUDENT, practice.meta);
router.get('/practice/history', STUDENT, validate({ query: sv.historyQuery }), practice.history);
router.post('/practice', STUDENT, requireSubscription, validate({ body: sv.practiceStart }), practice.start);
router.get('/practice/:id', STUDENT, validate({ params: idParam }), practice.get);
router.post('/practice/:id/answer', STUDENT, validate({ params: idParam, body: sv.practiceAnswer }), practice.answer);
router.put('/practice/:id/answers', STUDENT, validate({ params: idParam, body: sv.mockSave }), practice.saveMock);
router.post('/practice/:id/submit', STUDENT, validate({ params: idParam }), practice.submit);
router.get('/practice/:id/review', STUDENT, validate({ params: idParam }), practice.review);
router.get('/bookmarks', STUDENT, practice.listBookmarks);
router.post('/bookmarks', STUDENT, validate({ body: mv.bookmarkBody }), practice.addBookmark);
router.delete('/bookmarks/:id', STUDENT, validate({ params: idParam }), practice.removeBookmark);

/* Analytics */
router.get('/analytics/me', STUDENT, analytics.studentAnalytics);
router.get('/analytics/admin', ADMIN, analytics.adminOverview);
router.get('/analytics/staff', authorize('staff'), analytics.staffOverview);

/* Leaderboards: live exams (one exam, or all combined) and practice. Every signed-in role. */
const boardQuery = z
  .object({
    class: optionalId,
    scope: z.enum(['class', 'school']).optional(),
    page: z.coerce.number().int().min(1).optional(),
    limit: z.coerce.number().int().min(1).max(200).optional(),
  })
  .passthrough();
router.get('/leaderboard/summary', leaderboard.summary);
router.get('/leaderboard/exams', leaderboard.exams);
router.get('/leaderboard/exams/:id', validate({ params: idParam, query: boardQuery }), leaderboard.exam);
router.get('/leaderboard/overall', validate({ query: boardQuery }), leaderboard.overall);
router.get('/leaderboard/practice', validate({ query: boardQuery }), leaderboard.practice);

/* Announcements and notifications */
router.get('/announcements', comms.listAnnouncements);
router.post('/announcements', STAFF_OR_ADMIN, validate({ body: mv.announcementBody }), comms.createAnnouncement);
router.put('/announcements/:id', STAFF_OR_ADMIN, validate({ params: idParam, body: mv.announcementBody }), comms.updateAnnouncement);
router.delete('/announcements/:id', STAFF_OR_ADMIN, validate({ params: idParam }), comms.deleteAnnouncement);
router.get('/notifications', comms.listNotifications);
router.get('/notifications/unread-count', comms.unreadCount);
router.post('/notifications/read-all', comms.markAllRead);
router.post('/notifications/:id/read', validate({ params: idParam }), comms.markRead);

/* Subscriptions */
router.get('/subscriptions/me', STUDENT, admin.mySubscription);
router.post('/subscriptions/redeem', STUDENT, validate({ body: mv.redeemCode }), admin.redeemCode);
router.post('/subscriptions/paystack/initialize', STUDENT, validate({ body: mv.paystackInit }), admin.paystackInitialize);
router.get('/subscriptions/paystack/verify', STUDENT, admin.paystackVerify);
router.get('/subscriptions', ADMIN, admin.listSubscriptions);
router.get('/subscriptions/codes', ADMIN, validate({ query: mv.codesQuery }), admin.listCodes);
router.post('/subscriptions/codes', ADMIN, validate({ body: mv.generateCodes }), admin.generateCodes);

module.exports = router;
