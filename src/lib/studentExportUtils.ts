import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import {
  Document,
  Packer,
  Paragraph,
  Table,
  TableCell,
  TableRow,
  TextRun,
  WidthType,
  AlignmentType,
  BorderStyle,
  VerticalAlign,
  HeadingLevel,
} from 'docx';
import { getDepartmentName } from './departments';

export interface GeneratedNotesSection {
  heading: string;
  subheading?: string;
  definition: string;
  additionalDefinitions?: Array<{
    term: string;
    definition: string;
  }>;
  explanation: string;
  supplementaryNote?: string;
  keyPoints: string[];
  example: string;
  program?: {
    title: string;
    language: string;
    code: string;
    explanation: string;
    sampleOutput?: string;
  };
  numericalProblem?: {
    problemStatement: string;
    givenData?: string;
    formulaUsed?: string;
    stepByStepSolution: string[];
    finalAnswer: string;
  };
  diagram?: {
    title: string;
    diagramType: string;
    structuredDiagram: string;
    flowSteps?: string[];
    description: string;
  };
  comparisonTable?: {
    title?: string;
    headers: string[];
    rows: string[][];
  };
}

export interface GeneratedNotesData {
  unitNumber: number;
  unitTitle: string;
  overview: string;
  sections: GeneratedNotesSection[];
  practiceQuestions?: {
    shortAnswer: Array<{
      question: string;
      answerKeyPoints?: string;
    }>;
    longAnswer: Array<{
      question: string;
      answerOutline?: string;
    }>;
  };
  quickSummary?: string;
  importantTakeaways: string[];
}

export interface SmartRevisionData {
  unitNumber: number;
  unitTitle: string;
  quickSummary: string;
  importantDefinitions: Array<{
    term: string;
    definition: string;
  }>;
  coreConcepts: Array<{
    concept: string;
    keyPoints: string[];
  }>;
  importantDifferences: Array<{
    title: string;
    headers: string[];
    rows: string[][];
  }>;
  formulasAndRules: Array<{
    name: string;
    expression: string;
    usage: string;
  }>;
  frequentExamTopics: Array<{
    topic: string;
    examTip: string;
  }>;
}

/**
 * Normalizes table rows from either `string[][]` or Firestore-safe `Array<{ cells: string[] }>`
 * into `string[][]` for UI rendering and PDF/Word export.
 */
export function normalizeTableRows(rows: any): string[][] {
  if (!Array.isArray(rows)) return [];
  return rows
    .map((r: any) => {
      if (Array.isArray(r)) {
        return r.map((cell) => String(cell ?? ''));
      }
      if (r && Array.isArray(r.cells)) {
        return r.cells.map((cell: any) => String(cell ?? ''));
      }
      if (r && typeof r === 'object') {
        return Object.values(r).map((cell) => String(cell ?? ''));
      }
      return [String(r ?? '')];
    })
    .filter((r) => r.length > 0);
}

/**
 * Recursively guarantees no nested arrays (`Array<Array<any>>`) exist in a Firestore payload,
 * since Cloud Firestore forbids nested arrays in `addDoc()` / `setDoc()`.
 */
export function sanitizeNestedArraysForFirestore(value: any): any {
  if (value === undefined) return null;
  if (value === null || typeof value !== 'object') return value;

  if (Array.isArray(value)) {
    return value.map((item) => {
      if (Array.isArray(item)) {
        return {
          cells: item.map((sub) =>
            sub === undefined || sub === null
              ? ''
              : typeof sub === 'object'
              ? JSON.stringify(sub)
              : String(sub)
          ),
        };
      }
      return sanitizeNestedArraysForFirestore(item);
    });
  }

  const out: Record<string, any> = {};
  for (const [k, v] of Object.entries(value)) {
    if (v !== undefined) {
      out[k] = sanitizeNestedArraysForFirestore(v);
    }
  }
  return out;
}

export function sanitizeNotesForFirestore(notes: GeneratedNotesData): Record<string, any> {
  const mapped: Record<string, any> = {
    unitNumber: Number(notes.unitNumber) || 1,
    unitTitle: String(notes.unitTitle || ''),
    overview: String(notes.overview || ''),
    sections: (notes.sections || []).map((sec) => {
      const cleanSec: Record<string, any> = {
        heading: String(sec.heading || ''),
        subheading: String(sec.subheading || ''),
        definition: String(sec.definition || ''),
        explanation: String(sec.explanation || ''),
        keyPoints: Array.isArray(sec.keyPoints) ? sec.keyPoints.map(String) : [],
        example: String(sec.example || ''),
      };

      if (Array.isArray(sec.additionalDefinitions) && sec.additionalDefinitions.length > 0) {
        cleanSec.additionalDefinitions = sec.additionalDefinitions
          .filter((d) => d && (d.term || d.definition))
          .map((d) => ({
            term: String(d.term || '').trim(),
            definition: String(d.definition || '').trim(),
          }));
      }

      if (sec.supplementaryNote && String(sec.supplementaryNote).trim()) {
        cleanSec.supplementaryNote = String(sec.supplementaryNote).trim();
      }

      if (sec.program && sec.program.code && String(sec.program.code).trim()) {
        cleanSec.program = {
          title: String(sec.program.title || 'Program Implementation').trim(),
          language: String(sec.program.language || 'Code').trim(),
          code: String(sec.program.code).trim(),
          explanation: String(sec.program.explanation || '').trim(),
          sampleOutput: String(sec.program.sampleOutput || '').trim(),
        };
      }

      if (
        sec.numericalProblem &&
        sec.numericalProblem.problemStatement &&
        String(sec.numericalProblem.problemStatement).trim()
      ) {
        cleanSec.numericalProblem = {
          problemStatement: String(sec.numericalProblem.problemStatement).trim(),
          givenData: String(sec.numericalProblem.givenData || '').trim(),
          formulaUsed: String(sec.numericalProblem.formulaUsed || '').trim(),
          stepByStepSolution: Array.isArray(sec.numericalProblem.stepByStepSolution)
            ? sec.numericalProblem.stepByStepSolution.map(String)
            : [],
          finalAnswer: String(sec.numericalProblem.finalAnswer || '').trim(),
        };
      }

      if (
        sec.diagram &&
        (sec.diagram.structuredDiagram ||
          (Array.isArray(sec.diagram.flowSteps) && sec.diagram.flowSteps.length > 0))
      ) {
        cleanSec.diagram = {
          title: String(sec.diagram.title || 'Conceptual Diagram').trim(),
          diagramType: String(sec.diagram.diagramType || 'Block Diagram').trim(),
          structuredDiagram: String(sec.diagram.structuredDiagram || '').trim(),
          flowSteps: Array.isArray(sec.diagram.flowSteps)
            ? sec.diagram.flowSteps.map(String)
            : [],
          description: String(sec.diagram.description || '').trim(),
        };
      }

      if (
        sec.comparisonTable &&
        Array.isArray(sec.comparisonTable.headers) &&
        sec.comparisonTable.headers.length > 0
      ) {
        const normalizedRows = normalizeTableRows(sec.comparisonTable.rows);
        if (normalizedRows.length > 0) {
          cleanSec.comparisonTable = {
            title: String(sec.comparisonTable.title || '').trim(),
            headers: sec.comparisonTable.headers.map(String),
            rows: normalizedRows.map((row) => ({ cells: row.map(String) })),
          };
        }
      }
      return cleanSec;
    }),
    quickSummary: String(notes.quickSummary || '').trim(),
    importantTakeaways: Array.isArray(notes.importantTakeaways)
      ? notes.importantTakeaways.map(String)
      : [],
  };

  if (notes.practiceQuestions) {
    mapped.practiceQuestions = {
      shortAnswer: Array.isArray(notes.practiceQuestions.shortAnswer)
        ? notes.practiceQuestions.shortAnswer
            .filter((q) => q && q.question)
            .map((q) => ({
              question: String(q.question || '').trim(),
              answerKeyPoints: String(q.answerKeyPoints || '').trim(),
            }))
        : [],
      longAnswer: Array.isArray(notes.practiceQuestions.longAnswer)
        ? notes.practiceQuestions.longAnswer
            .filter((q) => q && q.question)
            .map((q) => ({
              question: String(q.question || '').trim(),
              answerOutline: String(q.answerOutline || '').trim(),
            }))
        : [],
    };
  }

  return sanitizeNestedArraysForFirestore(mapped);
}

