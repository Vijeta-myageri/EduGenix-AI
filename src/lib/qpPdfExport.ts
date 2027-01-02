import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import {
  QuestionPaperSetData,
  SubQuestionItem,
  getShortBllCode,
  ExamPatternConfig,
} from './qpPatterns';
import { getDepartmentById, getDepartmentName } from './departments';
import {
  renderSubQuestionArtifactsHtml,
  ensureDiagramNodeCoordinates,
  normalizeAndValidatePracticalSubQuestion,
} from './qpPracticalGenerator';

export interface QuestionPaperMetadata {
  subjectCode: string;
  subjectName: string;
  department: string;
  semester?: number | string;
  course?: string;
  division?: string;
  examType: string;
  examTitle?: string;
  maxMarks: number;
  durationText?: string;
  examDate?: string;
  academicYear?: string;
  facultyName?: string;
  instructionText: string;
  includePOColumn?: boolean;
}

const ROMAN_SEMESTERS: Record<number, string> = {
  1: 'I',
  2: 'II',
  3: 'III',
  4: 'IV',
  5: 'V',
  6: 'VI',
  7: 'VII',
  8: 'VIII',
};

const COLLEGE_LOGO_PATH = '/assets/bec_logo_clean.png';
let cachedCollegeLogoDataUrl: string | null = null;
let collegeLogoLoadPromise: Promise<string | null> | null = null;

function convertImageElementToPdfPngDataUrl(img: HTMLImageElement): string | null {
  if (typeof document === 'undefined') return null;
  const naturalWidth = img.naturalWidth || img.width || 220;
  const naturalHeight = img.naturalHeight || img.height || 236;
  if (naturalWidth <= 0 || naturalHeight <= 0) return null;

  // Match preview's square `w-[66px] h-[66px] object-cover` crop while preserving full resolution
  const cropSize = Math.min(naturalWidth, naturalHeight);
  const sx = Math.max(0, (naturalWidth - cropSize) / 2);
  const sy = Math.max(0, (naturalHeight - cropSize) / 2);
  const targetSize = Math.max(cropSize, 220);

  const canvas = document.createElement('canvas');
  canvas.width = targetSize;
  canvas.height = targetSize;

  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  ctx.clearRect(0, 0, targetSize, targetSize);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, sx, sy, cropSize, cropSize, 0, 0, targetSize, targetSize);

  // Match preview's `grayscale contrast-105` while preserving alpha channel
  try {
    const imageData = ctx.getImageData(0, 0, targetSize, targetSize);
    const data = imageData.data;
    const contrast = 1.05;
    for (let i = 0; i < data.length; i += 4) {
      const r = data[i];
      const g = data[i + 1];
      const b = data[i + 2];
      const luminance = 0.299 * r + 0.587 * g + 0.114 * b;
      const adjusted = Math.min(
        255,
        Math.max(0, Math.round((luminance - 128) * contrast + 128))
      );
      data[i] = adjusted;
      data[i + 1] = adjusted;
      data[i + 2] = adjusted;
    }
    ctx.putImageData(imageData, 0, 0);
  } catch {
    // If pixel manipulation is blocked, keep the drawn image on canvas
  }

  return canvas.toDataURL('image/png');
}

function loadHtmlImage(src: string, useCrossOrigin = true): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    if (typeof Image === 'undefined') {
      reject(new Error('Image constructor is unavailable'));
      return;
    }
    const img = new Image();
    if (useCrossOrigin && !src.startsWith('data:')) {
      img.crossOrigin = 'anonymous';
    }
    img.onload = async () => {
      try {
        if (typeof img.decode === 'function') {
          await img.decode();
        }
      } catch {
        // Ignore decode warning if onload already fired with valid dimensions
      }
      resolve(img);
    };
    img.onerror = () => reject(new Error(`Failed to load image: ${src}`));
    img.src = src;
  });
}

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      if (typeof reader.result === 'string') {
        resolve(reader.result);
      } else {
        reject(new Error('Failed to convert blob to data URL'));
      }
    };
    reader.onerror = () => reject(reader.error || new Error('FileReader error'));
    reader.readAsDataURL(blob);
  });
}

/**
 * Asynchronously loads the Basaveshwar Engineering College logo used in the preview
 * and converts it into a PDF-compatible base64 PNG data URL.
 */
export async function loadCollegeLogoForPdf(
  logoUrl: string = COLLEGE_LOGO_PATH
): Promise<string | null> {
  if (logoUrl === COLLEGE_LOGO_PATH && cachedCollegeLogoDataUrl) {
    return cachedCollegeLogoDataUrl;
  }

  if (logoUrl === COLLEGE_LOGO_PATH && collegeLogoLoadPromise) {
    return collegeLogoLoadPromise;
  }

  const loadTask = (async (): Promise<string | null> => {
    if (typeof window === 'undefined') return null;

    // Strategy 1: Load image directly with anonymous crossOrigin and convert via offscreen canvas
    try {
      const img = await loadHtmlImage(logoUrl, true);
      const dataUrl = convertImageElementToPdfPngDataUrl(img);
      if (dataUrl && dataUrl.startsWith('data:image/png;base64,')) {
        if (logoUrl === COLLEGE_LOGO_PATH) {
          cachedCollegeLogoDataUrl = dataUrl;
        }
        return dataUrl;
      }
    } catch {
      // Fall through to fetch-based strategy
    }

    // Strategy 2: Fetch image as Blob, convert to base64 data URL, then normalize via canvas
    try {
      const response = await fetch(logoUrl, { cache: 'force-cache', mode: 'cors' });
      if (response.ok) {
        const blob = await response.blob();
        const rawDataUrl = await blobToDataUrl(blob);
        try {
          const img = await loadHtmlImage(rawDataUrl, false);
          const processedDataUrl = convertImageElementToPdfPngDataUrl(img);
          const finalUrl = processedDataUrl || rawDataUrl;
          if (logoUrl === COLLEGE_LOGO_PATH) {
            cachedCollegeLogoDataUrl = finalUrl;
          }
          return finalUrl;
        } catch {
          if (logoUrl === COLLEGE_LOGO_PATH) {
            cachedCollegeLogoDataUrl = rawDataUrl;
          }
          return rawDataUrl;
        }
      }
    } catch {
      // Ignore error and return null if logo asset is unreachable
    }

    return null;
  })();

  if (logoUrl === COLLEGE_LOGO_PATH) {
    collegeLogoLoadPromise = loadTask.finally(() => {
      collegeLogoLoadPromise = null;
    });
    return collegeLogoLoadPromise;
  }

  return loadTask;
}

// Preload logo in browser environment so it is immediately ready when exporting PDF
if (typeof window !== 'undefined' && typeof document !== 'undefined') {
  void loadCollegeLogoForPdf();
}

export function getHeaderBranchCode(department?: string): string {
  if (!department) return '';
  const dept = getDepartmentById(department);
  return dept ? dept.code : department.toUpperCase();
}

export function formatHeaderDepartment(department?: string): string {
  if (!department) return '';
  const dept = getDepartmentById(department);
  if (dept) {
    const upperName = dept.name.toUpperCase();
    const upperCode = dept.code.toUpperCase();
    if (upperName.includes(`(${upperCode})`)) {
      return `DEPARTMENT OF ${upperName}`;
    }
    return `DEPARTMENT OF ${upperName} (${upperCode})`;
  }
  const fallbackName = getDepartmentName(department).toUpperCase();
  return `DEPARTMENT OF ${fallbackName}`;
}

