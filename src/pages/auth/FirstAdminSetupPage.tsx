import { useState } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import { 
  createUserWithEmailAndPassword, 
  signInWithEmailAndPassword 
} from 'firebase/auth';
import { doc, setDoc, serverTimestamp } from 'firebase/firestore';
import { auth, db } from '../../lib/firebase';
import { useAuth } from '../../context/AuthContext';
import { 
  ShieldCheck, 
  Lock, 
  Mail, 
  User, 
  AlertCircle, 
  CheckCircle2, 
  Loader2, 
  ArrowLeft,
  ExternalLink
} from 'lucide-react';
import Header from '../../components/layout/Header';
import { formatAuthError, FormattedAuthError } from '../../lib/authErrors';

const BOOTSTRAP_SUPER_ADMIN_EMAIL = 'pallavikencharaddi475@gmail.com';

export default function FirstAdminSetupPage() {
  const navigate = useNavigate();
  const { refreshProfile, user } = useAuth();
  const [fullName, setFullName] = useState('BEC College Administrator');
  const [email, setEmail] = useState(BOOTSTRAP_SUPER_ADMIN_EMAIL);
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [authErrorObj, setAuthErrorObj] = useState<FormattedAuthError | null>(null);
  const [success, setSuccess] = useState(false);

  const handleSetup = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthErrorObj(null);

    if (email.trim().toLowerCase() !== BOOTSTRAP_SUPER_ADMIN_EMAIL.toLowerCase()) {
      setAuthErrorObj({
        title: 'Unauthorized Administrator Email',
        message: `First-Admin initialization is restricted to the designated institutional administrator: ${BOOTSTRAP_SUPER_ADMIN_EMAIL}`,
      });
      return;
    }

    if (password.length < 6) {
      setAuthErrorObj({
        title: 'Password Too Short',
        message: 'Password must be at least 6 characters in length.',
      });
      return;
    }

    setLoading(true);

    try {
      let uid = user?.uid;

      if (!uid) {
        try {
          const cred = await createUserWithEmailAndPassword(auth, email, password);
          uid = cred.user.uid;
        } catch (authErr: any) {
          if (authErr.code === 'auth/email-already-in-use') {
            const cred = await signInWithEmailAndPassword(auth, email, password);
            uid = cred.user.uid;
          } else {
            throw authErr;
          }
        }
      }

      // Provision Admin record in Firestore with SUPER_ADMIN privileges
      await setDoc(doc(db, 'admins', uid), {
        uid,
        fullName: fullName.trim(),
        email: email.trim().toLowerCase(),
        department: 'Institutional Administration',
        role: 'SUPER_ADMIN',
        status: 'ACTIVE',
        createdAt: serverTimestamp(),
      });

      await refreshProfile();
      setSuccess(true);
      setTimeout(() => {
        navigate('/dashboard');
      }, 1500);
    } catch (err: any) {
      setAuthErrorObj(formatAuthError(err));
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="flex min-h-screen flex-col bg-[#FDFCF7]">
      <Header />
      <div className="flex flex-grow items-center justify-center p-4 py-10">
        <div className="w-full max-w-lg">
          {/* Top-Left Screen-Level Back Navigation */}
          <div className="mb-4">
            <button
              type="button"
              onClick={() => navigate('/auth/login')}
              className="inline-flex items-center gap-2 rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-xs font-bold text-[#14243A] shadow-xs hover:bg-slate-50 hover:border-[#635BDB] hover:text-[#635BDB] transition active:scale-95"
              aria-label="Back to Sign In"
            >
              <ArrowLeft className="h-4 w-4 text-[#635BDB]" />
              <span>← Back</span>
            </button>
          </div>

          <div className="w-full rounded-2xl border border-slate-200/90 bg-white p-7 sm:p-9 shadow-md">
            {/* Inside Card Header Badge */}
            <div className="mb-6 flex items-center justify-end">
              <span className="rounded-full border border-[#B59048]/40 bg-[#FDFCF7] px-2.5 py-0.5 text-[10px] font-bold text-[#8C6D2D]">
                Master Setup
              </span>
            </div>

          <div className="mb-6 text-center">
            <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-[#0F172A] text-[#C5A059] shadow-xs">
              <ShieldCheck className="h-6 w-6" />
            </div>
            <h2 className="font-display text-2xl font-bold tracking-tight text-slate-900">
              Initial Super-Admin Setup
            </h2>
            <p className="mt-1 text-xs text-slate-500">
              Basaveshwar Engineering College, Bagalkot — EduGenix AI
            </p>
          </div>

          <div className="mb-6 rounded-xl border border-amber-200 bg-amber-50/80 p-3.5 text-xs text-amber-900 leading-relaxed">
            <p className="font-bold">Institutional Security Standard:</p>
            <p className="mt-0.5">
              To prevent unauthorized privilege escalation, unrestricted Super-Admin access is restricted to the authorized master institutional identity. Subsequent department heads register with department-scoped permissions.
            </p>
          </div>

          {/* Operation Not Allowed Diagnostic Banner */}
          {authErrorObj?.isFirebaseConfigIssue && (
            <div className="mb-6 rounded-2xl border-2 border-amber-300 bg-amber-50/90 p-4 text-xs text-amber-950 shadow-xs">
              <div className="flex items-start gap-2.5">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
                <div className="space-y-1.5">
                  <p className="font-bold text-amber-900 text-sm">
                    {authErrorObj.title}
                  </p>
                  <p className="leading-relaxed">
                    {authErrorObj.message}
                  </p>
                  <p className="font-semibold text-amber-900 pt-1">
                    {authErrorObj.actionHint}
                  </p>
                  {authErrorObj.consoleUrl && (
                    <a
                      href={authErrorObj.consoleUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="mt-2 inline-flex items-center gap-1.5 rounded-lg bg-amber-700 px-3 py-1.5 text-xs font-bold text-white hover:bg-amber-800 transition"
                    >
                      <span>Open Firebase Console Settings</span>
                      <ExternalLink className="h-3.5 w-3.5" />
                    </a>
                  )}
                </div>
              </div>
            </div>
          )}

          {authErrorObj && !authErrorObj.isFirebaseConfigIssue && (
            <div className="mb-6 flex items-start gap-2.5 rounded-xl border border-red-200 bg-red-50 p-4 text-xs text-red-700">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <div>
                <p className="font-bold">{authErrorObj.title}</p>
                <p className="mt-0.5">{authErrorObj.message}</p>
              </div>
            </div>
          )}

          {success && (
            <div className="mb-6 flex items-center gap-2.5 rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-xs text-emerald-800">
              <CheckCircle2 className="h-5 w-5 shrink-0 text-emerald-600" />
              <span>Super Administrator record provisioned successfully! Redirecting to Dashboard...</span>
            </div>
          )}

          <form onSubmit={handleSetup} className="space-y-4 text-xs">
            <div>
              <label className="mb-1 block font-bold uppercase tracking-wider text-slate-700">
                Administrator Full Name
              </label>
              <div className="relative">
                <User className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  type="text"
                  required
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 py-2.5 pl-10 pr-4 text-xs outline-none transition focus:border-slate-900 focus:ring-1 focus:ring-slate-900"
                  placeholder="Prof. / Dr. Full Name"
                />
              </div>
            </div>

            <div>
              <label className="mb-1 block font-bold uppercase tracking-wider text-slate-700">
                Designated Institutional Master Email
              </label>
              <div className="relative">
                <Mail className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 py-2.5 pl-10 pr-4 text-xs outline-none transition focus:border-slate-900 focus:ring-1 focus:ring-slate-900"
                  placeholder="pallavikencharaddi475@gmail.com"
                />
              </div>
              <p className="mt-1 text-[11px] text-slate-400">
                Configured institutional master email: {BOOTSTRAP_SUPER_ADMIN_EMAIL}
              </p>
            </div>

            <div>
              <label className="mb-1 block font-bold uppercase tracking-wider text-slate-700">
                Master Security Password
              </label>
              <div className="relative">
                <Lock className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  type="password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 py-2.5 pl-10 pr-4 text-xs outline-none transition focus:border-slate-900 focus:ring-1 focus:ring-slate-900"
                  placeholder="••••••••••••"
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={loading || success}
              className="mt-6 flex w-full items-center justify-center gap-2 rounded-xl bg-[#0F172A] py-3 text-xs font-bold text-white shadow-sm transition hover:bg-slate-800 disabled:opacity-50"
            >
              {loading && <Loader2 className="h-4 w-4 animate-spin" />}
              {loading ? 'Initializing Super Admin...' : 'Complete First-Admin Setup'}
            </button>
          </form>
        </div>
      </div>
    </div>
  </div>
  );
}
