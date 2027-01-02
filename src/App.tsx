import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import WelcomePage from './pages/WelcomePage';
import LoginPage from './pages/auth/LoginPage';
import RegisterPage from './pages/auth/RegisterPage';
import FacultyRegisterPage from './pages/auth/FacultyRegisterPage';
import FirstAdminSetupPage from './pages/auth/FirstAdminSetupPage';

// HOD / Admin Portal Layout & Pages
import DashboardLayout from './components/layout/DashboardLayout';
import HodDashboard from './pages/dashboard/HodDashboard';

// HOD Faculty Management
import RegistrationRequests from './pages/faculty/RegistrationRequests';
import ApprovedFaculty from './pages/faculty/ApprovedFaculty';
import RejectedFaculty from './pages/faculty/RejectedFaculty';
import FacultyDirectory from './pages/faculty/FacultyDirectory';

// HOD Student Management
import StudentEnrollment from './pages/students/StudentEnrollment';
import StudentDirectory from './pages/students/StudentDirectory';

// HOD Academic Management
import SubjectsPage from './pages/academic/SubjectsPage';
import SemestersPage from './pages/academic/SemestersPage';
import AcademicYearsPage from './pages/academic/AcademicYearsPage';
import QuestionPaperApproval from './pages/academic/QuestionPaperApproval';

// HOD Portal Utilities
import NotificationsPage from './pages/notifications/NotificationsPage';
import SettingsPage from './pages/settings/SettingsPage';
import MyProfilePage from './pages/profile/MyProfilePage';

// Faculty Portal Layout & Views
import FacultyDashboardLayout from './components/layout/FacultyDashboardLayout';
import FacultyDashboard from './pages/faculty_portal/FacultyDashboard';
import FacultyProfile from './pages/faculty_portal/FacultyProfile';
import FacultyAssignedSubjects from './pages/faculty_portal/FacultyAssignedSubjects';
import FacultySyllabus from './pages/faculty_portal/FacultySyllabus';
import FacultyPreviousPapers from './pages/faculty_portal/FacultyPreviousPapers';
import FacultyAssignments from './pages/faculty_portal/FacultyAssignments';
import FacultyNotes from './pages/faculty_portal/FacultyNotes';
import FacultyGenerateQP from './pages/faculty_portal/FacultyGenerateQP';
import FacultySavedQP from './pages/faculty_portal/FacultySavedQP';
import FacultyQuestionBank from './pages/faculty_portal/FacultyQuestionBank';
import FacultyApprovedQP from './pages/faculty_portal/FacultyApprovedQP';
import FacultyEvaluation from './pages/faculty_portal/FacultyEvaluation';
import FacultyStudentPerformance from './pages/faculty_portal/FacultyStudentPerformance';
import FacultyNotifications from './pages/faculty_portal/FacultyNotifications';
import FacultySettings from './pages/faculty_portal/FacultySettings';

// Student Portal Layout & Views
import StudentDashboardLayout from './components/layout/StudentDashboardLayout';
import StudentPortalDashboard from './pages/student_portal/StudentPortalDashboard';
import StudentChangePassword from './pages/student_portal/StudentChangePassword';
import StudentProfile from './pages/student_portal/StudentProfile';
import StudentSubjects from './pages/student_portal/StudentSubjects';
import StudentPracticeQuiz from './pages/student_portal/StudentPracticeQuiz';
import StudentDoubtTutor from './pages/student_portal/StudentDoubtTutor';
import StudentQuestionBank from './pages/student_portal/StudentQuestionBank';
import StudentAssignments from './pages/student_portal/StudentAssignments';
import StudentPerformance from './pages/student_portal/StudentPerformance';
import StudentNotes from './pages/student_portal/StudentNotes';
import StudentSmartRevision from './pages/student_portal/StudentSmartRevision';
import StudentStudyPlanner from './pages/student_portal/StudentStudyPlanner';
import StudentNotifications from './pages/student_portal/StudentNotifications';
import StudentSettings from './pages/student_portal/StudentSettings';

import { AuthProvider } from './context/AuthContext';

