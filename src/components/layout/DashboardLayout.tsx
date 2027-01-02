import { useState, useEffect } from 'react';
import { Navigate, Outlet, Link, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { 
  LayoutDashboard, 
  Users, 
  UserSquare2, 
  BookMarked, 
  Bell, 
  Settings, 
  UserCircle, 
  LogOut,
  ChevronDown,
  GraduationCap,
  ShieldCheck,
  ShieldAlert,
  Menu,
  X,
  ExternalLink,
  ArrowLeft
} from 'lucide-react';
import { collection, query, where, onSnapshot } from 'firebase/firestore';
import { db } from '../../lib/firebase';
import { getDepartmentName } from '../../lib/departments';
import { useFacultyRequestsByStatus } from '../../lib/facultyRequestsService';

interface SubItem {
  label: string;
  to: string;
}

interface NavItemProps {
  icon: any;
  label: string;
  to: string;
  subItems?: SubItem[];
  badgeCount?: number;
  onNavigate?: () => void;
}

function NavItem({ icon: Icon, label, to, subItems, badgeCount, onNavigate }: NavItemProps) {
  const location = useLocation();
  const isActive = location.pathname === to || (subItems && subItems.some(item => location.pathname === item.to));
  const isExactActive = location.pathname === to;
  const [isOpen, setIsOpen] = useState(Boolean(isActive));

  useEffect(() => {
    if (isActive && subItems) {
      setIsOpen(true);
    }
  }, [isActive, subItems]);

  if (subItems) {
    return (
      <div className="mb-1">
        <button
          type="button"
          onClick={() => setIsOpen(!isOpen)}
          className={`flex w-full items-center justify-between rounded-xl px-3.5 py-2.5 text-xs font-semibold transition-all cursor-pointer ${
            isActive
              ? 'bg-white/10 text-white shadow-xs border border-white/10'
              : 'text-slate-300 hover:bg-white/5 hover:text-white'
          }`}
        >
          <div className="flex items-center gap-2.5">
            <Icon className={`h-4 w-4 shrink-0 ${isActive ? 'text-[#3659C9]' : 'text-slate-400'}`} />
            <span className="truncate">{label}</span>
          </div>
          <div className="flex items-center gap-1.5">
            {Boolean(badgeCount && badgeCount > 0) && (
              <span className="rounded-full bg-[#3659C9] px-2 py-0.5 text-[10px] font-bold text-white">
                {badgeCount}
              </span>
            )}
            <ChevronDown className={`h-3.5 w-3.5 transition-transform ${isOpen ? 'rotate-180' : ''}`} />
          </div>
        </button>

        {isOpen && (
          <div className="ml-5 mt-1 space-y-0.5 border-l border-white/20 pl-3">
            {subItems.map((sub) => {
              const isSubActive = location.pathname === sub.to;
              return (
                <Link
                  key={sub.to}
                  to={sub.to}
                  onClick={onNavigate}
                  className={`block rounded-lg px-2.5 py-1.5 text-xs font-semibold transition-colors ${
                    isSubActive
                      ? 'bg-[#3659C9] font-bold text-white shadow-xs'
                      : 'text-slate-300 hover:bg-white/5 hover:text-white'
                  }`}
                >
                  {sub.label}
                </Link>
              );
            })}
          </div>
        )}
      </div>
    );
  }

  return (
    <Link
      to={to}
      onClick={onNavigate}
      className={`mb-1 flex items-center justify-between rounded-xl px-3.5 py-2.5 text-xs font-semibold transition-all ${
        isExactActive
          ? 'bg-[#3659C9] text-white shadow-xs font-bold'
          : 'text-slate-300 hover:bg-white/5 hover:text-white'
      }`}
    >
      <div className="flex items-center gap-2.5">
        <Icon className={`h-4 w-4 shrink-0 ${isExactActive ? 'text-white' : 'text-slate-400'}`} />
        <span className="truncate">{label}</span>
      </div>
      {Boolean(badgeCount && badgeCount > 0) && (
        <span className="rounded-full bg-[#268F83] px-2 py-0.5 text-[10px] font-bold text-white">
          {badgeCount}
        </span>
      )}
    </Link>
  );
}

export default function DashboardLayout() {
  const { user, adminProfile, department, isAdmin, isSuperAdmin, isPending, isInactive, activePortal, loading, logout } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();

  const effectiveDepartment = adminProfile?.department || department;

  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [unreadNotifsCount, setUnreadNotifsCount] = useState(0);

  const { count: unreadRequestsCount } = useFacultyRequestsByStatus(
    'PENDING',
    effectiveDepartment,
    isSuperAdmin,
    Boolean(user && adminProfile)
  );

  // Profile photo url
  const photoUrl = adminProfile?.profileImageUrl || adminProfile?.photoURL || user?.photoURL;
  const userInitials = adminProfile?.fullName
    ? adminProfile.fullName
        .split(' ')
        .map((n) => n[0])
        .join('')
        .slice(0, 2)
        .toUpperCase()
    : 'HOD';

  const handleDashboardBack = () => {
    if (window.history.state && window.history.state.idx > 0) {
      navigate(-1);
    } else {
      navigate('/dashboard');
    }
  };

  // Listen to unread notifications
  useEffect(() => {
    if (!user || !adminProfile) return;

    const notifQ = query(
      collection(db, 'notifications'),
      where('recipientUid', '==', user.uid),
      where('isRead', '==', false)
    );

    const unsubNotif = onSnapshot(notifQ, (snap) => {
      setUnreadNotifsCount(snap.size);
    }, (err) => console.warn('Notif count listener notice:', err));

    return () => {
      unsubNotif();
    };
  }, [user, adminProfile]);

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#F7F6F2]">
        <div className="flex flex-col items-center gap-3">
          <div className="h-10 w-10 animate-spin rounded-full border-4 border-[#635BDB] border-t-transparent" />
          <p className="text-xs font-bold text-[#14243A]">Verifying HOD Session...</p>
        </div>
      </div>
    );
  }

  // Auth Protection Gate
  if (!user) {
    return <Navigate to="/auth/login?portal=hod" replace />;
  }

  const isWrongPortalSession = Boolean(activePortal && activePortal !== 'hod');

  if (isPending || isInactive || !isAdmin || isWrongPortalSession) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center bg-[#F7F6F2] p-4 text-center">
        <div className="w-full max-w-md rounded-3xl border border-slate-200/90 bg-white p-8 shadow-xl">
          <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-amber-50 text-amber-700">
            <ShieldAlert className="h-8 w-8" />
          </div>
          <h2 className="font-display text-xl font-bold text-[#14243A]">
            HOD Portal Access Restricted
          </h2>
          <p className="mt-2 text-xs leading-relaxed text-[#667085]">
            {isWrongPortalSession
              ? `Your current session is authenticated under the ${
                  activePortal === 'faculty' ? 'Faculty Portal' : 'Student Portal'
                }. To access the HOD/Admin Dashboard, please sign in through HOD Login.`
              : isPending
              ? 'Your HOD account status is currently PENDING. Please contact the Principal or College Administrator to activate your account.'
              : 'Your account lacks HOD/Administrative authorization. Faculty and Student accounts cannot access the HOD Portal.'}
          </p>
          <div className="mt-6 flex flex-col gap-2">
            {isWrongPortalSession && (
              <button
                onClick={() =>
                  navigate(
                    activePortal === 'faculty' ? '/faculty/dashboard' : '/student/dashboard'
                  )
                }
                className="rounded-xl bg-[#3659C9] py-2.5 text-xs font-bold text-white shadow-xs hover:bg-[#2e4ea8] transition cursor-pointer"
              >
                Return to {activePortal === 'faculty' ? 'Faculty' : 'Student'} Dashboard
              </button>
            )}
            <button
              onClick={() => navigate('/auth/login?portal=hod')}
              className="rounded-xl bg-[#14243A] py-2.5 text-xs font-bold text-white shadow-xs hover:bg-[#1f334f] transition cursor-pointer"
            >
              Go to HOD Login
            </button>
            <button
              onClick={logout}
              className="rounded-xl border border-slate-200 py-2.5 text-xs font-bold text-[#667085] hover:bg-slate-50 transition cursor-pointer"
            >
              Sign Out Session
            </button>
          </div>
        </div>
      </div>
    );
  }

  const departmentDisplayName = adminProfile?.department === 'Institutional Administration'
    ? 'All Engineering Branches (Super-Admin)'
    : getDepartmentName(adminProfile?.department || '');

  // Navigation Items
  const navItems = [
    {
      icon: LayoutDashboard,
      label: 'Dashboard',
      to: '/dashboard',
    },
    {
      icon: Users,
      label: 'Faculty Management',
      to: '/faculty/requests',
      badgeCount: unreadRequestsCount,
      subItems: [
        { label: 'Registration Requests', to: '/faculty/requests' },
        { label: 'Approved Faculty', to: '/faculty/approved' },
        { label: 'Rejected Faculty', to: '/faculty/rejected' },
        { label: 'Faculty Directory', to: '/faculty/directory' },
      ],
    },
    {
      icon: UserSquare2,
      label: 'Student Management',
      to: '/students/enrollment',
      subItems: [
        { label: 'Student Enrollment', to: '/students/enrollment' },
        { label: 'Student Directory', to: '/students/directory' },
      ],
    },
    {
      icon: BookMarked,
      label: 'Academic Management',
      to: '/academic/subjects',
      subItems: [
        { label: 'Subjects Catalog', to: '/academic/subjects' },
        { label: 'Semesters', to: '/academic/semesters' },
        { label: 'Academic Years', to: '/academic/years' },
        { label: 'QP Moderation & Approvals', to: '/academic/qp-approvals' },
      ],
    },
    {
      icon: Bell,
      label: 'Notifications',
      to: '/notifications',
      badgeCount: unreadNotifsCount,
    },
    {
      icon: Settings,
      label: 'Settings',
      to: '/settings',
    },
    {
      icon: UserCircle,
      label: 'My Profile',
      to: '/profile',
    },
  ];

  // Derive Current Page Title for Header Breadcrumb
  const getPageTitle = () => {
    const path = location.pathname;
    if (path === '/dashboard') return 'Department Overview';
    if (path === '/faculty/requests') return 'Faculty Registration Requests';
    if (path === '/faculty/approved') return 'Approved Faculty Roster';
    if (path === '/faculty/rejected') return 'Rejected Requests Log';
    if (path === '/faculty/directory') return 'Complete Faculty Directory';
    if (path === '/students/enrollment') return 'Student Nominal Roll Enrollment';
    if (path === '/students/directory') return 'Student Directory & Records';
    if (path === '/academic/subjects') return 'Subjects & Curriculum Catalog';
    if (path === '/academic/semesters') return 'Semesters Management';
    if (path === '/academic/years') return 'Academic Years Configuration';
    if (path === '/academic/qp-approvals') return 'Question Paper Moderation & Approvals';
    if (path === '/notifications') return 'System Notifications';
    if (path === '/settings') return 'Department Portal Settings';
    if (path === '/profile') return 'My Administrative Profile';
    return 'HOD Portal';
  };

  return (
    <div className="min-h-screen bg-[#F5F7FA] text-[#202C3C] flex flex-col md:flex-row">
      
      {/* Mobile Top Header */}
      <div className="flex md:hidden items-center justify-between bg-[#142B45] text-white p-4 border-b border-white/10">
        <div className="flex items-center gap-2.5">
          {location.pathname !== '/dashboard' && (
            <button
              type="button"
              onClick={handleDashboardBack}
              className="inline-flex items-center gap-1 rounded-lg border border-white/20 bg-white/5 px-2.5 py-1 text-xs font-bold text-white hover:bg-white/10 transition active:scale-95 mr-1"
              aria-label="Back to previous page"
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
            <p className="text-[10px] text-slate-300">{adminProfile?.department?.toUpperCase()}</p>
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
            <Link to="/dashboard" className="flex items-center gap-3 group">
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

            {/* Department Badge Card in Sidebar */}
            <div className="mt-4 rounded-xl bg-white/5 p-3 border border-white/10">
              <p className="text-[10px] font-extrabold uppercase tracking-wider text-[#268F83]">
                Active Department Scope
              </p>
              <p className="font-display text-xs font-bold text-white mt-0.5 truncate">
                {departmentDisplayName}
              </p>
            </div>
          </div>

          {/* Navigation Links */}
          <div className="p-3 space-y-0.5 overflow-y-auto max-h-[calc(100vh-16rem)]">
            <p className="px-3 py-1 text-[10px] font-extrabold uppercase tracking-widest text-slate-400">
              Administrative Portal
            </p>
            {navItems.map((item) => (
              <NavItem
                key={item.to}
                icon={item.icon}
                label={item.label}
                to={item.to}
                subItems={item.subItems}
                badgeCount={item.badgeCount}
                onNavigate={() => setMobileMenuOpen(false)}
              />
            ))}
          </div>
        </div>

        {/* Bottom User Info & Logout */}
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
                {adminProfile?.fullName || 'HOD User'}
              </p>
              <p className="text-[10px] text-[#268F83] font-medium truncate">
                {adminProfile?.role === 'SUPER_ADMIN' ? 'Super Admin' : 'Head of Department'}
              </p>
            </div>
          </div>

          <button
            onClick={logout}
            className="flex w-full items-center justify-center gap-2 rounded-xl border border-white/10 bg-white/5 py-2 text-xs font-bold text-slate-300 hover:bg-red-500/20 hover:text-red-200 hover:border-red-500/30 transition cursor-pointer"
          >
            <LogOut className="h-3.5 w-3.5 text-red-400" />
            <span>Sign Out Session</span>
          </button>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex-grow flex flex-col min-w-0">
        
        {/* Desktop Header Bar */}
        <header className="hidden md:flex h-16 items-center justify-between border-b border-[#E5EAF0] bg-white px-8 shadow-xs">
          <div className="flex items-center gap-3.5">
            {location.pathname !== '/dashboard' && (
              <button
                type="button"
                onClick={handleDashboardBack}
                className="inline-flex items-center gap-1.5 rounded-xl border border-[#E5EAF0] bg-[#F5F7FA] px-3.5 py-1.5 text-xs font-bold text-[#202C3C] hover:bg-white hover:text-[#3659C9] hover:border-[#3659C9] shadow-xs transition active:scale-95 cursor-pointer"
                aria-label="Back to previous page"
              >
                <ArrowLeft className="h-3.5 w-3.5 text-[#3659C9]" />
                <span>Back</span>
              </button>
            )}

            <div>
              <div className="flex items-center gap-2 text-xs font-semibold text-[#697586]">
                <Link to="/dashboard" className="hover:text-[#202C3C]">Portal</Link>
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
              to="/notifications"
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
              to="/profile"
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
                  {adminProfile?.fullName || 'HOD'}
                </span>
                <span className="block text-[10px] font-bold text-[#268F83]">
                  ACTIVE
                </span>
              </div>
            </Link>
          </div>
        </header>

        {/* Page Viewport */}
        <main className="flex-grow p-4 sm:p-6 lg:p-8 max-w-7xl w-full mx-auto">
          <Outlet />
        </main>

        {/* Page Footer */}
        <footer className="border-t border-[#E5EAF0] bg-white py-4 px-8 text-center sm:text-left text-xs text-[#697586] flex flex-col sm:flex-row justify-between gap-2">
          <span>Basaveshwar Engineering College, Bagalkot · EduGenix AI</span>
          <span>Integrated HOD & Academic Intelligence Platform</span>
        </footer>
      </div>

    </div>
  );
}
