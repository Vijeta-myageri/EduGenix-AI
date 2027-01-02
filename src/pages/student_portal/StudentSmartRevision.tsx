import React, { useState, useEffect, useMemo, useRef } from 'react';
import { useSearchParams } from 'react-router-dom';
import { collection, addDoc, doc, setDoc, onSnapshot, serverTimestamp } from 'firebase/firestore';
import { db } from '../../lib/firebase';
import { useAuth } from '../../context/AuthContext';
import {
  useStudentAcademicData,
  getUnitSyllabus,
} from '../../lib/useStudentAcademicData';
import {
  SmartRevisionData,
  exportSmartRevisionToPdf,
  exportSmartRevisionToWord,
  sanitizeRevisionForFirestore,
  hydrateRevisionFromFirestore,
  normalizeTableRows,
} from '../../lib/studentExportUtils';
import {
  Zap,
  Sparkles,
  FileDown,
  FileText,
  Loader2,
  AlertCircle,
  CheckCircle2,
  BookOpen,
  Award,
  Layers,
  XCircle,
  RotateCcw,
} from 'lucide-react';

function isValidSmartRevision(rev: any): rev is SmartRevisionData {
  if (!rev || !rev.quickSummary) return false;
  const firstTerm = String(rev.importantDefinitions?.[0]?.term || '').toLowerCase();
  if (
    firstTerm.includes('basaveshwar engineering college') ||
    firstTerm.includes('b.v.v.s') ||
    firstTerm.includes('bagalkot')
  ) {
    return false;
  }
  return true;
}

