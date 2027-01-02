import {
  SyllabusUnitItem,
  CourseOutcomeItem,
  ProgramOutcomeItem,
  StructuredSyllabusRecord,
} from './qpPatterns';
import { retrieveUploadedDocumentBlob } from './uploadService';

export interface SyllabusExtractionDiagnostics {
  foundUnits: number[];
  missingUnits: number[];
  extractedCOCount: number;
  extractedPOCount: number;
  warnings: string[];
  isScannedOrEmptyText: boolean;
  isComplete: boolean;
}

export interface SyllabusExtractionResult extends StructuredSyllabusRecord {
  diagnostics: SyllabusExtractionDiagnostics;
}

export interface PositionedPdfItem {
  str: string;
  x: number;
  y: number;
  width: number;
  height: number;
  hasEOL?: boolean;
}

const ROMAN_TO_NUMBER: Record<string, number> = {
  I: 1,
  II: 2,
  III: 3,
  IV: 4,
  V: 5,
  VI: 6,
};

/**
 * Known hyphenated prefixes where a line-ending hyphen must be preserved when joining wrapped lines.
 */
const PRESERVE_HYPHEN_PREFIXES = new Set([
  'n',
  'non',
  'multi',
  'pre',
  'post',
  'co',
  'sub',
  're',
  'self',
  'cross',
  'semi',
  'bi',
  'tri',
  'inter',
  'intra',
  'meta',
  'micro',
  'macro',
  'pseudo',
  'quasi',
  'real',
  'part',
  'of',
  'rule',
  'state',
  'tree',
  'word',
  'context',
  'fine',
  'low',
  'high',
  'end',
  'to',
  'one',
  'two',
  'three',
  'zero',
  'first',
  'second',
  'higher',
  'long',
  'short',
  'open',
  'closed',
  'transition',
  'feature',
  'data',
  'model',
  'text',
  'sentence',
  'document',
  'domain',
  'task',
  'time',
  'space',
  'left',
  'right',
  'top',
  'bottom',
  'inside',
  'outside',
  'feed',
  'back',
  'log',
  'linear',
  'semi',
  'un',
  'under',
  'over',
  'well',
  'ill',
  'hand',
  'machine',
  'deep',
  'neural',
  'knowledge',
  'graph',
  'attention',
  'transformer',
  'bert',
  'gpt',
  'tf',
  'idf',
]);

/**
 * Administrative, college header/footer, and metadata line patterns that must NEVER
 * be placed inside a unit's title or topics.
 */
const COLLEGE_AND_ADMIN_NOISE_PATTERNS: RegExp[] = [
  /\bbasaveshwar\s+engineering\s+college\b/i,
  /\bb\.?\s*v\.?\s*v\.?\s*sangha\b/i,
  /\bbvvs\b/i,
  /\bbagalkot(?:e)?(?:\s*[-–]\s*587\s*10[123])?\b/i,
  /\bautonomous\s+institution\b/i,
  /\baffiliated\s+to\s+vtu\b/i,
  /\bvisvesvaraya\s+technological\s+university\b/i,
  /\bapproved\s+by\s+aicte\b/i,
  /\baccredited\s+by\s+nba\b/i,
  /\bdepartment\s+of\s+[a-z\s&(),-]+$/i,
  /^artificial\s+intelligence\s+and\s+machine\s+learning$/i,
  /^computer\s+science\s+and\s+engineering$/i,
  /^information\s+science\s+and\s+engineering$/i,
  /^electronics\s+and\s+communication\s+engineering$/i,
  /^electrical\s+and\s+electronics\s+engineering$/i,
  /^mechanical\s+engineering$/i,
  /^civil\s+engineering$/i,
  /^biotechnology$/i,
  /\bacademic\s+year\s*[:\-–]?\s*\d{4}/i,
  /\bscheme\s+of\s+teaching\s+and\s+(?:examination|evaluation)\b/i,
  /\bchoice\s+based\s+credit\s+system\b/i,
  /\boutcome\s+based\s+education\b/i,
  /^page\s+\d+(?:\s+of\s+\d+)?$/i,
  /^\d+\s*\/\s*\d+$/,
  /^(?:course|subject)\s+(?:code|title|name|type|credits?)\s*[:\-–]/i,
  /^(?:cie|see|ia|exam|total)\s+marks\s*[:\-–]/i,
  /^(?:teaching|contact|total|exam|learning)\s+(?:hours|hrs\.?)(?:\s*\/\s*(?:week|sem\.?))?\s*[:\-–]/i,
  /^hours\s*\/\s*sem\.?$/i,
  /^\(tw\s*\+\s*sl\)(?:\s+processing)?$/i,
  /^l\s*:\s*t\s*:\s*p(?:\s*:\s*s)?\b/i,
  /^credits?\s*[:\-–]\s*\d+/i,
  /^semester\s*[:\-–]\s*[ivx\d]+/i,
  /^pre\s*[-–]?\s*requisites?\s*[:\-–]/i,
  /^course\s+objectives?\s*[:\-–]?$/i,
  /^professional\s+competency\s*[:\-–]?$/i,
  /^table\s+of\s+contents?$/i,
];

/**
 * Strips inline administrative/college header fragments if a line combined header text with content.
 */