export function formatHeaderAcademicYear(rawYear?: string): string {
  const trimmed = (rawYear || '').trim();
  if (!trimmed) return '';
  // Convert YYYY-YY (e.g., 2025-26) to YYYY-20YY (2025-2026) to match institutional format
  const shortMatch = trimmed.match(/^(\d{4})\s*[-/]\s*(\d{2})$/);
  if (shortMatch) {
    const startCentury = shortMatch[1].slice(0, 2);
    return `${shortMatch[1]}-${startCentury}${shortMatch[2]}`;
  }
  return trimmed;
}

export function formatHeaderAcademicSemester(
  academicYear?: string,
  semester?: number | string
): string {
  const formattedYear = formatHeaderAcademicYear(academicYear);
  const semRaw = String(semester ?? '').trim();
  const semNum = Number(semRaw.replace(/[^0-9]/g, ''));

  let semPart = '';
  if (Number.isFinite(semNum) && semNum >= 1 && semNum <= 8) {
    const oddEven = semNum % 2 === 0 ? 'even' : 'odd';
    const roman = ROMAN_SEMESTERS[semNum] || String(semNum);
    semPart = `${oddEven} ${roman} Semester`;
  } else if (semRaw) {
    semPart = `${semRaw} Semester`;
  }

  return [formattedYear, semPart].filter(Boolean).join(' ');
}

export function formatHeaderExamTitle(examType?: string, examTitle?: string): string {
  const typeKey = (examType || '').trim();
  const map: Record<string, string> = {
    'CIE 1': 'FIRST CIE TEST',
    'CIE 2': 'SECOND CIE TEST',
    'Special CIE 1': 'SPECIAL FIRST CIE TEST',
    'Special CIE 2': 'SPECIAL SECOND CIE TEST',
    Compensatory: 'COMPENSATORY CIE TEST',
    SEE: 'SEMESTER END EXAMINATION',
    Supplementary: 'SUPPLEMENTARY EXAMINATION',
  };
  if (map[typeKey]) {
    return map[typeKey];
  }
  return (examTitle || examType || '').toUpperCase();
}

export function formatHeaderExamDate(rawDate?: string): string {
  const trimmed = (rawDate || '').trim();
  if (!trimmed) return '';
  const isoMatch = trimmed.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (isoMatch) {
    return `${isoMatch[3]}-${isoMatch[2]}-${isoMatch[1]}`;
  }
  return trimmed;
}

const ORDINAL_SEMESTERS: Record<number, string> = {
  1: 'First',
  2: 'Second',
  3: 'Third',
  4: 'Fourth',
  5: 'Fifth',
  6: 'Sixth',
  7: 'Seventh',
  8: 'Eighth',
};

export function isSeeOrSupplementaryExam(examType?: string): boolean {
  const t = (examType || '').trim();
  return t === 'SEE' || t === 'Supplementary';
}

export function formatSeeExamHeadingLine(meta: QuestionPaperMetadata): string {
  const course = (meta.course || 'B.E.').trim();
  const semRaw = String(meta.semester ?? '').trim();
  const semNum = Number(semRaw.replace(/[^0-9]/g, ''));
  const ordinal =
    Number.isFinite(semNum) && semNum >= 1 && semNum <= 8
      ? ORDINAL_SEMESTERS[semNum]
      : semRaw;

  const isSupp = (meta.examType || '').trim() === 'Supplementary';
  const datePart = formatHeaderExamDate(meta.examDate);
  const yearPart = formatHeaderAcademicYear(meta.academicYear);
  const suffix = datePart || yearPart;

  if (isSupp) {
    const base = ordinal
      ? `${ordinal} Semester ${course} Supplementary Examination`
      : `${course} Supplementary Examination`;
    return suffix ? `${base}, ${suffix}` : base;
  }

  const base = ordinal
    ? `${course} ${ordinal} Semester End Examinations`
    : `${course} Semester End Examinations`;
  return suffix ? `${base}, ${suffix}` : base;
}

export function formatSubLetterOnly(subLabel: string, indexInQ: number): string {
  const cleaned = (subLabel || '').trim();
  const match = cleaned.match(/([a-zA-Z])\s*\)?$/);
  if (match) {
    return `${match[1].toLowerCase()})`;
  }
  return `${String.fromCharCode(97 + indexInQ)})`;
}

export function getNumericBll(bloom: string): string {
  const shortCode = getShortBllCode(bloom); // e.g. 'L2'
  const numMatch = shortCode.match(/(\d+)/);
  return numMatch ? numMatch[1] : shortCode;
}

export function getNumericCO(co?: string): string {
  const cleaned = (co || '').trim();
  if (!cleaned) return '';
  const match = cleaned.match(/^CO\s*[-–:]?\s*(\d+)$/i);
  return match ? match[1] : cleaned;
}

export function formatSeeUnitHeading(dividerTitle: string): string {
  const cleaned = (dividerTitle || '').trim().toUpperCase();
  if (cleaned === 'UNIT-I' || cleaned === 'UNIT - I' || cleaned === 'UNIT 1') {
    return 'UNIT-I';
  }
  const romanMatch = cleaned.match(/^UNIT\s*[-–]?\s*(II|III|IV|V|VI|\d+)$/);
  if (romanMatch) {
    return `UNIT – ${romanMatch[1]}`;
  }
  return cleaned;
}

function formatQuestionCellTextForPdf(sq: SubQuestionItem): string {
  const parts: string[] = [sq.questionText || ''];

  if (
    sq.tableData &&
    Array.isArray(sq.tableData.headers) &&
    sq.tableData.headers.length > 0 &&
    Array.isArray(sq.tableData.rows) &&
    sq.tableData.rows.length > 0
  ) {
    const caption = sq.tableData.caption ? `\n${sq.tableData.caption}` : '';
    const hdrLine = `| ${sq.tableData.headers.join(' | ')} |`;
    const rowLines = sq.tableData.rows.map((r: any) => {
      const cells = Array.isArray(r) ? r : r?.cells || [];
      return `| ${cells.join(' | ')} |`;
    });
    parts.push(`${caption}\n${hdrLine}\n${rowLines.join('\n')}`);
  }

  if (sq.codeSnippet && sq.codeSnippet.trim().length > 0) {
    parts.push(`\n${sq.codeSnippet.trim()}`);
  }

  if (sq.diagramData && Array.isArray(sq.diagramData.nodes) && sq.diagramData.nodes.length >= 2) {
    // Reserve ~27mm vertical space at bottom of cell for vector diagram drawing in didDrawCell
    parts.push('\n \n \n \n \n \n \n ');
  }

  return parts.join('\n');
}

