import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  useAuth,
  isSubjectAssignedToFaculty,
} from '../../context/AuthContext';
import {
  collection,
  onSnapshot,
  query,
  where,
  getDocs,
} from 'firebase/firestore';
import { db } from '../../lib/firebase';
import {
  GraduationCap,
  FileText,
  CheckCircle2,
  AlertCircle,
  UploadCloud,
  Trash2,
  Eye,
  Edit3,
  Download,
  Sparkles,
  RefreshCw,
  Search,
  Plus,
  ArrowLeft,
  BookOpen,
  Layers,
  ShieldCheck,
  CheckSquare,
  FileCheck2,
  Maximize2,
  ChevronRight,
  ChevronLeft,
  ChevronDown,
  HelpCircle,
  Info,
  Clock,
  X,
  FileSpreadsheet,
  Loader2,
} from 'lucide-react';
import {
  getDepartmentName,
  areDepartmentsEqual,
  normalizeDepartmentId,
} from '../../lib/departments';
import {
  EvaluationSession,
  StudentScriptEvaluation,
  EvaluationQuestion,
  QuestionEvaluationResult,
  ReferenceMaterialItem,
  ScriptFileItem,
  QuestionCategory,
  EvaluationStatus,
} from '../../types/evaluation';
import {
  extractQPFromApi,
  evaluateScriptWithApi,
  getFacultyEvaluationSessions,
  saveEvaluationSession,
  deleteEvaluationSession,
  getSessionStudentEvaluations,
  saveStudentScriptEvaluation,
  updateStudentScriptMarks,
  approveStudentEvaluation,
  deleteStudentScriptEvaluation,
} from '../../services/evaluationService';
import {
  generateStudentEvaluationPdf,
} from '../../lib/evaluationPdfExport';
import { extractTextFromBlob } from '../../lib/syllabusParser';

const EXAM_TYPE_OPTIONS = [
  'CIE 1',
  'CIE 2',
  'Semester End Examination',
  'Lab Continuous Evaluation',
  'Make-up / Re-test Examination',
];

const QUESTION_CATEGORIES: QuestionCategory[] = [
  'THEORY',
  'NUMERICAL',
  'PROGRAMMING',
  'DIAGRAM',
  'GRAPH',
];

export function getFullQuestionNumber(q: { questionNo?: any; subLabel?: string }): number {
  const subStr = String(q.subLabel || '');
  const subMatch = subStr.match(/^(?:Q|Question\s*)?(\d+)/i) || subStr.match(/(\d+)/);
  if (subMatch) {
    return parseInt(subMatch[1], 10);
  }
  const qStr = String(q.questionNo ?? '');
  const qMatch = qStr.match(/^(?:Q|Question\s*)?(\d+)/i) || qStr.match(/(\d+)/);
  if (qMatch) {
    return parseInt(qMatch[1], 10);
  }
  if (typeof q.questionNo === 'number' && q.questionNo > 0) {
    return q.questionNo;
  }
  return 1;
}

export function calculateBestOfEvaluation(
  questions: any[],
  verifiedMarksMap?: Record<string, number>
) {
  const groups: Record<number, {
    subIds: string[];
    subLabels: string[];
    obtained: number;
    max: number;
  }> = {};

  (questions || []).forEach((q: any, idx: number) => {
    const qId = q.questionId || q.id || `q_${idx}`;
    const qNum = getFullQuestionNumber(q);
    const label = q.subLabel || String(q.questionNo || `${qNum}`);
    const max = Number(q.maxMarks ?? q.marks ?? 0);
    const awarded = verifiedMarksMap && verifiedMarksMap[qId] !== undefined
      ? Number(verifiedMarksMap[qId])
      : Number(q.awardedMarks ?? 0);

    if (!groups[qNum]) {
      groups[qNum] = { subIds: [], subLabels: [], obtained: 0, max: 0 };
    }
    groups[qNum].subIds.push(qId);
    groups[qNum].subLabels.push(label);
    groups[qNum].obtained += awarded;
    groups[qNum].max += max;
  });

  const sortedNums = Object.keys(groups).map(Number).sort((a, b) => a - b);
  // CIE Rule: Best 2 full questions out of 3 (40 marks maximum)
  const isBestTwo = sortedNums.length >= 2;

  // Rank by obtained marks descending (break ties by lower question number)
  const ranked = [...sortedNums].sort((a, b) => {
    const diff = groups[b].obtained - groups[a].obtained;
    if (Math.abs(diff) > 0.001) return diff;
    return a - b;
  });

  const countedNums = ranked.slice(0, 2);
  const excludedNums = ranked.slice(2);

  const fullQuestions = sortedNums.map((num) => {
    const g = groups[num];
    const isCounted = countedNums.includes(num);
    const roundedObtained = Math.round(g.obtained * 10) / 10;
    return {
      questionNum: num,
      label: `Q${num}`,
      subQuestionLabels: g.subLabels,
      obtainedMarks: roundedObtained,
      maxMarks: g.max,
      percentage: g.max > 0 ? Number(((roundedObtained / g.max) * 100).toFixed(1)) : 0,
      isCounted,
    };
  });

  let totalObtained = 0;
  let rawSum = 0;
  let rawMax = 0;

  fullQuestions.forEach((fq) => {
    rawSum += fq.obtainedMarks;
    rawMax += fq.maxMarks;
    if (fq.isCounted) {
      totalObtained += fq.obtainedMarks;
    }
  });

  // Final marks strictly out of 40 (highest 2 full questions)
  const totalMax = 40;
  totalObtained = Math.min(totalMax, Math.round(totalObtained * 10) / 10);
  const percentage = totalMax > 0 ? Number(((totalObtained / totalMax) * 100).toFixed(1)) : 0;

  return {
    isApplied: sortedNums.length >= 3,
    countedQuestions: countedNums.map((n) => `Q${n}`),
    excludedQuestions: excludedNums.map((n) => `Q${n}`),
    fullQuestionScores: fullQuestions,
    bestTwoTotal: totalObtained,
    bestTwoMax: totalMax,
    totalMarksObtained: totalObtained,
    totalMaxMarks: totalMax,
    percentage,
    totalAllQuestions: Math.round(rawSum * 10) / 10,
    maxAllQuestions: rawMax,
  };
}

const ALL_EIGHT_SEMESTERS = [1, 2, 3, 4, 5, 6, 7, 8];

