import { useState, useEffect, useCallback } from 'react';
import { 
  collection, 
  getDocs, 
  getDoc,
  doc, 
  setDoc, 
  writeBatch,
  serverTimestamp 
} from 'firebase/firestore';
import { db } from '../../lib/firebase';
import { useAuth } from '../../context/AuthContext';
import { 
  CheckCircle2, 
  AlertCircle, 
  Loader2,
  Lock,
  Layers,
  RotateCcw
} from 'lucide-react';
import { getDepartmentName, getDepartmentCode } from '../../lib/departments';
import { normalizeDepartmentId } from '../../lib/nominalRollParser';

const ALL_SEMESTERS = [1, 2, 3, 4, 5, 6, 7, 8];
const ODD_SEMESTERS = [1, 3, 5, 7];
const EVEN_SEMESTERS = [2, 4, 6, 8];

const isOddSemester = (s: number): boolean => s % 2 === 1;
const isEvenSemester = (s: number): boolean => s % 2 === 0;

const getActiveGroup = (sems: number[]): 'ODD' | 'EVEN' | 'NONE' => {
  const hasOdd = sems.some(isOddSemester);
  const hasEven = sems.some(isEvenSemester);
  if (hasOdd && !hasEven) return 'ODD';
  if (hasEven && !hasOdd) return 'EVEN';
  return 'NONE';
};

/**
 * Ensures that if legacy data contains both odd and even semesters,
 * only one group is loaded (preventing illegal mixed states).
 */
const sanitizeSemesterGroup = (sems: number[]): number[] => {
  const oddList = sems.filter(isOddSemester);
  const evenList = sems.filter(isEvenSemester);
  if (oddList.length > 0 && evenList.length > 0) {
    // Keep the dominant group or default to odd
    return oddList.length >= evenList.length ? oddList : evenList;
  }
  return sems;
};

