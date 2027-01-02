import React, { useState, useEffect, useMemo } from 'react';
import { Link } from 'react-router-dom';
import { collection, onSnapshot } from 'firebase/firestore';
import { db } from '../../lib/firebase';
import { useAuth } from '../../context/AuthContext';
import { useStudentAcademicData } from '../../lib/useStudentAcademicData';
import {
  useStudentStudyPlans,
  formatTime12Hour,
  getLocalTodayIso,
  addDaysToIsoDate,
} from '../../lib/studyPlannerService';
import { normalizeDepartmentId } from '../../lib/nominalRollParser';
import {
  Bell,
  FileText,
  BookOpen,
  Award,
  Megaphone,
  Calendar,
  CalendarClock,
  ArrowRight,
  CheckCircle2,
} from 'lucide-react';

interface StudentNotificationItem {
  id: string;
  category: 'ASSIGNMENT' | 'NOTES' | 'EXAM' | 'PERFORMANCE' | 'ACADEMIC' | 'STUDY_PLANNER';
  title: string;
  message: string;
  subjectCode?: string;
  timestampSeconds: number;
  dateLabel: string;
  linkTo: string;
}

export default function StudentNotifications() {
  const { user, studentProfile } = useAuth();
  const {
    subjects,
    assignments,
    facultyNotes,
    syllabi,
    assessments,
    quizAttempts,
    loading,
  } = useStudentAcademicData(studentProfile, user?.uid);
  const { tasks: studyPlanTasks } = useStudentStudyPlans(studentProfile, user?.uid);

  const [directNotifications, setDirectNotifications] = useState<any[]>([]);
  const [approvedExams, setApprovedExams] = useState<any[]>([]);
  const [selectedCategory, setSelectedCategory] = useState<string>('ALL');

  const studentDept = studentProfile
    ? normalizeDepartmentId(studentProfile.department) ||
      String(studentProfile.department || '').trim().toUpperCase()
    : '';
  const studentSem = studentProfile ? Number(studentProfile.semester) || 1 : 1;
  const studentUsn = studentProfile ? String(studentProfile.usn || '').trim().toUpperCase() : '';

  // Listen to explicit notifications collection targeted to this student or their department/semester
  useEffect(() => {
    if (!studentProfile) return;
    const unsub = onSnapshot(
      collection(db, 'notifications'),
      (snap) => {
        const list = snap.docs
          .map((d) => ({ id: d.id, ...d.data() }))
          .filter((n: any) => {
            const targetRole = String(n.targetRole || n.role || '').toUpperCase();
            const recipientUsn = String(n.studentUsn || n.usn || '').trim().toUpperCase();
            const recipientUid = String(n.userId || n.recipientUid || '').trim();
            const nDept =
              normalizeDepartmentId(n.department) ||
              String(n.department || '').trim().toUpperCase();
            const nSem = n.semester ? Number(n.semester) : null;

            if (recipientUsn && recipientUsn === studentUsn) return true;
            if (user?.uid && recipientUid === user.uid) return true;
            if (targetRole === 'STUDENT' || targetRole === 'ALL_STUDENTS') {
              if (nDept && nDept !== studentDept) return false;
              if (nSem && nSem !== studentSem) return false;
              return true;
            }
            return false;
          });
        setDirectNotifications(list);
      },
      (err) => console.warn('Student notifications listener notice:', err)
    );
    return () => unsub();
  }, [studentProfile, studentDept, studentSem, studentUsn, user?.uid]);

  // Listen to approved question papers / exam announcements for the student's enrolled subjects
  useEffect(() => {
    if (!studentProfile) return;
    const unsub = onSnapshot(
      collection(db, 'question_papers'),
      (snap) => {
        const approved = snap.docs
          .map((d) => ({ id: d.id, ...d.data() }))
          .filter(
            (qp: any) =>
              String(qp.status || '').toUpperCase() === 'APPROVED' &&
              (normalizeDepartmentId(qp.department) === studentDept ||
                Number(qp.semester) === studentSem)
          );
        setApprovedExams(approved);
      },
      (err) => console.warn('Exam announcements listener notice:', err)
    );
    return () => unsub();
  }, [studentProfile, studentDept, studentSem]);

  const formatTime = (ts: any): { seconds: number; label: string } => {
    if (ts?.seconds) {
      return {
        seconds: ts.seconds,
        label: new Date(ts.seconds * 1000).toLocaleDateString('en-IN', {
          day: '2-digit',
          month: 'short',
          year: 'numeric',
        }),
      };
    }
    if (typeof ts === 'string' && ts.trim()) {
      const parsed = Date.parse(ts);
      if (!Number.isNaN(parsed)) {
        return {
          seconds: Math.floor(parsed / 1000),
          label: new Date(parsed).toLocaleDateString('en-IN', {
            day: '2-digit',
            month: 'short',
            year: 'numeric',
          }),
        };
      }
    }
    return { seconds: 0, label: 'Active' };
  };

  // Build genuine academic notifications strictly from actual records for this student
  const notificationsFeed = useMemo<StudentNotificationItem[]>(() => {
    const items: StudentNotificationItem[] = [];
    const enrolledCodes = new Set(
      subjects.map((s: any) => String(s.code || '').trim().toUpperCase())
    );

    // 1. Published assignments for enrolled subjects
    for (const asgn of assignments) {
      const t = formatTime(asgn.createdAt || asgn.dueDate);
      items.push({
        id: `asgn_${asgn.id}`,
        category: 'ASSIGNMENT',
        title: `New Assignment Published: ${asgn.title || 'Course Assignment'}`,
        message: `${asgn.subjectName || asgn.subjectCode} (${asgn.subjectCode})${
          asgn.dueDate ? ` · Due Date: ${asgn.dueDate}` : ''
        }`,
        subjectCode: asgn.subjectCode,
        timestampSeconds: t.seconds,
        dateLabel: t.label,
        linkTo: '/student/assignments',
      });
    }

    // 2. Faculty-shared notes uploaded for enrolled subjects
    for (const note of facultyNotes) {
      const t = formatTime(note.createdAt || note.uploadedAt);
      items.push({
        id: `note_${note.id}`,
        category: 'NOTES',
        title: `New Faculty Notes Uploaded: ${note.title || note.fileName || 'Study Notes'}`,
        message: `${note.subjectName || note.subjectCode} (${note.subjectCode}) · Unit ${
          note.unitNumber || note.unit || 1
        }`,
        subjectCode: note.subjectCode,
        timestampSeconds: t.seconds,
        dateLabel: t.label,
        linkTo: `/student/notes?tab=faculty&subject=${encodeURIComponent(
          note.subjectCode || ''
        )}`,
      });
    }

    // 3. Syllabus / Academic materials available for enrolled subjects
    for (const syl of syllabi) {
      const t = formatTime(syl.updatedAt || syl.uploadedAt || syl.createdAt);
      const unitCount = Array.isArray(syl.units)
        ? syl.units.filter((u: any) => String(u?.topics || u?.content || '').trim()).length
        : 0;
      if (unitCount > 0) {
        items.push({
          id: `syl_${syl.id}`,
          category: 'ACADEMIC',
          title: `Syllabus & Academic Material Available: ${syl.subjectName || syl.subjectCode}`,
          message: `Official syllabus (${unitCount} unit(s)) is available for ${syl.subjectCode} for Practice Quizzes, Notes, and Smart Revision.`,
          subjectCode: syl.subjectCode,
          timestampSeconds: t.seconds,
          dateLabel: t.label,
          linkTo: '/student/subjects',
        });
      }
    }

    // 4. Approved Examination Announcements for enrolled subjects
    for (const qp of approvedExams) {
      const code = String(qp.subjectCode || '').trim().toUpperCase();
      if (!enrolledCodes.has(code)) continue;
      const t = formatTime(qp.approvedAt || qp.updatedAt || qp.createdAt);
      items.push({
        id: `exam_${qp.id}`,
        category: 'EXAM',
        title: `Examination Scheduled / Approved: ${qp.examType || 'Assessment'}`,
        message: `${qp.subjectName || qp.subjectCode} (${qp.subjectCode})${
          qp.examDate ? ` · Exam Date: ${qp.examDate}` : ''
        } · Max Marks: ${qp.maxMarks || 40}`,
        subjectCode: qp.subjectCode,
        timestampSeconds: t.seconds,
        dateLabel: t.label,
        linkTo: '/student/smart-revision',
      });
    }

    // 5. Actual Result / Performance Updates
    for (const ev of assessments) {
      const t = formatTime(ev.updatedAt || ev.createdAt);
      items.push({
        id: `eval_${ev.id}`,
        category: 'PERFORMANCE',
        title: `Evaluation Result Published: ${ev.subjectName || ev.subjectCode}`,
        message: `${ev.examType || 'Assessment'} marks recorded: ${
          ev.marksObtained ?? ev.score ?? '—'
        } / ${ev.maxMarks ?? 40}`,
        subjectCode: ev.subjectCode,
        timestampSeconds: t.seconds,
        dateLabel: t.label,
        linkTo: '/student/performance',
      });
    }

    for (const qa of quizAttempts.slice(0, 5)) {
      const t = formatTime(qa.createdAt);
      items.push({
        id: `quiz_${qa.id}`,
        category: 'PERFORMANCE',
        title: `Practice Quiz Completed: ${qa.subjectCode} Unit ${qa.unitNumber}`,
        message: `Scored ${qa.score}/${qa.totalQuestions} (${qa.accuracy}% accuracy) on ${
          qa.difficulty || 'Medium'
        } difficulty.`,
        subjectCode: qa.subjectCode,
        timestampSeconds: t.seconds,
        dateLabel: t.label,
        linkTo: '/student/performance',
      });
    }

    // 6. Direct student notifications from `notifications` collection
    for (const dn of directNotifications) {
      const t = formatTime(dn.createdAt || dn.timestamp);
      items.push({
        id: `dn_${dn.id}`,
        category: 'ACADEMIC',
        title: dn.title || 'Academic Notification',
        message: dn.message || dn.description || '',
        subjectCode: dn.subjectCode,
        timestampSeconds: t.seconds,
        dateLabel: t.label,
        linkTo: dn.link || '/student/dashboard',
      });
    }

    // 7. Study Planner upcoming session reminders (respecting student notification preferences)
    const prefs = (studentProfile?.preferences || {}) as Record<string, any>;
    const studyRemindersEnabled = prefs.studyPlanReminders !== false;
    if (studyRemindersEnabled && studyPlanTasks.length > 0) {
      const todayIso = getLocalTodayIso();
      const nextWeekIso = addDaysToIsoDate(todayIso, 7);
      for (const sp of studyPlanTasks) {
        if (sp.status !== 'PENDING') continue;
        if (sp.studyDate >= todayIso && sp.studyDate <= nextWeekIso) {
          const parsedMs = Date.parse(`${sp.studyDate}T${sp.startTime || '18:00'}:00`);
          const tsSec = !Number.isNaN(parsedMs)
            ? Math.floor(parsedMs / 1000)
            : Math.floor(Date.now() / 1000);
          const isToday = sp.studyDate === todayIso;
          items.push({
            id: `study_${sp.id}`,
            category: 'STUDY_PLANNER',
            title: `${isToday ? 'Today’s Study Session Reminder' : 'Upcoming Study Session'}: ${
              sp.subjectName || sp.subjectCode
            } — Unit ${sp.unitNumber}`,
            message: `${sp.topic} · Scheduled for ${
              isToday ? 'Today' : sp.studyDate
            } (${formatTime12Hour(sp.startTime)} – ${formatTime12Hour(sp.endTime)}, ${
              sp.durationMinutes
            }m) · Goal: ${sp.studyGoal}`,
            subjectCode: sp.subjectCode,
            timestampSeconds: tsSec,
            dateLabel: isToday ? 'Today' : sp.studyDate,
            linkTo: '/student/study-planner',
          });
        }
      }
    }

    return items.sort((a, b) => b.timestampSeconds - a.timestampSeconds);
  }, [
    subjects,
    assignments,
    facultyNotes,
    syllabi,
    approvedExams,
    assessments,
    quizAttempts,
    directNotifications,
    studyPlanTasks,
    studentProfile?.preferences,
  ]);

  const filteredFeed = useMemo(() => {
    if (selectedCategory === 'ALL') return notificationsFeed;
    return notificationsFeed.filter((item) => item.category === selectedCategory);
  }, [notificationsFeed, selectedCategory]);

  if (!studentProfile) return null;

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="rounded-3xl border border-[#E5EAF0] bg-white p-6 shadow-xs flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <span className="text-[11px] font-extrabold uppercase tracking-wider text-[#268F83]">
            Real-Time Academic Updates
          </span>
          <h1 className="font-display text-2xl font-extrabold text-[#14243A] mt-0.5">
            Notifications
          </h1>
          <p className="text-xs text-[#667085] mt-1">
            Genuine academic notifications for {studentProfile.fullName} ({studentProfile.usn}) — Semester {studentProfile.semester}.
          </p>
        </div>

        {/* Category Filter */}
        <div className="flex flex-wrap items-center gap-1.5">
          {[
            { id: 'ALL', label: 'All Updates' },
            { id: 'STUDY_PLANNER', label: 'Study Planner' },
            { id: 'ASSIGNMENT', label: 'Assignments' },
            { id: 'NOTES', label: 'Notes' },
            { id: 'EXAM', label: 'Exams' },
            { id: 'PERFORMANCE', label: 'Results & Performance' },
            { id: 'ACADEMIC', label: 'Academic Material' },
          ].map((cat) => (
            <button
              key={cat.id}
              type="button"
              onClick={() => setSelectedCategory(cat.id)}
              className={`rounded-xl px-3 py-1.5 text-xs font-extrabold transition cursor-pointer ${
                selectedCategory === cat.id
                  ? 'bg-[#3659C9] text-white'
                  : 'bg-slate-100 text-[#667085] hover:text-[#14243A]'
              }`}
            >
              {cat.label}
            </button>
          ))}
        </div>
      </div>

      {/* Feed */}
      <div className="rounded-3xl border border-[#E5EAF0] bg-white p-6 shadow-xs">
        {loading ? (
          <p className="text-xs text-[#667085] py-8 text-center">
            Loading student notifications...
          </p>
        ) : filteredFeed.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-slate-200 bg-slate-50/70 p-10 text-center">
            <Bell className="h-8 w-8 text-slate-400 mx-auto mb-2" />
            <p className="text-xs font-bold text-[#14243A]">
              No Notifications in This Category Yet
            </p>
            <p className="text-xs text-[#667085] mt-1 max-w-md mx-auto">
              When your faculty publishes new assignments, lecture notes, syllabus updates, exam schedules, or evaluation results for your enrolled subjects, they will appear here automatically.
            </p>
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {filteredFeed.map((item) => {
              const badgeConfig =
                item.category === 'ASSIGNMENT'
                  ? {
                      icon: FileText,
                      bg: 'bg-amber-50 text-amber-700 border-amber-200',
                      label: 'Assignment',
                    }
                  : item.category === 'NOTES'
                  ? {
                      icon: BookOpen,
                      bg: 'bg-blue-50 text-[#3659C9] border-blue-200',
                      label: 'Faculty Notes',
                    }
                  : item.category === 'EXAM'
                  ? {
                      icon: Megaphone,
                      bg: 'bg-purple-50 text-purple-700 border-purple-200',
                      label: 'Exam Announcement',
                    }
                  : item.category === 'PERFORMANCE'
                  ? {
                      icon: Award,
                      bg: 'bg-emerald-50 text-emerald-700 border-emerald-200',
                      label: 'Performance / Result',
                    }
                  : item.category === 'STUDY_PLANNER'
                  ? {
                      icon: CalendarClock,
                      bg: 'bg-indigo-50 text-[#3659C9] border-indigo-200',
                      label: 'Study Session Reminder',
                    }
                  : {
                      icon: CheckCircle2,
                      bg: 'bg-teal-50 text-[#268F83] border-teal-200',
                      label: 'Academic Material',
                    };

              const IconComp = badgeConfig.icon;

              return (
                <div
                  key={item.id}
                  className="py-4 first:pt-0 last:pb-0 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
                >
                  <div className="flex items-start gap-3.5">
                    <div
                      className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl border ${badgeConfig.bg}`}
                    >
                      <IconComp className="h-4 w-4" />
                    </div>
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span
                          className={`rounded-md border px-2 py-0.5 text-[10px] font-extrabold uppercase tracking-wider ${badgeConfig.bg}`}
                        >
                          {badgeConfig.label}
                        </span>
                        {item.subjectCode && (
                          <span className="font-mono text-[11px] font-bold text-[#667085]">
                            {item.subjectCode}
                          </span>
                        )}
                        <span className="inline-flex items-center gap-1 text-[11px] text-slate-400">
                          <Calendar className="h-3 w-3" />
                          {item.dateLabel}
                        </span>
                      </div>
                      <h3 className="font-display text-sm font-extrabold text-[#14243A]">
                        {item.title}
                      </h3>
                      <p className="text-xs text-[#475467] leading-relaxed">
                        {item.message}
                      </p>
                    </div>
                  </div>

                  <Link
                    to={item.linkTo}
                    className="inline-flex items-center gap-1.5 self-start sm:self-center shrink-0 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-bold text-[#14243A] hover:bg-slate-50 transition"
                  >
                    <span>Open</span>
                    <ArrowRight className="h-3.5 w-3.5 text-[#3659C9]" />
                  </Link>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
