import { useState, useEffect, useCallback, useRef } from 'react';
import { collection, onSnapshot } from 'firebase/firestore';
import { db } from './firebase';
import { StudentProfile } from '../context/AuthContext';
import { normalizeDepartmentId } from './nominalRollParser';
import {
  getStructuredSyllabusFromDoc,
  extractStructuredSyllabusFromSource,
  stripInlineCollegeAndAdminNoise,
} from './syllabusParser';

export interface NormalizedSyllabusUnit {
  unitNumber: number;
  title: string;
  hours?: string;
  topics: string;
  content: string;
}

// Module-level cache so syllabus normalization & file extraction are never repeated across page switches
const normalizedSyllabusCache = new Map<string, any>();
const fileExtractionCache = new Map<string, NormalizedSyllabusUnit[]>();
const fileExtractionInFlight = new Set<string>();

export function resolveUnitNumberFromRecord(record: any): number {
  const candidates = [record?.unitNumber, record?.moduleNumber, record?.unit, record?.moduleNo];
  for (const raw of candidates) {
    if (typeof raw === 'number' && Number.isFinite(raw) && raw >= 1 && raw <= 5) {
      return raw;
    }
    if (typeof raw === 'string' && raw.trim()) {
      const str = raw.trim().toUpperCase();
      const numMatch = str.match(/\b([1-5])\b/);
      if (numMatch) return Number(numMatch[1]);
      if (/\bIV\b/.test(str)) return 4;
      if (/\bIII\b/.test(str)) return 3;
      if (/\bII\b/.test(str)) return 2;
      if (/\bI\b/.test(str)) return 1;
    }
  }
  if (typeof record?.courseOutcome === 'string') {
    const coMatch = record.courseOutcome.toUpperCase().match(/CO\s*([1-4])/);
    if (coMatch) return Number(coMatch[1]);
  }
  return 1;
}