export function stripInlineCollegeAndAdminNoise(text: string): string {
  if (!text) return '';
  let cleaned = text
    .replace(
      /\b(?:B\.?\s*V\.?\s*V\.?\s*Sangha'?s?\s*)?B\.?\s*V\.?\s*V\.?\s*S\.?\s*Basaveshwar\s+Engineering\s+College\s*,?\s*(?:\(\s*Autonomous\s*\)\s*,?\s*)?(?:Bagalkot(?:e)?(?:\s*[-–]\s*587\s*10[123])?)?/gi,
      ' '
    )
    .replace(/\bBasaveshwar\s+Engineering\s+College\s*,?\s*(?:Bagalkot(?:e)?)?/gi, ' ')
    .replace(/\bBVVS\b/g, ' ')
    .replace(/\bBagalkot(?:e)?\s*[-–]\s*587\s*10[123]\b/gi, ' ')
    .replace(
      /\bDepartment\s+of\s+(?:Artificial\s+Intelligence\s+(?:and|&)\s+Machine\s+Learning|Computer\s+Science\s+(?:and|&)\s+Engineering|Information\s+Science\s+(?:and|&)\s+Engineering|Electronics\s+(?:and|&)\s+Communication\s+Engineering|Electrical\s+(?:and|&)\s+Electronics\s+Engineering|Mechanical\s+Engineering|Civil\s+Engineering)\b/gi,
      ' '
    );

  cleaned = cleaned.replace(/\s+/g, ' ').trim();
  return cleaned;
}

/**
 * Checks whether a single line is purely college header, page header/footer, metadata table,
 * or administrative text that should be excluded from unit content.
 */
export function isNoiseOrHeaderLine(
  line: string,
  subjectCode: string = '',
  subjectName: string = ''
): boolean {
  const trimmed = line.trim();
  if (!trimmed) return true;

  for (const pat of COLLEGE_AND_ADMIN_NOISE_PATTERNS) {
    if (pat.test(trimmed)) return true;
  }

  // Pure metadata lines like "Course Code: 22UAI703E   Semester: VII   Credits: 03"
  const lower = trimmed.toLowerCase();
  const metaKeywords = [
    'course code',
    'subject code',
    'cie marks',
    'see marks',
    'total marks',
    'total hrs',
    'exam hours',
    'exam :',
    'teaching hours',
    'teaching :',
    'learning :',
    'hours/sem',
    'contact hours',
    'l:t:p',
    'l-t-p',
    'course type',
  ];
  const matchedMetaCount = metaKeywords.filter((k) => lower.includes(k)).length;
  if (matchedMetaCount >= 1 && trimmed.length < 150) {
    return true;
  }

  // Standalone subject code or subject code + name header line
  if (subjectCode) {
    const codeEsc = subjectCode.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const codeOnlyRegex = new RegExp(
      `^(?:course\\s*code\\s*[:\\-–]?\\s*)?${codeEsc}(?:\\s*[-–:]\\s*[a-z0-9\\s&(),.-]+)?$`,
      'i'
    );
    if (codeOnlyRegex.test(trimmed) && !/\b(?:unit|module)\b/i.test(trimmed)) {
      return true;
    }
  }

  if (subjectName && subjectName.trim().length > 3) {
    const normLine = trimmed.toLowerCase().replace(/[^a-z0-9]/g, '');
    const normSubj = subjectName.trim().toLowerCase().replace(/[^a-z0-9]/g, '');
    if (normLine === normSubj) return true;
  }

  return false;
}

/**
 * Extracts teaching hours from a string (e.g., "10 Hrs.", "12 Hours", "(08 Hours)", "[10 Hrs]")
 * and returns both the formatted hours string and the remaining text with the hours token removed.
 */
export function extractHoursFromText(text: string): {
  hours?: string;
  remainingText: string;
} {
  if (!text) return { remainingText: '' };

  const hoursRegex =
    /(?:[\(\[\-–—:]\s*)?\b(\d{1,2})\s*(?:teaching\s+|contact\s+|lecture\s+)?(?:hours?|hrs\.?)\b(?:\s*[\)\]])?/i;
  const match = text.match(hoursRegex);
  if (!match) {
    return { remainingText: text.trim() };
  }

  const num = Number(match[1]);
  if (num < 1 || num > 30) {
    return { remainingText: text.trim() };
  }

  const formattedHours = `${num} Hrs.`;
  const remaining = (
    text.slice(0, match.index!) +
    ' ' +
    text.slice(match.index! + match[0].length)
  )
    .replace(/^[\s:.\-–—|]+/, '')
    .replace(/[\s\-–—|]+$/, '')
    .replace(/\s+/g, ' ')
    .trim();

  return {
    hours: formattedHours,
    remainingText: remaining,
  };
}

export interface UnitHeadingMatch {
  unitNumber: number;
  hours?: string;
  remainderTitleOrTopics: string;
}

/**
 * Strictly identifies an official Unit/Module heading line (Unit 1..4 / Unit I..IV / Module 1..4).
 * Does NOT match casual references like "mapped to Unit 1" in the middle of a sentence.
 */
export function matchUnitHeadingLine(line: string): UnitHeadingMatch | null {
  const cleaned = line
    .replace(/^[\s•*#|\-–—]+/, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned) return null;

  // Match start of line: UNIT - I, UNIT – 1, UNIT 01, MODULE - II, UNIT-III, etc.
  const headingRegex =
    /^(?:UNIT|MODULE)\s*(?:[-–—:.\s]+)?(0?[1-6]|I{1,3}|IV|VI?)\b(?:\s*[-–—:.)\]]\s*|\s+|$)(.*)$/i;
  const match = cleaned.match(headingRegex);
  if (!match) return null;

  const rawNumToken = match[1].toUpperCase().replace(/^0+/, '');
  const unitNumber = ROMAN_TO_NUMBER[rawNumToken] || Number(rawNumToken);
  if (!unitNumber || unitNumber < 1 || unitNumber > 4) {
    return null;
  }

  const afterHeading = (match[2] || '').trim();

  // Reject if this looks like a sentence talking about units rather than a heading
  if (/^(?:and|or|to|of|in|for|is|are|was|were|covers|includes)\s+(?:unit|module|\d)/i.test(afterHeading)) {
    return null;
  }

  const { hours, remainingText } = extractHoursFromText(afterHeading);

  return {
    unitNumber,
    hours,
    remainderTitleOrTopics: remainingText,
  };
}

/**
 * Checks whether a line marks the end of all Unit descriptions (e.g., Course Outcomes,
 * Textbooks, Reference Books, CO-PO Mapping Matrix, Web Links, Assessment, Laboratory, etc.).
 */
export function isPostUnitSectionBoundary(line: string): boolean {
  const trimmed = line.replace(/^[\s•*#|\-–—]+/, '').trim();
  if (!trimmed) return false;

  const boundaryPatterns: RegExp[] = [
    /^course\s+outcomes?\b/i,
    /^course\s+learning\s+outcomes?\b/i,
    /^at\s+the\s+end\s+of\s+the\s+course\b/i,
    /^after\s+completion\s+of\s+the\s+course\b/i,
    /^CO\s*[-–.]?\s*0?[1-6]\s*[:\-–.\s]/i,
    /^program\s+outcomes?\b/i,
    /^program\s+specific\s+outcomes?\b/i,
    /^CO\s*[-–/]\s*PO\b/i,
    /^CO_PO_MATRIX_/i,
    /^table\s*:\s*matrix\s+to\s+describe\s+the\s+mapping\b/i,
    /^mapping\s+of\s+course\s+outcomes?\b/i,
    /^articulation\s+matrix\b/i,
    /^text\s*books?\s*[:\-–]?$/i,
    /^text\s*books?\s*[:\-–]\s*\S+/i,
    /^reference\s*books?\s*[:\-–]?$/i,
    /^reference\s*books?\s*[:\-–]\s*\S+/i,
    /^references?\s*[:\-–]?$/i,
    /^suggested\s+(?:reading|books|learning)\b/i,
    /^web\s*(?:links?|resources?)(?:\s+and\s+video\s+lectures?)?\s*[:\-–]?/i,
    /^e\s*[-–]?\s*resources?\s*[:\-–]?/i,
    /^mooc\s+courses?\b/i,
    /^question\s+paper\s+pattern\b/i,
    /^scheme\s+of\s+(?:examination|evaluation|assessment)\b/i,
    /^cie\s+and\s+see\s+evaluation\b/i,
    /^assessment\s+details\b/i,
    /^activity\s+based\s+learning\b/i,
    /^list\s+of\s+experiments\b/i,
    /^practical\s+component\b/i,
  ];

  return boundaryPatterns.some((pat) => pat.test(trimmed));
}

/**
 * Joins wrapped lines of syllabus topics while preserving sentence/clause structure,
 * compound hyphenated words (e.g., Inside-Outside, n-gram, part-of-speech), and broken words.
 */
export function joinWrappedTopicLines(lines: string[]): string {
  const cleanedLines = lines
    .map((l) => stripInlineCollegeAndAdminNoise(l))
    .map((l) => l.replace(/\s+/g, ' ').trim())
    .filter((l) => l.length > 0);

  if (cleanedLines.length === 0) return '';

  let acc = '';
  for (const line of cleanedLines) {
    if (!acc) {
      acc = line;
      continue;
    }

    // Check if previous line ends with a hyphen attached to a word
    const hyphenMatch = acc.match(/([A-Za-z0-9]+)-$/);
    if (hyphenMatch) {
      const prefixWord = hyphenMatch[1].toLowerCase();
      const startsWithUpper = /^[A-Z]/.test(line);
      if (startsWithUpper || PRESERVE_HYPHEN_PREFIXES.has(prefixWord)) {
        // Keep the hyphen (e.g. "Inside-" + "Outside" -> "Inside-Outside", "n-" + "gram" -> "n-gram")
        acc = `${acc}${line}`;
      } else {
        // Broken word across line wrap (e.g. "Na-" + "tural" -> "Natural")
        acc = `${acc.slice(0, -1)}${line}`;
      }
    } else {
      acc = `${acc} ${line}`;
    }
  }

  return acc
    .replace(/\s+([,.;:])/g, '$1')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Given the raw lines collected for a single unit (including any remainder from its heading line),
 * extracts the unit's title, teaching hours, and topics without inventing or mixing content.
 */
function parseUnitBlockContent(
  unitNumber: number,
  headingHours: string | undefined,
  headingRemainder: string,
  bodyLines: string[],
  subjectCode: string,
  subjectName: string
): { title: string; hours?: string; topics: string } {
  let extractedHours = headingHours;
  const candidateLines: string[] = [];

  if (headingRemainder) {
    const { hours, remainingText } = extractHoursFromText(headingRemainder);
    if (!extractedHours && hours) extractedHours = hours;
    if (remainingText) candidateLines.push(remainingText);
  }

  for (const rawLine of bodyLines) {
    if (isNoiseOrHeaderLine(rawLine, subjectCode, subjectName)) {
      continue;
    }
    const cleanedLine = stripInlineCollegeAndAdminNoise(rawLine);
    if (!cleanedLine) continue;

    // Check if line is just a standalone teaching hours line like "10 Hrs." or "10 Hours"
    if (/^\(?\[?\d{1,2}\s*(?:teaching\s+|contact\s+)?(?:hours?|hrs\.?)\]?\)?\.?$/i.test(cleanedLine)) {
      if (!extractedHours) {
        const h = extractHoursFromText(cleanedLine);
        if (h.hours) extractedHours = h.hours;
      }
      continue;
    }

    // If we still don't have hours and this is the first content line starting or ending with "10 Hrs."
    if (!extractedHours && candidateLines.length <= 1) {
      const leadingOrTrailingHours = cleanedLine.match(
        /^(?:\(?(\d{1,2})\s*(?:hours?|hrs\.?)\)?[\s:.\-–—]+)(.+)$|^(.+?)(?:[\s\-–—]+|\s*\()(\d{1,2})\s*(?:hours?|hrs\.?)\)?\.?$/i
      );
      if (leadingOrTrailingHours) {
        const hrsNum = Number(leadingOrTrailingHours[1] || leadingOrTrailingHours[4]);
        const rest = (leadingOrTrailingHours[2] || leadingOrTrailingHours[3] || '').trim();
        if (hrsNum >= 1 && hrsNum <= 30) {
          extractedHours = `${hrsNum} Hrs.`;
          if (rest) candidateLines.push(rest);
          continue;
        }
      }
    }

    candidateLines.push(cleanedLine);
  }

  const cleanTopics: string[] = candidateLines
    .map((l) => l.replace(/\s+/g, ' ').trim())
    .filter((l) => l.length > 0 && !isNoiseOrHeaderLine(l, subjectCode, subjectName));

  if (cleanTopics.length === 0) {
    return {
      title: '',
      hours: extractedHours,
      topics: '',
    };
  }

  const fullText = joinWrappedTopicLines(cleanTopics);

  // Case 1: First line is a short standalone title (no colon or period, followed by topic lines)
  if (cleanTopics.length >= 2) {
    const firstLine = cleanTopics[0];
    if (
      firstLine.length <= 95 &&
      !firstLine.includes(':') &&
      !firstLine.includes('.') &&
      !firstLine.includes(';')
    ) {
      const title = firstLine.replace(/[:\-–]+$/, '').trim();
      const topicsBody = joinWrappedTopicLines(cleanTopics.slice(1));
      return {
        title: title || `Unit ${unitNumber}`,
        hours: extractedHours,
        topics: topicsBody,
      };
    }
  }

  // Case 2: Text starts with "<Unit/Section Title>: <Topics...>" (e.g., "Introduction to NLP: Empirical Laws, Text Processing...")
  const colonIndex = fullText.indexOf(':');
  if (colonIndex > 2 && colonIndex <= 95) {
    const potentialTitle = fullText.slice(0, colonIndex).trim();
    const afterColon = fullText.slice(colonIndex + 1).trim();
    if (!potentialTitle.includes('.') && !potentialTitle.includes(';') && afterColon.length > 0) {
      return {
        title: potentialTitle,
        hours: extractedHours,
        topics: afterColon,
      };
    }
  }

  // Case 3: Single line or paragraph without a colon prefix
  const firstPeriodIdx = fullText.indexOf('.');
  if (firstPeriodIdx > 3 && firstPeriodIdx <= 80 && fullText.length > firstPeriodIdx + 5) {
    const potentialTitle = fullText.slice(0, firstPeriodIdx).trim();
    const afterPeriod = fullText.slice(firstPeriodIdx + 1).trim();
    if (potentialTitle.split(',').length <= 2) {
      return {
        title: potentialTitle,
        hours: extractedHours,
        topics: afterPeriod,
      };
    }
  }

  return {
    title:
      cleanTopics[0].length <= 90
        ? cleanTopics[0].replace(/[:.\-–]+$/, '').trim()
        : `Unit ${unitNumber}`,
    hours: extractedHours,
    topics: cleanTopics.length > 1 ? joinWrappedTopicLines(cleanTopics.slice(1)) : fullText,
  };
}

interface ParsedCoPoMatrixData {
  coToPos: Map<string, string[]>;
  poSummaries: Map<string, string[]>;
}

/**
 * Extracts CO-PO / PSO correlation mappings from structured CO_PO_MATRIX_ROW lines
 * or plain-text matrix tables.
 */
function extractCoPoMatrixFromLines(lines: string[]): ParsedCoPoMatrixData {
  const coToPos = new Map<string, string[]>();
  const poSummaries = new Map<string, string[]>();

  // 1. Parse coordinate-reconstructed CO_PO_MATRIX_ROW lines
  for (const rawLine of lines) {
    const match = rawLine.match(/^CO_PO_MATRIX_ROW\s+(CO\d+)\s*:\s*(.+)$/i);
    if (!match) continue;
    const coCode = match[1].toUpperCase();
    const cellsPart = match[2];
    const cellPairs = cellsPart.split('|').map((s) => s.trim());

    const mappedForCo: string[] = [];
    for (const pair of cellPairs) {
      const eqIdx = pair.indexOf('=');
      if (eqIdx < 0) continue;
      const colCode = pair.slice(0, eqIdx).trim().toUpperCase();
      const val = pair.slice(eqIdx + 1).trim();
      if (!val || /^[-–—0]+$/.test(val)) continue;

      // Has positive correlation level (1, 2, 3, etc.)
      if (/^[123HMLS]\b/i.test(val) || /\b[123]\b/.test(val)) {
        if (!mappedForCo.includes(colCode)) {
          mappedForCo.push(colCode);
        }
        const list = poSummaries.get(colCode) || [];
        list.push(`${coCode}: ${val}`);
        poSummaries.set(colCode, list);
      }
    }

    if (mappedForCo.length > 0) {
      coToPos.set(coCode, mappedForCo);
    }
  }

  if (coToPos.size > 0) {
    return { coToPos, poSummaries };
  }

  // 2. Fallback for plain-text CO-PO tables (e.g. from DOCX or plain text)
  let headerCols: string[] = [];
  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || line.startsWith('CO_PO_MATRIX_')) continue;

    const poHeaders = Array.from(line.matchAll(/\b(PO\s*0?\d{1,2}|PSO\s*0?\d)\b/gi)).map((m) =>
      m[1].replace(/\s+/g, '').toUpperCase()
    );
    if (poHeaders.length >= 4) {
      headerCols = poHeaders;
      continue;
    }

    if (headerCols.length >= 4) {
      const rowMatch = line.match(/^(?:CO\s*[-–.]?\s*0?([1-6])|0?([1-6])\.?)\s+([\d\s\-–—.|,()WKa-zA-Z]+)$/i);
      if (rowMatch) {
        const coNum = Number(rowMatch[1] || rowMatch[2]);
        const coCode = `CO${coNum}`;
        const rest = rowMatch[3].trim();
        // Split tokens that are either numbers (possibly with WK) or dashes
        const tokens = rest
          .replace(/\(WK[^)]*\)/gi, '')
          .trim()
          .split(/\s+/)
          .filter(Boolean);
        if (tokens.length >= 3 && tokens.length <= headerCols.length + 2) {
          const mappedForCo: string[] = [];
          for (let c = 0; c < Math.min(tokens.length, headerCols.length); c++) {
            const tok = tokens[c];
            const colCode = headerCols[c];
            if (/^[123]$/.test(tok)) {
              if (!mappedForCo.includes(colCode)) {
                mappedForCo.push(colCode);
              }
              const list = poSummaries.get(colCode) || [];
              list.push(`${coCode}: ${tok}`);
              poSummaries.set(colCode, list);
            }
          }
          if (mappedForCo.length > 0) {
            coToPos.set(coCode, mappedForCo);
          }
        }
      }
    }
  }

  return { coToPos, poSummaries };
}

/**
 * Extracts official Course Outcomes (CO1, CO2, ...) separately from unit descriptions.
 * Supports both explicit "CO1: ..." lines and numbered "1. ..." lines inside a "Course Outcomes:" section.
 * Assigns mappedUnits ONLY when the CO text explicitly mentions a unit/module (never assumed).
 */
export function extractCourseOutcomesFromLines(lines: string[]): CourseOutcomeItem[] {
  const coMap = new Map<string, CourseOutcomeItem>();
  let currentCO: CourseOutcomeItem | null = null;
  let inCOSection = false;

  const flushCurrentCO = () => {
    if (currentCO && currentCO.description.trim().length >= 5) {
      const cleanedDesc = stripInlineCollegeAndAdminNoise(currentCO.description)
        .replace(/^[:\-–—.|]+\s*/, '')
        .replace(/\s+/g, ' ')
        .trim();
      if (cleanedDesc.length >= 5 && !/^[\d\s\-–.|]+$/.test(cleanedDesc)) {
        coMap.set(currentCO.code, {
          ...currentCO,
          description: cleanedDesc,
        });
      }
    }
    currentCO = null;
  };

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].replace(/^[\s•*#|]+/, '').trim();
    if (!line) continue;

    // Detect start of Course Outcomes section
    if (
      /^(?:course\s+outcomes?|course\s+learning\s+outcomes?)(?:\s*\(\s*cos?\s*\))?\s*[:\-–]?$/i.test(
        line
      ) ||
      /^after\s+completion\s+of\s+the\s+course\s*,?\s*students\s+will\s+be\s+able\s+to\s*[:\-–]?$/i.test(
        line
      ) ||
      /^at\s+the\s+end\s+of\s+the\s+course\s*,?\s*(?:the\s+)?students?\s+will\s+be\s+able\s+to\s*[:\-–]?$/i.test(
        line
      )
    ) {
      flushCurrentCO();
      inCOSection = true;
      continue;
    }

    // Stop CO section if a Unit heading or another major section begins
    if (
      matchUnitHeadingLine(line) !== null ||
      /^(?:text\s*books?|reference\s*books?|references?|program\s+outcomes?|program\s+specific\s+outcomes?|co\s*[-–/]\s*po|co_po_matrix_|table\s*:\s*matrix|articulation\s+matrix|scheme\s+of|question\s+paper\s+pattern|web\s*links?)\b/i.test(
        line
      )
    ) {
      flushCurrentCO();
      inCOSection = false;
      continue;
    }

    // Skip introductory prompt line inside CO section
    if (
      inCOSection &&
      /^(?:after\s+completion\s+of\s+the\s+course|at\s+the\s+end\s+of\s+the\s+course|on\s+completion\s+of\s+the\s+course)/i.test(
        line
      )
    ) {
      continue;
    }

    // 1. Explicit CO line: "CO1: Understand...", "CO 1 - Apply...", "CO-01: ..."
    const explicitCoMatch = line.match(
      /^(?:course\s*outcome\s*)?CO\s*[-–.]?\s*0?([1-9]\d?)\b(?:\s*[:\-–.)|]\s*|\s+)(.*)$/i
    );

    // 2. Numbered outcome inside Course Outcomes section: "1. Understand...", "2. Apply...", "(1) ..."
    const numberedCoMatch = inCOSection
      ? line.match(/^(?:\(?0?([1-9])\)|0?([1-9])[.)])\s+([A-Za-z].*)$/)
      : null;

    if (explicitCoMatch || numberedCoMatch) {
      const coNum = explicitCoMatch
        ? Number(explicitCoMatch[1])
        : Number(numberedCoMatch![1] || numberedCoMatch![2]);
      const remainder = (
        explicitCoMatch ? explicitCoMatch[2] : numberedCoMatch![3]
      ).trim();

      // Ignore CO-PO matrix rows that only contain numbers/dashes (e.g. "CO1  3  2  1  -  2")
      if (/^[\d\s\-–—.|,()WKa-zA-Z]{1,40}$/.test(remainder) && !/[a-z]{4,}/i.test(remainder)) {
        flushCurrentCO();
        continue;
      }

      flushCurrentCO();
      inCOSection = true;
      const coCode = `CO${coNum}`;

      // Extract explicit Unit mapping ONLY if stated in the text (never assume CO1 -> Unit 1)
      const mappedUnits: number[] = [];
      const unitMentions = remainder.matchAll(/\b(?:unit|module)\s*[-–]?\s*(0?[1-4]|I{1,3}|IV)\b/gi);
      for (const um of unitMentions) {
        const token = um[1].toUpperCase().replace(/^0+/, '');
        const uNum = ROMAN_TO_NUMBER[token] || Number(token);
        if (uNum >= 1 && uNum <= 4 && !mappedUnits.includes(uNum)) {
          mappedUnits.push(uNum);
        }
      }

      // Extract explicit inline PO mentions if present
      const mappedPOs: string[] = [];
      const poMentions = remainder.matchAll(/\b(PO\s*0?\d{1,2}|PSO\s*0?\d)\b/gi);
      for (const pm of poMentions) {
        const pCode = pm[1].replace(/\s+/g, '').toUpperCase();
        if (!mappedPOs.includes(pCode)) {
          mappedPOs.push(pCode);
        }
      }

      currentCO = {
        code: coCode,
        description: remainder,
        mappedUnits,
        ...(mappedPOs.length > 0 ? { mappedPOs } : {}),
      };
      continue;
    }

    if (currentCO && inCOSection) {
      if (!isNoiseOrHeaderLine(line)) {
        currentCO.description = joinWrappedTopicLines([currentCO.description, line]);
      }
    }
  }

  flushCurrentCO();

  // Attach CO-PO / PSO matrix mappings if a mapping matrix exists in the document
  const { coToPos } = extractCoPoMatrixFromLines(lines);
  for (const [coCode, mappedPOs] of coToPos.entries()) {
    const existing = coMap.get(coCode);
    if (existing) {
      const combinedPOs = Array.from(new Set([...(existing.mappedPOs || []), ...mappedPOs]));
      coMap.set(coCode, {
        ...existing,
        mappedPOs: combinedPOs,
      });
    }
  }

  return Array.from(coMap.values()).sort((a, b) =>
    a.code.localeCompare(b.code, undefined, { numeric: true })
  );
}

