import { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import { 
  Users, 
  UserCheck, 
  GraduationCap, 
  Clock, 
  BookMarked, 
  Bell, 
  AlertCircle,
  FileSpreadsheet,
  ChevronRight,
  ShieldCheck,
  CheckCircle2,
  PlusCircle,
  UserPlus,
  BookOpen
} from 'lucide-react';
import { collection, query, where, getDocs, onSnapshot, orderBy, limit } from 'firebase/firestore';
import { db } from '../../lib/firebase';
import { useAuth } from '../../context/AuthContext';
import { getDepartmentName } from '../../lib/departments';
import {
  useFacultyRequestsByStatus,
  normalizeAndDeduplicateFacultyRoster,
} from '../../lib/facultyRequestsService';

interface DashboardStats {
  activeFaculty: number;
  pendingFacultyRequests: number;
  totalStudents: number;
  totalSubjects: number;
  unreadNotifications: number;
}

export default function HodDashboard() {
  const { adminProfile, department: authDepartment, isSuperAdmin, user } = useAuth();
  const department = adminProfile?.department || authDepartment;

  const { requests: pendingRequests, count: pendingCount } = useFacultyRequestsByStatus(
    'PENDING',
    department,
    isSuperAdmin,
    Boolean(user)
  );

  const [stats, setStats] = useState<DashboardStats>({
    activeFaculty: 0,
    pendingFacultyRequests: 0,
    totalStudents: 0,
    totalSubjects: 0,
    unreadNotifications: 0,
  });

  const [recentAuditLogs, setRecentAuditLogs] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);

  const recentRequests = pendingRequests.slice(0, 4);

  useEffect(() => {
    if (!user) return;
    const unsubFaculty = onSnapshot(
      collection(db, 'faculty'),
      (snap) => {
        const rawDocs = snap.docs.map((d) => ({
          id: d.id,
          data: d.data() as Record<string, any>,
        }));
        const activeRoster = normalizeAndDeduplicateFacultyRoster(
          rawDocs,
          department,
          isSuperAdmin,
          true
        );
        setStats((prev) => ({
          ...prev,
          activeFaculty: activeRoster.length,
        }));
      },
      (err) => console.warn('Faculty stats listener notice:', err)
    );
    return () => unsubFaculty();
  }, [user, department, isSuperAdmin]);

  useEffect(() => {
    async function loadDashboardData() {
      if (!user) return;
      setLoading(true);

      try {
        // 1. Students
        const studentsQuery = department && !isSuperAdmin
          ? query(collection(db, 'students'), where('department', '==', department))
          : query(collection(db, 'students'));
        const studentsSnap = await getDocs(studentsQuery);

        // 2. Subjects
        const subjectsQuery = department && !isSuperAdmin
          ? query(collection(db, 'subjects'), where('department', '==', department))
          : query(collection(db, 'subjects'));
        const subjectsSnap = await getDocs(subjectsQuery);

        // 3. Unread notifications
        const notifQuery = query(
          collection(db, 'notifications'),
          where('recipientUid', '==', user.uid),
          where('isRead', '==', false)
        );
        const notifSnap = await getDocs(notifQuery);

        setStats((prev) => ({
          ...prev,
          totalStudents: studentsSnap.size,
          totalSubjects: subjectsSnap.size,
          unreadNotifications: notifSnap.size,
        }));

        // Recent Audit Logs
        try {
          const auditQ = query(collection(db, 'audit_logs'), orderBy('timestamp', 'desc'), limit(5));
          const auditSnap = await getDocs(auditQ);
          setRecentAuditLogs(auditSnap.docs.map(d => ({ id: d.id, ...d.data() })));
        } catch (auditErr) {
          console.warn('Audit query notice:', auditErr);
        }

      } catch (err) {
        console.error('Error loading dashboard stats:', err);
      } finally {
        setLoading(false);
      }
    }

    loadDashboardData();
  }, [user, department, isSuperAdmin]);

  const deptDisplayName = department === 'Institutional Administration'
    ? 'All Engineering Departments'
    : getDepartmentName(department || '');

  return (
    <div className="space-y-6">
      
      {/* Welcome Banner */}
      <div className="rounded-3xl border border-[#E5EAF0] bg-white p-6 sm:p-8 shadow-xs relative overflow-hidden">
        <div className="flex flex-col md:flex-row items-start md:items-center justify-between gap-6 relative z-10">
          <div>
            <div className="inline-flex items-center gap-2 rounded-full border border-[#3659C9]/20 bg-[#F5F7FA] px-3.5 py-1 text-xs font-bold text-[#3659C9] shadow-2xs mb-3">
              <ShieldCheck className="h-3.5 w-3.5 text-[#268F83]" />
              <span>HOD & Administrative Control Center</span>
            </div>
            <h1 className="font-display text-2xl sm:text-3xl font-extrabold text-[#202C3C]">
              Welcome back, {adminProfile?.fullName || 'HOD Admin'}
            </h1>
            <p className="mt-1 text-xs sm:text-sm text-[#697586]">
              Department of <strong className="text-[#202C3C]">{deptDisplayName}</strong> · Basaveshwar Engineering College, Bagalkot
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <Link
              to="/faculty/requests"
              className="inline-flex items-center gap-2 rounded-xl bg-[#142B45] px-4 py-2.5 text-xs font-bold text-white shadow-xs hover:bg-[#1a3556] transition active:scale-95 cursor-pointer"
            >
              <UserCheck className="h-4 w-4 text-[#268F83]" />
              <span>Faculty Requests ({pendingCount})</span>
            </Link>

            <Link
              to="/students/enrollment"
              className="inline-flex items-center gap-2 rounded-xl border border-[#E5EAF0] bg-[#F5F7FA] px-4 py-2.5 text-xs font-bold text-[#202C3C] hover:bg-white hover:border-[#3659C9] transition active:scale-95 cursor-pointer"
            >
              <FileSpreadsheet className="h-4 w-4 text-[#3659C9]" />
              <span>Batch Excel Enrollment</span>
            </Link>
          </div>
        </div>
      </div>

      {/* Stat Cards Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        
        {/* Active Faculty */}
        <div className="rounded-2xl border border-[#E5EAF0] bg-white p-5 shadow-2xs flex items-center justify-between">
          <div>
            <span className="block text-xs font-bold uppercase tracking-wider text-[#697586]">
              Active Faculty
            </span>
            <span className="font-display text-2xl font-black text-[#202C3C] mt-1 block">
              {stats.activeFaculty}
            </span>
            <Link to="/faculty/approved" className="mt-2 text-[11px] font-bold text-[#3659C9] hover:underline block">
              View roster →
            </Link>
          </div>
          <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-[#3659C9]/10 text-[#3659C9]">
            <Users className="h-6 w-6" />
          </div>
        </div>

        {/* Pending Requests */}
        <div className="rounded-2xl border border-[#E5EAF0] bg-white p-5 shadow-2xs flex items-center justify-between">
          <div>
            <span className="block text-xs font-bold uppercase tracking-wider text-[#697586]">
              Pending Approval
            </span>
            <span className="font-display text-2xl font-black text-[#202C3C] mt-1 block">
              {pendingCount}
            </span>
            <Link to="/faculty/requests" className="mt-2 text-[11px] font-bold text-[#3659C9] hover:underline block">
              Review queue →
            </Link>
          </div>
          <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-amber-500/10 text-amber-600">
            <Clock className="h-6 w-6" />
          </div>
        </div>

        {/* Total Students */}
        <div className="rounded-2xl border border-[#E5EAF0] bg-white p-5 shadow-2xs flex items-center justify-between">
          <div>
            <span className="block text-xs font-bold uppercase tracking-wider text-[#697586]">
              Enrolled Students
            </span>
            <span className="font-display text-2xl font-black text-[#202C3C] mt-1 block">
              {stats.totalStudents}
            </span>
            <Link to="/students/directory" className="mt-2 text-[11px] font-bold text-[#3659C9] hover:underline block">
              View nominal roll →
            </Link>
          </div>
          <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-[#268F83]/10 text-[#268F83]">
            <GraduationCap className="h-6 w-6" />
          </div>
        </div>

        {/* Course Subjects */}
        <div className="rounded-2xl border border-[#E5EAF0] bg-white p-5 shadow-2xs flex items-center justify-between">
          <div>
            <span className="block text-xs font-bold uppercase tracking-wider text-[#697586]">
              Subjects Catalog
            </span>
            <span className="font-display text-2xl font-black text-[#202C3C] mt-1 block">
              {stats.totalSubjects}
            </span>
            <Link to="/academic/subjects" className="mt-2 text-[11px] font-bold text-[#3659C9] hover:underline block">
              Manage curriculum →
            </Link>
          </div>
          <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-[#6256C7]/10 text-[#6256C7]">
            <BookMarked className="h-6 w-6" />
          </div>
        </div>

      </div>

      {/* Quick Actions & Recent Requests Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        
        {/* Left Column: Quick Actions */}
        <div className="lg:col-span-4 rounded-3xl border border-[#E5EAF0] bg-white p-6 shadow-xs space-y-4">
          <h3 className="font-display text-base font-bold text-[#202C3C] border-b border-[#E5EAF0] pb-3">
            Quick Actions
          </h3>

          <div className="space-y-2.5">
            <Link
              to="/faculty/requests"
              className="flex items-center justify-between p-3.5 rounded-2xl border border-[#E5EAF0] bg-[#F5F7FA] hover:bg-white hover:border-[#3659C9] transition group"
            >
              <div className="flex items-center gap-3">
                <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#3659C9] text-white">
                  <UserCheck className="h-4 w-4" />
                </div>
                <div>
                  <p className="text-xs font-bold text-[#202C3C]">Faculty Approval Queue</p>
                  <p className="text-[11px] text-[#697586]">Approve or reject pending faculty</p>
                </div>
              </div>
              <ChevronRight className="h-4 w-4 text-slate-400 group-hover:translate-x-1 group-hover:text-[#3659C9] transition-all" />
            </Link>

            <Link
              to="/students/enrollment"
              className="flex items-center justify-between p-3.5 rounded-2xl border border-[#E5EAF0] bg-[#F5F7FA] hover:bg-white hover:border-[#268F83] transition group"
            >
              <div className="flex items-center gap-3">
                <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#268F83] text-white">
                  <FileSpreadsheet className="h-4 w-4" />
                </div>
                <div>
                  <p className="text-xs font-bold text-[#202C3C]">Enroll Nominal Roll</p>
                  <p className="text-[11px] text-[#697586]">Single form or Excel batch upload</p>
                </div>
              </div>
              <ChevronRight className="h-4 w-4 text-slate-400 group-hover:translate-x-1 group-hover:text-[#268F83] transition-all" />
            </Link>

            <Link
              to="/academic/subjects"
              className="flex items-center justify-between p-3.5 rounded-2xl border border-[#E5EAF0] bg-[#F5F7FA] hover:bg-white hover:border-[#6256C7] transition group"
            >
              <div className="flex items-center gap-3">
                <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#6256C7] text-white">
                  <BookOpen className="h-4 w-4" />
                </div>
                <div>
                  <p className="text-xs font-bold text-[#202C3C]">Manage Curriculum</p>
                  <p className="text-[11px] text-[#697586]">Add courses, credits, & lab schemes</p>
                </div>
              </div>
              <ChevronRight className="h-4 w-4 text-slate-400 group-hover:translate-x-1 group-hover:text-[#6256C7] transition-all" />
            </Link>
          </div>
        </div>

        {/* Right Column: Pending Faculty Requests */}
        <div className="lg:col-span-8 rounded-3xl border border-[#E5EAF0] bg-white p-6 shadow-xs space-y-4">
          <div className="flex items-center justify-between border-b border-[#E5EAF0] pb-3">
            <h3 className="font-display text-base font-bold text-[#202C3C]">
              Pending Faculty Requests Queue
            </h3>
            <Link to="/faculty/requests" className="text-xs font-bold text-[#3659C9] hover:underline">
              View all ({pendingCount}) →
            </Link>
          </div>

          {recentRequests.length === 0 ? (
            <div className="py-12 text-center">
              <CheckCircle2 className="mx-auto h-10 w-10 text-emerald-500/80" />
              <p className="mt-2 text-xs font-bold text-[#202C3C]">No Pending Registration Requests</p>
              <p className="mt-0.5 text-[11px] text-[#697586]">All submitted faculty requests have been processed.</p>
            </div>
          ) : (
            <div className="space-y-3">
              {recentRequests.map((req) => (
                <div key={req.id} className="flex flex-col sm:flex-row items-start sm:items-center justify-between p-4 rounded-2xl border border-[#E5EAF0] bg-[#F5F7FA] gap-3">
                  <div>
                    <span className="font-display text-xs font-bold text-[#202C3C]">{req.fullName}</span>
                    <p className="text-[11px] text-[#697586]">{req.email} · {req.designation || 'Faculty'}</p>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="rounded-full bg-amber-100 px-2.5 py-0.5 text-[10px] font-bold text-amber-800">
                      PENDING REVIEW
                    </span>
                    <Link
                      to={`/faculty/requests?review=${encodeURIComponent(req.id)}`}
                      state={{ reviewRequestId: req.id, reviewRequest: req }}
                      className="rounded-xl bg-[#142B45] px-3.5 py-1.5 text-xs font-bold text-white hover:bg-[#1a3556] transition cursor-pointer"
                    >
                      Review
                    </Link>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

      </div>

      {/* Audit Logs Table */}
      <div className="rounded-3xl border border-[#E5EAF0] bg-white p-6 shadow-xs space-y-4">
        <h3 className="font-display text-base font-bold text-[#202C3C] border-b border-[#E5EAF0] pb-3">
          Recent Administrative Audit Logs
        </h3>

        {recentAuditLogs.length === 0 ? (
          <p className="text-xs text-[#697586] text-center py-6">No administrative audit events recorded yet.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[#E5EAF0] bg-[#F5F7FA] text-[11px] font-extrabold uppercase tracking-wider text-[#697586]">
                  <th className="py-2.5 px-3">Actor Email</th>
                  <th className="py-2.5 px-3">Action</th>
                  <th className="py-2.5 px-3">Details</th>
                  <th className="py-2.5 px-3">Timestamp</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E5EAF0] text-xs text-[#202C3C]">
                {recentAuditLogs.map((log) => (
                  <tr key={log.id} className="hover:bg-slate-50">
                    <td className="py-3 px-3 font-medium">{log.actorEmail || 'System'}</td>
                    <td className="py-3 px-3 font-bold text-[#3659C9]">{log.action}</td>
                    <td className="py-3 px-3 text-[#697586] max-w-xs truncate">{log.details}</td>
                    <td className="py-3 px-3 text-[11px] text-slate-400 font-mono">
                      {log.timestamp?.seconds ? new Date(log.timestamp.seconds * 1000).toLocaleString() : 'Recent'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

    </div>
  );
}