export function cleanSyllabusAcademicText(raw: string): string {
  if (!raw) return '';
  const stripped = stripInlineCollegeAndAdminNoise(String(raw))
    .replace(/\bBASAVESHWAR\s+ENGINEERING\s+COLLEGE\b[,\s]*(?:BAGALKOT(?:E)?)?/gi, '')
    .replace(/\bB\.?\s*V\.?\s*V\.?\s*S(?:ANGHA)?\b/gi, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
  return stripped;
}

export function normalizeSyllabusUnits(rawUnits: any[]): NormalizedSyllabusUnit[] {
  if (!Array.isArray(rawUnits)) return [];
  const unitMap = new Map<number, NormalizedSyllabusUnit>();

  rawUnits.forEach((u: any, idx: number) => {
    if (!u) return;
    const uNum = resolveUnitNumberFromRecord(u) || idx + 1;
    if (uNum < 1 || uNum > 4) return;

    const rawTitle = String(u.title || u.unitTitle || u.name || '').trim();
    const rawTopics = String(
      u.topics || u.content || u.unitTopics || u.unitContent || u.description || ''
    ).trim();

    const cleanedTitle = cleanSyllabusAcademicText(rawTitle) || `Unit ${uNum}`;
    const cleanedTopics = cleanSyllabusAcademicText(rawTopics);

    if (!rawTitle && !rawTopics) return;

    const existing = unitMap.get(uNum);
    if (!existing || (cleanedTopics.length > existing.topics.length)) {
      unitMap.set(uNum, {
        unitNumber: uNum,
        title: cleanedTitle,
        hours: u.hours ? String(u.hours).trim() : existing?.hours,
        topics: cleanedTopics || cleanedTitle,
        content: cleanedTopics || cleanedTitle,
      });
    }
  });

  return Array.from(unitMap.values()).sort((a, b) => a.unitNumber - b.unitNumber);
}

export function normalizeSyllabusDoc(rawDoc: any): any {
  if (!rawDoc) return null;
  const cacheKey = `${rawDoc.id || rawDoc.subjectCode}_${
    rawDoc.updatedAt?.seconds || rawDoc.uploadedAt?.seconds || 0
  }_${Array.isArray(rawDoc.units) ? rawDoc.units.length : 0}`;

  if (normalizedSyllabusCache.has(cacheKey)) {
    return normalizedSyllabusCache.get(cacheKey);
  }

  const structured = getStructuredSyllabusFromDoc(
    rawDoc,
    rawDoc.subjectCode || '',
    rawDoc.subjectName || ''
  );

  const normalizedUnits = normalizeSyllabusUnits(
    structured?.units && structured.units.length > 0 ? structured.units : rawDoc.units || []
  );

  const cachedExtracted = rawDoc.fileUrl ? fileExtractionCache.get(rawDoc.fileUrl) : undefined;
  const finalUnits =
    normalizedUnits.length > 0
      ? normalizedUnits
      : cachedExtracted && cachedExtracted.length > 0
      ? cachedExtracted
      : [];

  const result = {
    ...rawDoc,
    subjectCode: String(rawDoc.subjectCode || '').trim(),
    subjectName: String(rawDoc.subjectName || '').trim(),
    units: finalUnits,
    courseOutcomes:
      structured?.courseOutcomes && structured.courseOutcomes.length > 0
        ? structured.courseOutcomes
        : Array.isArray(rawDoc.courseOutcomes)
        ? rawDoc.courseOutcomes
        : [],
    programOutcomes:
      structured?.programOutcomes && structured.programOutcomes.length > 0
        ? structured.programOutcomes
        : Array.isArray(rawDoc.programOutcomes)
        ? rawDoc.programOutcomes
        : [],
  };

  normalizedSyllabusCache.set(cacheKey, result);
  return result;
}

export function getUnitSyllabus(
  syllabusDoc: any,
  unitNumber: number | string
): NormalizedSyllabusUnit | null {
  if (!syllabusDoc || !Array.isArray(syllabusDoc.units)) return null;
  const targetNum = Number(unitNumber);
  if (!Number.isFinite(targetNum)) return null;

  const found = syllabusDoc.units.find(
    (u: any) => resolveUnitNumberFromRecord(u) === targetNum
  );
  if (!found) return null;

  const topics = String(found.topics || found.content || '').trim();
  const title = String(found.title || '').trim();
  if (!topics && !title) return null;

  return {
    unitNumber: targetNum,
    title: title || `Unit ${targetNum}`,
    hours: found.hours,
    topics: topics || title,
    content: topics || title,
  };
}

function normalizeCodeKey(code: any): string {
  return String(code || '')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '');
}

// Shared module-level store so navigating between Practice Quiz, Notes, Smart Revision, and My Subjects
// reuses already-fetched Firestore records in 0ms without creating duplicate Firestore listeners.
interface SharedAcademicState {
  key: string;
  subjects: any[];
  syllabi: any[];
  facultyNotes: any[];
  assignments: any[];
  questionBank: any[];
  submissions: any[];
  quizAttempts: any[];
  assessments: any[];
  loading: boolean;
  initialSyllabusFetchMs: number;
  subscribers: Set<() => void>;
  unsubs: Array<() => void>;
}

let sharedStore: SharedAcademicState | null = null;
const mergedSubjectSyllabusCache = new Map<string, any>();

function notifySharedSubscribers() {
  if (!sharedStore) return;
  for (const cb of sharedStore.subscribers) {
    cb();
  }
}

