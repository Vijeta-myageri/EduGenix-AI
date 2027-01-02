import { useState, useEffect } from 'react';
import { 
  collection, 
  query, 
  where, 
  onSnapshot 
} from 'firebase/firestore';
import { db } from '../../lib/firebase';
import { useAuth } from '../../context/AuthContext';
import { 
  Search, 
  Users, 
  AlertCircle, 
  Loader2, 
  Eye, 
  X,
  ChevronLeft,
  ChevronRight
} from 'lucide-react';
import { DEPARTMENTS, getDepartmentName, getDepartmentCode } from '../../lib/departments';
import { normalizeAndDeduplicateFacultyRoster } from '../../lib/facultyRequestsService';

export default function FacultyDirectory() {
  const { department: authDepartment, adminProfile, isSuperAdmin } = useAuth();
  const department = adminProfile?.department || authDepartment;
  const [rawFacultyDocs, setRawFacultyDocs] = useState<Array<{ id: string; data: Record<string, any> }>>([]);
  const [loading, setLoading] = useState(true);
  const [searchTerm, setSearchTerm] = useState('');
  const [deptFilter, setDeptFilter] = useState(department || 'ALL');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [selectedMember, setSelectedMember] = useState<any | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Pagination
  const [currentPage, setCurrentPage] = useState(1);
  const pageSize = 10;

  useEffect(() => {
    setLoading(true);
    const unsub = onSnapshot(
      collection(db, 'faculty'),
      (snap) => {
        setRawFacultyDocs(
          snap.docs.map((doc) => ({
            id: doc.id,
            data: doc.data() as Record<string, any>,
          }))
        );
        setLoading(false);
      },
      (err) => {
        console.error('Error loading faculty directory:', err);
        setError('Unable to fetch faculty directory records from Firestore.');
        setLoading(false);
      }
    );

    return unsub;
  }, []);

  const activeDeptScope = isSuperAdmin
    ? deptFilter === 'ALL'
      ? 'ALL'
      : deptFilter
    : department || deptFilter;

  const facultyMembers = normalizeAndDeduplicateFacultyRoster(
    rawFacultyDocs,
    activeDeptScope,
    isSuperAdmin,
    false
  );

  const qSearch = searchTerm.trim().toLowerCase();
  const filtered = facultyMembers.filter((m) => {
    const matchesSearch =
      !qSearch ||
      m.fullName?.toLowerCase().includes(qSearch) ||
      m.email?.toLowerCase().includes(qSearch) ||
      m.department?.toLowerCase().includes(qSearch) ||
      getDepartmentCode(m.department).toLowerCase().includes(qSearch) ||
      (Array.isArray(m.subjects) &&
        m.subjects.some((s: any) => {
          const label =
            typeof s === 'string'
              ? s
              : `${s?.code || ''} ${s?.name || ''}`;
          return label.toLowerCase().includes(qSearch);
        }));

    const matchesStatus = statusFilter === 'ALL' || m.status === statusFilter;
    return matchesSearch && matchesStatus;
  });

  const totalPages = Math.ceil(filtered.length / pageSize) || 1;
  const paginated = filtered.slice((currentPage - 1) * pageSize, currentPage * pageSize);

  const getStatusBadge = (status: string) => {
    switch (status) {
      case 'ACTIVE':
        return <span className="rounded-md border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[10px] font-bold text-emerald-700">Active</span>;
      case 'RESIGNED':
        return <span className="rounded-md border border-slate-200 bg-slate-100 px-2 py-0.5 text-[10px] font-bold text-slate-700">Resigned</span>;
      case 'TRANSFERRED':
        return <span className="rounded-md border border-blue-200 bg-blue-50 px-2 py-0.5 text-[10px] font-bold text-blue-700">Transferred</span>;
      case 'INACTIVE':
        return <span className="rounded-md border border-amber-200 bg-amber-50 px-2 py-0.5 text-[10px] font-bold text-amber-700">Inactive</span>;
      default:
        return <span className="rounded-md border border-slate-200 bg-slate-50 px-2 py-0.5 text-[10px] font-bold text-slate-600">{status || 'Unknown'}</span>;
    }
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-slate-900 sm:text-2xl">
            Institutional Faculty Directory
          </h1>
          <p className="mt-0.5 text-xs text-slate-500">
            Comprehensive register of teaching staff, department affiliations, and course assignments
          </p>
        </div>

        <div className="flex items-center gap-2">
          <span className="rounded-full border border-slate-200 bg-white px-3 py-1 text-xs font-bold text-slate-700">
            {filtered.length} Total Registered
          </span>
        </div>
      </div>

      {error && (
        <div className="flex items-start gap-2.5 rounded-xl border border-red-200 bg-red-50 p-4 text-xs text-red-700">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* Filter and Search Bar */}
      <div className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-white p-3 shadow-xs lg:flex-row lg:items-center lg:justify-between">
        <div className="relative flex-1">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            value={searchTerm}
            onChange={(e) => {
              setSearchTerm(e.target.value);
              setCurrentPage(1);
            }}
            placeholder="Search by name, institutional email, department, or subject code..."
            className="w-full rounded-lg border-0 py-1.5 pl-9 pr-4 text-xs outline-none placeholder:text-slate-400 focus:ring-0"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {isSuperAdmin && (
            <div className="flex items-center gap-1.5">
              <span className="text-xs text-slate-400">Department:</span>
              <select
                value={deptFilter}
                onChange={(e) => {
                  setDeptFilter(e.target.value);
                  setCurrentPage(1);
                }}
                className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs outline-none focus:border-slate-900"
              >
                <option value="ALL">All Departments</option>
                {DEPARTMENTS.map(d => (
                  <option key={d.id} value={d.id}>{d.shortName} ({d.code})</option>
                ))}
              </select>
            </div>
          )}

          <div className="flex items-center gap-1.5">
            <span className="text-xs text-slate-400">Status:</span>
            <select
              value={statusFilter}
              onChange={(e) => {
                setStatusFilter(e.target.value);
                setCurrentPage(1);
              }}
              className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs outline-none focus:border-slate-900"
            >
              <option value="ALL">All Statuses</option>
              <option value="ACTIVE">Active</option>
              <option value="RESIGNED">Resigned</option>
              <option value="TRANSFERRED">Transferred</option>
              <option value="INACTIVE">Inactive</option>
            </select>
          </div>
        </div>
      </div>

      {/* Directory Table */}
      <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-bold uppercase tracking-wider text-slate-500">
                <th className="px-6 py-3.5">Name</th>
                <th className="px-6 py-3.5">Institutional Email</th>
                <th className="px-6 py-3.5">Department</th>
                <th className="px-6 py-3.5">Designation</th>
                <th className="px-6 py-3.5">Status</th>
                <th className="px-6 py-3.5">Assigned Courses</th>
                <th className="px-6 py-3.5 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-xs">
              {loading ? (
                <tr>
                  <td colSpan={7} className="px-6 py-12 text-center text-slate-400">
                    <div className="flex items-center justify-center gap-2">
                      <Loader2 className="h-5 w-5 animate-spin text-slate-400" />
                      <span>Loading faculty directory...</span>
                    </div>
                  </td>
                </tr>
              ) : paginated.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-6 py-14 text-center text-slate-400">
                    <div className="flex flex-col items-center">
                      <Users className="h-10 w-10 text-slate-300 mb-2" />
                      <p className="font-semibold text-slate-700">No Faculty Records Found</p>
                      <p className="mt-1 text-[11px] text-slate-400 max-w-sm">
                        {searchTerm || statusFilter !== 'ALL'
                          ? 'No faculty matched your specified query.'
                          : `The faculty register for ${getDepartmentName(department)} is currently empty.`}
                      </p>
                    </div>
                  </td>
                </tr>
              ) : (
                paginated.map((member) => (
                  <tr key={member.id} className="hover:bg-slate-50/70 transition-colors">
                    <td className="px-6 py-4 font-bold text-slate-900">
                      {member.fullName}
                    </td>
                    <td className="px-6 py-4 font-mono text-[11px] text-slate-600">
                      {member.email}
                    </td>
                    <td className="px-6 py-4">
                      <span className="rounded bg-slate-100 px-2 py-0.5 text-[11px] font-bold text-slate-700">
                        {getDepartmentCode(member.department)}
                      </span>
                    </td>
                    <td className="px-6 py-4 text-slate-600">
                      {member.designation || 'Faculty'}
                    </td>
                    <td className="px-6 py-4">
                      {getStatusBadge(member.status)}
                    </td>
                    <td className="px-6 py-4">
                      <div className="flex flex-wrap gap-1 max-w-xs">
                        {(!member.subjects || member.subjects.length === 0) ? (
                          <span className="text-[11px] text-slate-400 italic">None</span>
                        ) : (
                          member.subjects.map((sub: any, idx: number) => {
                            const subCode = typeof sub === 'string' ? sub : (sub?.code || sub?.name || JSON.stringify(sub));
                            return (
                              <span key={idx} className="rounded bg-purple-50 px-1.5 py-0.5 text-[10px] font-bold text-purple-700 border border-purple-200">
                                {subCode}
                              </span>
                            );
                          })
                        )}
                      </div>
                    </td>
                    <td className="px-6 py-4 text-right">
                      <button
                        type="button"
                        onClick={() => setSelectedMember(member)}
                        className="rounded-lg border border-slate-200 p-1.5 text-slate-600 hover:bg-slate-100 transition"
                        title="View Details"
                      >
                        <Eye className="h-4 w-4" />
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination bar */}
        {filtered.length > pageSize && (
          <div className="flex items-center justify-between border-t border-slate-100 px-6 py-3 text-xs text-slate-500">
            <span>
              Showing {(currentPage - 1) * pageSize + 1} to {Math.min(currentPage * pageSize, filtered.length)} of {filtered.length} entries
            </span>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setCurrentPage(p => Math.max(1, p - 1))}
                disabled={currentPage === 1}
                className="rounded-lg border border-slate-200 p-1.5 hover:bg-slate-50 disabled:opacity-40"
              >
                <ChevronLeft className="h-4 w-4" />
              </button>
              <span className="font-semibold text-slate-700">
                Page {currentPage} of {totalPages}
              </span>
              <button
                type="button"
                onClick={() => setCurrentPage(p => Math.min(totalPages, p + 1))}
                disabled={currentPage === totalPages}
                className="rounded-lg border border-slate-200 p-1.5 hover:bg-slate-50 disabled:opacity-40"
              >
                <ChevronRight className="h-4 w-4" />
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Member Details Modal */}
      {selectedMember && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div className="fixed inset-0 bg-slate-900/40 backdrop-blur-xs" onClick={() => setSelectedMember(null)} />
          <div className="relative w-full max-w-lg rounded-2xl bg-white p-6 shadow-xl">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="text-base font-bold text-slate-900">Faculty Directory Record</h3>
              <button
                onClick={() => setSelectedMember(null)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="mt-4 space-y-3 text-xs">
              <div className="grid grid-cols-2 gap-3">
                <div className="rounded-xl border border-slate-100 bg-slate-50 p-3">
                  <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Full Name</p>
                  <p className="mt-0.5 text-sm font-bold text-slate-900">{selectedMember.fullName}</p>
                </div>
                <div className="rounded-xl border border-slate-100 bg-slate-50 p-3">
                  <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Current Status</p>
                  <div className="mt-1">{getStatusBadge(selectedMember.status)}</div>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="rounded-xl border border-slate-100 bg-slate-50 p-3">
                  <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Department</p>
                  <p className="mt-0.5 font-semibold text-slate-800">{getDepartmentName(selectedMember.department)}</p>
                </div>
                <div className="rounded-xl border border-slate-100 bg-slate-50 p-3">
                  <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Designation</p>
                  <p className="mt-0.5 font-semibold text-slate-800">{selectedMember.designation || 'Faculty'}</p>
                </div>
              </div>

              <div className="rounded-xl border border-slate-100 bg-slate-50 p-3">
                <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Institutional Email</p>
                <p className="mt-0.5 font-mono text-xs text-slate-800">{selectedMember.email}</p>
              </div>

              <div className="rounded-xl border border-slate-100 bg-slate-50 p-3">
                <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Allocated Subjects</p>
                <div className="mt-1.5 flex flex-wrap gap-1.5">
                  {(!selectedMember.subjects || selectedMember.subjects.length === 0) ? (
                    <span className="text-slate-400 italic">No assigned subjects</span>
                  ) : (
                    selectedMember.subjects.map((sub: any, idx: number) => {
                      const subCode = typeof sub === 'string' ? sub : (sub?.code || sub?.name || JSON.stringify(sub));
                      return (
                        <span key={idx} className="rounded bg-purple-50 px-2 py-0.5 text-xs font-bold text-purple-700 border border-purple-200">
                          {subCode}
                        </span>
                      );
                    })
                  )}
                </div>
              </div>

              {selectedMember.departureNotes && (
                <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-3 text-amber-900">
                  <p className="text-[10px] font-bold uppercase tracking-wider">Departure / Status Change Archive Details</p>
                  <p className="mt-1 text-xs">{selectedMember.departureNotes}</p>
                </div>
              )}
            </div>

            <div className="mt-6 flex justify-end border-t border-slate-100 pt-3">
              <button
                type="button"
                onClick={() => setSelectedMember(null)}
                className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-50"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
