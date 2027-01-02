export type ExamTypeKey =
  | 'CIE 1'
  | 'CIE 2'
  | 'SEE'
  | 'Special CIE 1'
  | 'Special CIE 2'
  | 'Supplementary'
  | 'Compensatory';

export const EXAM_TYPES_ORDER: ExamTypeKey[] = [
  'CIE 1',
  'CIE 2',
  'SEE',
  'Special CIE 1',
  'Special CIE 2',
  'Supplementary',
  'Compensatory',
];

export type BloomLevelLabel =
  | 'L1 Remember'
  | 'L2 Understand'
  | 'L3 Apply'
  | 'L4 Analyze'
  | 'L5 Evaluate'
  | 'L6 Create';

export const BLL_LEVELS: BloomLevelLabel[] = [
  'L1 Remember',
  'L2 Understand',
  'L3 Apply',
  'L4 Analyze',
  'L5 Evaluate',
  'L6 Create',
];

export type DifficultyOption = 'Easy' | 'Medium' | 'Hard' | 'Mixed';

export const DIFFICULTY_OPTIONS: DifficultyOption[] = [
  'Easy',
  'Medium',
  'Hard',
  'Mixed',
];

export type PaperSetName = 'Set A' | 'Set B' | 'Set C';
export const PAPER_SETS: PaperSetName[] = ['Set A', 'Set B', 'Set C'];

export interface UnitMarkSplit {
  unit: number;
  marks: number;
}

export interface FixedSubquestionSpec {
  label: string; // e.g. '1a', '1b'
  unit: number;
  marks: number;
}

export interface QuestionSlotPattern {
  questionNo: number; // 1, 2, 3...
  unitDividerTitle: string; // e.g., 'UNIT-I', 'UNIT-I / UNIT-II', 'ALL UNITS (UNIT-I, II, III & IV)'
  totalMarks: number; // 20
  allowedUnits: number[];
  unitSplits: UnitMarkSplit[]; // e.g. [{ unit: 1, marks: 10 }, { unit: 2, marks: 10 }]
  fixedSubquestionStructure?: FixedSubquestionSpec[];
}

export interface ExamPatternConfig {
  examType: ExamTypeKey;
  configured: boolean;
  examTitle: string;
  maxMarks: number;
  totalPaperMarks: number;
  defaultDurationText: string;
  requiredUnits: number[];
  answerChoiceCount: number;
  totalFullQuestions: number;
  instructionText: string;
  questionSlots: QuestionSlotPattern[];
  unconfiguredReason?: string;
}

// Each exam type has its own separately configured official pattern object.
export const DEFAULT_EXAM_PATTERNS: Record<ExamTypeKey, ExamPatternConfig> = {
  'CIE 1': {
    examType: 'CIE 1',
    configured: true,
    examTitle: 'Continuous Internal Evaluation - I (CIE 1)',
    maxMarks: 40,
    totalPaperMarks: 60,
    defaultDurationText: '',
    requiredUnits: [1, 2],
    answerChoiceCount: 2,
    totalFullQuestions: 3,
    instructionText: 'Answer any TWO full questions out of Q1, Q2, and Q3.',
    questionSlots: [
      {
        questionNo: 1,
        unitDividerTitle: 'UNIT-I',
        totalMarks: 20,
        allowedUnits: [1],
        unitSplits: [{ unit: 1, marks: 20 }],
      },
      {
        questionNo: 2,
        unitDividerTitle: 'UNIT-II',
        totalMarks: 20,
        allowedUnits: [2],
        unitSplits: [{ unit: 2, marks: 20 }],
      },
      {
        questionNo: 3,
        unitDividerTitle: 'UNIT-I & UNIT-II',
        totalMarks: 20,
        allowedUnits: [1, 2],
        unitSplits: [
          { unit: 1, marks: 10 },
          { unit: 2, marks: 10 },
        ],
      },
    ],
  },
  'CIE 2': {
    examType: 'CIE 2',
    configured: true,
    examTitle: 'Continuous Internal Evaluation - II (CIE 2)',
    maxMarks: 40,
    totalPaperMarks: 60,
    defaultDurationText: '',
    requiredUnits: [3, 4],
    answerChoiceCount: 2,
    totalFullQuestions: 3,
    instructionText: 'Answer any TWO full questions out of Q1, Q2, and Q3.',
    questionSlots: [
      {
        questionNo: 1,
        unitDividerTitle: 'UNIT-III',
        totalMarks: 20,
        allowedUnits: [3],
        unitSplits: [{ unit: 3, marks: 20 }],
      },
      {
        questionNo: 2,
        unitDividerTitle: 'UNIT-IV',
        totalMarks: 20,
        allowedUnits: [4],
        unitSplits: [{ unit: 4, marks: 20 }],
      },
      {
        questionNo: 3,
        unitDividerTitle: 'UNIT-III & UNIT-IV',
        totalMarks: 20,
        allowedUnits: [3, 4],
        unitSplits: [
          { unit: 3, marks: 10 },
          { unit: 4, marks: 10 },
        ],
      },
    ],
  },
  'SEE': {
    examType: 'SEE',
    configured: true,
    examTitle: 'Semester End Examination (SEE)',
    maxMarks: 100,
    totalPaperMarks: 160,
    defaultDurationText: '3 Hours',
    requiredUnits: [1, 2, 3, 4],
    answerChoiceCount: 5,
    totalFullQuestions: 8,
    instructionText: 'Answer any FIVE full questions selecting at least ONE from each unit.',
    questionSlots: [
      {
        questionNo: 1,
        unitDividerTitle: 'UNIT-I',
        totalMarks: 20,
        allowedUnits: [1],
        unitSplits: [{ unit: 1, marks: 20 }],
      },
      {
        questionNo: 2,
        unitDividerTitle: 'UNIT-I',
        totalMarks: 20,
        allowedUnits: [1],
        unitSplits: [{ unit: 1, marks: 20 }],
      },
      {
        questionNo: 3,
        unitDividerTitle: 'UNIT-II',
        totalMarks: 20,
        allowedUnits: [2],
        unitSplits: [{ unit: 2, marks: 20 }],
      },
      {
        questionNo: 4,
        unitDividerTitle: 'UNIT-II',
        totalMarks: 20,
        allowedUnits: [2],
        unitSplits: [{ unit: 2, marks: 20 }],
      },
      {
        questionNo: 5,
        unitDividerTitle: 'UNIT-III',
        totalMarks: 20,
        allowedUnits: [3],
        unitSplits: [{ unit: 3, marks: 20 }],
      },
      {
        questionNo: 6,
        unitDividerTitle: 'UNIT-III',
        totalMarks: 20,
        allowedUnits: [3],
        unitSplits: [{ unit: 3, marks: 20 }],
      },
      {
        questionNo: 7,
        unitDividerTitle: 'UNIT-IV',
        totalMarks: 20,
        allowedUnits: [4],
        unitSplits: [{ unit: 4, marks: 20 }],
      },
      {
        questionNo: 8,
        unitDividerTitle: 'UNIT-IV',
        totalMarks: 20,
        allowedUnits: [4],
        unitSplits: [{ unit: 4, marks: 20 }],
      },
    ],
  },
  'Special CIE 1': {
    examType: 'Special CIE 1',
    configured: true,
    examTitle: 'Special Continuous Internal Evaluation - I (Special CIE 1)',
    maxMarks: 40,
    totalPaperMarks: 60,
    defaultDurationText: '',
    requiredUnits: [1, 2],
    answerChoiceCount: 2,
    totalFullQuestions: 3,
    instructionText: 'Answer any TWO full questions out of Q1, Q2, and Q3.',
    questionSlots: [
      {
        questionNo: 1,
        unitDividerTitle: 'UNIT-I',
        totalMarks: 20,
        allowedUnits: [1],
        unitSplits: [{ unit: 1, marks: 20 }],
      },
      {
        questionNo: 2,
        unitDividerTitle: 'UNIT-II',
        totalMarks: 20,
        allowedUnits: [2],
        unitSplits: [{ unit: 2, marks: 20 }],
      },
      {
        questionNo: 3,
        unitDividerTitle: 'UNIT-I & UNIT-II',
        totalMarks: 20,
        allowedUnits: [1, 2],
        unitSplits: [
          { unit: 1, marks: 10 },
          { unit: 2, marks: 10 },
        ],
      },
    ],
  },
  'Special CIE 2': {
    examType: 'Special CIE 2',
    configured: true,
    examTitle: 'Special Continuous Internal Evaluation - II (Special CIE 2)',
    maxMarks: 40,
    totalPaperMarks: 60,
    defaultDurationText: '',
    requiredUnits: [3, 4],
    answerChoiceCount: 2,
    totalFullQuestions: 3,
    instructionText: 'Answer any TWO full questions out of Q1, Q2, and Q3.',
    questionSlots: [
      {
        questionNo: 1,
        unitDividerTitle: 'UNIT-III',
        totalMarks: 20,
        allowedUnits: [3],
        unitSplits: [{ unit: 3, marks: 20 }],
      },
      {
        questionNo: 2,
        unitDividerTitle: 'UNIT-IV',
        totalMarks: 20,
        allowedUnits: [4],
        unitSplits: [{ unit: 4, marks: 20 }],
      },
      {
        questionNo: 3,
        unitDividerTitle: 'UNIT-III & UNIT-IV',
        totalMarks: 20,
        allowedUnits: [3, 4],
        unitSplits: [
          { unit: 3, marks: 10 },
          { unit: 4, marks: 10 },
        ],
      },
    ],
  },
  'Supplementary': {
    examType: 'Supplementary',
    configured: true,
    examTitle: 'Supplementary Examination',
    maxMarks: 100,
    totalPaperMarks: 160,
    defaultDurationText: '3 Hours',
    requiredUnits: [1, 2, 3, 4],
    answerChoiceCount: 5,
    totalFullQuestions: 8,
    instructionText: 'Answer any FIVE full questions selecting at least ONE from each unit.',
    questionSlots: [
      {
        questionNo: 1,
        unitDividerTitle: 'UNIT-I',
        totalMarks: 20,
        allowedUnits: [1],
        unitSplits: [{ unit: 1, marks: 20 }],
      },
      {
        questionNo: 2,
        unitDividerTitle: 'UNIT-I',
        totalMarks: 20,
        allowedUnits: [1],
        unitSplits: [{ unit: 1, marks: 20 }],
      },
      {
        questionNo: 3,
        unitDividerTitle: 'UNIT-II',
        totalMarks: 20,
        allowedUnits: [2],
        unitSplits: [{ unit: 2, marks: 20 }],
      },
      {
        questionNo: 4,
        unitDividerTitle: 'UNIT-II',
        totalMarks: 20,
        allowedUnits: [2],
        unitSplits: [{ unit: 2, marks: 20 }],
      },
      {
        questionNo: 5,
        unitDividerTitle: 'UNIT-III',
        totalMarks: 20,
        allowedUnits: [3],
        unitSplits: [{ unit: 3, marks: 20 }],
      },
      {
        questionNo: 6,
        unitDividerTitle: 'UNIT-III',
        totalMarks: 20,
        allowedUnits: [3],
        unitSplits: [{ unit: 3, marks: 20 }],
      },
      {
        questionNo: 7,
        unitDividerTitle: 'UNIT-IV',
        totalMarks: 20,
        allowedUnits: [4],
        unitSplits: [{ unit: 4, marks: 20 }],
      },
      {
        questionNo: 8,
        unitDividerTitle: 'UNIT-IV',
        totalMarks: 20,
        allowedUnits: [4],
        unitSplits: [{ unit: 4, marks: 20 }],
      },
    ],
  },
  'Compensatory': {
    examType: 'Compensatory',
    configured: true,
    examTitle: 'COMPENSATORY TEST',
    maxMarks: 40,
    totalPaperMarks: 60,
    defaultDurationText: '',
    requiredUnits: [1, 2, 3, 4],
    answerChoiceCount: 2,
    totalFullQuestions: 3,
    instructionText: 'Answer any TWO full questions out of Q1, Q2, and Q3.',
    questionSlots: [
      {
        questionNo: 1,
        unitDividerTitle: 'UNIT-I / UNIT-II',
        totalMarks: 20,
        allowedUnits: [1, 2],
        unitSplits: [
          { unit: 1, marks: 10 },
          { unit: 2, marks: 10 },
        ],
        fixedSubquestionStructure: [
          { label: '1a', unit: 1, marks: 10 },
          { label: '1b', unit: 2, marks: 10 },
        ],
      },
      {
        questionNo: 2,
        unitDividerTitle: 'UNIT-III / UNIT-IV',
        totalMarks: 20,
        allowedUnits: [3, 4],
        unitSplits: [
          { unit: 3, marks: 10 },
          { unit: 4, marks: 10 },
        ],
        fixedSubquestionStructure: [
          { label: '2a', unit: 3, marks: 10 },
          { label: '2b', unit: 4, marks: 10 },
        ],
      },
      {
        questionNo: 3,
        unitDividerTitle: 'ALL UNITS (UNIT-I, II, III & IV)',
        totalMarks: 20,
        allowedUnits: [1, 2, 3, 4],
        unitSplits: [
          { unit: 1, marks: 5 },
          { unit: 2, marks: 5 },
          { unit: 3, marks: 5 },
          { unit: 4, marks: 5 },
        ],
        fixedSubquestionStructure: [
          { label: '3a', unit: 1, marks: 5 },
          { label: '3b', unit: 2, marks: 5 },
          { label: '3c', unit: 3, marks: 5 },
          { label: '3d', unit: 4, marks: 5 },
        ],
      },
    ],
  },
};