export function hydrateNotesFromFirestore(raw: any): GeneratedNotesData | null {
  if (!raw || typeof raw !== 'object' || !Array.isArray(raw.sections)) return null;
  return {
    unitNumber: Number(raw.unitNumber) || 1,
    unitTitle: String(raw.unitTitle || ''),
    overview: String(raw.overview || ''),
    sections: raw.sections.map((sec: any) => {
      const hasProgram =
        sec?.program &&
        typeof sec.program === 'object' &&
        String(sec.program.code || '').trim().length > 0;

      const hasNumerical =
        sec?.numericalProblem &&
        typeof sec.numericalProblem === 'object' &&
        String(sec.numericalProblem.problemStatement || '').trim().length > 0;

      const hasDiagram =
        sec?.diagram &&
        typeof sec.diagram === 'object' &&
        (String(sec.diagram.structuredDiagram || '').trim().length > 0 ||
          (Array.isArray(sec.diagram.flowSteps) && sec.diagram.flowSteps.length > 0));

      const normalizedTableRows = sec?.comparisonTable
        ? normalizeTableRows(sec.comparisonTable.rows)
        : [];

      return {
        heading: String(sec?.heading || ''),
        subheading: sec?.subheading ? String(sec.subheading) : undefined,
        definition: String(sec?.definition || ''),
        additionalDefinitions: Array.isArray(sec?.additionalDefinitions)
          ? sec.additionalDefinitions
              .filter((d: any) => d && (d.term || d.definition))
              .map((d: any) => ({
                term: String(d.term || '').trim(),
                definition: String(d.definition || '').trim(),
              }))
          : undefined,
        explanation: String(sec?.explanation || ''),
        supplementaryNote:
          sec?.supplementaryNote && String(sec.supplementaryNote).trim()
            ? String(sec.supplementaryNote).trim()
            : undefined,
        keyPoints: Array.isArray(sec?.keyPoints) ? sec.keyPoints.map(String) : [],
        example: String(sec?.example || ''),
        program: hasProgram
          ? {
              title: String(sec.program.title || 'Program Implementation').trim(),
              language: String(sec.program.language || 'Code').trim(),
              code: String(sec.program.code).trim(),
              explanation: String(sec.program.explanation || '').trim(),
              sampleOutput: sec.program.sampleOutput
                ? String(sec.program.sampleOutput).trim()
                : undefined,
            }
          : undefined,
        numericalProblem: hasNumerical
          ? {
              problemStatement: String(sec.numericalProblem.problemStatement).trim(),
              givenData: sec.numericalProblem.givenData
                ? String(sec.numericalProblem.givenData).trim()
                : undefined,
              formulaUsed: sec.numericalProblem.formulaUsed
                ? String(sec.numericalProblem.formulaUsed).trim()
                : undefined,
              stepByStepSolution: Array.isArray(sec.numericalProblem.stepByStepSolution)
                ? sec.numericalProblem.stepByStepSolution.map(String)
                : [],
              finalAnswer: String(sec.numericalProblem.finalAnswer || '').trim(),
            }
          : undefined,
        diagram: hasDiagram
          ? {
              title: String(sec.diagram.title || 'Labelled Diagram').trim(),
              diagramType: String(sec.diagram.diagramType || 'Block Diagram').trim(),
              structuredDiagram: String(sec.diagram.structuredDiagram || '').trim(),
              flowSteps: Array.isArray(sec.diagram.flowSteps)
                ? sec.diagram.flowSteps.map(String).filter(Boolean)
                : undefined,
              description: String(sec.diagram.description || '').trim(),
            }
          : undefined,
        comparisonTable:
          sec?.comparisonTable &&
          Array.isArray(sec.comparisonTable.headers) &&
          sec.comparisonTable.headers.length > 0 &&
          normalizedTableRows.length > 0
            ? {
                title: sec.comparisonTable.title ? String(sec.comparisonTable.title) : undefined,
                headers: sec.comparisonTable.headers.map(String),
                rows: normalizedTableRows,
              }
            : undefined,
      };
    }),
    practiceQuestions:
      raw.practiceQuestions && typeof raw.practiceQuestions === 'object'
        ? {
            shortAnswer: Array.isArray(raw.practiceQuestions.shortAnswer)
              ? raw.practiceQuestions.shortAnswer
                  .filter((q: any) => q && q.question)
                  .map((q: any) => ({
                    question: String(q.question || '').trim(),
                    answerKeyPoints: q.answerKeyPoints
                      ? String(q.answerKeyPoints).trim()
                      : undefined,
                  }))
              : [],
            longAnswer: Array.isArray(raw.practiceQuestions.longAnswer)
              ? raw.practiceQuestions.longAnswer
                  .filter((q: any) => q && q.question)
                  .map((q: any) => ({
                    question: String(q.question || '').trim(),
                    answerOutline: q.answerOutline ? String(q.answerOutline).trim() : undefined,
                  }))
              : [],
          }
        : undefined,
    quickSummary: raw.quickSummary ? String(raw.quickSummary).trim() : undefined,
    importantTakeaways: Array.isArray(raw.importantTakeaways)
      ? raw.importantTakeaways.map(String)
      : [],
  };
}

export function sanitizeRevisionForFirestore(rev: SmartRevisionData): Record<string, any> {
  const mapped = {
    unitNumber: Number(rev.unitNumber) || 1,
    unitTitle: String(rev.unitTitle || ''),
    quickSummary: String(rev.quickSummary || ''),
    importantDefinitions: Array.isArray(rev.importantDefinitions)
      ? rev.importantDefinitions.map((d) => ({
          term: String(d?.term || ''),
          definition: String(d?.definition || ''),
        }))
      : [],
    coreConcepts: Array.isArray(rev.coreConcepts)
      ? rev.coreConcepts.map((c) => ({
          concept: String(c?.concept || ''),
          keyPoints: Array.isArray(c?.keyPoints) ? c.keyPoints.map(String) : [],
        }))
      : [],
    importantDifferences: Array.isArray(rev.importantDifferences)
      ? rev.importantDifferences.map((diff) => ({
          title: String(diff?.title || ''),
          headers: Array.isArray(diff?.headers) ? diff.headers.map(String) : [],
          rows: normalizeTableRows(diff?.rows).map((r) => ({ cells: r.map(String) })),
        }))
      : [],
    formulasAndRules: Array.isArray(rev.formulasAndRules)
      ? rev.formulasAndRules.map((f) => ({
          name: String(f?.name || ''),
          expression: String(f?.expression || ''),
          usage: String(f?.usage || ''),
        }))
      : [],
    frequentExamTopics: Array.isArray(rev.frequentExamTopics)
      ? rev.frequentExamTopics.map((ft) => ({
          topic: String(ft?.topic || ''),
          examTip: String(ft?.examTip || ''),
        }))
      : [],
  };
  return sanitizeNestedArraysForFirestore(mapped);
}

export function hydrateRevisionFromFirestore(raw: any): SmartRevisionData | null {
  if (!raw || typeof raw !== 'object' || !raw.quickSummary) return null;
  return {
    unitNumber: Number(raw.unitNumber) || 1,
    unitTitle: String(raw.unitTitle || ''),
    quickSummary: String(raw.quickSummary || ''),
    importantDefinitions: Array.isArray(raw.importantDefinitions)
      ? raw.importantDefinitions.map((d: any) => ({
          term: String(d?.term || ''),
          definition: String(d?.definition || ''),
        }))
      : [],
    coreConcepts: Array.isArray(raw.coreConcepts)
      ? raw.coreConcepts.map((c: any) => ({
          concept: String(c?.concept || ''),
          keyPoints: Array.isArray(c?.keyPoints) ? c.keyPoints.map(String) : [],
        }))
      : [],
    importantDifferences: Array.isArray(raw.importantDifferences)
      ? raw.importantDifferences.map((diff: any) => ({
          title: String(diff?.title || ''),
          headers: Array.isArray(diff?.headers) ? diff.headers.map(String) : [],
          rows: normalizeTableRows(diff?.rows),
        }))
      : [],
    formulasAndRules: Array.isArray(raw.formulasAndRules)
      ? raw.formulasAndRules.map((f: any) => ({
          name: String(f?.name || ''),
          expression: String(f?.expression || ''),
          usage: String(f?.usage || ''),
        }))
      : [],
    frequentExamTopics: Array.isArray(raw.frequentExamTopics)
      ? raw.frequentExamTopics.map((ft: any) => ({
          topic: String(ft?.topic || ''),
          examTip: String(ft?.examTip || ''),
        }))
      : [],
  };
}

