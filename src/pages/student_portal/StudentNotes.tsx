import React, { useState, useEffect, useMemo, useRef } from 'react';
import { useSearchParams } from 'react-router-dom';
import { collection, addDoc, doc, setDoc, onSnapshot, serverTimestamp } from 'firebase/firestore';
import { db } from '../../lib/firebase';
import { useAuth } from '../../context/AuthContext';
import {
  useStudentAcademicData,
  resolveUnitNumberFromRecord,
  getUnitSyllabus,
} from '../../lib/useStudentAcademicData';
import {
  GeneratedNotesData,
  exportAINotesToPdf,
  exportAINotesToWord,
  sanitizeNotesForFirestore,
  hydrateNotesFromFirestore,
  normalizeTableRows,
} from '../../lib/studentExportUtils';
import { openOrDownloadDocument } from '../../lib/documentStorage';
import {
  BookOpen,
  Sparkles,
  FileDown,
  FileText,
  Loader2,
  AlertCircle,
  ExternalLink,
  Calendar,
  Layers,
  CheckCircle2,
  FolderOpen,
  XCircle,
  RotateCcw,
  Code2,
  Calculator,
  GitBranch,
  HelpCircle,
  ArrowRight,
  Info,
} from 'lucide-react';

function isValidAcademicNotes(notes: any): notes is GeneratedNotesData {
  if (!notes || !Array.isArray(notes.sections) || notes.sections.length === 0) return false;
  // Reject any stale notes that were accidentally generated from college header text
  const firstHeading = String(notes.sections[0]?.heading || '').toLowerCase();
  if (
    firstHeading.includes('basaveshwar engineering college') ||
    firstHeading.includes('b.v.v.s') ||
    firstHeading.includes('bagalkot')
  ) {
    return false;
  }
  return true;
}

