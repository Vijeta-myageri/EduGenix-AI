import * as XLSX from 'xlsx';
import * as pdfjsLib from 'pdfjs-dist';
import { DEPARTMENTS, getDepartmentById, normalizeDepartmentId } from './departments';
export { normalizeDepartmentId };



// Configure pdfjs worker for browser environment
if (typeof window !== 'undefined') {
  pdfjsLib.GlobalWorkerOptions.workerSrc = `https://cdnjs.cloudflare.com/ajax/libs/pdf.js/${pdfjsLib.version}/pdf.worker.min.mjs`;
}

export interface ParsedStudentRow {
  id: string;
  slNo: string;
  usn: string;
  fullName: string;
  email: string;
  department: string;
  semester: number;
  section: string;
  academicYear: string;
  status: 'ENROLLED' | 'GRADUATED' | 'INACTIVE';
  errors: string[];
  warnings: string[];
  unclearFields: string[];
  isDuplicate: boolean;
  isDuplicateUsn: boolean;
  isDuplicateEmail: boolean;
  needsCorrection: boolean;
  isValid: boolean;
  selected: boolean;
  sourceSheetOrPage?: string;
}

export interface ParseResult {
  success: boolean;
  rows: ParsedStudentRow[];
  totalRead: number;
  validCount: number;
  invalidCount: number;
  duplicateCount: number;
  needsCorrectionCount: number;
  errorCount: number;
  detectedHeaders?: string[];
  message?: string;
  isScannedPdf?: boolean;
  usedOcr?: boolean;
}

export interface ExistingEnrollmentMaps {
  usns: Set<string>;
  emails: Set<string>;
}

// University Seat Number (USN) patterns:
// e.g. 2BA22IS123, 2BA21AI045, 1RV21CS001, 4BD20EC012, or 8-12 char alphanumeric with digits + letters
const STRICT_VTU_USN_REGEX = /\b([1-4][A-Z]{2}\d{2}[A-Z]{2,4}\d{2,4}|2BA\d{2}[A-Z]{2,4}[A-Z0-9]\d{2})\b/i;
const GENERAL_USN_TOKEN_REGEX = /\b([0-9][A-Z]{1,3}[0-9]{2}[A-Z]{2,4}[0-9]{2,4}|[A-Z]{2,4}[0-9]{2}[A-Z]{1,4}[0-9]{2,4})\b/i;
const EMAIL_TOKEN_REGEX = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/i;
const EMAIL_VALIDATION_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const ACADEMIC_YEAR_REGEX = /\b(20\d{2}\s*[-–/]\s*(?:20)?\d{2})\b/;

/**
 * Normalizes text by removing non-printable characters and extra whitespace
 */
function cleanStr(val: unknown): string {
  if (val === null || val === undefined) return '';
  return String(val)
    .replace(/[\u200B-\u200D\uFEFF]/g, '')
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}



/**
 * Infers department ID from a VTU USN (e.g. 2BA22IS123 -> 'ise', 2BA21AI045 -> 'aiml', 2BA22CS010 -> 'cse')
 */
export function inferDepartmentFromUsn(usn: string): string {
  const clean = cleanStr(usn).toUpperCase();
  const match = clean.match(/^(?:[1-4][A-Z]{2}|2BA)\d{2}([A-Z]{2,3})\d{2,4}$/);
  if (!match) return '';
  const branchCode = match[1];
  switch (branchCode) {
    case 'AI':
    case 'AIM':
    case 'AM':
      return 'aiml';
    case 'CS':
    case 'CSE':
      return 'cse';
    case 'IS':
    case 'ISE':
      return 'ise';
    case 'EC':
    case 'ECE':
      return 'ece';
    case 'EE':
    case 'EEE':
      return 'eee';
    case 'ME':
    case 'MEC':
      return 'me';
    case 'CV':
    case 'CE':
    case 'CIV':
      return 'ce';
    case 'BT':
    case 'BIO':
      return 'bt';
    case 'AU':
    case 'AUT':
      return 'au';
    default:
      return '';
  }
}

/**
 * Parses semester representations ('6', 'VI', 'Sem 6', '6th Sem', 'Sixth Semester') into 1..8
 * Returns 0 if unparseable.
 */
export function parseSemesterValue(raw: unknown): number {
  const str = cleanStr(raw);
  if (!str) return 0;

  // Direct integer 1-8
  if (/^[1-8]$/.test(str)) {
    return parseInt(str, 10);
  }

  // Ordinal words
  const lower = str.toLowerCase();
  const wordMap: Array<[RegExp, number]> = [
    [/\b(first|1st)\b/i, 1],
    [/\b(second|2nd)\b/i, 2],
    [/\b(third|3rd)\b/i, 3],
    [/\b(fourth|4th)\b/i, 4],
    [/\b(fifth|5th)\b/i, 5],
    [/\b(sixth|6th)\b/i, 6],
    [/\b(seventh|7th)\b/i, 7],
    [/\b(eighth|8th)\b/i, 8],
  ];
  for (const [regex, num] of wordMap) {
    if (regex.test(lower)) return num;
  }

  // Roman numerals (check longer ones first so VIII/VII/VI/IV match properly)
  const romanMap: Array<[RegExp, number]> = [
    [/^(?:sem(?:ester)?\s*[-:.]?\s*)?viii(?:\s*sem(?:ester)?)?$/i, 8],
    [/^(?:sem(?:ester)?\s*[-:.]?\s*)?vii(?:\s*sem(?:ester)?)?$/i, 7],
    [/^(?:sem(?:ester)?\s*[-:.]?\s*)?vi(?:\s*sem(?:ester)?)?$/i, 6],
    [/^(?:sem(?:ester)?\s*[-:.]?\s*)?iv(?:\s*sem(?:ester)?)?$/i, 4],
    [/^(?:sem(?:ester)?\s*[-:.]?\s*)?v(?:\s*sem(?:ester)?)?$/i, 5],
    [/^(?:sem(?:ester)?\s*[-:.]?\s*)?iii(?:\s*sem(?:ester)?)?$/i, 3],
    [/^(?:sem(?:ester)?\s*[-:.]?\s*)?ii(?:\s*sem(?:ester)?)?$/i, 2],
    [/^(?:sem(?:ester)?\s*[-:.]?\s*)?i(?:\s*sem(?:ester)?)?$/i, 1],
  ];
  for (const [regex, num] of romanMap) {
    if (regex.test(str.trim())) return num;
  }

  // Numeric with Sem prefix/suffix e.g. "Sem - 5", "Semester 6", "06"
  const numMatch = str.match(/(?:sem(?:ester)?\s*[-:.]?\s*)?0?([1-8])\b/i);
  if (numMatch) {
    return parseInt(numMatch[1], 10);
  }

  return 0;
}

