import { useState, useEffect } from 'react';
import { Navigate, Outlet, Link, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { 
  LayoutDashboard, 
  UserCircle, 
  BookOpen, 
  FileText, 
  History, 
  ClipboardList, 
  FileCode2, 
  Sparkles, 
  FolderArchive, 
  Database, 
  CheckCircle2, 
  GraduationCap, 
  TrendingUp, 
  Bell, 
  Settings, 
  LogOut, 
  Menu, 
  X, 
  ArrowLeft,
  ShieldAlert
} from 'lucide-react';
import { collection, query, where, onSnapshot } from 'firebase/firestore';
import { db } from '../../lib/firebase';
import { getDepartmentName } from '../../lib/departments';

interface NavItemProps {
  icon: any;
  label: string;
  to: string;
  badgeCount?: number;
  onNavigate?: () => void;
}

function NavItem({ icon: Icon, label, to, badgeCount, onNavigate }: NavItemProps) {
  const location = useLocation();
  const isExactActive = location.pathname === to;

  return (
    <Link
      to={to}
      onClick={onNavigate}
      className={`mb-1 flex items-center justify-between rounded-xl px-3.5 py-2.5 text-xs font-semibold transition-all ${
        isExactActive
          ? 'bg-[#3659C9] text-white shadow-xs font-bold'
          : 'text-slate-300 hover:bg-white/10 hover:text-white'
      }`}
    >
      <div className="flex items-center gap-3 truncate">
        <Icon className={`h-4 w-4 shrink-0 ${isExactActive ? 'text-white' : 'text-slate-400'}`} />
        <span className="truncate">{label}</span>
      </div>
      {Boolean(badgeCount && badgeCount > 0) && (
        <span className="rounded-full bg-[#268F83] px-2 py-0.5 text-[10px] font-bold text-white shrink-0">
          {badgeCount}
        </span>
      )}
    </Link>
  );
}

export default function FacultyDashboardLayout() {
  const { user, facultyProfile, isFaculty, isFacultyApproved, isFacultyPending, isFacultyRejected, activePortal, loading, logout } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();

  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [unreadNotifsCount, setUnreadNotifsCount] = useState(0);

  // Profile avatar & info
  const photoUrl = facultyProfile?.profileImageUrl || facultyProfile?.photoURL || user?.photoURL;
  const userInitials = facultyProfile?.fullName
    ? facultyProfile.fullName
        .split(' ')
        .map((n) => n[0])
        .join('')
        .slice(0, 2)
        .toUpperCase()
    : 'FC';

  const handleDashboardBack = () => {
    if (window.history.state && window.history.state.idx > 0) {
      navigate(-1);
    } else {
      navigate('/faculty/dashboard');
    }
  };

  // Notifications listener
  useEffect(() => {
    if (!user) return;
    const recipientId = facultyProfile?.uid || user.uid;

    const notifQ = query(
      collection(db, 'notifications'),
      where('recipientUid', '==', recipientId),
      where('isRead', '==', false)
    );

    const unsub = onSnapshot(notifQ, (snap) => {
      setUnreadNotifsCount(snap.size);
    }, (err) => console.warn('Notif listener error:', err));

    return () => unsub();
  }, [user, facultyProfile?.uid]);

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#F5F7FA]">
        <div className="flex flex-col items-center gap-3">
          <div className="h-10 w-10 animate-spin rounded-full border-4 border-[#3659C9] border-t-transparent" />
          <p className="text-xs font-bold text-[#202C3C]">Authenticating Faculty Session...</p>
        </div>
      </div>
    );
  }

  if (!user) {
    return <Navigate to="/auth/login?portal=faculty" replace />;
  }

  const isWrongPortalSession = Boolean(activePortal && activePortal !== 'faculty');

  if (!isFacultyApproved || isWrongPortalSession) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center bg-[#F5F7FA] p-4 text-center">
        <div className="w-full max-w-lg rounded-3xl border border-[#E5EAF0] bg-white p-8 shadow-xl space-y-4">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-amber-50 text-amber-700 border border-amber-200">
            <ShieldAlert className="h-8 w-8" />
          </div>
          <h2 className="font-display text-xl font-bold text-[#202C3C]">
            Faculty Portal Access Restricted
          </h2>
          <p className="text-xs sm:text-sm leading-relaxed text-[#697586]">
            {isWrongPortalSession
              ? `Your current session is authenticated under the ${
                  activePortal === 'hod' ? 'HOD Portal' : 'Student Portal'
                }. To access the Faculty Dashboard, please sign in through Faculty Login.`
              : isFacultyPending
              ? 'Your faculty account registration is currently PENDING approval by your Head of Department (HOD). Please wait for HOD authorization.'
              : isFacultyRejected
              ? `Your registration request was REJECTED by your Head of Department. Reason: ${facultyProfile?.rejectionReason || 'Did not meet criteria'}`
              : 'Your account is not approved for Faculty Portal access in Basaveshwar Engineering College records.'}
          </p>
          <div className="pt-4 flex flex-col sm:flex-row items-center justify-center gap-3">
            {isWrongPortalSession && (
              <button
                onClick={() =>
                  navigate(activePortal === 'hod' ? '/dashboard' : '/student/dashboard')
                }
                className="w-full sm:w-auto rounded-xl bg-[#3659C9] px-5 py-2.5 text-xs font-bold text-white shadow-xs hover:bg-[#2e4ea8] transition cursor-pointer"
              >
                Return to {activePortal === 'hod' ? 'HOD' : 'Student'} Dashboard
              </button>
            )}
            <button
              onClick={() => navigate('/auth/login?portal=faculty')}
              className="w-full sm:w-auto rounded-xl bg-[#142B45] px-5 py-2.5 text-xs font-bold text-white shadow-xs hover:bg-[#1a3556] transition cursor-pointer"
            >
              Go to Faculty Login
            </button>
            <button
              onClick={logout}
              className="w-full sm:w-auto rounded-xl border border-[#E5EAF0] px-5 py-2.5 text-xs font-bold text-[#697586] hover:bg-slate-50 transition cursor-pointer"
            >
              Sign Out Session
            </button>
          </div>
        </div>
      </div>
    );
  }

  // Exact 15 Nav Items for Faculty Sidebar (16th is Sign Out)
  const navItems = [
    { icon: LayoutDashboard, label: 'Dashboard', to: '/faculty/dashboard' },
    { icon: UserCircle, label: 'My Profile', to: '/faculty/profile' },
    { icon: BookOpen, label: 'My Assigned Subjects', to: '/faculty/subjects' },
    { icon: FileText, label: 'Syllabus Management', to: '/faculty/syllabus' },
    { icon: History, label: 'Previous Question Papers', to: '/faculty/previous-papers' },
    { icon: ClipboardList, label: 'Assignments', to: '/faculty/assignments' },
    { icon: FileCode2, label: 'Subject Notes', to: '/faculty/notes' },
    { icon: Sparkles, label: 'Question Paper Generation', to: '/faculty/generate-qp' },
    { icon: FolderArchive, label: 'My Saved Question Papers', to: '/faculty/saved-qp' },
    { icon: Database, label: 'Question Bank', to: '/faculty/question-bank' },
    { icon: CheckCircle2, label: 'Approved Question Paper', to: '/faculty/approved-qp' },
    { icon: GraduationCap, label: 'Answer Script Evaluation', to: '/faculty/evaluation' },
    { icon: TrendingUp, label: 'Student Performance', to: '/faculty/student-performance' },
    { icon: Bell, label: 'Notifications', to: '/faculty/notifications', badgeCount: unreadNotifsCount },
    { icon: Settings, label: 'Settings', to: '/faculty/settings' },
  ];

  const getPageTitle = () => {
    const path = location.pathname;
    if (path === '/faculty/dashboard') return 'Faculty Overview';
    if (path === '/faculty/profile') return 'My Profile';
    if (path === '/faculty/subjects') return 'My Assigned Subjects';
    if (path === '/faculty/syllabus') return 'Syllabus Management';
    if (path === '/faculty/previous-papers') return 'Previous Question Papers';
    if (path === '/faculty/assignments') return 'Assignments';
    if (path === '/faculty/notes') return 'Subject Notes';
    if (path === '/faculty/generate-qp') return 'Question Paper Generation';
    if (path === '/faculty/saved-qp') return 'My Saved Question Papers';
    if (path === '/faculty/question-bank') return 'Question Bank';
    if (path === '/faculty/approved-qp') return 'Approved Question Papers';
    if (path === '/faculty/evaluation') return 'Answer Script Evaluation';
    if (path === '/faculty/student-performance') return 'Student Performance';
    if (path === '/faculty/notifications') return 'Notifications';
    if (path === '/faculty/settings') return 'Settings';
    return 'Faculty Portal';
  };

  return (
    <div className="min-h-screen bg-[#F5F7FA] text-[#202C3C] flex flex-col md:flex-row">
      
      {/* Mobile Top Header */}
      <div className="flex md:hidden items-center justify-between bg-[#142B45] text-white p-4 border-b border-white/10">
        <div className="flex items-center gap-2.5">
          {location.pathname !== '/faculty/dashboard' && (
            <button
              type="button"
              onClick={handleDashboardBack}
              className="inline-flex items-center gap-1 rounded-lg border border-white/20 bg-white/5 px-2.5 py-1 text-xs font-bold text-white hover:bg-white/10 transition active:scale-95 mr-1"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              <span>Back</span>
            </button>
          )}
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#3659C9] text-white font-black text-xs">
            BEC
          </div>
          <div>
            <span className="font-display font-extrabold text-sm">EduGenix AI</span>
            <p className="text-[10px] text-slate-300">{facultyProfile?.department?.toUpperCase()} Faculty</p>
          </div>
        </div>

        <button
          onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
          className="rounded-lg p-1.5 text-slate-300 hover:bg-white/10"
        >
          {mobileMenuOpen ? <X className="h-6 w-6" /> : <Menu className="h-6 w-6" />}
        </button>
      </div>

      {/* Sidebar: Deep Navy Theme (#142B45) */}
      <aside className={`
        fixed inset-y-0 left-0 z-40 w-64 bg-[#142B45] text-white flex flex-col justify-between transition-transform duration-200 ease-in-out md:static md:translate-x-0
        ${mobileMenuOpen ? 'translate-x-0' : '-translate-x-full'}
      `}>
        {/* Top Brand Section */}
        <div>
          <div className="p-5 border-b border-white/10">
            <Link to="/faculty/dashboard" className="flex items-center gap-3 group">
              <div className="relative flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#3659C9] text-white font-black shadow-md ring-1 ring-white/20">
                <span className="font-display text-sm">BEC</span>
              </div>
              <div>
                <span className="block font-display text-base font-extrabold text-white leading-none">
                  EduGenix <span className="text-[#3659C9]">AI</span>
                </span>
                <span className="block text-[11px] font-medium text-slate-300 mt-1">
                  Basaveshwar Eng. College
                </span>
              </div>
            </Link>

            {/* Faculty Department Scope Badge */}
            <div className="mt-4 rounded-xl bg-white/5 p-3 border border-white/10">
              <p className="text-[10px] font-extrabold uppercase tracking-wider text-[#268F83]">
                Faculty Portal
              </p>
              <p className="font-display text-xs font-bold text-white mt-0.5 truncate">
                {getDepartmentName(facultyProfile?.department)}
              </p>
            </div>
          </div>

          {/* Navigation Links */}
          <div className="p-3 space-y-0.5 overflow-y-auto max-h-[calc(100vh-17rem)]">
            <p className="px-3 py-1 text-[10px] font-extrabold uppercase tracking-widest text-slate-400">
              Academic Operations
            </p>
            {navItems.map((item) => (
              <NavItem
                key={item.to}
                icon={item.icon}
                label={item.label}
                to={item.to}
                badgeCount={item.badgeCount}
                onNavigate={() => setMobileMenuOpen(false)}
              />
            ))}
          </div>
        </div>

        {/* Bottom User Info & Sign Out */}
        <div className="p-4 border-t border-white/10 bg-white/5 space-y-3">
          <div className="flex items-center gap-3">
            <div className="relative flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#142B45] ring-2 ring-[#3659C9]/40 overflow-hidden">
              {photoUrl ? (
                <img src={photoUrl} alt="User Avatar" className="h-full w-full object-cover" />
              ) : (
                <span className="font-display text-xs font-black text-white">{userInitials}</span>
              )}
            </div>
            <div className="flex-grow min-w-0">
              <p className="font-display text-xs font-bold text-white truncate">
                {facultyProfile?.fullName || 'Faculty Member'}
              </p>
              <p className="text-[10px] text-[#268F83] font-medium truncate">
                {facultyProfile?.designation || 'Assistant Professor'}
              </p>
            </div>
          </div>

          <button
            onClick={logout}
            className="flex w-full items-center justify-center gap-2 rounded-xl border border-white/10 bg-white/5 py-2 text-xs font-bold text-slate-300 hover:bg-red-500/20 hover:text-red-200 hover:border-red-500/30 transition cursor-pointer"
          >
            <LogOut className="h-3.5 w-3.5 text-red-400" />
            <span>Sign Out</span>
          </button>
        </div>
      </aside>

      {/* Main Content Viewport */}
      <div className="flex-grow flex flex-col min-w-0">
        
        {/* Desktop Top Header Bar */}
        <header className="hidden md:flex h-16 items-center justify-between border-b border-[#E5EAF0] bg-white px-8 shadow-xs">
          <div className="flex items-center gap-3.5">
            {location.pathname !== '/faculty/dashboard' && (
              <button
                type="button"
                onClick={handleDashboardBack}
                className="inline-flex items-center gap-1.5 rounded-xl border border-[#E5EAF0] bg-[#F5F7FA] px-3.5 py-1.5 text-xs font-bold text-[#202C3C] hover:bg-white hover:text-[#3659C9] hover:border-[#3659C9] shadow-xs transition active:scale-95 cursor-pointer"
              >
                <ArrowLeft className="h-3.5 w-3.5 text-[#3659C9]" />
                <span>Back</span>
              </button>
            )}

            <div>
              <div className="flex items-center gap-2 text-xs font-semibold text-[#697586]">
                <Link to="/faculty/dashboard" className="hover:text-[#202C3C]">Faculty Portal</Link>
                <span>/</span>
                <span className="text-[#202C3C] font-bold">{getPageTitle()}</span>
              </div>
              <h2 className="font-display text-lg font-extrabold text-[#202C3C]">
                {getPageTitle()}
              </h2>
            </div>
          </div>

          <div className="flex items-center gap-4">
            {/* Notification Shortcut */}
            <Link
              to="/faculty/notifications"
              className="relative flex h-9 w-9 items-center justify-center rounded-xl border border-[#E5EAF0] bg-[#F5F7FA] text-[#697586] hover:bg-white hover:text-[#202C3C] hover:border-[#3659C9] transition"
              title="Notifications"
            >
              <Bell className="h-4 w-4" />
              {unreadNotifsCount > 0 && (
                <span className="absolute -top-1 -right-1 flex h-4 w-4 items-center justify-center rounded-full bg-[#268F83] text-[9px] font-bold text-white ring-2 ring-white">
                  {unreadNotifsCount}
                </span>
              )}
            </Link>

            {/* Profile Avatar Shortcut */}
            <Link
              to="/faculty/profile"
              className="flex items-center gap-2.5 rounded-xl border border-[#E5EAF0] bg-[#F5F7FA] px-3.5 py-1.5 hover:bg-white hover:border-[#3659C9] transition"
            >
              <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[#142B45] text-white overflow-hidden ring-1 ring-[#3659C9]/40">
                {photoUrl ? (
                  <img src={photoUrl} alt="Avatar" className="h-full w-full object-cover" />
                ) : (
                  <span className="font-display text-[10px] font-black text-white">{userInitials}</span>
                )}
              </div>
              <div className="text-left">
                <span className="block text-xs font-bold text-[#202C3C] leading-tight whitespace-nowrap">
                  {facultyProfile?.fullName || 'Faculty'}
                </span>
                <span className="block text-[10px] font-bold text-[#268F83]">
                  APPROVED
                </span>
              </div>
            </Link>
          </div>
        </header>

        {/* Content Body */}
        <main className="flex-grow p-4 sm:p-6 lg:p-8 max-w-7xl w-full mx-auto">
          <Outlet />
        </main>

        {/* Page Footer */}
        <footer className="border-t border-[#E5EAF0] bg-white py-4 px-8 text-center sm:text-left text-xs text-[#697586] flex flex-col sm:flex-row justify-between gap-2">
          <span>Basaveshwar Engineering College, Bagalkot · Faculty Portal</span>
          <span>EduGenix AI Platform</span>
        </footer>
      </div>

    </div>
  );
}