export default function StudentNotes() {
  const { user, studentProfile } = useAuth();
  const { subjects, facultyNotes, getSyllabusForSubject, loading, syllabusFetchMs } =
    useStudentAcademicData(studentProfile, user?.uid);
  const [searchParams] = useSearchParams();

  const [activeTab, setActiveTab] = useState<'AI_NOTES' | 'FACULTY_NOTES'>('AI_NOTES');
  const [selectedSubjectCode, setSelectedSubjectCode] = useState<string>('');
  const [selectedUnitNumber, setSelectedUnitNumber] = useState<number>(1);
  const [facultyUnitFilter, setFacultyUnitFilter] = useState<number | 'ALL'>('ALL');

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
  const [currentNotes, setCurrentNotes] = useState<GeneratedNotesData | null>(null);
  const [savedAiNotes, setSavedAiNotes] = useState<any[]>([]);
  const abortControllerRef = useRef<AbortController | null>(null);
  const inFlightRef = useRef<boolean>(false);

  // Initialize from URL query parameters if provided
  useEffect(() => {
    const qSub = searchParams.get('subject');
    const qUnit = searchParams.get('unit');
    const qTab = searchParams.get('tab');
    if (qSub) setSelectedSubjectCode(qSub);
    if (qUnit && Number(qUnit) >= 1 && Number(qUnit) <= 4) {
      setSelectedUnitNumber(Number(qUnit));
    }
    if (qTab === 'faculty') {
      setActiveTab('FACULTY_NOTES');
    }
  }, [searchParams]);

  // Default subject selection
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

  // Listen to student's saved AI notes in Firestore
  useEffect(() => {
    if (!studentProfile?.usn) return;
    const studentUsn = studentProfile.usn.trim().toUpperCase();
    const unsub = onSnapshot(
      collection(db, 'student_ai_notes'),
      (snap) => {
        const list = snap.docs
          .map((d) => {
            const raw = d.data();
            const hydrated = hydrateNotesFromFirestore(raw.notesData);
            return {
              id: d.id,
              ...raw,
              notesData: hydrated,
            };
          })
          .filter(
            (n: any) =>
              String(n.studentUsn || '').trim().toUpperCase() === studentUsn &&
              isValidAcademicNotes(n.notesData)
          )
          .sort((a: any, b: any) => (b.createdAt?.seconds || 0) - (a.createdAt?.seconds || 0));
        setSavedAiNotes(list);
      },
      (err) => console.warn('Saved AI notes listener notice:', err)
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

  // Exact same syllabus lookup used by My Subjects
  const selectedSyllabus = useMemo(
    () => (selectedSubjectCode ? getSyllabusForSubject(selectedSubjectCode) : null),
    [selectedSubjectCode, getSyllabusForSubject]
  );

  const selectedUnitSyllabus = useMemo(
    () => getUnitSyllabus(selectedSyllabus, selectedUnitNumber),
    [selectedSyllabus, selectedUnitNumber]
  );

  // Load previously generated AI notes when subject/unit changes if available
  useEffect(() => {
    setError(null);
    setLastGenDurationMs(null);
    setStageTimings(null);
    const existing = savedAiNotes.find(
      (n: any) =>
        String(n.subjectCode || '').trim().toUpperCase() ===
          String(selectedSubjectCode || '').trim().toUpperCase() &&
        Number(n.unitNumber) === Number(selectedUnitNumber)
    );
    if (existing && isValidAcademicNotes(existing.notesData)) {
      setCurrentNotes(existing.notesData);
    } else {
      setCurrentNotes(null);
    }
  }, [selectedSubjectCode, selectedUnitNumber, savedAiNotes]);

  const handleCancelGeneration = () => {
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
      abortControllerRef.current = null;
    }
    inFlightRef.current = false;
    setGenerating(false);
    setLoadingStage('');
  };

  const handleGenerateNotes = async (forceRegenerate = false) => {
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
        `Syllabus topics for ${selectedSubject.name} (${selectedSubject.code}) — Unit ${selectedUnitNumber} have not been uploaded by faculty yet. AI Notes are generated strictly from official uploaded syllabus content.`
      );
      return;
    }

    // Reuse cached Firestore notes if syllabus matches, has advanced fields, and not forcing regeneration
    const existingRecord = savedAiNotes.find(
      (n: any) =>
        String(n.subjectCode || '').trim().toUpperCase() ===
          String(selectedSubject.code || '').trim().toUpperCase() &&
        Number(n.unitNumber) === Number(selectedUnitNumber)
    );
    const hasAdvancedStructure = Boolean(
      existingRecord?.notesData?.quickSummary || existingRecord?.notesData?.practiceQuestions
    );
    if (
      !forceRegenerate &&
      existingRecord &&
      hasAdvancedStructure &&
      isValidAcademicNotes(existingRecord.notesData) &&
      (!existingRecord.syllabusTopics || existingRecord.syllabusTopics === unitTopicsText)
    ) {
      const renderStart = performance.now();
      setCurrentNotes(existingRecord.notesData);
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
    const timeoutId = window.setTimeout(() => controller.abort(), 35000);
    const reqStart = performance.now();

    setGenerating(true);
    setLoadingStage('Preparing syllabus...');
    const stageTimer = window.setTimeout(() => {
      setLoadingStage('Preparing comprehensive unit notes...');
    }, 250);

    try {
      const apiStart = performance.now();
      const response = await fetch('/api/student/generate-notes', {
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
        throw new Error(data.error || 'Failed to generate study notes from syllabus.');
      }

      const rawNotes = data.notes || data;
      const notesPayload = hydrateNotesFromFirestore(rawNotes);
      if (!notesPayload || !Array.isArray(notesPayload.sections) || notesPayload.sections.length === 0) {
        throw new Error('Could not generate structured sections from the selected unit syllabus.');
      }

      const renderStart = performance.now();
      setCurrentNotes(notesPayload);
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

        // Save sanitized payload to Firestore asynchronously in the background without blocking UI
        if (studentProfile) {
          const dbStart = performance.now();
          const firestoreSafeNotes = sanitizeNotesForFirestore(notesPayload);
          const docPayload = {
            studentUsn: studentProfile.usn,
            studentUid: user?.uid || null,
            department: studentProfile.department,
            semester: studentProfile.semester,
            subjectCode: selectedSubject.code,
            subjectName: selectedSubject.name,
            unitNumber: selectedUnitNumber,
            unitTitle:
              notesPayload.unitTitle || unitTitleText || `Unit ${selectedUnitNumber}`,
            syllabusTopics: unitTopicsText,
            notesData: firestoreSafeNotes,
            createdAt: serverTimestamp(),
          };
          const writePromise = existingRecord?.id
            ? setDoc(doc(db, 'student_ai_notes', existingRecord.id), docPayload, { merge: true })
            : addDoc(collection(db, 'student_ai_notes'), docPayload);

          writePromise
            .then(() => {
              const dbWriteMs = Math.round(performance.now() - dbStart);
              setStageTimings((prev) => (prev ? { ...prev, dbMs: dbWriteMs } : prev));
            })
            .catch((persistErr) => {
              console.warn('AI Notes Firestore persistence notice:', persistErr);
            });
        }
      });
    } catch (err: any) {
      if (err?.name === 'AbortError') {
        setError('Notes generation was canceled or timed out. You can click Retry to generate again.');
      } else {
        console.error('Generate AI notes error:', err);
        setError(err?.message || 'Failed to generate AI study notes.');
      }
      window.clearTimeout(timeoutId);
      window.clearTimeout(stageTimer);
      abortControllerRef.current = null;
      inFlightRef.current = false;
      setGenerating(false);
      setLoadingStage('');
    }
  };

  // Filtered Faculty-Shared Notes for the student's enrolled subjects
  const filteredFacultyNotes = useMemo(() => {
    return facultyNotes.filter((n: any) => {
      const matchesSubject =
        !selectedSubjectCode ||
        String(n.subjectCode || '').trim().toUpperCase() ===
          String(selectedSubjectCode || '').trim().toUpperCase();
      if (!matchesSubject) return false;
      if (facultyUnitFilter === 'ALL') return true;
      const uNum = resolveUnitNumberFromRecord(n);
      return uNum === facultyUnitFilter;
    });
  }, [facultyNotes, selectedSubjectCode, facultyUnitFilter]);

  if (!studentProfile) return null;

  return (
    <div className="space-y-6">
      {/* Header & Section Switcher */}
      <div className="rounded-3xl border border-[#E5EAF0] bg-white p-6 shadow-xs flex flex-col md:flex-row md:items-center md:justify-between gap-4">
        <div>
          <span className="text-[11px] font-extrabold uppercase tracking-wider text-[#268F83]">
            Academic Study Material & Resources
          </span>
          <h1 className="font-display text-2xl font-extrabold text-[#14243A] mt-0.5">
            Notes
          </h1>
          <p className="text-xs text-[#667085] mt-1">
            Access syllabus-grounded AI-Generated Study Notes or view and download Faculty-Shared Notes.
          </p>
        </div>

        {/* Two Clearly Separate Section Tabs */}
        <div className="inline-flex rounded-2xl bg-slate-100 p-1.5 border border-slate-200 self-start">
          <button
            type="button"
            onClick={() => setActiveTab('AI_NOTES')}
            className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-extrabold transition cursor-pointer ${
              activeTab === 'AI_NOTES'
                ? 'bg-[#3659C9] text-white shadow-xs'
                : 'text-[#667085] hover:text-[#14243A]'
            }`}
          >
            <Sparkles className="h-4 w-4" />
            <span>A. AI-Generated Notes</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('FACULTY_NOTES')}
            className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-extrabold transition cursor-pointer ${
              activeTab === 'FACULTY_NOTES'
                ? 'bg-[#142B45] text-white shadow-xs'
                : 'text-[#667085] hover:text-[#14243A]'
            }`}
          >
            <FolderOpen className="h-4 w-4" />
            <span>B. Faculty-Shared Notes ({facultyNotes.length})</span>
          </button>
        </div>
      </div>

      {/* SECTION A: AI-GENERATED NOTES */}
      {activeTab === 'AI_NOTES' && (
        <div className="space-y-6">
          {/* Controls Card */}
          <div className="rounded-3xl border border-[#E5EAF0] bg-white p-6 shadow-xs space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div>
                <h2 className="font-display text-base font-extrabold text-[#14243A]">
                  A. AI-Generated Notes (Strictly Grounded in Uploaded Syllabus)
                </h2>
                <p className="text-xs text-[#667085]">
                  Select your enrolled subject and syllabus unit to generate comprehensive study notes with detailed explanations, definitions, examples, programs/code, numerical problems, labelled diagrams, tables, practice questions, and revision summary.
                </p>
              </div>
            </div>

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
                    Select Syllabus Unit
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
                          className={`rounded-xl py-2.5 text-xs font-extrabold border transition cursor-pointer flex flex-col items-center justify-center ${
                            selectedUnitNumber === uNum
                              ? 'bg-[#3659C9] text-white border-[#3659C9]'
                              : hasUnitData
                              ? 'bg-slate-50 text-[#14243A] border-slate-200 hover:bg-slate-100'
                              : 'bg-slate-50/50 text-slate-400 border-slate-200'
                          }`}
                        >
                          <span>Unit {uNum}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="md:col-span-3 flex gap-2">
                  <button
                    type="button"
                    disabled={generating || !selectedSubject || !selectedUnitSyllabus?.topics}
                    onClick={() => handleGenerateNotes(Boolean(currentNotes))}
                    className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-[#3659C9] px-4 py-2.5 text-xs font-extrabold text-white hover:bg-[#2e4ea8] transition disabled:opacity-60 cursor-pointer shadow-xs"
                  >
                    {generating ? (
                      <>
                        <Loader2 className="h-4 w-4 animate-spin" />
                        <span>{loadingStage || 'Preparing notes...'}</span>
                      </>
                    ) : (
                      <>
                        <Sparkles className="h-4 w-4" />
                        <span>
                          {currentNotes ? 'Regenerate Unit Notes' : 'Generate Unit Notes'}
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

            {/* Syllabus Verification Preview */}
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
                  {selectedUnitSyllabus?.topics
                    ? selectedUnitSyllabus.topics
                    : `No syllabus topics have been uploaded in Firestore for ${selectedSubject.code} Unit ${selectedUnitNumber} yet.`}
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
                      Generating detailed explanations, definitions, examples, applicable programs/numericals, diagrams, tables, and practice questions strictly from Unit {selectedUnitNumber} of {selectedSubject?.code}.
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
                  onClick={() => handleGenerateNotes(true)}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-red-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-red-700 transition cursor-pointer shrink-0"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  <span>Retry</span>
                </button>
              </div>
            )}
          </div>

          {/* Generated Notes Display + Download PDF & Word */}
          {currentNotes && selectedSubject && (
            <div className="rounded-3xl border border-[#E5EAF0] bg-white p-6 sm:p-8 shadow-xs space-y-6">
              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 border-b border-slate-200 pb-4">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="inline-flex items-center gap-1.5 rounded-lg bg-blue-50 px-2.5 py-1 text-[11px] font-extrabold text-[#3659C9]">
                      UNIT – {currentNotes.unitNumber} COMPREHENSIVE STUDY NOTES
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
                    {currentNotes.unitTitle || selectedUnitSyllabus?.title || `Unit ${currentNotes.unitNumber}`}
                  </h2>
                </div>

                {/* Download PDF & Word (.docx) Buttons */}
                <div className="flex flex-wrap items-center gap-2.5">
                  <button
                    type="button"
                    onClick={() =>
                      exportAINotesToPdf({
                        subjectCode: selectedSubject.code,
                        subjectName: selectedSubject.name,
                        department: studentProfile.department,
                        semester: studentProfile.semester,
                        notes: currentNotes,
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
                      exportAINotesToWord({
                        subjectCode: selectedSubject.code,
                        subjectName: selectedSubject.name,
                        department: studentProfile.department,
                        semester: studentProfile.semester,
                        notes: currentNotes,
                      })
                    }
                    className="inline-flex items-center gap-1.5 rounded-xl border border-[#3659C9] bg-blue-50/70 px-4 py-2.5 text-xs font-extrabold text-[#3659C9] hover:bg-blue-100/80 transition cursor-pointer"
                  >
                    <FileText className="h-4 w-4" />
                    <span>Download Word (.docx)</span>
                  </button>
                </div>
              </div>

              {/* Overview */}
              {currentNotes.overview && (
                <div className="rounded-2xl border border-blue-100 bg-blue-50/40 p-4">
                  <h3 className="text-xs font-extrabold uppercase tracking-wider text-[#3659C9] mb-1">
                    Unit Overview
                  </h3>
                  <p className="text-xs text-[#202C3C] leading-relaxed">
                    {currentNotes.overview}
                  </p>
                </div>
              )}

              {/* Topic Sections */}
              <div className="space-y-6">
                {(currentNotes.sections || []).map((sec, idx) => (
                  <div
                    key={idx}
                    className="rounded-2xl border border-slate-200 bg-white p-5 sm:p-6 space-y-4 shadow-2xs"
                  >
                    {/* 1. Heading & Subheading */}
                    <div className="border-b border-slate-100 pb-3">
                      <h3 className="font-display text-base font-extrabold text-[#14243A]">
                        {sec.heading.match(/^\d+\./) ? sec.heading : `${idx + 1}. ${sec.heading}`}
                      </h3>
                      {sec.subheading && (
                        <p className="text-xs font-semibold italic text-[#667085] mt-0.5">
                          Syllabus Subtopics: {sec.subheading}
                        </p>
                      )}
                    </div>

                    {/* 2. Definitions & Technical Terms */}
                    {sec.definition && (
                      <div className="rounded-xl bg-slate-50 border-l-4 border-[#3659C9] p-3.5 space-y-2">
                        <div>
                          <span className="block text-[11px] font-extrabold uppercase tracking-wider text-[#3659C9]">
                            Definition
                          </span>
                          <p className="text-xs text-[#14243A] mt-0.5 leading-relaxed">
                            {sec.definition}
                          </p>
                        </div>

                        {Array.isArray(sec.additionalDefinitions) &&
                          sec.additionalDefinitions.length > 0 && (
                            <div className="pt-2 border-t border-slate-200/80 space-y-1.5">
                              <span className="block text-[10px] font-extrabold uppercase tracking-wider text-slate-600">
                                Important Technical Terms
                              </span>
                              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                                {sec.additionalDefinitions.map((dItem, dIdx) => (
                                  <div
                                    key={dIdx}
                                    className="rounded-lg bg-white border border-slate-200/80 p-2 text-xs"
                                  >
                                    <span className="font-extrabold text-[#14243A]">
                                      {dItem.term}:{' '}
                                    </span>
                                    <span className="text-[#344054]">{dItem.definition}</span>
                                  </div>
                                ))}
                              </div>
                            </div>
                          )}
                      </div>
                    )}

                    {/* 3. Detailed Explanation */}
                    {sec.explanation && (
                      <div>
                        <span className="block text-xs font-extrabold text-[#14243A] mb-1.5">
                          Detailed Explanation
                        </span>
                        <div className="text-xs text-[#344054] leading-relaxed whitespace-pre-line space-y-2">
                          {sec.explanation}
                        </div>
                      </div>
                    )}

                    {/* Supplementary Explanation (clearly distinguished when syllabus detail is brief) */}
                    {sec.supplementaryNote && (
                      <div className="rounded-xl border border-indigo-200 bg-indigo-50/40 p-3 flex items-start gap-2.5">
                        <Info className="h-4 w-4 text-indigo-700 shrink-0 mt-0.5" />
                        <div className="text-xs">
                          <span className="font-extrabold text-indigo-950">
                            Supplementary Academic Explanation (Extended Context):{' '}
                          </span>
                          <span className="text-indigo-900 leading-relaxed">
                            {sec.supplementaryNote}
                          </span>
                        </div>
                      </div>
                    )}

                    {/* 8. Important Points (Concepts, Advantages, Disadvantages, Applications, Exam Points) */}
                    {Array.isArray(sec.keyPoints) && sec.keyPoints.length > 0 && (
                      <div className="rounded-xl border border-slate-200/80 bg-slate-50/50 p-3.5">
                        <span className="block text-xs font-extrabold text-[#14243A] mb-1.5">
                          Important Points (Key Concepts, Advantages, Limitations & Applications)
                        </span>
                        <ul className="space-y-1.5 pl-4 list-disc text-xs text-[#344054]">
                          {sec.keyPoints.map((kp, kIdx) => (
                            <li key={kIdx} className="leading-relaxed">
                              {kp}
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}

                    {/* 3. Examples */}
                    {sec.example && (
                      <div className="rounded-xl border border-emerald-200 bg-emerald-50/40 p-3.5">
                        <span className="block text-[11px] font-extrabold uppercase tracking-wider text-emerald-800">
                          Example / Practical Application
                        </span>
                        <p className="text-xs text-emerald-950 mt-0.5 leading-relaxed">
                          {sec.example}
                        </p>
                      </div>
                    )}

                    {/* 6. Labelled Diagrams, Flowcharts, Architecture & Block Diagrams */}
                    {sec.diagram &&
                      (sec.diagram.structuredDiagram ||
                        (Array.isArray(sec.diagram.flowSteps) &&
                          sec.diagram.flowSteps.length > 0)) && (
                        <div className="rounded-xl border border-blue-200 bg-slate-50/90 p-4 space-y-3">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex items-center gap-2">
                              <GitBranch className="h-4 w-4 text-[#3659C9]" />
                              <span className="text-xs font-extrabold text-[#14243A]">
                                {sec.diagram.title || 'Labelled Diagram'}
                              </span>
                            </div>
                            <span className="rounded-md bg-blue-100/80 px-2 py-0.5 font-mono text-[10px] font-bold text-[#3659C9]">
                              {sec.diagram.diagramType || 'Block Diagram'}
                            </span>
                          </div>

                          {/* Visual Connected Flow Nodes */}
                          {Array.isArray(sec.diagram.flowSteps) &&
                            sec.diagram.flowSteps.length > 0 && (
                              <div className="flex flex-wrap items-center gap-2 py-1">
                                {sec.diagram.flowSteps.map((step, sIdx) => (
                                  <React.Fragment key={sIdx}>
                                    <div className="rounded-lg border-2 border-[#3659C9]/40 bg-white px-3 py-1.5 text-[11px] font-bold text-[#14243A] shadow-2xs">
                                      <span className="font-mono text-[10px] text-[#3659C9] mr-1">
                                        [{sIdx + 1}]
                                      </span>
                                      {step}
                                    </div>
                                    {sIdx < sec.diagram!.flowSteps!.length - 1 && (
                                      <ArrowRight className="h-4 w-4 text-[#3659C9] shrink-0" />
                                    )}
                                  </React.Fragment>
                                ))}
                              </div>
                            )}

                          {/* Structured Labelled Diagram Block */}
                          {sec.diagram.structuredDiagram && (
                            <pre className="overflow-x-auto rounded-xl border border-slate-200 bg-white p-3.5 font-mono text-[11px] leading-relaxed text-[#14243A]">
                              {sec.diagram.structuredDiagram}
                            </pre>
                          )}

                          {sec.diagram.description && (
                            <p className="text-xs text-[#475467] leading-relaxed">
                              <span className="font-bold text-[#14243A]">
                                Diagram Explanation:{' '}
                              </span>
                              {sec.diagram.description}
                            </p>
                          )}
                        </div>
                      )}

                    {/* 4. Programs and Code (with explanation and sample output) */}
                    {sec.program && sec.program.code && (
                      <div className="rounded-xl border border-slate-300 bg-[#0F172A] text-slate-100 p-4 space-y-3">
                        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-700 pb-2.5">
                          <div className="flex items-center gap-2">
                            <Code2 className="h-4 w-4 text-sky-400" />
                            <span className="text-xs font-extrabold text-white">
                              {sec.program.title || 'Program Implementation'}
                            </span>
                          </div>
                          <span className="rounded-md bg-slate-800 border border-slate-700 px-2.5 py-0.5 font-mono text-[10px] font-bold text-sky-300">
                            {sec.program.language || 'Code'}
                          </span>
                        </div>

                        <pre className="overflow-x-auto rounded-lg bg-slate-950/90 p-3.5 font-mono text-[11px] leading-relaxed text-sky-100 border border-slate-800">
                          <code>{sec.program.code}</code>
                        </pre>

                        {sec.program.explanation && (
                          <div className="rounded-lg bg-slate-800/80 p-3 text-xs text-slate-200 leading-relaxed">
                            <span className="font-extrabold text-sky-300">
                              Program Explanation:{' '}
                            </span>
                            {sec.program.explanation}
                          </div>
                        )}

                        {sec.program.sampleOutput && (
                          <div>
                            <span className="block font-mono text-[10px] font-bold uppercase tracking-wider text-emerald-400 mb-1">
                              Sample Output
                            </span>
                            <pre className="overflow-x-auto rounded-lg bg-black/70 border border-emerald-900/60 p-3 font-mono text-[11px] text-emerald-300">
                              {sec.program.sampleOutput}
                            </pre>
                          </div>
                        )}
                      </div>
                    )}

                    {/* 5. Numerical Problems with Step-by-Step Solutions */}
                    {sec.numericalProblem && sec.numericalProblem.problemStatement && (
                      <div className="rounded-xl border border-amber-200 bg-amber-50/40 p-4 space-y-2.5">
                        <div className="flex items-center gap-2">
                          <Calculator className="h-4 w-4 text-amber-800" />
                          <span className="text-xs font-extrabold uppercase tracking-wider text-amber-900">
                            Solved Numerical Problem
                          </span>
                        </div>

                        <p className="text-xs font-bold text-[#14243A] leading-relaxed">
                          Problem: {sec.numericalProblem.problemStatement}
                        </p>

                        {sec.numericalProblem.givenData && (
                          <p className="text-xs text-[#344054]">
                            <span className="font-extrabold text-[#14243A]">Given Data: </span>
                            {sec.numericalProblem.givenData}
                          </p>
                        )}

                        {sec.numericalProblem.formulaUsed && (
                          <div className="rounded-lg bg-white border border-amber-200/80 px-3 py-2 font-mono text-xs text-amber-950">
                            <span className="font-sans font-extrabold">Formula Used: </span>
                            {sec.numericalProblem.formulaUsed}
                          </div>
                        )}

                        {Array.isArray(sec.numericalProblem.stepByStepSolution) &&
                          sec.numericalProblem.stepByStepSolution.length > 0 && (
                            <div className="space-y-1">
                              <span className="block text-xs font-extrabold text-[#14243A]">
                                Step-by-Step Solution:
                              </span>
                              <ol className="space-y-1 pl-4 list-decimal text-xs text-[#344054]">
                                {sec.numericalProblem.stepByStepSolution.map((step, sIdx) => (
                                  <li key={sIdx} className="leading-relaxed">
                                    {step}
                                  </li>
                                ))}
                              </ol>
                            </div>
                          )}

                        {sec.numericalProblem.finalAnswer && (
                          <div className="rounded-lg bg-emerald-100/70 border border-emerald-300 px-3 py-2 text-xs font-extrabold text-emerald-950">
                            Final Answer: {sec.numericalProblem.finalAnswer}
                          </div>
                        )}
                      </div>
                    )}

                    {/* 7. Comparison Tables, Classifications & Summaries */}
                    {sec.comparisonTable &&
                      Array.isArray(sec.comparisonTable.headers) &&
                      sec.comparisonTable.headers.length > 0 &&
                      normalizeTableRows(sec.comparisonTable.rows).length > 0 && (
                        <div className="overflow-x-auto pt-1 space-y-1.5">
                          {sec.comparisonTable.title && (
                            <span className="block text-xs font-extrabold text-[#14243A]">
                              Table: {sec.comparisonTable.title}
                            </span>
                          )}
                          <table className="w-full text-left border-collapse border border-slate-200 text-xs">
                            <thead>
                              <tr className="bg-slate-100 text-[#14243A] font-extrabold">
                                {sec.comparisonTable.headers.map((h, hIdx) => (
                                  <th
                                    key={hIdx}
                                    className="border border-slate-200 px-3 py-2"
                                  >
                                    {h}
                                  </th>
                                ))}
                              </tr>
                            </thead>
                            <tbody>
                              {normalizeTableRows(sec.comparisonTable.rows).map((row, rIdx) => (
                                <tr key={rIdx} className="even:bg-slate-50/60">
                                  {sec.comparisonTable!.headers.map((_, cIdx) => (
                                    <td
                                      key={cIdx}
                                      className="border border-slate-200 px-3 py-2 text-[#344054]"
                                    >
                                      {row[cIdx] || ''}
                                    </td>
                                  ))}
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      )}
                  </div>
                ))}
              </div>

              {/* 9. Unit Practice Questions (Short-Answer & Long-Answer) */}
              {currentNotes.practiceQuestions &&
                ((Array.isArray(currentNotes.practiceQuestions.shortAnswer) &&
                  currentNotes.practiceQuestions.shortAnswer.length > 0) ||
                  (Array.isArray(currentNotes.practiceQuestions.longAnswer) &&
                    currentNotes.practiceQuestions.longAnswer.length > 0)) && (
                  <div className="rounded-2xl border border-slate-200 bg-slate-50/70 p-5 sm:p-6 space-y-4">
                    <div className="flex items-center gap-2 border-b border-slate-200 pb-3">
                      <HelpCircle className="h-5 w-5 text-[#3659C9]" />
                      <div>
                        <h3 className="font-display text-base font-extrabold text-[#14243A]">
                          Unit {currentNotes.unitNumber} Practice Questions
                        </h3>
                        <p className="text-xs text-[#667085]">
                          Short-answer and long-answer examination questions strictly based on Unit {currentNotes.unitNumber} syllabus topics.
                        </p>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                      {Array.isArray(currentNotes.practiceQuestions.shortAnswer) &&
                        currentNotes.practiceQuestions.shortAnswer.length > 0 && (
                          <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-3">
                            <span className="inline-block rounded-lg bg-blue-50 px-2.5 py-1 text-[11px] font-extrabold text-[#3659C9]">
                              A. Short-Answer Questions (2 – 5 Marks)
                            </span>
                            <ol className="space-y-2.5 pl-4 list-decimal text-xs text-[#14243A]">
                              {currentNotes.practiceQuestions.shortAnswer.map((sq, qIdx) => (
                                <li key={qIdx} className="space-y-1">
                                  <p className="font-bold leading-relaxed">{sq.question}</p>
                                  {sq.answerKeyPoints && (
                                    <p className="text-[11px] text-[#475467] bg-slate-50 rounded-lg p-2 border border-slate-100">
                                      <span className="font-bold text-[#3659C9]">Key Points: </span>
                                      {sq.answerKeyPoints}
                                    </p>
                                  )}
                                </li>
                              ))}
                            </ol>
                          </div>
                        )}

                      {Array.isArray(currentNotes.practiceQuestions.longAnswer) &&
                        currentNotes.practiceQuestions.longAnswer.length > 0 && (
                          <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-3">
                            <span className="inline-block rounded-lg bg-indigo-50 px-2.5 py-1 text-[11px] font-extrabold text-indigo-800">
                              B. Long-Answer Questions (8 – 10 Marks)
                            </span>
                            <ol className="space-y-2.5 pl-4 list-decimal text-xs text-[#14243A]">
                              {currentNotes.practiceQuestions.longAnswer.map((lq, qIdx) => (
                                <li key={qIdx} className="space-y-1">
                                  <p className="font-bold leading-relaxed">{lq.question}</p>
                                  {lq.answerOutline && (
                                    <p className="text-[11px] text-[#475467] bg-slate-50 rounded-lg p-2 border border-slate-100">
                                      <span className="font-bold text-indigo-800">
                                        Answer Outline:{' '}
                                      </span>
                                      {lq.answerOutline}
                                    </p>
                                  )}
                                </li>
                              ))}
                            </ol>
                          </div>
                        )}
                    </div>
                  </div>
                )}

              {/* 10. Quick Revision Summary */}
              {currentNotes.quickSummary && (
                <div className="rounded-2xl border border-teal-200 bg-teal-50/50 p-5 space-y-1.5">
                  <h3 className="font-display text-sm font-extrabold text-teal-950">
                    Quick Revision Summary — Unit {currentNotes.unitNumber}
                  </h3>
                  <p className="text-xs text-teal-900 leading-relaxed whitespace-pre-line">
                    {currentNotes.quickSummary}
                  </p>
                </div>
              )}

              {/* Important Takeaways */}
              {Array.isArray(currentNotes.importantTakeaways) &&
                currentNotes.importantTakeaways.length > 0 && (
                  <div className="rounded-2xl border border-amber-200 bg-amber-50/50 p-5">
                    <h3 className="font-display text-sm font-extrabold text-amber-950 mb-2">
                      Key Examination Takeaways — Unit {currentNotes.unitNumber}
                    </h3>
                    <ul className="space-y-1.5 pl-4 list-disc text-xs text-amber-900">
                      {currentNotes.importantTakeaways.map((tk, idx) => (
                        <li key={idx} className="font-medium">
                          {tk}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
            </div>
          )}
        </div>
      )}

      {/* SECTION B: FACULTY-SHARED NOTES */}
      {activeTab === 'FACULTY_NOTES' && (
        <div className="rounded-3xl border border-[#E5EAF0] bg-white p-6 shadow-xs space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 border-b border-slate-100 pb-4">
            <div>
              <h2 className="font-display text-base font-extrabold text-[#14243A]">
                B. Faculty-Shared Notes
              </h2>
              <p className="text-xs text-[#667085]">
                Official lecture notes, reference materials, and handouts uploaded and published by your subject faculty.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <select
                value={selectedSubjectCode}
                onChange={(e) => setSelectedSubjectCode(e.target.value)}
                className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-bold text-[#14243A] focus:border-[#3659C9] focus:bg-white focus:outline-none"
              >
                <option value="">All Enrolled Subjects</option>
                {subjects.map((sub: any) => (
                  <option key={sub.code} value={sub.code}>
                    {sub.code} — {sub.name}
                  </option>
                ))}
              </select>

              <select
                value={facultyUnitFilter}
                onChange={(e) =>
                  setFacultyUnitFilter(
                    e.target.value === 'ALL' ? 'ALL' : Number(e.target.value)
                  )
                }
                className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-bold text-[#14243A] focus:border-[#3659C9] focus:bg-white focus:outline-none"
              >
                <option value="ALL">All Units</option>
                <option value={1}>Unit 1</option>
                <option value={2}>Unit 2</option>
                <option value={3}>Unit 3</option>
                <option value={4}>Unit 4</option>
              </select>
            </div>
          </div>

          {filteredFacultyNotes.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-slate-200 bg-slate-50/60 p-8 text-center">
              <BookOpen className="h-8 w-8 text-slate-400 mx-auto mb-2" />
              <p className="text-xs font-bold text-[#14243A]">
                No Faculty-Shared Notes Found
              </p>
              <p className="text-xs text-[#667085] mt-1">
                No notes have been published by faculty for the selected subject/unit filter yet.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {filteredFacultyNotes.map((note: any) => {
                const uNum = resolveUnitNumberFromRecord(note);
                const uploadDate = note.createdAt?.seconds
                  ? new Date(note.createdAt.seconds * 1000).toLocaleDateString('en-IN', {
                      day: '2-digit',
                      month: 'short',
                      year: 'numeric',
                    })
                  : note.uploadedAt || 'Published';
                const fileHref = note.fileUrl || note.fileDataUrl || note.attachmentUrl || '';

                return (
                  <div
                    key={note.id}
                    className="rounded-2xl border border-slate-200 bg-white p-5 flex flex-col justify-between gap-4 hover:border-[#3659C9]/40 transition shadow-2xs"
                  >
                    <div className="space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <span className="inline-flex items-center gap-1 rounded-lg bg-blue-50 px-2.5 py-1 font-mono text-[11px] font-bold text-[#3659C9]">
                          {note.subjectCode} · UNIT – {uNum}
                        </span>
                        <span className="inline-flex items-center gap-1 text-[11px] text-[#667085]">
                          <Calendar className="h-3.5 w-3.5" />
                          {uploadDate}
                        </span>
                      </div>

                      <h3 className="font-display text-sm font-extrabold text-[#14243A]">
                        {note.title || note.fileName || `Unit ${uNum} Lecture Notes`}
                      </h3>

                      <p className="text-xs font-semibold text-[#475467]">
                        Subject: {note.subjectName || note.subjectCode}
                      </p>

                      {note.description && (
                        <p className="text-xs text-[#667085] leading-relaxed">
                          {note.description}
                        </p>
                      )}

                      {note.content && (
                        <div className="rounded-xl bg-slate-50 border border-slate-200/80 p-3 text-xs text-[#344054] max-h-40 overflow-y-auto whitespace-pre-line">
                          {note.content}
                        </div>
                      )}
                    </div>

                    <div className="flex items-center justify-between pt-3 border-t border-slate-100">
                      <span className="text-[11px] text-[#667085] truncate">
                        {note.facultyName ? `Shared by ${note.facultyName}` : 'Faculty Resource'}
                      </span>

                      {fileHref ? (
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => openOrDownloadDocument(fileHref, note.fileName)}
                            className="inline-flex items-center gap-1 rounded-xl bg-[#3659C9] px-3 py-1.5 text-xs font-bold text-white hover:bg-[#2e4ea8] transition cursor-pointer"
                          >
                            <ExternalLink className="h-3.5 w-3.5" />
                            <span>View / Download</span>
                          </button>
                        </div>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-[11px] font-bold text-[#268F83]">
                          <Layers className="h-3.5 w-3.5" />
                          <span>Text Note Above</span>
                        </span>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
