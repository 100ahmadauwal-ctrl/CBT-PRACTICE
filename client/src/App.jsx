import { lazy, Suspense, useEffect } from 'react';
import { Routes, Route } from 'react-router-dom';
import { api } from './lib/api';
import { useAuth } from './store/auth';
import { AppLayout } from './layouts/AppLayout';
import { AuthLayout } from './layouts/AuthLayout';
import { RequireAuth, GuestOnly, HomeRedirect, FullPageLoader } from './routes/guards';
import { Toaster } from './components/ui';

// Pages load on demand so the first visit stays small on slow connections
const Login = lazy(() => import('./pages/auth/Login'));
const ForgotPassword = lazy(() => import('./pages/auth/ForgotPassword'));
const ResetPassword = lazy(() => import('./pages/auth/ResetPassword'));
const ChangePassword = lazy(() => import('./pages/auth/ChangePassword'));

const NotFound = lazy(() => import('./pages/shared/NotFound'));
const Profile = lazy(() => import('./pages/shared/Profile'));
const Notifications = lazy(() => import('./pages/shared/Notifications'));
const Announcements = lazy(() => import('./pages/shared/Announcements'));
const Questions = lazy(() => import('./pages/shared/Questions'));
const QuestionEditor = lazy(() => import('./pages/shared/QuestionEditor'));
const QuestionImport = lazy(() => import('./pages/shared/QuestionImport'));
const ExamResults = lazy(() => import('./pages/shared/ExamResults'));

const StudentDashboard = lazy(() => import('./pages/student/Dashboard'));
const StudentExams = lazy(() => import('./pages/student/Exams'));
const ExamInstructions = lazy(() => import('./pages/student/ExamInstructions'));
const ExamRoom = lazy(() => import('./pages/student/ExamRoom'));
const ExamSubmitted = lazy(() => import('./pages/student/ExamSubmitted'));
const StudentResults = lazy(() => import('./pages/student/Results'));
const ResultDetail = lazy(() => import('./pages/student/ResultDetail'));
const Practice = lazy(() => import('./pages/student/Practice'));
const PracticeSession = lazy(() => import('./pages/student/PracticeSession'));
const Mock = lazy(() => import('./pages/student/Mock'));
const MockRoom = lazy(() => import('./pages/student/MockRoom'));
const PracticeRoom = lazy(() => import('./pages/student/PracticeRoom'));
const MockResult = lazy(() => import('./pages/student/MockResult'));
const Analytics = lazy(() => import('./pages/student/Analytics'));
const Bookmarks = lazy(() => import('./pages/student/Bookmarks'));
const History = lazy(() => import('./pages/student/History'));
const Leaderboard = lazy(() => import('./pages/shared/Leaderboard'));
const Subscription = lazy(() => import('./pages/student/Subscription'));

const StaffDashboard = lazy(() => import('./pages/staff/Dashboard'));
const StaffResults = lazy(() => import('./pages/staff/Results'));

const AdminDashboard = lazy(() => import('./pages/admin/Dashboard'));
const Users = lazy(() => import('./pages/admin/Users'));
const UserImport = lazy(() => import('./pages/admin/UserImport'));
const Classes = lazy(() => import('./pages/admin/Classes'));
const ExamBanks = lazy(() => import('./pages/admin/ExamBanks'));
const Subjects = lazy(() => import('./pages/admin/Subjects'));
const Combinations = lazy(() => import('./pages/admin/Combinations'));
const AdminExams = lazy(() => import('./pages/admin/Exams'));
const ExamWizard = lazy(() => import('./pages/admin/ExamWizard'));
const ExamDetail = lazy(() => import('./pages/admin/ExamDetail'));
const Codes = lazy(() => import('./pages/admin/Codes'));
const AuditLog = lazy(() => import('./pages/admin/AuditLog'));
const Settings = lazy(() => import('./pages/admin/Settings'));

function useBootAuth() {
  const setUser = useAuth((s) => s.setUser);
  const clear = useAuth((s) => s.clear);
  useEffect(() => {
    api
      .get('/auth/me')
      .then((r) => setUser(r.data.user))
      .catch(() => clear());
  }, [setUser, clear]);
}

