import React, { useState, useEffect, useMemo, useRef } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { useStudentAcademicData } from '../../lib/useStudentAcademicData';
import {
  MessageSquare,
  Send,
  Sparkles,
  BookOpen,
  Loader2,
  Trash2,
  CheckCircle2,
  AlertCircle,
  Layers,
} from 'lucide-react';

interface ChatMessage {
  id: string;
  role: 'user' | 'model';
  text: string;
  referencedUnit?: string;
  referencedTopics?: string[];
  isWithinSyllabus?: boolean;
  timestamp: string;
}

export default function StudentDoubtTutor() {
  const { studentProfile, user } = useAuth();
  const [searchParams] = useSearchParams();
  const initialSubject = searchParams.get('subject') || '';

  const {
    subjects,
    loading,
    getSyllabusForSubject,
  } = useStudentAcademicData(studentProfile, user?.uid);

  const [selectedSubjectCode, setSelectedSubjectCode] = useState<string>(initialSubject || '');
  const [selectedUnit, setSelectedUnit] = useState<string>('ALL');
  const [questionInput, setQuestionInput] = useState<string>('');
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [asking, setAsking] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);

  const chatEndRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (initialSubject && subjects.some((s) => s.code === initialSubject)) {
      setSelectedSubjectCode(initialSubject);
    } else if (subjects.length > 0 && !selectedSubjectCode) {
      setSelectedSubjectCode(subjects[0].code);
    }
  }, [subjects, initialSubject, selectedSubjectCode]);

  const activeSubject = useMemo(
    () => subjects.find((s) => s.code === selectedSubjectCode) || null,
    [subjects, selectedSubjectCode]
  );

  const activeSyllabus = useMemo(
    () => (selectedSubjectCode ? getSyllabusForSubject(selectedSubjectCode) : null),
    [selectedSubjectCode, getSyllabusForSubject]
  );

  const displayedUnits = useMemo(() => {
    if (!activeSyllabus || !Array.isArray(activeSyllabus.units)) return [];
    if (selectedUnit === 'ALL') return activeSyllabus.units;
    return activeSyllabus.units.filter(
      (u: any) => Number(u.unitNumber) === Number(selectedUnit)
    );
  }, [activeSyllabus, selectedUnit]);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, asking]);

  const handleSendQuestion = async (e?: React.FormEvent, presetQuestion?: string) => {
    if (e) e.preventDefault();
    const qText = (presetQuestion ?? questionInput).trim();
    if (!qText || asking || !studentProfile) return;

    setError(null);
    const userMsg: ChatMessage = {
      id: `user_${Date.now()}`,
      role: 'user',
      text: qText,
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
    };

    const nextMessages = [...messages, userMsg];
    setMessages(nextMessages);
    if (!presetQuestion) setQuestionInput('');
    setAsking(true);

    try {
      const resp = await fetch('/api/student/doubt-tutor', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          subjectCode: activeSubject?.code || '',
          subjectName: activeSubject?.name || '',
          department: studentProfile.department,
          semester: studentProfile.semester,
          selectedUnit,
          syllabusUnits: activeSyllabus?.units || [],
          courseOutcomes: activeSyllabus?.courseOutcomes || [],
          question: qText,
          history: nextMessages.map((m) => ({ role: m.role, text: m.text })),
        }),
      });

      const data = await resp.json();
      if (!resp.ok) {
        throw new Error(data.error || 'Failed to get response from AI Doubt Tutor.');
      }

      const tutorMsg: ChatMessage = {
        id: `model_${Date.now()}`,
        role: 'model',
        text: data.answer || 'No explanation returned.',
        referencedUnit: data.referencedUnit,
        referencedTopics: data.referencedTopics || [],
        isWithinSyllabus: data.isWithinSyllabus,
        timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      };

      setMessages((prev) => [...prev, tutorMsg]);
    } catch (err: any) {
      setError(err.message || 'Could not reach AI Doubt Tutor.');
    } finally {
      setAsking(false);
    }
  };

  // Sample quick-doubt prompts derived strictly from actual uploaded syllabus topics
  const syllabusTopicPrompts = useMemo(() => {
    if (!displayedUnits || displayedUnits.length === 0) return [];
    const prompts: string[] = [];
    for (const u of displayedUnits) {
      const topics = String(u.topics || u.title || '')
        .split(/[,;.\n]+/)
        .map((t) => t.trim())
        .filter((t) => t.length > 3);
      for (const t of topics.slice(0, 2)) {
        prompts.push(`Explain "${t}" from Unit ${u.unitNumber} with a clear example.`);
      }
    }
    return prompts.slice(0, 4);
  }, [displayedUnits]);

  if (!studentProfile) return null;

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-extrabold text-[#14243A]">
            AI Academic Doubt Tutor
          </h1>
          <p className="text-xs text-[#667085] mt-1">
            Ask academic questions grounded in your Semester {studentProfile.semester} subject
            syllabus for step-by-step explanations and examples.
          </p>
        </div>

        {messages.length > 0 && (
          <button
            type="button"
            onClick={() => setMessages([])}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-bold text-[#667085] hover:bg-slate-50 hover:text-red-600 transition cursor-pointer"
          >
            <Trash2 className="h-3.5 w-3.5" />
            <span>Clear Conversation</span>
          </button>
        )}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Left Context Column: Subject & Syllabus Context */}
        <div className="lg:col-span-4 space-y-4">
          <div className="rounded-3xl border border-[#E5EAF0] bg-white p-5 shadow-xs space-y-4 text-xs">
            <div className="flex items-center gap-2 border-b border-slate-100 pb-3">
              <BookOpen className="h-4 w-4 text-[#3659C9]" />
              <h2 className="font-display text-sm font-extrabold text-[#14243A]">
                Subject & Unit Context
              </h2>
            </div>

            <div>
              <label className="block font-bold text-[#14243A] mb-1">
                Enrolled Subject (Sem {studentProfile.semester})
              </label>
              <select
                value={selectedSubjectCode}
                onChange={(e) => setSelectedSubjectCode(e.target.value)}
                className="w-full rounded-xl border border-slate-200 bg-slate-50 p-2.5 font-bold text-[#14243A] focus:border-[#3659C9] focus:outline-none"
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

            <div>
              <label className="block font-bold text-[#14243A] mb-1">Unit Focus</label>
              <div className="grid grid-cols-5 gap-1 rounded-xl border border-slate-200 bg-slate-50 p-1">
                {[
                  { val: 'ALL', label: 'All' },
                  { val: '1', label: 'U1' },
                  { val: '2', label: 'U2' },
                  { val: '3', label: 'U3' },
                  { val: '4', label: 'U4' },
                ].map((u) => (
                  <button
                    key={u.val}
                    type="button"
                    onClick={() => setSelectedUnit(u.val)}
                    className={`rounded-lg py-1.5 text-xs font-bold transition cursor-pointer ${
                      selectedUnit === u.val
                        ? 'bg-[#142B45] text-white shadow-2xs'
                        : 'text-[#667085] hover:text-[#14243A]'
                    }`}
                  >
                    {u.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Loaded Syllabus Topics Preview */}
            <div className="space-y-2 pt-2 border-t border-slate-100">
              <div className="flex items-center justify-between">
                <span className="font-bold text-[#14243A] flex items-center gap-1.5">
                  <Layers className="h-3.5 w-3.5 text-[#268F83]" />
                  <span>Loaded Syllabus Topics</span>
                </span>
                <span
                  className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                    displayedUnits.length > 0
                      ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                      : 'bg-amber-50 text-amber-800 border border-amber-200'
                  }`}
                >
                  {displayedUnits.length > 0 ? 'Grounded' : 'No Syllabus Yet'}
                </span>
              </div>

              {loading ? (
                <p className="text-[#667085]">Loading syllabus...</p>
              ) : displayedUnits.length === 0 ? (
                <p className="text-[11px] text-[#667085] leading-relaxed bg-slate-50 p-3 rounded-xl border border-slate-200">
                  No official syllabus units have been uploaded for{' '}
                  <strong>{activeSubject?.code || 'this subject'}</strong>{' '}
                  {selectedUnit !== 'ALL' ? `(Unit ${selectedUnit})` : ''} yet. The tutor will
                  explicitly inform you when syllabus data is unavailable.
                </p>
              ) : (
                <div className="max-h-72 overflow-y-auto space-y-2 pr-1">
                  {displayedUnits.map((u: any) => (
                    <div
                      key={u.unitNumber}
                      className="rounded-xl border border-slate-200 bg-slate-50 p-2.5 space-y-1"
                    >
                      <p className="font-bold text-[#14243A]">
                        Unit {u.unitNumber}: {u.title || `Unit ${u.unitNumber}`}
                      </p>
                      <p className="text-[11px] text-[#667085] leading-relaxed">{u.topics}</p>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Right Chat Column */}
        <div className="lg:col-span-8 flex flex-col rounded-3xl border border-[#E5EAF0] bg-white shadow-xs overflow-hidden min-h-[540px]">
          {/* Chat Top Bar */}
          <div className="border-b border-slate-100 bg-slate-50/70 px-6 py-3.5 flex items-center justify-between">
            <div className="flex items-center gap-2.5">
              <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#142B45] text-white">
                <Sparkles className="h-4 w-4 text-[#268F83]" />
              </div>
              <div>
                <h3 className="font-display text-sm font-extrabold text-[#14243A]">
                  {activeSubject
                    ? `${activeSubject.code} — ${activeSubject.name}`
                    : 'Academic Doubt Tutor'}
                </h3>
                <p className="text-[11px] text-[#667085]">
                  Scope: {selectedUnit === 'ALL' ? 'All Units (I–IV)' : `Unit ${selectedUnit}`} ·
                  Strict Syllabus Grounding
                </p>
              </div>
            </div>
          </div>

          {/* Messages Viewport */}
          <div className="flex-grow p-6 space-y-4 overflow-y-auto max-h-[460px]">
            {messages.length === 0 ? (
              <div className="py-10 text-center space-y-4 max-w-lg mx-auto">
                <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-[#3659C9]/10 text-[#3659C9]">
                  <MessageSquare className="h-6 w-6" />
                </div>
                <div className="space-y-1">
                  <h4 className="font-display text-base font-bold text-[#14243A]">
                    Ask Any Academic Doubt on {activeSubject?.code || 'Your Subject'}
                  </h4>
                  <p className="text-xs text-[#667085] leading-relaxed">
                    Select a subject and unit on the left, then type your question below. I will
                    answer using your official uploaded syllabus with clear explanations and
                    examples.
                  </p>
                </div>

                {syllabusTopicPrompts.length > 0 && (
                  <div className="space-y-2 text-left pt-2">
                    <p className="text-[10px] font-extrabold uppercase tracking-wider text-[#667085] text-center">
                      Suggested Questions from Your Uploaded Syllabus
                    </p>
                    <div className="grid grid-cols-1 gap-2">
                      {syllabusTopicPrompts.map((prompt, idx) => (
                        <button
                          key={idx}
                          type="button"
                          onClick={() => handleSendQuestion(undefined, prompt)}
                          className="rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs font-medium text-[#14243A] hover:border-[#3659C9] hover:bg-white transition text-left cursor-pointer"
                        >
                          {prompt}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            ) : (
              messages.map((m) => (
                <div
                  key={m.id}
                  className={`flex flex-col ${
                    m.role === 'user' ? 'items-end' : 'items-start'
                  }`}
                >
                  <div
                    className={`max-w-2xl rounded-2xl p-4 text-xs leading-relaxed space-y-2 ${
                      m.role === 'user'
                        ? 'bg-[#142B45] text-white'
                        : 'border border-slate-200 bg-slate-50 text-[#14243A]'
                    }`}
                  >
                    {m.role === 'model' && (
                      <div className="flex flex-wrap items-center gap-2 border-b border-slate-200/80 pb-2 mb-1">
                        <span className="inline-flex items-center gap-1 rounded-md bg-[#3659C9]/10 px-2 py-0.5 text-[10px] font-bold text-[#3659C9]">
                          <CheckCircle2 className="h-3 w-3" />
                          <span>{m.referencedUnit || 'Syllabus Tutor'}</span>
                        </span>
                        {m.referencedTopics &&
                          m.referencedTopics.slice(0, 3).map((t, idx) => (
                            <span
                              key={idx}
                              className="rounded-md bg-white border border-slate-200 px-2 py-0.5 text-[10px] font-semibold text-[#667085]"
                            >
                              {t}
                            </span>
                          ))}
                      </div>
                    )}
                    <div className="whitespace-pre-wrap">{m.text}</div>
                    <p
                      className={`text-[10px] ${
                        m.role === 'user' ? 'text-slate-300 text-right' : 'text-slate-400'
                      }`}
                    >
                      {m.timestamp}
                    </p>
                  </div>
                </div>
              ))
            )}

            {asking && (
              <div className="flex items-center gap-2.5 rounded-2xl border border-slate-200 bg-slate-50 p-4 text-xs font-bold text-[#14243A] max-w-xs">
                <Loader2 className="h-4 w-4 animate-spin text-[#3659C9]" />
                <span>Consulting syllabus & preparing explanation...</span>
              </div>
            )}

            {error && (
              <div className="flex items-center gap-2 rounded-xl border border-red-200 bg-red-50 p-3 text-xs font-bold text-red-700">
                <AlertCircle className="h-4 w-4 shrink-0" />
                <span>{error}</span>
              </div>
            )}

            <div ref={chatEndRef} />
          </div>

          {/* Input Form */}
          <form
            onSubmit={(e) => handleSendQuestion(e)}
            className="border-t border-slate-100 bg-white p-4 flex items-center gap-3"
          >
            <input
              type="text"
              placeholder={`Ask an academic doubt about ${
                activeSubject ? `${activeSubject.code} (${activeSubject.name})` : 'your subject'
              }...`}
              value={questionInput}
              onChange={(e) => setQuestionInput(e.target.value)}
              disabled={asking}
              className="flex-grow rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-xs text-[#14243A] focus:border-[#3659C9] focus:bg-white focus:outline-none"
            />
            <button
              type="submit"
              disabled={asking || !questionInput.trim()}
              className="inline-flex items-center gap-2 rounded-xl bg-[#3659C9] px-5 py-3 text-xs font-bold text-white hover:bg-[#2e4ea8] transition disabled:opacity-60 cursor-pointer shrink-0"
            >
              <Send className="h-3.5 w-3.5" />
              <span>Ask Tutor</span>
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}