export default function SemestersPage() {
  const { department, user } = useAuth();
  // Default to Odd Semesters to ensure an odd/even group restriction is maintained from the start
  const [activeSemesters, setActiveSemesters] = useState<number[]>([1, 3, 5, 7]);
  const [currentScheme, setCurrentScheme] = useState('2022 Scheme (VTU Autonomous)');
  const [initialLoading, setInitialLoading] = useState(true);
  const [loading, setLoading] = useState(false);
  const [savingSem, setSavingSem] = useState<number | null>(null);
  const [savedMsg, setSavedMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [resolvedDocId, setResolvedDocId] = useState<string>('');

  const deptKey = normalizeDepartmentId(department) || (department ? department.trim().toLowerCase() : 'aiml');

  const activeGroup = getActiveGroup(activeSemesters);
  const activeCount = activeSemesters.length;
  const disabledCount = ALL_SEMESTERS.length - activeCount;

  const parseSavedActiveSemesters = (data: any): number[] | null => {
    if (!data) return null;
    if (Array.isArray(data.activeSemesters)) {
      const raw = data.activeSemesters
        .map((n: any) => Number(n))
        .filter((n: number) => Number.isInteger(n) && n >= 1 && n <= 8)
        .sort((a: number, b: number) => a - b);
      return sanitizeSemesterGroup(raw);
    }
    if (data.semestersStatus && typeof data.semestersStatus === 'object') {
      const raw = ALL_SEMESTERS.filter((s) => {
        const st = String(data.semestersStatus[s] || data.semestersStatus[String(s)] || '').toUpperCase();
        return st === 'ACTIVE';
      });
      return sanitizeSemesterGroup(raw);
    }
    return null;
  };

  const loadSemesterConfiguration = useCallback(async () => {
    setInitialLoading(true);
    setErrorMsg(null);
    try {
      const targetId = deptKey || 'global';
      const directRef = doc(db, 'semesters_config', targetId);
      const directSnap = await getDoc(directRef);

      let matchedId = targetId;
      let matchedData: any = directSnap.exists() ? directSnap.data() : null;

      if (!matchedData) {
        const allConfigSnap = await getDocs(collection(db, 'semesters_config'));
        for (const d of allConfigSnap.docs) {
          const dData = d.data();
          const dDept = normalizeDepartmentId(dData.department || d.id) || String(dData.department || d.id).trim().toLowerCase();
          if (dDept === targetId) {
            matchedId = d.id;
            matchedData = dData;
            break;
          }
        }
        if (!matchedData && allConfigSnap.size === 1) {
          const singleDoc = allConfigSnap.docs[0];
          matchedId = singleDoc.id;
          matchedData = singleDoc.data();
        }
      }

      setResolvedDocId(matchedId);

      if (matchedData) {
        const parsedSemesters = parseSavedActiveSemesters(matchedData);
        if (parsedSemesters !== null) {
          setActiveSemesters(parsedSemesters);
        }
        if (matchedData.currentScheme && typeof matchedData.currentScheme === 'string') {
          setCurrentScheme(matchedData.currentScheme);
        }
      }
    } catch (e: any) {
      console.error('Error loading semester configuration:', e);
      setErrorMsg('Failed to load saved semester configuration from database.');
    } finally {
      setInitialLoading(false);
    }
  }, [deptKey]);

  useEffect(() => {
    loadSemesterConfiguration();
  }, [loadSemesterConfiguration]);

  const persistSemestersToFirestore = async (
    nextActiveSemesters: number[],
    schemeToSave: string
  ) => {
    // Validation guard: strictly prevent invalid combinations (both odd and even active)
    const hasOdd = nextActiveSemesters.some(isOddSemester);
    const hasEven = nextActiveSemesters.some(isEvenSemester);
    if (hasOdd && hasEven) {
      throw new Error('Invalid combination: Odd and even semesters cannot be active at the same time.');
    }

    const targetDocId = resolvedDocId || deptKey || 'global';
    const semestersStatus: Record<string, 'ACTIVE' | 'DISABLED'> = {};
    for (const s of ALL_SEMESTERS) {
      semestersStatus[String(s)] = nextActiveSemesters.includes(s) ? 'ACTIVE' : 'DISABLED';
    }

    await setDoc(
      doc(db, 'semesters_config', targetDocId),
      {
        department: deptKey || 'global',
        activeSemesters: nextActiveSemesters,
        semestersStatus,
        activeGroup: getActiveGroup(nextActiveSemesters),
        currentScheme: schemeToSave.trim() || '2022 Scheme (VTU Autonomous)',
        updatedBy: user?.email || null,
        updatedAt: serverTimestamp(),
      },
      { merge: true }
    );

    // Also synchronize individual semester records for this department in 'semesters' collection
    const semSnap = await getDocs(collection(db, 'semesters'));
    if (!semSnap.empty) {
      const batch = writeBatch(db);
      let hasUpdates = false;
      semSnap.docs.forEach((semDoc) => {
        const sData = semDoc.data();
        const sDept = normalizeDepartmentId(sData.department) || String(sData.department || '').trim().toLowerCase();
        const semNum = Number(sData.number || sData.semester);
        if ((!sDept || sDept === deptKey) && semNum >= 1 && semNum <= 8) {
          const newStatus = nextActiveSemesters.includes(semNum) ? 'ACTIVE' : 'DISABLED';
          if (sData.status !== newStatus) {
            batch.set(
              doc(db, 'semesters', semDoc.id),
              {
                status: newStatus,
                updatedBy: user?.email || sData.updatedBy || null,
                updatedAt: serverTimestamp(),
              },
              { merge: true }
            );
            hasUpdates = true;
          }
        }
      });
      if (hasUpdates) {
        await batch.commit();
      }
    }
  };

  const handleToggleSemester = async (sem: number) => {
    if (loading || savingSem !== null) return;
    setSavedMsg(null);
    setErrorMsg(null);

    const isCurrentlyActive = activeSemesters.includes(sem);

    if (isCurrentlyActive) {
      // Deactivating this semester
      const nextActiveSemesters = activeSemesters.filter((s) => s !== sem);
      const previousSemesters = activeSemesters;
      setActiveSemesters(nextActiveSemesters);
      setSavingSem(sem);

      try {
        await persistSemestersToFirestore(nextActiveSemesters, currentScheme);
        setSavedMsg(`Semester ${sem} is now DISABLED. Saved to database.`);
      } catch (e: any) {
        console.error('Error updating semester status:', e);
        setActiveSemesters(previousSemesters);
        setErrorMsg(e?.message || `Failed to update Semester ${sem} status in database.`);
      } finally {
        setSavingSem(null);
      }
    } else {
      // Activating this semester
      const semIsOdd = isOddSemester(sem);

      // Block if opposite group is currently active
      if (activeGroup === 'ODD' && !semIsOdd) {
        setErrorMsg(
          `Cannot select Semester ${sem} (Even). All even semesters are disabled because an Odd semester is currently active.`
        );
        return;
      }
      if (activeGroup === 'EVEN' && semIsOdd) {
        setErrorMsg(
          `Cannot select Semester ${sem} (Odd). All odd semesters are disabled because an Even semester is currently active.`
        );
        return;
      }

      const nextActiveSemesters = [...activeSemesters, sem].sort((a, b) => a - b);
      const previousSemesters = activeSemesters;
      setActiveSemesters(nextActiveSemesters);
      setSavingSem(sem);

      try {
        await persistSemestersToFirestore(nextActiveSemesters, currentScheme);
        setSavedMsg(`Semester ${sem} is now ACTIVE. Saved to database.`);
      } catch (e: any) {
        console.error('Error activating semester:', e);
        setActiveSemesters(previousSemesters);
        setErrorMsg(e?.message || `Failed to update Semester ${sem} status in database.`);
      } finally {
        setSavingSem(null);
      }
    }
  };

  const handleSelectGroupPreset = async (targetGroup: 'ODD' | 'EVEN' | 'CLEAR') => {
    if (loading || savingSem !== null) return;
    setSavedMsg(null);
    setErrorMsg(null);

    let nextSemesters: number[] = [];
    if (targetGroup === 'ODD') {
      nextSemesters = [...ODD_SEMESTERS];
    } else if (targetGroup === 'EVEN') {
      nextSemesters = [...EVEN_SEMESTERS];
    } else {
      nextSemesters = [];
    }

    const previousSemesters = activeSemesters;
    setActiveSemesters(nextSemesters);
    setLoading(true);

    try {
      await persistSemestersToFirestore(nextSemesters, currentScheme);
      if (targetGroup === 'ODD') {
        setSavedMsg('Odd Semesters (1, 3, 5, 7) activated. All even semesters disabled.');
      } else if (targetGroup === 'EVEN') {
        setSavedMsg('Even Semesters (2, 4, 6, 8) activated. All odd semesters disabled.');
      } else {
        setSavedMsg('Selection cleared. You can now select any Odd or Even semester.');
      }
    } catch (e: any) {
      console.error('Error updating semester group:', e);
      setActiveSemesters(previousSemesters);
      setErrorMsg(e?.message || 'Failed to save semester group selection to database.');
    } finally {
      setLoading(false);
    }
  };

  const handleSaveConfiguration = async () => {
    if (loading || savingSem !== null) return;
    setLoading(true);
    setSavedMsg(null);
    setErrorMsg(null);

    const hasOdd = activeSemesters.some(isOddSemester);
    const hasEven = activeSemesters.some(isEvenSemester);

    if (hasOdd && hasEven) {
      setErrorMsg('Invalid combination: Odd and even semesters cannot be active at the same time.');
      setLoading(false);
      return;
    }

    try {
      await persistSemestersToFirestore(activeSemesters, currentScheme);
      setSavedMsg('Semester configuration successfully saved to database.');
    } catch (e: any) {
      console.error('Error saving semesters:', e);
      setErrorMsg(e?.message || 'Failed to save semester configuration to database.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="space-y-6 max-w-4xl mx-auto">
      <div>
        <h1 className="font-display text-2xl font-extrabold text-[#14243A]">
          Semesters & Academic Schemes
        </h1>
        <p className="text-xs text-[#667085] mt-1">
          Configure active semester structures and VTU autonomous academic regulation schemes for{' '}
          <span className="font-bold text-[#14243A]">
            {getDepartmentName(department || deptKey)} ({getDepartmentCode(department || deptKey)})
          </span>
          .
        </p>
      </div>

      {errorMsg && (
        <div className="flex items-center gap-2 rounded-xl border border-red-200 bg-red-50 p-4 text-xs font-bold text-red-800">
          <AlertCircle className="h-4 w-4 shrink-0 text-red-600" />
          <span>{errorMsg}</span>
        </div>
      )}

      {savedMsg && (
        <div className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-xs font-bold text-emerald-800">
          <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
          <span>{savedMsg}</span>
        </div>
      )}

      <div className="rounded-3xl border border-slate-200/90 bg-white p-6 sm:p-8 shadow-xs space-y-6">
        <h2 className="font-display text-base font-bold text-[#14243A] border-b border-slate-100 pb-3">
          Autonomous Regulation Scheme
        </h2>

        <div>
          <label className="block text-xs font-bold text-[#14243A] mb-1">Current Academic Scheme</label>
          <input
            type="text"
            value={currentScheme}
            onChange={(e) => setCurrentScheme(e.target.value)}
            className="w-full sm:w-96 rounded-xl border border-slate-200 bg-slate-50 p-2.5 text-xs text-[#14243A] focus:border-[#635BDB]"
          />
        </div>

        {/* Semester Selection Header and Counter */}
        <div className="border-b border-slate-100 pb-3 pt-2">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
            <div>
              <h2 className="font-display text-base font-bold text-[#14243A]">
                Active Engineering Semesters
              </h2>
              <p className="text-[11px] text-[#667085] mt-0.5">
                Odd/Even Semester Rule: Only one group (Odd or Even) can be active at a time.
              </p>
            </div>
            <div className="flex items-center gap-2">
              <span className="inline-flex items-center gap-1 rounded-lg bg-emerald-50 border border-emerald-200 px-2.5 py-1 text-xs font-extrabold text-emerald-700">
                <span className="h-2 w-2 rounded-full bg-emerald-500"></span>
                {activeCount} ACTIVE
              </span>
              <span className="inline-flex items-center gap-1 rounded-lg bg-slate-100 border border-slate-200 px-2.5 py-1 text-xs font-bold text-slate-600">
                <span className="h-2 w-2 rounded-full bg-slate-400"></span>
                {disabledCount} DISABLED
              </span>
            </div>
          </div>

          {/* Group Status Banner */}
          <div className="mt-3 p-3 rounded-xl bg-slate-50 border border-slate-200/80 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 text-xs">
            <div className="flex items-center gap-2">
              <Layers className="h-4 w-4 text-[#635BDB]" />
              <span className="font-bold text-[#14243A]">
                Current Active Group:{' '}
                {activeGroup === 'ODD' && (
                  <span className="text-[#635BDB]">ODD SEMESTERS (1, 3, 5, 7) — Even semesters disabled</span>
                )}
                {activeGroup === 'EVEN' && (
                  <span className="text-[#635BDB]">EVEN SEMESTERS (2, 4, 6, 8) — Odd semesters disabled</span>
                )}
                {activeGroup === 'NONE' && (
                  <span className="text-slate-500 font-medium">None active — Select any Odd or Even semester below</span>
                )}
              </span>
            </div>

            {/* Quick group preset selectors */}
            <div className="flex items-center gap-1.5 flex-wrap">
              <button
                type="button"
                onClick={() => handleSelectGroupPreset('ODD')}
                disabled={loading || savingSem !== null}
                className={`px-2.5 py-1 text-[11px] font-bold rounded-lg border transition cursor-pointer disabled:opacity-50 ${
                  activeGroup === 'ODD' && activeSemesters.length === 4
                    ? 'bg-[#635BDB] text-white border-[#635BDB]'
                    : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                }`}
              >
                Odd Group (1, 3, 5, 7)
              </button>
              <button
                type="button"
                onClick={() => handleSelectGroupPreset('EVEN')}
                disabled={loading || savingSem !== null}
                className={`px-2.5 py-1 text-[11px] font-bold rounded-lg border transition cursor-pointer disabled:opacity-50 ${
                  activeGroup === 'EVEN' && activeSemesters.length === 4
                    ? 'bg-[#635BDB] text-white border-[#635BDB]'
                    : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                }`}
              >
                Even Group (2, 4, 6, 8)
              </button>
              <button
                type="button"
                onClick={() => handleSelectGroupPreset('CLEAR')}
                disabled={loading || savingSem !== null || activeSemesters.length === 0}
                className="px-2 py-1 text-[11px] font-bold rounded-lg border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 transition cursor-pointer disabled:opacity-40 inline-flex items-center gap-1"
                title="Clear all active semesters to switch group"
              >
                <RotateCcw className="h-3 w-3" />
                <span>Clear</span>
              </button>
            </div>
          </div>
        </div>

        {initialLoading ? (
          <div className="flex items-center justify-center py-8 gap-2 text-xs font-bold text-[#667085]">
            <Loader2 className="h-4 w-4 animate-spin text-[#635BDB]" />
            <span>Loading saved semester configuration...</span>
          </div>
        ) : (
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            {ALL_SEMESTERS.map((sem) => {
              const isActive = activeSemesters.includes(sem);
              const isUpdatingThis = savingSem === sem;
              const semIsOdd = isOddSemester(sem);

              // If an odd semester is selected, all even semesters are locked/disabled
              // If an even semester is selected, all odd semesters are locked/disabled
              const isLockedByOppositeGroup =
                (activeGroup === 'ODD' && !semIsOdd) ||
                (activeGroup === 'EVEN' && semIsOdd);

              return (
                <button
                  key={sem}
                  type="button"
                  disabled={loading || savingSem !== null || isLockedByOppositeGroup}
                  onClick={() => handleToggleSemester(sem)}
                  className={`p-4 rounded-2xl border text-center transition relative ${
                    isLockedByOppositeGroup
                      ? 'border-slate-200 bg-slate-100/70 text-slate-400 cursor-not-allowed opacity-60'
                      : isActive
                      ? 'border-[#635BDB] bg-white ring-2 ring-[#635BDB]/30 shadow-xs cursor-pointer hover:border-[#635BDB]/80'
                      : 'border-slate-200 bg-slate-50 text-slate-600 cursor-pointer hover:bg-slate-100'
                  }`}
                >
                  <div className="flex items-center justify-between mb-1">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-[#667085]">
                      {semIsOdd ? 'Odd Sem' : 'Even Sem'}
                    </span>
                    {isLockedByOppositeGroup && (
                      <span title="Disabled because opposite group is active" className="text-slate-400">
                        <Lock className="h-3 w-3" />
                      </span>
                    )}
                  </div>

                  <span className="block font-display text-base font-extrabold text-[#14243A]">
                    Semester {sem}
                  </span>

                  <div className="mt-2 flex items-center justify-center">
                    {isUpdatingThis ? (
                      <span className="inline-flex items-center gap-1 rounded bg-indigo-50 border border-indigo-200 px-2 py-0.5 text-[10px] font-bold text-indigo-700">
                        <Loader2 className="h-2.5 w-2.5 animate-spin" />
                        SAVING...
                      </span>
                    ) : isActive ? (
                      <span className="inline-flex items-center gap-1 rounded bg-emerald-50 border border-emerald-200 px-2.5 py-0.5 text-[10px] font-extrabold text-emerald-700">
                        <span className="h-1.5 w-1.5 rounded-full bg-emerald-500"></span>
                        ACTIVE
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 rounded bg-slate-100 border border-slate-200 px-2.5 py-0.5 text-[10px] font-bold text-slate-500">
                        <span className="h-1.5 w-1.5 rounded-full bg-slate-400"></span>
                        DISABLED
                      </span>
                    )}
                  </div>
                </button>
              );
            })}
          </div>
        )}

        <div className="pt-4 flex flex-col sm:flex-row items-center justify-between border-t border-slate-100 gap-3">
          <p className="text-[11px] text-[#667085]">
            Click on any available semester to toggle. To switch between Odd and Even schemes, clear the current selection or click a group preset.
          </p>
          <button
            type="button"
            onClick={handleSaveConfiguration}
            disabled={loading || initialLoading || savingSem !== null}
            className="w-full sm:w-auto rounded-xl bg-[#14243A] px-6 py-2.5 text-xs font-bold text-white hover:bg-[#1f334f] transition cursor-pointer disabled:opacity-60"
          >
            {loading ? 'Saving...' : 'Save Semester Configuration'}
          </button>
        </div>
      </div>
    </div>
  );
}
