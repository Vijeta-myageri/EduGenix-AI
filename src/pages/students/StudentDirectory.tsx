import React, { useState, useEffect, useMemo } from 'react';
import {
  collection,
  query,
  onSnapshot,
  doc,
  updateDoc,
  addDoc,
  getDocs,
  writeBatch,
  serverTimestamp,
} from 'firebase/firestore';
import { db } from '../../lib/firebase';
import { useAuth } from '../../context/AuthContext';
import {
  Search,
  GraduationCap,
  Loader2,
  AlertCircle,
  CheckCircle2,
  Eye,
  Edit3,
  X,
  UserX,
  UserCheck,
  RefreshCw,
  ShieldCheck,
  CheckSquare,
  Layers,
} from 'lucide-react';
import { DEPARTMENTS, getDepartmentName, getDepartmentCode } from '../../lib/departments';
import { normalizeDepartmentId } from '../../lib/nominalRollParser';
import {
  retryStudentAccountProvisioning,
  invalidateStudentLookupCache,
  StudentRecord,
} from '../../lib/studentAuthService';

const DEFAULT_ACADEMIC_YEARS = ['2026-2027', '2025-26', '2024-25', '2023-24'];
const VALID_SEMESTERS = [1, 2, 3, 4, 5, 6, 7, 8];

function isStudentActiveStatus(status: any): boolean {
  const norm = String(status || 'ACTIVE').trim().toUpperCase();
  return norm === 'ACTIVE' || norm === 'ENROLLED';
}

function getStudentDisplayStatus(status: any): 'ACTIVE' | 'INACTIVE' {
  return isStudentActiveStatus(status) ? 'ACTIVE' : 'INACTIVE';
}

