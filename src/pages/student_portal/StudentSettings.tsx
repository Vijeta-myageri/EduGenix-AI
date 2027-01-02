import React, { useState, useEffect } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import {
  EmailAuthProvider,
  reauthenticateWithCredential,
  updatePassword,
  sendPasswordResetEmail,
} from 'firebase/auth';
import { doc, updateDoc, serverTimestamp, addDoc, collection } from 'firebase/firestore';
import { auth, db } from '../../lib/firebase';
import { useAuth } from '../../context/AuthContext';
import { getDepartmentName } from '../../lib/departments';
import {
  Lock,
  KeyRound,
  Mail,
  Bell,
  LogOut,
  CheckCircle2,
  AlertCircle,
  Loader2,
  Eye,
  EyeOff,
  UserCheck,
  ShieldCheck,
} from 'lucide-react';

export default function StudentSettings() {
  const { user, studentProfile, refreshProfile, logout } = useAuth();
  const navigate = useNavigate();

  // Password Change state
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPasswords, setShowPasswords] = useState(false);
  const [changingPw, setChangingPw] = useState(false);
  const [pwError, setPwError] = useState<string | null>(null);
  const [pwSuccess, setPwSuccess] = useState<string | null>(null);

  // Forgot Password / Email Reset state
  const [sendingReset, setSendingReset] = useState(false);
  const [resetMessage, setResetMessage] = useState<string | null>(null);
  const [resetError, setResetError] = useState<string | null>(null);

  // Notification & Portal Preferences state
  const [prefs, setPrefs] = useState({
    assignmentAlerts: true,
    notesAlerts: true,
    examAnnouncements: true,
    performanceUpdates: true,
    studyPlanReminders: true,
  });
  const [savingPrefs, setSavingPrefs] = useState(false);
  const [prefsMessage, setPrefsMessage] = useState<string | null>(null);

  useEffect(() => {
    if (studentProfile?.preferences) {
      const p = studentProfile.preferences as Record<string, boolean | undefined>;
      setPrefs({
        assignmentAlerts: p.assignmentAlerts ?? p.notifyOnNewAssignment ?? true,
        notesAlerts: p.notesAlerts ?? p.notifyOnNewNotes ?? true,
        examAnnouncements: p.examAnnouncements ?? p.notifyOnExamUpdates ?? true,
        performanceUpdates: p.performanceUpdates ?? p.notifyOnPerformanceInsights ?? true,
        studyPlanReminders: p.studyPlanReminders ?? true,
      });
    }
  }, [studentProfile]);

  if (!studentProfile) return null;

  const handlePasswordChange = async (e: React.FormEvent) => {
    e.preventDefault();
    setPwError(null);
    setPwSuccess(null);

    if (!currentPassword.trim()) {
      setPwError('Please enter your current password.');
      return;
    }
    if (newPassword.length < 6) {
      setPwError('New password must be at least 6 characters long.');
      return;
    }
    if (newPassword.trim().toUpperCase() === studentProfile.usn.toUpperCase()) {
      setPwError('Your new password cannot be the same as your USN.');
      return;
    }
    if (newPassword === currentPassword) {
      setPwError('New password must be different from your current password.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setPwError('New password and confirmation password do not match.');
      return;
    }

    setChangingPw(true);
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
        action: 'STUDENT_PASSWORD_UPDATED',
        targetEntity: 'Student',
        targetId: studentProfile.usn,
        details: `Student ${studentProfile.fullName} (${studentProfile.usn}) updated their account password from Settings.`,
        timestamp: serverTimestamp(),
      });

      setPwSuccess('Your password has been updated.');
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      await refreshProfile();
    } catch (err: any) {
      console.error('Password change error:', err);
      const code = String(err?.code || '');
      if (code.includes('wrong-password') || code.includes('invalid-credential')) {
        setPwError('The current password you entered is incorrect.');
      } else {
        setPwError(err?.message || 'Failed to update password. Please try again.');
      }
    } finally {
      setChangingPw(false);
    }
  };

  const handleSendPasswordResetEmail = async () => {
    setResetError(null);
    setResetMessage(null);

    const targetEmail = (user?.email || studentProfile.email || '').trim().toLowerCase();
    if (!targetEmail) {
      setResetError('No registered email address found for your student profile.');
      return;
    }

    setSendingReset(true);
    try {
      await sendPasswordResetEmail(auth, targetEmail);
      setResetMessage(
        `A password reset link has been sent to your registered email (${targetEmail}). Please check your inbox and spam folder.`
      );
    } catch (err: any) {
      console.error('Password reset email error:', err);
      setResetError(err?.message || 'Failed to send password reset email.');
    } finally {
      setSendingReset(false);
    }
  };

  const handleSavePreferences = async () => {
    setSavingPrefs(true);
    setPrefsMessage(null);
    try {
      await updateDoc(doc(db, 'students', studentProfile.id || studentProfile.usn), {
        preferences: prefs,
        updatedAt: serverTimestamp(),
      });
      await refreshProfile();
      setPrefsMessage('Notification preferences saved.');
    } catch (err: any) {
      console.error('Save preferences error:', err);
    } finally {
      setSavingPrefs(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="rounded-3xl border border-[#E5EAF0] bg-white p-6 shadow-xs flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <span className="text-[11px] font-extrabold uppercase tracking-wider text-[#268F83]">
            Account Security & Portal Preferences
          </span>
          <h1 className="font-display text-2xl font-extrabold text-[#14243A] mt-0.5">
            Settings
          </h1>
          <p className="text-xs text-[#667085] mt-1">
            Manage your student account credentials, password recovery, notification preferences, and active session.
          </p>
        </div>

        <Link
          to="/student/profile"
          className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-4 py-2.5 text-xs font-bold text-[#14243A] hover:bg-slate-100 transition self-start"
        >
          <UserCheck className="h-4 w-4 text-[#3659C9]" />
          <span>Edit Personal Profile</span>
        </Link>
      </div>

      {/* Institutional Account Summary */}
      <div className="rounded-3xl border border-[#E5EAF0] bg-white p-6 shadow-xs">
        <div className="flex items-center gap-2.5 border-b border-slate-100 pb-3 mb-4">
          <ShieldCheck className="h-5 w-5 text-emerald-600" />
          <h2 className="font-display text-base font-extrabold text-[#14243A]">
            Verified Institutional Account Details
          </h2>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 text-xs">
          <div className="rounded-2xl bg-slate-50 p-3.5 border border-slate-200/70">
            <span className="text-[10px] font-extrabold uppercase tracking-wider text-[#667085]">
              Student Name
            </span>
            <p className="font-bold text-[#14243A] mt-1">{studentProfile.fullName}</p>
          </div>
          <div className="rounded-2xl bg-slate-50 p-3.5 border border-slate-200/70">
            <span className="text-[10px] font-extrabold uppercase tracking-wider text-[#667085]">
              University Seat Number (USN)
            </span>
            <p className="font-mono font-bold text-[#14243A] mt-1">{studentProfile.usn}</p>
          </div>
          <div className="rounded-2xl bg-slate-50 p-3.5 border border-slate-200/70">
            <span className="text-[10px] font-extrabold uppercase tracking-wider text-[#667085]">
              Registered Email ID
            </span>
            <p className="font-bold text-[#14243A] mt-1 truncate">{studentProfile.email}</p>
          </div>
          <div className="rounded-2xl bg-slate-50 p-3.5 border border-slate-200/70">
            <span className="text-[10px] font-extrabold uppercase tracking-wider text-[#667085]">
              Department & Semester
            </span>
            <p className="font-bold text-[#14243A] mt-1">
              {getDepartmentName(studentProfile.department)} · Sem {studentProfile.semester}
            </p>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Left: Change Password Form */}
        <div className="lg:col-span-7 rounded-3xl border border-[#E5EAF0] bg-white p-6 shadow-xs space-y-4">
          <div className="flex items-center gap-2.5 border-b border-slate-100 pb-3">
            <KeyRound className="h-5 w-5 text-[#3659C9]" />
            <div>
              <h2 className="font-display text-base font-extrabold text-[#14243A]">
                Change Account Password
              </h2>
              <p className="text-xs text-[#667085]">
                Update your student login password using your current password
              </p>
            </div>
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

          <form onSubmit={handlePasswordChange} className="space-y-4">
            <div>
              <label className="block text-xs font-bold text-[#14243A] mb-1">
                Current Password <span className="text-red-500">*</span>
              </label>
              <div className="relative">
                <Lock className="absolute left-3.5 top-3 h-4 w-4 text-slate-400" />
                <input
                  type={showPasswords ? 'text' : 'password'}
                  required
                  value={currentPassword}
                  onChange={(e) => setCurrentPassword(e.target.value)}
                  placeholder="Enter your current password"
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
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  placeholder="At least 6 characters (cannot be your USN)"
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
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="Re-enter your new password"
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 pl-10 pr-10 py-2.5 text-xs text-[#14243A] focus:border-[#3659C9] focus:bg-white focus:outline-none"
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={changingPw}
              className="inline-flex items-center gap-2 rounded-xl bg-[#3659C9] px-5 py-2.5 text-xs font-extrabold text-white hover:bg-[#2e4ea8] transition disabled:opacity-60 cursor-pointer"
            >
              {changingPw ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  <span>Updating Password...</span>
                </>
              ) : (
                <span>Update Password</span>
              )}
            </button>
          </form>
        </div>

        {/* Right: Forgot Password via Registered Email + Notification Preferences */}
        <div className="lg:col-span-5 space-y-6">
          {/* Forgot Password Card */}
          <div className="rounded-3xl border border-[#E5EAF0] bg-white p-6 shadow-xs space-y-4">
            <div className="flex items-center gap-2.5 border-b border-slate-100 pb-3">
              <Mail className="h-5 w-5 text-[#268F83]" />
              <div>
                <h2 className="font-display text-base font-extrabold text-[#14243A]">
                  Forgot Password / Email Recovery
                </h2>
                <p className="text-xs text-[#667085]">
                  Send an official password reset link to your registered email
                </p>
              </div>
            </div>

            <p className="text-xs text-[#475467] leading-relaxed">
              If you do not remember your current password, you can request a password reset email sent directly to{' '}
              <span className="font-bold text-[#14243A]">{studentProfile.email}</span>.
            </p>

            {resetError && (
              <div className="rounded-xl border border-red-200 bg-red-50 p-3 text-xs font-bold text-red-700">
                {resetError}
              </div>
            )}

            {resetMessage && (
              <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-xs font-bold text-emerald-800">
                {resetMessage}
              </div>
            )}

            <button
              type="button"
              disabled={sendingReset}
              onClick={handleSendPasswordResetEmail}
              className="w-full inline-flex items-center justify-center gap-2 rounded-xl border border-[#3659C9] bg-blue-50/60 px-4 py-2.5 text-xs font-extrabold text-[#3659C9] hover:bg-blue-100/70 transition disabled:opacity-60 cursor-pointer"
            >
              {sendingReset ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  <span>Sending Reset Email...</span>
                </>
              ) : (
                <>
                  <Mail className="h-4 w-4" />
                  <span>Send Password Reset Link to Email</span>
                </>
              )}
            </button>
          </div>

          {/* Notification Preferences Card */}
          <div className="rounded-3xl border border-[#E5EAF0] bg-white p-6 shadow-xs space-y-4">
            <div className="flex items-center gap-2.5 border-b border-slate-100 pb-3">
              <Bell className="h-5 w-5 text-[#3659C9]" />
              <div>
                <h2 className="font-display text-base font-extrabold text-[#14243A]">
                  Notification Preferences
                </h2>
                <p className="text-xs text-[#667085]">
                  Configure which academic updates are highlighted in your portal
                </p>
              </div>
            </div>

            <div className="space-y-2.5 text-xs">
              {[
                { key: 'studyPlanReminders', label: 'Upcoming Study Planner Session Reminders' },
                { key: 'assignmentAlerts', label: 'New Assignments & Due Date Reminders' },
                { key: 'notesAlerts', label: 'New Faculty-Shared Notes Uploads' },
                { key: 'examAnnouncements', label: 'Examination & CIE Announcements' },
                { key: 'performanceUpdates', label: 'Evaluation & Quiz Performance Updates' },
              ].map((item) => (
                <label
                  key={item.key}
                  className="flex items-center justify-between rounded-xl border border-slate-200/80 bg-slate-50/70 px-3.5 py-2.5 cursor-pointer"
                >
                  <span className="font-bold text-[#14243A]">{item.label}</span>
                  <input
                    type="checkbox"
                    checked={(prefs as any)[item.key]}
                    onChange={(e) =>
                      setPrefs((prev) => ({ ...prev, [item.key]: e.target.checked }))
                    }
                    className="h-4 w-4 rounded border-slate-300 text-[#3659C9] focus:ring-[#3659C9]"
                  />
                </label>
              ))}
            </div>

            {prefsMessage && (
              <p className="text-xs font-bold text-emerald-700">{prefsMessage}</p>
            )}

            <button
              type="button"
              disabled={savingPrefs}
              onClick={handleSavePreferences}
              className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-[#142B45] px-4 py-2.5 text-xs font-extrabold text-white hover:bg-[#1e3d60] transition disabled:opacity-60 cursor-pointer"
            >
              {savingPrefs ? 'Saving Preferences...' : 'Save Preferences'}
            </button>
          </div>
        </div>
      </div>

      {/* Sign Out Card */}
      <div className="rounded-3xl border border-red-200 bg-red-50/40 p-6 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h3 className="font-display text-sm font-extrabold text-red-950">
            Sign Out of Student Portal
          </h3>
          <p className="text-xs text-red-800 mt-0.5">
            Safely end your current authenticated Student Portal session on this device.
          </p>
        </div>
        <button
          type="button"
          onClick={async () => {
            await logout();
            navigate('/auth/login?portal=student');
          }}
          className="inline-flex items-center gap-2 rounded-xl bg-red-600 px-5 py-2.5 text-xs font-extrabold text-white hover:bg-red-700 transition cursor-pointer self-start sm:self-center"
        >
          <LogOut className="h-4 w-4" />
          <span>Sign Out</span>
        </button>
      </div>
    </div>
  );
}
