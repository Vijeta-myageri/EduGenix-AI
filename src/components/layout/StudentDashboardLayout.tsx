import React, { useState } from 'react';
import { Navigate, Outlet, Link, useLocation, useNavigate } from 'react-router-dom';
import {
  EmailAuthProvider,
  reauthenticateWithCredential,
  updatePassword,
} from 'firebase/auth';
import { doc, updateDoc, serverTimestamp, addDoc, collection } from 'firebase/firestore';
import { auth, db } from '../../lib/firebase';
import { useAuth } from '../../context/AuthContext';
import { getDepartmentName } from '../../lib/departments';
import {
  LayoutDashboard,
  User,
  BookOpen,
  BrainCircuit,
  MessageSquareCode,
  Database,
  ClipboardList,
  BarChart3,
  FileText,
  Zap,
  Bell,
  Settings,
  KeyRound,
  LogOut,
  ShieldAlert,
  ShieldCheck,
  Lock,
  Eye,
  EyeOff,
  Loader2,
  CheckCircle2,
  AlertCircle,
  GraduationCap,
  CalendarClock,
  Menu,
  X,
} from 'lucide-react';

const STUDENT_NAV_ITEMS = [
  { to: '/student/dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { to: '/student/profile', label: 'My Profile', icon: User },
  { to: '/student/subjects', label: 'My Subjects', icon: BookOpen },
  { to: '/student/study-planner', label: 'Study Planner', icon: CalendarClock },
  { to: '/student/practice-quiz', label: 'Practice Quiz', icon: BrainCircuit },
  { to: '/student/doubt-tutor', label: 'AI Doubt Tutor', icon: MessageSquareCode },
  { to: '/student/question-bank', label: 'Question Bank', icon: Database },
  { to: '/student/assignments', label: 'Assignments', icon: ClipboardList },
  { to: '/student/performance', label: 'My Performance', icon: BarChart3 },
  { to: '/student/notes', label: 'Notes', icon: FileText },
  { to: '/student/smart-revision', label: 'Smart Revision', icon: Zap },
  { to: '/student/notifications', label: 'Notifications', icon: Bell },
  { to: '/student/settings', label: 'Settings', icon: Settings },
];

export default function StudentDashboardLayout() {
  const {
    user,
    studentProfile,
    isStudent,
    isStudentEnrolled,
    mustChangeStudentPassword,
    activePortal,
    loading,
    refreshProfile,
    logout,
  } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();

  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  // Forced first-login password change state
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPasswords, setShowPasswords] = useState(false);
  const [changingPassword, setChangingPassword] = useState(false);
  const [pwError, setPwError] = useState<string | null>(null);
  const [pwSuccess, setPwSuccess] = useState<string | null>(null);

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#F5F7FA]">
        <div className="flex flex-col items-center gap-3">
          <div className="h-10 w-10 animate-spin rounded-full border-4 border-[#3659C9] border-t-transparent" />
          <p className="text-xs font-bold text-[#14243A]">Verifying Student Enrollment & Access...</p>
        </div>
      </div>
    );
  }

  if (!user) {
    return <Navigate to="/auth/login?portal=student" replace />;
  }

  const isWrongPortalSession = Boolean(activePortal && activePortal !== 'student');

  // Strict Enrollment & Status Gate: Only ENROLLED students authorized by HOD/Admin may access
  if (!isStudent || !studentProfile || !isStudentEnrolled || isWrongPortalSession) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center bg-[#F5F7FA] p-4 text-center">
        <div className="w-full max-w-md rounded-3xl border border-slate-200 bg-white p-8 shadow-xl">
          <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-red-50 text-red-600">
            <ShieldAlert className="h-8 w-8" />
          </div>
          <h2 className="font-display text-xl font-bold text-[#14243A]">
            Student Portal Access Restricted
          </h2>
          <p className="mt-2 text-xs leading-relaxed text-[#667085]">
            {isWrongPortalSession
              ? `Your current session is authenticated under the ${
                  activePortal === 'hod' ? 'HOD Portal' : 'Faculty Portal'
                }. HOD and Faculty accounts cannot access the Student Portal by changing URLs.`
              : !studentProfile
              ? 'This email address is not registered in the official HOD/Admin Student Nominal Roll. Only enrolled and authorized students may access the Student Portal.'
              : `Your student account (${studentProfile.usn}) is currently marked as "${
                  String(studentProfile.status || '').toUpperCase() === 'INACTIVE'
                    ? 'INACTIVE'
                    : studentProfile.status
                }". Deactivated or inactive students cannot log in or access the Student Portal. Please contact your Head of Department.`}
          </p>
          <div className="mt-6 flex flex-col gap-2">
            {isWrongPortalSession && (
              <button
                type="button"
                onClick={() =>
                  navigate(activePortal === 'hod' ? '/dashboard' : '/faculty/dashboard')
                }
                className="rounded-xl bg-[#3659C9] py-2.5 text-xs font-bold text-white shadow-xs hover:bg-[#2e4ea8] transition cursor-pointer"
              >
                Return to {activePortal === 'hod' ? 'HOD' : 'Faculty'} Dashboard
              </button>
            )}
            <button
              type="button"
              onClick={async () => {
                await logout();
                navigate('/auth/login?portal=student');
              }}
              className="rounded-xl bg-[#14243A] py-2.5 text-xs font-bold text-white shadow-xs hover:bg-[#1f334f] transition cursor-pointer"
            >
              Sign Out & Return to Student Login
            </button>
          </div>
        </div>
      </div>
    );
  }

  const handleMandatoryPasswordChange = async (e: React.FormEvent) => {
    e.preventDefault();
    setPwError(null);
    setPwSuccess(null);

    if (!currentPassword.trim()) {
      setPwError('Please enter your current temporary password (your USN).');
      return;
    }

    if (newPassword.length < 6) {
      setPwError('New password must be at least 6 characters long.');
      return;
    }

    if (newPassword.trim().toUpperCase() === studentProfile.usn.toUpperCase()) {
      setPwError('Your new password cannot be the same as your temporary USN password.');
      return;
    }

    if (newPassword === currentPassword) {
      setPwError('Your new password must be different from your current password.');
      return;
    }

    if (newPassword !== confirmPassword) {
      setPwError('New password and confirmation password do not match.');
      return;
    }

    setChangingPassword(true);
    try {
      const currentUser = auth.currentUser;
      if (!currentUser || !currentUser.email) {
        throw new Error('No active authenticated student session found.');
      }

      const credential = EmailAuthProvider.credential(currentUser.email, currentPassword);
      await reauthenticateWithCredential(currentUser, credential);
      await updatePassword(currentUser, newPassword);

      await updateDoc(doc(db, 'students', studentProfile.id || studentProfile.usn), {
        mustChangePassword: false,
        passwordChangedAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      await addDoc(collection(db, 'audit_logs'), {
        actorUid: currentUser.uid,
        actorEmail: currentUser.email,
        action: 'STUDENT_INITIAL_PASSWORD_CHANGED',
        targetEntity: 'Student',
        targetId: studentProfile.usn,
        details: `Student ${studentProfile.fullName} (${studentProfile.usn}) changed their initial temporary USN password.`,
        timestamp: serverTimestamp(),
      });

      setPwSuccess('Your password has been updated! Redirecting to Student Portal...');
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      await refreshProfile();
    } catch (err: any) {
      console.error('Mandatory password change error:', err);
      const code = String(err?.code || '');
      if (code.includes('wrong-password') || code.includes('invalid-credential')) {
        setPwError('The current password you entered is incorrect.');
      } else {
        setPwError(err?.message || 'Failed to update password. Please try again.');
      }
    } finally {
      setChangingPassword(false);
    }
  };

  // Require students to change their temporary USN password after their first successful login
  if (mustChangeStudentPassword) {
    return (
      <div className="min-h-screen bg-[#F5F7FA] flex flex-col justify-center items-center p-4">
        <div className="w-full max-w-lg rounded-3xl border border-slate-200 bg-white p-6 sm:p-8 shadow-xl space-y-5">
          <div className="flex items-center gap-3 border-b border-slate-100 pb-4">
            <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-[#3659C9]/10 text-[#3659C9]">
              <KeyRound className="h-6 w-6" />
            </div>
            <div>
              <span className="text-[11px] font-extrabold uppercase tracking-wider text-[#268F83]">
                First-Login Security Requirement
              </span>
              <h1 className="font-display text-xl font-extrabold text-[#14243A]">
                Change Your Temporary USN Password
              </h1>
            </div>
          </div>

          <div className="rounded-2xl border border-blue-200 bg-blue-50/70 p-3.5 text-xs text-blue-950 space-y-1">
            <p className="font-bold">
              Welcome, {studentProfile.fullName} ({studentProfile.usn})
            </p>
            <p>
              For your security, you must replace your initial temporary USN password with a new personal password before accessing the Student Portal.
            </p>
          </div>

          {pwError && (
            <div className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 p-3.5 text-xs font-bold text-red-700">
              <AlertCircle className="h-4 w-4 shrink-0 text-red-600 mt-0.5" />
              <span>{pwError}</span>
            </div>
          )}

          {pwSuccess && (
            <div className="flex items-start gap-2 rounded-xl border border-emerald-200 bg-emerald-50 p-3.5 text-xs font-bold text-emerald-800">
              <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600 mt-0.5" />
              <span>{pwSuccess}</span>
            </div>
          )}

          <form onSubmit={handleMandatoryPasswordChange} className="space-y-4">
            <div>
              <label className="block text-xs font-bold text-[#14243A] mb-1">
                Current Temporary Password (USN) <span className="text-red-500">*</span>
              </label>
              <div className="relative">
                <Lock className="absolute left-3.5 top-3 h-4 w-4 text-slate-400" />
                <input
                  type={showPasswords ? 'text' : 'password'}
                  required
                  placeholder={`Enter current password (${studentProfile.usn})`}
                  value={currentPassword}
                  onChange={(e) => setCurrentPassword(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 pl-10 pr-10 py-2.5 text-xs text-[#14243A] focus:border-[#3659C9] focus:bg-white focus:outline-none"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold text-[#14243A] mb-1">
                New Password <span className="text-red-500">*</span>
              </label>
              <div className="relative">
                <Lock className="absolute left-3.5 top-3 h-4 w-4 text-slate-400" />
                <input
                  type={showPasswords ? 'text' : 'password'}
                  required
                  minLength={6}
                  placeholder="At least 6 characters (cannot be your USN)"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 pl-10 pr-10 py-2.5 text-xs text-[#14243A] focus:border-[#3659C9] focus:bg-white focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => setShowPasswords(!showPasswords)}
                  className="absolute right-3 top-2.5 text-slate-400 hover:text-slate-600"
                >
                  {showPasswords ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold text-[#14243A] mb-1">
                Confirm New Password <span className="text-red-500">*</span>
              </label>
              <div className="relative">
                <Lock className="absolute left-3.5 top-3 h-4 w-4 text-slate-400" />
                <input
                  type={showPasswords ? 'text' : 'password'}
                  required
                  minLength={6}
                  placeholder="Re-enter your new password"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 pl-10 pr-10 py-2.5 text-xs text-[#14243A] focus:border-[#3659C9] focus:bg-white focus:outline-none"
                />
              </div>
            </div>

            <div className="pt-2 flex items-center justify-between gap-3">
              <button
                type="button"
                onClick={async () => {
                  await logout();
                  navigate('/auth/login?portal=student');
                }}
                className="rounded-xl border border-slate-200 px-4 py-2.5 text-xs font-bold text-[#667085] hover:bg-slate-50 transition cursor-pointer"
              >
                Sign Out
              </button>

              <button
                type="submit"
                disabled={changingPassword}
                className="inline-flex items-center gap-2 rounded-xl bg-[#3659C9] px-6 py-2.5 text-xs font-bold text-white hover:bg-[#2e4ea8] transition disabled:opacity-60 cursor-pointer"
              >
                {changingPassword ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    <span>Saving New Password...</span>
                  </>
                ) : (
                  <span>Save New Password & Continue</span>
                )}
              </button>
            </div>
          </form>
        </div>
      </div>
    );
  }

  const avatarUrl = studentProfile.profileImageUrl || studentProfile.photoURL || '';
  const initials = (studentProfile.fullName || 'ST')
    .split(' ')
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase())
    .join('');

  const activeNavObj = STUDENT_NAV_ITEMS.find((item) => location.pathname.startsWith(item.to));

  return (
    <div className="min-h-screen bg-[#F5F7FA] text-[#202C3C] flex flex-col lg:flex-row">
      {/* Sidebar */}
      <aside
        className={`w-full lg:w-64 bg-[#142B45] text-white flex flex-col justify-between shrink-0 lg:sticky lg:top-0 lg:h-screen ${
          mobileMenuOpen ? 'block' : 'hidden lg:flex'
        }`}
      >
        <div className="overflow-y-auto">
          <div className="p-5 border-b border-white/10">
            <div className="flex items-center justify-between">
              <Link to="/student/dashboard" className="flex items-center gap-3">
                <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#3659C9] text-white font-black shadow-md">
                  <GraduationCap className="h-5 w-5" />
                </div>
                <div>
                  <span className="block font-display text-base font-extrabold text-white leading-none">
                    EduGenix <span className="text-[#3659C9]">AI</span>
                  </span>
                  <span className="block text-[11px] font-medium text-slate-300 mt-1">
                    Student Academic Portal
                  </span>
                </div>
              </Link>
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                className="lg:hidden rounded-lg p-1.5 text-slate-300 hover:bg-white/10"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="mt-4 rounded-xl bg-white/5 p-3 border border-white/10 flex items-center gap-3">
              {avatarUrl ? (
                <img
                  src={avatarUrl}
                  alt={studentProfile.fullName}
                  className="h-10 w-10 rounded-xl object-cover border border-white/20 shrink-0"
                />
              ) : (
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#3659C9]/30 text-xs font-extrabold text-white border border-white/15">
                  {initials || 'ST'}
                </div>
              )}
              <div className="min-w-0">
                <p className="text-[10px] font-extrabold uppercase tracking-wider text-[#268F83]">
                  Enrolled Student
                </p>
                <p className="font-mono text-xs font-bold text-white truncate">
                  {studentProfile.usn}
                </p>
                <p className="text-[11px] text-slate-300 truncate">
                  {getDepartmentName(studentProfile.department)} · Sem {studentProfile.semester}
                </p>
              </div>
            </div>
          </div>

          <nav className="p-3 space-y-1">
            {STUDENT_NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              const isActive =
                location.pathname === item.to ||
                (item.to !== '/student/dashboard' && location.pathname.startsWith(item.to));

              return (
                <Link
                  key={item.to}
                  to={item.to}
                  onClick={() => setMobileMenuOpen(false)}
                  className={`flex items-center gap-2.5 rounded-xl px-3.5 py-2.5 text-xs font-bold transition ${
                    isActive
                      ? 'bg-[#3659C9] text-white shadow-xs'
                      : 'text-slate-300 hover:bg-white/5 hover:text-white'
                  }`}
                >
                  <Icon className="h-4 w-4 shrink-0" />
                  <span>{item.label}</span>
                </Link>
              );
            })}
          </nav>
        </div>

        <div className="p-4 border-t border-white/10 bg-white/5 space-y-3">
          <div className="min-w-0">
            <p className="font-display text-xs font-bold text-white truncate">
              {studentProfile.fullName}
            </p>
            <p className="text-[11px] text-slate-300 truncate">{studentProfile.email}</p>
          </div>

          <button
            type="button"
            onClick={async () => {
              await logout();
              navigate('/auth/login?portal=student');
            }}
            className="flex w-full items-center justify-center gap-2 rounded-xl border border-white/10 bg-white/5 py-2 text-xs font-bold text-slate-300 hover:bg-red-500/20 hover:text-red-200 transition cursor-pointer"
          >
            <LogOut className="h-3.5 w-3.5 text-red-400" />
            <span>Sign Out</span>
          </button>
        </div>
      </aside>

      {/* Main Content */}
      <div className="flex-grow flex flex-col min-w-0">
        <header className="h-16 flex items-center justify-between border-b border-[#E5EAF0] bg-white px-4 sm:px-6 shadow-xs sticky top-0 z-20">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
              className="lg:hidden rounded-xl border border-slate-200 p-2 text-[#14243A] hover:bg-slate-50"
            >
              <Menu className="h-5 w-5" />
            </button>
            <div>
              <h2 className="font-display text-base sm:text-lg font-extrabold text-[#202C3C]">
                {activeNavObj ? activeNavObj.label : 'Student Academic Portal'}
              </h2>
            </div>
          </div>

          <div className="flex items-center gap-2.5">
            <span className="hidden sm:inline-flex items-center gap-1.5 rounded-full bg-emerald-50 border border-emerald-200 px-3 py-1 text-xs font-bold text-emerald-800">
              <ShieldCheck className="h-3.5 w-3.5 text-emerald-600" />
              <span>
                {studentProfile.usn} · Sem {studentProfile.semester}
              </span>
            </span>

            <Link
              to="/student/profile"
              className="flex items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-bold text-[#14243A] hover:bg-slate-100 transition"
            >
              {avatarUrl ? (
                <img
                  src={avatarUrl}
                  alt={studentProfile.fullName}
                  className="h-6 w-6 rounded-lg object-cover"
                />
              ) : (
                <span className="flex h-6 w-6 items-center justify-center rounded-lg bg-[#3659C9] text-[10px] font-extrabold text-white">
                  {initials || 'ST'}
                </span>
              )}
              <span className="hidden md:inline max-w-[140px] truncate">
                {studentProfile.fullName}
              </span>
            </Link>
          </div>
        </header>

        <main className="flex-grow p-4 sm:p-6 lg:p-8 max-w-6xl w-full mx-auto">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