export default function App() {
  return (
    <AuthProvider>
      <BrowserRouter>
        <div className="min-h-screen bg-[#F5F7FA] text-[#202C3C]">
          <Routes>
            {/* Public Entry Points */}
            <Route path="/" element={<WelcomePage />} />
            <Route path="/auth/login" element={<LoginPage />} />
            <Route path="/auth/student-login" element={<LoginPage />} />
            <Route path="/auth/register" element={<RegisterPage />} />
            <Route path="/auth/faculty-register" element={<FacultyRegisterPage />} />
            <Route path="/auth/first-admin-setup" element={<FirstAdminSetupPage />} />
            
            {/* Protected HOD/Admin Portal */}
            <Route element={<DashboardLayout />}>
              <Route path="/dashboard" element={<HodDashboard />} />

              {/* Faculty Management */}
              <Route path="/faculty/requests" element={<RegistrationRequests />} />
              <Route path="/faculty/approved" element={<ApprovedFaculty />} />
              <Route path="/faculty/rejected" element={<RejectedFaculty />} />
              <Route path="/faculty/directory" element={<FacultyDirectory />} />

              {/* Student Management */}
              <Route path="/students/enrollment" element={<StudentEnrollment />} />
              <Route path="/students/directory" element={<StudentDirectory />} />

              {/* Academic Management */}
              <Route path="/academic/subjects" element={<SubjectsPage />} />
              <Route path="/academic/semesters" element={<SemestersPage />} />
              <Route path="/academic/years" element={<AcademicYearsPage />} />
              <Route path="/academic/qp-approvals" element={<QuestionPaperApproval />} />

              {/* Notifications, Settings, Profile */}
              <Route path="/notifications" element={<NotificationsPage />} />
              <Route path="/settings" element={<SettingsPage />} />
              <Route path="/profile" element={<MyProfilePage />} />
            </Route>

            {/* Protected Faculty Portal */}
            <Route element={<FacultyDashboardLayout />}>
              <Route path="/faculty/dashboard" element={<FacultyDashboard />} />
              <Route path="/faculty/profile" element={<FacultyProfile />} />
              <Route path="/faculty/subjects" element={<FacultyAssignedSubjects />} />
              <Route path="/faculty/syllabus" element={<FacultySyllabus />} />
              <Route path="/faculty/previous-papers" element={<FacultyPreviousPapers />} />
              <Route path="/faculty/assignments" element={<FacultyAssignments />} />
              <Route path="/faculty/notes" element={<FacultyNotes />} />
              <Route path="/faculty/generate-qp" element={<FacultyGenerateQP />} />
              <Route path="/faculty/saved-qp" element={<FacultySavedQP />} />
              <Route path="/faculty/question-bank" element={<FacultyQuestionBank />} />
              <Route path="/faculty/approved-qp" element={<FacultyApprovedQP />} />
              <Route path="/faculty/evaluation" element={<FacultyEvaluation />} />
              <Route path="/faculty/student-performance" element={<FacultyStudentPerformance />} />
              <Route path="/faculty/notifications" element={<FacultyNotifications />} />
              <Route path="/faculty/settings" element={<FacultySettings />} />
            </Route>

            {/* Protected Student Portal */}
            <Route element={<StudentDashboardLayout />}>
              <Route path="/student/dashboard" element={<StudentPortalDashboard />} />
              <Route path="/student/profile" element={<StudentProfile />} />
              <Route path="/student/subjects" element={<StudentSubjects />} />
              <Route path="/student/study-planner" element={<StudentStudyPlanner />} />
              <Route path="/student/practice-quiz" element={<StudentPracticeQuiz />} />
              <Route path="/student/doubt-tutor" element={<StudentDoubtTutor />} />
              <Route path="/student/question-bank" element={<StudentQuestionBank />} />
              <Route path="/student/assignments" element={<StudentAssignments />} />
              <Route path="/student/performance" element={<StudentPerformance />} />
              <Route path="/student/notes" element={<StudentNotes />} />
              <Route path="/student/smart-revision" element={<StudentSmartRevision />} />
              <Route path="/student/notifications" element={<StudentNotifications />} />
              <Route path="/student/settings" element={<StudentSettings />} />
              <Route path="/student/security" element={<StudentChangePassword />} />
            </Route>

            {/* Fallback */}
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </div>
      </BrowserRouter>
    </AuthProvider>
  );
}
