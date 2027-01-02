import {
  collection,
  doc,
  getDocs,
  getDoc,
  setDoc,
  updateDoc,
  deleteDoc,
  query,
  where,
  orderBy,
  serverTimestamp,
} from 'firebase/firestore';
import { db } from '../lib/firebase';
import {
  EvaluationSession,
  StudentScriptEvaluation,
  EvaluationQuestion,
  QuestionEvaluationResult,
  ReferenceMaterialItem,
  ScriptFileItem,
  BestOfRuleSummary,
} from '../types/evaluation';

const SESSIONS_COLLECTION = 'evaluation_sessions';
const SCRIPTS_COLLECTION = 'evaluation_scripts';

/**
 * Call backend to extract structured questions & marks from an uploaded Question Paper
 */
export async function extractQPFromApi(payload: {
  base64Data?: string;
  mimeType?: string;
  rawText?: string;
  subjectCode: string;
  subjectName: string;
  examType: string;
}): Promise<{
  examTitle: string;
  totalMaxMarks: number;
  questions: EvaluationQuestion[];
  extractedText?: string;
}> {
  const resp = await fetch('/api/evaluation/extract-qp', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });

  if (!resp.ok) {
    const errorData = await resp.json().catch(() => ({ error: 'Extraction failed' }));
    throw new Error(errorData.error || `HTTP error ${resp.status}`);
  }

  return await resp.json();
}

/**
 * Call backend to evaluate a student's handwritten answer script
 */
export async function evaluateScriptWithApi(payload: {
  student: {
    studentId: string;
    usn: string;
    name: string;
    semester: number;
    section?: string;
    department: string;
  };
  subject: {
    subjectCode: string;
    subjectName: string;
    examType: string;
    academicYear: string;
  };
  questions: EvaluationQuestion[];
  referenceMaterials?: ReferenceMaterialItem[];
  markingScheme?: string;
  scriptFiles: Array<{
    fileName: string;
    mimeType: string;
    base64Data?: string;
  }>;
  singleQuestionId?: string | null;
}): Promise<{
  subjectMismatch?: boolean;
  subjectMismatchReason?: string;
  detectedSubject?: string;
  questionEvaluations: QuestionEvaluationResult[];
  totalMarksObtained: number;
  totalMaxMarks: number;
  percentage: number;
  bestOfRuleSummary?: BestOfRuleSummary;
  overallSummary: string;
  strengths: string[];
  improvementSuggestions: string[];
  status: 'Pending Faculty Verification';
}> {
  const resp = await fetch('/api/evaluation/evaluate-script', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });

  if (!resp.ok) {
    const errorData = await resp.json().catch(() => ({ error: 'Evaluation failed' }));
    throw new Error(errorData.error || `HTTP error ${resp.status}`);
  }

  return await resp.json();
}

/**
 * Load all Evaluation Sessions created by or accessible to this faculty member
 */
export async function getFacultyEvaluationSessions(
  facultyUid: string,
  subjectCode?: string
): Promise<EvaluationSession[]> {
  try {
    let q = query(
      collection(db, SESSIONS_COLLECTION),
      where('facultyUid', '==', facultyUid)
    );

    if (subjectCode) {
      q = query(
        collection(db, SESSIONS_COLLECTION),
        where('facultyUid', '==', facultyUid),
        where('subjectCode', '==', subjectCode)
      );
    }

    const snapshot = await getDocs(q);
    const sessions: EvaluationSession[] = [];

    snapshot.forEach((docSnap) => {
      sessions.push({
        id: docSnap.id,
        ...(docSnap.data() as any),
      });
    });

    // Sort by updatedAt descending
    sessions.sort((a, b) => new Date(b.updatedAt || 0).getTime() - new Date(a.updatedAt || 0).getTime());
    return sessions;
  } catch (err) {
    console.warn('Error fetching evaluation sessions from Firestore:', err);
    return [];
  }
}

