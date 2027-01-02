import { useEffect, useState } from 'react';
import { useLocation, useSearchParams } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { 
  Check, 
  X, 
  Loader2, 
  Search, 
  Eye, 
  AlertCircle, 
  CheckCircle2,
  UserCheck
} from 'lucide-react';
import { getDepartmentName, getDepartmentCode } from '../../lib/departments';
import {
  NormalizedFacultyRequest,
  useFacultyRequestsByStatus,
  approveFacultyRegistrationRequest,
  rejectFacultyRegistrationRequest,
  formatRequestTimestamp,
} from '../../lib/facultyRequestsService';

export default function RegistrationRequests() {
  const { department: authDepartment, isSuperAdmin, user, adminProfile } = useAuth();
  const effectiveDepartment = adminProfile?.department || authDepartment;
  const [searchParams, setSearchParams] = useSearchParams();
  const location = useLocation();

  const reviewParamId =
    searchParams.get('review') ||
    (location.state as { reviewRequestId?: string } | null)?.reviewRequestId ||
    '';

  const {
    requests,
    loading,
    error: subscriptionError,
  } = useFacultyRequestsByStatus('PENDING', effectiveDepartment, isSuperAdmin, Boolean(user));

  const [processingId, setProcessingId] = useState<string | null>(null);
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedRequest, setSelectedRequest] = useState<NormalizedFacultyRequest | null>(null);
  const [rejectionModalRequest, setRejectionModalRequest] = useState<NormalizedFacultyRequest | null>(null);
  const [rejectionReason, setRejectionReason] = useState('');
  const [actionError, setActionError] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  // Automatically open the target request when navigating via "Review" from Dashboard
  useEffect(() => {
    if (!reviewParamId || loading) return;
    const matched = requests.find(
      (r) =>
        r.id === reviewParamId ||
        r.uid === reviewParamId ||
        (Array.isArray(r.linkedRequestIds) && r.linkedRequestIds.includes(reviewParamId))
    );
    if (matched) {
      setSelectedRequest(matched);
    }
  }, [reviewParamId, requests, loading]);

  const clearReviewParam = () => {
    if (searchParams.has('review')) {
      const next = new URLSearchParams(searchParams);
      next.delete('review');
      setSearchParams(next, { replace: true });
    }
  };

  const handleCloseDetailsModal = () => {
    setSelectedRequest(null);
    clearReviewParam();
  };

  const handleApprove = async (request: NormalizedFacultyRequest) => {
    if (processingId) return;
    setProcessingId(request.id);
    setActionError(null);
    setSuccessMessage(null);

    try {
      await approveFacultyRegistrationRequest({
        request,
        actorUid: user?.uid || adminProfile?.uid,
        actorEmail: user?.email || adminProfile?.email,
        actorName: adminProfile?.fullName || user?.email,
      });

      setSuccessMessage(`Faculty member ${request.fullName} approved successfully!`);
      if (selectedRequest?.id === request.id) {
        setSelectedRequest(null);
        clearReviewParam();
      }
    } catch (err: any) {
      console.error('Approval error:', err);
      setActionError(`Failed to approve request: ${err.message || 'Unknown database error'}`);
    } finally {
      setProcessingId(null);
    }
  };

  const handleRejectConfirm = async () => {
    if (!rejectionModalRequest || processingId) return;
    setProcessingId(rejectionModalRequest.id);
    setActionError(null);
    setSuccessMessage(null);

    try {
      await rejectFacultyRegistrationRequest({
        request: rejectionModalRequest,
        rejectionReason,
        actorUid: user?.uid || adminProfile?.uid,
        actorEmail: user?.email || adminProfile?.email,
        actorName: adminProfile?.fullName || user?.email,
      });

      setSuccessMessage(`Faculty request for ${rejectionModalRequest.fullName} rejected.`);
      if (selectedRequest?.id === rejectionModalRequest.id) {
        setSelectedRequest(null);
        clearReviewParam();
      }
      setRejectionModalRequest(null);
      setRejectionReason('');
    } catch (err: any) {
      console.error('Rejection error:', err);
      setActionError(`Failed to reject request: ${err.message || 'Unknown database error'}`);
    } finally {
      setProcessingId(null);
    }
  };

  const qSearch = searchTerm.trim().toLowerCase();
  const filteredRequests = requests.filter((r) => {
    if (!qSearch) return true;
    const deptCode = getDepartmentCode(r.department).toLowerCase();
    const deptName = getDepartmentName(r.department).toLowerCase();
    return (
      r.fullName?.toLowerCase().includes(qSearch) ||
      r.email?.toLowerCase().includes(qSearch) ||
      r.department?.toLowerCase().includes(qSearch) ||
      deptCode.includes(qSearch) ||
      deptName.includes(qSearch) ||
      r.designation?.toLowerCase().includes(qSearch)
    );
  });

  const displayError = actionError || subscriptionError;

  return (
    <div className="space-y-6">
      
      {/* Page Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-extrabold text-[#14243A]">
            Faculty Registration Requests
          </h1>
          <p className="text-xs text-[#667085] mt-1">
            Review and approve pending faculty membership applications for Basaveshwar Engineering College.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <span className="rounded-full bg-amber-100 px-3 py-1 text-xs font-bold text-amber-900 border border-amber-200">
            {requests.length} Pending
          </span>
        </div>
      </div>

      {/* Messages */}
      {successMessage && (
        <div className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-xs font-bold text-emerald-800">
          <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
          <span>{successMessage}</span>
        </div>
      )}

      {displayError && (
        <div className="flex items-center gap-2 rounded-xl border border-red-200 bg-red-50 p-4 text-xs font-bold text-red-700">
          <AlertCircle className="h-4 w-4 shrink-0 text-red-600" />
          <span>{displayError}</span>
        </div>
      )}

      {/* Search Bar */}
      <div className="relative max-w-md">
        <Search className="absolute left-3.5 top-3 h-4 w-4 text-[#667085]" />
        <input
          type="text"
          placeholder="Search by faculty name or email..."
          value={searchTerm}
          onChange={(e) => setSearchTerm(e.target.value)}
          className="w-full rounded-xl border border-slate-200 bg-white pl-10 pr-4 py-2.5 text-xs text-[#14243A] focus:border-[#635BDB] focus:outline-none focus:ring-2 focus:ring-[#635BDB]/20 transition"
        />
      </div>

      {/* Content View */}
      {loading ? (
        <div className="py-16 text-center">
          <Loader2 className="mx-auto h-8 w-8 animate-spin text-[#635BDB]" />
          <p className="mt-2 text-xs font-bold text-[#14243A]">Loading faculty registration queue...</p>
        </div>
      ) : filteredRequests.length === 0 ? (
        <div className="rounded-3xl border border-slate-200/90 bg-white p-12 text-center shadow-xs">
          <UserCheck className="mx-auto h-12 w-12 text-emerald-500" />
          <h3 className="mt-3 font-display text-base font-bold text-[#14243A]">
            No Pending Faculty Requests
          </h3>
          <p className="mt-1 text-xs text-[#667085] max-w-md mx-auto">
            There are currently no unapproved faculty registration requests in the queue for {getDepartmentName(effectiveDepartment || '')}.
          </p>
        </div>
      ) : (
        <div className="rounded-3xl border border-slate-200/90 bg-white overflow-hidden shadow-xs">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/80 text-[11px] font-extrabold uppercase tracking-wider text-[#667085]">
                  <th className="py-3 px-4">Faculty Member</th>
                  <th className="py-3 px-4">Department</th>
                  <th className="py-3 px-4">Designation</th>
                  <th className="py-3 px-4">Submitted</th>
                  <th className="py-3 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs text-[#14243A]">
                {filteredRequests.map((req) => {
                  const isHighlighted =
                    Boolean(reviewParamId) &&
                    (req.id === reviewParamId ||
                      req.uid === reviewParamId ||
                      req.linkedRequestIds.includes(reviewParamId));
                  return (
                    <tr
                      key={req.id}
                      className={`transition ${
                        isHighlighted ? 'bg-amber-50/70 hover:bg-amber-50' : 'hover:bg-slate-50/80'
                      }`}
                    >
                      <td className="py-3.5 px-4 font-bold">
                        <div>
                          <span>{req.fullName}</span>
                          <p className="text-[11px] font-normal text-[#667085]">{req.email}</p>
                        </div>
                      </td>
                      <td className="py-3.5 px-4 font-semibold text-[#14243A]">
                        <span className="rounded bg-slate-100 px-2 py-0.5 text-[11px] font-bold text-slate-700 inline-block mr-2">
                          {getDepartmentCode(req.department)}
                        </span>
                        <span className="text-[11px] text-[#667085]">{getDepartmentName(req.department)}</span>
                      </td>
                      <td className="py-3.5 px-4 font-medium text-[#667085]">
                        {req.designation || 'Assistant Professor'}
                      </td>
                      <td className="py-3.5 px-4 text-[11px] text-slate-400 font-mono">
                        {formatRequestTimestamp(req.createdAt || req.requestDate)}
                      </td>
                      <td className="py-3.5 px-4 text-right space-x-2">
                        <button
                          onClick={() => setSelectedRequest(req)}
                          className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-bold text-[#14243A] hover:bg-slate-50 transition cursor-pointer"
                        >
                          <Eye className="h-3.5 w-3.5 text-[#635BDB]" />
                          <span>Details</span>
                        </button>

                        <button
                          onClick={() => handleApprove(req)}
                          disabled={processingId === req.id}
                          className="inline-flex items-center gap-1 rounded-xl bg-[#36A89A] px-3 py-1.5 text-xs font-bold text-white hover:bg-[#2e9285] transition disabled:opacity-50 cursor-pointer"
                        >
                          {processingId === req.id ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <Check className="h-3.5 w-3.5" />
                          )}
                          <span>Approve</span>
                        </button>

                        <button
                          onClick={() => {
                            setRejectionModalRequest(req);
                            setRejectionReason('');
                          }}
                          disabled={processingId === req.id}
                          className="inline-flex items-center gap-1 rounded-xl border border-red-200 bg-red-50 px-2.5 py-1.5 text-xs font-bold text-red-600 hover:bg-red-100 transition disabled:opacity-50 cursor-pointer"
                        >
                          <X className="h-3.5 w-3.5" />
                          <span>Reject</span>
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Details Modal */}
      {selectedRequest && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-xs">
          <div className="w-full max-w-lg rounded-3xl border border-slate-200 bg-white p-6 shadow-2xl space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div className="flex items-center gap-2">
                <h3 className="font-display text-lg font-bold text-[#14243A]">Faculty Application Details</h3>
                <span className="rounded-full bg-amber-100 px-2.5 py-0.5 text-[10px] font-bold text-amber-800 border border-amber-200">
                  {selectedRequest.status}
                </span>
              </div>
              <button
                onClick={handleCloseDetailsModal}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="space-y-3 text-xs">
              <div>
                <span className="font-bold text-[#667085]">Full Name:</span>
                <p className="font-bold text-[#14243A] text-sm">{selectedRequest.fullName}</p>
              </div>
              <div>
                <span className="font-bold text-[#667085]">Email Address:</span>
                <p className="text-[#14243A] font-mono">{selectedRequest.email}</p>
              </div>
              <div>
                <span className="font-bold text-[#667085]">Department:</span>
                <p className="text-[#14243A] font-semibold">
                  {getDepartmentCode(selectedRequest.department)} — {getDepartmentName(selectedRequest.department)}
                </p>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <span className="font-bold text-[#667085]">Designation:</span>
                  <p className="text-[#14243A]">{selectedRequest.designation || 'Assistant Professor'}</p>
                </div>
                <div>
                  <span className="font-bold text-[#667085]">Submitted On:</span>
                  <p className="text-[#14243A]">
                    {formatRequestTimestamp(selectedRequest.createdAt || selectedRequest.requestDate)}
                  </p>
                </div>
              </div>
              {selectedRequest.notes && (
                <div>
                  <span className="font-bold text-[#667085]">Application Notes:</span>
                  <p className="text-[#14243A]">{selectedRequest.notes}</p>
                </div>
              )}
            </div>

            <div className="pt-4 flex flex-wrap justify-end gap-2 border-t border-slate-100">
              <button
                onClick={() => handleApprove(selectedRequest)}
                disabled={processingId === selectedRequest.id}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#36A89A] px-4 py-2 text-xs font-bold text-white hover:bg-[#2e9285] disabled:opacity-50 cursor-pointer"
              >
                {processingId === selectedRequest.id ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Check className="h-3.5 w-3.5" />
                )}
                <span>Approve Faculty Member</span>
              </button>
              <button
                onClick={() => {
                  const target = selectedRequest;
                  setSelectedRequest(null);
                  setRejectionModalRequest(target);
                  setRejectionReason('');
                }}
                disabled={processingId === selectedRequest.id}
                className="inline-flex items-center gap-1.5 rounded-xl border border-red-200 bg-red-50 px-4 py-2 text-xs font-bold text-red-600 hover:bg-red-100 disabled:opacity-50 cursor-pointer"
              >
                <X className="h-3.5 w-3.5" />
                <span>Reject</span>
              </button>
              <button
                onClick={handleCloseDetailsModal}
                className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-bold text-[#667085] hover:bg-slate-50 cursor-pointer"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Rejection Modal */}
      {rejectionModalRequest && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-xs">
          <div className="w-full max-w-md rounded-3xl border border-slate-200 bg-white p-6 shadow-2xl space-y-4">
            <h3 className="font-display text-lg font-bold text-[#14243A]">Reject Faculty Request</h3>
            <p className="text-xs text-[#667085]">
              Please state the official institutional reason for rejecting {rejectionModalRequest.fullName}.
            </p>

            <textarea
              required
              rows={3}
              placeholder="e.g. Credentials could not be verified by department head."
              value={rejectionReason}
              onChange={(e) => setRejectionReason(e.target.value)}
              className="w-full rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs text-[#14243A] focus:border-red-500 focus:bg-white focus:outline-none"
            />

            <div className="flex justify-end gap-2 pt-2">
              <button
                onClick={() => setRejectionModalRequest(null)}
                className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-bold text-[#667085] cursor-pointer"
              >
                Cancel
              </button>
              <button
                onClick={handleRejectConfirm}
                disabled={processingId === rejectionModalRequest.id}
                className="inline-flex items-center gap-1.5 rounded-xl bg-red-600 px-4 py-2 text-xs font-bold text-white hover:bg-red-700 disabled:opacity-50 cursor-pointer"
              >
                {processingId === rejectionModalRequest.id && (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                )}
                <span>Confirm Rejection</span>
              </button>
            </div>
          </div>
        </div>
      )}

    </div>
  );
}
