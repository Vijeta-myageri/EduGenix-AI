import React, { useState, useEffect, useMemo } from 'react';
import { Link } from 'react-router-dom';
import { collection, onSnapshot } from 'firebase/firestore';
import { db } from '../../lib/firebase';
import { useAuth } from '../../context/AuthContext';
import {
  useStudentAcademicData,
  getUnitSyllabus,
} from '../../lib/useStudentAcademicData';
import { normalizeDepartmentId } from '../../lib/nominalRollParser';
import {
  useStudentStudyPlans,
  StudyPlanTask,
  CreateStudyPlanInput,
  calculateDurationMinutes,
  computeEndTimeFromDuration,
  formatTime12Hour,
  getLocalTodayIso,
  addDaysToIsoDate,
  getWeekDatesForAnchor,
} from '../../lib/studyPlannerService';
import {
  Calendar,
  Clock,
  Plus,
  Sparkles,
  CheckCircle2,
  Circle,
  Edit3,
  Trash2,
  BookOpen,
  Target,
  AlertCircle,
  Loader2,
  ChevronLeft,
  ChevronRight,
  BarChart3,
  Bell,
  Check,
  X,
  RotateCcw,
  CalendarDays,
  ListTodo,
  Info,
} from 'lucide-react';

interface SuggestedStudySession {
  tempId: string;
  subjectCode: string;
  subjectName: string;
  unitNumber: number;
  unitTitle: string;
  topic: string;
  studyDate: string;
  startTime: string;
  endTime: string;
  durationMinutes: number;
  studyGoal: string;
  priority: 'HIGH' | 'MEDIUM' | 'NORMAL';
  sessionType: 'STUDY' | 'REVISION' | 'WEAK_TOPIC_FOCUS';
  aiReason: string;
}