/**
 * Normalizes Academic Year string (e.g. "2025-2026" -> "2025-26", "2024-25" -> "2024-25")
 */
export function normalizeAcademicYear(raw: unknown): string {
  const str = cleanStr(raw);
  if (!str) return '';
  const match = str.match(/\b(20\d{2})\s*[-–/]\s*(?:20)?(\d{2})\b/);
  if (match) {
    return `${match[1]}-${match[2]}`;
  }
  return str;
}

/**
 * Normalizes Section / Division string (e.g. "Div A" -> "A", "Section - B" -> "B", "A" -> "A")
 */
export function normalizeSection(raw: unknown): string {
  const str = cleanStr(raw);
  if (!str) return '';
  const m = str.match(/^(?:sec(?:tion)?|div(?:ision)?)\s*[-:.]?\s*([A-Z0-9]{1,3})$/i);
  if (m) return m[1].toUpperCase();
  if (/^[A-Z]{1,2}$/i.test(str)) return str.toUpperCase();
  return str.toUpperCase();
}

/**
 * Extracts document-level context (Department, Semester, Section, Academic Year) from title/banner text
 */
function extractDocumentContextFromLines(lines: string[]): {
  department: string;
  semester: number;
  section: string;
  academicYear: string;
} {
  let department = '';
  let semester = 0;
  let section = '';
  let academicYear = '';

  for (const rawLine of lines) {
    const line = cleanStr(rawLine);
    if (!line) continue;

    if (!department) {
      const deptMatch = line.match(/(?:department\s+of|branch\s*[-:.]|dept\s*[-:.])\s*([A-Za-z\s&()]+)/i);
      if (deptMatch) {
        const norm = normalizeDepartmentId(deptMatch[1]);
        if (norm) department = norm;
      } else {
        const norm = normalizeDepartmentId(line);
        if (norm && /(?:department|engineering|branch|nominal\s+roll|student\s+list)/i.test(line)) {
          department = norm;
        }
      }
    }

    if (!semester) {
      const semMatch = line.match(
        /\b(?:sem(?:ester)?\s*[-:.]?\s*(?:VIII|VII|VI|IV|V|III|II|I|[1-8])|(?:VIII|VII|VI|IV|V|III|II|I|[1-8](?:st|nd|rd|th)?)\s+sem(?:ester)?)\b/i
      );
      if (semMatch) {
        const parsed = parseSemesterValue(semMatch[0]);
        if (parsed >= 1 && parsed <= 8) semester = parsed;
      }
    }

    if (!section) {
      const secMatch = line.match(/\b(?:div(?:ision)?|sec(?:tion)?)\s*[-:.]?\s*([A-D])\b/i);
      if (secMatch) {
        section = secMatch[1].toUpperCase();
      }
    }

    if (!academicYear) {
      const ayMatch = line.match(ACADEMIC_YEAR_REGEX);
      if (ayMatch) {
        academicYear = normalizeAcademicYear(ayMatch[1]);
      }
    }
  }

  return { department, semester, section, academicYear };
}

interface ColumnMapping {
  slNoIdx: number;
  usnIdx: number;
  nameIdx: number;
  emailIdx: number;
  deptIdx: number;
  semIdx: number;
  sectionIdx: number;
  yearIdx: number;
}

/**
 * Checks if a row in a 2D table is a header row and returns its score and column mapping.
 */
