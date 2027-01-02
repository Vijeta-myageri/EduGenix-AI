import { useState, useEffect, useMemo } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { useStudentAcademicData, resolveUnitNumberFromRecord } from '../../lib/useStudentAcademicData';
import { getDepartmentName } from '../../lib/departments';
import { openOrDownloadDocument } from '../../lib/documentStorage';
import {
  BookOpen,
  FileText,
  ClipboardList,
  Database,
  Sparkles,
  ExternalLink,
  Loader2,
  User,
  Layers,
  CheckCircle2,
  ArrowRight,
  BrainCircuit,
  MessageSquare,
} from 'lucide-react';

type SubjectDetailTab = 'UNITS' | 'SYLLABUS' | 'NOTES' | 'ASSIGNMENTS' | 'QUESTION_BANK';

export default function StudentSubjects() {
  const { studentProfile, user } = useAuth();
  const {
    subjects,
    facultyNotes,
    assignments,
    questionBank,
    loading,
    getSyllabusForSubject,
  } = useStudentAcademicData(studentProfile, user?.uid);

  const [selectedSubjectCode, setSelectedSubjectCode] = useState<string>('');
  const [activeTab, setActiveTab] = useState<SubjectDetailTab>('UNITS');

  useEffect(() => {
    if (subjects.length > 0 && !selectedSubjectCode) {
      setSelectedSubjectCode(subjects[0].code);
    } else if (
      selectedSubjectCode &&
      subjects.length > 0 &&
      !subjects.some((s) => s.code === selectedSubjectCode)
    ) {
      setSelectedSubjectCode(subjects[0].code);
    }
  }, [subjects, selectedSubjectCode]);

  const activeSubject = useMemo(
    () => subjects.find((s) => s.code === selectedSubjectCode) || null,
    [subjects, selectedSubjectCode]
  );

  const activeSyllabus = useMemo(
    () => (selectedSubjectCode ? getSyllabusForSubject(selectedSubjectCode) : null),
    [selectedSubjectCode, getSyllabusForSubject]
  );

  const subjectNotes = useMemo(
    () =>
      facultyNotes.filter(
        (n) => String(n.subjectCode || '').toUpperCase() === selectedSubjectCode.toUpperCase()
      ),
    [facultyNotes, selectedSubjectCode]
  );

  const subjectAssignments = useMemo(
    () =>
      assignments.filter(
        (a) => String(a.subjectCode || '').toUpperCase() === selectedSubjectCode.toUpperCase()
      ),
    [assignments, selectedSubjectCode]
  );

  const subjectQuestions = useMemo(
    () =>
      questionBank.filter(
        (q) => String(q.subjectCode || '').toUpperCase() === selectedSubjectCode.toUpperCase()
      ),
    [questionBank, selectedSubjectCode]
  );

  if (!studentProfile) return null;

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-extrabold text-[#14243A]">
            My Enrolled Subjects
          </h1>
          <p className="text-xs text-[#667085] mt-1">
            Official curriculum courses assigned to{' '}
            <strong className="text-[#14243A]">
              {getDepartmentName(studentProfile.department)} — Semester {studentProfile.semester}
            </strong>
            .
          </p>
        </div>

        <div className="inline-flex items-center gap-2 rounded-xl border border-[#E5EAF0] bg-white px-3.5 py-2 text-xs font-bold text-[#14243A] shadow-2xs">
          <BookOpen className="h-4 w-4 text-[#3659C9]" />
          <span>
            {subjects.length} {subjects.length === 1 ? 'Subject' : 'Subjects'} in Sem{' '}
            {studentProfile.semester}
          </span>
        </div>
      </div>

      {loading ? (
        <div className="py-16 text-center">
          <Loader2 className="mx-auto h-8 w-8 animate-spin text-[#3659C9]" />
          <p className="mt-2 text-xs font-bold text-[#14243A]">
            Loading Semester {studentProfile.semester} subjects...
          </p>
        </div>
      ) : subjects.length === 0 ? (
        <div className="rounded-3xl border border-[#E5EAF0] bg-white p-12 text-center shadow-xs space-y-3">
          <BookOpen className="mx-auto h-12 w-12 text-slate-300" />
          <h3 className="font-display text-base font-bold text-[#14243A]">
            No Subjects Assigned for Semester {studentProfile.semester} Yet
          </h3>
          <p className="text-xs text-[#667085] max-w-md mx-auto leading-relaxed">
            No subjects have been configured in Firestore for{' '}
            <strong>{getDepartmentName(studentProfile.department)}</strong> Semester{' '}
            <strong>{studentProfile.semester}</strong> yet. Once your HOD configures the semester
            subjects, they will appear here automatically.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Left Column: Subject Cards List */}
          <div className="lg:col-span-4 space-y-3">
            <p className="text-[11px] font-extrabold uppercase tracking-wider text-[#667085] px-1">
              Select a Subject ({getDepartmentName(studentProfile.department)} · Sem{' '}
              {studentProfile.semester})
            </p>
            {subjects.map((sub) => {
              const isSelected = sub.code === selectedSubjectCode;
              const syl = getSyllabusForSubject(sub.code);
              const unitCount = Array.isArray(syl?.units) ? syl.units.length : 0;
              return (
                <button
                  key={sub.id}
                  type="button"
                  onClick={() => setSelectedSubjectCode(sub.code)}
                  className={`w-full text-left rounded-2xl border p-4 transition cursor-pointer ${
                    isSelected
                      ? 'border-[#3659C9] bg-[#142B45] text-white shadow-md'
                      : 'border-[#E5EAF0] bg-white text-[#14243A] hover:border-[#3659C9]/50'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span
                      className={`font-mono text-xs font-extrabold px-2.5 py-0.5 rounded-lg ${
                        isSelected
                          ? 'bg-[#3659C9] text-white'
                          : 'bg-slate-100 text-[#3659C9]'
                      }`}
                    >
                      {sub.code}
                    </span>
                    <span
                      className={`text-[10px] font-bold ${
                        isSelected ? 'text-[#268F83]' : 'text-[#667085]'
                      }`}
                    >
                      Sem {sub.semester} · {unitCount > 0 ? `${unitCount} Units` : 'Syllabus Pending'}
                    </span>
                  </div>
                  <h3
                    className={`font-display text-sm font-extrabold mt-2 ${
                      isSelected ? 'text-white' : 'text-[#14243A]'
                    }`}
                  >
                    {sub.name}
                  </h3>
                  {sub.assignedFacultyName && (
                    <p
                      className={`mt-1 text-[11px] flex items-center gap-1.5 ${
                        isSelected ? 'text-slate-300' : 'text-[#667085]'
                      }`}
                    >
                      <User className="h-3 w-3 shrink-0" />
                      <span>Faculty: {sub.assignedFacultyName}</span>
                    </p>
                  )}
                </button>
              );
            })}
          </div>

          {/* Right Column: Selected Subject Workspace */}
          <div className="lg:col-span-8 space-y-5">
            {activeSubject && (
              <div className="rounded-3xl border border-[#E5EAF0] bg-white p-6 shadow-xs space-y-5">
                {/* Subject Header Banner */}
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-100 pb-4">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-xs font-black text-[#3659C9] bg-[#3659C9]/10 px-2.5 py-1 rounded-lg">
                        {activeSubject.code}
                      </span>
                      <span className="text-xs font-bold text-[#268F83]">
                        Semester {activeSubject.semester}
                      </span>
                    </div>
                    <h2 className="font-display text-xl font-extrabold text-[#14243A] mt-1.5">
                      {activeSubject.name}
                    </h2>
                    <p className="text-xs text-[#667085] mt-0.5">
                      Instructor:{' '}
                      <strong className="text-[#14243A]">
                        {activeSubject.assignedFacultyName || 'Department Faculty'}
                      </strong>
                    </p>
                  </div>

                  {/* Quick AI Learning Links for this Subject */}
                  <div className="flex flex-wrap items-center gap-2">
                    <Link
                      to={`/student/practice-quiz?subject=${encodeURIComponent(activeSubject.code)}`}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-[#3659C9] px-3 py-2 text-xs font-bold text-white hover:bg-[#2e4ea8] transition"
                    >
                      <BrainCircuit className="h-3.5 w-3.5" />
                      <span>Practice Quiz</span>
                    </Link>
                    <Link
                      to={`/student/doubt-tutor?subject=${encodeURIComponent(activeSubject.code)}`}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-[#268F83] px-3 py-2 text-xs font-bold text-white hover:bg-[#1f776d] transition"
                    >
                      <MessageSquare className="h-3.5 w-3.5" />
                      <span>Ask AI Tutor</span>
                    </Link>
                  </div>
                </div>

                {/* Module Access Tabs */}
                <div className="flex flex-wrap items-center gap-1.5 border-b border-slate-100 pb-3">
                  {[
                    { id: 'UNITS', label: 'Units (I–IV)', icon: Layers },
                    { id: 'SYLLABUS', label: 'Syllabus & COs', icon: FileText },
                    {
                      id: 'NOTES',
                      label: `Notes (${subjectNotes.length})`,
                      icon: BookOpen,
                    },
                    {
                      id: 'ASSIGNMENTS',
                      label: `Assignments (${subjectAssignments.length})`,
                      icon: ClipboardList,
                    },
                    {
                      id: 'QUESTION_BANK',
                      label: `Question Bank (${subjectQuestions.length})`,
                      icon: Database,
                    },
                  ].map((tab) => {
                    const Icon = tab.icon;
                    const isActive = activeTab === tab.id;
                    return (
                      <button
                        key={tab.id}
                        type="button"
                        onClick={() => setActiveTab(tab.id as SubjectDetailTab)}
                        className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-bold transition cursor-pointer ${
                          isActive
                            ? 'bg-[#142B45] text-white shadow-xs'
                            : 'bg-slate-50 text-[#667085] hover:bg-slate-100 hover:text-[#14243A]'
                        }`}
                      >
                        <Icon className="h-3.5 w-3.5" />
                        <span>{tab.label}</span>
                      </button>
                    );
                  })}
                </div>

                {/* Tab 1: Units */}
                {activeTab === 'UNITS' && (
                  <div className="space-y-4">
                    {!activeSyllabus ||
                    !Array.isArray(activeSyllabus.units) ||
                    activeSyllabus.units.length === 0 ? (
                      <div className="rounded-2xl border border-slate-200 bg-slate-50 p-8 text-center space-y-2">
                        <Layers className="mx-auto h-8 w-8 text-slate-400" />
                        <p className="text-xs font-bold text-[#14243A]">
                          No Syllabus Units Uploaded Yet for {activeSubject.code}
                        </p>
                        <p className="text-xs text-[#667085]">
                          Your subject faculty has not uploaded or configured the unit-wise syllabus
                          for {activeSubject.name} yet.
                        </p>
                      </div>
                    ) : (
                      <div className="grid grid-cols-1 gap-3.5">
                        {activeSyllabus.units.map((u: any) => (
                          <div
                            key={u.unitNumber}
                            className="rounded-2xl border border-slate-200 bg-slate-50/70 p-4 space-y-2.5"
                          >
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <div className="flex items-center gap-2">
                                <span className="rounded-lg bg-[#142B45] px-2.5 py-1 font-display text-xs font-extrabold text-white">
                                  UNIT – {u.unitNumber}
                                </span>
                                <h3 className="font-display text-sm font-extrabold text-[#14243A]">
                                  {u.title || `Unit ${u.unitNumber}`}
                                </h3>
                              </div>
                              {u.hours && (
                                <span className="rounded-lg border border-slate-200 bg-white px-2.5 py-0.5 font-mono text-[11px] font-bold text-[#3659C9]">
                                  {u.hours}
                                </span>
                              )}
                            </div>

                            <p className="text-xs text-[#202C3C] leading-relaxed">
                              {u.topics || 'No detailed topics listed for this unit.'}
                            </p>

                            <div className="pt-2 border-t border-slate-200/70 flex flex-wrap items-center gap-2">
                              <Link
                                to={`/student/notes?subject=${encodeURIComponent(
                                  activeSubject.code
                                )}&unit=${u.unitNumber}`}
                                className="inline-flex items-center gap-1 rounded-lg bg-white border border-slate-200 px-2.5 py-1 text-[11px] font-bold text-[#14243A] hover:border-[#3659C9] hover:text-[#3659C9] transition"
                              >
                                <Sparkles className="h-3 w-3 text-[#3659C9]" />
                                <span>AI Study Notes</span>
                              </Link>
                              <Link
                                to={`/student/smart-revision?subject=${encodeURIComponent(
                                  activeSubject.code
                                )}&unit=${u.unitNumber}`}
                                className="inline-flex items-center gap-1 rounded-lg bg-white border border-slate-200 px-2.5 py-1 text-[11px] font-bold text-[#14243A] hover:border-[#268F83] hover:text-[#268F83] transition"
                              >
                                <FileText className="h-3 w-3 text-[#268F83]" />
                                <span>Smart Revision</span>
                              </Link>
                              <Link
                                to={`/student/practice-quiz?subject=${encodeURIComponent(
                                  activeSubject.code
                                )}&unit=${u.unitNumber}`}
                                className="inline-flex items-center gap-1 rounded-lg bg-white border border-slate-200 px-2.5 py-1 text-[11px] font-bold text-[#14243A] hover:border-[#3659C9] hover:text-[#3659C9] transition"
                              >
                                <BrainCircuit className="h-3 w-3 text-[#3659C9]" />
                                <span>Practice Unit {u.unitNumber} Quiz</span>
                              </Link>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                {/* Tab 2: Syllabus & COs */}
                {activeTab === 'SYLLABUS' && (
                  <div className="space-y-4">
                    {!activeSyllabus ? (
                      <div className="rounded-2xl border border-slate-200 bg-slate-50 p-8 text-center space-y-2">
                        <FileText className="mx-auto h-8 w-8 text-slate-400" />
                        <p className="text-xs font-bold text-[#14243A]">
                          Official Syllabus Document Not Uploaded Yet
                        </p>
                        <p className="text-xs text-[#667085]">
                          Once your faculty uploads the official syllabus for {activeSubject.code},
                          you can download the document and view Course Outcomes here.
                        </p>
                      </div>
                    ) : (
                      <>
                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-slate-50 p-4">
                          <div>
                            <span className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-700">
                              <CheckCircle2 className="h-3.5 w-3.5" />
                              <span>Official Faculty-Verified Syllabus</span>
                            </span>
                            <p className="text-xs font-bold text-[#14243A] mt-0.5">
                              {activeSyllabus.fileName || `${activeSubject.code} Official Syllabus`}
                            </p>
                          </div>
                          {activeSyllabus.fileUrl && (
                            <button
                              type="button"
                              onClick={() =>
                                openOrDownloadDocument(
                                  activeSyllabus.fileUrl,
                                  activeSyllabus.fileName
                                )
                              }
                              className="inline-flex items-center gap-1.5 rounded-xl bg-[#142B45] px-3.5 py-2 text-xs font-bold text-white hover:bg-[#1a3556] transition cursor-pointer"
                            >
                              <ExternalLink className="h-3.5 w-3.5 text-[#268F83]" />
                              <span>Download Syllabus File</span>
                            </button>
                          )}
                        </div>

                        {Array.isArray(activeSyllabus.courseOutcomes) &&
                          activeSyllabus.courseOutcomes.length > 0 && (
                            <div className="space-y-2">
                              <h4 className="font-display text-xs font-extrabold uppercase tracking-wider text-[#14243A]">
                                Course Outcomes (COs)
                              </h4>
                              <div className="divide-y divide-slate-100 rounded-2xl border border-slate-200 bg-white overflow-hidden">
                                {activeSyllabus.courseOutcomes.map((co: any, idx: number) => (
                                  <div key={idx} className="p-3.5 flex items-start gap-3 text-xs">
                                    <span className="font-mono font-bold text-[#3659C9] bg-[#3659C9]/10 px-2 py-0.5 rounded shrink-0">
                                      {co.code}
                                    </span>
                                    <p className="text-[#14243A] leading-relaxed">
                                      {co.description}
                                    </p>
                                  </div>
                                ))}
                              </div>
                            </div>
                          )}
                      </>
                    )}
                  </div>
                )}

                {/* Tab 3: Notes */}
                {activeTab === 'NOTES' && (
                  <div className="space-y-4">
                    <div className="flex items-center justify-between">
                      <p className="text-xs font-bold text-[#14243A]">
                        Faculty-Shared Notes for {activeSubject.code}
                      </p>
                      <Link
                        to={`/student/notes?subject=${encodeURIComponent(activeSubject.code)}`}
                        className="inline-flex items-center gap-1 text-xs font-bold text-[#3659C9] hover:underline"
                      >
                        <span>Open Full Notes & AI Note Generator</span>
                        <ArrowRight className="h-3.5 w-3.5" />
                      </Link>
                    </div>

                    {subjectNotes.length === 0 ? (
                      <div className="rounded-2xl border border-slate-200 bg-slate-50 p-6 text-center space-y-2">
                        <p className="text-xs font-bold text-[#14243A]">
                          No Faculty Notes Uploaded for {activeSubject.code} Yet
                        </p>
                        <p className="text-xs text-[#667085]">
                          You can still generate structured AI Study Notes from the official
                          syllabus in the Notes section.
                        </p>
                      </div>
                    ) : (
                      <div className="space-y-2.5">
                        {subjectNotes.map((n) => (
                          <div
                            key={n.id}
                            className="rounded-2xl border border-slate-200 bg-slate-50/70 p-3.5 flex items-center justify-between gap-3 text-xs"
                          >
                            <div>
                              <span className="font-mono font-bold text-[#268F83]">
                                {n.unitNumber || 'General'}
                              </span>
                              <p className="font-bold text-[#14243A] mt-0.5">{n.title}</p>
                              {n.description && (
                                <p className="text-[11px] text-[#667085]">{n.description}</p>
                              )}
                            </div>
                            {n.fileUrl && (
                              <button
                                type="button"
                                onClick={() => openOrDownloadDocument(n.fileUrl, n.fileName)}
                                className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-bold text-[#14243A] hover:bg-slate-100 cursor-pointer shrink-0"
                              >
                                <ExternalLink className="h-3.5 w-3.5 text-[#268F83]" />
                                <span>Download</span>
                              </button>
                            )}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                {/* Tab 4: Assignments */}
                {activeTab === 'ASSIGNMENTS' && (
                  <div className="space-y-4">
                    <div className="flex items-center justify-between">
                      <p className="text-xs font-bold text-[#14243A]">
                        Published Assignments for {activeSubject.code}
                      </p>
                      <Link
                        to={`/student/assignments?subject=${encodeURIComponent(activeSubject.code)}`}
                        className="inline-flex items-center gap-1 text-xs font-bold text-[#3659C9] hover:underline"
                      >
                        <span>Manage & Submit Assignments</span>
                        <ArrowRight className="h-3.5 w-3.5" />
                      </Link>
                    </div>

                    {subjectAssignments.length === 0 ? (
                      <div className="rounded-2xl border border-slate-200 bg-slate-50 p-6 text-center text-xs text-[#667085]">
                        No assignments published for {activeSubject.code} yet.
                      </div>
                    ) : (
                      <div className="space-y-2.5">
                        {subjectAssignments.map((a) => (
                          <div
                            key={a.id}
                            className="rounded-2xl border border-slate-200 bg-slate-50/70 p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs"
                          >
                            <div>
                              <p className="font-bold text-[#14243A]">{a.title}</p>
                              {a.instructions && (
                                <p className="text-[11px] text-[#667085] mt-0.5">
                                  {a.instructions}
                                </p>
                              )}
                              {a.dueDate && (
                                <span className="inline-block mt-1 text-[10px] font-bold text-amber-800 bg-amber-100 px-2 py-0.5 rounded">
                                  Due Date: {a.dueDate}
                                </span>
                              )}
                            </div>
                            <Link
                              to={`/student/assignments?subject=${encodeURIComponent(
                                activeSubject.code
                              )}`}
                              className="inline-flex items-center gap-1 rounded-xl bg-[#142B45] px-3 py-1.5 text-xs font-bold text-white hover:bg-[#1a3556] shrink-0"
                            >
                              <span>View / Submit</span>
                              <ArrowRight className="h-3 w-3" />
                            </Link>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                {/* Tab 5: Question Bank */}
                {activeTab === 'QUESTION_BANK' && (
                  <div className="space-y-4">
                    <div className="flex items-center justify-between">
                      <p className="text-xs font-bold text-[#14243A]">
                        Question Bank Items for {activeSubject.code} ({subjectQuestions.length})
                      </p>
                      <Link
                        to={`/student/question-bank?subject=${encodeURIComponent(
                          activeSubject.code
                        )}`}
                        className="inline-flex items-center gap-1 text-xs font-bold text-[#3659C9] hover:underline"
                      >
                        <span>Open Question Bank & PDF/Word Export</span>
                        <ArrowRight className="h-3.5 w-3.5" />
                      </Link>
                    </div>

                    {subjectQuestions.length === 0 ? (
                      <div className="rounded-2xl border border-slate-200 bg-slate-50 p-6 text-center text-xs text-[#667085]">
                        No questions have been added to the Question Bank for {activeSubject.code}{' '}
                        yet.
                      </div>
                    ) : (
                      <div className="space-y-2">
                        {subjectQuestions.slice(0, 6).map((q) => {
                          const uNum = resolveUnitNumberFromRecord(q);
                          return (
                            <div
                              key={q.id}
                              className="rounded-2xl border border-slate-200 bg-slate-50/70 p-3 text-xs flex items-start justify-between gap-3"
                            >
                              <div className="space-y-1">
                                <span className="inline-block rounded bg-[#142B45] px-2 py-0.5 text-[10px] font-bold text-white">
                                  Unit {uNum}
                                </span>
                                <p className="font-medium text-[#14243A]">{q.questionText}</p>
                              </div>
                              <span className="font-mono font-bold text-[#3659C9] shrink-0">
                                {q.marks}M
                              </span>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
