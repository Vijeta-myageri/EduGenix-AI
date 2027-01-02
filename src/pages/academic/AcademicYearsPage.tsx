import { useState, useEffect, useMemo, useCallback } from 'react';
import { 
  collection, 
  getDocs, 
  doc, 
  setDoc, 
  writeBatch,
  serverTimestamp 
} from 'firebase/firestore';
import { db } from '../../lib/firebase';
import { useAuth } from '../../context/AuthContext';
import { 
  Plus, 
  CheckCircle2, 
  AlertCircle, 
  Loader2,
  Filter,
  X
} from 'lucide-react';

type AcademicYearStatus = 'ACTIVE' | 'INACTIVE';
type StatusFilterMode = 'ALL' | 'ACTIVE' | 'INACTIVE';

interface AcademicYearRecord {
  id: string;
  year: string;
  isCurrent: boolean;
  status: AcademicYearStatus;
}

const VALID_ACADEMIC_YEAR_REGEX = /^\d{4}\s*-\s*(\d{2}|\d{4})$/;

function isValidAcademicYearString(value: unknown): boolean {
  if (typeof value !== 'string') return false;
  const trimmed = value.trim();
  if (!trimmed || trimmed === '0') return false;
  if (!VALID_ACADEMIC_YEAR_REGEX.test(trimmed)) return false;
  const parts = trimmed.split('-').map((p) => p.trim());
  const startYear = Number(parts[0]);
  if (!Number.isInteger(startYear) || startYear < 1990 || startYear > 2100) return false;
  return true;
}

function normalizeYearStatus(rawStatus: unknown): AcademicYearStatus {
  const upper = String(rawStatus || 'ACTIVE').trim().toUpperCase();
  if (upper === 'INACTIVE' || upper === 'DISABLED' || upper === 'ARCHIVED') {
    return 'INACTIVE';
  }
  return 'ACTIVE';
}