function ensureSharedAcademicStore(
  studentDept: string,
  studentSem: number,
  studentUsn: string,
  userUid?: string | null
): SharedAcademicState {
  const storeKey = `${studentDept}_${studentSem}_${studentUsn}_${userUid || ''}`;
  if (sharedStore && sharedStore.key === storeKey) {
    return sharedStore;
  }

  if (sharedStore) {
    sharedStore.unsubs.forEach((u) => u());
  }
  mergedSubjectSyllabusCache.clear();

  const fetchStart = performance.now();
  const state: SharedAcademicState = {
    key: storeKey,
    subjects: [],
    syllabi: [],
    facultyNotes: [],
    assignments: [],
    questionBank: [],
    submissions: [],
    quizAttempts: [],
    assessments: [],
    loading: true,
    initialSyllabusFetchMs: 0,
    subscribers: new Set(),
    unsubs: [],
  };
  sharedStore = state;

  // 1. Real-time listener on subjects strictly filtered by student's department AND semester
  const unsubSubjects = onSnapshot(
    collection(db, 'subjects'),
    (snap) => {
      const matched = snap.docs
        .map((d) => ({ id: d.id, ...d.data() }))
        .filter((s: any) => {
          const subDept =
            normalizeDepartmentId(s.department) ||
            String(s.department || '').trim().toUpperCase();
          const subSem = Number(s.semester);
          return subDept === studentDept && subSem === studentSem;
        })
        .sort((a: any, b: any) =>
          String(a.code || '').localeCompare(String(b.code || ''))
        );

      state.subjects = matched;
      state.loading = false;
      mergedSubjectSyllabusCache.clear();
      notifySharedSubscribers();
    },
    (err) => {
      console.warn('Subjects listener notice:', err);
      state.loading = false;
      notifySharedSubscribers();
    }
  );

  // 2. Syllabi listener with automatic normalization
  const unsubSyllabi = onSnapshot(
    collection(db, 'syllabi'),
    (snap) => {
      const t0 = performance.now();
      const allSyl = snap.docs.map((d) => normalizeSyllabusDoc({ id: d.id, ...d.data() }));
      state.syllabi = allSyl;
      if (state.initialSyllabusFetchMs === 0) {
        state.initialSyllabusFetchMs = Math.max(1, Math.round(performance.now() - fetchStart));
      } else {
        state.initialSyllabusFetchMs = Math.max(1, Math.round(performance.now() - t0));
      }
      mergedSubjectSyllabusCache.clear();
      notifySharedSubscribers();
    },
    (err) => console.warn('Syllabi listener notice:', err)
  );

  // 3. Faculty-shared subject notes listener
  const unsubNotes = onSnapshot(
    collection(db, 'subject_notes'),
    (snap) => {
      state.facultyNotes = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
      notifySharedSubscribers();
    },
    (err) => console.warn('Subject notes listener notice:', err)
  );

  // 4. Published assignments listener
  const unsubAssignments = onSnapshot(
    collection(db, 'assignments'),
    (snap) => {
      state.assignments = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
      notifySharedSubscribers();
    },
    (err) => console.warn('Assignments listener notice:', err)
  );

  // 5. Question bank listener
  const unsubQb = onSnapshot(
    collection(db, 'question_bank'),
    (snap) => {
      state.questionBank = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
      notifySharedSubscribers();
    },
    (err) => console.warn('Question bank listener notice:', err)
  );

  // 6. Student's assignment submissions
  const unsubSubmissions = onSnapshot(
    collection(db, 'assignment_submissions'),
    (snap) => {
      state.submissions = snap.docs
        .map((d) => ({ id: d.id, ...d.data() }))
        .filter(
          (s: any) =>
            String(s.studentUsn || '').trim().toUpperCase() === studentUsn ||
            (userUid && s.studentUid === userUid)
        );
      notifySharedSubscribers();
    },
    (err) => console.warn('Assignment submissions listener notice:', err)
  );

  // 7. Student's practice quiz attempts
  const unsubQuizzes = onSnapshot(
    collection(db, 'student_quiz_attempts'),
    (snap) => {
      state.quizAttempts = snap.docs
        .map((d) => ({ id: d.id, ...d.data() }))
        .filter(
          (q: any) =>
            String(q.studentUsn || '').trim().toUpperCase() === studentUsn ||
            (userUid && q.studentUid === userUid)
        )
        .sort(
          (a: any, b: any) =>
            (b.createdAt?.seconds || 0) - (a.createdAt?.seconds || 0)
        );
      notifySharedSubscribers();
    },
    (err) => console.warn('Quiz attempts listener notice:', err)
  );

  // 8. Student's official assessments
  const unsubAssess = onSnapshot(
    collection(db, 'student_assessments'),
    (snap) => {
      state.assessments = snap.docs
        .map((d) => ({ id: d.id, ...d.data() }))
        .filter(
          (a: any) =>
            String(a.usn || a.studentUsn || '').trim().toUpperCase() === studentUsn ||
            (userUid && a.studentUid === userUid)
        );
      notifySharedSubscribers();
    },
    (err) => console.warn('Assessments listener notice:', err)
  );

  state.unsubs = [
    unsubSubjects,
    unsubSyllabi,
    unsubNotes,
    unsubAssignments,
    unsubQb,
    unsubSubmissions,
    unsubQuizzes,
    unsubAssess,
  ];

  return state;
}