// Flexible 20-mark presets for single-unit questions (CIE, Special CIE, SEE, and Supplementary)
export interface SubquestionDistributionPreset {
  id: string;
  label: string;
  marks: number[];
}

export const SINGLE_UNIT_20_PRESETS: SubquestionDistributionPreset[] = [
  { id: '7+6+7', label: '7 + 6 + 7 (3 Subquestions)', marks: [7, 6, 7] },
  { id: '6+6+8', label: '6 + 6 + 8 (3 Subquestions)', marks: [6, 6, 8] },
  { id: '7+7+6', label: '7 + 7 + 6 (3 Subquestions)', marks: [7, 7, 6] },
  { id: '8+6+6', label: '8 + 6 + 6 (3 Subquestions)', marks: [8, 6, 6] },
  { id: '10+5+5', label: '10 + 5 + 5 (3 Subquestions)', marks: [10, 5, 5] },
  { id: '5+5+10', label: '5 + 5 + 10 (3 Subquestions)', marks: [5, 5, 10] },
  { id: '8+4+8', label: '8 + 4 + 8 (3 Subquestions)', marks: [8, 4, 8] },
  { id: '8+8+4', label: '8 + 8 + 4 (3 Subquestions)', marks: [8, 8, 4] },
  { id: '4+8+8', label: '4 + 8 + 8 (3 Subquestions)', marks: [4, 8, 8] },
  { id: '5+5+5+5', label: '5 + 5 + 5 + 5 (4 Subquestions)', marks: [5, 5, 5, 5] },
  { id: '4+4+6+6', label: '4 + 4 + 6 + 6 (4 Subquestions)', marks: [4, 4, 6, 6] },
  { id: '10+10', label: '10 + 10 (2 Subquestions)', marks: [10, 10] },
];

// Flexible 10+10 dual-unit presets for Q3 in CIE/Special CIE (preserving 10 marks per unit)
export interface DualUnit20Preset {
  id: string;
  label: string;
  firstUnitMarks: number[]; // Must sum to 10
  secondUnitMarks: number[]; // Must sum to 10
}

export const DUAL_UNIT_10_10_PRESETS: DualUnit20Preset[] = [
  {
    id: '5+5_5+5',
    label: '5 + 5 (Unit A) + 5 + 5 (Unit B) [4 Subquestions]',
    firstUnitMarks: [5, 5],
    secondUnitMarks: [5, 5],
  },
  {
    id: '6+4_6+4',
    label: '6 + 4 (Unit A) + 6 + 4 (Unit B) [4 Subquestions]',
    firstUnitMarks: [6, 4],
    secondUnitMarks: [6, 4],
  },
  {
    id: '5+5_10',
    label: '5 + 5 (Unit A) + 10 (Unit B) [3 Subquestions]',
    firstUnitMarks: [5, 5],
    secondUnitMarks: [10],
  },
  {
    id: '10_5+5',
    label: '10 (Unit A) + 5 + 5 (Unit B) [3 Subquestions]',
    firstUnitMarks: [10],
    secondUnitMarks: [5, 5],
  },
  {
    id: '10_10',
    label: '10 (Unit A) + 10 (Unit B) [2 Subquestions]',
    firstUnitMarks: [10],
    secondUnitMarks: [10],
  },
];

