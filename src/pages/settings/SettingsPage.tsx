import { useState } from 'react';
import { useAuth } from '../../context/AuthContext';
import { doc, updateDoc, serverTimestamp } from 'firebase/firestore';
import { db } from '../../lib/firebase';
import { getDepartmentName } from '../../lib/departments';
import { 
  Settings, 
  ShieldCheck, 
  Bell, 
  Building2, 
  CheckCircle2, 
  AlertCircle,
  Save,
  Loader2
} from 'lucide-react';

export default function SettingsPage() {
  const { adminProfile, user, refreshProfile } = useAuth();

  const [notifyRequests, setNotifyRequests] = useState(
    adminProfile?.preferences?.notifyOnFacultyRequest ?? true
  );
  const [notifyEnrollment, setNotifyEnrollment] = useState(
    adminProfile?.preferences?.notifyOnStudentImport ?? true
  );
  const [notifyStatus, setNotifyStatus] = useState(
    adminProfile?.preferences?.notifyOnStatusChange ?? true
  );

  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;

    setSaving(true);
    setMsg(null);

    try {
      await updateDoc(doc(db, 'admins', user.uid), {
        preferences: {
          notifyOnFacultyRequest: notifyRequests,
          notifyOnStudentImport: notifyEnrollment,
          notifyOnStatusChange: notifyStatus,
        },
        updatedAt: serverTimestamp(),
      });

      await refreshProfile();
      setMsg('Department portal settings saved successfully.');
    } catch (err: any) {
      console.error('Error saving settings:', err);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6 max-w-4xl mx-auto">
      <div>
        <h1 className="font-display text-2xl font-extrabold text-[#14243A]">
          Department Portal Settings
        </h1>
        <p className="text-xs text-[#667085] mt-1">
          Notification preferences and operational security controls for {getDepartmentName(adminProfile?.department || '')}.
        </p>
      </div>

      {msg && (
        <div className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-xs font-bold text-emerald-800">
          <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
          <span>{msg}</span>
        </div>
      )}

      <form onSubmit={handleSaveSettings} className="space-y-6">
        {/* Notification Settings */}
        <div className="rounded-3xl border border-slate-200/90 bg-white p-6 sm:p-8 shadow-xs space-y-4">
          <div className="flex items-center gap-2 border-b border-slate-100 pb-3">
            <Bell className="h-5 w-5 text-[#635BDB]" />
            <h2 className="font-display text-base font-bold text-[#14243A]">
              Notification Preferences
            </h2>
          </div>

          <div className="space-y-3">
            <label className="flex items-center justify-between p-3 rounded-2xl border border-slate-200 bg-slate-50/50 cursor-pointer">
              <div>
                <p className="text-xs font-bold text-[#14243A]">Faculty Registration Alerts</p>
                <p className="text-[11px] text-[#667085]">Receive real-time notifications when a new faculty member registers.</p>
              </div>
              <input
                type="checkbox"
                checked={notifyRequests}
                onChange={(e) => setNotifyRequests(e.target.checked)}
                className="h-4 w-4 rounded border-slate-300 text-[#635BDB] focus:ring-[#635BDB]"
              />
            </label>

            <label className="flex items-center justify-between p-3 rounded-2xl border border-slate-200 bg-slate-50/50 cursor-pointer">
              <div>
                <p className="text-xs font-bold text-[#14243A]">Student Excel Enrollment Logs</p>
                <p className="text-[11px] text-[#667085]">Receive summary alerts after batch student enrollment commits.</p>
              </div>
              <input
                type="checkbox"
                checked={notifyEnrollment}
                onChange={(e) => setNotifyEnrollment(e.target.checked)}
                className="h-4 w-4 rounded border-slate-300 text-[#635BDB] focus:ring-[#635BDB]"
              />
            </label>

            <label className="flex items-center justify-between p-3 rounded-2xl border border-slate-200 bg-slate-50/50 cursor-pointer">
              <div>
                <p className="text-xs font-bold text-[#14243A]">Status & Audit Change Logs</p>
                <p className="text-[11px] text-[#667085]">Receive alerts when faculty status changes occur.</p>
              </div>
              <input
                type="checkbox"
                checked={notifyStatus}
                onChange={(e) => setNotifyStatus(e.target.checked)}
                className="h-4 w-4 rounded border-slate-300 text-[#635BDB] focus:ring-[#635BDB]"
              />
            </label>
          </div>
        </div>

        {/* Security Summary */}
        <div className="rounded-3xl border border-slate-200/90 bg-white p-6 sm:p-8 shadow-xs space-y-4">
          <div className="flex items-center gap-2 border-b border-slate-100 pb-3">
            <ShieldCheck className="h-5 w-5 text-[#36A89A]" />
            <h2 className="font-display text-base font-bold text-[#14243A]">
              Security & Authorization Status
            </h2>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
            <div className="p-4 rounded-2xl border border-slate-200 bg-slate-50">
              <span className="font-bold text-[#667085]">Authentication Engine</span>
              <p className="font-bold text-[#14243A] mt-0.5">Firebase Auth (Encrypted Tokens)</p>
            </div>

            <div className="p-4 rounded-2xl border border-slate-200 bg-slate-50">
              <span className="font-bold text-[#667085]">Firestore Security Rules</span>
              <p className="font-bold text-emerald-700 mt-0.5">Department ABAC Enforced</p>
            </div>
          </div>
        </div>

        <div className="flex justify-end">
          <button
            type="submit"
            disabled={saving}
            className="inline-flex items-center gap-2 rounded-xl bg-[#14243A] px-6 py-2.5 text-xs font-bold text-white hover:bg-[#1f334f] transition shadow-xs"
          >
            {saving ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin text-[#D5B779]" />
                <span>Saving Preferences...</span>
              </>
            ) : (
              <>
                <Save className="h-4 w-4 text-[#D5B779]" />
                <span>Save Portal Settings</span>
              </>
            )}
          </button>
        </div>
      </form>
    </div>
  );
}
