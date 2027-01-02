import { useState, useEffect } from 'react';
import {
  collection,
  doc,
  addDoc,
  updateDoc,
  deleteDoc,
  onSnapshot,
  query,
  where,
  serverTimestamp,
  writeBatch,
} from 'firebase/firestore';
import { auth, db } from './firebase';
import { StudentProfile } from '../context/AuthContext';
import { handleFirestoreError, OperationType } from './firebaseError';

export interface StudyPlanTask {
  id: string;
  studentUid: string;
  studentUsn: string;
  studentEmail: string;
  department: string;
  semester: number;
  subjectCode: string;
  subjectName: string;
  unitNumber: number;
  unitTitle: string;
  topic: string;
  studyDate: string; // YYYY-MM-DD
  startTime: string; // HH:mm
  endTime: string; // HH:mm
  durationMinutes: number;
  studyGoal: string;
  status: 'PENDING' | 'COMPLETED';
  source: 'MANUAL' | 'AI_SUGGESTED';
  priority?: 'HIGH' | 'MEDIUM' | 'NORMAL';
  sessionType?: 'STUDY' | 'REVISION' | 'WEAK_TOPIC_FOCUS';
  aiReason?: string;
  completedAt?: any;
  createdAt?: any;
  updatedAt?: any;
}

export interface CreateStudyPlanInput {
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
  source?: 'MANUAL' | 'AI_SUGGESTED';
  priority?: 'HIGH' | 'MEDIUM' | 'NORMAL';
  sessionType?: 'STUDY' | 'REVISION' | 'WEAK_TOPIC_FOCUS';
  aiReason?: string;
}

export function calculateDurationMinutes(startTime: string, endTime: string): number {
  if (!startTime || !endTime) return 60;
  const [sh, sm] = startTime.split(':').map(Number);
  const [eh, em] = endTime.split(':').map(Number);
  if (
    !Number.isFinite(sh) ||
    !Number.isFinite(sm) ||
    !Number.isFinite(eh) ||
    !Number.isFinite(em)
  ) {
    return 60;
  }
  const startTotal = sh * 60 + sm;
  const endTotal = eh * 60 + em;
  const diff = endTotal - startTotal;
  return diff > 0 ? diff : 60;
}

export function computeEndTimeFromDuration(startTime: string, durationMinutes: number): string {
  if (!startTime) return '19:00';
  const [sh, sm] = startTime.split(':').map(Number);
  if (!Number.isFinite(sh) || !Number.isFinite(sm)) return '19:00';
  const total = sh * 60 + sm + Math.max(15, Number(durationMinutes) || 60);
  const wrapped = ((total % 1440) + 1440) % 1440;
  const eh = Math.floor(wrapped / 60);
  const em = wrapped % 60;
  return `${String(eh).padStart(2, '0')}:${String(em).padStart(2, '0')}`;
}