function drawPdfCellDiagram(doc: jsPDF, sq: SubQuestionItem, cell: any) {
  if (!sq.diagramData || !Array.isArray(sq.diagramData.nodes) || sq.diagramData.nodes.length < 2) {
    return;
  }
  const diag = ensureDiagramNodeCoordinates(sq.diagramData);
  const nodeMap = new Map(diag.nodes.map((n) => [n.id, n]));

  const boxWidth = Math.min(82, Math.max(56, cell.width - 6));
  const boxHeight = 25;
  const startX = cell.x + 3;
  const startY = cell.y + cell.height - boxHeight - 2;

  if (startY < cell.y + 4) return;

  doc.setDrawColor(0, 0, 0);
  doc.setLineWidth(0.22);
  doc.rect(startX, startY, boxWidth, boxHeight);

  if (diag.title) {
    doc.setFont('times', 'bold');
    doc.setFontSize(7.5);
    doc.text(diag.title, startX + boxWidth / 2, startY + 3.2, { align: 'center' });
  }

  // Map 360x155 SVG coordinates into (startX + 3 .. startX + boxWidth - 3, startY + 4 .. startY + boxHeight - 2)
  const mapX = (svgX: number) => startX + 3 + ((svgX - 20) / 320) * (boxWidth - 6);
  const mapY = (svgY: number) => startY + 4.5 + ((svgY - 20) / 120) * (boxHeight - 6.5);

  doc.setLineWidth(0.28);
  for (const edge of diag.edges) {
    const u = nodeMap.get(edge.from);
    const v = nodeMap.get(edge.to);
    if (!u || !v) continue;
    const x1 = mapX(Number(u.x || 50));
    const y1 = mapY(Number(u.y || 50));
    const x2 = mapX(Number(v.x || 150));
    const y2 = mapY(Number(v.y || 50));
    const dx = x2 - x1;
    const dy = y2 - y1;
    const dist = Math.hypot(dx, dy) || 1;
    const r = 2.4;
    const sx = x1 + (dx / dist) * r;
    const sy = y1 + (dy / dist) * r;
    const ex = x2 - (dx / dist) * r;
    const ey = y2 - (dy / dist) * r;

    doc.line(sx, sy, ex, ey);

    if (diag.directed) {
      const angle = Math.atan2(ey - sy, ex - sx);
      const aLen = 1.3;
      doc.line(
        ex,
        ey,
        ex - aLen * Math.cos(angle - Math.PI / 6),
        ey - aLen * Math.sin(angle - Math.PI / 6)
      );
      doc.line(
        ex,
        ey,
        ex - aLen * Math.cos(angle + Math.PI / 6),
        ey - aLen * Math.sin(angle + Math.PI / 6)
      );
    }

    if (edge.weight !== undefined && edge.weight !== null && String(edge.weight).trim() !== '') {
      const mx = (sx + ex) / 2;
      const my = (sy + ey) / 2;
      const nx = -dy / dist;
      const ny = dx / dist;
      doc.setFont('times', 'bold');
      doc.setFontSize(7);
      doc.text(String(edge.weight), mx + nx * 1.6, my + ny * 1.6, { align: 'center' });
    }
  }

  for (const node of diag.nodes) {
    const cx = mapX(Number(node.x || 50));
    const cy = mapY(Number(node.y || 50));
    const lbl = node.label || node.id;
    doc.setFillColor(255, 255, 255);
    doc.setDrawColor(0, 0, 0);
    doc.setLineWidth(0.28);
    if (diag.diagramType === 'flowchart') {
      doc.rect(cx - 5.5, cy - 2.3, 11, 4.6, 'FD');
    } else {
      doc.circle(cx, cy, 2.3, 'FD');
    }
    doc.setFont('times', 'bold');
    doc.setFontSize(6.8);
    doc.text(lbl, cx, cy + 0.8, { align: 'center' });
  }
}

function renderSeeOrSuppSetOnDoc(
  doc: jsPDF,
  meta: QuestionPaperMetadata,
  set: QuestionPaperSetData,
  pattern?: ExamPatternConfig
) {
  const pageWidth = doc.internal.pageSize.getWidth(); // 210mm
  const marginX = 15;
  let y = 14;

  // 1. Top Row: USN + 10 Boxes [2 | B | A |  |  |  |  |  |  |  ] on Left, Subject Code on Right
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.text('USN', marginX, y + 5);

  const boxStartX = marginX + 11;
  const boxW = 6.2;
  const boxH = 7;
  const usnPrefill = ['2', 'B', 'A', '', '', '', '', '', '', ''];
  doc.setLineWidth(0.3);
  doc.setDrawColor(0, 0, 0);

  for (let i = 0; i < 10; i++) {
    const bx = boxStartX + i * boxW;
    doc.rect(bx, y, boxW, boxH);
    if (usnPrefill[i]) {
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(9.5);
      doc.text(usnPrefill[i], bx + boxW / 2, y + 4.9, { align: 'center' });
    }
  }

  if (meta.subjectCode) {
    doc.setFont('times', 'bold');
    doc.setFontSize(12);
    doc.text(meta.subjectCode, pageWidth - marginX, y + 5.5, { align: 'right' });
  }

  y += 13;

  // 2. Centered Examination Heading Line
  const examLine = formatSeeExamHeadingLine(meta);
  doc.setFont('times', 'bold');
  doc.setFontSize(13);
  doc.text(examLine, pageWidth / 2, y, { align: 'center' });
  y += 6.5;

  // 3. Centered Subject Name
  if (meta.subjectName) {
    doc.setFont('times', 'bold');
    doc.setFontSize(14);
    doc.text(meta.subjectName, pageWidth / 2, y, { align: 'center' });
    y += 6.5;
  }

  // 4. Duration (Left) & Max. Marks (Right)
  doc.setFont('times', 'normal');
  doc.setFontSize(10.5);
  doc.text(`Duration: ${meta.durationText || '3 Hours'}`, marginX, y);
  doc.text(`Max. Marks: ${meta.maxMarks > 0 ? meta.maxMarks : 100}`, pageWidth - marginX, y, {
    align: 'right',
  });
  y += 5;

  // 5. NOTE Line
  const noteInstruction =
    meta.instructionText ||
    'Answer any FIVE full questions selecting at least ONE from each unit.';
  doc.setFont('times', 'bold');
  doc.setFontSize(10.5);
  doc.text('NOTE: ', marginX, y);
  const noteLabelWidth = doc.getTextWidth('NOTE: ');
  doc.setFont('times', 'normal');
  doc.text(noteInstruction, marginX + noteLabelWidth, y);
  y += 4;

  // 6. Question Table (Open academic layout matching SEE & Supplementary reference papers)
  const showPO = Boolean(meta.includePOColumn);
  const colSpanCount = showPO ? 7 : 6;

  const headRow = showPO
    ? [['Q.No.', '', 'Question', 'Marks', 'BLL', 'CO', 'PO']]
    : [['Q.No.', '', 'Question', 'Marks', 'BLL', 'CO']];

  const bodyRows: any[] = [];
  const groupedByQ: Record<number, SubQuestionItem[]> = {};
  for (const sq of set.subQuestions) {
    const qNo = Number(sq.questionNo);
    if (!groupedByQ[qNo]) groupedByQ[qNo] = [];
    groupedByQ[qNo].push(sq);
  }

  const sortedQNos = Object.keys(groupedByQ)
    .map(Number)
    .sort((a, b) => a - b);

  let previousDivider = '';

  for (const qNo of sortedQNos) {
    const subList = groupedByQ[qNo];
    if (!subList || subList.length === 0) continue;

    const slotPattern = pattern?.questionSlots?.find((s) => s.questionNo === qNo);
    const rawDivider =
      slotPattern?.unitDividerTitle || subList[0].unitDividerTitle || `UNIT-${qNo}`;
    const dividerTitle = formatSeeUnitHeading(rawDivider);

    if (dividerTitle && dividerTitle !== previousDivider) {
      previousDivider = dividerTitle;
      bodyRows.push([
        {
          content: '',
          colSpan: 2,
          styles: { cellPadding: 1.5 },
        },
        {
          content: dividerTitle,
          styles: {
            halign: 'center',
            fontStyle: 'bold',
            textColor: [0, 0, 0],
            cellPadding: 1.5,
          },
        },
        {
          content: '',
          colSpan: colSpanCount - 3,
          styles: { cellPadding: 1.5 },
        },
      ]);
    }

    subList.forEach((sq, idxInQ) => {
      const mainQNum = idxInQ === 0 ? String(qNo) : '';
      const subLetter = formatSubLetterOnly(sq.subLabel, idxInQ);
      const formattedMarks = `(${String(sq.marks).padStart(2, '0')})`;
      const numBll = getNumericBll(sq.bloomLevel);
      const numCO = getNumericCO(sq.courseOutcome);
      const cellText = formatQuestionCellTextForPdf(sq);

      const rowData: any = showPO
        ? [
            mainQNum,
            subLetter,
            cellText,
            formattedMarks,
            numBll,
            numCO,
            sq.programOutcome || '-',
          ]
        : [mainQNum, subLetter, cellText, formattedMarks, numBll, numCO];

      rowData.__sq = sq;
      bodyRows.push(rowData);
    });
  }

  autoTable(doc, {
    startY: y,
    margin: { left: marginX, right: marginX },
    head: headRow,
    body: bodyRows,
    theme: 'plain',
    rowPageBreak: 'avoid',
    styles: {
      font: 'times',
      fontSize: 10,
      textColor: [0, 0, 0],
      lineWidth: 0,
      cellPadding: { top: 1.4, bottom: 1.4, left: 1.5, right: 1.5 },
      valign: 'top',
    },
    headStyles: {
      font: 'times',
      fontSize: 10.5,
      textColor: [0, 0, 0],
      fontStyle: 'bold',
      halign: 'center',
      cellPadding: { top: 2, bottom: 2, left: 1.5, right: 1.5 },
    },
    columnStyles: showPO
      ? {
          0: { cellWidth: 9, halign: 'left', fontStyle: 'bold' },
          1: { cellWidth: 9, halign: 'left', fontStyle: 'bold' },
          2: { cellWidth: 'auto', halign: 'left' },
          3: { cellWidth: 15, halign: 'center' },
          4: { cellWidth: 12, halign: 'center' },
          5: { cellWidth: 11, halign: 'center' },
          6: { cellWidth: 12, halign: 'center' },
        }
      : {
          0: { cellWidth: 9, halign: 'left', fontStyle: 'bold' },
          1: { cellWidth: 9, halign: 'left', fontStyle: 'bold' },
          2: { cellWidth: 'auto', halign: 'left' },
          3: { cellWidth: 16, halign: 'center' },
          4: { cellWidth: 13, halign: 'center' },
          5: { cellWidth: 12, halign: 'center' },
        },
    didDrawCell: (data) => {
      if (data.section === 'body' && data.column.index === 2) {
        const rawRow = bodyRows[data.row.index];
        if (rawRow && rawRow.__sq) {
          drawPdfCellDiagram(doc, rawRow.__sq, data.cell);
        }
      }
    },
  });
}