export function exportAINotesToPdf(params: {
  subjectCode: string;
  subjectName: string;
  department: string;
  semester: number;
  notes: GeneratedNotesData;
}) {
  const { subjectCode, subjectName, department, semester, notes } = params;
  const docPdf = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
  });

  const pageWidth = docPdf.internal.pageSize.getWidth();
  const pageHeight = docPdf.internal.pageSize.getHeight();
  const marginX = 15;
  const contentWidth = pageWidth - marginX * 2;
  let y = 16;

  const ensureSpace = (neededMm: number) => {
    if (y + neededMm > pageHeight - 16) {
      docPdf.addPage();
      y = 16;
    }
  };

  const renderWrappedLines = (
    text: string,
    opts: {
      font?: 'times' | 'courier' | 'helvetica';
      style?: 'normal' | 'bold' | 'italic' | 'bolditalic';
      size?: number;
      indent?: number;
      lineHeight?: number;
      color?: [number, number, number];
    } = {}
  ) => {
    const font = opts.font || 'times';
    const style = opts.style || 'normal';
    const size = opts.size || 9.5;
    const indent = opts.indent || 0;
    const lineHeight = opts.lineHeight || 4.3;
    const color = opts.color || [0, 0, 0];

    docPdf.setFont(font, style);
    docPdf.setFontSize(size);
    docPdf.setTextColor(color[0], color[1], color[2]);

    const lines: string[] = docPdf.splitTextToSize(text, contentWidth - indent);
    for (const line of lines) {
      ensureSpace(lineHeight + 1);
      docPdf.text(line, marginX + indent, y);
      y += lineHeight;
    }
    docPdf.setTextColor(0, 0, 0);
  };

  const deptFull = getDepartmentName(department);

  // Header
  docPdf.setFont('times', 'bold');
  docPdf.setFontSize(13);
  docPdf.text(
    `AI-GENERATED ACADEMIC STUDY NOTES — SEMESTER ${semester}`,
    pageWidth / 2,
    y,
    { align: 'center' }
  );
  y += 5;

  if (deptFull) {
    docPdf.setFontSize(10);
    docPdf.text(`DEPARTMENT OF ${deptFull.toUpperCase()}`, pageWidth / 2, y, {
      align: 'center',
    });
    y += 5;
  }

  docPdf.setFontSize(10.5);
  docPdf.text(`Subject: ${subjectName} (${subjectCode})`, marginX, y);
  docPdf.text(`UNIT – ${notes.unitNumber}: ${notes.unitTitle || ''}`, pageWidth - marginX, y, {
    align: 'right',
  });
  y += 4;

  docPdf.setLineWidth(0.35);
  docPdf.line(marginX, y, pageWidth - marginX, y);
  y += 6;

  // Overview
  if (notes.overview) {
    renderWrappedLines('Unit Overview:', { style: 'bold', size: 10.5, lineHeight: 4.5 });
    renderWrappedLines(notes.overview, { size: 9.5, lineHeight: 4.3 });
    y += 2;
  }

  // Sections
  for (let idx = 0; idx < (notes.sections || []).length; idx++) {
    const sec = notes.sections[idx];
    ensureSpace(18);
    const numberedHeading = sec.heading.match(/^\d+\./)
      ? sec.heading
      : `${idx + 1}. ${sec.heading}`;

    renderWrappedLines(numberedHeading, { style: 'bold', size: 11, lineHeight: 5 });

    if (sec.subheading) {
      renderWrappedLines(sec.subheading, { style: 'italic', size: 9.5, lineHeight: 4.2 });
    }
    y += 1;

    // Definition
    if (sec.definition) {
      renderWrappedLines('Definition:', { style: 'bold', size: 9.5, lineHeight: 4.2 });
      renderWrappedLines(sec.definition, { size: 9.5, indent: 2, lineHeight: 4.2 });
      y += 1.5;
    }

    // Additional Definitions / Technical Terms
    if (Array.isArray(sec.additionalDefinitions) && sec.additionalDefinitions.length > 0) {
      renderWrappedLines('Important Technical Terms & Definitions:', {
        style: 'bold',
        size: 9.5,
        lineHeight: 4.2,
      });
      for (const defItem of sec.additionalDefinitions) {
        renderWrappedLines(`• ${defItem.term}: ${defItem.definition}`, {
          size: 9.2,
          indent: 3,
          lineHeight: 4.1,
        });
      }
      y += 1.5;
    }

    // Detailed Explanation
    if (sec.explanation) {
      renderWrappedLines('Detailed Explanation:', { style: 'bold', size: 9.5, lineHeight: 4.2 });
      const paragraphs = sec.explanation.split(/\n+/).filter(Boolean);
      for (const p of paragraphs) {
        renderWrappedLines(p, { size: 9.5, lineHeight: 4.2 });
        y += 1;
      }
      y += 1;
    }

    // Supplementary Explanation Note
    if (sec.supplementaryNote) {
      renderWrappedLines(
        `Supplementary Academic Note (Beyond Brief Syllabus Listing): ${sec.supplementaryNote}`,
        { style: 'italic', size: 9, indent: 2, lineHeight: 4.1, color: [50, 65, 95] }
      );
      y += 1.5;
    }

    // Key Points
    if (Array.isArray(sec.keyPoints) && sec.keyPoints.length > 0) {
      ensureSpace(10);
      renderWrappedLines('Important Points (Concepts, Advantages, Limitations & Applications):', {
        style: 'bold',
        size: 9.5,
        lineHeight: 4.2,
      });
      for (const kp of sec.keyPoints) {
        renderWrappedLines(`• ${kp}`, { size: 9.4, indent: 3, lineHeight: 4.2 });
      }
      y += 1.5;
    }

    // Example
    if (sec.example) {
      renderWrappedLines(`Example / Practical Application: ${sec.example}`, {
        style: 'italic',
        size: 9.5,
        lineHeight: 4.2,
      });
      y += 2;
    }

    // Labelled Diagram / Flowchart / Block Diagram
    if (
      sec.diagram &&
      (sec.diagram.structuredDiagram ||
        (Array.isArray(sec.diagram.flowSteps) && sec.diagram.flowSteps.length > 0))
    ) {
      ensureSpace(18);
      renderWrappedLines(
        `Diagram — ${sec.diagram.title || 'Conceptual Diagram'} (${
          sec.diagram.diagramType || 'Block Diagram'
        }):`,
        { style: 'bold', size: 9.5, lineHeight: 4.3 }
      );

      if (Array.isArray(sec.diagram.flowSteps) && sec.diagram.flowSteps.length > 0) {
        const flowChain = sec.diagram.flowSteps.join('  -->  ');
        renderWrappedLines(`Flow Sequence: ${flowChain}`, {
          font: 'courier',
          style: 'bold',
          size: 8.5,
          indent: 3,
          lineHeight: 3.9,
        });
        y += 1;
      }

      if (sec.diagram.structuredDiagram) {
        const diagLines = sec.diagram.structuredDiagram.split('\n');
        docPdf.setFont('courier', 'normal');
        docPdf.setFontSize(8.2);
        for (const dLine of diagLines) {
          const wrappedD = docPdf.splitTextToSize(dLine || ' ', contentWidth - 8);
          for (const wl of wrappedD) {
            ensureSpace(4);
            docPdf.text(wl, marginX + 4, y);
            y += 3.7;
          }
        }
        y += 1;
      }

      if (sec.diagram.description) {
        renderWrappedLines(`Diagram Explanation: ${sec.diagram.description}`, {
          size: 9.2,
          indent: 2,
          lineHeight: 4.1,
        });
      }
      y += 2;
    }

    // Program & Code Implementation
    if (sec.program && sec.program.code) {
      ensureSpace(18);
      renderWrappedLines(
        `Program / Code (${sec.program.language || 'Implementation'}): ${
          sec.program.title || ''
        }`,
        { style: 'bold', size: 9.5, lineHeight: 4.3 }
      );

      const codeLines = sec.program.code.split('\n');
      docPdf.setFont('courier', 'normal');
      docPdf.setFontSize(8.2);
      for (const cLine of codeLines) {
        const wrappedCode = docPdf.splitTextToSize(cLine || ' ', contentWidth - 8);
        for (const wc of wrappedCode) {
          ensureSpace(4);
          docPdf.text(wc, marginX + 4, y);
          y += 3.7;
        }
      }
      y += 1;

      if (sec.program.explanation) {
        renderWrappedLines(`Code Explanation: ${sec.program.explanation}`, {
          size: 9.2,
          indent: 2,
          lineHeight: 4.1,
        });
      }

      if (sec.program.sampleOutput) {
        renderWrappedLines('Sample Output:', {
          style: 'bold',
          size: 9,
          indent: 2,
          lineHeight: 4,
        });
        const outLines = sec.program.sampleOutput.split('\n');
        for (const oLine of outLines) {
          renderWrappedLines(oLine, {
            font: 'courier',
            size: 8.2,
            indent: 4,
            lineHeight: 3.7,
          });
        }
      }
      y += 2;
    }

    // Numerical Problem & Step-by-Step Solution
    if (sec.numericalProblem && sec.numericalProblem.problemStatement) {
      ensureSpace(18);
      renderWrappedLines(
        `Numerical Problem: ${sec.numericalProblem.problemStatement}`,
        { style: 'bold', size: 9.5, lineHeight: 4.3 }
      );

      if (sec.numericalProblem.givenData) {
        renderWrappedLines(`Given Data: ${sec.numericalProblem.givenData}`, {
          size: 9.2,
          indent: 3,
          lineHeight: 4.1,
        });
      }

      if (sec.numericalProblem.formulaUsed) {
        renderWrappedLines(`Formula / Relation: ${sec.numericalProblem.formulaUsed}`, {
          style: 'italic',
          size: 9.2,
          indent: 3,
          lineHeight: 4.1,
        });
      }

      if (
        Array.isArray(sec.numericalProblem.stepByStepSolution) &&
        sec.numericalProblem.stepByStepSolution.length > 0
      ) {
        renderWrappedLines('Step-by-Step Solution:', {
          style: 'bold',
          size: 9.2,
          indent: 3,
          lineHeight: 4.1,
        });
        sec.numericalProblem.stepByStepSolution.forEach((step, sIdx) => {
          renderWrappedLines(`Step ${sIdx + 1}: ${step}`, {
            size: 9.2,
            indent: 5,
            lineHeight: 4.1,
          });
        });
      }

      if (sec.numericalProblem.finalAnswer) {
        renderWrappedLines(`Final Answer: ${sec.numericalProblem.finalAnswer}`, {
          style: 'bold',
          size: 9.4,
          indent: 3,
          lineHeight: 4.2,
        });
      }
      y += 2;
    }

    // Comparison / Classification Table
    const tableRows = sec.comparisonTable ? normalizeTableRows(sec.comparisonTable.rows) : [];
    if (
      sec.comparisonTable &&
      Array.isArray(sec.comparisonTable.headers) &&
      sec.comparisonTable.headers.length > 0 &&
      tableRows.length > 0
    ) {
      ensureSpace(20);
      if (sec.comparisonTable.title) {
        renderWrappedLines(`Table: ${sec.comparisonTable.title}`, {
          style: 'bold',
          size: 9.5,
          lineHeight: 4.2,
        });
      }
      autoTable(docPdf, {
        startY: y,
        margin: { left: marginX, right: marginX },
        head: [sec.comparisonTable.headers],
        body: tableRows,
        theme: 'grid',
        styles: {
          font: 'times',
          fontSize: 8.8,
          textColor: [0, 0, 0],
          lineColor: [0, 0, 0],
          lineWidth: 0.2,
          cellPadding: 2,
        },
        headStyles: {
          fillColor: [235, 239, 245],
          textColor: [0, 0, 0],
          fontStyle: 'bold',
        },
      });
      y = ((docPdf as any).lastAutoTable?.finalY || y + 15) + 5;
    }

    y += 3;
  }

  // Practice Questions (Short-Answer & Long-Answer)
  if (
    notes.practiceQuestions &&
    ((Array.isArray(notes.practiceQuestions.shortAnswer) &&
      notes.practiceQuestions.shortAnswer.length > 0) ||
      (Array.isArray(notes.practiceQuestions.longAnswer) &&
        notes.practiceQuestions.longAnswer.length > 0))
  ) {
    ensureSpace(18);
    docPdf.setLineWidth(0.25);
    docPdf.line(marginX, y, pageWidth - marginX, y);
    y += 5;

    renderWrappedLines(`Unit ${notes.unitNumber} Practice Questions:`, {
      style: 'bold',
      size: 11,
      lineHeight: 4.8,
    });

    if (
      Array.isArray(notes.practiceQuestions.shortAnswer) &&
      notes.practiceQuestions.shortAnswer.length > 0
    ) {
      renderWrappedLines('A. Short-Answer Questions (2 – 5 Marks):', {
        style: 'bold',
        size: 9.8,
        lineHeight: 4.4,
      });
      notes.practiceQuestions.shortAnswer.forEach((sq, qIdx) => {
        renderWrappedLines(`Q${qIdx + 1}. ${sq.question}`, {
          style: 'bold',
          size: 9.3,
          indent: 2,
          lineHeight: 4.1,
        });
        if (sq.answerKeyPoints) {
          renderWrappedLines(`Key Points: ${sq.answerKeyPoints}`, {
            size: 9,
            indent: 5,
            lineHeight: 4,
          });
        }
      });
      y += 2;
    }

    if (
      Array.isArray(notes.practiceQuestions.longAnswer) &&
      notes.practiceQuestions.longAnswer.length > 0
    ) {
      renderWrappedLines('B. Long-Answer / Descriptive Examination Questions (8 – 10 Marks):', {
        style: 'bold',
        size: 9.8,
        lineHeight: 4.4,
      });
      notes.practiceQuestions.longAnswer.forEach((lq, qIdx) => {
        renderWrappedLines(`Q${qIdx + 1}. ${lq.question}`, {
          style: 'bold',
          size: 9.3,
          indent: 2,
          lineHeight: 4.1,
        });
        if (lq.answerOutline) {
          renderWrappedLines(`Answer Outline: ${lq.answerOutline}`, {
            size: 9,
            indent: 5,
            lineHeight: 4,
          });
        }
      });
      y += 2;
    }
  }

  // Quick Revision Summary
  if (notes.quickSummary) {
    ensureSpace(16);
    renderWrappedLines(`Quick Revision Summary — Unit ${notes.unitNumber}:`, {
      style: 'bold',
      size: 10.5,
      lineHeight: 4.6,
    });
    renderWrappedLines(notes.quickSummary, { size: 9.5, lineHeight: 4.2 });
    y += 2;
  }

  // Takeaways
  if (Array.isArray(notes.importantTakeaways) && notes.importantTakeaways.length > 0) {
    ensureSpace(16);
    renderWrappedLines('Important Examination Takeaways:', {
      style: 'bold',
      size: 10.5,
      lineHeight: 4.5,
    });
    for (const tk of notes.importantTakeaways) {
      renderWrappedLines(`• ${tk}`, { size: 9.4, indent: 3, lineHeight: 4.2 });
    }
  }

  const safeSub = subjectCode.replace(/[^a-zA-Z0-9_-]/g, '_');
  docPdf.save(`Notes_${safeSub}_Unit_${notes.unitNumber}.pdf`);
}

