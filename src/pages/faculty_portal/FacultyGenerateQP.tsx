import React, { useState, useEffect, useMemo } from 'react';
import {
  useAuth,
  isSubjectAssignedToFaculty,
} from '../../context/AuthContext';
import { useNavigate } from 'react-router-dom';
import {
  collection,
  query,
  where,
  getDocs,
  doc,
  setDoc,
  getDoc,
  serverTimestamp,
} from 'firebase/firestore';
import { db } from '../../lib/firebase';
import {
  Sparkles,
  FileText,
  History,
  Save,
  CheckCircle2,
  AlertCircle,
  Loader2,
  Plus,
  Trash2,
  Download,
  Settings2,
  RefreshCw,
  Database,
  ShieldAlert,
  Eye,
  Edit3,
  Layers,
  ShieldCheck,
  ArrowLeftRight,
  Undo2,
  X,
  SlidersHorizontal,
  ArrowUpDown,
  RotateCcw,
} from 'lucide-react';
import { getDepartmentName } from '../../lib/departments';
import {
  ExamTypeKey,
  EXAM_TYPES_ORDER,
  BLL_LEVELS,
  BloomLevelLabel,
  DIFFICULTY_OPTIONS,
  DifficultyOption,
  PaperSetName,
  PAPER_SETS,
  ExamPatternConfig,
  DEFAULT_EXAM_PATTERNS,
  SINGLE_UNIT_20_PRESETS,
  DUAL_UNIT_10_10_PRESETS,
  SubQuestionItem,
  QuestionPaperSetData,
  SyllabusUnitItem,
  CourseOutcomeItem,
  ProgramOutcomeItem,
  StructuredSyllabusRecord,
  validateQuestionPaperSet,
  evaluateAllSetsSimilarity,
  inferBloomLevelFromQuestionText,
  recommendMarksForQuestion,
  computeQuestionPairSimilarity,
  normalizeBloomLabel,
  DIFFICULTY_BLOOM_UI_DETAILS,
  getAllowedBloomLevelsForDifficulty,
  getDifficultyForBloomLevel,
  isBloomLevelAllowedForDifficulty,
} from '../../lib/qpPatterns';
import {
  extractStructuredSyllabusFromSource,
  SyllabusExtractionDiagnostics,
  getStructuredSyllabusFromDoc,
} from '../../lib/syllabusParser';
import {
  QuestionSubSplitConfig,
  buildDefaultSubSplitsForPattern,
  generateQuestionPaperSets,
  ensureSemanticDifferenceTarget,
  resolveCOForUnit,
  resolvePOForUnitAndCO,
  extractSyllabusTopicsFromUnit,
  assignSubquestionDifficulty,
  enforceDifficultyAndBloomCompliance,
} from '../../lib/qpGeneratorEngine';
import {
  exportSingleSetToPdf,
  exportAllSetsToPdf,
  QuestionPaperMetadata,
} from '../../lib/qpPdfExport';
import {
  buildSyllabusPracticalQuestion,
  normalizeAndValidatePracticalSubQuestion,
} from '../../lib/qpPracticalGenerator';
import { OfficialQuestionPaperView } from '../../components/qp/OfficialQuestionPaperView';