/**
 * Recursively remove all `undefined` values from an object or array
 * so that Firestore's `setDoc` / `updateDoc` never throws:
 * "Unsupported field value: undefined"
 */
export function removeUndefinedFields<T>(obj: T): T {
  if (obj === null || obj === undefined) {
    return obj;
  }
  if (Array.isArray(obj)) {
    return obj.map((item) => removeUndefinedFields(item)) as unknown as T;
  }
  if (typeof obj === 'object') {
    const cleaned: any = {};
    for (const [key, value] of Object.entries(obj)) {
      if (value !== undefined) {
        cleaned[key] = removeUndefinedFields(value);
      }
    }
    return cleaned as T;
  }
  return obj;
}

/**
 * Create or update an Evaluation Session
 */
export async function saveEvaluationSession(session: Partial<EvaluationSession> & { id: string }): Promise<void> {
  const docRef = doc(db, SESSIONS_COLLECTION, session.id);
  const dataToSave = removeUndefinedFields({
    ...session,
    updatedAt: new Date().toISOString(),
  });
  await setDoc(docRef, dataToSave, { merge: true });
}

/**
 * Delete an Evaluation Session and all associated student scripts
 */
export async function deleteEvaluationSession(sessionId: string): Promise<void> {
  // 1. Delete associated student evaluations
  try {
    const scriptsQ = query(collection(db, SCRIPTS_COLLECTION), where('sessionId', '==', sessionId));
    const scriptsSnap = await getDocs(scriptsQ);
    const deletePromises = scriptsSnap.docs.map((d) => deleteDoc(d.ref));
    await Promise.all(deletePromises);
  } catch (e) {
    console.warn('Error cleaning up associated scripts:', e);
  }

  // 2. Delete the session document
  await deleteDoc(doc(db, SESSIONS_COLLECTION, sessionId));
}

/**
 * Get all Student Script Evaluations for a given Session (and optionally merge any scripts by the same faculty for the same subject/exam across semesters)
 */
export async function getSessionStudentEvaluations(
  sessionId: string,
  facultyUid?: string,
  subjectCode?: string,
  examType?: string
): Promise<StudentScriptEvaluation[]> {
  try {
    const q = query(collection(db, SCRIPTS_COLLECTION), where('sessionId', '==', sessionId));
    const snapshot = await getDocs(q);
    const scriptsMap = new Map<string, StudentScriptEvaluation>();

    snapshot.forEach((docSnap) => {
      const data = docSnap.data() as any;
      // Enforce faculty ownership if facultyUid is provided
      if (facultyUid && data.facultyUid && data.facultyUid !== facultyUid) {
        return;
      }
      scriptsMap.set(docSnap.id, {
        id: docSnap.id,
        ...data,
      });
    });

    // Also include scripts owned by this facultyUid for the same subjectCode & examType so switching semesters preserves all records
    if (facultyUid && subjectCode) {
      try {
        const facQ = query(
          collection(db, SCRIPTS_COLLECTION),
          where('facultyUid', '==', facultyUid)
        );
        const facSnap = await getDocs(facQ);
        facSnap.forEach((docSnap) => {
          const data = docSnap.data() as any;
          if (
            data.subjectCode === subjectCode &&
            (!examType || !data.examType || data.examType === examType)
          ) {
            if (!scriptsMap.has(docSnap.id)) {
              scriptsMap.set(docSnap.id, {
                id: docSnap.id,
                ...data,
              });
            }
          }
        });
      } catch (innerErr) {
        console.warn('Notice loading additional faculty subject scripts:', innerErr);
      }
    }

    const scripts = Array.from(scriptsMap.values());
    // Sort by USN ascending
    scripts.sort((a, b) => (a.studentUsn || '').localeCompare(b.studentUsn || ''));
    return scripts;
  } catch (err) {
    console.warn('Error fetching session student evaluations:', err);
    return [];
  }
}

/**
 * Save a single Student Script Evaluation
 */