/**
 * Intelligent recommendation of marks and Bloom's Level based on cognitive demand,
 * question structure, action verbs, expected answer length, diagrams, derivations, and complexity.
 */
export function recommendMarksForQuestion(
  questionText: string,
  _currentMarks?: number
): { marks: number; explanation: string; bloom: BloomLevelLabel } {
  const lower = (questionText || '').toLowerCase().trim();
  const bloom = inferBloomLevelFromQuestionText(questionText);

  const hasDiagram = /\b(diagram|sketch|circuit|graph|flowchart|architecture|schematic|waveform)\b/.test(lower);
  const hasDerivation = /\b(derive|derivation|prove|proof|formulate|mathematical|expression)\b/.test(lower);
  const hasProblemOrCalc = /\b(calculate|compute|solve|numerical|find the value|determine the)\b/.test(lower);
  const hasComparison = /\b(compare|contrast|differentiate|distinguish between)\b/.test(lower);
  const isSimpleDefOrList = /\b(define|list|state|name|enumerate|what is|write the syntax|outline)\b/.test(lower) && !hasDiagram && !hasDerivation;
  const hasMultipleTasks = (lower.match(/\band\b/g) || []).length >= 2 || lower.includes('also') || lower.includes('with suitable');

  let marks = 6;
  let explanation = '';

  if (isSimpleDefOrList) {
    if (hasMultipleTasks) {
      marks = 5;
      explanation = 'Definition/listing with multiple elements: 5 marks recommended.';
    } else {
      marks = 4;
      explanation = 'Fundamental definition/recall: 4 marks recommended.';
    }
  } else if (hasDerivation || (hasDiagram && hasProblemOrCalc)) {
    marks = 8;
    explanation = 'Detailed derivation/calculation with diagram: 8 marks recommended.';
  } else if (hasComparison) {
    marks = 6;
    explanation = 'Analytical comparison/distinction: 6 marks recommended.';
  } else if (hasDiagram || hasProblemOrCalc) {
    marks = 7;
    explanation = 'Working principle with diagram/numerical problem: 7 marks recommended.';
  } else if (bloom === 'L6 Create' || bloom === 'L5 Evaluate') {
    marks = 8;
    explanation = `High-level evaluation or design (${bloom}): 8 marks recommended.`;
  } else if (bloom === 'L4 Analyze') {
    marks = 7;
    explanation = `Analytical deconstruction (${bloom}): 7 marks recommended.`;
  } else if (bloom === 'L3 Apply') {
    marks = 6;
    explanation = `Applied problem solving (${bloom}): 6 marks recommended.`;
  } else {
    marks = 6;
    explanation = `Conceptual explanation (${bloom}): 6 marks recommended.`;
  }

  return { marks, explanation, bloom };
}

export type QuestionCategoryType =
  | 'Theory'
  | 'Problem / Numerical'
  | 'Graph / Diagram'
  | 'Programming / Code'
  | 'Algorithm / Trace'
  | 'Table / Matrix';

export interface QuestionGraphNode {
  id: string;
  label: string;
  x?: number;
  y?: number;
}

export interface QuestionGraphEdge {
  from: string;
  to: string;
  weight?: string;
  directed?: boolean;
}

export interface QuestionDiagramData {
  diagramType: 'graph' | 'tree' | 'flowchart';
  title?: string;
  directed?: boolean;
  nodes: QuestionGraphNode[];
  edges: QuestionGraphEdge[];
}

export interface QuestionTableRow {
  cells: string[];
}

export interface QuestionTableData {
  caption?: string;
  headers: string[];
  rows: QuestionTableRow[];
}

export interface SubQuestionItem {
  id: string;
  questionNo: number; // 1, 2, 3...
  subLabel: string; // '1a', '1b', '1c' or 'a', 'b', 'c'
  unitNumber: number; // 1, 2, 3, 4
  unitDividerTitle: string; // e.g. 'UNIT-I'
  questionText: string;
  marks: number;
  difficulty: 'Easy' | 'Medium' | 'Hard';
  bloomLevel: BloomLevelLabel;
  courseOutcome: string; // Real CO code e.g. 'CO1'
  programOutcome?: string; // Real PO code if configured, else ''
  topicFocus?: string;
  questionCategory?: QuestionCategoryType;
  diagramData?: QuestionDiagramData | null;
  tableData?: QuestionTableData | null;
  codeSnippet?: string | null;
}

export interface QuestionPaperSetData {
  setName: PaperSetName;
  subQuestions: SubQuestionItem[];
}

export interface SyllabusUnitItem {
  unitNumber: number;
  title: string;
  hours?: string;
  topics: string;
}

export interface CourseOutcomeItem {
  code: string; // e.g. 'CO1'
  description: string;
  mappedUnits?: number[];
  mappedPOs?: string[];
}

export interface ProgramOutcomeItem {
  code: string; // e.g. 'PO1'
  description?: string;
}

export interface StructuredSyllabusRecord {
  subjectCode: string;
  subjectName: string;
  units: SyllabusUnitItem[];
  courseOutcomes: CourseOutcomeItem[];
  programOutcomes: ProgramOutcomeItem[];
}

/**
 * Official Difficulty-to-Bloom's Taxonomy (L1–L6) Mapping:
 * - Easy: Only L1 (Remember) and L2 (Understand)
 * - Medium: Only L3 (Apply) and L4 (Analyze)
 * - Hard: Only L5 (Evaluate) and L6 (Create)
 * - Mixed: All six levels L1, L2, L3, L4, L5, and L6 in a balanced combination
 */
export const DIFFICULTY_BLOOM_MAP: Record<DifficultyOption, readonly BloomLevelLabel[]> = {
  Easy: ['L1 Remember', 'L2 Understand'],
  Medium: ['L3 Apply', 'L4 Analyze'],
  Hard: ['L5 Evaluate', 'L6 Create'],
  Mixed: [
    'L1 Remember',
    'L2 Understand',
    'L3 Apply',
    'L4 Analyze',
    'L5 Evaluate',
    'L6 Create',
  ],
};

export const DIFFICULTY_BLOOM_UI_DETAILS: Record<
  DifficultyOption,
  { shortBadge: string; allowedCodes: string; description: string }
> = {
  Easy: {
    shortBadge: 'L1 Remember, L2 Understand',
    allowedCodes: 'L1 & L2 Only',
    description:
      'Strictly generates L1 (Remember: recall facts, definitions, terms) and L2 (Understand: explain, describe, summarize, interpret concepts) questions only.',
  },
  Medium: {
    shortBadge: 'L3 Apply, L4 Analyze',
    allowedCodes: 'L3 & L4 Only',
    description:
      'Strictly generates L3 (Apply: apply methods, algorithms, formulas to solve problems) and L4 (Analyze: analyze, compare, differentiate, examine relationships) questions only.',
  },
  Hard: {
    shortBadge: 'L5 Evaluate, L6 Create',
    allowedCodes: 'L5 & L6 Only',
    description:
      'Strictly generates L5 (Evaluate: evaluate, justify, assess, critically judge solutions using criteria) and L6 (Create: design, develop, construct, formulate new solutions or models) questions only.',
  },
  Mixed: {
    shortBadge: 'L1, L2, L3, L4, L5 & L6',
    allowedCodes: 'All Levels (L1–L6)',
    description:
      'Includes all six Bloom’s Taxonomy levels — L1 (Remember), L2 (Understand), L3 (Apply), L4 (Analyze), L5 (Evaluate), and L6 (Create) — in a balanced combination across the question paper.',
  },
};

export function getAllowedBloomLevelsForDifficulty(
  difficulty: DifficultyOption | 'Easy' | 'Medium' | 'Hard'
): readonly BloomLevelLabel[] {
  return DIFFICULTY_BLOOM_MAP[difficulty] || DIFFICULTY_BLOOM_MAP.Mixed;
}