export default function FacultyEvaluation() {
  const { user, facultyProfile, adminProfile, department: authDepartment } = useAuth();

  // 1. Core State
  const [assignedSubjects, setAssignedSubjects] = useState<any[]>([]);
  const [selectedSubjectCode, setSelectedSubjectCode] = useState<string>('');
  const [selectedExamFilter, setSelectedExamFilter] = useState<string>('CIE 1');
  const [sessions, setSessions] = useState<EvaluationSession[]>([]);
  const [activeSession, setActiveSession] = useState<EvaluationSession | null>(null);
  const [loading, setLoading] = useState(true);

  // Semester Selection & Configuration State
  const [selectedSemester, setSelectedSemester] = useState<number>(1);
  const [hasSelectedSemester, setHasSelectedSemester] = useState<boolean>(false);
  const [semestersDropdownOpen, setSemestersDropdownOpen] = useState<boolean>(false);
  const [semesterStudentListOpen, setSemesterStudentListOpen] = useState<boolean>(false);
  const [configuredActiveSemesters, setConfiguredActiveSemesters] = useState<number[]>(ALL_EIGHT_SEMESTERS);
  const [hasSemesterConfigDoc, setHasSemesterConfigDoc] = useState<boolean>(false);
  const semestersDropdownRef = useRef<HTMLDivElement | null>(null);

  // 2. Modals & UI Navigation
  const [activeTab, setActiveTab] = useState<'qp' | 'reference' | 'scripts' | 'verify'>('qp');
  const [newSessionModalOpen, setNewSessionModalOpen] = useState(false);
  const [selectedStudentForVerification, setSelectedStudentForVerification] = useState<StudentScriptEvaluation | null>(null);

  // 3. New Session Form
  const [formSubjectCode, setFormSubjectCode] = useState('');
  const [formExamType, setFormExamType] = useState('CIE 1');
  const [formAcademicYear, setFormAcademicYear] = useState('2025-26');
  const [formSemester, setFormSemester] = useState(1);
  const [formTitle, setFormTitle] = useState('');
  const [savingSession, setSavingSession] = useState(false);

  // 4. QP Upload & AI Extraction State
  const [qpFile, setQpFile] = useState<File | null>(null);
  const [qpExtracting, setQpExtracting] = useState(false);
  const [qpExtractionNotice, setQpExtractionNotice] = useState<string | null>(null);

  // 5. Reference Materials State (Supports multiple reference notes & documents)
  const [referenceFiles, setReferenceFiles] = useState<ReferenceMaterialItem[]>([]);
  const [markingSchemeNotes, setMarkingSchemeNotes] = useState('');
  const [uploadingRef, setUploadingRef] = useState(false);
  const [isDraggingRef, setIsDraggingRef] = useState(false);
  const [textNoteModalOpen, setTextNoteModalOpen] = useState(false);
  const [previewRefModalItem, setPreviewRefModalItem] = useState<ReferenceMaterialItem | null>(null);
  const [textNoteForm, setTextNoteForm] = useState({
    title: '',
    unitTag: 'All Units',
    content: '',
  });

  // 6. Student Answer Scripts State
  const [allDepartmentStudents, setAllDepartmentStudents] = useState<any[]>([]);
  const [sessionScripts, setSessionScripts] = useState<StudentScriptEvaluation[]>([]);
  const [studentSearchTerm, setStudentSearchTerm] = useState('');
  const [uploadingStudentId, setUploadingStudentId] = useState<string | null>(null);
  const [evaluatingStudentId, setEvaluatingStudentId] = useState<string | null>(null);
  const [batchEvaluating, setBatchEvaluating] = useState(false);
  const [batchProgress, setBatchProgress] = useState<{ current: number; total: number } | null>(null);

  // 7. Verification Console State
  const [verifiedMarks, setVerifiedMarks] = useState<Record<string, number>>({});
  const [facultyQuestionNotes, setFacultyQuestionNotes] = useState<Record<string, string>>({});
  const [editableFeedback, setEditableFeedback] = useState<Record<string, string>>({});
  const [overallRemarks, setOverallRemarks] = useState('');
  const [reEvaluatingQuestionId, setReEvaluatingQuestionId] = useState<string | null>(null);

  // Approval state
  const [approvingStudentId, setApprovingStudentId] = useState<string | null>(null);

  // Delete uploaded script modal state
  const [deleteConfirmScript, setDeleteConfirmScript] = useState<{
    student: any;
    script: StudentScriptEvaluation;
  } | null>(null);
  const [isDeletingScript, setIsDeletingScript] = useState(false);

  // Notifications / feedback
  const [toastMessage, setToastMessage] = useState<{ text: string; type: 'success' | 'error' | 'info' } | null>(null);

  const showToast = (text: string, type: 'success' | 'error' | 'info' = 'info') => {
    setToastMessage({ text, type });
    setTimeout(() => setToastMessage(null), 4000);
  };

  const authorizedDepartment = useMemo(() => {
    return (
      facultyProfile?.department ||
      adminProfile?.department ||
      authDepartment ||
      activeSession?.department ||
      ''
    );
  }, [facultyProfile?.department, adminProfile?.department, authDepartment, activeSession?.department]);

  // Close Semesters dropdown on outside click
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (semestersDropdownRef.current && !semestersDropdownRef.current.contains(e.target as Node)) {
        setSemestersDropdownOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  // Helper: Read file to base64
  const fileToBase64 = (file: File): Promise<string> => {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => {
        const result = reader.result as string;
        const commaIdx = result.indexOf(',');
        resolve(commaIdx >= 0 ? result.slice(commaIdx + 1) : result);
      };
      reader.onerror = () => reject(new Error('Failed to read file'));
      reader.readAsDataURL(file);
    });
  };

  // ----------------------------------------------------
  // Load Actual Semester Configuration from Firebase
  // ----------------------------------------------------
  useEffect(() => {
    if (!user) return;
    const targetDeptKey =
      normalizeDepartmentId(authorizedDepartment) ||
      String(authorizedDepartment || '').trim().toLowerCase();

    const unsub = onSnapshot(
      collection(db, 'semesters_config'),
      (snapshot) => {
        let matchedData: any = null;
        for (const d of snapshot.docs) {
          const dData = d.data();
          const dDept =
            normalizeDepartmentId(dData.department || d.id) ||
            String(dData.department || d.id).trim().toLowerCase();
          if (
            (targetDeptKey && dDept === targetDeptKey) ||
            areDepartmentsEqual(dData.department || d.id, authorizedDepartment)
          ) {
            matchedData = dData;
            break;
          }
        }
        if (!matchedData && snapshot.size === 1) {
          matchedData = snapshot.docs[0].data();
        }

        if (matchedData) {
          let activeList: number[] = [];
          if (Array.isArray(matchedData.activeSemesters)) {
            activeList = matchedData.activeSemesters
              .map((n: any) => Number(n))
              .filter((n: number) => Number.isInteger(n) && n >= 1 && n <= 8);
          } else if (matchedData.semestersStatus && typeof matchedData.semestersStatus === 'object') {
            activeList = ALL_EIGHT_SEMESTERS.filter((s) => {
              const st = String(
                matchedData.semestersStatus[s] || matchedData.semestersStatus[String(s)] || ''
              ).toUpperCase();
              return st === 'ACTIVE';
            });
          }

          if (activeList.length > 0) {
            setConfiguredActiveSemesters(activeList);
            setHasSemesterConfigDoc(true);
            setFormSemester((prev) => (activeList.includes(prev) ? prev : activeList[0]));
            return;
          }
        }

        setConfiguredActiveSemesters(ALL_EIGHT_SEMESTERS);
        setHasSemesterConfigDoc(false);
      },
      (err) => {
        console.warn('Error loading semesters_config:', err);
      }
    );

    return () => unsub();
  }, [user, authorizedDepartment]);

  const isSemesterActive = (sem: number): boolean => {
    if (!hasSemesterConfigDoc) return true;
    return configuredActiveSemesters.includes(Number(sem));
  };

  // ----------------------------------------------------
  // Initial Data Fetching: Assigned Subjects
  // ----------------------------------------------------
  useEffect(() => {
    if (!user) return;

    const unsub = onSnapshot(collection(db, 'subjects'), (snapshot) => {
      const allSub: any[] = snapshot.docs.map((d) => ({ id: d.id, ...d.data() }));
      const mine = allSub.filter((sub) =>
        isSubjectAssignedToFaculty(sub, user.uid, facultyProfile, adminProfile)
      );
      setAssignedSubjects(mine);
      if (mine.length > 0 && !selectedSubjectCode) {
        setSelectedSubjectCode(mine[0].code);
      }
      setLoading(false);
    });

    return () => unsub();
  }, [user, facultyProfile, adminProfile]);

  // Load Sessions for Faculty
  useEffect(() => {
    if (!user) return;
    loadSessions();
  }, [user, selectedSubjectCode]);

  const loadSessions = async () => {
    if (!user) return;
    try {
      const loaded = await getFacultyEvaluationSessions(user.uid, selectedSubjectCode || undefined);
      setSessions(loaded);
      if (activeSession) {
        const refreshed = loaded.find((s) => s.id === activeSession.id);
        if (refreshed) setActiveSession(refreshed);
      }
    } catch (e) {
      console.warn('Failed to load sessions:', e);
    }
  };

  // ----------------------------------------------------
  // Real-time Enrolled Students Listener for Authorized Department
  // ----------------------------------------------------
  useEffect(() => {
    if (!user) return;
    const unsub = onSnapshot(
      collection(db, 'students'),
      (snap) => {
        const allStudents = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
        const deptToMatch = activeSession?.department || authorizedDepartment;
        const deptFiltered = allStudents.filter((st: any) => {
          const statusUpper = String(st.status || 'ACTIVE').trim().toUpperCase();
          const isEnrolled =
            !st.status || statusUpper === 'ENROLLED' || statusUpper === 'ACTIVE';
          if (!isEnrolled) return false;
          if (!deptToMatch) return true;
          return (
            areDepartmentsEqual(st.department, deptToMatch) ||
            String(st.department || '').trim().toUpperCase() ===
              String(deptToMatch || '').trim().toUpperCase()
          );
        });
        deptFiltered.sort((a: any, b: any) => (a.usn || '').localeCompare(b.usn || ''));
        setAllDepartmentStudents(deptFiltered);
      },
      (err) => {
        console.error('Error loading students from Firestore:', err);
      }
    );
    return () => unsub();
  }, [user, activeSession?.department, authorizedDepartment]);

  // Enrolled students strictly belonging to the selected semester and authorized department
  const enrolledStudents = useMemo(() => {
    const targetSem = Number(selectedSemester || activeSession?.semester || 1);
    return allDepartmentStudents.filter(
      (st: any) => Number(st.semester) === targetSem
    );
  }, [allDepartmentStudents, selectedSemester, activeSession?.semester]);

  // Sync selectedSemester when an activeSession is opened (if not already explicitly switched)
  useEffect(() => {
    if (!activeSession) return;
    if (!hasSelectedSemester && activeSession.semester) {
      setSelectedSemester(Number(activeSession.semester));
    }
    setReferenceFiles(activeSession.referenceMaterials || []);
    setMarkingSchemeNotes(activeSession.markingSchemeText || '');
  }, [activeSession?.id]);

  // Load & preserve uploaded answer scripts and evaluation records across semesters
  useEffect(() => {
    if (!user) return;
    let isMounted = true;

    async function fetchScriptsForContext() {
      try {
        if (activeSession) {
          const scripts = await getSessionStudentEvaluations(
            activeSession.id,
            user?.uid,
            activeSession.subjectCode,
            activeSession.examType
          );
          if (isMounted) setSessionScripts(scripts);
        } else if (semesterStudentListOpen) {
          const targetSubjectCode =
            selectedSubjectCode || assignedSubjects[0]?.code || '';
          const matchedSes =
            sessions.find(
              (s) =>
                (!targetSubjectCode || s.subjectCode === targetSubjectCode) &&
                Number(s.semester) === Number(selectedSemester)
            ) ||
            sessions.find((s) => !targetSubjectCode || s.subjectCode === targetSubjectCode) ||
            sessions[0];

          if (matchedSes) {
            const scripts = await getSessionStudentEvaluations(
              matchedSes.id,
              user?.uid,
              matchedSes.subjectCode,
              matchedSes.examType
            );
            if (isMounted) setSessionScripts(scripts);
          } else if (targetSubjectCode) {
            const scripts = await getSessionStudentEvaluations(
              `virtual_${targetSubjectCode}`,
              user?.uid,
              targetSubjectCode,
              selectedExamFilter || 'CIE 1'
            );
            if (isMounted) setSessionScripts(scripts);
          } else {
            if (isMounted) setSessionScripts([]);
          }
        }
      } catch (err) {
        console.error('Error loading evaluation scripts:', err);
      }
    }

    fetchScriptsForContext();
    return () => {
      isMounted = false;
    };
  }, [
    user,
    activeSession?.id,
    activeSession?.subjectCode,
    activeSession?.examType,
    selectedSemester,
    semesterStudentListOpen,
    selectedSubjectCode,
    selectedExamFilter,
    sessions.length,
  ]);

  // Handler: Select a Semester (Semester 1 .. Semester 8) from the Semesters dropdown
  const handleSelectSemester = (semNum: number) => {
    setSelectedSemester(semNum);
    setHasSelectedSemester(true);
    setSemestersDropdownOpen(false);
    setSelectedStudentForVerification(null);

    // Check if there is a subject specifically assigned for this semester
    const subForSem = assignedSubjects.find((s) => Number(s.semester) === Number(semNum));
    if (subForSem && !activeSession) {
      setSelectedSubjectCode(subForSem.code);
    }

    if (activeSession) {
      // Check if faculty has a dedicated session for the same subject + exam + selected semester
      const matchingSemSession = sessions.find(
        (s) =>
          s.subjectCode === activeSession.subjectCode &&
          s.examType === activeSession.examType &&
          Number(s.semester) === Number(semNum)
      );
      if (matchingSemSession && matchingSemSession.id !== activeSession.id) {
        setActiveSession(matchingSemSession);
      }
      setActiveTab('scripts');
    } else {
      const targetSubCode =
        (subForSem ? subForSem.code : selectedSubjectCode) ||
        assignedSubjects[0]?.code ||
        '';
      const existingSession =
        sessions.find(
          (s) =>
            (!targetSubCode || s.subjectCode === targetSubCode) &&
            Number(s.semester) === Number(semNum)
        ) ||
        sessions.find((s) => !targetSubCode || s.subjectCode === targetSubCode);

      if (existingSession) {
        setActiveSession(existingSession);
        setActiveTab('scripts');
      } else {
        setSemesterStudentListOpen(true);
      }
    }
  };

  // ----------------------------------------------------
  // Handler: Create New Evaluation Session
  // ----------------------------------------------------
  const handleCreateSession = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;

    const matchedSub = assignedSubjects.find((s) => s.code === formSubjectCode);
    const subTitle = matchedSub?.name || 'Academic Course';
    const dept = matchedSub?.department || facultyProfile?.department || 'CSE';
    const sem = Number(formSemester || matchedSub?.semester || selectedSemester || 1);

    if (!isSemesterActive(sem)) {
      showToast(
        `Semester ${sem} is currently inactive in the department configuration and is not available for new evaluation.`,
        'error'
      );
      return;
    }

    setSavingSession(true);
    try {
      const newId = `eval_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
      const sessionData: EvaluationSession = {
        id: newId,
        title: (formTitle ? formTitle.replace(/\bValuation\b/g, 'Evaluation') : `${formExamType} Evaluation - ${matchedSub?.code || 'Course'}`),
        subjectCode: matchedSub?.code || formSubjectCode,
        subjectName: subTitle,
        department: dept,
        semester: sem,
        academicYear: formAcademicYear,
        examType: formExamType,
        facultyUid: user.uid,
        facultyEmail: user.email || '',
        facultyName: facultyProfile?.fullName || 'Faculty Member',
        qpQuestions: [],
        totalMaxMarks: 50,
        referenceMaterials: [],
        markingSchemeText: '',
        totalStudents: 0,
        evaluatedCount: 0,
        approvedCount: 0,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };

      await saveEvaluationSession(sessionData);
      setSessions((prev) => [sessionData, ...prev]);
      setActiveSession(sessionData);
      setSelectedSemester(sem);
      setHasSelectedSemester(true);
      setNewSessionModalOpen(false);
      showToast('Evaluation session created successfully!', 'success');
    } catch (err: any) {
      showToast(err?.message || 'Failed to create evaluation session.', 'error');
    } finally {
      setSavingSession(false);
    }
  };

  // ----------------------------------------------------
  // Handler: Upload QP and Trigger AI Extraction
  // ----------------------------------------------------
  const handleExtractQuestionPaper = async () => {
    if (!activeSession) return;
    if (!qpFile) {
      showToast('Please select a Question Paper file (PDF or image).', 'error');
      return;
    }

    setQpExtracting(true);
    setQpExtractionNotice(null);

    try {
      const base64Data = await fileToBase64(qpFile);
      const res = await extractQPFromApi({
        base64Data,
        mimeType: qpFile.type || 'application/pdf',
        subjectCode: activeSession.subjectCode,
        subjectName: activeSession.subjectName,
        examType: activeSession.examType,
      });

      const updatedSession: EvaluationSession = {
        ...activeSession,
        qpFileName: qpFile.name,
        qpQuestions: res.questions,
        totalMaxMarks: res.totalMaxMarks,
        updatedAt: new Date().toISOString(),
      };

      await saveEvaluationSession(updatedSession);
      setActiveSession(updatedSession);
      setSessions((prev) => prev.map((s) => (s.id === updatedSession.id ? updatedSession : s)));
      showToast(`Successfully extracted ${res.questions.length} questions from Question Paper!`, 'success');
    } catch (err: any) {
      console.error('QP Extraction failed:', err);
      setQpExtractionNotice(err?.message || 'Failed to extract questions. You can enter or edit them manually below.');
      showToast('Extraction failed. You may add or edit questions manually.', 'error');
    } finally {
      setQpExtracting(false);
    }
  };

  // Manual editing of Question Paper subquestions
  const handleUpdateQpQuestion = (qIndex: number, field: keyof EvaluationQuestion, value: any) => {
    if (!activeSession) return;
    const updated = [...activeSession.qpQuestions];
    updated[qIndex] = { ...updated[qIndex], [field]: value };
    const newTotal = updated.reduce((sum, q) => sum + (Number(q.marks) || 0), 0);

    const updatedSession: EvaluationSession = {
      ...activeSession,
      qpQuestions: updated,
      totalMaxMarks: newTotal,
    };
    setActiveSession(updatedSession);
  };

  const handleAddQpQuestion = () => {
    if (!activeSession) return;
    const nextNum = activeSession.qpQuestions.length + 1;
    const newQ: EvaluationQuestion = {
      id: `q_custom_${Date.now()}`,
      questionNo: nextNum,
      subLabel: `${nextNum}a`,
      questionText: 'Explain the working principle and provide step-by-step derivation or diagram.',
      marks: 6,
      category: 'THEORY',
      diagramRequired: false,
    };
    const updated = [...activeSession.qpQuestions, newQ];
    const newTotal = updated.reduce((sum, q) => sum + q.marks, 0);

    const updatedSession: EvaluationSession = {
      ...activeSession,
      qpQuestions: updated,
      totalMaxMarks: newTotal,
    };
    setActiveSession(updatedSession);
  };

  const handleDeleteQpQuestion = (qIndex: number) => {
    if (!activeSession) return;
    const updated = activeSession.qpQuestions.filter((_, idx) => idx !== qIndex);
    const newTotal = updated.reduce((sum, q) => sum + q.marks, 0);

    const updatedSession: EvaluationSession = {
      ...activeSession,
      qpQuestions: updated,
      totalMaxMarks: newTotal,
    };
    setActiveSession(updatedSession);
  };

  const handleSaveQuestionsToFirestore = async () => {
    if (!activeSession) return;
    try {
      await saveEvaluationSession(activeSession);
      showToast('Question Paper structure saved successfully!', 'success');
    } catch (e: any) {
      showToast(e?.message || 'Failed to save question structure.', 'error');
    }
  };

  // ----------------------------------------------------
  // Handlers: Multi-File Reference Notes & Evaluation Scheme
  // ----------------------------------------------------
  const readFileAsText = (file: File): Promise<string> => {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve((reader.result as string) || '');
      reader.onerror = () => reject(new Error('Failed to read text file'));
      reader.readAsText(file);
    });
  };

  const processAndAddReferenceFiles = async (files: File[]) => {
    if (!activeSession || files.length === 0) return;
    setUploadingRef(true);

    try {
      const newItems: ReferenceMaterialItem[] = [];

      for (let i = 0; i < files.length; i++) {
        const file = files[i];
        const base64 = await fileToBase64(file);
        let type: ReferenceMaterialItem['type'] = 'txt';
        let mimeType = file.type || '';

        const lowerName = file.name.toLowerCase();
        if (lowerName.endsWith('.pdf')) {
          type = 'pdf';
          mimeType = 'application/pdf';
        } else if (lowerName.endsWith('.docx') || lowerName.endsWith('.doc')) {
          type = 'docx';
        } else if (lowerName.endsWith('.pptx') || lowerName.endsWith('.ppt')) {
          type = 'pptx';
        } else if (file.type.startsWith('image/') || lowerName.match(/\.(jpg|jpeg|png|webp)$/i)) {
          type = 'image';
          mimeType = file.type || 'image/jpeg';
        }

        let extractedText = '';
        if (type === 'txt' || lowerName.endsWith('.md') || lowerName.endsWith('.txt')) {
          try {
            extractedText = await readFileAsText(file);
          } catch (e) {
            extractedText = '';
          }
        } else if (type === 'pdf' || type === 'docx') {
          try {
            extractedText = await extractTextFromBlob(file, file.name);
          } catch (e) {
            extractedText = '';
          }
        }

        const noteTitle = file.name.replace(/\.[^/.]+$/, '');

        const item: ReferenceMaterialItem = {
          id: `ref_${Date.now()}_${i}_${Math.random().toString(36).substring(2, 6)}`,
          name: file.name,
          noteTitle,
          type,
          mimeType: mimeType || '',
          size: file.size,
          uploadDate: new Date().toISOString(),
          base64Data: base64,
          summary: extractedText
            ? extractedText.slice(0, 200)
            : `Reference document "${file.name}" uploaded for ${activeSession.subjectCode}.`,
          unitTag: 'All Units',
        };
        if (extractedText) {
          item.extractedText = extractedText;
          item.noteContent = extractedText;
        }

        newItems.push(item);
      }

      const merged = [...(activeSession.referenceMaterials || []), ...newItems];

      // Sanitize for Firestore 1MB document limit: if base64Data is very large (>300KB), omit base64 from Firestore doc, keep text/summary
      const sanitizedForFirestore = merged.map((ref) => {
        const copy: any = { ...ref };
        if (copy.base64Data && copy.base64Data.length > 300000) {
          delete copy.base64Data;
        }
        return copy;
      });

      const updatedSession: EvaluationSession = {
        ...activeSession,
        referenceMaterials: sanitizedForFirestore,
        updatedAt: new Date().toISOString(),
      };

      await saveEvaluationSession(updatedSession);
      setActiveSession({
        ...updatedSession,
        referenceMaterials: merged, // keep in-memory full base64 for valuation
      });
      setReferenceFiles(merged);
      showToast(`Successfully added ${newItems.length} reference note(s)! (${merged.length} total active notes)`, 'success');
    } catch (err: any) {
      console.error('Reference upload error:', err);
      showToast(err?.message || 'Failed to upload reference notes.', 'error');
    } finally {
      setUploadingRef(false);
    }
  };

  const handleUploadReferenceFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    if (!e.target.files || e.target.files.length === 0) return;
    const files = Array.from(e.target.files);
    await processAndAddReferenceFiles(files);
    e.target.value = '';
  };

  const handleDropReferenceFiles = async (e: React.DragEvent) => {
    e.preventDefault();
    setIsDraggingRef(false);
    if (!e.dataTransfer.files || e.dataTransfer.files.length === 0) return;
    const files = Array.from(e.dataTransfer.files);
    await processAndAddReferenceFiles(files);
  };

  const handleSaveTypedReferenceNote = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeSession) return;
    if (!textNoteForm.title.trim()) {
      showToast('Please provide a title for the reference note.', 'error');
      return;
    }
    if (!textNoteForm.content.trim()) {
      showToast('Please enter the content / answer key for the reference note.', 'error');
      return;
    }

    try {
      const newNote: ReferenceMaterialItem = {
        id: `ref_note_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
        name: `${textNoteForm.title.trim()}.txt`,
        noteTitle: textNoteForm.title.trim(),
        type: 'note',
        size: textNoteForm.content.length,
        uploadDate: new Date().toISOString(),
        extractedText: textNoteForm.content.trim(),
        noteContent: textNoteForm.content.trim(),
        summary: textNoteForm.content.trim().slice(0, 200),
        unitTag: textNoteForm.unitTag || 'All Units',
      };

      const merged = [...(activeSession.referenceMaterials || []), newNote];
      const updatedSession: EvaluationSession = {
        ...activeSession,
        referenceMaterials: merged,
        updatedAt: new Date().toISOString(),
      };

      await saveEvaluationSession(updatedSession);
      setActiveSession(updatedSession);
      setReferenceFiles(merged);
      setTextNoteModalOpen(false);
      setTextNoteForm({ title: '', unitTag: 'All Units', content: '' });
      showToast(`Added reference note "${newNote.noteTitle}"! (${merged.length} total active notes)`, 'success');
    } catch (err: any) {
      showToast(err?.message || 'Failed to save reference note.', 'error');
    }
  };

  const handleRemoveReferenceFile = async (refId: string) => {
    if (!activeSession) return;
    const filtered = (activeSession.referenceMaterials || []).filter((r) => r.id !== refId);
    const updatedSession: EvaluationSession = {
      ...activeSession,
      referenceMaterials: filtered,
      updatedAt: new Date().toISOString(),
    };

    await saveEvaluationSession(updatedSession);
    setActiveSession(updatedSession);
    setReferenceFiles(filtered);
    showToast('Reference material removed.', 'info');
  };

  const handleSaveMarkingSchemeNotes = async () => {
    if (!activeSession) return;
    try {
      const updatedSession: EvaluationSession = {
        ...activeSession,
        markingSchemeText: markingSchemeNotes,
        updatedAt: new Date().toISOString(),
      };
      await saveEvaluationSession(updatedSession);
      setActiveSession(updatedSession);
      showToast('Marking scheme notes saved!', 'success');
    } catch (e: any) {
      showToast(e?.message || 'Failed to save notes.', 'error');
    }
  };

  // ----------------------------------------------------
  // Handler: Upload Student Answer Script
  // ----------------------------------------------------
  const handleUploadStudentScript = async (
    student: any,
    event: React.ChangeEvent<HTMLInputElement>
  ) => {
    if (!user || !event.target.files || event.target.files.length === 0) return;

    const targetSemester = Number(student.semester || selectedSemester || activeSession?.semester || 1);
    if (!isSemesterActive(targetSemester)) {
      showToast(
        `Semester ${targetSemester} is currently marked INACTIVE in the department configuration. New evaluations are restricted for inactive semesters.`,
        'error'
      );
      event.target.value = '';
      return;
    }

    setUploadingStudentId(student.id);
    try {
      // Ensure an active evaluation session exists and is linked to the selected subject & examination
      let sessionToUse = activeSession;
      if (!sessionToUse) {
        const matchedSub =
          assignedSubjects.find((s) => s.code === selectedSubjectCode) ||
          assignedSubjects.find((s) => Number(s.semester) === targetSemester) ||
          assignedSubjects[0];

        if (!matchedSub) {
          showToast('No assigned subject found for your account to link this evaluation.', 'error');
          setUploadingStudentId(null);
          event.target.value = '';
          return;
        }

        const existingSes = sessions.find(
          (s) =>
            s.subjectCode === matchedSub.code &&
            s.examType === (selectedExamFilter || 'CIE 1') &&
            Number(s.semester) === targetSemester
        ) || sessions.find((s) => s.subjectCode === matchedSub.code);

        if (existingSes) {
          sessionToUse = existingSes;
          setActiveSession(existingSes);
          setActiveTab('scripts');
        } else {
          const newId = `eval_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
          const examType = selectedExamFilter || 'CIE 1';
          const newSession: EvaluationSession = {
            id: newId,
            title: `${examType} Evaluation - ${matchedSub.code}`,
            subjectCode: matchedSub.code,
            subjectName: matchedSub.name || 'Academic Course',
            department: matchedSub.department || authorizedDepartment || 'AIML',
            semester: targetSemester,
            academicYear: '2025-26',
            examType,
            facultyUid: user.uid,
            facultyEmail: user.email || '',
            facultyName: facultyProfile?.fullName || 'Faculty Member',
            qpQuestions: [],
            totalMaxMarks: 50,
            referenceMaterials: [],
            markingSchemeText: '',
            totalStudents: enrolledStudents.length,
            evaluatedCount: 0,
            approvedCount: 0,
            createdAt: new Date().toISOString(),
            updatedAt: new Date().toISOString(),
          };
          await saveEvaluationSession(newSession);
          setSessions((prev) => [newSession, ...prev]);
          setActiveSession(newSession);
          setActiveTab('scripts');
          sessionToUse = newSession;
        }
      }

      const files = Array.from(event.target.files);
      const scriptFiles: ScriptFileItem[] = [];

      for (let i = 0; i < files.length; i++) {
        const f = files[i];
        const base64 = await fileToBase64(f);
        let mimeType = f.type || '';
        const lowerName = f.name.toLowerCase();
        if (lowerName.endsWith('.pdf')) {
          mimeType = 'application/pdf';
        } else if (lowerName.endsWith('.jpg') || lowerName.endsWith('.jpeg')) {
          mimeType = 'image/jpeg';
        } else if (lowerName.endsWith('.png')) {
          mimeType = 'image/png';
        } else if (!mimeType) {
          mimeType = 'application/pdf';
        }

        scriptFiles.push({
          id: `file_${Date.now()}_${i}`,
          fileName: f.name,
          fileSize: f.size,
          mimeType,
          pageNumber: i + 1,
          base64Data: base64,
          dataUrl: `data:${mimeType};base64,${base64}`,
        });
      }

      const existing = sessionScripts.find(
        (s) =>
          (s.studentId === student.id || s.studentUsn === student.usn) &&
          Number(s.semester || targetSemester) === targetSemester &&
          (!s.subjectCode || s.subjectCode === sessionToUse!.subjectCode)
      );
      const scriptId =
        existing?.id ||
        `script_${sessionToUse.id}_sem${targetSemester}_${student.usn || student.id}`;

      const scriptEvaluation: StudentScriptEvaluation = {
        id: scriptId,
        sessionId: sessionToUse.id,
        studentId: student.id,
        studentUsn: student.usn || 'N/A',
        studentName: student.name || student.fullName || 'Student',
        department: student.department || sessionToUse.department,
        semester: targetSemester,
        section: student.section || 'A',
        academicYear: sessionToUse.academicYear,
        subjectCode: sessionToUse.subjectCode,
        subjectName: sessionToUse.subjectName,
        examType: sessionToUse.examType,
        facultyUid: user.uid,
        facultyEmail: user.email || '',
        facultyName: facultyProfile?.fullName || 'Faculty Member',
        status: 'Uploaded',
        scriptFiles,
        questionEvaluations: [],
        totalMarksObtained: 0,
        totalMaxMarks: sessionToUse.totalMaxMarks || 50,
        percentage: 0,
        createdAt: existing?.createdAt || new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };

      await saveStudentScriptEvaluation(scriptEvaluation);

      setSessionScripts((prev) => {
        const idx = prev.findIndex((s) => s.id === scriptEvaluation.id);
        if (idx >= 0) {
          const cp = [...prev];
          cp[idx] = scriptEvaluation;
          return cp;
        }
        return [...prev, scriptEvaluation];
      });

      showToast(`Uploaded ${scriptFiles.length} script file(s) for ${student.name || student.usn}!`, 'success');
    } catch (err: any) {
      showToast(err?.message || 'Failed to upload student script.', 'error');
    } finally {
      setUploadingStudentId(null);
      event.target.value = '';
    }
  };

  // ----------------------------------------------------
  // Track scripts currently being evaluated to prevent duplicate concurrent API requests
  const evaluatingScriptIdsRef = useRef<Set<string>>(new Set());

  // Handler: Run AI Evaluation for a Student Script
  // ----------------------------------------------------
  const handleEvaluateStudentScript = async (
    script: StudentScriptEvaluation,
    isBatch = false
  ): Promise<boolean> => {
    if (!activeSession) return false;
    if (evaluatingScriptIdsRef.current.has(script.id)) {
      return false;
    }
    if (activeSession.qpQuestions.length === 0) {
      showToast('Please configure or extract Question Paper questions before valuation.', 'error');
      return false;
    }
    if (!script.scriptFiles || script.scriptFiles.length === 0) {
      showToast(`No answer script files uploaded for ${script.studentName}.`, 'error');
      return false;
    }

    evaluatingScriptIdsRef.current.add(script.id);
    setEvaluatingStudentId(script.id);
    try {
      // Transition to Processing
      const processingScript: StudentScriptEvaluation = {
        ...script,
        status: 'Processing',
        updatedAt: new Date().toISOString(),
      };
      setSessionScripts((prev) => prev.map((s) => (s.id === script.id ? processingScript : s)));

      // Call API (if reference materials already have extractedText, omit redundant base64Data for non-image references to reduce payload size)
      const optimizedReferenceMaterials = (activeSession.referenceMaterials || []).map((ref) => {
        if (ref.extractedText && ref.extractedText.trim().length > 60 && ref.type !== 'image') {
          const { base64Data, ...rest } = ref;
          return rest;
        }
        return ref;
      });

      const result = await evaluateScriptWithApi({
        student: {
          studentId: script.studentId,
          usn: script.studentUsn,
          name: script.studentName,
          semester: script.semester,
          section: script.section,
          department: script.department,
        },
        subject: {
          subjectCode: activeSession.subjectCode,
          subjectName: activeSession.subjectName,
          examType: activeSession.examType,
          academicYear: activeSession.academicYear,
        },
        questions: activeSession.qpQuestions,
        referenceMaterials: optimizedReferenceMaterials,
        markingScheme: activeSession.markingSchemeText,
        scriptFiles: script.scriptFiles.map((sf) => ({
          fileName: sf.fileName,
          mimeType: sf.mimeType,
          base64Data: sf.base64Data,
        })),
      });

      const bestSummary = result.bestOfRuleSummary || calculateBestOfEvaluation(result.questionEvaluations);

      const completedScript: StudentScriptEvaluation = {
        ...script,
        status: 'Pending Faculty Verification',
        subjectMismatch: result.subjectMismatch,
        subjectMismatchReason: result.subjectMismatchReason,
        detectedSubject: result.detectedSubject,
        questionEvaluations: result.questionEvaluations,
        totalMarksObtained: bestSummary.totalMarksObtained,
        totalMaxMarks: bestSummary.totalMaxMarks,
        percentage: bestSummary.percentage,
        bestOfRuleSummary: bestSummary,
        overallSummary: result.overallSummary,
        strengths: result.strengths,
        improvementSuggestions: result.improvementSuggestions,
        updatedAt: new Date().toISOString(),
      };

      await saveStudentScriptEvaluation(completedScript);
      setSessionScripts((prev) => prev.map((s) => (s.id === script.id ? completedScript : s)));

      if (!isBatch) {
        if (result.subjectMismatch) {
          showToast(`⚠️ Subject Mismatch Warning: ${result.subjectMismatchReason}`, 'error');
        } else {
          showToast(
            `AI Complete Paper Evaluation completed for ${script.studentName}: ${bestSummary.totalMarksObtained}/${bestSummary.totalMaxMarks} Marks (${bestSummary.percentage}%). Evaluated all ${result.questionEvaluations.length} questions. Best 2 out of 3 selected.`,
            'success'
          );
        }
      }
      return true;
    } catch (err: any) {
      console.error('Evaluation error:', err);
      const failedScript: StudentScriptEvaluation = {
        ...script,
        status: 'Failed',
        errorMessage: err?.message || 'Evaluation failed',
        updatedAt: new Date().toISOString(),
      };
      await saveStudentScriptEvaluation(failedScript);
      setSessionScripts((prev) => prev.map((s) => (s.id === script.id ? failedScript : s)));
      if (!isBatch) {
        showToast(err?.message || 'Evaluation failed. Please retry.', 'error');
      }
      return false;
    } finally {
      evaluatingScriptIdsRef.current.delete(script.id);
      if (evaluatingScriptIdsRef.current.size === 0) {
        setEvaluatingStudentId(null);
      }
    }
  };

  // Batch Evaluate All Pending in Selected Semester with Controlled Concurrency
  const handleBatchEvaluatePending = async () => {
    if (!isSemesterActive(selectedSemester)) {
      showToast(
        `Semester ${selectedSemester} is currently marked INACTIVE. New evaluations are restricted.`,
        'error'
      );
      return;
    }
    const pending = sessionScripts.filter(
      (s) =>
        Number(s.semester || selectedSemester) === Number(selectedSemester) &&
        (!activeSession?.subjectCode || !s.subjectCode || s.subjectCode === activeSession.subjectCode) &&
        (s.status === 'Uploaded' || s.status === 'Failed')
    );
    if (pending.length === 0) {
      showToast('No pending uploaded scripts to evaluate for this semester.', 'info');
      return;
    }

    setBatchEvaluating(true);
    setBatchProgress({ current: 0, total: pending.length });

    let completed = 0;
    let cursor = 0;
    const CONCURRENCY_LIMIT = Math.min(2, pending.length);

    const runWorker = async () => {
      while (cursor < pending.length) {
        const currentIndex = cursor++;
        const scriptToEval = pending[currentIndex];
        setBatchProgress({ current: Math.min(completed + 1, pending.length), total: pending.length });
        await handleEvaluateStudentScript(scriptToEval, true);
        completed++;
        setBatchProgress({ current: completed, total: pending.length });
      }
    };

    await Promise.all(Array.from({ length: CONCURRENCY_LIMIT }, () => runWorker()));

    setBatchEvaluating(false);
    setBatchProgress(null);
    showToast(`Batch evaluation finished: ${completed} student script(s) processed!`, 'success');
  };

  // ----------------------------------------------------
  // Handler: Open Verification Console
  // ----------------------------------------------------
  const handleOpenVerification = (script: StudentScriptEvaluation) => {
    setSelectedStudentForVerification(script);
    setActiveTab('verify');

    // Populate marks map, notes map, and editable feedback
    const marksMap: Record<string, number> = {};
    const notesMap: Record<string, string> = {};
    const feedbackMap: Record<string, string> = {};

    (script.questionEvaluations || []).forEach((q) => {
      marksMap[q.questionId] = q.awardedMarks;
      if (q.facultyComments) notesMap[q.questionId] = q.facultyComments;
      feedbackMap[q.questionId] = q.feedback || '';
    });

    setVerifiedMarks(marksMap);
    setFacultyQuestionNotes(notesMap);
    setEditableFeedback(feedbackMap);
    setOverallRemarks(script.facultyNotes || '');
  };


  // Update verified mark for a question with boundary checks
  const handleUpdateVerifiedMark = (questionId: string, maxMarks: number, valueStr: string) => {
    const val = parseFloat(valueStr);
    if (isNaN(val) || val < 0) {
      setVerifiedMarks((prev) => ({ ...prev, [questionId]: 0 }));
      return;
    }
    const clamped = Math.min(val, maxMarks);
    setVerifiedMarks((prev) => ({ ...prev, [questionId]: clamped }));
  };

  // Calculate live Best of 2 out of 3 summary in verification console
  const liveBestOfSummary = useMemo(() => {
    if (!selectedStudentForVerification) return null;
    return calculateBestOfEvaluation(
      selectedStudentForVerification.questionEvaluations || [],
      verifiedMarks
    );
  }, [verifiedMarks, selectedStudentForVerification]);

  const liveTotalObtained = useMemo(() => {
    if (!liveBestOfSummary) return 0;
    return liveBestOfSummary.totalMarksObtained;
  }, [liveBestOfSummary]);

  const liveMaxMarks = useMemo(() => {
    if (!liveBestOfSummary) return selectedStudentForVerification?.totalMaxMarks || 40;
    return liveBestOfSummary.totalMaxMarks;
  }, [liveBestOfSummary, selectedStudentForVerification]);

  const livePercentage = useMemo(() => {
    if (!liveBestOfSummary) return 0;
    return liveBestOfSummary.percentage;
  }, [liveBestOfSummary]);

  // Save draft marks
  const handleSaveMarksDraft = async () => {
    if (!selectedStudentForVerification) return;
    try {
      const updatedQuestions = (selectedStudentForVerification.questionEvaluations || []).map((q) => ({
        ...q,
        awardedMarks: verifiedMarks[q.questionId] !== undefined ? verifiedMarks[q.questionId] : q.awardedMarks,
        feedback: editableFeedback[q.questionId] !== undefined ? editableFeedback[q.questionId] : q.feedback,
        facultyComments: facultyQuestionNotes[q.questionId] || q.facultyComments,
        isModifiedByFaculty: true,
      }));

      const bestSummary = calculateBestOfEvaluation(updatedQuestions, verifiedMarks);

      await updateStudentScriptMarks(
        selectedStudentForVerification.id,
        updatedQuestions,
        overallRemarks,
        bestSummary.totalMarksObtained,
        bestSummary.percentage,
        bestSummary.totalMaxMarks,
        bestSummary
      );

      const updatedScript: StudentScriptEvaluation = {
        ...selectedStudentForVerification,
        questionEvaluations: updatedQuestions,
        facultyNotes: overallRemarks,
        totalMarksObtained: bestSummary.totalMarksObtained,
        totalMaxMarks: bestSummary.totalMaxMarks,
        percentage: bestSummary.percentage,
        bestOfRuleSummary: bestSummary,
      };

      setSelectedStudentForVerification(updatedScript);
      setSessionScripts((prev) => prev.map((s) => (s.id === updatedScript.id ? updatedScript : s)));
      showToast('Draft marks and feedback saved successfully!', 'success');
    } catch (e: any) {
      showToast(e?.message || 'Failed to save marks.', 'error');
    }
  };

  // ----------------------------------------------------
  // Handler: Confirm & Delete Student Answer Script
  // ----------------------------------------------------
  const handleConfirmDeleteScript = async () => {
    if (!deleteConfirmScript || !activeSession) return;
    const { student, script } = deleteConfirmScript;
    setIsDeletingScript(true);

    try {
      // 1. Delete script record from Firestore collection 'evaluation_scripts'
      await deleteStudentScriptEvaluation(script.id);

      // 2. Remove from local session scripts state
      const updatedScripts = sessionScripts.filter((s) => s.id !== script.id);
      setSessionScripts(updatedScripts);

      if (selectedStudentForVerification?.id === script.id) {
        setSelectedStudentForVerification(null);
        if (activeTab === 'verify') {
          setActiveTab('scripts');
        }
      }

      // 3. Recalculate and update session in Firestore
      const uploadedCount = updatedScripts.length;
      const evaluatedCount = updatedScripts.filter(
        (s) => s.status === 'Approved' || s.status === 'Pending Faculty Verification'
      ).length;
      const approvedCount = updatedScripts.filter((s) => s.status === 'Approved').length;

      const updatedSession: EvaluationSession = {
        ...activeSession,
        uploadedScriptsCount: uploadedCount,
        evaluatedCount,
        approvedCount,
        updatedAt: new Date().toISOString(),
      };

      await saveEvaluationSession(updatedSession);
      setActiveSession(updatedSession);

      showToast(
        `Answer script for ${student.name || script.studentName} (${student.usn || script.studentUsn}) was deleted. Status reset to Not Uploaded.`,
        'success'
      );
      setDeleteConfirmScript(null);
    } catch (err: any) {
      console.error('Error deleting student script:', err);
      showToast(err?.message || 'Failed to delete answer script from database.', 'error');
    } finally {
      setIsDeletingScript(false);
    }
  };

  // ----------------------------------------------------
  // Handler: Approve Final Marks (Best 2 of 3 questions, out of 40)
  // ----------------------------------------------------
  const handleApproveFinalMarks = async () => {
    if (!selectedStudentForVerification || !user || !activeSession) {
      showToast('No active student evaluation or session selected.', 'error');
      return;
    }

    const script = selectedStudentForVerification;

    // 1. Validate complete evaluation
    if (script.status === 'Processing') {
      showToast('Cannot approve: AI evaluation is currently in progress for this student.', 'error');
      return;
    }

    if (script.status === 'Uploaded' || !script.questionEvaluations || script.questionEvaluations.length === 0) {
      showToast('Cannot approve incomplete evaluation: Student has not been evaluated yet. Please click Evaluate first.', 'error');
      return;
    }

    if (activeSession.qpQuestions && activeSession.qpQuestions.length > 0 && script.questionEvaluations.length < activeSession.qpQuestions.length) {
      showToast(
        `Cannot approve incomplete evaluation: Only ${script.questionEvaluations.length} of ${activeSession.qpQuestions.length} questions evaluated.`,
        'error'
      );
      return;
    }

    // Check that every question has a valid awarded mark
    const hasUnawardedQuestion = script.questionEvaluations.some((q) => {
      const awarded = verifiedMarks[q.questionId] !== undefined ? verifiedMarks[q.questionId] : q.awardedMarks;
      return awarded === undefined || awarded === null || isNaN(awarded);
    });
    if (hasUnawardedQuestion) {
      showToast('Cannot approve: One or more questions are missing valid awarded marks.', 'error');
      return;
    }

    // Prevent duplicate simultaneous approval requests
    if (approvingStudentId === script.id) {
      return;
    }

    // Retrieve marks awarded for Q1, Q2, Q3 (and subquestions), applying any faculty-edited marks
    const updatedQuestions = script.questionEvaluations.map((q) => ({
      ...q,
      awardedMarks: verifiedMarks[q.questionId] !== undefined ? verifiedMarks[q.questionId] : q.awardedMarks,
      feedback: editableFeedback[q.questionId] !== undefined ? editableFeedback[q.questionId] : q.feedback,
      facultyComments: facultyQuestionNotes[q.questionId] || q.facultyComments,
      isModifiedByFaculty: true,
    }));

    // Calculate final score using highest TWO full questions out of three (strictly 40 marks maximum)
    const bestSummary = calculateBestOfEvaluation(updatedQuestions, verifiedMarks);
    const finalMarksObtained = bestSummary.totalMarksObtained;
    const finalMaxMarks = 40; // Strictly out of 40
    const finalPercentage = bestSummary.percentage;

    setApprovingStudentId(script.id);

    try {
      const approvalTimestamp = new Date().toISOString();
      const approverName = facultyProfile?.fullName || 'Faculty Member';
      const approverEmail = user.email || '';
      const approverTag = `${approverName} (${approverEmail})`;

      // Save the final marks correctly in the existing Firestore database (both evaluation_scripts & student_assessments)
      await approveStudentEvaluation(
        script.id,
        approverName,
        approverEmail,
        {
          totalMarksObtained: finalMarksObtained,
          totalMaxMarks: finalMaxMarks,
          percentage: finalPercentage,
          bestOfRuleSummary: {
            ...bestSummary,
            totalMarksObtained: finalMarksObtained,
            totalMaxMarks: finalMaxMarks,
            percentage: finalPercentage,
          },
          questionEvaluations: updatedQuestions,
          facultyNotes: overallRemarks,
          facultyUid: user.uid,
          session: activeSession,
          student: {
            studentId: script.studentId,
            studentUsn: script.studentUsn,
            studentName: script.studentName,
            department: script.department || activeSession.department || facultyProfile?.department || 'AIML',
            semester: script.semester || activeSession.semester || 1,
            section: script.section || 'A',
          },
        }
      );

      // Change status to Approved in local state
      const approvedScript: StudentScriptEvaluation = {
        ...script,
        status: 'Approved',
        questionEvaluations: updatedQuestions,
        facultyNotes: overallRemarks,
        totalMarksObtained: finalMarksObtained,
        totalMaxMarks: finalMaxMarks,
        percentage: finalPercentage,
        bestOfRuleSummary: {
          ...bestSummary,
          totalMarksObtained: finalMarksObtained,
          totalMaxMarks: finalMaxMarks,
          percentage: finalPercentage,
        },
        approvedAt: approvalTimestamp,
        approvedBy: approverTag,
      };

      const updatedScripts = sessionScripts.map((s) => (s.id === approvedScript.id ? approvedScript : s));
      setSelectedStudentForVerification(approvedScript);
      setSessionScripts(updatedScripts);

      // Update the Approved Marks count automatically on the session
      const approvedCount = updatedScripts.filter((s) => s.status === 'Approved').length;
      const evaluatedCount = updatedScripts.filter(
        (s) => s.status === 'Approved' || s.status === 'Pending Faculty Verification'
      ).length;

      const updatedSession: EvaluationSession = {
        ...activeSession,
        approvedCount,
        evaluatedCount,
        updatedAt: approvalTimestamp,
      };
      await saveEvaluationSession(updatedSession);
      setActiveSession(updatedSession);

      showToast(
        `✓ Final marks approved: ${finalMarksObtained}/${finalMaxMarks} (${finalPercentage}%) for ${script.studentName} (${script.studentUsn}). Saved to Student Performance!`,
        'success'
      );
    } catch (e: any) {
      console.error('Approve evaluation error:', e);
      showToast(
        `Approval failed: ${e?.message || 'Firebase error while saving marks. Please try again.'}`,
        'error'
      );
    } finally {
      setApprovingStudentId(null);
    }
  };

  // Re-evaluate a specific question with AI
  const handleReevaluateQuestion = async (qItem: QuestionEvaluationResult) => {
    if (!selectedStudentForVerification || !activeSession) return;
    setReEvaluatingQuestionId(qItem.questionId);

    try {
      const result = await evaluateScriptWithApi({
        student: {
          studentId: selectedStudentForVerification.studentId,
          usn: selectedStudentForVerification.studentUsn,
          name: selectedStudentForVerification.studentName,
          semester: selectedStudentForVerification.semester,
          section: selectedStudentForVerification.section,
          department: selectedStudentForVerification.department,
        },
        subject: {
          subjectCode: activeSession.subjectCode,
          subjectName: activeSession.subjectName,
          examType: activeSession.examType,
          academicYear: activeSession.academicYear,
        },
        questions: activeSession.qpQuestions,
        referenceMaterials: activeSession.referenceMaterials || [],
        markingScheme: activeSession.markingSchemeText,
        scriptFiles: selectedStudentForVerification.scriptFiles.map((sf) => ({
          fileName: sf.fileName,
          mimeType: sf.mimeType,
          base64Data: sf.base64Data,
        })),
        singleQuestionId: qItem.questionId,
      });

      const reevalItem = result.questionEvaluations.find(
        (qe) => qe.questionId === qItem.questionId || qe.questionNo === qItem.questionNo
      );

      if (reevalItem) {
        setVerifiedMarks((prev) => ({ ...prev, [qItem.questionId]: reevalItem.awardedMarks }));
        const updatedQList = (selectedStudentForVerification.questionEvaluations || []).map((q) =>
          q.questionId === qItem.questionId ? reevalItem : q
        );

        setSelectedStudentForVerification({
          ...selectedStudentForVerification,
          questionEvaluations: updatedQList,
        });

        showToast(`Question ${qItem.questionNo} re-evaluated: ${reevalItem.awardedMarks}/${qItem.maxMarks} marks.`, 'success');
      }
    } catch (err: any) {
      showToast(err?.message || 'Re-evaluation failed.', 'error');
    } finally {
      setReEvaluatingQuestionId(null);
    }
  };

  // Filtered enrolled students for student selection in the selected semester
  const filteredStudents = useMemo(() => {
    return enrolledStudents.filter((st) => {
      const term = studentSearchTerm.toLowerCase();
      const usn = (st.usn || '').toLowerCase();
      const name = (st.name || st.fullName || '').toLowerCase();
      return usn.includes(term) || name.includes(term);
    });
  }, [enrolledStudents, studentSearchTerm]);

  // Scripts strictly belonging to the currently selected semester and subject
  const currentSemesterScripts = useMemo(() => {
    const targetSubCode = activeSession?.subjectCode || selectedSubjectCode;
    return sessionScripts.filter((s) => {
      const semMatch = Number(s.semester || selectedSemester) === Number(selectedSemester);
      const subMatch = !targetSubCode || !s.subjectCode || s.subjectCode === targetSubCode;
      return semMatch && subMatch;
    });
  }, [sessionScripts, selectedSemester, activeSession?.subjectCode, selectedSubjectCode]);

  // Session Stats for the selected semester
  const sessionStats = useMemo(() => {
    const total = enrolledStudents.length;
    const uploaded = currentSemesterScripts.length;
    const evaluated = currentSemesterScripts.filter(
      (s) => s.status === 'Pending Faculty Verification' || s.status === 'Approved'
    ).length;
    const approved = currentSemesterScripts.filter((s) => s.status === 'Approved').length;
    return { total, uploaded, evaluated, approved };
  }, [enrolledStudents, currentSemesterScripts]);

  return (
    <div className="space-y-6 max-w-7xl mx-auto pb-16">
      
      {/* Toast Alert */}
      {toastMessage && (
        <div
          className={`fixed bottom-6 right-6 z-50 flex items-center gap-2 rounded-2xl px-5 py-3 text-xs font-bold text-white shadow-xl transition-all animate-bounce ${
            toastMessage.type === 'success'
              ? 'bg-[#268F83]'
              : toastMessage.type === 'error'
              ? 'bg-rose-600'
              : 'bg-[#142B45]'
          }`}
        >
          {toastMessage.type === 'success' ? (
            <CheckCircle2 className="h-4 w-4" />
          ) : (
            <AlertCircle className="h-4 w-4" />
          )}
          <span>{toastMessage.text}</span>
        </div>
      )}

      {/* Main Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-[#E5EAF0] pb-4">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="font-display text-2xl font-extrabold text-[#142B45] flex items-center gap-2.5">
              <GraduationCap className="h-7 w-7 text-[#3659C9]" />
              <span>Answer Script Evaluation</span>
            </h1>
            <span className="rounded-full bg-[#268F83]/10 px-2.5 py-0.5 text-[10px] font-bold text-[#268F83] border border-[#268F83]/20">
              AI Vision & Evaluation
            </span>
          </div>
          <p className="text-xs text-[#697586] mt-1">
            Evaluate individual handwritten answer scripts using uploaded question papers, reference materials, and rubrics with full faculty verification.
          </p>
        </div>

        {/* Header Actions */}
        <div className="flex items-center gap-3 flex-wrap">
          {/* Semesters Option & Dropdown */}
          <div className="relative" ref={semestersDropdownRef}>
            <button
              type="button"
              onClick={() => setSemestersDropdownOpen((prev) => !prev)}
              className="inline-flex items-center gap-2 rounded-xl border border-[#3659C9]/30 bg-[#3659C9]/10 px-3.5 py-2 text-xs font-bold text-[#3659C9] hover:bg-[#3659C9]/15 transition cursor-pointer"
            >
              <Layers className="h-4 w-4 text-[#3659C9]" />
              <span>Semesters</span>
              <span className="rounded-lg bg-[#3659C9] px-2 py-0.5 text-[10px] font-black text-white">
                Semester {selectedSemester}
              </span>
              <ChevronDown
                className={`h-3.5 w-3.5 transition-transform ${
                  semestersDropdownOpen ? 'rotate-180' : ''
                }`}
              />
            </button>

            {semestersDropdownOpen && (
              <div className="absolute right-0 mt-2 w-60 rounded-2xl border border-[#E5EAF0] bg-white p-2 shadow-xl z-50 space-y-1">
                <div className="px-3 py-1.5 border-b border-slate-100 flex items-center justify-between">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-[#697586]">
                    Select Semester
                  </span>
                  {hasSemesterConfigDoc && (
                    <span className="text-[9px] font-bold text-[#268F83]">
                      Dept Config Active
                    </span>
                  )}
                </div>
                {ALL_EIGHT_SEMESTERS.map((semNum) => {
                  const activeCfg = isSemesterActive(semNum);
                  const isSelected = Number(selectedSemester) === semNum;
                  return (
                    <button
                      key={semNum}
                      type="button"
                      onClick={() => handleSelectSemester(semNum)}
                      className={`w-full flex items-center justify-between rounded-xl px-3 py-2 text-xs font-bold transition cursor-pointer ${
                        isSelected
                          ? 'bg-[#142B45] text-white'
                          : activeCfg
                          ? 'text-[#142B45] hover:bg-slate-100'
                          : 'text-slate-400 hover:bg-slate-50'
                      }`}
                    >
                      <span>Semester {semNum}</span>
                      <span
                        className={`rounded-md px-1.5 py-0.5 text-[9px] font-extrabold uppercase ${
                          isSelected
                            ? 'bg-white/20 text-white'
                            : activeCfg
                            ? 'bg-emerald-50 text-[#268F83] border border-emerald-200'
                            : 'bg-slate-100 text-slate-500 border border-slate-200'
                        }`}
                      >
                        {activeCfg ? 'ACTIVE' : 'INACTIVE'}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {activeSession || semesterStudentListOpen ? (
            <button
              onClick={() => {
                setActiveSession(null);
                setSemesterStudentListOpen(false);
                setSelectedStudentForVerification(null);
              }}
              className="inline-flex items-center gap-1.5 rounded-xl border border-[#E5EAF0] bg-white px-3.5 py-2 text-xs font-bold text-[#697586] hover:bg-slate-50 transition cursor-pointer"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              <span>Back to Sessions</span>
            </button>
          ) : (
            <button
              onClick={() => {
                setFormSubjectCode(selectedSubjectCode || (assignedSubjects[0]?.code || ''));
                const defaultSem = isSemesterActive(selectedSemester)
                  ? selectedSemester
                  : configuredActiveSemesters[0] || 1;
                setFormSemester(defaultSem);
                setNewSessionModalOpen(true);
              }}
              className="inline-flex items-center gap-2 rounded-xl bg-[#3659C9] px-4 py-2 text-xs font-bold text-white shadow-xs hover:bg-[#2e4ea8] transition cursor-pointer"
            >
              <Plus className="h-4 w-4" />
              <span>New Evaluation Session</span>
            </button>
          )}
        </div>
      </div>

      {/* ============================================================ */}
      {/* VIEW 1: SESSIONS OVERVIEW (When no active session is selected) */}
      {/* ============================================================ */}
      {!activeSession && (
        <div className="space-y-6">
          {/* Assigned Subject & Semesters Filter Ribbon */}
          <div className="rounded-2xl border border-[#E5EAF0] bg-white p-4 shadow-xs flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              <BookOpen className="h-5 w-5 text-[#3659C9]" />
              <div>
                <p className="text-xs font-bold text-[#142B45]">Filter by Assigned Subject & Semester:</p>
                <p className="text-[11px] text-[#697586]">Select your department allocated course and semester for answer script evaluation</p>
              </div>
            </div>

            <div className="flex items-center gap-3 flex-wrap">
              <select
                value={selectedSubjectCode}
                onChange={(e) => setSelectedSubjectCode(e.target.value)}
                className="rounded-xl border border-[#CBD5E1] bg-white px-3.5 py-2 text-xs font-bold text-[#142B45] focus:outline-none focus:ring-2 focus:ring-[#3659C9]"
              >
                <option value="">All My Assigned Subjects ({assignedSubjects.length})</option>
                {assignedSubjects.map((sub) => (
                  <option key={sub.id || sub.code} value={sub.code}>
                    {sub.code} - {sub.name} (Sem {sub.semester || '?'})
                  </option>
                ))}
              </select>

              <select
                aria-label="Semesters"
                value={selectedSemester}
                onChange={(e) => handleSelectSemester(Number(e.target.value))}
                className="rounded-xl border border-[#CBD5E1] bg-white px-3.5 py-2 text-xs font-bold text-[#142B45] focus:outline-none focus:ring-2 focus:ring-[#3659C9]"
              >
                {ALL_EIGHT_SEMESTERS.map((semNum) => {
                  const activeCfg = isSemesterActive(semNum);
                  return (
                    <option key={semNum} value={semNum}>
                      Semester {semNum}{hasSemesterConfigDoc ? (activeCfg ? ' (Active)' : ' (Inactive)') : ''}
                    </option>
                  );
                })}
              </select>

              <button
                onClick={loadSessions}
                className="rounded-xl border border-[#E5EAF0] p-2 text-[#697586] hover:bg-slate-50 transition"
                title="Refresh sessions"
              >
                <RefreshCw className="h-4 w-4" />
              </button>
            </div>
          </div>

          {/* Standalone Semester Student List (When faculty selects a semester directly before opening a session) */}
          {semesterStudentListOpen && (
            <div className="rounded-3xl border border-[#E5EAF0] bg-white p-6 shadow-xs space-y-5">
              <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b border-slate-100 pb-4">
                <div>
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="rounded-full bg-[#3659C9]/10 px-3 py-0.5 text-xs font-bold text-[#3659C9] border border-[#3659C9]/20">
                      Semester {selectedSemester}
                    </span>
                    <span
                      className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold border ${
                        isSemesterActive(selectedSemester)
                          ? 'bg-emerald-50 text-[#268F83] border-emerald-200'
                          : 'bg-amber-50 text-amber-700 border-amber-200'
                      }`}
                    >
                      {isSemesterActive(selectedSemester) ? 'ACTIVE SEMESTER' : 'INACTIVE SEMESTER'}
                    </span>
                    <span className="text-xs text-[#697586] font-semibold">
                      Department: {getDepartmentName(authorizedDepartment)}
                    </span>
                  </div>
                  <h3 className="font-display text-lg font-black text-[#142B45] mt-1">
                    Semester {selectedSemester} — Student Answer Script Evaluation List
                  </h3>
                  <p className="text-xs text-[#697586]">
                    Showing enrolled students belonging to Semester {selectedSemester} ({getDepartmentName(authorizedDepartment)}).
                  </p>
                </div>

                <div className="flex items-center gap-3 flex-wrap">
                  <select
                    value={selectedExamFilter}
                    onChange={(e) => setSelectedExamFilter(e.target.value)}
                    className="rounded-xl border border-[#CBD5E1] bg-white px-3 py-1.5 text-xs font-bold text-[#142B45] focus:outline-none focus:ring-2 focus:ring-[#3659C9]"
                  >
                    {EXAM_TYPE_OPTIONS.map((opt) => (
                      <option key={opt} value={opt}>{opt}</option>
                    ))}
                  </select>

                  <div className="relative">
                    <Search className="h-4 w-4 absolute left-3 top-2 text-slate-400" />
                    <input
                      type="text"
                      placeholder="Search USN or Name..."
                      value={studentSearchTerm}
                      onChange={(e) => setStudentSearchTerm(e.target.value)}
                      className="rounded-xl border border-slate-200 pl-9 pr-3 py-1.5 text-xs font-medium bg-white focus:outline-none focus:ring-2 focus:ring-[#3659C9]"
                    />
                  </div>
                </div>
              </div>

              {!isSemesterActive(selectedSemester) && (
                <div className="rounded-2xl border border-amber-200 bg-amber-50/80 p-3.5 text-xs text-amber-900 flex items-center gap-2.5">
                  <AlertCircle className="h-4 w-4 text-amber-700 shrink-0" />
                  <span>
                    <strong>Semester {selectedSemester} is currently marked INACTIVE</strong> in your department&apos;s Semester Configuration. Previous scripts and evaluation records are preserved below, while new evaluations are restricted for inactive semesters.
                  </span>
                </div>
              )}

              <div className="overflow-x-auto rounded-2xl border border-[#E5EAF0]">
                <table className="w-full text-left text-xs text-[#142B45]">
                  <thead className="bg-[#F8FAFC] text-[11px] font-bold text-[#697586] border-b border-[#E5EAF0]">
                    <tr>
                      <th className="py-3 px-3 w-32">USN</th>
                      <th className="py-3 px-3">Student Name</th>
                      <th className="py-3 px-3 w-28">Semester / Sec</th>
                      <th className="py-3 px-3 w-36">Script Upload</th>
                      <th className="py-3 px-3 w-44 text-center">Evaluation Status</th>
                      <th className="py-3 px-3 w-28 text-center">Score</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E5EAF0]">
                    {filteredStudents.length === 0 ? (
                      <tr>
                        <td colSpan={6} className="py-8 text-center text-xs font-semibold text-[#697586]">
                          No enrolled students found for this semester.
                        </td>
                      </tr>
                    ) : (
                      filteredStudents.map((st) => {
                        const script = currentSemesterScripts.find(
                          (s) => s.studentId === st.id || s.studentUsn === st.usn
                        );
                        const isUploading = uploadingStudentId === st.id;
                        const semActive = isSemesterActive(selectedSemester);

                        return (
                          <tr key={st.id || st.usn} className="hover:bg-slate-50/70 transition">
                            <td className="py-3 px-3 font-mono font-bold text-xs text-[#3659C9]">
                              {st.usn}
                            </td>
                            <td className="py-3 px-3 font-bold text-xs text-[#142B45]">
                              {st.name || st.fullName}
                            </td>
                            <td className="py-3 px-3 text-[#697586]">
                              Sem {st.semester || selectedSemester} (Sec {st.section || 'A'})
                            </td>
                            <td className="py-3 px-3">
                              {script && script.scriptFiles?.length > 0 ? (
                                <div className="flex items-center gap-1.5 text-xs text-[#142B45] font-semibold">
                                  <FileText className="h-3.5 w-3.5 text-[#3659C9]" />
                                  <span>{script.scriptFiles.length} page(s)</span>
                                </div>
                              ) : semActive ? (
                                <label className="inline-flex items-center gap-1.5 rounded-lg border border-dashed border-[#CBD5E1] bg-white px-2.5 py-1 text-[11px] font-bold text-[#3659C9] hover:bg-blue-50 transition cursor-pointer">
                                  {isUploading ? (
                                    <span>Uploading...</span>
                                  ) : (
                                    <>
                                      <UploadCloud className="h-3 w-3" />
                                      <span>Upload Script</span>
                                    </>
                                  )}
                                  <input
                                    type="file"
                                    multiple
                                    accept=".pdf,image/*"
                                    onChange={(e) => handleUploadStudentScript(st, e)}
                                    disabled={isUploading}
                                    className="hidden"
                                  />
                                </label>
                              ) : (
                                <span className="text-[11px] font-semibold text-slate-400">
                                  Inactive Semester
                                </span>
                              )}
                            </td>
                            <td className="py-3 px-3 text-center">
                              {!script ? (
                                <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-bold text-slate-500">
                                  Not Uploaded
                                </span>
                              ) : script.status === 'Approved' ? (
                                <span className="rounded-full bg-emerald-50 border border-emerald-200 px-2 py-0.5 text-[10px] font-bold text-[#268F83] inline-flex items-center gap-1">
                                  <CheckCircle2 className="h-3 w-3" />
                                  <span>Approved</span>
                                </span>
                              ) : script.status === 'Pending Faculty Verification' ? (
                                <span className="rounded-full bg-amber-50 border border-amber-200 px-2 py-0.5 text-[10px] font-bold text-amber-700 inline-flex items-center gap-1">
                                  <Clock className="h-3 w-3" />
                                  <span>Pending Verification</span>
                                </span>
                              ) : (
                                <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-bold text-slate-600">
                                  {script.status}
                                </span>
                              )}
                            </td>
                            <td className="py-3 px-3 text-center">
                              {script && (script.status === 'Pending Faculty Verification' || script.status === 'Approved') ? (
                                <span className="font-extrabold text-xs text-[#142B45]">
                                  {script.totalMarksObtained} / {script.totalMaxMarks} ({script.percentage}%)
                                </span>
                              ) : (
                                <span className="text-slate-300">–</span>
                              )}
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* Sessions Grid */}
          {loading ? (
            <div className="py-20 text-center text-xs font-bold text-[#697586] flex flex-col items-center gap-3">
              <div className="h-8 w-8 animate-spin rounded-full border-3 border-[#3659C9] border-t-transparent" />
              <span>Loading valuation sessions...</span>
            </div>
          ) : sessions.length === 0 ? (
            <div className="rounded-3xl border border-dashed border-[#CBD5E1] bg-white p-12 text-center shadow-xs space-y-4">
              <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-[#3659C9]/10 text-[#3659C9]">
                <FileCheck2 className="h-7 w-7" />
              </div>
              <div className="space-y-1">
                <h3 className="font-display text-base font-bold text-[#142B45]">
                  No Answer Script Evaluation Sessions Yet
                </h3>
                <p className="text-xs text-[#697586] max-w-md mx-auto">
                  Create your first valuation session for CIE or Semester End Examination. Upload the question paper, subject reference materials, and students' handwritten answer scripts.
                </p>
              </div>
              <button
                onClick={() => {
                  setFormSubjectCode(selectedSubjectCode || (assignedSubjects[0]?.code || ''));
                  setNewSessionModalOpen(true);
                }}
                className="inline-flex items-center gap-2 rounded-xl bg-[#3659C9] px-5 py-2.5 text-xs font-bold text-white shadow-xs hover:bg-[#2e4ea8] transition cursor-pointer"
              >
                <Plus className="h-4 w-4" />
                <span>Create First Evaluation Session</span>
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
              {sessions.map((ses) => (
                <div
                  key={ses.id}
                  className="rounded-3xl border border-[#E5EAF0] bg-white p-5 shadow-xs hover:shadow-md transition-all flex flex-col justify-between"
                >
                  <div className="space-y-3">
                    <div className="flex items-start justify-between gap-2">
                      <span className="rounded-full bg-[#142B45]/5 px-2.5 py-1 text-[10px] font-bold text-[#142B45] border border-[#142B45]/10">
                        {ses.examType}
                      </span>
                      <span className="text-[10px] text-[#697586] font-semibold">
                        AY {ses.academicYear} · Sem {ses.semester}
                      </span>
                    </div>

                    <div>
                      <h4 className="font-display text-sm font-bold text-[#142B45] line-clamp-1">
                        {(ses.title || '').replace(/\bValuation\b/g, 'Evaluation')}
                      </h4>
                      <p className="text-xs text-[#3659C9] font-bold mt-0.5">
                        {ses.subjectCode} - {ses.subjectName}
                      </p>
                    </div>

                    {/* Stats pills */}
                    <div className="grid grid-cols-3 gap-2 pt-2 border-t border-slate-100 text-center">
                      <div className="rounded-xl bg-slate-50 p-2">
                        <span className="block text-xs font-black text-[#142B45]">
                          {ses.qpQuestions?.length || 0}
                        </span>
                        <span className="text-[9px] text-[#697586]">Questions</span>
                      </div>
                      <div className="rounded-xl bg-slate-50 p-2">
                        <span className="block text-xs font-black text-[#3659C9]">
                          {ses.referenceMaterials?.length || 0}
                        </span>
                        <span className="text-[9px] text-[#697586]">References</span>
                      </div>
                      <div className="rounded-xl bg-slate-50 p-2">
                        <span className="block text-xs font-black text-[#268F83]">
                          {ses.totalMaxMarks}M
                        </span>
                        <span className="text-[9px] text-[#697586]">Max Marks</span>
                      </div>
                    </div>
                  </div>

                  <div className="pt-4 mt-4 border-t border-slate-100 flex items-center justify-between gap-2">
                    <button
                      onClick={() => setActiveSession(ses)}
                      className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#142B45] px-3.5 py-2 text-xs font-bold text-white hover:bg-[#1a3556] transition cursor-pointer"
                    >
                      <Layers className="h-3.5 w-3.5" />
                      <span>Open Workspace</span>
                    </button>
                    <button
                      onClick={async () => {
                        if (window.confirm(`Delete evaluation session "${ses.title}"? Associated student evaluation records will also be removed.`)) {
                          await deleteEvaluationSession(ses.id);
                          setSessions((prev) => prev.filter((s) => s.id !== ses.id));
                          showToast('Evaluation session removed.', 'info');
                        }
                      }}
                      className="rounded-xl border border-[#E5EAF0] p-2 text-[#697586] hover:text-rose-600 hover:bg-rose-50 transition"
                      title="Delete session"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* ============================================================ */}
      {/* VIEW 2: ACTIVE EVALUATION WORKSPACE */}
      {/* ============================================================ */}
      {activeSession && (
        <div className="space-y-6">
          
          {/* Workspace Hero Header */}
          <div className="rounded-3xl border border-[#E5EAF0] bg-white p-6 shadow-xs space-y-4">
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
              <div className="space-y-1">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="rounded-full bg-[#3659C9]/10 px-3 py-0.5 text-xs font-bold text-[#3659C9] border border-[#3659C9]/20">
                    {activeSession.examType}
                  </span>
                  <span className="text-xs font-bold text-[#142B45]">
                    {activeSession.subjectCode} - {activeSession.subjectName}
                  </span>
                  <span className="text-xs text-[#697586]">
                    (AY: {activeSession.academicYear} · Semester {selectedSemester} · {getDepartmentName(activeSession.department)})
                  </span>
                </div>
                <h2 className="font-display text-xl font-black text-[#142B45]">
                  {(activeSession.title || '').replace(/\bValuation\b/g, 'Evaluation')}
                </h2>
              </div>

              {/* Live Session Quick Metrics */}
              <div className="flex items-center gap-2 flex-wrap">
                <div className="rounded-2xl border border-slate-200 bg-slate-50/80 px-3.5 py-2 text-center">
                  <span className="text-[10px] font-bold text-[#697586] block">ENROLLED (SEM {selectedSemester})</span>
                  <span className="text-sm font-black text-[#142B45]">{sessionStats.total}</span>
                </div>
                <div className="rounded-2xl border border-slate-200 bg-slate-50/80 px-3.5 py-2 text-center">
                  <span className="text-[10px] font-bold text-[#697586] block">SCRIPTS UPLOADED</span>
                  <span className="text-sm font-black text-[#3659C9]">{sessionStats.uploaded}</span>
                </div>
                <div className="rounded-2xl border border-amber-200 bg-amber-50/80 px-3.5 py-2 text-center">
                  <span className="text-[10px] font-bold text-amber-800 block">PENDING VERIFICATION</span>
                  <span className="text-sm font-black text-amber-700">{sessionStats.evaluated - sessionStats.approved}</span>
                </div>
                <div className="rounded-2xl border border-emerald-200 bg-emerald-50/80 px-3.5 py-2 text-center">
                  <span className="text-[10px] font-bold text-emerald-800 block">APPROVED MARKS</span>
                  <span className="text-sm font-black text-[#268F83]">{sessionStats.approved}</span>
                </div>
              </div>
            </div>

            {/* Navigation Tabs */}
            <div className="flex items-center gap-2 border-t border-slate-100 pt-3 overflow-x-auto">
              <button
                onClick={() => setActiveTab('qp')}
                className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-bold transition cursor-pointer shrink-0 ${
                  activeTab === 'qp'
                    ? 'bg-[#142B45] text-white shadow-xs'
                    : 'text-[#697586] hover:bg-slate-100'
                }`}
              >
                <FileText className="h-4 w-4" />
                <span>1. Question Paper & Scheme</span>
                {activeSession.qpQuestions?.length > 0 && (
                  <span className="rounded-full bg-white/20 px-1.5 py-0.2 text-[10px]">
                    {activeSession.qpQuestions.length}Q
                  </span>
                )}
              </button>

              <button
                onClick={() => setActiveTab('reference')}
                className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-bold transition cursor-pointer shrink-0 ${
                  activeTab === 'reference'
                    ? 'bg-[#142B45] text-white shadow-xs'
                    : 'text-[#697586] hover:bg-slate-100'
                }`}
              >
                <BookOpen className="h-4 w-4" />
                <span>2. Subject Reference Materials</span>
                {activeSession.referenceMaterials?.length > 0 && (
                  <span className="rounded-full bg-white/20 px-1.5 py-0.2 text-[10px]">
                    {activeSession.referenceMaterials.length}
                  </span>
                )}
              </button>

              <button
                onClick={() => setActiveTab('scripts')}
                className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-bold transition cursor-pointer shrink-0 ${
                  activeTab === 'scripts'
                    ? 'bg-[#142B45] text-white shadow-xs'
                    : 'text-[#697586] hover:bg-slate-100'
                }`}
              >
                <UploadCloud className="h-4 w-4" />
                <span>3. Student Answer Scripts</span>
                {currentSemesterScripts.length > 0 && (
                  <span className="rounded-full bg-white/20 px-1.5 py-0.2 text-[10px]">
                    {currentSemesterScripts.length}
                  </span>
                )}
              </button>

              {/* Inline Semesters Dropdown Selector in Workspace Tabs */}
              <div className="inline-flex items-center gap-1.5 rounded-xl border border-[#CBD5E1] bg-slate-50 px-3 py-1.5 shrink-0">
                <Layers className="h-3.5 w-3.5 text-[#3659C9]" />
                <span className="text-xs font-bold text-[#142B45]">Semesters:</span>
                <select
                  aria-label="Workspace Semesters"
                  value={selectedSemester}
                  onChange={(e) => handleSelectSemester(Number(e.target.value))}
                  className="bg-transparent text-xs font-extrabold text-[#3659C9] focus:outline-none cursor-pointer"
                >
                  {ALL_EIGHT_SEMESTERS.map((semNum) => {
                    const activeCfg = isSemesterActive(semNum);
                    return (
                      <option key={semNum} value={semNum} className="text-[#142B45] font-bold">
                        Semester {semNum}{hasSemesterConfigDoc ? (activeCfg ? ' (Active)' : ' (Inactive)') : ''}
                      </option>
                    );
                  })}
                </select>
              </div>

              {selectedStudentForVerification && (
                <button
                  onClick={() => setActiveTab('verify')}
                  className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-bold transition cursor-pointer shrink-0 ${
                    activeTab === 'verify'
                      ? 'bg-[#3659C9] text-white shadow-xs'
                      : 'text-[#3659C9] hover:bg-blue-50'
                  }`}
                >
                  <ShieldCheck className="h-4 w-4" />
                  <span>4. Faculty Verification ({selectedStudentForVerification.studentUsn})</span>
                </button>
              )}
            </div>
          </div>

          {/* ============================================================ */}
          {/* TAB 1: QUESTION PAPER & MARKS ALLOCATION */}
          {/* ============================================================ */}
          {activeTab === 'qp' && (
            <div className="space-y-6">
              
              {/* Upload Card */}
              <div className="rounded-3xl border border-[#E5EAF0] bg-white p-6 shadow-xs space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div>
                    <h3 className="font-display text-base font-bold text-[#142B45] flex items-center gap-2">
                      <FileText className="h-5 w-5 text-[#3659C9]" />
                      <span>Upload Question Paper</span>
                    </h3>
                    <p className="text-xs text-[#697586] mt-0.5">
                      Upload the official examination question paper in PDF or image format. AI will extract all questions, subquestions, marks, and categories automatically.
                    </p>
                  </div>

                  <div className="flex items-center gap-2">
                    <label className="inline-flex items-center gap-2 rounded-xl border border-[#CBD5E1] bg-white px-3.5 py-2 text-xs font-bold text-[#142B45] hover:bg-slate-50 transition cursor-pointer">
                      <UploadCloud className="h-4 w-4 text-[#3659C9]" />
                      <span>{qpFile ? qpFile.name : 'Choose QP File (PDF / Images)'}</span>
                      <input
                        type="file"
                        accept=".pdf,image/*"
                        onChange={(e) => {
                          if (e.target.files && e.target.files[0]) {
                            setQpFile(e.target.files[0]);
                          }
                        }}
                        className="hidden"
                      />
                    </label>

                    <button
                      onClick={handleExtractQuestionPaper}
                      disabled={!qpFile || qpExtracting}
                      className="inline-flex items-center gap-2 rounded-xl bg-[#3659C9] px-4 py-2 text-xs font-bold text-white shadow-xs hover:bg-[#2e4ea8] transition disabled:opacity-50 cursor-pointer"
                    >
                      {qpExtracting ? (
                        <>
                          <div className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-white border-t-transparent" />
                          <span>Extracting with AI...</span>
                        </>
                      ) : (
                        <>
                          <Sparkles className="h-4 w-4" />
                          <span>Extract Questions & Marks</span>
                        </>
                      )}
                    </button>
                  </div>
                </div>

                {qpExtractionNotice && (
                  <div className="rounded-xl bg-amber-50 border border-amber-200 p-3 text-xs text-amber-800 flex items-center gap-2">
                    <AlertCircle className="h-4 w-4 shrink-0 text-amber-700" />
                    <span>{qpExtractionNotice}</span>
                  </div>
                )}
              </div>

              {/* Quick Link & Status: Multiple Reference Notes */}
              <div className="rounded-2xl border border-blue-100 bg-blue-50/70 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-2xs">
                <div className="flex items-center gap-3">
                  <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-blue-100 text-[#3659C9] shrink-0">
                    <BookOpen className="h-4 w-4" />
                  </div>
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-bold text-[#142B45]">
                        Subject Reference Notes & Documents:
                      </span>
                      <span className="rounded-md bg-blue-100 text-[#3659C9] px-2 py-0.5 text-[10px] font-bold">
                        {referenceFiles.length} Note{referenceFiles.length === 1 ? '' : 's'} Configured
                      </span>
                    </div>
                    <p className="text-[11px] text-[#697586] mt-0.5">
                      Upload multiple reference notes, model answers, or derivations across units to ground AI semantic evaluation.
                    </p>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => setActiveTab('reference')}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-[#3659C9] px-3.5 py-1.5 text-xs font-bold text-white shadow-xs hover:bg-[#2e4ea8] transition cursor-pointer shrink-0"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>Upload / Add Reference Notes</span>
                </button>
              </div>

              {/* Extracted Questions Table */}
              <div className="rounded-3xl border border-[#E5EAF0] bg-white p-6 shadow-xs space-y-4">
                <div className="flex items-center justify-between">
                  <div>
                    <h3 className="font-display text-base font-bold text-[#142B45]">
                      Question Paper Structure ({activeSession.qpQuestions?.length || 0} Subquestions)
                    </h3>
                    <p className="text-xs text-[#697586]">
                      Review, adjust marks, or classify question categories. Total Maximum Marks:{' '}
                      <strong className="text-[#3659C9]">{activeSession.totalMaxMarks} Marks</strong>
                    </p>
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      onClick={handleAddQpQuestion}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-[#CBD5E1] px-3 py-1.5 text-xs font-bold text-[#142B45] hover:bg-slate-50 transition cursor-pointer"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      <span>Add Subquestion</span>
                    </button>
                    <button
                      onClick={handleSaveQuestionsToFirestore}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-[#268F83] px-3.5 py-1.5 text-xs font-bold text-white shadow-xs hover:bg-[#207c71] transition cursor-pointer"
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      <span>Save Question Setup</span>
                    </button>
                  </div>
                </div>

                {(!activeSession.qpQuestions || activeSession.qpQuestions.length === 0) ? (
                  <div className="py-12 text-center text-xs text-[#697586] border border-dashed border-slate-200 rounded-2xl p-6">
                    No questions extracted yet. Upload a Question Paper above or click &quot;Add Subquestion&quot; to configure questions manually.
                  </div>
                ) : (
                  <div className="overflow-x-auto rounded-2xl border border-[#E5EAF0]">
                    <table className="w-full text-left text-xs text-[#142B45]">
                      <thead className="bg-[#F8FAFC] text-[11px] font-bold text-[#697586] border-b border-[#E5EAF0]">
                        <tr>
                          <th className="py-3 px-3 w-16 text-center">Sub-Q</th>
                          <th className="py-3 px-3 w-32">Type</th>
                          <th className="py-3 px-3">Question Statement & Expectations</th>
                          <th className="py-3 px-3 w-24 text-center">Max Marks</th>
                          <th className="py-3 px-3 w-28 text-center">Diagram Required</th>
                          <th className="py-3 px-3 w-16 text-center">Action</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#E5EAF0]">
                        {activeSession.qpQuestions.map((q, idx) => (
                          <tr key={q.id || idx} className="hover:bg-slate-50/80 transition">
                            <td className="py-2.5 px-3 text-center">
                              <input
                                type="text"
                                value={q.subLabel}
                                onChange={(e) => handleUpdateQpQuestion(idx, 'subLabel', e.target.value)}
                                className="w-12 text-center font-bold text-xs rounded-lg border border-slate-200 py-1 bg-white"
                              />
                            </td>
                            <td className="py-2.5 px-3">
                              <select
                                value={q.category}
                                onChange={(e) => handleUpdateQpQuestion(idx, 'category', e.target.value)}
                                className="w-full text-xs font-bold rounded-lg border border-slate-200 py-1 px-1.5 bg-white"
                              >
                                {QUESTION_CATEGORIES.map((cat) => (
                                  <option key={cat} value={cat}>{cat}</option>
                                ))}
                              </select>
                            </td>
                            <td className="py-2.5 px-3">
                              <textarea
                                value={q.questionText}
                                onChange={(e) => handleUpdateQpQuestion(idx, 'questionText', e.target.value)}
                                rows={2}
                                className="w-full text-xs rounded-lg border border-slate-200 p-1.5 bg-white resize-none"
                              />
                            </td>
                            <td className="py-2.5 px-3 text-center">
                              <input
                                type="number"
                                min={1}
                                max={50}
                                value={q.marks}
                                onChange={(e) => handleUpdateQpQuestion(idx, 'marks', parseInt(e.target.value) || 0)}
                                className="w-16 text-center font-bold text-xs rounded-lg border border-slate-200 py-1 bg-white text-[#3659C9]"
                              />
                            </td>
                            <td className="py-2.5 px-3 text-center">
                              <input
                                type="checkbox"
                                checked={Boolean(q.diagramRequired)}
                                onChange={(e) => handleUpdateQpQuestion(idx, 'diagramRequired', e.target.checked)}
                                className="h-4 w-4 rounded text-[#3659C9] cursor-pointer"
                              />
                            </td>
                            <td className="py-2.5 px-3 text-center">
                              <button
                                onClick={() => handleDeleteQpQuestion(idx)}
                                className="text-slate-400 hover:text-rose-600 transition p-1"
                                title="Delete question"
                              >
                                <Trash2 className="h-4 w-4" />
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>

            </div>
          )}

          {/* ============================================================ */}
          {/* TAB 2: SUBJECT REFERENCE MATERIALS & VALUATION SCHEME */}
          {/* ============================================================ */}
          {activeTab === 'reference' && (
            <div className="space-y-6">
              
              {/* Explanatory Banner */}
              <div className="rounded-3xl border border-[#268F83]/20 bg-[#268F83]/5 p-5 flex items-start gap-3">
                <Info className="h-5 w-5 text-[#268F83] shrink-0 mt-0.5" />
                <div className="space-y-1">
                  <h4 className="text-xs font-bold text-[#142B45]">
                    Strict Reference-Based AI Evaluation Protocol
                  </h4>
                  <p className="text-[11px] text-[#697586] leading-relaxed">
                    AI evaluates student handwritten scripts strictly using the reference answers, marking schemes, textbook derivations, code solutions, and diagram structures provided here. If reference material is insufficient to evaluate an answer confidently, AI will flag the question for manual faculty review rather than inventing answers.
                  </p>
                </div>
              </div>

              {/* Reference Notes & Evaluation Materials Container */}
              <div className="rounded-3xl border border-[#E5EAF0] bg-white p-6 shadow-xs space-y-5">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div>
                    <h3 className="font-display text-base font-bold text-[#142B45] flex items-center gap-2">
                      <BookOpen className="h-5 w-5 text-[#3659C9]" />
                      <span>Subject Reference Notes & Documents</span>
                      <span className="rounded-full bg-blue-100 text-[#3659C9] px-2.5 py-0.5 text-xs font-bold">
                        {referenceFiles.length} Active Note{referenceFiles.length === 1 ? '' : 's'}
                      </span>
                    </h3>
                    <p className="text-xs text-[#697586] mt-0.5">
                      Upload more than 1 reference note or document (model answers, derivations, solutions, unit notes). AI will reference all of them simultaneously during evaluation.
                    </p>
                  </div>

                  <div className="flex items-center gap-2 flex-wrap">
                    <button
                      type="button"
                      onClick={() => setTextNoteModalOpen(true)}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-[#3659C9] bg-white px-3.5 py-2 text-xs font-bold text-[#3659C9] hover:bg-blue-50 transition cursor-pointer"
                    >
                      <Plus className="h-4 w-4" />
                      <span>Add Typed Note</span>
                    </button>

                    <label className="inline-flex items-center gap-2 rounded-xl bg-[#3659C9] px-4 py-2 text-xs font-bold text-white shadow-xs hover:bg-[#2e4ea8] transition cursor-pointer">
                      {uploadingRef ? (
                        <>
                          <div className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-white border-t-transparent" />
                          <span>Uploading Notes...</span>
                        </>
                      ) : (
                        <>
                          <UploadCloud className="h-4 w-4" />
                          <span>Upload Reference Notes (Select Multiple)</span>
                        </>
                      )}
                      <input
                        type="file"
                        multiple
                        accept=".pdf,.docx,.doc,.pptx,.ppt,.txt,.md,image/*"
                        onChange={handleUploadReferenceFile}
                        disabled={uploadingRef}
                        className="hidden"
                      />
                    </label>
                  </div>
                </div>

                {/* Drag & Drop Multi-file Dropzone */}
                <div
                  onDragOver={(e) => {
                    e.preventDefault();
                    setIsDraggingRef(true);
                  }}
                  onDragLeave={() => setIsDraggingRef(false)}
                  onDrop={handleDropReferenceFiles}
                  className={`relative rounded-2xl border-2 border-dashed p-6 text-center transition-all ${
                    isDraggingRef
                      ? 'border-[#3659C9] bg-blue-50/80 ring-2 ring-blue-200'
                      : 'border-slate-300 bg-slate-50/60 hover:bg-slate-50/90'
                  }`}
                >
                  <div className="flex flex-col items-center justify-center space-y-2">
                    <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-white border border-slate-200 text-[#3659C9] shadow-2xs">
                      {uploadingRef ? (
                        <div className="h-6 w-6 animate-spin rounded-full border-2 border-[#3659C9] border-t-transparent" />
                      ) : (
                        <UploadCloud className="h-6 w-6" />
                      )}
                    </div>
                    <div>
                      <p className="text-xs font-bold text-[#142B45]">
                        Drag & Drop multiple reference notes or documents here, or click Browse
                      </p>
                      <p className="text-[11px] text-[#697586] mt-0.5">
                        Select multiple files simultaneously. Supported: PDF, Word (.docx), PPTX, Text (.txt, .md), and Images (.jpg, .png).
                      </p>
                    </div>

                    <div className="flex items-center gap-2 pt-1">
                      <label className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs font-bold text-[#142B45] hover:bg-slate-50 transition cursor-pointer shadow-2xs">
                        <UploadCloud className="h-3.5 w-3.5 text-[#3659C9]" />
                        <span>Select Multiple Files</span>
                        <input
                          type="file"
                          multiple
                          accept=".pdf,.docx,.doc,.pptx,.ppt,.txt,.md,image/*"
                          onChange={handleUploadReferenceFile}
                          disabled={uploadingRef}
                          className="hidden"
                        />
                      </label>

                      <button
                        type="button"
                        onClick={() => setTextNoteModalOpen(true)}
                        className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs font-bold text-[#142B45] hover:bg-slate-50 transition cursor-pointer shadow-2xs"
                      >
                        <Plus className="h-3.5 w-3.5 text-[#268F83]" />
                        <span>Type / Paste Note</span>
                      </button>
                    </div>
                  </div>
                </div>

                {/* Uploaded Reference Notes Grid */}
                <div className="space-y-3 pt-2">
                  <div className="flex items-center justify-between">
                    <h4 className="text-xs font-bold text-[#142B45] uppercase tracking-wider">
                      Uploaded Reference Notes & Materials ({referenceFiles.length})
                    </h4>
                    <span className="text-[11px] text-[#697586]">
                      {referenceFiles.length === 0
                        ? 'No reference notes uploaded yet'
                        : `${referenceFiles.length} note${referenceFiles.length === 1 ? '' : 's'} available to AI for evaluation`}
                    </span>
                  </div>

                  {referenceFiles.length === 0 ? (
                    <div className="py-10 text-center text-xs text-[#697586] border border-dashed border-slate-200 rounded-2xl p-6 bg-slate-50/40">
                      <BookOpen className="h-8 w-8 mx-auto text-slate-300 mb-2" />
                      <p className="font-semibold text-slate-700">No reference notes uploaded yet.</p>
                      <p className="text-[11px] text-slate-500 mt-0.5">
                        Upload one or more reference notes (e.g. Unit 1 Notes, Module 2 Solutions, Textbook formulas) to ground the AI evaluation.
                      </p>
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                      {referenceFiles.map((ref, idx) => (
                        <div
                          key={ref.id || idx}
                          className="rounded-2xl border border-slate-200 bg-slate-50/70 p-3.5 flex flex-col justify-between gap-2.5 hover:shadow-xs transition"
                        >
                          <div className="space-y-1.5">
                            <div className="flex items-center justify-between gap-2">
                              <span
                                className={`rounded-md px-2 py-0.5 text-[10px] font-black tracking-wider uppercase ${
                                  ref.type === 'note'
                                    ? 'bg-purple-100 text-purple-700 border border-purple-200'
                                    : ref.type === 'pdf'
                                    ? 'bg-rose-100 text-rose-700 border border-rose-200'
                                    : ref.type === 'image'
                                    ? 'bg-emerald-100 text-emerald-700 border border-emerald-200'
                                    : 'bg-blue-100 text-blue-700 border border-blue-200'
                                }`}
                              >
                                {ref.type === 'note' ? 'TYPED NOTE' : ref.type?.toUpperCase()}
                              </span>

                              {ref.unitTag && (
                                <span className="rounded-md bg-white border border-slate-200 text-[#142B45] px-2 py-0.5 text-[10px] font-bold">
                                  {ref.unitTag}
                                </span>
                              )}
                            </div>

                            <p className="text-xs font-bold text-[#142B45] truncate" title={ref.noteTitle || ref.name}>
                              {ref.noteTitle || ref.name}
                            </p>

                            <p className="text-[10px] text-[#697586]">
                              {(ref.size / 1024).toFixed(1)} KB · {new Date(ref.uploadDate).toLocaleDateString()}
                            </p>

                            {/* Content preview snippet */}
                            {(ref.noteContent || ref.extractedText || ref.summary) && (
                              <p className="text-[11px] text-slate-600 line-clamp-2 bg-white/80 p-2 rounded-lg border border-slate-200/60 leading-relaxed font-mono">
                                {ref.noteContent || ref.extractedText || ref.summary}
                              </p>
                            )}
                          </div>

                          <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-200/60">
                            <button
                              type="button"
                              onClick={() => setPreviewRefModalItem(ref)}
                              className="inline-flex items-center gap-1 text-[11px] font-bold text-[#3659C9] hover:underline cursor-pointer"
                            >
                              <Eye className="h-3.5 w-3.5" />
                              <span>View Note</span>
                            </button>

                            <button
                              type="button"
                              onClick={() => handleRemoveReferenceFile(ref.id)}
                              className="inline-flex items-center gap-1 text-[11px] font-bold text-rose-600 hover:text-rose-700 cursor-pointer p-1"
                              title="Remove this reference note"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                              <span>Remove</span>
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>

              {/* Quick Text Marking Scheme / Faculty Rubric Notes */}
              <div className="rounded-3xl border border-[#E5EAF0] bg-white p-6 shadow-xs space-y-3">
                <div className="flex items-center justify-between">
                  <div>
                    <h3 className="font-display text-base font-bold text-[#142B45]">
                      Examiner Marking Scheme & Rubrics (Optional Notes)
                    </h3>
                    <p className="text-xs text-[#697586]">
                      Enter any key step-wise marks allocation formulas, expected diagram labels, or penalty rules for this paper.
                    </p>
                  </div>
                  <button
                    onClick={handleSaveMarkingSchemeNotes}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-[#268F83] px-3.5 py-1.5 text-xs font-bold text-white shadow-xs hover:bg-[#207c71] transition cursor-pointer"
                  >
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    <span>Save Rubric Notes</span>
                  </button>
                </div>

                <textarea
                  value={markingSchemeNotes}
                  onChange={(e) => setMarkingSchemeNotes(e.target.value)}
                  placeholder="Example: Q1(a): 2 marks for definition, 2 marks for block diagram with proper bus connections, 2 marks for explanation. Q1(b): 2 marks for formula, 3 marks for calculation steps, 1 mark for final result with units..."
                  rows={4}
                  className="w-full text-xs rounded-2xl border border-slate-200 p-3 bg-white focus:outline-none focus:ring-2 focus:ring-[#3659C9]"
                />
              </div>

            </div>
          )}

          {/* ============================================================ */}
          {/* TAB 3: STUDENT ANSWER SCRIPTS & BATCH EVALUATION */}
          {/* ============================================================ */}
          {activeTab === 'scripts' && (
            <div className="space-y-6">
              
              {/* Header Action Bar */}
              <div className="rounded-3xl border border-[#E5EAF0] bg-white p-6 shadow-xs flex flex-col md:flex-row md:items-center justify-between gap-4">
                <div>
                  <div className="flex items-center gap-2 flex-wrap">
                    <h3 className="font-display text-base font-bold text-[#142B45] flex items-center gap-2">
                      <UploadCloud className="h-5 w-5 text-[#3659C9]" />
                      <span>Enrolled Students & Answer Scripts — Semester {selectedSemester}</span>
                    </h3>
                    <span
                      className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold border ${
                        isSemesterActive(selectedSemester)
                          ? 'bg-emerald-50 text-[#268F83] border-emerald-200'
                          : 'bg-amber-50 text-amber-700 border-amber-200'
                      }`}
                    >
                      {isSemesterActive(selectedSemester) ? 'ACTIVE SEMESTER' : 'INACTIVE SEMESTER'}
                    </span>
                  </div>
                  <p className="text-xs text-[#697586] mt-0.5">
                    Upload handwritten answer scripts (scanned PDF or images) for individual enrolled students in Semester {selectedSemester} ({getDepartmentName(activeSession.department || authorizedDepartment)}).
                  </p>
                </div>

                <div className="flex items-center gap-3 flex-wrap">
                  <select
                    aria-label="Select Semester for Student Scripts"
                    value={selectedSemester}
                    onChange={(e) => handleSelectSemester(Number(e.target.value))}
                    className="rounded-xl border border-[#CBD5E1] bg-white px-3 py-1.5 text-xs font-bold text-[#142B45] focus:outline-none focus:ring-2 focus:ring-[#3659C9]"
                  >
                    {ALL_EIGHT_SEMESTERS.map((semNum) => {
                      const activeCfg = isSemesterActive(semNum);
                      return (
                        <option key={semNum} value={semNum}>
                          Semester {semNum}{hasSemesterConfigDoc ? (activeCfg ? ' (Active)' : ' (Inactive)') : ''}
                        </option>
                      );
                    })}
                  </select>

                  <div className="relative">
                    <Search className="h-4 w-4 absolute left-3 top-2.5 text-slate-400" />
                    <input
                      type="text"
                      placeholder="Search USN or Name..."
                      value={studentSearchTerm}
                      onChange={(e) => setStudentSearchTerm(e.target.value)}
                      className="rounded-xl border border-slate-200 pl-9 pr-3 py-1.5 text-xs font-medium bg-white focus:outline-none focus:ring-2 focus:ring-[#3659C9]"
                    />
                  </div>

                  <button
                    onClick={handleBatchEvaluatePending}
                    disabled={
                      !isSemesterActive(selectedSemester) ||
                      batchEvaluating ||
                      currentSemesterScripts.filter((s) => s.status === 'Uploaded').length === 0
                    }
                    className="inline-flex items-center gap-2 rounded-xl bg-[#268F83] px-4 py-2 text-xs font-bold text-white shadow-xs hover:bg-[#207c71] transition disabled:opacity-50 cursor-pointer"
                  >
                    {batchEvaluating ? (
                      <>
                        <div className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-white border-t-transparent" />
                        <span>
                          Evaluating ({batchProgress?.current}/{batchProgress?.total})...
                        </span>
                      </>
                    ) : (
                      <>
                        <Sparkles className="h-4 w-4" />
                        <span>Evaluate All Uploaded Scripts</span>
                      </>
                    )}
                  </button>
                </div>
              </div>

              {!isSemesterActive(selectedSemester) && (
                <div className="rounded-2xl border border-amber-200 bg-amber-50/80 p-3.5 text-xs text-amber-900 flex items-center gap-2.5">
                  <AlertCircle className="h-4 w-4 text-amber-700 shrink-0" />
                  <span>
                    <strong>Semester {selectedSemester} is currently marked INACTIVE</strong> in the department Semester Configuration. Existing uploaded answer scripts and evaluation records are preserved below, while new evaluations are restricted for inactive semesters.
                  </span>
                </div>
              )}

              {/* Students Roster Table */}
              <div className="rounded-3xl border border-[#E5EAF0] bg-white p-6 shadow-xs space-y-4">
                <div className="overflow-x-auto rounded-2xl border border-[#E5EAF0]">
                  <table className="w-full text-left text-xs text-[#142B45]">
                    <thead className="bg-[#F8FAFC] text-[11px] font-bold text-[#697586] border-b border-[#E5EAF0]">
                      <tr>
                        <th className="py-3 px-3 w-32">USN</th>
                        <th className="py-3 px-3">Student Name</th>
                        <th className="py-3 px-3 w-28">Semester / Sec</th>
                        <th className="py-3 px-3 w-36">Script Upload</th>
                        <th className="py-3 px-3 w-44 text-center">Evaluation Status</th>
                        <th className="py-3 px-3 w-28 text-center">Score</th>
                        <th className="py-3 px-3 w-56 text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#E5EAF0]">
                      {filteredStudents.length === 0 ? (
                        <tr>
                          <td colSpan={7} className="py-8 text-center text-xs font-semibold text-[#697586]">
                            No enrolled students found for this semester.
                          </td>
                        </tr>
                      ) : (
                        filteredStudents.map((st) => {
                          const script = currentSemesterScripts.find(
                            (s) => s.studentId === st.id || s.studentUsn === st.usn
                          );
                          const isUploading = uploadingStudentId === st.id;
                          const isEvaluating = evaluatingStudentId === script?.id;
                          const semActive = isSemesterActive(selectedSemester);

                          return (
                            <tr key={st.id || st.usn} className="hover:bg-slate-50/70 transition">
                              <td className="py-3 px-3 font-mono font-bold text-xs text-[#3659C9]">
                                {st.usn}
                              </td>
                              <td className="py-3 px-3 font-bold text-xs text-[#142B45]">
                                {st.name || st.fullName}
                              </td>
                              <td className="py-3 px-3 text-[#697586]">
                                Sem {st.semester || selectedSemester} (Sec {st.section || 'A'})
                              </td>
                              <td className="py-3 px-3">
                                {script && script.scriptFiles?.length > 0 ? (
                                  <div className="flex items-center gap-1.5 text-xs text-[#142B45] font-semibold">
                                    <FileText className="h-3.5 w-3.5 text-[#3659C9]" />
                                    <span>{script.scriptFiles.length} page(s)</span>
                                  </div>
                                ) : semActive ? (
                                  <label className="inline-flex items-center gap-1.5 rounded-lg border border-dashed border-[#CBD5E1] bg-white px-2.5 py-1 text-[11px] font-bold text-[#3659C9] hover:bg-blue-50 transition cursor-pointer">
                                    {isUploading ? (
                                      <span>Uploading...</span>
                                    ) : (
                                      <>
                                        <UploadCloud className="h-3 w-3" />
                                        <span>Upload Script</span>
                                      </>
                                    )}
                                    <input
                                      type="file"
                                      multiple
                                      accept=".pdf,image/*"
                                      onChange={(e) => handleUploadStudentScript(st, e)}
                                      disabled={isUploading}
                                      className="hidden"
                                    />
                                  </label>
                                ) : (
                                  <span className="text-[11px] font-semibold text-slate-400">
                                    Inactive Semester
                                  </span>
                                )}
                              </td>
                              <td className="py-3 px-3 text-center">
                                {!script ? (
                                  <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-bold text-slate-500">
                                    Not Uploaded
                                  </span>
                                ) : script.status === 'Approved' ? (
                                  <span className="rounded-full bg-emerald-50 border border-emerald-200 px-2 py-0.5 text-[10px] font-bold text-[#268F83] inline-flex items-center gap-1">
                                    <CheckCircle2 className="h-3 w-3" />
                                    <span>Approved</span>
                                  </span>
                                ) : script.status === 'Pending Faculty Verification' ? (
                                  <div>
                                    <span className="rounded-full bg-amber-50 border border-amber-200 px-2 py-0.5 text-[10px] font-bold text-amber-700 inline-flex items-center gap-1">
                                      <Clock className="h-3 w-3" />
                                      <span>Pending Verification</span>
                                    </span>
                                    {script.subjectMismatch && (
                                      <span className="block mt-1 text-[9px] font-bold text-rose-700 bg-rose-50 border border-rose-200 px-1.5 py-0.5 rounded-md">
                                        ⚠ Subject Mismatch
                                      </span>
                                    )}
                                  </div>
                                ) : script.status === 'Processing' || isEvaluating ? (
                                  <span className="rounded-full bg-blue-50 border border-blue-200 px-2 py-0.5 text-[10px] font-bold text-blue-700 inline-flex items-center gap-1 animate-pulse">
                                    <div className="h-2 w-2 animate-spin rounded-full border border-blue-700 border-t-transparent" />
                                    <span>Evaluating...</span>
                                  </span>
                                ) : script.status === 'Failed' ? (
                                  <span className="rounded-full bg-rose-50 border border-rose-200 px-2 py-0.5 text-[10px] font-bold text-rose-700">
                                    Failed
                                  </span>
                                ) : (
                                  <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-bold text-slate-600">
                                    Uploaded
                                  </span>
                                )}
                              </td>
                              <td className="py-3 px-3 text-center">
                                {script && (script.status === 'Pending Faculty Verification' || script.status === 'Approved') ? (
                                  <div>
                                    <span className="font-extrabold text-xs text-[#142B45]">
                                      {script.totalMarksObtained} / {script.totalMaxMarks}
                                    </span>
                                    <span className="block text-[10px] text-[#697586]">
                                      ({script.percentage}%)
                                    </span>
                                    {script.bestOfRuleSummary?.isApplied && (
                                      <span className="inline-block mt-0.5 px-1.5 py-0.2 rounded text-[9px] font-bold bg-indigo-50 text-indigo-700 border border-indigo-200">
                                        Best 2: {script.bestOfRuleSummary.countedQuestions.join(', ')}
                                      </span>
                                    )}
                                  </div>
                                ) : (
                                  <span className="text-slate-300">–</span>
                                )}
                              </td>
                              <td className="py-3 px-3 text-right">
                                <div className="flex items-center justify-end gap-1.5">
                                  {script && script.status === 'Uploaded' && (
                                    <button
                                      onClick={() => handleEvaluateStudentScript(script)}
                                      disabled={isEvaluating}
                                      className="inline-flex items-center gap-1 rounded-lg bg-[#3659C9] px-2.5 py-1 text-[11px] font-bold text-white shadow-xs hover:bg-[#2e4ea8] transition cursor-pointer"
                                    >
                                      <Sparkles className="h-3 w-3" />
                                      <span>Evaluate AI</span>
                                    </button>
                                  )}

                                  {script && (script.status === 'Pending Faculty Verification' || script.status === 'Approved') && (
                                    <>
                                      <button
                                        onClick={() => handleOpenVerification(script)}
                                        className="inline-flex items-center gap-1 rounded-lg border border-[#3659C9] bg-blue-50/50 px-2.5 py-1 text-[11px] font-bold text-[#3659C9] hover:bg-blue-100 transition cursor-pointer"
                                      >
                                        <ShieldCheck className="h-3 w-3" />
                                        <span>Verify & Edit</span>
                                      </button>

                                      <button
                                        onClick={() => generateStudentEvaluationPdf(script, activeSession)}
                                        className="rounded-lg border border-slate-200 p-1.5 text-[#697586] hover:text-[#3659C9] hover:bg-slate-50 transition cursor-pointer"
                                        title="Download PDF Scorecard"
                                      >
                                        <Download className="h-3.5 w-3.5" />
                                      </button>
                                     </>
                                  )}

                                  {/* Delete uploaded answer script */}
                                  {script && (
                                    <button
                                      onClick={() => setDeleteConfirmScript({ student: st, script })}
                                      className="rounded-lg border border-rose-200 bg-rose-50/70 p-1.5 text-rose-600 hover:bg-rose-100 hover:text-rose-700 transition cursor-pointer"
                                      title={`Delete uploaded script for ${st.name} (${st.usn})`}
                                    >
                                      <Trash2 className="h-3.5 w-3.5" />
                                    </button>
                                  )}
                                </div>
                              </td>
                            </tr>
                          );
                        })
                      )}
                    </tbody>
                  </table>
                </div>
              </div>

            </div>
          )}

          {/* ============================================================ */}
          {/* TAB 4: FACULTY VERIFICATION & APPROVAL CONSOLE */}
          {/* ============================================================ */}
          {activeTab === 'verify' && selectedStudentForVerification && (
            <div className="space-y-6">
              
              {/* Verification Header Banner */}
              <div className="rounded-3xl border border-[#E5EAF0] bg-white p-6 shadow-xs flex flex-col md:flex-row md:items-center justify-between gap-4">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-sm font-black text-[#3659C9] bg-blue-50 px-2.5 py-0.5 rounded-lg border border-blue-200">
                      {selectedStudentForVerification.studentUsn}
                    </span>
                    <h3 className="font-display text-lg font-black text-[#142B45]">
                      {selectedStudentForVerification.studentName}
                    </h3>
                    <span
                      className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold ${
                        selectedStudentForVerification.status === 'Approved'
                          ? 'bg-emerald-50 text-[#268F83] border border-emerald-200'
                          : 'bg-amber-50 text-amber-700 border border-amber-200'
                      }`}
                    >
                      {selectedStudentForVerification.status.toUpperCase()}
                    </span>
                  </div>
                  <p className="text-xs text-[#697586] mt-1">
                    Department: {getDepartmentName(selectedStudentForVerification.department)} · Semester {selectedStudentForVerification.semester} · {activeSession.subjectCode} - {activeSession.subjectName}
                  </p>
                </div>

                {/* Live Marks Tally & Action Buttons */}
                <div className="flex items-center gap-3 flex-wrap">
                  <div className="rounded-2xl border border-slate-200 bg-slate-50 px-4 py-2 text-center">
                    <span className="text-[10px] font-bold text-[#697586] block">TOTAL SCORE</span>
                    <span className="text-base font-black text-[#3659C9]">
                      {liveTotalObtained} / {liveMaxMarks}
                    </span>
                    <span className="text-[10px] text-[#268F83] font-bold block">
                      ({livePercentage}%)
                    </span>
                  </div>

                  <button
                    onClick={handleSaveMarksDraft}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-[#CBD5E1] bg-white px-3.5 py-2 text-xs font-bold text-[#142B45] hover:bg-slate-50 transition cursor-pointer"
                  >
                    <CheckSquare className="h-4 w-4 text-[#3659C9]" />
                    <span>Save Draft Marks</span>
                  </button>

                  <button
                    onClick={handleApproveFinalMarks}
                    disabled={approvingStudentId === selectedStudentForVerification.id}
                    className={`inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-bold shadow-xs transition cursor-pointer ${
                      selectedStudentForVerification.status === 'Approved'
                        ? 'bg-emerald-600 hover:bg-emerald-700 text-white'
                        : 'bg-[#268F83] hover:bg-[#207c71] text-white disabled:opacity-50'
                    }`}
                  >
                    {approvingStudentId === selectedStudentForVerification.id ? (
                      <>
                        <Loader2 className="h-4 w-4 animate-spin" />
                        <span>Approving Marks...</span>
                      </>
                    ) : selectedStudentForVerification.status === 'Approved' ? (
                      <>
                        <CheckCircle2 className="h-4 w-4" />
                        <span>Approved ({selectedStudentForVerification.totalMarksObtained} / {selectedStudentForVerification.totalMaxMarks})</span>
                      </>
                    ) : (
                      <>
                        <ShieldCheck className="h-4 w-4" />
                        <span>Approve Final Marks</span>
                      </>
                    )}
                  </button>

                  <button
                    onClick={() => generateStudentEvaluationPdf(selectedStudentForVerification, activeSession)}
                    className="rounded-xl border border-slate-200 p-2 text-[#697586] hover:text-[#3659C9] hover:bg-slate-50 transition"
                    title="Export PDF Report"
                  >
                    <Download className="h-4 w-4" />
                  </button>
                </div>
              </div>

              {/* Best 2 out of 3 Evaluation Summary Banner */}
              {liveBestOfSummary && liveBestOfSummary.isApplied && (
                <div className="rounded-3xl border-2 border-indigo-200 bg-gradient-to-r from-indigo-50/80 via-white to-blue-50/80 p-5 shadow-xs space-y-3.5">
                  <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
                    <div className="space-y-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="rounded-full bg-indigo-600 text-white text-[10px] font-black px-2.5 py-0.5 tracking-wider uppercase">
                          CIE Rule: Best 2 out of 3 Full Questions
                        </span>
                        <span className="text-xs font-semibold text-slate-500">
                          (Evaluated all 3 full questions; automatically selects highest 2 full questions)
                        </span>
                      </div>
                      <p className="text-xs text-slate-700">
                        Marks evaluated separately for all subquestions. Full question scores are summed (Q1, Q2, Q3) to select the two highest-scoring full questions.
                      </p>
                    </div>

                    <div className="flex items-center gap-3 bg-white px-4 py-2.5 rounded-2xl border border-indigo-100 shadow-2xs shrink-0">
                      <div className="text-right">
                        <span className="text-[10px] font-bold text-slate-500 block">FINAL SCORE</span>
                        <span className="text-lg font-black text-indigo-700">
                          {liveBestOfSummary.totalMarksObtained} / {liveBestOfSummary.totalMaxMarks}
                        </span>
                      </div>
                      <div className="h-8 w-px bg-slate-200" />
                      <span className="text-base font-black text-emerald-600">
                        {liveBestOfSummary.percentage}%
                      </span>
                    </div>
                  </div>

                  {/* Question Scores Grid: Q1, Q2, Q3 */}
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    {liveBestOfSummary.fullQuestionScores.map((fq) => (
                      <div
                        key={fq.questionNum}
                        className={`rounded-2xl border p-3.5 transition ${
                          fq.isCounted
                            ? 'bg-white border-emerald-300 ring-2 ring-emerald-400/20 shadow-2xs'
                            : 'bg-slate-50/90 border-slate-200 opacity-75'
                        }`}
                      >
                        <div className="flex items-center justify-between">
                          <span className="font-display font-black text-sm text-slate-900">
                            {fq.label} ({fq.subQuestionLabels.join(', ')})
                          </span>
                          <span
                            className={`rounded-full px-2 py-0.5 text-[10px] font-black ${
                              fq.isCounted
                                ? 'bg-emerald-100 text-emerald-800 border border-emerald-300'
                                : 'bg-slate-200 text-slate-600'
                            }`}
                          >
                            {fq.isCounted ? 'COUNTED IN FINAL' : 'EXCLUDED (Lowest)'}
                          </span>
                        </div>

                        <div className="mt-2 flex items-baseline justify-between">
                          <span className="text-xs text-slate-500 font-medium">Full Question Score:</span>
                          <div className="text-right">
                            <span className={`text-base font-black ${fq.isCounted ? 'text-emerald-700' : 'text-slate-600'}`}>
                              {fq.obtainedMarks} / {fq.maxMarks}
                            </span>
                            <span className="text-[11px] text-slate-400 font-bold ml-1.5">
                              ({fq.percentage}%)
                            </span>
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>

                  {/* Counted vs Excluded Summary Row */}
                  <div className="pt-2 border-t border-indigo-100/80 flex flex-wrap items-center justify-between gap-2 text-xs">
                    <div className="flex items-center gap-4 flex-wrap">
                      <span className="text-slate-700">
                        <strong className="text-emerald-700 font-bold">Counted:</strong>{' '}
                        <span className="font-semibold">{liveBestOfSummary.countedQuestions.join(' and ')}</span>
                      </span>
                      <span className="text-slate-300">|</span>
                      <span className="text-slate-700">
                        <strong className="text-amber-700 font-bold">Excluded:</strong>{' '}
                        <span className="font-semibold">{liveBestOfSummary.excludedQuestions.join(', ') || 'None'}</span>
                      </span>
                    </div>
                    <span className="text-[11px] text-indigo-700 font-medium">
                      Sum of all 3 evaluated questions: {liveBestOfSummary.totalAllQuestions} / {liveBestOfSummary.maxAllQuestions} marks
                    </span>
                  </div>
                </div>
              )}

              {/* Subject Mismatch Warning Banner */}
              {selectedStudentForVerification.subjectMismatch && (
                <div className="rounded-3xl bg-amber-500/10 border-2 border-amber-400 p-5 flex items-start gap-3.5">
                  <AlertCircle className="h-6 w-6 text-amber-700 shrink-0 mt-0.5" />
                  <div className="space-y-1">
                    <h4 className="font-display font-extrabold text-amber-950 text-sm flex items-center gap-2">
                      <span>Subject Mismatch Warning</span>
                      <span className="rounded-full bg-amber-200 text-amber-900 px-2 py-0.5 text-[10px] font-bold">
                        Manual Faculty Verification Required
                      </span>
                    </h4>
                    <p className="text-xs text-amber-900 leading-relaxed">
                      {selectedStudentForVerification.subjectMismatchReason ||
                        `The uploaded answer script appears to be for another course rather than ${activeSession.subjectCode} - ${activeSession.subjectName}. AI did not award zero marks automatically. Please review the handwritten pages on the left.`}
                    </p>
                    {selectedStudentForVerification.detectedSubject && (
                      <p className="text-[11px] font-bold text-amber-800">
                        Detected Subject Content: <span className="underline">{selectedStudentForVerification.detectedSubject}</span>
                      </p>
                    )}
                  </div>
                </div>
              )}

              {/* Question Marks Verification & Evaluation Rubric (Full Width) */}
              <div className="w-full space-y-4">
                <div className="rounded-2xl bg-white border border-[#E5EAF0] p-4 flex items-center justify-between">
                    <div>
                      <h4 className="font-display text-sm font-bold text-[#142B45]">
                        Question-Wise Evaluation Rubric
                      </h4>
                      <p className="text-[11px] text-[#697586]">
                        Edit marks directly, review step-wise reasoning, or add faculty remarks. Marks cannot exceed maximum marks.
                      </p>
                    </div>

                    <span className="text-[11px] font-bold text-[#268F83] bg-emerald-50 px-2.5 py-1 rounded-lg border border-emerald-200">
                      Autonomous Grading Standard
                    </span>
                  </div>

                  {/* Question Cards */}
                  <div className="space-y-4 max-h-[700px] overflow-y-auto pr-1">
                    {(selectedStudentForVerification.questionEvaluations || []).map((q) => {
                      const curAwarded =
                        verifiedMarks[q.questionId] !== undefined ? verifiedMarks[q.questionId] : q.awardedMarks;
                      const isReevaluating = reEvaluatingQuestionId === q.questionId;

                      return (
                        <div
                          key={q.questionId}
                          className={`rounded-2xl border p-4.5 bg-white space-y-3 transition-all ${
                            q.flaggedForManualReview
                              ? 'border-amber-300 ring-1 ring-amber-200/50'
                              : 'border-[#E5EAF0]'
                          }`}
                        >
                          {/* Question Top Row */}
                          <div className="flex items-start justify-between gap-3">
                            <div className="space-y-1">
                              <div className="flex items-center gap-2 flex-wrap">
                                <span className="font-display text-sm font-black text-[#142B45]">
                                  Question {q.questionNo}
                                </span>
                                <span className="rounded-md bg-slate-100 px-2 py-0.5 text-[10px] font-bold text-slate-600">
                                  {q.questionType}
                                </span>
                                {(() => {
                                  if (!liveBestOfSummary || !liveBestOfSummary.isApplied) return null;
                                  const parentNum = getFullQuestionNumber(q);
                                  const parentLabel = `Q${parentNum}`;
                                  const isCounted = liveBestOfSummary.countedQuestions.includes(parentLabel);
                                  return (
                                    <span
                                      className={`rounded-md px-2 py-0.5 text-[10px] font-bold border ${
                                        isCounted
                                          ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                          : 'bg-slate-100 text-slate-500 border-slate-200'
                                      }`}
                                    >
                                      {isCounted ? `Counted in Final (${parentLabel})` : `Excluded (${parentLabel} - Lowest)`}
                                    </span>
                                  );
                                })()}
                                {q.diagramEvaluation?.detected && (
                                  <span className="rounded-md bg-[#268F83]/10 text-[#268F83] px-2 py-0.5 text-[10px] font-bold border border-[#268F83]/20">
                                    Diagram Detected
                                  </span>
                                )}
                              </div>
                              <p className="text-xs text-[#142B45] font-semibold leading-relaxed">
                                {q.questionText}
                              </p>
                            </div>

                            {/* Awarded Marks Input */}
                            <div className="flex items-center gap-1.5 shrink-0 bg-slate-50 p-2 rounded-xl border border-slate-200">
                              <span className="text-[10px] font-bold text-[#697586]">Awarded:</span>
                              <input
                                type="number"
                                min={0}
                                max={q.maxMarks}
                                step={0.5}
                                value={curAwarded}
                                onChange={(e) => handleUpdateVerifiedMark(q.questionId, q.maxMarks, e.target.value)}
                                className="w-16 text-center font-black text-sm text-[#3659C9] rounded-lg border border-slate-300 py-1 bg-white focus:outline-none focus:ring-2 focus:ring-[#3659C9]"
                              />
                              <span className="text-xs font-bold text-[#697586]">/ {q.maxMarks}M</span>
                            </div>
                          </div>

                          {/* Flagged Alert if any */}
                          {q.flaggedForManualReview && (
                            <div className="rounded-xl bg-amber-50 border border-amber-200 p-2.5 text-xs text-amber-800 flex items-start gap-2">
                              <AlertCircle className="h-4 w-4 text-amber-600 shrink-0 mt-0.5" />
                              <div>
                                <span className="font-bold">Flagged for Faculty Verification: </span>
                                <span>{q.reviewReason || 'Reference materials lacked specific answer or handwriting required manual review.'}</span>
                              </div>
                            </div>
                          )}

                          {/* 1. Student's Extracted Answer (Handwritten OCR Transcript) */}
                          <div className="rounded-xl bg-blue-50/40 border border-blue-100 p-3 space-y-1.5">
                            <div className="flex items-center justify-between">
                              <span className="text-[10px] font-bold uppercase tracking-wider text-[#3659C9] flex items-center gap-1.5">
                                <FileText className="h-3 w-3" />
                                <span>Student&apos;s Extracted Answer (Handwritten OCR Transcript):</span>
                              </span>
                              <span className="text-[10px] text-slate-400 font-mono">Matched Q{q.questionNo}</span>
                            </div>
                            <div className="text-xs text-[#142B45] leading-relaxed whitespace-pre-wrap bg-white/80 p-2.5 rounded-lg border border-blue-100/60 font-mono text-[11px]">
                              {q.studentAnswerExtracted || 'Handwritten answer extracted from script.'}
                            </div>
                          </div>

                          {/* 2. Reference Answer / Expected Solution */}
                          <div className="rounded-xl bg-slate-50 border border-slate-200/80 p-3 space-y-1.5">
                            <span className="text-[10px] font-bold uppercase tracking-wider text-[#697586] flex items-center gap-1.5">
                              <BookOpen className="h-3 w-3" />
                              <span>Reference / Expected Solution:</span>
                            </span>
                            <div className="text-xs text-[#475569] leading-relaxed whitespace-pre-wrap">
                              {q.referenceAnswer || 'Standard engineering reference solution and criteria.'}
                            </div>
                          </div>

                          {/* 3. AI Semantic Evaluation & Editable Feedback */}
                          <div className="rounded-xl bg-slate-50/90 p-3 space-y-2 border border-slate-200">
                            <div className="flex items-center justify-between">
                              <span className="text-[10px] font-bold uppercase tracking-wider text-[#142B45] flex items-center gap-1.5">
                                <Sparkles className="h-3 w-3 text-[#3659C9]" />
                                <span>AI Semantic Evaluation & Feedback:</span>
                              </span>
                              <span className="text-[10px] text-[#697586] italic">Editable by faculty</span>
                            </div>

                            <textarea
                              value={editableFeedback[q.questionId] !== undefined ? editableFeedback[q.questionId] : q.feedback}
                              onChange={(e) =>
                                setEditableFeedback((prev) => ({
                                  ...prev,
                                  [q.questionId]: e.target.value,
                                }))
                              }
                              rows={2}
                              className="w-full text-xs rounded-xl border border-slate-200 p-2.5 bg-white text-[#142B45] focus:outline-none focus:ring-1 focus:ring-[#3659C9] leading-relaxed resize-y"
                              placeholder="AI evaluation explanation and feedback..."
                            />

                            {/* Concept Badges: Correct Concepts, Missing Concepts, Incorrect Information */}
                            <div className="pt-2 border-t border-slate-200/60 space-y-2">
                              {q.correctPoints && q.correctPoints.length > 0 && (
                                <div className="flex items-start gap-2">
                                  <span className="text-[10px] font-bold text-emerald-800 shrink-0 mt-0.5">Correct Concepts:</span>
                                  <div className="flex flex-wrap gap-1">
                                    {q.correctPoints.map((cp, cIdx) => (
                                      <span key={cIdx} className="rounded-md bg-emerald-50 text-emerald-700 border border-emerald-200 px-2 py-0.5 text-[10px] font-medium">
                                        ✓ {cp}
                                      </span>
                                    ))}
                                  </div>
                                </div>
                              )}

                              {q.missingConcepts && q.missingConcepts.length > 0 && (
                                <div className="flex items-start gap-2">
                                  <span className="text-[10px] font-bold text-amber-800 shrink-0 mt-0.5">Missing Concepts:</span>
                                  <div className="flex flex-wrap gap-1">
                                    {q.missingConcepts.map((mc, mIdx) => (
                                      <span key={mIdx} className="rounded-md bg-amber-50 text-amber-800 border border-amber-200 px-2 py-0.5 text-[10px] font-medium">
                                        ⚠ {mc}
                                      </span>
                                    ))}
                                  </div>
                                </div>
                              )}

                              {q.incorrectStatements && q.incorrectStatements.length > 0 && (
                                <div className="flex items-start gap-2">
                                  <span className="text-[10px] font-bold text-rose-800 shrink-0 mt-0.5">Incorrect Info:</span>
                                  <div className="flex flex-wrap gap-1">
                                    {q.incorrectStatements.map((is, iIdx) => (
                                      <span key={iIdx} className="rounded-md bg-rose-50 text-rose-700 border border-rose-200 px-2 py-0.5 text-[10px] font-medium">
                                        ✗ {is}
                                      </span>
                                    ))}
                                  </div>
                                </div>
                              )}
                            </div>

                            {/* 4. Step-wise marks allocation table */}
                            {q.stepWiseBreakdown && q.stepWiseBreakdown.length > 0 && (
                              <div className="pt-2 mt-2 border-t border-slate-200/60 space-y-1.5">
                                <span className="text-[10px] font-bold text-[#3659C9] block uppercase tracking-wider">
                                  Intelligent Step-Wise Marks Allocation:
                                </span>
                                <div className="rounded-lg border border-slate-200 bg-white overflow-hidden">
                                  <table className="w-full text-left text-[11px]">
                                    <thead className="bg-slate-50 text-[10px] font-bold text-slate-500 border-b border-slate-200">
                                      <tr>
                                        <th className="py-1.5 px-2.5">Evaluation Criteria / Step</th>
                                        <th className="py-1.5 px-2.5 w-24 text-center">Step Marks</th>
                                        <th className="py-1.5 px-2.5">Observation</th>
                                      </tr>
                                    </thead>
                                    <tbody className="divide-y divide-slate-100">
                                      {q.stepWiseBreakdown.map((sb, sIdx) => (
                                        <tr key={sIdx}>
                                          <td className="py-1.5 px-2.5 font-medium text-slate-700">• {sb.step}</td>
                                          <td className="py-1.5 px-2.5 text-center font-bold text-[#142B45]">
                                            <span className="text-[#3659C9]">{sb.marksObtained}</span> / {sb.maxStepMarks}M
                                          </td>
                                          <td className="py-1.5 px-2.5 text-slate-500 text-[10px]">{sb.comment || 'Evaluated'}</td>
                                        </tr>
                                      ))}
                                    </tbody>
                                  </table>
                                </div>
                              </div>
                            )}

                            {/* Diagram Assessment notes */}
                            {q.diagramEvaluation && (
                              <div className="pt-2 mt-2 border-t border-slate-200/60 text-[11px] text-[#268F83] bg-emerald-50/50 p-2 rounded-lg border border-emerald-100">
                                <strong>Diagram Analysis: </strong>
                                <span>{q.diagramEvaluation.description || 'Labels and connections verified against reference structure.'} ({q.diagramEvaluation.labelScore || 'Labels accurate'}, {q.diagramEvaluation.technicalAccuracy || 'Technically valid'})</span>
                              </div>
                            )}
                          </div>

                          {/* Faculty Question Comments & Re-evaluate button */}
                          <div className="flex items-center gap-2 pt-1">
                            <input
                              type="text"
                              placeholder="Faculty remarks for this question (optional)..."
                              value={facultyQuestionNotes[q.questionId] || ''}
                              onChange={(e) =>
                                setFacultyQuestionNotes((prev) => ({
                                  ...prev,
                                  [q.questionId]: e.target.value,
                                }))
                              }
                              className="flex-1 text-xs rounded-xl border border-slate-200 px-3 py-1.5 bg-white focus:outline-none focus:ring-1 focus:ring-[#3659C9]"
                            />

                            <button
                              onClick={() => handleReevaluateQuestion(q)}
                              disabled={isReevaluating}
                              className="inline-flex items-center gap-1 rounded-xl border border-[#CBD5E1] px-2.5 py-1.5 text-[11px] font-bold text-[#3659C9] hover:bg-blue-50 transition cursor-pointer"
                              title="Re-run AI evaluation for this question"
                            >
                              {isReevaluating ? (
                                <div className="h-3 w-3 animate-spin rounded-full border border-[#3659C9] border-t-transparent" />
                              ) : (
                                <RefreshCw className="h-3 w-3" />
                              )}
                              <span>Re-evaluate</span>
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  {/* Overall Remarks Box */}
                  <div className="rounded-2xl bg-white border border-[#E5EAF0] p-4 space-y-2">
                    <label className="text-xs font-bold text-[#142B45] block">
                      Examiner Overall Feedback & Final Recommendation:
                    </label>
                    <textarea
                      value={overallRemarks}
                      onChange={(e) => setOverallRemarks(e.target.value)}
                      placeholder="Add overall observations regarding student's presentation, conceptual depth, or areas for improvement..."
                      rows={2}
                      className="w-full text-xs rounded-xl border border-slate-200 p-2.5 bg-white focus:outline-none focus:ring-2 focus:ring-[#3659C9]"
                    />
                  </div>
                </div>

            </div>
          )}

        </div>
      )}

      {/* ============================================================ */}
      {/* MODAL: CREATE NEW EVALUATION SESSION */}
      {/* ============================================================ */}
      {newSessionModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-xs p-4">
          <div className="w-full max-w-lg rounded-3xl border border-[#E5EAF0] bg-white p-6 shadow-2xl space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="font-display text-base font-bold text-[#142B45] flex items-center gap-2">
                <GraduationCap className="h-5 w-5 text-[#3659C9]" />
                <span>Create Answer Script Evaluation Session</span>
              </h3>
              <button
                onClick={() => setNewSessionModalOpen(false)}
                className="text-slate-400 hover:text-slate-600 transition"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handleCreateSession} className="space-y-4">
              <div>
                <label className="text-xs font-bold text-[#142B45] block mb-1">
                  Assigned Subject *
                </label>
                <select
                  value={formSubjectCode}
                  onChange={(e) => setFormSubjectCode(e.target.value)}
                  required
                  className="w-full rounded-xl border border-[#CBD5E1] bg-white px-3.5 py-2 text-xs font-bold text-[#142B45] focus:outline-none focus:ring-2 focus:ring-[#3659C9]"
                >
                  {assignedSubjects.map((sub) => (
                    <option key={sub.id || sub.code} value={sub.code}>
                      {sub.code} - {sub.name} (Semester {sub.semester || '?'})
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="text-xs font-bold text-[#142B45] block mb-1">
                    Examination Type *
                  </label>
                  <select
                    value={formExamType}
                    onChange={(e) => setFormExamType(e.target.value)}
                    className="w-full rounded-xl border border-[#CBD5E1] bg-white px-3.5 py-2 text-xs font-bold text-[#142B45] focus:outline-none focus:ring-2 focus:ring-[#3659C9]"
                  >
                    {EXAM_TYPE_OPTIONS.map((opt) => (
                      <option key={opt} value={opt}>{opt}</option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="text-xs font-bold text-[#142B45] block mb-1">
                    Semester *
                  </label>
                  <select
                    value={formSemester}
                    onChange={(e) => setFormSemester(Number(e.target.value))}
                    className="w-full rounded-xl border border-[#CBD5E1] bg-white px-3.5 py-2 text-xs font-bold text-[#142B45] focus:outline-none focus:ring-2 focus:ring-[#3659C9]"
                  >
                    {ALL_EIGHT_SEMESTERS.map((semNum) => {
                      const activeCfg = isSemesterActive(semNum);
                      return (
                        <option
                          key={semNum}
                          value={semNum}
                          disabled={!activeCfg}
                        >
                          Semester {semNum}{!activeCfg ? ' (Inactive)' : ''}
                        </option>
                      );
                    })}
                  </select>
                </div>

                <div>
                  <label className="text-xs font-bold text-[#142B45] block mb-1">
                    Academic Year *
                  </label>
                  <select
                    value={formAcademicYear}
                    onChange={(e) => setFormAcademicYear(e.target.value)}
                    className="w-full rounded-xl border border-[#CBD5E1] bg-white px-3.5 py-2 text-xs font-bold text-[#142B45] focus:outline-none focus:ring-2 focus:ring-[#3659C9]"
                  >
                    <option value="2026-2027">2026-2027</option>
                    <option value="2025-26">2025-26</option>
                    <option value="2024-25">2024-25</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="text-xs font-bold text-[#142B45] block mb-1">
                  Session Title (Optional)
                </label>
                <input
                  type="text"
                  placeholder="e.g. CIE 1 - Oct 2025 Theory Evaluation"
                  value={formTitle}
                  onChange={(e) => setFormTitle(e.target.value)}
                  className="w-full rounded-xl border border-[#CBD5E1] bg-white px-3.5 py-2 text-xs text-[#142B45] focus:outline-none focus:ring-2 focus:ring-[#3659C9]"
                />
              </div>

              <div className="pt-2 border-t border-slate-100 flex items-center justify-end gap-3">
                <button
                  type="button"
                  onClick={() => setNewSessionModalOpen(false)}
                  className="rounded-xl border border-[#CBD5E1] px-4 py-2 text-xs font-bold text-[#697586] hover:bg-slate-50 transition cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingSession}
                  className="inline-flex items-center gap-2 rounded-xl bg-[#3659C9] px-5 py-2 text-xs font-bold text-white shadow-xs hover:bg-[#2e4ea8] transition disabled:opacity-50 cursor-pointer"
                >
                  {savingSession ? 'Creating...' : 'Create Session'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ============================================================ */}
      {/* MODAL: ADD TYPED REFERENCE NOTE */}
      {/* ============================================================ */}
      {textNoteModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-xs p-4">
          <div className="w-full max-w-xl rounded-3xl border border-[#E5EAF0] bg-white p-6 shadow-2xl space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div className="flex items-center gap-2">
                <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-purple-100 text-purple-700 font-bold">
                  <FileText className="h-4 w-4" />
                </div>
                <div>
                  <h3 className="font-display text-base font-bold text-[#142B45]">
                    Add Typed Reference Note / Answer Key
                  </h3>
                  <p className="text-[11px] text-[#697586]">
                    Provide model answers, derivations, step solutions, or unit summaries.
                  </p>
                </div>
              </div>
              <button
                onClick={() => setTextNoteModalOpen(false)}
                className="text-slate-400 hover:text-slate-600 transition p-1"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handleSaveTypedReferenceNote} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="sm:col-span-2">
                  <label className="text-xs font-bold text-[#142B45] block mb-1">
                    Reference Note Title *
                  </label>
                  <input
                    type="text"
                    required
                    placeholder="e.g. Unit 1: Process Scheduling Model Answers"
                    value={textNoteForm.title}
                    onChange={(e) => setTextNoteForm((prev) => ({ ...prev, title: e.target.value }))}
                    className="w-full rounded-xl border border-[#CBD5E1] bg-white px-3.5 py-2 text-xs font-medium text-[#142B45] focus:outline-none focus:ring-2 focus:ring-[#3659C9]"
                  />
                </div>

                <div>
                  <label className="text-xs font-bold text-[#142B45] block mb-1">
                    Applicable Unit
                  </label>
                  <select
                    value={textNoteForm.unitTag}
                    onChange={(e) => setTextNoteForm((prev) => ({ ...prev, unitTag: e.target.value }))}
                    className="w-full rounded-xl border border-[#CBD5E1] bg-white px-3 py-2 text-xs font-bold text-[#142B45] focus:outline-none focus:ring-2 focus:ring-[#3659C9]"
                  >
                    <option value="All Units">All Units</option>
                    <option value="Unit 1">Unit 1</option>
                    <option value="Unit 2">Unit 2</option>
                    <option value="Unit 3">Unit 3</option>
                    <option value="Unit 4">Unit 4</option>
                    <option value="Unit 5">Unit 5</option>
                    <option value="General">General</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="text-xs font-bold text-[#142B45] block mb-1">
                  Note Content / Model Answers / Key Formulas *
                </label>
                <textarea
                  required
                  rows={8}
                  value={textNoteForm.content}
                  onChange={(e) => setTextNoteForm((prev) => ({ ...prev, content: e.target.value }))}
                  placeholder={`Enter reference answer points or key steps:\n\nQ1(a) Model Solution:\n- Definition: ...\n- Formula: ...\n- Key points: 1) ... 2) ...\n- Expected diagram labels: ...`}
                  className="w-full rounded-xl border border-[#CBD5E1] p-3 text-xs font-mono text-[#142B45] focus:outline-none focus:ring-2 focus:ring-[#3659C9] leading-relaxed"
                />
                <p className="text-[10px] text-slate-400 mt-1">
                  Tip: AI evaluates student scripts semantically against these reference notes. You can add multiple notes for different units or questions.
                </p>
              </div>

              <div className="pt-2 border-t border-slate-100 flex items-center justify-end gap-3">
                <button
                  type="button"
                  onClick={() => setTextNoteModalOpen(false)}
                  className="rounded-xl border border-[#CBD5E1] px-4 py-2 text-xs font-bold text-[#697586] hover:bg-slate-50 transition cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="inline-flex items-center gap-2 rounded-xl bg-[#3659C9] px-5 py-2 text-xs font-bold text-white shadow-xs hover:bg-[#2e4ea8] transition cursor-pointer"
                >
                  <CheckCircle2 className="h-4 w-4" />
                  <span>Save Reference Note</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ============================================================ */}
      {/* MODAL: VIEW / PREVIEW REFERENCE NOTE */}
      {/* ============================================================ */}
      {previewRefModalItem && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-xs p-4">
          <div className="w-full max-w-2xl rounded-3xl border border-[#E5EAF0] bg-white p-6 shadow-2xl space-y-4 max-h-[85vh] flex flex-col">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3 shrink-0">
              <div className="flex items-center gap-2.5">
                <span
                  className={`rounded-md px-2 py-0.5 text-[10px] font-black uppercase ${
                    previewRefModalItem.type === 'note'
                      ? 'bg-purple-100 text-purple-700'
                      : previewRefModalItem.type === 'pdf'
                      ? 'bg-rose-100 text-rose-700'
                      : 'bg-blue-100 text-blue-700'
                  }`}
                >
                  {previewRefModalItem.type === 'note' ? 'TYPED NOTE' : previewRefModalItem.type?.toUpperCase()}
                </span>
                <div>
                  <h3 className="font-display text-sm font-bold text-[#142B45] truncate">
                    {previewRefModalItem.noteTitle || previewRefModalItem.name}
                  </h3>
                  <p className="text-[10px] text-[#697586]">
                    {previewRefModalItem.unitTag && `${previewRefModalItem.unitTag} · `}
                    {(previewRefModalItem.size / 1024).toFixed(1)} KB · Uploaded {new Date(previewRefModalItem.uploadDate).toLocaleDateString()}
                  </p>
                </div>
              </div>

              <button
                onClick={() => setPreviewRefModalItem(null)}
                className="text-slate-400 hover:text-slate-600 transition p-1"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto space-y-3 pr-1">
              {previewRefModalItem.type === 'image' && previewRefModalItem.base64Data ? (
                <div className="flex justify-center bg-slate-100 rounded-2xl p-4">
                  <img
                    src={`data:${previewRefModalItem.mimeType || 'image/jpeg'};base64,${previewRefModalItem.base64Data}`}
                    alt={previewRefModalItem.name}
                    className="max-h-[500px] object-contain rounded-xl"
                  />
                </div>
              ) : (previewRefModalItem.noteContent || previewRefModalItem.extractedText) ? (
                <div className="rounded-2xl border border-slate-200 bg-slate-50 p-4">
                  <div className="flex items-center justify-between mb-2">
                    <span className="text-[10px] font-bold text-slate-500 uppercase tracking-wider">
                      Reference Note Content ({(previewRefModalItem.noteContent || previewRefModalItem.extractedText || '').length} chars)
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        navigator.clipboard.writeText(previewRefModalItem.noteContent || previewRefModalItem.extractedText || '');
                        showToast('Reference note content copied to clipboard!', 'info');
                      }}
                      className="text-[11px] font-bold text-[#3659C9] hover:underline cursor-pointer"
                    >
                      Copy Text
                    </button>
                  </div>
                  <pre className="text-xs text-[#142B45] whitespace-pre-wrap font-mono leading-relaxed bg-white p-3.5 rounded-xl border border-slate-200">
                    {previewRefModalItem.noteContent || previewRefModalItem.extractedText}
                  </pre>
                </div>
              ) : (
                <div className="py-12 text-center text-xs text-slate-500 bg-slate-50 rounded-2xl border border-dashed border-slate-200 p-6">
                  <FileText className="h-8 w-8 mx-auto text-slate-300 mb-2" />
                  <p className="font-semibold text-slate-700">Document Uploaded for AI Evaluation</p>
                  <p className="text-[11px] text-slate-500 mt-1">
                    {previewRefModalItem.summary || 'Binary reference document uploaded and available to the AI multimodal evaluation engine.'}
                  </p>
                </div>
              )}
            </div>

            <div className="pt-2 border-t border-slate-100 flex items-center justify-end shrink-0">
              <button
                type="button"
                onClick={() => setPreviewRefModalItem(null)}
                className="rounded-xl border border-[#CBD5E1] px-4 py-2 text-xs font-bold text-[#142B45] hover:bg-slate-50 transition cursor-pointer"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ============================================================ */}
      {/* MODAL: CONFIRM DELETE UPLOADED ANSWER SCRIPT */}
      {/* ============================================================ */}
      {deleteConfirmScript && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-xs p-4">
          <div className="w-full max-w-md rounded-3xl border border-rose-100 bg-white p-6 shadow-2xl space-y-4">
            <div className="flex items-start gap-3.5">
              <div className="rounded-2xl bg-rose-50 p-3 text-rose-600 shrink-0 border border-rose-200">
                <Trash2 className="h-6 w-6" />
              </div>
              <div className="space-y-1">
                <h3 className="font-display text-base font-bold text-[#142B45]">
                  Delete Uploaded Answer Script
                </h3>
                <p className="text-xs text-[#697586]">
                  Are you sure you want to delete the uploaded answer script for this student?
                </p>
              </div>
            </div>

            <div className="rounded-2xl bg-slate-50 border border-slate-200/80 p-4 space-y-2 text-xs">
              <div className="flex justify-between py-1 border-b border-slate-200/60">
                <span className="font-semibold text-slate-500">Student Name:</span>
                <span className="font-bold text-[#142B45]">
                  {deleteConfirmScript.student.name || deleteConfirmScript.script.studentName}
                </span>
              </div>
              <div className="flex justify-between py-1 border-b border-slate-200/60">
                <span className="font-semibold text-slate-500">University Seat No (USN):</span>
                <span className="font-mono font-bold text-[#3659C9]">
                  {deleteConfirmScript.student.usn || deleteConfirmScript.script.studentUsn}
                </span>
              </div>
              <div className="flex justify-between py-1 border-b border-slate-200/60">
                <span className="font-semibold text-slate-500">Uploaded Pages:</span>
                <span className="font-semibold text-slate-700">
                  {deleteConfirmScript.script.scriptFiles?.length || 0} page(s)
                </span>
              </div>
              <div className="flex justify-between py-1">
                <span className="font-semibold text-slate-500">Current Status:</span>
                <span className="font-bold text-amber-700">
                  {deleteConfirmScript.script.status || 'Uploaded'}
                </span>
              </div>
            </div>

            <p className="text-[11px] text-slate-600 leading-relaxed bg-amber-50/80 border border-amber-200 rounded-xl p-3 text-amber-900">
              <strong>Notice:</strong> This action deletes only the selected student's uploaded answer script and reset their upload status to <strong>Not Uploaded</strong>. The student's course enrollment and USN records remain untouched, and you will be able to upload a fresh answer script immediately.
            </p>

            <div className="pt-2 border-t border-slate-100 flex items-center justify-end gap-3">
              <button
                type="button"
                onClick={() => setDeleteConfirmScript(null)}
                disabled={isDeletingScript}
                className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-bold text-slate-600 hover:bg-slate-50 transition cursor-pointer disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleConfirmDeleteScript}
                disabled={isDeletingScript}
                className="inline-flex items-center gap-2 rounded-xl bg-rose-600 px-4 py-2 text-xs font-bold text-white shadow-xs hover:bg-rose-700 transition cursor-pointer disabled:opacity-50"
              >
                {isDeletingScript ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    <span>Deleting Script...</span>
                  </>
                ) : (
                  <>
                    <Trash2 className="h-4 w-4" />
                    <span>Confirm & Delete</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}

    </div>
  );
}
