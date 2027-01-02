import { useState, useEffect } from 'react';
import { 
  collection, 
  query, 
  where, 
  onSnapshot, 
  doc, 
  updateDoc, 
  addDoc,
  getDocs,
  serverTimestamp 
} from 'firebase/firestore';
import { db } from '../../lib/firebase';
import { useAuth } from '../../context/AuthContext';
import { 
  Search, 
  UserCheck, 
  UserX, 
  AlertCircle, 
  CheckCircle2, 
  Loader2, 
  BookOpen, 
  Eye, 
  X, 
  AlertTriangle,
  Plus,
  Trash2
} from 'lucide-react';
import { DEPARTMENTS, getDepartmentName, getDepartmentCode, areDepartmentsEqual } from '../../lib/departments';
import { normalizeAndDeduplicateFacultyRoster } from '../../lib/facultyRequestsService';

export default function ApprovedFaculty() {
  const { department: authDepartment, isSuperAdmin, user, adminProfile } = useAuth();
  const department = adminProfile?.department || authDepartment;
  const [rawFacultyDocs, setRawFacultyDocs] = useState<Array<{ id: string; data: Record<string, any> }>>([]);
  const [availableSubjects, setAvailableSubjects] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchTerm, setSearchTerm] = useState('');
  const [deptFilter, setDeptFilter] = useState(department || 'ALL');
  const [selectedFaculty, setSelectedFaculty] = useState<any | null>(null);
  
  // Departure / Status change dialog
  const [departureFaculty, setDepartureFaculty] = useState<any | null>(null);
  const [departureType, setDepartureType] = useState<'RESIGNED' | 'INACTIVE' | 'TRANSFERRED'>('RESIGNED');
  const [departureReason, setDepartureReason] = useState('');
  const [processingId, setProcessingId] = useState<string | null>(null);

  // Subject assignment dialog
  const [subjectAssignFaculty, setSubjectAssignFaculty] = useState<any | null>(null);
  const [selectedSubjectToAdd, setSelectedSubjectToAdd] = useState('');

  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  // Fetch approved faculty
  useEffect(() => {
    setLoading(true);
    const unsub = onSnapshot(
      collection(db, 'faculty'),
      (snapshot) => {
        setRawFacultyDocs(
          snapshot.docs.map((d) => ({
            id: d.id,
            data: d.data() as Record<string, any>,
          }))
        );
        setLoading(false);
      },
      (err) => {
        console.error('Error fetching approved faculty:', err);
        setError('Unable to load active faculty records from database.');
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

  const facultyList = normalizeAndDeduplicateFacultyRoster(
    rawFacultyDocs,
    activeDeptScope,
    isSuperAdmin,
    true
  );

  // Fetch subjects
  useEffect(() => {
    async function loadSubjects() {
      try {
        const snap = await getDocs(collection(db, 'subjects'));
        setAvailableSubjects(snap.docs.map(d => ({ id: d.id, ...d.data() })));
      } catch (e) {
        console.warn('Could not load subjects for assignment:', e);
      }
    }
    loadSubjects();
  }, []);

  const handleStatusChangeConfirm = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!departureFaculty) return;

    if (departureFaculty.id === user?.uid) {
      setError('Administrative Safety Guard: You cannot deactivate your own active session.');
      return;
    }

    setProcessingId(departureFaculty.id);
    setError(null);
    setSuccess(null);

    try {
      await updateDoc(doc(db, 'faculty', departureFaculty.id), {
        status: departureType,
        deactivatedAt: serverTimestamp(),
        deactivationReason: departureReason.trim() || 'Status updated by Department Head.',
        deactivatedByUid: user?.uid,
      });

      await addDoc(collection(db, 'audit_logs'), {
        actorUid: user?.uid,
        actorEmail: user?.email,
        action: `FACULTY_STATUS_${departureType}`,
        targetEntity: 'Faculty',
        targetId: departureFaculty.id,
        details: `Changed status of ${departureFaculty.fullName} (${departureFaculty.email}) to ${departureType}. Reason: ${departureReason}`,
        timestamp: serverTimestamp(),
      });

      setSuccess(`Faculty member ${departureFaculty.fullName} status updated to ${departureType}. Academic history preserved.`);
      setDepartureFaculty(null);
      setDepartureReason('');
      if (selectedFaculty?.id === departureFaculty.id) setSelectedFaculty(null);
    } catch (err: any) {
      console.error('Status update error:', err);
      setError(`Failed to update faculty status: ${err.message || 'Database error'}`);
    } finally {
      setProcessingId(null);
    }
  };

  const handleAssignSubject = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!subjectAssignFaculty || !selectedSubjectToAdd) return;

    const subjectObj = availableSubjects.find(s => s.id === selectedSubjectToAdd);
    if (!subjectObj) return;

    const currentSubjects = subjectAssignFaculty.subjects || [];
    if (currentSubjects.some((s: any) => s.code === subjectObj.code)) {
      setError(`Subject ${subjectObj.code} is already allocated to this faculty member.`);
      return;
    }

    setProcessingId(subjectAssignFaculty.id);
    try {
      const updatedList = [...currentSubjects, { code: subjectObj.code, name: subjectObj.name, semester: subjectObj.semester }];
      await updateDoc(doc(db, 'faculty', subjectAssignFaculty.id), {
        subjects: updatedList,
      });

      setSuccess(`Allocated course ${subjectObj.code} - ${subjectObj.name} to ${subjectAssignFaculty.fullName}.`);
      setSubjectAssignFaculty(null);
      setSelectedSubjectToAdd('');
    } catch (err: any) {
      setError(`Failed to assign subject: ${err.message}`);
    } finally {
      setProcessingId(null);
    }
  };

  const filteredList = facultyList.filter(f => 
    f.fullName?.toLowerCase().includes(searchTerm.toLowerCase()) ||
    f.email?.toLowerCase().includes(searchTerm.toLowerCase()) ||
    f.department?.toLowerCase().includes(searchTerm.toLowerCase()) ||
    f.designation?.toLowerCase().includes(searchTerm.toLowerCase())
  );

  return (
    <div className="space-y-6">
      
      {/* Page Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-extrabold text-[#14243A]">
            Approved Faculty Roster
          </h1>
          <p className="text-xs text-[#667085] mt-1">
            Active faculty members, course allocations, and departure workflows for Basaveshwar Engineering College.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <span className="rounded-full bg-emerald-100 px-3 py-1 text-xs font-bold text-emerald-800 border border-emerald-200">
            {facultyList.length} Active Faculty
          </span>
        </div>
      </div>

      {/* Alerts */}
      {success && (
        <div className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-xs font-bold text-emerald-800">
          <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
          <span>{success}</span>
        </div>
      )}

      {error && (
        <div className="flex items-center gap-2 rounded-xl border border-red-200 bg-red-50 p-4 text-xs font-bold text-red-700">
          <AlertCircle className="h-4 w-4 shrink-0 text-red-600" />
          <span>{error}</span>
        </div>
      )}

      {/* Filters */}
      <div className="flex flex-col sm:flex-row items-center justify-between gap-4">
        <div className="relative w-full sm:w-80">
          <Search className="absolute left-3.5 top-3 h-4 w-4 text-[#667085]" />
          <input
            type="text"
            placeholder="Search faculty by name, email, or designation..."
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            className="w-full rounded-xl border border-slate-200 bg-white pl-10 pr-4 py-2.5 text-xs text-[#14243A] focus:border-[#635BDB] focus:outline-none focus:ring-2 focus:ring-[#635BDB]/20 transition"
          />
        </div>

        {isSuperAdmin && (
          <select
            value={deptFilter}
            onChange={(e) => setDeptFilter(e.target.value)}
            className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-bold text-[#14243A] focus:outline-none"
          >
            <option value="ALL">All Engineering Departments</option>
            {DEPARTMENTS.map(d => (
              <option key={d.id} value={d.id}>{d.code} - {d.name}</option>
            ))}
          </select>
        )}
      </div>

      {/* Roster Table */}
      {loading ? (
        <div className="py-16 text-center">
          <Loader2 className="mx-auto h-8 w-8 animate-spin text-[#635BDB]" />
          <p className="mt-2 text-xs font-bold text-[#14243A]">Loading faculty roster...</p>
        </div>
      ) : filteredList.length === 0 ? (
        <div className="rounded-3xl border border-slate-200/90 bg-white p-12 text-center shadow-xs">
          <UserCheck className="mx-auto h-12 w-12 text-slate-300" />
          <h3 className="mt-3 font-display text-base font-bold text-[#14243A]">No Active Faculty Members Found</h3>
          <p className="mt-1 text-xs text-[#667085]">
            No active faculty records match your criteria in {getDepartmentName(department || '')}.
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
                  <th className="py-3 px-4">Allocated Courses</th>
                  <th className="py-3 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs text-[#14243A]">
                {filteredList.map((f) => (
                  <tr key={f.id} className="hover:bg-slate-50/80 transition">
                    <td className="py-3.5 px-4 font-bold">
                      <div>
                        <span>{f.fullName}</span>
                        <p className="text-[11px] font-normal text-[#667085]">{f.email}</p>
                      </div>
                    </td>
                    <td className="py-3.5 px-4 font-semibold text-[#14243A]">
                      <span className="rounded bg-slate-100 px-2 py-0.5 text-[11px] font-bold text-slate-700 inline-block mr-2">
                        {getDepartmentCode(f.department)}
                      </span>
                      <span className="text-[11px] text-[#667085]">{getDepartmentName(f.department)}</span>
                    </td>
                    <td className="py-3.5 px-4 text-[#667085]">
                      {f.designation || 'Professor'}
                    </td>
                    <td className="py-3.5 px-4">
                      {f.subjects && f.subjects.length > 0 ? (
                        <div className="flex flex-wrap gap-1">
                          {f.subjects.map((sub: any, idx: number) => (
                            <span key={idx} className="rounded bg-slate-100 px-2 py-0.5 text-[10px] font-bold text-[#14243A] border border-slate-200">
                              {sub.code}
                            </span>
                          ))}
                        </div>
                      ) : (
                        <span className="text-[11px] text-slate-400 italic">No courses allocated</span>
                      )}
                    </td>
                    <td className="py-3.5 px-4 text-right space-x-2">
                      <button
                        onClick={() => setSubjectAssignFaculty(f)}
                        className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-bold text-[#14243A] hover:bg-slate-50 transition"
                      >
                        <BookOpen className="h-3.5 w-3.5 text-[#635BDB]" />
                        <span>Allocate Course</span>
                      </button>

                      <button
                        onClick={() => {
                          setDepartureFaculty(f);
                          setDepartureType('RESIGNED');
                          setDepartureReason('');
                        }}
                        className="inline-flex items-center gap-1 rounded-xl border border-amber-200 bg-amber-50 px-2.5 py-1.5 text-xs font-bold text-amber-800 hover:bg-amber-100 transition"
                      >
                        <UserX className="h-3.5 w-3.5 text-amber-600" />
                        <span>Deactivate / Departure</span>
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Allocate Course Modal */}
      {subjectAssignFaculty && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-xs">
          <div className="w-full max-w-md rounded-3xl border border-slate-200 bg-white p-6 shadow-2xl space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="font-display text-base font-bold text-[#14243A]">Allocate Course Subject</h3>
              <button onClick={() => setSubjectAssignFaculty(null)} className="rounded-lg p-1 text-slate-400 hover:bg-slate-100">
                <X className="h-5 w-5" />
              </button>
            </div>

            <p className="text-xs text-[#667085]">
              Allocate an academic subject from the departmental curriculum catalog to <strong className="text-[#14243A]">{subjectAssignFaculty.fullName}</strong>.
            </p>

            <form onSubmit={handleAssignSubject} className="space-y-4">
              <div>
                <label className="block text-xs font-bold text-[#14243A] mb-1">Select Subject</label>
                <select
                  required
                  value={selectedSubjectToAdd}
                  onChange={(e) => setSelectedSubjectToAdd(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 p-2.5 text-xs text-[#14243A] focus:border-[#635BDB] focus:bg-white"
                >
                  <option value="">-- Choose Subject --</option>
                  {availableSubjects.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.code} - {s.name} (Sem {s.semester})
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setSubjectAssignFaculty(null)}
                  className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-bold text-[#667085]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="rounded-xl bg-[#14243A] px-4 py-2 text-xs font-bold text-white hover:bg-[#1f334f]"
                >
                  Allocate Course
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Deactivate / Departure Modal */}
      {departureFaculty && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-xs">
          <div className="w-full max-w-md rounded-3xl border border-slate-200 bg-white p-6 shadow-2xl space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="font-display text-base font-bold text-red-600 flex items-center gap-2">
                <AlertTriangle className="h-5 w-5" />
                <span>Faculty Departure Workflow</span>
              </h3>
              <button onClick={() => setDepartureFaculty(null)} className="rounded-lg p-1 text-slate-400 hover:bg-slate-100">
                <X className="h-5 w-5" />
              </button>
            </div>

            <p className="text-xs text-[#667085]">
              Updating status for <strong className="text-[#14243A]">{departureFaculty.fullName}</strong>. Deactivation prevents future dashboard login while permanently preserving all past course evaluations and academic records.
            </p>

            <form onSubmit={handleStatusChangeConfirm} className="space-y-4">
              <div>
                <label className="block text-xs font-bold text-[#14243A] mb-1">Status Classification</label>
                <select
                  value={departureType}
                  onChange={(e) => setDepartureType(e.target.value as any)}
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 p-2.5 text-xs text-[#14243A]"
                >
                  <option value="RESIGNED">Resigned / Relieved</option>
                  <option value="INACTIVE">Temporarily Inactive</option>
                  <option value="TRANSFERRED">Transferred Department</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-bold text-[#14243A] mb-1">Official Reason / Remarks</label>
                <textarea
                  required
                  rows={3}
                  placeholder="Provide official reason for record keeping..."
                  value={departureReason}
                  onChange={(e) => setDepartureReason(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 p-2.5 text-xs text-[#14243A] focus:border-red-500"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setDepartureFaculty(null)}
                  className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-bold text-[#667085]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={processingId === departureFaculty.id}
                  className="rounded-xl bg-amber-600 px-4 py-2 text-xs font-bold text-white hover:bg-amber-700"
                >
                  Confirm Deactivation
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

    </div>
  );
}