export function getDifficultyForBloomLevel(
  bloom: BloomLevelLabel | string
): 'Easy' | 'Medium' | 'Hard' {
  const u = String(bloom || '').toUpperCase();
  if (u.includes('L1') || u.includes('REMEMBER') || u.includes('L2') || u.includes('UNDERSTAND')) {
    return 'Easy';
  }
  if (u.includes('L5') || u.includes('EVALUATE') || u.includes('L6') || u.includes('CREATE')) {
    return 'Hard';
  }
  return 'Medium';
}

export function isBloomLevelAllowedForDifficulty(
  bloom: BloomLevelLabel,
  difficultyOption: DifficultyOption
): boolean {
  const allowed = DIFFICULTY_BLOOM_MAP[difficultyOption] || DIFFICULTY_BLOOM_MAP.Mixed;
  return allowed.includes(bloom);
}

/**
 * Analyzes the actual cognitive requirement of a question (what the student is genuinely required to do)
 * rather than assigning Bloom's levels randomly or from a single ambiguous keyword.
 *
 * Cognitive Hierarchy:
 * - L1 Remember: Recall facts, definitions, terms, laws, syntax, and basic information.
 * - L2 Understand: Explain, describe, summarize, and interpret concepts or working principles.
 * - L3 Apply: Apply methods, algorithms, formulas, and techniques to solve problems or execute traces on given inputs.
 * - L4 Analyze: Analyze, compare, differentiate, deconstruct, and examine structural/operational/complexity relationships.
 * - L5 Evaluate: Evaluate, justify, assess, critique, and critically judge solutions, optimality, or trade-offs using criteria.
 * - L6 Create: Design, develop, construct, architect, and formulate new solutions, algorithms, programs, or mathematical/system models.
 */
export function classifyQuestionCognitiveBloomLevel(questionText: string): BloomLevelLabel {
  const clean = String(questionText || '').trim();
  const lower = clean.toLowerCase();

  if (!lower) return 'L2 Understand';

  // Score each cognitive level based on what cognitive task the student is required to perform
  const scores: Record<BloomLevelLabel, number> = {
    'L1 Remember': 0,
    'L2 Understand': 0,
    'L3 Apply': 0,
    'L4 Analyze': 0,
    'L5 Evaluate': 0,
    'L6 Create': 0,
  };

  // --- L6 CREATE: Designing, formulating, developing, constructing new solutions/models/algorithms/architectures ---
  if (
    /\b(design\s+(?:and\s+(?:develop|formulate|implement|construct|architect)|a\s+new|an\s+optimized|an\s+efficient|a\s+complete|a\s+novel|a\s+modular|a\s+scalable|an\s+end-to-end|a\s+hybrid|a\s+fault-tolerant|a\s+generalized|a\s+system|an\s+algorithm|a\s+protocol|a\s+framework|a\s+mathematical\s+model))\b/.test(
      lower
    )
  ) {
    scores['L6 Create'] += 6;
  }
  if (
    /\b(formulate\s+(?:a\s+new|a\s+mathematical|a\s+generalized|an\s+optimal|a\s+structured|a\s+complete|a\s+dynamic\s+programming|a\s+recurrence|an\s+analytical|an\s+algorithmic|a\s+design|a\s+novel|an\s+engineering|a\s+system))\b/.test(
      lower
    )
  ) {
    scores['L6 Create'] += 6;
  }
  if (
    /\b(develop\s+(?:a\s+complete|a\s+new|a\s+modular|an\s+optimized|an\s+end-to-end|a\s+generalized|a\s+production-grade|a\s+robust|a\s+formal|a\s+mathematical|a\s+custom)|construct\s+(?:a\s+new|a\s+formal|a\s+mathematical\s+model|a\s+generalized|a\s+complete\s+system|an\s+optimized\s+algorithm)|architect\s+and\s+design|devise\s+(?:a\s+new|an\s+efficient|an\s+optimal|a\s+modified|a\s+custom)|synthesize\s+(?:a\s+new|an\s+integrated|a\s+complete))\b/.test(
      lower
    )
  ) {
    scores['L6 Create'] += 6;
  }
  if (/^(design|formulate|develop|architect|devise|synthesize|propose)\b/.test(lower)) {
    scores['L6 Create'] += 4;
  }

  // --- L5 EVALUATE: Critically evaluating, justifying with criteria, assessing optimality/trade-offs/validity ---
  if (
    /\b(critically\s+(?:evaluate|assess|judge|appraise|examine|justify)|evaluate\s+(?:the\s+optimality|the\s+efficiency|the\s+effectiveness|the\s+merits|the\s+suitability|the\s+validity|the\s+impact|the\s+trade-offs|the\s+performance\s+trade-offs|whether|how\s+effectively|and\s+justify))\b/.test(
      lower
    )
  ) {
    scores['L5 Evaluate'] += 6;
  }
  if (
    /\b(justify\s+(?:with\s+(?:mathematical|quantitative|formal|engineering|analytical)\s+criteria|why|whether|your\s+choice|the\s+optimality|the\s+selection|with\s+rigorous|using\s+performance\s+metrics)|assess\s+and\s+(?:critically\s+judge|justify|evaluate)|critique\s+the\s+(?:limitations|optimality|design|correctness))\b/.test(
      lower
    )
  ) {
    scores['L5 Evaluate'] += 6;
  }
  if (/^(evaluate|critically\s+evaluate|justify|assess|appraise|critique|defend|judge)\b/.test(lower)) {
    scores['L5 Evaluate'] += 4;
  }
  if (/\b(evaluate|justify|critically\s+judge|assess\s+the\s+trade-offs|defend\s+the\s+choice)\b/.test(lower)) {
    scores['L5 Evaluate'] += 2;
  }

  // --- L4 ANALYZE: Analyzing, comparing, contrasting, differentiating, examining relationships/complexity ---
  if (
    /\b(analyze\s+(?:the\s+structural|the\s+operational|the\s+time\s+and\s+space\s+complexity|the\s+asymptotic|the\s+relationship|the\s+interdependence|the\s+behavior|the\s+bottlenecks|the\s+key\s+stages|the\s+effect|the\s+execution|how)|compare\s+and\s+contrast|differentiate\s+between|distinguish\s+between|examine\s+the\s+(?:relationship|interdependence|structural|differences|impact))\b/.test(
      lower
    )
  ) {
    scores['L4 Analyze'] += 6;
  }
  if (/^(analyze|analyse|compare|contrast|differentiate|distinguish|examine|deconstruct|investigate)\b/.test(lower)) {
    scores['L4 Analyze'] += 4;
  }
  if (
    /\b(analyze|analyse|differentiate|compare\s+their|contrast\s+their|examine\s+the\s+relationships|time\s+and\s+space\s+complexity\s+analysis|comparative\s+analysis)\b/.test(
      lower
    )
  ) {
    scores['L4 Analyze'] += 2;
  }

  // --- L3 APPLY: Applying methods, algorithms, formulas, techniques to solve problems / trace on inputs ---
  if (
    /\b(apply\s+(?:dijkstra|bellman|floyd|warshall|prim|kruskal|bfs|dfs|dynamic\s+programming|greedy|the\s+algorithm|the\s+formula|the\s+method|the\s+technique|the\s+concepts|the\s+procedure)|solve\s+the\s+(?:following|given|recurrence|knapsack|shortest\s+path|system|numerical|optimization|problem)|calculate\s+the|compute\s+the|trace\s+the\s+step-by-step|execute\s+the\s+algorithm|demonstrate\s+the\s+(?:step-by-step|working\s+and\s+application|practical\s+application))\b/.test(
      lower
    )
  ) {
    scores['L3 Apply'] += 6;
  }
  if (
    /^(apply|solve|calculate|compute|demonstrate|implement|execute|simulate|determine\s+the\s+(?:shortest|minimum|maximum|optimal|output|value))\b/.test(
      lower
    )
  ) {
    scores['L3 Apply'] += 4;
  }
  if (/\b(apply|compute|calculate|solve|step-by-step\s+execution|using\s+the\s+given\s+(?:table|graph|dataset|matrix|values))\b/.test(lower)) {
    scores['L3 Apply'] += 2;
  }

  // --- L2 UNDERSTAND: Explaining, describing, summarizing, interpreting concepts ---
  if (
    /\b(explain\s+(?:the\s+concept|the\s+working\s+principle|the\s+architecture|the\s+role|the\s+significance|how|why|in\s+detail|briefly)|describe\s+(?:the\s+working|the\s+structure|the\s+mechanism|the\s+phases|the\s+components)|summarize\s+(?:the\s+key|and\s+interpret|the\s+principles)|interpret\s+the\s+(?:meaning|concept|significance|working))\b/.test(
      lower
    )
  ) {
    scores['L2 Understand'] += 6;
  }
  if (/^(explain|describe|summarize|interpret|discuss|elaborate|paraphrase|illustrate\s+the\s+concept)\b/.test(lower)) {
    scores['L2 Understand'] += 4;
  }

  // --- L1 REMEMBER: Recalling facts, definitions, terms, lists, basic information ---
  if (
    /\b(define\s+(?:the\s+following|the\s+term|and\s+state|and\s+list)|state\s+the\s+(?:definition|fundamental\s+properties|basic\s+principles|rules|axioms|syntax|laws)|list\s+the\s+(?:key\s+features|types|advantages|characteristics|components|properties|applications)|recall\s+and\s+(?:state|list|define)|what\s+is\s+[^.?]+[.?]|enumerate\s+the)\b/.test(
      lower
    )
  ) {
    scores['L1 Remember'] += 6;
  }
  if (/^(define|state|list|recall|enumerate|identify|name|what\s+is|what\s+are|write\s+the\s+definition)\b/.test(lower)) {
    scores['L1 Remember'] += 4;
  }

  // Guard: If a question ONLY asks to define/list/state/recall without any higher-order requirement, it is strictly L1 Remember
  const hasHigherOrderRequirement =
    scores['L3 Apply'] >= 4 ||
    scores['L4 Analyze'] >= 4 ||
    scores['L5 Evaluate'] >= 4 ||
    scores['L6 Create'] >= 4;

  if (!hasHigherOrderRequirement) {
    if (scores['L1 Remember'] > 0 && scores['L1 Remember'] >= scores['L2 Understand']) {
      return 'L1 Remember';
    }
    if (scores['L2 Understand'] > 0) {
      return 'L2 Understand';
    }
  }

  // Select the level with the highest cognitive score; ties broken by primary leading task or cognitive hierarchy
  let bestLevel: BloomLevelLabel = 'L2 Understand';
  let bestScore = -1;
  for (const level of BLL_LEVELS) {
    if (scores[level] > bestScore) {
      bestScore = scores[level];
      bestLevel = level;
    }
  }

  if (bestScore <= 0) {
    return 'L2 Understand';
  }

  return bestLevel;
}