function renderSingleSetOnDoc(
  doc: jsPDF,
  meta: QuestionPaperMetadata,
  set: QuestionPaperSetData,
  pattern?: ExamPatternConfig,
  logoDataUrl?: string | null
) {
  if (isSeeOrSupplementaryExam(meta.examType)) {
    renderSeeOrSuppSetOnDoc(doc, meta, set, pattern);
    return;
  }

  const pageWidth = doc.internal.pageSize.getWidth(); // 210mm for A4 portrait
  const marginX = 16;
  let y = 16;

  // Left College Logo & B.V.V.S label (matches OfficialQuestionPaperView top-left block)
  const logoSizeMm = 17.5;
  const logoX = marginX + 1.25; // Centered at marginX + 10
  const logoY = 12.2;
  if (logoDataUrl) {
    try {
      doc.addImage(
        logoDataUrl,
        'PNG',
        logoX,
        logoY,
        logoSizeMm,
        logoSizeMm,
        undefined,
        'FAST'
      );
    } catch {
      try {
        doc.addImage(logoDataUrl, logoX, logoY, logoSizeMm, logoSizeMm);
      } catch {
        // Fallback safely if image embedding fails
      }
    }
  }

  // College Name Centered at Top
  doc.setFont('times', 'bold');
  doc.setFontSize(13.5);
  doc.text('BASAVESHWAR ENGINEERING COLLEGE,', pageWidth / 2, y, {
    align: 'center',
  });
  y += 5.5;
  doc.text('BAGALKOTE', pageWidth / 2, y, {
    align: 'center',
  });
  y += 5;

  // Left B.V.V.S label directly under logo area
  doc.setFont('times', 'bold');
  doc.setFontSize(9.5);
  doc.text('B.V.V.S', logoX + logoSizeMm / 2, logoY + logoSizeMm + 3.3, {
    align: 'center',
  });

  // Department Name Centered
  const deptHeader = formatHeaderDepartment(meta.department);
  if (deptHeader) {
    doc.setFont('times', 'bold');
    doc.setFontSize(10);
    const wrappedDept = doc.splitTextToSize(deptHeader, 125);
    doc.text(wrappedDept, pageWidth / 2, y, { align: 'center' });
    y += wrappedDept.length * 4.5 + 1;
  }

  // Academic Year & Semester Centered
  const acadSemLine = formatHeaderAcademicSemester(meta.academicYear, meta.semester);
  if (acadSemLine) {
    doc.setFont('times', 'bold');
    doc.setFontSize(10);
    doc.text(acadSemLine, pageWidth / 2, y, { align: 'center' });
    y += 7;
  } else {
    y += 4;
  }

  // Ensure examination title clears the left logo + B.V.V.S block cleanly
  y = Math.max(y, logoY + logoSizeMm + 7.5);

  // Examination Title Centered
  const examHeading = formatHeaderExamTitle(meta.examType, meta.examTitle);
  if (examHeading) {
    doc.setFont('times', 'bold');
    doc.setFontSize(11);
    doc.text(examHeading, pageWidth / 2, y, { align: 'center' });
    y += 7.5;
  }

  // Two-Column Metadata Grid (Course, Subject Title, Subject Code, Duration, Faculty Name on Left; Div, Branch, Max. Marks, Date on Right)
  doc.setFont('times', 'bold');
  doc.setFontSize(10);

  const branchCode = getHeaderBranchCode(meta.department);
  const formattedDate = formatHeaderExamDate(meta.examDate);

  const leftRows: Array<[string, string]> = [
    ['Course', meta.course || 'B.E.'],
    ['Subject Title', meta.subjectName || ''],
    ['Subject Code', meta.subjectCode || ''],
    ['Duration', meta.durationText || ''],
    ['Faculty Name', meta.facultyName || ''],
  ];

  const rightRows: Array<[string, string]> = [
    ['Div', meta.division || ''],
    ['Branch', branchCode],
    ['Max. Marks', meta.maxMarks > 0 ? String(meta.maxMarks) : ''],
    ['Date', formattedDate],
  ];

  const leftLabelX = marginX;
  const leftValX = marginX + 28;
  const rightLabelX = pageWidth - marginX - 52;
  const rightValX = pageWidth - marginX - 26;

  const maxMetaRows = Math.max(leftRows.length, rightRows.length);
  for (let i = 0; i < maxMetaRows; i++) {
    const lRow = leftRows[i];
    const rRow = rightRows[i];
    if (lRow) {
      doc.text(lRow[0], leftLabelX, y);
      doc.text(`: ${lRow[1]}`, leftValX, y);
    }
    if (rRow) {
      doc.text(rRow[0], rightLabelX, y);
      doc.text(`: ${rRow[1]}`, rightValX, y);
    }
    y += 5;
  }

  y += 2;

  // Official Instruction Line
  if (meta.instructionText) {
    doc.setFont('times', 'bolditalic');
    doc.setFontSize(10);
    doc.text(`Note: ${meta.instructionText}`, pageWidth / 2, y, { align: 'center' });
    y += 3.5;
  }

  // Group subquestions by questionNo to insert Unit Divider rows
  const showPO = Boolean(meta.includePOColumn);
  const colSpanCount = showPO ? 6 : 5;

  const headRow = showPO
    ? [['Q.No', 'Questions', 'Marks', 'BLL', 'CO', 'PO']]
    : [['Q.No', 'Questions', 'Marks', 'BLL', 'CO']];

  const bodyRows: any[] = [];
  const groupedByQ: Record<number, SubQuestionItem[]> = {};
  for (const sq of set.subQuestions) {
    const qNo = Number(sq.questionNo);
    if (!groupedByQ[qNo]) groupedByQ[qNo] = [];
    groupedByQ[qNo].push(sq);
  }

  const sortedQNos = Object.keys(groupedByQ)
    .map(Number)
    .sort((a, b) => a - b);

  let previousDivider = '';

  for (const qNo of sortedQNos) {
    const subList = groupedByQ[qNo];
    if (!subList || subList.length === 0) continue;

    const slotPattern = pattern?.questionSlots?.find((s) => s.questionNo === qNo);
    const dividerTitle =
      slotPattern?.unitDividerTitle || subList[0].unitDividerTitle || `UNIT-${qNo}`;

    if (dividerTitle && dividerTitle !== previousDivider) {
      previousDivider = dividerTitle;
      bodyRows.push([
        {
          content: dividerTitle.toUpperCase(),
          colSpan: colSpanCount,
          styles: {
            halign: 'center',
            fontStyle: 'bold',
            fillColor: [242, 244, 247],
            textColor: [0, 0, 0],
            cellPadding: 2.2,
          },
        },
      ]);
    }

    for (const sq of subList) {
      const formattedMarks = String(sq.marks).padStart(2, '0');
      const shortBll = getShortBllCode(sq.bloomLevel);
      const cellText = formatQuestionCellTextForPdf(sq);
      const rowData: any = showPO
        ? [
            sq.subLabel,
            cellText,
            formattedMarks,
            shortBll,
            sq.courseOutcome || '',
            sq.programOutcome || '-',
          ]
        : [
            sq.subLabel,
            cellText,
            formattedMarks,
            shortBll,
            sq.courseOutcome || '',
          ];
      rowData.__sq = sq;
      bodyRows.push(rowData);
    }
  }

  autoTable(doc, {
    startY: y,
    margin: { left: marginX, right: marginX },
    head: headRow,
    body: bodyRows,
    theme: 'grid',
    rowPageBreak: 'avoid',
    styles: {
      font: 'times',
      fontSize: 9.5,
      textColor: [0, 0, 0],
      lineColor: [0, 0, 0],
      lineWidth: 0.3,
      cellPadding: 2.5,
      valign: 'middle',
    },
    headStyles: {
      fillColor: [230, 234, 240],
      textColor: [0, 0, 0],
      fontStyle: 'bold',
      halign: 'center',
      lineColor: [0, 0, 0],
      lineWidth: 0.35,
    },
    columnStyles: showPO
      ? {
          0: { cellWidth: 16, halign: 'center', fontStyle: 'bold' },
          1: { cellWidth: 'auto', halign: 'left' },
          2: { cellWidth: 16, halign: 'center', fontStyle: 'bold' },
          3: { cellWidth: 16, halign: 'center' },
          4: { cellWidth: 16, halign: 'center' },
          5: { cellWidth: 16, halign: 'center' },
        }
      : {
          0: { cellWidth: 16, halign: 'center', fontStyle: 'bold' },
          1: { cellWidth: 'auto', halign: 'left' },
          2: { cellWidth: 18, halign: 'center', fontStyle: 'bold' },
          3: { cellWidth: 18, halign: 'center' },
          4: { cellWidth: 18, halign: 'center' },
        },
    didDrawCell: (data) => {
      if (data.section === 'body' && data.column.index === 1) {
        const rawRow = bodyRows[data.row.index];
        if (rawRow && rawRow.__sq) {
          drawPdfCellDiagram(doc, rawRow.__sq, data.cell);
        }
      }
    },
  });
}