export async function saveStudentScriptEvaluation(
  evaluation: Partial<StudentScriptEvaluation> & { id: string }
): Promise<void> {
  const docRef = doc(db, SCRIPTS_COLLECTION, evaluation.id);
  const dataToSave = removeUndefinedFields({
    ...evaluation,
    updatedAt: new Date().toISOString(),
  });
  await setDoc(docRef, dataToSave, { merge: true });
}

/**
 * Faculty updates question-wise marks and comments during manual verification
 */
export async function updateStudentScriptMarks(
  scriptId: string,
  questionEvaluations: QuestionEvaluationResult[],
  facultyNotes: string,
  totalMarksObtained: number,
  percentage: number,
  totalMaxMarks?: number,
  bestOfRuleSummary?: any
): Promise<void> {
  const docRef = doc(db, SCRIPTS_COLLECTION, scriptId);
  const updateData: any = {
    questionEvaluations,
    facultyNotes: facultyNotes || '',
    totalMarksObtained: Number(totalMarksObtained) || 0,
    percentage: Number(percentage) || 0,
    status: 'Pending Faculty Verification',
    updatedAt: new Date().toISOString(),
  };
  if (totalMaxMarks !== undefined) {
    updateData.totalMaxMarks = Number(totalMaxMarks) || 0;
  }
  if (bestOfRuleSummary !== undefined) {
    updateData.bestOfRuleSummary = bestOfRuleSummary;
  }
  await updateDoc(docRef, removeUndefinedFields(updateData));
}

/**
 * Faculty approves the student evaluation (Transitions to Approved status and updates Student Performance)
 */