export default function App() {
  useBootAuth();
  return (
    <>
      <Suspense fallback={<FullPageLoader />}>
        <Routes>
          <Route path="/" element={<HomeRedirect />} />

          <Route element={<GuestOnly />}>
            <Route element={<AuthLayout />}>
              <Route path="/login" element={<Login />} />
              <Route path="/forgot-password" element={<ForgotPassword />} />
              <Route path="/reset-password/:token" element={<ResetPassword />} />
            </Route>
          </Route>

          <Route element={<RequireAuth allowPasswordChange />}>
            <Route element={<AuthLayout />}>
              <Route path="/change-password" element={<ChangePassword />} />
            </Route>
          </Route>

          {/* Full-screen exam rooms: no sidebar or navigation */}
          <Route element={<RequireAuth roles={['student']} />}>
            <Route path="/exam/:examId" element={<ExamRoom />} />
            <Route path="/mock/:id" element={<MockRoom />} />
            <Route path="/practice/:id" element={<PracticeRoom />} />
          </Route>

          <Route element={<RequireAuth />}>
            <Route element={<AppLayout />}>
              <Route path="/profile" element={<Profile />} />
              <Route path="/notifications" element={<Notifications />} />
              <Route path="/announcements" element={<Announcements />} />
            </Route>
          </Route>

          <Route element={<RequireAuth roles={['student']} />}>
            <Route element={<AppLayout />}>
              <Route path="/student" element={<StudentDashboard />} />
              <Route path="/student/exams" element={<StudentExams />} />
              <Route path="/student/exams/:examId" element={<ExamInstructions />} />
              <Route path="/student/exams/:examId/submitted" element={<ExamSubmitted />} />
              <Route path="/student/results" element={<StudentResults />} />
              <Route path="/student/results/:attemptId" element={<ResultDetail />} />
              <Route path="/student/practice" element={<Practice />} />
              <Route path="/student/practice/:id" element={<PracticeSession />} />
              <Route path="/student/mock" element={<Mock />} />
              <Route path="/student/mock/:id/result" element={<MockResult />} />
              <Route path="/student/analytics" element={<Analytics />} />
              <Route path="/student/bookmarks" element={<Bookmarks />} />
              <Route path="/student/history" element={<History />} />
              <Route path="/student/leaderboard" element={<Leaderboard />} />
              <Route path="/student/subscription" element={<Subscription />} />
            </Route>
          </Route>

          <Route element={<RequireAuth roles={['staff']} />}>
            <Route element={<AppLayout />}>
              <Route path="/staff" element={<StaffDashboard />} />
              <Route path="/staff/questions" element={<Questions />} />
              <Route path="/staff/questions/new" element={<QuestionEditor />} />
              <Route path="/staff/questions/import" element={<QuestionImport />} />
              <Route path="/staff/questions/:id/edit" element={<QuestionEditor />} />
              <Route path="/staff/results" element={<StaffResults />} />
              <Route path="/staff/results/:id" element={<ExamResults />} />
              <Route path="/staff/announcements" element={<Announcements manage />} />
              <Route path="/staff/leaderboard" element={<Leaderboard />} />
            </Route>
          </Route>

          <Route element={<RequireAuth roles={['admin']} />}>
            <Route element={<AppLayout />}>
              <Route path="/admin" element={<AdminDashboard />} />
              <Route path="/admin/students" element={<Users role="student" />} />
              <Route path="/admin/students/import" element={<UserImport role="student" />} />
              <Route path="/admin/staff" element={<Users role="staff" />} />
              <Route path="/admin/staff/import" element={<UserImport role="staff" />} />
              <Route path="/admin/classes" element={<Classes />} />
              <Route path="/admin/subjects" element={<Subjects />} />
              <Route path="/admin/combinations" element={<Combinations />} />
              <Route path="/admin/questions" element={<Questions />} />
              <Route path="/admin/exam-banks" element={<ExamBanks />} />
              <Route path="/admin/questions/new" element={<QuestionEditor />} />
              <Route path="/admin/questions/import" element={<QuestionImport />} />
              <Route path="/admin/questions/:id/edit" element={<QuestionEditor />} />
              <Route path="/admin/exams" element={<AdminExams />} />
              <Route path="/admin/exams/new" element={<ExamWizard />} />
              <Route path="/admin/exams/:id" element={<ExamDetail />} />
              <Route path="/admin/exams/:id/edit" element={<ExamWizard />} />
              <Route path="/admin/exams/:id/results" element={<ExamResults />} />
              <Route path="/admin/leaderboard" element={<Leaderboard />} />
              <Route path="/admin/announcements" element={<Announcements manage />} />
              <Route path="/admin/codes" element={<Codes />} />
              <Route path="/admin/audit-log" element={<AuditLog />} />
              <Route path="/admin/settings" element={<Settings />} />
            </Route>
          </Route>

          <Route path="*" element={<NotFound />} />
        </Routes>
      </Suspense>
      <Toaster />
    </>
  );
}
