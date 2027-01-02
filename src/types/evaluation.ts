export type QuestionCategory = 'THEORY' | 'NUMERICAL' | 'PROGRAMMING' | 'DIAGRAM' | 'GRAPH';

export type EvaluationStatus =
  | 'Uploaded'
  | 'Processing'
  | 'Evaluation Completed'
  | 'Pending Faculty Verification'
  | 'Approved'
  | 'Failed';

export interface EvaluationQuestion {
  id: string;
  questionNo: number;
  subLabel: string; // e.g. "1a", "1b", "2a"
  unitNumber?: number;
  questionText: string;
  marks: number;
  category: QuestionCategory;
  keyExpectations?: string;
  diagramRequired?: boolean;
}

export interface StepWiseBreakdownItem {
  step: string;
  maxStepMarks: number;
  marksObtained: number;
  comment?: string;
}

export interface DiagramEvaluationDetail {
  detected: boolean;
  description?: string;
  labelScore?: string;
  technicalAccuracy?: string;
  structuralCorrectness?: string;
}

export interface QuestionEvaluationResult {
  questionId: string;
  questionNo: string; // e.g. "1a", "2b"
  questionText: string;
  maxMarks: number;
  awardedMarks: number;
  questionType: QuestionCategory;
  studentAnswerExtracted?: string; // Student's actual handwritten answer extracted via OCR
  referenceAnswer?: string; // Reference/model answer from supplied materials
  feedback: string;
  correctPoints?: string[];
  missingConcepts?: string[];
  incorrectStatements?: string[]; // Inaccurate information identified
  stepWiseBreakdown?: StepWiseBreakdownItem[];
  diagramEvaluation?: DiagramEvaluationDetail;
  flaggedForManualReview?: boolean;
  reviewReason?: string;
  facultyComments?: string;
  isModifiedByFaculty?: boolean;
}

export interface ReferenceMaterialItem {
  id: string;
  name: string;
  type: string; // 'pdf' | 'docx' | 'pptx' | 'txt' | 'image' | 'note'
  mimeType?: string;
  size: number;
  uploadDate: string;
  url?: string;
  summary?: string;
  extractedText?: string;
  base64Data?: string;
  unitTag?: string; // e.g. "Unit 1", "Unit 2", "General"
  noteTitle?: string;
  noteContent?: string;
}

export interface ScriptFileItem {
  id: string;
  fileName: string;
  fileSize: number;
  mimeType: string;
  pageNumber?: number;
  dataUrl?: string; // base64 or blob url for viewing
  base64Data?: string; // base64 string for API calls
}

export interface FullQuestionScore {
  questionNum: number;
  label: string; // e.g. "Q1", "Q2", "Q3"
  subQuestionLabels: string[];
  obtainedMarks: number;
  maxMarks: number;
  percentage: number;
  isCounted: boolean;
}

export interface BestOfRuleSummary {
  isApplied: boolean;
  countedQuestions: string[]; // ["Q1", "Q2"]
  excludedQuestions: string[]; // ["Q3"]
  fullQuestionScores: FullQuestionScore[];
  bestTwoTotal: number;
  bestTwoMax: number;
  totalMarksObtained: number;
  totalMaxMarks: number;
  percentage: number;
  totalAllQuestions: number;
  maxAllQuestions: number;
}

export interface StudentScriptEvaluation {
  id: string;
  sessionId: string;
  studentId: string;
  studentUsn: string;
  studentName: string;
  department: string;
  semester: number;
  section?: string;
  academicYear: string;
  subjectCode: string;
  subjectName: string;
  examType: string;
  facultyUid: string;
  facultyEmail: string;
  facultyName?: string;
  status: EvaluationStatus;
  scriptFiles: ScriptFileItem[];
  questionEvaluations: QuestionEvaluationResult[];
  totalMarksObtained: number;
  totalMaxMarks: number;
  percentage: number;
  bestOfRuleSummary?: BestOfRuleSummary;
  subjectMismatch?: boolean;
  subjectMismatchReason?: string;
  detectedSubject?: string;
  overallSummary?: string;
  strengths?: string[];
  improvementSuggestions?: string[];
  facultyNotes?: string;
  approvedAt?: string | null;
  approvedBy?: string | null;
  createdAt: string;
  updatedAt: string;
  errorMessage?: string;
}

export interface EvaluationSession {
  id: string;
  title: string;
  subjectCode: string;
  subjectName: string;
  department: string;
  semester: number;
  academicYear: string;
  examType: string; // 'CIE 1' | 'CIE 2' | 'Semester End Examination' | 'Lab Assessment'
  facultyUid: string;
  facultyEmail: string;
  facultyName?: string;
  qpFileName?: string;
  qpFileUrl?: string;
  qpQuestions: EvaluationQuestion[];
  totalMaxMarks: number;
  referenceMaterials: ReferenceMaterialItem[];
  markingSchemeText?: string;
  totalStudents: number;
  uploadedScriptsCount?: number;
  evaluatedCount: number;
  approvedCount: number;
  createdAt: string;
  updatedAt: string;
}