export default function StudentDirectory() {
  const { department, isSuperAdmin, user } = useAuth();
  const [students, setStudents] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchTerm, setSearchTerm] = useState('');
  const [deptFilter, setDeptFilter] = useState(
    isSuperAdmin ? 'ALL' : normalizeDepartmentId(department) || 'ALL'
  );
  const [semFilter, setSemFilter] = useState('ALL');
  const [statusFilter, setStatusFilter] = useState('ALL');

  const [selectedStudent, setSelectedStudent] = useState<any | null>(null);
  const [editingStudent, setEditingStudent] = useState<any | null>(null);
  const [editSemester, setEditSemester] = useState<number>(1);
  const [editAcademicYear, setEditAcademicYear] = useState<string>('2025-26');
  const [savingEdit, setSavingEdit] = useState(false);
  const [editModalError, setEditModalError] = useState<string | null>(null);
  const [configuredYears, setConfiguredYears] = useState<string[]>(DEFAULT_ACADEMIC_YEARS);

  // Bulk Selection & Bulk Edit State
  const [selectedStudentIds, setSelectedStudentIds] = useState<Set<string>>(new Set());
  const [bulkEditOpen, setBulkEditOpen] = useState(false);
  const [bulkSemester, setBulkSemester] = useState<string>('');
  const [bulkAcademicYear, setBulkAcademicYear] = useState<string>('');
  const [bulkConfirmStep, setBulkConfirmStep] = useState(false);
  const [bulkSaving, setBulkSaving] = useState(false);
  const [bulkModalError, setBulkModalError] = useState<string | null>(null);

  const [deactivateStudent, setDeactivateStudent] = useState<any | null>(null);
  const [deactivateReason, setDeactivateReason] = useState('');
  const [processingId, setProcessingId] = useState<string | null>(null);
  const [retryingAuthId, setRetryingAuthId] = useState<string | null>(null);

  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  useEffect(() => {
    if (!isSuperAdmin && department) {
      const norm = normalizeDepartmentId(department);
      if (norm) setDeptFilter(norm);
    }
  }, [department, isSuperAdmin]);

  useEffect(() => {
    async function loadAcademicYears() {
      try {
        const snap = await getDocs(collection(db, 'academic_years'));
        if (!snap.empty) {
          const fromDb = snap.docs
            .map((d) => String(d.data().year || d.id || '').trim())
            .filter(Boolean);
          const merged = Array.from(new Set([...DEFAULT_ACADEMIC_YEARS, ...fromDb]));
          setConfiguredYears(merged);
        }
      } catch (e) {
        console.warn('Could not load academic years list:', e);
      }
    }
    loadAcademicYears();
  }, []);

  useEffect(() => {
    setLoading(true);
    const q = query(collection(db, 'students'));

    const unsub = onSnapshot(
      q,
      (snapshot) => {
        const allDocs = snapshot.docs.map((d) => ({ id: d.id, ...d.data() }));
        setStudents(allDocs);
        setLoading(false);
      },
      (err) => {
        console.error('Error loading student directory:', err);
        setError('Unable to load student directory records.');
        setLoading(false);
      }
    );

    return unsub;
  }, []);

  const availableAcademicYears = useMemo(() => {
    const yearsSet = new Set<string>(configuredYears);
    students.forEach((s) => {
      if (s.academicYear && String(s.academicYear).trim()) {
        yearsSet.add(String(s.academicYear).trim());
      }
    });
    if (editingStudent?.academicYear && String(editingStudent.academicYear).trim()) {
      yearsSet.add(String(editingStudent.academicYear).trim());
    }
    return Array.from(yearsSet);
  }, [configuredYears, students, editingStudent]);

  const targetDeptId =
    deptFilter !== 'ALL'
      ? normalizeDepartmentId(deptFilter)
      : !isSuperAdmin && department
      ? normalizeDepartmentId(department)
      : '';

  const filteredStudents = useMemo(() => {
    return students.filter((s) => {
      const studentDeptNorm = normalizeDepartmentId(s.department);
      const matchesDept = !targetDeptId || studentDeptNorm === targetDeptId;

      const matchesSearch =
        s.usn?.toLowerCase().includes(searchTerm.toLowerCase()) ||
        s.fullName?.toLowerCase().includes(searchTerm.toLowerCase()) ||
        s.email?.toLowerCase().includes(searchTerm.toLowerCase());

      const matchesSem = semFilter === 'ALL' || String(s.semester) === semFilter;
      const displayStatus = getStudentDisplayStatus(s.status);
      const matchesStatus =
        statusFilter === 'ALL' || displayStatus === statusFilter;

      return matchesDept && matchesSearch && matchesSem && matchesStatus;
    });
  }, [students, targetDeptId, searchTerm, semFilter, statusFilter]);

  // Keep selection strictly aligned with currently filtered students so hidden rows are never updated unintentionally
  useEffect(() => {
    setSelectedStudentIds((prev) => {
      if (prev.size === 0) return prev;
      const filteredIdSet = new Set(filteredStudents.map((s) => String(s.id || s.usn)));
      const next = new Set<string>();
      prev.forEach((id) => {
        if (filteredIdSet.has(id)) next.add(id);
      });
      return next.size === prev.size ? prev : next;
    });
  }, [filteredStudents]);

  const selectedStudentsList = useMemo(() => {
    return filteredStudents.filter((s) => selectedStudentIds.has(String(s.id || s.usn)));
  }, [filteredStudents, selectedStudentIds]);

  const isAllFilteredSelected =
    filteredStudents.length > 0 &&
    filteredStudents.every((s) => selectedStudentIds.has(String(s.id || s.usn)));

  const isSomeFilteredSelected =
    selectedStudentsList.length > 0 && !isAllFilteredSelected;

  const handleToggleSelectAll = (checked: boolean) => {
    if (checked) {
      const allFilteredIds = new Set(filteredStudents.map((s) => String(s.id || s.usn)));
      setSelectedStudentIds(allFilteredIds);
    } else {
      setSelectedStudentIds(new Set());
    }
  };

  const handleToggleSelectOne = (studentId: string, checked: boolean) => {
    setSelectedStudentIds((prev) => {
      const next = new Set(prev);
      if (checked) {
        next.add(studentId);
      } else {
        next.delete(studentId);
      }
      return next;
    });
  };

  const handleOpenBulkEdit = () => {
    if (selectedStudentsList.length === 0) return;
    setBulkSemester('');
    setBulkAcademicYear('');
    setBulkConfirmStep(false);
    setBulkModalError(null);
    setError(null);
    setSuccess(null);
    setBulkEditOpen(true);
  };

  const handleProceedToBulkConfirm = (e: React.FormEvent) => {
    e.preventDefault();
    setBulkModalError(null);

    if (selectedStudentsList.length === 0) {
      setBulkModalError('No students are selected for bulk update.');
      return;
    }

    const hasSemesterChange = bulkSemester !== '';
    const hasYearChange = bulkAcademicYear.trim() !== '';

    if (!hasSemesterChange && !hasYearChange) {
      setBulkModalError(
        'Please select a new Semester, a new Academic Year, or both before proceeding.'
      );
      return;
    }

    if (hasSemesterChange) {
      const parsedSem = Number(bulkSemester);
      if (!Number.isInteger(parsedSem) || parsedSem < 1 || parsedSem > 8) {
        setBulkModalError('Please select a valid Semester between Semester 1 and Semester 8.');
        return;
      }
    }

    setBulkConfirmStep(true);
  };

  const handleExecuteBulkSave = async () => {
    if (selectedStudentsList.length === 0) return;

    setBulkModalError(null);
    setError(null);
    setSuccess(null);

    const hasSemesterChange = bulkSemester !== '';
    const hasYearChange = bulkAcademicYear.trim() !== '';
    const parsedSem = hasSemesterChange ? Number(bulkSemester) : null;
    const trimmedYear = hasYearChange ? bulkAcademicYear.trim() : null;

    if (!hasSemesterChange && !hasYearChange) {
      setBulkModalError('Please select at least one field (Semester or Academic Year) to update.');
      return;
    }

    setBulkSaving(true);

    const updatePayloadBase: Record<string, any> = {};
    if (parsedSem !== null) {
      updatePayloadBase.semester = parsedSem;
    }
    if (trimmedYear !== null) {
      updatePayloadBase.academicYear = trimmedYear;
    }

    const chunkSize = 400;
    let succeededCount = 0;
    const failedRecords: Array<{ id: string; usn: string; reason: string }> = [];

    try {
      for (let i = 0; i < selectedStudentsList.length; i += chunkSize) {
        const chunk = selectedStudentsList.slice(i, i + chunkSize);
        try {
          const batch = writeBatch(db);
          for (const student of chunk) {
            const docId = String(student.id || student.usn);
            batch.update(doc(db, 'students', docId), {
              ...updatePayloadBase,
              updatedAt: serverTimestamp(),
            });
          }
          await batch.commit();
          succeededCount += chunk.length;
        } catch {
          // Fallback to individual updates for this chunk to isolate any failed records
          for (const student of chunk) {
            const docId = String(student.id || student.usn);
            try {
              await updateDoc(doc(db, 'students', docId), {
                ...updatePayloadBase,
                updatedAt: serverTimestamp(),
              });
              succeededCount++;
            } catch (singleErr: any) {
              failedRecords.push({
                id: docId,
                usn: String(student.usn || docId),
                reason: singleErr?.message || 'Update failed',
              });
            }
          }
        }
      }

      const changeSummaryParts: string[] = [];
      if (parsedSem !== null) changeSummaryParts.push(`Semester ${parsedSem}`);
      if (trimmedYear !== null) changeSummaryParts.push(`Academic Year ${trimmedYear}`);
      const changeDesc = changeSummaryParts.join(' and ');

      if (succeededCount > 0) {
        try {
          await addDoc(collection(db, 'audit_logs'), {
            actorUid: user?.uid || null,
            actorEmail: user?.email || null,
            action: 'STUDENT_BULK_ACADEMIC_TERM_UPDATED',
            targetEntity: 'Student',
            targetId: `BULK_${succeededCount}`,
            details: `Bulk updated ${succeededCount} student record(s) to ${changeDesc}`,
            timestamp: serverTimestamp(),
          });
        } catch {
          // Non-blocking audit log write
        }
      }

      if (failedRecords.length === 0) {
        setSuccess(
          `Successfully updated ${succeededCount} selected student record${
            succeededCount === 1 ? '' : 's'
          } to ${changeDesc}. Student Portal synchronized.`
        );
        setSelectedStudentIds(new Set());
        setBulkEditOpen(false);
        setBulkConfirmStep(false);
      } else {
        const failedUsnList = failedRecords.map((f) => f.usn).join(', ');
        const partialMsg = `Updated ${succeededCount} of ${selectedStudentsList.length} student(s). Failed to update ${failedRecords.length} record(s) (${failedUsnList}).`;
        setError(partialMsg);
        setBulkModalError(partialMsg);
        // Keep only the failed records selected so HOD/Admin can inspect or retry them
        setSelectedStudentIds(new Set(failedRecords.map((f) => f.id)));
      }
    } catch (err: any) {
      const errMsg = err?.message || 'Bulk update encountered an unexpected error.';
      setBulkModalError(errMsg);
      setError(`Bulk update failed: ${errMsg}`);
    } finally {
      setBulkSaving(false);
    }
  };

  const handleOpenEdit = (student: any) => {
    const currentSem = Number(student.semester);
    const validCurrentSem =
      Number.isInteger(currentSem) && currentSem >= 1 && currentSem <= 8 ? currentSem : 1;
    const currentYear = String(student.academicYear || '2025-26').trim() || '2025-26';

    setEditingStudent(student);
    setEditSemester(validCurrentSem);
    setEditAcademicYear(currentYear);
    setEditModalError(null);
    setError(null);
    setSuccess(null);
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingStudent) return;

    setEditModalError(null);
    setError(null);
    setSuccess(null);

    const parsedSem = Number(editSemester);
    if (!Number.isInteger(parsedSem) || parsedSem < 1 || parsedSem > 8) {
      setEditModalError('Please select a valid Semester between Semester 1 and Semester 8.');
      return;
    }

    const trimmedYear = String(editAcademicYear || '').trim();
    if (!trimmedYear) {
      setEditModalError('Please select a valid Academic Year.');
      return;
    }

    setSavingEdit(true);
    try {
      const studentDocId = editingStudent.id || editingStudent.usn;
      await updateDoc(doc(db, 'students', studentDocId), {
        semester: parsedSem,
        academicYear: trimmedYear,
        updatedAt: serverTimestamp(),
      });

      try {
        await addDoc(collection(db, 'audit_logs'), {
          actorUid: user?.uid || null,
          actorEmail: user?.email || null,
          action: 'STUDENT_ACADEMIC_TERM_UPDATED',
          targetEntity: 'Student',
          targetId: studentDocId,
          details: `Updated USN ${editingStudent.usn} (${editingStudent.fullName}) to Semester ${parsedSem}, Academic Year ${trimmedYear}`,
          timestamp: serverTimestamp(),
        });
      } catch {
        // Non-blocking if audit log write fails
      }

      if (selectedStudent && selectedStudent.id === editingStudent.id) {
        setSelectedStudent({
          ...selectedStudent,
          semester: parsedSem,
          academicYear: trimmedYear,
        });
      }

      setSuccess(
        `Updated ${editingStudent.fullName} (${editingStudent.usn}) to Semester ${parsedSem} and Academic Year ${trimmedYear}. Student Portal synchronized.`
      );
      setEditingStudent(null);
    } catch (err: any) {
      const errMsg = err?.message || 'Failed to update student record.';
      setEditModalError(errMsg);
      setError(`Failed to update ${editingStudent.usn}: ${errMsg}`);
    } finally {
      setSavingEdit(false);
    }
  };

  const handleToggleStatus = async (student: any, newStatus: 'ACTIVE' | 'INACTIVE') => {
    const studentDocId = String(student.id || student.usn);
    setProcessingId(studentDocId);
    setError(null);
    setSuccess(null);

    try {
      await updateDoc(doc(db, 'students', studentDocId), {
        status: newStatus,
        deactivationReason:
          newStatus === 'INACTIVE'
            ? deactivateReason.trim() || 'Deactivated by Head of Department.'
            : null,
        updatedAt: serverTimestamp(),
      });

      invalidateStudentLookupCache(student.usn);
      if (student.email) {
        invalidateStudentLookupCache(student.email);
      }

      try {
        await addDoc(collection(db, 'audit_logs'), {
          actorUid: user?.uid || null,
          actorEmail: user?.email || null,
          action: `STUDENT_STATUS_${newStatus}`,
          targetEntity: 'Student',
          targetId: studentDocId,
          details: `Updated status for USN ${student.usn} (${student.fullName}) to ${newStatus}`,
          timestamp: serverTimestamp(),
        });
      } catch {
        // Non-blocking audit log write
      }

      if (selectedStudent && String(selectedStudent.id || selectedStudent.usn) === studentDocId) {
        setSelectedStudent({
          ...selectedStudent,
          status: newStatus,
          deactivationReason:
            newStatus === 'INACTIVE'
              ? deactivateReason.trim() || 'Deactivated by Head of Department.'
              : null,
        });
      }

      setSuccess(
        newStatus === 'INACTIVE'
          ? `Deactivated student ${student.fullName} (${student.usn}). Enrollment status updated to INACTIVE and Student Portal login disabled while preserving all academic records.`
          : `Reactivated student ${student.fullName} (${student.usn}). Enrollment status updated to ACTIVE and Student Portal login restored.`
      );
      setDeactivateStudent(null);
      setDeactivateReason('');
    } catch (err: any) {
      setError(`Failed to update student status: ${err.message}`);
    } finally {
      setProcessingId(null);
    }
  };

  const handleRetryProvisioning = async (student: any) => {
    setRetryingAuthId(student.id);
    setError(null);
    setSuccess(null);
    try {
      const res = await retryStudentAccountProvisioning(student as StudentRecord);
      if (res.success) {
        setSuccess(
          `Student Portal login account provisioned for ${student.fullName} (${student.usn}).`
        );
      } else {
        setError(
          `Could not provision account for ${student.usn}: ${res.error || 'Verify student email address.'}`
        );
      }
    } catch (err: any) {
      setError(`Account provisioning error: ${err.message}`);
    } finally {
      setRetryingAuthId(null);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-extrabold text-[#14243A]">
            Student Directory & Nominal Roll Records
          </h1>
          <p className="text-xs text-[#667085] mt-1">
            Complete student directory, USN search, semester rosters, and Student Portal access synchronization.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {selectedStudentsList.length > 0 && (
            <>
              <span className="inline-flex items-center gap-1.5 rounded-full bg-[#635BDB]/10 px-3 py-1 text-xs font-bold text-[#635BDB] border border-[#635BDB]/25">
                <CheckSquare className="h-3.5 w-3.5" />
                <span>
                  {selectedStudentsList.length}{' '}
                  {selectedStudentsList.length === 1 ? 'Student' : 'Students'} Selected
                </span>
              </span>

              <button
                type="button"
                onClick={handleOpenBulkEdit}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#635BDB] px-3.5 py-1.5 text-xs font-bold text-white shadow-xs hover:bg-[#5249c2] transition cursor-pointer"
              >
                <Layers className="h-3.5 w-3.5" />
                <span>Bulk Edit ({selectedStudentsList.length})</span>
              </button>

              {selectedStudentsList.length === 1 && (
                isStudentActiveStatus(selectedStudentsList[0].status) ? (
                  <button
                    type="button"
                    onClick={() => {
                      setDeactivateStudent(selectedStudentsList[0]);
                      setDeactivateReason('');
                    }}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-amber-300 bg-amber-50 px-3 py-1.5 text-xs font-bold text-amber-800 hover:bg-amber-100 transition cursor-pointer"
                  >
                    <UserX className="h-3.5 w-3.5 text-amber-600" />
                    <span>Deactivate ({selectedStudentsList[0].usn})</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => handleToggleStatus(selectedStudentsList[0], 'ACTIVE')}
                    disabled={
                      processingId ===
                      String(selectedStudentsList[0].id || selectedStudentsList[0].usn)
                    }
                    className="inline-flex items-center gap-1.5 rounded-xl bg-[#36A89A] px-3 py-1.5 text-xs font-bold text-white hover:bg-[#2e9285] transition cursor-pointer disabled:opacity-60"
                  >
                    <UserCheck className="h-3.5 w-3.5" />
                    <span>Activate ({selectedStudentsList[0].usn})</span>
                  </button>
                )
              )}

              <button
                type="button"
                onClick={() => setSelectedStudentIds(new Set())}
                className="rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-bold text-[#667085] hover:bg-slate-50 transition cursor-pointer"
              >
                Clear
              </button>
            </>
          )}

          <span className="rounded-full bg-[#36A89A]/10 px-3 py-1 text-xs font-bold text-[#36A89A] border border-[#36A89A]/20">
            {filteredStudents.length} Matching Students
          </span>
        </div>
      </div>

      {/* Messages */}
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

      {/* Filters Bar */}
      <div className="flex flex-col sm:flex-row items-center justify-between gap-3">
        <div className="relative w-full sm:w-80">
          <Search className="absolute left-3.5 top-3 h-4 w-4 text-[#667085]" />
          <input
            type="text"
            placeholder="Search by USN, Student Name, or Email..."
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            className="w-full rounded-xl border border-slate-200 bg-white pl-10 pr-4 py-2 text-xs text-[#14243A] focus:border-[#635BDB] focus:outline-none"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
          <select
            value={deptFilter}
            onChange={(e) => setDeptFilter(e.target.value)}
            className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-bold text-[#14243A]"
          >
            <option value="ALL">All Departments</option>
            {DEPARTMENTS.map((d) => (
              <option key={d.id} value={d.id}>
                {d.code} - {d.name}
              </option>
            ))}
          </select>

          <select
            value={semFilter}
            onChange={(e) => setSemFilter(e.target.value)}
            className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-bold text-[#14243A]"
          >
            <option value="ALL">All Semesters</option>
            {[1, 2, 3, 4, 5, 6, 7, 8].map((s) => (
              <option key={s} value={String(s)}>
                Semester {s}
              </option>
            ))}
          </select>

          <div
            role="group"
            aria-label="Filter students by status"
            className="inline-flex items-center rounded-xl border border-slate-200 bg-white p-0.5 text-xs font-bold"
          >
            {(
              [
                { value: 'ALL', label: 'All' },
                { value: 'ACTIVE', label: 'Active' },
                { value: 'INACTIVE', label: 'Inactive' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.value}
                type="button"
                onClick={() => setStatusFilter(opt.value)}
                className={`rounded-lg px-2.5 py-1.5 text-xs font-bold transition cursor-pointer ${
                  statusFilter === opt.value
                    ? 'bg-[#14243A] text-white shadow-2xs'
                    : 'text-[#667085] hover:text-[#14243A] hover:bg-slate-50'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            aria-label="Status Filter"
            className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-bold text-[#14243A]"
          >
            <option value="ALL">All</option>
            <option value="ACTIVE">Active</option>
            <option value="INACTIVE">Inactive</option>
          </select>
        </div>
      </div>

      {/* Directory Table */}
      {loading ? (
        <div className="py-16 text-center">
          <Loader2 className="mx-auto h-8 w-8 animate-spin text-[#635BDB]" />
          <p className="mt-2 text-xs font-bold text-[#14243A]">Loading student records...</p>
        </div>
      ) : filteredStudents.length === 0 ? (
        <div className="rounded-3xl border border-slate-200/90 bg-white p-12 text-center shadow-xs">
          <GraduationCap className="mx-auto h-12 w-12 text-slate-300" />
          <h3 className="mt-3 font-display text-base font-bold text-[#14243A]">
            No Student Records Found
          </h3>
          <p className="mt-1 text-xs text-[#667085]">
            No student records match your current department and semester filters.
          </p>
        </div>
      ) : (
        <div className="rounded-3xl border border-slate-200/90 bg-white overflow-hidden shadow-xs">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-extrabold uppercase tracking-wider text-[#667085]">
                  <th className="py-3 px-4 w-10 text-center">
                    <input
                      type="checkbox"
                      aria-label="Select all matching students"
                      checked={isAllFilteredSelected}
                      ref={(el) => {
                        if (el) el.indeterminate = isSomeFilteredSelected;
                      }}
                      onChange={(e) => handleToggleSelectAll(e.target.checked)}
                      className="h-4 w-4 rounded border-slate-300 text-[#635BDB] focus:ring-[#635BDB] cursor-pointer"
                    />
                  </th>
                  <th className="py-3 px-4">USN</th>
                  <th className="py-3 px-4">Student Name & Email</th>
                  <th className="py-3 px-4">Department</th>
                  <th className="py-3 px-4">Sem / Sec</th>
                  <th className="py-3 px-4">Academic Year</th>
                  <th className="py-3 px-4">Portal Login</th>
                  <th className="py-3 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs text-[#14243A]">
                {filteredStudents.map((s) => {
                  const rowId = String(s.id || s.usn);
                  const isRowSelected = selectedStudentIds.has(rowId);
                  return (
                    <tr
                      key={rowId}
                      className={`transition ${
                        isRowSelected ? 'bg-[#635BDB]/5 hover:bg-[#635BDB]/10' : 'hover:bg-slate-50'
                      }`}
                    >
                      <td className="py-3.5 px-4 text-center">
                        <input
                          type="checkbox"
                          aria-label={`Select ${s.fullName} (${s.usn})`}
                          checked={isRowSelected}
                          onChange={(e) => handleToggleSelectOne(rowId, e.target.checked)}
                          className="h-4 w-4 rounded border-slate-300 text-[#635BDB] focus:ring-[#635BDB] cursor-pointer"
                        />
                      </td>
                      <td className="py-3.5 px-4 font-mono font-bold text-[#14243A]">{s.usn}</td>
                      <td className="py-3.5 px-4 font-bold">
                        <div>
                          <span>{s.fullName}</span>
                          <p className="text-[11px] font-normal text-[#667085]">{s.email}</p>
                        </div>
                      </td>
                      <td className="py-3.5 px-4 font-semibold">
                        <span className="rounded bg-slate-100 px-2 py-0.5 text-[11px] font-bold text-slate-700">
                          {getDepartmentCode(s.department)}
                        </span>
                      </td>
                      <td className="py-3.5 px-4">
                        Sem {s.semester}
                        {s.section ? ` (${s.section})` : ''}
                      </td>
                      <td className="py-3.5 px-4">{s.academicYear || '2025-26'}</td>
                      <td className="py-3.5 px-4">
                        {!isStudentActiveStatus(s.status) ? (
                          <span className="inline-flex items-center gap-1 rounded bg-red-50 border border-red-200 px-2 py-0.5 text-[10px] font-bold text-red-700">
                            <UserX className="h-3 w-3 text-red-600" />
                            <span>Login Disabled</span>
                          </span>
                        ) : s.authProvisioned ? (
                          <span className="inline-flex items-center gap-1 rounded bg-emerald-50 border border-emerald-200 px-2 py-0.5 text-[10px] font-bold text-emerald-800">
                            <ShieldCheck className="h-3 w-3 text-emerald-600" />
                            <span>
                              {s.mustChangePassword === false
                                ? 'Active (Changed)'
                                : 'Active (Init USN)'}
                            </span>
                          </span>
                        ) : (
                          <button
                            type="button"
                            onClick={() => handleRetryProvisioning(s)}
                            disabled={retryingAuthId === s.id}
                            className="inline-flex items-center gap-1 rounded-lg border border-amber-300 bg-amber-50 px-2.5 py-1 text-[10px] font-bold text-amber-900 hover:bg-amber-100 transition cursor-pointer"
                          >
                            {retryingAuthId === s.id ? (
                              <Loader2 className="h-3 w-3 animate-spin" />
                            ) : (
                              <RefreshCw className="h-3 w-3" />
                            )}
                            <span>Provision Login</span>
                          </button>
                        )}
                      </td>
                      <td className="py-3.5 px-4 text-right whitespace-nowrap space-x-2">
                        <button
                          type="button"
                          onClick={() => handleOpenEdit(s)}
                          className="inline-flex items-center gap-1 rounded-xl border border-[#635BDB]/30 bg-[#635BDB]/5 px-2.5 py-1.5 text-xs font-bold text-[#635BDB] hover:bg-[#635BDB]/10 cursor-pointer"
                        >
                          <Edit3 className="h-3.5 w-3.5" />
                          <span>Edit</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => setSelectedStudent(s)}
                          className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-bold text-[#14243A] hover:bg-slate-50 cursor-pointer"
                        >
                          <Eye className="h-3.5 w-3.5 text-[#635BDB]" />
                          <span>Record</span>
                        </button>

                        {isStudentActiveStatus(s.status) ? (
                          <button
                            type="button"
                            onClick={() => {
                              setDeactivateStudent(s);
                              setDeactivateReason('');
                            }}
                            disabled={processingId === rowId}
                            className="inline-flex items-center gap-1 rounded-xl border border-amber-200 bg-amber-50 px-2.5 py-1.5 text-xs font-bold text-amber-800 hover:bg-amber-100 cursor-pointer disabled:opacity-60"
                          >
                            <UserX className="h-3.5 w-3.5 text-amber-600" />
                            <span>Deactivate</span>
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => handleToggleStatus(s, 'ACTIVE')}
                            disabled={processingId === rowId}
                            className="inline-flex items-center gap-1 rounded-xl bg-[#36A89A] px-2.5 py-1.5 text-xs font-bold text-white hover:bg-[#2e9285] cursor-pointer disabled:opacity-60"
                          >
                            {processingId === rowId ? (
                              <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            ) : (
                              <UserCheck className="h-3.5 w-3.5" />
                            )}
                            <span>Activate</span>
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Bulk Edit Semester & Academic Year Modal */}
      {bulkEditOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-xs">
          <div className="w-full max-w-md rounded-3xl border border-slate-200 bg-white p-6 shadow-2xl space-y-5">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div>
                <h3 className="font-display text-lg font-bold text-[#14243A]">
                  Bulk Edit Semester & Academic Year
                </h3>
                <p className="text-xs text-[#667085] mt-0.5">
                  Selected Students:{' '}
                  <strong className="text-[#635BDB]">{selectedStudentsList.length}</strong>
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  if (!bulkSaving) {
                    setBulkEditOpen(false);
                    setBulkConfirmStep(false);
                  }
                }}
                disabled={bulkSaving}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {bulkModalError && (
              <div className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 p-3 text-xs font-bold text-red-700">
                <AlertCircle className="h-4 w-4 shrink-0 text-red-600 mt-0.5" />
                <span>{bulkModalError}</span>
              </div>
            )}

            {!bulkConfirmStep ? (
              <form onSubmit={handleProceedToBulkConfirm} className="space-y-4">
                <p className="text-xs text-[#667085] leading-relaxed">
                  Choose a new <strong>Semester</strong>, a new <strong>Academic Year</strong>, or
                  both to apply to all <strong>{selectedStudentsList.length}</strong> selected
                  student(s). Any field left unchanged will preserve each student's existing value.
                </p>

                <div>
                  <label className="block text-xs font-bold text-[#14243A] mb-1.5">
                    Semester
                  </label>
                  <select
                    value={bulkSemester}
                    onChange={(e) => setBulkSemester(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-xs font-bold text-[#14243A] focus:border-[#635BDB] focus:outline-none"
                  >
                    <option value="">-- Keep Existing Semester (No Change) --</option>
                    {VALID_SEMESTERS.map((sem) => (
                      <option key={sem} value={String(sem)}>
                        Semester {sem}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-bold text-[#14243A] mb-1.5">
                    Academic Year
                  </label>
                  <select
                    value={bulkAcademicYear}
                    onChange={(e) => setBulkAcademicYear(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-xs font-bold text-[#14243A] focus:border-[#635BDB] focus:outline-none"
                  >
                    <option value="">-- Keep Existing Academic Year (No Change) --</option>
                    {availableAcademicYears.map((yr) => (
                      <option key={yr} value={yr}>
                        {yr}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="pt-2 flex items-center justify-end gap-2.5 border-t border-slate-100">
                  <button
                    type="button"
                    onClick={() => setBulkEditOpen(false)}
                    className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-bold text-[#667085] hover:bg-slate-50 transition cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    className="inline-flex items-center gap-1.5 rounded-xl bg-[#14243A] px-5 py-2 text-xs font-bold text-white hover:bg-[#1f334f] transition cursor-pointer"
                  >
                    <span>Review & Confirm</span>
                  </button>
                </div>
              </form>
            ) : (
              <div className="space-y-4">
                <div className="rounded-2xl border border-[#635BDB]/25 bg-[#635BDB]/5 p-4 space-y-2.5 text-xs">
                  <p className="font-bold text-[#14243A]">
                    Confirm Bulk Update Details
                  </p>
                  <div className="grid grid-cols-2 gap-2 pt-1">
                    <div>
                      <span className="block text-[10px] font-bold uppercase tracking-wider text-[#667085]">
                        Selected Students
                      </span>
                      <span className="font-bold text-[#14243A]">
                        {selectedStudentsList.length}{' '}
                        {selectedStudentsList.length === 1 ? 'Student' : 'Students'}
                      </span>
                    </div>
                    <div>
                      <span className="block text-[10px] font-bold uppercase tracking-wider text-[#667085]">
                        New Semester
                      </span>
                      <span className="font-bold text-[#14243A]">
                        {bulkSemester ? `Semester ${bulkSemester}` : 'Keep Existing'}
                      </span>
                    </div>
                    <div className="col-span-2">
                      <span className="block text-[10px] font-bold uppercase tracking-wider text-[#667085]">
                        New Academic Year
                      </span>
                      <span className="font-bold text-[#14243A]">
                        {bulkAcademicYear ? bulkAcademicYear : 'Keep Existing'}
                      </span>
                    </div>
                  </div>
                </div>

                <p className="text-xs text-[#667085] leading-relaxed">
                  Are you sure you want to update the{' '}
                  <strong>{selectedStudentsList.length}</strong> selected student record(s)? Only
                  the specified Semester and/or Academic Year fields will be updated in Firestore,
                  and all other student details and login accounts will remain unchanged.
                </p>

                <div className="pt-2 flex items-center justify-end gap-2.5 border-t border-slate-100">
                  <button
                    type="button"
                    onClick={() => setBulkConfirmStep(false)}
                    disabled={bulkSaving}
                    className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-bold text-[#667085] hover:bg-slate-50 transition cursor-pointer"
                  >
                    Back
                  </button>
                  <button
                    type="button"
                    onClick={handleExecuteBulkSave}
                    disabled={bulkSaving}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-[#635BDB] px-5 py-2 text-xs font-bold text-white hover:bg-[#5249c2] transition disabled:opacity-60 cursor-pointer"
                  >
                    {bulkSaving ? (
                      <>
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        <span>Updating {selectedStudentsList.length} Students...</span>
                      </>
                    ) : (
                      <span>Confirm & Update ({selectedStudentsList.length})</span>
                    )}
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Edit Semester & Academic Year Modal */}
      {editingStudent && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-xs">
          <div className="w-full max-w-md rounded-3xl border border-slate-200 bg-white p-6 shadow-2xl space-y-5">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div>
                <h3 className="font-display text-lg font-bold text-[#14243A]">
                  Edit Semester & Academic Year
                </h3>
                <p className="text-xs text-[#667085] mt-0.5">
                  Update academic term for <strong className="text-[#14243A]">{editingStudent.fullName}</strong> ({editingStudent.usn})
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEditingStudent(null)}
                disabled={savingEdit}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {/* Read-only Student Identity Summary */}
            <div className="rounded-2xl border border-slate-200 bg-slate-50/80 p-3.5 grid grid-cols-2 gap-2.5 text-xs">
              <div>
                <span className="block text-[10px] font-bold uppercase tracking-wider text-[#667085]">
                  USN
                </span>
                <span className="font-mono font-bold text-[#14243A]">{editingStudent.usn}</span>
              </div>
              <div>
                <span className="block text-[10px] font-bold uppercase tracking-wider text-[#667085]">
                  Department
                </span>
                <span className="font-semibold text-[#14243A]">
                  {getDepartmentName(
                    normalizeDepartmentId(editingStudent.department) || editingStudent.department
                  )}
                </span>
              </div>
              <div className="col-span-2">
                <span className="block text-[10px] font-bold uppercase tracking-wider text-[#667085]">
                  Student Name & Email
                </span>
                <span className="font-bold text-[#14243A]">{editingStudent.fullName}</span>
                <span className="block text-[11px] text-[#667085]">{editingStudent.email}</span>
              </div>
            </div>

            {editModalError && (
              <div className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 p-3 text-xs font-bold text-red-700">
                <AlertCircle className="h-4 w-4 shrink-0 text-red-600 mt-0.5" />
                <span>{editModalError}</span>
              </div>
            )}

            <form onSubmit={handleSaveEdit} className="space-y-4">
              <div>
                <label className="block text-xs font-bold text-[#14243A] mb-1.5">
                  Semester <span className="text-red-500">*</span>
                </label>
                <select
                  value={editSemester}
                  onChange={(e) => setEditSemester(Number(e.target.value))}
                  disabled={savingEdit}
                  className="w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-xs font-bold text-[#14243A] focus:border-[#635BDB] focus:outline-none"
                >
                  {VALID_SEMESTERS.map((sem) => (
                    <option key={sem} value={sem}>
                      Semester {sem}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-bold text-[#14243A] mb-1.5">
                  Academic Year <span className="text-red-500">*</span>
                </label>
                <select
                  value={editAcademicYear}
                  onChange={(e) => setEditAcademicYear(e.target.value)}
                  disabled={savingEdit}
                  className="w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-xs font-bold text-[#14243A] focus:border-[#635BDB] focus:outline-none"
                >
                  {availableAcademicYears.map((yr) => (
                    <option key={yr} value={yr}>
                      {yr}
                    </option>
                  ))}
                </select>
              </div>

              <div className="pt-2 flex items-center justify-end gap-2.5 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setEditingStudent(null)}
                  disabled={savingEdit}
                  className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-bold text-[#667085] hover:bg-slate-50 transition cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingEdit}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-[#14243A] px-5 py-2 text-xs font-bold text-white hover:bg-[#1f334f] transition disabled:opacity-60 cursor-pointer"
                >
                  {savingEdit ? (
                    <>
                      <Loader2 className="h-3.5 w-3.5 animate-spin text-[#D5B779]" />
                      <span>Saving...</span>
                    </>
                  ) : (
                    <span>Save</span>
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* View Record Modal */}
      {selectedStudent && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-xs">
          <div className="w-full max-w-lg rounded-3xl border border-slate-200 bg-white p-6 shadow-2xl space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="font-display text-lg font-bold text-[#14243A]">
                Student Nominal Record
              </h3>
              <button
                type="button"
                onClick={() => setSelectedStudent(null)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-3 text-xs">
              <div>
                <span className="font-bold text-[#667085]">USN:</span>
                <p className="font-mono font-bold text-[#14243A] text-sm">{selectedStudent.usn}</p>
              </div>
              <div>
                <span className="font-bold text-[#667085]">Enrollment Status:</span>
                <p className="mt-0.5">
                  {isStudentActiveStatus(selectedStudent.status) ? (
                    <span className="inline-flex items-center rounded bg-emerald-100 px-2.5 py-0.5 text-[10px] font-bold text-emerald-800">
                      ACTIVE
                    </span>
                  ) : (
                    <span className="inline-flex items-center rounded bg-slate-200 px-2.5 py-0.5 text-[10px] font-bold text-slate-700">
                      INACTIVE
                    </span>
                  )}
                </p>
              </div>
              <div className="col-span-2">
                <span className="font-bold text-[#667085]">Full Name:</span>
                <p className="font-bold text-[#14243A] text-sm">{selectedStudent.fullName}</p>
              </div>
              <div className="col-span-2">
                <span className="font-bold text-[#667085]">Registered Email ID:</span>
                <p className="text-[#14243A]">{selectedStudent.email}</p>
              </div>
              <div className="col-span-2">
                <span className="font-bold text-[#667085]">Department:</span>
                <p className="text-[#14243A] font-semibold">
                  {getDepartmentName(
                    normalizeDepartmentId(selectedStudent.department) || selectedStudent.department
                  )}
                </p>
              </div>
              <div>
                <span className="font-bold text-[#667085]">Semester & Section:</span>
                <p className="text-[#14243A]">
                  Semester {selectedStudent.semester}
                  {selectedStudent.section ? ` — Sec ${selectedStudent.section}` : ''}
                </p>
              </div>
              <div>
                <span className="font-bold text-[#667085]">Academic Year:</span>
                <p className="text-[#14243A]">{selectedStudent.academicYear || '2025-26'}</p>
              </div>
              {!isStudentActiveStatus(selectedStudent.status) &&
                selectedStudent.deactivationReason && (
                  <div className="col-span-2 rounded-xl border border-slate-200 bg-slate-50 p-2.5">
                    <span className="font-bold text-[#667085]">Deactivation Note:</span>
                    <p className="text-[#14243A] mt-0.5">{selectedStudent.deactivationReason}</p>
                  </div>
                )}
            </div>

            <div className="pt-4 flex items-center justify-between border-t border-slate-100">
              {isStudentActiveStatus(selectedStudent.status) ? (
                <button
                  type="button"
                  onClick={() => {
                    const target = selectedStudent;
                    setSelectedStudent(null);
                    setDeactivateStudent(target);
                    setDeactivateReason('');
                  }}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2 text-xs font-bold text-amber-800 hover:bg-amber-100 cursor-pointer"
                >
                  <UserX className="h-3.5 w-3.5 text-amber-600" />
                  <span>Deactivate Student</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => handleToggleStatus(selectedStudent, 'ACTIVE')}
                  disabled={
                    processingId === String(selectedStudent.id || selectedStudent.usn)
                  }
                  className="inline-flex items-center gap-1.5 rounded-xl bg-[#36A89A] px-3.5 py-2 text-xs font-bold text-white hover:bg-[#2e9285] cursor-pointer disabled:opacity-60"
                >
                  {processingId === String(selectedStudent.id || selectedStudent.usn) ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <UserCheck className="h-3.5 w-3.5" />
                  )}
                  <span>Activate Student</span>
                </button>
              )}

              <button
                type="button"
                onClick={() => setSelectedStudent(null)}
                className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-bold text-[#667085] hover:bg-slate-50 cursor-pointer"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Deactivate Confirmation Modal */}
      {deactivateStudent && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-xs">
          <div className="w-full max-w-md rounded-3xl border border-slate-200 bg-white p-6 shadow-2xl space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="font-display text-lg font-bold text-[#14243A]">
                Confirm Student Deactivation
              </h3>
              <button
                type="button"
                onClick={() => setDeactivateStudent(null)}
                disabled={processingId === String(deactivateStudent.id || deactivateStudent.usn)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="rounded-2xl border border-slate-200 bg-slate-50/80 p-3.5 grid grid-cols-2 gap-2.5 text-xs">
              <div>
                <span className="block text-[10px] font-bold uppercase tracking-wider text-[#667085]">
                  USN
                </span>
                <span className="font-mono font-bold text-[#14243A]">{deactivateStudent.usn}</span>
              </div>
              <div>
                <span className="block text-[10px] font-bold uppercase tracking-wider text-[#667085]">
                  Status Change
                </span>
                <span className="font-bold text-amber-800">ACTIVE → INACTIVE</span>
              </div>
              <div className="col-span-2">
                <span className="block text-[10px] font-bold uppercase tracking-wider text-[#667085]">
                  Student Name & Academic Details
                </span>
                <span className="font-bold text-[#14243A]">{deactivateStudent.fullName}</span>
                <span className="block text-[11px] text-[#667085]">
                  Semester {deactivateStudent.semester}
                  {deactivateStudent.section ? ` (${deactivateStudent.section})` : ''} · Academic Year{' '}
                  {deactivateStudent.academicYear || '2025-26'}
                </span>
              </div>
            </div>

            <p className="text-xs text-[#667085] leading-relaxed">
              Are you sure you want to deactivate <strong>{deactivateStudent.fullName}</strong> (
              {deactivateStudent.usn})? This updates their enrollment status to{' '}
              <strong>INACTIVE</strong> and prevents them from logging in to the Student Portal.
              Their academic records, previous results, answer scripts, assignments, uploaded files,
              and Firebase Authentication account are preserved intact, and you can reactivate them
              whenever required.
            </p>

            <textarea
              rows={2}
              placeholder="Reason for deactivation (optional, e.g. Previous academic year / Passed out)..."
              value={deactivateReason}
              onChange={(e) => setDeactivateReason(e.target.value)}
              className="w-full rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs text-[#14243A] focus:bg-white focus:outline-none"
            />

            <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setDeactivateStudent(null)}
                disabled={processingId === String(deactivateStudent.id || deactivateStudent.usn)}
                className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-bold text-[#667085] hover:bg-slate-50 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={processingId === String(deactivateStudent.id || deactivateStudent.usn)}
                onClick={() => handleToggleStatus(deactivateStudent, 'INACTIVE')}
                className="inline-flex items-center gap-1.5 rounded-xl bg-amber-600 px-4 py-2 text-xs font-bold text-white hover:bg-amber-700 disabled:opacity-60 cursor-pointer"
              >
                {processingId === String(deactivateStudent.id || deactivateStudent.usn) ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    <span>Deactivating...</span>
                  </>
                ) : (
                  <span>Confirm Deactivation</span>
                )}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