export default function StudentStudyPlanner() {
  const { user, studentProfile } = useAuth();
  const {
    subjects,
    quizAttempts,
    assessments,
    getSyllabusForSubject,
    loading: loadingAcademic,
  } = useStudentAcademicData(studentProfile, user?.uid);

  const {
    tasks,
    loadingPlans,
    planError,
    createStudyTask,
    createBatchStudyTasks,
    updateStudyTask,
    toggleStudyTaskCompletion,
    deleteStudyTask,
  } = useStudentStudyPlans(studentProfile, user?.uid);

  const todayIso = useMemo(() => getLocalTodayIso(), []);

  // Form State (Create / Edit Study Task)
  const [editingTaskId, setEditingTaskId] = useState<string | null>(null);
  const [selectedSubjectCode, setSelectedSubjectCode] = useState<string>('');
  const [selectedUnitNumber, setSelectedUnitNumber] = useState<number>(1);
  const [selectedTopic, setSelectedTopic] = useState<string>('');
  const [studyDate, setStudyDate] = useState<string>(todayIso);
  const [startTime, setStartTime] = useState<string>('18:00');
  const [endTime, setEndTime] = useState<string>('19:00');
  const [durationMinutes, setDurationMinutes] = useState<number>(60);
  const [studyGoal, setStudyGoal] = useState<string>('');
  const [savingTask, setSavingTask] = useState<boolean>(false);
  const [formFeedback, setFormFeedback] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);

  // Schedule View State
  const [scheduleViewMode, setScheduleViewMode] = useState<'DAILY' | 'WEEKLY'>('WEEKLY');
  const [selectedCalendarDate, setSelectedCalendarDate] = useState<string>(todayIso);
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'PENDING' | 'COMPLETED'>('ALL');
  const [subjectFilter, setSubjectFilter] = useState<string>('ALL');
  const [busyTaskId, setBusyTaskId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  // AI Study Plan Generator State
  const [showAiPanel, setShowAiPanel] = useState<boolean>(false);
  const [aiStartDate, setAiStartDate] = useState<string>(todayIso);
  const [aiDaysCount, setAiDaysCount] = useState<number>(7);
  const [aiSessionsPerDay, setAiSessionsPerDay] = useState<number>(2);
  const [aiSessionDuration, setAiSessionDuration] = useState<number>(60);
  const [aiPreferredStartTime, setAiPreferredStartTime] = useState<string>('18:00');
  const [generatingAiPlan, setGeneratingAiPlan] = useState<boolean>(false);
  const [aiError, setAiError] = useState<string | null>(null);
  const [suggestedSessions, setSuggestedSessions] = useState<SuggestedStudySession[]>([]);
  const [savingAiPlan, setSavingAiPlan] = useState<boolean>(false);
  const [aiSaveMessage, setAiSaveMessage] = useState<string | null>(null);

  // Listen to genuine approved exam dates from `question_papers` for this student's enrolled subjects
  const [approvedExams, setApprovedExams] = useState<any[]>([]);
  const studentDept = studentProfile
    ? normalizeDepartmentId(studentProfile.department) ||
      String(studentProfile.department || '').trim().toUpperCase()
    : '';
  const studentSem = studentProfile ? Number(studentProfile.semester) || 1 : 1;

  useEffect(() => {
    if (!studentProfile) return;
    const unsub = onSnapshot(
      collection(db, 'question_papers'),
      (snap) => {
        const list = snap.docs
          .map((d) => ({ id: d.id, ...d.data() }))
          .filter(
            (qp: any) =>
              String(qp.status || '').toUpperCase() === 'APPROVED' &&
              (normalizeDepartmentId(qp.department) === studentDept ||
                Number(qp.semester) === studentSem)
          );
        setApprovedExams(list);
      },
      (err) => console.warn('Exam schedule lookup notice:', err)
    );
    return () => unsub();
  }, [studentProfile, studentDept, studentSem]);

  // Default selected subject to first enrolled subject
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

  const selectedSubjectObj = useMemo(
    () =>
      subjects.find(
        (s: any) =>
          String(s.code || '').trim().toUpperCase() ===
          String(selectedSubjectCode || '').trim().toUpperCase()
      ) || null,
    [subjects, selectedSubjectCode]
  );

  const selectedSyllabus = useMemo(
    () => (selectedSubjectCode ? getSyllabusForSubject(selectedSubjectCode) : null),
    [selectedSubjectCode, getSyllabusForSubject]
  );

  const selectedUnitSyllabus = useMemo(
    () => getUnitSyllabus(selectedSyllabus, selectedUnitNumber),
    [selectedSyllabus, selectedUnitNumber]
  );

  // Extract clean list of individual syllabus topics for the selected unit
  const unitTopicsList = useMemo(() => {
    const raw = String(
      selectedUnitSyllabus?.topics || selectedUnitSyllabus?.content || ''
    ).trim();
    if (!raw) return [];
    return raw
      .split(/[,;.\n]+/)
      .map((t) => t.trim())
      .filter((t) => t.length > 2)
      .slice(0, 18);
  }, [selectedUnitSyllabus]);

  // Auto-populate default topic when unit changes (only if not currently editing an existing task)
  useEffect(() => {
    if (editingTaskId) return;
    if (unitTopicsList.length > 0) {
      setSelectedTopic(unitTopicsList.slice(0, 2).join(', '));
    } else if (selectedUnitSyllabus?.title) {
      setSelectedTopic(selectedUnitSyllabus.title);
    } else {
      setSelectedTopic('');
    }
  }, [selectedSubjectCode, selectedUnitNumber, unitTopicsList, selectedUnitSyllabus, editingTaskId]);

  // Handlers for synchronized start time, end time, and duration
  const handleStartTimeChange = (newStart: string) => {
    setStartTime(newStart);
    const updatedEnd = computeEndTimeFromDuration(newStart, durationMinutes);
    setEndTime(updatedEnd);
  };

  const handleEndTimeChange = (newEnd: string) => {
    setEndTime(newEnd);
    const calcMins = calculateDurationMinutes(startTime, newEnd);
    setDurationMinutes(calcMins);
  };

  const handleDurationChange = (newMins: number) => {
    const safeMins = Math.max(10, Math.min(720, Number(newMins) || 60));
    setDurationMinutes(safeMins);
    const updatedEnd = computeEndTimeFromDuration(startTime, safeMins);
    setEndTime(updatedEnd);
  };

  const resetForm = () => {
    setEditingTaskId(null);
    if (subjects.length > 0) {
      setSelectedSubjectCode(subjects[0].code);
    }
    setSelectedUnitNumber(1);
    setStudyDate(selectedCalendarDate || todayIso);
    setStartTime('18:00');
    setEndTime('19:00');
    setDurationMinutes(60);
    setStudyGoal('');
  };

  const handleEditTaskClick = (task: StudyPlanTask) => {
    setFormFeedback(null);
    setEditingTaskId(task.id);
    setSelectedSubjectCode(task.subjectCode);
    setSelectedUnitNumber(task.unitNumber || 1);
    setSelectedTopic(task.topic || '');
    setStudyDate(task.studyDate || todayIso);
    setStartTime(task.startTime || '18:00');
    setEndTime(task.endTime || '19:00');
    setDurationMinutes(task.durationMinutes || 60);
    setStudyGoal(task.studyGoal || '');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleSubmitStudyTask = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormFeedback(null);

    if (!selectedSubjectObj) {
      setFormFeedback({
        type: 'error',
        message: 'Please select one of your enrolled subjects.',
      });
      return;
    }

    if (!studyDate) {
      setFormFeedback({
        type: 'error',
        message: 'Please choose a valid study date.',
      });
      return;
    }

    if (!startTime || !endTime) {
      setFormFeedback({
        type: 'error',
        message: 'Please specify both start time and end time.',
      });
      return;
    }

    const topicText =
      selectedTopic.trim() ||
      selectedUnitSyllabus?.title ||
      `Unit ${selectedUnitNumber} Study Session`;

    const goalText =
      studyGoal.trim() ||
      `Complete study session for ${selectedSubjectObj.name} (${selectedSubjectObj.code}) — Unit ${selectedUnitNumber}: ${topicText}`;

    setSavingTask(true);
    try {
      const payload: CreateStudyPlanInput = {
        subjectCode: selectedSubjectObj.code,
        subjectName: selectedSubjectObj.name,
        unitNumber: selectedUnitNumber,
        unitTitle: selectedUnitSyllabus?.title || `Unit ${selectedUnitNumber}`,
        topic: topicText,
        studyDate,
        startTime,
        endTime,
        durationMinutes: Math.max(10, Number(durationMinutes) || 60),
        studyGoal: goalText,
        source: 'MANUAL',
      };

      if (editingTaskId) {
        await updateStudyTask(editingTaskId, payload);
        setFormFeedback({
          type: 'success',
          message: 'Study task updated in your Study Planner.',
        });
        setEditingTaskId(null);
      } else {
        await createStudyTask(payload);
        setFormFeedback({
          type: 'success',
          message: 'Study task saved to your Study Planner.',
        });
      }

      setSelectedCalendarDate(studyDate);
      setStudyGoal('');
    } catch (err: any) {
      setFormFeedback({
        type: 'error',
        message: err?.message || 'Failed to save study task. Please try again.',
      });
    } finally {
      setSavingTask(false);
    }
  };

  const handleToggleStatus = async (task: StudyPlanTask) => {
    setBusyTaskId(task.id);
    try {
      await toggleStudyTaskCompletion(task.id, task.status);
    } catch (err) {
      console.error('Toggle task status error:', err);
    } finally {
      setBusyTaskId(null);
    }
  };

  const handleDeleteTask = async (taskId: string) => {
    setBusyTaskId(taskId);
    try {
      await deleteStudyTask(taskId);
      if (editingTaskId === taskId) {
        resetForm();
      }
      setConfirmDeleteId(null);
    } catch (err) {
      console.error('Delete task error:', err);
    } finally {
      setBusyTaskId(null);
    }
  };

  // ============================================================================
  // REAL DATA AVAILABILITY & ANALYTICS FOR AI STUDY PLANNER
  // ============================================================================
  const enrolledSubjectsWithSyllabusInfo = useMemo(() => {
    return subjects.map((sub: any) => {
      const syl = getSyllabusForSubject(sub.code);
      const units = Array.isArray(syl?.units)
        ? syl.units.filter((u: any) => String(u?.topics || u?.content || '').trim().length > 0)
        : [];
      return {
        code: sub.code,
        name: sub.name,
        syllabusAvailable: units.length > 0,
        units,
      };
    });
  }, [subjects, getSyllabusForSubject]);

  const genuineUpcomingExams = useMemo(() => {
    const enrolledCodes = new Set(
      subjects.map((s: any) => String(s.code || '').trim().toUpperCase())
    );
    const list: Array<{
      subjectCode: string;
      subjectName: string;
      examType: string;
      examDate: string;
    }> = [];

    for (const qp of approvedExams) {
      const code = String(qp.subjectCode || '').trim().toUpperCase();
      if (!enrolledCodes.has(code)) continue;
      const rawDate = String(qp.examDate || '').trim();
      if (!rawDate) continue;
      // Include only genuine exam dates that are today or upcoming
      const parsedMs = Date.parse(rawDate);
      const todayMs = Date.parse(todayIso);
      if (!Number.isNaN(parsedMs) && parsedMs >= todayMs - 86400000) {
        list.push({
          subjectCode: qp.subjectCode,
          subjectName: qp.subjectName || qp.subjectCode,
          examType: qp.examType || 'Examination',
          examDate: rawDate,
        });
      }
    }
    return list;
  }, [approvedExams, subjects, todayIso]);

  const actualPerformanceRecords = useMemo(() => {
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
        status: 'WEAK' | 'MODERATE' | 'STRONG';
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
          status: 'MODERATE',
        };
      }
      unitBuckets[key].attempts += 1;
      unitBuckets[key].totalAccuracy += Number(q.accuracy) || 0;
      const avg = Math.round(unitBuckets[key].totalAccuracy / unitBuckets[key].attempts);
      unitBuckets[key].avgAccuracy = avg;
      unitBuckets[key].status = avg < 65 ? 'WEAK' : avg >= 75 ? 'STRONG' : 'MODERATE';
    }

    return Object.values(unitBuckets);
  }, [quizAttempts, subjects]);

  const completedTopicsForRevision = useMemo(() => {
    const list: Array<{
      subjectCode: string;
      subjectName: string;
      unitNumber: number;
      unitTitle: string;
      topic: string;
    }> = [];

    for (const t of tasks) {
      if (t.status === 'COMPLETED') {
        list.push({
          subjectCode: t.subjectCode,
          subjectName: t.subjectName,
          unitNumber: t.unitNumber,
          unitTitle: t.unitTitle,
          topic: t.topic,
        });
      }
    }

    for (const p of actualPerformanceRecords) {
      if (p.status === 'STRONG') {
        list.push({
          subjectCode: p.subjectCode,
          subjectName: p.subjectName,
          unitNumber: p.unitNumber,
          unitTitle: p.unitTitle,
          topic: p.unitTitle,
        });
      }
    }

    return list;
  }, [tasks, actualPerformanceRecords]);

  const handleGenerateAiStudyPlan = async () => {
    setAiError(null);
    setAiSaveMessage(null);

    const subjectsWithSyl = enrolledSubjectsWithSyllabusInfo.filter(
      (s) => s.syllabusAvailable
    );
    if (subjectsWithSyl.length === 0) {
      setAiError(
        'Syllabus information is unavailable for your enrolled subjects. AI Study Plan generation requires official uploaded syllabus topics.'
      );
      return;
    }

    setGeneratingAiPlan(true);
    try {
      const response = await fetch('/api/student/study-plan-ai', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          startDate: aiStartDate || todayIso,
          daysCount: aiDaysCount,
          preferredStartTime: aiPreferredStartTime || '18:00',
          sessionsPerDay: aiSessionsPerDay,
          sessionDurationMinutes: aiSessionDuration,
          enrolledSubjects: enrolledSubjectsWithSyllabusInfo,
          upcomingExams: genuineUpcomingExams,
          performanceRecords: actualPerformanceRecords,
          completedTopics: completedTopicsForRevision,
        }),
      });

      const data = await response.json();
      if (!response.ok) {
        throw new Error(data?.error || 'Failed to generate AI study plan suggestions.');
      }

      if (Array.isArray(data?.sessions) && data.sessions.length > 0) {
        setSuggestedSessions(data.sessions);
      } else {
        setAiError('No study sessions could be generated from the available syllabus data.');
      }
    } catch (err: any) {
      setAiError(err?.message || 'Failed to generate AI study plan suggestions.');
    } finally {
      setGeneratingAiPlan(false);
    }
  };

  const handleUpdateSuggestedSession = (
    tempId: string,
    field: keyof SuggestedStudySession,
    value: any
  ) => {
    setSuggestedSessions((prev) =>
      prev.map((item) => {
        if (item.tempId !== tempId) return item;
        const updated = { ...item, [field]: value };

        if (field === 'subjectCode') {
          const foundSub = subjects.find(
            (s: any) =>
              String(s.code || '').trim().toUpperCase() === String(value).trim().toUpperCase()
          );
          if (foundSub) {
            updated.subjectCode = foundSub.code;
            updated.subjectName = foundSub.name;
          }
        }
        if (field === 'startTime') {
          updated.endTime = computeEndTimeFromDuration(String(value), updated.durationMinutes);
        }
        if (field === 'endTime') {
          updated.durationMinutes = calculateDurationMinutes(updated.startTime, String(value));
        }
        if (field === 'durationMinutes') {
          const mins = Math.max(15, Number(value) || 60);
          updated.durationMinutes = mins;
          updated.endTime = computeEndTimeFromDuration(updated.startTime, mins);
        }
        return updated;
      })
    );
  };

  const handleRemoveSuggestedSession = (tempId: string) => {
    setSuggestedSessions((prev) => prev.filter((item) => item.tempId !== tempId));
  };

  const handleSaveSingleSuggestion = async (session: SuggestedStudySession) => {
    setSavingAiPlan(true);
    setAiError(null);
    try {
      await createStudyTask({
        subjectCode: session.subjectCode,
        subjectName: session.subjectName,
        unitNumber: session.unitNumber,
        unitTitle: session.unitTitle,
        topic: session.topic,
        studyDate: session.studyDate,
        startTime: session.startTime,
        endTime: session.endTime,
        durationMinutes: session.durationMinutes,
        studyGoal: session.studyGoal,
        source: 'AI_SUGGESTED',
        priority: session.priority,
        sessionType: session.sessionType,
        aiReason: session.aiReason,
      });
      setSuggestedSessions((prev) => prev.filter((s) => s.tempId !== session.tempId));
      setAiSaveMessage(`Saved "${session.subjectCode} — Unit ${session.unitNumber}" to your Study Planner.`);
    } catch (err: any) {
      setAiError(err?.message || 'Failed to save suggested study session.');
    } finally {
      setSavingAiPlan(false);
    }
  };

  const handleSaveAllSuggestedSessions = async () => {
    if (suggestedSessions.length === 0) return;
    setSavingAiPlan(true);
    setAiError(null);
    try {
      const inputs: CreateStudyPlanInput[] = suggestedSessions.map((s) => ({
        subjectCode: s.subjectCode,
        subjectName: s.subjectName,
        unitNumber: s.unitNumber,
        unitTitle: s.unitTitle,
        topic: s.topic,
        studyDate: s.studyDate,
        startTime: s.startTime,
        endTime: s.endTime,
        durationMinutes: s.durationMinutes,
        studyGoal: s.studyGoal,
        source: 'AI_SUGGESTED',
        priority: s.priority,
        sessionType: s.sessionType,
        aiReason: s.aiReason,
      }));
      const count = await createBatchStudyTasks(inputs);
      setSuggestedSessions([]);
      setAiSaveMessage(
        `Saved ${count} reviewed study session(s) to your persistent Study Planner schedule.`
      );
      setSelectedCalendarDate(aiStartDate || todayIso);
    } catch (err: any) {
      setAiError(err?.message || 'Failed to save suggested study plan.');
    } finally {
      setSavingAiPlan(false);
    }
  };

  // ============================================================================
  // STUDY PROGRESS METRICS (Calculated Strictly from Actual Saved Records)
  // ============================================================================
  const weekDates = useMemo(
    () => getWeekDatesForAnchor(selectedCalendarDate),
    [selectedCalendarDate]
  );

  const progressStats = useMemo(() => {
    const total = tasks.length;
    const completed = tasks.filter((t) => t.status === 'COMPLETED').length;
    const pending = total - completed;
    const overallPct = total > 0 ? Math.round((completed / total) * 100) : 0;

    const totalScheduledMins = tasks.reduce(
      (sum, t) => sum + (Number(t.durationMinutes) || 0),
      0
    );
    const completedMins = tasks
      .filter((t) => t.status === 'COMPLETED')
      .reduce((sum, t) => sum + (Number(t.durationMinutes) || 0), 0);

    // Daily stats for selectedCalendarDate
    const dailyTasks = tasks.filter((t) => t.studyDate === selectedCalendarDate);
    const dailyTotal = dailyTasks.length;
    const dailyCompleted = dailyTasks.filter((t) => t.status === 'COMPLETED').length;
    const dailyPct = dailyTotal > 0 ? Math.round((dailyCompleted / dailyTotal) * 100) : 0;

    // Weekly stats for weekDates
    const weekSet = new Set(weekDates);
    const weeklyTasks = tasks.filter((t) => weekSet.has(t.studyDate));
    const weeklyTotal = weeklyTasks.length;
    const weeklyCompleted = weeklyTasks.filter((t) => t.status === 'COMPLETED').length;
    const weeklyPct = weeklyTotal > 0 ? Math.round((weeklyCompleted / weeklyTotal) * 100) : 0;

    // Subject-wise study progress across enrolled subjects
    const subjectProgress = subjects.map((sub: any) => {
      const codeUpper = String(sub.code || '').trim().toUpperCase();
      const subTasks = tasks.filter(
        (t) => String(t.subjectCode || '').trim().toUpperCase() === codeUpper
      );
      const subTotal = subTasks.length;
      const subCompleted = subTasks.filter((t) => t.status === 'COMPLETED').length;
      const subPending = subTotal - subCompleted;
      const subMins = subTasks.reduce((sum, t) => sum + (Number(t.durationMinutes) || 0), 0);
      const subPct = subTotal > 0 ? Math.round((subCompleted / subTotal) * 100) : 0;

      return {
        code: sub.code,
        name: sub.name,
        total: subTotal,
        completed: subCompleted,
        pending: subPending,
        totalMinutes: subMins,
        completionPct: subPct,
      };
    });

    return {
      total,
      completed,
      pending,
      overallPct,
      totalScheduledMins,
      completedMins,
      dailyTotal,
      dailyCompleted,
      dailyPct,
      weeklyTotal,
      weeklyCompleted,
      weeklyPct,
      subjectProgress,
    };
  }, [tasks, selectedCalendarDate, weekDates, subjects]);

  // Filtered tasks for Daily and Weekly schedule views
  const filteredTasks = useMemo(() => {
    return tasks.filter((t) => {
      if (statusFilter !== 'ALL' && t.status !== statusFilter) return false;
      if (
        subjectFilter !== 'ALL' &&
        String(t.subjectCode || '').trim().toUpperCase() !==
          subjectFilter.trim().toUpperCase()
      ) {
        return false;
      }
      return true;
    });
  }, [tasks, statusFilter, subjectFilter]);

  const dailyViewTasks = useMemo(
    () => filteredTasks.filter((t) => t.studyDate === selectedCalendarDate),
    [filteredTasks, selectedCalendarDate]
  );

  // Upcoming study session reminders (respecting student notification preferences)
  const studyRemindersEnabled = useMemo(() => {
    const prefs = (studentProfile?.preferences || {}) as Record<string, any>;
    if (prefs.studyPlanReminders === false) return false;
    return true;
  }, [studentProfile]);

  const upcomingReminders = useMemo(() => {
    if (!studyRemindersEnabled) return [];
    const tomorrowIso = addDaysToIsoDate(todayIso, 1);
    return tasks
      .filter(
        (t) =>
          t.status === 'PENDING' &&
          (t.studyDate === todayIso || t.studyDate === tomorrowIso)
      )
      .slice(0, 3);
  }, [tasks, todayIso, studyRemindersEnabled]);

  if (!studentProfile) return null;

  return (
    <div className="space-y-6">
      {/* Page Header */}
      <div className="rounded-3xl border border-[#E5EAF0] bg-white p-6 shadow-xs flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <span className="text-[11px] font-extrabold uppercase tracking-wider text-[#268F83]">
            Personalized Academic Schedule & Progress Tracker
          </span>
          <h1 className="font-display text-2xl font-extrabold text-[#14243A] mt-0.5">
            Study Planner
          </h1>
          <p className="text-xs text-[#667085] mt-1">
            Organize daily and weekly study sessions across your enrolled Semester{' '}
            {studentProfile.semester} subjects ({studentProfile.usn}).
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={() => setShowAiPanel((prev) => !prev)}
            className="inline-flex items-center gap-2 rounded-xl bg-[#3659C9] px-4 py-2.5 text-xs font-extrabold text-white hover:bg-[#2e4ea8] transition shadow-xs cursor-pointer whitespace-nowrap"
          >
            <Sparkles className="h-4 w-4" />
            <span>
              {showAiPanel ? 'Hide AI Study Plan Generator' : 'Generate Study Plan with AI'}
            </span>
          </button>
        </div>
      </div>

      {/* Upcoming Study Session Reminder Banner (Integrated with Student Notification Preferences) */}
      {studyRemindersEnabled && upcomingReminders.length > 0 && (
        <div className="rounded-2xl border border-blue-200 bg-blue-50/70 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-3">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#3659C9] text-white">
              <Bell className="h-4 w-4" />
            </div>
            <div>
              <p className="text-xs font-extrabold text-[#14243A]">
                Upcoming Study Session Reminder ({upcomingReminders.length} Pending)
              </p>
              <p className="text-xs text-[#475467] mt-0.5">
                Next:{' '}
                <span className="font-bold text-[#14243A]">
                  {upcomingReminders[0].subjectName} ({upcomingReminders[0].subjectCode}) — Unit{' '}
                  {upcomingReminders[0].unitNumber}
                </span>{' '}
                on{' '}
                <span className="font-mono font-bold text-[#14243A]">
                  {upcomingReminders[0].studyDate === todayIso
                    ? 'Today'
                    : upcomingReminders[0].studyDate}{' '}
                  at {formatTime12Hour(upcomingReminders[0].startTime)}
                </span>
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2 self-start sm:self-center shrink-0">
            <button
              type="button"
              onClick={() => handleToggleStatus(upcomingReminders[0])}
              className="inline-flex items-center gap-1.5 rounded-xl bg-white border border-blue-200 px-3 py-1.5 text-xs font-bold text-[#3659C9] hover:bg-blue-50 transition cursor-pointer whitespace-nowrap"
            >
              <CheckCircle2 className="h-3.5 w-3.5" />
              <span>Mark Completed</span>
            </button>
            <Link
              to="/student/notifications"
              className="rounded-xl px-2.5 py-1.5 text-xs font-bold text-[#667085] hover:text-[#14243A] transition whitespace-nowrap"
            >
              All Notifications
            </Link>
          </div>
        </div>
      )}

      {/* Study Progress KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
        <div className="rounded-2xl border border-[#E5EAF0] bg-white p-4 shadow-xs">
          <span className="text-[11px] font-extrabold uppercase tracking-wider text-[#667085]">
            Total Sessions
          </span>
          <p className="font-mono tabular-nums text-2xl font-extrabold text-[#14243A] mt-2">
            {progressStats.total}
          </p>
          <p className="text-[11px] text-[#667085] mt-1 font-mono tabular-nums">
            {progressStats.totalScheduledMins} mins scheduled
          </p>
        </div>

        <div className="rounded-2xl border border-[#E5EAF0] bg-white p-4 shadow-xs">
          <span className="text-[11px] font-extrabold uppercase tracking-wider text-[#667085]">
            Completed Sessions
          </span>
          <p className="font-mono tabular-nums text-2xl font-extrabold text-emerald-700 mt-2">
            {progressStats.completed}
          </p>
          <p className="text-[11px] text-[#667085] mt-1 font-mono tabular-nums">
            {progressStats.overallPct}% overall completion
          </p>
        </div>

        <div className="rounded-2xl border border-[#E5EAF0] bg-white p-4 shadow-xs">
          <span className="text-[11px] font-extrabold uppercase tracking-wider text-[#667085]">
            Pending Sessions
          </span>
          <p className="font-mono tabular-nums text-2xl font-extrabold text-amber-600 mt-2">
            {progressStats.pending}
          </p>
          <p className="text-[11px] text-[#667085] mt-1 font-mono tabular-nums">
            {progressStats.completedMins} mins completed
          </p>
        </div>

        <div className="rounded-2xl border border-[#E5EAF0] bg-white p-4 shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-extrabold uppercase tracking-wider text-[#667085]">
              Daily Progress
            </span>
            <span className="font-mono tabular-nums text-xs font-extrabold text-[#3659C9]">
              {progressStats.dailyPct}%
            </span>
          </div>
          <p className="font-mono tabular-nums text-lg font-extrabold text-[#14243A] mt-2">
            {progressStats.dailyCompleted} / {progressStats.dailyTotal}
          </p>
          <div className="mt-2 h-1.5 w-full rounded-full bg-slate-100 overflow-hidden">
            <div
              className="h-full bg-[#3659C9] transition-all"
              style={{ width: `${progressStats.dailyPct}%` }}
            />
          </div>
          <p className="text-[10px] text-[#667085] mt-1 font-mono tabular-nums">
            Date: {selectedCalendarDate}
          </p>
        </div>

        <div className="rounded-2xl border border-[#E5EAF0] bg-white p-4 shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-extrabold uppercase tracking-wider text-[#667085]">
              Weekly Progress
            </span>
            <span className="font-mono tabular-nums text-xs font-extrabold text-[#268F83]">
              {progressStats.weeklyPct}%
            </span>
          </div>
          <p className="font-mono tabular-nums text-lg font-extrabold text-[#14243A] mt-2">
            {progressStats.weeklyCompleted} / {progressStats.weeklyTotal}
          </p>
          <div className="mt-2 h-1.5 w-full rounded-full bg-slate-100 overflow-hidden">
            <div
              className="h-full bg-[#268F83] transition-all"
              style={{ width: `${progressStats.weeklyPct}%` }}
            />
          </div>
          <p className="text-[10px] text-[#667085] mt-1 font-mono tabular-nums">
            {weekDates[0]} to {weekDates[6]}
          </p>
        </div>
      </div>

      {/* Section C: AI-Based Study Plan Suggestions Panel */}
      {showAiPanel && (
        <div className="rounded-3xl border border-[#3659C9]/30 bg-white p-6 shadow-xs space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 pb-4">
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 items-center justify-center rounded-2xl bg-[#3659C9]/10 text-[#3659C9]">
                <Sparkles className="h-5 w-5" />
              </div>
              <div>
                <h2 className="font-display text-base font-extrabold text-[#14243A]">
                  Generate Study Plan with AI
                </h2>
                <p className="text-xs text-[#667085]">
                  Generates a structured study and revision schedule strictly from your actual enrolled subjects, uploaded syllabus, exam dates, and quiz performance.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setShowAiPanel(false)}
              className="self-start sm:self-center rounded-xl border border-slate-200 px-3 py-1.5 text-xs font-bold text-[#667085] hover:bg-slate-50 cursor-pointer"
            >
              Close Panel
            </button>
          </div>

          {/* Transparent Data Availability Inspection Grid */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="rounded-2xl border border-slate-200 bg-slate-50/70 p-4 space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="text-[10px] font-extrabold uppercase tracking-wider text-[#14243A]">
                  1. Enrolled Subjects & Syllabus
                </span>
                <span className="font-mono text-[11px] font-bold text-[#3659C9]">
                  {
                    enrolledSubjectsWithSyllabusInfo.filter((s) => s.syllabusAvailable)
                      .length
                  }{' '}
                  / {subjects.length} Available
                </span>
              </div>
              {subjects.length === 0 ? (
                <p className="text-xs text-amber-800 font-medium">
                  Enrolled subjects information unavailable.
                </p>
              ) : (
                <div className="space-y-1 text-xs text-[#475467]">
                  <p>
                    <span className="font-bold text-[#14243A]">Uploaded Syllabus:</span>{' '}
                    {enrolledSubjectsWithSyllabusInfo
                      .filter((s) => s.syllabusAvailable)
                      .map((s) => `${s.code} (${s.units.length} units)`)
                      .join(', ') || 'None uploaded yet'}
                  </p>
                  {enrolledSubjectsWithSyllabusInfo.some((s) => !s.syllabusAvailable) && (
                    <p className="text-[11px] text-amber-700">
                      Syllabus unavailable for:{' '}
                      {enrolledSubjectsWithSyllabusInfo
                        .filter((s) => !s.syllabusAvailable)
                        .map((s) => s.code)
                        .join(', ')}
                    </p>
                  )}
                </div>
              )}
            </div>

            <div className="rounded-2xl border border-slate-200 bg-slate-50/70 p-4 space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="text-[10px] font-extrabold uppercase tracking-wider text-[#14243A]">
                  2. Upcoming Exam Dates
                </span>
                <span className="font-mono text-[11px] font-bold text-[#268F83]">
                  {genuineUpcomingExams.length > 0
                    ? `${genuineUpcomingExams.length} Scheduled`
                    : 'Unavailable'}
                </span>
              </div>
              {genuineUpcomingExams.length === 0 ? (
                <p className="text-xs text-[#667085]">
                  Upcoming examination dates: <span className="font-bold text-[#14243A]">Unavailable</span> in official records. Schedule will distribute topics evenly without invented exam dates.
                </p>
              ) : (
                <div className="space-y-1 text-xs text-[#475467]">
                  {genuineUpcomingExams.slice(0, 3).map((ex, i) => (
                    <p key={i}>
                      <span className="font-mono font-bold text-[#14243A]">
                        {ex.subjectCode}
                      </span>{' '}
                      ({ex.examType}): {ex.examDate}
                    </p>
                  ))}
                </div>
              )}
            </div>

            <div className="rounded-2xl border border-slate-200 bg-slate-50/70 p-4 space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="text-[10px] font-extrabold uppercase tracking-wider text-[#14243A]">
                  3. Quiz & Academic Performance
                </span>
                <span className="font-mono text-[11px] font-bold text-[#3659C9]">
                  {actualPerformanceRecords.length > 0 || assessments.length > 0
                    ? `${quizAttempts.length} Quiz Attempt(s)`
                    : 'Unavailable'}
                </span>
              </div>
              {actualPerformanceRecords.length === 0 && assessments.length === 0 ? (
                <p className="text-xs text-[#667085]">
                  Performance data: <span className="font-bold text-[#14243A]">Unavailable</span> (no quiz attempts or evaluations recorded yet). Weak-topic prioritization will activate once quiz records exist.
                </p>
              ) : (
                <div className="space-y-1 text-xs text-[#475467]">
                  <p>
                    Weak units (&lt;65%):{' '}
                    <span className="font-bold text-[#14243A]">
                      {actualPerformanceRecords
                        .filter((p) => p.status === 'WEAK')
                        .map((p) => `${p.subjectCode} U${p.unitNumber} (${p.avgAccuracy}%)`)
                        .join(', ') || 'None detected'}
                    </span>
                  </p>
                  <p>
                    Completed topics for revision:{' '}
                    <span className="font-mono font-bold text-[#14243A]">
                      {completedTopicsForRevision.length}
                    </span>
                  </p>
                </div>
              )}
            </div>
          </div>

          {/* Generation Controls */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 items-end pt-1">
            <div>
              <label className="block text-xs font-bold text-[#14243A] mb-1">
                Plan Start Date
              </label>
              <input
                type="date"
                value={aiStartDate}
                onChange={(e) => setAiStartDate(e.target.value)}
                className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-mono text-[#14243A] focus:border-[#3659C9] focus:bg-white focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-[#14243A] mb-1">
                Number of Days
              </label>
              <select
                value={aiDaysCount}
                onChange={(e) => setAiDaysCount(Number(e.target.value))}
                className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-bold text-[#14243A] focus:border-[#3659C9] focus:bg-white focus:outline-none"
              >
                <option value={3}>3 Days</option>
                <option value={5}>5 Days</option>
                <option value={7}>7 Days (1 Week)</option>
                <option value={10}>10 Days</option>
                <option value={14}>14 Days (2 Weeks)</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-bold text-[#14243A] mb-1">
                Sessions Per Day
              </label>
              <select
                value={aiSessionsPerDay}
                onChange={(e) => setAiSessionsPerDay(Number(e.target.value))}
                className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-bold text-[#14243A] focus:border-[#3659C9] focus:bg-white focus:outline-none"
              >
                <option value={1}>1 Session / Day</option>
                <option value={2}>2 Sessions / Day</option>
                <option value={3}>3 Sessions / Day</option>
                <option value={4}>4 Sessions / Day</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-bold text-[#14243A] mb-1">
                Session Duration & Start
              </label>
              <div className="flex items-center gap-1.5">
                <select
                  value={aiSessionDuration}
                  onChange={(e) => setAiSessionDuration(Number(e.target.value))}
                  className="w-1/2 rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-2 text-xs font-bold text-[#14243A] focus:border-[#3659C9] focus:bg-white focus:outline-none"
                >
                  <option value={45}>45m</option>
                  <option value={60}>60m</option>
                  <option value={90}>90m</option>
                  <option value={120}>120m</option>
                </select>
                <input
                  type="time"
                  value={aiPreferredStartTime}
                  onChange={(e) => setAiPreferredStartTime(e.target.value)}
                  className="w-1/2 rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-2 text-xs font-mono text-[#14243A] focus:border-[#3659C9] focus:bg-white focus:outline-none"
                />
              </div>
            </div>

            <button
              type="button"
              disabled={generatingAiPlan}
              onClick={handleGenerateAiStudyPlan}
              className="inline-flex items-center justify-center gap-2 rounded-xl bg-[#3659C9] px-4 py-2.5 text-xs font-extrabold text-white hover:bg-[#2e4ea8] transition disabled:opacity-60 cursor-pointer whitespace-nowrap"
            >
              {generatingAiPlan ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  <span>Generating Schedule...</span>
                </>
              ) : (
                <>
                  <Sparkles className="h-4 w-4" />
                  <span>Generate Suggestions</span>
                </>
              )}
            </button>
          </div>

          {aiError && (
            <div className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 p-3.5 text-xs font-bold text-red-700">
              <AlertCircle className="h-4 w-4 shrink-0 text-red-600 mt-0.5" />
              <span>{aiError}</span>
            </div>
          )}

          {aiSaveMessage && (
            <div className="flex items-start gap-2 rounded-xl border border-emerald-200 bg-emerald-50 p-3.5 text-xs font-bold text-emerald-800">
              <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600 mt-0.5" />
              <span>{aiSaveMessage}</span>
            </div>
          )}

          {/* Review & Edit Suggested Plan Before Saving */}
          {suggestedSessions.length > 0 && (
            <div className="space-y-4 pt-2 border-t border-slate-100">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <h3 className="font-display text-sm font-extrabold text-[#14243A]">
                    Review & Edit Suggested Study Sessions ({suggestedSessions.length})
                  </h3>
                  <p className="text-xs text-[#667085]">
                    Modify any subject, unit, topic, date, time, or study goal below before saving to your Study Planner.
                  </p>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setSuggestedSessions([])}
                    className="rounded-xl border border-slate-200 px-3.5 py-2 text-xs font-bold text-[#667085] hover:bg-slate-50 transition cursor-pointer whitespace-nowrap"
                  >
                    Discard Suggestions
                  </button>
                  <button
                    type="button"
                    disabled={savingAiPlan}
                    onClick={handleSaveAllSuggestedSessions}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-extrabold text-white hover:bg-emerald-700 transition disabled:opacity-60 cursor-pointer whitespace-nowrap"
                  >
                    {savingAiPlan ? (
                      <>
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        <span>Saving Plan...</span>
                      </>
                    ) : (
                      <>
                        <Check className="h-3.5 w-3.5" />
                        <span>Save All {suggestedSessions.length} Sessions</span>
                      </>
                    )}
                  </button>
                </div>
              </div>

              <div className="space-y-3 max-h-[480px] overflow-y-auto pr-1">
                {suggestedSessions.map((item, idx) => (
                  <div
                    key={item.tempId}
                    className="rounded-2xl border border-slate-200 bg-slate-50/60 p-4 space-y-3"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2 text-xs">
                        <span className="font-mono font-extrabold text-[#14243A]">
                          #{idx + 1}
                        </span>
                        <span>·</span>
                        <span className="font-bold text-[#3659C9]">
                          {item.sessionType === 'WEAK_TOPIC_FOCUS'
                            ? 'Weak Topic Priority'
                            : item.sessionType === 'REVISION'
                            ? 'Completed Topic Revision'
                            : 'Syllabus Study Session'}
                        </span>
                        <span>·</span>
                        <span className="text-[#667085]">{item.aiReason}</span>
                      </div>

                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          disabled={savingAiPlan}
                          onClick={() => handleSaveSingleSuggestion(item)}
                          className="inline-flex items-center gap-1 rounded-lg bg-[#3659C9] px-2.5 py-1 text-[11px] font-bold text-white hover:bg-[#2e4ea8] transition cursor-pointer"
                        >
                          <Check className="h-3 w-3" />
                          <span>Save Session</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => handleRemoveSuggestedSession(item.tempId)}
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-bold text-red-600 hover:bg-red-50 transition cursor-pointer"
                        >
                          <X className="h-3 w-3" />
                          <span>Remove</span>
                        </button>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-2.5">
                      <div className="lg:col-span-2">
                        <label className="block text-[10px] font-bold uppercase text-[#667085] mb-0.5">
                          Enrolled Subject
                        </label>
                        <select
                          value={item.subjectCode}
                          onChange={(e) =>
                            handleUpdateSuggestedSession(
                              item.tempId,
                              'subjectCode',
                              e.target.value
                            )
                          }
                          className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-bold text-[#14243A]"
                        >
                          {subjects.map((s: any) => (
                            <option key={s.code} value={s.code}>
                              {s.code} — {s.name}
                            </option>
                          ))}
                        </select>
                      </div>

                      <div>
                        <label className="block text-[10px] font-bold uppercase text-[#667085] mb-0.5">
                          Unit
                        </label>
                        <select
                          value={item.unitNumber}
                          onChange={(e) =>
                            handleUpdateSuggestedSession(
                              item.tempId,
                              'unitNumber',
                              Number(e.target.value)
                            )
                          }
                          className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-bold text-[#14243A]"
                        >
                          {[1, 2, 3, 4].map((u) => (
                            <option key={u} value={u}>
                              Unit {u}
                            </option>
                          ))}
                        </select>
                      </div>

                      <div>
                        <label className="block text-[10px] font-bold uppercase text-[#667085] mb-0.5">
                          Date
                        </label>
                        <input
                          type="date"
                          value={item.studyDate}
                          onChange={(e) =>
                            handleUpdateSuggestedSession(
                              item.tempId,
                              'studyDate',
                              e.target.value
                            )
                          }
                          className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-mono text-[#14243A]"
                        />
                      </div>

                      <div>
                        <label className="block text-[10px] font-bold uppercase text-[#667085] mb-0.5">
                          Start & End Time
                        </label>
                        <div className="flex items-center gap-1">
                          <input
                            type="time"
                            value={item.startTime}
                            onChange={(e) =>
                              handleUpdateSuggestedSession(
                                item.tempId,
                                'startTime',
                                e.target.value
                              )
                            }
                            className="w-1/2 rounded-lg border border-slate-200 bg-white px-1.5 py-1.5 text-[11px] font-mono text-[#14243A]"
                          />
                          <input
                            type="time"
                            value={item.endTime}
                            onChange={(e) =>
                              handleUpdateSuggestedSession(
                                item.tempId,
                                'endTime',
                                e.target.value
                              )
                            }
                            className="w-1/2 rounded-lg border border-slate-200 bg-white px-1.5 py-1.5 text-[11px] font-mono text-[#14243A]"
                          />
                        </div>
                      </div>

                      <div>
                        <label className="block text-[10px] font-bold uppercase text-[#667085] mb-0.5">
                          Duration (Mins)
                        </label>
                        <input
                          type="number"
                          min={15}
                          max={360}
                          value={item.durationMinutes}
                          onChange={(e) =>
                            handleUpdateSuggestedSession(
                              item.tempId,
                              'durationMinutes',
                              Number(e.target.value)
                            )
                          }
                          className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-mono text-[#14243A]"
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <div>
                        <label className="block text-[10px] font-bold uppercase text-[#667085] mb-0.5">
                          Syllabus Topic
                        </label>
                        <input
                          type="text"
                          value={item.topic}
                          onChange={(e) =>
                            handleUpdateSuggestedSession(item.tempId, 'topic', e.target.value)
                          }
                          className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-[#14243A]"
                        />
                      </div>
                      <div>
                        <label className="block text-[10px] font-bold uppercase text-[#667085] mb-0.5">
                          Study Goal / Description
                        </label>
                        <input
                          type="text"
                          value={item.studyGoal}
                          onChange={(e) =>
                            handleUpdateSuggestedSession(
                              item.tempId,
                              'studyGoal',
                              e.target.value
                            )
                          }
                          className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-[#14243A]"
                        />
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Main Two-Column Workspace: Left = Create/Edit Study Plan Form, Right = Daily & Weekly Schedule */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left Column: Create / Edit Study Plan Form */}
        <div className="lg:col-span-4 rounded-3xl border border-[#E5EAF0] bg-white p-6 shadow-xs space-y-4">
          <div className="flex items-center justify-between border-b border-slate-100 pb-3">
            <div className="flex items-center gap-2.5">
              <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#3659C9]/10 text-[#3659C9]">
                {editingTaskId ? <Edit3 className="h-4 w-4" /> : <Plus className="h-4 w-4" />}
              </div>
              <div>
                <h2 className="font-display text-base font-extrabold text-[#14243A]">
                  {editingTaskId ? 'Edit Study Task' : 'Create Study Plan'}
                </h2>
                <p className="text-xs text-[#667085]">
                  {editingTaskId
                    ? 'Modify your scheduled study session'
                    : 'Schedule a focused study session'}
                </p>
              </div>
            </div>

            {editingTaskId && (
              <button
                type="button"
                onClick={resetForm}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-bold text-[#667085] hover:bg-slate-50 cursor-pointer"
              >
                <RotateCcw className="h-3 w-3" />
                <span>Cancel</span>
              </button>
            )}
          </div>

          {formFeedback && (
            <div
              className={`flex items-start gap-2 rounded-xl border p-3 text-xs font-bold ${
                formFeedback.type === 'success'
                  ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                  : 'border-red-200 bg-red-50 text-red-700'
              }`}
            >
              {formFeedback.type === 'success' ? (
                <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600 mt-0.5" />
              ) : (
                <AlertCircle className="h-4 w-4 shrink-0 text-red-600 mt-0.5" />
              )}
              <span>{formFeedback.message}</span>
            </div>
          )}

          {loadingAcademic ? (
            <p className="text-xs text-[#667085] py-6 text-center">
              Loading enrolled subjects...
            </p>
          ) : subjects.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-slate-200 bg-slate-50 p-5 text-center">
              <BookOpen className="h-6 w-6 text-slate-400 mx-auto mb-2" />
              <p className="text-xs font-bold text-[#14243A]">
                No Enrolled Subjects Found
              </p>
              <p className="text-xs text-[#667085] mt-1">
                No subjects are currently assigned to Semester {studentProfile.semester} in your department.
              </p>
            </div>
          ) : (
            <form onSubmit={handleSubmitStudyTask} className="space-y-3.5">
              {/* 1. Enrolled Subject */}
              <div>
                <label className="block text-xs font-bold text-[#14243A] mb-1">
                  Enrolled Subject <span className="text-red-500">*</span>
                </label>
                <select
                  required
                  value={selectedSubjectCode}
                  onChange={(e) => setSelectedSubjectCode(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-xs font-bold text-[#14243A] focus:border-[#3659C9] focus:bg-white focus:outline-none"
                >
                  {subjects.map((sub: any) => (
                    <option key={sub.code} value={sub.code}>
                      {sub.code} — {sub.name}
                    </option>
                  ))}
                </select>
              </div>

              {/* 2. Syllabus Unit */}
              <div>
                <label className="block text-xs font-bold text-[#14243A] mb-1">
                  Syllabus Unit <span className="text-red-500">*</span>
                </label>
                <div className="grid grid-cols-4 gap-1.5">
                  {[1, 2, 3, 4].map((uNum) => {
                    const uSyl = getUnitSyllabus(selectedSyllabus, uNum);
                    const isSelected = selectedUnitNumber === uNum;
                    return (
                      <button
                        key={uNum}
                        type="button"
                        onClick={() => setSelectedUnitNumber(uNum)}
                        className={`rounded-xl border py-2 px-2 text-xs font-extrabold transition cursor-pointer ${
                          isSelected
                            ? 'border-[#3659C9] bg-[#3659C9] text-white'
                            : 'border-slate-200 bg-slate-50 text-[#14243A] hover:bg-slate-100'
                        }`}
                        title={uSyl?.title || `Unit ${uNum}`}
                      >
                        Unit {uNum}
                      </button>
                    );
                  })}
                </div>
                <p className="text-[11px] text-[#667085] mt-1 truncate">
                  {selectedUnitSyllabus
                    ? `Unit ${selectedUnitNumber}: ${selectedUnitSyllabus.title}`
                    : `Official syllabus for Unit ${selectedUnitNumber} not uploaded yet`}
                </p>
              </div>

              {/* 3. Syllabus Topic */}
              <div>
                <label className="block text-xs font-bold text-[#14243A] mb-1">
                  Syllabus Topic / Focus Area <span className="text-red-500">*</span>
                </label>
                {unitTopicsList.length > 0 && (
                  <select
                    value={unitTopicsList.includes(selectedTopic) ? selectedTopic : '__CUSTOM__'}
                    onChange={(e) => {
                      if (e.target.value !== '__CUSTOM__') {
                        setSelectedTopic(e.target.value);
                      }
                    }}
                    className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-[#14243A] mb-1.5 focus:border-[#3659C9] focus:bg-white focus:outline-none"
                  >
                    <option value="__CUSTOM__">
                      -- Choose from uploaded Unit {selectedUnitNumber} syllabus topics --
                    </option>
                    {unitTopicsList.map((topicItem, i) => (
                      <option key={i} value={topicItem}>
                        {topicItem}
                      </option>
                    ))}
                  </select>
                )}
                <input
                  type="text"
                  required
                  value={selectedTopic}
                  onChange={(e) => setSelectedTopic(e.target.value)}
                  placeholder={
                    selectedUnitSyllabus
                      ? `Enter or refine Unit ${selectedUnitNumber} topic`
                      : `Enter study topic for Unit ${selectedUnitNumber}`
                  }
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-[#14243A] focus:border-[#3659C9] focus:bg-white focus:outline-none"
                />
              </div>

              {/* 4. Study Date */}
              <div>
                <label className="block text-xs font-bold text-[#14243A] mb-1">
                  Study Date <span className="text-red-500">*</span>
                </label>
                <input
                  type="date"
                  required
                  value={studyDate}
                  onChange={(e) => setStudyDate(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-mono text-[#14243A] focus:border-[#3659C9] focus:bg-white focus:outline-none"
                />
              </div>

              {/* 5. Start Time & End Time */}
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-[#14243A] mb-1">
                    Start Time <span className="text-red-500">*</span>
                  </label>
                  <input
                    type="time"
                    required
                    value={startTime}
                    onChange={(e) => handleStartTimeChange(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-mono text-[#14243A] focus:border-[#3659C9] focus:bg-white focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-[#14243A] mb-1">
                    End Time <span className="text-red-500">*</span>
                  </label>
                  <input
                    type="time"
                    required
                    value={endTime}
                    onChange={(e) => handleEndTimeChange(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-mono text-[#14243A] focus:border-[#3659C9] focus:bg-white focus:outline-none"
                  />
                </div>
              </div>

              {/* 6. Study Duration */}
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="text-xs font-bold text-[#14243A]">
                    Study Duration (Minutes) <span className="text-red-500">*</span>
                  </label>
                  <span className="font-mono text-[11px] font-bold text-[#3659C9]">
                    {Math.floor(durationMinutes / 60) > 0
                      ? `${Math.floor(durationMinutes / 60)}h ${durationMinutes % 60}m`
                      : `${durationMinutes} mins`}
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <input
                    type="number"
                    min={10}
                    max={720}
                    required
                    value={durationMinutes}
                    onChange={(e) => handleDurationChange(Number(e.target.value))}
                    className="w-24 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-mono font-bold text-[#14243A] focus:border-[#3659C9] focus:bg-white focus:outline-none"
                  />
                  <div className="flex flex-wrap gap-1">
                    {[30, 45, 60, 90, 120].map((preset) => (
                      <button
                        key={preset}
                        type="button"
                        onClick={() => handleDurationChange(preset)}
                        className={`rounded-lg border px-2 py-1 text-[11px] font-mono font-bold transition cursor-pointer ${
                          durationMinutes === preset
                            ? 'border-[#3659C9] bg-blue-50 text-[#3659C9]'
                            : 'border-slate-200 bg-white text-[#667085] hover:bg-slate-50'
                        }`}
                      >
                        {preset}m
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {/* 7. Personal Study Goal or Description */}
              <div>
                <label className="block text-xs font-bold text-[#14243A] mb-1">
                  Personal Study Goal / Description <span className="text-red-500">*</span>
                </label>
                <textarea
                  rows={3}
                  required
                  value={studyGoal}
                  onChange={(e) => setStudyGoal(e.target.value)}
                  placeholder="Describe what you want to achieve in this study session (e.g., solve 5 numerical problems, revise key definitions, practice quiz)..."
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs text-[#14243A] focus:border-[#3659C9] focus:bg-white focus:outline-none"
                />
              </div>

              <button
                type="submit"
                disabled={savingTask}
                className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-[#142B45] px-5 py-2.5 text-xs font-extrabold text-white hover:bg-[#1e3d60] transition disabled:opacity-60 cursor-pointer"
              >
                {savingTask ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    <span>{editingTaskId ? 'Updating Task...' : 'Saving Study Task...'}</span>
                  </>
                ) : (
                  <>
                    <CheckCircle2 className="h-4 w-4" />
                    <span>{editingTaskId ? 'Update Study Task' : 'Save Study Task'}</span>
                  </>
                )}
              </button>
            </form>
          )}
        </div>

        {/* Right Column: Daily and Weekly Study Schedule */}
        <div className="lg:col-span-8 space-y-6">
          <div className="rounded-3xl border border-[#E5EAF0] bg-white p-6 shadow-xs space-y-5">
            {/* Schedule Toolbar */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-100 pb-4">
              <div className="flex items-center gap-2">
                <div className="flex items-center gap-1 rounded-xl bg-slate-100 p-1">
                  <button
                    type="button"
                    onClick={() => setScheduleViewMode('DAILY')}
                    className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-extrabold transition cursor-pointer whitespace-nowrap ${
                      scheduleViewMode === 'DAILY'
                        ? 'bg-white text-[#14243A] shadow-xs'
                        : 'text-[#667085] hover:text-[#14243A]'
                    }`}
                  >
                    <ListTodo className="h-3.5 w-3.5" />
                    <span>Daily View</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setScheduleViewMode('WEEKLY')}
                    className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-extrabold transition cursor-pointer whitespace-nowrap ${
                      scheduleViewMode === 'WEEKLY'
                        ? 'bg-white text-[#14243A] shadow-xs'
                        : 'text-[#667085] hover:text-[#14243A]'
                    }`}
                  >
                    <CalendarDays className="h-3.5 w-3.5" />
                    <span>Weekly View</span>
                  </button>
                </div>
              </div>

              {/* Date Navigation */}
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() =>
                    setSelectedCalendarDate((prev) =>
                      addDaysToIsoDate(prev, scheduleViewMode === 'WEEKLY' ? -7 : -1)
                    )
                  }
                  className="rounded-xl border border-slate-200 p-2 text-[#14243A] hover:bg-slate-50 transition cursor-pointer"
                  title={scheduleViewMode === 'WEEKLY' ? 'Previous Week' : 'Previous Day'}
                >
                  <ChevronLeft className="h-4 w-4" />
                </button>

                <input
                  type="date"
                  value={selectedCalendarDate}
                  onChange={(e) => {
                    if (e.target.value) setSelectedCalendarDate(e.target.value);
                  }}
                  className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-mono font-bold text-[#14243A] focus:border-[#3659C9] focus:bg-white focus:outline-none"
                />

                <button
                  type="button"
                  onClick={() =>
                    setSelectedCalendarDate((prev) =>
                      addDaysToIsoDate(prev, scheduleViewMode === 'WEEKLY' ? 7 : 1)
                    )
                  }
                  className="rounded-xl border border-slate-200 p-2 text-[#14243A] hover:bg-slate-50 transition cursor-pointer"
                  title={scheduleViewMode === 'WEEKLY' ? 'Next Week' : 'Next Day'}
                >
                  <ChevronRight className="h-4 w-4" />
                </button>

                <button
                  type="button"
                  onClick={() => setSelectedCalendarDate(todayIso)}
                  className="rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-bold text-[#3659C9] hover:bg-blue-50 transition cursor-pointer whitespace-nowrap"
                >
                  Today
                </button>
              </div>
            </div>

            {/* Filter Bar (Status & Subject) */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-center gap-1.5">
                {(
                  [
                    { id: 'ALL', label: `All (${tasks.length})` },
                    { id: 'PENDING', label: `Pending (${progressStats.pending})` },
                    { id: 'COMPLETED', label: `Completed (${progressStats.completed})` },
                  ] as const
                ).map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setStatusFilter(tab.id)}
                    className={`rounded-xl px-3 py-1.5 text-xs font-extrabold transition cursor-pointer whitespace-nowrap ${
                      statusFilter === tab.id
                        ? 'bg-[#142B45] text-white'
                        : 'bg-slate-100 text-[#667085] hover:text-[#14243A]'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>

              <select
                value={subjectFilter}
                onChange={(e) => setSubjectFilter(e.target.value)}
                className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-bold text-[#14243A] focus:border-[#3659C9] focus:bg-white focus:outline-none"
              >
                <option value="ALL">All Enrolled Subjects</option>
                {subjects.map((s: any) => (
                  <option key={s.code} value={s.code}>
                    {s.code} — {s.name}
                  </option>
                ))}
              </select>
            </div>

            {planError && (
              <div className="rounded-xl border border-red-200 bg-red-50 p-3 text-xs font-bold text-red-700">
                {planError}
              </div>
            )}

            {/* Schedule Content */}
            {loadingPlans ? (
              <div className="py-12 text-center space-y-2">
                <Loader2 className="h-6 w-6 animate-spin text-[#3659C9] mx-auto" />
                <p className="text-xs font-bold text-[#667085]">
                  Loading your Study Planner schedule...
                </p>
              </div>
            ) : scheduleViewMode === 'DAILY' ? (
              /* DAILY SCHEDULE VIEW */
              <div className="space-y-3">
                <div className="flex items-center justify-between bg-slate-50 rounded-2xl px-4 py-2.5 border border-slate-200/70">
                  <div className="flex items-center gap-2">
                    <Calendar className="h-4 w-4 text-[#3659C9]" />
                    <span className="font-display text-xs font-extrabold text-[#14243A]">
                      Daily Schedule for {selectedCalendarDate}
                      {selectedCalendarDate === todayIso ? ' (Today)' : ''}
                    </span>
                  </div>
                  <span className="font-mono text-xs font-bold text-[#667085]">
                    {dailyViewTasks.length} session(s)
                  </span>
                </div>

                {dailyViewTasks.length === 0 ? (
                  <div className="rounded-2xl border border-dashed border-slate-200 bg-slate-50/60 p-8 text-center">
                    <Calendar className="h-7 w-7 text-slate-400 mx-auto mb-2" />
                    <p className="text-xs font-bold text-[#14243A]">
                      No Study Tasks Scheduled for {selectedCalendarDate}
                    </p>
                    <p className="text-xs text-[#667085] mt-1 max-w-md mx-auto">
                      Use the Create Study Plan form on the left or click &ldquo;Generate Study Plan with AI&rdquo; to schedule study sessions for this date.
                    </p>
                  </div>
                ) : (
                  <div className="space-y-3">
                    {dailyViewTasks.map((task) => {
                      const isCompleted = task.status === 'COMPLETED';
                      const isBusy = busyTaskId === task.id;
                      return (
                        <div
                          key={task.id}
                          className={`rounded-2xl border p-4 transition ${
                            isCompleted
                              ? 'border-emerald-200 bg-emerald-50/30'
                              : 'border-slate-200 bg-white hover:border-slate-300'
                          }`}
                        >
                          <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                            <div className="flex items-start gap-3">
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => handleToggleStatus(task)}
                                className="mt-0.5 text-[#3659C9] hover:scale-105 transition cursor-pointer shrink-0"
                                title={
                                  isCompleted ? 'Mark as Pending' : 'Mark as Completed'
                                }
                              >
                                {isCompleted ? (
                                  <CheckCircle2 className="h-5 w-5 text-emerald-600" />
                                ) : (
                                  <Circle className="h-5 w-5 text-slate-400 hover:text-[#3659C9]" />
                                )}
                              </button>

                              <div className="space-y-1">
                                <div className="flex flex-wrap items-center gap-2 text-xs text-[#667085]">
                                  <span className="font-mono font-extrabold text-[#3659C9]">
                                    {task.subjectCode}
                                  </span>
                                  <span>·</span>
                                  <span className="font-bold text-[#14243A]">
                                    Unit {task.unitNumber}
                                  </span>
                                  <span>·</span>
                                  <span className="font-mono tabular-nums text-[#14243A]">
                                    {formatTime12Hour(task.startTime)} –{' '}
                                    {formatTime12Hour(task.endTime)} ({task.durationMinutes}m)
                                  </span>
                                  <span>·</span>
                                  <span
                                    className={`font-bold ${
                                      isCompleted ? 'text-emerald-700' : 'text-amber-700'
                                    }`}
                                  >
                                    {isCompleted ? 'Completed' : 'Pending'}
                                  </span>
                                </div>

                                <h3
                                  className={`font-display text-sm font-extrabold ${
                                    isCompleted
                                      ? 'line-through text-slate-500'
                                      : 'text-[#14243A]'
                                  }`}
                                >
                                  {task.subjectName} — {task.topic}
                                </h3>

                                <p className="text-xs text-[#475467] leading-relaxed">
                                  {task.studyGoal}
                                </p>
                              </div>
                            </div>

                            <div className="flex items-center gap-1.5 self-end sm:self-start shrink-0">
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => handleToggleStatus(task)}
                                className={`rounded-xl px-3 py-1.5 text-xs font-bold transition cursor-pointer whitespace-nowrap ${
                                  isCompleted
                                    ? 'border border-slate-200 bg-white text-[#667085] hover:bg-slate-50'
                                    : 'bg-emerald-600 text-white hover:bg-emerald-700'
                                }`}
                              >
                                {isCompleted ? 'Mark Pending' : 'Mark Completed'}
                              </button>

                              <button
                                type="button"
                                onClick={() => handleEditTaskClick(task)}
                                className="rounded-xl border border-slate-200 bg-white p-2 text-[#14243A] hover:bg-slate-50 transition cursor-pointer"
                                title="Edit Study Task"
                              >
                                <Edit3 className="h-3.5 w-3.5" />
                              </button>

                              {confirmDeleteId === task.id ? (
                                <div className="flex items-center gap-1">
                                  <button
                                    type="button"
                                    disabled={isBusy}
                                    onClick={() => handleDeleteTask(task.id)}
                                    className="rounded-lg bg-red-600 px-2.5 py-1.5 text-[11px] font-bold text-white hover:bg-red-700 cursor-pointer"
                                  >
                                    Confirm
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setConfirmDeleteId(null)}
                                    className="rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-[11px] font-bold text-[#667085] cursor-pointer"
                                  >
                                    Cancel
                                  </button>
                                </div>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteId(task.id)}
                                  className="rounded-xl border border-slate-200 bg-white p-2 text-red-600 hover:bg-red-50 transition cursor-pointer"
                                  title="Delete Study Task"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </button>
                              )}
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            ) : (
              /* WEEKLY CALENDAR VIEW (7 Days Monday – Sunday) */
              <div className="space-y-3">
                <div className="flex items-center justify-between bg-slate-50 rounded-2xl px-4 py-2.5 border border-slate-200/70">
                  <div className="flex items-center gap-2">
                    <CalendarDays className="h-4 w-4 text-[#3659C9]" />
                    <span className="font-display text-xs font-extrabold text-[#14243A]">
                      Weekly Calendar ({weekDates[0]} — {weekDates[6]})
                    </span>
                  </div>
                  <span className="font-mono text-xs font-bold text-[#667085]">
                    {progressStats.weeklyCompleted}/{progressStats.weeklyTotal} completed this week
                  </span>
                </div>

                <div className="space-y-3">
                  {weekDates.map((isoDay) => {
                    const dayTasks = filteredTasks.filter((t) => t.studyDate === isoDay);
                    const [yy, mm, dd] = isoDay.split('-').map(Number);
                    const dateObj = new Date(yy, (mm || 1) - 1, dd || 1);
                    const dayLabel = dateObj.toLocaleDateString('en-US', {
                      weekday: 'short',
                      month: 'short',
                      day: 'numeric',
                    });
                    const isToday = isoDay === todayIso;
                    const isSelectedDay = isoDay === selectedCalendarDate;

                    return (
                      <div
                        key={isoDay}
                        className={`rounded-2xl border p-4 transition ${
                          isToday
                            ? 'border-[#3659C9]/40 bg-blue-50/20'
                            : isSelectedDay
                            ? 'border-slate-300 bg-slate-50/40'
                            : 'border-slate-200 bg-white'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2 pb-2.5 mb-2.5 border-b border-slate-100">
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => {
                                setSelectedCalendarDate(isoDay);
                                setScheduleViewMode('DAILY');
                              }}
                              className="font-display text-xs font-extrabold text-[#14243A] hover:text-[#3659C9] transition cursor-pointer"
                            >
                              {dayLabel}
                            </button>
                            <span className="font-mono text-[11px] text-[#667085]">
                              ({isoDay})
                            </span>
                            {isToday && (
                              <span className="text-[11px] font-extrabold text-[#3659C9]">
                                · Today
                              </span>
                            )}
                          </div>

                          <div className="flex items-center gap-2">
                            <span className="font-mono text-[11px] font-bold text-[#667085]">
                              {dayTasks.filter((t) => t.status === 'COMPLETED').length}/
                              {dayTasks.length} done
                            </span>
                            <button
                              type="button"
                              onClick={() => {
                                setStudyDate(isoDay);
                                setSelectedCalendarDate(isoDay);
                                window.scrollTo({ top: 0, behavior: 'smooth' });
                              }}
                              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] font-bold text-[#3659C9] hover:bg-blue-50 transition cursor-pointer"
                            >
                              <Plus className="h-3 w-3" />
                              <span>Add Task</span>
                            </button>
                          </div>
                        </div>

                        {dayTasks.length === 0 ? (
                          <p className="text-xs text-slate-400 py-1">
                            No study sessions scheduled for this day.
                          </p>
                        ) : (
                          <div className="space-y-2">
                            {dayTasks.map((task) => {
                              const isCompleted = task.status === 'COMPLETED';
                              const isBusy = busyTaskId === task.id;
                              return (
                                <div
                                  key={task.id}
                                  className={`rounded-xl border p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
                                    isCompleted
                                      ? 'border-emerald-200 bg-emerald-50/40'
                                      : 'border-slate-200/90 bg-slate-50/60'
                                  }`}
                                >
                                  <div className="flex items-start gap-2.5 min-w-0">
                                    <button
                                      type="button"
                                      disabled={isBusy}
                                      onClick={() => handleToggleStatus(task)}
                                      className="mt-0.5 shrink-0 cursor-pointer"
                                      title={
                                        isCompleted
                                          ? 'Mark as Pending'
                                          : 'Mark as Completed'
                                      }
                                    >
                                      {isCompleted ? (
                                        <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                                      ) : (
                                        <Circle className="h-4 w-4 text-slate-400 hover:text-[#3659C9]" />
                                      )}
                                    </button>
                                    <div className="min-w-0 space-y-0.5">
                                      <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-[#667085]">
                                        <span className="font-mono font-bold text-[#3659C9]">
                                          {task.subjectCode}
                                        </span>
                                        <span>·</span>
                                        <span className="font-bold text-[#14243A]">
                                          Unit {task.unitNumber}
                                        </span>
                                        <span>·</span>
                                        <span className="font-mono tabular-nums text-[#14243A]">
                                          {formatTime12Hour(task.startTime)} –{' '}
                                          {formatTime12Hour(task.endTime)} ({task.durationMinutes}m)
                                        </span>
                                      </div>
                                      <p
                                        className={`text-xs font-extrabold truncate ${
                                          isCompleted
                                            ? 'line-through text-slate-500'
                                            : 'text-[#14243A]'
                                        }`}
                                      >
                                        {task.subjectName}: {task.topic}
                                      </p>
                                      <p className="text-[11px] text-[#475467] line-clamp-2">
                                        {task.studyGoal}
                                      </p>
                                    </div>
                                  </div>

                                  <div className="flex items-center gap-1.5 self-end sm:self-center shrink-0">
                                    <button
                                      type="button"
                                      disabled={isBusy}
                                      onClick={() => handleToggleStatus(task)}
                                      className={`rounded-lg px-2.5 py-1 text-[11px] font-bold transition cursor-pointer whitespace-nowrap ${
                                        isCompleted
                                          ? 'border border-slate-200 bg-white text-[#667085]'
                                          : 'bg-emerald-600 text-white hover:bg-emerald-700'
                                      }`}
                                    >
                                      {isCompleted ? 'Completed' : 'Complete'}
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => handleEditTaskClick(task)}
                                      className="rounded-lg border border-slate-200 bg-white p-1.5 text-[#14243A] hover:bg-slate-100 cursor-pointer"
                                      title="Edit"
                                    >
                                      <Edit3 className="h-3.5 w-3.5" />
                                    </button>
                                    {confirmDeleteId === task.id ? (
                                      <button
                                        type="button"
                                        disabled={isBusy}
                                        onClick={() => handleDeleteTask(task.id)}
                                        className="rounded-lg bg-red-600 px-2 py-1 text-[10px] font-bold text-white cursor-pointer"
                                      >
                                        Delete?
                                      </button>
                                    ) : (
                                      <button
                                        type="button"
                                        onClick={() => setConfirmDeleteId(task.id)}
                                        className="rounded-lg border border-slate-200 bg-white p-1.5 text-red-600 hover:bg-red-50 cursor-pointer"
                                        title="Delete"
                                      >
                                        <Trash2 className="h-3.5 w-3.5" />
                                      </button>
                                    )}
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>

          {/* Section D: Subject-Wise Study Progress Table */}
          <div className="rounded-3xl border border-[#E5EAF0] bg-white p-6 shadow-xs space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div className="flex items-center gap-2">
                <BarChart3 className="h-5 w-5 text-[#3659C9]" />
                <div>
                  <h2 className="font-display text-base font-extrabold text-[#14243A]">
                    Subject-Wise Study Progress
                  </h2>
                  <p className="text-xs text-[#667085]">
                    Calculated directly from your saved study sessions for each enrolled subject
                  </p>
                </div>
              </div>
            </div>

            {progressStats.subjectProgress.length === 0 ? (
              <p className="text-xs text-[#667085] py-4 text-center">
                No enrolled subjects found for your semester.
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 text-[11px] font-extrabold uppercase tracking-wider text-[#667085] bg-slate-50">
                      <th className="py-3 px-4">Enrolled Subject</th>
                      <th className="py-3 px-3 text-center">Scheduled</th>
                      <th className="py-3 px-3 text-center">Completed</th>
                      <th className="py-3 px-3 text-center">Pending</th>
                      <th className="py-3 px-3 text-right">Planned Time</th>
                      <th className="py-3 px-4">Completion Progress</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-xs">
                    {progressStats.subjectProgress.map((sp) => (
                      <tr key={sp.code} className="hover:bg-slate-50/80">
                        <td className="py-3.5 px-4">
                          <p className="font-bold text-[#14243A]">{sp.name}</p>
                          <p className="font-mono text-[11px] text-[#667085]">{sp.code}</p>
                        </td>
                        <td className="py-3.5 px-3 text-center font-mono tabular-nums font-bold text-[#14243A]">
                          {sp.total}
                        </td>
                        <td className="py-3.5 px-3 text-center font-mono tabular-nums font-bold text-emerald-700">
                          {sp.completed}
                        </td>
                        <td className="py-3.5 px-3 text-center font-mono tabular-nums font-bold text-amber-700">
                          {sp.pending}
                        </td>
                        <td className="py-3.5 px-3 text-right font-mono tabular-nums text-[#475467]">
                          {sp.totalMinutes} mins
                        </td>
                        <td className="py-3.5 px-4 min-w-[160px]">
                          <div className="flex items-center gap-2.5">
                            <div className="flex-grow h-2 rounded-full bg-slate-100 overflow-hidden">
                              <div
                                className="h-full bg-[#3659C9] transition-all"
                                style={{ width: `${sp.completionPct}%` }}
                              />
                            </div>
                            <span className="font-mono tabular-nums text-xs font-extrabold text-[#14243A] w-10 text-right">
                              {sp.completionPct}%
                            </span>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