/**
 * Extracts Program Outcomes (POs / PSOs) when actual PO descriptions or CO-PO mapping matrices
 * are present in the document.
 */
export function extractProgramOutcomesFromLines(lines: string[]): ProgramOutcomeItem[] {
  const poMap = new Map<string, ProgramOutcomeItem>();

  // 1. Check for explicit PO1 / PSO1 descriptions
  for (const rawLine of lines) {
    const line = rawLine.replace(/^[\s•*#|]+/, '').trim();
    if (!line || line.startsWith('CO_PO_MATRIX_')) continue;

    const poMatch = line.match(
      /^(PO\s*0?\d{1,2}|PSO\s*0?\d)\b(?:\s*[:\-–.)|]\s*|\s+)(.*)$/i
    );
    if (poMatch) {
      const code = poMatch[1].replace(/\s+/g, '').toUpperCase();
      const desc = poMatch[2].trim();
      if (desc && !/^[\d\s\-–.|]+$/.test(desc) && !/^PO\d/i.test(desc)) {
        poMap.set(code, { code, description: desc });
      }
    }
  }

  // 2. Include PO / PSO correlations from the CO-PO matrix table
  const { poSummaries } = extractCoPoMatrixFromLines(lines);
  for (const [colCode, summaries] of poSummaries.entries()) {
    const existing = poMap.get(colCode);
    const matrixSummary = summaries.join(', ');
    if (existing) {
      poMap.set(colCode, {
        code: colCode,
        description: existing.description
          ? `${existing.description} (${matrixSummary})`
          : matrixSummary,
      });
    } else if (summaries.length > 0) {
      poMap.set(colCode, {
        code: colCode,
        description: matrixSummary,
      });
    }
  }

  return Array.from(poMap.values()).sort((a, b) => {
    const aIsPso = a.code.startsWith('PSO');
    const bIsPso = b.code.startsWith('PSO');
    if (aIsPso !== bIsPso) return aIsPso ? 1 : -1;
    return a.code.localeCompare(b.code, undefined, { numeric: true });
  });
}

/**
 * Parses raw text extracted from a syllabus document into structured Units (1-4),
 * Course Outcomes (COs), Program Outcomes (POs), and extraction diagnostics.
 * Never invents or duplicates units, never puts college headers in units, and never guesses CO-to-unit links.
 */
export function parseStructuredSyllabusFromText(
  rawText: string,
  subjectCode: string = '',
  subjectName: string = ''
): SyllabusExtractionResult {
  const normalizedText = (rawText || '')
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .replace(/\u00A0/g, ' ');

  const rawLines = normalizedText
    .split('\n')
    .map((l) => l.replace(/\s+/g, ' ').trim())
    .filter((l) => l.length > 0);

  if (rawLines.length === 0) {
    return {
      subjectCode,
      subjectName,
      units: [],
      courseOutcomes: [],
      programOutcomes: [],
      diagnostics: {
        foundUnits: [],
        missingUnits: [1, 2, 3, 4],
        extractedCOCount: 0,
        extractedPOCount: 0,
        warnings: [
          'Could not extract readable text from this file. If this is a scanned image PDF, please review or enter the unit details below.',
        ],
        isScannedOrEmptyText: true,
        isComplete: false,
      },
    };
  }

  // Locate Unit 1..4 headings and collect lines strictly between unit boundaries
  interface RawUnitBucket {
    unitNumber: number;
    hours?: string;
    headingRemainder: string;
    bodyLines: string[];
  }

  const unitBuckets = new Map<number, RawUnitBucket>();
  let activeUnit: RawUnitBucket | null = null;

  for (let i = 0; i < rawLines.length; i++) {
    const line = rawLines[i];

    // Check if this line is a Unit heading (UNIT I, UNIT-1, MODULE 1, etc.)
    const headingMatch = matchUnitHeadingLine(line);
    if (headingMatch) {
      const existing = unitBuckets.get(headingMatch.unitNumber);
      // Only start a new bucket if we haven't already extracted substantial content for this unit
      // (ignores Table-of-Contents lines if the real unit appears later)
      if (!existing || existing.bodyLines.join(' ').length < 25) {
        activeUnit = {
          unitNumber: headingMatch.unitNumber,
          hours: headingMatch.hours,
          headingRemainder: headingMatch.remainderTitleOrTopics,
          bodyLines: [],
        };
        unitBuckets.set(headingMatch.unitNumber, activeUnit);
      } else {
        activeUnit = null;
      }
      continue;
    }

    // If we are inside an active unit, check if we hit a post-unit boundary (COs, Textbooks, etc.)
    if (activeUnit) {
      if (isPostUnitSectionBoundary(line)) {
        activeUnit = null;
        continue;
      }
      activeUnit.bodyLines.push(line);
    }
  }

  // Parse each detected unit bucket into { unitNumber, title, hours, topics }
  const extractedUnits: SyllabusUnitItem[] = [];
  for (const uNum of [1, 2, 3, 4]) {
    const bucket = unitBuckets.get(uNum);
    if (!bucket) continue;

    const parsed = parseUnitBlockContent(
      uNum,
      bucket.hours,
      bucket.headingRemainder,
      bucket.bodyLines,
      subjectCode,
      subjectName
    );

    if (parsed.title || parsed.topics) {
      extractedUnits.push({
        unitNumber: uNum,
        title: parsed.title || `Unit ${uNum}`,
        ...(parsed.hours ? { hours: parsed.hours } : {}),
        topics: parsed.topics,
      });
    }
  }

  const courseOutcomes = extractCourseOutcomesFromLines(rawLines);
  const programOutcomes = extractProgramOutcomesFromLines(rawLines);

  const foundUnits = extractedUnits.map((u) => u.unitNumber);
  const missingUnits = [1, 2, 3, 4].filter((n) => !foundUnits.includes(n));
  const warnings: string[] = [];

  if (extractedUnits.length === 0) {
    warnings.push(
      'No Unit headings (e.g., UNIT I, UNIT 1, MODULE 1) were detected in the uploaded file. Please verify the document or enter the units manually.'
    );
  } else if (missingUnits.length > 0) {
    warnings.push(
      `Unit ${missingUnits.join(', Unit ')} could not be found in the uploaded file and was left empty for your review.`
    );
  }

  for (const u of extractedUnits) {
    if (!u.topics || u.topics.trim().length < 10) {
      warnings.push(`Unit ${u.unitNumber} has very short or missing topic text. Please review it before saving.`);
    }
  }

  if (courseOutcomes.length === 0) {
    warnings.push(
      'Course Outcomes (COs) were not found in the document. Please enter or verify them below before saving.'
    );
  } else {
    const anyUnitMapped = courseOutcomes.some(
      (c) => Array.isArray(c.mappedUnits) && c.mappedUnits.length > 0
    );
    if (!anyUnitMapped) {
      warnings.push(
        'Note: The syllabus PDF does not explicitly specify CO-to-Unit mappings. Please confirm or select the Unit for each CO below if needed.'
      );
    }
  }

  return {
    subjectCode,
    subjectName,
    units: extractedUnits,
    courseOutcomes,
    programOutcomes,
    diagnostics: {
      foundUnits,
      missingUnits,
      extractedCOCount: courseOutcomes.length,
      extractedPOCount: programOutcomes.length,
      warnings,
      isScannedOrEmptyText: false,
      isComplete: missingUnits.length === 0 && courseOutcomes.length > 0,
    },
  };
}

/**
 * Detects a CO-PO / PSO correlation matrix on a PDF page using item (x, y) coordinates,
 * reconstructs structured CO_PO_MATRIX_ROW lines, and returns the set of consumed items.
 */
function reconstructCoPoTableFromPageItems(items: PositionedPdfItem[]): {
  matrixLines: string[];
  consumedSet: Set<PositionedPdfItem>;
} {
  const consumedSet = new Set<PositionedPdfItem>();
  const matrixLines: string[] = [];

  // Find PO/PSO header items (PO1..PO12, PSO1..PSO4)
  const headerCandidates = items.filter((it) =>
    /^(?:PO\s*0?\d{1,2}|PSO\s*0?\d)$/i.test(it.str.trim())
  );
  if (headerCandidates.length < 4) {
    return { matrixLines, consumedSet };
  }

  // Find the Y cluster with the most PO/PSO header items
  let bestCluster: PositionedPdfItem[] = [];
  for (const cand of headerCandidates) {
    const cluster = headerCandidates.filter((other) => Math.abs(other.y - cand.y) <= 8);
    if (cluster.length > bestCluster.length) {
      bestCluster = cluster;
    }
  }

  if (bestCluster.length < 4) {
    return { matrixLines, consumedSet };
  }

  const headerY =
    bestCluster.reduce((sum, it) => sum + it.y, 0) / bestCluster.length;

  // Sort header columns left-to-right and deduplicate by code
  const sortedCols = [...bestCluster].sort((a, b) => a.x - b.x);
  const columns: Array<{ code: string; xCenter: number; xMin: number }> = [];
  const seenCodes = new Set<string>();
  for (const colItem of sortedCols) {
    const code = colItem.str.trim().replace(/\s+/g, '').toUpperCase();
    if (!seenCodes.has(code)) {
      seenCodes.add(code);
      columns.push({
        code,
        xCenter: colItem.x + (colItem.width || 16) / 2,
        xMin: colItem.x,
      });
    }
  }

  if (columns.length < 4) {
    return { matrixLines, consumedSet };
  }

  const firstColX = columns[0].xMin - 12;

  // Find CO row labels in the leftmost column below the header (e.g. "1", "2", "3.", "4" or "CO1".."CO6")
  const coRowAnchors = items
    .filter((it) => {
      if (it.y >= headerY - 6) return false;
      if (it.x >= firstColX) return false;
      const t = it.str.trim();
      return /^(?:CO\s*[-–.]?\s*)?0?([1-6])\.?$/i.test(t);
    })
    .sort((a, b) => b.y - a.y);

  if (coRowAnchors.length === 0) {
    return { matrixLines, consumedSet };
  }

  // Deduplicate row anchors that are at the same Y height
  const uniqueAnchors: Array<{ coCode: string; y: number; item: PositionedPdfItem }> = [];
  for (const anc of coRowAnchors) {
    const match = anc.str.trim().match(/^(?:CO\s*[-–.]?\s*)?0?([1-6])\.?$/i);
    if (!match) continue;
    const coCode = `CO${match[1]}`;
    if (
      uniqueAnchors.length === 0 ||
      Math.abs(uniqueAnchors[uniqueAnchors.length - 1].y - anc.y) > 10
    ) {
      uniqueAnchors.push({ coCode, y: anc.y, item: anc });
    }
  }

  if (uniqueAnchors.length === 0) {
    return { matrixLines, consumedSet };
  }

  // Estimate vertical spacing between rows
  const avgRowGap =
    uniqueAnchors.length >= 2
      ? Math.abs(uniqueAnchors[0].y - uniqueAnchors[uniqueAnchors.length - 1].y) /
        (uniqueAnchors.length - 1)
      : 36;

  const tableTopY = headerY + 20;
  const tableBottomY = uniqueAnchors[uniqueAnchors.length - 1].y - avgRowGap * 0.65;

  // Mark all items inside the vertical range of the CO-PO matrix as consumed
  for (const it of items) {
    if (it.y <= tableTopY && it.y >= tableBottomY) {
      consumedSet.add(it);
    }
  }

  matrixLines.push(`CO_PO_MATRIX_HEADER: ${columns.map((c) => c.code).join(' | ')}`);

  // Reconstruct each CO row by matching cell items to their nearest column X-center
  for (let r = 0; r < uniqueAnchors.length; r++) {
    const rowAnchor = uniqueAnchors[r];
    const rowTopY =
      r === 0
        ? headerY - 6
        : (uniqueAnchors[r - 1].y + rowAnchor.y) / 2;
    const rowBotY =
      r < uniqueAnchors.length - 1
        ? (rowAnchor.y + uniqueAnchors[r + 1].y) / 2
        : tableBottomY;

    const rowCellItems = items.filter(
      (it) =>
        it.y <= rowTopY &&
        it.y >= rowBotY &&
        it.x >= firstColX &&
        it !== rowAnchor.item
    );

    const colBuckets = new Map<string, PositionedPdfItem[]>();
    for (const col of columns) {
      colBuckets.set(col.code, []);
    }

    for (const cellItem of rowCellItems) {
      const itemCenter = cellItem.x + (cellItem.width || 8) / 2;
      let nearestCol = columns[0];
      let minDist = Math.abs(itemCenter - nearestCol.xCenter);
      for (let c = 1; c < columns.length; c++) {
        const dist = Math.abs(itemCenter - columns[c].xCenter);
        if (dist < minDist) {
          minDist = dist;
          nearestCol = columns[c];
        }
      }
      if (minDist <= 28) {
        colBuckets.get(nearestCol.code)!.push(cellItem);
      }
    }

    const formattedCells: string[] = [];
    for (const col of columns) {
      const bucket = colBuckets.get(col.code) || [];
      bucket.sort((a, b) => {
        if (Math.abs(b.y - a.y) > 3.5) return b.y - a.y;
        return a.x - b.x;
      });
      const cellStr = bucket
        .map((b) => b.str.trim())
        .filter(Boolean)
        .join(' ')
        .replace(/\s+/g, ' ')
        .trim();
      formattedCells.push(`${col.code}=${cellStr || '–'}`);
    }

    matrixLines.push(`CO_PO_MATRIX_ROW ${rowAnchor.coCode}: ${formattedCells.join(' | ')}`);
  }

  return { matrixLines, consumedSet };
}

/**
 * Reconstructs visual lines from a single page's PDF.js text items using transitive Y-sorting
 * and coordinate-aware CO-PO table reconstruction.
 */
export function reconstructLinesFromPdfItems(rawItems: any[]): string[] {
  const positioned: PositionedPdfItem[] = [];

  for (const item of rawItems) {
    if (typeof item.str !== 'string') continue;
    const str = item.str;
    if (!str) continue;

    const tx = Array.isArray(item.transform) ? item.transform : [1, 0, 0, 1, 0, 0];
    const x = Number(tx[4]) || 0;
    const y = Number(tx[5]) || 0;
    const width = Number(item.width) || str.length * 4.5;
    const height = Number(item.height) || Math.abs(Number(tx[3])) || 10;

    positioned.push({
      str,
      x,
      y,
      width,
      height,
      hasEOL: Boolean(item.hasEOL),
    });
  }

  if (positioned.length === 0) return [];

  // 1. Reconstruct any coordinate CO-PO / PSO table on this page first
  const { matrixLines, consumedSet } = reconstructCoPoTableFromPageItems(positioned);
  const remaining = positioned.filter((it) => !consumedSet.has(it));

  // 2. Sort remaining items strictly by Y descending (transitive!)
  remaining.sort((a, b) => b.y - a.y);

  // 3. Group items into horizontal rows (within 3.5pt of row's anchor Y)
  const rows: PositionedPdfItem[][] = [];
  let currentRow: PositionedPdfItem[] = [];
  let currentRowY: number | null = null;

  for (const item of remaining) {
    if (currentRowY === null || Math.abs(item.y - currentRowY) <= 3.5) {
      currentRow.push(item);
      if (currentRowY === null && item.str.trim()) {
        currentRowY = item.y;
      }
    } else {
      if (currentRow.length > 0) rows.push(currentRow);
      currentRow = [item];
      currentRowY = item.str.trim() ? item.y : null;
    }
  }
  if (currentRow.length > 0) rows.push(currentRow);

  // 4. Sort each row strictly left-to-right by X ascending and join segments
  const lines: string[] = [];
  for (const row of rows) {
    row.sort((a, b) => a.x - b.x);
    let line = '';
    let prevEndX: number | null = null;

    for (const seg of row) {
      if (!seg.str) continue;
      if (prevEndX !== null) {
        const gap = seg.x - prevEndX;
        if (
          gap > 2.5 &&
          !line.endsWith(' ') &&
          !line.endsWith('-') &&
          !seg.str.startsWith(' ') &&
          !seg.str.startsWith('-') &&
          !seg.str.startsWith(':') &&
          !seg.str.startsWith(',') &&
          !seg.str.startsWith('.')
        ) {
          line += ' ';
        }
      }
      line += seg.str;
      prevEndX = seg.x + seg.width;
    }

    const cleaned = line.replace(/\s+/g, ' ').trim();
    if (cleaned) {
      lines.push(cleaned);
    }
  }

  return [...lines, ...matrixLines];
}

/**
 * Reconstructs lines across all pages of a PDF while automatically stripping
 * repeating top-of-page headers and bottom-of-page footers on pages 2..N so
 * page headers never split or pollute a Unit that spans across a page break.
 */
export function reconstructLinesFromPdfPages(pagesRawItems: any[][]): string[] {
  const perPageLines = pagesRawItems.map((items) => reconstructLinesFromPdfItems(items));
  if (perPageLines.length <= 1) {
    return perPageLines[0] || [];
  }

  // Collect normalized top-of-page header lines from Page 1 (up to first 6 lines before Course Code / Unit / CO)
  const page1HeaderSet = new Set<string>();
  const page1 = perPageLines[0] || [];
  for (let i = 0; i < Math.min(6, page1.length); i++) {
    const l = page1[i].trim();
    if (
      matchUnitHeadingLine(l) ||
      /^(?:course\s+outcomes?|professional\s+competency|course\s+objectives?)/i.test(l)
    ) {
      break;
    }
    page1HeaderSet.add(l.toLowerCase().replace(/\s+/g, ' '));
  }

  // Collect normalized bottom-of-page footer lines from Page 1
  const page1FooterSet = new Set<string>();
  if (page1.length > 4) {
    const lastLine = page1[page1.length - 1].trim().toLowerCase().replace(/\s+/g, ' ');
    if (lastLine.length < 80 && !lastLine.endsWith('.') && !lastLine.endsWith(',')) {
      page1FooterSet.add(lastLine);
    }
  }

  const combinedLines: string[] = [...page1];

  for (let p = 1; p < perPageLines.length; p++) {
    const pLines = perPageLines[p];
    let headerZoneActive = true;

    for (let i = 0; i < pLines.length; i++) {
      const line = pLines[i].trim();
      const norm = line.toLowerCase().replace(/\s+/g, ' ');

      // Strip repeating top-of-page header lines at the start of page 2+
      if (headerZoneActive && i < 6) {
        if (page1HeaderSet.has(norm) || isNoiseOrHeaderLine(line)) {
          continue;
        } else {
          headerZoneActive = false;
        }
      }

      // Strip repeating bottom-of-page footer lines at the very end of page 2+
      if (i === pLines.length - 1 && page1FooterSet.has(norm)) {
        continue;
      }

      combinedLines.push(line);
    }
  }

  return combinedLines;
}

/**
 * Extracts text from a PDF ArrayBuffer across all pages using pdfjs-dist.
 */
async function extractTextFromPdfBuffer(buffer: ArrayBuffer): Promise<string> {
  try {
    const pdfjsLib = await import('pdfjs-dist');
    if (typeof window !== 'undefined' && !pdfjsLib.GlobalWorkerOptions.workerSrc) {
      const workerMod = await import('pdfjs-dist/build/pdf.worker.min.mjs?url');
      pdfjsLib.GlobalWorkerOptions.workerSrc = workerMod.default || (workerMod as unknown as string);
    }

    const loadingTask = pdfjsLib.getDocument({
      data: new Uint8Array(buffer),
      useSystemFonts: true,
      disableFontFace: true,
    });
    const pdfDoc = await loadingTask.promise;
    const pagesRawItems: any[][] = [];

    for (let pageNum = 1; pageNum <= pdfDoc.numPages; pageNum++) {
      const page = await pdfDoc.getPage(pageNum);
      const textContent = await page.getTextContent();
      pagesRawItems.push(textContent.items as any[]);
    }

    const allLines = reconstructLinesFromPdfPages(pagesRawItems);
    const joined = allLines.join('\n').trim();
    if (joined.length > 20) {
      return joined;
    }
  } catch (err) {
    console.warn('Client PDF.js extraction notice (will try server PDF extractor):', err);
  }

  return '';
}

/**
 * Extracts text from a Word (.docx) file by decompressing word/document.xml
 * and preserving paragraph and table-row line breaks.
 */
async function extractTextFromDocxBuffer(buffer: ArrayBuffer): Promise<string> {
  const bytes = new Uint8Array(buffer);
  const decoder = new TextDecoder('utf-8', { fatal: false });

  try {
    let offset = 0;
    while (offset + 30 < bytes.length) {
      if (
        bytes[offset] === 0x50 &&
        bytes[offset + 1] === 0x4b &&
        bytes[offset + 2] === 0x03 &&
        bytes[offset + 3] === 0x04
      ) {
        const compressionMethod = bytes[offset + 8] | (bytes[offset + 9] << 8);
        const compressedSize =
          bytes[offset + 18] |
          (bytes[offset + 19] << 8) |
          (bytes[offset + 20] << 16) |
          (bytes[offset + 21] << 24);
        const fileNameLength = bytes[offset + 26] | (bytes[offset + 27] << 8);
        const extraFieldLength = bytes[offset + 28] | (bytes[offset + 29] << 8);

        const nameBytes = bytes.slice(offset + 30, offset + 30 + fileNameLength);
        const entryName = decoder.decode(nameBytes);
        const dataStart = offset + 30 + fileNameLength + extraFieldLength;

        if (entryName === 'word/document.xml' && compressedSize > 0) {
          const compressed = bytes.slice(dataStart, dataStart + compressedSize);
          let xmlText = '';

          if (compressionMethod === 0) {
            xmlText = decoder.decode(compressed);
          } else if (compressionMethod === 8 && typeof DecompressionStream !== 'undefined') {
            const ds = new DecompressionStream('deflate-raw');
            const writer = ds.writable.getWriter();
            writer.write(compressed as unknown as BufferSource);
            writer.close();
            const decompressedBuf = await new Response(ds.readable).arrayBuffer();
            xmlText = decoder.decode(decompressedBuf);
          }

          if (xmlText) {
            return xmlText
              .replace(/<\/w:p>/g, '\n')
              .replace(/<\/w:tr>/g, '\n')
              .replace(/<\/w:tc>/g, ' ')
              .replace(/<w:br[^>]*\/>/g, '\n')
              .replace(/<[^>]+>/g, '')
              .replace(/&amp;/g, '&')
              .replace(/&lt;/g, '<')
              .replace(/&gt;/g, '>')
              .replace(/&quot;/g, '"')
              .replace(/&apos;/g, "'");
          }
        }

        offset = dataStart + Math.max(compressedSize, 1);
      } else {
        offset++;
      }
    }
  } catch (err) {
    console.warn('DOCX XML decompression fallback:', err);
  }

  return extractReadableStringsFromBinary(bytes);
}

/**
 * Fallback string extractor for legacy binary documents (.doc)
 */
function extractReadableStringsFromBinary(bytes: Uint8Array): string {
  const decoder = new TextDecoder('latin1');
  const raw = decoder.decode(bytes);
  const chunks: string[] = [];

  const parenMatches = raw.match(/\(([^()]{3,300})\)/g);
  if (parenMatches && parenMatches.length > 5) {
    for (const m of parenMatches) {
      const inner = m
        .slice(1, -1)
        .replace(/\\n/g, '\n')
        .replace(/\\r/g, ' ')
        .replace(/\\[()\\]/g, (ch) => ch.slice(1));
      if (/[a-zA-Z]{3,}/.test(inner)) {
        chunks.push(inner);
      }
    }
  }

  if (chunks.join(' ').length > 80) {
    return chunks.join(' ');
  }

  const readableRuns = raw.match(/[A-Za-z0-9][A-Za-z0-9\s.,;:'"?!()\-–—/&\n]{12,}/g);
  return readableRuns ? readableRuns.join('\n') : '';
}

/**
 * Extracts text from a File or Blob (supports PDF, DOCX, DOC, TXT)
 */
export async function extractTextFromBlob(blob: Blob, fileName: string = ''): Promise<string> {
  const lower = (fileName || '').toLowerCase();
  const mime = (blob.type || '').toLowerCase();

  if (mime === 'text/plain' || lower.endsWith('.txt')) {
    return await blob.text();
  }

  const buffer = await blob.arrayBuffer();

  if (mime === 'application/pdf' || lower.endsWith('.pdf')) {
    return await extractTextFromPdfBuffer(buffer);
  }

  if (
    mime.includes('officedocument.wordprocessingml') ||
    lower.endsWith('.docx')
  ) {
    return await extractTextFromDocxBuffer(buffer);
  }

  return extractReadableStringsFromBinary(new Uint8Array(buffer));
}

function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  const chunkSize = 8192;
  let binary = '';
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...slice);
  }
  return btoa(binary);
}

