import React, { useState, useEffect } from 'react';
import { useSearchParams, useNavigate, Link } from 'react-router-dom';
import { signInWithEmailAndPassword, sendPasswordResetEmail, signOut, UserCredential } from 'firebase/auth';
import { doc, updateDoc, serverTimestamp } from 'firebase/firestore';
import { auth, db } from '../../lib/firebase';
import {
  useAuth,
  findAdminProfileRecord,
  findFacultyProfileRecord,
} from '../../context/AuthContext';
import {
  Lock,
  Mail,
  Eye,
  EyeOff,
  Loader2,
  AlertCircle,
  ShieldAlert,
  CheckCircle2,
  ArrowLeft,
  ExternalLink,
  UserPlus,
  GraduationCap,
  BookOpen,
  FileText,
  Layers,
  BarChart2,
} from 'lucide-react';
import {
  getDepartmentById,
  getCanonicalDepartmentLabel,
  areDepartmentsEqual,
  normalizeDepartmentId,
  DEPARTMENTS,
} from '../../lib/departments';
import { formatAuthError, FormattedAuthError } from '../../lib/authErrors';
import {
  findStudentByEmail,
  invalidateStudentLookupCache,
  retryStudentAccountProvisioning,
} from '../../lib/studentAuthService';

type LoginPortalMode = 'hod' | 'faculty' | 'student';

function resolveInitialLoginMode(portalParam: string | null): LoginPortalMode {
  const normalized = String(portalParam || '').trim().toLowerCase();
  if (normalized === 'student') return 'student';
  if (normalized === 'faculty') return 'faculty';
  return 'hod';
}

/**
 * Exact HOD tree/hierarchy node icon from the uploaded reference design
 */
function HodNodeIcon({ className = "h-5 w-5" }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="12" cy="5" r="2.5" />
      <path d="M12 7.5v4" />
      <path d="M7 11.5h10" />
      <path d="M7 11.5v4" />
      <path d="M17 11.5v4" />
      <circle cx="7" cy="18" r="2.5" />
      <circle cx="17" cy="18" r="2.5" />
    </svg>
  );
}

/**
 * Classical institution / temple colonnade icon in gold from reference design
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
 * Sign In button arrow in rounded frame from reference design
 */
function SignInArrowIcon({ className = "h-5 w-5" }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
      <rect x="3" y="3" width="18" height="18" rx="5" />
      <path d="M10 12h7" />
      <path d="M14 9l3 3-3 3" />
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
        <linearGradient id="goldGrad" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#FFF275" />
          <stop offset="45%" stopColor="#F5B324" />
          <stop offset="100%" stopColor="#C97A00" />
        </linearGradient>
        <linearGradient id="trailGrad" x1="0%" y1="100%" x2="100%" y2="0%">
          <stop offset="0%" stopColor="#F5B324" stopOpacity="0.1" />
          <stop offset="60%" stopColor="#FFE066" stopOpacity="0.8" />
          <stop offset="100%" stopColor="#FFFFFF" stopOpacity="1" />
        </linearGradient>
      </defs>
      {/* Mortarboard Diamond */}
      <polygon points="36,12 63,26 36,40 9,26" fill="none" stroke="url(#goldGrad)" strokeWidth="4" strokeLinejoin="round" />
      {/* Cap Skullcap Base */}
      <path d="M19 33v11c0 6.5 7.6 11.5 17 11.5s17-5 17-11.5V33" fill="none" stroke="url(#goldGrad)" strokeWidth="4" strokeLinecap="round" />
      {/* Tassel */}
      <path d="M57 30v17" stroke="url(#goldGrad)" strokeWidth="3" strokeLinecap="round" />
      <circle cx="57" cy="49" r="2.5" fill="url(#goldGrad)" />
      {/* Swoosh Starburst Trail */}
      <path d="M34 16 C 48 8, 62 14, 65 21" stroke="url(#trailGrad)" strokeWidth="2.2" strokeLinecap="round" strokeDasharray="1.5 2" />
      {/* Four-Point Sparkle Star */}
      <path d="M65 21 Q 65 17 68.5 17 Q 65 17 65 13 Q 65 17 61.5 17 Q 65 17 65 21 Z" fill="#FFEAA7" />
    </svg>
  );
}

