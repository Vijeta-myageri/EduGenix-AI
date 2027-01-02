import React, { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { useStudentAcademicData } from '../../lib/useStudentAcademicData';
import {
  TrendingUp,
  Award,
  Target,
  AlertTriangle,
  CheckCircle2,
  BookOpen,
  Sparkles,
  BrainCircuit,
  ArrowRight,
  Clock,
  FileText,
  BarChart3,
} from 'lucide-react';

export default function StudentPerformance() {
  const { user, studentProfile } = useAuth();
  const { subjects, quizAttempts, assessments, submissions, assignments, loading } =
    useStudentAcademicData(studentProfile, user?.uid);

  const [selectedSubjectFilter, setSelectedSubjectFilter] = useState<string>('ALL');

  const filteredAttempts = useMemo(() => {
    if (selectedSubjectFilter === 'ALL') return quizAttempts;
    return quizAttempts.filter(
      (q: any) =>
        String(q.subjectCode || '').trim().toUpperCase() ===
        selectedSubjectFilter.trim().toUpperCase()
    );
  }, [quizAttempts, selectedSubjectFilter]);

  // Overall stats from actual quiz attempts
  const overallQuizStats = useMemo(() => {
    if (quizAttempts.length === 0) {
      return {
        totalAttempts: 0,
        avgAccuracy: 0,
        totalQuestionsAnswered: 0,
        totalCorrect: 0,
        bestAccuracy: 0,
      };
    }
    const totalAttempts = quizAttempts.length;
    const totalQuestionsAnswered = quizAttempts.reduce(
      (acc: number, q: any) => acc + (Number(q.totalQuestions) || 0),
      0
    );
    const totalCorrect = quizAttempts.reduce(
      (acc: number, q: any) => acc + (Number(q.score) || 0),
      0
    );
    const avgAccuracy =
      totalQuestionsAnswered > 0
        ? Math.round((totalCorrect / totalQuestionsAnswered) * 100)
        : Math.round(
            quizAttempts.reduce((acc: number, q: any) => acc + (Number(q.accuracy) || 0), 0) /
              totalAttempts
          );
    const bestAccuracy = Math.max(
      ...quizAttempts.map((q: any) => Number(q.accuracy) || 0)
    );
    return {
      totalAttempts,
      avgAccuracy,
      totalQuestionsAnswered,
      totalCorrect,
      bestAccuracy,
    };
  }, [quizAttempts]);

  // Subject-wise performance breakdown
  const subjectBreakdown = useMemo(() => {
    return subjects.map((sub: any) => {
      const code = String(sub.code || '').trim().toUpperCase();
      const subQuizzes = quizAttempts.filter(
        (q: any) => String(q.subjectCode || '').trim().toUpperCase() === code
      );
      const subAssessments = assessments.filter(
        (a: any) => String(a.subjectCode || '').trim().toUpperCase() === code
      );
      const subAssignments = assignments.filter(
        (a: any) => String(a.subjectCode || '').trim().toUpperCase() === code
      );
      const subSubmissions = submissions.filter(
        (s: any) => String(s.subjectCode || '').trim().toUpperCase() === code
      );

      const quizAccuracy =
        subQuizzes.length > 0
          ? Math.round(
              subQuizzes.reduce((acc: number, q: any) => acc + (Number(q.accuracy) || 0), 0) /
                subQuizzes.length
            )
          : null;

      // Unit-wise accuracy for this subject
      const unitStats = [1, 2, 3, 4].map((uNum) => {
        const uQuizzes = subQuizzes.filter((q: any) => Number(q.unitNumber) === uNum);
        const uAcc =
          uQuizzes.length > 0
            ? Math.round(
                uQuizzes.reduce((acc: number, q: any) => acc + (Number(q.accuracy) || 0), 0) /
                  uQuizzes.length
              )
            : null;
        return {
          unitNumber: uNum,
          attempts: uQuizzes.length,
          accuracy: uAcc,
        };
      });

      return {
        code: sub.code,
        name: sub.name,
        quizCount: subQuizzes.length,
        quizAccuracy,
        unitStats,
        assessments: subAssessments,
        assignmentTotal: subAssignments.length,
        assignmentSubmitted: subSubmissions.length,
      };
    });
  }, [subjects, quizAttempts, assessments, assignments, submissions]);

  // Strong & Weak units + Personalized Study Suggestions strictly from actual attempts
  const { strongUnits, weakUnits, studySuggestions } = useMemo(() => {
    const unitBuckets: Record<
      string,
      {
        subjectCode: string;
        subjectName: string;
        unitNumber: number;
        unitTitle: string;
        attempts: number;
        totalAccuracy: number;
        avgAccuracy: number;
      }
    > = {};

    for (const q of quizAttempts) {
      const sCode = String(q.subjectCode || '').trim().toUpperCase();
      const uNum = Number(q.unitNumber) || 1;
      const key = `${sCode}_U${uNum}`;
      if (!unitBuckets[key]) {
        const subObj = subjects.find(
          (s: any) => String(s.code || '').trim().toUpperCase() === sCode
        );
        unitBuckets[key] = {
          subjectCode: q.subjectCode || sCode,
          subjectName: q.subjectName || subObj?.name || sCode,
          unitNumber: uNum,
          unitTitle: q.unitTitle || `Unit ${uNum}`,
          attempts: 0,
          totalAccuracy: 0,
          avgAccuracy: 0,
        };
      }
      unitBuckets[key].attempts += 1;
      unitBuckets[key].totalAccuracy += Number(q.accuracy) || 0;
      unitBuckets[key].avgAccuracy = Math.round(
        unitBuckets[key].totalAccuracy / unitBuckets[key].attempts
      );
    }

    const allEvaluatedUnits = Object.values(unitBuckets);
    const strong = allEvaluatedUnits
      .filter((u) => u.avgAccuracy >= 75)
      .sort((a, b) => b.avgAccuracy - a.avgAccuracy);
    const weak = allEvaluatedUnits
      .filter((u) => u.avgAccuracy < 65)
      .sort((a, b) => a.avgAccuracy - b.avgAccuracy);

    const suggestions: Array<{
      id: string;
      priority: 'HIGH' | 'MEDIUM' | 'INFO';
      title: string;
      message: string;
      subjectCode: string;
      unitNumber: number;
    }> = [];

    for (const w of weak) {
      suggestions.push({
        id: `weak_${w.subjectCode}_${w.unitNumber}`,
        priority: w.avgAccuracy < 50 ? 'HIGH' : 'MEDIUM',
        title: `Revise ${w.subjectName} (${w.subjectCode}) — Unit ${w.unitNumber}`,
        message: `Your average quiz accuracy in Unit ${w.unitNumber} (${w.unitTitle}) is ${w.avgAccuracy}% across ${w.attempts} attempt(s). Review AI-Generated Notes or Smart Revision for Unit ${w.unitNumber} and practice more questions from this unit.`,
        subjectCode: w.subjectCode,
        unitNumber: w.unitNumber,
      });
    }

    // Also check if any evaluate-able unit has 65-74%
    for (const m of allEvaluatedUnits.filter((u) => u.avgAccuracy >= 65 && u.avgAccuracy < 75)) {
      suggestions.push({
        id: `mod_${m.subjectCode}_${m.unitNumber}`,
        priority: 'INFO',
        title: `Strengthen ${m.subjectName} (${m.subjectCode}) — Unit ${m.unitNumber}`,
        message: `You have a ${m.avgAccuracy}% accuracy in Unit ${m.unitNumber}. Attempting a Hard difficulty Practice Quiz on Unit ${m.unitNumber} will help solidify exam readiness.`,
        subjectCode: m.subjectCode,
        unitNumber: m.unitNumber,
      });
    }

    return {
      strongUnits: strong,
      weakUnits: weak,
      studySuggestions: suggestions,
    };
  }, [quizAttempts, subjects]);

  // Chronological progress over time (oldest to newest for chart/list)
  const chronologicalAttempts = useMemo(() => {
    return [...filteredAttempts].reverse();
  }, [filteredAttempts]);

  if (!studentProfile) return null;

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="rounded-3xl border border-[#E5EAF0] bg-white p-6 shadow-xs flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <span className="text-[11px] font-extrabold uppercase tracking-wider text-[#268F83]">
            Academic Analytics & Study Recommendations
          </span>
          <h1 className="font-display text-2xl font-extrabold text-[#14243A] mt-0.5">
            My Performance
          </h1>
          <p className="text-xs text-[#667085] mt-1">
            Real-time analytics based exclusively on your actual practice quiz attempts, assignment submissions, and recorded evaluations.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <Link
            to="/student/practice-quiz"
            className="inline-flex items-center gap-1.5 rounded-xl bg-[#3659C9] px-4 py-2.5 text-xs font-bold text-white hover:bg-[#2e4ea8] transition shadow-xs"
          >
            <BrainCircuit className="h-4 w-4" />
            <span>Take Practice Quiz</span>
          </Link>
        </div>
      </div>

      {/* KPI Metrics Row */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="rounded-2xl border border-[#E5EAF0] bg-white p-5 shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-extrabold uppercase tracking-wider text-[#667085]">
              Practice Quizzes Taken
            </span>
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-blue-50 text-[#3659C9]">
              <BrainCircuit className="h-4 w-4" />
            </div>
          </div>
          <p className="font-mono text-2xl font-extrabold text-[#14243A] mt-3">
            {overallQuizStats.totalAttempts}
          </p>
          <p className="text-[11px] text-[#667085] mt-1">
            {overallQuizStats.totalQuestionsAnswered} total questions answered
          </p>
        </div>

        <div className="rounded-2xl border border-[#E5EAF0] bg-white p-5 shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-extrabold uppercase tracking-wider text-[#667085]">
              Overall Quiz Accuracy
            </span>
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-50 text-emerald-600">
              <Target className="h-4 w-4" />
            </div>
          </div>
          <p className="font-mono text-2xl font-extrabold text-[#14243A] mt-3">
            {overallQuizStats.totalAttempts > 0 ? `${overallQuizStats.avgAccuracy}%` : '—'}
          </p>
          <p className="text-[11px] text-[#667085] mt-1">
            {overallQuizStats.totalAttempts > 0
              ? `${overallQuizStats.totalCorrect} correct out of ${overallQuizStats.totalQuestionsAnswered}`
              : 'No quiz attempts recorded yet'}
          </p>
        </div>

        <div className="rounded-2xl border border-[#E5EAF0] bg-white p-5 shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-extrabold uppercase tracking-wider text-[#667085]">
              Best Quiz Score
            </span>
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-amber-50 text-amber-600">
              <Award className="h-4 w-4" />
            </div>
          </div>
          <p className="font-mono text-2xl font-extrabold text-[#14243A] mt-3">
            {overallQuizStats.totalAttempts > 0 ? `${overallQuizStats.bestAccuracy}%` : '—'}
          </p>
          <p className="text-[11px] text-[#667085] mt-1">
            Highest accuracy achieved in a quiz
          </p>
        </div>

        <div className="rounded-2xl border border-[#E5EAF0] bg-white p-5 shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-extrabold uppercase tracking-wider text-[#667085]">
              Assignments Submitted
            </span>
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-teal-50 text-[#268F83]">
              <FileText className="h-4 w-4" />
            </div>
          </div>
          <p className="font-mono text-2xl font-extrabold text-[#14243A] mt-3">
            {submissions.length} / {assignments.length}
          </p>
          <p className="text-[11px] text-[#667085] mt-1">
            Across {subjects.length} enrolled subject(s)
          </p>
        </div>
      </div>

      {/* Personalized Study Suggestions based on actual performance */}
      <div className="rounded-3xl border border-[#E5EAF0] bg-white p-6 shadow-xs space-y-4">
        <div className="flex items-center justify-between border-b border-slate-100 pb-3">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#3659C9]/10 text-[#3659C9]">
              <Sparkles className="h-4 w-4" />
            </div>
            <div>
              <h2 className="font-display text-base font-extrabold text-[#14243A]">
                Personalized Study Suggestions
              </h2>
              <p className="text-xs text-[#667085]">
                Generated directly from your actual unit-wise practice quiz accuracy and topic performance
              </p>
            </div>
          </div>
        </div>

        {quizAttempts.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-slate-200 bg-slate-50/70 p-6 text-center">
            <p className="text-xs font-bold text-[#14243A]">
              No Practice Quiz Data Available Yet
            </p>
            <p className="text-xs text-[#667085] mt-1 max-w-lg mx-auto">
              Complete at least one Practice Quiz in any of your enrolled subjects to unlock personalized unit-level study suggestions and weak-topic identification.
            </p>
            <Link
              to="/student/practice-quiz"
              className="mt-3 inline-flex items-center gap-1.5 rounded-xl bg-[#3659C9] px-4 py-2 text-xs font-bold text-white hover:bg-[#2e4ea8] transition"
            >
              <span>Start Your First Practice Quiz</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>
        ) : studySuggestions.length === 0 ? (
          <div className="rounded-2xl border border-emerald-200 bg-emerald-50/60 p-4 flex items-start gap-3">
            <CheckCircle2 className="h-5 w-5 text-emerald-600 shrink-0 mt-0.5" />
            <div>
              <p className="text-xs font-bold text-emerald-950">
                Strong Performance Across All Attempted Units!
              </p>
              <p className="text-xs text-emerald-800 mt-0.5">
                You have maintained 75%+ accuracy in all units attempted so far. Continue practicing unexplored units or try Hard difficulty quizzes to test deeper conceptual mastery.
              </p>
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {studySuggestions.map((sug) => (
              <div
                key={sug.id}
                className={`rounded-2xl border p-4 flex flex-col justify-between gap-3 ${
                  sug.priority === 'HIGH'
                    ? 'border-red-200 bg-red-50/50'
                    : sug.priority === 'MEDIUM'
                    ? 'border-amber-200 bg-amber-50/50'
                    : 'border-blue-200 bg-blue-50/50'
                }`}
              >
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <span
                      className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[10px] font-extrabold uppercase tracking-wider ${
                        sug.priority === 'HIGH'
                          ? 'bg-red-100 text-red-800'
                          : sug.priority === 'MEDIUM'
                          ? 'bg-amber-100 text-amber-800'
                          : 'bg-blue-100 text-blue-800'
                      }`}
                    >
                      <AlertTriangle className="h-3 w-3" />
                      {sug.priority === 'HIGH'
                        ? 'Priority Revision Needed'
                        : sug.priority === 'MEDIUM'
                        ? 'Recommended Revision'
                        : 'Next Step'}
                    </span>
                    <span className="font-mono text-[11px] font-bold text-[#667085]">
                      {sug.subjectCode} · Unit {sug.unitNumber}
                    </span>
                  </div>
                  <h3 className="font-display text-sm font-extrabold text-[#14243A]">
                    {sug.title}
                  </h3>
                  <p className="text-xs text-[#475467] leading-relaxed">{sug.message}</p>
                </div>

                <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-black/5">
                  <Link
                    to={`/student/smart-revision?subject=${encodeURIComponent(
                      sug.subjectCode
                    )}&unit=${sug.unitNumber}`}
                    className="inline-flex items-center gap-1 rounded-lg bg-white border border-slate-200 px-2.5 py-1.5 text-[11px] font-bold text-[#14243A] hover:bg-slate-50 transition"
                  >
                    <Sparkles className="h-3 w-3 text-[#3659C9]" />
                    <span>Smart Revision (Unit {sug.unitNumber})</span>
                  </Link>
                  <Link
                    to={`/student/notes?subject=${encodeURIComponent(
                      sug.subjectCode
                    )}&unit=${sug.unitNumber}`}
                    className="inline-flex items-center gap-1 rounded-lg bg-white border border-slate-200 px-2.5 py-1.5 text-[11px] font-bold text-[#14243A] hover:bg-slate-50 transition"
                  >
                    <BookOpen className="h-3 w-3 text-[#268F83]" />
                    <span>Study Notes</span>
                  </Link>
                  <Link
                    to={`/student/practice-quiz?subject=${encodeURIComponent(
                      sug.subjectCode
                    )}&unit=${sug.unitNumber}`}
                    className="inline-flex items-center gap-1 rounded-lg bg-[#3659C9] px-2.5 py-1.5 text-[11px] font-bold text-white hover:bg-[#2e4ea8] transition"
                  >
                    <span>Practice Unit {sug.unitNumber}</span>
                  </Link>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Strong vs Weak Units Summary */}
      {quizAttempts.length > 0 && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {/* Strong Units */}
          <div className="rounded-3xl border border-[#E5EAF0] bg-white p-6 shadow-xs space-y-3">
            <div className="flex items-center gap-2">
              <CheckCircle2 className="h-5 w-5 text-emerald-600" />
              <h3 className="font-display text-base font-extrabold text-[#14243A]">
                Strong Units & Topics (75%+ Accuracy)
              </h3>
            </div>
            {strongUnits.length === 0 ? (
              <p className="text-xs text-[#667085] py-4">
                No units have reached 75%+ average accuracy yet. Keep practicing to build mastery!
              </p>
            ) : (
              <div className="space-y-2.5">
                {strongUnits.map((u) => (
                  <div
                    key={`${u.subjectCode}_${u.unitNumber}`}
                    className="flex items-center justify-between rounded-2xl border border-emerald-100 bg-emerald-50/40 px-4 py-3"
                  >
                    <div>
                      <p className="text-xs font-extrabold text-[#14243A]">
                        {u.subjectName} ({u.subjectCode}) — Unit {u.unitNumber}
                      </p>
                      <p className="text-[11px] text-[#667085]">
                        {u.unitTitle} · {u.attempts} quiz attempt(s)
                      </p>
                    </div>
                    <span className="font-mono text-sm font-extrabold text-emerald-700 bg-emerald-100 px-2.5 py-1 rounded-lg">
                      {u.avgAccuracy}%
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Weak Units */}
          <div className="rounded-3xl border border-[#E5EAF0] bg-white p-6 shadow-xs space-y-3">
            <div className="flex items-center gap-2">
              <AlertTriangle className="h-5 w-5 text-amber-600" />
              <h3 className="font-display text-base font-extrabold text-[#14243A]">
                Units Needing Focus (&lt;65% Accuracy)
              </h3>
            </div>
            {weakUnits.length === 0 ? (
              <p className="text-xs text-[#667085] py-4">
                None of your attempted units are below 65% accuracy. Great job!
              </p>
            ) : (
              <div className="space-y-2.5">
                {weakUnits.map((u) => (
                  <div
                    key={`${u.subjectCode}_${u.unitNumber}`}
                    className="flex items-center justify-between rounded-2xl border border-amber-200 bg-amber-50/40 px-4 py-3"
                  >
                    <div>
                      <p className="text-xs font-extrabold text-[#14243A]">
                        {u.subjectName} ({u.subjectCode}) — Unit {u.unitNumber}
                      </p>
                      <p className="text-[11px] text-[#667085]">
                        {u.unitTitle} · {u.attempts} quiz attempt(s)
                      </p>
                    </div>
                    <span className="font-mono text-sm font-extrabold text-amber-800 bg-amber-100 px-2.5 py-1 rounded-lg">
                      {u.avgAccuracy}%
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Subject-wise & Unit-wise Matrix */}
      <div className="rounded-3xl border border-[#E5EAF0] bg-white p-6 shadow-xs space-y-4">
        <div className="flex items-center justify-between border-b border-slate-100 pb-3">
          <div className="flex items-center gap-2">
            <BarChart3 className="h-5 w-5 text-[#3659C9]" />
            <h2 className="font-display text-base font-extrabold text-[#14243A]">
              Subject-Wise & Unit-Wise Performance Breakdown
            </h2>
          </div>
        </div>

        {loading ? (
          <p className="text-xs text-[#667085] py-6 text-center">
            Loading subject performance records...
          </p>
        ) : subjectBreakdown.length === 0 ? (
          <p className="text-xs text-[#667085] py-6 text-center">
            No subjects found for your enrolled department and semester.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 text-[11px] font-extrabold uppercase tracking-wider text-[#667085] bg-slate-50">
                  <th className="py-3 px-4">Subject</th>
                  <th className="py-3 px-3 text-center">Quizzes</th>
                  <th className="py-3 px-3 text-center">Avg Accuracy</th>
                  <th className="py-3 px-3 text-center">Unit 1</th>
                  <th className="py-3 px-3 text-center">Unit 2</th>
                  <th className="py-3 px-3 text-center">Unit 3</th>
                  <th className="py-3 px-3 text-center">Unit 4</th>
                  <th className="py-3 px-3 text-center">Assignments</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {subjectBreakdown.map((sub) => (
                  <tr key={sub.code} className="hover:bg-slate-50/80">
                    <td className="py-3.5 px-4">
                      <p className="font-bold text-[#14243A]">{sub.name}</p>
                      <p className="font-mono text-[11px] text-[#667085]">{sub.code}</p>
                    </td>
                    <td className="py-3.5 px-3 text-center font-mono font-bold text-[#14243A]">
                      {sub.quizCount}
                    </td>
                    <td className="py-3.5 px-3 text-center">
                      {sub.quizAccuracy !== null ? (
                        <span
                          className={`inline-block font-mono font-bold px-2.5 py-1 rounded-lg ${
                            sub.quizAccuracy >= 75
                              ? 'bg-emerald-50 text-emerald-700'
                              : sub.quizAccuracy >= 60
                              ? 'bg-blue-50 text-blue-700'
                              : 'bg-amber-50 text-amber-700'
                          }`}
                        >
                          {sub.quizAccuracy}%
                        </span>
                      ) : (
                        <span className="text-slate-400">—</span>
                      )}
                    </td>
                    {sub.unitStats.map((u) => (
                      <td key={u.unitNumber} className="py-3.5 px-3 text-center">
                        {u.accuracy !== null ? (
                          <div>
                            <span
                              className={`font-mono font-bold ${
                                u.accuracy >= 75
                                  ? 'text-emerald-700'
                                  : u.accuracy >= 60
                                  ? 'text-[#3659C9]'
                                  : 'text-amber-700'
                              }`}
                            >
                              {u.accuracy}%
                            </span>
                            <span className="block text-[10px] text-slate-400">
                              ({u.attempts}x)
                            </span>
                          </div>
                        ) : (
                          <span className="text-slate-300 text-[11px]">Not attempted</span>
                        )}
                      </td>
                    ))}
                    <td className="py-3.5 px-3 text-center font-mono font-bold text-[#14243A]">
                      {sub.assignmentSubmitted}/{sub.assignmentTotal}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Progress Over Time & Quiz Attempt History */}
      <div className="rounded-3xl border border-[#E5EAF0] bg-white p-6 shadow-xs space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 border-b border-slate-100 pb-3">
          <div className="flex items-center gap-2">
            <TrendingUp className="h-5 w-5 text-[#268F83]" />
            <div>
              <h2 className="font-display text-base font-extrabold text-[#14243A]">
                Progress Over Time & Quiz Attempt History
              </h2>
              <p className="text-xs text-[#667085]">
                Complete log of your submitted practice quizzes and accuracy progression
              </p>
            </div>
          </div>

          <select
            value={selectedSubjectFilter}
            onChange={(e) => setSelectedSubjectFilter(e.target.value)}
            className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-bold text-[#14243A] focus:border-[#3659C9] focus:bg-white focus:outline-none"
          >
            <option value="ALL">All Enrolled Subjects</option>
            {subjects.map((s: any) => (
              <option key={s.code} value={s.code}>
                {s.code} — {s.name}
              </option>
            ))}
          </select>
        </div>

        {filteredAttempts.length === 0 ? (
          <p className="text-xs text-[#667085] py-6 text-center">
            No quiz attempts recorded for the selected subject filter.
          </p>
        ) : (
          <>
            {/* Visual Bar Progression */}
            <div className="rounded-2xl border border-slate-100 bg-slate-50/60 p-4">
              <p className="text-[11px] font-bold uppercase tracking-wider text-[#667085] mb-3">
                Accuracy Progression (Oldest → Latest Attempt)
              </p>
              <div className="flex items-end gap-2 h-28 overflow-x-auto pb-2">
                {chronologicalAttempts.map((att: any, idx: number) => {
                  const acc = Math.max(5, Math.min(100, Number(att.accuracy) || 0));
                  return (
                    <div
                      key={att.id || idx}
                      className="flex flex-col items-center gap-1 min-w-[44px]"
                      title={`${att.subjectCode} Unit ${att.unitNumber} (${att.difficulty}): ${att.accuracy}%`}
                    >
                      <span className="font-mono text-[10px] font-bold text-[#14243A]">
                        {att.accuracy}%
                      </span>
                      <div className="w-7 bg-slate-200/70 rounded-t-lg h-16 flex items-end overflow-hidden">
                        <div
                          style={{ height: `${acc}%` }}
                          className={`w-full rounded-t-lg transition-all ${
                            acc >= 75
                              ? 'bg-emerald-500'
                              : acc >= 60
                              ? 'bg-[#3659C9]'
                              : 'bg-amber-500'
                          }`}
                        />
                      </div>
                      <span className="font-mono text-[9px] text-[#667085] truncate max-w-[44px]">
                        U{att.unitNumber}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Detailed Table */}
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 text-[11px] font-extrabold uppercase tracking-wider text-[#667085] bg-slate-50">
                    <th className="py-2.5 px-3">Date</th>
                    <th className="py-2.5 px-3">Subject</th>
                    <th className="py-2.5 px-3">Unit</th>
                    <th className="py-2.5 px-3">Difficulty</th>
                    <th className="py-2.5 px-3 text-center">Marks / Score</th>
                    <th className="py-2.5 px-3 text-center">Accuracy</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs">
                  {filteredAttempts.map((att: any) => {
                    const dt = att.createdAt?.seconds
                      ? new Date(att.createdAt.seconds * 1000).toLocaleDateString('en-IN', {
                          day: '2-digit',
                          month: 'short',
                          year: 'numeric',
                        })
                      : 'Recent';
                    return (
                      <tr key={att.id} className="hover:bg-slate-50">
                        <td className="py-3 px-3 font-mono text-[11px] text-[#667085]">
                          <span className="inline-flex items-center gap-1">
                            <Clock className="h-3 w-3" />
                            {dt}
                          </span>
                        </td>
                        <td className="py-3 px-3">
                          <span className="font-bold text-[#14243A]">{att.subjectName}</span>
                          <span className="ml-1.5 font-mono text-[11px] text-[#667085]">
                            ({att.subjectCode})
                          </span>
                        </td>
                        <td className="py-3 px-3 font-bold text-[#14243A]">
                          Unit {att.unitNumber}
                        </td>
                        <td className="py-3 px-3">
                          <span className="rounded-md bg-slate-100 px-2 py-0.5 text-[11px] font-bold text-[#14243A]">
                            {att.difficulty || 'Medium'}
                          </span>
                        </td>
                        <td className="py-3 px-3 text-center font-mono font-bold text-[#14243A]">
                          {att.score} / {att.totalQuestions}
                        </td>
                        <td className="py-3 px-3 text-center">
                          <span
                            className={`inline-block font-mono font-bold px-2.5 py-0.5 rounded-lg ${
                              Number(att.accuracy) >= 75
                                ? 'bg-emerald-50 text-emerald-700'
                                : Number(att.accuracy) >= 60
                                ? 'bg-blue-50 text-blue-700'
                                : 'bg-amber-50 text-amber-700'
                            }`}
                          >
                            {att.accuracy}%
                          </span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </>
        )}
      </div>

      {/* Recorded Academic Evaluations (if faculty has published CIE/SEE assessments for this student) */}
      {assessments.length > 0 && (
        <div className="rounded-3xl border border-[#E5EAF0] bg-white p-6 shadow-xs space-y-4">
          <h2 className="font-display text-base font-extrabold text-[#14243A]">
            Official Faculty Evaluations & Assessment Records
          </h2>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 text-[11px] font-extrabold uppercase tracking-wider text-[#667085] bg-slate-50">
                  <th className="py-2.5 px-3">Subject</th>
                  <th className="py-2.5 px-3">Assessment / Exam</th>
                  <th className="py-2.5 px-3 text-center">Marks Obtained</th>
                  <th className="py-2.5 px-3 text-center">Max Marks</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {assessments.map((a: any) => (
                  <tr key={a.id}>
                    <td className="py-3 px-3 font-bold text-[#14243A]">
                      {a.subjectName || a.subjectCode}
                    </td>
                    <td className="py-3 px-3 text-[#667085]">
                      {a.examType || a.assessmentName || 'CIE Evaluation'}
                    </td>
                    <td className="py-3 px-3 text-center font-mono font-bold text-[#14243A]">
                      {a.marksObtained ?? a.score ?? '—'}
                    </td>
                    <td className="py-3 px-3 text-center font-mono text-[#667085]">
                      {a.maxMarks ?? 40}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