export async function exportAINotesToWord(params: {
  subjectCode: string;
  subjectName: string;
  department: string;
  semester: number;
  notes: GeneratedNotesData;
}) {
  const { subjectCode, subjectName, department, semester, notes } = params;
  const deptFull = getDepartmentName(department);

  const borderSpec = {
    top: { style: BorderStyle.SINGLE, size: 6, color: '000000' },
    bottom: { style: BorderStyle.SINGLE, size: 6, color: '000000' },
    left: { style: BorderStyle.SINGLE, size: 6, color: '000000' },
    right: { style: BorderStyle.SINGLE, size: 6, color: '000000' },
  };

  const lightBoxBorder = {
    top: { style: BorderStyle.SINGLE, size: 4, color: 'CBD5E1' },
    bottom: { style: BorderStyle.SINGLE, size: 4, color: 'CBD5E1' },
    left: { style: BorderStyle.SINGLE, size: 12, color: '3659C9' },
    right: { style: BorderStyle.SINGLE, size: 4, color: 'CBD5E1' },
  };

  const docChildren: any[] = [
    new Paragraph({
      alignment: AlignmentType.CENTER,
      spacing: { after: 80 },
      children: [
        new TextRun({
          text: `ACADEMIC STUDY NOTES — SEMESTER ${semester}`,
          bold: true,
          font: 'Times New Roman',
          size: 26,
        }),
      ],
    }),
    ...(deptFull
      ? [
          new Paragraph({
            alignment: AlignmentType.CENTER,
            spacing: { after: 80 },
            children: [
              new TextRun({
                text: `DEPARTMENT OF ${deptFull.toUpperCase()}`,
                bold: true,
                font: 'Times New Roman',
                size: 22,
              }),
            ],
          }),
        ]
      : []),
    new Paragraph({
      alignment: AlignmentType.LEFT,
      spacing: { after: 120 },
      children: [
        new TextRun({
          text: `Subject: ${subjectName} (${subjectCode})    |    UNIT – ${notes.unitNumber}: ${notes.unitTitle || ''}`,
          bold: true,
          font: 'Times New Roman',
          size: 21,
        }),
      ],
    }),
  ];

  if (notes.overview) {
    docChildren.push(
      new Paragraph({
        spacing: { before: 120, after: 120 },
        children: [
          new TextRun({ text: 'Unit Overview: ', bold: true, font: 'Times New Roman', size: 21 }),
          new TextRun({ text: notes.overview, font: 'Times New Roman', size: 21 }),
        ],
      })
    );
  }

  for (let idx = 0; idx < (notes.sections || []).length; idx++) {
    const sec = notes.sections[idx];
    const numberedHeading = sec.heading.match(/^\d+\./)
      ? sec.heading
      : `${idx + 1}. ${sec.heading}`;

    docChildren.push(
      new Paragraph({
        heading: HeadingLevel.HEADING_2,
        spacing: { before: 220, after: 60 },
        children: [
          new TextRun({
            text: numberedHeading,
            bold: true,
            font: 'Times New Roman',
            size: 24,
          }),
        ],
      })
    );

    if (sec.subheading) {
      docChildren.push(
        new Paragraph({
          spacing: { after: 80 },
          children: [
            new TextRun({
              text: sec.subheading,
              italics: true,
              font: 'Times New Roman',
              size: 20,
            }),
          ],
        })
      );
    }

    if (sec.definition) {
      docChildren.push(
        new Paragraph({
          spacing: { after: 80 },
          children: [
            new TextRun({ text: 'Definition: ', bold: true, font: 'Times New Roman', size: 21 }),
            new TextRun({ text: sec.definition, font: 'Times New Roman', size: 21 }),
          ],
        })
      );
    }

    if (Array.isArray(sec.additionalDefinitions) && sec.additionalDefinitions.length > 0) {
      docChildren.push(
        new Paragraph({
          spacing: { after: 40 },
          children: [
            new TextRun({
              text: 'Important Technical Terms:',
              bold: true,
              font: 'Times New Roman',
              size: 21,
            }),
          ],
        })
      );
      for (const defItem of sec.additionalDefinitions) {
        docChildren.push(
          new Paragraph({
            spacing: { after: 40 },
            children: [
              new TextRun({
                text: `• ${defItem.term}: `,
                bold: true,
                font: 'Times New Roman',
                size: 20,
              }),
              new TextRun({
                text: defItem.definition,
                font: 'Times New Roman',
                size: 20,
              }),
            ],
          })
        );
      }
    }

    if (sec.explanation) {
      docChildren.push(
        new Paragraph({
          spacing: { before: 40, after: 40 },
          children: [
            new TextRun({
              text: 'Detailed Explanation:',
              bold: true,
              font: 'Times New Roman',
              size: 21,
            }),
          ],
        })
      );
      const paragraphs = sec.explanation.split(/\n+/).filter(Boolean);
      for (const p of paragraphs) {
        docChildren.push(
          new Paragraph({
            spacing: { after: 80 },
            children: [new TextRun({ text: p, font: 'Times New Roman', size: 21 })],
          })
        );
      }
    }

    if (sec.supplementaryNote) {
      docChildren.push(
        new Paragraph({
          spacing: { after: 80 },
          children: [
            new TextRun({
              text: 'Supplementary Academic Note (Extended Context): ',
              bold: true,
              italics: true,
              font: 'Times New Roman',
              size: 20,
            }),
            new TextRun({
              text: sec.supplementaryNote,
              italics: true,
              font: 'Times New Roman',
              size: 20,
            }),
          ],
        })
      );
    }

    if (Array.isArray(sec.keyPoints) && sec.keyPoints.length > 0) {
      docChildren.push(
        new Paragraph({
          spacing: { after: 40 },
          children: [
            new TextRun({
              text: 'Important Points:',
              bold: true,
              font: 'Times New Roman',
              size: 21,
            }),
          ],
        })
      );
      for (const kp of sec.keyPoints) {
        docChildren.push(
          new Paragraph({
            spacing: { after: 40 },
            children: [new TextRun({ text: `• ${kp}`, font: 'Times New Roman', size: 20 })],
          })
        );
      }
    }

    if (sec.example) {
      docChildren.push(
        new Paragraph({
          spacing: { before: 60, after: 100 },
          children: [
            new TextRun({
              text: 'Example / Practical Application: ',
              bold: true,
              italics: true,
              font: 'Times New Roman',
              size: 20,
            }),
            new TextRun({ text: sec.example, italics: true, font: 'Times New Roman', size: 20 }),
          ],
        })
      );
    }

    // Diagram in Word
    if (
      sec.diagram &&
      (sec.diagram.structuredDiagram ||
        (Array.isArray(sec.diagram.flowSteps) && sec.diagram.flowSteps.length > 0))
    ) {
      docChildren.push(
        new Paragraph({
          spacing: { before: 80, after: 40 },
          children: [
            new TextRun({
              text: `Diagram — ${sec.diagram.title || 'Labelled Diagram'} (${
                sec.diagram.diagramType || 'Block Diagram'
              }):`,
              bold: true,
              font: 'Times New Roman',
              size: 21,
            }),
          ],
        })
      );

      const diagCellParagraphs: Paragraph[] = [];
      if (Array.isArray(sec.diagram.flowSteps) && sec.diagram.flowSteps.length > 0) {
        diagCellParagraphs.push(
          new Paragraph({
            spacing: { after: 60 },
            children: [
              new TextRun({
                text: `Flow Sequence: ${sec.diagram.flowSteps.join('  -->  ')}`,
                bold: true,
                font: 'Courier New',
                size: 18,
              }),
            ],
          })
        );
      }
      if (sec.diagram.structuredDiagram) {
        for (const dLine of sec.diagram.structuredDiagram.split('\n')) {
          diagCellParagraphs.push(
            new Paragraph({
              spacing: { after: 20 },
              children: [
                new TextRun({
                  text: dLine || ' ',
                  font: 'Courier New',
                  size: 18,
                }),
              ],
            })
          );
        }
      }

      docChildren.push(
        new Table({
          width: { size: 100, type: WidthType.PERCENTAGE },
          rows: [
            new TableRow({
              children: [
                new TableCell({
                  borders: lightBoxBorder,
                  shading: { fill: 'F8FAFC' },
                  children: diagCellParagraphs,
                }),
              ],
            }),
          ],
        })
      );

      if (sec.diagram.description) {
        docChildren.push(
          new Paragraph({
            spacing: { before: 40, after: 100 },
            children: [
              new TextRun({
                text: 'Diagram Description: ',
                bold: true,
                font: 'Times New Roman',
                size: 20,
              }),
              new TextRun({
                text: sec.diagram.description,
                font: 'Times New Roman',
                size: 20,
              }),
            ],
          })
        );
      }
    }

    // Program & Code in Word
    if (sec.program && sec.program.code) {
      docChildren.push(
        new Paragraph({
          spacing: { before: 80, after: 40 },
          children: [
            new TextRun({
              text: `Program / Code (${sec.program.language || 'Program'}): ${
                sec.program.title || ''
              }`,
              bold: true,
              font: 'Times New Roman',
              size: 21,
            }),
          ],
        })
      );

      const codeParagraphs = sec.program.code.split('\n').map(
        (line) =>
          new Paragraph({
            spacing: { after: 20 },
            children: [
              new TextRun({
                text: line || ' ',
                font: 'Courier New',
                size: 18,
              }),
            ],
          })
      );

      docChildren.push(
        new Table({
          width: { size: 100, type: WidthType.PERCENTAGE },
          rows: [
            new TableRow({
              children: [
                new TableCell({
                  borders: lightBoxBorder,
                  shading: { fill: 'F1F5F9' },
                  children: codeParagraphs,
                }),
              ],
            }),
          ],
        })
      );

      if (sec.program.explanation) {
        docChildren.push(
          new Paragraph({
            spacing: { before: 40, after: 60 },
            children: [
              new TextRun({
                text: 'Program Explanation: ',
                bold: true,
                font: 'Times New Roman',
                size: 20,
              }),
              new TextRun({
                text: sec.program.explanation,
                font: 'Times New Roman',
                size: 20,
              }),
            ],
          })
        );
      }

      if (sec.program.sampleOutput) {
        docChildren.push(
          new Paragraph({
            spacing: { after: 80 },
            children: [
              new TextRun({
                text: 'Sample Output: ',
                bold: true,
                font: 'Times New Roman',
                size: 20,
              }),
              new TextRun({
                text: sec.program.sampleOutput,
                font: 'Courier New',
                size: 18,
              }),
            ],
          })
        );
      }
    }

    // Numerical Problem in Word
    if (sec.numericalProblem && sec.numericalProblem.problemStatement) {
      docChildren.push(
        new Paragraph({
          spacing: { before: 80, after: 40 },
          children: [
            new TextRun({
              text: 'Numerical Problem: ',
              bold: true,
              font: 'Times New Roman',
              size: 21,
            }),
            new TextRun({
              text: sec.numericalProblem.problemStatement,
              bold: true,
              font: 'Times New Roman',
              size: 20,
            }),
          ],
        })
      );

      if (sec.numericalProblem.givenData) {
        docChildren.push(
          new Paragraph({
            spacing: { after: 40 },
            children: [
              new TextRun({ text: 'Given Data: ', bold: true, font: 'Times New Roman', size: 20 }),
              new TextRun({
                text: sec.numericalProblem.givenData,
                font: 'Times New Roman',
                size: 20,
              }),
            ],
          })
        );
      }

      if (sec.numericalProblem.formulaUsed) {
        docChildren.push(
          new Paragraph({
            spacing: { after: 40 },
            children: [
              new TextRun({
                text: 'Formula Used: ',
                bold: true,
                font: 'Times New Roman',
                size: 20,
              }),
              new TextRun({
                text: sec.numericalProblem.formulaUsed,
                italics: true,
                font: 'Times New Roman',
                size: 20,
              }),
            ],
          })
        );
      }

      if (
        Array.isArray(sec.numericalProblem.stepByStepSolution) &&
        sec.numericalProblem.stepByStepSolution.length > 0
      ) {
        for (let sIdx = 0; sIdx < sec.numericalProblem.stepByStepSolution.length; sIdx++) {
          docChildren.push(
            new Paragraph({
              spacing: { after: 30 },
              children: [
                new TextRun({
                  text: `Step ${sIdx + 1}: `,
                  bold: true,
                  font: 'Times New Roman',
                  size: 20,
                }),
                new TextRun({
                  text: sec.numericalProblem.stepByStepSolution[sIdx],
                  font: 'Times New Roman',
                  size: 20,
                }),
              ],
            })
          );
        }
      }

      if (sec.numericalProblem.finalAnswer) {
        docChildren.push(
          new Paragraph({
            spacing: { after: 80 },
            children: [
              new TextRun({
                text: 'Final Answer: ',
                bold: true,
                font: 'Times New Roman',
                size: 20,
              }),
              new TextRun({
                text: sec.numericalProblem.finalAnswer,
                bold: true,
                font: 'Times New Roman',
                size: 20,
              }),
            ],
          })
        );
      }
    }

    // Comparison Table in Word
    const wordTableRows = sec.comparisonTable ? normalizeTableRows(sec.comparisonTable.rows) : [];
    if (
      sec.comparisonTable &&
      Array.isArray(sec.comparisonTable.headers) &&
      sec.comparisonTable.headers.length > 0 &&
      wordTableRows.length > 0
    ) {
      if (sec.comparisonTable.title) {
        docChildren.push(
          new Paragraph({
            spacing: { before: 60, after: 40 },
            children: [
              new TextRun({
                text: `Table: ${sec.comparisonTable.title}`,
                bold: true,
                font: 'Times New Roman',
                size: 20,
              }),
            ],
          })
        );
      }
      const headers = sec.comparisonTable.headers;
      const colPct = Math.floor(100 / headers.length);
      const tHeader = new TableRow({
        tableHeader: true,
        children: headers.map(
          (h) =>
            new TableCell({
              width: { size: colPct, type: WidthType.PERCENTAGE },
              borders: borderSpec,
              shading: { fill: 'EBF0F5' },
              verticalAlign: VerticalAlign.CENTER,
              children: [
                new Paragraph({
                  alignment: AlignmentType.CENTER,
                  children: [
                    new TextRun({
                      text: String(h),
                      bold: true,
                      font: 'Times New Roman',
                      size: 20,
                    }),
                  ],
                }),
              ],
            })
        ),
      });

      const tRows = wordTableRows.map(
        (r) =>
          new TableRow({
            children: headers.map(
              (_, cIdx) =>
                new TableCell({
                  width: { size: colPct, type: WidthType.PERCENTAGE },
                  borders: borderSpec,
                  verticalAlign: VerticalAlign.CENTER,
                  children: [
                    new Paragraph({
                      children: [
                        new TextRun({
                          text: String(r[cIdx] || ''),
                          font: 'Times New Roman',
                          size: 19,
                        }),
                      ],
                    }),
                  ],
                })
            ),
          })
      );

      docChildren.push(
        new Table({
          width: { size: 100, type: WidthType.PERCENTAGE },
          rows: [tHeader, ...tRows],
        })
      );
    }
  }

  // Practice Questions in Word
  if (
    notes.practiceQuestions &&
    ((Array.isArray(notes.practiceQuestions.shortAnswer) &&
      notes.practiceQuestions.shortAnswer.length > 0) ||
      (Array.isArray(notes.practiceQuestions.longAnswer) &&
        notes.practiceQuestions.longAnswer.length > 0))
  ) {
    docChildren.push(
      new Paragraph({
        heading: HeadingLevel.HEADING_2,
        spacing: { before: 220, after: 80 },
        children: [
          new TextRun({
            text: `Unit ${notes.unitNumber} Practice Questions`,
            bold: true,
            font: 'Times New Roman',
            size: 23,
          }),
        ],
      })
    );

    if (
      Array.isArray(notes.practiceQuestions.shortAnswer) &&
      notes.practiceQuestions.shortAnswer.length > 0
    ) {
      docChildren.push(
        new Paragraph({
          spacing: { after: 40 },
          children: [
            new TextRun({
              text: 'A. Short-Answer Questions:',
              bold: true,
              font: 'Times New Roman',
              size: 21,
            }),
          ],
        })
      );
      notes.practiceQuestions.shortAnswer.forEach((sq, idx) => {
        docChildren.push(
          new Paragraph({
            spacing: { after: 30 },
            children: [
              new TextRun({
                text: `Q${idx + 1}. ${sq.question}`,
                bold: true,
                font: 'Times New Roman',
                size: 20,
              }),
            ],
          })
        );
        if (sq.answerKeyPoints) {
          docChildren.push(
            new Paragraph({
              spacing: { after: 50 },
              children: [
                new TextRun({
                  text: `Key Answer Points: ${sq.answerKeyPoints}`,
                  font: 'Times New Roman',
                  size: 19,
                }),
              ],
            })
          );
        }
      });
    }

    if (
      Array.isArray(notes.practiceQuestions.longAnswer) &&
      notes.practiceQuestions.longAnswer.length > 0
    ) {
      docChildren.push(
        new Paragraph({
          spacing: { before: 80, after: 40 },
          children: [
            new TextRun({
              text: 'B. Long-Answer Questions:',
              bold: true,
              font: 'Times New Roman',
              size: 21,
            }),
          ],
        })
      );
      notes.practiceQuestions.longAnswer.forEach((lq, idx) => {
        docChildren.push(
          new Paragraph({
            spacing: { after: 30 },
            children: [
              new TextRun({
                text: `Q${idx + 1}. ${lq.question}`,
                bold: true,
                font: 'Times New Roman',
                size: 20,
              }),
            ],
          })
        );
        if (lq.answerOutline) {
          docChildren.push(
            new Paragraph({
              spacing: { after: 50 },
              children: [
                new TextRun({
                  text: `Answer Outline: ${lq.answerOutline}`,
                  font: 'Times New Roman',
                  size: 19,
                }),
              ],
            })
          );
        }
      });
    }
  }

  // Quick Summary in Word
  if (notes.quickSummary) {
    docChildren.push(
      new Paragraph({
        spacing: { before: 180, after: 80 },
        children: [
          new TextRun({
            text: `Quick Revision Summary — Unit ${notes.unitNumber}: `,
            bold: true,
            font: 'Times New Roman',
            size: 22,
          }),
          new TextRun({
            text: notes.quickSummary,
            font: 'Times New Roman',
            size: 20,
          }),
        ],
      })
    );
  }

  if (Array.isArray(notes.importantTakeaways) && notes.importantTakeaways.length > 0) {
    docChildren.push(
      new Paragraph({
        spacing: { before: 160, after: 60 },
        children: [
          new TextRun({
            text: 'Important Examination Takeaways:',
            bold: true,
            font: 'Times New Roman',
            size: 22,
          }),
        ],
      })
    );
    for (const tk of notes.importantTakeaways) {
      docChildren.push(
        new Paragraph({
          spacing: { after: 40 },
          children: [new TextRun({ text: `• ${tk}`, font: 'Times New Roman', size: 20 })],
        })
      );
    }
  }

  const docWord = new Document({
    sections: [
      {
        properties: {
          page: {
            size: { width: 11906, height: 16838 },
            margin: { top: 720, right: 720, bottom: 720, left: 720 },
          },
        },
        children: docChildren,
      },
    ],
  });

  const blob = await Packer.toBlob(docWord);
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  const safeSub = subjectCode.replace(/[^a-zA-Z0-9_-]/g, '_');
  link.href = url;
  link.download = `Notes_${safeSub}_Unit_${notes.unitNumber}.docx`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export function exportSmartRevisionToPdf(params: {
  subjectCode: string;
  subjectName: string;
  department: string;
  semester: number;
  revision: SmartRevisionData;
}) {
  const { subjectCode, subjectName, department, semester, revision } = params;
  const docPdf = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
  });

  const pageWidth = docPdf.internal.pageSize.getWidth();
  const pageHeight = docPdf.internal.pageSize.getHeight();
  const marginX = 15;
  const contentWidth = pageWidth - marginX * 2;
  let y = 16;

  const ensureSpace = (neededMm: number) => {
    if (y + neededMm > pageHeight - 16) {
      docPdf.addPage();
      y = 16;
    }
  };

  const deptFull = getDepartmentName(department);

  docPdf.setFont('times', 'bold');
  docPdf.setFontSize(13);
  docPdf.text('BASAVESHWAR ENGINEERING COLLEGE, BAGALKOTE', pageWidth / 2, y, {
    align: 'center',
  });
  y += 5;

  if (deptFull) {
    docPdf.setFontSize(10);
    docPdf.text(`DEPARTMENT OF ${deptFull.toUpperCase()}`, pageWidth / 2, y, {
      align: 'center',
    });
    y += 5;
  }

  docPdf.setFontSize(11);
  docPdf.text(`SMART REVISION SHEET — SEMESTER ${semester}`, pageWidth / 2, y, {
    align: 'center',
  });
  y += 6;

  docPdf.setFontSize(10);
  docPdf.text(`Subject: ${subjectName} (${subjectCode})`, marginX, y);
  docPdf.text(`UNIT – ${revision.unitNumber}: ${revision.unitTitle || ''}`, pageWidth - marginX, y, {
    align: 'right',
  });
  y += 4;

  docPdf.setLineWidth(0.35);
  docPdf.line(marginX, y, pageWidth - marginX, y);
  y += 6;

  // Quick Summary
  if (revision.quickSummary) {
    docPdf.setFont('times', 'bold');
    docPdf.setFontSize(10.5);
    docPdf.text('1. Quick Unit Revision Summary', marginX, y);
    y += 4.5;
    docPdf.setFont('times', 'normal');
    docPdf.setFontSize(9.5);
    const sumLines = docPdf.splitTextToSize(revision.quickSummary, contentWidth);
    ensureSpace(sumLines.length * 4.2 + 4);
    docPdf.text(sumLines, marginX, y);
    y += sumLines.length * 4.2 + 5;
  }

  // Important Definitions
  if (Array.isArray(revision.importantDefinitions) && revision.importantDefinitions.length > 0) {
    ensureSpace(20);
    docPdf.setFont('times', 'bold');
    docPdf.setFontSize(10.5);
    docPdf.text('2. Important Definitions', marginX, y);
    y += 3;
    autoTable(docPdf, {
      startY: y,
      margin: { left: marginX, right: marginX },
      head: [['Term / Concept', 'Exam-Ready Definition']],
      body: revision.importantDefinitions.map((d) => [d.term, d.definition]),
      theme: 'grid',
      styles: {
        font: 'times',
        fontSize: 9,
        textColor: [0, 0, 0],
        lineColor: [0, 0, 0],
        lineWidth: 0.2,
        cellPadding: 2,
      },
      headStyles: {
        fillColor: [235, 239, 245],
        textColor: [0, 0, 0],
        fontStyle: 'bold',
      },
      columnStyles: {
        0: { cellWidth: 48, fontStyle: 'bold' },
        1: { cellWidth: 'auto' },
      },
    });
    y = ((docPdf as any).lastAutoTable?.finalY || y + 15) + 6;
  }

  // Core Concepts
  if (Array.isArray(revision.coreConcepts) && revision.coreConcepts.length > 0) {
    ensureSpace(16);
    docPdf.setFont('times', 'bold');
    docPdf.setFontSize(10.5);
    docPdf.text('3. Main Concepts & Key Points', marginX, y);
    y += 4.5;

    for (const cc of revision.coreConcepts) {
      ensureSpace(12);
      docPdf.setFont('times', 'bold');
      docPdf.setFontSize(9.8);
      docPdf.text(`• ${cc.concept}`, marginX, y);
      y += 4;
      docPdf.setFont('times', 'normal');
      docPdf.setFontSize(9.2);
      for (const kp of cc.keyPoints || []) {
        const kpLines = docPdf.splitTextToSize(`- ${kp}`, contentWidth - 6);
        ensureSpace(kpLines.length * 4 + 1);
        docPdf.text(kpLines, marginX + 5, y);
        y += kpLines.length * 4 + 1;
      }
      y += 2;
    }
    y += 2;
  }

  // Important Differences
  if (Array.isArray(revision.importantDifferences) && revision.importantDifferences.length > 0) {
    ensureSpace(20);
    docPdf.setFont('times', 'bold');
    docPdf.setFontSize(10.5);
    docPdf.text('4. Important Comparisons & Differences', marginX, y);
    y += 4;
    for (const diff of revision.importantDifferences) {
      const diffRows = normalizeTableRows(diff.rows);
      ensureSpace(18);
      docPdf.setFont('times', 'bold');
      docPdf.setFontSize(9.5);
      docPdf.text(diff.title, marginX, y);
      y += 2.5;
      autoTable(docPdf, {
        startY: y,
        margin: { left: marginX, right: marginX },
        head: [diff.headers],
        body: diffRows,
        theme: 'grid',
        styles: {
          font: 'times',
          fontSize: 8.8,
          textColor: [0, 0, 0],
          lineColor: [0, 0, 0],
          lineWidth: 0.2,
          cellPadding: 2,
        },
        headStyles: {
          fillColor: [235, 239, 245],
          textColor: [0, 0, 0],
          fontStyle: 'bold',
        },
      });
      y = ((docPdf as any).lastAutoTable?.finalY || y + 15) + 5;
    }
  }

  // Formulas & Rules
  if (Array.isArray(revision.formulasAndRules) && revision.formulasAndRules.length > 0) {
    ensureSpace(18);
    docPdf.setFont('times', 'bold');
    docPdf.setFontSize(10.5);
    docPdf.text('5. Key Formulas, Equations & Rules', marginX, y);
    y += 3;
    autoTable(docPdf, {
      startY: y,
      margin: { left: marginX, right: marginX },
      head: [['Name / Principle', 'Formula / Rule', 'Application']],
      body: revision.formulasAndRules.map((f) => [f.name, f.expression, f.usage]),
      theme: 'grid',
      styles: {
        font: 'times',
        fontSize: 9,
        textColor: [0, 0, 0],
        lineColor: [0, 0, 0],
        lineWidth: 0.2,
        cellPadding: 2,
      },
      headStyles: {
        fillColor: [235, 239, 245],
        textColor: [0, 0, 0],
        fontStyle: 'bold',
      },
    });
    y = ((docPdf as any).lastAutoTable?.finalY || y + 15) + 6;
  }

  // Frequent Exam Topics
  if (Array.isArray(revision.frequentExamTopics) && revision.frequentExamTopics.length > 0) {
    ensureSpace(18);
    docPdf.setFont('times', 'bold');
    docPdf.setFontSize(10.5);
    docPdf.text('6. Frequently Important Examination Topics', marginX, y);
    y += 3;
    autoTable(docPdf, {
      startY: y,
      margin: { left: marginX, right: marginX },
      head: [['High-Yield Topic', 'Examination Answering Strategy']],
      body: revision.frequentExamTopics.map((ft) => [ft.topic, ft.examTip]),
      theme: 'grid',
      styles: {
        font: 'times',
        fontSize: 9,
        textColor: [0, 0, 0],
        lineColor: [0, 0, 0],
        lineWidth: 0.2,
        cellPadding: 2,
      },
      headStyles: {
        fillColor: [235, 239, 245],
        textColor: [0, 0, 0],
        fontStyle: 'bold',
      },
      columnStyles: {
        0: { cellWidth: 55, fontStyle: 'bold' },
        1: { cellWidth: 'auto' },
      },
    });
  }

  const safeSub = subjectCode.replace(/[^a-zA-Z0-9_-]/g, '_');
  docPdf.save(`Smart_Revision_${safeSub}_Unit_${revision.unitNumber}.pdf`);
}