export async function exportSingleSetToPdf(
  meta: QuestionPaperMetadata,
  set: QuestionPaperSetData,
  pattern?: ExamPatternConfig
): Promise<void> {
  const logoDataUrl = isSeeOrSupplementaryExam(meta.examType)
    ? null
    : await loadCollegeLogoForPdf();

  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
  });

  renderSingleSetOnDoc(doc, meta, set, pattern, logoDataUrl);

  const safeCode = (meta.subjectCode || 'Subject').replace(/[^a-zA-Z0-9_-]/g, '_');
  const safeExam = (meta.examType || 'Exam').replace(/[^a-zA-Z0-9_-]/g, '_');
  const safeSet = set.setName.replace(/\s+/g, '_');
  doc.save(`BEC_${safeCode}_${safeExam}_${safeSet}.pdf`);
}

export async function exportAllSetsToPdf(
  meta: QuestionPaperMetadata,
  sets: QuestionPaperSetData[],
  pattern?: ExamPatternConfig
): Promise<void> {
  const logoDataUrl = isSeeOrSupplementaryExam(meta.examType)
    ? null
    : await loadCollegeLogoForPdf();

  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
  });

  sets.forEach((set, idx) => {
    if (idx > 0) doc.addPage();
    renderSingleSetOnDoc(doc, meta, set, pattern, logoDataUrl);
  });

  const safeCode = (meta.subjectCode || 'Subject').replace(/[^a-zA-Z0-9_-]/g, '_');
  const safeExam = (meta.examType || 'Exam').replace(/[^a-zA-Z0-9_-]/g, '_');
  doc.save(`BEC_${safeCode}_${safeExam}_All_Sets_A_B_C.pdf`);
}

function getCollegeLogoDataUrlSync(): string | null {
  if (cachedCollegeLogoDataUrl) {
    return cachedCollegeLogoDataUrl;
  }
  if (typeof document === 'undefined') return null;

  try {
    const domImages = Array.from(document.querySelectorAll('img'));
    for (const img of domImages) {
      const srcAttr = img.getAttribute('src') || img.src || '';
      if (
        srcAttr.includes('bec_logo_clean') &&
        img.complete &&
        (img.naturalWidth > 0 || img.width > 0)
      ) {
        const converted = convertImageElementToPdfPngDataUrl(img);
        if (converted && converted.startsWith('data:image/png;base64,')) {
          cachedCollegeLogoDataUrl = converted;
          return converted;
        }
      }
    }
  } catch {
    // Ignore synchronous DOM image extraction warning
  }

  return null;
}

