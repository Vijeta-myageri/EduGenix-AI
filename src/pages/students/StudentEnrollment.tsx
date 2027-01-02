import React, { useState, useEffect, useMemo } from 'react';
import {
  collection,
  doc,
  getDoc,
  setDoc,
  writeBatch,
  getDocs,
  serverTimestamp,
  addDoc,
} from 'firebase/firestore';
import { db } from '../../lib/firebase';
import { useAuth } from '../../context/AuthContext';
import {
  UserPlus,
  FileSpreadsheet,
  AlertCircle,
  CheckCircle2,
  Loader2,
  AlertTriangle,
  Trash2,
  Check,
  RefreshCw,
  Search,
  ShieldCheck,
  Filter,
  Edit3,
} from 'lucide-react';
import { DEPARTMENTS, getDepartmentName } from '../../lib/departments';
import {
  parseExcelNominalRoll,
  parsePdfNominalRoll,
  revalidateStudentRows,
  normalizeDepartmentId,
  ParsedStudentRow,
  ParseResult,
  ExistingEnrollmentMaps,
} from '../../lib/nominalRollParser';
import {
  provisionStudentAuthAccounts,
  ProvisionAccountResult,
  retryStudentAccountProvisioning,
  StudentRecord,
} from '../../lib/studentAuthService';

type PreviewFilterMode = 'ALL' | 'VALID' | 'NEEDS_CORRECTION' | 'DUPLICATE' | 'INVALID';