export default function FacultyGenerateQP() {
  const { user, facultyProfile, adminProfile } = useAuth();
  const effectiveFacultyUid = facultyProfile?.uid || user?.uid || '';
  const navigate = useNavigate();

  // Assigned Subjects & Subject Reference Data
  const [assignedSubjects, setAssignedSubjects] = useState<any[]>([]);
  const [selectedSubjectCode, setSelectedSubjectCode] = useState('');
  const [syllabusDoc, setSyllabusDoc] = useState<any | null>(null);
  const [structuredSyllabus, setStructuredSyllabus] = useState<StructuredSyllabusRecord | null>(null);
  const [previousPapersCount, setPreviousPapersCount] = useState<number>(0);
  const [loadingSubjectData, setLoadingSubjectData] = useState(false);

  // Custom Exam Patterns for SEE / Supplementary (if configured by user)
  const [customExamPatterns, setCustomExamPatterns] = useState<Partial<Record<ExamTypeKey, ExamPatternConfig>>>({});

  // Generator Configuration State
  const [examType, setExamType] = useState<ExamTypeKey>('CIE 1');
  const [difficultyOption, setDifficultyOption] = useState<DifficultyOption>('Mixed');
  const [durationText, setDurationText] = useState<string>('1.5 Hours (90 Mins)');
  const [examDate, setExamDate] = useState<string>('');
  const [academicYear, setAcademicYear] = useState<string>('2025-2026');
  const [division, setDivision] = useState<string>('A');

  // Selected Sets Checkbox Selection (Set A, Set B, Set C)
  const [selectedSets, setSelectedSets] = useState<PaperSetName[]>(['Set A', 'Set B', 'Set C']);

  // Subquestion Mark Distribution State for Q1, Q2, Q3 (Proper varied subquestion presets by default)
  const [q1PresetId, setQ1PresetId] = useState<string>('7+6+7');
  const [q1CustomMarks, setQ1CustomMarks] = useState<string>('7+6+7');
  const [q2PresetId, setQ2PresetId] = useState<string>('6+6+8');
  const [q2CustomMarks, setQ2CustomMarks] = useState<string>('6+6+8');
  const [q3PresetId, setQ3PresetId] = useState<string>('5+5_5+5');
  const [q3CustomUnitAMarks, setQ3CustomUnitAMarks] = useState<string>('5+5');
  const [q3CustomUnitBMarks, setQ3CustomUnitBMarks] = useState<string>('5+5');

  // Subquestion Mark Distribution State for SEE & Supplementary (Q1–Q8 across Units 1–4, 20M each)
  const [seePresets, setSeePresets] = useState<Record<number, string>>({
    1: '10+10',
    2: '10+5+5',
    3: '8+6+6',
    4: '7+7+6',
    5: '10+5+5',
    6: '4+4+6+6',
    7: '7+7+6',
    8: '5+5+5+5',
  });
  const [seeCustomMarks, setSeeCustomMarks] = useState<Record<number, string>>({
    1: '10+10',
    2: '10+5+5',
    3: '8+6+6',
    4: '7+7+6',
    5: '10+5+5',
    6: '4+4+6+6',
    7: '7+7+6',
    8: '5+5+5+5',
  });

  // Generated Sets (Set A, Set B, Set C)
  const [generatedSets, setGeneratedSets] = useState<QuestionPaperSetData[]>([]);
  const [activeSetTab, setActiveSetTab] = useState<PaperSetName>('Set A');
  const [viewMode, setViewMode] = useState<'SPLIT' | 'EDITOR' | 'PREVIEW'>('SPLIT');
  const [isGenerating, setIsGenerating] = useState(false);
  const [generationCount, setGenerationCount] = useState(0);

  // Post-Generation Actions: Save vs Approve & Question Bank Consent State
  const [saving, setSaving] = useState(false);
  const [approving, setApproving] = useState(false);
  const [savedPaperId, setSavedPaperId] = useState<string | null>(null);
  const [qbConsentChoice, setQbConsentChoice] = useState<'PENDING' | 'YES' | 'NO'>('PENDING');
  const [addingToQb, setAddingToQb] = useState(false);
  const [qbAddedCount, setQbAddedCount] = useState<number | null>(null);

  // AI Mark Suggestion Cache per subquestion
  const [markSuggestions, setMarkSuggestions] = useState<
    Record<string, { marks: number; explanation: string; bloom: BloomLevelLabel }>
  >({});
  const [suggestingMarksFor, setSuggestingMarksFor] = useState<Record<string, boolean>>({});

  // Alerts
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  // Direct Editing & GenAI Question Adaptation State
  const [editingSubId, setEditingSubId] = useState<string | null>(null);
  const [inlineEditingSubId, setInlineEditingSubId] = useState<string | null>(null);
  const [historyStack, setHistoryStack] = useState<QuestionPaperSetData[][]>([]);
  const [aiAdaptationProposals, setAiAdaptationProposals] = useState<
    Record<
      string,
      {
        originalText: string;
        originalMarks: number;
        newMarks: number;
        revisedQuestion: string;
        suggestedBloom: BloomLevelLabel;
        rationale: string;
        loading: boolean;
      }
    >
  >({});

  // Automatic Redistribution Proposal State (Ensures strictly 20M and unit splits)
  const [redistributionProposal, setRedistributionProposal] = useState<{
    questionNo: number;
    triggerSubId: string;
    triggerNewMarks: number;
    triggerOldMarks: number;
    changes: Array<{
      subId: string;
      subLabel: string;
      oldMarks: number;
      newMarks: number;
      unitNumber: number;
      isTrigger: boolean;
    }>;
    possible: boolean;
    reason?: string;
    targetTotal: number;
    resultingTotal: number;
  } | null>(null);

  // Multi-Question AI Adaptation Review State
  const [multiAdaptationReview, setMultiAdaptationReview] = useState<{
    questionNo: number;
    questionNos?: number[];
    isSwapFlow?: boolean;
    swapSummary?: string;
    setName: string;
    triggerSubId: string;
    previousMarksMap: Record<string, number>;
    isAddSubQuestionFlow?: boolean;
    addedSubId?: string;
    previousSubQuestionsSnapshot?: SubQuestionItem[];
    items: Array<{
      subId: string;
      subLabel: string;
      questionNo?: number;
      oldMarks: number;
      newMarks: number;
      unitNumber: number;
      isTrigger: boolean;
      isNewSubQuestion?: boolean;
      courseOutcome?: string;
      programOutcome?: string;
      difficulty?: 'Easy' | 'Medium' | 'Hard';
      originalText: string;
      revisedText: string;
      originalBloom: string;
      suggestedBloom: BloomLevelLabel;
      rationale: string;
      applied: boolean;
      loading: boolean;
    }>;
  } | null>(null);

  // Question Swap State
  const [showSwapModal, setShowSwapModal] = useState(false);
  const [swapMode, setSwapMode] = useState<'SUBQUESTION' | 'FULL_QUESTION'>('SUBQUESTION');
  const [swapTargetAId, setSwapTargetAId] = useState<string | null>(null);
  const [swapTargetBId, setSwapTargetBId] = useState<string | null>(null);
  const [swapFullQNoA, setSwapFullQNoA] = useState<number>(1);
  const [swapFullQNoB, setSwapFullQNoB] = useState<number>(2);
  const [swapRedistributionMode, setSwapRedistributionMode] = useState<
    'AUTO_REDISTRIBUTE' | 'MATCH_SLOT' | 'MANUAL'
  >('AUTO_REDISTRIBUTE');
  const [swapManualMarksMap, setSwapManualMarksMap] = useState<Record<string, number>>({});
  const [recommendingDistQNo, setRecommendingDistQNo] = useState<number | null>(null);

  // Syllabus / CO / PO Inline Configuration Modal
  const [showSyllabusConfigModal, setShowSyllabusConfigModal] = useState(false);
  const [editUnits, setEditUnits] = useState<SyllabusUnitItem[]>([
    { unitNumber: 1, title: '', hours: '', topics: '' },
    { unitNumber: 2, title: '', hours: '', topics: '' },
    { unitNumber: 3, title: '', hours: '', topics: '' },
    { unitNumber: 4, title: '', hours: '', topics: '' },
  ]);
  const [editCOs, setEditCOs] = useState<CourseOutcomeItem[]>([
    { code: 'CO1', description: '', mappedUnits: [] },
    { code: 'CO2', description: '', mappedUnits: [] },
    { code: 'CO3', description: '', mappedUnits: [] },
    { code: 'CO4', description: '', mappedUnits: [] },
  ]);
  const [editPOs, setEditPOs] = useState<ProgramOutcomeItem[]>([]);
  const [savingSyllabusConfig, setSavingSyllabusConfig] = useState(false);
  const [extractingPdf, setExtractingPdf] = useState(false);
  const [extractionDiagnostics, setExtractionDiagnostics] =
    useState<SyllabusExtractionDiagnostics | null>(null);

  // SEE / Supplementary Pattern Configuration Modal
  const [showPatternConfigModal, setShowPatternConfigModal] = useState(false);
  const [patMaxMarks, setPatMaxMarks] = useState<string>('');
  const [patDuration, setPatDuration] = useState<string>('');
  const [patInstruction, setPatInstruction] = useState<string>('');
  const [patRequiredUnits, setPatRequiredUnits] = useState<number[]>([]);
  const [patQuestionSlots, setPatQuestionSlots] = useState<
    Array<{
      questionNo: number;
      unitDividerTitle: string;
      totalMarks: number;
      unitNumber: number;
    }>
  >([]);
  const [savingPatternConfig, setSavingPatternConfig] = useState(false);

  // 1. Load Assigned Subjects
  useEffect(() => {
    async function loadSubjects() {
      if (!user) return;
      try {
        const snap = await getDocs(collection(db, 'subjects'));
        const allSubjects: any[] = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
        const list = allSubjects.filter((sub) =>
          isSubjectAssignedToFaculty(sub, user.uid, facultyProfile, adminProfile)
        );
        setAssignedSubjects(list);
        if (list.length > 0 && !selectedSubjectCode) {
          setSelectedSubjectCode(list[0].code);
        }
      } catch (err) {
        console.error('Error loading assigned subjects:', err);
      }
    }
    loadSubjects();
  }, [user, facultyProfile, adminProfile]);

  // 2. Load Custom Exam Patterns for SEE / Supplementary if previously configured by faculty
  useEffect(() => {
    async function loadCustomPatterns() {
      if (!user) return;
      try {
        const loaded: Partial<Record<ExamTypeKey, ExamPatternConfig>> = {};
        const examTypes: ExamTypeKey[] = ['SEE', 'Supplementary'];
        await Promise.all(
          examTypes.map(async (et) => {
            const docId = `${et.replace(/\s+/g, '_')}_${effectiveFacultyUid}`;
            const snap = await getDoc(doc(db, 'exam_patterns', docId));
            if (snap.exists() && snap.data()?.configured) {
              loaded[et] = snap.data() as ExamPatternConfig;
              return;
            }
            const fallbackId = `${et.replace(/\s+/g, '_')}_${user.uid}`;
            if (fallbackId !== docId) {
              const fbSnap = await getDoc(doc(db, 'exam_patterns', fallbackId));
              if (fbSnap.exists() && fbSnap.data()?.configured) {
                loaded[et] = fbSnap.data() as ExamPatternConfig;
              }
            }
          })
        );
        setCustomExamPatterns(loaded);
      } catch {
        // Ignore if not configured yet
      }
    }
    loadCustomPatterns();
  }, [user, effectiveFacultyUid]);

  const selectedSubjectObj = useMemo(
    () => assignedSubjects.find((s) => s.code === selectedSubjectCode) || null,
    [assignedSubjects, selectedSubjectCode]
  );

  // 3. When Selected Subject Changes, Fetch its Real Syllabus and Previous Papers in Parallel
  useEffect(() => {
    async function loadSubjectData() {
      if (!user || !selectedSubjectCode) return;
      setLoadingSubjectData(true);
      setError(null);
      setGeneratedSets([]);
      setSavedPaperId(null);
      setQbConsentChoice('PENDING');
      setQbAddedCount(null);

      try {
        const sylQ = query(
          collection(db, 'syllabi'),
          where('subjectCode', '==', selectedSubjectCode)
        );
        const paperQ = query(
          collection(db, 'previous_question_papers'),
          where('subjectCode', '==', selectedSubjectCode)
        );

        const [sylSnap, paperSnap] = await Promise.all([
          getDocs(sylQ),
          getDocs(paperQ),
        ]);

        setPreviousPapersCount(paperSnap.size);

        const rawDoc: any = sylSnap.empty ? null : { id: sylSnap.docs[0].id, ...sylSnap.docs[0].data() };
        setSyllabusDoc(rawDoc);

        const subjName =
          assignedSubjects.find((s) => s.code === selectedSubjectCode)?.name || '';
        let struct = getStructuredSyllabusFromDoc(rawDoc, selectedSubjectCode, subjName);

        // If syllabus file exists in Firestore but units/COs were not parsed yet, attempt automatic extraction and persist
        if (
          rawDoc &&
          rawDoc.fileUrl &&
          (!struct || struct.units.length === 0 || struct.courseOutcomes.length === 0)
        ) {
          try {
            const parsed = await extractStructuredSyllabusFromSource({
              fileUrl: rawDoc.fileUrl,
              fileName: rawDoc.fileName || 'syllabus.pdf',
              subjectCode: selectedSubjectCode,
              subjectName: subjName,
            });
            if (parsed.units.length > 0 || parsed.courseOutcomes.length > 0) {
              struct = {
                subjectCode: selectedSubjectCode,
                subjectName: subjName,
                units:
                  struct && struct.units.length > 0 ? struct.units : parsed.units,
                courseOutcomes:
                  struct && struct.courseOutcomes.length > 0
                    ? struct.courseOutcomes
                    : parsed.courseOutcomes,
                programOutcomes:
                  struct && struct.programOutcomes.length > 0
                    ? struct.programOutcomes
                    : parsed.programOutcomes,
              };

              // Persist extracted units and COs back to Firestore in background so future loads are instant
              if (rawDoc.id) {
                setDoc(
                  doc(db, 'syllabi', rawDoc.id),
                  {
                    units: struct.units,
                    courseOutcomes: struct.courseOutcomes,
                    programOutcomes: struct.programOutcomes,
                    updatedAt: serverTimestamp(),
                  },
                  { merge: true }
                ).catch(() => {});
              }
            }
          } catch {
            // Keep existing struct if extraction yields nothing
          }
        }

        setStructuredSyllabus(struct);
      } catch (err) {
        console.warn('Error loading subject syllabus data:', err);
      } finally {
        setLoadingSubjectData(false);
      }
    }
    loadSubjectData();
  }, [user, selectedSubjectCode, assignedSubjects]);

  // Active Pattern for selected ExamType
  const activePattern: ExamPatternConfig = useMemo(() => {
    if (examType === 'SEE' || examType === 'Supplementary') {
      return DEFAULT_EXAM_PATTERNS[examType];
    }
    if (customExamPatterns[examType]?.configured) {
      return customExamPatterns[examType]!;
    }
    return DEFAULT_EXAM_PATTERNS[examType];
  }, [examType, customExamPatterns]);

  // Compute Effective Subquestion Splits from the user's preset/custom choices
  const computedSubSplitsResult = useMemo((): {
    valid: boolean;
    error?: string;
    subSplits: QuestionSubSplitConfig;
  } => {
    if (!activePattern.configured) {
      return {
        valid: false,
        error: activePattern.unconfiguredReason,
        subSplits: {},
      };
    }

    if (examType === 'Compensatory') {
      return {
        valid: true,
        subSplits: buildDefaultSubSplitsForPattern(activePattern),
      };
    }

    const parseMarksString = (str: string): number[] =>
      str
        .split(/[+,;\s]+/)
        .map((s) => Number(s.trim()))
        .filter((n) => Number.isFinite(n) && n > 0);

    // For official SEE / Supplementary patterns (Q1–Q8 across Units 1–4, 20 marks each)
    if (examType === 'SEE' || examType === 'Supplementary') {
      const subSplits: QuestionSubSplitConfig = {};
      for (const slot of activePattern.questionSlots) {
        const qNo = slot.questionNo;
        const unitNo = slot.allowedUnits[0] || Math.ceil(qNo / 2);
        const presetId = seePresets[qNo] || '7+6+7';
        const qMarks =
          presetId === 'CUSTOM'
            ? parseMarksString(seeCustomMarks[qNo] || '')
            : SINGLE_UNIT_20_PRESETS.find((p) => p.id === presetId)?.marks || [10, 10];
        const qSum = qMarks.reduce((a, b) => a + b, 0);
        if (qMarks.length === 0 || qSum !== 20) {
          return {
            valid: false,
            error: `Q${qNo} (Unit ${unitNo}) subquestion marks (${qMarks.join(' + ') || '0'}) must sum to exactly 20 marks (currently ${qSum}).`,
            subSplits: {},
          };
        }
        subSplits[qNo] = qMarks.map((m) => ({ unit: unitNo, marks: m }));
      }
      return {
        valid: true,
        subSplits,
      };
    }

    // For CIE 1, CIE 2, Special CIE 1, Special CIE 2:
    const unitA = activePattern.requiredUnits[0] || 1;
    const unitB = activePattern.requiredUnits[1] || 2;

    // Q1 Marks (Unit A, total 20)
    const q1Marks =
      q1PresetId === 'CUSTOM'
        ? parseMarksString(q1CustomMarks)
        : SINGLE_UNIT_20_PRESETS.find((p) => p.id === q1PresetId)?.marks || [10, 10];
    const q1Sum = q1Marks.reduce((a, b) => a + b, 0);
    if (q1Marks.length === 0 || q1Sum !== 20) {
      return {
        valid: false,
        error: `Q1 subquestion marks (${q1Marks.join(' + ') || '0'}) must sum to exactly 20 marks (currently ${q1Sum}).`,
        subSplits: {},
      };
    }

    // Q2 Marks (Unit B, total 20)
    const q2Marks =
      q2PresetId === 'CUSTOM'
        ? parseMarksString(q2CustomMarks)
        : SINGLE_UNIT_20_PRESETS.find((p) => p.id === q2PresetId)?.marks || [10, 10];
    const q2Sum = q2Marks.reduce((a, b) => a + b, 0);
    if (q2Marks.length === 0 || q2Sum !== 20) {
      return {
        valid: false,
        error: `Q2 subquestion marks (${q2Marks.join(' + ') || '0'}) must sum to exactly 20 marks (currently ${q2Sum}).`,
        subSplits: {},
      };
    }

    // Q3 Marks (10 from Unit A + 10 from Unit B = 20)
    let q3UnitAMarks: number[] = [10];
    let q3UnitBMarks: number[] = [10];
    if (q3PresetId === 'CUSTOM') {
      q3UnitAMarks = parseMarksString(q3CustomUnitAMarks);
      q3UnitBMarks = parseMarksString(q3CustomUnitBMarks);
    } else {
      const preset = DUAL_UNIT_10_10_PRESETS.find((p) => p.id === q3PresetId);
      if (preset) {
        q3UnitAMarks = preset.firstUnitMarks;
        q3UnitBMarks = preset.secondUnitMarks;
      }
    }

    const q3SumA = q3UnitAMarks.reduce((a, b) => a + b, 0);
    const q3SumB = q3UnitBMarks.reduce((a, b) => a + b, 0);
    if (q3UnitAMarks.length === 0 || q3SumA !== 10) {
      return {
        valid: false,
        error: `Q3 Unit ${unitA} subquestion marks must sum to exactly 10 marks (currently ${q3SumA}).`,
        subSplits: {},
      };
    }
    if (q3UnitBMarks.length === 0 || q3SumB !== 10) {
      return {
        valid: false,
        error: `Q3 Unit ${unitB} subquestion marks must sum to exactly 10 marks (currently ${q3SumB}).`,
        subSplits: {},
      };
    }

    const subSplits: QuestionSubSplitConfig = {
      1: q1Marks.map((m) => ({ unit: unitA, marks: m })),
      2: q2Marks.map((m) => ({ unit: unitB, marks: m })),
      3: [
        ...q3UnitAMarks.map((m) => ({ unit: unitA, marks: m })),
        ...q3UnitBMarks.map((m) => ({ unit: unitB, marks: m })),
      ],
    };

    return { valid: true, subSplits };
  }, [
    activePattern,
    examType,
    q1PresetId,
    q1CustomMarks,
    q2PresetId,
    q2CustomMarks,
    q3PresetId,
    q3CustomUnitAMarks,
    q3CustomUnitBMarks,
    seePresets,
    seeCustomMarks,
  ]);

  // Check Syllabus Readiness for the Selected Subject & Active Exam Pattern
  const syllabusReadiness = useMemo(() => {
    const missingItems: string[] = [];
    if (!selectedSubjectObj) {
      missingItems.push('No assigned subject selected.');
      return { ready: false, missingItems };
    }
    if (!activePattern.configured) {
      return { ready: false, missingItems: [activePattern.unconfiguredReason || 'Pattern not configured.'] };
    }
    if (!structuredSyllabus) {
      missingItems.push(`No syllabus record found for ${selectedSubjectCode}.`);
      return { ready: false, missingItems };
    }

    for (const reqUnit of activePattern.requiredUnits) {
      const unitObj = structuredSyllabus.units.find(
        (u) => Number(u.unitNumber) === Number(reqUnit)
      );
      if (!unitObj || (!unitObj.title?.trim() && !unitObj.topics?.trim())) {
        missingItems.push(`Unit ${reqUnit} syllabus title/topics are missing.`);
      }
    }

    if (
      !structuredSyllabus.courseOutcomes ||
      structuredSyllabus.courseOutcomes.length === 0
    ) {
      missingItems.push('Course Outcomes (COs) are not configured for this subject.');
    }

    return {
      ready: missingItems.length === 0,
      missingItems,
    };
  }, [selectedSubjectObj, selectedSubjectCode, activePattern, structuredSyllabus]);

  const hasConfiguredPOs = Boolean(
    structuredSyllabus?.programOutcomes && structuredSyllabus.programOutcomes.length > 0
  );

  // Active Set Object
  const activeSetData: QuestionPaperSetData | null = useMemo(
    () => generatedSets.find((s) => s.setName === activeSetTab) || null,
    [generatedSets, activeSetTab]
  );

  // Live Validation for Active Set and All Sets
  const activeSetValidation = useMemo(() => {
    if (!activeSetData) return null;
    return validateQuestionPaperSet(
      activeSetData,
      activePattern,
      structuredSyllabus,
      difficultyOption
    );
  }, [activeSetData, activePattern, structuredSyllabus, difficultyOption]);

  const allSetsValidation = useMemo(() => {
    if (generatedSets.length === 0) return { allValid: false, errorsBySet: {} as Record<string, string[]> };
    const errorsBySet: Record<string, string[]> = {};
    let allValid = true;
    for (const s of generatedSets) {
      const res = validateQuestionPaperSet(s, activePattern, structuredSyllabus, difficultyOption);
      if (!res.valid) {
        allValid = false;
        errorsBySet[s.setName] = res.errors;
      }
    }
    return { allValid, errorsBySet };
  }, [generatedSets, activePattern, structuredSyllabus, difficultyOption]);

  // Live Semantic Difference & Similarity Report across Set A, Set B, Set C
  const similarityReport = useMemo(() => {
    if (generatedSets.length < 2) return null;
    return evaluateAllSetsSimilarity(generatedSets);
  }, [generatedSets]);

  // Open Inline Syllabus / CO / PO Config Modal
  const handleOpenSyllabusModal = () => {
    setExtractionDiagnostics(null);
    const existingUnits = structuredSyllabus?.units || [];
    setEditUnits(
      [1, 2, 3, 4].map((uNum) => {
        const found = existingUnits.find((u) => Number(u.unitNumber) === uNum);
        return {
          unitNumber: uNum,
          title: found?.title || '',
          hours: found?.hours || '',
          topics: found?.topics || '',
        };
      })
    );

    if (structuredSyllabus?.courseOutcomes && structuredSyllabus.courseOutcomes.length > 0) {
      setEditCOs(structuredSyllabus.courseOutcomes);
    } else {
      setEditCOs([
        { code: 'CO1', description: '', mappedUnits: [] },
        { code: 'CO2', description: '', mappedUnits: [] },
        { code: 'CO3', description: '', mappedUnits: [] },
        { code: 'CO4', description: '', mappedUnits: [] },
      ]);
    }

    setEditPOs(structuredSyllabus?.programOutcomes || []);
    setShowSyllabusConfigModal(true);
  };

  const handleExtractFromUploadedSyllabus = async () => {
    if (!syllabusDoc?.fileUrl) {
      setError('No uploaded syllabus document file found for this subject. Please upload a syllabus PDF in Syllabus Management or enter the real units and COs below.');
      return;
    }
    setExtractingPdf(true);
    setError(null);
    setExtractionDiagnostics(null);
    try {
      const parsed = await extractStructuredSyllabusFromSource({
        fileUrl: syllabusDoc.fileUrl,
        fileName: syllabusDoc.fileName || 'syllabus.pdf',
        subjectCode: selectedSubjectCode,
        subjectName: selectedSubjectObj?.name || '',
      });

      setExtractionDiagnostics(parsed.diagnostics);

      if (parsed.diagnostics.isScannedOrEmptyText && parsed.units.length === 0) {
        setError(
          parsed.diagnostics.warnings[0] ||
            'Could not extract machine-readable text from the uploaded file. Please enter the subject units and COs directly below.'
        );
        return;
      }

      // Populate Unit 1..4 strictly from extracted units; never fill missing units with guessed or old data
      setEditUnits(
        [1, 2, 3, 4].map((uNum) => {
          const found = parsed.units.find((pu) => Number(pu.unitNumber) === uNum);
          return {
            unitNumber: uNum,
            title: found?.title || '',
            hours: found?.hours || '',
            topics: found?.topics || '',
          };
        })
      );

      if (parsed.courseOutcomes.length > 0) {
        setEditCOs(parsed.courseOutcomes);
      } else {
        setEditCOs([
          { code: 'CO1', description: '', mappedUnits: [] },
          { code: 'CO2', description: '', mappedUnits: [] },
          { code: 'CO3', description: '', mappedUnits: [] },
          { code: 'CO4', description: '', mappedUnits: [] },
        ]);
      }

      setEditPOs(parsed.programOutcomes || []);
    } catch (err: any) {
      setError(`Syllabus extraction notice: ${err.message}`);
    } finally {
      setExtractingPdf(false);
    }
  };

  const handleSaveSyllabusModal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !selectedSubjectObj) return;

    setSavingSyllabusConfig(true);
    setError(null);
    setSuccess(null);

    try {
      const cleanUnits = editUnits
        .map((u) => ({
          unitNumber: Number(u.unitNumber),
          title: u.title.trim(),
          ...(u.hours && u.hours.trim() ? { hours: u.hours.trim() } : {}),
          topics: u.topics.trim(),
        }))
        .filter((u) => u.title || u.topics);

      const cleanCOs = editCOs
        .map((c) => ({
          code: c.code.trim().toUpperCase(),
          description: c.description.trim(),
          mappedUnits: Array.isArray(c.mappedUnits)
            ? c.mappedUnits.map(Number).filter((n) => n >= 1 && n <= 4)
            : [],
          mappedPOs: c.mappedPOs || [],
        }))
        .filter((c) => c.code && c.description);

      const cleanPOs = editPOs
        .map((p) => ({
          code: p.code.trim().toUpperCase(),
          description: (p.description || '').trim(),
        }))
        .filter((p) => p.code);

      const docId = syllabusDoc?.id || `${selectedSubjectCode}_${effectiveFacultyUid}`;
      const updatedRecord = {
        id: docId,
        subjectCode: selectedSubjectCode,
        subjectName: selectedSubjectObj.name,
        department: selectedSubjectObj.department || facultyProfile?.department,
        semester: selectedSubjectObj.semester || 1,
        facultyUid: effectiveFacultyUid,
        facultyName: facultyProfile?.fullName || 'Faculty Member',
        units: cleanUnits,
        courseOutcomes: cleanCOs,
        programOutcomes: cleanPOs,
        updatedAt: serverTimestamp(),
      };

      await setDoc(doc(db, 'syllabi', docId), updatedRecord, { merge: true });

      setSyllabusDoc((prev: any) => ({ ...(prev || {}), ...updatedRecord }));
      setStructuredSyllabus({
        subjectCode: selectedSubjectCode,
        subjectName: selectedSubjectObj.name,
        units: cleanUnits,
        courseOutcomes: cleanCOs,
        programOutcomes: cleanPOs,
      });

      setShowSyllabusConfigModal(false);
      setExtractionDiagnostics(null);
      setSuccess(`Saved official syllabus units, COs, and POs for ${selectedSubjectCode}.`);
    } catch (err: any) {
      setError(`Failed to save syllabus configuration: ${err.message}`);
    } finally {
      setSavingSyllabusConfig(false);
    }
  };

  // Open SEE / Supplementary Official Pattern Config Modal
  const handleOpenPatternModal = () => {
    const existing = customExamPatterns[examType];
    if (existing && existing.configured) {
      setPatMaxMarks(String(existing.maxMarks));
      setPatDuration(existing.defaultDurationText || '');
      setPatInstruction(existing.instructionText || '');
      setPatRequiredUnits(existing.requiredUnits || []);
      setPatQuestionSlots(
        existing.questionSlots.map((s) => ({
          questionNo: s.questionNo,
          unitDividerTitle: s.unitDividerTitle,
          totalMarks: s.totalMarks,
          unitNumber: s.allowedUnits[0] || 1,
        }))
      );
    } else {
      // Do NOT guess or pre-fill SEE or Supplementary patterns
      setPatMaxMarks('');
      setPatDuration('');
      setPatInstruction('');
      setPatRequiredUnits([]);
      setPatQuestionSlots([]);
    }
    setShowPatternConfigModal(true);
  };

  const handleSaveCustomPattern = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;

    const maxM = Number(patMaxMarks);
    if (!maxM || maxM <= 0) {
      setError('Please provide a valid positive Maximum Marks value for the official pattern.');
      return;
    }
    if (!patInstruction.trim()) {
      setError('Please provide the official instruction / choice rule line.');
      return;
    }
    if (patRequiredUnits.length === 0) {
      setError('Please select at least one required syllabus unit.');
      return;
    }
    if (patQuestionSlots.length === 0) {
      setError('Please add at least one full question slot to the pattern.');
      return;
    }

    setSavingPatternConfig(true);
    setError(null);

    try {
      const totalPaperM = patQuestionSlots.reduce((acc, s) => acc + Number(s.totalMarks || 0), 0);
      const newPattern: ExamPatternConfig = {
        examType,
        configured: true,
        examTitle:
          examType === 'SEE'
            ? 'Semester End Examination (SEE)'
            : 'Supplementary Examination',
        maxMarks: maxM,
        totalPaperMarks: totalPaperM,
        defaultDurationText: patDuration.trim(),
        requiredUnits: [...patRequiredUnits].sort(),
        answerChoiceCount: patQuestionSlots.length,
        totalFullQuestions: patQuestionSlots.length,
        instructionText: patInstruction.trim(),
        questionSlots: patQuestionSlots.map((s, idx) => ({
          questionNo: idx + 1,
          unitDividerTitle: s.unitDividerTitle.trim() || `UNIT-${s.unitNumber}`,
          totalMarks: Number(s.totalMarks),
          allowedUnits: [Number(s.unitNumber)],
          unitSplits: [{ unit: Number(s.unitNumber), marks: Number(s.totalMarks) }],
        })),
      };

      const docId = `${examType.replace(/\s+/g, '_')}_${effectiveFacultyUid}`;
      await setDoc(doc(db, 'exam_patterns', docId), {
        ...newPattern,
        facultyUid: effectiveFacultyUid,
        updatedAt: serverTimestamp(),
      });

      setCustomExamPatterns((prev) => ({
        ...prev,
        [examType]: newPattern,
      }));
      if (patDuration.trim() && !durationText) {
        setDurationText(patDuration.trim());
      }
      setShowPatternConfigModal(false);
      setSuccess(`Official ${examType} pattern configured and saved.`);
    } catch (err: any) {
      setError(`Failed to save ${examType} pattern: ${err.message}`);
    } finally {
      setSavingPatternConfig(false);
    }
  };

  // Set Selection Checkbox Handler (A only, A+B, A+C, A+B+C)
  const toggleSetSelection = (setName: PaperSetName) => {
    setSelectedSets((prev) => {
      const exists = prev.includes(setName);
      if (exists) {
        if (prev.length === 1) return prev; // Keep at least one
        const updated = prev.filter((s) => s !== setName);
        return updated;
      } else {
        const updated = [...prev, setName].sort((a, b) => a.localeCompare(b)) as PaperSetName[];
        return updated;
      }
    });
  };

  // Generate Only the Selected Question Paper Sets
  const handleGenerateQuestionPapers = async () => {
    setError(null);
    setSuccess(null);

    if (!selectedSubjectObj) {
      setError('Please select an assigned subject first.');
      return;
    }

    if (selectedSets.length === 0) {
      setError('Please select at least one set (e.g. Set A, Set B, or Set C) using the checkboxes.');
      return;
    }

    if (!activePattern.configured) {
      setError(
        activePattern.unconfiguredReason ||
          `Official ${examType} pattern is not configured yet. Please configure the official pattern before generating.`
      );
      return;
    }

    if (!syllabusReadiness.ready || !structuredSyllabus) {
      setError(
        `Cannot generate ${examType} question paper for ${selectedSubjectCode}: ${syllabusReadiness.missingItems.join(
          ' '
        )} Click "Configure Subject Syllabus, Units & COs" to provide the real subject syllabus.`
      );
      return;
    }

    if (!computedSubSplitsResult.valid) {
      setError(
        computedSubSplitsResult.error ||
          'Subquestion mark distribution is invalid. Please ensure all question totals match the official pattern.'
      );
      return;
    }

    setIsGenerating(true);
    setSavedPaperId(null);
    setQbConsentChoice('PENDING');
    setQbAddedCount(null);

    try {
      const nextSeed = generationCount;
      const result = await generateQuestionPaperSets({
        subjectCode: selectedSubjectCode,
        subjectName: selectedSubjectObj.name,
        department: selectedSubjectObj.department || facultyProfile?.department || '',
        semester: Number(selectedSubjectObj.semester || 1),
        syllabus: structuredSyllabus,
        pattern: activePattern,
        difficultyOption,
        subSplits: computedSubSplitsResult.subSplits,
        selectedSets,
        seedOffset: nextSeed,
      });

      setGeneratedSets(result.sets);
      if (result.sets.length > 0) {
        const firstSet = result.sets[0].setName;
        setActiveSetTab(firstSet);
      }
      setGenerationCount((c) => c + 1);
      setSuccess(
        `Generated ${result.sets.map((s) => s.setName).join(', ')} for ${selectedSubjectCode} (${examType}) strictly from the subject's configured syllabus and CO mappings.`
      );
    } catch (err: any) {
      setError(`Generation failed: ${err.message}`);
    } finally {
      setIsGenerating(false);
    }
  };

  // Auto-Revise / Diversify Sets if similarity target is not met
  const handleAutoReviseSimilarity = () => {
    if (!structuredSyllabus || generatedSets.length < 2) return;
    const revised = ensureSemanticDifferenceTarget(
      generatedSets,
      structuredSyllabus,
      activePattern,
      difficultyOption
    );
    setGeneratedSets(revised);
    setSuccess('Revised overlapping questions across selected sets to maximize semantic difference.');
  };

  // Intelligent GenAI Mark Recommendation Handler
  const handleRequestMarkSuggestion = async (sq: SubQuestionItem) => {
    if (!sq.questionText || !sq.questionText.trim()) return;
    setSuggestingMarksFor((prev) => ({ ...prev, [sq.id]: true }));
    try {
      const resp = await fetch('/api/qp/suggest-marks', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          questionText: sq.questionText,
          unitTitle: sq.unitDividerTitle,
        }),
      });
      if (resp.ok) {
        const data = await resp.json();
        if (data?.marks) {
          setMarkSuggestions((prev) => ({
            ...prev,
            [sq.id]: {
              marks: Number(data.marks),
              explanation: data.explanation || 'Recommended based on cognitive demand.',
              bloom: (data.bloomLevel as BloomLevelLabel) || sq.bloomLevel,
            },
          }));
          return;
        }
      }
    } catch {
      // Fallback
    } finally {
      setSuggestingMarksFor((prev) => ({ ...prev, [sq.id]: false }));
    }

    const rec = recommendMarksForQuestion(sq.questionText, sq.marks);
    setMarkSuggestions((prev) => ({
      ...prev,
      [sq.id]: rec,
    }));
  };

  const handleApplySuggestedMarks = (subId: string) => {
    const sug = markSuggestions[subId];
    if (!sug) return;
    updateSubQuestionInActiveSet(subId, (prev) => ({
      ...prev,
      marks: sug.marks,
      bloomLevel: sug.bloom || prev.bloomLevel,
    }));
  };

  // Faculty Editing & History Handlers for Active Set
  const pushHistory = () => {
    setHistoryStack((prev) => [JSON.parse(JSON.stringify(generatedSets)), ...prev.slice(0, 9)]);
  };

  const handleUndo = () => {
    if (historyStack.length === 0) return;
    const [prev, ...rest] = historyStack;
    setGeneratedSets(prev);
    setHistoryStack(rest);
    setSuccess('Undo: Reverted question paper to previous state.');
  };

  const updateSubQuestionInActiveSet = (
    subId: string,
    updater: (sq: SubQuestionItem) => SubQuestionItem
  ) => {
    setGeneratedSets((prev) =>
      prev.map((set) =>
        set.setName === activeSetTab
          ? {
              ...set,
              subQuestions: set.subQuestions.map((sq) =>
                sq.id === subId ? updater(sq) : sq
              ),
            }
          : set
      )
    );
  };

  // Automatic Redistribution to keep strictly 20M per question and preserve unit splits
  const computeAutomaticRedistribution = (
    sq: SubQuestionItem,
    newMarks: number,
    setData: QuestionPaperSetData,
    pattern: ExamPatternConfig
  ) => {
    const qNo = Number(sq.questionNo);
    const slot = pattern.questionSlots.find((s) => s.questionNo === qNo);
    const qQuestions = setData.subQuestions.filter((s) => Number(s.questionNo) === qNo);

    if (!slot || qQuestions.length <= 1) {
      return null;
    }

    const currentTotal = qQuestions.reduce(
      (acc, s) => acc + (s.id === sq.id ? newMarks : Number(s.marks) || 0),
      0
    );

    // If total is already 20, no redistribution needed
    if (currentTotal === slot.totalMarks) {
      return null;
    }

    // Check if slot has unit-specific split (e.g. Q3 with Unit 1 (10M) and Unit 2 (10M))
    const unitSplit = slot.unitSplits.find((u) => u.unit === sq.unitNumber);
    const targetUnitMarks = unitSplit ? unitSplit.marks : slot.totalMarks;

    // Sibling subquestions to adjust
    // If unitSplit is defined, we must balance within that unit so unit-wise split is maintained!
    const eligibleSiblings = unitSplit
      ? qQuestions.filter((s) => s.id !== sq.id && s.unitNumber === sq.unitNumber)
      : qQuestions.filter((s) => s.id !== sq.id);

    if (eligibleSiblings.length === 0) {
      return {
        questionNo: qNo,
        triggerSubId: sq.id,
        triggerNewMarks: newMarks,
        triggerOldMarks: sq.marks,
        changes: [],
        possible: false,
        reason: unitSplit
          ? `Unit ${sq.unitNumber} requires exactly ${targetUnitMarks} marks. No other subquestion exists in Unit ${sq.unitNumber} to absorb the difference.`
          : `Question ${qNo} requires exactly 20 marks. No other subquestion exists to absorb the difference.`,
        targetTotal: slot.totalMarks,
        resultingTotal: currentTotal,
      };
    }

    // Target sum for the eligible siblings
    const requiredSiblingSum = targetUnitMarks - newMarks;
    const minPossibleSiblingSum = eligibleSiblings.length * 1; // Each subquestion must have at least 1 mark

    if (requiredSiblingSum < minPossibleSiblingSum) {
      return {
        questionNo: qNo,
        triggerSubId: sq.id,
        triggerNewMarks: newMarks,
        triggerOldMarks: sq.marks,
        changes: [],
        possible: false,
        reason: `Setting ${sq.subLabel} to ${newMarks}M leaves only ${requiredSiblingSum}M for ${eligibleSiblings.length} remaining subquestion(s). Each subquestion requires at least 1 mark. Please adjust marks manually.`,
        targetTotal: slot.totalMarks,
        resultingTotal: currentTotal,
      };
    }

    // Current sum of eligible siblings
    const currentSiblingSum = eligibleSiblings.reduce((acc, s) => acc + (Number(s.marks) || 0), 0);
    const deltaToAdjust = requiredSiblingSum - currentSiblingSum;

    // Clone sibling marks
    const siblingMarksMap = new Map<string, number>();
    eligibleSiblings.forEach((s) => siblingMarksMap.set(s.id, Number(s.marks) || 1));

    if (deltaToAdjust < 0) {
      // Need to reduce siblings by Math.abs(deltaToAdjust)
      let remainingToDeduct = Math.abs(deltaToAdjust);
      const sorted = [...eligibleSiblings].sort(
        (a, b) => (siblingMarksMap.get(b.id) || 0) - (siblingMarksMap.get(a.id) || 0)
      );

      let safetyCounter = 0;
      while (remainingToDeduct > 0 && safetyCounter < 100) {
        safetyCounter++;
        let madeDeduction = false;
        for (const sib of sorted) {
          const currentM = siblingMarksMap.get(sib.id) || 1;
          if (currentM > 1 && remainingToDeduct > 0) {
            siblingMarksMap.set(sib.id, currentM - 1);
            remainingToDeduct--;
            madeDeduction = true;
          }
        }
        if (!madeDeduction) break;
      }

      if (remainingToDeduct > 0) {
        return {
          questionNo: qNo,
          triggerSubId: sq.id,
          triggerNewMarks: newMarks,
          triggerOldMarks: sq.marks,
          changes: [],
          possible: false,
          reason: `Cannot deduct enough marks from sibling subquestions while preserving minimum 1 mark per question.`,
          targetTotal: slot.totalMarks,
          resultingTotal: currentTotal,
        };
      }
    } else if (deltaToAdjust > 0) {
      // Need to increase siblings by deltaToAdjust
      let remainingToAdd = deltaToAdjust;
      const sorted = [...eligibleSiblings].sort(
        (a, b) => (siblingMarksMap.get(a.id) || 0) - (siblingMarksMap.get(b.id) || 0)
      );

      let safetyCounter = 0;
      while (remainingToAdd > 0 && safetyCounter < 100) {
        safetyCounter++;
        for (const sib of sorted) {
          if (remainingToAdd > 0) {
            const currentM = siblingMarksMap.get(sib.id) || 1;
            siblingMarksMap.set(sib.id, currentM + 1);
            remainingToAdd--;
          }
        }
      }
    }

    // Build proposed changes list
    const changes = [
      {
        subId: sq.id,
        subLabel: sq.subLabel,
        oldMarks: sq.marks,
        newMarks,
        unitNumber: sq.unitNumber,
        isTrigger: true,
      },
    ];

    for (const sib of eligibleSiblings) {
      const updatedM = siblingMarksMap.get(sib.id)!;
      if (updatedM !== sib.marks) {
        changes.push({
          subId: sib.id,
          subLabel: sib.subLabel,
          oldMarks: sib.marks,
          newMarks: updatedM,
          unitNumber: sib.unitNumber,
          isTrigger: false,
        });
      }
    }

    const resultingTotal = qQuestions.reduce((acc, s) => {
      if (s.id === sq.id) return acc + newMarks;
      if (siblingMarksMap.has(s.id)) return acc + siblingMarksMap.get(s.id)!;
      return acc + (Number(s.marks) || 0);
    }, 0);

    return {
      questionNo: qNo,
      triggerSubId: sq.id,
      triggerNewMarks: newMarks,
      triggerOldMarks: sq.marks,
      changes,
      possible: resultingTotal === slot.totalMarks,
      targetTotal: slot.totalMarks,
      resultingTotal,
    };
  };

  // Helper for live validation badge formatting matching required specification
  const formatLiveTotalBadge = (
    qSum: number,
    targetTotal = 20,
    isUnitSplitValid = true
  ) => {
    if (qSum === targetTotal && isUnitSplitValid) {
      return {
        text: 'Total: 20/20 — Valid',
        colorClass: 'bg-emerald-50 text-emerald-800 border-emerald-300',
        isValid: true,
      };
    }
    if (qSum < targetTotal) {
      const rem = targetTotal - qSum;
      return {
        text: `Total: ${qSum}/20 — ${rem} mark${rem === 1 ? '' : 's'} remaining`,
        colorClass: 'bg-amber-50 text-amber-900 border-amber-300',
        isValid: false,
      };
    }
    return {
      text: `Total: ${qSum}/20 — Invalid`,
      colorClass: 'bg-red-50 text-red-700 border-red-300',
      isValid: false,
    };
  };

  // Intelligent Marks Change with Automatic Redistribution and Multi-Question AI Adaptation
  const handleMarksChange = async (sq: SubQuestionItem, newMarks: number) => {
    const validM = Math.max(1, Math.min(20, Math.round(newMarks || 1)));
    const oldM = Number(sq.marks) || 0;
    if (validM === oldM) return;
    if (!activeSetData) return;

    // 1. Compute automatic redistribution proposal
    const proposal = computeAutomaticRedistribution(sq, validM, activeSetData, activePattern);

    if (!proposal) {
      // If no redistribution is needed (e.g. single question or already balanced), update directly
      pushHistory();
      updateSubQuestionInActiveSet(sq.id, (prev) => ({
        ...prev,
        marks: validM,
      }));
      return;
    }

    if (!proposal.possible) {
      setError(
        proposal.reason ||
          `Cannot automatically redistribute marks: Question ${sq.questionNo} must total strictly 20 marks. Please adjust marks manually.`
      );
      return;
    }

    pushHistory();

    // 2. Immediately update ALL affected subquestions' marks so total is strictly 20/20
    const changeMap = new Map<string, number>();
    const prevMarksMap: Record<string, number> = {};
    for (const ch of proposal.changes) {
      changeMap.set(ch.subId, ch.newMarks);
      prevMarksMap[ch.subId] = ch.oldMarks;
    }

    setGeneratedSets((prev) =>
      prev.map((set) => {
        if (set.setName !== activeSetTab) return set;
        const updated = set.subQuestions.map((s) => {
          if (changeMap.has(s.id)) {
            return { ...s, marks: changeMap.get(s.id)! };
          }
          return s;
        });
        return { ...set, subQuestions: updated };
      })
    );

    const changesSummary = proposal.changes
      .map((c) => `${c.subLabel}: ${c.oldMarks}M → ${c.newMarks}M`)
      .join(', ');

    setSuccess(
      `Automatically balanced Question ${proposal.questionNo} to 20/20 Marks (${changesSummary}).`
    );
    setRedistributionProposal(null);

    // 3. Initialize Multi-Question AI Adaptation Review with loading states
    const reviewItems = proposal.changes.map((ch) => {
      const cur = activeSetData.subQuestions.find((s) => s.id === ch.subId);
      return {
        subId: ch.subId,
        subLabel: ch.subLabel,
        oldMarks: ch.oldMarks,
        newMarks: ch.newMarks,
        unitNumber: ch.unitNumber,
        isTrigger: ch.isTrigger,
        originalText: cur?.questionText || '',
        revisedText: '',
        originalBloom: cur?.bloomLevel || 'L2 Understand',
        suggestedBloom: (cur?.bloomLevel as BloomLevelLabel) || 'L2 Understand',
        rationale: 'Adapting cognitive depth and expected answer length for revised marks...',
        loading: true,
        applied: false,
      };
    });

    setMultiAdaptationReview({
      questionNo: proposal.questionNo,
      setName: activeSetTab,
      triggerSubId: sq.id,
      previousMarksMap: prevMarksMap,
      items: reviewItems,
    });

    // 4. Trigger Batch GenAI Question Adaptation
    try {
      const resp = await fetch('/api/qp/adapt-questions-batch', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          subjectName: selectedSubjectObj?.name,
          questions: proposal.changes.map((ch) => {
            const cur = activeSetData.subQuestions.find((s) => s.id === ch.subId);
            return {
              id: ch.subId,
              questionText: cur?.questionText || '',
              currentMarks: ch.oldMarks,
              newMarks: ch.newMarks,
              bloomLevel: cur?.bloomLevel,
              unitTitle: cur?.unitDividerTitle,
            };
          }),
        }),
      });

      if (resp.ok) {
        const data = await resp.json();
        if (Array.isArray(data?.adaptedQuestions) && data.adaptedQuestions.length > 0) {
          const resultMap = new Map<string, { revisedQuestion: string; bloomLevel: string; rationale: string }>(
            data.adaptedQuestions.map((a: any) => [a.id, a])
          );
          setMultiAdaptationReview((prev) => {
            if (!prev || prev.questionNo !== proposal.questionNo) return prev;
            const updatedItems = prev.items.map((it) => {
              const res = resultMap.get(it.subId);
              if (res) {
                return {
                  ...it,
                  revisedText: res.revisedQuestion || it.originalText,
                  suggestedBloom: (res.bloomLevel as BloomLevelLabel) || it.suggestedBloom,
                  rationale: res.rationale || `Adapted depth to match ${it.newMarks} marks.`,
                  loading: false,
                };
              }
              return { ...it, loading: false };
            });
            return { ...prev, items: updatedItems };
          });
          return;
        }
      }
    } catch (err) {
      console.warn('Batch adaptation error:', err);
    }

    // High-quality rubric fallback if offline or request failed
    setMultiAdaptationReview((prev) => {
      if (!prev || prev.questionNo !== proposal.questionNo) return prev;
      const updatedItems = prev.items.map((it) => {
        const core = it.originalText.replace(
          /^(define and state the key principles of|define and briefly state the key features of|define|state|list|explain in detail the architecture, operation, and analysis of|explain in detail|explain the working principle of|explain|describe|derive the complete mathematical formulation for|derive and analyze in detail|derive the mathematical expression for|derive|design and analyze|discuss|formulate)\s+/i,
          ''
        );
        let rev = it.originalText;
        let bll: BloomLevelLabel = 'L2 Understand';
        let rat = `Adapted depth to match ${it.newMarks} marks.`;

        if (it.newMarks <= 3) {
          rev = `Define and briefly state the key features of ${core}.`;
          bll = 'L1 Remember';
          rat = `Condensed question to fundamental definition and brief identification for ${it.newMarks} marks.`;
        } else if (it.newMarks <= 5) {
          rev = `Explain the working principle of ${core} with suitable examples.`;
          bll = 'L2 Understand';
          rat = `Adapted question to conceptual explanation with examples suitable for ${it.newMarks} marks.`;
        } else if (it.newMarks <= 8) {
          rev = `Explain in detail the architecture, operation, and analysis of ${core} with neat schematic diagrams.`;
          bll = 'L3 Apply';
          rat = `Expanded question to require detailed comparative explanation and diagrams for ${it.newMarks} marks.`;
        } else {
          rev = `Derive the complete mathematical formulation for ${core} and analyze its design and performance with neat diagrams.`;
          bll = 'L4 Analyze';
          rat = `Deepened question to comprehensive derivation, design, and analytical problem-solving for ${it.newMarks} marks.`;
        }

        return {
          ...it,
          revisedText: rev,
          suggestedBloom: bll,
          rationale: rat,
          loading: false,
        };
      });
      return { ...prev, items: updatedItems };
    });
  };

  // Actions for Multi-Question Adaptation Review
  const handleApplyAllAdaptedQuestions = () => {
    if (!multiAdaptationReview) return;
    pushHistory();

    const textMap = new Map<string, { text: string; bloom: BloomLevelLabel }>();
    for (const item of multiAdaptationReview.items) {
      if (item.revisedText) {
        textMap.set(item.subId, { text: item.revisedText, bloom: item.suggestedBloom });
      }
    }

    setGeneratedSets((prev) =>
      prev.map((set) => {
        if (set.setName !== multiAdaptationReview.setName) return set;
        const updated = set.subQuestions.map((sq) => {
          if (textMap.has(sq.id)) {
            const entry = textMap.get(sq.id)!;
            return normalizeAndValidatePracticalSubQuestion(
              {
                ...sq,
                questionText: entry.text,
                bloomLevel: entry.bloom,
              },
              sq.questionNo
            );
          }
          return sq;
        });
        return { ...set, subQuestions: updated };
      })
    );

    const qLabel =
      multiAdaptationReview.questionNos && multiAdaptationReview.questionNos.length > 1
        ? `Questions ${multiAdaptationReview.questionNos.join(' & ')}`
        : `Question ${multiAdaptationReview.questionNo}`;

    setSuccess(
      `Confirmed revised question statements and Bloom levels for ${qLabel} (20/20 Marks — Valid).`
    );
    setMultiAdaptationReview(null);
  };

  const handleKeepOriginalWordingFromReview = () => {
    if (!multiAdaptationReview) return;
    const origMap = new Map<string, { text: string; bloom: BloomLevelLabel }>();
    for (const item of multiAdaptationReview.items) {
      if (!item.isNewSubQuestion && item.originalText) {
        origMap.set(item.subId, {
          text: item.originalText,
          bloom: normalizeBloomLabel(item.originalBloom),
        });
      }
    }

    if (origMap.size > 0) {
      setGeneratedSets((prev) =>
        prev.map((set) => {
          if (set.setName !== multiAdaptationReview.setName) return set;
          return {
            ...set,
            subQuestions: set.subQuestions.map((sq) => {
              if (origMap.has(sq.id)) {
                const orig = origMap.get(sq.id)!;
                return {
                  ...sq,
                  questionText: orig.text,
                  bloomLevel: orig.bloom,
                };
              }
              return sq;
            }),
          };
        })
      );
    }

    setMultiAdaptationReview(null);
  };

  const handleApplySingleAdaptedQuestion = (subId: string) => {
    if (!multiAdaptationReview) return;
    const item = multiAdaptationReview.items.find((it) => it.subId === subId);
    if (!item || !item.revisedText) return;

    pushHistory();
    updateSubQuestionInActiveSet(subId, (prev) =>
      normalizeAndValidatePracticalSubQuestion(
        {
          ...prev,
          questionText: item.revisedText,
          bloomLevel: item.suggestedBloom || prev.bloomLevel,
        },
        prev.questionNo
      )
    );

    setMultiAdaptationReview((prev) => {
      if (!prev) return null;
      const updated = prev.items.map((it) => (it.subId === subId ? { ...it, applied: true } : it));
      return { ...prev, items: updated };
    });

    setSuccess(`Applied revised question statement for Subquestion [${item.subLabel}].`);
  };

  const handleUpdateReviewItemText = (subId: string, newText: string) => {
    setMultiAdaptationReview((prev) => {
      if (!prev) return null;
      const updated = prev.items.map((it) => (it.subId === subId ? { ...it, revisedText: newText } : it));
      return { ...prev, items: updated };
    });
  };

  const handleUndoRedistribution = () => {
    if (!multiAdaptationReview) return;
    pushHistory();

    if (multiAdaptationReview.previousSubQuestionsSnapshot) {
      const snapshot = multiAdaptationReview.previousSubQuestionsSnapshot;
      setGeneratedSets((prev) =>
        prev.map((set) => {
          if (set.setName !== multiAdaptationReview.setName) return set;
          return {
            ...set,
            subQuestions: snapshot.map((sq) => ({ ...sq })),
          };
        })
      );
      const qLabel =
        multiAdaptationReview.questionNos && multiAdaptationReview.questionNos.length > 1
          ? `Questions ${multiAdaptationReview.questionNos.join(' & ')}`
          : `Question ${multiAdaptationReview.questionNo}`;
      setSuccess(
        multiAdaptationReview.isSwapFlow
          ? `Reverted question swap and restored ${qLabel} to their previous 20/20 configuration.`
          : `Reverted ${qLabel} to its previous 20/20 distribution.`
      );
      setMultiAdaptationReview(null);
      return;
    }

    const prevMarks = multiAdaptationReview.previousMarksMap;
    setGeneratedSets((prev) =>
      prev.map((set) => {
        if (set.setName !== multiAdaptationReview.setName) return set;
        const updated = set.subQuestions.map((sq) => {
          if (prevMarks[sq.id] !== undefined) {
            return { ...sq, marks: prevMarks[sq.id] };
          }
          return sq;
        });
        return { ...set, subQuestions: updated };
      })
    );

    setSuccess(
      `Reverted marks for Question ${multiAdaptationReview.questionNo} to previous distribution.`
    );
    setMultiAdaptationReview(null);
  };

  const handleApplyRedistributionProposal = () => {
    if (!redistributionProposal || !redistributionProposal.possible) return;
    pushHistory();

    const changeMap = new Map<string, number>();
    for (const ch of redistributionProposal.changes) {
      changeMap.set(ch.subId, ch.newMarks);
    }

    setGeneratedSets((prev) =>
      prev.map((set) => {
        if (set.setName !== activeSetTab) return set;
        const updated = set.subQuestions.map((s) => {
          if (changeMap.has(s.id)) {
            return { ...s, marks: changeMap.get(s.id)! };
          }
          return s;
        });
        return { ...set, subQuestions: updated };
      })
    );

    const summaryStr = redistributionProposal.changes
      .map((c) => `${c.subLabel}: ${c.oldMarks}M→${c.newMarks}M`)
      .join(', ');

    setSuccess(
      `Applied balanced 20-mark distribution to Question ${redistributionProposal.questionNo} (${summaryStr}). Total: 20/20 Marks!`
    );
    setRedistributionProposal(null);
  };

  const handleApplyAiRevision = (subId: string) => {
    const proposal = aiAdaptationProposals[subId];
    if (!proposal || !proposal.revisedQuestion) return;
    pushHistory();
    updateSubQuestionInActiveSet(subId, (prev) => ({
      ...prev,
      questionText: proposal.revisedQuestion,
      bloomLevel: proposal.suggestedBloom || prev.bloomLevel,
    }));
    setAiAdaptationProposals((prev) => {
      const copy = { ...prev };
      delete copy[subId];
      return copy;
    });
    setSuccess(`Applied AI adapted question for ${proposal.newMarks} marks.`);
  };

  const handleDismissAiRevision = (subId: string) => {
    setAiAdaptationProposals((prev) => {
      const copy = { ...prev };
      delete copy[subId];
      return copy;
    });
  };

  // Flexible 20M Combinations Applicator
  const handleApplyCombinationToQuestion = (qNo: number, marksArray: number[]) => {
    if (!activeSetData) return;
    const subList = activeSetData.subQuestions.filter((sq) => Number(sq.questionNo) === qNo);
    if (subList.length === 0) return;

    pushHistory();
    setGeneratedSets((prev) =>
      prev.map((set) => {
        if (set.setName !== activeSetTab) return set;
        let idx = 0;
        const updated = set.subQuestions.map((sq) => {
          if (Number(sq.questionNo) === qNo && idx < marksArray.length) {
            const m = marksArray[idx++];
            return { ...sq, marks: m };
          }
          return sq;
        });
        return { ...set, subQuestions: updated };
      })
    );
    setSuccess(`Applied flexible combination [${marksArray.join(' + ')} = 20M] to Question ${qNo}.`);
  };

  // AI-Assisted Recommendation for 20-Mark Question Distribution
  const handleRecommendDistribution = async (qNo: number) => {
    if (!activeSetData) return;
    const subList = activeSetData.subQuestions.filter((sq) => Number(sq.questionNo) === qNo);
    if (subList.length === 0) return;

    setRecommendingDistQNo(qNo);
    try {
      const resp = await fetch('/api/qp/recommend-distribution', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          subQuestions: subList.map((s) => ({
            id: s.id,
            questionText: s.questionText,
            currentMarks: s.marks,
          })),
          targetTotal: 20,
        }),
      });

      if (resp.ok) {
        const data = await resp.json();
        if (Array.isArray(data?.recommendations)) {
          pushHistory();
          setGeneratedSets((prev) =>
            prev.map((set) => {
              if (set.setName !== activeSetTab) return set;
              const recMap = new Map<string, { marks: number; bloomLevel: string }>();
              for (const r of data.recommendations) {
                recMap.set(r.id, { marks: Number(r.marks), bloomLevel: r.bloomLevel });
              }
              const updated = set.subQuestions.map((sq) => {
                if (recMap.has(sq.id)) {
                  const rec = recMap.get(sq.id)!;
                  return {
                    ...sq,
                    marks: rec.marks,
                    bloomLevel: (rec.bloomLevel as BloomLevelLabel) || sq.bloomLevel,
                  };
                }
                return sq;
              });
              return { ...set, subQuestions: updated };
            })
          );
          setSuccess(data.rationale || `AI recommended 20M distribution applied to Question ${qNo}.`);
          return;
        }
      }
    } catch (err) {
      console.warn('Recommend distribution error:', err);
    } finally {
      setRecommendingDistQNo(null);
    }

    // Default fallbacks
    if (subList.length === 3) {
      handleApplyCombinationToQuestion(qNo, [7, 6, 7]);
    } else if (subList.length === 4) {
      handleApplyCombinationToQuestion(qNo, [5, 5, 5, 5]);
    } else if (subList.length === 2) {
      handleApplyCombinationToQuestion(qNo, [10, 10]);
    }
  };

  // Context-Preserving Question Wording, Bloom's Level & Difficulty Adapter when Marks Change
  const adaptQuestionWordingForMarks = (
    questionText: string,
    oldMarks: number,
    newMarks: number,
    currentBloom: BloomLevelLabel,
    currentDifficulty: 'Easy' | 'Medium' | 'Hard'
  ): {
    revisedText: string;
    bloomLevel: BloomLevelLabel;
    difficulty: 'Easy' | 'Medium' | 'Hard';
    rationale: string;
  } => {
    const cleanOld = Number(oldMarks) || 5;
    const cleanNew = Number(newMarks) || 5;
    if (cleanOld === cleanNew) {
      return {
        revisedText: questionText,
        bloomLevel: currentBloom,
        difficulty: currentDifficulty,
        rationale: `Preserved existing wording and mapping for ${cleanNew} marks.`,
      };
    }

    let text = String(questionText || '')
      .replace(/\s*\(\d+\s*Marks?\)\.?\s*$/i, '')
      .replace(/\s*\[\d+\s*M\]\.?\s*$/i, '')
      .replace(
        /\s*(?:Show all intermediate steps clearly and illustrate with a relevant example or diagram\.|Provide a comprehensive step-by-step derivation\/trace, analyze the performance and complexity, and justify the solution\.|Illustrate the key steps with a suitable example\.|State the core formula\/principle and compute the primary result concisely\.)\s*$/i,
        ''
      )
      .trim();

    const isScenarioOrPractical =
      /^(consider|given|suppose|for the|in a|let|a\s+|an\s+|apply|solve|calculate|compute|determine|find|trace|write|implement|construct|draw)\b/i.test(
        text
      );

    let revised = text;
    let bloomLevel: BloomLevelLabel = currentBloom || 'L2 Understand';
    let difficulty: 'Easy' | 'Medium' | 'Hard' = currentDifficulty || 'Medium';
    let rationale = `Adapted question scope and expected answer length from ${cleanOld}M to ${cleanNew}M.`;

    const bloomRank: Record<BloomLevelLabel, number> = {
      'L1 Remember': 1,
      'L2 Understand': 2,
      'L3 Apply': 3,
      'L4 Analyze': 4,
      'L5 Evaluate': 5,
      'L6 Create': 6,
    };

    if (isScenarioOrPractical) {
      if (cleanNew <= 4) {
        const firstSentenceMatch = text.match(/^([^.]+\.)/);
        const baseSentence = firstSentenceMatch ? firstSentenceMatch[1].trim() : text;
        revised = baseSentence.endsWith('.') ? baseSentence : `${baseSentence}.`;
        bloomLevel = cleanNew <= 3 ? 'L1 Remember' : 'L2 Understand';
        difficulty = 'Easy';
        rationale = `Streamlined problem statement to match ${cleanNew}-mark expected answer length (${bloomLevel}).`;
      } else if (cleanNew <= 6) {
        revised = text.replace(/\s+(?:Also|Additionally|Furthermore),?\s+[^.]+\.?\s*$/i, '').trim();
        if (!revised.endsWith('.')) revised += '.';
        if (cleanNew > cleanOld && !/example|step/i.test(revised)) {
          revised = `${revised.replace(/\.$/, '')}. Illustrate the key steps with a suitable example.`;
        }
        bloomLevel = cleanNew === 5 && bloomRank[currentBloom] < 2 ? 'L2 Understand' : 'L3 Apply';
        difficulty = 'Medium';
        rationale = `Calibrated problem scope and step requirements for ${cleanNew} marks (${bloomLevel}).`;
      } else if (cleanNew <= 8) {
        if (!/step-by-step|diagram|example|trace|illustrate/i.test(text)) {
          revised = `${text.replace(/\.$/, '')}. Show all intermediate steps clearly and illustrate with a relevant example or diagram.`;
        } else {
          revised = text.endsWith('.') ? text : `${text}.`;
        }
        bloomLevel = bloomRank[currentBloom] >= 4 ? currentBloom : 'L3 Apply';
        difficulty = cleanNew >= 8 && currentDifficulty === 'Hard' ? 'Hard' : 'Medium';
        rationale = `Expanded problem expectations with complete step-by-step working for ${cleanNew} marks (${bloomLevel}).`;
      } else {
        if (!/complexity|analyze|performance|justify/i.test(text)) {
          revised = `${text.replace(/\.$/, '')}. Provide a comprehensive step-by-step derivation/trace, analyze the performance and complexity, and justify the solution.`;
        } else {
          revised = text.endsWith('.') ? text : `${text}.`;
        }
        bloomLevel = bloomRank[currentBloom] >= 4 ? currentBloom : 'L4 Analyze';
        difficulty = 'Hard';
        rationale = `Deepened problem scope to include comprehensive derivation, trace, and complexity analysis for ${cleanNew} marks (${bloomLevel}).`;
      }
    } else {
      const coreTopic = text
        .replace(
          /^(define and briefly state the key features of|define and state the fundamental properties of|define and state the key principles of|briefly explain the core principle and key features of|define|state|list|explain in detail the architecture, operation, and practical application of|explain in detail the architecture, operation, and analysis of|explain the working principle and key characteristics of|explain the working principle and key steps of|explain in detail|explain the working principle of|explain|describe|derive the complete mathematical formulation for|derive and analyze in detail|derive the mathematical expression for|derive|design and analyze|discuss|formulate)\s+/i,
          ''
        )
        .replace(/\s+with\s+(?:a\s+)?(?:suitable\s+examples?|neat\s+schematic\s+diagrams?|neat\s+diagrams?)\.?$/i, '')
        .replace(/\.$/, '')
        .trim();

      if (cleanNew <= 3) {
        revised = `Define and state the fundamental properties of ${coreTopic}.`;
        bloomLevel = 'L1 Remember';
        difficulty = 'Easy';
        rationale = `Condensed question to fundamental definition and key properties for ${cleanNew} marks.`;
      } else if (cleanNew === 4) {
        revised = `Briefly explain the core principle and key features of ${coreTopic}.`;
        bloomLevel = 'L2 Understand';
        difficulty = 'Easy';
        rationale = `Focused question on core principle and concise explanation for ${cleanNew} marks.`;
      } else if (cleanNew <= 6) {
        revised = `Apply the working principle and key characteristics of ${coreTopic} with a suitable example.`;
        bloomLevel = 'L3 Apply';
        difficulty = 'Medium';
        rationale = `Adapted question to application and conceptual working with example matching ${cleanNew} marks.`;
      } else if (cleanNew <= 8) {
        revised = `Analyze in detail the architecture, operation, and practical application of ${coreTopic} with neat schematic diagrams.`;
        bloomLevel = 'L4 Analyze';
        difficulty = 'Medium';
        rationale = `Expanded question to detailed analytical examination and schematic illustration for ${cleanNew} marks.`;
      } else {
        revised = `Critically evaluate ${coreTopic} in detail, and justify its mathematical/algorithmic formulation, design trade-offs, and performance criteria with neat diagrams.`;
        bloomLevel = currentBloom === 'L6 Create' ? 'L6 Create' : 'L5 Evaluate';
        difficulty = 'Hard';
        rationale = `Deepened question to comprehensive critical evaluation and formulation for ${cleanNew} marks.`;
      }
    }

    // Strictly enforce the selected difficultyOption's allowed Bloom levels so adaptation never violates Easy/Medium/Hard rules
    if (!isBloomLevelAllowedForDifficulty(bloomLevel, difficultyOption)) {
      const allowed = getAllowedBloomLevelsForDifficulty(difficultyOption);
      bloomLevel = cleanNew >= 7 && allowed.length > 1 ? allowed[1] : allowed[0];
      difficulty = getDifficultyForBloomLevel(bloomLevel);
      if (difficultyOption === 'Easy') {
        revised =
          bloomLevel === 'L1 Remember'
            ? `Define and state the fundamental properties and key terminology of ${text.replace(/\.$/, '')}.`
            : `Explain the core working principle and conceptual significance of ${text.replace(/\.$/, '')}.`;
      } else if (difficultyOption === 'Medium') {
        revised =
          bloomLevel === 'L3 Apply'
            ? `${revised.replace(/^(Define|State|List|Explain|Describe)\b/i, 'Apply and demonstrate')}`
            : `${revised.replace(/^(Define|State|List|Explain|Describe)\b/i, 'Analyze and compare')}`;
      } else if (difficultyOption === 'Hard') {
        revised =
          bloomLevel === 'L5 Evaluate'
            ? `Critically evaluate and justify with formal engineering criteria: ${revised}`
            : `Design and formulate a comprehensive model/solution for: ${revised}`;
      }
    } else {
      difficulty = getDifficultyForBloomLevel(bloomLevel);
    }

    return { revisedText: revised, bloomLevel, difficulty, rationale };
  };

  // Compute balanced marks for a unit group within a full question after a swap
  const computeUnitGroupSwapMarks = (
    unitSubs: SubQuestionItem[],
    incomingSubIds: Set<string>,
    desiredIncomingMarksMap: Map<string, number>,
    replacedSlotMarksMap: Map<string, number>,
    targetBudget: number,
    mode: 'AUTO_REDISTRIBUTE' | 'MATCH_SLOT' | 'MANUAL',
    manualMap: Record<string, number>,
    hasFixedStructure: boolean
  ): { marksById: Map<string, number>; autoPossible: boolean; reason?: string } => {
    const marksById = new Map<string, number>();
    const k = unitSubs.length;
    if (k === 0) {
      return {
        marksById,
        autoPossible: false,
        reason: 'No sub-questions found in unit group.',
      };
    }

    if (mode === 'MANUAL') {
      let sum = 0;
      let allPositive = true;
      for (const s of unitSubs) {
        const m = Math.round(Number(manualMap[s.id] ?? s.marks) || 0);
        if (m < 1) allPositive = false;
        marksById.set(s.id, Math.max(1, m));
        sum += Math.max(1, m);
      }
      return {
        marksById,
        autoPossible: allPositive && sum === targetBudget,
        reason:
          sum !== targetBudget
            ? `Manual marks sum to ${sum}M, but exactly ${targetBudget}M is required.`
            : undefined,
      };
    }

    if (k === 1) {
      marksById.set(unitSubs[0].id, targetBudget);
      return { marksById, autoPossible: true };
    }

    if (mode === 'MATCH_SLOT' || hasFixedStructure) {
      let currentSum = 0;
      for (const s of unitSubs) {
        const slotM = replacedSlotMarksMap.get(s.id) ?? Number(s.marks) ?? 5;
        marksById.set(s.id, slotM);
        currentSum += slotM;
      }
      if (currentSum !== targetBudget) {
        let diff = targetBudget - currentSum;
        const adjustable = unitSubs.filter((s) => !incomingSubIds.has(s.id));
        const pool = adjustable.length > 0 ? adjustable : unitSubs;
        let guard = 0;
        while (diff !== 0 && guard < 100) {
          guard++;
          for (const s of pool) {
            if (diff === 0) break;
            const cur = marksById.get(s.id) || 1;
            if (diff > 0) {
              marksById.set(s.id, cur + 1);
              diff--;
            } else if (cur > 2) {
              marksById.set(s.id, cur - 1);
              diff++;
            }
          }
        }
      }
      const finalSum = Array.from(marksById.values()).reduce((a, b) => a + b, 0);
      return { marksById, autoPossible: finalSum === targetBudget };
    }

    // Default mode: AUTO_REDISTRIBUTE
    // Determine academic min/max mark bounds per subquestion for (targetBudget, k)
    let minMark = 3;
    let maxMark = 10;
    if (targetBudget === 20) {
      if (k === 2) {
        minMark = 6;
        maxMark = 14;
      } else if (k === 3) {
        minMark = 4;
        maxMark = 10;
      } else if (k === 4) {
        minMark = 3;
        maxMark = 8;
      } else if (k === 5) {
        minMark = 3;
        maxMark = 6;
      } else {
        minMark = 2;
        maxMark = 5;
      }
    } else if (targetBudget === 10) {
      if (k === 2) {
        minMark = 4;
        maxMark = 6;
      } else if (k === 3) {
        minMark = 3;
        maxMark = 4;
      } else {
        minMark = 2;
        maxMark = 3;
      }
    } else {
      minMark = Math.max(1, Math.min(3, Math.floor(targetBudget / k)));
      maxMark = Math.max(minMark, targetBudget - (k - 1) * minMark);
    }

    const incomingInGroup = unitSubs.filter((s) => incomingSubIds.has(s.id));
    const siblingsInGroup = unitSubs.filter((s) => !incomingSubIds.has(s.id));

    // If either 0 incoming or all are incoming (e.g. same-question swap or full-question swap)
    if (incomingInGroup.length === 0 || siblingsInGroup.length === 0) {
      let sum = 0;
      for (const s of unitSubs) {
        const m = Math.max(minMark, Math.min(maxMark, Number(s.marks) || 5));
        marksById.set(s.id, m);
        sum += m;
      }
      let diff = targetBudget - sum;
      let guard = 0;
      while (diff !== 0 && guard < 100) {
        guard++;
        const ordered = [...unitSubs].sort((a, b) =>
          diff > 0
            ? (marksById.get(a.id) || 0) - (marksById.get(b.id) || 0)
            : (marksById.get(b.id) || 0) - (marksById.get(a.id) || 0)
        );
        let progressed = false;
        for (const s of ordered) {
          if (diff === 0) break;
          const cur = marksById.get(s.id) || minMark;
          if (diff > 0 && cur < maxMark) {
            marksById.set(s.id, cur + 1);
            diff--;
            progressed = true;
          } else if (diff < 0 && cur > minMark) {
            marksById.set(s.id, cur - 1);
            diff++;
            progressed = true;
          }
        }
        if (!progressed) break;
      }
      const checkSum = Array.from(marksById.values()).reduce((a, b) => a + b, 0);
      return { marksById, autoPossible: checkSum === targetBudget };
    }

    // 1 incoming subquestion and (k - 1) sibling subquestions in this unit group
    const incSub = incomingInGroup[0];
    const desiredM = desiredIncomingMarksMap.get(incSub.id) ?? Number(incSub.marks) ?? 5;
    const sibCount = siblingsInGroup.length;

    const minAllowedInc = Math.max(minMark, targetBudget - sibCount * maxMark);
    const maxAllowedInc = Math.min(maxMark, targetBudget - sibCount * minMark);
    const effectiveIncMarks = Math.max(minAllowedInc, Math.min(maxAllowedInc, desiredM));

    marksById.set(incSub.id, effectiveIncMarks);

    const remBudgetForSibs = targetBudget - effectiveIncMarks;
    let currentSibSum = 0;
    for (const sib of siblingsInGroup) {
      const clamped = Math.max(minMark, Math.min(maxMark, Number(sib.marks) || minMark));
      marksById.set(sib.id, clamped);
      currentSibSum += clamped;
    }

    let delta = remBudgetForSibs - currentSibSum;
    let guard = 0;
    while (delta !== 0 && guard < 120) {
      guard++;
      const sortedSibs = [...siblingsInGroup].sort((a, b) =>
        delta > 0
          ? (marksById.get(a.id) || 0) - (marksById.get(b.id) || 0)
          : (marksById.get(b.id) || 0) - (marksById.get(a.id) || 0)
      );
      let changed = false;
      for (const sib of sortedSibs) {
        if (delta === 0) break;
        const cur = marksById.get(sib.id) || minMark;
        if (delta > 0 && cur < maxMark) {
          marksById.set(sib.id, cur + 1);
          delta--;
          changed = true;
        } else if (delta < 0 && cur > minMark) {
          marksById.set(sib.id, cur - 1);
          delta++;
          changed = true;
        }
      }
      if (!changed) break;
    }

    const finalSum = Array.from(marksById.values()).reduce((a, b) => a + b, 0);
    return {
      marksById,
      autoPossible: finalSum === targetBudget && delta === 0,
      reason:
        finalSum !== targetBudget
          ? `Could not automatically balance Unit ${incSub.unitNumber} to ${targetBudget}M. Please confirm or adjust marks manually.`
          : undefined,
    };
  };

  // Live Validated Swap Plan (Subquestion Swap & Full Question Swap)
  const swapPlan = useMemo(() => {
    if (!activeSetData) return null;

    const originalList = activeSetData.subQuestions;
    const originalById = new Map<string, SubQuestionItem>(
      originalList.map((sq) => [sq.id, sq])
    );

    if (swapMode === 'FULL_QUESTION') {
      if (swapFullQNoA === swapFullQNoB) {
        return {
          valid: false,
          canAutoRedistribute: false,
          errorReason: 'Please select two distinct Full Questions to swap.',
          affectedQuestionNos: [] as number[],
          resequencedSubQuestions: originalList,
          changes: [] as Array<any>,
          questionSummaries: [] as Array<any>,
        };
      }

      const slotA = activePattern.questionSlots.find((s) => s.questionNo === swapFullQNoA);
      const slotB = activePattern.questionSlots.find((s) => s.questionNo === swapFullQNoB);
      const subsA = originalList.filter((s) => Number(s.questionNo) === swapFullQNoA);
      const subsB = originalList.filter((s) => Number(s.questionNo) === swapFullQNoB);

      if (!slotA || !slotB || subsA.length === 0 || subsB.length === 0) {
        return {
          valid: false,
          canAutoRedistribute: false,
          errorReason: 'Selected full question slots have no sub-questions to swap.',
          affectedQuestionNos: [] as number[],
          resequencedSubQuestions: originalList,
          changes: [] as Array<any>,
          questionSummaries: [] as Array<any>,
        };
      }

      const bUnitsValidInA = subsB.every((s) =>
        slotA.allowedUnits.includes(Number(s.unitNumber))
      );
      const aUnitsValidInB = subsA.every((s) =>
        slotB.allowedUnits.includes(Number(s.unitNumber))
      );
      const bSplitsPresentInA = (slotA.unitSplits || []).every((us) =>
        subsB.some((s) => Number(s.unitNumber) === us.unit)
      );
      const aSplitsPresentInB = (slotB.unitSplits || []).every((us) =>
        subsA.some((s) => Number(s.unitNumber) === us.unit)
      );

      if (!bUnitsValidInA || !aUnitsValidInB || !bSplitsPresentInA || !aSplitsPresentInB) {
        return {
          valid: false,
          canAutoRedistribute: false,
          errorReason: `Cannot swap Full Question ${swapFullQNoA} (${slotA.unitDividerTitle}, Units [${slotA.allowedUnits.join(
            ', '
          )}]) with Full Question ${swapFullQNoB} (${slotB.unitDividerTitle}, Units [${slotB.allowedUnits.join(
            ', '
          )}]) because their syllabus unit distributions do not match the ${examType} pattern.`,
          affectedQuestionNos: [swapFullQNoA, swapFullQNoB],
          resequencedSubQuestions: originalList,
          changes: [] as Array<any>,
          questionSummaries: [] as Array<any>,
        };
      }

      // Move subsB into swapFullQNoA and subsA into swapFullQNoB
      const movedList = originalList.map((sq) => {
        if (Number(sq.questionNo) === swapFullQNoA) {
          return {
            ...sq,
            questionNo: swapFullQNoB,
            unitDividerTitle: slotB.unitDividerTitle || sq.unitDividerTitle,
          };
        }
        if (Number(sq.questionNo) === swapFullQNoB) {
          return {
            ...sq,
            questionNo: swapFullQNoA,
            unitDividerTitle: slotA.unitDividerTitle || sq.unitDividerTitle,
          };
        }
        return { ...sq };
      });

      const grouped: Record<number, SubQuestionItem[]> = {};
      for (const sq of movedList) {
        const qn = Number(sq.questionNo);
        if (!grouped[qn]) grouped[qn] = [];
        grouped[qn].push(sq);
      }

      const affectedQuestionNos = [swapFullQNoA, swapFullQNoB].sort((a, b) => a - b);
      const marksMap = new Map<string, number>();
      let allAutoPossible = true;
      let autoFailReason: string | undefined;

      for (const qn of affectedQuestionNos) {
        const slot = activePattern.questionSlots.find((s) => s.questionNo === qn)!;
        const qGroup = grouped[qn] || [];
        const unitGroups =
          slot.unitSplits && slot.unitSplits.length > 1
            ? slot.unitSplits.map((us) => ({
                unit: us.unit,
                targetMarks: us.marks,
                subs: qGroup.filter((s) => Number(s.unitNumber) === us.unit),
              }))
            : [
                {
                  unit: slot.allowedUnits[0] || qGroup[0]?.unitNumber || 1,
                  targetMarks: slot.totalMarks || 20,
                  subs: qGroup,
                },
              ];

        for (const ug of unitGroups) {
          const res = computeUnitGroupSwapMarks(
            ug.subs,
            new Set(),
            new Map(),
            new Map(),
            ug.targetMarks,
            swapRedistributionMode,
            swapManualMarksMap,
            Boolean(slot.fixedSubquestionStructure?.length)
          );
          if (!res.autoPossible) {
            allAutoPossible = false;
            autoFailReason = res.reason;
          }
          res.marksById.forEach((m, id) => marksMap.set(id, m));
        }
      }

      const resequenced: SubQuestionItem[] = [];
      const changes: Array<any> = [];

      for (const qn of Object.keys(grouped).map(Number).sort((a, b) => a - b)) {
        const group = grouped[qn];
        group.forEach((sq, idx) => {
          const newSubLabel = `${qn}${String.fromCharCode(97 + idx)}`;
          const orig = originalById.get(sq.id)!;
          const newMarks = marksMap.get(sq.id) ?? sq.marks;
          const marksChanged = newMarks !== orig.marks;

          const adapted = marksChanged
            ? adaptQuestionWordingForMarks(
                orig.questionText,
                orig.marks,
                newMarks,
                orig.bloomLevel,
                orig.difficulty
              )
            : {
                revisedText: orig.questionText,
                bloomLevel: orig.bloomLevel,
                difficulty: orig.difficulty,
                rationale: 'Preserved existing question statement and mappings.',
              };

          const resolvedCO =
            orig.courseOutcome ||
            (structuredSyllabus ? resolveCOForUnit(sq.unitNumber, structuredSyllabus) : `CO${sq.unitNumber}`);
          const resolvedPO =
            orig.programOutcome !== undefined
              ? orig.programOutcome
              : structuredSyllabus
              ? resolvePOForUnitAndCO(resolvedCO, sq.unitNumber, structuredSyllabus)
              : '';

          const updatedSq = normalizeAndValidatePracticalSubQuestion(
            {
              ...sq,
              subLabel: newSubLabel,
              marks: newMarks,
              questionText: adapted.revisedText,
              bloomLevel: adapted.bloomLevel,
              difficulty: adapted.difficulty,
              courseOutcome: resolvedCO,
              programOutcome: resolvedPO,
            },
            qn
          );

          resequenced.push(updatedSq);

          if (affectedQuestionNos.includes(qn)) {
            changes.push({
              subId: sq.id,
              subLabel: newSubLabel,
              oldLabel: orig.subLabel,
              questionNo: qn,
              unitNumber: sq.unitNumber,
              oldMarks: orig.marks,
              newMarks,
              marksChanged,
              isSwappedItem: true,
              originalText: orig.questionText,
              revisedText: adapted.revisedText,
              originalBloom: orig.bloomLevel,
              suggestedBloom: adapted.bloomLevel,
              difficulty: adapted.difficulty,
              courseOutcome: resolvedCO,
              programOutcome: resolvedPO,
              rationale: adapted.rationale,
            });
          }
        });
      }

      const questionSummaries = affectedQuestionNos.map((qn) => {
        const slot = activePattern.questionSlots.find((s) => s.questionNo === qn);
        const targetTotal = slot?.totalMarks || 20;
        const qItems = resequenced.filter((s) => Number(s.questionNo) === qn);
        const totalMarks = qItems.reduce((acc, s) => acc + (Number(s.marks) || 0), 0);
        const unitBreakdown = (slot?.unitSplits || []).map((us) => {
          const actual = qItems
            .filter((s) => Number(s.unitNumber) === us.unit)
            .reduce((acc, s) => acc + (Number(s.marks) || 0), 0);
          return {
            unit: us.unit,
            actual,
            target: us.marks,
            valid: actual === us.marks,
          };
        });
        const allUnitsValid = unitBreakdown.every((u) => u.valid);
        return {
          questionNo: qn,
          totalMarks,
          targetTotal,
          is20MValid: totalMarks === targetTotal && allUnitsValid,
          unitBreakdown,
          subItems: qItems.map((s) => {
            const orig = originalById.get(s.id);
            const oldM = orig?.marks ?? s.marks;
            return {
              id: s.id,
              subId: s.id,
              subLabel: s.subLabel,
              newSubLabel: s.subLabel,
              oldSubLabel: orig?.subLabel ?? s.subLabel,
              unitNumber: s.unitNumber,
              courseOutcome: s.courseOutcome,
              oldMarks: oldM,
              newMarks: s.marks,
              marksChanged: s.marks !== oldM,
              newBloom: s.bloomLevel,
              newDifficulty: s.difficulty,
              adaptedText: s.questionText,
              isSwapped: true,
            };
          }),
        };
      });

      const allQuestions20MValid = questionSummaries.every((qs) => qs.is20MValid);

      return {
        valid: allQuestions20MValid && allAutoPossible,
        canAutoRedistribute: allAutoPossible,
        errorReason: !allQuestions20MValid || !allAutoPossible ? autoFailReason || 'Every full question must total strictly 20/20 marks.' : null,
        affectedQuestionNos,
        resequencedSubQuestions: resequenced,
        changes,
        questionSummaries,
      };
    }

    // SUBQUESTION SWAP MODE
    if (!swapTargetAId || !swapTargetBId || swapTargetAId === swapTargetBId) {
      return {
        valid: false,
        canAutoRedistribute: false,
        errorReason: 'Please select two distinct subquestions to swap.',
        affectedQuestionNos: [] as number[],
        resequencedSubQuestions: originalList,
        changes: [] as Array<any>,
        questionSummaries: [] as Array<any>,
      };
    }

    const sqA = originalById.get(swapTargetAId);
    const sqB = originalById.get(swapTargetBId);
    if (!sqA || !sqB) {
      return null;
    }

    const qNoA = Number(sqA.questionNo);
    const qNoB = Number(sqB.questionNo);
    const slotA = activePattern.questionSlots.find((s) => s.questionNo === qNoA);
    const slotB = activePattern.questionSlots.find((s) => s.questionNo === qNoB);

    // 1. Validate Unit & Pattern Rules
    if (qNoA === qNoB) {
      if (
        slotA?.fixedSubquestionStructure &&
        slotA.fixedSubquestionStructure.length > 0 &&
        Number(sqA.unitNumber) !== Number(sqB.unitNumber)
      ) {
        return {
          valid: false,
          canAutoRedistribute: false,
          errorReason: `Question ${qNoA} in ${examType} uses a fixed institutional unit sequence (${slotA.fixedSubquestionStructure
            .map((f) => `${f.label}: Unit ${f.unit} (${f.marks}M)`)
            .join(', ')}). Subquestion ${sqA.subLabel} (Unit ${sqA.unitNumber}) and ${sqB.subLabel} (Unit ${sqB.unitNumber}) belong to different units.`,
          affectedQuestionNos: [qNoA],
          resequencedSubQuestions: originalList,
          changes: [] as Array<any>,
          questionSummaries: [] as Array<any>,
        };
      }
    } else {
      const bAllowedInA = slotA ? slotA.allowedUnits.includes(Number(sqB.unitNumber)) : true;
      const aAllowedInB = slotB ? slotB.allowedUnits.includes(Number(sqA.unitNumber)) : true;

      if (!bAllowedInA || !aAllowedInB) {
        return {
          valid: false,
          canAutoRedistribute: false,
          errorReason: `Unit Boundary Constraint: Question ${qNoA} permits Unit(s) [${slotA?.allowedUnits.join(
            ', '
          )}], and Question ${qNoB} permits Unit(s) [${slotB?.allowedUnits.join(
            ', '
          )}]. Swapping ${sqA.subLabel} (Unit ${sqA.unitNumber}) with ${sqB.subLabel} (Unit ${sqB.unitNumber}) violates the ${examType} unit pattern.`,
          affectedQuestionNos: [qNoA, qNoB],
          resequencedSubQuestions: originalList,
          changes: [] as Array<any>,
          questionSummaries: [] as Array<any>,
        };
      }

      // If either slot has multi-unit splits (e.g. CIE Q3 with 10M Unit A + 10M Unit B), cross-question swaps must match the same unit
      const hasMultiSplitA = Boolean(slotA && slotA.unitSplits && slotA.unitSplits.length > 1);
      const hasMultiSplitB = Boolean(slotB && slotB.unitSplits && slotB.unitSplits.length > 1);
      if ((hasMultiSplitA || hasMultiSplitB) && Number(sqA.unitNumber) !== Number(sqB.unitNumber)) {
        return {
          valid: false,
          canAutoRedistribute: false,
          errorReason: `Unit-Split Constraint: Question ${
            hasMultiSplitA ? qNoA : qNoB
          } requires a strict unit-wise mark split (${(
            (hasMultiSplitA ? slotA : slotB)?.unitSplits || []
          )
            .map((u) => `Unit ${u.unit}: ${u.marks}M`)
            .join(' + ')}). Please swap ${sqA.subLabel} (Unit ${sqA.unitNumber}) with another Unit ${sqA.unitNumber} subquestion so unit-wise mark distribution is preserved.`,
          affectedQuestionNos: [qNoA, qNoB],
          resequencedSubQuestions: originalList,
          changes: [] as Array<any>,
          questionSummaries: [] as Array<any>,
        };
      }
    }

    // 2. Exchange positions in the list while preserving each subquestion's unit, CO, PO, and practical attachments
    const listAfterSwap = [...originalList];
    const idxA = listAfterSwap.findIndex((s) => s.id === swapTargetAId);
    const idxB = listAfterSwap.findIndex((s) => s.id === swapTargetBId);
    if (idxA === -1 || idxB === -1) return null;

    listAfterSwap[idxA] = {
      ...sqB,
      questionNo: qNoA,
      unitDividerTitle: slotA?.unitDividerTitle || sqA.unitDividerTitle,
    };
    listAfterSwap[idxB] = {
      ...sqA,
      questionNo: qNoB,
      unitDividerTitle: slotB?.unitDividerTitle || sqB.unitDividerTitle,
    };

    // Map of which slot mark each swapped item replaced
    const replacedSlotMarksMap = new Map<string, number>([
      [sqB.id, Number(sqA.marks) || 5],
      [sqA.id, Number(sqB.marks) || 5],
    ]);
    const desiredIncomingMarksMap = new Map<string, number>([
      [sqB.id, Number(sqB.marks) || 5],
      [sqA.id, Number(sqA.marks) || 5],
    ]);
    const incomingSubIds = new Set<string>([sqA.id, sqB.id]);

    // Group by questionNo
    const grouped: Record<number, SubQuestionItem[]> = {};
    for (const sq of listAfterSwap) {
      const qn = Number(sq.questionNo);
      if (!grouped[qn]) grouped[qn] = [];
      grouped[qn].push(sq);
    }

    const affectedQuestionNos = Array.from(new Set([qNoA, qNoB])).sort((a, b) => a - b);
    const newMarksById = new Map<string, number>();
    let allAutoPossible = true;
    let autoFailReason: string | undefined;

    // 3. Recalculate and redistribute marks for each affected full question so every full question totals strictly 20/20
    for (const qn of affectedQuestionNos) {
      const slot = activePattern.questionSlots.find((s) => s.questionNo === qn);
      const targetTotal = slot?.totalMarks || 20;
      const qSubs = grouped[qn] || [];

      const unitGroups =
        slot?.unitSplits && slot.unitSplits.length > 1
          ? slot.unitSplits.map((us) => ({
              unit: us.unit,
              targetMarks: us.marks,
              subs: qSubs.filter((s) => Number(s.unitNumber) === us.unit),
            }))
          : [
              {
                unit: slot?.allowedUnits[0] || qSubs[0]?.unitNumber || 1,
                targetMarks: targetTotal,
                subs: qSubs,
              },
            ];

      for (const ug of unitGroups) {
        // For same-question swaps in AUTO_REDISTRIBUTE mode where both items are in the same unit group, keep their marks unless out of balance
        const effectiveIncomingSet =
          qNoA === qNoB && swapRedistributionMode === 'AUTO_REDISTRIBUTE'
            ? new Set<string>()
            : incomingSubIds;

        const res = computeUnitGroupSwapMarks(
          ug.subs,
          effectiveIncomingSet,
          desiredIncomingMarksMap,
          replacedSlotMarksMap,
          ug.targetMarks,
          swapRedistributionMode,
          swapManualMarksMap,
          Boolean(slot?.fixedSubquestionStructure?.length)
        );
        if (!res.autoPossible) {
          allAutoPossible = false;
          autoFailReason = res.reason;
        }
        res.marksById.forEach((m, id) => newMarksById.set(id, m));
      }
    }

    // 4. Re-sequence subLabels (1a, 1b, 1c...) and adapt question wording + Bloom/difficulty for any subquestion whose marks changed
    const resequenced: SubQuestionItem[] = [];
    const changes: Array<any> = [];

    for (const qn of Object.keys(grouped).map(Number).sort((a, b) => a - b)) {
      const group = grouped[qn];
      group.forEach((sq, idx) => {
        const newSubLabel = `${qn}${String.fromCharCode(97 + idx)}`;
        const orig = originalById.get(sq.id)!;
        const newMarks = newMarksById.get(sq.id) ?? sq.marks;
        const marksChanged = newMarks !== orig.marks;
        const isSwappedItem = incomingSubIds.has(sq.id);

        const adapted = marksChanged
          ? adaptQuestionWordingForMarks(
              orig.questionText,
              orig.marks,
              newMarks,
              orig.bloomLevel,
              orig.difficulty
            )
          : {
              revisedText: orig.questionText,
              bloomLevel: orig.bloomLevel,
              difficulty: orig.difficulty,
              rationale: 'Preserved existing question statement and mappings.',
            };

        const resolvedCO =
          orig.courseOutcome ||
          (structuredSyllabus ? resolveCOForUnit(sq.unitNumber, structuredSyllabus) : `CO${sq.unitNumber}`);
        const resolvedPO =
          orig.programOutcome !== undefined
            ? orig.programOutcome
            : structuredSyllabus
            ? resolvePOForUnitAndCO(resolvedCO, sq.unitNumber, structuredSyllabus)
            : '';

        const updatedSq = normalizeAndValidatePracticalSubQuestion(
          {
            ...sq,
            subLabel: newSubLabel,
            marks: newMarks,
            questionText: adapted.revisedText,
            bloomLevel: adapted.bloomLevel,
            difficulty: adapted.difficulty,
            courseOutcome: resolvedCO,
            programOutcome: resolvedPO,
          },
          qn
        );

        resequenced.push(updatedSq);

        if (affectedQuestionNos.includes(qn) && (marksChanged || isSwappedItem)) {
          changes.push({
            subId: sq.id,
            subLabel: newSubLabel,
            oldLabel: orig.subLabel,
            questionNo: qn,
            unitNumber: sq.unitNumber,
            oldMarks: orig.marks,
            newMarks,
            marksChanged,
            isSwappedItem,
            originalText: orig.questionText,
            revisedText: adapted.revisedText,
            originalBloom: orig.bloomLevel,
            suggestedBloom: adapted.bloomLevel,
            difficulty: adapted.difficulty,
            courseOutcome: resolvedCO,
            programOutcome: resolvedPO,
            rationale: adapted.rationale,
          });
        }
      });
    }

    // 5. Build per-question 20/20 & unit-split summaries
    const questionSummaries = affectedQuestionNos.map((qn) => {
      const slot = activePattern.questionSlots.find((s) => s.questionNo === qn);
      const targetTotal = slot?.totalMarks || 20;
      const qItems = resequenced.filter((s) => Number(s.questionNo) === qn);
      const totalMarks = qItems.reduce((acc, s) => acc + (Number(s.marks) || 0), 0);
      const unitBreakdown = (slot?.unitSplits || []).map((us) => {
        const actual = qItems
          .filter((s) => Number(s.unitNumber) === us.unit)
          .reduce((acc, s) => acc + (Number(s.marks) || 0), 0);
        return {
          unit: us.unit,
          actual,
          target: us.marks,
          valid: actual === us.marks,
        };
      });
      const allUnitsValid = unitBreakdown.every((u) => u.valid);
      return {
        questionNo: qn,
        totalMarks,
        targetTotal,
        is20MValid: totalMarks === targetTotal && allUnitsValid,
        unitBreakdown,
        subItems: qItems.map((s) => {
          const orig = originalById.get(s.id);
          const oldM = orig?.marks ?? s.marks;
          return {
            id: s.id,
            subId: s.id,
            subLabel: s.subLabel,
            newSubLabel: s.subLabel,
            oldSubLabel: orig?.subLabel ?? s.subLabel,
            unitNumber: s.unitNumber,
            courseOutcome: s.courseOutcome,
            oldMarks: oldM,
            newMarks: s.marks,
            marksChanged: s.marks !== oldM,
            newBloom: s.bloomLevel,
            newDifficulty: s.difficulty,
            adaptedText: s.questionText,
            isSwapped: incomingSubIds.has(s.id),
          };
        }),
      };
    });

    const allQuestions20MValid = questionSummaries.every((qs) => qs.is20MValid);

    return {
      valid: allQuestions20MValid && allAutoPossible,
      canAutoRedistribute: allAutoPossible,
      errorReason:
        !allQuestions20MValid || !allAutoPossible
          ? autoFailReason || 'Every full question must total strictly 20/20 marks.'
          : null,
      affectedQuestionNos,
      resequencedSubQuestions: resequenced,
      changes,
      questionSummaries,
    };
  }, [
    activeSetData,
    activePattern,
    examType,
    structuredSyllabus,
    swapMode,
    swapTargetAId,
    swapTargetBId,
    swapFullQNoA,
    swapFullQNoB,
    swapRedistributionMode,
    swapManualMarksMap,
  ]);

  // Swap Subquestions / Full Questions Handlers
  const handleOpenSwapModal = (initialSubA?: SubQuestionItem) => {
    if (!activeSetData) return;
    const firstSub = initialSubA || activeSetData.subQuestions[0] || null;
    const firstA = firstSub?.id || null;

    // Pick a smart default swap target B that belongs to the same syllabus unit (preferring a different full question if possible)
    let defaultB: string | null = null;
    if (firstSub) {
      const sameUnitDifferentQ = activeSetData.subQuestions.find(
        (sq) =>
          sq.id !== firstSub.id &&
          Number(sq.unitNumber) === Number(firstSub.unitNumber) &&
          Number(sq.questionNo) !== Number(firstSub.questionNo)
      );
      const sameUnitSameQ = activeSetData.subQuestions.find(
        (sq) => sq.id !== firstSub.id && Number(sq.unitNumber) === Number(firstSub.unitNumber)
      );
      const fallbackAny = activeSetData.subQuestions.find((sq) => sq.id !== firstSub.id);
      defaultB = (sameUnitDifferentQ || sameUnitSameQ || fallbackAny)?.id || null;
    }

    const initManual: Record<string, number> = {};
    for (const sq of activeSetData.subQuestions) {
      initManual[sq.id] = Number(sq.marks) || 5;
    }

    setSwapMode('SUBQUESTION');
    setSwapRedistributionMode('AUTO_REDISTRIBUTE');
    setSwapManualMarksMap(initManual);
    setSwapTargetAId(firstA);
    setSwapTargetBId(defaultB);
    if (firstSub) {
      const qA = Number(firstSub.questionNo);
      const compatibleSlot = activePattern.questionSlots.find(
        (s) =>
          s.questionNo !== qA &&
          s.allowedUnits.length === 1 &&
          s.allowedUnits[0] === Number(firstSub.unitNumber)
      );
      setSwapFullQNoA(qA);
      setSwapFullQNoB(compatibleSlot ? compatibleSlot.questionNo : qA === 1 ? 2 : 1);
    }
    setShowSwapModal(true);
  };

  const handleExecuteSwap = async () => {
    if (!activeSetData || !swapPlan) return;

    if (!swapPlan.valid) {
      setError(
        swapPlan.errorReason ||
          'Cannot execute swap: every full question must total strictly 20/20 marks without violating the examination pattern.'
      );
      return;
    }

    const previousSnapshot = activeSetData.subQuestions.map((sq) => ({ ...sq }));
    const previousMarksMap: Record<string, number> = {};
    for (const sq of activeSetData.subQuestions) {
      previousMarksMap[sq.id] = sq.marks;
    }

    pushHistory();
    setError(null);

    // 1. Immediately apply swapped positions, recalculated 20/20 marks, and adapted question wording
    setGeneratedSets((prev) =>
      prev.map((set) => {
        if (set.setName !== activeSetTab) return set;
        return {
          ...set,
          subQuestions: swapPlan.resequencedSubQuestions,
        };
      })
    );

    setShowSwapModal(false);

    // 2. Build clear 20/20 validation confirmation message
    const summaryBadges = swapPlan.questionSummaries
      .map((qs) => {
        const parts = qs.subItems.map((si: any) => `${si.subLabel}: ${si.newMarks}M`).join(' + ');
        const unitNote =
          qs.unitBreakdown.length > 1
            ? ` [${qs.unitBreakdown.map((u: any) => `Unit ${u.unit}: ${u.actual}/${u.target}M`).join(', ')}]`
            : '';
        return `Q${qs.questionNo}: ${qs.totalMarks}/${qs.targetTotal} Marks (${parts} = 20M — Valid${unitNote})`;
      })
      .join(' · ');

    const changedMarkItems = swapPlan.changes.filter((ch) => ch.marksChanged);

    setSuccess(
      changedMarkItems.length > 0
        ? `Swap complete & marks automatically redistributed to 20/20! ${summaryBadges}. Adapted question wording and Bloom levels for ${changedMarkItems
            .map((c) => `${c.subLabel} (${c.oldMarks}M→${c.newMarks}M)`)
            .join(', ')}.`
        : `Swap complete! ${summaryBadges}. All CO, PO, Bloom's Taxonomy, and difficulty mappings preserved.`
    );

    // 3. If any subquestion's marks changed, open the AI Question Adaptation Review card and refine wording via Gemini batch endpoint
    if (changedMarkItems.length > 0) {
      const primaryQNo = swapPlan.affectedQuestionNos[0] || 1;
      const reviewItems = changedMarkItems.map((ch) => ({
        subId: ch.subId,
        subLabel: ch.subLabel,
        questionNo: ch.questionNo,
        oldMarks: ch.oldMarks,
        newMarks: ch.newMarks,
        unitNumber: ch.unitNumber,
        isTrigger: ch.isSwappedItem,
        courseOutcome: ch.courseOutcome,
        programOutcome: ch.programOutcome,
        difficulty: ch.difficulty,
        originalText: ch.originalText,
        revisedText: ch.revisedText,
        originalBloom: ch.originalBloom,
        suggestedBloom: ch.suggestedBloom as BloomLevelLabel,
        rationale: ch.rationale,
        applied: true,
        loading: true,
      }));

      setMultiAdaptationReview({
        questionNo: primaryQNo,
        questionNos: swapPlan.affectedQuestionNos,
        isSwapFlow: true,
        swapSummary: summaryBadges,
        setName: activeSetTab,
        triggerSubId: swapTargetAId || changedMarkItems[0].subId,
        previousMarksMap,
        previousSubQuestionsSnapshot: previousSnapshot,
        items: reviewItems,
      });

      try {
        const payloadItems = changedMarkItems.map((item) => {
          const uObj = structuredSyllabus?.units.find(
            (u) => Number(u.unitNumber) === Number(item.unitNumber)
          );
          const uTopics = uObj ? `${uObj.title}: ${uObj.topics}` : `Unit ${item.unitNumber}`;
          return {
            id: item.subId,
            subId: item.subId,
            subLabel: item.subLabel,
            questionText: item.originalText,
            currentMarks: item.oldMarks,
            oldMarks: item.oldMarks,
            newMarks: item.newMarks,
            unitNumber: item.unitNumber,
            unitTopics: uTopics,
            subjectName: structuredSyllabus?.subjectName || selectedSubjectObj?.name || '',
            subjectCode: selectedSubjectCode,
            currentBloom: item.originalBloom,
            bloomLevel: item.originalBloom,
            difficulty: item.difficulty || 'Medium',
          };
        });

        const response = await fetch('/api/qp/adapt-questions-batch', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            subjectName: structuredSyllabus?.subjectName || selectedSubjectObj?.name || '',
            items: payloadItems,
          }),
        });

        if (response.ok) {
          const data = await response.json();
          const returnedArray = Array.isArray(data?.adaptedItems)
            ? data.adaptedItems
            : Array.isArray(data?.adaptedQuestions)
            ? data.adaptedQuestions
            : [];

          if (returnedArray.length > 0) {
            const adaptedMap = new Map<
              string,
              { revisedQuestionText: string; suggestedBloomLevel: BloomLevelLabel; rationale: string }
            >();
            for (const ad of returnedArray) {
              const key = String(ad?.subId || ad?.id || '');
              const revText = String(ad?.revisedQuestionText || ad?.revisedQuestion || '').trim();
              if (key && revText) {
                adaptedMap.set(key, {
                  revisedQuestionText: revText,
                  suggestedBloomLevel: normalizeBloomLabel(
                    ad.suggestedBloomLevel || ad.bloomLevel || 'L2 Understand'
                  ),
                  rationale: String(
                    ad.rationale || `Adapted question depth and expected answer length to match ${ad.newMarks || ''} marks.`
                  ),
                });
              }
            }

            if (adaptedMap.size > 0) {
              setGeneratedSets((prev) =>
                prev.map((set) => {
                  if (set.setName !== activeSetTab) return set;
                  return {
                    ...set,
                    subQuestions: set.subQuestions.map((sq) => {
                      const found = adaptedMap.get(sq.id);
                      if (!found) return sq;
                      return normalizeAndValidatePracticalSubQuestion(
                        {
                          ...sq,
                          questionText: found.revisedQuestionText,
                          bloomLevel: found.suggestedBloomLevel,
                        },
                        sq.questionNo
                      );
                    }),
                  };
                })
              );

              setMultiAdaptationReview((prev) => {
                if (!prev || !prev.isSwapFlow) return prev;
                return {
                  ...prev,
                  items: prev.items.map((it) => {
                    const found = adaptedMap.get(it.subId);
                    return {
                      ...it,
                      revisedText: found?.revisedQuestionText || it.revisedText,
                      suggestedBloom: found?.suggestedBloomLevel || it.suggestedBloom,
                      rationale: found?.rationale || it.rationale,
                      loading: false,
                    };
                  }),
                };
              });
              return;
            }
          }
        }
      } catch (err) {
        console.warn('Swap batch question adaptation notice:', err);
      }

      setMultiAdaptationReview((prev) =>
        prev
          ? {
              ...prev,
              items: prev.items.map((it) => ({ ...it, loading: false })),
            }
          : null
      );
    }
  };

  const handleAddSubQuestion = async (questionNo: number) => {
    if (!activeSetData) return;
    setError(null);
    setSuccess(null);

    const slot = activePattern.questionSlots.find((s) => s.questionNo === questionNo);
    if (!slot) {
      setError(`Question ${questionNo} configuration slot not found.`);
      return;
    }

    if (slot.fixedSubquestionStructure && slot.fixedSubquestionStructure.length > 0) {
      setError(
        `Question ${questionNo} in ${examType} uses a fixed institutional sub-question structure (${slot.fixedSubquestionStructure
          .map((f) => `${f.label}: ${f.marks}M`)
          .join(', ')}) and cannot add extra sub-questions.`
      );
      return;
    }

    const existingInQ = activeSetData.subQuestions
      .filter((sq) => Number(sq.questionNo) === questionNo)
      .sort((a, b) => a.subLabel.localeCompare(b.subLabel));

    // Determine target unit and unit budget (20M for single-unit Q1/Q2, or 10M split for dual-unit Q3)
    let targetUnit =
      slot.allowedUnits[0] ||
      existingInQ[0]?.unitNumber ||
      activePattern.requiredUnits[0] ||
      1;
    let targetUnitMarks = slot.totalMarks || 20;

    if (slot.unitSplits && slot.unitSplits.length > 0) {
      // Pick the unit split with fewer subquestions (or higher average marks per subquestion)
      const splitStats = slot.unitSplits.map((split) => {
        const count = existingInQ.filter((sq) => Number(sq.unitNumber) === split.unit).length;
        return {
          unit: split.unit,
          marks: split.marks,
          count,
          avgMarks: count > 0 ? split.marks / count : split.marks,
        };
      });
      splitStats.sort((a, b) => {
        if (a.count !== b.count) return a.count - b.count;
        return b.avgMarks - a.avgMarks;
      });
      const chosenSplit = splitStats[0];
      targetUnit = chosenSplit.unit;
      targetUnitMarks = chosenSplit.marks;

      // Maximum allowed subquestions for this unit split (up to 6 for a 20M unit, or up to 4 for a 10M unit split)
      const maxSubQuestionsForSplit = chosenSplit.marks >= 20 ? 6 : chosenSplit.marks >= 10 ? 4 : 2;
      if (chosenSplit.count >= maxSubQuestionsForSplit) {
        setError(
          `Cannot add another sub-question to Question ${questionNo}: Unit ${chosenSplit.unit} (${chosenSplit.marks} marks) already has ${chosenSplit.count} sub-questions, so further splitting would reduce sub-questions below institutional minimum marks.`
        );
        return;
      }
    } else {
      if (existingInQ.length >= 6) {
        setError(
          `Question ${questionNo} already has ${existingInQ.length} sub-questions totaling 20 marks. Adding more sub-questions would make individual marks too small.`
        );
        return;
      }
    }

    const existingInTargetUnit = existingInQ.filter((sq) =>
      slot.unitSplits && slot.unitSplits.length > 1
        ? Number(sq.unitNumber) === Number(targetUnit)
        : true
    );
    const totalCountInTargetUnit = existingInTargetUnit.length + 1;

    // Pick a syllabus topic from targetUnit that avoids repetition with existing subquestions in this set
    const unitObj = structuredSyllabus?.units.find(
      (u) => Number(u.unitNumber) === Number(targetUnit)
    );
    const unitTitle = unitObj?.title || `Unit ${targetUnit}`;
    const rawTopics = unitObj
      ? extractSyllabusTopicsFromUnit(unitObj.title, unitObj.topics)
      : [`Core concepts and analytical principles of Unit ${targetUnit}`];

    const allExistingTextsInSet = activeSetData.subQuestions
      .map((sq) => sq.questionText.trim())
      .filter(Boolean);

    let selectedTopic = rawTopics[0] || unitTitle;
    let lowestMaxSimilarity = 1.0;

    for (const candidateTopic of rawTopics) {
      let maxSim = 0;
      for (const existingText of allExistingTextsInSet) {
        const sim = computeQuestionPairSimilarity(candidateTopic, existingText);
        if (sim > maxSim) maxSim = sim;
      }
      if (maxSim < lowestMaxSimilarity) {
        lowestMaxSimilarity = maxSim;
        selectedTopic = candidateTopic;
      }
    }

    // Compute complexity scores for existing subquestions in targetUnit to guide intelligent mark redistribution
    const existingScores = existingInTargetUnit.map((sq) => {
      const rec = recommendMarksForQuestion(sq.questionText, sq.marks);
      const baseScore = Number.isFinite(rec.marks) ? rec.marks : Number(sq.marks) || 5;
      return {
        id: sq.id,
        score: baseScore + (sq.difficulty === 'Hard' ? 1.5 : sq.difficulty === 'Easy' ? -1 : 0),
      };
    });

    // Build intelligent mark distribution for `totalCountInTargetUnit` items summing strictly to `targetUnitMarks`
    const buildBalancedDistribution = (budget: number, count: number): number[] => {
      if (budget === 20) {
        if (count === 1) return [20];
        if (count === 2) return [10, 10];
        if (count === 3) {
          const avgScore =
            existingScores.reduce((acc, s) => acc + s.score, 0) / Math.max(1, existingScores.length);
          if (avgScore >= 7.5) return [8, 6, 6];
          return questionNo % 2 === 1 ? [7, 6, 7] : [6, 7, 7];
        }
        if (count === 4) {
          const maxScore = Math.max(...existingScores.map((s) => s.score), 5);
          if (maxScore >= 8.5) return [6, 5, 5, 4];
          return [5, 5, 5, 5];
        }
        if (count === 5) return [4, 4, 4, 4, 4];
        if (count === 6) return [4, 4, 3, 3, 3, 3];
      }
      if (budget === 10) {
        if (count === 1) return [10];
        if (count === 2) return [5, 5];
        if (count === 3) return [4, 3, 3];
        if (count === 4) return [3, 3, 2, 2];
      }
      // General fallback summing strictly to budget
      const base = Math.floor(budget / count);
      const rem = budget - base * count;
      return Array.from({ length: count }, (_, idx) => base + (idx < rem ? 1 : 0));
    };

    const rawMarksPool = buildBalancedDistribution(targetUnitMarks, totalCountInTargetUnit);

    // Assign marks to existing items in targetUnit based on their complexity rank, and assign suitable marks to the new subquestion
    const newSubMarks = rawMarksPool[rawMarksPool.length - 1] ?? 5;
    const poolForExisting = rawMarksPool.slice(0, existingInTargetUnit.length).sort((a, b) => b - a);

    const rankedExisting = [...existingInTargetUnit]
      .map((sq, idx) => ({
        sq,
        originalOrder: idx,
        score: existingScores.find((s) => s.id === sq.id)?.score ?? sq.marks,
      }))
      .sort((a, b) => b.score - a.score || a.originalOrder - b.originalOrder);

    const newMarksById = new Map<string, number>();
    rankedExisting.forEach((entry, rankIdx) => {
      newMarksById.set(entry.sq.id, poolForExisting[rankIdx] ?? 5);
    });

    // Verify and enforce strict 20-mark total across the entire questionNo
    const otherUnitsSum = existingInQ
      .filter((sq) => !existingInTargetUnit.some((tu) => tu.id === sq.id))
      .reduce((acc, sq) => acc + Number(sq.marks || 0), 0);
    const targetUnitAllocatedSum =
      Array.from(newMarksById.values()).reduce((acc, m) => acc + m, 0) + newSubMarks;
    const totalCheck = otherUnitsSum + targetUnitAllocatedSum;

    if (totalCheck !== 20 && existingInTargetUnit.length > 0) {
      const diff = 20 - totalCheck;
      const firstId = existingInTargetUnit[0].id;
      newMarksById.set(firstId, Math.max(2, (newMarksById.get(firstId) || 5) + diff));
    }

    // Determine Bloom level and difficulty for the new subquestion strictly respecting difficultyOption
    const allowedForMode = getAllowedBloomLevelsForDifficulty(difficultyOption);
    let newSubBloom: BloomLevelLabel;
    if (difficultyOption === 'Easy') {
      newSubBloom = newSubMarks <= 4 ? 'L1 Remember' : 'L2 Understand';
    } else if (difficultyOption === 'Medium') {
      newSubBloom = newSubMarks <= 6 ? 'L3 Apply' : 'L4 Analyze';
    } else if (difficultyOption === 'Hard') {
      newSubBloom = newSubMarks <= 7 ? 'L5 Evaluate' : 'L6 Create';
    } else {
      newSubBloom =
        newSubMarks >= 9
          ? 'L6 Create'
          : newSubMarks >= 8
            ? 'L5 Evaluate'
            : newSubMarks >= 7
              ? 'L4 Analyze'
              : newSubMarks >= 5
                ? 'L3 Apply'
                : newSubMarks === 4
                  ? 'L2 Understand'
                  : allowedForMode[existingInQ.length % allowedForMode.length];
    }
    const newSubDifficulty = getDifficultyForBloomLevel(newSubBloom);

    const defaultCO = structuredSyllabus
      ? resolveCOForUnit(targetUnit, structuredSyllabus)
      : existingInTargetUnit[0]?.courseOutcome || `CO${targetUnit}`;
    const defaultPO = structuredSyllabus
      ? resolvePOForUnitAndCO(defaultCO, targetUnit, structuredSyllabus)
      : existingInTargetUnit[0]?.programOutcome || '';

    // Synthesize an initial syllabus-grounded practical/theory question statement (before AI refinement completes)
    const cleanTopic = selectedTopic.replace(/\.$/, '').trim();
    const practicalGenerated = buildSyllabusPracticalQuestion({
      topic1: cleanTopic,
      topic2: '',
      unitTitle,
      subjectName: structuredSyllabus?.subjectName || selectedSubjectObj?.name || selectedSubjectCode,
      marks: newSubMarks,
      difficulty: newSubDifficulty,
      targetBloom: newSubBloom,
      setIdx: 0,
      cursor: existingInQ.length,
      questionNo,
    });

    const newSqId = `${activeSetTab.replace(/\s+/g, '')}_Q${questionNo}_sub_${Date.now()}`;
    const rawNewSq: SubQuestionItem = normalizeAndValidatePracticalSubQuestion(
      {
        id: newSqId,
        questionNo,
        subLabel: `${questionNo}a`, // Re-sequenced below
        unitNumber: targetUnit,
        unitDividerTitle: slot.unitDividerTitle || `UNIT-${targetUnit}`,
        questionText: practicalGenerated.questionText,
        marks: newSubMarks,
        difficulty: newSubDifficulty,
        bloomLevel: practicalGenerated.bloomLevel || newSubBloom,
        courseOutcome: defaultCO,
        programOutcome: defaultPO,
        questionCategory: practicalGenerated.questionCategory,
        diagramData: practicalGenerated.diagramData,
        tableData: practicalGenerated.tableData,
        codeSnippet: practicalGenerated.codeSnippet,
      },
      questionNo + existingInQ.length
    );

    // Save snapshot for Undo/Cancel and save previousMarksMap
    const previousSnapshot = activeSetData.subQuestions.map((sq) => ({ ...sq }));
    const previousMarksMap: Record<string, number> = {};
    existingInQ.forEach((sq) => {
      previousMarksMap[sq.id] = sq.marks;
    });

    // Insert new subquestion after the last subquestion of `targetUnit` in `questionNo` and re-sequence labels (1a, 1b, 1c, 1d...)
    const updatedInQ: SubQuestionItem[] = [];
    let inserted = false;
    for (let i = 0; i < existingInQ.length; i++) {
      const sq = existingInQ[i];
      const updatedMarks = newMarksById.get(sq.id) ?? sq.marks;
      updatedInQ.push({
        ...sq,
        marks: updatedMarks,
      });
      const nextSq = existingInQ[i + 1];
      if (
        !inserted &&
        Number(sq.unitNumber) === Number(targetUnit) &&
        (!nextSq || Number(nextSq.unitNumber) !== Number(targetUnit))
      ) {
        updatedInQ.push(rawNewSq);
        inserted = true;
      }
    }
    if (!inserted) {
      updatedInQ.push(rawNewSq);
    }

    const resequencedInQ = updatedInQ.map((sq, idx) => ({
      ...sq,
      subLabel: `${questionNo}${String.fromCharCode(97 + idx)}`,
    }));

    pushHistory();

    setGeneratedSets((prev) =>
      prev.map((set) => {
        if (set.setName !== activeSetTab) return set;
        const otherQuestions = set.subQuestions.filter(
          (sq) => Number(sq.questionNo) !== questionNo
        );
        const merged = [...otherQuestions, ...resequencedInQ].sort((a, b) => {
          if (a.questionNo !== b.questionNo) return a.questionNo - b.questionNo;
          return a.subLabel.localeCompare(b.subLabel);
        });
        return { ...set, subQuestions: merged };
      })
    );

    // Prepare items for AI Question Generation & Depth Adaptation Review
    const reviewItems = resequencedInQ
      .filter((sq) => sq.id === newSqId || (previousMarksMap[sq.id] !== undefined && previousMarksMap[sq.id] !== sq.marks))
      .map((sq) => {
        const isNew = sq.id === newSqId;
        const oldM = isNew ? 0 : previousMarksMap[sq.id] ?? sq.marks;
        return {
          subId: sq.id,
          subLabel: sq.subLabel,
          oldMarks: oldM,
          newMarks: sq.marks,
          unitNumber: sq.unitNumber,
          isTrigger: isNew,
          isNewSubQuestion: isNew,
          courseOutcome: sq.courseOutcome,
          programOutcome: sq.programOutcome,
          difficulty: sq.difficulty,
          originalText: isNew
            ? `Syllabus Topic (Unit ${sq.unitNumber} - ${unitTitle}): ${cleanTopic}`
            : sq.questionText,
          revisedText: sq.questionText,
          originalBloom: sq.bloomLevel,
          suggestedBloom: sq.bloomLevel as BloomLevelLabel,
          rationale: isNew
            ? `Newly generated ${sq.marks}-mark sub-question from Unit ${sq.unitNumber} syllabus (${cleanTopic}).`
            : `Marks redistributed from ${oldM}M to ${sq.marks}M to maintain a strict 20/20 total.`,
          applied: false,
          loading: true,
        };
      });

    setMultiAdaptationReview({
      questionNo,
      setName: activeSetTab,
      triggerSubId: newSqId,
      previousMarksMap,
      isAddSubQuestionFlow: true,
      addedSubId: newSqId,
      previousSubQuestionsSnapshot: previousSnapshot,
      items: reviewItems,
    });

    setSuccess(
      `Added Subquestion [${resequencedInQ.find((s) => s.id === newSqId)?.subLabel || `${questionNo}d`}] (${newSubMarks}M) in Unit ${targetUnit} and automatically balanced Question ${questionNo} to 20/20 marks. Generating AI-adapted question statements...`
    );

    // Call GenAI batch endpoint to generate a non-repetitive syllabus question for the new subquestion and adapt redistributed subquestions
    try {
      const siblingTexts = existingInQ.map((s) => `[${s.subLabel}] ${s.questionText}`).join(' | ');
      const payloadItems = reviewItems.map((item) => {
        const uObj = structuredSyllabus?.units.find(
          (u) => Number(u.unitNumber) === Number(item.unitNumber)
        );
        const uTopics = uObj ? `${uObj.title}: ${uObj.topics}` : unitTitle;
        return {
          subId: item.subId,
          subLabel: item.subLabel,
          questionText: item.isNewSubQuestion
            ? `Generate a brand-new, academically rigorous university exam sub-question strictly on "${cleanTopic}" from Unit ${item.unitNumber} (${unitTitle}) worth ${item.newMarks} marks. Do NOT repeat or overlap with existing questions in this set: ${siblingTexts}`
            : item.revisedText,
          oldMarks: item.isNewSubQuestion ? item.newMarks : item.oldMarks,
          newMarks: item.newMarks,
          unitNumber: item.unitNumber,
          unitTopics: uTopics,
          subjectName: structuredSyllabus?.subjectName || selectedSubjectObj?.name || '',
          subjectCode: selectedSubjectCode,
          currentBloom: item.originalBloom,
          difficulty: item.difficulty || 'Medium',
        };
      });

      const response = await fetch('/api/qp/adapt-questions-batch', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ items: payloadItems }),
      });
      const data = await response.json();

      if (response.ok && Array.isArray(data.adaptedItems)) {
        const adaptedMap = new Map<
          string,
          { revisedQuestionText: string; suggestedBloomLevel: BloomLevelLabel; rationale: string }
        >();
        for (const ad of data.adaptedItems) {
          if (ad && ad.subId && ad.revisedQuestionText) {
            adaptedMap.set(String(ad.subId), {
              revisedQuestionText: String(ad.revisedQuestionText).trim(),
              suggestedBloomLevel: normalizeBloomLabel(
                ad.suggestedBloomLevel || 'L2 Understand'
              ),
              rationale: String(
                ad.rationale || `Adapted for ${ad.newMarks || ''} marks complexity and syllabus alignment.`
              ),
            });
          }
        }

        // Immediately update the newly added subquestion's text in generatedSets so the A4 paper shows the GenAI-generated question
        const aiNewQuestion = adaptedMap.get(newSqId);
        if (aiNewQuestion) {
          setGeneratedSets((prev) =>
            prev.map((set) => {
              if (set.setName !== activeSetTab) return set;
              return {
                ...set,
                subQuestions: set.subQuestions.map((sq) =>
                  sq.id === newSqId
                    ? normalizeAndValidatePracticalSubQuestion(
                        {
                          ...sq,
                          questionText: aiNewQuestion.revisedQuestionText,
                          bloomLevel: aiNewQuestion.suggestedBloomLevel,
                        },
                        sq.questionNo
                      )
                    : sq
                ),
              };
            })
          );
        }

        setMultiAdaptationReview((prev) => {
          if (!prev || prev.triggerSubId !== newSqId) return prev;
          return {
            ...prev,
            items: prev.items.map((it) => {
              const found = adaptedMap.get(it.subId);
              return {
                ...it,
                revisedText: found?.revisedQuestionText || it.revisedText,
                suggestedBloom: found?.suggestedBloomLevel || it.suggestedBloom,
                rationale: found?.rationale || it.rationale,
                loading: false,
              };
            }),
          };
        });
      } else {
        setMultiAdaptationReview((prev) =>
          prev
            ? {
                ...prev,
                items: prev.items.map((it) => ({ ...it, loading: false })),
              }
            : null
        );
      }
    } catch {
      setMultiAdaptationReview((prev) =>
        prev
          ? {
              ...prev,
              items: prev.items.map((it) => ({ ...it, loading: false })),
            }
          : null
      );
    }
  };

  const handleRemoveSubQuestion = async (subId: string) => {
    if (!activeSetData) return;
    setError(null);
    setSuccess(null);

    const targetSq = activeSetData.subQuestions.find((sq) => sq.id === subId);
    if (!targetSq) return;

    const qNo = Number(targetSq.questionNo);
    const slot = activePattern.questionSlots.find((s) => s.questionNo === qNo);

    if (slot?.fixedSubquestionStructure && slot.fixedSubquestionStructure.length > 0) {
      setError(
        `Question ${qNo} in ${examType} uses a fixed institutional sub-question structure and cannot delete sub-questions.`
      );
      return;
    }

    const remainingInQ = activeSetData.subQuestions
      .filter((sq) => Number(sq.questionNo) === qNo && sq.id !== subId)
      .sort((a, b) => a.subLabel.localeCompare(b.subLabel));

    if (remainingInQ.length === 0) {
      setError(`Cannot delete Subquestion [${targetSq.subLabel}]: Question ${qNo} must contain at least one sub-question.`);
      return;
    }

    const sameUnitRemaining = remainingInQ.filter(
      (sq) => Number(sq.unitNumber) === Number(targetSq.unitNumber)
    );

    // If this question has required unit splits (e.g. Q3 with 10M Unit A + 10M Unit B), ensure at least 1 subquestion remains in this unit
    if (slot?.unitSplits && slot.unitSplits.length > 1 && sameUnitRemaining.length === 0) {
      setError(
        `Cannot delete Subquestion [${targetSq.subLabel}]: Question ${qNo} requires at least one sub-question from Unit ${targetSq.unitNumber} to satisfy the unit-wise mark split.`
      );
      return;
    }

    const previousSnapshot = activeSetData.subQuestions.map((sq) => ({ ...sq }));
    const previousMarksMap: Record<string, number> = {};
    remainingInQ.forEach((sq) => {
      previousMarksMap[sq.id] = sq.marks;
    });

    pushHistory();

    // Redistribute removed subquestion's marks across remaining subquestions in the same unit (or full question) so total stays 20/20
    const poolTargets = sameUnitRemaining.length > 0 ? sameUnitRemaining : remainingInQ;
    const marksToDistribute = Number(targetSq.marks || 0);
    const baseAdd = Math.floor(marksToDistribute / poolTargets.length);
    const remAdd = marksToDistribute - baseAdd * poolTargets.length;
    const addMap = new Map<string, number>();
    poolTargets.forEach((sq, idx) => {
      addMap.set(sq.id, baseAdd + (idx < remAdd ? 1 : 0));
    });

    const resequenced = remainingInQ.map((sq, idx) => ({
      ...sq,
      subLabel: `${qNo}${String.fromCharCode(97 + idx)}`,
      marks: sq.marks + (addMap.get(sq.id) || 0),
    }));

    if (inlineEditingSubId === subId) {
      setInlineEditingSubId(null);
    }

    setGeneratedSets((prev) =>
      prev.map((set) => {
        if (set.setName !== activeSetTab) return set;
        const otherQuestions = set.subQuestions.filter((sq) => Number(sq.questionNo) !== qNo);
        const merged = [...otherQuestions, ...resequenced].sort((a, b) => {
          if (a.questionNo !== b.questionNo) return a.questionNo - b.questionNo;
          return a.subLabel.localeCompare(b.subLabel);
        });
        return { ...set, subQuestions: merged };
      })
    );

    setSuccess(
      `Deleted Subquestion [${targetSq.subLabel}] (${targetSq.marks}M) and automatically rebalanced Question ${qNo} to 20/20 marks.`
    );

    // Trigger AI Question Adaptation Review for remaining subquestions whose marks increased
    const changedItems = resequenced
      .filter((sq) => (previousMarksMap[sq.id] ?? sq.marks) !== sq.marks)
      .map((sq) => {
        const oldM = previousMarksMap[sq.id] ?? sq.marks;
        return {
          subId: sq.id,
          subLabel: sq.subLabel,
          oldMarks: oldM,
          newMarks: sq.marks,
          unitNumber: sq.unitNumber,
          isTrigger: false,
          courseOutcome: sq.courseOutcome,
          programOutcome: sq.programOutcome,
          difficulty: sq.difficulty,
          originalText: sq.questionText,
          revisedText: sq.questionText,
          originalBloom: sq.bloomLevel,
          suggestedBloom: sq.bloomLevel as BloomLevelLabel,
          rationale: `Marks redistributed from ${oldM}M to ${sq.marks}M after deleting [${targetSq.subLabel}] to maintain a strict 20/20 total.`,
          applied: false,
          loading: true,
        };
      });

    if (changedItems.length > 0) {
      setMultiAdaptationReview({
        questionNo: qNo,
        setName: activeSetTab,
        triggerSubId: subId,
        previousMarksMap,
        previousSubQuestionsSnapshot: previousSnapshot,
        items: changedItems,
      });

      try {
        const payloadItems = changedItems.map((item) => {
          const uObj = structuredSyllabus?.units.find(
            (u) => Number(u.unitNumber) === Number(item.unitNumber)
          );
          const uTopics = uObj ? `${uObj.title}: ${uObj.topics}` : `Unit ${item.unitNumber}`;
          return {
            subId: item.subId,
            subLabel: item.subLabel,
            questionText: item.originalText,
            oldMarks: item.oldMarks,
            newMarks: item.newMarks,
            unitNumber: item.unitNumber,
            unitTopics: uTopics,
            subjectName: structuredSyllabus?.subjectName || selectedSubjectObj?.name || '',
            subjectCode: selectedSubjectCode,
            currentBloom: item.originalBloom,
            difficulty: item.difficulty || 'Medium',
          };
        });

        const response = await fetch('/api/qp/adapt-questions-batch', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ items: payloadItems }),
        });
        const data = await response.json();

        if (response.ok && Array.isArray(data.adaptedItems)) {
          const adaptedMap = new Map<
            string,
            { revisedQuestionText: string; suggestedBloomLevel: BloomLevelLabel; rationale: string }
          >();
          for (const ad of data.adaptedItems) {
            if (ad && ad.subId && ad.revisedQuestionText) {
              adaptedMap.set(String(ad.subId), {
                revisedQuestionText: String(ad.revisedQuestionText).trim(),
                suggestedBloomLevel: normalizeBloomLabel(
                  ad.suggestedBloomLevel || 'L2 Understand'
                ),
                rationale: String(
                  ad.rationale || `Adapted for ${ad.newMarks || ''} marks complexity and syllabus alignment.`
                ),
              });
            }
          }

          setMultiAdaptationReview((prev) => {
            if (!prev || prev.triggerSubId !== subId) return prev;
            return {
              ...prev,
              items: prev.items.map((it) => {
                const found = adaptedMap.get(it.subId);
                return {
                  ...it,
                  revisedText: found?.revisedQuestionText || it.revisedText,
                  suggestedBloom: found?.suggestedBloomLevel || it.suggestedBloom,
                  rationale: found?.rationale || it.rationale,
                  loading: false,
                };
              }),
            };
          });
        } else {
          setMultiAdaptationReview((prev) =>
            prev
              ? {
                  ...prev,
                  items: prev.items.map((it) => ({ ...it, loading: false })),
                }
              : null
          );
        }
      } catch {
        setMultiAdaptationReview((prev) =>
          prev
            ? {
                ...prev,
                items: prev.items.map((it) => ({ ...it, loading: false })),
              }
            : null
        );
      }
    }
  };


  // Paper Metadata for Preview, PDF Export, and Print
  const paperMetadata: QuestionPaperMetadata = useMemo(
    () => ({
      subjectCode: selectedSubjectCode,
      subjectName: selectedSubjectObj?.name || '',
      department: selectedSubjectObj?.department || facultyProfile?.department || '',
      semester: selectedSubjectObj?.semester || '',
      course: selectedSubjectObj?.course || 'B.E.',
      division: division.trim() || selectedSubjectObj?.division || 'A',
      examType,
      examTitle: activePattern.examTitle || examType,
      maxMarks: activePattern.maxMarks || 40,
      durationText: durationText.trim() || activePattern.defaultDurationText || '1.5 Hours (90 Mins)',
      examDate: examDate.trim(),
      academicYear: academicYear.trim(),
      facultyName: facultyProfile?.fullName || '',
      instructionText: activePattern.instructionText || '',
      includePOColumn: hasConfiguredPOs,
    }),
    [
      selectedSubjectCode,
      selectedSubjectObj,
      facultyProfile,
      division,
      examType,
      activePattern,
      durationText,
      examDate,
      academicYear,
      hasConfiguredPOs,
    ]
  );

  // Save Question Paper as Draft / Saved Paper to Firestore (Do not mark approved just because it was saved!)
  const handleSaveQuestionPaper = async () => {
    if (!user || !selectedSubjectObj || generatedSets.length === 0) return;

    const setsToPersist = generatedSets.filter((s) => selectedSets.includes(s.setName));
    if (setsToPersist.length === 0) {
      setError('Please select at least one set using the checkboxes before saving.');
      return;
    }

    if (!allSetsValidation.allValid) {
      setError(
        'Cannot save Question Paper while validation errors exist. Please resolve the highlighted validation issues first.'
      );
      return;
    }

    setSaving(true);
    setError(null);
    setSuccess(null);

    try {
      const docId = savedPaperId || `QP_${selectedSubjectCode}_${Date.now()}`;
      const primarySet = activeSetData || setsToPersist[0];

      const sanitizeSubQuestionForFirestore = (sq: SubQuestionItem) => ({
        id: sq.id,
        questionNo: sq.questionNo,
        subLabel: sq.subLabel,
        unitNumber: sq.unitNumber,
        unitDividerTitle: sq.unitDividerTitle || `UNIT-${sq.unitNumber}`,
        questionText: sq.questionText,
        marks: sq.marks,
        difficulty: sq.difficulty,
        bloomLevel: sq.bloomLevel,
        courseOutcome: sq.courseOutcome,
        programOutcome: sq.programOutcome || '',
        questionCategory: sq.questionCategory || 'Theory',
        diagramData: sq.diagramData || null,
        tableData: sq.tableData
          ? {
              caption: sq.tableData.caption || '',
              headers: Array.isArray(sq.tableData.headers) ? sq.tableData.headers : [],
              rows: Array.isArray(sq.tableData.rows)
                ? sq.tableData.rows.map((r: any) => ({
                    cells: Array.isArray(r) ? r.map(String) : Array.isArray(r?.cells) ? r.cells.map(String) : [],
                  }))
                : [],
            }
          : null,
        codeSnippet: sq.codeSnippet || null,
      });

      const cleanSetsToPersist = setsToPersist.map((s) => ({
        setName: s.setName,
        subQuestions: s.subQuestions.map(sanitizeSubQuestionForFirestore),
      }));

      // Maintain backward-compatible `questions` array as well as full `sets`
      const legacyQuestions = primarySet.subQuestions.map((sq) => ({
        ...sanitizeSubQuestionForFirestore(sq),
        moduleNo: sq.unitNumber,
        questionNumber: sq.subLabel,
      }));

      await setDoc(
        doc(db, 'question_papers', docId),
        {
          id: docId,
          subjectCode: selectedSubjectCode,
          subjectName: selectedSubjectObj.name,
          subjectTitle: selectedSubjectObj.name,
          department: selectedSubjectObj.department || facultyProfile?.department,
          semester: selectedSubjectObj.semester || 1,
          course: selectedSubjectObj.course || 'B.E.',
          division: division.trim() || selectedSubjectObj.division || 'A',
          facultyUid: effectiveFacultyUid,
          facultyName: facultyProfile?.fullName || 'Faculty Member',
          examType,
          examTitle: activePattern.examTitle,
          maxMarks: activePattern.maxMarks,
          totalMarks: activePattern.maxMarks,
          durationText: durationText.trim() || activePattern.defaultDurationText || '1.5 Hours (90 Mins)',
          examDate: examDate.trim(),
          academicYear: academicYear.trim(),
          instructionText: activePattern.instructionText,
          difficultyOption,
          moduleCoverage: activePattern.requiredUnits,
          activeSetName: primarySet.setName,
          selectedSets: setsToPersist.map((s) => s.setName),
          sets: cleanSetsToPersist,
          questions: legacyQuestions,
          similaritySummary: similarityReport
            ? {
                methodName: similarityReport.methodName,
                minSemanticDifferencePercent: similarityReport.minSemanticDifferencePercent,
                avgSemanticDifferencePercent: similarityReport.avgSemanticDifferencePercent,
                allPairsMeetTarget: similarityReport.allPairsMeetTarget,
              }
            : null,
          status: 'SAVED',
          isApproved: false,
          savedAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      );

      setSavedPaperId(docId);
      setSuccess(
        `Question Paper (${examType} — ${setsToPersist.map((s) => s.setName).join(', ')}) saved to "My Saved Question Papers"! (Status: Saved)`
      );
    } catch (err: any) {
      console.error('Save question paper error:', err);
      setError(`Failed to save question paper: ${err.message}`);
    } finally {
      setSaving(false);
    }
  };

  // Approve Question Paper (Direct approval - does not require HOD approval)
  const handleApproveQuestionPaper = async () => {
    if (!user || !selectedSubjectObj || generatedSets.length === 0) return;

    const setsToApprove = generatedSets.filter((s) => selectedSets.includes(s.setName));
    if (setsToApprove.length === 0) {
      setError('Please select at least one set using the checkboxes before approving.');
      return;
    }

    if (!allSetsValidation.allValid) {
      setError(
        'Cannot approve Question Paper while validation errors exist. Please resolve the highlighted validation issues first.'
      );
      return;
    }

    setApproving(true);
    setError(null);
    setSuccess(null);

    try {
      const docId = savedPaperId || `QP_${selectedSubjectCode}_${Date.now()}`;
      const primarySet = activeSetData || setsToApprove[0];

      const sanitizeSubQuestionForFirestore = (sq: SubQuestionItem) => ({
        id: sq.id,
        questionNo: sq.questionNo,
        subLabel: sq.subLabel,
        unitNumber: sq.unitNumber,
        unitDividerTitle: sq.unitDividerTitle || `UNIT-${sq.unitNumber}`,
        questionText: sq.questionText,
        marks: sq.marks,
        difficulty: sq.difficulty,
        bloomLevel: sq.bloomLevel,
        courseOutcome: sq.courseOutcome,
        programOutcome: sq.programOutcome || '',
        questionCategory: sq.questionCategory || 'Theory',
        diagramData: sq.diagramData || null,
        tableData: sq.tableData
          ? {
              caption: sq.tableData.caption || '',
              headers: Array.isArray(sq.tableData.headers) ? sq.tableData.headers : [],
              rows: Array.isArray(sq.tableData.rows)
                ? sq.tableData.rows.map((r: any) => ({
                    cells: Array.isArray(r) ? r.map(String) : Array.isArray(r?.cells) ? r.cells.map(String) : [],
                  }))
                : [],
            }
          : null,
        codeSnippet: sq.codeSnippet || null,
      });

      const cleanSetsToApprove = setsToApprove.map((s) => ({
        setName: s.setName,
        subQuestions: s.subQuestions.map(sanitizeSubQuestionForFirestore),
      }));

      const legacyQuestions = primarySet.subQuestions.map((sq) => ({
        ...sanitizeSubQuestionForFirestore(sq),
        moduleNo: sq.unitNumber,
        questionNumber: sq.subLabel,
      }));

      await setDoc(
        doc(db, 'question_papers', docId),
        {
          id: docId,
          subjectCode: selectedSubjectCode,
          subjectName: selectedSubjectObj.name,
          subjectTitle: selectedSubjectObj.name,
          department: selectedSubjectObj.department || facultyProfile?.department,
          semester: selectedSubjectObj.semester || 1,
          course: selectedSubjectObj.course || 'B.E.',
          division: division.trim() || selectedSubjectObj.division || 'A',
          facultyUid: effectiveFacultyUid,
          facultyName: facultyProfile?.fullName || 'Faculty Member',
          examType,
          examTitle: activePattern.examTitle,
          maxMarks: activePattern.maxMarks,
          totalMarks: activePattern.maxMarks,
          durationText: durationText.trim() || activePattern.defaultDurationText || '1.5 Hours (90 Mins)',
          examDate: examDate.trim(),
          academicYear: academicYear.trim(),
          instructionText: activePattern.instructionText,
          difficultyOption,
          moduleCoverage: activePattern.requiredUnits,
          activeSetName: primarySet.setName,
          selectedSets: setsToApprove.map((s) => s.setName),
          sets: cleanSetsToApprove,
          questions: legacyQuestions,
          similaritySummary: similarityReport
            ? {
                methodName: similarityReport.methodName,
                minSemanticDifferencePercent: similarityReport.minSemanticDifferencePercent,
                avgSemanticDifferencePercent: similarityReport.avgSemanticDifferencePercent,
                allPairsMeetTarget: similarityReport.allPairsMeetTarget,
              }
            : null,
          status: 'APPROVED',
          isApproved: true,
          approvedAt: serverTimestamp(),
          savedAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      );

      setSavedPaperId(docId);
      setSuccess(
        `Question Paper (${examType} — ${setsToApprove.map((s) => s.setName).join(', ')}) approved and saved successfully! (Status: Approved)`
      );
    } catch (err: any) {
      console.error('Approve question paper error:', err);
      setError(`Failed to approve question paper: ${err.message}`);
    } finally {
      setApproving(false);
    }
  };

  // Optional Question Bank Insertion ("Do you want to add these questions to the Question Bank?" Yes / No)
  const handleQuestionBankConsent = async (consent: 'YES' | 'NO') => {
    if (consent === 'NO') {
      setQbConsentChoice('NO');
      setSuccess('Questions were not added to the Question Bank.');
      return;
    }

    if (!user || !selectedSubjectObj || generatedSets.length === 0) return;

    if (!allSetsValidation.allValid) {
      setError('Please fix validation errors in the generated questions before adding them to the Question Bank.');
      return;
    }

    setAddingToQb(true);
    setError(null);

    try {
      // Load existing questions for this subject to prevent duplicate questionText entries
      const existingQ = query(
        collection(db, 'question_bank'),
        where('subjectCode', '==', selectedSubjectCode)
      );
      const existingSnap = await getDocs(existingQ);
      const existingTexts = new Set(
        existingSnap.docs.map((d) =>
          String(d.data().questionText || '')
            .trim()
            .toLowerCase()
        )
      );

      let insertedCount = 0;
      for (const setObj of generatedSets) {
        for (const sq of setObj.subQuestions) {
          const cleanText = sq.questionText.trim();
          const normKey = cleanText.toLowerCase();
          if (!cleanText || existingTexts.has(normKey)) continue;

          existingTexts.add(normKey);
          const newDocRef = doc(collection(db, 'question_bank'));
          await setDoc(newDocRef, {
            id: newDocRef.id,
            subjectCode: selectedSubjectCode,
            subjectName: selectedSubjectObj.name,
            department: selectedSubjectObj.department || facultyProfile?.department,
            semester: selectedSubjectObj.semester || 1,
            facultyUid: effectiveFacultyUid,
            facultyName: facultyProfile?.fullName || 'Faculty Member',
            questionText: cleanText,
            moduleNumber: Number(sq.unitNumber),
            unitNumber: Number(sq.unitNumber),
            marks: Number(sq.marks),
            difficulty: sq.difficulty,
            bloomLevel: sq.bloomLevel,
            courseOutcome: sq.courseOutcome,
            programOutcome: sq.programOutcome || '',
            examType,
            setName: setObj.setName,
            createdAt: serverTimestamp(),
          });
          insertedCount++;
        }
      }

      setQbConsentChoice('YES');
      setQbAddedCount(insertedCount);
      setSuccess(
        insertedCount > 0
          ? `Added ${insertedCount} unique questions across Set A, Set B, and Set C to the Question Bank for ${selectedSubjectCode}!`
          : `All questions from these sets are already present in the Question Bank for ${selectedSubjectCode} (no duplicates added).`
      );
    } catch (err: any) {
      setError(`Failed to add questions to Question Bank: ${err.message}`);
    } finally {
      setAddingToQb(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Top Page Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-extrabold text-[#14243A]">
            Question Paper Generation
          </h1>
          <p className="text-xs text-[#667085] mt-1">
            Generate official Basaveshwar Engineering College (Autonomous) examination papers (Set A, Set B & Set C) strictly from your subject&apos;s real syllabus, COs, and Bloom&apos;s Taxonomy levels.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={!selectedSubjectCode}
            onClick={handleOpenSyllabusModal}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-bold text-[#14243A] hover:bg-slate-50 transition shadow-2xs disabled:opacity-50"
          >
            <Settings2 className="h-3.5 w-3.5 text-[#635BDB]" />
            <span>Configure Syllabus, Units, COs & POs</span>
          </button>

          <button
            type="button"
            onClick={() => navigate('/faculty/saved-qp')}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-100 px-3.5 py-2 text-xs font-bold text-[#14243A] hover:bg-slate-200 transition"
          >
            <FileText className="h-3.5 w-3.5 text-[#36A89A]" />
            <span>My Saved Question Papers</span>
          </button>
        </div>
      </div>

      {/* Status & Feedback Banners */}
      {success && (
        <div className="flex items-start justify-between gap-3 rounded-2xl border border-emerald-200 bg-emerald-50 p-4 text-xs font-bold text-emerald-800">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
            <span>{success}</span>
          </div>
          <button
            onClick={() => setSuccess(null)}
            className="text-emerald-700 hover:underline text-[11px]"
          >
            Dismiss
          </button>
        </div>
      )}

      {error && (
        <div className="flex items-start justify-between gap-3 rounded-2xl border border-red-200 bg-red-50 p-4 text-xs font-bold text-red-700">
          <div className="flex items-center gap-2">
            <AlertCircle className="h-4 w-4 shrink-0 text-red-600" />
            <span>{error}</span>
          </div>
          <button
            onClick={() => setError(null)}
            className="text-red-700 hover:underline text-[11px]"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* VERTICAL SINGLE-COLUMN WORKFLOW (Sections 01 through 10) */}
      <div className="space-y-6">
        
        {/* SECTION 01: Select Assigned Subject */}
        <div className="rounded-2xl border border-[#E5EAF0] bg-white p-6 shadow-xs space-y-4">
          <div className="flex items-center gap-3 border-b border-[#E5EAF0] pb-3">
            <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-[#3659C9] text-white font-extrabold text-xs">
              01
            </div>
            <div>
              <h3 className="font-display text-sm sm:text-base font-extrabold text-[#202C3C]">
                Select Assigned Subject
              </h3>
              <p className="text-xs text-[#697586]">
                Choose the subject allocated to you for examination question paper generation.
              </p>
            </div>
          </div>

          <div className="space-y-3">
            <div>
              <label className="block text-xs font-bold text-[#202C3C] uppercase tracking-wider mb-2">
                Subject Allocation <span className="text-red-500">*</span>
              </label>
              <select
                value={selectedSubjectCode}
                onChange={(e) => setSelectedSubjectCode(e.target.value)}
                className="w-full rounded-xl border border-[#E5EAF0] bg-[#F5F7FA] p-3 font-bold text-[#202C3C] text-sm focus:border-[#3659C9] focus:bg-white focus:outline-none transition cursor-pointer"
              >
                {assignedSubjects.length === 0 && (
                  <option value="">No Assigned Subjects Found</option>
                )}
                {assignedSubjects.map((s) => (
                  <option key={s.id} value={s.code}>
                    {s.code} — {s.name} (Semester {s.semester})
                  </option>
                ))}
              </select>
            </div>

            {selectedSubjectObj && (
              <div className="rounded-xl border border-[#E5EAF0] bg-[#F5F7FA] p-4 space-y-2.5 text-xs">
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                  <div>
                    <span className="block text-[#697586] font-medium">Department</span>
                    <strong className="text-[#202C3C]">{getDepartmentName(selectedSubjectObj.department)}</strong>
                  </div>
                  <div>
                    <span className="block text-[#697586] font-medium">Semester & Code</span>
                    <strong className="text-[#3659C9] font-mono">Sem {selectedSubjectObj.semester} · {selectedSubjectObj.code}</strong>
                  </div>
                  <div>
                    <span className="block text-[#697586] font-medium">Configured Units</span>
                    <strong className={(structuredSyllabus?.units?.length || 0) > 0 ? 'text-[#268F83]' : 'text-amber-700'}>
                      {structuredSyllabus?.units?.length
                        ? `Units ${structuredSyllabus.units.map((u) => u.unitNumber).join(', ')} Ready`
                        : 'Not Configured'}
                    </strong>
                  </div>
                  <div>
                    <span className="block text-[#697586] font-medium">Outcome (CO/PO) Status</span>
                    <strong className={(structuredSyllabus?.courseOutcomes?.length || 0) > 0 ? 'text-[#268F83]' : 'text-amber-700'}>
                      {structuredSyllabus?.courseOutcomes?.length
                        ? `${structuredSyllabus.courseOutcomes.length} COs Configured`
                        : 'Missing COs'}
                    </strong>
                  </div>
                </div>

                <div className="pt-2 border-t border-[#E5EAF0] flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[11px] text-[#697586]">
                    Format Reference Papers: <strong className="text-[#202C3C]">{previousPapersCount} Uploaded</strong>
                  </span>
                  <button
                    type="button"
                    onClick={handleOpenSyllabusModal}
                    className="inline-flex items-center gap-1.5 text-xs font-bold text-[#3659C9] hover:underline cursor-pointer"
                  >
                    <Settings2 className="h-3.5 w-3.5" />
                    <span>Review or Edit Syllabus & CO Mappings</span>
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>

        {/* SECTION 02: Examination Type */}
        <div className="rounded-2xl border border-[#E5EAF0] bg-white p-6 shadow-xs space-y-4">
          <div className="flex items-center gap-3 border-b border-[#E5EAF0] pb-3">
            <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-[#3659C9] text-white font-extrabold text-xs">
              02
            </div>
            <div>
              <h3 className="font-display text-sm sm:text-base font-extrabold text-[#202C3C]">
                Examination Type
              </h3>
              <p className="text-xs text-[#697586]">
                Select the official Basaveshwar Engineering College autonomous examination cycle.
              </p>
            </div>
          </div>

          <div>
            <label className="block text-xs font-bold text-[#202C3C] uppercase tracking-wider mb-2">
              Official Examination Category <span className="text-red-500">*</span>
            </label>
            <select
              value={examType}
              onChange={(e) => {
                const nextExam = e.target.value as ExamTypeKey;
                setExamType(nextExam);
                if (nextExam === 'SEE' || nextExam === 'Supplementary') {
                  if (!durationText.trim() || durationText.trim() === '1.5 Hours (90 Mins)') {
                    setDurationText('3 Hours');
                  }
                } else {
                  if (!durationText.trim() || durationText.trim() === '3 Hours') {
                    setDurationText('1.5 Hours (90 Mins)');
                  }
                }
                setGeneratedSets([]);
                setError(null);
              }}
              className="w-full rounded-xl border border-[#E5EAF0] bg-[#F5F7FA] p-3 text-sm font-bold text-[#202C3C] focus:border-[#3659C9] focus:bg-white focus:outline-none transition cursor-pointer"
            >
              {EXAM_TYPES_ORDER.map((et, idx) => (
                <option key={et} value={et}>
                  {idx + 1}. {et}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* SECTION 03: Official Examination Pattern */}
        <div className="rounded-2xl border border-[#E5EAF0] bg-white p-6 shadow-xs space-y-4">
          <div className="flex items-center gap-3 border-b border-[#E5EAF0] pb-3">
            <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-[#3659C9] text-white font-extrabold text-xs">
              03
            </div>
            <div className="flex-1 flex items-center justify-between">
              <div>
                <h3 className="font-display text-sm sm:text-base font-extrabold text-[#202C3C]">
                  Official Examination Pattern & Mark Distribution
                </h3>
                <p className="text-xs text-[#697586]">
                  Autonomous question slots and subquestion mark distribution for {examType}.
                </p>
              </div>
              <span className="rounded-full bg-[#3659C9]/10 text-[#3659C9] px-3 py-1 text-xs font-black">
                Max Marks: {activePattern.maxMarks}
              </span>
            </div>
          </div>

          {!activePattern.configured ? (
            <div className="rounded-xl border border-amber-300 bg-amber-50 p-4 space-y-2 text-xs">
              <div className="flex items-center gap-2 font-bold text-amber-900">
                <ShieldAlert className="h-4 w-4 text-amber-600" />
                <span>{examType} Pattern Not Configured</span>
              </div>
              <p className="text-amber-800">{activePattern.unconfiguredReason}</p>
              <button
                type="button"
                onClick={handleOpenPatternModal}
                className="rounded-lg bg-[#142B45] text-white px-4 py-2 font-bold hover:bg-[#203a5c] transition"
              >
                Configure Pattern
              </button>
            </div>
          ) : (
            <div className="space-y-4">
              {/* Question Slots Table / Visual Structure */}
              <div className="rounded-xl border border-[#E5EAF0] bg-[#F5F7FA] p-4 space-y-2.5">
                <p className="text-xs font-bold text-[#202C3C] uppercase tracking-wider">
                  Question Architecture ({activePattern.totalFullQuestions} Full Questions · 20 Marks Each)
                </p>
                <div
                  className={`grid grid-cols-1 ${
                    activePattern.questionSlots.length > 4
                      ? 'sm:grid-cols-2 lg:grid-cols-4'
                      : 'md:grid-cols-3'
                  } gap-3`}
                >
                  {activePattern.questionSlots.map((slot) => (
                    <div key={slot.questionNo} className="rounded-lg border border-[#E5EAF0] bg-white p-3 space-y-1">
                      <div className="flex items-center justify-between">
                        <span className="font-extrabold text-[#202C3C] text-xs">Question {slot.questionNo}</span>
                        <span className="font-mono text-xs font-bold text-[#3659C9]">{slot.totalMarks} Marks</span>
                      </div>
                      <span className="block text-[11px] font-semibold text-[#697586]">{slot.unitDividerTitle}</span>
                      <span className="block text-[10px] text-[#697586]">Allowed Unit: {slot.allowedUnits.join(', ')}</span>
                    </div>
                  ))}
                </div>
              </div>

              {/* Subquestion Mark Distribution Presets for SEE & Supplementary (8 Questions across 4 Units) */}
              {(examType === 'SEE' || examType === 'Supplementary') && (
                <div className="space-y-3 pt-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-xs font-bold text-[#202C3C] uppercase tracking-wider">
                      Subquestion Mark Splits (Q1 – Q8 · 2 Questions per Unit · 20 Marks Each)
                    </p>
                    <span className="text-[11px] text-[#697586]">
                      Flexible 20M combinations: 10+10, 8+6+6, 7+7+6, 5+5+5+5, 10+5+5, 4+4+6+6, etc.
                    </span>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                    {activePattern.questionSlots.map((slot) => {
                      const qNo = slot.questionNo;
                      const unitNo = slot.allowedUnits[0] || Math.ceil(qNo / 2);
                      const currentPreset = seePresets[qNo] || '7+6+7';
                      return (
                        <div key={qNo} className="rounded-xl border border-[#E5EAF0] bg-[#F5F7FA]/60 p-3">
                          <label className="block text-[11px] font-bold text-[#202C3C] mb-1.5">
                            Q{qNo} — Unit {unitNo} ({slot.unitDividerTitle}, 20M):
                          </label>
                          <select
                            value={currentPreset}
                            onChange={(e) =>
                              setSeePresets((prev) => ({ ...prev, [qNo]: e.target.value }))
                            }
                            className="w-full rounded-xl border border-[#E5EAF0] bg-white px-3 py-2 text-xs font-bold text-[#202C3C] cursor-pointer"
                          >
                            {SINGLE_UNIT_20_PRESETS.map((p) => (
                              <option key={p.id} value={p.id}>
                                {p.label}
                              </option>
                            ))}
                            <option value="CUSTOM">Custom Split (Sum = 20)...</option>
                          </select>
                          {currentPreset === 'CUSTOM' && (
                            <input
                              type="text"
                              value={seeCustomMarks[qNo] || ''}
                              onChange={(e) =>
                                setSeeCustomMarks((prev) => ({
                                  ...prev,
                                  [qNo]: e.target.value,
                                }))
                              }
                              placeholder="e.g. 8+6+6 or 4+4+6+6"
                              className="mt-1.5 w-full rounded-lg border border-[#E5EAF0] bg-white p-2 font-mono text-xs"
                            />
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Subquestion Mark Distribution Presets (CIE 1, CIE 2, Special CIE 1, Special CIE 2) */}
              {examType !== 'Compensatory' && examType !== 'SEE' && examType !== 'Supplementary' && (
                <div className="space-y-3 pt-2">
                  <p className="text-xs font-bold text-[#202C3C] uppercase tracking-wider">
                    Subquestion Mark Splits
                  </p>

                  <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                    <div>
                      <label className="block text-[11px] font-bold text-[#202C3C] mb-1.5">
                        Q1 Unit {activePattern.requiredUnits[0]} (20M):
                      </label>
                      <select
                        value={q1PresetId}
                        onChange={(e) => setQ1PresetId(e.target.value)}
                        className="w-full rounded-xl border border-[#E5EAF0] bg-[#F5F7FA] px-3 py-2 text-xs font-bold text-[#202C3C] cursor-pointer"
                      >
                        {SINGLE_UNIT_20_PRESETS.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.label}
                          </option>
                        ))}
                        <option value="CUSTOM">Custom Split (Sum = 20)...</option>
                      </select>
                      {q1PresetId === 'CUSTOM' && (
                        <input
                          type="text"
                          value={q1CustomMarks}
                          onChange={(e) => setQ1CustomMarks(e.target.value)}
                          placeholder="e.g. 7+6+7"
                          className="mt-1.5 w-full rounded-lg border border-[#E5EAF0] bg-white p-2 font-mono text-xs"
                        />
                      )}
                    </div>

                    <div>
                      <label className="block text-[11px] font-bold text-[#202C3C] mb-1.5">
                        Q2 Unit {activePattern.requiredUnits[1]} (20M):
                      </label>
                      <select
                        value={q2PresetId}
                        onChange={(e) => setQ2PresetId(e.target.value)}
                        className="w-full rounded-xl border border-[#E5EAF0] bg-[#F5F7FA] px-3 py-2 text-xs font-bold text-[#202C3C] cursor-pointer"
                      >
                        {SINGLE_UNIT_20_PRESETS.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.label}
                          </option>
                        ))}
                        <option value="CUSTOM">Custom Split (Sum = 20)...</option>
                      </select>
                      {q2PresetId === 'CUSTOM' && (
                        <input
                          type="text"
                          value={q2CustomMarks}
                          onChange={(e) => setQ2CustomMarks(e.target.value)}
                          placeholder="e.g. 6+6+8"
                          className="mt-1.5 w-full rounded-lg border border-[#E5EAF0] bg-white p-2 font-mono text-xs"
                        />
                      )}
                    </div>

                    <div>
                      <label className="block text-[11px] font-bold text-[#202C3C] mb-1.5">
                        Q3 Units {activePattern.requiredUnits[0]}+{activePattern.requiredUnits[1]} (20M):
                      </label>
                      <select
                        value={q3PresetId}
                        onChange={(e) => setQ3PresetId(e.target.value)}
                        className="w-full rounded-xl border border-[#E5EAF0] bg-[#F5F7FA] px-3 py-2 text-xs font-bold text-[#202C3C] cursor-pointer"
                      >
                        {DUAL_UNIT_10_10_PRESETS.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.label
                              .replace(/Unit A/g, `Unit ${activePattern.requiredUnits[0]}`)
                              .replace(/Unit B/g, `Unit ${activePattern.requiredUnits[1]}`)}
                          </option>
                        ))}
                        <option value="CUSTOM">Custom 10 + 10 Split...</option>
                      </select>
                      {q3PresetId === 'CUSTOM' && (
                        <div className="mt-1.5 grid grid-cols-2 gap-1.5">
                          <input
                            type="text"
                            value={q3CustomUnitAMarks}
                            onChange={(e) => setQ3CustomUnitAMarks(e.target.value)}
                            placeholder={`Unit ${activePattern.requiredUnits[0]} (sum=10)`}
                            className="rounded-lg border border-[#E5EAF0] bg-white p-2 font-mono text-xs"
                          />
                          <input
                            type="text"
                            value={q3CustomUnitBMarks}
                            onChange={(e) => setQ3CustomUnitBMarks(e.target.value)}
                            placeholder={`Unit ${activePattern.requiredUnits[1]} (sum=10)`}
                            className="rounded-lg border border-[#E5EAF0] bg-white p-2 font-mono text-xs"
                          />
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>

        {/* SECTION 04: Examination Details */}
        <div className="rounded-2xl border border-[#E5EAF0] bg-white p-6 shadow-xs space-y-4">
          <div className="flex items-center gap-3 border-b border-[#E5EAF0] pb-3">
            <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-[#3659C9] text-white font-extrabold text-xs">
              04
            </div>
            <div>
              <h3 className="font-display text-sm sm:text-base font-extrabold text-[#202C3C]">
                Examination Details
              </h3>
              <p className="text-xs text-[#697586]">
                Configure duration, date, and academic year printed on the question paper header.
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
            <div>
              <label className="block text-xs font-bold text-[#202C3C] uppercase tracking-wider mb-2">
                Duration (Optional)
              </label>
              <input
                type="text"
                placeholder="e.g. 1.5 Hours (90 Mins)"
                value={durationText}
                onChange={(e) => setDurationText(e.target.value)}
                className="w-full rounded-xl border border-[#E5EAF0] bg-[#F5F7FA] p-3 text-sm text-[#202C3C] focus:bg-white focus:border-[#3659C9] focus:outline-none transition"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-[#202C3C] uppercase tracking-wider mb-2">
                Exam Date (Optional)
              </label>
              <input
                type="date"
                value={examDate}
                onChange={(e) => setExamDate(e.target.value)}
                className="w-full rounded-xl border border-[#E5EAF0] bg-[#F5F7FA] p-3 text-sm text-[#202C3C] focus:bg-white focus:border-[#3659C9] focus:outline-none transition"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-[#202C3C] uppercase tracking-wider mb-2">
                Academic Year (Optional)
              </label>
              <input
                type="text"
                placeholder="e.g. 2025-2026"
                value={academicYear}
                onChange={(e) => setAcademicYear(e.target.value)}
                className="w-full rounded-xl border border-[#E5EAF0] bg-[#F5F7FA] p-3 text-sm text-[#202C3C] focus:bg-white focus:border-[#3659C9] focus:outline-none transition"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-[#202C3C] uppercase tracking-wider mb-2">
                Division (Optional)
              </label>
              <input
                type="text"
                placeholder="e.g. A"
                value={division}
                onChange={(e) => setDivision(e.target.value)}
                className="w-full rounded-xl border border-[#E5EAF0] bg-[#F5F7FA] p-3 text-sm text-[#202C3C] focus:bg-white focus:border-[#3659C9] focus:outline-none transition"
              />
            </div>
          </div>
        </div>

        {/* SECTION 05: Syllabus Unit Selection */}
        <div className="rounded-2xl border border-[#E5EAF0] bg-white p-6 shadow-xs space-y-4">
          <div className="flex items-center gap-3 border-b border-[#E5EAF0] pb-3">
            <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-[#3659C9] text-white font-extrabold text-xs">
              05
            </div>
            <div>
              <h3 className="font-display text-sm sm:text-base font-extrabold text-[#202C3C]">
                Syllabus Unit Selection
              </h3>
              <p className="text-xs text-[#697586]">
                Units mandated by autonomous regulations for {examType}: {activePattern.requiredUnits.map((u) => `Unit ${u}`).join(', ')}.
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            {[1, 2, 3, 4].map((uNum) => {
              const isRequired = activePattern.requiredUnits.includes(uNum);
              const unitData = structuredSyllabus?.units.find((u) => Number(u.unitNumber) === uNum);
              const hasContent = Boolean(unitData?.title?.trim() || unitData?.topics?.trim());

              return (
                <div
                  key={uNum}
                  className={`rounded-xl border p-3.5 space-y-2 transition ${
                    isRequired
                      ? 'border-[#3659C9] bg-[#3659C9]/5'
                      : 'border-[#E5EAF0] bg-slate-50 opacity-60'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="font-extrabold text-xs text-[#202C3C]">Unit {uNum}</span>
                    {isRequired ? (
                      <span className="rounded-full bg-[#268F83] text-white px-2 py-0.5 text-[10px] font-bold">
                        Mandatory
                      </span>
                    ) : (
                      <span className="text-[10px] text-[#697586] font-medium">Not in scope</span>
                    )}
                  </div>
                  <p className="text-xs font-semibold text-[#202C3C] line-clamp-2">
                    {unitData?.title || `Unit ${uNum} Syllabus Topics`}
                  </p>
                  <div className="text-[11px] text-[#697586]">
                    {hasContent ? (
                      <span className="text-[#268F83] font-bold flex items-center gap-1">
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        <span>Syllabus Available</span>
                      </span>
                    ) : (
                      <span className="text-amber-700 font-bold">Missing Content</span>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* SECTION 06: Examination Instructions */}
        <div className="rounded-2xl border border-[#E5EAF0] bg-white p-6 shadow-xs space-y-4">
          <div className="flex items-center gap-3 border-b border-[#E5EAF0] pb-3">
            <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-[#3659C9] text-white font-extrabold text-xs">
              06
            </div>
            <div>
              <h3 className="font-display text-sm sm:text-base font-extrabold text-[#202C3C]">
                Examination Instructions
              </h3>
              <p className="text-xs text-[#697586]">
                Official candidate instructions printed directly on the question paper below the header.
              </p>
            </div>
          </div>

          <div className="rounded-xl border border-[#E5EAF0] bg-[#F5F7FA] p-4">
            <p className="text-xs sm:text-sm font-semibold italic text-[#202C3C]">
              &ldquo;{activePattern.instructionText}&rdquo;
            </p>
          </div>
        </div>

        {/* SECTION 07: Difficulty Selection */}
        <div className="rounded-2xl border border-[#E5EAF0] bg-white p-6 shadow-xs space-y-4">
          <div className="flex items-center gap-3 border-b border-[#E5EAF0] pb-3">
            <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-[#3659C9] text-white font-extrabold text-xs">
              07
            </div>
            <div>
              <h3 className="font-display text-sm sm:text-base font-extrabold text-[#202C3C]">
                Difficulty Selection
              </h3>
              <p className="text-xs text-[#697586]">
                Target cognitive complexity and Bloom&apos;s Taxonomy distribution across question sets.
              </p>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            {DIFFICULTY_OPTIONS.map((diff) => {
              const active = difficultyOption === diff;
              const uiInfo = DIFFICULTY_BLOOM_UI_DETAILS[diff];
              return (
                <button
                  key={diff}
                  type="button"
                  onClick={() => {
                    setDifficultyOption(diff);
                    if (generatedSets.length > 0 && structuredSyllabus) {
                      setGeneratedSets((prev) =>
                        enforceDifficultyAndBloomCompliance(
                          prev,
                          structuredSyllabus,
                          diff,
                          generationCount
                        )
                      );
                    }
                  }}
                  className={`rounded-xl p-3 text-left border transition cursor-pointer ${
                    active
                      ? 'border-[#3659C9] bg-[#3659C9]/10 text-[#3659C9] shadow-xs ring-1 ring-[#3659C9]'
                      : 'border-[#E5EAF0] bg-[#F5F7FA] text-[#697586] hover:bg-slate-100'
                  }`}
                >
                  <div className="flex items-center justify-between gap-1.5">
                    <span className="block font-bold text-xs sm:text-sm text-[#202C3C]">{diff}</span>
                    <span
                      className={`inline-block rounded-md px-1.5 py-0.5 text-[10px] font-extrabold ${
                        active
                          ? 'bg-[#3659C9] text-white'
                          : 'bg-slate-200/80 text-[#202C3C]'
                      }`}
                    >
                      {uiInfo.allowedCodes}
                    </span>
                  </div>
                  <span className="block text-[11px] font-semibold text-[#697586] mt-1">
                    {uiInfo.shortBadge}
                  </span>
                </button>
              );
            })}
          </div>

          <div className="text-xs text-[#697586] bg-[#F5F7FA] p-3 rounded-xl border border-[#E5EAF0] flex flex-wrap items-center justify-between gap-2">
            <span>{DIFFICULTY_BLOOM_UI_DETAILS[difficultyOption].description}</span>
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[10px] font-bold uppercase tracking-wider text-[#202C3C]">
                Allowed Bloom&apos;s Levels:
              </span>
              {getAllowedBloomLevelsForDifficulty(difficultyOption).map((bll) => (
                <span
                  key={bll}
                  className="inline-flex items-center rounded-md bg-[#3659C9]/10 border border-[#3659C9]/30 px-2 py-0.5 text-[11px] font-bold text-[#3659C9]"
                >
                  {bll}
                </span>
              ))}
            </div>
          </div>
        </div>

        {/* SECTION 08: CO, PO and Bloom's Taxonomy Mapping */}
        <div className="rounded-2xl border border-[#E5EAF0] bg-white p-6 shadow-xs space-y-4">
          <div className="flex items-center gap-3 border-b border-[#E5EAF0] pb-3">
            <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-[#3659C9] text-white font-extrabold text-xs">
              08
            </div>
            <div>
              <h3 className="font-display text-sm sm:text-base font-extrabold text-[#202C3C]">
                CO, PO and Bloom&apos;s Taxonomy Mapping
              </h3>
              <p className="text-xs text-[#697586]">
                Outcome-Based Education (OBE) mapping for Course Outcomes, Program Outcomes, and Cognitive Levels.
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div className="rounded-xl border border-[#E5EAF0] bg-[#F5F7FA] p-3.5 space-y-1.5">
              <span className="block text-[11px] font-bold uppercase tracking-wider text-[#3659C9]">
                Course Outcomes (COs)
              </span>
              <p className="text-xs text-[#202C3C] font-semibold">
                {structuredSyllabus?.courseOutcomes?.length
                  ? structuredSyllabus.courseOutcomes.map((c) => c.code).join(', ')
                  : 'Configuring automatically from syllabus units.'}
              </p>
            </div>

            <div className="rounded-xl border border-[#E5EAF0] bg-[#F5F7FA] p-3.5 space-y-1.5">
              <span className="block text-[11px] font-bold uppercase tracking-wider text-[#3659C9]">
                Program Outcomes (POs)
              </span>
              <p className="text-xs text-[#202C3C] font-semibold">
                {hasConfiguredPOs
                  ? structuredSyllabus!.programOutcomes.map((p) => p.code).join(', ')
                  : 'PO column included if mappings exist.'}
              </p>
            </div>

            <div className="rounded-xl border border-[#E5EAF0] bg-[#F5F7FA] p-3.5 space-y-1.5">
              <span className="block text-[11px] font-bold uppercase tracking-wider text-[#3659C9]">
                Active Bloom&apos;s Levels ({difficultyOption})
              </span>
              <p className="text-xs text-[#202C3C] font-semibold">
                {getAllowedBloomLevelsForDifficulty(difficultyOption).join(', ')}
              </p>
            </div>
          </div>
        </div>

        {/* SECTION 09: Select Question Paper Sets */}
        <div className="rounded-2xl border border-[#E5EAF0] bg-white p-6 shadow-xs space-y-4">
          <div className="flex items-center gap-3 border-b border-[#E5EAF0] pb-3">
            <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-[#3659C9] text-white font-extrabold text-xs">
              09
            </div>
            <div>
              <h3 className="font-display text-sm sm:text-base font-extrabold text-[#202C3C]">
                Select Question Paper Sets
              </h3>
              <p className="text-xs text-[#697586]">
                Select any combination using checkboxes: Set A, Set B, or Set C. Only selected sets will be generated and saved.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            {PAPER_SETS.map((setName) => {
              const checked = selectedSets.includes(setName);
              return (
                <label
                  key={setName}
                  className={`inline-flex items-center gap-2.5 rounded-xl px-4 py-2.5 border text-sm font-bold cursor-pointer transition select-none ${
                    checked
                      ? 'border-[#3659C9] bg-[#3659C9]/10 text-[#3659C9] shadow-xs'
                      : 'border-[#E5EAF0] bg-[#F5F7FA] text-[#697586] hover:bg-slate-100'
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() => toggleSetSelection(setName)}
                    className="rounded border-[#CBD5E1] text-[#3659C9] focus:ring-[#3659C9] h-4 w-4 cursor-pointer"
                  />
                  <span>{setName}</span>
                </label>
              );
            })}

            <div className="flex items-center gap-2 pl-3 border-l border-[#E5EAF0]">
              <button
                type="button"
                onClick={() => setSelectedSets(['Set A', 'Set C'])}
                className="rounded-lg border border-[#E5EAF0] bg-white px-3 py-1.5 text-xs font-bold text-[#202C3C] hover:bg-slate-50 transition cursor-pointer"
              >
                Sets A + C
              </button>
              <button
                type="button"
                onClick={() => setSelectedSets(['Set A', 'Set B', 'Set C'])}
                className="rounded-lg border border-[#E5EAF0] bg-white px-3 py-1.5 text-xs font-bold text-[#202C3C] hover:bg-slate-50 transition cursor-pointer"
              >
                All (A+B+C)
              </button>
              <button
                type="button"
                onClick={() => setSelectedSets(['Set A'])}
                className="rounded-lg border border-[#E5EAF0] bg-white px-3 py-1.5 text-xs font-bold text-[#202C3C] hover:bg-slate-50 transition cursor-pointer"
              >
                Set A Only
              </button>
            </div>
          </div>
        </div>

        {/* SECTION 10: Generate Question Papers */}
        <div className="rounded-2xl border border-[#E5EAF0] bg-white p-6 shadow-xs space-y-4">
          <div className="flex items-center gap-3 border-b border-[#E5EAF0] pb-3">
            <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-[#3659C9] text-white font-extrabold text-xs">
              10
            </div>
            <div>
              <h3 className="font-display text-sm sm:text-base font-extrabold text-[#202C3C]">
                Generate Question Papers
              </h3>
              <p className="text-xs text-[#697586]">
                Generate official examination papers for {selectedSets.join(', ')} from the verified syllabus.
              </p>
            </div>
          </div>

          {!syllabusReadiness.ready && activePattern.configured && (
            <div className="rounded-xl border border-amber-300 bg-amber-50 p-4 text-xs space-y-2">
              <div className="flex items-center gap-2 font-bold text-amber-900">
                <AlertCircle className="h-4 w-4 text-amber-600 shrink-0" />
                <span>Prerequisites Missing for {selectedSubjectCode} ({examType})</span>
              </div>
              <ul className="list-disc list-inside text-amber-800 space-y-0.5">
                {syllabusReadiness.missingItems.map((item, i) => (
                  <li key={i}>{item}</li>
                ))}
              </ul>
              <button
                type="button"
                onClick={handleOpenSyllabusModal}
                className="mt-2 rounded-lg bg-[#142B45] text-white px-4 py-2 font-bold hover:bg-[#203a5c] transition cursor-pointer"
              >
                Configure Syllabus Units & COs
              </button>
            </div>
          )}

          <div className="pt-2 flex flex-col sm:flex-row items-center justify-between gap-4">
            <span className="text-xs text-[#697586]">
              Targeting: <strong className="text-[#202C3C]">{selectedSets.join(', ')}</strong> · Difficulty: <strong className="text-[#202C3C]">{difficultyOption}</strong>
            </span>

            <button
              type="button"
              onClick={handleGenerateQuestionPapers}
              disabled={
                isGenerating ||
                selectedSets.length === 0 ||
                !activePattern.configured ||
                !syllabusReadiness.ready ||
                !computedSubSplitsResult.valid
              }
              className="w-full sm:w-auto inline-flex items-center justify-center gap-2 rounded-xl bg-[#3659C9] px-8 py-3.5 text-sm font-bold text-white hover:bg-[#2e4ea8] transition shadow-xs active:scale-95 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
            >
              {isGenerating ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin text-white" />
                  <span>Generating {selectedSets.join(' & ')}...</span>
                </>
              ) : (
                <>
                  <Sparkles className="h-4 w-4 text-white" />
                  <span>
                    {generatedSets.length > 0
                      ? `Regenerate Selected Sets (${selectedSets.join(', ')})`
                      : `Generate Question Papers (${selectedSets.join(', ')})`}
                  </span>
                </>
              )}
            </button>
          </div>
        </div>

      </div>

      {/* Post-Generation Workspace: Semantic Difference Report, Set Switcher, Editor & A4 Official Paper */}
      {generatedSets.length > 0 && activeSetData && (
        <div className="space-y-6">
          {/* 1. Pairwise Semantic Difference & Similarity Report Card */}
          {similarityReport && (
            <div className="rounded-3xl border border-slate-200/90 bg-white p-6 shadow-xs space-y-4">
              <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 border-b border-slate-100 pb-3">
                <div>
                  <div className="flex items-center gap-2">
                    <Layers className="h-4 w-4 text-[#635BDB]" />
                    <h3 className="font-display text-sm font-extrabold text-[#14243A]">
                      Set A / Set B / Set C — Semantic Difference & Similarity Verification
                    </h3>
                    <span
                      className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold border ${
                        similarityReport.allPairsMeetTarget
                          ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                          : 'bg-amber-50 text-amber-800 border-amber-200'
                      }`}
                    >
                      {similarityReport.allPairsMeetTarget
                        ? `Verified: Min ${similarityReport.minSemanticDifferencePercent}% Difference (Target ≥ 60–70%)`
                        : `Needs Review: Min ${similarityReport.minSemanticDifferencePercent}% Difference`}
                    </span>
                  </div>
                  <p className="text-[11px] text-[#667085] mt-1">
                    <strong>Method:</strong> {similarityReport.methodName}
                  </p>
                </div>

                <button
                  type="button"
                  onClick={handleAutoReviseSimilarity}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-[#635BDB]/30 bg-[#635BDB]/10 px-3.5 py-2 text-xs font-bold text-[#635BDB] hover:bg-[#635BDB]/20 transition shrink-0"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  <span>Auto-Diversify / Revise Overlapping Questions</span>
                </button>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                {similarityReport.pairwise.map((pair) => (
                  <div
                    key={pair.pairLabel}
                    className={`rounded-2xl border p-4 space-y-2 ${
                      pair.meetsTarget
                        ? 'border-emerald-200 bg-emerald-50/40'
                        : 'border-amber-300 bg-amber-50/50'
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-display text-xs font-extrabold text-[#14243A]">
                        {pair.pairLabel}
                      </span>
                      <span
                        className={`font-mono text-xs font-black px-2 py-0.5 rounded ${
                          pair.meetsTarget
                            ? 'bg-emerald-100 text-emerald-900'
                            : 'bg-amber-200 text-amber-900'
                        }`}
                      >
                        {pair.semanticDifferencePercent}% Diff
                      </span>
                    </div>

                    <div className="h-2 w-full rounded-full bg-slate-200 overflow-hidden">
                      <div
                        className={`h-full ${
                          pair.meetsTarget ? 'bg-emerald-600' : 'bg-amber-500'
                        }`}
                        style={{ width: `${pair.semanticDifferencePercent}%` }}
                      />
                    </div>

                    <div className="grid grid-cols-3 gap-1 pt-1 text-[10px] text-[#667085]">
                      <div>
                        <span className="block">Concept Diff</span>
                        <strong className="text-[#14243A]">
                          {pair.conceptJaccardDifferencePercent}%
                        </strong>
                      </div>
                      <div>
                        <span className="block">TF-IDF Diff</span>
                        <strong className="text-[#14243A]">
                          {pair.tfIdfCosineDifferencePercent}%
                        </strong>
                      </div>
                      <div>
                        <span className="block">Similarity</span>
                        <strong className="text-[#14243A]">{pair.similarityPercent}%</strong>
                      </div>
                    </div>

                    {pair.overlappingQuestions.length > 0 && (
                      <div className="pt-1 text-[10px] text-amber-800 font-semibold">
                        Overlap flagged: {pair.overlappingQuestions.map((o) => `${o.labelA}↔${o.labelB} (${o.similarityPercent}%)`).join(', ')}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* 2. Validation Status & Difficulty / BLL Distribution Bar */}
          {activeSetValidation && (
            <div
              className={`rounded-3xl border p-5 shadow-xs space-y-3 ${
                activeSetValidation.valid && allSetsValidation.allValid
                  ? 'border-emerald-200 bg-white'
                  : 'border-red-300 bg-red-50/50'
              }`}
            >
              <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                <div className="flex items-center gap-2.5">
                  {activeSetValidation.valid && allSetsValidation.allValid ? (
                    <CheckCircle2 className="h-5 w-5 text-emerald-600 shrink-0" />
                  ) : (
                    <AlertCircle className="h-5 w-5 text-red-600 shrink-0" />
                  )}
                  <div>
                    <h4 className="font-display text-xs sm:text-sm font-extrabold text-[#14243A]">
                      {activeSetValidation.valid && allSetsValidation.allValid
                        ? `${activeSetTab} & All Sets Pattern Validation Passed — Ready to Save & Download PDF`
                        : `Pattern & Marks Validation Failed — Corrections Required Before Saving / Downloading PDF`}
                    </h4>
                    <p className="text-[11px] text-[#667085]">
                      Subject: <strong>{selectedSubjectCode} ({selectedSubjectObj?.name})</strong> · Exam: <strong>{examType}</strong> · Max Marks: <strong>{activePattern.maxMarks}</strong>
                    </p>
                  </div>
                </div>

                {/* Live Question Totals & Unit Totals Pills */}
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  {activePattern.questionSlots.map((slot) => {
                    const qSum = activeSetValidation.questionTotals[slot.questionNo] || 0;
                    const isOk = qSum === slot.totalMarks;
                    return (
                      <span
                        key={slot.questionNo}
                        className={`px-2.5 py-1 rounded-xl font-mono font-bold border ${
                          isOk
                            ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                            : 'bg-red-100 text-red-800 border-red-300'
                        }`}
                      >
                        Q{slot.questionNo}: {qSum}/{slot.totalMarks}M
                      </span>
                    );
                  })}

                  {activePattern.requiredUnits.map((uNo) => (
                    <span
                      key={uNo}
                      className="px-2.5 py-1 rounded-xl font-mono font-semibold bg-slate-100 text-[#14243A] border border-slate-200"
                    >
                      Unit {uNo}: {activeSetValidation.unitTotals[uNo] || 0}M
                    </span>
                  ))}
                </div>
              </div>

              {/* Validated Difficulty & Bloom Level Breakdown */}
              <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-100 text-[11px]">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-bold text-[#667085]">Validated Difficulty Mix ({activeSetTab}):</span>
                  {(['Easy', 'Medium', 'Hard'] as const).map((d) => (
                    <span
                      key={d}
                      className="rounded-lg bg-slate-100 px-2 py-0.5 font-semibold text-[#14243A]"
                    >
                      {d}: {activeSetValidation.difficultyCounts[d].count} Qs ({activeSetValidation.difficultyCounts[d].marks}M)
                    </span>
                  ))}
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="font-bold text-[#667085]">BLL Distribution:</span>
                  {BLL_LEVELS.map((bll) => {
                    const c = activeSetValidation.bllCounts[bll];
                    if (!c || c.count === 0) return null;
                    return (
                      <span
                        key={bll}
                        className="rounded-lg bg-[#635BDB]/10 px-2 py-0.5 font-semibold text-[#635BDB]"
                      >
                        {bll.split(' ')[0]}: {c.count} ({c.marks}M)
                      </span>
                    );
                  })}
                </div>
              </div>

              {/* Validation Error List if any */}
              {(!activeSetValidation.valid || !allSetsValidation.allValid) && (
                <div className="rounded-2xl border border-red-200 bg-white p-3.5 space-y-1 text-xs text-red-700">
                  <p className="font-bold">Please fix the following validation issues:</p>
                  <ul className="list-disc list-inside space-y-0.5 text-[11px]">
                    {Object.entries(allSetsValidation.errorsBySet).flatMap(
                      ([sName, errs]) =>
                        errs.map((errMsg, idx) => (
                          <li key={`${sName}_${idx}`}>{errMsg}</li>
                        ))
                    )}
                  </ul>
                </div>
              )}
            </div>
          )}

          {/* 3. Set Selection Checkboxes & Review Tabs & View Mode Switcher */}
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 bg-white p-4 rounded-2xl border border-slate-200/90 shadow-2xs">
            <div className="flex flex-wrap items-center gap-4">
              {/* Checkboxes to select which sets to generate / review / save */}
              <div className="flex items-center gap-2">
                <span className="text-xs font-bold text-[#667085]">Paper Sets:</span>
                {PAPER_SETS.map((setName) => {
                  const isChecked = selectedSets.includes(setName);
                  return (
                    <label
                      key={setName}
                      className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 border text-xs font-bold cursor-pointer transition select-none ${
                        isChecked
                          ? 'border-[#635BDB] bg-[#635BDB]/10 text-[#635BDB]'
                          : 'border-slate-200 bg-slate-50 text-[#667085] hover:bg-slate-100'
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={isChecked}
                        onChange={() => toggleSetSelection(setName)}
                        className="rounded border-slate-300 text-[#635BDB] focus:ring-[#635BDB] h-3.5 w-3.5 cursor-pointer"
                      />
                      <span>{setName}</span>
                    </label>
                  );
                })}
              </div>

              {/* Review Tabs for Generated Sets */}
              <div className="flex items-center gap-1.5 pl-3 border-l border-slate-200">
                <span className="text-xs font-bold text-[#667085]">Review:</span>
                {generatedSets
                  .filter((s) => selectedSets.includes(s.setName))
                  .map((setObj) => {
                    const setName = setObj.setName;
                    const isActive = activeSetTab === setName;
                    const setErrors = allSetsValidation.errorsBySet[setName] || [];
                    return (
                      <button
                        key={setName}
                        type="button"
                        onClick={() => setActiveSetTab(setName)}
                        className={`inline-flex items-center gap-2 rounded-xl px-3.5 py-1.5 text-xs font-extrabold transition ${
                          isActive
                            ? 'bg-[#14243A] text-white shadow-xs'
                            : 'bg-slate-100 text-[#14243A] hover:bg-slate-200'
                        }`}
                      >
                        <span>{setName}</span>
                        {setErrors.length === 0 ? (
                          <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" />
                        ) : (
                          <AlertCircle className="h-3.5 w-3.5 text-red-400" />
                        )}
                      </button>
                    );
                  })}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {/* Undo action */}
              <button
                type="button"
                onClick={handleUndo}
                disabled={historyStack.length === 0}
                title="Undo last edit"
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-bold text-[#14243A] hover:bg-slate-50 transition shadow-2xs disabled:opacity-40 disabled:cursor-not-allowed"
              >
                <Undo2 className="h-3.5 w-3.5 text-[#3659C9]" />
                <span>Undo {historyStack.length > 0 ? `(${historyStack.length})` : ''}</span>
              </button>

              {/* Swap Questions trigger */}
              <button
                type="button"
                onClick={() => handleOpenSwapModal()}
                title="Swap two subquestions within or across questions"
                className="inline-flex items-center gap-1.5 rounded-xl border border-[#3659C9]/30 bg-[#3659C9]/10 px-3 py-1.5 text-xs font-bold text-[#3659C9] hover:bg-[#3659C9]/20 transition shadow-2xs"
              >
                <ArrowLeftRight className="h-3.5 w-3.5 text-[#3659C9]" />
                <span>Swap Questions</span>
              </button>

            </div>
          </div>

          {/* Inline Workspace Feedback Banner (Visible directly above A4 Paper Preview) */}
          {error && (
            <div className="w-full max-w-4xl mx-auto flex items-start justify-between gap-3 rounded-2xl border border-red-200 bg-red-50 p-4 text-xs font-bold text-red-700 shadow-2xs">
              <div className="flex items-center gap-2">
                <AlertCircle className="h-4 w-4 shrink-0 text-red-600" />
                <span>{error}</span>
              </div>
              <button
                type="button"
                onClick={() => setError(null)}
                className="text-red-700 hover:underline text-[11px] cursor-pointer"
              >
                Dismiss
              </button>
            </div>
          )}

          {success && (
            <div className="w-full max-w-4xl mx-auto flex items-start justify-between gap-3 rounded-2xl border border-emerald-200 bg-emerald-50 p-4 text-xs font-bold text-emerald-800 shadow-2xs">
              <div className="flex items-center gap-2">
                <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
                <span>{success}</span>
              </div>
              <button
                type="button"
                onClick={() => setSuccess(null)}
                className="text-emerald-700 hover:underline text-[11px] cursor-pointer"
              >
                Dismiss
              </button>
            </div>
          )}

          {/* AI Question Depth Adaptation Review Card (Centered, if active) */}
          {multiAdaptationReview && (
            <div className="w-full max-w-4xl mx-auto">
              <div className="rounded-2xl border border-indigo-200 bg-indigo-50/80 p-5 space-y-3.5 shadow-sm animate-in fade-in duration-200">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-indigo-100 pb-2.5">
                  <div className="flex items-center gap-2">
                    <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-[#3659C9] text-white">
                      <Sparkles className="h-4 w-4" />
                    </div>
                    <div>
                      <h4 className="font-display text-sm font-bold text-indigo-950">
                        {multiAdaptationReview.isAddSubQuestionFlow
                          ? `AI New Sub-Question & 20-Mark Redistribution Review — Question ${multiAdaptationReview.questionNo} (${multiAdaptationReview.setName})`
                          : multiAdaptationReview.isSwapFlow
                          ? `Swapped Questions & 20/20 Marks Redistribution Review — ${
                              multiAdaptationReview.questionNos && multiAdaptationReview.questionNos.length > 1
                                ? `Questions ${multiAdaptationReview.questionNos.join(' & ')}`
                                : `Question ${multiAdaptationReview.questionNo}`
                            } (${multiAdaptationReview.setName})`
                          : `AI Question Adaptation Review — Question ${multiAdaptationReview.questionNo} (${multiAdaptationReview.setName})`}
                      </h4>
                      <p className="text-xs text-indigo-800">
                        {multiAdaptationReview.isAddSubQuestionFlow
                          ? 'A new syllabus-aligned sub-question was generated and existing marks were redistributed to strictly total 20/20. Review and confirm the proposed question statements below.'
                          : multiAdaptationReview.isSwapFlow
                          ? 'Marks across all affected subquestions were automatically recalculated to strictly total 20/20 per full question while preserving unit-wise distribution. Question wording, Bloom\'s level, and difficulty have been adapted to match the new marks.'
                          : 'Marks were automatically balanced to 20/20. Review and confirm AI-adapted question statements matching the revised marks before applying.'}
                      </p>
                    </div>
                  </div>
                  <span className="font-mono text-xs font-bold px-2.5 py-1 rounded-lg bg-emerald-100 text-emerald-800 border border-emerald-300">
                    {multiAdaptationReview.swapSummary || 'Total: 20/20 — Valid'}
                  </span>
                </div>

                <div className="space-y-3">
                  {multiAdaptationReview.items.map((item) => (
                    <div
                      key={item.subId}
                      className="rounded-xl border border-indigo-100 bg-white p-3.5 space-y-2 text-xs shadow-2xs"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <span className="font-mono font-bold text-xs px-2 py-0.5 rounded bg-slate-100 text-[#14243A]">
                            {item.questionNo ? `Q${item.questionNo} ` : ''}Subquestion [{item.subLabel}]
                          </span>
                          {item.isNewSubQuestion ? (
                            <span className="font-mono text-xs font-bold px-2 py-0.5 rounded bg-emerald-100 text-emerald-800 border border-emerald-300">
                              NEW SUB-QUESTION ({item.newMarks}M)
                            </span>
                          ) : (
                            <span className="font-mono text-xs font-bold text-[#3659C9]">
                              {item.oldMarks}M → {item.newMarks}M
                              {item.isTrigger
                                ? multiAdaptationReview.isSwapFlow
                                  ? ' (Swapped)'
                                  : ' (Faculty Edit)'
                                : ' (Auto-Balanced)'}
                            </span>
                          )}
                          {item.unitNumber && (
                            <span className="text-[11px] text-slate-500 font-semibold">
                              Unit {item.unitNumber}
                            </span>
                          )}
                          {item.courseOutcome && (
                            <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-slate-100 text-slate-700">
                              {item.courseOutcome}
                            </span>
                          )}
                          {item.programOutcome && (
                            <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-slate-100 text-slate-700">
                              {item.programOutcome}
                            </span>
                          )}
                        </div>

                        <div className="flex items-center gap-2">
                          {item.difficulty && (
                            <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-slate-100 text-slate-700">
                              {item.difficulty}
                            </span>
                          )}
                          {item.suggestedBloom && (
                            <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-indigo-50 text-indigo-700 border border-indigo-200">
                              Bloom: {item.suggestedBloom}
                            </span>
                          )}
                          {item.applied && (
                            <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-emerald-50 text-emerald-700 border border-emerald-200 flex items-center gap-1">
                              <CheckCircle2 className="h-3 w-3" />
                              Applied
                            </span>
                          )}
                        </div>
                      </div>

                      {item.loading ? (
                        <div className="flex items-center gap-2 py-2 text-indigo-700">
                          <Loader2 className="h-4 w-4 animate-spin text-[#3659C9]" />
                          <span className="text-xs">
                            {item.isNewSubQuestion
                              ? `Generating new syllabus-aligned sub-question for ${item.newMarks} marks...`
                              : `Refining question wording and answer depth for ${item.newMarks} marks...`}
                          </span>
                        </div>
                      ) : (
                        <div className="space-y-2">
                          <div>
                            <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block mb-0.5">
                              {item.isNewSubQuestion
                                ? 'Selected Syllabus Topic & Unit Context:'
                                : `Original Statement (${item.oldMarks} Marks):`}
                            </span>
                            <p
                              className={`text-xs p-2 rounded-lg border ${
                                item.isNewSubQuestion
                                  ? 'text-indigo-900 bg-indigo-50/50 border-indigo-100 font-medium'
                                  : 'text-slate-500 line-through bg-slate-50 border-slate-100'
                              }`}
                            >
                              {item.originalText}
                            </p>
                          </div>

                          <div>
                            <div className="flex items-center justify-between mb-1">
                              <span className="text-[10px] font-bold text-[#3659C9] uppercase tracking-wider">
                                {item.isNewSubQuestion
                                  ? `AI Generated Sub-Question (${item.newMarks} Marks):`
                                  : `Adapted Statement (${item.newMarks} Marks):`}
                              </span>
                              <span className="text-[10px] text-slate-400">
                                (Editable by Faculty)
                              </span>
                            </div>
                            <textarea
                              rows={2}
                              value={item.revisedText}
                              onChange={(e) => handleUpdateReviewItemText(item.subId, e.target.value)}
                              className="w-full rounded-lg border border-indigo-200 bg-indigo-50/30 p-2 text-xs font-medium text-slate-900 focus:bg-white focus:border-[#3659C9] focus:outline-none"
                            />
                          </div>

                          {item.rationale && (
                            <p className="text-[11px] text-slate-500 italic">💡 {item.rationale}</p>
                          )}

                          {!item.applied && (
                            <div className="flex justify-end pt-1">
                              <button
                                type="button"
                                onClick={() => handleApplySingleAdaptedQuestion(item.subId)}
                                className="inline-flex items-center gap-1 text-[11px] font-bold text-[#3659C9] hover:text-[#2e4ea8] px-2.5 py-1 rounded-lg hover:bg-indigo-50 transition cursor-pointer"
                              >
                                <CheckCircle2 className="h-3.5 w-3.5" />
                                <span>Apply This Question Only</span>
                              </button>
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  ))}
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-indigo-100">
                  <button
                    type="button"
                    onClick={handleUndoRedistribution}
                    className="px-3 py-1.5 text-xs font-semibold text-slate-600 hover:text-slate-800 rounded-xl hover:bg-slate-200/50 transition cursor-pointer flex items-center gap-1.5"
                  >
                    <RotateCcw className="h-3.5 w-3.5 text-slate-500" />
                    <span>
                      {multiAdaptationReview.isAddSubQuestionFlow
                        ? 'Cancel New Sub-Question & Revert'
                        : multiAdaptationReview.isSwapFlow
                        ? 'Undo Swap & Marks Redistribution'
                        : 'Undo Marks Redistribution'}
                    </span>
                  </button>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={handleKeepOriginalWordingFromReview}
                      className="px-3 py-1.5 text-xs font-bold text-slate-600 hover:bg-slate-100 rounded-xl transition cursor-pointer"
                    >
                      Keep Original Statements
                    </button>
                    <button
                      type="button"
                      onClick={handleApplyAllAdaptedQuestions}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-[#3659C9] hover:bg-[#2e4ea8] px-4 py-1.5 text-xs font-bold text-white shadow-xs transition cursor-pointer"
                    >
                      <CheckCircle2 className="h-4 w-4" />
                      <span>Confirm & Apply All Revised Questions</span>
                    </button>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* 4. Official A4 Portrait Question Paper View (Centered Main Focus) */}
          <div className="w-full max-w-4xl mx-auto space-y-3">
            <div className="flex items-center justify-between px-1">
              <div className="flex items-center gap-2">
                <span className="text-xs font-extrabold uppercase tracking-wider text-[#14243A]">
                  Official A4 Portrait Question Paper ({activeSetTab})
                </span>
                <span className="text-[11px] font-bold text-[#3659C9] bg-[#3659C9]/10 px-2 py-0.5 rounded-md">
                  Active Set Preview
                </span>
              </div>
              <span className="text-[11px] text-[#667085]">
                Use the <strong>Edit</strong>, <strong>Swap</strong>, and <strong>Delete</strong> buttons inside the table to modify questions directly
              </span>
            </div>

            <OfficialQuestionPaperView
              meta={paperMetadata}
              set={activeSetData}
              pattern={activePattern}
              editable={true}
              activeEditingId={editingSubId || inlineEditingSubId}
              onEditSubQuestion={(sq) => setInlineEditingSubId(sq.id)}
              onSwapQuestion={(sq) => handleOpenSwapModal(sq)}
              onAddSubQuestion={(qNum) => handleAddSubQuestion(qNum)}
              onDeleteSubQuestion={(subId) => handleRemoveSubQuestion(subId)}
            />
          </div>

          {/* 5. Post-Generation Actions & Question Bank Consent Card */}
          <div className="rounded-3xl border border-slate-200/90 bg-white p-6 shadow-sm space-y-5">
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 border-b border-slate-100 pb-4">
              <div>
                <h3 className="font-display text-base font-extrabold text-[#14243A]">
                  Save & Export A4 PDF Question Paper
                </h3>
                <p className="text-xs text-[#667085] mt-0.5">
                  Save directly to My Saved Question Papers or export vector A4 PDFs without requiring HOD approval.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2.5">
                {/* Save Question Paper (Draft / Saved) */}
                <button
                  type="button"
                  onClick={handleSaveQuestionPaper}
                  disabled={saving || approving || !allSetsValidation.allValid}
                  className="inline-flex items-center gap-2 rounded-xl bg-[#14243A] px-4 py-2.5 text-xs font-bold text-white hover:bg-[#1f334f] transition shadow-xs disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  {saving ? (
                    <Loader2 className="h-4 w-4 animate-spin text-[#D5B779]" />
                  ) : (
                    <Save className="h-4 w-4 text-[#D5B779]" />
                  )}
                  <span>Save Question Paper</span>
                </button>

                {/* Approve Question Paper (Direct Approval - No HOD required) */}
                <button
                  type="button"
                  onClick={handleApproveQuestionPaper}
                  disabled={approving || saving || !allSetsValidation.allValid}
                  className="inline-flex items-center gap-2 rounded-xl bg-emerald-700 px-4 py-2.5 text-xs font-bold text-white hover:bg-emerald-800 transition shadow-xs disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  {approving ? (
                    <Loader2 className="h-4 w-4 animate-spin text-white" />
                  ) : (
                    <ShieldCheck className="h-4 w-4 text-emerald-300" />
                  )}
                  <span>Approve Question Paper</span>
                </button>

                {/* Download PDF (Active Set) */}
                <button
                  type="button"
                  onClick={() =>
                    exportSingleSetToPdf(paperMetadata, activeSetData, activePattern)
                  }
                  disabled={!activeSetValidation?.valid}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-xs font-bold text-[#14243A] hover:bg-slate-50 transition shadow-2xs disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  <Download className="h-4 w-4 text-[#635BDB]" />
                  <span>Download PDF ({activeSetTab})</span>
                </button>

                {/* Download PDF (Selected Sets) */}
                <button
                  type="button"
                  onClick={() => {
                    const toExport = generatedSets.filter((s) => selectedSets.includes(s.setName));
                    if (toExport.length === 1) {
                      exportSingleSetToPdf(paperMetadata, toExport[0], activePattern);
                    } else {
                      exportAllSetsToPdf(paperMetadata, toExport, activePattern);
                    }
                  }}
                  disabled={!allSetsValidation.allValid}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-xs font-bold text-[#14243A] hover:bg-slate-50 transition shadow-2xs disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  <Download className="h-4 w-4 text-[#36A89A]" />
                  <span>Download PDF ({selectedSets.join(', ')})</span>
                </button>
              </div>
            </div>

            {/* Question Bank Consent Prompt */}
            <div className="rounded-2xl border border-slate-200 bg-slate-50/80 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="flex items-start gap-3">
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#635BDB]/10 text-[#635BDB]">
                  <Database className="h-4 w-4" />
                </div>
                <div>
                  <h4 className="font-display text-xs sm:text-sm font-extrabold text-[#14243A]">
                    Do you want to add these questions to the Question Bank?
                  </h4>
                  <p className="text-[11px] text-[#667085] mt-0.5">
                    {qbConsentChoice === 'YES'
                      ? `Added ${qbAddedCount ?? 0} unique questions with Subject, Unit, Marks, Difficulty, CO, and BLL metadata to the Question Bank.`
                      : qbConsentChoice === 'NO'
                      ? 'You chose No. No questions were added to the Question Bank.'
                      : 'Select Yes to save the validated questions from Set A, Set B, and Set C to your subject Question Bank (duplicates are skipped automatically).'}
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  disabled={addingToQb || !allSetsValidation.allValid}
                  onClick={() => handleQuestionBankConsent('YES')}
                  className={`inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-bold transition ${
                    qbConsentChoice === 'YES'
                      ? 'bg-emerald-600 text-white'
                      : 'bg-[#14243A] text-white hover:bg-[#1f334f]'
                  } disabled:opacity-50`}
                >
                  {addingToQb ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <CheckCircle2 className="h-3.5 w-3.5 text-[#36A89A]" />
                  )}
                  <span>Yes, Add to Question Bank</span>
                </button>

                <button
                  type="button"
                  disabled={addingToQb}
                  onClick={() => handleQuestionBankConsent('NO')}
                  className={`rounded-xl border px-4 py-2 text-xs font-bold transition ${
                    qbConsentChoice === 'NO'
                      ? 'border-slate-400 bg-slate-200 text-[#14243A]'
                      : 'border-slate-300 bg-white text-[#667085] hover:bg-slate-100'
                  }`}
                >
                  No
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Modal 1: Subject Syllabus, Units, COs & POs Configuration */}
      {showSyllabusConfigModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-xs">
          <div className="w-full max-w-3xl max-h-[90vh] overflow-y-auto rounded-3xl border border-slate-200 bg-white p-6 shadow-2xl space-y-5">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div>
                <h3 className="font-display text-base font-bold text-[#14243A]">
                  Configure Subject Syllabus, Units, COs & POs — {selectedSubjectCode}
                </h3>
                <p className="text-[11px] text-[#667085]">
                  {selectedSubjectObj?.name} · Enter or extract the real syllabus units, Course Outcomes (COs), and optional Program Outcomes (POs).
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowSyllabusConfigModal(false)}
                className="rounded-lg px-2 py-1 text-xs font-bold text-slate-500 hover:bg-slate-100"
              >
                ✕
              </button>
            </div>

            {syllabusDoc?.fileUrl && (
              <div className="flex items-center justify-between rounded-2xl border border-[#635BDB]/20 bg-[#635BDB]/5 p-3 text-xs">
                <div>
                  <span className="font-bold text-[#14243A]">Uploaded Syllabus Document: </span>
                  <span className="text-[#635BDB] font-medium">{syllabusDoc.fileName}</span>
                </div>
                <button
                  type="button"
                  disabled={extractingPdf}
                  onClick={handleExtractFromUploadedSyllabus}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-[#635BDB] px-3 py-1.5 text-xs font-bold text-white hover:bg-[#524ac4] transition"
                >
                  {extractingPdf ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Sparkles className="h-3.5 w-3.5" />
                  )}
                  <span>Extract Units & COs from Uploaded File</span>
                </button>
              </div>
            )}

            <form onSubmit={handleSaveSyllabusModal} className="space-y-5 text-xs">
              {/* Extraction Review & Status Preview */}
              {extractionDiagnostics && (
                <div
                  className={`rounded-2xl border p-3.5 space-y-2 ${
                    extractionDiagnostics.isComplete
                      ? 'border-emerald-200 bg-emerald-50/70'
                      : 'border-amber-200 bg-amber-50/80'
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-display text-xs font-extrabold text-[#14243A]">
                      Extraction Review Summary — Please Verify Before Saving
                    </span>
                    <div className="flex flex-wrap items-center gap-1.5">
                      {[1, 2, 3, 4].map((uNum) => {
                        const isFound = extractionDiagnostics.foundUnits.includes(uNum);
                        return (
                          <span
                            key={uNum}
                            className={`rounded-lg px-2 py-0.5 text-[10px] font-bold border ${
                              isFound
                                ? 'bg-emerald-100/80 text-emerald-800 border-emerald-300'
                                : 'bg-red-100/80 text-red-800 border-red-300'
                            }`}
                          >
                            Unit {uNum}: {isFound ? 'Extracted' : 'Missing'}
                          </span>
                        );
                      })}
                      <span
                        className={`rounded-lg px-2 py-0.5 text-[10px] font-bold border ${
                          extractionDiagnostics.extractedCOCount > 0
                            ? 'bg-emerald-100/80 text-emerald-800 border-emerald-300'
                            : 'bg-amber-100/80 text-amber-800 border-amber-300'
                        }`}
                      >
                        COs: {extractionDiagnostics.extractedCOCount} Found
                      </span>
                    </div>
                  </div>
                  {extractionDiagnostics.warnings.length > 0 && (
                    <ul className="list-disc pl-4 space-y-0.5 text-[11px] font-medium text-amber-900">
                      {extractionDiagnostics.warnings.map((w, wIdx) => (
                        <li key={wIdx}>{w}</li>
                      ))}
                    </ul>
                  )}
                </div>
              )}

              {/* Units 1 - 4 */}
              <div className="space-y-3">
                <h4 className="font-display text-xs font-extrabold uppercase tracking-wider text-[#14243A]">
                  Syllabus Units (Unit 1 – Unit 4)
                </h4>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  {editUnits.map((u, idx) => {
                    const isEmptyUnit = !u.title.trim() && !u.topics.trim();
                    return (
                      <div
                        key={u.unitNumber}
                        className={`rounded-2xl border p-3 space-y-2 ${
                          extractionDiagnostics && isEmptyUnit
                            ? 'border-amber-300 bg-amber-50/40'
                            : 'border-slate-200 bg-slate-50/70'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-bold text-[#14243A]">UNIT - {u.unitNumber}</span>
                          <input
                            type="text"
                            placeholder="Teaching Hours (e.g. 10 Hrs.)"
                            value={u.hours || ''}
                            onChange={(e) => {
                              const next = [...editUnits];
                              next[idx] = { ...next[idx], hours: e.target.value };
                              setEditUnits(next);
                            }}
                            className="w-40 rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] font-semibold text-[#14243A]"
                          />
                        </div>
                        <input
                          type="text"
                          placeholder={`Unit ${u.unitNumber} Title`}
                          value={u.title}
                          onChange={(e) => {
                            const next = [...editUnits];
                            next[idx] = { ...next[idx], title: e.target.value };
                            setEditUnits(next);
                          }}
                          className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-semibold text-[#14243A]"
                        />
                        <textarea
                          rows={3}
                          placeholder={`Unit ${u.unitNumber} syllabus topics (comma or semicolon separated)...`}
                          value={u.topics}
                          onChange={(e) => {
                            const next = [...editUnits];
                            next[idx] = { ...next[idx], topics: e.target.value };
                            setEditUnits(next);
                          }}
                          className="w-full rounded-lg border border-slate-200 bg-white p-2 text-xs text-[#14243A]"
                        />
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Course Outcomes (COs) */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <div>
                    <h4 className="font-display text-xs font-extrabold uppercase tracking-wider text-[#14243A]">
                      Course Outcomes (COs)
                    </h4>
                    <p className="text-[11px] text-[#667085]">
                      Assign a CO to a unit only when specified in the syllabus or confirmed by faculty.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      setEditCOs([
                        ...editCOs,
                        {
                          code: `CO${editCOs.length + 1}`,
                          description: '',
                          mappedUnits: [],
                        },
                      ])
                    }
                    className="text-[11px] font-bold text-[#635BDB] hover:underline"
                  >
                    + Add CO
                  </button>
                </div>

                <div className="space-y-2">
                  {editCOs.map((co, idx) => (
                    <div
                      key={idx}
                      className="flex flex-col sm:flex-row items-start sm:items-center gap-2 rounded-xl border border-slate-200 bg-slate-50/70 p-2.5"
                    >
                      <input
                        type="text"
                        value={co.code}
                        onChange={(e) => {
                          const next = [...editCOs];
                          next[idx] = { ...next[idx], code: e.target.value.toUpperCase() };
                          setEditCOs(next);
                        }}
                        className="w-20 rounded-lg border border-slate-200 bg-white px-2 py-1.5 font-mono font-bold text-[#14243A]"
                        placeholder="CO1"
                      />
                      <input
                        type="text"
                        value={co.description}
                        onChange={(e) => {
                          const next = [...editCOs];
                          next[idx] = { ...next[idx], description: e.target.value };
                          setEditCOs(next);
                        }}
                        className="flex-grow w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[#14243A]"
                        placeholder={`Official description for ${co.code}...`}
                      />
                      <select
                        value={co.mappedUnits?.[0] ?? ''}
                        onChange={(e) => {
                          const val = e.target.value;
                          const next = [...editCOs];
                          next[idx] = {
                            ...next[idx],
                            mappedUnits: val ? [Number(val)] : [],
                          };
                          setEditCOs(next);
                        }}
                        className="rounded-lg border border-slate-200 bg-white px-2 py-1.5 font-semibold text-[#14243A]"
                      >
                        <option value="">Unit (Optional / Confirm)</option>
                        {[1, 2, 3, 4].map((u) => (
                          <option key={u} value={u}>
                            Unit {u}
                          </option>
                        ))}
                      </select>
                      {editCOs.length > 1 && (
                        <button
                          type="button"
                          onClick={() => setEditCOs(editCOs.filter((_, i) => i !== idx))}
                          className="p-1 text-red-500 hover:bg-red-50 rounded"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              </div>

              {/* Optional Program Outcomes (POs) */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <div>
                    <h4 className="font-display text-xs font-extrabold uppercase tracking-wider text-[#14243A]">
                      Configured Program Outcomes (POs) — Optional
                    </h4>
                    <p className="text-[11px] text-[#667085]">
                      Only add POs if valid PO mapping data is configured for this subject.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      setEditPOs([
                        ...editPOs,
                        { code: `PO${editPOs.length + 1}`, description: '' },
                      ])
                    }
                    className="text-[11px] font-bold text-[#635BDB] hover:underline"
                  >
                    + Add PO
                  </button>
                </div>

                {editPOs.length > 0 && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {editPOs.map((po, idx) => (
                      <div
                        key={idx}
                        className="flex items-center gap-2 rounded-xl border border-slate-200 bg-slate-50/70 p-2"
                      >
                        <input
                          type="text"
                          value={po.code}
                          onChange={(e) => {
                            const next = [...editPOs];
                            next[idx] = { ...next[idx], code: e.target.value.toUpperCase() };
                            setEditPOs(next);
                          }}
                          className="w-16 rounded-lg border border-slate-200 bg-white px-2 py-1 font-mono font-bold text-[#14243A]"
                          placeholder="PO1"
                        />
                        <input
                          type="text"
                          value={po.description || ''}
                          onChange={(e) => {
                            const next = [...editPOs];
                            next[idx] = { ...next[idx], description: e.target.value };
                            setEditPOs(next);
                          }}
                          className="flex-grow rounded-lg border border-slate-200 bg-white px-2 py-1 text-[#14243A]"
                          placeholder="PO Description (optional)"
                        />
                        <button
                          type="button"
                          onClick={() => setEditPOs(editPOs.filter((_, i) => i !== idx))}
                          className="p-1 text-red-500 hover:bg-red-50 rounded"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setShowSyllabusConfigModal(false)}
                  className="rounded-xl border border-slate-200 px-4 py-2 font-bold text-[#667085]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingSyllabusConfig}
                  className="inline-flex items-center gap-2 rounded-xl bg-[#14243A] px-5 py-2 font-bold text-white hover:bg-[#1f334f]"
                >
                  {savingSyllabusConfig ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin text-[#D5B779]" />
                      <span>Saving...</span>
                    </>
                  ) : (
                    <span>Save Subject Syllabus & Mappings</span>
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal 2: Official Pattern Configuration for SEE / Supplementary */}
      {showPatternConfigModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-xs">
          <div className="w-full max-w-2xl max-h-[90vh] overflow-y-auto rounded-3xl border border-slate-200 bg-white p-6 shadow-2xl space-y-5">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div>
                <h3 className="font-display text-base font-bold text-[#14243A]">
                  Configure Official {examType} Examination Pattern
                </h3>
                <p className="text-[11px] text-[#667085]">
                  Provide the official college pattern for {examType}. No values are assumed or pre-filled.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowPatternConfigModal(false)}
                className="rounded-lg px-2 py-1 text-xs font-bold text-slate-500 hover:bg-slate-100"
              >
                ✕
              </button>
            </div>

            <form onSubmit={handleSaveCustomPattern} className="space-y-4 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-[#14243A] mb-1">
                    Maximum Marks *
                  </label>
                  <input
                    type="number"
                    required
                    min={1}
                    placeholder="Enter official max marks"
                    value={patMaxMarks}
                    onChange={(e) => setPatMaxMarks(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 bg-slate-50 p-2.5 font-mono font-bold text-[#14243A]"
                  />
                </div>
                <div>
                  <label className="block font-bold text-[#14243A] mb-1">
                    Official Duration
                  </label>
                  <input
                    type="text"
                    placeholder="e.g. 3 Hours"
                    value={patDuration}
                    onChange={(e) => setPatDuration(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 bg-slate-50 p-2.5 text-[#14243A]"
                  />
                </div>
              </div>

              <div>
                <label className="block font-bold text-[#14243A] mb-1">
                  Official Instruction / Answer-Choice Line *
                </label>
                <input
                  type="text"
                  required
                  placeholder="Enter exact instruction line to appear on the question paper..."
                  value={patInstruction}
                  onChange={(e) => setPatInstruction(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 p-2.5 text-[#14243A]"
                />
              </div>

              <div>
                <label className="block font-bold text-[#14243A] mb-1.5">
                  Required Syllabus Units Coverage *
                </label>
                <div className="flex flex-wrap gap-2">
                  {[1, 2, 3, 4].map((u) => {
                    const selected = patRequiredUnits.includes(u);
                    return (
                      <button
                        key={u}
                        type="button"
                        onClick={() =>
                          setPatRequiredUnits(
                            selected
                              ? patRequiredUnits.filter((x) => x !== u)
                              : [...patRequiredUnits, u].sort()
                          )
                        }
                        className={`rounded-xl px-3 py-1.5 font-bold border transition ${
                          selected
                            ? 'bg-[#14243A] text-white border-[#14243A]'
                            : 'bg-slate-50 text-[#667085] border-slate-200'
                        }`}
                      >
                        Unit {u}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <label className="font-bold text-[#14243A]">
                    Full Question Slots *
                  </label>
                  <button
                    type="button"
                    onClick={() =>
                      setPatQuestionSlots([
                        ...patQuestionSlots,
                        {
                          questionNo: patQuestionSlots.length + 1,
                          unitDividerTitle: `UNIT-${Math.min(4, patQuestionSlots.length + 1)}`,
                          totalMarks: 20,
                          unitNumber: Math.min(4, patQuestionSlots.length + 1),
                        },
                      ])
                    }
                    className="text-[11px] font-bold text-[#635BDB] hover:underline"
                  >
                    + Add Full Question Slot
                  </button>
                </div>

                {patQuestionSlots.length === 0 ? (
                  <p className="text-[11px] text-[#667085] italic">
                    Click &ldquo;+ Add Full Question Slot&rdquo; to define each question&apos;s unit heading and marks.
                  </p>
                ) : (
                  <div className="space-y-2">
                    {patQuestionSlots.map((slot, idx) => (
                      <div
                        key={idx}
                        className="grid grid-cols-12 gap-2 items-center rounded-xl border border-slate-200 bg-slate-50 p-2"
                      >
                        <div className="col-span-2 font-mono font-bold text-[#14243A]">
                          Q{idx + 1}
                        </div>
                        <div className="col-span-4">
                          <input
                            type="text"
                            value={slot.unitDividerTitle}
                            onChange={(e) => {
                              const next = [...patQuestionSlots];
                              next[idx] = { ...next[idx], unitDividerTitle: e.target.value };
                              setPatQuestionSlots(next);
                            }}
                            placeholder="Unit Divider Heading"
                            className="w-full rounded-lg border border-slate-200 bg-white px-2 py-1 text-xs"
                          />
                        </div>
                        <div className="col-span-3">
                          <select
                            value={slot.unitNumber}
                            onChange={(e) => {
                              const next = [...patQuestionSlots];
                              next[idx] = { ...next[idx], unitNumber: Number(e.target.value) };
                              setPatQuestionSlots(next);
                            }}
                            className="w-full rounded-lg border border-slate-200 bg-white px-2 py-1 text-xs font-semibold"
                          >
                            {[1, 2, 3, 4].map((u) => (
                              <option key={u} value={u}>
                                Unit {u}
                              </option>
                            ))}
                          </select>
                        </div>
                        <div className="col-span-2">
                          <input
                            type="number"
                            min={1}
                            value={slot.totalMarks}
                            onChange={(e) => {
                              const next = [...patQuestionSlots];
                              next[idx] = { ...next[idx], totalMarks: Number(e.target.value) };
                              setPatQuestionSlots(next);
                            }}
                            className="w-full rounded-lg border border-slate-200 bg-white px-2 py-1 font-mono text-xs font-bold"
                          />
                        </div>
                        <div className="col-span-1 text-right">
                          <button
                            type="button"
                            onClick={() =>
                              setPatQuestionSlots(patQuestionSlots.filter((_, i) => i !== idx))
                            }
                            className="p-1 text-red-500 hover:bg-red-50 rounded"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setShowPatternConfigModal(false)}
                  className="rounded-xl border border-slate-200 px-4 py-2 font-bold text-[#667085]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingPatternConfig}
                  className="rounded-xl bg-[#14243A] px-5 py-2 font-bold text-white hover:bg-[#1f334f]"
                >
                  {savingPatternConfig ? 'Saving...' : `Save Official ${examType} Pattern`}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
      {/* Modal 3: Swap Questions Modal */}
      {showSwapModal && activeSetData && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-xs">
          <div className="w-full max-w-2xl max-h-[90vh] overflow-y-auto rounded-3xl border border-slate-200 bg-white p-6 shadow-2xl space-y-5 animate-in fade-in zoom-in-95 duration-150">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div className="flex items-center gap-2.5">
                <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#3659C9]/10 text-[#3659C9]">
                  <ArrowLeftRight className="h-5 w-5" />
                </div>
                <div>
                  <h3 className="font-display text-base font-extrabold text-[#14243A]">
                    Swap Questions &amp; Recalculate 20/20 Marks ({activeSetTab})
                  </h3>
                  <p className="text-xs text-[#667085]">
                    Swap two subquestions or full questions. Marks are automatically recalculated so every full question strictly totals 20/20 marks.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowSwapModal(false)}
                className="rounded-lg p-1 text-slate-400 hover:text-slate-600 hover:bg-slate-100 transition cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {/* Swap Mode Toggle: Subquestions vs Full Questions */}
            <div className="grid grid-cols-2 gap-2 rounded-2xl bg-slate-100 p-1.5 text-xs font-bold">
              <button
                type="button"
                onClick={() => {
                  setSwapMode('SUBQUESTION');
                  setSwapManualMarksMap({});
                }}
                className={`rounded-xl py-2 px-3 transition cursor-pointer ${
                  swapMode === 'SUBQUESTION'
                    ? 'bg-white text-[#14243A] shadow-xs'
                    : 'text-[#667085] hover:text-[#14243A]'
                }`}
              >
                Swap Subquestions (e.g. 1a ↔ 2a)
              </button>
              <button
                type="button"
                onClick={() => {
                  setSwapMode('FULL_QUESTION');
                  setSwapManualMarksMap({});
                }}
                className={`rounded-xl py-2 px-3 transition cursor-pointer ${
                  swapMode === 'FULL_QUESTION'
                    ? 'bg-white text-[#14243A] shadow-xs'
                    : 'text-[#667085] hover:text-[#14243A]'
                }`}
              >
                Swap Full Questions (20M ↔ 20M)
              </button>
            </div>

            <div className="space-y-4 text-xs">
              {swapMode === 'SUBQUESTION' ? (
                <>
                  {/* Subquestion A Selector */}
                  <div className="space-y-1.5">
                    <label className="block text-xs font-bold text-[#14243A]">
                      Select Subquestion 1:
                    </label>
                    <select
                      value={swapTargetAId || ''}
                      onChange={(e) => {
                        const newAId = e.target.value;
                        setSwapTargetAId(newAId);
                        setSwapManualMarksMap({});
                        const newSqA = activeSetData.subQuestions.find((s) => s.id === newAId);
                        const curSqB = activeSetData.subQuestions.find((s) => s.id === swapTargetBId);
                        if (newSqA && (!curSqB || curSqB.id === newAId)) {
                          const compatible =
                            activeSetData.subQuestions.find(
                              (s) =>
                                s.id !== newAId &&
                                s.questionNo !== newSqA.questionNo &&
                                Number(s.unitNumber) === Number(newSqA.unitNumber)
                            ) ||
                            activeSetData.subQuestions.find(
                              (s) => s.id !== newAId && s.questionNo === newSqA.questionNo
                            ) ||
                            activeSetData.subQuestions.find((s) => s.id !== newAId);
                          if (compatible) setSwapTargetBId(compatible.id);
                        }
                      }}
                      className="w-full rounded-xl border border-slate-200 bg-slate-50 p-2.5 font-semibold text-[#14243A] focus:bg-white focus:border-[#3659C9] focus:outline-none"
                    >
                      {activeSetData.subQuestions.map((sq) => (
                        <option key={sq.id} value={sq.id}>
                          Q{sq.questionNo} [{sq.subLabel}] · Unit {sq.unitNumber} · {sq.marks}M · {sq.courseOutcome} · {sq.bloomLevel.split(' ')[0]} —{' '}
                          {sq.questionText.slice(0, 52)}...
                        </option>
                      ))}
                    </select>
                  </div>

                  {/* Subquestion B Selector */}
                  <div className="space-y-1.5">
                    <label className="block text-xs font-bold text-[#14243A]">
                      Select Subquestion 2 to Swap With:
                    </label>
                    <select
                      value={swapTargetBId || ''}
                      onChange={(e) => {
                        setSwapTargetBId(e.target.value);
                        setSwapManualMarksMap({});
                      }}
                      className="w-full rounded-xl border border-slate-200 bg-slate-50 p-2.5 font-semibold text-[#14243A] focus:bg-white focus:border-[#3659C9] focus:outline-none"
                    >
                      {(() => {
                        const selectedSqA = activeSetData.subQuestions.find((s) => s.id === swapTargetAId);
                        const slotA = selectedSqA
                          ? activePattern.questionSlots.find((s) => s.questionNo === selectedSqA.questionNo)
                          : null;
                        return activeSetData.subQuestions.map((sq) => {
                          const slotB = activePattern.questionSlots.find((s) => s.questionNo === sq.questionNo);
                          const sameQ = selectedSqA ? sq.questionNo === selectedSqA.questionNo : false;
                          const unitMatch = selectedSqA
                            ? sameQ
                              ? (slotA?.unitSplits?.length || 0) > 1
                                ? Number(sq.unitNumber) === Number(selectedSqA.unitNumber)
                                : true
                              : (slotA ? slotA.allowedUnits.includes(Number(sq.unitNumber)) : true) &&
                                (slotB ? slotB.allowedUnits.includes(Number(selectedSqA.unitNumber)) : true) &&
                                (((slotA?.unitSplits?.length || 0) > 1 || (slotB?.unitSplits?.length || 0) > 1)
                                  ? Number(sq.unitNumber) === Number(selectedSqA.unitNumber)
                                  : true)
                            : true;
                          return (
                            <option key={sq.id} value={sq.id}>
                              {unitMatch ? '✓ ' : '⚠ (Unit Mismatch) '}Q{sq.questionNo} [{sq.subLabel}] · Unit {sq.unitNumber} · {sq.marks}M · {sq.courseOutcome} · {sq.bloomLevel.split(' ')[0]} —{' '}
                              {sq.questionText.slice(0, 48)}...
                            </option>
                          );
                        });
                      })()}
                    </select>
                  </div>

                  {/* Mark Redistribution Mode Selector when swapping subquestions across questions or with different marks */}
                  {(() => {
                    const sqA = activeSetData.subQuestions.find((s) => s.id === swapTargetAId);
                    const sqB = activeSetData.subQuestions.find((s) => s.id === swapTargetBId);
                    if (!sqA || !sqB || sqA.id === sqB.id) return null;
                    const marksDiffer = Number(sqA.marks) !== Number(sqB.marks);
                    const crossQuestion = sqA.questionNo !== sqB.questionNo;
                    if (!marksDiffer && !crossQuestion) return null;

                    return (
                      <div className="rounded-2xl border border-slate-200 bg-slate-50 p-3.5 space-y-2.5">
                        <div className="flex items-center justify-between">
                          <span className="font-bold text-[#14243A] text-xs">
                            20-Mark Recalculation &amp; Redistribution Strategy:
                          </span>
                          <span className="font-mono text-[10px] font-bold px-2 py-0.5 rounded bg-[#3659C9]/10 text-[#3659C9]">
                            Strict 20/20 Rule
                          </span>
                        </div>
                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                          <button
                            type="button"
                            onClick={() => setSwapRedistributionMode('AUTO_REDISTRIBUTE')}
                            className={`rounded-xl border p-2.5 text-left transition cursor-pointer ${
                              swapRedistributionMode === 'AUTO_REDISTRIBUTE'
                                ? 'border-[#3659C9] bg-[#3659C9]/10 text-[#14243A]'
                                : 'border-slate-200 bg-white text-[#667085] hover:bg-slate-50'
                            }`}
                          >
                            <span className="block font-bold text-xs text-[#14243A]">
                              Auto-Redistribute Siblings
                            </span>
                            <span className="block text-[10px] text-[#667085] mt-0.5">
                              Keep swapped question marks if valid &amp; auto-balance sibling subquestions to 20/20
                            </span>
                          </button>

                          <button
                            type="button"
                            onClick={() => setSwapRedistributionMode('MATCH_SLOT')}
                            className={`rounded-xl border p-2.5 text-left transition cursor-pointer ${
                              swapRedistributionMode === 'MATCH_SLOT'
                                ? 'border-[#3659C9] bg-[#3659C9]/10 text-[#14243A]'
                                : 'border-slate-200 bg-white text-[#667085] hover:bg-slate-50'
                            }`}
                          >
                            <span className="block font-bold text-xs text-[#14243A]">
                              Adopt Target Slot Marks
                            </span>
                            <span className="block text-[10px] text-[#667085] mt-0.5">
                              Swapped questions adopt each slot&apos;s marks ({sqB.marks}M &amp; {sqA.marks}M) and adapt wording
                            </span>
                          </button>

                          <button
                            type="button"
                            onClick={() => {
                              // Pre-fill manual marks map from current auto plan so faculty can fine-tune
                              if (swapPlan && Object.keys(swapManualMarksMap).length === 0) {
                                const initMap: Record<string, number> = {};
                                swapPlan.questionSummaries.forEach((qInfo: any) => {
                                  qInfo.subItems.forEach((s: any) => {
                                    initMap[s.subId] = s.newMarks;
                                  });
                                });
                                setSwapManualMarksMap(initMap);
                              }
                              setSwapRedistributionMode('MANUAL');
                            }}
                            className={`rounded-xl border p-2.5 text-left transition cursor-pointer ${
                              swapRedistributionMode === 'MANUAL'
                                ? 'border-[#3659C9] bg-[#3659C9]/10 text-[#14243A]'
                                : 'border-slate-200 bg-white text-[#667085] hover:bg-slate-50'
                            }`}
                          >
                            <span className="block font-bold text-xs text-[#14243A]">
                              Adjust Marks Manually
                            </span>
                            <span className="block text-[10px] text-[#667085] mt-0.5">
                              Manually specify marks for each subquestion to total 20/20
                            </span>
                          </button>
                        </div>
                      </div>
                    );
                  })()}
                </>
              ) : (
                <>
                  {/* Full Question A Selector */}
                  <div className="space-y-1.5">
                    <label className="block text-xs font-bold text-[#14243A]">
                      Select Full Question 1 (20 Marks):
                    </label>
                    <select
                      value={swapFullQNoA}
                      onChange={(e) => {
                        const qA = Number(e.target.value);
                        setSwapFullQNoA(qA);
                        setSwapManualMarksMap({});
                        if (swapFullQNoB === qA) {
                          const slotA = activePattern.questionSlots.find((s) => s.questionNo === qA);
                          const otherSlot =
                            activePattern.questionSlots.find(
                              (s) =>
                                s.questionNo !== qA &&
                                JSON.stringify([...s.allowedUnits].sort()) ===
                                  JSON.stringify([...(slotA?.allowedUnits || [])].sort())
                            ) || activePattern.questionSlots.find((s) => s.questionNo !== qA);
                          if (otherSlot) setSwapFullQNoB(otherSlot.questionNo);
                        }
                      }}
                      className="w-full rounded-xl border border-slate-200 bg-slate-50 p-2.5 font-semibold text-[#14243A] focus:bg-white focus:border-[#3659C9] focus:outline-none"
                    >
                      {activePattern.questionSlots.map((slot) => {
                        const subs = activeSetData.subQuestions.filter((s) => s.questionNo === slot.questionNo);
                        const total = subs.reduce((acc, s) => acc + (Number(s.marks) || 0), 0);
                        return (
                          <option key={slot.questionNo} value={slot.questionNo}>
                            Question {slot.questionNo} ({slot.unitDividerTitle || `Units ${slot.allowedUnits.join(', ')}`}) · {subs.length} Subquestions ({subs.map((s) => `${s.marks}M`).join(' + ')} = {total}/20M)
                          </option>
                        );
                      })}
                    </select>
                  </div>

                  {/* Full Question B Selector */}
                  <div className="space-y-1.5">
                    <label className="block text-xs font-bold text-[#14243A]">
                      Select Full Question 2 to Swap With (20 Marks):
                    </label>
                    <select
                      value={swapFullQNoB}
                      onChange={(e) => {
                        setSwapFullQNoB(Number(e.target.value));
                        setSwapManualMarksMap({});
                      }}
                      className="w-full rounded-xl border border-slate-200 bg-slate-50 p-2.5 font-semibold text-[#14243A] focus:bg-white focus:border-[#3659C9] focus:outline-none"
                    >
                      {activePattern.questionSlots.map((slot) => {
                        const slotA = activePattern.questionSlots.find((s) => s.questionNo === swapFullQNoA);
                        const unitsMatch =
                          slotA &&
                          JSON.stringify([...slotA.allowedUnits].sort()) ===
                            JSON.stringify([...slot.allowedUnits].sort()) &&
                          JSON.stringify(
                            [...(slotA.unitSplits || [])].sort((a, b) => a.unit - b.unit)
                          ) ===
                            JSON.stringify(
                              [...(slot.unitSplits || [])].sort((a, b) => a.unit - b.unit)
                            );
                        const subs = activeSetData.subQuestions.filter((s) => s.questionNo === slot.questionNo);
                        const total = subs.reduce((acc, s) => acc + (Number(s.marks) || 0), 0);
                        return (
                          <option key={slot.questionNo} value={slot.questionNo}>
                            {unitsMatch ? '✓ ' : '⚠ (Unit Pattern Differs) '}Question {slot.questionNo} ({slot.unitDividerTitle || `Units ${slot.allowedUnits.join(', ')}`}) · {subs.length} Subquestions ({subs.map((s) => `${s.marks}M`).join(' + ')} = {total}/20M)
                          </option>
                        );
                      })}
                    </select>
                  </div>
                </>
              )}

              {/* Live 20/20 Recalculation & Pattern Validation Preview */}
              {swapPlan && (
                <div className="space-y-3">
                  {swapPlan.errorReason && swapPlan.questionSummaries.length === 0 && (
                    <div className="rounded-xl border border-red-300 bg-red-50 p-3.5 text-xs text-red-900 space-y-1">
                      <div className="flex items-center gap-2 font-bold">
                        <AlertCircle className="h-4 w-4 text-red-600 shrink-0" />
                        <span>Pattern &amp; Unit Boundary Constraint</span>
                      </div>
                      <p className="text-[11px] text-red-800">{swapPlan.errorReason}</p>
                    </div>
                  )}

                  {(!swapPlan.canAutoRedistribute || !swapPlan.valid) &&
                    swapPlan.questionSummaries.length > 0 && (
                      <div className="rounded-xl border border-amber-300 bg-amber-50 p-3.5 text-xs text-amber-950 space-y-2">
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2 font-bold text-amber-900">
                            <AlertCircle className="h-4 w-4 text-amber-600 shrink-0" />
                            <span>Faculty Confirmation / Manual Mark Adjustment Required</span>
                          </div>
                          {swapRedistributionMode !== 'MANUAL' && (
                            <button
                              type="button"
                              onClick={() => {
                                const initMap: Record<string, number> = {};
                                swapPlan.questionSummaries.forEach((qInfo: any) => {
                                  qInfo.subItems.forEach((s: any) => {
                                    initMap[s.subId] = s.newMarks;
                                  });
                                });
                                setSwapManualMarksMap(initMap);
                                setSwapRedistributionMode('MANUAL');
                              }}
                              className="rounded-lg bg-amber-800 px-2.5 py-1 text-[11px] font-bold text-white hover:bg-amber-900 transition cursor-pointer shrink-0"
                            >
                              Adjust Marks Manually
                            </button>
                          )}
                        </div>
                        <p className="text-[11px] text-amber-800">
                          {swapPlan.errorReason ||
                            'Please adjust subquestion marks below so that every full question strictly totals 20/20 marks and satisfies unit-wise mark splits.'}
                        </p>
                      </div>
                    )}

                  {swapPlan.questionSummaries.length > 0 && (
                    <div
                      className={`rounded-2xl border p-4 space-y-3 ${
                        swapPlan.valid
                          ? 'border-emerald-200 bg-emerald-50/60'
                          : 'border-amber-200 bg-amber-50/40'
                      }`}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-emerald-200/60 pb-2">
                        <div className="flex items-center gap-1.5 font-bold text-[#14243A]">
                          {swapPlan.valid ? (
                            <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" />
                          ) : (
                            <AlertCircle className="h-4 w-4 text-amber-600 shrink-0" />
                          )}
                          <span>
                            {swapPlan.valid
                              ? '20/20 Marks Validation Passed — Ready to Swap'
                              : 'Recalculated Question Totals Preview'}
                          </span>
                        </div>
                        <span
                          className={`font-mono text-[11px] font-bold px-2.5 py-0.5 rounded-lg border ${
                            swapPlan.valid
                              ? 'bg-emerald-100 text-emerald-800 border-emerald-300'
                              : 'bg-amber-100 text-amber-900 border-amber-300'
                          }`}
                        >
                          {swapPlan.questionSummaries
                            .map((q: any) => `Q${q.questionNo}: ${q.totalMarks}/${q.targetTotal}M`)
                            .join(' · ')}{' '}
                          {swapPlan.valid ? '✓ (20/20 Valid)' : '— Needs 20/20'}
                        </span>
                      </div>

                      <div className="grid grid-cols-1 gap-3">
                        {swapPlan.questionSummaries.map((qInfo: any) => (
                          <div
                            key={qInfo.questionNo}
                            className="rounded-xl border border-slate-200 bg-white p-3 space-y-2 shadow-2xs"
                          >
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <span className="font-display text-xs font-extrabold text-[#14243A]">
                                Question {qInfo.questionNo} After Swap
                              </span>
                              <div className="flex flex-wrap items-center gap-1.5">
                                {qInfo.unitBreakdown.map((ub: any) => (
                                  <span
                                    key={ub.unit}
                                    className={`font-mono text-[10px] font-bold px-2 py-0.5 rounded border ${
                                      ub.valid
                                        ? 'bg-slate-100 text-slate-700 border-slate-200'
                                        : 'bg-red-50 text-red-700 border-red-200'
                                    }`}
                                  >
                                    Unit {ub.unit}: {ub.actual}/{ub.target}M {ub.valid ? '✓' : '✗'}
                                  </span>
                                ))}
                                <span
                                  className={`font-mono text-[11px] font-bold px-2 py-0.5 rounded border ${
                                    qInfo.is20MValid
                                      ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                                      : 'bg-red-50 text-red-800 border-red-200'
                                  }`}
                                >
                                  Total: {qInfo.totalMarks}/{qInfo.targetTotal} — {qInfo.is20MValid ? '20/20 Valid' : 'Invalid'}
                                </span>
                              </div>
                            </div>

                            <div className="space-y-1.5">
                              {qInfo.subItems.map((s: any) => (
                                <div
                                  key={s.subId}
                                  className={`flex flex-col sm:flex-row sm:items-center justify-between gap-2 rounded-lg border p-2 text-[11px] ${
                                    s.marksChanged
                                      ? 'border-indigo-200 bg-indigo-50/40'
                                      : 'border-slate-100 bg-slate-50/70'
                                  }`}
                                >
                                  <div className="space-y-0.5 flex-1 min-w-0">
                                    <div className="flex flex-wrap items-center gap-1.5">
                                      <span className="font-mono font-bold text-[#14243A]">
                                        [{s.newSubLabel}]
                                      </span>
                                      {s.oldSubLabel !== s.newSubLabel && (
                                        <span className="text-[10px] font-semibold text-[#3659C9]">
                                          (from {s.oldSubLabel})
                                        </span>
                                      )}
                                      <span className="text-[10px] font-semibold text-slate-500">
                                        Unit {s.unitNumber} · {s.courseOutcome} · {(s.newBloom || '').split(' ')[0]} · {s.newDifficulty}
                                      </span>
                                      {s.marksChanged && (
                                        <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-indigo-100 text-indigo-800">
                                          Wording &amp; Depth Adapted
                                        </span>
                                      )}
                                    </div>
                                    <p className="text-slate-700 truncate">{s.adaptedText}</p>
                                  </div>

                                  <div className="flex items-center gap-2 shrink-0">
                                    {swapRedistributionMode === 'MANUAL' ? (
                                      <div className="flex items-center gap-1">
                                        <span className="text-[10px] text-slate-400 font-mono">
                                          {s.oldMarks}M →
                                        </span>
                                        <input
                                          type="number"
                                          min={2}
                                          max={20}
                                          value={
                                            swapManualMarksMap[s.subId] !== undefined
                                              ? swapManualMarksMap[s.subId]
                                              : s.newMarks
                                          }
                                          onChange={(e) => {
                                            const val = Math.max(1, Math.min(20, Number(e.target.value) || 0));
                                            setSwapManualMarksMap((prev) => ({
                                              ...prev,
                                              [s.subId]: val,
                                            }));
                                          }}
                                          className="w-16 rounded-lg border border-indigo-300 bg-white px-2 py-1 font-mono text-xs font-bold text-[#14243A] text-center focus:border-[#3659C9] focus:outline-none"
                                        />
                                        <span className="font-mono font-bold text-xs text-[#14243A]">M</span>
                                      </div>
                                    ) : (
                                      <span
                                        className={`font-mono font-bold px-2 py-0.5 rounded ${
                                          s.marksChanged
                                            ? 'bg-[#3659C9] text-white'
                                            : 'bg-slate-200/80 text-[#14243A]'
                                        }`}
                                      >
                                        {s.marksChanged ? `${s.oldMarks}M → ${s.newMarks}M` : `${s.newMarks}M`}
                                      </span>
                                    )}
                                  </div>
                                </div>
                              ))}
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>

            <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setShowSwapModal(false)}
                className="rounded-xl border border-slate-200 px-4 py-2 font-bold text-[#667085] hover:bg-slate-50 transition cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleExecuteSwap}
                disabled={!swapPlan || !swapPlan.valid}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#3659C9] px-5 py-2 font-bold text-white hover:bg-[#2e4ea8] transition shadow-xs disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
              >
                <ArrowLeftRight className="h-4 w-4" />
                <span>Confirm Swap &amp; Apply 20/20 Marks</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal 4: Inline Subquestion Editor Modal (Direct Edit from A4 Paper Table) */}
      {inlineEditingSubId && activeSetData && (() => {
        const sq = activeSetData.subQuestions.find((s) => s.id === inlineEditingSubId);
        if (!sq) return null;
        const slot = activePattern.questionSlots.find((s) => s.questionNo === sq.questionNo);
        const subList = activeSetData.subQuestions.filter((s) => s.questionNo === sq.questionNo);
        const qSum = subList.reduce((acc, s) => acc + (Number(s.marks) || 0), 0);
        const is20MValid = qSum === (slot?.totalMarks || 20);
        const proposal = aiAdaptationProposals[sq.id];
        const unitBreakdown = (slot?.unitSplits || []).map((us) => {
          const uSum = subList
            .filter((s) => Number(s.unitNumber) === us.unit)
            .reduce((acc, s) => acc + (Number(s.marks) || 0), 0);
          return {
            unit: us.unit,
            target: us.marks,
            actual: uSum,
            valid: uSum === us.marks,
          };
        });
        const allUnitsMatch = unitBreakdown.every((ub) => ub.valid);
        const isStrictlyValid = is20MValid && allUnitsMatch;
        const remainingMarks = (slot?.totalMarks || 20) - qSum;

        return (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-xs">
            <div className="w-full max-w-2xl max-h-[90vh] overflow-y-auto rounded-3xl border border-slate-200 bg-white p-6 shadow-2xl space-y-5 animate-in fade-in zoom-in-95 duration-150">
              <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                <div className="flex items-center gap-2.5">
                  <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#3659C9]/10 text-[#3659C9]">
                    <Edit3 className="h-5 w-5" />
                  </div>
                  <div>
                    <h3 className="font-display text-base font-extrabold text-[#14243A]">
                      Edit Subquestion {sq.subLabel} (Question {sq.questionNo} · {activeSetTab})
                    </h3>
                    <p className="text-xs text-[#667085]">
                      Modifying marks recalculates the question total and adapts cognitive depth and Bloom&apos;s level.
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setInlineEditingSubId(null)}
                  className="rounded-lg p-1 text-slate-400 hover:text-slate-600 hover:bg-slate-100 transition cursor-pointer"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>

              {/* Live Question Total & Unit Split Status Bar */}
              <div className="space-y-2 rounded-2xl p-3 border text-xs bg-slate-50 border-slate-200">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-bold text-[#14243A]">
                    Question {sq.questionNo} Total: <span className="font-mono text-sm">{qSum}/20 Marks</span>
                  </span>
                  <div className="flex items-center gap-2">
                    {(() => {
                      const badge = formatLiveTotalBadge(qSum, slot?.totalMarks || 20, allUnitsMatch);
                      return (
                        <span
                          className={`px-2.5 py-1 rounded-lg border font-mono font-bold ${badge.colorClass}`}
                        >
                          {badge.text}
                        </span>
                      );
                    })()}
                    <span
                      className={`font-semibold font-mono text-[11px] ${
                        remainingMarks === 0
                          ? 'text-emerald-700'
                          : remainingMarks > 0
                          ? 'text-amber-700'
                          : 'text-red-700'
                      }`}
                    >
                      {remainingMarks === 0
                        ? '0M Available (Balanced)'
                        : remainingMarks > 0
                        ? `${remainingMarks}M Available`
                        : `${Math.abs(remainingMarks)}M Over Limit`}
                    </span>
                  </div>
                </div>

                {unitBreakdown.length > 0 && (
                  <div className="flex flex-wrap items-center gap-2 pt-1.5 border-t border-slate-200 text-[11px]">
                    <span className="font-bold text-[#667085] text-[10px] uppercase tracking-wider">
                      Unit Split:
                    </span>
                    {unitBreakdown.map((ub) => (
                      <span
                        key={ub.unit}
                        className={`px-2 py-0.5 rounded font-mono font-bold text-[10px] border ${
                          ub.valid
                            ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                            : 'bg-amber-50 text-amber-900 border-amber-300'
                        }`}
                      >
                        Unit {ub.unit}: {ub.actual}/{ub.target}M {ub.valid ? '✓' : `(${ub.target - ub.actual > 0 ? `+${ub.target - ub.actual}M` : `${ub.actual - ub.target}M over`})`}
                      </span>
                    ))}
                  </div>
                )}
              </div>

              {/* Multi-Question AI Adaptation Review Card inside Modal */}
              {multiAdaptationReview && multiAdaptationReview.questionNo === sq.questionNo && (
                <div className="rounded-2xl border border-indigo-200 bg-indigo-50/80 p-4 space-y-3 text-xs">
                  <div className="flex items-center justify-between border-b border-indigo-100 pb-2">
                    <div className="flex items-center gap-1.5 font-bold text-indigo-950">
                      <Sparkles className="h-4 w-4 text-[#3659C9]" />
                      <span>AI Question Depth Adaptation Review (20/20 Marks)</span>
                    </div>
                    <span className="font-mono text-[10px] font-bold px-2 py-0.5 rounded bg-emerald-100 text-emerald-800 border border-emerald-300">
                      Total: 20/20 — Valid
                    </span>
                  </div>

                  <p className="text-[11px] text-indigo-900">
                    Marks were balanced to 20/20. Review and confirm the AI-adapted question statements for all affected subquestions:
                  </p>

                  <div className="space-y-2.5 max-h-60 overflow-y-auto pr-1">
                    {multiAdaptationReview.items.map((item) => (
                      <div
                        key={item.subId}
                        className="rounded-xl border border-indigo-100 bg-white p-2.5 space-y-1.5 text-xs"
                      >
                        <div className="flex items-center justify-between">
                          <span className="font-mono font-bold text-xs text-[#14243A]">
                            [{item.subLabel}] · {item.oldMarks}M → {item.newMarks}M
                            {item.isTrigger ? ' (Faculty)' : ' (Auto)'}
                          </span>
                          {item.suggestedBloom && (
                            <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-indigo-50 text-indigo-700">
                              {item.suggestedBloom}
                            </span>
                          )}
                        </div>

                        {item.loading ? (
                          <div className="flex items-center gap-2 py-1 text-indigo-700">
                            <Loader2 className="h-3.5 w-3.5 animate-spin text-[#3659C9]" />
                            <span className="text-[11px]">Adapting statement for {item.newMarks} marks...</span>
                          </div>
                        ) : (
                          <div className="space-y-1.5">
                            <p className="text-[11px] text-slate-400 line-through">{item.originalText}</p>
                            <textarea
                              rows={2}
                              value={item.revisedText}
                              onChange={(e) => handleUpdateReviewItemText(item.subId, e.target.value)}
                              className="w-full rounded-lg border border-indigo-200 bg-indigo-50/20 p-1.5 text-xs font-medium text-slate-900 focus:bg-white focus:outline-none"
                            />
                            {item.rationale && (
                              <p className="text-[10px] text-slate-500 italic">💡 {item.rationale}</p>
                            )}
                          </div>
                        )}
                      </div>
                    ))}
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-indigo-100">
                    <button
                      type="button"
                      onClick={handleUndoRedistribution}
                      className="px-2.5 py-1 text-xs font-semibold text-slate-600 hover:text-slate-800 rounded-lg hover:bg-slate-200/50 transition cursor-pointer flex items-center gap-1"
                    >
                      <RotateCcw className="h-3 w-3 text-slate-500" />
                      <span>Undo</span>
                    </button>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setMultiAdaptationReview(null)}
                        className="px-2.5 py-1 text-xs font-bold text-slate-600 hover:bg-slate-100 rounded-lg transition cursor-pointer"
                      >
                        Keep Current Wording
                      </button>
                      <button
                        type="button"
                        onClick={handleApplyAllAdaptedQuestions}
                        className="inline-flex items-center gap-1 rounded-xl bg-[#3659C9] hover:bg-[#2e4ea8] px-3.5 py-1 text-xs font-bold text-white shadow-xs transition cursor-pointer"
                      >
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        <span>Apply All Revised Questions</span>
                      </button>
                    </div>
                  </div>
                </div>
              )}

              {/* Automatic Redistribution Proposal Banner inside Modal (if manual proposal exists) */}
              {redistributionProposal && redistributionProposal.questionNo === sq.questionNo && !multiAdaptationReview && (
                <div
                  className={`rounded-2xl border p-3.5 space-y-2 text-xs transition ${
                    redistributionProposal.possible
                      ? 'border-emerald-300 bg-emerald-50/90 text-emerald-950'
                      : 'border-amber-300 bg-amber-50 text-amber-950'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-1.5 font-bold">
                      {redistributionProposal.possible ? (
                        <Sparkles className="h-4 w-4 text-emerald-600" />
                      ) : (
                        <AlertCircle className="h-4 w-4 text-amber-600" />
                      )}
                      <span>
                        {redistributionProposal.possible
                          ? `Automatic 20-Mark Redistribution Available`
                          : `Redistribution Required`}
                      </span>
                    </div>
                    <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-white/80 border border-slate-200">
                      Target: 20/20M
                    </span>
                  </div>

                  {redistributionProposal.possible ? (
                    <>
                      <p className="text-[11px] text-emerald-900">
                        Remaining marks can be redistributed among other subquestions to maintain exactly 20 marks:
                      </p>
                      <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                        {redistributionProposal.changes.map((ch) => (
                          <span
                            key={ch.subId}
                            className={`px-2 py-1 rounded-lg font-mono text-[11px] font-bold border ${
                              ch.isTrigger
                                ? 'bg-[#3659C9] text-white border-[#3659C9]'
                                : 'bg-white text-emerald-900 border-emerald-200'
                            }`}
                          >
                            {ch.subLabel}: {ch.oldMarks}M → {ch.newMarks}M
                            {ch.isTrigger ? ' (Faculty)' : ` (${ch.newMarks - ch.oldMarks > 0 ? `+${ch.newMarks - ch.oldMarks}` : ch.newMarks - ch.oldMarks}M)`}
                          </span>
                        ))}
                      </div>
                      <div className="flex items-center justify-end gap-2 pt-2 border-t border-emerald-200">
                        <button
                          type="button"
                          onClick={() => setRedistributionProposal(null)}
                          className="px-2.5 py-1 text-xs font-semibold text-slate-600 hover:text-slate-800 rounded-lg hover:bg-slate-200/50 transition cursor-pointer"
                        >
                          Dismiss / Keep Manual
                        </button>
                        <button
                          type="button"
                          onClick={handleApplyRedistributionProposal}
                          className="px-3 py-1 text-xs font-bold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg shadow-2xs transition cursor-pointer flex items-center gap-1"
                        >
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          <span>Apply Redistribution (20/20)</span>
                        </button>
                      </div>
                    </>
                  ) : (
                    <div className="space-y-1.5 text-[11px] text-amber-900">
                      <p>{redistributionProposal.reason}</p>
                      <div className="flex items-center justify-end pt-1">
                        <button
                          type="button"
                          onClick={() => setRedistributionProposal(null)}
                          className="px-2.5 py-1 text-xs font-bold text-amber-800 hover:bg-amber-100 rounded-lg transition cursor-pointer"
                        >
                          Adjust Marks Manually
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* Form Controls */}
              <div className="space-y-4 text-xs">
                {/* Question Statement */}
                <div className="space-y-1.5">
                  <label className="block text-xs font-bold text-[#14243A]">
                    Question Statement:
                  </label>
                  <textarea
                    rows={3}
                    value={sq.questionText}
                    onChange={(e) => {
                      const newText = e.target.value;
                      const suggestedBloom = inferBloomLevelFromQuestionText(newText, sq.difficulty);
                      updateSubQuestionInActiveSet(sq.id, (prev) =>
                        normalizeAndValidatePracticalSubQuestion(
                          {
                            ...prev,
                            questionText: newText,
                            bloomLevel: suggestedBloom,
                          },
                          prev.questionNo
                        )
                      );
                    }}
                    placeholder="Enter full question statement..."
                    className="w-full rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs text-[#14243A] focus:bg-white focus:border-[#3659C9] focus:outline-none"
                  />
                </div>

                {/* Attached Practical Artifacts (Code / Graph / Table) Controls */}
                {(sq.diagramData || sq.tableData || sq.codeSnippet !== undefined) && (
                  <div className="rounded-xl border border-slate-200 bg-slate-50/80 p-3 space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] font-bold text-[#14243A]">
                        Attached Problem Representation ({sq.questionCategory || 'PRACTICAL'})
                      </span>
                      <div className="flex items-center gap-2">
                        {sq.diagramData && (
                          <button
                            type="button"
                            onClick={() =>
                              updateSubQuestionInActiveSet(sq.id, (prev) => ({
                                ...prev,
                                diagramData: undefined,
                              }))
                            }
                            className="text-[10px] font-semibold text-red-600 hover:underline cursor-pointer"
                          >
                            Remove Graph
                          </button>
                        )}
                        {sq.tableData && (
                          <button
                            type="button"
                            onClick={() =>
                              updateSubQuestionInActiveSet(sq.id, (prev) => ({
                                ...prev,
                                tableData: undefined,
                              }))
                            }
                            className="text-[10px] font-semibold text-red-600 hover:underline cursor-pointer"
                          >
                            Remove Table
                          </button>
                        )}
                      </div>
                    </div>
                    {sq.codeSnippet !== undefined && (
                      <div className="space-y-1">
                        <label className="block text-[10px] font-bold text-[#667085]">
                          Program / Code Snippet:
                        </label>
                        <textarea
                          rows={3}
                          value={sq.codeSnippet || ''}
                          onChange={(e) => {
                            const val = e.target.value;
                            updateSubQuestionInActiveSet(sq.id, (prev) => ({
                              ...prev,
                              codeSnippet: val || undefined,
                            }));
                          }}
                          className="w-full rounded-lg border border-slate-200 bg-white p-2 font-mono text-[11px] text-[#14243A]"
                        />
                      </div>
                    )}
                  </div>
                )}

                {/* Marks & Quick Marks Selection */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <label className="block text-xs font-bold text-[#14243A]">
                      Marks (1-20):
                    </label>
                    <span className="text-[11px] text-[#667085]">
                      Changing marks triggers GenAI question depth adaptation
                    </span>
                  </div>
                  <div className="flex items-center gap-3">
                    <input
                      type="number"
                      min={1}
                      max={20}
                      value={sq.marks}
                      onChange={(e) => handleMarksChange(sq, Number(e.target.value))}
                      className="w-24 rounded-xl border border-slate-200 bg-slate-50 p-2 font-mono font-bold text-[#3659C9] text-base"
                    />
                    <div className="flex flex-wrap items-center gap-1.5">
                      {[3, 4, 5, 6, 7, 8, 10, 12].map((mVal) => (
                        <button
                          key={mVal}
                          type="button"
                          onClick={() => handleMarksChange(sq, mVal)}
                          className={`px-2 py-1 rounded-lg text-xs font-mono font-bold border transition cursor-pointer ${
                            sq.marks === mVal
                              ? 'bg-[#3659C9] text-white border-[#3659C9]'
                              : 'bg-slate-100 text-[#14243A] border-slate-200 hover:bg-slate-200'
                          }`}
                        >
                          {mVal}M
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                {/* GenAI Adaptation Proposal inside modal */}
                {proposal && (
                  <div className="rounded-xl border border-indigo-200 bg-indigo-50/80 p-3.5 space-y-2 text-xs">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-1.5 font-bold text-indigo-950">
                        <Sparkles className="h-4 w-4 text-[#3659C9]" />
                        <span>AI Question Depth Adaptation ({proposal.originalMarks}M → {proposal.newMarks}M)</span>
                      </div>
                      {proposal.suggestedBloom && (
                        <span className="text-[10px] bg-indigo-100 text-indigo-800 font-bold px-2 py-0.5 rounded">
                          Suggested: {proposal.suggestedBloom}
                        </span>
                      )}
                    </div>

                    {proposal.loading ? (
                      <div className="flex items-center gap-2 text-indigo-800 py-1">
                        <Loader2 className="h-4 w-4 animate-spin text-[#3659C9]" />
                        <span>Adapting question statement depth for {proposal.newMarks} marks...</span>
                      </div>
                    ) : (
                      <>
                        <div className="rounded-lg bg-white/95 p-3 border border-indigo-100 space-y-1.5">
                          <div>
                            <span className="text-[10px] font-bold text-slate-500 uppercase tracking-wider block">
                              Previous ({proposal.originalMarks} Marks):
                            </span>
                            <p className="text-xs text-slate-400 line-through">{proposal.originalText}</p>
                          </div>
                          <div>
                            <span className="text-[10px] font-bold text-[#3659C9] uppercase tracking-wider block">
                              AI Adapted ({proposal.newMarks} Marks):
                            </span>
                            <p className="text-xs font-semibold text-indigo-950">{proposal.revisedQuestion}</p>
                          </div>
                          {proposal.rationale && (
                            <p className="text-[10px] text-slate-500 italic pt-0.5">{proposal.rationale}</p>
                          )}
                        </div>

                        <div className="flex items-center justify-end gap-2 pt-1">
                          <button
                            type="button"
                            onClick={() => handleDismissAiRevision(sq.id)}
                            className="px-2.5 py-1 text-xs font-semibold text-slate-600 hover:text-slate-800 rounded-lg hover:bg-slate-200/50 transition cursor-pointer"
                          >
                            Keep Original Wording
                          </button>
                          <button
                            type="button"
                            onClick={() => handleApplyAiRevision(sq.id)}
                            className="px-3 py-1 text-xs font-bold text-white bg-[#3659C9] hover:bg-[#2e4ea8] rounded-lg shadow-2xs transition cursor-pointer flex items-center gap-1"
                          >
                            <CheckCircle2 className="h-3.5 w-3.5" />
                            <span>Apply AI Revised Question &amp; Bloom</span>
                          </button>
                        </div>
                      </>
                    )}
                  </div>
                )}

                {/* Metadata Row: Unit, Difficulty, CO, BLL */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  <div>
                    <label className="block text-[10px] font-bold text-[#667085]">Unit</label>
                    <select
                      value={sq.unitNumber}
                      onChange={(e) => {
                        const newUnit = Number(e.target.value);
                        const autoCO = structuredSyllabus
                          ? resolveCOForUnit(newUnit, structuredSyllabus)
                          : sq.courseOutcome;
                        updateSubQuestionInActiveSet(sq.id, (prev) => ({
                          ...prev,
                          unitNumber: newUnit,
                          courseOutcome: autoCO || prev.courseOutcome,
                        }));
                      }}
                      className="w-full rounded-xl border border-slate-200 bg-slate-50 p-2 font-bold text-[#14243A]"
                    >
                      {(slot?.allowedUnits || [sq.unitNumber]).map((u) => (
                        <option key={u} value={u}>Unit {u}</option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-[10px] font-bold text-[#667085]">Difficulty</label>
                    <select
                      value={sq.difficulty}
                      onChange={(e) => {
                        const newDiff = e.target.value as 'Easy' | 'Medium' | 'Hard';
                        const allowedForNewDiff = getAllowedBloomLevelsForDifficulty(newDiff);
                        updateSubQuestionInActiveSet(sq.id, (prev) => ({
                          ...prev,
                          difficulty: newDiff,
                          bloomLevel: allowedForNewDiff.includes(prev.bloomLevel)
                            ? prev.bloomLevel
                            : allowedForNewDiff[0],
                        }));
                      }}
                      className="w-full rounded-xl border border-slate-200 bg-slate-50 p-2 font-semibold text-[#14243A]"
                    >
                      <option value="Easy">Easy (L1–L2)</option>
                      <option value="Medium">Medium (L3–L4)</option>
                      <option value="Hard">Hard (L5–L6)</option>
                    </select>
                  </div>

                  <div>
                    <label className="block text-[10px] font-bold text-[#667085]">Course Outcome (CO)</label>
                    <select
                      value={sq.courseOutcome}
                      onChange={(e) =>
                        updateSubQuestionInActiveSet(sq.id, (prev) => ({
                          ...prev,
                          courseOutcome: e.target.value,
                        }))
                      }
                      className="w-full rounded-xl border border-slate-200 bg-slate-50 p-2 font-mono font-bold text-[#14243A]"
                    >
                      {(structuredSyllabus?.courseOutcomes || []).map((co) => (
                        <option key={co.code} value={co.code}>{co.code}</option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-[10px] font-bold text-[#667085]">Bloom Level</label>
                    <select
                      value={sq.bloomLevel}
                      onChange={(e) => {
                        const newBloom = e.target.value as BloomLevelLabel;
                        updateSubQuestionInActiveSet(sq.id, (prev) => ({
                          ...prev,
                          bloomLevel: newBloom,
                          difficulty: getDifficultyForBloomLevel(newBloom),
                        }));
                      }}
                      className="w-full rounded-xl border border-slate-200 bg-slate-50 p-2 font-semibold text-[#14243A]"
                    >
                      {getAllowedBloomLevelsForDifficulty(difficultyOption).map((bll) => (
                        <option key={bll} value={bll}>{bll}</option>
                      ))}
                    </select>
                  </div>
                </div>
              </div>

              <div className="flex items-center justify-between gap-2 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => handleRemoveSubQuestion(sq.id)}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2 text-xs font-bold text-red-700 hover:bg-red-100 transition cursor-pointer"
                >
                  <Trash2 className="h-3.5 w-3.5 text-red-600" />
                  <span>Delete Subquestion</span>
                </button>
                <button
                  type="button"
                  onClick={() => setInlineEditingSubId(null)}
                  className="rounded-xl bg-[#14243A] px-5 py-2 font-bold text-white hover:bg-[#1f334f] transition cursor-pointer"
                >
                  Done
                </button>
              </div>
            </div>
          </div>
        );
      })()}
    </div>
  );
}
