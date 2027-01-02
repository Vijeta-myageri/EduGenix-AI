import { useState } from 'react';
import { useAuth } from '../../context/AuthContext';
import { updatePassword, EmailAuthProvider, reauthenticateWithCredential } from 'firebase/auth';
import { auth } from '../../lib/firebase';
import { 
  Settings, 
  Lock, 
  KeyRound, 
  CheckCircle2, 
  AlertCircle, 
  Loader2, 
  Eye, 
  EyeOff, 
  Bell 
} from 'lucide-react';

export default function FacultySettings() {
  const { user } = useAuth();

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  // Preference Toggles
  const [notifyOnSubjectAssignment, setNotifyOnSubjectAssignment] = useState(true);
  const [notifyOnQPApproval, setNotifyOnQPApproval] = useState(true);

  const [updating, setUpdating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !user.email) return;

    setError(null);
    setSuccess(null);

    if (newPassword.length < 6) {
      setError('New password must be at least 6 characters in length.');
      return;
    }

    if (newPassword !== confirmPassword) {
      setError('New password and confirmation password do not match.');
      return;
    }

    setUpdating(true);

    try {
      // Re-authenticate user
      const credential = EmailAuthProvider.credential(user.email, currentPassword);
      await reauthenticateWithCredential(user, credential);

      // Update password
      await updatePassword(user, newPassword);

      setSuccess('Your account password has been updated successfully!');
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
    } catch (err: any) {
      console.error('Password update error:', err);
      if (err.code === 'auth/wrong-password' || err.code === 'auth/invalid-credential') {
        setError('Current password is incorrect. Please check your credentials.');
      } else {
        setError(`Failed to update password: ${err.message}`);
      }
    } finally {
      setUpdating(false);
    }
  };

  return (
    <div className="max-w-3xl space-y-6">
      
      {/* Header */}
      <div>
        <h1 className="font-display text-2xl font-extrabold text-[#14243A]">
          Faculty Portal Settings
        </h1>
        <p className="text-xs text-[#667085] mt-1">
          Manage your security credentials and portal notification preferences.
        </p>
      </div>

      {/* Messages */}
      {success && (
        <div className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-xs font-bold text-emerald-800">
          <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
          <span>{success}</span>
        </div>
      )}

      {error && (
        <div className="flex items-center gap-2 rounded-xl border border-red-200 bg-red-50 p-4 text-xs font-bold text-red-700">
          <AlertCircle className="h-4 w-4 shrink-0 text-red-600" />
          <span>{error}</span>
        </div>
      )}

      {/* Password Change Card */}
      <div className="rounded-3xl border border-slate-200/90 bg-white p-6 sm:p-8 shadow-xs space-y-6">
        <div className="flex items-center gap-2.5 border-b border-slate-100 pb-4">
          <KeyRound className="h-5 w-5 text-[#635BDB]" />
          <div>
            <h2 className="font-display text-base font-bold text-[#14243A]">Change Account Password</h2>
            <p className="text-xs text-[#667085]">Update your Firebase Authentication sign-in password.</p>
          </div>
        </div>

        <form onSubmit={handleChangePassword} className="space-y-4 text-xs">
          <div>
            <label className="block font-bold text-[#14243A] mb-1">Current Password</label>
            <div className="relative max-w-md">
              <Lock className="absolute left-3.5 top-3 h-4 w-4 text-[#667085]" />
              <input
                type={showPassword ? 'text' : 'password'}
                required
                placeholder="••••••••••••"
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
                className="w-full rounded-xl border border-slate-200 bg-slate-50 pl-10 pr-10 py-2.5 text-xs text-[#14243A] focus:border-[#635BDB] focus:bg-white focus:outline-none"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 max-w-md">
            <div>
              <label className="block font-bold text-[#14243A] mb-1">New Password</label>
              <div className="relative">
                <Lock className="absolute left-3.5 top-3 h-4 w-4 text-[#667085]" />
                <input
                  type={showPassword ? 'text' : 'password'}
                  required
                  minLength={6}
                  placeholder="••••••••••••"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 pl-10 pr-10 py-2.5 text-xs text-[#14243A] focus:border-[#635BDB] focus:bg-white focus:outline-none"
                />
              </div>
            </div>

            <div>
              <label className="block font-bold text-[#14243A] mb-1">Confirm New Password</label>
              <div className="relative">
                <Lock className="absolute left-3.5 top-3 h-4 w-4 text-[#667085]" />
                <input
                  type={showPassword ? 'text' : 'password'}
                  required
                  minLength={6}
                  placeholder="••••••••••••"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 pl-10 pr-4 py-2.5 text-xs text-[#14243A] focus:border-[#635BDB] focus:bg-white focus:outline-none"
                />
              </div>
            </div>
          </div>

          <div className="pt-2 flex items-center justify-between max-w-md">
            <button
              type="button"
              onClick={() => setShowPassword(!showPassword)}
              className="text-xs font-bold text-[#635BDB] hover:underline flex items-center gap-1"
            >
              {showPassword ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
              <span>{showPassword ? 'Hide Passwords' : 'Show Passwords'}</span>
            </button>

            <button
              type="submit"
              disabled={updating}
              className="inline-flex items-center gap-2 rounded-xl bg-[#14243A] px-5 py-2.5 text-xs font-bold text-white hover:bg-[#1f334f] transition"
            >
              {updating ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin text-[#D5B779]" />
                  <span>Updating Password...</span>
                </>
              ) : (
                <span>Update Password</span>
              )}
            </button>
          </div>
        </form>
      </div>

      {/* Notification Preferences Card */}
      <div className="rounded-3xl border border-slate-200/90 bg-white p-6 sm:p-8 shadow-xs space-y-4">
        <div className="flex items-center gap-2.5 border-b border-slate-100 pb-4">
          <Bell className="h-5 w-5 text-[#36A89A]" />
          <div>
            <h2 className="font-display text-base font-bold text-[#14243A]">Notification Preferences</h2>
            <p className="text-xs text-[#667085]">Manage in-app alert subscriptions for HOD actions.</p>
          </div>
        </div>

        <div className="space-y-3 text-xs">
          <label className="flex items-center justify-between p-3.5 rounded-2xl border border-slate-200 bg-slate-50/50 cursor-pointer">
            <div>
              <p className="font-bold text-[#14243A]">Course Allocation Alerts</p>
              <p className="text-[#667085] text-[11px]">Notify me when HOD assigns a new subject to my account.</p>
            </div>
            <input
              type="checkbox"
              checked={notifyOnSubjectAssignment}
              onChange={(e) => setNotifyOnSubjectAssignment(e.target.checked)}
              className="h-4 w-4 rounded border-slate-300 text-[#36A89A] focus:ring-[#36A89A]"
            />
          </label>

          <label className="flex items-center justify-between p-3.5 rounded-2xl border border-slate-200 bg-slate-50/50 cursor-pointer">
            <div>
              <p className="font-bold text-[#14243A]">Question Paper Review Alerts</p>
              <p className="text-[#667085] text-[11px]">Notify me when HOD approves or rejects a submitted question paper.</p>
            </div>
            <input
              type="checkbox"
              checked={notifyOnQPApproval}
              onChange={(e) => setNotifyOnQPApproval(e.target.checked)}
              className="h-4 w-4 rounded border-slate-300 text-[#36A89A] focus:ring-[#36A89A]"
            />
          </label>
        </div>
      </div>

    </div>
  );
}