export default function AcademicYearsPage() {
  const { user } = useAuth();
  const [yearsList, setYearsList] = useState<AcademicYearRecord[]>([]);
  const [initialLoading, setInitialLoading] = useState(true);
  const [loading, setLoading] = useState(false);
  const [processingId, setProcessingId] = useState<string | null>(null);
  const [newYearInput, setNewYearInput] = useState('');
  const [statusFilter, setStatusFilter] = useState<StatusFilterMode>('ALL');
  const [confirmCurrentYear, setConfirmCurrentYear] = useState<AcademicYearRecord | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const loadYears = useCallback(async () => {
    setInitialLoading(true);
    setErrorMsg(null);
    try {
      const snap = await getDocs(collection(db, 'academic_years'));
      const byYear = new Map<string, AcademicYearRecord>();

      snap.docs.forEach((d) => {
        const data = d.data() as any;
        const rawYearField = typeof data.year === 'string' ? data.year.trim() : '';
        const candidateYear = isValidAcademicYearString(rawYearField)
          ? rawYearField
          : isValidAcademicYearString(d.id)
          ? d.id.trim()
          : '';

        // Never treat '0' or any non-academic-year string as a valid academic year
        if (!isValidAcademicYearString(candidateYear)) {
          return;
        }

        const normalizedStatus = normalizeYearStatus(data.status);
        const isCurrentFlag = Boolean(data.isCurrent) && normalizedStatus === 'ACTIVE';

        const record: AcademicYearRecord = {
          id: d.id,
          year: candidateYear,
          status: normalizedStatus,
          isCurrent: isCurrentFlag,
        };

        const existing = byYear.get(candidateYear);
        if (!existing || (record.isCurrent && !existing.isCurrent) || d.id === candidateYear) {
          byYear.set(candidateYear, record);
        }
      });

      // Preserve existing 2026-2027 academic year
      if (!byYear.has('2026-2027')) {
        const hasAnyCurrent = Array.from(byYear.values()).some((y) => y.isCurrent);
        const default2026Record: AcademicYearRecord = {
          id: '2026-2027',
          year: '2026-2027',
          status: 'ACTIVE',
          isCurrent: !hasAnyCurrent,
        };
        byYear.set('2026-2027', default2026Record);
      }

      // Enforce at most one current active academic year
      let foundCurrent = false;
      const finalRecords = Array.from(byYear.values()).map((item) => {
        if (item.isCurrent && item.status === 'ACTIVE') {
          if (!foundCurrent) {
            foundCurrent = true;
            return item;
          }
          return { ...item, isCurrent: false };
        }
        return { ...item, isCurrent: false };
      });

      // Sort with current active first, then descending by academic year
      finalRecords.sort((a, b) => {
        if (a.isCurrent !== b.isCurrent) return a.isCurrent ? -1 : 1;
        return b.year.localeCompare(a.year);
      });

      setYearsList(finalRecords);
    } catch (e: any) {
      console.error('Could not load academic years list:', e);
      setErrorMsg('Failed to load academic years from database.');
    } finally {
      setInitialLoading(false);
    }
  }, []);

  useEffect(() => {
    loadYears();
  }, [loadYears]);

  const currentActiveYearRecord = useMemo(
    () => yearsList.find((y) => y.isCurrent && y.status === 'ACTIVE') || null,
    [yearsList]
  );

  const filteredYearsList = useMemo(() => {
    if (statusFilter === 'ACTIVE') {
      return yearsList.filter((y) => y.status === 'ACTIVE');
    }
    if (statusFilter === 'INACTIVE') {
      return yearsList.filter((y) => y.status === 'INACTIVE');
    }
    return yearsList;
  }, [yearsList, statusFilter]);

  const activeCount = useMemo(
    () => yearsList.filter((y) => y.status === 'ACTIVE').length,
    [yearsList]
  );
  const inactiveCount = useMemo(
    () => yearsList.filter((y) => y.status === 'INACTIVE').length,
    [yearsList]
  );

  const handleAddYear = async (e: React.FormEvent) => {
    e.preventDefault();
    setMsg(null);
    setErrorMsg(null);

    const formatted = newYearInput.trim().replace(/\s+/g, '');
    if (!isValidAcademicYearString(formatted)) {
      setErrorMsg(
        'Invalid academic year. Please enter a valid academic year in YYYY-YYYY or YYYY-YY format (e.g., 2026-2027).'
      );
      return;
    }

    if (yearsList.some((y) => y.year.toLowerCase() === formatted.toLowerCase())) {
      setErrorMsg(`Academic Year ${formatted} already exists.`);
      return;
    }

    setLoading(true);
    try {
      const docId = formatted;
      const newRef = doc(db, 'academic_years', docId);
      const hasCurrentActive = yearsList.some((y) => y.isCurrent && y.status === 'ACTIVE');
      const newRecord: AcademicYearRecord = {
        id: docId,
        year: formatted,
        isCurrent: !hasCurrentActive,
        status: 'ACTIVE',
      };

      await setDoc(
        newRef,
        {
          year: formatted,
          isCurrent: newRecord.isCurrent,
          status: 'ACTIVE',
          createdBy: user?.email || null,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      );

      setYearsList((prev) => [newRecord, ...prev]);
      setNewYearInput('');
      setMsg(`Academic Year ${formatted} added and saved as Active.`);
    } catch (err: any) {
      console.error('Error adding academic year:', err);
      setErrorMsg(err?.message || 'Failed to add academic year.');
    } finally {
      setLoading(false);
    }
  };

  const handleToggleStatus = async (
    yearObj: AcademicYearRecord,
    targetStatus: AcademicYearStatus
  ) => {
    if (yearObj.status === targetStatus || processingId) return;

    setProcessingId(yearObj.id);
    setMsg(null);
    setErrorMsg(null);

    try {
      const targetDocId = isValidAcademicYearString(yearObj.id) ? yearObj.id : yearObj.year;
      const otherCurrentExists = yearsList.some(
        (y) => y.id !== yearObj.id && y.isCurrent && y.status === 'ACTIVE'
      );

      const nextIsCurrent =
        targetStatus === 'INACTIVE'
          ? false
          : yearObj.isCurrent || !otherCurrentExists;

      const ref = doc(db, 'academic_years', targetDocId);
      await setDoc(
        ref,
        {
          year: yearObj.year,
          status: targetStatus,
          isCurrent: nextIsCurrent,
          updatedBy: user?.email || null,
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      );

      setYearsList((prev) =>
        prev.map((item) =>
          item.id === yearObj.id || item.year === yearObj.year
            ? {
                ...item,
                id: targetDocId,
                status: targetStatus,
                isCurrent: nextIsCurrent,
              }
            : nextIsCurrent
            ? { ...item, isCurrent: false }
            : item
        )
      );

      setMsg(
        `Academic Year ${yearObj.year} marked as ${
          targetStatus === 'ACTIVE' ? 'Active' : 'Inactive'
        } and saved.`
      );
    } catch (err: any) {
      console.error('Error updating academic year status:', err);
      setErrorMsg(err?.message || `Failed to update status for ${yearObj.year}.`);
    } finally {
      setProcessingId(null);
    }
  };

  const handleConfirmSetCurrentActive = async () => {
    if (!confirmCurrentYear || processingId) return;

    const target = confirmCurrentYear;
    setProcessingId(target.id);
    setMsg(null);
    setErrorMsg(null);

    try {
      const batch = writeBatch(db);
      const targetDocId = isValidAcademicYearString(target.id) ? target.id : target.year;

      // Ensure all existing documents in academic_years have isCurrent: false except the selected one
      const snap = await getDocs(collection(db, 'academic_years'));
      snap.docs.forEach((d) => {
        if (d.id !== targetDocId) {
          batch.set(
            doc(db, 'academic_years', d.id),
            { isCurrent: false, updatedAt: serverTimestamp() },
            { merge: true }
          );
        }
      });

      batch.set(
        doc(db, 'academic_years', targetDocId),
        {
          year: target.year,
          status: 'ACTIVE',
          isCurrent: true,
          updatedBy: user?.email || null,
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      );

      await batch.commit();

      setYearsList((prev) =>
        prev.map((item) => {
          if (item.id === target.id || item.year === target.year) {
            return {
              ...item,
              id: targetDocId,
              status: 'ACTIVE',
              isCurrent: true,
            };
          }
          return {
            ...item,
            isCurrent: false,
          };
        })
      );

      setConfirmCurrentYear(null);
      setMsg(`Academic Year ${target.year} set as the Current Active academic year.`);
    } catch (e: any) {
      console.error('Error setting current active academic year:', e);
      setErrorMsg(e?.message || 'Failed to update current active academic year.');
    } finally {
      setProcessingId(null);
    }
  };

  return (
    <div className="space-y-6 max-w-4xl mx-auto">
      <div>
        <h1 className="font-display text-2xl font-extrabold text-[#14243A]">
          Academic Years Configuration
        </h1>
        <p className="text-xs text-[#667085] mt-1">
          Manage academic sessions, current active year, and Active/Inactive status for Basaveshwar Engineering College.
        </p>
      </div>

      {errorMsg && (
        <div className="flex items-center gap-2 rounded-xl border border-red-200 bg-red-50 p-4 text-xs font-bold text-red-800">
          <AlertCircle className="h-4 w-4 shrink-0 text-red-600" />
          <span>{errorMsg}</span>
        </div>
      )}

      {msg && (
        <div className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-xs font-bold text-emerald-800">
          <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
          <span>{msg}</span>
        </div>
      )}

      {/* Add New Year */}
      <div className="rounded-3xl border border-slate-200/90 bg-white p-6 sm:p-8 shadow-xs space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <h2 className="font-display text-base font-bold text-[#14243A]">
            Add Academic Session
          </h2>
          {currentActiveYearRecord && (
            <div className="inline-flex items-center gap-2 rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1 text-xs font-bold text-emerald-800">
              <span>Current Active Year:</span>
              <span className="font-extrabold">{currentActiveYearRecord.year}</span>
            </div>
          )}
        </div>

        <form onSubmit={handleAddYear} className="flex flex-col sm:flex-row items-center gap-3">
          <input
            type="text"
            required
            placeholder="e.g. 2026-2027"
            value={newYearInput}
            onChange={(e) => setNewYearInput(e.target.value)}
            className="w-full sm:w-64 rounded-xl border border-slate-200 bg-slate-50 p-2.5 text-xs text-[#14243A] focus:border-[#635BDB]"
          />
          <button
            type="submit"
            disabled={loading || initialLoading}
            className="inline-flex items-center gap-2 rounded-xl bg-[#14243A] px-5 py-2.5 text-xs font-bold text-white hover:bg-[#1f334f] transition cursor-pointer disabled:opacity-60"
          >
            <Plus className="h-4 w-4 text-[#D5B779]" />
            <span>{loading ? 'Saving...' : 'Add Session'}</span>
          </button>
        </form>
      </div>

      {/* Filter Bar & List */}
      <div className="rounded-3xl border border-slate-200/90 bg-white overflow-hidden shadow-xs">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-200 px-6 py-4 bg-slate-50/60">
          <div className="flex items-center gap-2">
            <Filter className="h-4 w-4 text-[#667085]" />
            <span className="text-xs font-extrabold uppercase tracking-wider text-[#14243A]">
              Status Filter
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {(
              [
                ['ALL', `All (${yearsList.length})`],
                ['ACTIVE', `Active (${activeCount})`],
                ['INACTIVE', `Inactive (${inactiveCount})`],
              ] as Array<[StatusFilterMode, string]>
            ).map(([mode, label]) => (
              <button
                key={mode}
                type="button"
                onClick={() => setStatusFilter(mode)}
                className={`rounded-xl px-3.5 py-1.5 text-xs font-bold transition cursor-pointer ${
                  statusFilter === mode
                    ? 'bg-[#14243A] text-white shadow-xs'
                    : 'bg-white border border-slate-200 text-[#667085] hover:bg-slate-100'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        <div className="overflow-x-auto">
          {initialLoading ? (
            <div className="flex items-center justify-center py-10 gap-2 text-xs font-bold text-[#667085]">
              <Loader2 className="h-4 w-4 animate-spin text-[#635BDB]" />
              <span>Loading academic years configuration...</span>
            </div>
          ) : filteredYearsList.length === 0 ? (
            <div className="py-10 text-center text-xs font-semibold text-[#667085]">
              No academic years match the selected status filter ({statusFilter}).
            </div>
          ) : (
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-extrabold uppercase text-[#667085]">
                  <th className="py-3 px-4">Academic Session</th>
                  <th className="py-3 px-4">Current Active</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-[#14243A]">
                {filteredYearsList.map((y) => {
                  const isActive = y.status === 'ACTIVE';
                  const isProcessing = processingId === y.id;
                  return (
                    <tr key={y.year} className="hover:bg-slate-50 transition">
                      <td className="py-3.5 px-4 font-bold text-sm">{y.year}</td>
                      <td className="py-3.5 px-4">
                        {y.isCurrent && isActive ? (
                          <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2.5 py-0.5 text-[10px] font-bold text-emerald-800">
                            CURRENT ACTIVE
                          </span>
                        ) : (
                          <span className="text-[11px] text-slate-400">Not Current</span>
                        )}
                      </td>
                      <td className="py-3.5 px-4">
                        <span
                          className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-[10px] font-bold ${
                            isActive
                              ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                              : 'bg-slate-100 text-slate-600 border border-slate-200'
                          }`}
                        >
                          {isActive ? 'ACTIVE' : 'INACTIVE'}
                        </span>
                      </td>
                      <td className="py-3.5 px-4 text-right">
                        <div className="inline-flex flex-wrap items-center justify-end gap-2">
                          {/* Active / Inactive Status Control */}
                          <div className="inline-flex rounded-xl border border-slate-200 bg-slate-100 p-0.5">
                            <button
                              type="button"
                              disabled={isProcessing || isActive}
                              onClick={() => handleToggleStatus(y, 'ACTIVE')}
                              className={`rounded-lg px-2.5 py-1 text-[11px] font-bold transition cursor-pointer ${
                                isActive
                                  ? 'bg-emerald-600 text-white shadow-xs'
                                  : 'text-[#667085] hover:text-[#14243A]'
                              }`}
                            >
                              Active
                            </button>
                            <button
                              type="button"
                              disabled={isProcessing || !isActive}
                              onClick={() => handleToggleStatus(y, 'INACTIVE')}
                              className={`rounded-lg px-2.5 py-1 text-[11px] font-bold transition cursor-pointer ${
                                !isActive
                                  ? 'bg-slate-700 text-white shadow-xs'
                                  : 'text-[#667085] hover:text-[#14243A]'
                              }`}
                            >
                              Inactive
                            </button>
                          </div>

                          {/* Set as Current Active Action */}
                          {!(y.isCurrent && isActive) && (
                            <button
                              type="button"
                              disabled={isProcessing}
                              onClick={() => setConfirmCurrentYear(y)}
                              className="rounded-xl border border-slate-200 bg-white px-3 py-1 text-xs font-bold text-[#14243A] hover:bg-slate-50 transition cursor-pointer disabled:opacity-60"
                            >
                              Set as Current Active
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>
      </div>

      {/* Confirmation Modal Before Changing Current Active Academic Year */}
      {confirmCurrentYear && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-xs">
          <div className="w-full max-w-md rounded-3xl border border-slate-200 bg-white p-6 shadow-2xl space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="font-display text-lg font-bold text-[#14243A]">
                Confirm Current Active Academic Year
              </h3>
              <button
                type="button"
                disabled={Boolean(processingId)}
                onClick={() => setConfirmCurrentYear(null)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="space-y-2 text-xs text-[#667085] leading-relaxed">
              <p>
                Are you sure you want to set{' '}
                <strong className="text-[#14243A]">{confirmCurrentYear.year}</strong> as the{' '}
                <strong className="text-emerald-700">Current Active Academic Year</strong>?
              </p>
              {currentActiveYearRecord && currentActiveYearRecord.year !== confirmCurrentYear.year && (
                <p className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-amber-900 font-semibold">
                  The previously current active academic year ({currentActiveYearRecord.year}) will remain in the system but will no longer be marked as the current active academic year.
                </p>
              )}
            </div>

            <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-slate-100">
              <button
                type="button"
                disabled={Boolean(processingId)}
                onClick={() => setConfirmCurrentYear(null)}
                className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-bold text-[#667085] hover:bg-slate-50 transition cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={Boolean(processingId)}
                onClick={handleConfirmSetCurrentActive}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#14243A] px-5 py-2 text-xs font-bold text-white hover:bg-[#1f334f] transition cursor-pointer disabled:opacity-60"
              >
                {processingId ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin text-[#D5B779]" />
                    <span>Updating...</span>
                  </>
                ) : (
                  <span>Confirm & Set Active</span>
                )}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