function evaluateHeaderRow(row: unknown[]): { score: number; mapping: ColumnMapping } {
  const cells = row.map((c) => cleanStr(c));
  const nonEmptyCount = cells.filter(Boolean).length;
  const mapping: ColumnMapping = {
    slNoIdx: -1,
    usnIdx: -1,
    nameIdx: -1,
    emailIdx: -1,
    deptIdx: -1,
    semIdx: -1,
    sectionIdx: -1,
    yearIdx: -1,
  };

  if (nonEmptyCount < 2) {
    return { score: 0, mapping };
  }

  const usedIndices = new Set<number>();

  const claimColumn = (patterns: RegExp[], maxLen = 45): number => {
    for (const pat of patterns) {
      for (let i = 0; i < cells.length; i++) {
        if (usedIndices.has(i)) continue;
        const val = cells[i];
        if (!val || val.length > maxLen) continue;
        if (pat.test(val)) {
          usedIndices.add(i);
          return i;
        }
      }
    }
    return -1;
  };

  // 1. Sl. No.
  mapping.slNoIdx = claimColumn([
    /^(?:sl\.?\s*no\.?|s\.?\s*no\.?|sr\.?\s*no\.?|serial\s*no\.?|sl|sno|#)$/i,
    /\b(?:sl\.?\s*no|s\.?\s*no|sr\.?\s*no|serial\s*number)\b/i,
  ]);

  // 2. USN
  mapping.usnIdx = claimColumn([
    /^usn$/i,
    /\busn\b/i,
    /university\s*seat\s*(?:no|number)?/i,
    /\b(?:reg(?:istration)?|roll|seat|enrol(?:l)?ment)\s*(?:no\.?|num(?:ber)?|id)\b/i,
    /^roll\s*no\.?$/i,
    /^student\s*id$/i,
  ]);

  // 3. Email ID (claim before Name so "Student Email" is not claimed as "Student")
  mapping.emailIdx = claimColumn([
    /\be-?mail(?:\s*(?:id|address))?\b/i,
    /\b(?:official|institutional|student)\s*e-?mail\b/i,
    /^mail(?:\s*id)?$/i,
  ]);

  // 4. Student Name
  mapping.nameIdx = claimColumn([
    /\b(?:student(?:'?s)?\s*name|name\s*of\s*(?:the\s*)?student|candidate(?:'?s)?\s*name|full\s*name)\b/i,
    /^name$/i,
    /^student$/i,
    /\bname\b/i,
  ]);

  // 5. Department
  mapping.deptIdx = claimColumn([
    /^(?:dept\.?|department|branch|programme|program|course|discipline|stream)$/i,
    /\b(?:dept\.?|department|branch)\b/i,
  ]);

  // 6. Semester
  mapping.semIdx = claimColumn([
    /^(?:sem\.?|semester|current\s*sem(?:ester)?|term)$/i,
    /\bsem(?:ester)?\b/i,
  ]);

  // 7. Section / Division
  mapping.sectionIdx = claimColumn([
    /^(?:sec(?:tion)?|div(?:ision)?|sec\s*\/\s*div|div\s*\/\s*sec)$/i,
    /\b(?:section|division|sec|div)\b/i,
  ]);

  // 8. Academic Year
  mapping.yearIdx = claimColumn([
    /^(?:academic\s*year|a\.?\s*y\.?|batch|session|year)$/i,
    /\b(?:academic\s*year|a\.?\s*y\.?|batch)\b/i,
  ]);

  let score = 0;
  if (mapping.usnIdx !== -1) score += 4;
  if (mapping.nameIdx !== -1) score += 4;
  if (mapping.emailIdx !== -1) score += 3;
  if (mapping.slNoIdx !== -1) score += 2;
  if (mapping.deptIdx !== -1) score += 2;
  if (mapping.semIdx !== -1) score += 2;
  if (mapping.sectionIdx !== -1) score += 1;
  if (mapping.yearIdx !== -1) score += 1;

  return { score, mapping };
}

/**
 * Refines or infers missing column indices by inspecting the actual data cells in rows below the header.
 */
function refineColumnMappingFromDataRows(
  rawRows: unknown[][],
  startRowIdx: number,
  initialMap: ColumnMapping
): ColumnMapping {
  const map: ColumnMapping = { ...initialMap };
  const sampleRows = rawRows
    .slice(startRowIdx, startRowIdx + 25)
    .filter((r) => Array.isArray(r) && r.some((c) => cleanStr(c) !== ''));

  if (sampleRows.length === 0) return map;

  const maxCols = Math.max(...sampleRows.map((r) => r.length), 0);
  const usedCols = new Set<number>(
    Object.values(map).filter((idx) => idx !== -1)
  );

  // Check if USM/Email/SlNo/Name columns need inference or verification
  if (map.usnIdx === -1) {
    let bestCol = -1;
    let bestMatches = 0;
    for (let c = 0; c < maxCols; c++) {
      if (usedCols.has(c)) continue;
      const matches = sampleRows.filter((r) => {
        const v = cleanStr(r[c]);
        return STRICT_VTU_USN_REGEX.test(v) || GENERAL_USN_TOKEN_REGEX.test(v);
      }).length;
      if (matches > bestMatches) {
        bestMatches = matches;
        bestCol = c;
      }
    }
    if (bestCol !== -1 && bestMatches >= 1) {
      map.usnIdx = bestCol;
      usedCols.add(bestCol);
    }
  }

  if (map.emailIdx === -1) {
    let bestCol = -1;
    let bestMatches = 0;
    for (let c = 0; c < maxCols; c++) {
      if (usedCols.has(c)) continue;
      const matches = sampleRows.filter((r) => EMAIL_TOKEN_REGEX.test(cleanStr(r[c]))).length;
      if (matches > bestMatches) {
        bestMatches = matches;
        bestCol = c;
      }
    }
    if (bestCol !== -1 && bestMatches >= 1) {
      map.emailIdx = bestCol;
      usedCols.add(bestCol);
    }
  }

  if (map.slNoIdx === -1) {
    for (let c = 0; c < Math.min(2, maxCols); c++) {
      if (usedCols.has(c)) continue;
      const numericCount = sampleRows.filter((r) => /^\d{1,4}\.?$/.test(cleanStr(r[c]))).length;
      if (numericCount >= Math.ceil(sampleRows.length * 0.6)) {
        map.slNoIdx = c;
        usedCols.add(c);
        break;
      }
    }
  }

  if (map.nameIdx === -1) {
    let bestCol = -1;
    let bestMatches = 0;
    for (let c = 0; c < maxCols; c++) {
      if (usedCols.has(c)) continue;
      const matches = sampleRows.filter((r) => {
        const v = cleanStr(r[c]);
        return (
          v.length >= 3 &&
          !EMAIL_TOKEN_REGEX.test(v) &&
          !STRICT_VTU_USN_REGEX.test(v) &&
          !GENERAL_USN_TOKEN_REGEX.test(v) &&
          !normalizeDepartmentId(v) &&
          /^[A-Za-z][A-Za-z\s.'-]+$/.test(v)
        );
      }).length;
      if (matches > bestMatches) {
        bestMatches = matches;
        bestCol = c;
      }
    }
    if (bestCol !== -1 && bestMatches >= 1) {
      map.nameIdx = bestCol;
      usedCols.add(bestCol);
    }
  }

  return map;
}

/**
 * Validates and re-computes duplicate/error/correction flags across an array of ParsedStudentRow
 * Can be called after initial extraction AND whenever HOD/Admin edits or deletes rows in the preview table.
 */
export function revalidateStudentRows(
  rows: ParsedStudentRow[],
  existingData: ExistingEnrollmentMaps | Set<string>
): {
  rows: ParsedStudentRow[];
  totalRead: number;
  validCount: number;
  invalidCount: number;
  duplicateCount: number;
  needsCorrectionCount: number;
  errorCount: number;
} {
  const existingUsns =
    existingData instanceof Set
      ? new Set(Array.from(existingData).map((u) => u.toUpperCase().trim()))
      : new Set(Array.from(existingData.usns).map((u) => u.toUpperCase().trim()));

  const existingEmails =
    existingData instanceof Set
      ? new Set<string>()
      : new Set(Array.from(existingData.emails).map((e) => e.toLowerCase().trim()));

  // Count frequency within the current preview list to flag intra-file duplicates
  const usnCounts = new Map<string, number>();
  const emailCounts = new Map<string, number>();

  for (const r of rows) {
    const u = cleanStr(r.usn).toUpperCase();
    if (u) usnCounts.set(u, (usnCounts.get(u) || 0) + 1);
    const em = cleanStr(r.email).toLowerCase();
    if (em) emailCounts.set(em, (emailCounts.get(em) || 0) + 1);
  }

  let validCount = 0;
  let invalidCount = 0;
  let duplicateCount = 0;
  let needsCorrectionCount = 0;

  const updatedRows = rows.map((row) => {
    const cleanUsn = cleanStr(row.usn).toUpperCase();
    const cleanName = cleanStr(row.fullName);
    const cleanEmail = cleanStr(row.email).toLowerCase();
    const normDept = normalizeDepartmentId(row.department);
    const semNum = Number(row.semester) || parseSemesterValue(row.semester);
    const cleanSec = normalizeSection(row.section);
    const cleanYear = normalizeAcademicYear(row.academicYear);

    const errors: string[] = [];
    const warnings: string[] = [];
    let isDuplicateUsn = false;
    let isDuplicateEmail = false;
    let needsCorrection = false;

    // 1. USN Validation
    if (!cleanUsn) {
      errors.push('Missing USN');
      needsCorrection = true;
    } else if (!/^[A-Z0-9]{6,15}$/i.test(cleanUsn) || !/\d/.test(cleanUsn) || !/[A-Z]/i.test(cleanUsn)) {
      errors.push('Invalid USN format');
      needsCorrection = true;
    } else {
      if (existingUsns.has(cleanUsn)) {
        isDuplicateUsn = true;
        errors.push('USN already enrolled');
      }
      if ((usnCounts.get(cleanUsn) || 0) > 1) {
        isDuplicateUsn = true;
        errors.push('Duplicate USN in file');
      }
    }

    // 2. Student Name Validation
    if (!cleanName) {
      errors.push('Missing Student Name');
      needsCorrection = true;
    } else if (cleanName.length < 2 || EMAIL_TOKEN_REGEX.test(cleanName) || STRICT_VTU_USN_REGEX.test(cleanName)) {
      errors.push('Unclear Student Name');
      needsCorrection = true;
    }

    // 3. Email ID Validation
    if (!cleanEmail) {
      errors.push('Missing Email ID');
      needsCorrection = true;
    } else if (!EMAIL_VALIDATION_REGEX.test(cleanEmail)) {
      errors.push('Invalid Email ID');
      needsCorrection = true;
    } else {
      if (existingEmails.has(cleanEmail)) {
        isDuplicateEmail = true;
        errors.push('Email already enrolled');
      }
      if ((emailCounts.get(cleanEmail) || 0) > 1) {
        isDuplicateEmail = true;
        errors.push('Duplicate Email in file');
      }
    }

    // 4. Department Validation
    if (!normDept) {
      errors.push('Invalid/Missing Department');
      needsCorrection = true;
    }

    // 5. Semester Validation
    if (!semNum || semNum < 1 || semNum > 8) {
      errors.push('Invalid Semester (1-8)');
      needsCorrection = true;
    }

    // 6. OCR / Unclear field flags
    if (Array.isArray(row.unclearFields) && row.unclearFields.length > 0) {
      needsCorrection = true;
      for (const uf of row.unclearFields) {
        const msg = `Unclear ${uf} (verify manually)`;
        if (!errors.includes(msg)) warnings.push(msg);
      }
    }

    const isDuplicate = isDuplicateUsn || isDuplicateEmail;
    const isValid = errors.length === 0 && !isDuplicate && !needsCorrection;

    if (isValid) {
      validCount++;
    } else {
      invalidCount++;
      if (isDuplicate) duplicateCount++;
      if (needsCorrection) needsCorrectionCount++;
    }

    return {
      ...row,
      usn: cleanUsn,
      fullName: cleanName,
      email: cleanEmail,
      department: normDept || row.department,
      semester: semNum >= 1 && semNum <= 8 ? semNum : row.semester,
      section: cleanSec,
      academicYear: cleanYear || row.academicYear,
      errors,
      warnings,
      isDuplicate,
      isDuplicateUsn,
      isDuplicateEmail,
      needsCorrection,
      isValid,
      selected: isValid ? (row.selected ?? true) : false,
    };
  });

  return {
    rows: updatedRows,
    totalRead: updatedRows.length,
    validCount,
    invalidCount,
    duplicateCount,
    needsCorrectionCount,
    errorCount: invalidCount,
  };
}

/**
 * Parses Excel (.xlsx, .xls) and CSV files across ALL sheets.
 */
export async function parseExcelNominalRoll(
  file: File,
  defaultDepartment: string,
  existingData: ExistingEnrollmentMaps | Set<string>,
  defaultSemester = 1,
  defaultAcademicYear = '2025-26',
  defaultSection = ''
): Promise<ParseResult> {
  const arrayBuffer = await file.arrayBuffer();
  const workbook = XLSX.read(arrayBuffer, { type: 'array' });

  if (!workbook.SheetNames || workbook.SheetNames.length === 0) {
    return {
      success: false,
      rows: [],
      totalRead: 0,
      validCount: 0,
      invalidCount: 0,
      duplicateCount: 0,
      needsCorrectionCount: 0,
      errorCount: 0,
      message: 'Workbook contains no sheets.',
    };
  }

  const rawExtractedRows: ParsedStudentRow[] = [];
  let detectedHeaders: string[] = [];

  for (const sheetName of workbook.SheetNames) {
    const sheet = workbook.Sheets[sheetName];
    if (!sheet) continue;

    const rawRows: unknown[][] = XLSX.utils.sheet_to_json(sheet, { header: 1, defval: '' });
    if (!rawRows || rawRows.length === 0) continue;

    // Find best header row in this sheet
    let bestHeaderIdx = -1;
    let bestHeaderScore = 0;
    let bestMapping: ColumnMapping = {
      slNoIdx: -1,
      usnIdx: -1,
      nameIdx: -1,
      emailIdx: -1,
      deptIdx: -1,
      semIdx: -1,
      sectionIdx: -1,
      yearIdx: -1,
    };

    for (let i = 0; i < Math.min(rawRows.length, 25); i++) {
      const evalRes = evaluateHeaderRow(rawRows[i] || []);
      if (evalRes.score > bestHeaderScore) {
        bestHeaderScore = evalRes.score;
        bestHeaderIdx = i;
        bestMapping = evalRes.mapping;
      }
    }

    const dataStartIdx = bestHeaderIdx !== -1 && bestHeaderScore >= 4 ? bestHeaderIdx + 1 : 0;
    const colMap = refineColumnMappingFromDataRows(rawRows, dataStartIdx, bestMapping);

    if (bestHeaderIdx !== -1 && detectedHeaders.length === 0) {
      detectedHeaders = (rawRows[bestHeaderIdx] || []).map((h) => cleanStr(h)).filter(Boolean);
    }

    // Extract sheet/banner-level metadata from sheet name + banner rows above header
    const bannerLines: string[] = [sheetName];
    if (bestHeaderIdx > 0) {
      for (let b = 0; b < bestHeaderIdx; b++) {
        bannerLines.push((rawRows[b] || []).map((c) => cleanStr(c)).filter(Boolean).join(' '));
      }
    }
    const sheetContext = extractDocumentContextFromLines(bannerLines);

    for (let r = dataStartIdx; r < rawRows.length; r++) {
      const row = rawRows[r];
      if (!Array.isArray(row)) continue;

      const cellStrings = row.map((c) => cleanStr(c));
      if (cellStrings.every((c) => c === '')) continue;

      // Skip repeated table header rows on multi-section sheets
      const rowHeaderCheck = evaluateHeaderRow(row);
      if (rowHeaderCheck.score >= 6) continue;

      const joinedRow = cellStrings.join(' ');
      if (
        /^(?:total\s*students?|total\s*count|signature\s*of|head\s*of\s*department|principal|staff\s*in\s*charge|note\s*:)/i.test(
          joinedRow.trim()
        )
      ) {
        continue;
      }

      let rawSlNo = colMap.slNoIdx !== -1 ? cellStrings[colMap.slNoIdx] || '' : '';
      let rawUsn = colMap.usnIdx !== -1 ? cellStrings[colMap.usnIdx] || '' : '';
      let rawName = colMap.nameIdx !== -1 ? cellStrings[colMap.nameIdx] || '' : '';
      let rawEmail = colMap.emailIdx !== -1 ? cellStrings[colMap.emailIdx] || '' : '';
      let rawDept = colMap.deptIdx !== -1 ? cellStrings[colMap.deptIdx] || '' : '';
      let rawSem = colMap.semIdx !== -1 ? cellStrings[colMap.semIdx] || '' : '';
      let rawSection = colMap.sectionIdx !== -1 ? cellStrings[colMap.sectionIdx] || '' : '';
      let rawYear = colMap.yearIdx !== -1 ? cellStrings[colMap.yearIdx] || '' : '';

      // Fallback cell-by-cell extraction ONLY for unmapped columns, without mixing columns
      const claimedCellIndices = new Set<number>(
        [
          colMap.slNoIdx,
          colMap.usnIdx,
          colMap.nameIdx,
          colMap.emailIdx,
          colMap.deptIdx,
          colMap.semIdx,
          colMap.sectionIdx,
          colMap.yearIdx,
        ].filter((idx) => idx !== -1)
      );

      if (!rawUsn) {
        for (let c = 0; c < cellStrings.length; c++) {
          if (claimedCellIndices.has(c)) continue;
          const m = cellStrings[c].match(STRICT_VTU_USN_REGEX) || cellStrings[c].match(GENERAL_USN_TOKEN_REGEX);
          if (m) {
            rawUsn = m[0].toUpperCase();
            claimedCellIndices.add(c);
            break;
          }
        }
      }

      if (!rawEmail) {
        for (let c = 0; c < cellStrings.length; c++) {
          if (claimedCellIndices.has(c)) continue;
          const m = cellStrings[c].match(EMAIL_TOKEN_REGEX);
          if (m) {
            rawEmail = m[0].toLowerCase();
            claimedCellIndices.add(c);
            break;
          }
        }
      }

      if (!rawSlNo && cellStrings[0] && /^\d{1,4}\.?$/.test(cellStrings[0]) && !claimedCellIndices.has(0)) {
        rawSlNo = cellStrings[0].replace(/\.$/, '');
        claimedCellIndices.add(0);
      }

      if (!rawName) {
        for (let c = 0; c < cellStrings.length; c++) {
          if (claimedCellIndices.has(c)) continue;
          const val = cellStrings[c];
          if (
            val.length >= 2 &&
            !EMAIL_TOKEN_REGEX.test(val) &&
            !STRICT_VTU_USN_REGEX.test(val) &&
            !GENERAL_USN_TOKEN_REGEX.test(val) &&
            !/^\d+$/.test(val) &&
            !normalizeDepartmentId(val)
          ) {
            rawName = val;
            claimedCellIndices.add(c);
            break;
          }
        }
      }

      // Skip non-student rows that have neither USN, Name, nor Email
      if (!rawUsn && !rawName && !rawEmail) {
        continue;
      }

      const resolvedDept =
        normalizeDepartmentId(rawDept) ||
        sheetContext.department ||
        inferDepartmentFromUsn(rawUsn) ||
        normalizeDepartmentId(defaultDepartment);

      const resolvedSem =
        parseSemesterValue(rawSem) ||
        sheetContext.semester ||
        defaultSemester ||
        1;

      const resolvedSection =
        normalizeSection(rawSection) ||
        sheetContext.section ||
        normalizeSection(defaultSection);

      const resolvedYear =
        normalizeAcademicYear(rawYear) ||
        sheetContext.academicYear ||
        normalizeAcademicYear(defaultAcademicYear) ||
        '2025-26';

      rawExtractedRows.push({
        id: `xls-${sheetName}-${r}-${rawExtractedRows.length + 1}`,
        slNo: rawSlNo ? rawSlNo.replace(/\.$/, '') : String(rawExtractedRows.length + 1),
        usn: rawUsn.toUpperCase().trim(),
        fullName: rawName.trim(),
        email: rawEmail.toLowerCase().trim(),
        department: resolvedDept,
        semester: resolvedSem,
        section: resolvedSection,
        academicYear: resolvedYear,
        status: 'ENROLLED',
        errors: [],
        warnings: [],
        unclearFields: [],
        isDuplicate: false,
        isDuplicateUsn: false,
        isDuplicateEmail: false,
        needsCorrection: false,
        isValid: true,
        selected: true,
        sourceSheetOrPage: sheetName,
      });
    }
  }

  if (rawExtractedRows.length === 0) {
    return {
      success: false,
      rows: [],
      totalRead: 0,
      validCount: 0,
      invalidCount: 0,
      duplicateCount: 0,
      needsCorrectionCount: 0,
      errorCount: 0,
      detectedHeaders,
      message: 'No student records could be found in the uploaded spreadsheet.',
    };
  }

  const validated = revalidateStudentRows(rawExtractedRows, existingData);

  return {
    success: true,
    rows: validated.rows,
    totalRead: validated.totalRead,
    validCount: validated.validCount,
    invalidCount: validated.invalidCount,
    duplicateCount: validated.duplicateCount,
    needsCorrectionCount: validated.needsCorrectionCount,
    errorCount: validated.errorCount,
    detectedHeaders,
  };
}

interface PositionedPdfItem {
  str: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * Groups PDF text items on a page into horizontal lines and positioned cell segments
 */
function groupPdfItemsIntoRows(items: any[]): PositionedPdfItem[][] {
  const positioned: PositionedPdfItem[] = [];
  for (const item of items) {
    const text = cleanStr(item?.str);
    if (!text) continue;
    const tx = Array.isArray(item.transform) ? item.transform : [1, 0, 0, 1, 0, 0];
    positioned.push({
      str: text,
      x: Number(tx[4]) || 0,
      y: Number(tx[5]) || 0,
      width: Number(item.width) || text.length * 4.5,
      height: Number(item.height) || Math.abs(Number(tx[3])) || 10,
    });
  }

  // Sort top-to-bottom (descending Y), then left-to-right (ascending X)
  positioned.sort((a, b) => {
    if (Math.abs(b.y - a.y) > 4) return b.y - a.y;
    return a.x - b.x;
  });

  const rows: PositionedPdfItem[][] = [];
  let currentRow: PositionedPdfItem[] = [];
  let currentRowY: number | null = null;

  for (const item of positioned) {
    if (currentRowY === null || Math.abs(item.y - currentRowY) <= 4.2) {
      currentRow.push(item);
      if (currentRowY === null) currentRowY = item.y;
    } else {
      currentRow.sort((a, b) => a.x - b.x);
      rows.push(mergeAdjacentPdfRowCells(currentRow));
      currentRow = [item];
      currentRowY = item.y;
    }
  }
  if (currentRow.length > 0) {
    currentRow.sort((a, b) => a.x - b.x);
    rows.push(mergeAdjacentPdfRowCells(currentRow));
  }

  return rows;
}

/**
 * Merges horizontally adjacent fragments that belong to the same table cell (gap <= 6pt)
 * while keeping distinct tokens (like USN vs Name vs Email) separate.
 */
function mergeAdjacentPdfRowCells(row: PositionedPdfItem[]): PositionedPdfItem[] {
  if (row.length <= 1) return row;
  const merged: PositionedPdfItem[] = [];
  let curr = { ...row[0] };

  for (let i = 1; i < row.length; i++) {
    const next = row[i];
    const gap = next.x - (curr.x + curr.width);

    const currIsUsn = STRICT_VTU_USN_REGEX.test(curr.str) || GENERAL_USN_TOKEN_REGEX.test(curr.str);
    const nextIsUsn = STRICT_VTU_USN_REGEX.test(next.str) || GENERAL_USN_TOKEN_REGEX.test(next.str);
    const currIsEmail = EMAIL_TOKEN_REGEX.test(curr.str);
    const nextIsEmail = EMAIL_TOKEN_REGEX.test(next.str);
    const currIsSlNo = /^\d{1,3}\.?$/.test(curr.str);

    // Do not merge across distinct semantic tokens or wide column gaps
    if (
      gap <= 6.5 &&
      !currIsUsn &&
      !nextIsUsn &&
      !currIsEmail &&
      !nextIsEmail &&
      !currIsSlNo
    ) {
      curr.str = `${curr.str} ${next.str}`.replace(/\s+/g, ' ').trim();
      curr.width = next.x + next.width - curr.x;
    } else {
      merged.push(curr);
      curr = { ...next };
    }
  }
  merged.push(curr);
  return merged;
}

/**
 * Converts a File to base64 string for server-side PDF extraction / OCR
 */
async function fileToBase64(file: File): Promise<string> {
  const buf = await file.arrayBuffer();
  const bytes = new Uint8Array(buf);
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

/**
 * Parses a single PDF row (cells + full line text) into structured student fields without mixing columns.
 */
function extractStudentFieldsFromPdfRow(
  rowCells: PositionedPdfItem[],
  headerAnchors: Array<{ field: keyof ColumnMapping; xCenter: number; xMin: number }> | null,
  docContext: { department: string; semester: number; section: string; academicYear: string },
  defaultDepartment: string,
  defaultSemester: number,
  defaultAcademicYear: string,
  defaultSection: string
): {
  slNo: string;
  usn: string;
  fullName: string;
  email: string;
  department: string;
  semester: number;
  section: string;
  academicYear: string;
} | null {
  const fullLine = rowCells.map((c) => c.str).join(' ').trim();
  if (!fullLine) return null;

  // Ignore header rows, page numbers, footer signatures
  if (
    /^(?:sl\.?\s*no|s\.?\s*no|usn\s+name|university\s+seat|total\s+students?|page\s+\d+|signature|head\s+of\s+the\s+department)/i.test(
      fullLine
    )
  ) {
    return null;
  }

  let slNo = '';
  let usn = '';
  let fullName = '';
  let email = '';
  let deptRaw = '';
  let semRaw = '';
  let sectionRaw = '';
  let yearRaw = '';

  // 1. If we have X-coordinate column anchors from the PDF table header, bucket cells by nearest column anchor first
  if (headerAnchors && headerAnchors.length >= 3) {
    const buckets: Record<string, string[]> = {};
    for (const cell of rowCells) {
      // Split cell if it contains both USN and Name or Email due to tight PDF kerning
      const cellCenter = cell.x + cell.width / 2;
      let nearest = headerAnchors[0];
      let minDist = Math.abs(cellCenter - nearest.xCenter);
      for (let i = 1; i < headerAnchors.length; i++) {
        const d = Math.abs(cellCenter - headerAnchors[i].xCenter);
        if (d < minDist) {
          minDist = d;
          nearest = headerAnchors[i];
        }
      }
      if (!buckets[nearest.field]) buckets[nearest.field] = [];
      buckets[nearest.field].push(cell.str);
    }

    slNo = (buckets['slNoIdx'] || []).join(' ').trim();
    usn = (buckets['usnIdx'] || []).join(' ').trim();
    fullName = (buckets['nameIdx'] || []).join(' ').trim();
    email = (buckets['emailIdx'] || []).join(' ').trim();
    deptRaw = (buckets['deptIdx'] || []).join(' ').trim();
    semRaw = (buckets['semIdx'] || []).join(' ').trim();
    sectionRaw = (buckets['sectionIdx'] || []).join(' ').trim();
    yearRaw = (buckets['yearIdx'] || []).join(' ').trim();
  }

  // 2. Token-level precision sanitization so USN, Email, SlNo, Dept, Sem, Section, and Name are never mixed
  const emailMatch = (email || fullLine).match(EMAIL_TOKEN_REGEX);
  if (emailMatch) {
    email = emailMatch[0].toLowerCase().trim();
  }

  const usnMatch = (usn || fullLine).match(STRICT_VTU_USN_REGEX) || (usn || fullLine).match(GENERAL_USN_TOKEN_REGEX);
  if (usnMatch) {
    usn = usnMatch[0].toUpperCase().trim();
  }

  // Must have at least a USN or an Email to be a student row in PDF
  if (!usn && !email) {
    return null;
  }

  // Extract Academic Year if present on line
  const yearMatch = (yearRaw || fullLine).match(ACADEMIC_YEAR_REGEX);
  if (yearMatch) {
    yearRaw = yearMatch[1];
  }

  // Clean Sl. No. from start of line if not yet extracted
  if (!slNo || !/^\d{1,4}$/.test(slNo.replace(/\.$/, ''))) {
    const leadingNum = fullLine.match(/^\s*(\d{1,4})[.)]?\s+/);
    if (leadingNum && leadingNum[1] !== usn) {
      slNo = leadingNum[1];
    } else {
      slNo = '';
    }
  } else {
    slNo = slNo.replace(/\.$/, '');
  }

  // Clean Student Name: remove any accidentally attached Sl.No, USN, Email, Academic Year, Dept Code, Semester, or Section
  let candidateName = fullName || fullLine;
  if (usn) {
    candidateName = candidateName.replace(new RegExp(usn.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi'), ' ');
  }
  if (email) {
    candidateName = candidateName.replace(new RegExp(email.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi'), ' ');
  }
  if (yearRaw) {
    candidateName = candidateName.replace(new RegExp(yearRaw.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi'), ' ');
  }
  // Remove leading serial number
  candidateName = candidateName.replace(/^\s*\d{1,4}[.)]?\s+/, ' ');

  // Extract trailing or embedded Department, Semester, and Section tokens before finalizing Name
  const tokens = candidateName.split(/\s+/).filter(Boolean);
  const nameTokens: string[] = [];

  for (let i = 0; i < tokens.length; i++) {
    const tok = tokens[i];
    const cleanTok = tok.replace(/^[,;|()-]+|[,;|()-]+$/g, '');
    if (!cleanTok) continue;

    // Check if token is a known department code (AIML, CSE, ISE, ECE, EEE, ME, CE, CIVIL, BT, AU)
    if (/^(?:AIML|CSE|ISE|ECE|EEE|ME|MECH|CE|CIVIL|CV|BT|AU)$/i.test(cleanTok)) {
      if (!deptRaw) deptRaw = cleanTok;
      continue;
    }

    // Check if token is "Sem" / "Semester" followed by number/Roman
    if (/^sem(?:ester)?$/i.test(cleanTok) && i + 1 < tokens.length) {
      const nextSem = parseSemesterValue(tokens[i + 1]);
      if (nextSem >= 1 && nextSem <= 8) {
        if (!semRaw) semRaw = String(nextSem);
        i++;
        continue;
      }
    }

    // Check if token is standalone semester number or Roman numeral at the end of the row (after name)
    if (nameTokens.length >= 1 && i >= tokens.length - 3) {
      if (/^[1-8]$/.test(cleanTok) || /^(?:I|II|III|IV|V|VI|VII|VIII)$/.test(cleanTok)) {
        const pSem = parseSemesterValue(cleanTok);
        if (pSem >= 1 && pSem <= 8 && !semRaw) {
          semRaw = String(pSem);
          continue;
        }
      }
      // Single uppercase letter A/B/C/D at the very end after department/semester is Section/Division
      if (/^[A-D]$/.test(cleanTok) && (deptRaw || semRaw) && !sectionRaw) {
        sectionRaw = cleanTok;
        continue;
      }
    }

    nameTokens.push(tok);
  }

  const finalName = nameTokens
    .join(' ')
    .replace(/\b(?:artificial\s+intelligence\s+and\s+machine\s+learning|computer\s+science\s+and\s+engineering|information\s+science\s+and\s+engineering|electronics\s+and\s+communication\s+engineering|electrical\s+and\s+electronics\s+engineering|mechanical\s+engineering|civil\s+engineering|biotechnology|automobile\s+engineering)\b/gi, '')
    .replace(/\s+/g, ' ')
    .trim();

  const resolvedDept =
    normalizeDepartmentId(deptRaw) ||
    docContext.department ||
    inferDepartmentFromUsn(usn) ||
    normalizeDepartmentId(defaultDepartment);

  const resolvedSem =
    parseSemesterValue(semRaw) ||
    docContext.semester ||
    defaultSemester ||
    1;

  const resolvedSection =
    normalizeSection(sectionRaw) ||
    docContext.section ||
    normalizeSection(defaultSection);

  const resolvedYear =
    normalizeAcademicYear(yearRaw) ||
    docContext.academicYear ||
    normalizeAcademicYear(defaultAcademicYear) ||
    '2025-26';

  return {
    slNo,
    usn,
    fullName: finalName,
    email,
    department: resolvedDept,
    semester: resolvedSem,
    section: resolvedSection,
    academicYear: resolvedYear,
  };
}

/**
 * Parses PDF student nominal roll documents (multi-page digital PDFs + automatic server OCR fallback for scanned PDFs).
 */
export async function parsePdfNominalRoll(
  file: File,
  defaultDepartment: string,
  existingData: ExistingEnrollmentMaps | Set<string>,
  defaultSemester = 1,
  defaultAcademicYear = '2025-26',
  defaultSection = ''
): Promise<ParseResult> {
  try {
    const arrayBuffer = await file.arrayBuffer();
    const loadingTask = pdfjsLib.getDocument({ data: arrayBuffer });
    const pdf = await loadingTask.promise;

    const extractedRows: ParsedStudentRow[] = [];
    const allBannerLines: string[] = [];
    let totalExtractedChars = 0;

    for (let pageNum = 1; pageNum <= pdf.numPages; pageNum++) {
      const page = await pdf.getPage(pageNum);
      const textContent = await page.getTextContent();
      const pageRows = groupPdfItemsIntoRows(textContent.items as any[]);

      for (const r of pageRows) {
        for (const cell of r) {
          totalExtractedChars += cell.str.length;
        }
      }

      // Collect top 8 lines for document-level context
      for (let i = 0; i < Math.min(8, pageRows.length); i++) {
        allBannerLines.push(pageRows[i].map((c) => c.str).join(' '));
      }

      const docContext = extractDocumentContextFromLines(allBannerLines);

      // Detect table header row on this page to establish X-coordinate column anchors
      let headerAnchors: Array<{ field: keyof ColumnMapping; xCenter: number; xMin: number }> | null = null;
      let headerRowIdx = -1;

      for (let i = 0; i < Math.min(pageRows.length, 20); i++) {
        const evalRes = evaluateHeaderRow(pageRows[i].map((c) => c.str));
        if (evalRes.score >= 4) {
          headerRowIdx = i;
          const anchors: Array<{ field: keyof ColumnMapping; xCenter: number; xMin: number }> = [];
          (Object.keys(evalRes.mapping) as Array<keyof ColumnMapping>).forEach((field) => {
            const colIdx = evalRes.mapping[field];
            if (colIdx !== -1 && pageRows[i][colIdx]) {
              const cell = pageRows[i][colIdx];
              anchors.push({
                field,
                xCenter: cell.x + cell.width / 2,
                xMin: cell.x,
              });
            }
          });
          if (anchors.length >= 2) {
            headerAnchors = anchors;
          }
          break;
        }
      }

      const startIdx = headerRowIdx !== -1 ? headerRowIdx + 1 : 0;

      for (let r = startIdx; r < pageRows.length; r++) {
        const rowCells = pageRows[r];
        const rowEval = evaluateHeaderRow(rowCells.map((c) => c.str));
        if (rowEval.score >= 6) continue; // Skip repeated page header

        const parsed = extractStudentFieldsFromPdfRow(
          rowCells,
          headerAnchors,
          docContext,
          defaultDepartment,
          defaultSemester,
          defaultAcademicYear,
          defaultSection
        );

        if (parsed) {
          extractedRows.push({
            id: `pdf-p${pageNum}-r${r}-${extractedRows.length + 1}`,
            slNo: parsed.slNo || String(extractedRows.length + 1),
            usn: parsed.usn,
            fullName: parsed.fullName,
            email: parsed.email,
            department: parsed.department,
            semester: parsed.semester,
            section: parsed.section,
            academicYear: parsed.academicYear,
            status: 'ENROLLED',
            errors: [],
            warnings: [],
            unclearFields: [],
            isDuplicate: false,
            isDuplicateUsn: false,
            isDuplicateEmail: false,
            needsCorrection: false,
            isValid: true,
            selected: true,
            sourceSheetOrPage: `Page ${pageNum}`,
          });
        } else if (extractedRows.length > 0 && rowCells.length > 0) {
          // Check if this line is a wrapped continuation of the previous student's name or email
          const prev = extractedRows[extractedRows.length - 1];
          const lineStr = rowCells.map((c) => c.str).join(' ').trim();
          if (
            !prev.email &&
            EMAIL_TOKEN_REGEX.test(lineStr) &&
            !STRICT_VTU_USN_REGEX.test(lineStr)
          ) {
            const em = lineStr.match(EMAIL_TOKEN_REGEX);
            if (em) prev.email = em[0].toLowerCase().trim();
          }
        }
      }
    }

    // If the PDF is scanned (very little selectable text) OR client extraction found 0 rows or rows missing emails/names,
    // invoke the server-side PDF extraction & Gemini OCR endpoint!
    const needsServerOcr =
      totalExtractedChars < 50 ||
      extractedRows.length === 0 ||
      extractedRows.every((r) => !r.fullName);

    if (needsServerOcr) {
      try {
        const base64Data = await fileToBase64(file);
        const resp = await fetch('/api/students/extract-pdf', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            base64Data,
            mimeType: file.type || 'application/pdf',
            fileName: file.name,
            defaultDepartment,
            defaultSemester,
            defaultAcademicYear,
            defaultSection,
          }),
        });

        if (resp.ok) {
          const data = await resp.json();
          if (Array.isArray(data?.students) && data.students.length > 0) {
            const ocrRows: ParsedStudentRow[] = data.students.map((s: any, idx: number) => ({
              id: `ocr-row-${idx + 1}`,
              slNo: cleanStr(s.slNo) || String(idx + 1),
              usn: cleanStr(s.usn).toUpperCase(),
              fullName: cleanStr(s.fullName),
              email: cleanStr(s.email).toLowerCase(),
              department:
                normalizeDepartmentId(s.department) ||
                inferDepartmentFromUsn(cleanStr(s.usn)) ||
                normalizeDepartmentId(defaultDepartment),
              semester:
                parseSemesterValue(s.semester) ||
                defaultSemester ||
                1,
              section: normalizeSection(s.section) || normalizeSection(defaultSection),
              academicYear:
                normalizeAcademicYear(s.academicYear) ||
                normalizeAcademicYear(defaultAcademicYear) ||
                '2025-26',
              status: 'ENROLLED',
              errors: [],
              warnings: [],
              unclearFields: Array.isArray(s.unclearFields) ? s.unclearFields : [],
              isDuplicate: false,
              isDuplicateUsn: false,
              isDuplicateEmail: false,
              needsCorrection: false,
              isValid: true,
              selected: true,
              sourceSheetOrPage: s.page ? `Page ${s.page}` : 'OCR',
            }));

            const validatedOcr = revalidateStudentRows(ocrRows, existingData);
            return {
              success: true,
              rows: validatedOcr.rows,
              totalRead: validatedOcr.totalRead,
              validCount: validatedOcr.validCount,
              invalidCount: validatedOcr.invalidCount,
              duplicateCount: validatedOcr.duplicateCount,
              needsCorrectionCount: validatedOcr.needsCorrectionCount,
              errorCount: validatedOcr.errorCount,
              usedOcr: Boolean(data.usedOcr),
            };
          }
        }
      } catch (ocrErr) {
        console.warn('Server PDF OCR fallback notice:', ocrErr);
      }
    }

    if (extractedRows.length === 0) {
      return {
        success: false,
        rows: [],
        totalRead: 0,
        validCount: 0,
        invalidCount: 0,
        duplicateCount: 0,
        needsCorrectionCount: 0,
        errorCount: 0,
        isScannedPdf: totalExtractedChars < 50,
        message:
          totalExtractedChars < 50
            ? 'This PDF appears to be a scanned document and no readable student records could be extracted. Please check the file quality or upload an Excel (.xlsx/.xls) nominal roll.'
            : 'Could not detect valid student records (USN, Student Name, Email) in this PDF.',
      };
    }

    const validated = revalidateStudentRows(extractedRows, existingData);

    return {
      success: true,
      rows: validated.rows,
      totalRead: validated.totalRead,
      validCount: validated.validCount,
      invalidCount: validated.invalidCount,
      duplicateCount: validated.duplicateCount,
      needsCorrectionCount: validated.needsCorrectionCount,
      errorCount: validated.errorCount,
    };
  } catch (err: any) {
    console.error('PDF parsing error:', err);
    return {
      success: false,
      rows: [],
      totalRead: 0,
      validCount: 0,
      invalidCount: 0,
      duplicateCount: 0,
      needsCorrectionCount: 0,
      errorCount: 0,
      message: `Failed to process PDF: ${err.message || 'Corrupted or unreadable PDF'}`,
    };
  }
}
