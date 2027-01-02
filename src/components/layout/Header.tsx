import { Link, useNavigate } from 'react-router-dom';
import { Shield, LogIn, UserCircle2 } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';

export default function Header() {
  const navigate = useNavigate();
  const {
    user,
    isAdmin,
    isFacultyApproved,
    isStudentEnrolled,
    activePortal,
    adminProfile,
    facultyProfile,
    studentProfile,
    logout,
  } = useAuth();

  const activeName =
    (activePortal === 'faculty' ? facultyProfile?.fullName : null) ||
    (activePortal === 'hod' ? adminProfile?.fullName : null) ||
    adminProfile?.fullName ||
    facultyProfile?.fullName ||
    studentProfile?.fullName;
  const photoUrl =
    (activePortal === 'faculty'
      ? facultyProfile?.profileImageUrl || facultyProfile?.photoURL
      : null) ||
    adminProfile?.profileImageUrl ||
    adminProfile?.photoURL ||
    user?.photoURL;
  const userInitials = activeName
    ? activeName
        .split(' ')
        .map((n: string) => n[0])
        .join('')
        .slice(0, 2)
        .toUpperCase()
    : 'BEC';

  const dashboardPath =
    activePortal === 'faculty' && isFacultyApproved
      ? '/faculty/dashboard'
      : activePortal === 'hod' && isAdmin
      ? '/dashboard'
      : activePortal === 'student' && isStudentEnrolled
      ? '/student/dashboard'
      : isAdmin
      ? '/dashboard'
      : isFacultyApproved
      ? '/faculty/dashboard'
      : isStudentEnrolled
      ? '/student/dashboard'
      : '/auth/login';

  return (
    <header className="sticky top-0 z-50 w-full border-b border-[#E5EAF0] bg-white/95 backdrop-blur-md">
      {/* Top Accent Bar */}
      <div className="h-1 w-full bg-gradient-to-r from-[#142B45] via-[#3659C9] to-[#6256C7]" />

      <div className="container mx-auto flex h-16 items-center justify-between px-4 sm:px-6 lg:px-8">
        {/* Brand Lockup */}
        <Link to="/" className="flex items-center gap-3 group">
          {/* Crest Emblem */}
          <div className="relative flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#142B45] shadow-xs ring-1 ring-white/20 transition group-hover:scale-105">
            <span className="font-display text-sm font-black tracking-tight text-white">
              BEC
            </span>
          </div>

          <div>
            <div className="flex items-center gap-2">
              <span className="font-display text-lg sm:text-xl font-extrabold tracking-tight text-[#202C3C] leading-none">
                EduGenix <span className="text-[#3659C9]">AI</span>
              </span>
              <span className="hidden rounded bg-[#142B45]/5 px-2 py-0.5 text-xs font-bold text-[#202C3C] tracking-wide sm:inline border border-[#E5EAF0]">
                VTU Autonomous
              </span>
            </div>
            <p className="mt-0.5 text-xs font-medium text-[#697586] tracking-wide truncate max-w-[280px] sm:max-w-none">
              Basaveshwar Engineering College, Bagalkot
            </p>
          </div>
        </Link>

        {/* Right Actions */}
        <div className="flex items-center gap-4">
          <nav className="hidden items-center gap-5 text-sm font-semibold text-[#697586] md:flex">
            <Link to="/" className="hover:text-[#202C3C] transition-colors">
              Departments
            </Link>
            <Link to="/auth/login?portal=hod" className="hover:text-[#202C3C] transition-colors">
              HOD Login
            </Link>
            <Link to="/auth/login?portal=faculty" className="hover:text-[#202C3C] transition-colors">
              Faculty Login
            </Link>
            <Link to="/auth/login?portal=student" className="hover:text-[#202C3C] transition-colors">
              Student Login
            </Link>
          </nav>

          {user && (isAdmin || isFacultyApproved || isStudentEnrolled) ? (
            <div className="flex items-center gap-2.5">
              <button
                onClick={() => navigate(dashboardPath)}
                className="flex items-center gap-2 rounded-xl bg-[#3659C9] px-4 py-2 text-sm font-bold text-white shadow-xs transition hover:bg-[#2e4ea8]"
              >
                {photoUrl ? (
                  <img
                    src={photoUrl}
                    alt={activeName || 'User Profile'}
                    className="h-5 w-5 rounded-full object-cover ring-1 ring-white/40"
                  />
                ) : (
                  <div className="flex h-5 w-5 items-center justify-center rounded-full bg-white text-xs font-black text-[#142B45]">
                    {userInitials}
                  </div>
                )}
                <span>Dashboard</span>
              </button>

              <button
                onClick={logout}
                className="rounded-xl border border-[#E5EAF0] px-3.5 py-2 text-sm font-semibold text-[#697586] hover:bg-slate-50 hover:text-[#202C3C] transition"
              >
                Sign Out
              </button>
            </div>
          ) : (
            <div className="flex items-center gap-2">
              <button
                onClick={() => navigate('/auth/login')}
                className="inline-flex items-center gap-2 rounded-xl bg-[#3659C9] px-4.5 py-2.5 text-sm font-bold text-white shadow-xs transition hover:bg-[#2e4ea8] active:scale-95 cursor-pointer"
              >
                <LogIn className="h-4 w-4 text-white" />
                <span>Portal Sign In</span>
              </button>
            </div>
          )}
        </div>
      </div>
    </header>
  );
}