/**
 * Checks whether a question's actual cognitive demand genuinely matches its assigned Bloom's Taxonomy level.
 * Prevents low-level recall/explanation questions from being mislabeled as L3/L4/L5/L6,
 * and prevents high-level design/evaluation questions from being mislabeled as L1/L2.
 */
export function doesQuestionMatchCognitiveBloomLevel(
  questionText: string,
  assignedBloom: BloomLevelLabel
): boolean {
  const actualBloom = classifyQuestionCognitiveBloomLevel(questionText);
  if (actualBloom === assignedBloom) return true;

  const lower = String(questionText || '').toLowerCase().trim();

  // Check if the question text explicitly includes the required cognitive task for `assignedBloom`
  // while not being a pure low-level question disguised with a high label.
  switch (assignedBloom) {
    case 'L1 Remember':
      return (
        /\b(define|state|list|recall|enumerate|identify|name|what\s+is|what\s+are)\b/.test(lower) &&
        !/\b(evaluate\s+the\s+optimality|critically\s+evaluate|design\s+and\s+formulate|develop\s+a\s+complete)\b/.test(
          lower
        )
      );
    case 'L2 Understand':
      return (
        /\b(explain|describe|summarize|interpret|illustrate|discuss)\b/.test(lower) &&
        !/\b(critically\s+evaluate|design\s+and\s+formulate|construct\s+a\s+mathematical\s+model)\b/.test(
          lower
        )
      );
    case 'L3 Apply':
      return /\b(apply|solve|compute|calculate|demonstrate|execute|trace|implement|determine|use)\b/.test(
        lower
      );
    case 'L4 Analyze':
      return /\b(analyze|analyse|compare|contrast|differentiate|distinguish|examine|deconstruct|complexity|trace\s+and\s+analyze)\b/.test(
        lower
      );
    case 'L5 Evaluate':
      return /\b(evaluate|justify|assess|critique|critically|judge|appraise|defend|optimality|trade-offs)\b/.test(
        lower
      );
    case 'L6 Create':
      return /\b(design|develop|construct|formulate|architect|devise|synthesize|propose)\b/.test(
        lower
      );
    default:
      return false;
  }
}

/**
 * Normalize any Bloom string into one of the 6 official labels:
 * L1 Remember, L2 Understand, L3 Apply, L4 Analyze, L5 Evaluate, L6 Create.
 * When `difficulty` is provided ('Easy' | 'Medium' | 'Hard'), ensures the returned Bloom level
 * is strictly within the allowed Bloom levels for that difficulty.
 */
export function normalizeBloomLabel(
  raw: string | undefined,
  fallbackText?: string,
  difficulty?: 'Easy' | 'Medium' | 'Hard'
): BloomLevelLabel {
  let candidate: BloomLevelLabel | null = null;
  if (raw) {
    const u = raw.toUpperCase();
    if (u.includes('L1') || u.includes('REMEMBER')) candidate = 'L1 Remember';
    else if (u.includes('L2') || u.includes('UNDERSTAND')) candidate = 'L2 Understand';
    else if (u.includes('L3') || u.includes('APPLY')) candidate = 'L3 Apply';
    else if (u.includes('L4') || u.includes('ANALYZE') || u.includes('ANALYSE')) candidate = 'L4 Analyze';
    else if (u.includes('L5') || u.includes('EVALUATE')) candidate = 'L5 Evaluate';
    else if (u.includes('L6') || u.includes('CREATE')) candidate = 'L6 Create';
  }

  const cognitiveFromText = fallbackText
    ? classifyQuestionCognitiveBloomLevel(fallbackText)
    : null;

  // If fallbackText is provided and its cognitive requirement contradicts `candidate`, prefer cognitive classification
  if (
    cognitiveFromText &&
    candidate &&
    !doesQuestionMatchCognitiveBloomLevel(fallbackText || '', candidate)
  ) {
    candidate = cognitiveFromText;
  }

  if (!candidate) {
    candidate = cognitiveFromText || inferBloomLevelFromQuestionText(fallbackText || '', difficulty);
  }

  // Enforce strict difficulty-to-Bloom mapping when a specific difficulty tier is specified
  if (difficulty === 'Easy') {
    if (candidate !== 'L1 Remember' && candidate !== 'L2 Understand') {
      return cognitiveFromText === 'L1 Remember' ? 'L1 Remember' : 'L2 Understand';
    }
  } else if (difficulty === 'Medium') {
    if (candidate !== 'L3 Apply' && candidate !== 'L4 Analyze') {
      return cognitiveFromText === 'L4 Analyze' ? 'L4 Analyze' : 'L3 Apply';
    }
  } else if (difficulty === 'Hard') {
    if (candidate !== 'L5 Evaluate' && candidate !== 'L6 Create') {
      return cognitiveFromText === 'L6 Create' ? 'L6 Create' : 'L5 Evaluate';
    }
  }

  return candidate;
}

/**
 * Determine Bloom's Taxonomy Level (L1–L6) based on actual cognitive requirement in the question.
 */
