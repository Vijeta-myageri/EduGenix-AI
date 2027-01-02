import { useState, useEffect, useMemo, useRef } from 'react';
import { useSearchParams } from 'react-router-dom';
import { collection, doc, setDoc, serverTimestamp } from 'firebase/firestore';
import { db } from '../../lib/firebase';
import { useAuth } from '../../context/AuthContext';
import {
  useStudentAcademicData,
  getUnitSyllabus,
} from '../../lib/useStudentAcademicData';
import {
  BrainCircuit,
  Sparkles,
  CheckCircle2,
  XCircle,
  AlertCircle,
  Loader2,
  Award,
  RotateCcw,
  History,
  HelpCircle,
} from 'lucide-react';

interface QuizQuestionItem {
  id: string;
  unitNumber: number;
  topic: string;
  questionText: string;
  options: string[];
  correctOptionIndex: number;
  explanation: string;
  difficulty: 'Easy' | 'Medium' | 'Hard';
  bloomLevel: string;
}

export default function StudentPracticeQuiz() {
  const { studentProfile, user } = useAuth();
  const [searchParams] = useSearchParams();
  const paramSubject = searchParams.get('subject') || '';
  const paramUnit = searchParams.get('unit') || '';

  const {
    subjects,
    quizAttempts,
    loading,
    syllabusFetchMs,
    getSyllabusForSubject,
  } = useStudentAcademicData(studentProfile, user?.uid);

  const [selectedSubjectCode, setSelectedSubjectCode] = useState<string>(paramSubject || '');
  const [selectedUnit, setSelectedUnit] = useState<string>(paramUnit || '1');
  const [difficulty, setDifficulty] = useState<'Easy' | 'Medium' | 'Hard'>('Medium');
  const [questionCount, setQuestionCount] = useState<number>(5);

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
  const abortControllerRef = useRef<AbortController | null>(null);
  const inFlightRef = useRef<boolean>(false);
  const clientQuizCacheRef = useRef<Map<string, QuizQuestionItem[]>>(new Map());

  // Active Quiz State
  const [quizQuestions, setQuizQuestions] = useState<QuizQuestionItem[]>([]);
  const [selectedAnswers, setSelectedAnswers] = useState<Record<string, number>>({});
  const [submitted, setSubmitted] = useState(false);
  const [savingAttempt, setSavingAttempt] = useState(false);
  const [quizStartTime, setQuizStartTime] = useState<number>(0);
  const [reviewingAttempt, setReviewingAttempt] = useState<any | null>(null);

  useEffect(() => {
    if (
      paramSubject &&
      subjects.some(
        (s) =>
          String(s.code || '').trim().toUpperCase() ===
          paramSubject.trim().toUpperCase()
      )
    ) {
      setSelectedSubjectCode(paramSubject);
    } else if (subjects.length > 0 && !selectedSubjectCode) {
      setSelectedSubjectCode(subjects[0].code);
    }
  }, [subjects, paramSubject, selectedSubjectCode]);

  useEffect(() => {
    if (paramUnit && ['1', '2', '3', '4', 'ALL'].includes(paramUnit)) {
      setSelectedUnit(paramUnit);
    }
  }, [paramUnit]);

  const activeSubject = useMemo(
    () =>
      subjects.find(
        (s) =>
          String(s.code || '').trim().toUpperCase() ===
          String(selectedSubjectCode || '').trim().toUpperCase()
      ) || null,
    [subjects, selectedSubjectCode]
  );

  // Exact same cached syllabus lookup used across My Subjects, Notes, and Smart Revision
  const activeSyllabus = useMemo(
    () => (selectedSubjectCode ? getSyllabusForSubject(selectedSubjectCode) : null),
    [selectedSubjectCode, getSyllabusForSubject]
  );

  const selectedUnitSyllabus = useMemo(() => {
    if (!activeSyllabus || !Array.isArray(activeSyllabus.units)) return null;
    if (selectedUnit === 'ALL') return activeSyllabus.units;
    return getUnitSyllabus(activeSyllabus, Number(selectedUnit));
  }, [activeSyllabus, selectedUnit]);

  // Previously asked questions for this specific subject & unit to prevent duplicates without bloating payload
  const previousQuestionStems = useMemo(() => {
    const stems: string[] = [];
    const seen = new Set<string>();
    for (const att of quizAttempts) {
      if (
        String(att.subjectCode || '').trim().toUpperCase() ===
        String(selectedSubjectCode || '').trim().toUpperCase()
      ) {
        if (
          selectedUnit !== 'ALL' &&
          att.unitNumber !== 'ALL' &&
          Number(att.unitNumber) !== Number(selectedUnit)
        ) {
          continue;
        }
        if (Array.isArray(att.questions)) {
          for (const q of att.questions) {
            const txt = String(q?.questionText || '').trim();
            if (txt && !seen.has(txt.toLowerCase())) {
              seen.add(txt.toLowerCase());
              stems.push(txt);
            }
          }
        }
      }
      if (stems.length >= 12) break;
    }
    return stems;
  }, [quizAttempts, selectedSubjectCode, selectedUnit]);

  const handleCancelGeneration = () => {
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
      abortControllerRef.current = null;
    }
    inFlightRef.current = false;
    setGenerating(false);
    setLoadingStage('');
  };

  const handleGenerateQuiz = async (forceFresh = false) => {
    // Synchronous guard to prevent duplicate requests when users click Generate multiple times
    if (inFlightRef.current || generating || !activeSubject || !studentProfile) return;
    setError(null);
    setReviewingAttempt(null);

    const syllabusLookupStart = performance.now();
    if (
      !activeSyllabus ||
      !Array.isArray(activeSyllabus.units) ||
      activeSyllabus.units.length === 0
    ) {
      setError(
        `No official syllabus has been uploaded for ${activeSubject.code} — ${activeSubject.name} yet. Practice quizzes are generated strictly from the uploaded syllabus.`
      );
      return;
    }

    // Prepare ONLY the selected unit's syllabus payload (do not send unnecessary units)
    let relevantSyllabusUnits: any[] = [];
    if (selectedUnit === 'ALL') {
      relevantSyllabusUnits = activeSyllabus.units.map((u: any) => ({
        unitNumber: u.unitNumber,
        title: u.title,
        topics: u.topics || u.content,
      }));
    } else {
      const unitObj = getUnitSyllabus(activeSyllabus, Number(selectedUnit));
      if (!unitObj || !unitObj.topics) {
        setError(
          `Unit ${selectedUnit} syllabus topics have not been uploaded for ${activeSubject.code} yet.`
        );
        return;
      }
      relevantSyllabusUnits = [
        {
          unitNumber: unitObj.unitNumber,
          title: unitObj.title,
          topics: unitObj.topics,
        },
      ];
    }

    const syllabusVersionSig = relevantSyllabusUnits
      .map((u) => `${u.unitNumber}:${String(u.topics || '').length}:${String(u.topics || '').slice(0, 64)}`)
      .join('|');
    const cacheKey = `${activeSubject.code}_U${selectedUnit}_${difficulty}_${questionCount}_${syllabusVersionSig}`;
    const syllabusPrepMs = Math.max(0, Math.round(performance.now() - syllabusLookupStart));

    // Reuse cached result when subject, unit, syllabus version, and settings are unchanged
    if (!forceFresh && clientQuizCacheRef.current.has(cacheKey)) {
      const cachedQuestions = clientQuizCacheRef.current.get(cacheKey)!;
      const renderStart = performance.now();
      setQuizQuestions(cachedQuestions);
      setSelectedAnswers({});
      setSubmitted(false);
      setQuizStartTime(Date.now());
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
    const timeoutId = window.setTimeout(() => controller.abort(), 25000);
    const reqStart = performance.now();

    setGenerating(true);
    setLoadingStage('Preparing syllabus...');
    const stageTimer = window.setTimeout(() => {
      setLoadingStage('Generating questions...');
    }, 250);

    try {
      const apiStart = performance.now();
      const resp = await fetch('/api/student/practice-quiz', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({
          subjectCode: activeSubject.code,
          subjectName: activeSubject.name,
          department: studentProfile.department,
          semester: studentProfile.semester,
          unitNumber: selectedUnit,
          syllabusUnits: relevantSyllabusUnits,
          difficulty,
          questionCount,
          previousQuestions: previousQuestionStems,
          forceRegenerate: Boolean(forceFresh),
        }),
      });

      setLoadingStage('Finalizing content...');
      const data = await resp.json();
      const networkRoundTripMs = Math.round(performance.now() - apiStart);
      if (!resp.ok || !Array.isArray(data.questions) || data.questions.length === 0) {
        throw new Error(data.error || 'Could not generate practice quiz from syllabus.');
      }

      clientQuizCacheRef.current.set(cacheKey, data.questions);
      const renderStart = performance.now();
      setQuizQuestions(data.questions);
      setSelectedAnswers({});
      setSubmitted(false);
      setQuizStartTime(Date.now());

      const totalElapsed = Math.round(performance.now() - reqStart);
      setLastGenDurationMs(totalElapsed);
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
      });
    } catch (err: any) {
      if (err?.name === 'AbortError') {
        setError('Quiz generation was canceled or timed out. Click Retry to generate again.');
      } else {
        setError(err.message || 'Failed to generate practice quiz. Please try again.');
      }
    } finally {
      window.clearTimeout(timeoutId);
      window.clearTimeout(stageTimer);
      abortControllerRef.current = null;
      inFlightRef.current = false;
      setGenerating(false);
      setLoadingStage('');
    }
  };

  const handleSelectOption = (questionId: string, optionIdx: number) => {
    if (submitted) return;
    setSelectedAnswers((prev) => ({
      ...prev,
      [questionId]: optionIdx,
    }));
  };

  const handleSubmitQuiz = async () => {
    if (!studentProfile || !activeSubject || quizQuestions.length === 0) return;

    const unansweredCount = quizQuestions.filter(
      (q) => selectedAnswers[q.id] === undefined
    ).length;
    if (unansweredCount > 0) {
      setError(
        `Please answer all ${quizQuestions.length} questions before submitting (${unansweredCount} remaining).`
      );
      return;
    }

    setError(null);
    setSubmitted(true);
    setSavingAttempt(true);

    try {
      let correctCount = 0;
      const detailedResponses = quizQuestions.map((q) => {
        const chosen = selectedAnswers[q.id];
        const isCorrect = chosen === q.correctOptionIndex;
        if (isCorrect) correctCount++;
        return {
          id: q.id,
          unitNumber: q.unitNumber,
          topic: q.topic,
          questionText: q.questionText,
          options: q.options,
          selectedOptionIndex: chosen,
          correctOptionIndex: q.correctOptionIndex,
          isCorrect,
          explanation: q.explanation,
          difficulty: q.difficulty,
          bloomLevel: q.bloomLevel,
        };
      });

      const totalQuestions = quizQuestions.length;
      const accuracy = Math.round((correctCount / totalQuestions) * 100);
      const durationSec = quizStartTime ? Math.round((Date.now() - quizStartTime) / 1000) : 0;

      const unitTitleForAttempt =
        selectedUnit !== 'ALL' && selectedUnitSyllabus && !Array.isArray(selectedUnitSyllabus)
          ? selectedUnitSyllabus.title
          : 'All Units';

      const attemptRef = doc(collection(db, 'student_quiz_attempts'));
      await setDoc(attemptRef, {
        id: attemptRef.id,
        studentUid: user?.uid || null,
        studentUsn: studentProfile.usn,
        studentName: studentProfile.fullName,
        department: studentProfile.department,
        semester: studentProfile.semester,
        subjectCode: activeSubject.code,
        subjectName: activeSubject.name,
        unitNumber: selectedUnit === 'ALL' ? 'ALL' : Number(selectedUnit),
        unitTitle: unitTitleForAttempt,
        difficulty,
        totalQuestions,
        correctAnswers: correctCount,
        score: correctCount,
        maxMarks: totalQuestions,
        accuracy,
        durationSeconds: durationSec,
        questions: detailedResponses,
        createdAt: serverTimestamp(),
      });
    } catch (err: any) {
      console.error('Error saving quiz attempt:', err);
    } finally {
      setSavingAttempt(false);
    }
  };

  const currentScore = useMemo(() => {
    if (!submitted) return 0;
    return quizQuestions.reduce(
      (acc, q) => (selectedAnswers[q.id] === q.correctOptionIndex ? acc + 1 : acc),
      0
    );
  }, [submitted, quizQuestions, selectedAnswers]);

  const currentAccuracy = useMemo(() => {
    if (!submitted || quizQuestions.length === 0) return 0;
    return Math.round((currentScore / quizQuestions.length) * 100);
  }, [submitted, currentScore, quizQuestions.length]);

  if (!studentProfile) return null;

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-extrabold text-[#14243A]">
            Syllabus-Grounded Practice Quiz
          </h1>
          <p className="text-xs text-[#667085] mt-1">
            Generate interactive MCQ practice quizzes strictly from your Semester{' '}
            {studentProfile.semester} subject syllabi and track your unit-wise mastery.
          </p>
        </div>

        <div className="inline-flex items-center gap-2 rounded-xl border border-[#E5EAF0] bg-white px-3.5 py-2 text-xs font-bold text-[#14243A]">
          <Award className="h-4 w-4 text-[#268F83]" />
          <span className="font-mono">{quizAttempts.length}</span>
          <span>Completed Attempts</span>
        </div>
      </div>

      {/* Quiz Configuration Panel */}
      <div className="rounded-3xl border border-[#E5EAF0] bg-white p-6 shadow-xs space-y-5">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 text-xs">
          {/* Subject Selector */}
          <div>
            <label className="block font-bold text-[#14243A] mb-1.5">
              Select Subject (Sem {studentProfile.semester})
            </label>
            <select
              value={selectedSubjectCode}
              onChange={(e) => {
                setSelectedSubjectCode(e.target.value);
                setError(null);
              }}
              className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 font-bold text-[#14243A] focus:border-[#3659C9] focus:bg-white focus:outline-none cursor-pointer"
            >
              {subjects.length === 0 ? (
                <option value="">No enrolled subjects</option>
              ) : (
                subjects.map((s) => (
                  <option key={s.id} value={s.code}>
                    {s.code} — {s.name}
                  </option>
                ))
              )}
            </select>
          </div>

          {/* Unit Selector */}
          <div>
            <label className="block font-bold text-[#14243A] mb-1.5">Select Syllabus Unit</label>
            <select
              value={selectedUnit}
              onChange={(e) => {
                setSelectedUnit(e.target.value);
                setError(null);
              }}
              className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 font-bold text-[#14243A] focus:border-[#3659C9] focus:bg-white focus:outline-none cursor-pointer"
            >
              <option value="1">Unit 1 (UNIT – I)</option>
              <option value="2">Unit 2 (UNIT – II)</option>
              <option value="3">Unit 3 (UNIT – III)</option>
              <option value="4">Unit 4 (UNIT – IV)</option>
              <option value="ALL">All Units (1 to 4)</option>
            </select>
          </div>

          {/* Difficulty Selector */}
          <div>
            <label className="block font-bold text-[#14243A] mb-1.5">Difficulty Level</label>
            <div className="grid grid-cols-3 gap-1.5 rounded-xl border border-slate-200 bg-slate-50 p-1">
              {(['Easy', 'Medium', 'Hard'] as const).map((lvl) => (
                <button
                  key={lvl}
                  type="button"
                  onClick={() => setDifficulty(lvl)}
                  className={`rounded-lg py-1.5 text-xs font-bold transition cursor-pointer ${
                    difficulty === lvl
                      ? 'bg-[#142B45] text-white shadow-2xs'
                      : 'text-[#667085] hover:text-[#14243A]'
                  }`}
                >
                  {lvl}
                </button>
              ))}
            </div>
          </div>

          {/* Number of Questions */}
          <div>
            <label className="block font-bold text-[#14243A] mb-1.5">Number of MCQs</label>
            <select
              value={questionCount}
              onChange={(e) => setQuestionCount(Number(e.target.value))}
              className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 font-bold text-[#14243A] focus:border-[#3659C9] focus:bg-white focus:outline-none cursor-pointer"
            >
              <option value={5}>5 Questions (5 Marks)</option>
              <option value={10}>10 Questions (10 Marks)</option>
              <option value={15}>15 Questions (15 Marks)</option>
            </select>
          </div>
        </div>

        {/* Active Syllabus Scope Banner */}
        {activeSubject && (
          <div className="rounded-2xl border border-slate-200 bg-slate-50/80 p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
            <div className="space-y-0.5">
              <span className="text-[10px] font-extrabold uppercase tracking-wider text-[#268F83]">
                Active Syllabus Source
              </span>
              {selectedUnit !== 'ALL' &&
              selectedUnitSyllabus &&
              !Array.isArray(selectedUnitSyllabus) ? (
                <p className="font-medium text-[#14243A]">
                  <strong>
                    Unit {selectedUnit} ({selectedUnitSyllabus.title || `Unit ${selectedUnit}`}):
                  </strong>{' '}
                  <span className="text-[#667085]">{selectedUnitSyllabus.topics}</span>
                </p>
              ) : activeSyllabus &&
                Array.isArray(activeSyllabus.units) &&
                activeSyllabus.units.length > 0 ? (
                <p className="font-medium text-[#14243A]">
                  {selectedUnit === 'ALL'
                    ? `All ${activeSyllabus.units.length} uploaded syllabus units of ${activeSubject.code}`
                    : `Unit ${selectedUnit} is not yet uploaded in the syllabus for ${activeSubject.code}.`}
                </p>
              ) : (
                <p className="font-medium text-amber-800">
                  No syllabus has been uploaded by faculty for {activeSubject.code} yet.
                </p>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              {stageTimings && !generating && (
                <span
                  title={`Syllabus: ${stageTimings.syllabusMs}ms | Gemini API: ${stageTimings.geminiApiMs}ms | DB: ${stageTimings.dbMs}ms | Render: ${stageTimings.renderMs}ms`}
                  className="rounded-lg bg-emerald-50 border border-emerald-200 px-2.5 py-1 font-mono text-[10px] font-bold text-emerald-700"
                >
                  {stageTimings.cached ? 'Cached' : 'Generated'} in{' '}
                  {(stageTimings.totalMs / 1000).toFixed(2)}s (Syllabus: {stageTimings.syllabusMs}ms · AI:{' '}
                  {stageTimings.geminiApiMs}ms · Render: {stageTimings.renderMs}ms)
                </span>
              )}
              <button
                type="button"
                disabled={generating || !activeSubject}
                onClick={() => handleGenerateQuiz(false)}
                className="inline-flex items-center justify-center gap-2 rounded-xl bg-[#3659C9] px-5 py-2.5 text-xs font-bold text-white shadow-xs hover:bg-[#2e4ea8] transition disabled:opacity-60 cursor-pointer shrink-0"
              >
                {generating ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    <span>{loadingStage || 'Generating questions...'}</span>
                  </>
                ) : (
                  <>
                    <Sparkles className="h-4 w-4" />
                    <span>Generate Practice Quiz</span>
                  </>
                )}
              </button>
              {generating && (
                <button
                  type="button"
                  onClick={handleCancelGeneration}
                  className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-xs font-bold text-slate-700 hover:bg-slate-100 transition cursor-pointer"
                >
                  <XCircle className="h-4 w-4 text-red-500" />
                  <span>Cancel</span>
                </button>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Clear Loading Indicator Banner while generating */}
      {generating && (
        <div className="rounded-2xl border border-blue-200 bg-blue-50/70 p-4 flex items-center justify-between gap-3 text-xs text-blue-950">
          <div className="flex items-center gap-3">
            <Loader2 className="h-5 w-5 animate-spin text-[#3659C9] shrink-0" />
            <div>
              <p className="font-bold">
                {loadingStage || 'Generating questions...'} ({questionCount} {difficulty} MCQs —{' '}
                {activeSubject?.code}{' '}
                {selectedUnit === 'ALL' ? 'All Units' : `Unit ${selectedUnit}`})
              </p>
              <p className="text-[11px] text-blue-800 mt-0.5">
                Synthesizing questions, options, and explanations in a single optimized batch strictly from your uploaded unit topics.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleCancelGeneration}
            className="rounded-lg border border-blue-200 bg-white px-3 py-1.5 text-[11px] font-bold text-slate-700 hover:bg-slate-50 cursor-pointer shrink-0"
          >
            Cancel
          </button>
        </div>
      )}

      {/* Error Message */}
      {error && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-red-200 bg-red-50 p-4 text-xs font-bold text-red-700">
          <div className="flex items-start gap-2.5">
            <AlertCircle className="h-4 w-4 shrink-0 text-red-600 mt-0.5" />
            <span>{error}</span>
          </div>
          <button
            type="button"
            onClick={() => handleGenerateQuiz(true)}
            className="inline-flex items-center gap-1.5 rounded-xl bg-red-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-red-700 transition cursor-pointer shrink-0"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            <span>Retry</span>
          </button>
        </div>
      )}

      {/* Active Quiz Questions & Results */}
      {quizQuestions.length > 0 && !generating && (
        <div className="space-y-5">
          {/* Submission Scorecard Banner */}
          {submitted && (
            <div className="rounded-3xl border border-emerald-200 bg-emerald-50/90 p-6 shadow-xs flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="space-y-1">
                <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-700 px-3 py-0.5 text-[10px] font-extrabold uppercase tracking-wider text-white">
                  <CheckCircle2 className="h-3 w-3" />
                  <span>Quiz Completed & Saved to Performance Analytics</span>
                </span>
                <h2 className="font-display text-xl font-extrabold text-[#14243A] pt-1">
                  Score:{' '}
                  <span className="font-mono">
                    {currentScore} / {quizQuestions.length}
                  </span>{' '}
                  Marks ({currentAccuracy}% Accuracy)
                </h2>
                <p className="text-xs text-[#667085]">
                  Subject: <strong>{activeSubject?.code}</strong> ·{' '}
                  {selectedUnit === 'ALL' ? 'All Units' : `Unit ${selectedUnit}`} · Difficulty:{' '}
                  <strong>{difficulty}</strong>
                </p>
              </div>

              <button
                type="button"
                onClick={() => handleGenerateQuiz(true)}
                disabled={generating}
                className="inline-flex items-center gap-2 rounded-xl bg-[#142B45] px-4 py-2.5 text-xs font-bold text-white hover:bg-[#1a3556] transition cursor-pointer shrink-0"
              >
                <RotateCcw className="h-3.5 w-3.5 text-[#268F83]" />
                <span>Generate New Fresh Set</span>
              </button>
            </div>
          )}

          {/* Questions List */}
          <div className="space-y-4">
            {quizQuestions.map((q, qIdx) => {
              const userChoice = selectedAnswers[q.id];
              const isCorrect = userChoice === q.correctOptionIndex;

              return (
                <div
                  key={q.id}
                  className="rounded-3xl border border-[#E5EAF0] bg-white p-6 shadow-xs space-y-4"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
                    <div className="flex items-center gap-2">
                      <span className="rounded-lg bg-[#142B45] px-2.5 py-1 font-mono text-xs font-extrabold text-white">
                        Q{qIdx + 1}
                      </span>
                      <span className="rounded-lg bg-slate-100 px-2.5 py-1 text-[11px] font-bold text-[#14243A]">
                        Unit {q.unitNumber} · {q.topic}
                      </span>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="rounded-lg bg-blue-50 border border-blue-200 px-2.5 py-0.5 text-[10px] font-bold text-[#3659C9]">
                        1 Mark · {q.difficulty} · {q.bloomLevel}
                      </span>
                      {submitted && (
                        <span
                          className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                            isCorrect
                              ? 'bg-emerald-100 text-emerald-800'
                              : 'bg-red-100 text-red-800'
                          }`}
                        >
                          {isCorrect ? (
                            <>
                              <CheckCircle2 className="h-3.5 w-3.5" />
                              <span>+1 / 1 Correct</span>
                            </>
                          ) : (
                            <>
                              <XCircle className="h-3.5 w-3.5" />
                              <span>0 / 1 Incorrect</span>
                            </>
                          )}
                        </span>
                      )}
                    </div>
                  </div>

                  <p className="font-display text-sm font-bold text-[#14243A] leading-relaxed">
                    {q.questionText}
                  </p>

                  <div className="grid grid-cols-1 gap-2.5">
                    {q.options.map((optText, oIdx) => {
                      const optionLabel = ['A', 'B', 'C', 'D'][oIdx] || String(oIdx + 1);
                      const isSelected = userChoice === oIdx;
                      const isRightOption = q.correctOptionIndex === oIdx;

                      let btnStyle =
                        'border-slate-200 bg-slate-50/70 text-[#14243A] hover:border-[#3659C9] hover:bg-white';
                      if (!submitted && isSelected) {
                        btnStyle =
                          'border-[#3659C9] bg-[#3659C9]/10 text-[#14243A] ring-1 ring-[#3659C9]';
                      } else if (submitted) {
                        if (isRightOption) {
                          btnStyle =
                            'border-emerald-500 bg-emerald-50 text-emerald-950 ring-1 ring-emerald-500';
                        } else if (isSelected && !isRightOption) {
                          btnStyle = 'border-red-400 bg-red-50 text-red-900';
                        } else {
                          btnStyle = 'border-slate-200 bg-slate-50/40 text-slate-500';
                        }
                      }

                      return (
                        <button
                          key={oIdx}
                          type="button"
                          disabled={submitted}
                          onClick={() => handleSelectOption(q.id, oIdx)}
                          className={`w-full text-left rounded-2xl border p-3.5 text-xs transition flex items-start gap-3 ${btnStyle} ${
                            submitted ? 'cursor-default' : 'cursor-pointer'
                          }`}
                        >
                          <span
                            className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-lg font-mono text-xs font-extrabold ${
                              submitted && isRightOption
                                ? 'bg-emerald-600 text-white'
                                : submitted && isSelected && !isRightOption
                                ? 'bg-red-600 text-white'
                                : isSelected
                                ? 'bg-[#3659C9] text-white'
                                : 'bg-white border border-slate-200 text-[#14243A]'
                            }`}
                          >
                            {optionLabel}
                          </span>
                          <span className="font-medium leading-relaxed pt-0.5">{optText}</span>
                        </button>
                      );
                    })}
                  </div>

                  {/* Explanation Box after Submission */}
                  {submitted && (
                    <div className="rounded-2xl border border-blue-200 bg-blue-50/60 p-4 text-xs space-y-1">
                      <p className="font-bold text-[#14243A] flex items-center gap-1.5">
                        <HelpCircle className="h-4 w-4 text-[#3659C9]" />
                        <span>
                          Correct Answer: Option {['A', 'B', 'C', 'D'][q.correctOptionIndex]} —
                          Syllabus Explanation
                        </span>
                      </p>
                      <p className="text-[#202C3C] leading-relaxed">{q.explanation}</p>
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          {!submitted && (
            <div className="flex justify-end">
              <button
                type="button"
                disabled={savingAttempt}
                onClick={handleSubmitQuiz}
                className="inline-flex items-center gap-2 rounded-2xl bg-[#142B45] px-6 py-3 text-xs font-bold text-white shadow-md hover:bg-[#1a3556] transition cursor-pointer"
              >
                <CheckCircle2 className="h-4 w-4 text-[#268F83]" />
                <span>Submit Quiz & View Score</span>
              </button>
            </div>
          )}
        </div>
      )}

      {/* Past Quiz Attempts History */}
      <div className="rounded-3xl border border-[#E5EAF0] bg-white p-6 shadow-xs space-y-4">
        <div className="flex items-center justify-between border-b border-slate-100 pb-3">
          <div className="flex items-center gap-2">
            <History className="h-5 w-5 text-[#3659C9]" />
            <h2 className="font-display text-base font-bold text-[#14243A]">
              Recent Practice Quiz Attempts ({quizAttempts.length})
            </h2>
          </div>
        </div>

        {loading ? (
          <p className="text-xs text-[#667085] py-4">Loading quiz history...</p>
        ) : quizAttempts.length === 0 ? (
          <div className="py-8 text-center space-y-2">
            <BrainCircuit className="mx-auto h-10 w-10 text-slate-300" />
            <p className="text-xs font-bold text-[#14243A]">No Practice Quizzes Attempted Yet</p>
            <p className="text-xs text-[#667085]">
              Select a subject and unit above and click &ldquo;Generate Practice Quiz&rdquo; to
              start practicing.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-extrabold uppercase tracking-wider text-[#667085]">
                  <th className="py-3 px-4">Date</th>
                  <th className="py-3 px-4">Subject</th>
                  <th className="py-3 px-4">Unit</th>
                  <th className="py-3 px-4">Difficulty</th>
                  <th className="py-3 px-4">Marks / Score</th>
                  <th className="py-3 px-4">Accuracy</th>
                  <th className="py-3 px-4 text-right">Review</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs text-[#14243A]">
                {quizAttempts.slice(0, 15).map((att) => (
                  <tr key={att.id} className="hover:bg-slate-50 transition">
                    <td className="py-3 px-4 font-mono text-[11px] text-[#667085]">
                      {att.createdAt?.seconds
                        ? new Date(att.createdAt.seconds * 1000).toLocaleDateString()
                        : 'Just now'}
                    </td>
                    <td className="py-3 px-4 font-bold">
                      <span className="font-mono text-[#3659C9]">{att.subjectCode}</span> —{' '}
                      {att.subjectName}
                    </td>
                    <td className="py-3 px-4 font-semibold">
                      {att.unitNumber === 'ALL' ? 'All Units' : `Unit ${att.unitNumber}`}
                    </td>
                    <td className="py-3 px-4">{att.difficulty}</td>
                    <td className="py-3 px-4 font-mono font-bold">
                      {att.score} / {att.totalQuestions}
                    </td>
                    <td className="py-3 px-4">
                      <span
                        className={`rounded-full px-2.5 py-0.5 font-mono text-[11px] font-bold ${
                          Number(att.accuracy) >= 75
                            ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                            : Number(att.accuracy) >= 50
                            ? 'bg-amber-50 text-amber-800 border border-amber-200'
                            : 'bg-red-50 text-red-700 border border-red-200'
                        }`}
                      >
                        {att.accuracy}%
                      </span>
                    </td>
                    <td className="py-3 px-4 text-right">
                      <button
                        type="button"
                        onClick={() =>
                          setReviewingAttempt(reviewingAttempt?.id === att.id ? null : att)
                        }
                        className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-bold text-[#3659C9] hover:bg-slate-50 cursor-pointer"
                      >
                        {reviewingAttempt?.id === att.id ? 'Hide Review' : 'View Answers'}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {/* Review Drawer for Selected Past Attempt */}
        {reviewingAttempt && Array.isArray(reviewingAttempt.questions) && (
          <div className="mt-4 rounded-2xl border border-slate-200 bg-slate-50 p-4 space-y-3">
            <div className="flex items-center justify-between border-b border-slate-200 pb-2">
              <h4 className="font-display text-xs font-extrabold text-[#14243A]">
                Attempt Review: {reviewingAttempt.subjectCode} (
                {reviewingAttempt.unitNumber === 'ALL'
                  ? 'All Units'
                  : `Unit ${reviewingAttempt.unitNumber}`}
                ) — Score: {reviewingAttempt.score}/{reviewingAttempt.totalQuestions} (
                {reviewingAttempt.accuracy}%)
              </h4>
              <button
                type="button"
                onClick={() => setReviewingAttempt(null)}
                className="text-xs font-bold text-slate-500 hover:text-slate-800 cursor-pointer"
              >
                Close
              </button>
            </div>
            <div className="space-y-2.5">
              {reviewingAttempt.questions.map((rq: any, idx: number) => (
                <div
                  key={idx}
                  className="rounded-xl border border-slate-200 bg-white p-3.5 text-xs space-y-1.5"
                >
                  <p className="font-bold text-[#14243A]">
                    Q{idx + 1}. {rq.questionText}
                  </p>
                  <p className="text-[11px]">
                    Your Answer:{' '}
                    <strong className={rq.isCorrect ? 'text-emerald-700' : 'text-red-600'}>
                      {rq.options?.[rq.selectedOptionIndex] || 'N/A'}
                    </strong>{' '}
                    | Correct Answer:{' '}
                    <strong className="text-emerald-700">
                      {rq.options?.[rq.correctOptionIndex] || 'N/A'}
                    </strong>
                  </p>
                  {rq.explanation && (
                    <p className="text-[11px] text-[#667085] leading-relaxed">
                      <strong>Explanation:</strong> {rq.explanation}
                    </p>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