export async function approveStudentEvaluation(
  scriptId: string,
  facultyName: string,
  facultyEmail: string,
  extraPayload?: {
    totalMarksObtained?: number;
    totalMaxMarks?: number;
    percentage?: number;
    bestOfRuleSummary?: any;
    questionEvaluations?: any[];
    facultyNotes?: string;
    facultyUid?: string;
    session?: EvaluationSession;
    student?: {
      studentId: string;
      studentUsn: string;
      studentName: string;
      department: string;
      semester: number;
      section?: string;
    };
  }
): Promise<void> {
  const approvalTimestamp = new Date().toISOString();
  const cleanFacultyEmail = (facultyEmail || '').trim().toLowerCase();
  const resolvedFacultyUid = extraPayload?.facultyUid || extraPayload?.session?.facultyUid || '';
  const approverTag = `${facultyName} (${cleanFacultyEmail || facultyEmail})`;

  // 1. Update evaluation_scripts document (use setDoc with merge to avoid 'document not found' errors)
  const docRef = doc(db, SCRIPTS_COLLECTION, scriptId);
  const scriptUpdateData: any = {
    id: scriptId,
    status: 'Approved',
    approvedAt: approvalTimestamp,
    approvedBy: approverTag,
    approvedByUid: resolvedFacultyUid || undefined,
    facultyUid: resolvedFacultyUid || undefined,
    facultyEmail: cleanFacultyEmail || undefined,
    facultyName: facultyName || undefined,
    updatedAt: approvalTimestamp,
  };

  if (extraPayload?.session?.id) {
    scriptUpdateData.sessionId = extraPayload.session.id;
  }
  if (extraPayload?.session?.subjectCode) {
    scriptUpdateData.subjectCode = extraPayload.session.subjectCode;
  }
  if (extraPayload?.session?.subjectName) {
    scriptUpdateData.subjectName = extraPayload.session.subjectName;
  }
  if (extraPayload?.session?.examType) {
    scriptUpdateData.examType = extraPayload.session.examType;
  }
  if (extraPayload?.session?.academicYear) {
    scriptUpdateData.academicYear = extraPayload.session.academicYear;
  }
  if (extraPayload?.student?.studentId) {
    scriptUpdateData.studentId = extraPayload.student.studentId;
  }
  if (extraPayload?.student?.studentUsn) {
    scriptUpdateData.studentUsn = extraPayload.student.studentUsn;
  }
  if (extraPayload?.student?.studentName) {
    scriptUpdateData.studentName = extraPayload.student.studentName;
  }
  if (extraPayload?.student?.department) {
    scriptUpdateData.department = extraPayload.student.department;
  }
  if (extraPayload?.student?.semester) {
    scriptUpdateData.semester = extraPayload.student.semester;
  }
  if (extraPayload?.student?.section) {
    scriptUpdateData.section = extraPayload.student.section;
  }

  // Final marks strictly out of 40 (Best 2 full questions of 20 marks each)
  const approvedTotalMarks = Math.min(40, Number(extraPayload?.totalMarksObtained ?? 0));
  const approvedMaxMarks = 40;
  const approvedPercentage = approvedMaxMarks > 0
    ? Number(((approvedTotalMarks / approvedMaxMarks) * 100).toFixed(1))
    : 0;

  scriptUpdateData.totalMarksObtained = approvedTotalMarks;
  scriptUpdateData.totalMaxMarks = approvedMaxMarks;
  scriptUpdateData.percentage = approvedPercentage;

  if (extraPayload?.bestOfRuleSummary !== undefined) {
    scriptUpdateData.bestOfRuleSummary = {
      ...extraPayload.bestOfRuleSummary,
      totalMarksObtained: approvedTotalMarks,
      totalMaxMarks: approvedMaxMarks,
      percentage: approvedPercentage,
    };
  }
  if (extraPayload?.questionEvaluations !== undefined) {
    scriptUpdateData.questionEvaluations = extraPayload.questionEvaluations;
  }
  if (extraPayload?.facultyNotes !== undefined) {
    scriptUpdateData.facultyNotes = extraPayload.facultyNotes;
  }

  await setDoc(docRef, removeUndefinedFields(scriptUpdateData), { merge: true });

  // 2. Persist to student_assessments for Student Performance tracking (linked to approving facultyUid)
  if (extraPayload?.session && extraPayload?.student) {
    const ses = extraPayload.session;
    const st = extraPayload.student;
    const cleanUsn = (st.studentUsn || st.studentId || '').trim();
    const assessDocId = `assess_${ses.id}_${cleanUsn}`;
    const assessRef = doc(db, 'student_assessments', assessDocId);

    const assessData = removeUndefinedFields({
      id: assessDocId,
      usn: cleanUsn,
      studentUsn: cleanUsn,
      studentName: st.studentName || 'Student',
      studentId: st.studentId || cleanUsn,
      department: st.department || ses.department || 'AIML',
      semester: Number(st.semester || ses.semester || 1),
      section: st.section || 'A',
      subjectCode: ses.subjectCode,
      subjectName: ses.subjectName,
      assessmentName: ses.examType || 'Continuous Internal Evaluation (CIE)',
      examType: ses.examType || 'Continuous Internal Evaluation (CIE)',
      academicYear: ses.academicYear || '2026-2027',
      marksObtained: approvedTotalMarks,
      maxMarks: approvedMaxMarks,
      percentage: approvedPercentage,
      evaluationSessionId: ses.id,
      evaluationScriptId: scriptId,
      status: 'Approved',
      approvedAt: approvalTimestamp,
      approvedBy: approverTag,
      approvedByUid: resolvedFacultyUid || undefined,
      facultyUid: resolvedFacultyUid || undefined,
      facultyEmail: cleanFacultyEmail || facultyEmail,
      facultyName: facultyName || ses.facultyName || 'Faculty Member',
      countedQuestions: extraPayload.bestOfRuleSummary?.countedQuestions || [],
      excludedQuestions: extraPayload.bestOfRuleSummary?.excludedQuestions || [],
      updatedAt: approvalTimestamp,
    });

    await setDoc(assessRef, assessData, { merge: true });
  }
}

/**
 * Delete a student script evaluation
 */
export async function deleteStudentScriptEvaluation(scriptId: string): Promise<void> {
  await deleteDoc(doc(db, SCRIPTS_COLLECTION, scriptId));
}