export function inferBloomLevelFromQuestionText(
  questionText: string,
  difficulty?: 'Easy' | 'Medium' | 'Hard'
): BloomLevelLabel {
  const classified = classifyQuestionCognitiveBloomLevel(questionText);

  if (difficulty === 'Easy') {
    if (classified === 'L1 Remember' || classified === 'L2 Understand') return classified;
    const lower = String(questionText || '').toLowerCase();
    return /\b(define|list|state|recall|identify|enumerate|name|what\s+is)\b/.test(lower)
      ? 'L1 Remember'
      : 'L2 Understand';
  }

  if (difficulty === 'Medium') {
    if (classified === 'L3 Apply' || classified === 'L4 Analyze') return classified;
    const lower = String(questionText || '').toLowerCase();
    return /\b(analyze|analyse|compare|contrast|differentiate|examine|distinguish)\b/.test(lower)
      ? 'L4 Analyze'
      : 'L3 Apply';
  }

  if (difficulty === 'Hard') {
    if (classified === 'L5 Evaluate' || classified === 'L6 Create') return classified;
    const lower = String(questionText || '').toLowerCase();
    return /\b(design|develop|construct|formulate|architect|devise|synthesize)\b/.test(lower)
      ? 'L6 Create'
      : 'L5 Evaluate';
  }

  return classified;
}

export function getShortBllCode(bloom: BloomLevelLabel | string): string {
  const norm = normalizeBloomLabel(bloom);
  return norm.split(' ')[0]; // 'L1', 'L2', 'L3', 'L4', 'L5', 'L6'
}

export function unitNumberToRoman(unit: number): string {
  const map: Record<number, string> = {
    1: 'I',
    2: 'II',
    3: 'III',
    4: 'IV',
    5: 'V',
    6: 'VI',
  };
  return map[unit] || String(unit);
}

/**
 * Validates a single Question Paper Set against the active ExamPatternConfig, subject syllabus,
 * and optional selected DifficultyOption ('Easy' | 'Medium' | 'Hard' | 'Mixed').
 */
export interface ValidationResult {
  valid: boolean;
  errors: string[];
  warnings: string[];
  questionTotals: Record<number, number>;
  unitTotals: Record<number, number>;
  difficultyCounts: Record<'Easy' | 'Medium' | 'Hard', { count: number; marks: number }>;
  bllCounts: Record<BloomLevelLabel, { count: number; marks: number }>;
}

export function validateQuestionPaperSet(
  set: QuestionPaperSetData,
  pattern: ExamPatternConfig,
  syllabus: StructuredSyllabusRecord | null,
  difficultyOption?: DifficultyOption
): ValidationResult {
  const errors: string[] = [];
  const warnings: string[] = [];
  const questionTotals: Record<number, number> = {};
  const unitTotals: Record<number, number> = {};

  const difficultyCounts: Record<'Easy' | 'Medium' | 'Hard', { count: number; marks: number }> = {
    Easy: { count: 0, marks: 0 },
    Medium: { count: 0, marks: 0 },
    Hard: { count: 0, marks: 0 },
  };

  const bllCounts: Record<BloomLevelLabel, { count: number; marks: number }> = {
    'L1 Remember': { count: 0, marks: 0 },
    'L2 Understand': { count: 0, marks: 0 },
    'L3 Apply': { count: 0, marks: 0 },
    'L4 Analyze': { count: 0, marks: 0 },
    'L5 Evaluate': { count: 0, marks: 0 },
    'L6 Create': { count: 0, marks: 0 },
  };

  if (!pattern.configured) {
    errors.push(
      pattern.unconfiguredReason ||
        `Official pattern for ${pattern.examType} is not configured yet.`
    );
    return {
      valid: false,
      errors,
      warnings,
      questionTotals,
      unitTotals,
      difficultyCounts,
      bllCounts,
    };
  }

  if (!syllabus) {
    errors.push('Subject syllabus data is missing. Configure the subject syllabus before generating or saving.');
  } else {
    for (const reqUnit of pattern.requiredUnits) {
      const unitObj = syllabus.units.find((u) => Number(u.unitNumber) === Number(reqUnit));
      if (!unitObj || (!unitObj.title?.trim() && !unitObj.topics?.trim())) {
        errors.push(`Syllabus content for Unit ${reqUnit} is missing or empty.`);
      }
    }
    if (!syllabus.courseOutcomes || syllabus.courseOutcomes.length === 0) {
      errors.push('No Course Outcomes (COs) are configured for this subject.');
    }
  }

  if (!set.subQuestions || set.subQuestions.length === 0) {
    errors.push(`${set.setName} has no questions.`);
    return {
      valid: false,
      errors,
      warnings,
      questionTotals,
      unitTotals,
      difficultyCounts,
      bllCounts,
    };
  }

  const validCOCodes = new Set((syllabus?.courseOutcomes || []).map((c) => c.code.trim().toUpperCase()));
  const validPOCodes = new Set((syllabus?.programOutcomes || []).map((p) => p.code.trim().toUpperCase()));
  const allowedBloomsForSelectedDifficulty = difficultyOption
    ? getAllowedBloomLevelsForDifficulty(difficultyOption)
    : BLL_LEVELS;

  // Accumulate totals and check individual subquestions
  for (const sq of set.subQuestions) {
    const qNo = Number(sq.questionNo);
    const marks = Number(sq.marks) || 0;
    const unitNo = Number(sq.unitNumber);

    questionTotals[qNo] = (questionTotals[qNo] || 0) + marks;
    unitTotals[unitNo] = (unitTotals[unitNo] || 0) + marks;

    if (sq.difficulty && difficultyCounts[sq.difficulty]) {
      difficultyCounts[sq.difficulty].count += 1;
      difficultyCounts[sq.difficulty].marks += marks;
    }

    const normBll = BLL_LEVELS.includes(sq.bloomLevel)
      ? sq.bloomLevel
      : normalizeBloomLabel(sq.bloomLevel);
    if (bllCounts[normBll]) {
      bllCounts[normBll].count += 1;
      bllCounts[normBll].marks += marks;
    }

    if (!sq.subLabel || !sq.subLabel.trim()) {
      errors.push(`${set.setName}: A subquestion in Q${qNo} is missing its label (e.g., ${qNo}a).`);
    }
    if (!sq.questionText || sq.questionText.trim().length < 8) {
      errors.push(`${set.setName} (${sq.subLabel || `Q${qNo}`}): Question text is empty or too short.`);
    }
    if (marks <= 0 || !Number.isFinite(marks)) {
      errors.push(`${set.setName} (${sq.subLabel}): Marks must be a positive number.`);
    }
    if (!sq.courseOutcome || !sq.courseOutcome.trim()) {
      errors.push(`${set.setName} (${sq.subLabel}): Course Outcome (CO) mapping is missing.`);
    } else if (validCOCodes.size > 0 && !validCOCodes.has(sq.courseOutcome.trim().toUpperCase())) {
      errors.push(
        `${set.setName} (${sq.subLabel}): CO "${sq.courseOutcome}" is not in the subject's configured COs (${Array.from(validCOCodes).join(', ')}).`
      );
    }

    if (sq.programOutcome && sq.programOutcome.trim()) {
      if (validPOCodes.size === 0) {
        errors.push(`${set.setName} (${sq.subLabel}): PO "${sq.programOutcome}" assigned, but no POs are configured for this subject.`);
      } else if (!validPOCodes.has(sq.programOutcome.trim().toUpperCase())) {
        errors.push(
          `${set.setName} (${sq.subLabel}): PO "${sq.programOutcome}" is not in the subject's configured POs (${Array.from(validPOCodes).join(', ')}).`
        );
      }
    }

    if (!BLL_LEVELS.includes(sq.bloomLevel)) {
      errors.push(`${set.setName} (${sq.subLabel}): Invalid BLL "${sq.bloomLevel}". Must be L1 Remember through L6 Create.`);
    } else {
      // 1. Check that BLL is allowed for the selected DifficultyOption
      if (difficultyOption && !allowedBloomsForSelectedDifficulty.includes(sq.bloomLevel)) {
        errors.push(
          `${set.setName} (${sq.subLabel}): Bloom's level "${sq.bloomLevel}" is not allowed when "${difficultyOption}" difficulty is selected (allowed: ${allowedBloomsForSelectedDifficulty.join(', ')}).`
        );
      }

      // 2. Check that subquestion's difficulty tier matches its Bloom's level (L1/L2 -> Easy, L3/L4 -> Medium, L5/L6 -> Hard)
      const expectedSubDiff = getDifficultyForBloomLevel(sq.bloomLevel);
      if (sq.difficulty && sq.difficulty !== expectedSubDiff) {
        errors.push(
          `${set.setName} (${sq.subLabel}): Sub-question difficulty "${sq.difficulty}" does not match Bloom's level "${sq.bloomLevel}" (expected "${expectedSubDiff}").`
        );
      }

      // 3. Check that the actual cognitive requirement of the question matches its assigned Bloom's level
      if (
        sq.questionText &&
        sq.questionText.trim().length >= 8 &&
        !doesQuestionMatchCognitiveBloomLevel(sq.questionText, sq.bloomLevel)
      ) {
        const detectedCognitive = classifyQuestionCognitiveBloomLevel(sq.questionText);
        errors.push(
          `${set.setName} (${sq.subLabel}): Question cognitive requirement matches "${detectedCognitive}" rather than assigned "${sq.bloomLevel}".`
        );
      }
    }

    // Quality check: Never allow "Consider the following graph" without an actual graph diagram or complete vertex/edge data
    const qLower = (sq.questionText || '').toLowerCase();
    if (
      /\b(consider the following graph|for the following graph|in the graph shown below|refer to the graph below)\b/.test(
        qLower
      ) &&
      (!sq.diagramData || !Array.isArray(sq.diagramData.nodes) || sq.diagramData.nodes.length < 2)
    ) {
      errors.push(
        `${set.setName} (${sq.subLabel}): Question refers to a graph ("following graph"), but the actual graph diagram data is missing.`
      );
    }

    if (sq.diagramData) {
      if (
        !Array.isArray(sq.diagramData.nodes) ||
        sq.diagramData.nodes.length < 2 ||
        !Array.isArray(sq.diagramData.edges) ||
        sq.diagramData.edges.length < 1
      ) {
        errors.push(
          `${set.setName} (${sq.subLabel}): Attached graph/diagram data is incomplete (requires at least 2 nodes and 1 edge).`
        );
      }
    }

    if (sq.tableData) {
      if (
        !Array.isArray(sq.tableData.headers) ||
        sq.tableData.headers.length === 0 ||
        !Array.isArray(sq.tableData.rows) ||
        sq.tableData.rows.length === 0
      ) {
        errors.push(
          `${set.setName} (${sq.subLabel}): Attached problem table data is incomplete (requires headers and rows).`
        );
      }
    }
  }

  // Validate set-wide Bloom's Taxonomy coverage for the selected difficulty mode
  if (difficultyOption && set.subQuestions.length >= 2) {
    if (difficultyOption === 'Easy') {
      if (bllCounts['L1 Remember'].count === 0 || bllCounts['L2 Understand'].count === 0) {
        warnings.push(
          `${set.setName}: Easy mode should include a balanced mix of both L1 Remember and L2 Understand questions.`
        );
      }
    } else if (difficultyOption === 'Medium') {
      if (bllCounts['L3 Apply'].count === 0 || bllCounts['L4 Analyze'].count === 0) {
        warnings.push(
          `${set.setName}: Medium mode should include a balanced mix of both L3 Apply and L4 Analyze questions.`
        );
      }
    } else if (difficultyOption === 'Hard') {
      if (bllCounts['L5 Evaluate'].count === 0 || bllCounts['L6 Create'].count === 0) {
        warnings.push(
          `${set.setName}: Hard mode should include a balanced mix of both L5 Evaluate and L6 Create questions.`
        );
      }
    } else if (difficultyOption === 'Mixed' && set.subQuestions.length >= 6) {
      const missingLevels = BLL_LEVELS.filter((lvl) => bllCounts[lvl].count === 0);
      if (missingLevels.length > 0) {
        errors.push(
          `${set.setName}: Mixed difficulty requires all 6 Bloom's Taxonomy levels (L1–L6), but ${missingLevels.join(', ')} ${missingLevels.length === 1 ? 'is' : 'are'} missing.`
        );
      }
    }
  }

  // Validate each Question Slot against pattern rules
  for (const slot of pattern.questionSlots) {
    const qNo = slot.questionNo;
    const slotQuestions = set.subQuestions.filter((sq) => Number(sq.questionNo) === qNo);
    if (slotQuestions.length === 0) {
      errors.push(`${set.setName}: Q${qNo} (${slot.unitDividerTitle}) has no subquestions.`);
      continue;
    }

    const qSum = slotQuestions.reduce((acc, sq) => acc + (Number(sq.marks) || 0), 0);
    if (qSum !== slot.totalMarks) {
      errors.push(
        `${set.setName}: Q${qNo} total marks is ${qSum}, but pattern requires exactly ${slot.totalMarks} marks.`
      );
    }

    // Check allowed units
    for (const sq of slotQuestions) {
      if (!slot.allowedUnits.includes(Number(sq.unitNumber))) {
        errors.push(
          `${set.setName} (${sq.subLabel}): Assigned to Unit ${sq.unitNumber}, but Q${qNo} only allows Unit(s) ${slot.allowedUnits.join(', ')}.`
        );
      }
    }

    // Check required unit splits inside this full question (e.g., Q3 10+10 split or Compensatory splits)
    for (const reqSplit of slot.unitSplits) {
      const unitSumInQ = slotQuestions
        .filter((sq) => Number(sq.unitNumber) === reqSplit.unit)
        .reduce((acc, sq) => acc + (Number(sq.marks) || 0), 0);

      if (unitSumInQ !== reqSplit.marks) {
        errors.push(
          `${set.setName}: Q${qNo} requires ${reqSplit.marks} marks from Unit ${reqSplit.unit}, but currently has ${unitSumInQ} marks.`
        );
      }
    }

    // Check Compensatory fixed subquestion count & marks if applicable
    if (pattern.examType === 'Compensatory' && slot.fixedSubquestionStructure) {
      if (slotQuestions.length !== slot.fixedSubquestionStructure.length) {
        errors.push(
          `${set.setName}: Compensatory Q${qNo} requires ${slot.fixedSubquestionStructure.length} subquestions (${slot.fixedSubquestionStructure
            .map((f) => `${f.label}: ${f.marks}M`)
            .join(', ')}), found ${slotQuestions.length}.`
        );
      }
    }
  }

  return {
    valid: errors.length === 0,
    errors,
    warnings,
    questionTotals,
    unitTotals,
    difficultyCounts,
    bllCounts,
  };
}