export function formatTime12Hour(time24: string): string {
  if (!time24 || !time24.includes(':')) return time24 || '';
  const [hStr, mStr] = time24.split(':');
  const h = Number(hStr);
  const m = Number(mStr);
  if (!Number.isFinite(h) || !Number.isFinite(m)) return time24;
  const period = h >= 12 ? 'PM' : 'AM';
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}:${String(m).padStart(2, '0')} ${period}`;
}

export function getLocalTodayIso(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function addDaysToIsoDate(isoDate: string, daysToAdd: number): string {
  const [y, m, d] = isoDate.split('-').map(Number);
  const dt = new Date(y || new Date().getFullYear(), (m || 1) - 1, d || 1);
  dt.setDate(dt.getDate() + daysToAdd);
  const ny = dt.getFullYear();
  const nm = String(dt.getMonth() + 1).padStart(2, '0');
  const nd = String(dt.getDate()).padStart(2, '0');
  return `${ny}-${nm}-${nd}`;
}

export function getWeekDatesForAnchor(anchorIsoDate: string): string[] {
  const [y, m, d] = anchorIsoDate.split('-').map(Number);
  const dt = new Date(y || new Date().getFullYear(), (m || 1) - 1, d || 1);
  // Start week on Monday
  const dayOfWeek = dt.getDay(); // 0 = Sun, 1 = Mon, ...
  const diffToMonday = dayOfWeek === 0 ? -6 : 1 - dayOfWeek;
  const monday = new Date(dt);
  monday.setDate(dt.getDate() + diffToMonday);

  const weekDates: string[] = [];
  for (let i = 0; i < 7; i++) {
    const cur = new Date(monday);
    cur.setDate(monday.getDate() + i);
    const cy = cur.getFullYear();
    const cm = String(cur.getMonth() + 1).padStart(2, '0');
    const cd = String(cur.getDate()).padStart(2, '0');
    weekDates.push(`${cy}-${cm}-${cd}`);
  }
  return weekDates;
}

export function useStudentStudyPlans(
  studentProfile: StudentProfile | null,
  userUid?: string | null
) {
  const [tasks, setTasks] = useState<StudyPlanTask[]>([]);
  const [loadingPlans, setLoadingPlans] = useState<boolean>(true);
  const [planError, setPlanError] = useState<string | null>(null);

  const studentUsn = studentProfile
    ? String(studentProfile.usn || '').trim().toUpperCase()
    : '';
  const effectiveUid =
    auth.currentUser?.uid ||
    userUid ||
    studentProfile?.uid ||
    studentProfile?.authUid ||
    studentUsn ||
    '';

  useEffect(() => {
    if (!studentProfile || !effectiveUid) {
      setTasks([]);
      setLoadingPlans(false);
      return;
    }

    setLoadingPlans(true);
    setPlanError(null);

    const q = query(
      collection(db, 'student_study_plans'),
      where('studentUid', '==', effectiveUid)
    );

    const unsub = onSnapshot(
      q,
      (snap) => {
        const list: StudyPlanTask[] = snap.docs
          .map((d) => ({
            id: d.id,
            ...(d.data() as Omit<StudyPlanTask, 'id'>),
          }))
          .filter((item) => {
            const matchesUid = item.studentUid === effectiveUid;
            const matchesUsn =
              !studentUsn ||
              !item.studentUsn ||
              String(item.studentUsn).trim().toUpperCase() === studentUsn;
            return matchesUid && matchesUsn;
          })
          .sort((a, b) => {
            const dateCmp = String(a.studyDate || '').localeCompare(String(b.studyDate || ''));
            if (dateCmp !== 0) return dateCmp;
            return String(a.startTime || '').localeCompare(String(b.startTime || ''));
          });

        setTasks(list);
        setLoadingPlans(false);
      },
      (err) => {
        console.warn('Study planner listener error:', err);
        setPlanError('Unable to load your saved study planner tasks.');
        setLoadingPlans(false);
      }
    );

    return () => unsub();
  }, [studentProfile, effectiveUid, studentUsn]);

  const createStudyTask = async (input: CreateStudyPlanInput): Promise<string> => {
    const activeUid = auth.currentUser?.uid || effectiveUid;
    if (!studentProfile || !activeUid) {
      throw new Error('Authenticated student session is required to save a study task.');
    }

    const activeEmail = String(
      auth.currentUser?.email || studentProfile.email || ''
    )
      .trim()
      .toLowerCase();

    const payload = {
      studentUid: activeUid,
      studentUsn: String(studentProfile.usn || '').trim().toUpperCase(),
      studentEmail: activeEmail,
      department: String(studentProfile.department || '').trim(),
      semester: Math.round(Number(studentProfile.semester) || 1),
      subjectCode: String(input.subjectCode || '').trim().slice(0, 30),
      subjectName: String(input.subjectName || '').trim().slice(0, 200),
      unitNumber: Math.round(Math.max(1, Math.min(4, Number(input.unitNumber) || 1))),
      unitTitle: String(input.unitTitle || `Unit ${input.unitNumber || 1}`)
        .trim()
        .slice(0, 250),
      topic: String(input.topic || '').trim().slice(0, 500),
      studyDate: String(input.studyDate || '').trim().slice(0, 15),
      startTime: String(input.startTime || '18:00').trim().slice(0, 10),
      endTime: String(input.endTime || '19:00').trim().slice(0, 10),
      durationMinutes: Math.round(
        Math.max(
          10,
          Math.min(
            720,
            Number(input.durationMinutes) ||
              calculateDurationMinutes(input.startTime, input.endTime)
          )
        )
      ),
      studyGoal: String(input.studyGoal || '').trim().slice(0, 1000),
      status: 'PENDING' as const,
      source: input.source === 'AI_SUGGESTED' ? ('AI_SUGGESTED' as const) : ('MANUAL' as const),
      priority: input.priority || 'NORMAL',
      sessionType: input.sessionType || 'STUDY',
      aiReason: String(input.aiReason || '').trim().slice(0, 500),
      completedAt: null,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };

    try {
      const ref = await addDoc(collection(db, 'student_study_plans'), payload);
      return ref.id;
    } catch (err) {
      throw handleFirestoreError(err, OperationType.CREATE, 'student_study_plans');
    }
  };

  const createBatchStudyTasks = async (inputs: CreateStudyPlanInput[]): Promise<number> => {
    const activeUid = auth.currentUser?.uid || effectiveUid;
    if (!studentProfile || !activeUid) {
      throw new Error('Authenticated student session is required to save study tasks.');
    }
    if (!inputs || inputs.length === 0) return 0;

    const activeEmail = String(
      auth.currentUser?.email || studentProfile.email || ''
    )
      .trim()
      .toLowerCase();

    try {
      const batch = writeBatch(db);
      for (const input of inputs) {
        const newRef = doc(collection(db, 'student_study_plans'));
        batch.set(newRef, {
          studentUid: activeUid,
          studentUsn: String(studentProfile.usn || '').trim().toUpperCase(),
          studentEmail: activeEmail,
          department: String(studentProfile.department || '').trim(),
          semester: Math.round(Number(studentProfile.semester) || 1),
          subjectCode: String(input.subjectCode || '').trim().slice(0, 30),
          subjectName: String(input.subjectName || '').trim().slice(0, 200),
          unitNumber: Math.round(Math.max(1, Math.min(4, Number(input.unitNumber) || 1))),
          unitTitle: String(input.unitTitle || `Unit ${input.unitNumber || 1}`)
            .trim()
            .slice(0, 250),
          topic: String(input.topic || '').trim().slice(0, 500),
          studyDate: String(input.studyDate || '').trim().slice(0, 15),
          startTime: String(input.startTime || '18:00').trim().slice(0, 10),
          endTime: String(input.endTime || '19:00').trim().slice(0, 10),
          durationMinutes: Math.round(
            Math.max(
              10,
              Math.min(
                720,
                Number(input.durationMinutes) ||
                  calculateDurationMinutes(input.startTime, input.endTime)
              )
            )
          ),
          studyGoal: String(input.studyGoal || '').trim().slice(0, 1000),
          status: 'PENDING' as const,
          source: input.source === 'AI_SUGGESTED' ? ('AI_SUGGESTED' as const) : ('MANUAL' as const),
          priority: input.priority || 'NORMAL',
          sessionType: input.sessionType || 'STUDY',
          aiReason: String(input.aiReason || '').trim().slice(0, 500),
          completedAt: null,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
      await batch.commit();
      return inputs.length;
    } catch (err) {
      throw handleFirestoreError(err, OperationType.WRITE, 'student_study_plans');
    }
  };

  const updateStudyTask = async (
    taskId: string,
    updates: Partial<CreateStudyPlanInput> & { status?: 'PENDING' | 'COMPLETED' }
  ): Promise<void> => {
    if (!studentProfile || !effectiveUid) {
      throw new Error('Authenticated student session is required.');
    }

    const cleanUpdates: Record<string, any> = {
      updatedAt: serverTimestamp(),
    };

    if (updates.subjectCode !== undefined) {
      cleanUpdates.subjectCode = String(updates.subjectCode).trim().slice(0, 30);
    }
    if (updates.subjectName !== undefined) {
      cleanUpdates.subjectName = String(updates.subjectName).trim().slice(0, 200);
    }
    if (updates.unitNumber !== undefined) {
      cleanUpdates.unitNumber = Math.max(1, Math.min(4, Number(updates.unitNumber) || 1));
    }
    if (updates.unitTitle !== undefined) {
      cleanUpdates.unitTitle = String(updates.unitTitle).trim().slice(0, 250);
    }
    if (updates.topic !== undefined) {
      cleanUpdates.topic = String(updates.topic).trim().slice(0, 500);
    }
    if (updates.studyDate !== undefined) {
      cleanUpdates.studyDate = String(updates.studyDate).trim().slice(0, 15);
    }
    if (updates.startTime !== undefined) {
      cleanUpdates.startTime = String(updates.startTime).trim().slice(0, 10);
    }
    if (updates.endTime !== undefined) {
      cleanUpdates.endTime = String(updates.endTime).trim().slice(0, 10);
    }
    if (updates.durationMinutes !== undefined) {
      cleanUpdates.durationMinutes = Math.max(
        10,
        Math.min(720, Number(updates.durationMinutes) || 60)
      );
    }
    if (updates.studyGoal !== undefined) {
      cleanUpdates.studyGoal = String(updates.studyGoal).trim().slice(0, 1000);
    }
    if (updates.priority !== undefined) {
      cleanUpdates.priority = updates.priority;
    }
    if (updates.status !== undefined) {
      cleanUpdates.status = updates.status;
      cleanUpdates.completedAt = updates.status === 'COMPLETED' ? serverTimestamp() : null;
    }

    try {
      await updateDoc(doc(db, 'student_study_plans', taskId), cleanUpdates);
    } catch (err) {
      throw handleFirestoreError(
        err,
        OperationType.UPDATE,
        `student_study_plans/${taskId}`
      );
    }
  };

  const toggleStudyTaskCompletion = async (
    taskId: string,
    currentStatus: 'PENDING' | 'COMPLETED'
  ): Promise<void> => {
    const nextStatus = currentStatus === 'COMPLETED' ? 'PENDING' : 'COMPLETED';
    await updateStudyTask(taskId, { status: nextStatus });
  };

  const deleteStudyTask = async (taskId: string): Promise<void> => {
    if (!studentProfile || !effectiveUid) {
      throw new Error('Authenticated student session is required.');
    }
    try {
      await deleteDoc(doc(db, 'student_study_plans', taskId));
    } catch (err) {
      throw handleFirestoreError(
        err,
        OperationType.DELETE,
        `student_study_plans/${taskId}`
      );
    }
  };

  return {
    tasks,
    loadingPlans,
    planError,
    createStudyTask,
    createBatchStudyTasks,
    updateStudyTask,
    toggleStudyTaskCompletion,
    deleteStudyTask,
  };
}
