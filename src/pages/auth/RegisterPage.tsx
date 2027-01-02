import { useState, useRef } from 'react';
import { useSearchParams, useNavigate, Link } from 'react-router-dom';
import { createUserWithEmailAndPassword } from 'firebase/auth';
import { doc, setDoc, serverTimestamp, addDoc, collection } from 'firebase/firestore';
import { auth, db } from '../../lib/firebase';
import { useAuth } from '../../context/AuthContext';
import { 
  User, 
  Mail, 
  School, 
  Briefcase, 
  Lock, 
  Eye, 
  EyeOff, 
  Loader2, 
  AlertCircle, 
  ArrowLeft,
  Camera,
  X,
  UploadCloud,
  CheckCircle2,
  FileText,
  Layers,
  BarChart2,
  BookOpen,
  ExternalLink
} from 'lucide-react';
import { DEPARTMENTS, getDepartmentName, getDepartmentById, getCanonicalDepartmentLabel, normalizeDepartmentId } from '../../lib/departments';
import { formatAuthError, FormattedAuthError } from '../../lib/authErrors';
import { validateProfileImage, readFileAsDataUrl, uploadProfilePhoto } from '../../lib/profileStorage';

/**
 * Classical institution / temple colonnade icon in gold
 */
function ClassicalBuildingIcon({ className = "h-6 w-6 text-[#F5A623]" }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M3 21h18" />
      <path d="M5 21V11" />
      <path d="M9 21V11" />
      <path d="M15 21V11" />
      <path d="M19 21V11" />
      <path d="M2 11h20" />
      <path d="M12 2L2 7h20L12 2z" />
    </svg>
  );
}

/**
 * Golden tilted mortarboard graduation cap with swoosh and sparkle star
 */
function GoldenEduGenixCap({ className = "h-14 w-14" }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 72 72" fill="none" xmlns="http://www.w3.org/2000/svg">
      <defs>
        <linearGradient id="goldGradReg" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#FFF275" />
          <stop offset="45%" stopColor="#F5B324" />
          <stop offset="100%" stopColor="#C97A00" />
        </linearGradient>
        <linearGradient id="trailGradReg" x1="0%" y1="100%" x2="100%" y2="0%">
          <stop offset="0%" stopColor="#F5B324" stopOpacity="0.1" />
          <stop offset="60%" stopColor="#FFE066" stopOpacity="0.8" />
          <stop offset="100%" stopColor="#FFFFFF" stopOpacity="1" />
        </linearGradient>
      </defs>
      <polygon points="36,12 63,26 36,40 9,26" fill="none" stroke="url(#goldGradReg)" strokeWidth="4" strokeLinejoin="round" />
      <path d="M19 33v11c0 6.5 7.6 11.5 17 11.5s17-5 17-11.5V33" fill="none" stroke="url(#goldGradReg)" strokeWidth="4" strokeLinecap="round" />
      <path d="M57 30v17" stroke="url(#goldGradReg)" strokeWidth="3" strokeLinecap="round" />
      <circle cx="57" cy="49" r="2.5" fill="url(#goldGradReg)" />
      <path d="M34 16 C 48 8, 62 14, 65 21" stroke="url(#trailGradReg)" strokeWidth="2.2" strokeLinecap="round" strokeDasharray="1.5 2" />
      <path d="M65 21 Q 65 17 68.5 17 Q 65 17 65 13 Q 65 17 61.5 17 Q 65 17 65 21 Z" fill="#FFEAA7" />
    </svg>
  );
}