export function useStudentAcademicData(
  studentProfile: StudentProfile | null,
  userUid?: string | null
) {
  const [, setVersionTick] = useState(0);

  const mountedRef = useRef(true);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const studentDept = studentProfile
    ? normalizeDepartmentId(studentProfile.department) ||
      String(studentProfile.department || '').trim().toUpperCase()
    : '';
  const studentSem = studentProfile ? Number(studentProfile.semester) || 1 : 1;
  const studentUsn = studentProfile
    ? String(studentProfile.usn || '').trim().toUpperCase()
    : '';

  const store =
    studentProfile && studentDept
      ? ensureSharedAcademicStore(studentDept, studentSem, studentUsn, userUid)
      : null;

  useEffect(() => {
    if (!store) return;
    const listener = () => {
      if (mountedRef.current) {
        setVersionTick((t) => t + 1);
      }
    };
    store.subscribers.add(listener);
    return () => {
      store.subscribers.delete(listener);
    };
  }, [store]);

  const subjects = store?.subjects || [];
  const syllabi = store?.syllabi || [];
  const facultyNotes = store?.facultyNotes || [];
  const assignments = store?.assignments || [];
  const questionBank = store?.questionBank || [];
  const submissions = store?.submissions || [];
  const quizAttempts = store?.quizAttempts || [];
  const assessments = store?.assessments || [];
  const loading = store ? store.loading : false;

  // Filter syllabi, notes, assignments, and question bank strictly to enrolled subjects
  const enrolledSubjectKeys = new Set(
    subjects.map((s: any) => normalizeCodeKey(s.code))
  );
  const enrolledSubjectNames = new Set(
    subjects.map((s: any) => String(s.name || '').trim().toUpperCase()).filter(Boolean)
  );

  const enrolledSyllabi = syllabi.filter((syl: any) => {
    const codeKey = normalizeCodeKey(syl.subjectCode);
    if (codeKey && enrolledSubjectKeys.has(codeKey)) return true;
    const nameKey = String(syl.subjectName || '').trim().toUpperCase();
    if (nameKey && enrolledSubjectNames.has(nameKey)) return true;
    return false;
  });

  // If any enrolled syllabus has an uploaded fileUrl in storage but its units array wasn't extracted yet,
  // extract it once and cache it in memory (matching FacultyGenerateQP behavior without duplicating docs)
  useEffect(() => {
    for (const syl of enrolledSyllabi) {
      if (
        syl &&
        syl.fileUrl &&
        (!Array.isArray(syl.units) || syl.units.length === 0) &&
        !fileExtractionCache.has(syl.fileUrl) &&
        !fileExtractionInFlight.has(syl.fileUrl)
      ) {
        fileExtractionInFlight.add(syl.fileUrl);
        extractStructuredSyllabusFromSource({
          fileUrl: syl.fileUrl,
          fileName: syl.fileName || 'syllabus.pdf',
          subjectCode: syl.subjectCode || '',
          subjectName: syl.subjectName || '',
        })
          .then((parsed) => {
            if (Array.isArray(parsed.units) && parsed.units.length > 0) {
              const norm = normalizeSyllabusUnits(parsed.units);
              if (norm.length > 0) {
                fileExtractionCache.set(syl.fileUrl, norm);
                normalizedSyllabusCache.clear();
                mergedSubjectSyllabusCache.clear();
                notifySharedSubscribers();
              }
            }
          })
          .catch(() => {
            // Non-fatal
          })
          .finally(() => {
            fileExtractionInFlight.delete(syl.fileUrl);
          });
      }
    }
  }, [enrolledSyllabi]);

  const enrolledFacultyNotes = facultyNotes
    .filter((n: any) => enrolledSubjectKeys.has(normalizeCodeKey(n.subjectCode)))
    .sort((a: any, b: any) => (b.createdAt?.seconds || 0) - (a.createdAt?.seconds || 0));

  const enrolledAssignments = assignments
    .filter((a: any) => enrolledSubjectKeys.has(normalizeCodeKey(a.subjectCode)))
    .sort((a: any, b: any) => (b.createdAt?.seconds || 0) - (a.createdAt?.seconds || 0));

  const enrolledQuestionBank = questionBank.filter((q: any) =>
    enrolledSubjectKeys.has(normalizeCodeKey(q.subjectCode))
  );

  // Unified syllabus lookup used identically by My Subjects, Notes, Smart Revision, Practice Quiz, and Doubt Tutor
  const getSyllabusForSubject = useCallback(
    (subjectCode: string) => {
      const targetKey = normalizeCodeKey(subjectCode);
      if (!targetKey) return null;

      if (mergedSubjectSyllabusCache.has(targetKey)) {
        return mergedSubjectSyllabusCache.get(targetKey);
      }

      const subjectObj = subjects.find(
        (s: any) => normalizeCodeKey(s.code) === targetKey
      );
      const targetName = String(subjectObj?.name || '').trim().toUpperCase();

      // Find all matching syllabus records for this subject
      const candidates = enrolledSyllabi.filter((s: any) => {
        if (normalizeCodeKey(s.subjectCode) === targetKey) return true;
        if (
          targetName &&
          String(s.subjectName || '').trim().toUpperCase() === targetName
        ) {
          return true;
        }
        return false;
      });

      if (candidates.length === 0) return null;

      // Re-normalize with any newly cached file extractions and pick/merge the richest record
      const normalizedCandidates = candidates.map((c) => normalizeSyllabusDoc(c));

      // Sort candidates so records with the most populated units and latest timestamp come first
      normalizedCandidates.sort((a, b) => {
        const uDiff = (b.units?.length || 0) - (a.units?.length || 0);
        if (uDiff !== 0) return uDiff;
        const tB = b.updatedAt?.seconds || b.uploadedAt?.seconds || 0;
        const tA = a.updatedAt?.seconds || a.uploadedAt?.seconds || 0;
        return tB - tA;
      });

      const primary = normalizedCandidates[0];

      // Merge units across candidates if primary is missing any unit present in another doc for the same subject
      const mergedUnitMap = new Map<number, NormalizedSyllabusUnit>();
      for (const cand of normalizedCandidates) {
        for (const u of cand.units || []) {
          const existing = mergedUnitMap.get(u.unitNumber);
          if (!existing || (u.topics && u.topics.length > existing.topics.length)) {
            mergedUnitMap.set(u.unitNumber, u);
          }
        }
      }

      const mergedUnits = Array.from(mergedUnitMap.values()).sort(
        (a, b) => a.unitNumber - b.unitNumber
      );

      const mergedResult = {
        ...primary,
        subjectCode: subjectObj?.code || primary.subjectCode || subjectCode,
        subjectName: subjectObj?.name || primary.subjectName || '',
        units: mergedUnits,
      };
      mergedSubjectSyllabusCache.set(targetKey, mergedResult);
      return mergedResult;
    },
    [enrolledSyllabi, subjects]
  );

  return {
    subjects,
    syllabi: enrolledSyllabi,
    facultyNotes: enrolledFacultyNotes,
    assignments: enrolledAssignments,
    questionBank: enrolledQuestionBank,
    submissions,
    quizAttempts,
    assessments,
    loading,
    syllabusFetchMs: store?.initialSyllabusFetchMs || 0,
    getSyllabusForSubject,
  };
}
