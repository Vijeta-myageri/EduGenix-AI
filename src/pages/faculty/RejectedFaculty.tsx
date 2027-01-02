import { useState } from 'react';
import { 
  collection, 
  doc, 
  updateDoc, 
  addDoc, 
  serverTimestamp 
} from 'firebase/firestore';
import { db } from '../../lib/firebase';
import { useAuth, invalidateProfileCache } from '../../context/AuthContext';
import { 
  Search, 
  XCircle, 
  AlertCircle, 
  CheckCircle2, 
  Loader2, 
  Eye, 
  X, 
  RotateCcw
} from 'lucide-react';
import { DEPARTMENTS, getDepartmentName, getDepartmentCode, normalizeDepartmentId } from '../../lib/departments';
import {
  NormalizedFacultyRequest,
  useFacultyRequestsByStatus,
} from '../../lib/facultyRequestsService';

export default function RejectedFaculty() {
  const { department: authDepartment, isSuperAdmin, user, adminProfile } = useAuth();
  const department = adminProfile?.department || authDepartment;
  const [searchTerm, setSearchTerm] = useState('');
  const [deptFilter, setDeptFilter] = useState(department || 'ALL');
  const [selectedItem, setSelectedItem] = useState<NormalizedFacultyRequest | null>(null);
  const [reconsiderModalItem, setReconsiderModalItem] = useState<NormalizedFacultyRequest | null>(null);
  const [reconsiderNotes, setReconsiderNotes] = useState('');
  const [processingId, setProcessingId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const activeDeptScope = isSuperAdmin
    ? deptFilter === 'ALL'
      ? 'ALL'
      : deptFilter
    : department || deptFilter;

  const {
    requests: rejectedList,
    loading,
    error: subscriptionError,
  } = useFacultyRequestsByStatus('REJECTED', activeDeptScope, isSuperAdmin, Boolean(user));

  const error = actionError || subscriptionError;

  const handleReconsiderConfirm = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reconsiderModalItem || processingId) return;

    setProcessingId(reconsiderModalItem.id);
    setActionError(null);

    try {
      const canonicalDept =
        normalizeDepartmentId(reconsiderModalItem.department) ||
        reconsiderModalItem.department ||
        department ||
        'aiml';

      const targetIds = Array.from(
        new Set([reconsiderModalItem.id, ...(reconsiderModalItem.linkedRequestIds || [])])
      );

      // Revert status to PENDING
      await Promise.all(
        targetIds.map((reqId) =>
          updateDoc(doc(db, 'faculty_requests', reqId), {
            status: 'PENDING',
            department: canonicalDept,
            reconsideredAt: serverTimestamp(),
            reconsideredBy: user?.email || adminProfile?.email || 'HOD',
            reconsiderNotes: reconsiderNotes.trim(),
          })
        )
      );

      // Audit Log
      await addDoc(collection(db, 'audit_logs'), {
        actorUid: user?.uid,
        actorEmail: user?.email,
        action: 'RECONSIDER_FACULTY_REQUEST',
        targetEntity: 'FacultyRequest',
        targetId: reconsiderModalItem.id,
        details: `Reopened rejected application for ${reconsiderModalItem.fullName} for review. Reason: ${reconsiderNotes.trim()}`,
        timestamp: serverTimestamp(),
      });

      invalidateProfileCache();
      setSuccess(`Request for ${reconsiderModalItem.fullName} has been moved back to Pending Registration Requests for reconsideration.`);
      setReconsiderModalItem(null);
      setReconsiderNotes('');
      if (selectedItem?.id === reconsiderModalItem.id) setSelectedItem(null);
    } catch (err: any) {
      console.error('Error reconsidering request:', err);
      setActionError(err?.message || 'Failed to reconsider application.');
    } finally {
      setProcessingId(null);
    }
  };

  const filtered = rejectedList.filter(item => 
    item.fullName?.toLowerCase().includes(searchTerm.toLowerCase()) ||
    item.email?.toLowerCase().includes(searchTerm.toLowerCase()) ||
    item.department?.toLowerCase().includes(searchTerm.toLowerCase()) ||
    item.rejectionReason?.toLowerCase().includes(searchTerm.toLowerCase())
  );

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-slate-900 sm:text-2xl">
            Rejected Faculty Archive
          </h1>
          <p className="mt-0.5 text-xs text-slate-500">
            Official institutional record of declined access requests and audited rejection rationales
          </p>
        </div>

        <div className="flex items-center gap-2">
          <span className="rounded-full border border-red-200 bg-red-50 px-3 py-1 text-xs font-bold text-red-700">
            {rejectedList.length} Rejected
          </span>
        </div>
      </div>

      {error && (
        <div className="flex items-start gap-2.5 rounded-xl border border-red-200 bg-red-50 p-4 text-xs text-red-700">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {success && (
        <div className="flex items-start gap-2.5 rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-xs text-emerald-800">
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
          <span>{success}</span>
        </div>
      )}

      {/* Filter and Search Bar */}
      <div className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-white p-3 shadow-xs sm:flex-row sm:items-center sm:justify-between">
        <div className="relative flex-1">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder="Search rejected records by applicant name, email, or recorded rationale..."
            className="w-full rounded-lg border-0 py-1.5 pl-9 pr-4 text-xs outline-none placeholder:text-slate-400 focus:ring-0"
          />
        </div>

        {isSuperAdmin && (
          <div className="flex items-center gap-2">
            <span className="text-xs text-slate-400">Department:</span>
            <select
              value={deptFilter}
              onChange={(e) => setDeptFilter(e.target.value)}
              className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs outline-none focus:border-slate-900"
            >
              <option value="ALL">All Departments</option>
              {DEPARTMENTS.map(d => (
                <option key={d.id} value={d.id}>{d.shortName} ({d.code})</option>
              ))}
            </select>
          </div>
        )}
      </div>

      {/* Table */}
      <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-bold uppercase tracking-wider text-slate-500">
                <th className="px-6 py-3.5">Applicant Name</th>
                <th className="px-6 py-3.5">Institutional Email</th>
                <th className="px-6 py-3.5">Department</th>
                <th className="px-6 py-3.5">Recorded Rejection Reason</th>
                <th className="px-6 py-3.5">Date</th>
                <th className="px-6 py-3.5 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-xs">
              {loading ? (
                <tr>
                  <td colSpan={6} className="px-6 py-12 text-center text-slate-400">
                    <div className="flex items-center justify-center gap-2">
                      <Loader2 className="h-5 w-5 animate-spin text-slate-400" />
                      <span>Loading rejection records...</span>
                    </div>
                  </td>
                </tr>
              ) : filtered.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-6 py-14 text-center text-slate-400">
                    <div className="flex flex-col items-center">
                      <XCircle className="h-10 w-10 text-slate-300 mb-2" />
                      <p className="font-semibold text-slate-700">No Rejected Requests Recorded</p>
                      <p className="mt-1 text-[11px] text-slate-400 max-w-sm">
                        {searchTerm
                          ? 'No rejected applications matched your search.'
                          : `There are currently no rejected faculty registration records for ${getDepartmentName(department)}.`}
                      </p>
                    </div>
                  </td>
                </tr>
              ) : (
                filtered.map((item) => (
                  <tr key={item.id} className="hover:bg-slate-50/70 transition-colors">
                    <td className="px-6 py-4 font-bold text-slate-900">
                      {item.fullName}
                    </td>
                    <td className="px-6 py-4 font-mono text-[11px] text-slate-600">
                      {item.email}
                    </td>
                    <td className="px-6 py-4">
                      <span className="rounded bg-slate-100 px-2 py-0.5 text-[11px] font-bold text-slate-700">
                        {getDepartmentCode(item.department)}
                      </span>
                    </td>
                    <td className="px-6 py-4 max-w-xs truncate text-slate-700">
                      {item.rejectionReason || <span className="text-slate-400 italic">No reason provided</span>}
                    </td>
                    <td className="px-6 py-4 text-slate-500 text-[11px]">
                      {item.processedAt?.toDate ? item.processedAt.toDate().toLocaleDateString() : 'Archived'}
                    </td>
                    <td className="px-6 py-4 text-right">
                      <div className="flex items-center justify-end gap-1.5">
                        <button
                          type="button"
                          onClick={() => setSelectedItem(item)}
                          className="rounded-lg border border-slate-200 p-1.5 text-slate-600 hover:bg-slate-100 transition"
                          title="View Details"
                        >
                          <Eye className="h-4 w-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setReconsiderModalItem(item);
                            setReconsiderNotes('');
                          }}
                          className="inline-flex items-center gap-1 rounded-lg border border-blue-200 bg-blue-50 px-2.5 py-1.5 text-xs font-bold text-blue-700 hover:bg-blue-100 transition"
                          title="Reconsider Application"
                        >
                          <RotateCcw className="h-3.5 w-3.5" />
                          <span>Reconsider</span>
                        </button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Details Modal */}
      {selectedItem && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div className="fixed inset-0 bg-slate-900/40 backdrop-blur-xs" onClick={() => setSelectedItem(null)} />
          <div className="relative w-full max-w-lg rounded-2xl bg-white p-6 shadow-xl">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="text-base font-bold text-slate-900">Rejected Request Record</h3>
              <button
                onClick={() => setSelectedItem(null)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="mt-4 space-y-3 text-xs">
              <div className="grid grid-cols-2 gap-3">
                <div className="rounded-xl border border-slate-100 bg-slate-50 p-3">
                  <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Applicant</p>
                  <p className="mt-0.5 text-sm font-bold text-slate-900">{selectedItem.fullName}</p>
                </div>
                <div className="rounded-xl border border-slate-100 bg-slate-50 p-3">
                  <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Department</p>
                  <p className="mt-0.5 text-sm font-bold text-slate-900">{selectedItem.department}</p>
                </div>
              </div>

              <div className="rounded-xl border border-slate-100 bg-slate-50 p-3">
                <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Recorded Rejection Reason</p>
                <p className="mt-1 font-medium text-red-700 bg-red-50/50 p-2 rounded-lg border border-red-100">
                  {selectedItem.rejectionReason || 'No institutional reason documented.'}
                </p>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="rounded-xl border border-slate-100 bg-slate-50 p-3">
                  <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Processed By</p>
                  <p className="mt-0.5 text-slate-700">{selectedItem.processedByName || 'Administrator'}</p>
                </div>
                <div className="rounded-xl border border-slate-100 bg-slate-50 p-3">
                  <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Application Date</p>
                  <p className="mt-0.5 text-slate-700">
                    {selectedItem.requestDate?.toDate ? selectedItem.requestDate.toDate().toLocaleString() : 'Archived'}
                  </p>
                </div>
              </div>
            </div>

            <div className="mt-6 flex justify-end gap-2 border-t border-slate-100 pt-3">
              <button
                type="button"
                onClick={() => setSelectedItem(null)}
                className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-50"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Reconsider Modal */}
      {reconsiderModalItem && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div className="fixed inset-0 bg-slate-900/40 backdrop-blur-xs" onClick={() => setReconsiderModalItem(null)} />
          <div className="relative w-full max-w-md rounded-2xl bg-white p-6 shadow-xl">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div className="flex items-center gap-2 text-blue-700">
                <RotateCcw className="h-5 w-5" />
                <h3 className="text-base font-bold text-slate-900">Reconsider Registration</h3>
              </div>
              <button
                onClick={() => setReconsiderModalItem(null)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handleReconsiderConfirm} className="mt-4 space-y-4">
              <p className="text-xs text-slate-600">
                Reopening rejected request for <strong className="text-slate-900">{reconsiderModalItem.fullName}</strong> ({reconsiderModalItem.email}). This will return the application to the active Pending Requests queue for HOD approval.
              </p>

              <div>
                <label className="mb-1 block text-xs font-bold uppercase tracking-wider text-slate-700">
                  Institutional Reconsideration Justification
                </label>
                <textarea
                  required
                  rows={3}
                  value={reconsiderNotes}
                  onChange={(e) => setReconsiderNotes(e.target.value)}
                  placeholder="e.g. Identity verified by Academic Registrar, correct staff affiliation confirmed..."
                  className="w-full rounded-xl border border-slate-200 p-2.5 text-xs outline-none focus:border-slate-900 focus:ring-1 focus:ring-slate-900"
                />
              </div>

              <div className="flex justify-end gap-2 border-t border-slate-100 pt-3">
                <button
                  type="button"
                  onClick={() => setReconsiderModalItem(null)}
                  className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={processingId === reconsiderModalItem.id}
                  className="flex items-center gap-1.5 rounded-xl bg-blue-600 px-4 py-2 text-xs font-bold text-white hover:bg-blue-700 disabled:opacity-50"
                >
                  {processingId === reconsiderModalItem.id && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                  <span>Return to Review</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