export default function StudentSmartRevision() {
  const { user, studentProfile } = useAuth();
  const { subjects, getSyllabusForSubject, loading, syllabusFetchMs } = useStudentAcademicData(
    studentProfile,
    user?.uid
  );
  const [searchParams] = useSearchParams();

  const [selectedSubjectCode, setSelectedSubjectCode] = useState<string>('');
  const [selectedUnitNumber, setSelectedUnitNumber] = useState<number>(1);
  const [generating, setGenerating] = useState(false);
  const [loadingStage, setLoadingStage] = useState<string>('Preparing syllabus...');
  const [lastGenDurationMs, setLastGenDurationMs] = useState<number | null>(null);
  const [stageTimings, setStageTimings] = useState<{
    syllabusMs: number;
    geminiApiMs: number;
    dbMs: number;
    renderMs: number;
    totalMs: number;
    cached?: boolean;
  } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [currentRevision, setCurrentRevision] = useState<SmartRevisionData | null>(null);
  const [savedRevisions, setSavedRevisions] = useState<any[]>([]);
  const abortControllerRef = useRef<AbortController | null>(null);
  const inFlightRef = useRef<boolean>(false);

  useEffect(() => {
    const qSub = searchParams.get('subject');
    const qUnit = searchParams.get('unit');
    if (qSub) setSelectedSubjectCode(qSub);
    if (qUnit && Number(qUnit) >= 1 && Number(qUnit) <= 4) {
      setSelectedUnitNumber(Number(qUnit));
    }
  }, [searchParams]);

  useEffect(() => {
    if (!selectedSubjectCode && subjects.length > 0) {
      setSelectedSubjectCode(subjects[0].code);
    } else if (
      selectedSubjectCode &&
      subjects.length > 0 &&
      !subjects.some(
        (s: any) =>
          String(s.code || '').trim().toUpperCase() ===
          String(selectedSubjectCode).trim().toUpperCase()
      )
    ) {
      setSelectedSubjectCode(subjects[0].code);
    }
  }, [subjects, selectedSubjectCode]);

  // Listen to student's saved smart revision sheets in Firestore
  useEffect(() => {
    if (!studentProfile?.usn) return;
    const studentUsn = studentProfile.usn.trim().toUpperCase();
    const unsub = onSnapshot(
      collection(db, 'student_smart_revision'),
      (snap) => {
        const list = snap.docs
          .map((d) => {
            const raw = d.data();
            const hydrated = hydrateRevisionFromFirestore(raw.revisionData);
            return {
              id: d.id,
              ...raw,
              revisionData: hydrated,
            };
          })
          .filter(
            (r: any) =>
              String(r.studentUsn || '').trim().toUpperCase() === studentUsn &&
              isValidSmartRevision(r.revisionData)
          )
          .sort((a: any, b: any) => (b.createdAt?.seconds || 0) - (a.createdAt?.seconds || 0));
        setSavedRevisions(list);
      },
      (err) => console.warn('Smart revision listener notice:', err)
    );
    return () => unsub();
  }, [studentProfile?.usn]);

  const selectedSubject = useMemo(
    () =>
      subjects.find(
        (s: any) =>
          String(s.code || '').trim().toUpperCase() ===
          String(selectedSubjectCode || '').trim().toUpperCase()
      ) || null,
    [subjects, selectedSubjectCode]
  );

  // Exact same syllabus lookup used by My Subjects and Notes
  const selectedSyllabus = useMemo(
    () => (selectedSubjectCode ? getSyllabusForSubject(selectedSubjectCode) : null),
    [selectedSubjectCode, getSyllabusForSubject]
  );

  const selectedUnitSyllabus = useMemo(
    () => getUnitSyllabus(selectedSyllabus, selectedUnitNumber),
    [selectedSyllabus, selectedUnitNumber]
  );

  // Restore saved revision sheet when subject/unit changes
  useEffect(() => {
    setError(null);
    setLastGenDurationMs(null);
    setStageTimings(null);
    const existing = savedRevisions.find(
      (r: any) =>
        String(r.subjectCode || '').trim().toUpperCase() ===
          String(selectedSubjectCode || '').trim().toUpperCase() &&
        Number(r.unitNumber) === Number(selectedUnitNumber)
    );
    if (existing && isValidSmartRevision(existing.revisionData)) {
      setCurrentRevision(existing.revisionData);
    } else {
      setCurrentRevision(null);
    }
  }, [selectedSubjectCode, selectedUnitNumber, savedRevisions]);

  const handleCancelGeneration = () => {
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
      abortControllerRef.current = null;
    }
    inFlightRef.current = false;
    setGenerating(false);
    setLoadingStage('');
  };

  const handleGenerateRevision = async (forceRegenerate = false) => {
    // Synchronous guard to prevent duplicate requests on multiple clicks
    if (inFlightRef.current || generating) return;
    setError(null);
    if (!selectedSubject) {
      setError('Please select an enrolled subject.');
      return;
    }

    const syllabusStart = performance.now();
    const unitTopicsText = String(
      selectedUnitSyllabus?.topics || selectedUnitSyllabus?.content || ''
    ).trim();
    const unitTitleText = String(selectedUnitSyllabus?.title || '').trim();
    const syllabusPrepMs = Math.max(0, Math.round(performance.now() - syllabusStart));

    if (!selectedUnitSyllabus || (!unitTopicsText && !unitTitleText)) {
      setError(
        `Syllabus topics for ${selectedSubject.name} (${selectedSubject.code}) — Unit ${selectedUnitNumber} have not been uploaded by faculty yet. Smart Revision requires official uploaded syllabus content.`
      );
      return;
    }

    // Reuse cached Firestore revision if syllabus matches and not forcing regeneration
    const existingRecord = savedRevisions.find(
      (r: any) =>
        String(r.subjectCode || '').trim().toUpperCase() ===
          String(selectedSubject.code || '').trim().toUpperCase() &&
        Number(r.unitNumber) === Number(selectedUnitNumber)
    );
    if (
      !forceRegenerate &&
      existingRecord &&
      isValidSmartRevision(existingRecord.revisionData) &&
      (!existingRecord.syllabusTopics || existingRecord.syllabusTopics === unitTopicsText)
    ) {
      const renderStart = performance.now();
      setCurrentRevision(existingRecord.revisionData);
      requestAnimationFrame(() => {
        const renderMs = Math.max(1, Math.round(performance.now() - renderStart));
        setLastGenDurationMs(renderMs);
        setStageTimings({
          syllabusMs: syllabusPrepMs,
          geminiApiMs: 0,
          dbMs: 0,
          renderMs,
          totalMs: syllabusPrepMs + renderMs,
          cached: true,
        });
      });
      return;
    }

    inFlightRef.current = true;
    const controller = new AbortController();
    abortControllerRef.current = controller;
    const timeoutId = window.setTimeout(() => controller.abort(), 30000);
    const reqStart = performance.now();

    setGenerating(true);
    setLoadingStage('Preparing syllabus...');
    const stageTimer = window.setTimeout(() => {
      setLoadingStage('Preparing notes...');
    }, 250);

    try {
      const apiStart = performance.now();
      const response = await fetch('/api/student/smart-revision', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({
          subjectCode: selectedSubject.code,
          subjectName: selectedSubject.name,
          department: studentProfile?.department || '',
          semester: studentProfile?.semester || 1,
          unitNumber: selectedUnitNumber,
          unitTitle: unitTitleText || `Unit ${selectedUnitNumber}`,
          unitHours: selectedUnitSyllabus.hours || '',
          unitTopics: unitTopicsText || unitTitleText,
          courseOutcomes: selectedSyllabus?.courseOutcomes || [],
          forceRegenerate,
        }),
      });

      setLoadingStage('Finalizing content...');
      const data = await response.json();
      const networkRoundTripMs = Math.round(performance.now() - apiStart);
      if (!response.ok) {
        throw new Error(data.error || 'Failed to generate Smart Revision sheet.');
      }

      const rawRev = data.revision || data;
      const revPayload = hydrateRevisionFromFirestore(rawRev);
      if (!revPayload || !revPayload.quickSummary) {
        throw new Error('Could not generate Smart Revision sheet from the selected unit syllabus.');
      }

      const renderStart = performance.now();
      setCurrentRevision(revPayload);
      const totalElapsed = Math.round(performance.now() - reqStart);
      setLastGenDurationMs(totalElapsed);

      // Immediately release loading spinner before background Firestore persistence
      window.clearTimeout(timeoutId);
      window.clearTimeout(stageTimer);
      abortControllerRef.current = null;
      inFlightRef.current = false;
      setGenerating(false);
      setLoadingStage('');

      const serverGeminiMs =
        typeof data.timings?.geminiApiMs === 'number'
          ? data.timings.geminiApiMs
          : networkRoundTripMs;

      requestAnimationFrame(() => {
        const renderMs = Math.max(1, Math.round(performance.now() - renderStart));
        setStageTimings({
          syllabusMs: syllabusPrepMs || syllabusFetchMs || 0,
          geminiApiMs: serverGeminiMs,
          dbMs: 0,
          renderMs,
          totalMs: totalElapsed + renderMs,
          cached: Boolean(data.timings?.cached),
        });

        // Save sanitized payload to Firestore asynchronously in background without blocking UI
        if (studentProfile) {
          const dbStart = performance.now();
          const firestoreSafeRev = sanitizeRevisionForFirestore(revPayload);
          const docPayload = {
            studentUsn: studentProfile.usn,
            studentUid: user?.uid || null,
            department: studentProfile.department,
            semester: studentProfile.semester,
            subjectCode: selectedSubject.code,
            subjectName: selectedSubject.name,
            unitNumber: selectedUnitNumber,
            unitTitle:
              revPayload.unitTitle || unitTitleText || `Unit ${selectedUnitNumber}`,
            syllabusTopics: unitTopicsText,
            revisionData: firestoreSafeRev,
            createdAt: serverTimestamp(),
          };
          const writePromise = existingRecord?.id
            ? setDoc(doc(db, 'student_smart_revision', existingRecord.id), docPayload, {
                merge: true,
              })
            : addDoc(collection(db, 'student_smart_revision'), docPayload);

          writePromise
            .then(() => {
              const dbWriteMs = Math.round(performance.now() - dbStart);
              setStageTimings((prev) => (prev ? { ...prev, dbMs: dbWriteMs } : prev));
            })
            .catch((persistErr) => {
              console.warn('Smart Revision Firestore persistence notice:', persistErr);
            });
        }
      });
    } catch (err: any) {
      if (err?.name === 'AbortError') {
        setError('Smart Revision generation was canceled or timed out. You can click Retry to generate again.');
      } else {
        console.error('Smart revision generation error:', err);
        setError(err?.message || 'Failed to generate Smart Revision material.');
      }
      window.clearTimeout(timeoutId);
      window.clearTimeout(stageTimer);
      abortControllerRef.current = null;
      inFlightRef.current = false;
      setGenerating(false);
      setLoadingStage('');
    }
  };

  if (!studentProfile) return null;

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="rounded-3xl border border-[#E5EAF0] bg-white p-6 shadow-xs flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <span className="text-[11px] font-extrabold uppercase tracking-wider text-[#268F83]">
            Rapid Exam-Oriented Preparation
          </span>
          <h1 className="font-display text-2xl font-extrabold text-[#14243A] mt-0.5">
            Smart Revision
          </h1>
          <p className="text-xs text-[#667085] mt-1">
            Generate concise, exam-ready revision sheets strictly from your selected subject and unit syllabus — definitions, key points, comparisons, formulas, and high-yield exam topics.
          </p>
        </div>
      </div>

      {/* Selection Bar */}
      <div className="rounded-3xl border border-[#E5EAF0] bg-white p-6 shadow-xs space-y-4">
        {loading ? (
          <p className="text-xs text-[#667085]">Loading enrolled subjects...</p>
        ) : subjects.length === 0 ? (
          <div className="rounded-2xl border border-amber-200 bg-amber-50 p-4 text-xs text-amber-900">
            No subjects are currently assigned to your department ({studentProfile.department}) and semester (Semester {studentProfile.semester}).
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-12 gap-4 items-end">
            <div className="md:col-span-5">
              <label className="block text-xs font-bold text-[#14243A] mb-1.5">
                Select Enrolled Subject (Sem {studentProfile.semester})
              </label>
              <select
                value={selectedSubjectCode}
                onChange={(e) => setSelectedSubjectCode(e.target.value)}
                className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs font-bold text-[#14243A] focus:border-[#3659C9] focus:bg-white focus:outline-none"
              >
                {subjects.map((sub: any) => {
                  const syl = getSyllabusForSubject(sub.code);
                  const uCount = Array.isArray(syl?.units) ? syl.units.length : 0;
                  return (
                    <option key={sub.code} value={sub.code}>
                      {sub.code} — {sub.name} ({uCount > 0 ? `${uCount} Units` : 'No Syllabus'})
                    </option>
                  );
                })}
              </select>
            </div>

            <div className="md:col-span-4">
              <label className="block text-xs font-bold text-[#14243A] mb-1.5">
                Select Unit (Strict Isolation)
              </label>
              <div className="grid grid-cols-4 gap-1.5">
                {[1, 2, 3, 4].map((uNum) => {
                  const unitSyl = getUnitSyllabus(selectedSyllabus, uNum);
                  const hasUnitData = Boolean(unitSyl?.topics);
                  return (
                    <button
                      key={uNum}
                      type="button"
                      onClick={() => setSelectedUnitNumber(uNum)}
                      className={`rounded-xl py-2.5 text-xs font-extrabold border transition cursor-pointer ${
                        selectedUnitNumber === uNum
                          ? 'bg-[#3659C9] text-white border-[#3659C9]'
                          : hasUnitData
                          ? 'bg-slate-50 text-[#14243A] border-slate-200 hover:bg-slate-100'
                          : 'bg-slate-50/50 text-slate-400 border-slate-200'
                      }`}
                    >
                      Unit {uNum}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="md:col-span-3 flex gap-2">
              <button
                type="button"
                disabled={generating || !selectedSubject || !selectedUnitSyllabus?.topics}
                onClick={() => handleGenerateRevision(Boolean(currentRevision))}
                className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-[#3659C9] px-4 py-2.5 text-xs font-extrabold text-white hover:bg-[#2e4ea8] transition disabled:opacity-60 cursor-pointer shadow-xs"
              >
                {generating ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    <span>{loadingStage || 'Preparing notes...'}</span>
                  </>
                ) : (
                  <>
                    <Zap className="h-4 w-4" />
                    <span>
                      {currentRevision ? 'Regenerate Revision' : 'Generate Smart Revision'}
                    </span>
                  </>
                )}
              </button>
              {generating && (
                <button
                  type="button"
                  onClick={handleCancelGeneration}
                  className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-xs font-bold text-slate-700 hover:bg-slate-100 transition cursor-pointer shrink-0"
                >
                  <XCircle className="h-4 w-4 text-red-500" />
                  <span>Cancel</span>
                </button>
              )}
            </div>
          </div>
        )}

        {/* Syllabus Context Bar */}
        {selectedSubject && (
          <div className="rounded-2xl border border-slate-200 bg-slate-50/70 p-4 text-xs space-y-1.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="rounded-lg bg-[#142B45] px-2.5 py-0.5 font-display text-[11px] font-extrabold text-white">
                  UNIT – {selectedUnitNumber}
                </span>
                <span className="font-extrabold text-[#14243A]">
                  {selectedUnitSyllabus?.title || `Unit ${selectedUnitNumber}`}
                </span>
                {selectedUnitSyllabus?.hours && (
                  <span className="rounded-md bg-white border border-slate-200 px-2 py-0.5 font-mono text-[10px] font-bold text-[#3659C9]">
                    {selectedUnitSyllabus.hours}
                  </span>
                )}
              </div>
              {selectedUnitSyllabus?.topics ? (
                <span className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-700">
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  Official Uploaded Syllabus Synced
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 text-[11px] font-bold text-amber-700">
                  <AlertCircle className="h-3.5 w-3.5" />
                  Syllabus Not Uploaded Yet
                </span>
              )}
            </div>
            <p className="text-[#344054] leading-relaxed">
              {selectedUnitSyllabus?.topics ||
                `No syllabus topics have been uploaded in Firestore for ${selectedSubject.code} Unit ${selectedUnitNumber} yet.`}
            </p>
          </div>
        )}

        {generating && (
          <div className="flex items-center justify-between gap-3 rounded-2xl border border-blue-200 bg-blue-50/70 p-4 text-xs text-blue-950">
            <div className="flex items-center gap-3">
              <Loader2 className="h-5 w-5 animate-spin text-[#3659C9] shrink-0" />
              <div>
                <p className="font-bold">{loadingStage || 'Preparing notes...'}</p>
                <p className="text-[11px] text-blue-800 mt-0.5">
                  Synthesizing Smart Revision sheet strictly from Unit {selectedUnitNumber} syllabus of {selectedSubject?.code}.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={handleCancelGeneration}
              className="rounded-lg border border-blue-200 bg-white px-3 py-1.5 text-[11px] font-bold text-slate-700 hover:bg-slate-50 cursor-pointer"
            >
              Cancel
            </button>
          </div>
        )}

        {error && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-red-200 bg-red-50 p-4 text-xs font-bold text-red-700">
            <div className="flex items-start gap-2.5">
              <AlertCircle className="h-4 w-4 shrink-0 text-red-600 mt-0.5" />
              <span>{error}</span>
            </div>
            <button
              type="button"
              onClick={() => handleGenerateRevision(true)}
              className="inline-flex items-center gap-1.5 rounded-xl bg-red-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-red-700 transition cursor-pointer shrink-0"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span>Retry</span>
            </button>
          </div>
        )}
      </div>

      {/* Rendered Smart Revision Sheet */}
      {currentRevision && selectedSubject && (
        <div className="rounded-3xl border border-[#E5EAF0] bg-white p-6 sm:p-8 shadow-xs space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 border-b border-slate-200 pb-4">
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center gap-1.5 rounded-lg bg-teal-50 px-2.5 py-1 text-[11px] font-extrabold text-[#268F83]">
                  EXAM-ORIENTED SMART REVISION — UNIT {currentRevision.unitNumber}
                </span>
                {stageTimings && (
                  <span
                    title={`Syllabus: ${stageTimings.syllabusMs}ms | Gemini API: ${stageTimings.geminiApiMs}ms | DB (async): ${stageTimings.dbMs}ms | Render: ${stageTimings.renderMs}ms`}
                    className="inline-flex items-center gap-1 rounded-lg bg-emerald-50 border border-emerald-200 px-2.5 py-1 font-mono text-[10px] font-bold text-emerald-700"
                  >
                    {stageTimings.cached ? 'Cached' : 'Ready'} in{' '}
                    {(stageTimings.totalMs / 1000).toFixed(2)}s (Syllabus:{' '}
                    {stageTimings.syllabusMs}ms · AI: {stageTimings.geminiApiMs}ms · Render:{' '}
                    {stageTimings.renderMs}ms
                    {stageTimings.dbMs > 0 ? ` · DB: ${stageTimings.dbMs}ms` : ''})
                  </span>
                )}
              </div>
              <h2 className="font-display text-xl font-extrabold text-[#14243A] mt-1.5">
                {selectedSubject.name} ({selectedSubject.code}) —{' '}
                {currentRevision.unitTitle || selectedUnitSyllabus?.title || `Unit ${currentRevision.unitNumber}`}
              </h2>
            </div>

            {/* Download PDF & Word (.docx) */}
            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                onClick={() =>
                  exportSmartRevisionToPdf({
                    subjectCode: selectedSubject.code,
                    subjectName: selectedSubject.name,
                    department: studentProfile.department,
                    semester: studentProfile.semester,
                    revision: currentRevision,
                  })
                }
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#142B45] px-4 py-2.5 text-xs font-extrabold text-white hover:bg-[#1e3d60] transition cursor-pointer shadow-xs"
              >
                <FileDown className="h-4 w-4" />
                <span>Download PDF</span>
              </button>

              <button
                type="button"
                onClick={() =>
                  exportSmartRevisionToWord({
                    subjectCode: selectedSubject.code,
                    subjectName: selectedSubject.name,
                    department: studentProfile.department,
                    semester: studentProfile.semester,
                    revision: currentRevision,
                  })
                }
                className="inline-flex items-center gap-1.5 rounded-xl border border-[#3659C9] bg-blue-50/70 px-4 py-2.5 text-xs font-extrabold text-[#3659C9] hover:bg-blue-100/80 transition cursor-pointer"
              >
                <FileText className="h-4 w-4" />
                <span>Download Word (.docx)</span>
              </button>
            </div>
          </div>

          {/* 1. Quick Revision Summary */}
          {currentRevision.quickSummary && (
            <div className="rounded-2xl border border-blue-200 bg-blue-50/40 p-5">
              <h3 className="font-display text-sm font-extrabold text-[#14243A] mb-1.5 flex items-center gap-2">
                <Sparkles className="h-4 w-4 text-[#3659C9]" />
                <span>1. Quick Revision Summary</span>
              </h3>
              <p className="text-xs text-[#202C3C] leading-relaxed">
                {currentRevision.quickSummary}
              </p>
            </div>
          )}

          {/* 2. Important Definitions */}
          {Array.isArray(currentRevision.importantDefinitions) &&
            currentRevision.importantDefinitions.length > 0 && (
              <div className="space-y-3">
                <h3 className="font-display text-base font-extrabold text-[#14243A] flex items-center gap-2">
                  <BookOpen className="h-4 w-4 text-[#268F83]" />
                  <span>2. Important Definitions</span>
                </h3>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  {currentRevision.importantDefinitions.map((def, idx) => (
                    <div
                      key={idx}
                      className="rounded-2xl border border-slate-200 bg-slate-50/60 p-4"
                    >
                      <p className="font-display text-xs font-extrabold text-[#3659C9]">
                        {def.term}
                      </p>
                      <p className="text-xs text-[#202C3C] mt-1 leading-relaxed">
                        {def.definition}
                      </p>
                    </div>
                  ))}
                </div>
              </div>
            )}

          {/* 3. Main Concepts & Key Points */}
          {Array.isArray(currentRevision.coreConcepts) &&
            currentRevision.coreConcepts.length > 0 && (
              <div className="space-y-3">
                <h3 className="font-display text-base font-extrabold text-[#14243A] flex items-center gap-2">
                  <Layers className="h-4 w-4 text-[#3659C9]" />
                  <span>3. Main Concepts & Key Points</span>
                </h3>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {currentRevision.coreConcepts.map((cc, idx) => (
                    <div
                      key={idx}
                      className="rounded-2xl border border-slate-200 bg-white p-4 space-y-2 shadow-2xs"
                    >
                      <h4 className="font-display text-xs font-extrabold text-[#14243A]">
                        {cc.concept}
                      </h4>
                      <ul className="space-y-1 pl-4 list-disc text-xs text-[#344054]">
                        {(cc.keyPoints || []).map((kp, kIdx) => (
                          <li key={kIdx} className="leading-relaxed">
                            {kp}
                          </li>
                        ))}
                      </ul>
                    </div>
                  ))}
                </div>
              </div>
            )}

          {/* 4. Important Differences & Comparisons */}
          {Array.isArray(currentRevision.importantDifferences) &&
            currentRevision.importantDifferences.length > 0 && (
              <div className="space-y-4">
                <h3 className="font-display text-base font-extrabold text-[#14243A]">
                  4. Important Differences & Comparisons
                </h3>
                {currentRevision.importantDifferences.map((diff, idx) => (
                  <div
                    key={idx}
                    className="rounded-2xl border border-slate-200 bg-white p-4 space-y-2.5 overflow-x-auto"
                  >
                    <p className="font-display text-xs font-extrabold text-[#14243A]">
                      {diff.title}
                    </p>
                    {Array.isArray(diff.headers) && diff.headers.length > 0 && (
                      <table className="w-full text-left border-collapse border border-slate-200 text-xs">
                        <thead>
                          <tr className="bg-slate-100 text-[#14243A] font-extrabold">
                            {diff.headers.map((h, hIdx) => (
                              <th key={hIdx} className="border border-slate-200 px-3 py-2">
                                {h}
                              </th>
                            ))}
                          </tr>
                        </thead>
                        <tbody>
                          {normalizeTableRows(diff.rows).map((r, rIdx) => (
                            <tr key={rIdx} className="even:bg-slate-50/60">
                              {diff.headers.map((_, cIdx) => (
                                <td
                                  key={cIdx}
                                  className="border border-slate-200 px-3 py-2 text-[#344054]"
                                >
                                  {r[cIdx] || ''}
                                </td>
                              ))}
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    )}
                  </div>
                ))}
              </div>
            )}

          {/* 5. Formulas & Rules (where applicable) */}
          {Array.isArray(currentRevision.formulasAndRules) &&
            currentRevision.formulasAndRules.length > 0 && (
              <div className="space-y-3">
                <h3 className="font-display text-base font-extrabold text-[#14243A]">
                  5. Key Formulas, Principles & Rules
                </h3>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  {currentRevision.formulasAndRules.map((f, idx) => (
                    <div
                      key={idx}
                      className="rounded-2xl border border-indigo-200 bg-indigo-50/40 p-4 space-y-1"
                    >
                      <p className="text-xs font-extrabold text-indigo-950">{f.name}</p>
                      <p className="font-mono text-xs font-bold text-[#3659C9] bg-white px-2.5 py-1.5 rounded-lg border border-indigo-100">
                        {f.expression}
                      </p>
                      <p className="text-[11px] text-[#475467]">{f.usage}</p>
                    </div>
                  ))}
                </div>
              </div>
            )}

          {/* 6. Frequently Important Exam Topics */}
          {Array.isArray(currentRevision.frequentExamTopics) &&
            currentRevision.frequentExamTopics.length > 0 && (
              <div className="rounded-2xl border border-emerald-200 bg-emerald-50/40 p-5 space-y-3">
                <h3 className="font-display text-sm font-extrabold text-emerald-950 flex items-center gap-2">
                  <Award className="h-4 w-4 text-emerald-700" />
                  <span>6. Frequently Important Examination Topics & Answering Strategy</span>
                </h3>
                <div className="space-y-2.5">
                  {currentRevision.frequentExamTopics.map((ft, idx) => (
                    <div
                      key={idx}
                      className="rounded-xl bg-white border border-emerald-200/80 p-3.5"
                    >
                      <p className="text-xs font-extrabold text-[#14243A]">
                        • {ft.topic}
                      </p>
                      <p className="text-xs text-[#475467] mt-1 leading-relaxed">
                        <span className="font-bold text-emerald-800">Exam Strategy: </span>
                        {ft.examTip}
                      </p>
                    </div>
                  ))}
                </div>
              </div>
            )}
        </div>
      )}
    </div>
  );
}