export default function LoginPage() {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const branch = searchParams.get('branch');
  const portalParam = searchParams.get('portal');
  const { needsFirstAdminSetup, refreshProfile, setActivePortal, applyAuthenticatedProfile } = useAuth();

  const [selectedDepartment, setSelectedDepartment] = useState<string>(() => {
    return branch || 'aiml';
  });

  const [loginMode, setLoginMode] = useState<LoginPortalMode>(() =>
    resolveInitialLoginMode(portalParam)
  );
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [resetLoading, setResetLoading] = useState(false);
  const [authErrorObj, setAuthErrorObj] = useState<FormattedAuthError | null>(null);
  const [resetSentMessage, setResetSentMessage] = useState<string | null>(null);
  const [accountStatusWarning, setAccountStatusWarning] = useState<string | null>(null);

  useEffect(() => {
    if (portalParam) {
      setLoginMode(resolveInitialLoginMode(portalParam));
    }
  }, [portalParam]);

  useEffect(() => {
    if (branch) {
      setSelectedDepartment(branch);
    }
  }, [branch]);

  const selectedDeptObj = getDepartmentById(selectedDepartment);

  const handleDepartmentChange = (newDept: string) => {
    setSelectedDepartment(newDept);
    setAccountStatusWarning(null);
    setAuthErrorObj(null);
    navigate(`/auth/login?branch=${newDept}&portal=${loginMode}`, { replace: true });
  };

  const handleBack = () => {
    navigate(selectedDepartment ? `/?branch=${selectedDepartment}` : '/');
  };

  const handleStudentAuthenticationFlow = async (
    identifierOrEmail: string,
    enteredPassword: string,
    prefetchedStudent?: Awaited<ReturnType<typeof findStudentByEmail>>
  ) => {
    // 1. Validate entered email/USN against actual enrolled student record in Firestore
    const studentRecord = prefetchedStudent ?? (await findStudentByEmail(identifierOrEmail));

    if (!studentRecord) {
      setAccountStatusWarning(
        'Access Denied: Only students who have been enrolled and authorized by HOD/Admin in the official Student Nominal Roll may access the Student Portal.'
      );
      return;
    }

    const normalizedStudentStatus = String(studentRecord.status || 'ACTIVE')
      .trim()
      .toUpperCase();
    const isStudentActive =
      normalizedStudentStatus === 'ACTIVE' || normalizedStudentStatus === 'ENROLLED';

    // Check enrollment status before provisioning or allowing Student Portal access
    if (!isStudentActive) {
      await signOut(auth).catch(() => {});
      setActivePortal(null);
      setAccountStatusWarning(
        `Student Portal Access Restricted: Your student account (${studentRecord.usn}) is currently marked as "${
          normalizedStudentStatus === 'INACTIVE' ? 'INACTIVE' : studentRecord.status
        }". Deactivated or inactive students cannot log in to the Student Portal. Please contact your Head of Department.`
      );
      return;
    }

    const targetEmail = String(studentRecord.email || identifierOrEmail).trim().toLowerCase();
    const canonicalUsn = String(studentRecord.usn || '').trim().toUpperCase();
    const trimmedPassword = enteredPassword.trim();
    const isInitialUsnPassword = trimmedPassword.toUpperCase() === canonicalUsn;

    // 2. If student is logging in with their initial USN password and their Firebase Auth
    // account was not yet provisioned, provision it before attempting signInWithEmailAndPassword
    if (isInitialUsnPassword && (!studentRecord.authProvisioned || !studentRecord.authUid)) {
      await retryStudentAccountProvisioning(studentRecord);
    }

    const passwordToTryFirst =
      isInitialUsnPassword && studentRecord.mustChangePassword !== false
        ? canonicalUsn
        : trimmedPassword;

    // 3. Authenticate using Firebase Authentication
    let cred;
    try {
      cred = await signInWithEmailAndPassword(auth, targetEmail, passwordToTryFirst);
    } catch (signInErr: any) {
      const errCode = String(signInErr?.code || '');
      if (
        isInitialUsnPassword &&
        studentRecord.mustChangePassword !== false &&
        (errCode.includes('user-not-found') || errCode.includes('invalid-credential'))
      ) {
        const provRes = await retryStudentAccountProvisioning(studentRecord);
        if (provRes.success) {
          try {
            cred = await signInWithEmailAndPassword(auth, targetEmail, canonicalUsn);
          } catch {
            cred = await signInWithEmailAndPassword(auth, targetEmail, trimmedPassword);
          }
        } else {
          throw signInErr;
        }
      } else if (passwordToTryFirst !== trimmedPassword) {
        cred = await signInWithEmailAndPassword(auth, targetEmail, trimmedPassword);
      } else {
        throw signInErr;
      }
    }

    // 4. Department-Specific Login Validation for Student
    const studentDept = studentRecord.department;
    if (!areDepartmentsEqual(studentDept, selectedDepartment)) {
      await signOut(auth);
      setActivePortal(null);
      const registeredDeptLabel = getCanonicalDepartmentLabel(studentDept);
      setAccountStatusWarning(
        `Department mismatch! Your account is registered under ${registeredDeptLabel}. Please select your registered department to log in.`
      );
      return;
    }

    // 5. Re-verify active enrollment status before allowing Student Portal access
    if (!isStudentActive) {
      await signOut(auth);
      setActivePortal(null);
      setAccountStatusWarning(
        `Student Portal Access Restricted: Your student account (${studentRecord.usn}) is currently marked as "${
          normalizedStudentStatus === 'INACTIVE' ? 'INACTIVE' : studentRecord.status
        }". Deactivated or inactive students cannot log in to the Student Portal. Please contact your Head of Department.`
      );
      return;
    }

    // 6. Link authUid and enforce mustChangePassword if still using initial USN password (non-blocking)
    const mustChange =
      studentRecord.mustChangePassword !== undefined
        ? studentRecord.mustChangePassword || isInitialUsnPassword
        : isInitialUsnPassword;

    updateDoc(doc(db, 'students', studentRecord.id || canonicalUsn), {
      authUid: cred.user.uid,
      authProvisioned: true,
      authProvisionStatus: 'PROVISIONED',
      mustChangePassword: mustChange,
      updatedAt: serverTimestamp(),
    }).catch(() => {});

    applyAuthenticatedProfile({
      user: cred.user,
      admin: null,
      faculty: null,
      student: {
        ...studentRecord,
        uid: cred.user.uid,
        authUid: cred.user.uid,
        mustChangePassword: mustChange,
        department: normalizeDepartmentId(studentRecord.department) || studentRecord.department,
      },
      portal: 'student',
    });
    navigate('/student/dashboard');
  };

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setAuthErrorObj(null);
    setResetSentMessage(null);
    setAccountStatusWarning(null);

    const cleanIdentifier = email.replace(/[\u200B-\u200D\uFEFF]/g, '').trim();
    const cleanEmail = cleanIdentifier.replace(/\s+/g, '').toLowerCase();

    if (!cleanIdentifier || !password) {
      setAuthErrorObj({
        title: 'Credentials Required',
        message: 'Please enter both your registered email address and password.',
      });
      setLoading(false);
      return;
    }

    try {
      // =========================================================================
      // MODE 3: STUDENT LOGIN (Fast-path: check student record first)
      // =========================================================================
      if (loginMode === 'student') {
        invalidateStudentLookupCache(cleanIdentifier);
        const matchedStudent = await findStudentByEmail(cleanIdentifier);
        if (!matchedStudent && cleanEmail.includes('@')) {
          const matchedAdmin = await findAdminProfileRecord(null, cleanEmail);
          const matchedFaculty = await findFacultyProfileRecord(null, cleanEmail, matchedAdmin);
          if (matchedAdmin || matchedFaculty) {
            setAccountStatusWarning(
              matchedAdmin && !matchedFaculty
                ? 'Access Denied: This email is registered as an HOD/Admin account. Please select the "HOD Login" tab to sign in.'
                : 'Access Denied: This email is registered as a Faculty account. Please select the "Faculty Login" tab to sign in.'
            );
            return;
          }
        }

        await handleStudentAuthenticationFlow(cleanIdentifier, password, matchedStudent);
        return;
      }

      // Reject USN (non-email) entered on HOD Login or Faculty Login
      if (!cleanIdentifier.includes('@')) {
        const matchedStudent = await findStudentByEmail(cleanIdentifier, { skipCollectionScan: true });
        if (matchedStudent) {
          setAccountStatusWarning(
            `Access Denied: Student accounts cannot sign in through ${
              loginMode === 'hod' ? 'HOD Login' : 'Faculty Login'
            }. Please switch to the "Student Login" tab.`
          );
          return;
        }
        setAuthErrorObj({
          title: 'Valid Email Required',
          message: `Please enter a valid registered ${
            loginMode === 'hod' ? 'HOD/Admin' : 'Faculty'
          } email address.`,
        });
        return;
      }

      // Pre-lookup existing HOD/Faculty role records (reusing matchedAdmin inside findFacultyProfileRecord)
      const matchedAdmin = await findAdminProfileRecord(null, cleanEmail);
      const matchedFaculty = await findFacultyProfileRecord(null, cleanEmail, matchedAdmin);

      // =========================================================================
      // STEP 1: Firebase Authentication for HOD Login & Faculty Login
      // Supports dual-role users (HOD who is also Faculty) using the same credentials
      // =========================================================================
      const emailCandidates: string[] = [cleanEmail];
      if (matchedAdmin?.email) {
        const adminCandidateEmail = matchedAdmin.email.trim().toLowerCase();
        if (adminCandidateEmail && !emailCandidates.includes(adminCandidateEmail)) {
          emailCandidates.push(adminCandidateEmail);
        }
      }
      if (matchedFaculty?.email) {
        const facultyCandidateEmail = matchedFaculty.email.trim().toLowerCase();
        if (facultyCandidateEmail && !emailCandidates.includes(facultyCandidateEmail)) {
          emailCandidates.push(facultyCandidateEmail);
        }
      }

      const trimmedPassword = password.replace(
        /^[\s\u200B-\u200D\uFEFF]+|[\s\u200B-\u200D\uFEFF]+$/g,
        ''
      );
      const passwordCandidates = [password];
      if (trimmedPassword && trimmedPassword !== password) {
        passwordCandidates.push(trimmedPassword);
      }

      let cred: UserCredential | null = null;
      let lastAuthError: any = null;

      outerLoop: for (const candidateEmail of emailCandidates) {
        for (const candidatePassword of passwordCandidates) {
          try {
            cred = await signInWithEmailAndPassword(auth, candidateEmail, candidatePassword);
            lastAuthError = null;
            break outerLoop;
          } catch (attemptErr: any) {
            lastAuthError = attemptErr;
          }
        }
      }

      if (!cred) {
        if (!matchedAdmin && !matchedFaculty) {
          const matchedStudent = await findStudentByEmail(cleanIdentifier, { skipCollectionScan: true });
          if (matchedStudent) {
            setAccountStatusWarning(
              `Access Denied: This email belongs to an enrolled Student account (${matchedStudent.usn}). Students cannot sign in through ${
                loginMode === 'hod' ? 'HOD Login' : 'Faculty Login'
              }. Please use the "Student Login" tab.`
            );
            return;
          }
        }
        throw lastAuthError;
      }

      // =========================================================================
      // STEP 2: Role-Specific Verification & Portal Redirection
      // =========================================================================
      const authEmail = (cred.user.email || cleanEmail).trim().toLowerCase();

      // -------------------------------------------------------------------------
      // MODE 1: HOD LOGIN -> Verify HOD/Admin authorization & redirect to /dashboard
      // -------------------------------------------------------------------------
      if (loginMode === 'hod') {
        const adminData =
          matchedAdmin || (await findAdminProfileRecord(cred.user.uid, authEmail));

        if (!adminData) {
          const facCheck =
            matchedFaculty ||
            (await findFacultyProfileRecord(cred.user.uid, authEmail, null));
          const stuCheck = !facCheck ? await findStudentByEmail(authEmail, { skipCollectionScan: true }) : null;

          await signOut(auth);
          setActivePortal(null);

          if (facCheck) {
            setAccountStatusWarning(
              'Access Denied: Your account is registered as a Faculty member and does not have HOD/Admin authorization. Please select the "Faculty Login" tab to access the Faculty Dashboard.'
            );
          } else if (stuCheck) {
            setAccountStatusWarning(
              'Access Denied: Student accounts are not authorized to access the HOD/Admin Portal. Please select the "Student Login" tab.'
            );
          } else if (authEmail === 'pallavikencharaddi475@gmail.com') {
            navigate('/auth/first-admin-setup');
          } else {
            setAccountStatusWarning(
              'Access Denied: No authorized HOD or Administrator profile is assigned to this account.'
            );
          }
          return;
        }

        // Check if user is Super Admin
        const isSuperAdminUser =
          adminData.role === 'SUPER_ADMIN' ||
          adminData.department === 'Institutional Administration' ||
          authEmail === 'pallavikencharaddi475@gmail.com';

        // Department-Specific Login Validation for HOD
        if (!isSuperAdminUser) {
          const adminDept = adminData.department;
          if (!areDepartmentsEqual(adminDept, selectedDepartment)) {
            await signOut(auth);
            setActivePortal(null);
            const registeredDeptLabel = getCanonicalDepartmentLabel(adminDept);
            setAccountStatusWarning(
              `Department mismatch! Your account is registered under ${registeredDeptLabel}. Please select your registered department to log in.`
            );
            return;
          }
        }

        const normalizedStatus = String(adminData.status || 'ACTIVE')
          .trim()
          .toUpperCase();
        if (normalizedStatus !== 'ACTIVE') {
          await signOut(auth);
          setActivePortal(null);
          setAccountStatusWarning(
            `Your HOD/Administrative account status is currently marked as "${adminData.status}". Only ACTIVE HOD/Admin accounts may access the HOD Portal.`
          );
          return;
        }

        applyAuthenticatedProfile({
          user: cred.user,
          admin: adminData,
          faculty: matchedFaculty,
          student: null,
          portal: 'hod',
        });
        navigate('/dashboard');
        return;
      }

      // -------------------------------------------------------------------------
      // MODE 2: FACULTY LOGIN -> Verify Faculty authorization & redirect to /faculty/dashboard
      // -------------------------------------------------------------------------
      if (loginMode === 'faculty') {
        const facultyData =
          matchedFaculty ||
          (await findFacultyProfileRecord(cred.user.uid, authEmail, matchedAdmin));

        if (!facultyData) {
          const adminCheck =
            matchedAdmin || (await findAdminProfileRecord(cred.user.uid, authEmail));
          const stuCheck = !adminCheck ? await findStudentByEmail(authEmail, { skipCollectionScan: true }) : null;

          await signOut(auth);
          setActivePortal(null);

          if (adminCheck) {
            setAccountStatusWarning(
              'Access Denied: This account is registered solely as an HOD/Administrator without an assigned Faculty profile or faculty role authorization. Please use the "HOD Login" tab to access the HOD Dashboard.'
            );
          } else if (stuCheck) {
            setAccountStatusWarning(
              'Access Denied: Student accounts are not authorized to access the Faculty Portal. Please select the "Student Login" tab.'
            );
          } else {
            setAccountStatusWarning(
              'Access Denied: No approved Faculty profile is registered for this account in Basaveshwar Engineering College records.'
            );
          }
          return;
        }

        // Department-Specific Login Validation for Faculty
        const facDept = facultyData.department;
        if (!areDepartmentsEqual(facDept, selectedDepartment)) {
          await signOut(auth);
          setActivePortal(null);
          const registeredDeptLabel = getCanonicalDepartmentLabel(facDept);
          setAccountStatusWarning(
            `Department mismatch! Your account is registered under ${registeredDeptLabel}. Please select your registered department to log in.`
          );
          return;
        }

        const facStatus = String(facultyData.status || '').trim().toUpperCase();
        if (facStatus === 'ACTIVE' || facStatus === 'APPROVED') {
          applyAuthenticatedProfile({
            user: cred.user,
            admin: matchedAdmin,
            faculty: facultyData,
            student: null,
            portal: 'faculty',
          });
          navigate('/faculty/dashboard');
          return;
        } else if (facStatus === 'PENDING') {
          await signOut(auth);
          setActivePortal(null);
          setAccountStatusWarning(
            'Your faculty account registration is currently PENDING approval by your Head of Department (HOD). Once approved, you will be able to sign in to the Faculty Portal.'
          );
          return;
        } else if (facStatus === 'REJECTED') {
          await signOut(auth);
          setActivePortal(null);
          setAccountStatusWarning(
            `Your faculty registration request was REJECTED by the Head of Department. Reason: ${
              facultyData.rejectionReason || 'Did not fulfill departmental criteria.'
            }`
          );
          return;
        } else {
          await signOut(auth);
          setActivePortal(null);
          setAccountStatusWarning(
            `Your faculty account status is currently marked as "${facultyData.status}". Only ACTIVE or APPROVED faculty members may access the Faculty Portal.`
          );
          return;
        }
      }
    } catch (err: any) {
      const formatted = formatAuthError(err);
      setAuthErrorObj(formatted);
    } finally {
      setLoading(false);
    }
  };

  const handleResetPassword = async () => {
    const cleanInput = email.replace(/[\u200B-\u200D\uFEFF]/g, '').trim();
    const adminCandidate = cleanInput.includes('@')
      ? await findAdminProfileRecord(null, cleanInput)
      : null;
    const facultyCandidate = cleanInput.includes('@')
      ? await findFacultyProfileRecord(null, cleanInput, adminCandidate)
      : null;
    const studentCandidate =
      !adminCandidate && !facultyCandidate && cleanInput
        ? await findStudentByEmail(cleanInput)
        : null;
    const cleanEmail = (
      (loginMode === 'hod' ? adminCandidate?.email : null) ||
      (loginMode === 'faculty' ? facultyCandidate?.email : null) ||
      adminCandidate?.email ||
      facultyCandidate?.email ||
      studentCandidate?.email ||
      cleanInput
    )
      .trim()
      .toLowerCase();

    if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(cleanEmail)) {
      setAuthErrorObj({
        title: 'Valid Email Required',
        message:
          'Please enter your registered institutional email address in the Email field below to receive a password reset link.',
      });
      return;
    }

    setAuthErrorObj(null);
    setResetSentMessage(null);
    setAccountStatusWarning(null);
    setResetLoading(true);

    try {
      if (loginMode === 'student' && !adminCandidate && !facultyCandidate) {
        const studentRecord = studentCandidate || (await findStudentByEmail(cleanEmail));
        const studentStatusNorm = String(studentRecord?.status || 'ACTIVE')
          .trim()
          .toUpperCase();
        if (
          studentRecord &&
          (studentStatusNorm === 'ACTIVE' || studentStatusNorm === 'ENROLLED')
        ) {
          if (!studentRecord.authProvisioned) {
            await retryStudentAccountProvisioning(studentRecord);
          }
          await sendPasswordResetEmail(auth, cleanEmail);
        }
        setResetSentMessage(
          'If this email address belongs to an active enrolled student, a password reset link has been sent to your inbox.'
        );
      } else {
        try {
          await sendPasswordResetEmail(auth, cleanEmail);
        } catch {
          // Do not expose user enumeration errors publicly
        }
        setResetSentMessage(
          'If this email address is registered in EduGenix AI, a password reset link has been dispatched to your inbox.'
        );
      }
    } catch {
      setResetSentMessage(
        'If this email address belongs to an active enrolled account, a password reset link has been sent to your inbox.'
      );
    } finally {
      setResetLoading(false);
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
            <linearGradient id="goldWaveGrad" x1="0%" y1="50%" x2="100%" y2="50%">
              <stop offset="0%" stopColor="#1E3A8A" stopOpacity="0.4" />
              <stop offset="20%" stopColor="#D4AF37" stopOpacity="0.8" />
              <stop offset="50%" stopColor="#FFDF73" stopOpacity="0.95" />
              <stop offset="70%" stopColor="#D4AF37" stopOpacity="0.8" />
              <stop offset="100%" stopColor="#0284C7" stopOpacity="0.3" />
            </linearGradient>
            <linearGradient id="blueWaveGlow" x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor="#00A3FF" stopOpacity="0.8" />
              <stop offset="50%" stopColor="#0066FF" stopOpacity="0.5" />
              <stop offset="100%" stopColor="#002266" stopOpacity="0" />
            </linearGradient>
          </defs>
          <path
            d="M-50,260 C 200,190 400,310 700,240 C 980,180 1200,300 1500,230 L 1500,350 L -50,350 Z"
            fill="url(#blueWaveGlow)"
            opacity="0.35"
          />
          <path
            d="M-40,285 C 220,225 450,315 750,265 C 1050,215 1250,310 1500,270"
            stroke="url(#goldWaveGrad)"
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

      {/* Top Header Bar for Back Navigation & Active Department */}
      <header className="relative z-20 w-full px-6 py-4 flex items-center justify-between">
        <button
          type="button"
          onClick={handleBack}
          className="inline-flex items-center gap-2 rounded-xl border border-white/10 bg-white/5 hover:bg-white/10 px-3.5 py-1.5 text-xs font-semibold text-slate-300 hover:text-white backdrop-blur-md transition cursor-pointer"
        >
          <ArrowLeft className="h-3.5 w-3.5 text-[#00A3FF]" />
          <span>Back to College Home</span>
        </button>

        <div className="flex items-center gap-2 rounded-xl border border-white/10 bg-[#0B172E]/70 px-3 py-1.5 backdrop-blur-md">
          <span className="text-[11px] font-semibold text-slate-400">Department:</span>
          <span className="text-xs font-bold text-amber-400">
            {selectedDeptObj?.code || selectedDepartment.toUpperCase()}
          </span>
          <span className="text-[11px] text-slate-300 hidden md:inline">
            — {selectedDeptObj?.name || getCanonicalDepartmentLabel(selectedDepartment)}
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
              {/* Circular Emblem with Golden Double-Ring Border */}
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

              {/* Vertical Divider */}
              <div className="h-16 w-[1.5px] bg-white/20" />

              {/* College Titles */}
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
              {/* Feature 1 */}
              <div className="rounded-xl border border-white/10 bg-[#081730]/75 p-3 text-center flex flex-col items-center justify-center backdrop-blur-md shadow-md hover:border-blue-400/40 transition">
                <FileText className="h-6 w-6 text-[#00A3FF]" />
                <span className="text-[11px] font-semibold text-slate-100 leading-tight mt-2 text-center">
                  Question Paper<br />Generation
                </span>
              </div>

              {/* Feature 2 */}
              <div className="rounded-xl border border-white/10 bg-[#081730]/75 p-3 text-center flex flex-col items-center justify-center backdrop-blur-md shadow-md hover:border-blue-400/40 transition">
                <Layers className="h-6 w-6 text-[#00A3FF]" />
                <span className="text-[11px] font-semibold text-slate-100 leading-tight mt-2 text-center">
                  Answer Script<br />Evaluation
                </span>
              </div>

              {/* Feature 3 */}
              <div className="rounded-xl border border-white/10 bg-[#081730]/75 p-3 text-center flex flex-col items-center justify-center backdrop-blur-md shadow-md hover:border-blue-400/40 transition">
                <BarChart2 className="h-6 w-6 text-[#00A3FF]" />
                <span className="text-[11px] font-semibold text-slate-100 leading-tight mt-2 text-center">
                  Academic<br />Analytics
                </span>
              </div>

              {/* Feature 4 */}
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
              RIGHT SIDE: Glassmorphism Login Card
             =================================================================== */}
          <div className="lg:col-span-6 xl:col-span-6 flex justify-center">
            {/* Outer Accent Container with Golden Curved Highlight Glow */}
            <div className="relative w-full max-w-xl p-[2px] rounded-[2.2rem] bg-gradient-to-br from-[#E5B54F] via-[#0055D4]/40 to-[#E5B54F] shadow-[0_0_50px_rgba(0,102,255,0.25)]">
              {/* Inner Midnight Glassmorphism Card */}
              <div className="relative w-full rounded-[2.1rem] bg-[#071329]/92 backdrop-blur-2xl p-6 sm:p-8 md:p-10 text-white flex flex-col justify-between">
                
                {/* Header Section */}
                <div className="text-center space-y-1 mb-6">
                  <h2 className="font-display text-2xl sm:text-3xl font-extrabold tracking-tight text-white">
                    Welcome to EduGenix <span className="text-[#00A3FF]">AI</span>
                  </h2>
                  <p className="text-xs sm:text-sm text-slate-300">
                    Access your personalized academic portal
                  </p>
                </div>

                {/* Role Tabs (HOD Login, Faculty Login, Student Login) */}
                <div
                  role="tablist"
                  aria-label="Select Login Portal"
                  className="grid grid-cols-3 gap-2 sm:gap-3 mb-6"
                >
                  {/* Tab 1: HOD Login */}
                  <button
                    type="button"
                    role="tab"
                    aria-selected={loginMode === 'hod'}
                    onClick={() => {
                      setLoginMode('hod');
                      setAuthErrorObj(null);
                      setAccountStatusWarning(null);
                      setResetSentMessage(null);
                    }}
                    className={`flex flex-col items-center justify-center gap-1.5 py-3 sm:py-3.5 px-2 rounded-xl transition cursor-pointer border ${
                      loginMode === 'hod'
                        ? 'bg-gradient-to-r from-[#0066FF] to-[#0088FF] text-white border-blue-300/40 shadow-[0_0_20px_rgba(0,102,255,0.45)] ring-1 ring-blue-300/30'
                        : 'bg-[#0B1A30]/60 hover:bg-[#0E2240] text-slate-300 hover:text-white border-white/10'
                    }`}
                  >
                    <HodNodeIcon className={`h-5 w-5 ${loginMode === 'hod' ? 'text-white' : 'text-slate-300'}`} />
                    <span className="text-xs sm:text-sm font-bold">HOD Login</span>
                  </button>

                  {/* Tab 2: Faculty Login */}
                  <button
                    type="button"
                    role="tab"
                    aria-selected={loginMode === 'faculty'}
                    onClick={() => {
                      setLoginMode('faculty');
                      setAuthErrorObj(null);
                      setAccountStatusWarning(null);
                      setResetSentMessage(null);
                    }}
                    className={`flex flex-col items-center justify-center gap-1.5 py-3 sm:py-3.5 px-2 rounded-xl transition cursor-pointer border ${
                      loginMode === 'faculty'
                        ? 'bg-gradient-to-r from-[#0066FF] to-[#0088FF] text-white border-blue-300/40 shadow-[0_0_20px_rgba(0,102,255,0.45)] ring-1 ring-blue-300/30'
                        : 'bg-[#0B1A30]/60 hover:bg-[#0E2240] text-slate-300 hover:text-white border-white/10'
                    }`}
                  >
                    <GraduationCap className={`h-5 w-5 ${loginMode === 'faculty' ? 'text-white' : 'text-slate-300'}`} />
                    <span className="text-xs sm:text-sm font-bold">Faculty Login</span>
                  </button>

                  {/* Tab 3: Student Login */}
                  <button
                    type="button"
                    role="tab"
                    aria-selected={loginMode === 'student'}
                    onClick={() => {
                      setLoginMode('student');
                      setAuthErrorObj(null);
                      setAccountStatusWarning(null);
                      setResetSentMessage(null);
                    }}
                    className={`flex flex-col items-center justify-center gap-1.5 py-3 sm:py-3.5 px-2 rounded-xl transition cursor-pointer border ${
                      loginMode === 'student'
                        ? 'bg-gradient-to-r from-[#0066FF] to-[#0088FF] text-white border-blue-300/40 shadow-[0_0_20px_rgba(0,102,255,0.45)] ring-1 ring-blue-300/30'
                        : 'bg-[#0B1A30]/60 hover:bg-[#0E2240] text-slate-300 hover:text-white border-white/10'
                    }`}
                  >
                    <BookOpen className={`h-5 w-5 ${loginMode === 'student' ? 'text-white' : 'text-slate-300'}`} />
                    <span className="text-xs sm:text-sm font-bold">Student Login</span>
                  </button>
                </div>

                {/* Sub-Header: Golden Temple Icon & Portal Sign In Title */}
                <div className="flex items-start gap-3 mb-4">
                  <div className="mt-0.5">
                    <ClassicalBuildingIcon className="h-6 w-6 text-[#F5A623]" />
                  </div>
                  <div>
                    <h3 className="font-display text-lg sm:text-xl font-bold text-white">
                      {loginMode === 'hod'
                        ? 'HOD Portal Sign In'
                        : loginMode === 'faculty'
                        ? 'Faculty Portal Sign In'
                        : 'Student Portal Sign In'}
                    </h3>
                    <p className="text-xs text-slate-400 mt-0.5">
                      {loginMode === 'hod'
                        ? 'Enter your official credentials to access the HOD portal'
                        : loginMode === 'faculty'
                        ? 'Enter your official credentials to access the Faculty portal'
                        : 'Enter your official credentials to access the Student portal'}
                    </p>
                  </div>
                </div>

                {/* Department Selector */}
                <div className="mb-4 flex items-center justify-between px-3.5 py-2 rounded-xl bg-white/[0.04] border border-white/10 text-xs">
                  <div className="flex items-center gap-2 text-slate-300">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-[#F5A623]">Dept:</span>
                    <span className="font-bold text-white">
                      {selectedDeptObj?.code || selectedDepartment.toUpperCase()}
                    </span>
                    <span className="text-[11px] text-slate-400 hidden sm:inline">
                      — {selectedDeptObj?.name || getCanonicalDepartmentLabel(selectedDepartment)}
                    </span>
                  </div>
                  <select
                    id="dept-select"
                    value={normalizeDepartmentId(selectedDepartment) || selectedDepartment}
                    onChange={(e) => handleDepartmentChange(e.target.value)}
                    aria-label="Change Department"
                    className="bg-[#0b172e] border border-blue-400/30 text-[11px] font-bold text-[#00A3FF] rounded-lg px-2.5 py-1 outline-none cursor-pointer hover:border-blue-400"
                  >
                    {DEPARTMENTS.map((d) => (
                      <option key={d.id} value={d.id} className="bg-[#0b172e] text-white">
                        {d.code} - {d.name}
                      </option>
                    ))}
                  </select>
                </div>

                {/* Messages & Diagnostic Alerts */}
                {authErrorObj?.isFirebaseConfigIssue && (
                  <div className="mb-4 rounded-xl border border-amber-400/40 bg-amber-950/40 p-3.5 text-xs text-amber-200">
                    <div className="flex items-start gap-2.5">
                      <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
                      <div className="space-y-1">
                        <p className="font-bold text-amber-300">{authErrorObj.title}</p>
                        <p className="leading-relaxed">{authErrorObj.message}</p>
                        <p className="font-semibold text-amber-300 pt-0.5">{authErrorObj.actionHint}</p>
                        {authErrorObj.consoleUrl && (
                          <a
                            href={authErrorObj.consoleUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="mt-1.5 inline-flex items-center gap-1 rounded bg-amber-600 px-2.5 py-1 text-xs font-bold text-white hover:bg-amber-700 transition"
                          >
                            <span>Open Firebase Settings</span>
                            <ExternalLink className="h-3 w-3" />
                          </a>
                        )}
                      </div>
                    </div>
                  </div>
                )}

                {needsFirstAdminSetup && loginMode === 'hod' && (
                  <div className="mb-4 rounded-xl border border-blue-400/30 bg-blue-950/50 p-3 text-xs text-blue-200">
                    <p className="font-bold">First-Time Setup Required:</p>
                    <p className="mt-0.5">No active Super-Admin record exists yet.</p>
                    <Link
                      to="/auth/first-admin-setup"
                      className="mt-1 inline-block font-bold text-[#00A3FF] underline hover:text-white"
                    >
                      Proceed to First-Admin Setup →
                    </Link>
                  </div>
                )}

                {authErrorObj && !authErrorObj.isFirebaseConfigIssue && (
                  <div className="mb-4 flex items-start gap-2 rounded-xl border border-red-500/30 bg-red-950/40 p-3 text-xs text-red-200">
                    <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-400" />
                    <div>
                      <p className="font-bold text-red-300">{authErrorObj.title}</p>
                      <p className="mt-0.5">{authErrorObj.message}</p>
                    </div>
                  </div>
                )}

                {resetSentMessage && (
                  <div className="mb-4 flex items-start gap-2 rounded-xl border border-emerald-500/30 bg-emerald-950/40 p-3 text-xs text-emerald-200">
                    <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" />
                    <span>{resetSentMessage}</span>
                  </div>
                )}

                {accountStatusWarning && (
                  <div className="mb-4 flex items-start gap-2.5 rounded-xl border border-amber-500/30 bg-amber-950/40 p-3.5 text-xs text-amber-200">
                    <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
                    <div>
                      <p className="font-bold text-amber-300">Access Restricted</p>
                      <p className="mt-0.5 leading-relaxed">{accountStatusWarning}</p>
                    </div>
                  </div>
                )}

                {/* Form Fields */}
                <form onSubmit={handleLogin} className="space-y-4">
                  {/* Email Input */}
                  <div className="relative">
                    <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none">
                      <Mail className="h-4 w-4 text-slate-400" />
                    </div>
                    <input
                      type={loginMode === 'student' ? 'text' : 'email'}
                      required
                      placeholder={
                        loginMode === 'student'
                          ? 'Official Email Address or USN'
                          : 'Official Email Address'
                      }
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      className="w-full bg-[#0A182E]/90 border border-white/20 rounded-xl pl-11 pr-4 py-3 text-sm text-white placeholder-slate-400 focus:outline-none focus:border-[#00A3FF] focus:ring-1 focus:ring-[#00A3FF]/40 transition"
                    />
                  </div>

                  {/* Password Input */}
                  <div className="relative">
                    <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none">
                      <Lock className="h-4 w-4 text-slate-400" />
                    </div>
                    <input
                      type={showPassword ? 'text' : 'password'}
                      required
                      placeholder="Password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      className="w-full bg-[#0A182E]/90 border border-white/20 rounded-xl pl-11 pr-11 py-3 text-sm text-white placeholder-slate-400 focus:outline-none focus:border-[#00A3FF] focus:ring-1 focus:ring-[#00A3FF]/40 transition"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword(!showPassword)}
                      className="absolute inset-y-0 right-0 pr-3.5 flex items-center text-slate-400 hover:text-white transition cursor-pointer"
                      aria-label={showPassword ? 'Hide password' : 'Show password'}
                    >
                      {showPassword ? (
                        <EyeOff className="h-4 w-4" />
                      ) : (
                        <Eye className="h-4 w-4" />
                      )}
                    </button>
                  </div>

                  {/* Forgot Password */}
                  <div className="flex justify-end pt-0.5">
                    <button
                      type="button"
                      disabled={resetLoading}
                      onClick={handleResetPassword}
                      className="text-xs font-semibold text-[#00A3FF] hover:underline cursor-pointer disabled:opacity-50"
                    >
                      {resetLoading ? 'Sending link...' : 'Forgot Password?'}
                    </button>
                  </div>

                  {/* Primary Sign-In Button */}
                  <button
                    type="submit"
                    disabled={loading}
                    className="w-full mt-2 inline-flex items-center justify-center gap-2.5 rounded-xl bg-gradient-to-r from-[#0072FF] via-[#0088FF] to-[#0099FF] hover:from-[#0062E0] hover:to-[#0088FF] py-3.5 px-6 text-sm sm:text-base font-bold text-white shadow-[0_0_25px_rgba(0,114,255,0.45)] hover:shadow-[0_0_35px_rgba(0,114,255,0.65)] transition active:scale-[0.99] disabled:opacity-70 cursor-pointer"
                  >
                    {loading ? (
                      <>
                        <Loader2 className="h-5 w-5 animate-spin text-white" />
                        <span>Signing In...</span>
                      </>
                    ) : (
                      <>
                        <SignInArrowIcon className="h-5 w-5" />
                        <span>
                          {loginMode === 'hod'
                            ? 'Sign In to HOD Portal'
                            : loginMode === 'faculty'
                            ? 'Sign In to Faculty Portal'
                            : 'Sign In to Student Portal'}
                        </span>
                      </>
                    )}
                  </button>
                </form>

                {/* Bottom Registration Links (Separated by Divider) */}
                <div className="mt-6 pt-5 border-t border-white/10 flex items-center justify-center gap-4 text-xs sm:text-sm">
                  {loginMode === 'hod' && (
                    <>
                      <span className="text-slate-300">New HOD Member?</span>
                      <span className="text-slate-600">|</span>
                      <Link
                        to={selectedDepartment ? `/auth/register?branch=${selectedDepartment}` : '/auth/register'}
                        className="inline-flex items-center gap-1.5 font-semibold text-[#00A3FF] hover:text-white transition"
                      >
                        <UserPlus className="h-4 w-4" />
                        <span>Register HOD</span>
                      </Link>
                    </>
                  )}

                  {loginMode === 'faculty' && (
                    <>
                      <span className="text-slate-300">New Faculty Member?</span>
                      <span className="text-slate-600">|</span>
                      <Link
                        to={selectedDepartment ? `/auth/faculty-register?branch=${selectedDepartment}` : '/auth/faculty-register'}
                        className="inline-flex items-center gap-1.5 font-semibold text-[#00A3FF] hover:text-white transition"
                      >
                        <UserPlus className="h-4 w-4" />
                        <span>Register Faculty</span>
                      </Link>
                    </>
                  )}

                  {loginMode === 'student' && (
                    <>
                      <span className="text-slate-300">New Student?</span>
                      <span className="text-slate-600">|</span>
                      <span className="text-xs text-slate-400">
                        Enrolled via Nominal Roll
                      </span>
                    </>
                  )}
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