function escapePrintHtml(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/**
 * Prints an A4 formatted question paper cleanly inside sandboxed/iframe environments
 * without window.open and excludes app navigation chrome.
 */
export async function printQuestionPaperA4(
  meta: QuestionPaperMetadata,
  setsToPrint: QuestionPaperSetData[],
  pattern?: ExamPatternConfig
): Promise<void> {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;
  const validSets = Array.isArray(setsToPrint)
    ? setsToPrint.filter((s) => s && Array.isArray(s.subQuestions) && s.subQuestions.length > 0)
    : [];
  if (validSets.length === 0) return;

  const isSeeOrSupp = isSeeOrSupplementaryExam(meta.examType);
  let logoDataUrl: string | null = null;
  if (!isSeeOrSupp) {
    logoDataUrl = getCollegeLogoDataUrlSync();
    if (!logoDataUrl) {
      logoDataUrl = await loadCollegeLogoForPdf();
    }
  }

  const absoluteLogoUrl = new URL(COLLEGE_LOGO_PATH, window.location.origin).href;
  const logoSrc = logoDataUrl || absoluteLogoUrl;

  const deptHeader = formatHeaderDepartment(meta.department);
  const acadSemLine = formatHeaderAcademicSemester(meta.academicYear, meta.semester);
  const examHeading = formatHeaderExamTitle(meta.examType, meta.examTitle);
  const seeExamHeadingLine = formatSeeExamHeadingLine(meta);
  const branchCode = getHeaderBranchCode(meta.department);
  const formattedDate = formatHeaderExamDate(meta.examDate);
  const showPO = Boolean(meta.includePOColumn);
  const colSpanCount = showPO ? 6 : 5;

  const pagesHtml = validSets
    .map((set, pageIdx) => {
      const groupedByQ: Record<number, SubQuestionItem[]> = {};
      for (const rawSq of set.subQuestions) {
        const sq = normalizeAndValidatePracticalSubQuestion(rawSq, rawSq.questionNo);
        const qNo = Number(sq.questionNo);
        if (!groupedByQ[qNo]) groupedByQ[qNo] = [];
        groupedByQ[qNo].push(sq);
      }
      const sortedQNos = Object.keys(groupedByQ)
        .map(Number)
        .sort((a, b) => a - b);

      let prevDivider = '';
      let rowsHtml = '';

      if (isSeeOrSupp) {
        for (const qNo of sortedQNos) {
          const subList = groupedByQ[qNo];
          if (!subList || subList.length === 0) continue;
          const slotPattern = pattern?.questionSlots?.find((s) => s.questionNo === qNo);
          const rawDivider =
            slotPattern?.unitDividerTitle || subList[0].unitDividerTitle || `UNIT-${qNo}`;
          const dividerTitle = formatSeeUnitHeading(rawDivider);

          if (dividerTitle && dividerTitle !== prevDivider) {
            prevDivider = dividerTitle;
            rowsHtml += `
              <tr class="see-unit-row">
                <td colspan="2"></td>
                <td class="see-unit-cell">${escapePrintHtml(dividerTitle)}</td>
                <td colspan="${showPO ? 4 : 3}"></td>
              </tr>
            `;
          }

          subList.forEach((sq, idxInQ) => {
            const mainQNum = idxInQ === 0 ? String(qNo) : '';
            const subLetter = formatSubLetterOnly(sq.subLabel, idxInQ);
            const formattedMarks = `(${String(sq.marks).padStart(2, '0')})`;
            const numBll = getNumericBll(sq.bloomLevel);
            const numCO = getNumericCO(sq.courseOutcome);
            const artifactsHtml = renderSubQuestionArtifactsHtml(sq);

            rowsHtml += `
              <tr class="see-q-row">
                <td class="see-qno-main">${escapePrintHtml(mainQNum)}</td>
                <td class="see-qno-sub">${escapePrintHtml(subLetter)}</td>
                <td class="see-q-text"><div class="qp-qtext-line">${escapePrintHtml(sq.questionText)}</div>${artifactsHtml}</td>
                <td class="see-center">${escapePrintHtml(formattedMarks)}</td>
                <td class="see-center">${escapePrintHtml(numBll)}</td>
                <td class="see-center">${escapePrintHtml(numCO || '-')}</td>
                ${showPO ? `<td class="see-center">${escapePrintHtml(sq.programOutcome || '-')}</td>` : ''}
              </tr>
            `;
          });
        }

        const usnCellsHtml = ['2', 'B', 'A', '', '', '', '', '', '', '']
          .map((ch) => `<div class="usn-box">${escapePrintHtml(ch)}</div>`)
          .join('');

        return `
          <div class="a4-sheet ${pageIdx < validSets.length - 1 ? 'page-break' : ''}">
            <div class="see-top-bar">
              <div class="usn-wrap">
                <span class="usn-label">USN</span>
                <div class="usn-grid">${usnCellsHtml}</div>
              </div>
              <div class="see-subj-code">${escapePrintHtml(meta.subjectCode || '')}</div>
            </div>

            <div class="see-exam-heading">${escapePrintHtml(seeExamHeadingLine)}</div>
            <div class="see-subj-title">${escapePrintHtml(meta.subjectName || '')}</div>

            <div class="see-duration-row">
              <span>Duration: ${escapePrintHtml(meta.durationText || '3 Hours')}</span>
              <span>Max. Marks: ${escapePrintHtml(meta.maxMarks > 0 ? meta.maxMarks : 100)}</span>
            </div>

            <div class="see-note-row">
              <strong>NOTE:</strong> Answer any <strong>FIVE</strong> full questions selecting at least <strong>ONE</strong> from each unit.
            </div>

            <table class="see-table">
              <thead>
                <tr>
                  <th colspan="2" style="width: 11%; text-align: left;">Q.No.</th>
                  <th style="text-align: center;">Question</th>
                  <th style="width: 10%; text-align: center;">Marks</th>
                  <th style="width: 8%; text-align: center;">BLL</th>
                  <th style="width: 8%; text-align: center;">CO</th>
                  ${showPO ? `<th style="width: 8%; text-align: center;">PO</th>` : ''}
                </tr>
              </thead>
              <tbody>
                ${rowsHtml}
              </tbody>
            </table>
          </div>
        `;
      }

      for (const qNo of sortedQNos) {
        const subList = groupedByQ[qNo];
        if (!subList || subList.length === 0) continue;
        const slotPattern = pattern?.questionSlots?.find((s) => s.questionNo === qNo);
        const dividerTitle =
          slotPattern?.unitDividerTitle || subList[0].unitDividerTitle || `UNIT-${qNo}`;

        if (dividerTitle && dividerTitle !== prevDivider) {
          prevDivider = dividerTitle;
          rowsHtml += `
            <tr class="unit-row">
              <td colspan="${colSpanCount}">${escapePrintHtml(dividerTitle.toUpperCase())}</td>
            </tr>
          `;
        }

        for (const sq of subList) {
          const formattedMarks = String(sq.marks).padStart(2, '0');
          const shortBll = getShortBllCode(sq.bloomLevel);
          const artifactsHtml = renderSubQuestionArtifactsHtml(sq);
          rowsHtml += `
            <tr class="q-row">
              <td class="center bold">${escapePrintHtml(sq.subLabel)}</td>
              <td class="q-text"><div class="qp-qtext-line">${escapePrintHtml(sq.questionText)}</div>${artifactsHtml}</td>
              <td class="center bold">${escapePrintHtml(formattedMarks)}</td>
              <td class="center">${escapePrintHtml(shortBll)}</td>
              <td class="center">${escapePrintHtml(sq.courseOutcome || '')}</td>
              ${showPO ? `<td class="center">${escapePrintHtml(sq.programOutcome || '-')}</td>` : ''}
            </tr>
          `;
        }
      }

      return `
        <div class="a4-sheet ${pageIdx < validSets.length - 1 ? 'page-break' : ''}">
          <div class="header-top">
            <div class="logo-block">
              <img src="${logoSrc}" alt="Basaveshwar Engineering College Logo" class="logo-img" loading="eager" decoding="sync" />
              <div class="bvvs-text">B.V.V.S</div>
            </div>
            <div class="header-center">
              <div class="college">BASAVESHWAR ENGINEERING COLLEGE,</div>
              <div class="college">BAGALKOTE</div>
              ${deptHeader ? `<div class="dept">${escapePrintHtml(deptHeader)}</div>` : ''}
              ${acadSemLine ? `<div class="acad-sem">${escapePrintHtml(acadSemLine)}</div>` : ''}
            </div>
          </div>

          <div class="exam-title">${escapePrintHtml(examHeading)}</div>

          <div class="meta-grid">
            <div class="meta-col left">
              <div class="meta-row"><span class="meta-label">Course</span><span class="meta-val">: ${escapePrintHtml(meta.course || 'B.E.')}</span></div>
              <div class="meta-row"><span class="meta-label">Subject Title</span><span class="meta-val">: ${escapePrintHtml(meta.subjectName || '')}</span></div>
              <div class="meta-row"><span class="meta-label">Subject Code</span><span class="meta-val">: ${escapePrintHtml(meta.subjectCode || '')}</span></div>
              <div class="meta-row"><span class="meta-label">Duration</span><span class="meta-val">: ${escapePrintHtml(meta.durationText || '')}</span></div>
              <div class="meta-row"><span class="meta-label">Faculty Name</span><span class="meta-val">: ${escapePrintHtml(meta.facultyName || '')}</span></div>
            </div>
            <div class="meta-col right">
              <div class="meta-row"><span class="meta-label-right">Div</span><span class="meta-val">: ${escapePrintHtml(meta.division || '')}</span></div>
              <div class="meta-row"><span class="meta-label-right">Branch</span><span class="meta-val">: ${escapePrintHtml(branchCode)}</span></div>
              <div class="meta-row"><span class="meta-label-right">Max. Marks</span><span class="meta-val">: ${escapePrintHtml(meta.maxMarks > 0 ? meta.maxMarks : '')}</span></div>
              <div class="meta-row"><span class="meta-label-right">Date</span><span class="meta-val">: ${escapePrintHtml(formattedDate)}</span></div>
            </div>
          </div>

          ${
            meta.instructionText
              ? `<div class="instruction">Note: ${escapePrintHtml(meta.instructionText)}</div>`
              : ''
          }

          <table class="qp-table">
            <thead>
              <tr>
                <th style="width: 9%;">Q.No</th>
                <th>Questions</th>
                <th style="width: 10%;">Marks</th>
                <th style="width: 10%;">BLL</th>
                <th style="width: 10%;">CO</th>
                ${showPO ? `<th style="width: 10%;">PO</th>` : ''}
              </tr>
            </thead>
            <tbody>
              ${rowsHtml}
            </tbody>
          </table>
        </div>
      `;
    })
    .join('\n');

  const printStyles = `
    @page {
      size: A4 portrait;
      margin: 12mm 10mm;
    }
    * {
      box-sizing: border-box;
      -webkit-print-color-adjust: exact !important;
      print-color-adjust: exact !important;
    }
    html, body {
      margin: 0 !important;
      padding: 0 !important;
      width: 100% !important;
      height: auto !important;
      background: #ffffff !important;
      color: #000000 !important;
      font-family: Georgia, 'Times New Roman', Times, serif !important;
    }
    #edugenix-qp-print-root {
      display: block !important;
      width: 100% !important;
      max-width: 100% !important;
      margin: 0 auto !important;
      padding: 0 !important;
      background: #ffffff !important;
      color: #000000 !important;
      font-family: Georgia, 'Times New Roman', Times, serif !important;
      font-size: 11pt;
      line-height: 1.35;
    }
    @media print {
      html, body {
        margin: 0 !important;
        padding: 0 !important;
        width: 100% !important;
        background: #ffffff !important;
        color: #000000 !important;
      }
      .no-print {
        display: none !important;
      }
    }
    #edugenix-qp-print-root,
    #edugenix-qp-print-root * {
      box-sizing: border-box;
      -webkit-print-color-adjust: exact !important;
      print-color-adjust: exact !important;
    }
    #edugenix-qp-print-root {
      font-family: Georgia, 'Times New Roman', Times, serif !important;
      color: #000000 !important;
      background: #ffffff !important;
      font-size: 11pt;
      line-height: 1.35;
    }
    #edugenix-qp-print-root .a4-sheet {
      width: 100%;
      background: #ffffff !important;
      color: #000000 !important;
    }
    #edugenix-qp-print-root .page-break {
      page-break-after: always;
      break-after: page;
    }
    /* SEE & Supplementary Styles */
    #edugenix-qp-print-root .see-top-bar {
      display: flex;
      justify-content: space-between;
      align-items: center;
      margin-bottom: 10px;
    }
    #edugenix-qp-print-root .usn-wrap {
      display: flex;
      align-items: center;
      gap: 8px;
    }
    #edugenix-qp-print-root .usn-label {
      font-family: Arial, Helvetica, sans-serif;
      font-weight: bold;
      font-size: 10.5pt;
      color: #000000;
    }
    #edugenix-qp-print-root .usn-grid {
      display: inline-grid;
      grid-template-columns: repeat(10, 23px);
      border: 1px solid #000000;
    }
    #edugenix-qp-print-root .usn-box {
      height: 25px;
      border-right: 1px solid #000000;
      display: flex;
      align-items: center;
      justify-content: center;
      font-family: Arial, Helvetica, sans-serif;
      font-weight: bold;
      font-size: 10pt;
      color: #000000;
    }
    #edugenix-qp-print-root .usn-box:last-child {
      border-right: none;
    }
    #edugenix-qp-print-root .see-subj-code {
      font-weight: bold;
      font-size: 12pt;
      color: #000000;
    }
    #edugenix-qp-print-root .see-exam-heading {
      text-align: center;
      font-weight: bold;
      font-size: 13.5pt;
      margin-top: 6px;
      color: #000000;
    }
    #edugenix-qp-print-root .see-subj-title {
      text-align: center;
      font-weight: bold;
      font-size: 15pt;
      margin-top: 4px;
      margin-bottom: 8px;
      color: #000000;
    }
    #edugenix-qp-print-root .see-duration-row {
      display: flex;
      justify-content: space-between;
      font-size: 10.5pt;
      margin-bottom: 3px;
      color: #000000;
    }
    #edugenix-qp-print-root .see-note-row {
      font-size: 10.5pt;
      margin-bottom: 10px;
      color: #000000;
    }
    #edugenix-qp-print-root table.see-table {
      width: 100%;
      border-collapse: collapse;
    }
    #edugenix-qp-print-root table.see-table th {
      font-weight: bold;
      font-size: 10.5pt;
      padding: 4px 4px 6px 4px;
      color: #000000;
    }
    #edugenix-qp-print-root tr.see-unit-row td {
      padding: 6px 4px 3px 4px;
    }
    #edugenix-qp-print-root td.see-unit-cell {
      text-align: center;
      font-weight: bold;
      font-size: 10.5pt;
      color: #000000;
    }
    #edugenix-qp-print-root tr.see-q-row {
      page-break-inside: avoid;
      break-inside: avoid;
    }
    #edugenix-qp-print-root tr.see-q-row td {
      padding: 3px 4px;
      vertical-align: top;
      font-size: 10.5pt;
      color: #000000;
    }
    #edugenix-qp-print-root td.see-qno-main {
      width: 4%;
      font-weight: bold;
      text-align: left;
    }
    #edugenix-qp-print-root td.see-qno-sub {
      width: 5%;
      font-weight: bold;
      text-align: left;
    }
    #edugenix-qp-print-root td.see-q-text {
      text-align: left;
    }
    #edugenix-qp-print-root td.see-center {
      text-align: center;
    }
    /* CIE & Internal Assessment Styles */
    #edugenix-qp-print-root .header-top {
      position: relative;
      min-height: 86px;
      padding-top: 2px;
    }
    #edugenix-qp-print-root .logo-block {
      position: absolute;
      left: 10px;
      top: 6px;
      display: flex;
      flex-direction: column;
      align-items: center;
      width: 68px;
    }
    #edugenix-qp-print-root .logo-img {
      width: 66px !important;
      height: 66px !important;
      max-width: 66px !important;
      object-fit: cover;
      display: block !important;
    }
    #edugenix-qp-print-root .bvvs-text {
      font-size: 9.5pt;
      font-weight: bold;
      margin-top: 3px;
      text-align: center;
      color: #000000;
    }
    #edugenix-qp-print-root .header-center {
      text-align: center;
      padding: 0 84px;
    }
    #edugenix-qp-print-root .college {
      font-size: 13.5pt;
      font-weight: bold;
      line-height: 1.25;
      letter-spacing: 0.2px;
      color: #000000;
    }
    #edugenix-qp-print-root .dept {
      font-size: 10pt;
      font-weight: bold;
      margin-top: 5px;
      line-height: 1.35;
      max-width: 440px;
      margin-left: auto;
      margin-right: auto;
      color: #000000;
    }
    #edugenix-qp-print-root .acad-sem {
      font-size: 10pt;
      font-weight: bold;
      margin-top: 4px;
      color: #000000;
    }
    #edugenix-qp-print-root .exam-title {
      text-align: center;
      font-size: 11.5pt;
      font-weight: bold;
      margin: 16px 0 16px 0;
      color: #000000;
    }
    #edugenix-qp-print-root .meta-grid {
      display: flex;
      justify-content: space-between;
      align-items: flex-start;
      margin-bottom: 14px;
      padding: 0 10px;
      font-size: 10pt;
      font-weight: bold;
      color: #000000;
    }
    #edugenix-qp-print-root .meta-col {
      display: flex;
      flex-direction: column;
      gap: 4px;
    }
    #edugenix-qp-print-root .meta-col.right {
      min-width: 210px;
    }
    #edugenix-qp-print-root .meta-row {
      display: flex;
      align-items: baseline;
    }
    #edugenix-qp-print-root .meta-label {
      display: inline-block;
      width: 115px;
      flex-shrink: 0;
    }
    #edugenix-qp-print-root .meta-label-right {
      display: inline-block;
      width: 95px;
      flex-shrink: 0;
    }
    #edugenix-qp-print-root .meta-val {
      font-weight: bold;
    }
    #edugenix-qp-print-root .instruction {
      text-align: center;
      font-weight: bold;
      font-style: italic;
      margin: 6px 0 8px 0;
      font-size: 10.5pt;
      color: #000000;
    }
    #edugenix-qp-print-root table.qp-table {
      width: 100%;
      border-collapse: collapse;
      border: 1.2px solid #000000;
    }
    #edugenix-qp-print-root table.qp-table th,
    #edugenix-qp-print-root table.qp-table td {
      border: 1px solid #000000;
      padding: 6px 8px;
      vertical-align: middle;
      font-size: 10.5pt;
      color: #000000;
    }
    #edugenix-qp-print-root table.qp-table th {
      background-color: #eef1f5 !important;
      font-family: Arial, Helvetica, sans-serif;
      font-weight: bold;
      text-align: center;
    }
    #edugenix-qp-print-root tr.unit-row td {
      background-color: #f4f6f9 !important;
      font-weight: bold;
      text-align: center;
      letter-spacing: 0.5px;
      padding: 5px;
    }
    #edugenix-qp-print-root tr.q-row {
      page-break-inside: avoid;
      break-inside: avoid;
    }
    #edugenix-qp-print-root td.center { text-align: center; }
    #edugenix-qp-print-root td.bold { font-weight: bold; }
    #edugenix-qp-print-root td.q-text { text-align: left; }
    #edugenix-qp-print-root .qp-qtext-line {
      line-height: 1.4;
      color: #000000;
    }
  `;

  const safeCode = (meta.subjectCode || 'Subject').replace(/[^a-zA-Z0-9_-]/g, '_');
  const safeExam = (meta.examType || 'Exam').replace(/[^a-zA-Z0-9_-]/g, '_');
  const setSuffix =
    validSets.length === 1
      ? validSets[0].setName.replace(/\s+/g, '_')
      : 'Selected_Sets';
  const docTitle = `BEC_${safeCode}_${safeExam}_${setSuffix}`;

  // Assemble full standalone HTML for clean, isolated A4 printing
  const fullPrintHtml = `
    <!DOCTYPE html>
    <html>
      <head>
        <meta charset="utf-8" />
        <title>${escapePrintHtml(docTitle)}</title>
        <style>
          ${printStyles}
        </style>
      </head>
      <body>
        <div id="edugenix-qp-print-root">
          ${pagesHtml}
        </div>
      </body>
    </html>
  `;

  // Hidden iframe print execution to avoid popup blocker issues and exclude dashboard chrome
  const iframeId = '__edugenix_qp_print_iframe__';
  let iframe = document.getElementById(iframeId) as HTMLIFrameElement;
  if (iframe) {
    iframe.remove();
  }
  iframe = document.createElement('iframe');
  iframe.id = iframeId;
  iframe.style.position = 'fixed';
  iframe.style.right = '0';
  iframe.style.bottom = '0';
  iframe.style.width = '0';
  iframe.style.height = '0';
  iframe.style.border = '0';
  iframe.style.visibility = 'hidden';
  document.body.appendChild(iframe);

  const iframeDoc = iframe.contentWindow?.document || iframe.contentDocument;
  if (!iframeDoc) {
    console.error('Cannot access question paper print iframe document');
    return;
  }

  iframeDoc.open();
  iframeDoc.write(fullPrintHtml);
  iframeDoc.close();

  // Ensure images in iframe (including BEC logo and diagrams) are loaded before opening the print dialog
  const iframeImages = Array.from(iframeDoc.querySelectorAll('img'));
  await Promise.all(
    iframeImages.map(
      (img) =>
        new Promise<void>((resolve) => {
          if (img.complete && img.naturalWidth > 0) {
            resolve();
            return;
          }
          const timeoutId = window.setTimeout(() => resolve(), 1200);
          img.addEventListener('load', () => { window.clearTimeout(timeoutId); resolve(); }, { once: true });
          img.addEventListener('error', () => { window.clearTimeout(timeoutId); resolve(); }, { once: true });
        })
    )
  );

  await new Promise<void>((resolve) => {
    window.requestAnimationFrame(() => {
      window.requestAnimationFrame(() => resolve());
    });
  });

  setTimeout(() => {
    try {
      iframe.contentWindow?.focus();
      iframe.contentWindow?.print();
    } catch (err) {
      console.error('Error triggering question paper print on iframe:', err);
    }
  }, 300);
}