const syllabusExtractionCache = new Map<string, SyllabusExtractionResult>();
const inFlightSyllabusExtractions = new Map<string, Promise<SyllabusExtractionResult>>();

/**
 * Extracts structured syllabus units, hours, topics, COs, POs, and diagnostics from
 * either a live `File` or an already-uploaded syllabus `fileUrl` (`edugenix-doc://...` or HTTP URL).
 * Uses deterministic PDF.js coordinate & table extraction locally and on the server,
 * with OCR fallback for scanned PDFs.
 */
export async function extractStructuredSyllabusFromSource(options: {
  file?: File | null;
  fileUrl?: string;
  fileName?: string;
  subjectCode?: string;
  subjectName?: string;
}): Promise<SyllabusExtractionResult> {
  const {
    file,
    fileUrl,
    fileName = '',
    subjectCode = '',
    subjectName = '',
  } = options;

  const sourceIdentity = file
    ? `file:${file.name}:${file.size}:${file.lastModified}`
    : fileUrl
      ? `url:${fileUrl}`
      : '';
  const cacheKey = sourceIdentity
    ? `${sourceIdentity}::${subjectCode.trim().toUpperCase()}::${subjectName.trim().toUpperCase()}`
    : '';

  if (cacheKey) {
    const cached = syllabusExtractionCache.get(cacheKey);
    if (cached && (cached.units.length > 0 || cached.courseOutcomes.length > 0)) {
      return cached;
    }
    const inFlight = inFlightSyllabusExtractions.get(cacheKey);
    if (inFlight) {
      return inFlight;
    }
  }

  const runExtraction = async (): Promise<SyllabusExtractionResult> => {
    let blob: Blob | null = file || null;
    let resolvedName = file?.name || fileName;

    if (!blob && fileUrl) {
      if (fileUrl.startsWith('edugenix-doc://')) {
        const fileId = fileUrl.replace('edugenix-doc://', '').trim();
        const docData = await retrieveUploadedDocumentBlob(fileId);
        if (docData) {
          blob = docData.blob;
          resolvedName = resolvedName || docData.fileName;
        }
      } else {
        try {
          const res = await fetch(fileUrl);
          if (res.ok) {
            blob = await res.blob();
          }
        } catch {
          // Ignore fetch errors
        }
      }
    }

    let rawText = '';
    if (blob) {
      rawText = await extractTextFromBlob(blob, resolvedName);
    }

    let localResult = parseStructuredSyllabusFromText(rawText, subjectCode, subjectName);

    // If all 4 units AND Course Outcomes were cleanly extracted locally, return immediately
    if (localResult.units.length === 4 && localResult.courseOutcomes.length > 0) {
      if (cacheKey) syllabusExtractionCache.set(cacheKey, localResult);
      return localResult;
    }

    // Otherwise, call server-side PDF/OCR extractor (/api/syllabus/extract)
    if (blob && (localResult.diagnostics.isScannedOrEmptyText || localResult.units.length < 4 || localResult.courseOutcomes.length === 0)) {
      try {
        const lowerName = resolvedName.toLowerCase();
        const isPdf = blob.type === 'application/pdf' || lowerName.endsWith('.pdf');
        const payload: Record<string, any> = {};

        if (rawText.trim().length > 30) {
          payload.rawText = rawText;
        }
        if (isPdf && blob.size <= 15 * 1024 * 1024) {
          const ab = await blob.arrayBuffer();
          payload.base64Data = arrayBufferToBase64(ab);
          payload.mimeType = 'application/pdf';
        }

        if (payload.rawText || payload.base64Data) {
          const res = await fetch('/api/syllabus/extract', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload),
          });

          if (res.ok) {
            const serverData = await res.json();

            // If the server extracted exact text from the PDF using server-side PDF.js, run our deterministic parser on it!
            if (typeof serverData?.extractedPdfText === 'string' && serverData.extractedPdfText.trim().length > 30) {
              const serverDeterministic = parseStructuredSyllabusFromText(
                serverData.extractedPdfText,
                subjectCode,
                subjectName
              );
              if (
                serverDeterministic.units.length >= localResult.units.length &&
                (serverDeterministic.units.length > 0 || serverDeterministic.courseOutcomes.length > 0)
              ) {
                localResult = serverDeterministic;
                if (localResult.units.length === 4 && localResult.courseOutcomes.length > 0) {
                  if (cacheKey) syllabusExtractionCache.set(cacheKey, localResult);
                  return localResult;
                }
              }
            }

            // If server also returned OCR/AI structured units (e.g. for a scanned image PDF)
            const aiUnits: SyllabusUnitItem[] = Array.isArray(serverData?.units)
              ? serverData.units
                  .map((u: any) => ({
                    unitNumber: Number(u.unitNumber),
                    title: stripInlineCollegeAndAdminNoise(String(u.title || '')).trim(),
                    hours: u.hours ? String(u.hours).trim() : undefined,
                    topics: stripInlineCollegeAndAdminNoise(String(u.topics || '')).trim(),
                  }))
                  .filter(
                    (u: SyllabusUnitItem) =>
                      u.unitNumber >= 1 && u.unitNumber <= 4 && (u.title || u.topics)
                  )
              : [];

            const mergedUnitMap = new Map<number, SyllabusUnitItem>();
            for (const u of localResult.units) {
              mergedUnitMap.set(u.unitNumber, u);
            }
            for (const au of aiUnits) {
              const existing = mergedUnitMap.get(au.unitNumber);
              if (!existing || (existing.topics.length < 25 && au.topics.length > existing.topics.length)) {
                mergedUnitMap.set(au.unitNumber, au);
              }
            }

            const finalUnits = Array.from(mergedUnitMap.values()).sort(
              (a, b) => a.unitNumber - b.unitNumber
            );

            const aiCOs: CourseOutcomeItem[] = Array.isArray(serverData?.courseOutcomes)
              ? serverData.courseOutcomes
                  .map((c: any, idx: number) => ({
                    code: String(c.code || `CO${idx + 1}`).trim().toUpperCase(),
                    description: String(c.description || '').trim(),
                    mappedUnits: Array.isArray(c.mappedUnits)
                      ? c.mappedUnits.map(Number).filter((n: number) => n >= 1 && n <= 4)
                      : [],
                    mappedPOs: Array.isArray(c.mappedPOs)
                      ? c.mappedPOs.map((p: any) => String(p).trim().toUpperCase())
                      : undefined,
                  }))
                  .filter((c: CourseOutcomeItem) => c.code && c.description)
              : [];

            const finalCOs =
              localResult.courseOutcomes.length > 0 ? localResult.courseOutcomes : aiCOs;

            const aiPOs: ProgramOutcomeItem[] = Array.isArray(serverData?.programOutcomes)
              ? serverData.programOutcomes
                  .map((p: any) => ({
                    code: String(p.code || '').trim().toUpperCase(),
                    description: String(p.description || '').trim(),
                  }))
                  .filter((p: ProgramOutcomeItem) => p.code)
              : [];

            const finalPOs =
              localResult.programOutcomes.length > 0 ? localResult.programOutcomes : aiPOs;

            const foundUnits = finalUnits.map((u) => u.unitNumber);
            const missingUnits = [1, 2, 3, 4].filter((n) => !foundUnits.includes(n));
            const warnings: string[] = [];

            if (finalUnits.length === 0) {
              warnings.push(
                'Could not extract unit headings from this file. It may be a low-resolution scan or non-standard format. Please enter the units manually below.'
              );
            } else if (missingUnits.length > 0) {
              warnings.push(
                `Unit ${missingUnits.join(', Unit ')} was not found in the document and has been left blank for your manual review.`
              );
            }

            if (finalCOs.length === 0) {
              warnings.push(
                'Course Outcomes (COs) were not detected in the document. Please enter or verify them below.'
              );
            } else {
              const anyUnitMapped = finalCOs.some(
                (c) => Array.isArray(c.mappedUnits) && c.mappedUnits.length > 0
              );
              if (!anyUnitMapped) {
                warnings.push(
                  'Note: The syllabus PDF does not explicitly specify CO-to-Unit mappings. Please confirm or select the Unit for each CO below if needed.'
                );
              }
            }

            const finalExtractionResult: SyllabusExtractionResult = {
              subjectCode,
              subjectName,
              units: finalUnits,
              courseOutcomes: finalCOs,
              programOutcomes: finalPOs,
              diagnostics: {
                foundUnits,
                missingUnits,
                extractedCOCount: finalCOs.length,
                extractedPOCount: finalPOs.length,
                warnings,
                isScannedOrEmptyText:
                  finalUnits.length === 0 && localResult.diagnostics.isScannedOrEmptyText,
                isComplete: missingUnits.length === 0 && finalCOs.length > 0,
              },
            };

            if (cacheKey && (finalUnits.length > 0 || finalCOs.length > 0)) {
              syllabusExtractionCache.set(cacheKey, finalExtractionResult);
            }
            return finalExtractionResult;
          }
        }
      } catch (err) {
        console.warn('Server syllabus extraction fallback skipped:', err);
      }
    }

    if (cacheKey && (localResult.units.length > 0 || localResult.courseOutcomes.length > 0)) {
      syllabusExtractionCache.set(cacheKey, localResult);
    }
    return localResult;
  };

  if (!cacheKey) {
    return runExtraction();
  }

  const promise = runExtraction().finally(() => {
    inFlightSyllabusExtractions.delete(cacheKey);
  });
  inFlightSyllabusExtractions.set(cacheKey, promise);
  return promise;
}