export default function StudentEnrollment() {
  const { department, user } = useAuth();
  const [activeTab, setActiveTab] = useState<'single' | 'bulk'>('single');

  // Single Enrollment State
  const [slNo, setSlNo] = useState('');
  const [fullName, setFullName] = useState('');
  const [usn, setUsn] = useState('');
  const [studentDept, setStudentDept] = useState(() => normalizeDepartmentId(department) || department || 'aiml');
  const [semester, setSemester] = useState<number>(1);
  const [section, setSection] = useState('A');
  const [academicYear, setAcademicYear] = useState('2025-26');
  const [email, setEmail] = useState('');
  const [status] = useState<'ENROLLED' | 'GRADUATED' | 'INACTIVE'>('ENROLLED');
  const [singleLoading, setSingleLoading] = useState(false);
  const [singleSuccess, setSingleSuccess] = useState<string | null>(null);
  const [singleError, setSingleError] = useState<string | null>(null);
  const [singleFailedStudent, setSingleFailedStudent] = useState<StudentRecord | null>(null);
  const [retryingSingle, setRetryingSingle] = useState(false);

  // Bulk Enrollment State
  const [fileName, setFileName] = useState('');
  const [parsedRows, setParsedRows] = useState<ParsedStudentRow[]>([]);
  const [existingMaps, setExistingMaps] = useState<ExistingEnrollmentMaps>({
    usns: new Set(),
    emails: new Set(),
  });
  const [parsing, setParsing] = useState(false);
  const [usedOcrNotice, setUsedOcrNotice] = useState(false);
  const [bulkError, setBulkError] = useState<string | null>(null);
  const [bulkSuccess, setBulkSuccess] = useState<string | null>(null);
  const [importing, setImporting] = useState(false);
  const [previewFilter, setPreviewFilter] = useState<PreviewFilterMode>('ALL');
  const [previewSearch, setPreviewSearch] = useState('');

  // Batch Default Controls for uploaded files
  const [batchDefaultDept, setBatchDefaultDept] = useState(() => normalizeDepartmentId(department) || department || 'aiml');
  const [batchDefaultSem, setBatchDefaultSem] = useState<number>(1);
  const [batchDefaultSection, setBatchDefaultSection] = useState('');
  const [batchDefaultYear, setBatchDefaultYear] = useState('2025-26');

  // Summary counts
  const [summaryCounts, setSummaryCounts] = useState<{
    totalRead: number;
    validCount: number;
    invalidCount: number;
    duplicateCount: number;
    needsCorrectionCount: number;
  }>({
    totalRead: 0,
    validCount: 0,
    invalidCount: 0,
    duplicateCount: 0,
    needsCorrectionCount: 0,
  });

  // Post-import provisioning report
  const [provisioningReport, setProvisioningReport] = useState<ProvisionAccountResult[]>([]);
  const [retryingBatchAuth, setRetryingBatchAuth] = useState(false);

  // Pre-configured academic years
  const [configuredYears, setConfiguredYears] = useState<string[]>([
    '2026-2027',
    '2025-26',
    '2024-25',
    '2023-24',
  ]);

  useEffect(() => {
    if (department) {
      const norm = normalizeDepartmentId(department);
      if (norm) {
        setStudentDept(norm);
        setBatchDefaultDept(norm);
      }
    }
  }, [department]);

  useEffect(() => {
    async function loadYears() {
      try {
        const snap = await getDocs(collection(db, 'academic_years'));
        if (!snap.empty) {
          const years = snap.docs
            .map((d) => String(d.data().year || d.id || '').trim())
            .filter(Boolean);
          if (years.length > 0) {
            const merged = Array.from(
              new Set(['2026-2027', '2025-26', '2024-25', '2023-24', ...years])
            );
            setConfiguredYears(merged);
          }
        }
      } catch (e) {
        console.warn('Could not load academic years list:', e);
      }
    }
    loadYears();
  }, []);

  const loadExistingDatabaseSets = async (): Promise<ExistingEnrollmentMaps> => {
    const existingSnap = await getDocs(collection(db, 'students'));
    const usns = new Set<string>();
    const emails = new Set<string>();
    existingSnap.docs.forEach((d) => {
      const data = d.data();
      usns.add(String(data.usn || d.id).toUpperCase().trim());
      if (data.email) {
        emails.add(String(data.email).toLowerCase().trim());
      }
    });
    const maps = { usns, emails };
    setExistingMaps(maps);
    return maps;
  };

  const handleSingleEnroll = async (e: React.FormEvent) => {
    e.preventDefault();
    setSingleLoading(true);
    setSingleError(null);
    setSingleSuccess(null);
    setSingleFailedStudent(null);

    const cleanUsn = usn.trim().toUpperCase();
    const cleanName = fullName.trim();
    const cleanEmail = email.trim().toLowerCase();
    const normDept = normalizeDepartmentId(studentDept) || 'aiml';
    const cleanSec = section.trim().toUpperCase();

    if (!cleanUsn) {
      setSingleError('USN (University Seat Number) is required.');
      setSingleLoading(false);
      return;
    }

    if (!cleanName || cleanName.length < 2) {
      setSingleError('Valid Student Full Name is required.');
      setSingleLoading(false);
      return;
    }

    if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(cleanEmail)) {
      setSingleError('A valid Student Email ID is required for Student Portal authentication.');
      setSingleLoading(false);
      return;
    }

    try {
      const maps = await loadExistingDatabaseSets();

      if (maps.usns.has(cleanUsn)) {
        setSingleError(
          `Duplicate USN: A student record for USN ${cleanUsn} is already enrolled in the database.`
        );
        setSingleLoading(false);
        return;
      }

      if (maps.emails.has(cleanEmail)) {
        setSingleError(
          `Duplicate Email ID: The email address ${cleanEmail} is already assigned to an enrolled student.`
        );
        setSingleLoading(false);
        return;
      }

      // 1. Provision Firebase Authentication account (Email + Initial Temporary Password = USN)
      const [authRes] = await provisionStudentAuthAccounts([
        {
          usn: cleanUsn,
          email: cleanEmail,
          fullName: cleanName,
        },
      ]);

      const studentDocRef = doc(db, 'students', cleanUsn);
      const studentPayload = {
        slNo: slNo.trim() || '1',
        usn: cleanUsn,
        fullName: cleanName,
        email: cleanEmail,
        department: normDept,
        semester: Number(semester),
        section: cleanSec,
        academicYear: academicYear.trim(),
        status,
        authUid: authRes?.authUid || null,
        authProvisioned: Boolean(authRes?.success),
        authProvisionStatus: authRes?.status || 'FAILED',
        authProvisionError: authRes?.error || null,
        mustChangePassword: authRes?.status === 'PROVISIONED' ? true : false,
        enrolledByUid: user?.uid || null,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };

      await setDoc(studentDocRef, studentPayload);

      await addDoc(collection(db, 'audit_logs'), {
        actorUid: user?.uid,
        actorEmail: user?.email,
        action: 'ENROLL_STUDENT_SINGLE',
        targetEntity: 'Student',
        targetId: cleanUsn,
        details: `Enrolled student ${cleanName} (${cleanUsn}, ${cleanEmail}) in ${getDepartmentName(normDept)}, Sem ${semester}`,
        timestamp: serverTimestamp(),
      });

      if (authRes && !authRes.success) {
        setSingleFailedStudent({
          id: cleanUsn,
          ...studentPayload,
        });
        setSingleError(
          `Student ${cleanName} (${cleanUsn}) was saved to the database, but Firebase Auth account provisioning encountered an issue: ${authRes.error || 'Unknown error'}. Use the Retry button below.`
        );
      } else {
        setSingleSuccess(
          `Student ${cleanName} (${cleanUsn}) enrolled in ${getDepartmentName(normDept)} (Sem ${semester}) and Student Portal login account provisioned! Initial temporary password is their USN.`
        );
      }

      setSlNo('');
      setFullName('');
      setUsn('');
      setEmail('');
    } catch (err: any) {
      console.error('Error enrolling student:', err);
      setSingleError(`Failed to enroll student: ${err.message || 'Database error'}`);
    } finally {
      setSingleLoading(false);
    }
  };

  const handleRetrySingleProvisioning = async () => {
    if (!singleFailedStudent) return;
    setRetryingSingle(true);
    setSingleError(null);
    try {
      const res = await retryStudentAccountProvisioning(singleFailedStudent);
      if (res.success) {
        setSingleSuccess(
          `Firebase Authentication account for ${singleFailedStudent.fullName} (${singleFailedStudent.usn}) provisioned successfully!`
        );
        setSingleFailedStudent(null);
      } else {
        setSingleError(`Account provisioning retry failed: ${res.error || 'Unknown error'}`);
      }
    } catch (err: any) {
      setSingleError(`Retry error: ${err.message || 'Failed to retry provisioning'}`);
    } finally {
      setRetryingSingle(false);
    }
  };

  const applyValidationToRows = (
    rowsToValidate: ParsedStudentRow[],
    maps: ExistingEnrollmentMaps = existingMaps
  ) => {
    const validated = revalidateStudentRows(rowsToValidate, maps);
    setParsedRows(validated.rows);
    setSummaryCounts({
      totalRead: validated.totalRead,
      validCount: validated.validCount,
      invalidCount: validated.invalidCount,
      duplicateCount: validated.duplicateCount,
      needsCorrectionCount: validated.needsCorrectionCount,
    });
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setFileName(file.name);
    setParsing(true);
    setUsedOcrNotice(false);
    setBulkError(null);
    setBulkSuccess(null);
    setProvisioningReport([]);
    setParsedRows([]);
    setPreviewFilter('ALL');
    setPreviewSearch('');

    try {
      const maps = await loadExistingDatabaseSets();
      const lowerName = file.name.toLowerCase();
      let res: ParseResult;

      if (lowerName.endsWith('.pdf')) {
        res = await parsePdfNominalRoll(
          file,
          batchDefaultDept,
          maps,
          batchDefaultSem,
          batchDefaultYear,
          batchDefaultSection
        );
      } else if (
        lowerName.endsWith('.xlsx') ||
        lowerName.endsWith('.xls') ||
        lowerName.endsWith('.csv')
      ) {
        res = await parseExcelNominalRoll(
          file,
          batchDefaultDept,
          maps,
          batchDefaultSem,
          batchDefaultYear,
          batchDefaultSection
        );
      } else {
        setBulkError(
          'Unsupported file format. Please upload a PDF (.pdf) or Excel (.xlsx, .xls, .csv) student list.'
        );
        setParsing(false);
        return;
      }

      if (!res.success) {
        setBulkError(res.message || 'Could not extract student records from the uploaded file.');
        setParsing(false);
        return;
      }

      setUsedOcrNotice(Boolean(res.usedOcr));
      setParsedRows(res.rows);
      setSummaryCounts({
        totalRead: res.totalRead,
        validCount: res.validCount,
        invalidCount: res.invalidCount,
        duplicateCount: res.duplicateCount,
        needsCorrectionCount: res.needsCorrectionCount,
      });
    } catch (err: any) {
      console.error('File parsing error:', err);
      setBulkError(`Failed to process file: ${err.message || 'Unknown parsing failure'}`);
    } finally {
      setParsing(false);
      e.target.value = '';
    }
  };

  const handleUpdateRowField = (
    rowId: string,
    field: keyof ParsedStudentRow,
    value: string | number
  ) => {
    const updated = parsedRows.map((r) => {
      if (r.id !== rowId) return r;
      // Clear unclearFields flag for the edited field when user manually edits it
      const filteredUnclear = (r.unclearFields || []).filter(
        (uf) => uf.toLowerCase() !== String(field).toLowerCase()
      );
      return {
        ...r,
        [field]: value,
        unclearFields: filteredUnclear,
        selected: true,
      };
    });
    applyValidationToRows(updated);
  };

  const handleDeleteRow = (rowId: string) => {
    const remaining = parsedRows.filter((r) => r.id !== rowId);
    applyValidationToRows(remaining);
  };

  const handleRemoveAllInvalidRows = () => {
    const validOnly = parsedRows.filter((r) => r.isValid);
    applyValidationToRows(validOnly);
  };

  const handleApplyBatchDefaultsToAll = () => {
    const updated = parsedRows.map((r) => ({
      ...r,
      department: batchDefaultDept || r.department,
      semester: batchDefaultSem || r.semester,
      section: batchDefaultSection ? batchDefaultSection.toUpperCase() : r.section,
      academicYear: batchDefaultYear || r.academicYear,
    }));
    applyValidationToRows(updated);
  };

  const handleToggleSelectAll = (checked: boolean) => {
    setParsedRows(
      parsedRows.map((r) => ({
        ...r,
        selected: checked && r.isValid,
      }))
    );
  };

  const filteredPreviewRows = useMemo(() => {
    return parsedRows.filter((r) => {
      if (previewFilter === 'VALID' && !r.isValid) return false;
      if (previewFilter === 'NEEDS_CORRECTION' && !r.needsCorrection) return false;
      if (previewFilter === 'DUPLICATE' && !r.isDuplicate) return false;
      if (previewFilter === 'INVALID' && r.isValid) return false;

      if (previewSearch.trim()) {
        const q = previewSearch.toLowerCase().trim();
        const match =
          r.usn.toLowerCase().includes(q) ||
          r.fullName.toLowerCase().includes(q) ||
          r.email.toLowerCase().includes(q) ||
          r.department.toLowerCase().includes(q) ||
          r.errors.some((err) => err.toLowerCase().includes(q));
        if (!match) return false;
      }

      return true;
    });
  }, [parsedRows, previewFilter, previewSearch]);

  const handleBulkImportConfirm = async () => {
    // Re-fetch latest existing records from Firestore before committing
    const latestMaps = await loadExistingDatabaseSets();
    const revalidated = revalidateStudentRows(parsedRows, latestMaps);
    setParsedRows(revalidated.rows);
    setSummaryCounts({
      totalRead: revalidated.totalRead,
      validCount: revalidated.validCount,
      invalidCount: revalidated.invalidCount,
      duplicateCount: revalidated.duplicateCount,
      needsCorrectionCount: revalidated.needsCorrectionCount,
    });

    const selectedValidRows = revalidated.rows.filter((r) => r.selected && r.isValid);
    if (selectedValidRows.length === 0) {
      setBulkError(
        'No valid student records are selected for enrollment. Please resolve any flagged errors or duplicates first.'
      );
      return;
    }

    setImporting(true);
    setBulkError(null);
    setBulkSuccess(null);
    setProvisioningReport([]);

    try {
      // 1. Provision Firebase Authentication accounts in batches of 25
      const allProvisionResults: ProvisionAccountResult[] = [];
      const authBatchSize = 25;

      for (let i = 0; i < selectedValidRows.length; i += authBatchSize) {
        const slice = selectedValidRows.slice(i, i + authBatchSize);
        const batchRes = await provisionStudentAuthAccounts(
          slice.map((r) => ({
            usn: r.usn,
            email: r.email,
            fullName: r.fullName,
          }))
        );
        allProvisionResults.push(...batchRes);
      }

      const provisionByUsn = new Map<string, ProvisionAccountResult>();
      allProvisionResults.forEach((res) => {
        provisionByUsn.set(res.usn.toUpperCase(), res);
      });

      // 2. Save valid student records to Firestore (preserving any existing records)
      const chunkSize = 400;
      let enrolledCount = 0;

      for (let i = 0; i < selectedValidRows.length; i += chunkSize) {
        const batch = writeBatch(db);
        const chunk = selectedValidRows.slice(i, i + chunkSize);

        for (const row of chunk) {
          const cleanUsn = row.usn.trim().toUpperCase();
          // Double-check not to overwrite existing student record
          if (latestMaps.usns.has(cleanUsn)) continue;

          const pRes = provisionByUsn.get(cleanUsn);
          const ref = doc(db, 'students', cleanUsn);
          const normDept = normalizeDepartmentId(row.department) || batchDefaultDept || 'aiml';

          batch.set(ref, {
            slNo: row.slNo || String(enrolledCount + 1),
            usn: cleanUsn,
            fullName: row.fullName.trim(),
            email: row.email.trim().toLowerCase(),
            department: normDept,
            semester: Number(row.semester) || 1,
            section: row.section?.trim().toUpperCase() || '',
            academicYear: row.academicYear.trim() || '2025-26',
            status: 'ENROLLED',
            authUid: pRes?.authUid || null,
            authProvisioned: Boolean(pRes?.success),
            authProvisionStatus: pRes?.status || 'FAILED',
            authProvisionError: pRes?.error || null,
            mustChangePassword: pRes?.status === 'PROVISIONED' ? true : false,
            enrolledByUid: user?.uid || null,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
          enrolledCount++;
        }

        await batch.commit();
      }

      await addDoc(collection(db, 'audit_logs'), {
        actorUid: user?.uid,
        actorEmail: user?.email,
        action: 'ENROLL_STUDENT_BULK',
        targetEntity: 'Student',
        targetId: 'BULK',
        details: `Batch enrolled ${enrolledCount} students via ${fileName}`,
        timestamp: serverTimestamp(),
      });

      setProvisioningReport(allProvisionResults);
      const failedAuthCount = allProvisionResults.filter((r) => !r.success).length;
      const skippedCount = revalidated.rows.length - enrolledCount;

      if (failedAuthCount > 0) {
        setBulkSuccess(
          `Enrolled ${enrolledCount} students into Firestore. ${
            enrolledCount - failedAuthCount
          } Student Portal login accounts provisioned; ${failedAuthCount} account(s) require retry below.`
        );
      } else {
        setBulkSuccess(
          `Successfully enrolled ${enrolledCount} students and provisioned all ${enrolledCount} Student Portal accounts (initial password = USN)! (${skippedCount} skipped/duplicates)`
        );
      }

      setParsedRows([]);
      setFileName('');
      await loadExistingDatabaseSets();
    } catch (err: any) {
      console.error('Bulk import commit error:', err);
      setBulkError(`Bulk enrollment failed: ${err.message || 'Database commit error'}`);
    } finally {
      setImporting(false);
    }
  };

  const handleRetryFailedBatchProvisioning = async () => {
    const failedItems = provisioningReport.filter((r) => !r.success);
    if (failedItems.length === 0) return;

    setRetryingBatchAuth(true);
    setBulkError(null);
    try {
      const updatedReport = [...provisioningReport];
      for (const item of failedItems) {
        const snap = await getDoc(doc(db, 'students', item.usn));
        if (!snap.exists()) continue;
        const studentData = { id: snap.id, ...(snap.data() as Omit<StudentRecord, 'id'>) };
        const retryRes = await retryStudentAccountProvisioning(studentData);
        const idx = updatedReport.findIndex((r) => r.usn === item.usn);
        if (idx !== -1) {
          updatedReport[idx] = retryRes;
        }
      }
      setProvisioningReport(updatedReport);
      const stillFailed = updatedReport.filter((r) => !r.success).length;
      if (stillFailed === 0) {
        setBulkSuccess('All failed Student Portal accounts have now been provisioned!');
      } else {
        setBulkError(`${stillFailed} account(s) still failed provisioning. Please check their email format.`);
      }
    } catch (err: any) {
      setBulkError(`Retry failed: ${err.message || 'Error retrying account provisioning'}`);
    } finally {
      setRetryingBatchAuth(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Page Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-extrabold text-[#14243A]">
            Student Nominal Roll Enrollment & Access Provisioning
          </h1>
          <p className="text-xs text-[#667085] mt-1">
            Basaveshwar Engineering College, Bagalkot — Extract, validate, edit, and enroll students with automated Student Portal login provisioning (initial password = USN).
          </p>
        </div>

        <div className="inline-flex items-center gap-2 rounded-2xl border border-[#36A89A]/30 bg-[#36A89A]/10 px-3.5 py-2 text-xs font-bold text-[#14243A]">
          <ShieldCheck className="h-4 w-4 text-[#36A89A]" />
          <span>Initial Student Password: USN (Forced Change on 1st Login)</span>
        </div>
      </div>

      {/* Tabs */}
      <div className="flex items-center gap-2 border-b border-slate-200 pb-3">
        <button
          type="button"
          onClick={() => setActiveTab('single')}
          className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-bold transition cursor-pointer ${
            activeTab === 'single'
              ? 'bg-[#14243A] text-white shadow-xs'
              : 'bg-white border border-slate-200 text-[#667085] hover:bg-slate-50'
          }`}
        >
          <UserPlus className="h-4 w-4 text-[#D5B779]" />
          <span>Single Student Enrollment</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('bulk')}
          className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-bold transition cursor-pointer ${
            activeTab === 'bulk'
              ? 'bg-[#14243A] text-white shadow-xs'
              : 'bg-white border border-slate-200 text-[#667085] hover:bg-slate-50'
          }`}
        >
          <FileSpreadsheet className="h-4 w-4 text-[#635BDB]" />
          <span>Batch PDF / Excel Upload & Validation</span>
        </button>
      </div>

      {/* SINGLE ENROLLMENT TAB */}
      {activeTab === 'single' && (
        <div className="max-w-4xl rounded-3xl border border-slate-200/90 bg-white p-6 sm:p-8 shadow-xs space-y-6">
          <div className="flex items-center justify-between border-b border-slate-100 pb-4">
            <div>
              <h2 className="font-display text-base font-bold text-[#14243A]">
                Single Student Enrollment & Account Provisioning
              </h2>
              <p className="text-xs text-[#667085] mt-0.5">
                Enrolls the student into the department nominal roll and provisions their Firebase Authentication account with their USN as the initial temporary password.
              </p>
            </div>
          </div>

          {singleSuccess && (
            <div className="flex items-start gap-2.5 rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-xs font-bold text-emerald-800">
              <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600 mt-0.5" />
              <span>{singleSuccess}</span>
            </div>
          )}

          {singleError && (
            <div className="space-y-3 rounded-xl border border-red-200 bg-red-50 p-4 text-xs font-bold text-red-700">
              <div className="flex items-start gap-2.5">
                <AlertCircle className="h-4 w-4 shrink-0 text-red-600 mt-0.5" />
                <span>{singleError}</span>
              </div>
              {singleFailedStudent && (
                <div className="pt-1">
                  <button
                    type="button"
                    onClick={handleRetrySingleProvisioning}
                    disabled={retryingSingle}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-red-700 px-3 py-1.5 text-xs font-bold text-white hover:bg-red-800 transition"
                  >
                    {retryingSingle ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <RefreshCw className="h-3.5 w-3.5" />
                    )}
                    <span>Retry Account Provisioning for {singleFailedStudent.usn}</span>
                  </button>
                </div>
              )}
            </div>
          )}

          <form onSubmit={handleSingleEnroll} className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-12 gap-4">
              <div className="sm:col-span-2">
                <label className="block text-xs font-bold text-[#14243A] mb-1">
                  Sl. No.
                </label>
                <input
                  type="text"
                  placeholder="1"
                  value={slNo}
                  onChange={(e) => setSlNo(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 p-2.5 text-xs text-[#14243A] focus:border-[#635BDB] focus:bg-white focus:outline-none"
                />
              </div>

              <div className="sm:col-span-4">
                <label className="block text-xs font-bold text-[#14243A] mb-1">
                  USN (University Seat Number) <span className="text-red-500">*</span>
                </label>
                <input
                  type="text"
                  required
                  placeholder="e.g. 2BA22IS123"
                  value={usn}
                  onChange={(e) => setUsn(e.target.value.toUpperCase())}
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 p-2.5 text-xs text-[#14243A] font-mono font-bold focus:border-[#635BDB] focus:bg-white focus:outline-none"
                />
              </div>

              <div className="sm:col-span-6">
                <label className="block text-xs font-bold text-[#14243A] mb-1">
                  Student Name <span className="text-red-500">*</span>
                </label>
                <input
                  type="text"
                  required
                  placeholder="e.g. Ramesh Kulkarni"
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 p-2.5 text-xs text-[#14243A] focus:border-[#635BDB] focus:bg-white focus:outline-none"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-bold text-[#14243A] mb-1">
                  Registered Email ID <span className="text-red-500">*</span>
                </label>
                <input
                  type="email"
                  required
                  placeholder="student@becbgk.edu.in"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 p-2.5 text-xs text-[#14243A] focus:border-[#635BDB] focus:bg-white focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-[#14243A] mb-1">
                  Department <span className="text-red-500">*</span>
                </label>
                <select
                  value={studentDept}
                  onChange={(e) => setStudentDept(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 p-2.5 text-xs text-[#14243A] focus:border-[#635BDB] focus:bg-white focus:outline-none"
                >
                  {DEPARTMENTS.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.code} - {d.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div>
                <label className="block text-xs font-bold text-[#14243A] mb-1">
                  Semester <span className="text-red-500">*</span>
                </label>
                <select
                  value={semester}
                  onChange={(e) => setSemester(Number(e.target.value))}
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 p-2.5 text-xs text-[#14243A] focus:border-[#635BDB] focus:bg-white focus:outline-none"
                >
                  {[1, 2, 3, 4, 5, 6, 7, 8].map((s) => (
                    <option key={s} value={s}>
                      Semester {s}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-bold text-[#14243A] mb-1">
                  Section / Division
                </label>
                <input
                  type="text"
                  placeholder="e.g. A, B, C"
                  value={section}
                  onChange={(e) => setSection(e.target.value.toUpperCase())}
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 p-2.5 text-xs text-[#14243A] focus:border-[#635BDB] focus:bg-white focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-[#14243A] mb-1">
                  Academic Year
                </label>
                <select
                  value={academicYear}
                  onChange={(e) => setAcademicYear(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 p-2.5 text-xs text-[#14243A] focus:border-[#635BDB] focus:bg-white focus:outline-none"
                >
                  {configuredYears.map((y) => (
                    <option key={y} value={y}>
                      {y}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="pt-2 flex justify-end">
              <button
                type="submit"
                disabled={singleLoading}
                className="inline-flex items-center gap-2 rounded-xl bg-[#14243A] px-6 py-2.5 text-xs font-bold text-white hover:bg-[#1f334f] transition disabled:opacity-70 cursor-pointer"
              >
                {singleLoading ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin text-[#D5B779]" />
                    <span>Enrolling & Provisioning Account...</span>
                  </>
                ) : (
                  <span>Confirm & Enroll Student</span>
                )}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* BULK IMPORT TAB */}
      {activeTab === 'bulk' && (
        <div className="space-y-6">
          <div className="rounded-3xl border border-slate-200/90 bg-white p-6 sm:p-8 shadow-xs space-y-5">
            <div>
              <h2 className="font-display text-base font-bold text-[#14243A]">
                Accurate PDF & Excel Student Data Extraction
              </h2>
              <p className="text-xs text-[#667085] mt-1">
                Upload a student list in PDF (.pdf), Excel (.xlsx, .xls), or CSV format. Extracts and maps{' '}
                <strong>Sl. No., USN, Student Name, Email ID, Department, Semester, Section/Division, and Academic Year</strong>{' '}
                across all pages and sheets (including OCR for scanned PDFs). Review and edit records in the preview table before confirming enrollment.
              </p>
            </div>

            {/* Default fallback context selectors prior to upload or for batch application */}
            <div className="rounded-2xl border border-slate-200 bg-slate-50/70 p-4 space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-extrabold uppercase tracking-wider text-[#14243A]">
                  Default Department, Semester, Section & Academic Year (Used when not specified in file)
                </span>
                {parsedRows.length > 0 && (
                  <button
                    type="button"
                    onClick={handleApplyBatchDefaultsToAll}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-[#635BDB] px-3 py-1.5 text-[11px] font-bold text-white hover:bg-[#5249c2] transition cursor-pointer"
                  >
                    <Edit3 className="h-3.5 w-3.5" />
                    <span>Apply Defaults to All Preview Rows</span>
                  </button>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                <div>
                  <label className="block text-[11px] font-bold text-[#667085] mb-1">
                    Department
                  </label>
                  <select
                    value={batchDefaultDept}
                    onChange={(e) => setBatchDefaultDept(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-bold text-[#14243A]"
                  >
                    {DEPARTMENTS.map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.code} - {d.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-[11px] font-bold text-[#667085] mb-1">
                    Semester
                  </label>
                  <select
                    value={batchDefaultSem}
                    onChange={(e) => setBatchDefaultSem(Number(e.target.value))}
                    className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-bold text-[#14243A]"
                  >
                    {[1, 2, 3, 4, 5, 6, 7, 8].map((s) => (
                      <option key={s} value={s}>
                        Semester {s}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-[11px] font-bold text-[#667085] mb-1">
                    Section / Division
                  </label>
                  <input
                    type="text"
                    placeholder="e.g. A, B (Optional)"
                    value={batchDefaultSection}
                    onChange={(e) => setBatchDefaultSection(e.target.value.toUpperCase())}
                    className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-bold text-[#14243A]"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-bold text-[#667085] mb-1">
                    Academic Year
                  </label>
                  <select
                    value={batchDefaultYear}
                    onChange={(e) => setBatchDefaultYear(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-bold text-[#14243A]"
                  >
                    {configuredYears.map((y) => (
                      <option key={y} value={y}>
                        {y}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            </div>

            {bulkError && (
              <div className="flex items-start gap-2.5 rounded-xl border border-red-200 bg-red-50 p-4 text-xs font-bold text-red-700">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" />
                <span>{bulkError}</span>
              </div>
            )}

            {bulkSuccess && (
              <div className="flex items-start gap-2.5 rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-xs font-bold text-emerald-800">
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
                <span>{bulkSuccess}</span>
              </div>
            )}

            {/* Upload Drag/Drop Box */}
            <div className="border-2 border-dashed border-slate-200 rounded-3xl bg-slate-50 p-8 text-center hover:border-[#635BDB] transition cursor-pointer relative">
              <input
                type="file"
                accept=".xlsx, .xls, .csv, .pdf"
                onChange={handleFileUpload}
                disabled={parsing}
                className="absolute inset-0 opacity-0 cursor-pointer w-full h-full disabled:cursor-not-allowed"
              />
              {parsing ? (
                <div className="py-2">
                  <Loader2 className="mx-auto h-10 w-10 animate-spin text-[#635BDB]" />
                  <p className="mt-3 font-display text-sm font-bold text-[#14243A]">
                    Extracting & Validating Student Records...
                  </p>
                  <p className="mt-0.5 text-xs text-[#667085]">
                    Mapping columns across all pages/sheets and validating USNs & Email IDs against database.
                  </p>
                </div>
              ) : (
                <>
                  <FileSpreadsheet className="mx-auto h-12 w-12 text-[#635BDB]" />
                  <p className="mt-3 font-display text-sm font-bold text-[#14243A]">
                    {fileName
                      ? `Loaded File: ${fileName} (Click to upload a different file)`
                      : 'Click or Drag Student List (PDF, XLSX, XLS, CSV) Here'}
                  </p>
                  <p className="mt-1 text-xs text-[#667085]">
                    Supports multi-sheet Excel workbooks, digital PDFs, and OCR for scanned PDF nominal rolls.
                  </p>
                </>
              )}
            </div>
          </div>

          {/* Post-Import Account Provisioning Synchronization Report */}
          {provisioningReport.length > 0 && (
            <div className="rounded-3xl border border-slate-200/90 bg-white p-6 shadow-xs space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 pb-3">
                <div>
                  <h3 className="font-display text-base font-bold text-[#14243A]">
                    Student Access & Account Provisioning Status
                  </h3>
                  <p className="text-xs text-[#667085]">
                    Synchronization status for newly enrolled student authentication accounts.
                  </p>
                </div>

                {provisioningReport.some((r) => !r.success) && (
                  <button
                    type="button"
                    onClick={handleRetryFailedBatchProvisioning}
                    disabled={retryingBatchAuth}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-amber-600 px-4 py-2 text-xs font-bold text-white hover:bg-amber-700 transition cursor-pointer"
                  >
                    {retryingBatchAuth ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <RefreshCw className="h-3.5 w-3.5" />
                    )}
                    <span>
                      Retry Failed Accounts ({provisioningReport.filter((r) => !r.success).length})
                    </span>
                  </button>
                )}
              </div>

              <div className="max-h-64 overflow-y-auto border border-slate-100 rounded-2xl">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-extrabold uppercase text-[#667085]">
                      <th className="py-2.5 px-3">USN</th>
                      <th className="py-2.5 px-3">Registered Email</th>
                      <th className="py-2.5 px-3">Auth Account Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {provisioningReport.map((item, i) => (
                      <tr key={i} className="hover:bg-slate-50">
                        <td className="py-2 px-3 font-mono font-bold text-[#14243A]">
                          {item.usn}
                        </td>
                        <td className="py-2 px-3 text-[#667085]">{item.email}</td>
                        <td className="py-2 px-3">
                          {item.status === 'PROVISIONED' && (
                            <span className="inline-flex items-center gap-1 rounded bg-emerald-100 px-2 py-0.5 text-[10px] font-bold text-emerald-800">
                              <Check className="h-3 w-3" />
                              <span>Provisioned (Initial Password = USN)</span>
                            </span>
                          )}
                          {item.status === 'EXISTING_ACCOUNT_LINKED' && (
                            <span className="inline-flex items-center gap-1 rounded bg-blue-100 px-2 py-0.5 text-[10px] font-bold text-blue-800">
                              <Check className="h-3 w-3" />
                              <span>Linked Existing Account (Password Preserved)</span>
                            </span>
                          )}
                          {item.status === 'FAILED' && (
                            <span className="inline-flex items-center gap-1 rounded bg-red-100 px-2 py-0.5 text-[10px] font-bold text-red-800">
                              <AlertCircle className="h-3 w-3" />
                              <span>Failed: {item.error || 'Retry required'}</span>
                            </span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* Extracted Preview & Validation Section */}
          {parsedRows.length > 0 && (
            <div className="rounded-3xl border border-slate-200/90 bg-white p-6 shadow-xs space-y-5">
              {/* 5 Required Extraction Statistics Cards */}
              <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
                <div className="rounded-2xl border border-slate-200 bg-slate-50 p-3.5">
                  <p className="text-[11px] font-bold uppercase tracking-wider text-[#667085]">
                    Total Records Detected
                  </p>
                  <p className="mt-1 font-display text-2xl font-black text-[#14243A]">
                    {summaryCounts.totalRead}
                  </p>
                </div>

                <div className="rounded-2xl border border-emerald-200 bg-emerald-50/70 p-3.5">
                  <p className="text-[11px] font-bold uppercase tracking-wider text-emerald-800">
                    Valid Records
                  </p>
                  <p className="mt-1 font-display text-2xl font-black text-emerald-700">
                    {summaryCounts.validCount}
                  </p>
                </div>

                <div className="rounded-2xl border border-red-200 bg-red-50/70 p-3.5">
                  <p className="text-[11px] font-bold uppercase tracking-wider text-red-800">
                    Invalid Records
                  </p>
                  <p className="mt-1 font-display text-2xl font-black text-red-700">
                    {summaryCounts.invalidCount}
                  </p>
                </div>

                <div className="rounded-2xl border border-amber-200 bg-amber-50/70 p-3.5">
                  <p className="text-[11px] font-bold uppercase tracking-wider text-amber-900">
                    Duplicate Records
                  </p>
                  <p className="mt-1 font-display text-2xl font-black text-amber-700">
                    {summaryCounts.duplicateCount}
                  </p>
                </div>

                <div className="rounded-2xl border border-purple-200 bg-purple-50/70 p-3.5 col-span-2 sm:col-span-1">
                  <p className="text-[11px] font-bold uppercase tracking-wider text-purple-900">
                    Requiring Correction
                  </p>
                  <p className="mt-1 font-display text-2xl font-black text-purple-700">
                    {summaryCounts.needsCorrectionCount}
                  </p>
                </div>
              </div>

              {usedOcrNotice && (
                <div className="rounded-xl border border-blue-200 bg-blue-50 p-3 text-xs text-blue-900 font-semibold">
                  OCR Table Extraction was used for this PDF. Please review the extracted rows below and correct any flagged fields before confirming enrollment.
                </div>
              )}

              {/* Preview Action Toolbar */}
              <div className="flex flex-col lg:flex-row items-stretch lg:items-center justify-between gap-4 border-b border-slate-100 pb-4">
                <div className="flex flex-wrap items-center gap-2">
                  <Filter className="h-4 w-4 text-[#667085]" />
                  {(
                    [
                      ['ALL', `All (${summaryCounts.totalRead})`],
                      ['VALID', `Valid (${summaryCounts.validCount})`],
                      [
                        'NEEDS_CORRECTION',
                        `Needs Correction (${summaryCounts.needsCorrectionCount})`,
                      ],
                      ['DUPLICATE', `Duplicates (${summaryCounts.duplicateCount})`],
                      ['INVALID', `Invalid (${summaryCounts.invalidCount})`],
                    ] as Array<[PreviewFilterMode, string]>
                  ).map(([mode, label]) => (
                    <button
                      key={mode}
                      type="button"
                      onClick={() => setPreviewFilter(mode)}
                      className={`rounded-xl px-3 py-1.5 text-xs font-bold transition cursor-pointer ${
                        previewFilter === mode
                          ? 'bg-[#14243A] text-white'
                          : 'bg-slate-100 text-[#667085] hover:bg-slate-200'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>

                <div className="flex flex-wrap items-center gap-2.5">
                  <div className="relative">
                    <Search className="absolute left-3 top-2.5 h-3.5 w-3.5 text-slate-400" />
                    <input
                      type="text"
                      placeholder="Filter preview by USN, Name, Email..."
                      value={previewSearch}
                      onChange={(e) => setPreviewSearch(e.target.value)}
                      className="rounded-xl border border-slate-200 bg-slate-50 pl-8 pr-3 py-1.5 text-xs text-[#14243A] focus:bg-white focus:border-[#635BDB] focus:outline-none"
                    />
                  </div>

                  {summaryCounts.invalidCount > 0 && (
                    <button
                      type="button"
                      onClick={handleRemoveAllInvalidRows}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2 text-xs font-bold text-red-700 hover:bg-red-100 transition cursor-pointer"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      <span>Remove Invalid Rows ({summaryCounts.invalidCount})</span>
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={handleBulkImportConfirm}
                    disabled={
                      importing || parsedRows.filter((r) => r.selected && r.isValid).length === 0
                    }
                    className="inline-flex items-center gap-2 rounded-xl bg-[#14243A] px-5 py-2 text-xs font-bold text-white hover:bg-[#1f334f] transition shadow-xs disabled:opacity-50 cursor-pointer"
                  >
                    {importing ? (
                      <>
                        <Loader2 className="h-4 w-4 animate-spin text-[#D5B779]" />
                        <span>Enrolling & Provisioning Accounts...</span>
                      </>
                    ) : (
                      <span>
                        Confirm & Enroll ({parsedRows.filter((r) => r.selected && r.isValid).length}{' '}
                        Valid Students)
                      </span>
                    )}
                  </button>
                </div>
              </div>

              {/* Editable Preview Table */}
              <div className="overflow-x-auto max-h-[600px] overflow-y-auto border border-slate-200 rounded-2xl">
                <table className="w-full text-left border-collapse text-xs">
                  <thead className="sticky top-0 z-10 bg-slate-100 border-b border-slate-200 text-[11px] font-extrabold uppercase text-[#14243A]">
                    <tr>
                      <th className="py-2.5 px-2.5 text-center">
                        <input
                          type="checkbox"
                          checked={
                            parsedRows.some((r) => r.selected && r.isValid) &&
                            parsedRows.filter((r) => r.isValid).every((r) => r.selected)
                          }
                          onChange={(e) => handleToggleSelectAll(e.target.checked)}
                          className="rounded border-slate-300 text-[#635BDB]"
                        />
                      </th>
                      <th className="py-2.5 px-2 w-16">Sl. No.</th>
                      <th className="py-2.5 px-2.5 min-w-[130px]">USN</th>
                      <th className="py-2.5 px-2.5 min-w-[180px]">Student Name</th>
                      <th className="py-2.5 px-2.5 min-w-[200px]">Email ID</th>
                      <th className="py-2.5 px-2.5 min-w-[125px]">Department</th>
                      <th className="py-2.5 px-2 w-24">Semester</th>
                      <th className="py-2.5 px-2 w-20">Sec/Div</th>
                      <th className="py-2.5 px-2 w-28">Acad. Year</th>
                      <th className="py-2.5 px-2.5 min-w-[170px]">Validation Status</th>
                      <th className="py-2.5 px-2 text-center">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredPreviewRows.map((row) => (
                      <tr
                        key={row.id}
                        className={
                          row.isDuplicate
                            ? 'bg-amber-50/60'
                            : !row.isValid
                            ? 'bg-red-50/50'
                            : 'hover:bg-slate-50/80'
                        }
                      >
                        <td className="py-2 px-2.5 text-center">
                          <input
                            type="checkbox"
                            checked={row.selected && row.isValid}
                            disabled={!row.isValid}
                            onChange={(e) => {
                              const updated = parsedRows.map((r) =>
                                r.id === row.id ? { ...r, selected: e.target.checked } : r
                              );
                              setParsedRows(updated);
                            }}
                            className="rounded border-slate-300 text-[#635BDB]"
                          />
                        </td>

                        {/* 1. Sl. No. */}
                        <td className="py-2 px-2">
                          <input
                            type="text"
                            value={row.slNo}
                            onChange={(e) => handleUpdateRowField(row.id, 'slNo', e.target.value)}
                            className="w-12 rounded-lg border border-slate-200 bg-white px-2 py-1 text-xs text-center font-semibold text-[#14243A] focus:border-[#635BDB] focus:outline-none"
                          />
                        </td>

                        {/* 2. USN */}
                        <td className="py-2 px-2.5">
                          <input
                            type="text"
                            value={row.usn}
                            placeholder="Enter USN"
                            onChange={(e) =>
                              handleUpdateRowField(row.id, 'usn', e.target.value.toUpperCase())
                            }
                            className={`w-full rounded-lg border px-2.5 py-1 text-xs font-mono font-bold focus:outline-none ${
                              !row.usn || row.isDuplicateUsn
                                ? 'border-red-400 bg-red-50 text-red-900'
                                : 'border-slate-200 bg-white text-[#14243A] focus:border-[#635BDB]'
                            }`}
                          />
                        </td>

                        {/* 3. Student Name */}
                        <td className="py-2 px-2.5">
                          <input
                            type="text"
                            value={row.fullName}
                            placeholder="Enter Student Name"
                            onChange={(e) =>
                              handleUpdateRowField(row.id, 'fullName', e.target.value)
                            }
                            className={`w-full rounded-lg border px-2.5 py-1 text-xs font-semibold focus:outline-none ${
                              !row.fullName || row.fullName.length < 2
                                ? 'border-red-400 bg-red-50 text-red-900'
                                : 'border-slate-200 bg-white text-[#14243A] focus:border-[#635BDB]'
                            }`}
                          />
                        </td>

                        {/* 4. Email ID */}
                        <td className="py-2 px-2.5">
                          <input
                            type="email"
                            value={row.email}
                            placeholder="Enter Registered Email"
                            onChange={(e) =>
                              handleUpdateRowField(row.id, 'email', e.target.value.toLowerCase())
                            }
                            className={`w-full rounded-lg border px-2.5 py-1 text-xs focus:outline-none ${
                              !row.email ||
                              row.isDuplicateEmail ||
                              row.errors.some((err) => err.toLowerCase().includes('email'))
                                ? 'border-red-400 bg-red-50 text-red-900'
                                : 'border-slate-200 bg-white text-[#14243A] focus:border-[#635BDB]'
                            }`}
                          />
                        </td>

                        {/* 5. Department */}
                        <td className="py-2 px-2.5">
                          <select
                            value={normalizeDepartmentId(row.department) || ''}
                            onChange={(e) =>
                              handleUpdateRowField(row.id, 'department', e.target.value)
                            }
                            className={`w-full rounded-lg border px-2 py-1 text-xs font-semibold focus:outline-none ${
                              !normalizeDepartmentId(row.department)
                                ? 'border-red-400 bg-red-50 text-red-900'
                                : 'border-slate-200 bg-white text-[#14243A] focus:border-[#635BDB]'
                            }`}
                          >
                            <option value="">Select Dept</option>
                            {DEPARTMENTS.map((d) => (
                              <option key={d.id} value={d.id}>
                                {d.code}
                              </option>
                            ))}
                          </select>
                        </td>

                        {/* 6. Semester */}
                        <td className="py-2 px-2">
                          <select
                            value={row.semester >= 1 && row.semester <= 8 ? row.semester : ''}
                            onChange={(e) =>
                              handleUpdateRowField(row.id, 'semester', Number(e.target.value))
                            }
                            className={`w-full rounded-lg border px-2 py-1 text-xs font-semibold focus:outline-none ${
                              !row.semester || row.semester < 1 || row.semester > 8
                                ? 'border-red-400 bg-red-50 text-red-900'
                                : 'border-slate-200 bg-white text-[#14243A] focus:border-[#635BDB]'
                            }`}
                          >
                            <option value="">Sem</option>
                            {[1, 2, 3, 4, 5, 6, 7, 8].map((s) => (
                              <option key={s} value={s}>
                                Sem {s}
                              </option>
                            ))}
                          </select>
                        </td>

                        {/* 7. Section / Division */}
                        <td className="py-2 px-2">
                          <input
                            type="text"
                            value={row.section || ''}
                            placeholder="Sec"
                            onChange={(e) =>
                              handleUpdateRowField(
                                row.id,
                                'section',
                                e.target.value.toUpperCase()
                              )
                            }
                            className="w-16 rounded-lg border border-slate-200 bg-white px-2 py-1 text-xs text-center font-semibold text-[#14243A] focus:border-[#635BDB] focus:outline-none"
                          />
                        </td>

                        {/* 8. Academic Year */}
                        <td className="py-2 px-2">
                          <input
                            type="text"
                            value={row.academicYear || ''}
                            placeholder="2025-26"
                            onChange={(e) =>
                              handleUpdateRowField(row.id, 'academicYear', e.target.value)
                            }
                            className="w-24 rounded-lg border border-slate-200 bg-white px-2 py-1 text-xs font-semibold text-[#14243A] focus:border-[#635BDB] focus:outline-none"
                          />
                        </td>

                        {/* Validation Status */}
                        <td className="py-2 px-2.5">
                          {row.isDuplicate ? (
                            <span className="inline-flex items-center gap-1 rounded bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-900">
                              <AlertTriangle className="h-3 w-3 shrink-0" />
                              <span>{row.errors.join(', ')}</span>
                            </span>
                          ) : !row.isValid ? (
                            <span className="inline-flex items-center gap-1 rounded bg-red-100 px-2 py-0.5 text-[10px] font-bold text-red-800">
                              <AlertCircle className="h-3 w-3 shrink-0" />
                              <span>
                                {[...row.errors, ...row.warnings].join(', ') ||
                                  'Requires correction'}
                              </span>
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 rounded bg-emerald-100 px-2 py-0.5 text-[10px] font-bold text-emerald-800">
                              <Check className="h-3 w-3 shrink-0" />
                              <span>Valid & Ready</span>
                            </span>
                          )}
                        </td>

                        {/* Remove Row Action */}
                        <td className="py-2 px-2 text-center">
                          <button
                            type="button"
                            onClick={() => handleDeleteRow(row.id)}
                            title="Remove this row"
                            className="rounded-lg p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-600 transition cursor-pointer"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </td>
                      </tr>
                    ))}

                    {filteredPreviewRows.length === 0 && (
                      <tr>
                        <td colSpan={11} className="py-8 text-center text-xs text-[#667085]">
                          No extracted rows match the current filter.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