/**
 * Multi-Metric Semantic & Lexical Difference / Similarity Check between Question Paper Sets.
 * Uses:
 *  1. Content-Concept Token Jaccard Dissimilarity (stop-word & command-verb filtered domain terms)
 *  2. TF-IDF Weighted Cosine Distance across sets
 *  3. Character/Word Bigram Shingle Dissimilarity
 *  4. Cross-Question Maximum Overlap Penalty (detects reordered or lightly paraphrased questions)
 */
const STOP_WORDS = new Set([
  'the', 'a', 'an', 'and', 'or', 'of', 'to', 'in', 'for', 'on', 'with', 'by', 'from', 'as', 'at',
  'is', 'are', 'be', 'was', 'were', 'been', 'being', 'have', 'has', 'had', 'do', 'does', 'did',
  'that', 'this', 'these', 'those', 'it', 'its', 'their', 'them', 'they', 'which', 'what', 'who',
  'how', 'why', 'when', 'where', 'any', 'all', 'each', 'every', 'some', 'such', 'into', 'through',
  'during', 'before', 'after', 'above', 'below', 'between', 'under', 'again', 'further', 'then',
  'once', 'here', 'there', 'both', 'few', 'more', 'most', 'other', 'only', 'own', 'same', 'so',
  'than', 'too', 'very', 'can', 'will', 'just', 'should', 'now', 'also', 'using', 'used', 'use',
  // Common question stems (filtered in concept extraction so different stems on the same topic don't fool the check)
  'explain', 'describe', 'discuss', 'define', 'list', 'state', 'write', 'note', 'short', 'detail',
  'detailed', 'briefly', 'suitable', 'example', 'examples', 'neat', 'diagram', 'sketch', 'illustrate',
  'compare', 'contrast', 'differentiate', 'distinguish', 'between', 'analyze', 'analyse', 'evaluate',
  'design', 'develop', 'formulate', 'construct', 'apply', 'solve', 'demonstrate', 'examine', 'justify',
  'outline', 'summarize', 'elaborate', 'identify', 'consider', 'given', 'following',
]);