export default function RegisterPage() {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const branchFromUrl = searchParams.get('branch') || '';
  const { refreshProfile } = useAuth();

  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [department, setDepartment] = useState(() => normalizeDepartmentId(branchFromUrl) || branchFromUrl || 'aiml');
  const [designation, setDesignation] = useState('Professor & Head of Department (HOD)');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  // Profile Photo Upload State
  const [selectedImageFile, setSelectedImageFile] = useState<File | null>(null);
  const [imagePreviewUrl, setImagePreviewUrl] = useState<string | null>(null);
  const [photoError, setPhotoError] = useState<string | null>(null);
  const [storageConsoleUrl, setStorageConsoleUrl] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [loading, setLoading] = useState(false);
  const [authErrorObj, setAuthErrorObj] = useState<FormattedAuthError | null>(null);

  const selectedDeptObj = getDepartmentById(department);

  const handleBack = () => {
    navigate(department ? `/auth/login?branch=${department}&portal=hod` : '/auth/login?portal=hod');
  };

  const handleImageFileSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setPhotoError(null);
    setStorageConsoleUrl(null);
    const val = validateProfileImage(file);
    if (!val.valid) {
      setPhotoError(val.error || 'Invalid image file.');
      return;
    }

    try {
      const dataUrl = await readFileAsDataUrl(file);
      setSelectedImageFile(file);
      setImagePreviewUrl(dataUrl);
    } catch {
      setPhotoError('Could not generate preview for image file.');
    }
  };

  const handleRemovePhoto = () => {
    setSelectedImageFile(null);
    setImagePreviewUrl(null);
    setPhotoError(null);
    setStorageConsoleUrl(null);
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  };

  const handleRegisterHOD = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setAuthErrorObj(null);
    setPhotoError(null);
    setStorageConsoleUrl(null);

    if (password.length < 6) {
      setAuthErrorObj({
        title: 'Password Too Short',
        message: 'Password must be at least 6 characters in length to meet institutional security guidelines.',
      });
      setLoading(false);
      return;
    }

    if (password !== confirmPassword) {
      setAuthErrorObj({
        title: 'Passwords Do Not Match',
        message: 'The confirmation password does not match the password entered above.',
      });
      setLoading(false);
      return;
    }

    try {
      // 1. Create real account in Firebase Authentication
      const cred = await createUserWithEmailAndPassword(auth, email.trim(), password);
      const uid = cred.user.uid;

      // 2. Upload Profile Photo to Firebase Storage if selected
      let finalPhotoUrl = '';
      if (selectedImageFile) {
        const photoRes = await uploadProfilePhoto(selectedImageFile, uid);
        if (photoRes.success) {
          finalPhotoUrl = photoRes.url;
        } else {
          setPhotoError(photoRes.error || 'Failed to upload photo to Firebase Storage.');
          if (photoRes.consoleUrl) {
            setStorageConsoleUrl(photoRes.consoleUrl);
          }
          finalPhotoUrl = '';
        }
      }

      // 3. Determine Role:
      const isSuperAdminEmail = email.trim().toLowerCase() === 'pallavikencharaddi475@gmail.com';
      const assignedRole: 'SUPER_ADMIN' | 'HOD' = isSuperAdminEmail ? 'SUPER_ADMIN' : 'HOD';

      // 4. Persist Admin record in Firestore (/admins/{uid})
      const canonicalDept = isSuperAdminEmail
        ? 'Institutional Administration'
        : normalizeDepartmentId(department) || department;

      await setDoc(doc(db, 'admins', uid), {
        uid,
        fullName: fullName.trim(),
        email: email.trim().toLowerCase(),
        department: canonicalDept,
        designation,
        role: assignedRole,
        status: 'ACTIVE',
        profileImageUrl: finalPhotoUrl,
        photoURL: finalPhotoUrl,
        createdAt: serverTimestamp(),
      });

      // 5. Create Audit Log
      await addDoc(collection(db, 'audit_logs'), {
        actorUid: uid,
        actorEmail: email.trim().toLowerCase(),
        action: 'HOD_REGISTRATION',
        targetEntity: 'Admin',
        targetId: uid,
        details: `Registered new HOD account for ${fullName.trim()} (${assignedRole} - ${department})`,
        timestamp: serverTimestamp(),
      });

      // 6. Create System Notification
      await addDoc(collection(db, 'notifications'), {
        recipientUid: uid,
        department: department,
        title: 'HOD Portal Activated',
        message: `Welcome to EduGenix AI. Your administrative session for ${getDepartmentName(department)} is now active.`,
        isRead: false,
        createdAt: serverTimestamp(),
      });

      // 7. Refresh Auth context profile and route directly to dashboard
      await refreshProfile();
      navigate('/dashboard');
    } catch (err: any) {
      const formatted = formatAuthError(err);
      setAuthErrorObj(formatted);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="relative min-h-screen w-full bg-[#030914] text-white flex flex-col justify-between overflow-x-hidden select-none font-sans">
      {/* Background Ambient Glows and Gradient Canvas */}
      <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_top_left,#0b2347_0%,#051022_50%,#020611_100%)]" />

      {/* Top-Left Ambient Blue Glow Arc */}
      <div className="pointer-events-none absolute -top-40 -left-40 w-96 h-96 rounded-full bg-blue-600/15 blur-3xl" />

      {/* Center Subtle Blue Radial */}
      <div className="pointer-events-none absolute top-1/3 left-1/3 w-[600px] h-[600px] rounded-full bg-[#0055ff]/5 blur-[120px]" />

      {/* Sweeping Golden Metallic Fluid Wave at Bottom */}
      <div className="pointer-events-none absolute bottom-0 left-0 right-0 h-48 md:h-64 overflow-hidden z-0">
        <svg
          className="w-full h-full"
          viewBox="0 0 1440 320"
          preserveAspectRatio="none"
          fill="none"
          xmlns="http://www.w3.org/2000/svg"
        >
          <defs>
            <linearGradient id="goldWaveGradReg" x1="0%" y1="50%" x2="100%" y2="50%">
              <stop offset="0%" stopColor="#1E3A8A" stopOpacity="0.4" />
              <stop offset="20%" stopColor="#D4AF37" stopOpacity="0.8" />
              <stop offset="50%" stopColor="#FFDF73" stopOpacity="0.95" />
              <stop offset="70%" stopColor="#D4AF37" stopOpacity="0.8" />
              <stop offset="100%" stopColor="#0284C7" stopOpacity="0.3" />
            </linearGradient>
            <linearGradient id="blueWaveGlowReg" x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor="#00A3FF" stopOpacity="0.8" />
              <stop offset="50%" stopColor="#0066FF" stopOpacity="0.5" />
              <stop offset="100%" stopColor="#002266" stopOpacity="0" />
            </linearGradient>
          </defs>
          <path
            d="M-50,260 C 200,190 400,310 700,240 C 980,180 1200,300 1500,230 L 1500,350 L -50,350 Z"
            fill="url(#blueWaveGlowReg)"
            opacity="0.35"
          />
          <path
            d="M-40,285 C 220,225 450,315 750,265 C 1050,215 1250,310 1500,270"
            stroke="url(#goldWaveGradReg)"
            strokeWidth="3.5"
            filter="drop-shadow(0 0 10px rgba(255, 215, 0, 0.6))"
          />
          <path
            d="M-40,300 C 240,245 460,335 770,285 C 1080,235 1270,325 1500,290"
            stroke="#00A3FF"
            strokeWidth="1.5"
            strokeOpacity="0.7"
            filter="drop-shadow(0 0 8px rgba(0, 163, 255, 0.7))"
          />
        </svg>
      </div>

      {/* Top Header Bar */}
      <header className="relative z-20 w-full px-6 py-4 flex items-center justify-between">
        <button
          type="button"
          onClick={handleBack}
          className="inline-flex items-center gap-2 rounded-xl border border-white/10 bg-white/5 hover:bg-white/10 px-3.5 py-1.5 text-xs font-semibold text-slate-300 hover:text-white backdrop-blur-md transition cursor-pointer"
        >
          <ArrowLeft className="h-3.5 w-3.5 text-[#00A3FF]" />
          <span>Back to Sign In</span>
        </button>

        <div className="flex items-center gap-2 rounded-xl border border-white/10 bg-[#0B172E]/70 px-3 py-1.5 backdrop-blur-md">
          <span className="text-[11px] font-semibold text-slate-400">Department:</span>
          <span className="text-xs font-bold text-amber-400">
            {selectedDeptObj?.code || department.toUpperCase()}
          </span>
          <span className="text-[11px] text-slate-300 hidden md:inline">
            — {selectedDeptObj?.name || getCanonicalDepartmentLabel(department)}
          </span>
        </div>
      </header>

      {/* Main Split-Screen Workspace */}
      <main className="relative z-10 flex-grow flex items-center justify-center px-4 sm:px-6 lg:px-10 py-4 md:py-8">
        <div className="w-full max-w-7xl grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-10 items-center">
          
          {/* ===================================================================
              LEFT SIDE: College Emblem, EduGenix AI Identity, Features, Campus Photo
             =================================================================== */}
          <div className="lg:col-span-6 xl:col-span-6 flex flex-col justify-between space-y-6 lg:space-y-7">
            {/* 1. College Crest and Formal Name */}
            <div className="flex items-center gap-4">
              <div className="relative shrink-0">
                <div className="w-20 h-20 md:w-22 md:h-22 rounded-full p-1 bg-gradient-to-tr from-[#D4AF37] via-[#FFDF73] to-[#AA7C11] shadow-[0_0_20px_rgba(212,175,55,0.4)]">
                  <div className="w-full h-full rounded-full bg-white flex items-center justify-center p-1.5 border border-[#8C6B1F]">
                    <img
                      src="/assets/bec_logo.png"
                      alt="Basaveshwar Engineering College Crest"
                      className="w-full h-full object-contain"
                    />
                  </div>
                </div>
              </div>

              <div className="h-16 w-[1.5px] bg-white/20" />

              <div>
                <h2 className="font-serif text-xl sm:text-2xl md:text-[26px] font-extrabold tracking-wider uppercase text-white leading-tight">
                  Basaveshwar
                </h2>
                <h2 className="font-serif text-xl sm:text-2xl md:text-[26px] font-extrabold tracking-wider uppercase text-white leading-tight">
                  Engineering College
                </h2>
                <p className="text-xs sm:text-sm text-slate-300 font-medium tracking-wide mt-0.5">
                  Bagalkote, Karnataka
                </p>
              </div>
            </div>

            {/* 2. EduGenix AI Branding */}
            <div className="flex flex-col">
              <div className="flex items-center gap-2">
                <GoldenEduGenixCap className="h-12 w-12 md:h-14 md:w-14 shrink-0 -ml-1" />
              </div>
              <h1 className="font-sans italic font-extrabold text-3xl sm:text-4xl md:text-5xl tracking-tight text-white mt-1">
                EduGenix <span className="text-[#00A3FF]">AI</span>
              </h1>
              <p className="text-sm sm:text-base md:text-lg text-slate-200 font-medium tracking-wide mt-1">
                Intelligent Academic & Examination Platform
              </p>
            </div>

            {/* 3. Four Feature Cards Grid */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-1">
              <div className="rounded-xl border border-white/10 bg-[#081730]/75 p-3 text-center flex flex-col items-center justify-center backdrop-blur-md shadow-md hover:border-blue-400/40 transition">
                <FileText className="h-6 w-6 text-[#00A3FF]" />
                <span className="text-[11px] font-semibold text-slate-100 leading-tight mt-2 text-center">
                  Question Paper<br />Generation
                </span>
              </div>

              <div className="rounded-xl border border-white/10 bg-[#081730]/75 p-3 text-center flex flex-col items-center justify-center backdrop-blur-md shadow-md hover:border-blue-400/40 transition">
                <Layers className="h-6 w-6 text-[#00A3FF]" />
                <span className="text-[11px] font-semibold text-slate-100 leading-tight mt-2 text-center">
                  Answer Script<br />Evaluation
                </span>
              </div>

              <div className="rounded-xl border border-white/10 bg-[#081730]/75 p-3 text-center flex flex-col items-center justify-center backdrop-blur-md shadow-md hover:border-blue-400/40 transition">
                <BarChart2 className="h-6 w-6 text-[#00A3FF]" />
                <span className="text-[11px] font-semibold text-slate-100 leading-tight mt-2 text-center">
                  Academic<br />Analytics
                </span>
              </div>

              <div className="rounded-xl border border-white/10 bg-[#081730]/75 p-3 text-center flex flex-col items-center justify-center backdrop-blur-md shadow-md hover:border-blue-400/40 transition">
                <BookOpen className="h-6 w-6 text-[#00A3FF]" />
                <span className="text-[11px] font-semibold text-slate-100 leading-tight mt-2 text-center">
                  Learning<br />Resources
                </span>
              </div>
            </div>

            {/* 4. College Campus Building Photograph */}
            <div className="relative rounded-2xl overflow-hidden border border-white/15 shadow-[0_15px_35px_rgba(0,0,0,0.6)] group">
              <img
                src="/assets/bec_original_campus.png"
                alt="Basaveshwar Engineering College Campus"
                className="w-full h-44 sm:h-52 md:h-60 object-cover object-center transform group-hover:scale-[1.02] transition duration-700"
              />
              <div className="absolute inset-0 bg-gradient-to-t from-black/60 via-transparent to-transparent pointer-events-none" />
            </div>
          </div>

          {/* ===================================================================
              RIGHT SIDE: Glassmorphism Registration Card
             =================================================================== */}
          <div className="lg:col-span-6 xl:col-span-6 flex justify-center">
            <div className="relative w-full max-w-xl p-[2px] rounded-[2.2rem] bg-gradient-to-br from-[#E5B54F] via-[#0055D4]/40 to-[#E5B54F] shadow-[0_0_50px_rgba(0,102,255,0.25)]">
              <div className="relative w-full rounded-[2.1rem] bg-[#071329]/92 backdrop-blur-2xl p-6 sm:p-8 md:p-10 text-white flex flex-col justify-between">
                
                {/* Header Section */}
                <div className="text-center space-y-1 mb-5">
                  <h2 className="font-display text-2xl sm:text-3xl font-extrabold tracking-tight text-white">
                    Welcome to EduGenix <span className="text-[#00A3FF]">AI</span>
                  </h2>
                  <p className="text-xs sm:text-sm text-slate-300">
                    Register for Head of Department (HOD) Portal Access
                  </p>
                </div>

                {/* Sub-Header: Golden Temple Icon & Registration Title */}
                <div className="flex items-start gap-3 mb-5 p-3 rounded-xl bg-white/[0.04] border border-white/10">
                  <div className="mt-0.5">
                    <ClassicalBuildingIcon className="h-6 w-6 text-[#F5A623]" />
                  </div>
                  <div>
                    <h3 className="font-display text-base sm:text-lg font-bold text-white">
                      HOD Account Registration
                    </h3>
                    <p className="text-xs text-slate-300 mt-0.5">
                      Enter your official credentials to create your administrative session
                    </p>
                  </div>
                </div>

                {/* Diagnostic and Auth Errors */}
                {authErrorObj && (
                  <div className="mb-4 flex items-start gap-2.5 rounded-xl border border-red-500/30 bg-red-950/40 p-3.5 text-xs text-red-200">
                    <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-400" />
                    <div>
                      <p className="font-bold text-red-300">{authErrorObj.title}</p>
                      <p className="mt-0.5">{authErrorObj.message}</p>
                    </div>
                  </div>
                )}

                {photoError && (
                  <div className="mb-4 flex items-start gap-2.5 rounded-xl border border-amber-500/30 bg-amber-950/40 p-3 text-xs text-amber-200">
                    <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
                    <div className="space-y-1">
                      <p>{photoError}</p>
                      {storageConsoleUrl && (
                        <a
                          href={storageConsoleUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 text-[11px] font-bold text-amber-300 underline"
                        >
                          <span>Open Storage Settings</span>
                          <ExternalLink className="h-3 w-3" />
                        </a>
                      )}
                    </div>
                  </div>
                )}

                {/* Registration Form */}
                <form onSubmit={handleRegisterHOD} className="space-y-3.5">
                  {/* Full Name */}
                  <div>
                    <label className="block text-[11px] font-bold text-slate-300 uppercase tracking-wider mb-1">
                      Full Name (with Title)
                    </label>
                    <div className="relative">
                      <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none">
                        <User className="h-4 w-4 text-slate-400" />
                      </div>
                      <input
                        type="text"
                        required
                        placeholder="e.g., Dr. Ramesh Kulkarni"
                        value={fullName}
                        onChange={(e) => setFullName(e.target.value)}
                        className="w-full bg-[#0A182E]/90 border border-white/20 rounded-xl pl-11 pr-4 py-2.5 text-sm text-white placeholder-slate-400 focus:outline-none focus:border-[#00A3FF] focus:ring-1 focus:ring-[#00A3FF]/40 transition"
                      />
                    </div>
                  </div>

                  {/* Official Institutional Email */}
                  <div>
                    <label className="block text-[11px] font-bold text-slate-300 uppercase tracking-wider mb-1">
                      Official Email Address
                    </label>
                    <div className="relative">
                      <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none">
                        <Mail className="h-4 w-4 text-slate-400" />
                      </div>
                      <input
                        type="email"
                        required
                        placeholder="hod.dept@becbgk.edu"
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        className="w-full bg-[#0A182E]/90 border border-white/20 rounded-xl pl-11 pr-4 py-2.5 text-sm text-white placeholder-slate-400 focus:outline-none focus:border-[#00A3FF] focus:ring-1 focus:ring-[#00A3FF]/40 transition"
                      />
                    </div>
                  </div>

                  {/* Department & Designation Grid */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-[11px] font-bold text-slate-300 uppercase tracking-wider mb-1">
                        Department
                      </label>
                      <div className="relative">
                        <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none">
                          <School className="h-4 w-4 text-[#F5A623]" />
                        </div>
                        <select
                          value={normalizeDepartmentId(department) || department}
                          onChange={(e) => setDepartment(e.target.value)}
                          className="w-full bg-[#0A182E]/90 border border-white/20 rounded-xl pl-11 pr-3 py-2.5 text-xs font-semibold text-white focus:outline-none focus:border-[#00A3FF] transition cursor-pointer"
                        >
                          {DEPARTMENTS.map((d) => (
                            <option key={d.id} value={d.id} className="bg-[#0b172e] text-white">
                              {d.code} - {d.name}
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>

                    <div>
                      <label className="block text-[11px] font-bold text-slate-300 uppercase tracking-wider mb-1">
                        Designation
                      </label>
                      <div className="relative">
                        <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none">
                          <Briefcase className="h-4 w-4 text-slate-400" />
                        </div>
                        <input
                          type="text"
                          required
                          value={designation}
                          onChange={(e) => setDesignation(e.target.value)}
                          className="w-full bg-[#0A182E]/90 border border-white/20 rounded-xl pl-11 pr-4 py-2.5 text-xs text-white placeholder-slate-400 focus:outline-none focus:border-[#00A3FF] transition"
                        />
                      </div>
                    </div>
                  </div>

                  {/* Password & Confirm Password Grid */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-[11px] font-bold text-slate-300 uppercase tracking-wider mb-1">
                        Password
                      </label>
                      <div className="relative">
                        <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none">
                          <Lock className="h-4 w-4 text-slate-400" />
                        </div>
                        <input
                          type={showPassword ? 'text' : 'password'}
                          required
                          placeholder="Min. 6 chars"
                          value={password}
                          onChange={(e) => setPassword(e.target.value)}
                          className="w-full bg-[#0A182E]/90 border border-white/20 rounded-xl pl-11 pr-10 py-2.5 text-xs text-white placeholder-slate-400 focus:outline-none focus:border-[#00A3FF] transition"
                        />
                        <button
                          type="button"
                          onClick={() => setShowPassword(!showPassword)}
                          className="absolute inset-y-0 right-0 pr-3 flex items-center text-slate-400 hover:text-white transition cursor-pointer"
                        >
                          {showPassword ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                        </button>
                      </div>
                    </div>

                    <div>
                      <label className="block text-[11px] font-bold text-slate-300 uppercase tracking-wider mb-1">
                        Confirm Password
                      </label>
                      <div className="relative">
                        <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none">
                          <Lock className="h-4 w-4 text-slate-400" />
                        </div>
                        <input
                          type={showPassword ? 'text' : 'password'}
                          required
                          placeholder="Repeat password"
                          value={confirmPassword}
                          onChange={(e) => setConfirmPassword(e.target.value)}
                          className="w-full bg-[#0A182E]/90 border border-white/20 rounded-xl pl-11 pr-4 py-2.5 text-xs text-white placeholder-slate-400 focus:outline-none focus:border-[#00A3FF] transition"
                        />
                      </div>
                    </div>
                  </div>

                  {/* Profile Photo (Optional) */}
                  <div className="rounded-xl border border-white/10 bg-white/[0.03] p-3">
                    <label className="block text-[11px] font-bold text-slate-300 mb-1.5">
                      Profile Photograph (Optional)
                    </label>
                    <div className="flex items-center gap-3">
                      {imagePreviewUrl ? (
                        <div className="relative h-12 w-12 rounded-full overflow-hidden border-2 border-[#00A3FF]">
                          <img src={imagePreviewUrl} alt="Preview" className="h-full w-full object-cover" />
                          <button
                            type="button"
                            onClick={handleRemovePhoto}
                            className="absolute inset-0 bg-black/60 flex items-center justify-center opacity-0 hover:opacity-100 transition text-white"
                          >
                            <X className="h-4 w-4" />
                          </button>
                        </div>
                      ) : (
                        <div className="h-12 w-12 rounded-full bg-white/5 border border-white/15 flex items-center justify-center text-slate-400">
                          <Camera className="h-5 w-5" />
                        </div>
                      )}

                      <div className="flex-1">
                        <input
                          ref={fileInputRef}
                          type="file"
                          accept="image/jpeg,image/png,image/webp"
                          onChange={handleImageFileSelect}
                          className="hidden"
                          id="hod-profile-photo"
                        />
                        <label
                          htmlFor="hod-profile-photo"
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-white/15 bg-white/5 hover:bg-white/10 text-xs font-semibold text-slate-200 cursor-pointer transition"
                        >
                          <UploadCloud className="h-3.5 w-3.5 text-[#00A3FF]" />
                          <span>{selectedImageFile ? 'Change Photo' : 'Select Photo (JPG, PNG)'}</span>
                        </label>
                      </div>
                    </div>
                  </div>

                  {/* Submit Button */}
                  <button
                    type="submit"
                    disabled={loading}
                    className="w-full mt-2 inline-flex items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-[#0072FF] via-[#0088FF] to-[#0099FF] hover:from-[#0062E0] hover:to-[#0088FF] py-3.5 px-6 text-sm font-bold text-white shadow-[0_0_25px_rgba(0,114,255,0.45)] hover:shadow-[0_0_35px_rgba(0,114,255,0.65)] transition active:scale-[0.99] disabled:opacity-70 cursor-pointer"
                  >
                    {loading ? (
                      <>
                        <Loader2 className="h-4 w-4 animate-spin text-white" />
                        <span>Provisioning HOD Account...</span>
                      </>
                    ) : (
                      <>
                        <CheckCircle2 className="h-4 w-4" />
                        <span>Register HOD Account</span>
                      </>
                    )}
                  </button>
                </form>

                {/* Footer Sign-in Link */}
                <div className="mt-5 pt-4 border-t border-white/10 flex items-center justify-center gap-3 text-xs sm:text-sm">
                  <span className="text-slate-300">Already registered as HOD?</span>
                  <span className="text-slate-600">|</span>
                  <Link
                    to={department ? `/auth/login?branch=${department}&portal=hod` : '/auth/login?portal=hod'}
                    className="font-semibold text-[#00A3FF] hover:text-white transition"
                  >
                    Sign In to HOD Portal
                  </Link>
                </div>

              </div>
            </div>
          </div>

        </div>
      </main>

      {/* Footer Minimal Institutional Credit */}
      <footer className="relative z-10 w-full py-3 text-center text-[11px] text-slate-500">
        Basaveshwar Engineering College, Bagalkote · Autonomous Institution under VTU
      </footer>
    </div>
  );
}