export async function exportSmartRevisionToWord(params: {
  subjectCode: string;
  subjectName: string;
  department: string;
  semester: number;
  revision: SmartRevisionData;
}) {
  const { subjectCode, subjectName, department, semester, revision } = params;
  const deptFull = getDepartmentName(department);

  const borderSpec = {
    top: { style: BorderStyle.SINGLE, size: 6, color: '000000' },
    bottom: { style: BorderStyle.SINGLE, size: 6, color: '000000' },
    left: { style: BorderStyle.SINGLE, size: 6, color: '000000' },
    right: { style: BorderStyle.SINGLE, size: 6, color: '000000' },
  };

  const docChildren: any[] = [
    new Paragraph({
      alignment: AlignmentType.CENTER,
      spacing: { after: 80 },
      children: [
        new TextRun({
          text: 'BASAVESHWAR ENGINEERING COLLEGE, BAGALKOTE',
          bold: true,
          font: 'Times New Roman',
          size: 28,
        }),
      ],
    }),
    ...(deptFull
      ? [
          new Paragraph({
            alignment: AlignmentType.CENTER,
            spacing: { after: 80 },
            children: [
              new TextRun({
                text: `DEPARTMENT OF ${deptFull.toUpperCase()}`,
                bold: true,
                font: 'Times New Roman',
                size: 22,
              }),
            ],
          }),
        ]
      : []),
    new Paragraph({
      alignment: AlignmentType.CENTER,
      spacing: { after: 140 },
      children: [
        new TextRun({
          text: `SMART REVISION SHEET — SEMESTER ${semester}`,
          bold: true,
          font: 'Times New Roman',
          size: 24,
        }),
      ],
    }),
    new Paragraph({
      alignment: AlignmentType.LEFT,
      spacing: { after: 120 },
      children: [
        new TextRun({
          text: `Subject: ${subjectName} (${subjectCode})    |    UNIT – ${revision.unitNumber}: ${revision.unitTitle || ''}`,
          bold: true,
          font: 'Times New Roman',
          size: 21,
        }),
      ],
    }),
  ];

  if (revision.quickSummary) {
    docChildren.push(
      new Paragraph({
        heading: HeadingLevel.HEADING_2,
        spacing: { before: 140, after: 60 },
        children: [
          new TextRun({
            text: '1. Quick Unit Revision Summary',
            bold: true,
            font: 'Times New Roman',
            size: 23,
          }),
        ],
      }),
      new Paragraph({
        spacing: { after: 120 },
        children: [new TextRun({ text: revision.quickSummary, font: 'Times New Roman', size: 21 })],
      })
    );
  }

  if (Array.isArray(revision.importantDefinitions) && revision.importantDefinitions.length > 0) {
    docChildren.push(
      new Paragraph({
        heading: HeadingLevel.HEADING_2,
        spacing: { before: 140, after: 80 },
        children: [
          new TextRun({
            text: '2. Important Definitions',
            bold: true,
            font: 'Times New Roman',
            size: 23,
          }),
        ],
      })
    );
    for (const d of revision.importantDefinitions) {
      docChildren.push(
        new Paragraph({
          spacing: { after: 60 },
          children: [
            new TextRun({ text: `• ${d.term}: `, bold: true, font: 'Times New Roman', size: 20 }),
            new TextRun({ text: d.definition, font: 'Times New Roman', size: 20 }),
          ],
        })
      );
    }
  }

  if (Array.isArray(revision.coreConcepts) && revision.coreConcepts.length > 0) {
    docChildren.push(
      new Paragraph({
        heading: HeadingLevel.HEADING_2,
        spacing: { before: 160, after: 80 },
        children: [
          new TextRun({
            text: '3. Main Concepts & Key Points',
            bold: true,
            font: 'Times New Roman',
            size: 23,
          }),
        ],
      })
    );
    for (const cc of revision.coreConcepts) {
      docChildren.push(
        new Paragraph({
          spacing: { before: 60, after: 40 },
          children: [new TextRun({ text: cc.concept, bold: true, font: 'Times New Roman', size: 21 })],
        })
      );
      for (const kp of cc.keyPoints || []) {
        docChildren.push(
          new Paragraph({
            spacing: { after: 35 },
            children: [new TextRun({ text: `  - ${kp}`, font: 'Times New Roman', size: 20 })],
          })
        );
      }
    }
  }

  if (Array.isArray(revision.importantDifferences) && revision.importantDifferences.length > 0) {
    docChildren.push(
      new Paragraph({
        heading: HeadingLevel.HEADING_2,
        spacing: { before: 160, after: 80 },
        children: [
          new TextRun({
            text: '4. Important Comparisons & Differences',
            bold: true,
            font: 'Times New Roman',
            size: 23,
          }),
        ],
      })
    );

    for (const diff of revision.importantDifferences) {
      docChildren.push(
        new Paragraph({
          spacing: { before: 80, after: 60 },
          children: [new TextRun({ text: diff.title, bold: true, font: 'Times New Roman', size: 21 })],
        })
      );
      const headers = diff.headers || [];
      if (headers.length > 0) {
        const colPct = Math.floor(100 / headers.length);
        const hRow = new TableRow({
          tableHeader: true,
          children: headers.map(
            (h) =>
              new TableCell({
                width: { size: colPct, type: WidthType.PERCENTAGE },
                borders: borderSpec,
                shading: { fill: 'EBF0F5' },
                children: [
                  new Paragraph({
                    alignment: AlignmentType.CENTER,
                    children: [new TextRun({ text: String(h), bold: true, font: 'Times New Roman', size: 20 })],
                  }),
                ],
              })
          ),
        });
        const dRows = normalizeTableRows(diff.rows).map(
          (r) =>
            new TableRow({
              children: headers.map(
                (_, cIdx) =>
                  new TableCell({
                    width: { size: colPct, type: WidthType.PERCENTAGE },
                    borders: borderSpec,
                    children: [
                      new Paragraph({
                        children: [new TextRun({ text: String(r[cIdx] || ''), font: 'Times New Roman', size: 19 })],
                      }),
                    ],
                  })
              ),
            })
        );
        docChildren.push(
          new Table({
            width: { size: 100, type: WidthType.PERCENTAGE },
            rows: [hRow, ...dRows],
          })
        );
      }
    }
  }

  if (Array.isArray(revision.formulasAndRules) && revision.formulasAndRules.length > 0) {
    docChildren.push(
      new Paragraph({
        heading: HeadingLevel.HEADING_2,
        spacing: { before: 160, after: 80 },
        children: [
          new TextRun({
            text: '5. Key Formulas, Equations & Rules',
            bold: true,
            font: 'Times New Roman',
            size: 23,
          }),
        ],
      })
    );
    for (const f of revision.formulasAndRules) {
      docChildren.push(
        new Paragraph({
          spacing: { after: 60 },
          children: [
            new TextRun({ text: `• ${f.name}: `, bold: true, font: 'Times New Roman', size: 20 }),
            new TextRun({ text: `${f.expression} — (${f.usage})`, font: 'Times New Roman', size: 20 }),
          ],
        })
      );
    }
  }

  if (Array.isArray(revision.frequentExamTopics) && revision.frequentExamTopics.length > 0) {
    docChildren.push(
      new Paragraph({
        heading: HeadingLevel.HEADING_2,
        spacing: { before: 160, after: 80 },
        children: [
          new TextRun({
            text: '6. Frequently Important Examination Topics',
            bold: true,
            font: 'Times New Roman',
            size: 23,
          }),
        ],
      })
    );
    for (const ft of revision.frequentExamTopics) {
      docChildren.push(
        new Paragraph({
          spacing: { after: 60 },
          children: [
            new TextRun({ text: `• ${ft.topic}: `, bold: true, font: 'Times New Roman', size: 20 }),
            new TextRun({ text: ft.examTip, font: 'Times New Roman', size: 20 }),
          ],
        })
      );
    }
  }

  const docWord = new Document({
    sections: [
      {
        properties: {
          page: {
            size: { width: 11906, height: 16838 },
            margin: { top: 720, right: 720, bottom: 720, left: 720 },
          },
        },
        children: docChildren,
      },
    ],
  });

  const blob = await Packer.toBlob(docWord);
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  const safeSub = subjectCode.replace(/[^a-zA-Z0-9_-]/g, '_');
  link.href = url;
  link.download = `Smart_Revision_${safeSub}_Unit_${revision.unitNumber}.docx`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