/**
 * Converts a Firestore `syllabi` document into a `StructuredSyllabusRecord`.
 * Returns null if no real syllabus data exists on the document.
 */
export function getStructuredSyllabusFromDoc(
  syllabusDoc: any,
  fallbackSubjectCode: string = '',
  fallbackSubjectName: string = ''
): StructuredSyllabusRecord | null {
  if (!syllabusDoc) return null;

  const subjectCode = syllabusDoc.subjectCode || fallbackSubjectCode;
  const subjectName = syllabusDoc.subjectName || fallbackSubjectName;

  const units: SyllabusUnitItem[] = Array.isArray(syllabusDoc.units)
    ? syllabusDoc.units
        .map((u: any, idx: number) => ({
          unitNumber: Number(u.unitNumber || u.unit || idx + 1),
          title: String(u.title || u.name || `Unit ${idx + 1}`).trim(),
          hours: u.hours ? String(u.hours).trim() : undefined,
          topics: String(u.topics || u.content || u.description || '').trim(),
        }))
        .filter((u: SyllabusUnitItem) => u.title || u.topics)
    : [];

  const courseOutcomes: CourseOutcomeItem[] = Array.isArray(syllabusDoc.courseOutcomes)
    ? syllabusDoc.courseOutcomes
        .map((co: any, idx: number) => ({
          code: String(co.code || `CO${idx + 1}`).trim().toUpperCase(),
          description: String(co.description || co.text || '').trim(),
          mappedUnits: Array.isArray(co.mappedUnits)
            ? co.mappedUnits.map(Number).filter((n: number) => n >= 1 && n <= 4)
            : undefined,
          mappedPOs: Array.isArray(co.mappedPOs) ? co.mappedPOs.map(String) : undefined,
        }))
        .filter((co: CourseOutcomeItem) => co.code)
    : [];

  const programOutcomes: ProgramOutcomeItem[] = Array.isArray(syllabusDoc.programOutcomes)
    ? syllabusDoc.programOutcomes
        .map((po: any, idx: number) => ({
          code: String(po.code || `PO${idx + 1}`).trim().toUpperCase(),
          description: String(po.description || po.text || '').trim(),
        }))
        .filter((po: ProgramOutcomeItem) => po.code)
    : [];

  if (units.length === 0 && (syllabusDoc.syllabusText || syllabusDoc.extractedText)) {
    const parsed = parseStructuredSyllabusFromText(
      syllabusDoc.syllabusText || syllabusDoc.extractedText,
      subjectCode,
      subjectName
    );
    return {
      subjectCode,
      subjectName,
      units: parsed.units,
      courseOutcomes: courseOutcomes.length > 0 ? courseOutcomes : parsed.courseOutcomes,
      programOutcomes: programOutcomes.length > 0 ? programOutcomes : parsed.programOutcomes,
    };
  }

  return {
    subjectCode,
    subjectName,
    units,
    courseOutcomes,
    programOutcomes,
  };
}