function normalizeToken(word: string): string {
  let w = word.toLowerCase().replace(/[^a-z0-9]/g, '');
  if (w.length > 5 && w.endsWith('ing')) w = w.slice(0, -3);
  else if (w.length > 4 && w.endsWith('ed')) w = w.slice(0, -2);
  else if (w.length > 5 && w.endsWith('tion')) w = w.slice(0, -4);
  else if (w.length > 4 && w.endsWith('es')) w = w.slice(0, -2);
  else if (w.length > 3 && w.endsWith('s')) w = w.slice(0, -1);
  return w;
}

export function extractContentTokens(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .map(normalizeToken)
    .filter((t) => t.length >= 3 && !STOP_WORDS.has(t));
}

function getWordBigrams(tokens: string[]): Set<string> {
  const bigrams = new Set<string>();
  for (let i = 0; i < tokens.length - 1; i++) {
    bigrams.add(`${tokens[i]}_${tokens[i + 1]}`);
  }
  return bigrams;
}

function computeJaccardSimilarity(setA: Set<string>, setB: Set<string>): number {
  if (setA.size === 0 && setB.size === 0) return 0;
  let intersection = 0;
  for (const item of setA) {
    if (setB.has(item)) intersection++;
  }
  const union = setA.size + setB.size - intersection;
  return union === 0 ? 0 : intersection / union;
}

function computeTfIdfCosineSimilarity(tokensA: string[], tokensB: string[]): number {
  if (tokensA.length === 0 || tokensB.length === 0) return 0;
  const vocab = new Set([...tokensA, ...tokensB]);
  const freqA: Record<string, number> = {};
  const freqB: Record<string, number> = {};
  for (const t of tokensA) freqA[t] = (freqA[t] || 0) + 1;
  for (const t of tokensB) freqB[t] = (freqB[t] || 0) + 1;

  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (const term of vocab) {
    const tfA = (freqA[term] || 0) / tokensA.length;
    const tfB = (freqB[term] || 0) / tokensB.length;
    // Downweight terms appearing in both vs unique domain terms
    const df = (freqA[term] ? 1 : 0) + (freqB[term] ? 1 : 0);
    const idf = df === 1 ? 1.6 : 1.0;
    const wA = tfA * idf;
    const wB = tfB * idf;
    dot += wA * wB;
    normA += wA * wA;
    normB += wB * wB;
  }
  if (normA === 0 || normB === 0) return 0;
  return dot / (Math.sqrt(normA) * Math.sqrt(normB));
}

export interface QuestionOverlapDetail {
  labelA: string;
  labelB: string;
  textA: string;
  textB: string;
  similarityPercent: number;
}

export interface PairwiseSetComparison {
  pairLabel: string; // e.g. 'Set A vs Set B'
  set1: PaperSetName;
  set2: PaperSetName;
  semanticDifferencePercent: number; // 0 - 100
  similarityPercent: number; // 0 - 100
  conceptJaccardDifferencePercent: number;
  tfIdfCosineDifferencePercent: number;
  bigramDifferencePercent: number;
  meetsTarget: boolean; // >= 60% semantic difference
  overlappingQuestions: QuestionOverlapDetail[];
}

export interface MultiSetSimilarityReport {
  methodName: string;
  targetDifferenceRange: string;
  pairwise: PairwiseSetComparison[];
  minSemanticDifferencePercent: number;
  avgSemanticDifferencePercent: number;
  allPairsMeetTarget: boolean;
}

/**
 * Computes the similarity between two individual subquestion strings (order-independent & stem-filtered).
 */
export function computeQuestionPairSimilarity(qTextA: string, qTextB: string): number {
  const tokensA = extractContentTokens(qTextA);
  const tokensB = extractContentTokens(qTextB);
  const setA = new Set(tokensA);
  const setB = new Set(tokensB);

  const jaccardSim = computeJaccardSimilarity(setA, setB);
  const cosineSim = computeTfIdfCosineSimilarity(tokensA, tokensB);
  const bigramSim = computeJaccardSimilarity(getWordBigrams(tokensA), getWordBigrams(tokensB));

  // Weighted combination emphasizing concept overlap + phrase overlap
  return Math.min(1, jaccardSim * 0.45 + cosineSim * 0.35 + bigramSim * 0.20);
}

export function compareTwoPaperSets(
  set1: QuestionPaperSetData,
  set2: QuestionPaperSetData
): PairwiseSetComparison {
  const allTokens1 = set1.subQuestions.flatMap((q) => extractContentTokens(q.questionText));
  const allTokens2 = set2.subQuestions.flatMap((q) => extractContentTokens(q.questionText));

  const conceptSet1 = new Set(allTokens1);
  const conceptSet2 = new Set(allTokens2);

  const conceptJaccardSim = computeJaccardSimilarity(conceptSet1, conceptSet2);
  const tfIdfCosineSim = computeTfIdfCosineSimilarity(allTokens1, allTokens2);
  const bigramSim = computeJaccardSimilarity(getWordBigrams(allTokens1), getWordBigrams(allTokens2));

  // Order-independent cross-question comparison (catches question reordering across sets)
  const overlappingQuestions: QuestionOverlapDetail[] = [];
  let maxCrossQuestionSimSum = 0;

  for (const q1 of set1.subQuestions) {
    let highestSimForQ1 = 0;
    let bestMatchQ2: SubQuestionItem | null = null;
    for (const q2 of set2.subQuestions) {
      const sim = computeQuestionPairSimilarity(q1.questionText, q2.questionText);
      if (sim > highestSimForQ1) {
        highestSimForQ1 = sim;
        bestMatchQ2 = q2;
      }
    }
    maxCrossQuestionSimSum += highestSimForQ1;
    if (bestMatchQ2 && highestSimForQ1 >= 0.42) {
      overlappingQuestions.push({
        labelA: q1.subLabel,
        labelB: bestMatchQ2.subLabel,
        textA: q1.questionText,
        textB: bestMatchQ2.questionText,
        similarityPercent: Math.round(highestSimForQ1 * 100),
      });
    }
  }

  const avgBestMatchQuestionSim =
    set1.subQuestions.length > 0 ? maxCrossQuestionSimSum / set1.subQuestions.length : 0;

  // Overall similarity combines corpus-level concept/cosine/bigram similarity and cross-question match similarity
  const combinedSimilarity =
    conceptJaccardSim * 0.35 +
    tfIdfCosineSim * 0.25 +
    bigramSim * 0.10 +
    avgBestMatchQuestionSim * 0.30;

  const similarityPercent = Math.round(Math.min(100, Math.max(0, combinedSimilarity * 100)));
  const semanticDifferencePercent = 100 - similarityPercent;

  return {
    pairLabel: `${set1.setName} vs ${set2.setName}`,
    set1: set1.setName,
    set2: set2.setName,
    semanticDifferencePercent,
    similarityPercent,
    conceptJaccardDifferencePercent: Math.round((1 - conceptJaccardSim) * 100),
    tfIdfCosineDifferencePercent: Math.round((1 - tfIdfCosineSim) * 100),
    bigramDifferencePercent: Math.round((1 - bigramSim) * 100),
    meetsTarget: semanticDifferencePercent >= 60 && overlappingQuestions.length === 0,
    overlappingQuestions,
  };
}

export function evaluateAllSetsSimilarity(sets: QuestionPaperSetData[]): MultiSetSimilarityReport {
  const pairwise: PairwiseSetComparison[] = [];
  for (let i = 0; i < sets.length; i++) {
    for (let j = i + 1; j < sets.length; j++) {
      pairwise.push(compareTwoPaperSets(sets[i], sets[j]));
    }
  }

  const diffs = pairwise.map((p) => p.semanticDifferencePercent);
  const minDiff = diffs.length > 0 ? Math.min(...diffs) : 0;
  const avgDiff =
    diffs.length > 0 ? Math.round(diffs.reduce((a, b) => a + b, 0) / diffs.length) : 0;

  return {
    methodName:
      'Hybrid TF-IDF Cosine Distance + Domain Concept Jaccard Dissimilarity + Order-Independent Cross-Question Overlap Check',
    targetDifferenceRange: '60% – 70%+ Semantic Difference',
    pairwise,
    minSemanticDifferencePercent: minDiff,
    avgSemanticDifferencePercent: avgDiff,
    allPairsMeetTarget: pairwise.every((p) => p.semanticDifferencePercent >= 60),
  };
}
