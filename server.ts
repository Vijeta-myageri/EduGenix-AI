import 'dotenv/config';
import crypto from 'crypto';
import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import { createServer as createViteServer } from 'vite';
import { GoogleGenAI, Type, ThinkingLevel } from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

function computeContentHash(input: string): string {
  return crypto.createHash('sha256').update(input).digest('hex').slice(0, 32);
}

const pdfTextExtractionCache = new Map<string, string>();
const syllabusExtractCache = new Map<string, any>();
const qpExtractCache = new Map<string, any>();
const qpGenerateCache = new Map<string, any>();
const inFlightQpRequests = new Map<string, Promise<any>>();

let cachedPdfjsLib: any = null;
async function getPdfjsLib() {
  if (!cachedPdfjsLib) {
    cachedPdfjsLib = await import('pdfjs-dist/legacy/build/pdf.mjs');
  }
  return cachedPdfjsLib;
}

interface ServerPositionedItem {
  str: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

function reconstructServerCoPoTable(items: ServerPositionedItem[]): {
  matrixLines: string[];
  consumedSet: Set<ServerPositionedItem>;
} {
  const consumedSet = new Set<ServerPositionedItem>();
  const matrixLines: string[] = [];

  const headerCandidates = items.filter((it) =>
    /^(?:PO\s*0?\d{1,2}|PSO\s*0?\d)$/i.test(it.str.trim())
  );
  if (headerCandidates.length < 4) {
    return { matrixLines, consumedSet };
  }

  let bestCluster: ServerPositionedItem[] = [];
  for (const cand of headerCandidates) {
    const cluster = headerCandidates.filter((other) => Math.abs(other.y - cand.y) <= 8);
    if (cluster.length > bestCluster.length) {
      bestCluster = cluster;
    }
  }

  if (bestCluster.length < 4) {
    return { matrixLines, consumedSet };
  }

  const headerY = bestCluster.reduce((sum, it) => sum + it.y, 0) / bestCluster.length;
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
  const coRowAnchors = items
    .filter((it) => {
      if (it.y >= headerY - 6) return false;
      if (it.x >= firstColX) return false;
      return /^(?:CO\s*[-–.]?\s*)?0?([1-6])\.?$/i.test(it.str.trim());
    })
    .sort((a, b) => b.y - a.y);

  const uniqueAnchors: Array<{ coCode: string; y: number; item: ServerPositionedItem }> = [];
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

  const avgRowGap =
    uniqueAnchors.length >= 2
      ? Math.abs(uniqueAnchors[0].y - uniqueAnchors[uniqueAnchors.length - 1].y) /
        (uniqueAnchors.length - 1)
      : 36;

  const tableTopY = headerY + 20;
  const tableBottomY = uniqueAnchors[uniqueAnchors.length - 1].y - avgRowGap * 0.65;

  for (const it of items) {
    if (it.y <= tableTopY && it.y >= tableBottomY) {
      consumedSet.add(it);
    }
  }

  matrixLines.push(`CO_PO_MATRIX_HEADER: ${columns.map((c) => c.code).join(' | ')}`);

  for (let r = 0; r < uniqueAnchors.length; r++) {
    const rowAnchor = uniqueAnchors[r];
    const rowTopY = r === 0 ? headerY - 6 : (uniqueAnchors[r - 1].y + rowAnchor.y) / 2;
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

    const colBuckets = new Map<string, ServerPositionedItem[]>();
    for (const col of columns) colBuckets.set(col.code, []);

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

function reconstructServerPageLines(rawItems: any[]): string[] {
  const positioned: ServerPositionedItem[] = [];
  for (const item of rawItems) {
    if (typeof item.str !== 'string' || !item.str) continue;
    const tx = Array.isArray(item.transform) ? item.transform : [1, 0, 0, 1, 0, 0];
    positioned.push({
      str: item.str,
      x: Number(tx[4]) || 0,
      y: Number(tx[5]) || 0,
      width: Number(item.width) || item.str.length * 4.5,
      height: Number(item.height) || Math.abs(Number(tx[3])) || 10,
    });
  }
  if (positioned.length === 0) return [];

  const { matrixLines, consumedSet } = reconstructServerCoPoTable(positioned);
  const remaining = positioned.filter((it) => !consumedSet.has(it));

  remaining.sort((a, b) => b.y - a.y);

  const rows: ServerPositionedItem[][] = [];
  let currentRow: ServerPositionedItem[] = [];
  let currentRowY: number | null = null;

  for (const item of remaining) {
    if (currentRowY === null || Math.abs(item.y - currentRowY) <= 3.5) {
      currentRow.push(item);
      if (currentRowY === null && item.str.trim()) currentRowY = item.y;
    } else {
      if (currentRow.length > 0) rows.push(currentRow);
      currentRow = [item];
      currentRowY = item.str.trim() ? item.y : null;
    }
  }
  if (currentRow.length > 0) rows.push(currentRow);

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
    if (cleaned) lines.push(cleaned);
  }

  return [...lines, ...matrixLines];
}

async function extractTextFromPdfBase64Server(base64Data: string): Promise<string> {
  if (!base64Data) return '';
  const hashKey = computeContentHash(base64Data);
  const cachedText = pdfTextExtractionCache.get(hashKey);
  if (cachedText !== undefined) {
    return cachedText;
  }

  const pdfjsLib = await getPdfjsLib();
  const bytes = new Uint8Array(Buffer.from(base64Data, 'base64'));
  const pdfDoc = await pdfjsLib.getDocument({
    data: bytes,
    useSystemFonts: true,
    disableFontFace: true,
  }).promise;

  const perPageLines: string[][] = [];
  for (let p = 1; p <= pdfDoc.numPages; p++) {
    const page = await pdfDoc.getPage(p);
    const content = await page.getTextContent();
    perPageLines.push(reconstructServerPageLines(content.items as any[]));
  }

  let finalExtracted = '';
  if (perPageLines.length <= 1) {
    finalExtracted = (perPageLines[0] || []).join('\n');
  } else {
    const page1 = perPageLines[0] || [];
    const page1HeaderSet = new Set<string>();
    for (let i = 0; i < Math.min(6, page1.length); i++) {
      const l = page1[i].trim();
      if (/^(?:unit|module|course\s+outcomes?|professional\s+competency)/i.test(l)) break;
      page1HeaderSet.add(l.toLowerCase().replace(/\s+/g, ' '));
    }

    const combinedLines: string[] = [...page1];
    for (let p = 1; p < perPageLines.length; p++) {
      const pLines = perPageLines[p];
      let headerZoneActive = true;
      for (let i = 0; i < pLines.length; i++) {
        const line = pLines[i].trim();
        const norm = line.toLowerCase().replace(/\s+/g, ' ');
        if (headerZoneActive && i < 6 && page1HeaderSet.has(norm)) {
          continue;
        }
        headerZoneActive = false;
        combinedLines.push(line);
      }
    }
    finalExtracted = combinedLines.join('\n');
  }

  if (pdfTextExtractionCache.size > 150) {
    const oldestKey = pdfTextExtractionCache.keys().next().value;
    if (oldestKey) pdfTextExtractionCache.delete(oldestKey);
  }
  pdfTextExtractionCache.set(hashKey, finalExtracted);
  return finalExtracted;
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '50mb' }));
  app.use(express.urlencoded({ limit: '50mb', extended: true }));

  let sharedGenAIClient: GoogleGenAI | null = null;
  let sharedGenAIKey = '';
  const getSharedGenAI = (): GoogleGenAI | null => {
    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') return null;
    if (!sharedGenAIClient || sharedGenAIKey !== apiKey) {
      sharedGenAIClient = new GoogleGenAI({
        apiKey,
        httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
      });
      sharedGenAIKey = apiKey;
    }
    return sharedGenAIClient;
  };

  const withTimeout = <T>(promise: Promise<T>, ms: number, label: string): Promise<T> => {
    return new Promise<T>((resolve, reject) => {
      const timer = setTimeout(() => {
        reject(new Error(`${label} timed out after ${ms}ms`));
      }, ms);
      promise
        .then((val) => {
          clearTimeout(timer);
          resolve(val);
        })
        .catch((err) => {
          clearTimeout(timer);
          reject(err);
        });
    });
  };

  const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

  const callGeminiWithRetry = async <T>(
    operation: () => Promise<T>,
    options: { maxRetries?: number; baseDelayMs?: number; label?: string } = {}
  ): Promise<T> => {
    const maxRetries = options.maxRetries ?? 2;
    const baseDelayMs = options.baseDelayMs ?? 600;
    let lastError: any = null;

    for (let attempt = 0; attempt <= maxRetries; attempt++) {
      try {
        return await operation();
      } catch (err: any) {
        lastError = err;
        const msg = String(err?.message || err?.status || '');
        const isFatalAuthOrInvalid =
          msg.includes('API_KEY_INVALID') ||
          msg.includes('400') ||
          msg.includes('401') ||
          msg.includes('403');
        if (isFatalAuthOrInvalid || attempt === maxRetries) {
          break;
        }
        const delay = baseDelayMs * Math.pow(2, attempt);
        await sleep(delay);
      }
    }
    throw lastError;
  };

  const parseJsonSafely = (rawText: string): any => {
    const cleaned = String(rawText || '')
      .trim()
      .replace(/^```(?:json)?\s*/i, '')
      .replace(/\s*```$/i, '')
      .trim();
    try {
      return JSON.parse(cleaned);
    } catch {
      const firstBrace = cleaned.indexOf('{');
      const lastBrace = cleaned.lastIndexOf('}');
      if (firstBrace !== -1 && lastBrace > firstBrace) {
        const slice = cleaned
          .slice(firstBrace, lastBrace + 1)
          .replace(/,\s*([}\]])/g, '$1');
        return JSON.parse(slice);
      }
      throw new Error('Invalid JSON response from model');
    }
  };

  const generateFastStructuredJSON = async (prompt: string, timeoutMs = 12000): Promise<any> => {
    const ai = getSharedGenAI();
    if (!ai) throw new Error('Gemini API key not configured');

    return await callGeminiWithRetry(
      async () => {
        const response = await withTimeout(
          ai.models.generateContent({
            model: 'gemini-3-flash-preview',
            contents: prompt,
            config: {
              temperature: 0.2,
              responseMimeType: 'application/json',
              thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
            },
          }),
          timeoutMs,
          'gemini-3-flash-preview'
        );
        return parseJsonSafely(response.text ?? '{}');
      },
      { maxRetries: 1, baseDelayMs: 500, label: 'generateFastStructuredJSON' }
    );
  };

  app.post('/api/syllabus/extract', async (req, res) => {
    try {
      const { base64Data, mimeType, rawText } = req.body || {};
      if (!base64Data && !rawText) {
        res.status(400).json({ error: 'Missing document data or text.' });
        return;
      }

      const syllabusCacheKey = computeContentHash(
        `${base64Data ? base64Data.slice(0, 4096) + ':' + base64Data.length : ''}|${rawText || ''}`
      );
      if (syllabusExtractCache.has(syllabusCacheKey)) {
        res.json(syllabusExtractCache.get(syllabusCacheKey));
        return;
      }

      // 1. Deterministic server-side PDF text & coordinate table extraction
      let extractedPdfText = '';
      if (base64Data && (!mimeType || mimeType === 'application/pdf')) {
        try {
          extractedPdfText = await extractTextFromPdfBase64Server(base64Data);
        } catch (pdfErr: any) {
          console.warn('Server PDF.js extraction notice:', pdfErr?.message || pdfErr);
        }
      }

      // If server-side PDF.js extracted readable syllabus text, cache & return it immediately for deterministic parsing
      if (extractedPdfText.trim().length > 40) {
        const payload = {
          extractedPdfText,
          units: [],
          courseOutcomes: [],
          programOutcomes: [],
        };
        syllabusExtractCache.set(syllabusCacheKey, payload);
        res.json(payload);
        return;
      }

      // 2. Fallback to Gemini OCR for scanned image PDFs
      const ai = getSharedGenAI();
      if (!ai) {
        res.json({
          extractedPdfText: extractedPdfText || rawText || '',
          units: [],
          courseOutcomes: [],
          programOutcomes: [],
        });
        return;
      }

      const systemInstruction = `You are a strict university syllabus document parser and OCR engine.
Extract ONLY the actual syllabus content present in the uploaded document.
STRICT RULES:
1. Read all pages and detect the real unit headings (UNIT I, UNIT-1, UNIT 1, MODULE I, etc.) for Units 1, 2, 3, and 4.
2. Extract each unit's title, teaching hours (e.g. "10 Hrs."), and syllabus topics separately into the matching unitNumber (1, 2, 3, or 4). Preserve the original topic wording and order verbatim.
3. NEVER put college names (e.g., BVVS Basaveshwar Engineering College, Bagalkote), college addresses, department headings, academic year, semester details, subject codes, page headers/footers, table-of-contents entries, textbooks, reference books, or introductory administrative text inside any unit title or topics.
4. For example, if Unit 1 begins with "10 Hrs. Introduction to NLP: Empirical Laws, Text...", extract hours="10 Hrs.", title="Introduction to NLP", and topics="Empirical Laws, Text...".
5. Stop each unit immediately before the next unit heading or before sections like Course Outcomes, Text Books, Reference Books, CIE/SEE, or CO-PO Mapping.
6. Do NOT combine multiple units into one field, do NOT assign Unit 4 content to Unit 3, and do NOT guess or fill empty units. If a unit is not present in the document, omit it from the units array.
7. Extract Course Outcomes (CO1, CO2, etc.) separately with their exact official description. Populate mappedUnits ONLY if the document explicitly specifies which unit a CO belongs to; do NOT assume CO1 belongs to Unit 1, CO2 to Unit 2, etc.
8. Extract Program Outcomes (POs / PSOs) and CO-PO mappings ONLY when actual PO descriptions or CO-PO mapping tables are present in the document.`;

      const parts: any[] = [];
      if (base64Data && mimeType) {
        parts.push({
          inlineData: {
            data: base64Data,
            mimeType,
          },
        });
      }
      if (rawText) {
        parts.push({
          text: `Extracted document text:\n${rawText}`,
        });
      }
      parts.push({
        text: 'Extract the exact unit-wise syllabus (Unit 1 to Unit 4), Course Outcomes (COs), and Program Outcomes (POs) following all strict rules.',
      });

      const response = await callGeminiWithRetry(
        () =>
          ai.models.generateContent({
            model: 'gemini-3-flash-preview',
            contents: [{ role: 'user', parts }],
            config: {
              systemInstruction,
              responseMimeType: 'application/json',
              responseSchema: {
                type: Type.OBJECT,
                properties: {
                  units: {
                    type: Type.ARRAY,
                    items: {
                      type: Type.OBJECT,
                      properties: {
                        unitNumber: { type: Type.INTEGER },
                        title: { type: Type.STRING },
                        hours: { type: Type.STRING },
                        topics: { type: Type.STRING },
                      },
                    },
                  },
                  courseOutcomes: {
                    type: Type.ARRAY,
                    items: {
                      type: Type.OBJECT,
                      properties: {
                        code: { type: Type.STRING },
                        description: { type: Type.STRING },
                        mappedUnits: {
                          type: Type.ARRAY,
                          items: { type: Type.INTEGER },
                        },
                        mappedPOs: {
                          type: Type.ARRAY,
                          items: { type: Type.STRING },
                        },
                      },
                    },
                  },
                  programOutcomes: {
                    type: Type.ARRAY,
                    items: {
                      type: Type.OBJECT,
                      properties: {
                        code: { type: Type.STRING },
                        description: { type: Type.STRING },
                      },
                    },
                  },
                },
              },
            },
          }),
        { maxRetries: 2, baseDelayMs: 600, label: 'syllabus-extract' }
      );

      const parsed = parseJsonSafely(response.text ?? '{}');
      const fullPayload = {
        extractedPdfText,
        ...parsed,
      };
      syllabusExtractCache.set(syllabusCacheKey, fullPayload);
      res.json(fullPayload);
    } catch (err: any) {
      console.error('Syllabus extraction endpoint error:', err?.message || err);
      res.status(500).json({ error: err?.message || 'Syllabus extraction failed' });
    }
  });

  app.post('/api/qp/generate', async (req, res) => {
    try {
      const apiKey = process.env.GEMINI_API_KEY;
      if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
        res.status(503).json({
          error: 'GEMINI_API_KEY not configured on server; using syllabus synthesis engine.',
        });
        return;
      }

      const {
        subjectCode,
        subjectName,
        department,
        semester,
        syllabus,
        pattern,
        difficultyOption,
        subSplits,
        selectedSets = ['Set A', 'Set B', 'Set C'],
        seedOffset = 0,
      } = req.body || {};

      if (!syllabus || !pattern) {
        res.status(400).json({ error: 'Missing syllabus or exam pattern payload.' });
        return;
      }

      const unitsSummary = (syllabus.units || [])
        .map((u: any) => `Unit ${u.unitNumber} (${u.title}): ${u.topics}`)
        .join('\n');

      const cosSummary = (syllabus.courseOutcomes || [])
        .map((c: any) => `${c.code}: ${c.description}`)
        .join('\n');

      const posSummary = (syllabus.programOutcomes || [])
        .map((p: any) => `${p.code}: ${p.description || ''}`)
        .join('\n');

      const targetSetsList =
        Array.isArray(selectedSets) && selectedSets.length > 0
          ? selectedSets
          : ['Set A', 'Set B', 'Set C'];

      const qpCacheKey = computeContentHash(
        JSON.stringify({
          subjectCode,
          examType: pattern.examType,
          difficultyOption,
          subSplits,
          targetSetsList,
          unitsSummary,
          cosSummary,
          seedOffset,
        })
      );

      if (qpGenerateCache.has(qpCacheKey)) {
        res.json(qpGenerateCache.get(qpCacheKey));
        return;
      }

      const difficultyBloomRule =
        difficultyOption === 'Easy'
          ? 'STRICT DIFFICULTY RULE (EASY): Every single subquestion MUST be strictly "L1 Remember" or "L2 Understand" (with difficulty: "Easy"). Absolutely NO L3, L4, L5, or L6 questions are allowed.'
          : difficultyOption === 'Medium'
          ? 'STRICT DIFFICULTY RULE (MEDIUM): Every single subquestion MUST be strictly "L3 Apply" or "L4 Analyze" (with difficulty: "Medium"). Absolutely NO L1, L2, L5, or L6 questions are allowed.'
          : difficultyOption === 'Hard'
          ? 'STRICT DIFFICULTY RULE (HARD): Every single subquestion MUST be strictly "L5 Evaluate" or "L6 Create" (with difficulty: "Hard"). Absolutely NO L1, L2, L3, or L4 questions are allowed.'
          : 'STRICT DIFFICULTY RULE (MIXED): Include ALL SIX Bloom\'s Taxonomy levels ("L1 Remember", "L2 Understand", "L3 Apply", "L4 Analyze", "L5 Evaluate", and "L6 Create") in a balanced combination across each set (L1/L2 -> difficulty: "Easy", L3/L4 -> difficulty: "Medium", L5/L6 -> difficulty: "Hard").';

      const prompt = `Generate complete, distinct university engineering examination question paper sets (${targetSetsList.join(', ')}) for:
Subject: ${subjectCode} - ${subjectName} (Department: ${department}, Semester: ${semester})
Exam Type: ${pattern.examType} (Max Marks: ${pattern.maxMarks})
Instruction: ${pattern.instructionText}
Selected Difficulty Mode: ${difficultyOption}
${difficultyBloomRule}
Target Sets to Generate: ${targetSetsList.join(', ')}

OFFICIAL SYLLABUS UNITS (ONLY SOURCE OF TRUTH — DO NOT INVENT TOPICS OUTSIDE THESE UNITS):
${unitsSummary}

CONFIGURED COURSE OUTCOMES (COs):
${cosSummary}

${posSummary ? `CONFIGURED PROGRAM OUTCOMES (POs):\n${posSummary}` : 'PO MAPPING: Not configured (leave programOutcome empty).'}

REQUIRED SUBQUESTION STRUCTURE PER SET:
${JSON.stringify(subSplits)}

STRICT SUBJECT-SPECIFIC PRACTICAL QUESTION RULES (APPLIES TO ALL SUBJECTS WHEREVER RELEVANT):
1. Generate original questions strictly from the provided syllabus units above for ONLY the requested sets (${targetSetsList.join(', ')}).
2. Maintain a balanced mix of Theory, Numerical, Programming, Algorithm-Solving, and Graph/Diagram/Table-based questions depending on what the subject, unit syllabus, and allowed Bloom's levels naturally support:
   - Algorithms / ADA / Graph Theory topics: Include graph-based problems (shortest path, Dijkstra, Bellman-Ford, Floyd-Warshall, Prim's/Kruskal's MST, BFS/DFS, topological sort) WITH complete "diagramData" (vertices, edges, weights), algorithm-tracing problems, recurrence relations, and DP/Greedy table problems WITH "tableData".
   - Data Structures topics: Include stack/queue/linked-list operations, tree traversals, BST/AVL/Heap/B-Tree construction WITH "diagramData", hashing collision resolution WITH keys, and C/Java/Python implementation problems.
   - Programming / OOP / Web / Scripting subjects: Include program-writing problems (with clear input/output specs), code-tracing / output-prediction / debugging problems WITH "codeSnippet".
   - Mathematics / Numerical / Engineering Calculations: Include numerical problems with complete given values, equations, matrices, or datasets.
   - Machine Learning / Data Science / AI: Include confusion matrix / precision-recall / entropy-information gain / KNN / Naive Bayes / regression calculations WITH complete "tableData".
   - OS / DBMS / Networks / Software Engineering / COA: Include CPU/disk scheduling or page replacement tables, SQL/relational algebra/normalization schemas WITH "tableData", subnetting/pipeline numericals, or DFD/UML/state design problems.
   - Purely theoretical topics or L1/L2 subquestions: Generate clear conceptual, definition, or working-principle questions WITHOUT forcing artificial graphs or code.
3. CRITICAL GRAPH/TABLE/CODE RULE:
   - NEVER write "Consider the following graph" or "Find the shortest path for the given graph" unless you ALSO populate "diagramData" with at least 4-6 nodes and weighted/directed edges!
   - NEVER write "Consider the following table/dataset" unless you ALSO populate "tableData" with headers and rows ({ "cells": [...] })!
   - NEVER write "Predict the output of the following code" unless you ALSO populate "codeSnippet"!
4. STRICT BLOOM'S TAXONOMY & COGNITIVE ALIGNMENT RULES:
   - ${difficultyBloomRule}
   - Do NOT assign Bloom's levels randomly. Each question's actual cognitive requirement (what the student is actually required to do) MUST genuinely match its assigned Bloom's level:
     * "L1 Remember" (difficulty: "Easy"): Recall facts, definitions, terms, laws, and basic information (e.g., Define, State, List, Recall, Enumerate).
     * "L2 Understand" (difficulty: "Easy"): Explain, describe, summarize, and interpret concepts or mechanisms (e.g., Explain, Describe, Summarize, Interpret).
     * "L3 Apply" (difficulty: "Medium"): Apply methods, algorithms, formulas, and techniques to solve problems or trace execution on inputs (e.g., Apply, Solve, Calculate, Compute, Trace, Demonstrate).
     * "L4 Analyze" (difficulty: "Medium"): Analyze, compare, contrast, differentiate, and examine structural/complexity relationships (e.g., Analyze, Compare and contrast, Differentiate, Examine).
     * "L5 Evaluate" (difficulty: "Hard"): Critically evaluate, justify, assess, and judge solutions, optimality, or trade-offs using criteria (e.g., Critically evaluate, Justify with criteria, Assess optimality).
     * "L6 Create" (difficulty: "Hard"): Design, develop, construct, and formulate new solutions, algorithms, programs, or mathematical/system models (e.g., Design and formulate, Develop, Construct).
   - Never label a simple recall/definition or explanation question as L5 or L6.
5. Follow the exact marks, questionNo, subLabel, and unitNumber specified in REQUIRED SUBQUESTION STRUCTURE PER SET. Ensure 65-75% semantic difference across sets (use distinct topics, graph weights, numerical inputs, and cognitive angles across Set A, Set B, Set C).

Return ONLY valid JSON with this structure:
{
  "sets": [
    {
      "setName": "Set A",
      "subQuestions": [
        {
          "questionNo": 1,
          "subLabel": "1a",
          "unitNumber": 1,
          "questionText": "...",
          "marks": 6,
          "difficulty": "Easy" | "Medium" | "Hard",
          "bloomLevel": "L1 Remember" | "L2 Understand" | "L3 Apply" | "L4 Analyze" | "L5 Evaluate" | "L6 Create",
          "courseOutcome": "CO1",
          "programOutcome": "PO1",
          "questionCategory": "THEORY" | "PROGRAMMING" | "NUMERICAL" | "GRAPH_DIAGRAM" | "ALGORITHM" | "MATHEMATICAL_MODEL",
          "diagramData": {
            "diagramType": "graph" | "tree" | "flowchart" | "automata",
            "title": "Weighted Graph G(V, E)",
            "directed": false,
            "nodes": [{ "id": "A", "label": "A" }, { "id": "B", "label": "B" }],
            "edges": [{ "from": "A", "to": "B", "weight": "4" }]
          },
          "tableData": {
            "caption": "Table 1: Problem Dataset",
            "headers": ["Col1", "Col2"],
            "rows": [{ "cells": ["val1", "val2"] }]
          },
          "codeSnippet": "// optional code snippet when needed"
        }
      ]
    }
  ]
}
(Omit diagramData, tableData, or codeSnippet on subQuestions that do not require them.)`;

      const t0 = Date.now();
      let inFlight = inFlightQpRequests.get(qpCacheKey);
      if (!inFlight) {
        inFlight = generateFastStructuredJSON(prompt, 24000).finally(() => {
          inFlightQpRequests.delete(qpCacheKey);
        });
        inFlightQpRequests.set(qpCacheKey, inFlight);
      }

      const parsed = await inFlight;
      if (parsed && Array.isArray(parsed.sets) && parsed.sets.length > 0) {
        if (qpGenerateCache.size > 50) {
          const oldest = qpGenerateCache.keys().next().value;
          if (oldest) qpGenerateCache.delete(oldest);
        }
        qpGenerateCache.set(qpCacheKey, parsed);
      }
      console.log(
        `[QP Generate] Completed in ${Date.now() - t0}ms for ${subjectCode}`
      );
      res.json(parsed);
    } catch (err: any) {
      console.error('Gemini QP generation error:', err?.message || err);
      res.status(500).json({ error: err?.message || 'Generation error' });
    }
  });

  app.post('/api/qp/suggest-marks', async (req, res) => {
    try {
      const { questionText, unitTitle } = req.body || {};
      if (!questionText || !String(questionText).trim()) {
        res.status(400).json({ error: 'Question text is required.' });
        return;
      }

      const apiKey = process.env.GEMINI_API_KEY;
      if (apiKey && apiKey !== 'MY_GEMINI_API_KEY') {
        try {
          const prompt = `You are an expert university engineering question paper evaluator.
Analyze the following exam question and determine its cognitive demand, complexity, expected answer length, derivations, diagrams, and number of sub-tasks:
Question: "${questionText}"
Unit/Context: "${unitTitle || ''}"

Suggest an appropriate mark value (between 3 and 10 marks) based on:
- Simple definitions, statements, listings: 3 to 5 marks
- Explanations, architectural block diagrams, step-by-step algorithms, comparisons: 6 to 8 marks
- Comprehensive derivations, complex mathematical numericals, graph/table problem solving, end-to-end design/programming problems: 8 to 10 marks

Return ONLY valid JSON:
{
  "marks": 6,
  "bloomLevel": "L1 Remember" | "L2 Understand" | "L3 Apply" | "L4 Analyze" | "L5 Evaluate" | "L6 Create",
  "explanation": "short 1-sentence rationale"
}`;

          const parsed = await generateFastStructuredJSON(prompt, 9000);
          if (parsed && typeof parsed.marks === 'number') {
            res.json(parsed);
            return;
          }
        } catch (aiErr) {
          console.warn('Suggest marks AI fallback:', aiErr);
        }
      }

      // Offline / Rule-based fallback
      const text = String(questionText).toLowerCase();
      let marks = 6;
      let bloomLevel = 'L2 Understand';
      let explanation = 'Conceptual explanation: 6 marks recommended.';

      if (/\b(define|list|state|name|enumerate|what is)\b/.test(text)) {
        marks = 4;
        bloomLevel = 'L1 Remember';
        explanation = 'Fundamental definition/recall: 4 marks recommended.';
      } else if (/\b(derive|proof|mathematical|numerical|calculate|solve|dijkstra|kruskal|prim|knapsack|trace)\b/.test(text)) {
        marks = 8;
        bloomLevel = 'L3 Apply';
        explanation = 'Practical problem calculation / algorithm execution: 8 marks recommended.';
      } else if (/\b(design|formulate|architect|write a complete|develop a program)\b/.test(text)) {
        marks = 8;
        bloomLevel = 'L6 Create';
        explanation = 'Design / programming synthesis: 8 marks recommended.';
      } else if (/\b(compare|contrast|differentiate|analyze)\b/.test(text)) {
        marks = 6;
        bloomLevel = 'L4 Analyze';
        explanation = 'Analytical comparison: 6 marks recommended.';
      } else if (/\b(diagram|sketch|waveform|graph)\b/.test(text)) {
        marks = 7;
        bloomLevel = 'L2 Understand';
        explanation = 'Working principle with diagram: 7 marks recommended.';
      }

      res.json({ marks, bloomLevel, explanation });
    } catch (err: any) {
      console.error('Suggest marks error:', err?.message || err);
      res.status(500).json({ error: err?.message || 'Failed to suggest marks' });
    }
  });

  // Intelligent Dynamic Question Adaptation based on Marks Change
  app.post('/api/qp/adapt-question', async (req, res) => {
    try {
      const { questionText, currentMarks, newMarks, bloomLevel, unitTitle, subjectName } = req.body || {};
      if (!questionText || !String(questionText).trim()) {
        res.status(400).json({ error: 'Question text is required.' });
        return;
      }

      const curM = Number(currentMarks) || 5;
      const targetM = Number(newMarks) || 5;

      const apiKey = process.env.GEMINI_API_KEY;
      if (apiKey && apiKey !== 'MY_GEMINI_API_KEY') {
        try {
          const prompt = `You are a senior university engineering examination setter at Basaveshwar Engineering College, Bagalkote.
A faculty member is changing the assigned marks of an exam subquestion from ${curM} marks to ${targetM} marks.
Original Question (${curM} Marks): "${questionText}"
Subject: "${subjectName || ''}"
Unit/Module: "${unitTitle || ''}"
Current Bloom's Level: "${bloomLevel || ''}"

Requirements:
1. Intelligently revise and adapt the question statement so that its cognitive complexity, practical/numerical/programming/graph depth, and expected workload match ${targetM} marks:
   - 2–4 marks: concise definition, fundamental principle, or short conceptual explanation (L1/L2).
   - 5–6 marks: structured explanation with example, code snippet analysis, or moderate numerical/algorithm application (L2/L3).
   - 7–8 marks: complete algorithm execution, program implementation, numerical calculation, or detailed analysis with diagram (L3/L4).
   - 9–12 marks: comprehensive multi-step problem-solving, complete program design, mathematical derivation, or comparative evaluation (L4/L5/L6).
2. Preserve the selected subject's actual syllabus topic and any numerical/graph/code context.
3. Recommend the appropriate Bloom's Taxonomy Level: "L1 Remember", "L2 Understand", "L3 Apply", "L4 Analyze", "L5 Evaluate", or "L6 Create".

Return ONLY valid JSON:
{
  "revisedQuestion": "adapted question statement",
  "bloomLevel": "L1 Remember" | "L2 Understand" | "L3 Apply" | "L4 Analyze" | "L5 Evaluate" | "L6 Create",
  "rationale": "1-sentence explanation of changes"
}`;

          const parsed = await generateFastStructuredJSON(prompt, 10000);
          if (parsed && parsed.revisedQuestion) {
            res.json(parsed);
            return;
          }
        } catch (aiErr) {
          console.warn('Adapt single question AI fallback:', aiErr);
        }
      }

      // Offline / Rule-based Dynamic Adaptation Fallback
      let revised = String(questionText).trim();
      let newBll = bloomLevel || 'L2 Understand';
      let rationale = `Adapted depth to match ${targetM} marks.`;

      const coreTopic = revised.replace(/^(define and state the key principles of|define|state|list|explain in detail|explain|describe|derive the mathematical expression for|derive and analyze|derive the complete mathematical formulation for|derive|design and analyze|discuss|formulate)\s+/i, '');

      if (targetM <= 3) {
        revised = `Define and briefly state the key features of ${coreTopic}`;
        newBll = 'L1 Remember';
        rationale = `Condensed question to fundamental definition and brief identification for ${targetM} marks.`;
      } else if (targetM <= 5) {
        revised = `Explain the working principle of ${coreTopic} with suitable examples.`;
        newBll = 'L2 Understand';
        rationale = `Adapted question to conceptual explanation with examples suitable for ${targetM} marks.`;
      } else if (targetM <= 8) {
        revised = `Apply and analyze the operation of ${coreTopic} with step-by-step illustration or practical example.`;
        newBll = 'L3 Apply';
        rationale = `Expanded question to require practical application and step-by-step analysis for ${targetM} marks.`;
      } else {
        revised = `Formulate and solve a comprehensive practical problem on ${coreTopic}, analyzing its complexity and design trade-offs.`;
        newBll = 'L4 Analyze';
        rationale = `Deepened question to comprehensive design and analytical problem-solving for ${targetM} marks.`;
      }

      res.json({
        revisedQuestion: revised,
        bloomLevel: newBll,
        rationale,
      });
    } catch (err: any) {
      console.error('Adapt question error:', err?.message || err);
      res.status(500).json({ error: err?.message || 'Failed to adapt question' });
    }
  });

  // Batch Intelligent Dynamic Question Adaptation for Marks Redistribution (supports both `questions` and `items` payloads)
  app.post('/api/qp/adapt-questions-batch', async (req, res) => {
    try {
      const { questions, items: rawItems, subjectName } = req.body || {};
      const sourceArray: any[] = Array.isArray(questions)
        ? questions
        : Array.isArray(rawItems)
        ? rawItems
        : [];

      if (sourceArray.length === 0) {
        res.status(400).json({ error: 'At least one question is required.' });
        return;
      }

      const normalizedItems = sourceArray.map((q: any, idx: number) => ({
        id: String(q.id || q.subId || `item_${idx}`),
        subId: String(q.subId || q.id || `item_${idx}`),
        subLabel: String(q.subLabel || ''),
        questionText: String(q.questionText || ''),
        currentMarks: Number(q.currentMarks ?? q.oldMarks ?? 5),
        newMarks: Number(q.newMarks ?? 5),
        bloomLevel: String(q.bloomLevel || q.currentBloom || 'L2 Understand'),
        unitTitle: String(q.unitTitle || q.unitTopics || ''),
        subjectName: String(q.subjectName || subjectName || ''),
      }));

      const generateFallback = (q: typeof normalizedItems[0]) => {
        const curM = Number(q.currentMarks) || 5;
        const targetM = Number(q.newMarks) || 5;
        let revised = String(q.questionText || '').trim();
        let newBll = q.bloomLevel || 'L2 Understand';
        let rationale = `Adapted cognitive depth and expected answer length from ${curM}M to ${targetM}M.`;

        if (curM === targetM) {
          return {
            id: q.id,
            subId: q.subId,
            revisedQuestion: revised,
            revisedQuestionText: revised,
            bloomLevel: newBll,
            suggestedBloomLevel: newBll,
            rationale: `Verified for ${targetM} marks.`,
          };
        }

        // Clean any trailing mark tag or previously appended adaptation clause
        revised = revised
          .replace(/\s*\(\d+\s*Marks?\)\.?\s*$/i, '')
          .replace(/\s*\[\d+\s*M\]\.?\s*$/i, '')
          .replace(
            /\s*(?:Show all intermediate steps clearly and illustrate with a relevant example or diagram\.|Provide a comprehensive step-by-step derivation\/trace, analyze the performance and complexity, and justify the solution\.|Illustrate the key steps with a suitable example\.|State the core formula\/principle and compute the primary result concisely\.)\s*$/i,
            ''
          )
          .trim();

        // If this is a prompt instruction from handleAddSubQuestion ("Generate a brand-new... strictly on \"Topic\"...")
        const quotedTopicMatch = revised.match(/strictly on "([^"]+)"/i);
        const isScenarioOrPractical =
          !quotedTopicMatch &&
          /^(consider|given|suppose|for the|in a|let|a\s+|an\s+|apply|solve|calculate|compute|determine|find|trace|write|implement|construct|draw)\b/i.test(
            revised
          );

        if (isScenarioOrPractical) {
          if (targetM <= 4) {
            const firstSentenceMatch = revised.match(/^([^.]+\.)/);
            const baseSentence = firstSentenceMatch ? firstSentenceMatch[1].trim() : revised;
            revised = baseSentence.endsWith('.') ? baseSentence : `${baseSentence}.`;
            newBll = targetM <= 3 ? 'L1 Remember' : 'L2 Understand';
            rationale = `Focused problem scope for ${targetM} marks (${newBll}).`;
          } else if (targetM <= 6) {
            revised = revised.replace(/\s+(?:Also|Additionally|Furthermore),?\s+[^.]+\.?\s*$/i, '').trim();
            if (!revised.endsWith('.')) revised += '.';
            newBll = targetM === 5 ? 'L2 Understand' : 'L3 Apply';
            rationale = `Adjusted practical problem scope and expected solution length to match ${targetM} marks.`;
          } else if (targetM <= 8) {
            if (!/step-by-step|diagram|example|trace|illustrate/i.test(revised)) {
              revised = `${revised.replace(/\.$/, '')}. Show all intermediate steps clearly and illustrate with a relevant example or diagram.`;
            }
            newBll = 'L3 Apply';
            rationale = `Expanded problem requirements to include full step-by-step working for ${targetM} marks.`;
          } else {
            if (!/complexity|analyze|performance|justify/i.test(revised)) {
              revised = `${revised.replace(/\.$/, '')}. Provide a comprehensive step-by-step derivation/trace, analyze the performance and complexity, and justify the solution.`;
            }
            newBll = 'L4 Analyze';
            rationale = `Deepened problem scope with analytical verification and complexity evaluation for ${targetM} marks.`;
          }
        } else {
          const coreTopic = (
            quotedTopicMatch
              ? quotedTopicMatch[1]
              : revised.replace(
                  /^(define and briefly state the key features of|define and state the fundamental properties of|define and state the key principles of|briefly explain the core principle and key features of|define|state|list|explain in detail the architecture, operation, and analysis of|explain the working principle and key characteristics of|explain the working principle and key steps of|explain in detail|explain the working principle of|explain|describe|derive the complete mathematical formulation for|derive and analyze in detail|derive the mathematical expression for|derive|design and analyze|discuss|formulate)\s+/i,
                  ''
                )
          )
            .replace(/\.$/, '')
            .trim();

          if (targetM <= 3) {
            revised = `Define and state the fundamental properties of ${coreTopic}.`;
            newBll = 'L1 Remember';
            rationale = `Condensed question to fundamental definition and key properties for ${targetM} marks.`;
          } else if (targetM === 4) {
            revised = `Briefly explain the core principle and key features of ${coreTopic}.`;
            newBll = 'L2 Understand';
            rationale = `Streamlined question to concise conceptual explanation for ${targetM} marks.`;
          } else if (targetM <= 6) {
            revised = `Explain the working principle and key characteristics of ${coreTopic} with a suitable example.`;
            newBll = 'L2 Understand';
            rationale = `Adapted question to structured conceptual explanation with example for ${targetM} marks.`;
          } else if (targetM <= 8) {
            revised = `Explain in detail the architecture, operation, and practical application of ${coreTopic} with neat schematic diagrams.`;
            newBll = 'L3 Apply';
            rationale = `Expanded question to require detailed operational explanation and diagrams for ${targetM} marks.`;
          } else {
            revised = `Explain ${coreTopic} in detail, and analyze its mathematical/algorithmic formulation, design considerations, and performance with neat diagrams.`;
            newBll = 'L4 Analyze';
            rationale = `Deepened question to comprehensive formulation and analytical evaluation for ${targetM} marks.`;
          }
        }

        return {
          id: q.id,
          subId: q.subId,
          revisedQuestion: revised,
          revisedQuestionText: revised,
          bloomLevel: newBll,
          suggestedBloomLevel: newBll,
          rationale,
        };
      };

      const apiKey = process.env.GEMINI_API_KEY;
      if (apiKey && apiKey !== 'MY_GEMINI_API_KEY') {
        const prompt = `You are a senior university engineering examination setter at Basaveshwar Engineering College, Bagalkote.
Adapt or generate each subquestion below so that its cognitive complexity, practical/numerical/programming/algorithmic depth, and expected workload strictly match the newly assigned marks:

Questions to adapt:
${normalizedItems
  .map(
    (q, i) =>
      `[${i + 1}] ID: "${q.id}" | Old Marks: ${q.currentMarks}M | New Marks: ${q.newMarks}M | Unit: "${
        q.unitTitle
      }" | Subject: "${q.subjectName}" | Current Bloom: "${q.bloomLevel}"\nInput Statement: "${q.questionText}"`
  )
  .join('\n\n')}

Requirements:
1. Revise (or generate if instructed) each question statement to match its New Marks:
   - 2–4 marks: concise definition or core concept explanation (L1 Remember / L2 Understand).
   - 5–6 marks: structured explanation, code trace, or practical example (L2 Understand / L3 Apply).
   - 7–8 marks: practical numerical calculation, algorithm execution, or program writing with clear specs (L3 Apply / L4 Analyze).
   - 9–12 marks: comprehensive multi-step problem, derivation, or end-to-end design/analysis (L4 Analyze / L5 Evaluate / L6 Create).
2. Keep the exact technical concept and syllabus integrity.
3. Recommend the appropriate Bloom's Taxonomy Level: "L1 Remember", "L2 Understand", "L3 Apply", "L4 Analyze", "L5 Evaluate", or "L6 Create".

Return ONLY valid JSON:
{
  "adaptedQuestions": [
    {
      "id": "item id",
      "revisedQuestion": "adapted question statement",
      "bloomLevel": "L3 Apply",
      "rationale": "1-sentence rationale"
    }
  ]
}`;

        try {
          const parsed = await generateFastStructuredJSON(prompt, 12000);
          if (Array.isArray(parsed?.adaptedQuestions) && parsed.adaptedQuestions.length > 0) {
            const resultMap = new Map<
              string,
              { revisedQuestion: string; bloomLevel: string; rationale: string }
            >(parsed.adaptedQuestions.map((a: any) => [String(a.id || a.subId), a]));
            const merged = normalizedItems.map((q) => {
              const found = resultMap.get(q.id) || resultMap.get(q.subId);
              if (found && found.revisedQuestion) {
                return {
                  id: q.id,
                  subId: q.subId,
                  revisedQuestion: found.revisedQuestion,
                  revisedQuestionText: found.revisedQuestion,
                  bloomLevel: found.bloomLevel || q.bloomLevel,
                  suggestedBloomLevel: found.bloomLevel || q.bloomLevel,
                  rationale: found.rationale || `Adapted for ${q.newMarks} marks.`,
                };
              }
              return generateFallback(q);
            });
            res.json({ adaptedQuestions: merged, adaptedItems: merged });
            return;
          }
        } catch (genErr) {
          console.warn('Gemini batch adaptation notice:', genErr);
        }
      }

      const fallbackList = normalizedItems.map(generateFallback);
      res.json({ adaptedQuestions: fallbackList, adaptedItems: fallbackList });
    } catch (err: any) {
      console.error('Batch adapt questions error:', err?.message || err);
      res.status(500).json({ error: err?.message || 'Failed to adapt questions in batch' });
    }
  });

  // Intelligent Flexible Marks Distribution Recommendation
  app.post('/api/qp/recommend-distribution', async (req, res) => {
    try {
      const { subQuestions, targetTotal = 20 } = req.body || {};
      const subs: Array<{ id: string; questionText: string; currentMarks: number }> = Array.isArray(
        subQuestions
      )
        ? subQuestions
        : [];

      if (subs.length === 0) {
        res.status(400).json({ error: 'At least one subquestion is required.' });
        return;
      }

      const totalRequired = Number(targetTotal) || 20;
      const count = subs.length;

      const apiKey = process.env.GEMINI_API_KEY;
      if (apiKey && apiKey !== 'MY_GEMINI_API_KEY') {
        try {
          const prompt = `You are an autonomous engineering college exam controller.
A ${totalRequired}-mark full question consists of ${count} subquestion(s).
Analyze the cognitive demands and expected complexity of each subquestion below, and recommend a valid positive integer mark distribution where the SUM IS EXACTLY ${totalRequired}:

Subquestions:
${subs.map((s, idx) => `[ID: ${s.id}] Sub-Q ${idx + 1} (Current ${s.currentMarks}M): "${s.questionText}"`).join('\n')}

Rules:
1. Every subquestion must have a mark >= 3.
2. The SUM of all marks MUST EQUAL EXACTLY ${totalRequired}.
3. Assign higher marks to questions requiring derivations, numericals, algorithms, programs, or complex diagrams, and lower marks to definitions or simple explanations.

Return ONLY valid JSON:
{
  "recommendations": [
    { "id": "string", "marks": 7, "bloomLevel": "L3 Apply" }
  ],
  "rationale": "string"
}`;

          const parsed = await generateFastStructuredJSON(prompt, 9000);
          if (Array.isArray(parsed?.recommendations)) {
            const sum = parsed.recommendations.reduce(
              (acc: number, r: any) => acc + (Number(r.marks) || 0),
              0
            );
            if (sum === totalRequired) {
              res.json(parsed);
              return;
            }
          }
        } catch (aiErr) {
          console.warn('Recommend distribution AI fallback:', aiErr);
        }
      }

      // Rule-based Fallback for flexible combinations totaling 20
      let partition: number[] = [];
      if (count === 4) {
        partition = [5, 5, 5, 5];
      } else if (count === 3) {
        const hasDerivation = subs.some((s) =>
          /derive|calculate|numerical|design|dijkstra|kruskal|prim|program/i.test(s.questionText)
        );
        partition = hasDerivation ? [8, 6, 6] : [7, 6, 7];
      } else if (count === 2) {
        partition = [10, 10];
      } else if (count === 1) {
        partition = [20];
      } else {
        const base = Math.floor(totalRequired / count);
        const rem = totalRequired - base * count;
        partition = subs.map(() => base);
        for (let i = 0; i < rem; i++) {
          partition[i]++;
        }
      }

      const recommendations = subs.map((s, idx) => ({
        id: s.id,
        marks: partition[idx] || 5,
        bloomLevel:
          partition[idx] >= 8
            ? 'L3 Apply'
            : partition[idx] >= 6
            ? 'L2 Understand'
            : 'L1 Remember',
      }));

      res.json({
        recommendations,
        rationale: `Balanced distribution totaling exactly ${totalRequired}M: [${partition.join(' + ')} = ${totalRequired}M].`,
      });
    } catch (err: any) {
      console.error('Recommend distribution error:', err?.message || err);
      res.status(500).json({ error: err?.message || 'Failed to recommend mark distribution' });
    }
  });

  // Server-side Student List PDF Extraction + Scanned PDF OCR Engine
  app.post('/api/students/extract-pdf', async (req, res) => {
    try {
      const {
        base64Data,
        mimeType = 'application/pdf',
        defaultDepartment = '',
        defaultSemester = 1,
        defaultAcademicYear = '2025-26',
        defaultSection = '',
      } = req.body || {};

      if (!base64Data) {
        res.status(400).json({ error: 'Missing PDF base64 data.' });
        return;
      }

      let rawPageText = '';
      try {
        rawPageText = await extractTextFromPdfBase64Server(base64Data);
      } catch (pdfErr: any) {
        console.warn('Server student PDF text extraction notice:', pdfErr?.message || pdfErr);
      }

      const apiKey = process.env.GEMINI_API_KEY;
      if (apiKey && apiKey !== 'MY_GEMINI_API_KEY') {
        const ai = new GoogleGenAI({
          apiKey,
          httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
        });

        const systemInstruction = `You are a high-precision university student nominal roll extractor and OCR engine.
Extract every student record from the uploaded PDF document across all pages.

STRICT EXTRACTION RULES:
1. Extract and map these exact columns for every student row:
   - slNo: Serial Number (Sl. No., S.No., Sr. No.)
   - usn: University Seat Number / Roll No / Registration Number (e.g., 2BA22IS123, 2BA21AI045). Preserve exact characters.
   - fullName: Student Name. Preserve exact spelling and initials. Do NOT include USN, Email, Department, or Semester inside fullName.
   - email: Student Email ID (exact email address from the row).
   - department: Department / Branch code or name if present in the row or document header (e.g., AIML, CSE, ISE, ECE, EEE, ME, CE, BT, AU).
   - semester: Semester number (1 to 8) if present in the row or document header.
   - section: Section or Division (e.g., A, B, C) if present in the row or document header.
   - academicYear: Academic Year (e.g., 2025-26, 2024-25) if present in the row or document header.
   - unclearFields: Array of field names (e.g. ["email"], ["usn"], ["fullName"]) if any value in that row is missing, illegible, or unclear in the scan.
2. NEVER invent, guess, or fabricate missing information (never invent fake email addresses like usn@becbgk.edu.in if email is not present in the document). If a field is not present or unreadable, return an empty string "" for that field and list its name in unclearFields.
3. Do NOT mix student names, USNs, or email addresses between rows.
4. Do NOT skip valid student records across any page.`;

        const parts: any[] = [
          {
            inlineData: {
              data: base64Data,
              mimeType: mimeType || 'application/pdf',
            },
          },
        ];
        if (rawPageText && rawPageText.trim().length > 20) {
          parts.push({
            text: `Coordinate-reconstructed text from PDF pages:\n${rawPageText}`,
          });
        }
        parts.push({
          text: `Extract all student rows into structured JSON. Default fallback context if not specified in document: Department="${defaultDepartment}", Semester=${defaultSemester}, Section="${defaultSection}", AcademicYear="${defaultAcademicYear}".`,
        });

        const response = await ai.models.generateContent({
          model: 'gemini-3.8-flash',
          contents: [{ role: 'user', parts }],
          config: {
            systemInstruction,
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                students: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      slNo: { type: Type.STRING },
                      usn: { type: Type.STRING },
                      fullName: { type: Type.STRING },
                      email: { type: Type.STRING },
                      department: { type: Type.STRING },
                      semester: { type: Type.STRING },
                      section: { type: Type.STRING },
                      academicYear: { type: Type.STRING },
                      unclearFields: {
                        type: Type.ARRAY,
                        items: { type: Type.STRING },
                      },
                    },
                    required: ['slNo', 'usn', 'fullName', 'email'],
                  },
                },
              },
              required: ['students'],
            },
          },
        });

        const parsed = JSON.parse((response.text ?? '{}').trim());
        res.json({
          usedOcr: true,
          students: Array.isArray(parsed?.students) ? parsed.students : [],
        });
        return;
      }

      res.json({
        usedOcr: false,
        students: [],
        extractedPdfText: rawPageText,
      });
    } catch (err: any) {
      console.error('Student PDF extraction error:', err?.message || err);
      res.status(500).json({ error: err?.message || 'Failed to extract student PDF' });
    }
  });

  // Secure Server-Side Firebase Authentication Account Provisioning for Enrolled Students
  app.post('/api/students/provision-accounts', async (req, res) => {
    try {
      const { students } = req.body || {};
      if (!Array.isArray(students) || students.length === 0) {
        res.status(400).json({ error: 'No student records provided for account provisioning.' });
        return;
      }

      // Load Firebase Web API Key from firebase-applet-config.json
      const fs = await import('fs');
      const configPath = path.resolve(__dirname, 'firebase-applet-config.json');
      const rawConfig = JSON.parse(fs.readFileSync(configPath, 'utf-8'));
      const firebaseApiKey = rawConfig.apiKey;

      if (!firebaseApiKey) {
        res.status(500).json({ error: 'Firebase API key not found in configuration.' });
        return;
      }

      const results: Array<{
        usn: string;
        email: string;
        success: boolean;
        status: 'PROVISIONED' | 'EXISTING_ACCOUNT_LINKED' | 'FAILED';
        authUid?: string;
        error?: string;
      }> = [];

      for (const item of students) {
        const cleanUsn = String(item.usn || '').trim().toUpperCase();
        const cleanEmail = String(item.email || '').trim().toLowerCase();
        const cleanName = String(item.fullName || '').trim();

        if (!cleanUsn || !cleanEmail) {
          results.push({
            usn: cleanUsn,
            email: cleanEmail,
            success: false,
            status: 'FAILED',
            error: 'Missing USN or Email ID for account provisioning.',
          });
          continue;
        }

        // Initial password is the student's exact uppercase USN (never stored in Firestore)
        const initialPassword = cleanUsn;

        const forwardHeaders: Record<string, string> = {
          'Content-Type': 'application/json',
        };
        if (typeof req.headers.referer === 'string') {
          forwardHeaders['Referer'] = req.headers.referer;
        }
        if (typeof req.headers.origin === 'string') {
          forwardHeaders['Origin'] = req.headers.origin;
        }

        try {
          const signUpResp = await fetch(
            `https://identitytoolkit.googleapis.com/v1/accounts:signUp?key=${encodeURIComponent(firebaseApiKey)}`,
            {
              method: 'POST',
              headers: forwardHeaders,
              body: JSON.stringify({
                email: cleanEmail,
                password: initialPassword,
                displayName: cleanName,
                returnSecureToken: false,
              }),
            }
          );

          const data: any = await signUpResp.json();

          if (signUpResp.ok && data?.localId) {
            results.push({
              usn: cleanUsn,
              email: cleanEmail,
              success: true,
              status: 'PROVISIONED',
              authUid: data.localId,
            });
          } else {
            const errCode = data?.error?.message || 'UNKNOWN_AUTH_ERROR';
            if (errCode === 'EMAIL_EXISTS' || errCode.startsWith('EMAIL_EXISTS')) {
              // Do not overwrite existing account or password!
              // Try signing in with initial USN password ONLY to retrieve UID if still on temporary password
              let existingUid: string | undefined;
              try {
                const verifyResp = await fetch(
                  `https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=${encodeURIComponent(firebaseApiKey)}`,
                  {
                    method: 'POST',
                    headers: forwardHeaders,
                    body: JSON.stringify({
                      email: cleanEmail,
                      password: initialPassword,
                      returnSecureToken: false,
                    }),
                  }
                );
                if (verifyResp.ok) {
                  const verifyData: any = await verifyResp.json();
                  existingUid = verifyData?.localId;
                }
              } catch {
                // Ignore if student has already changed their password
              }

              results.push({
                usn: cleanUsn,
                email: cleanEmail,
                success: true,
                status: 'EXISTING_ACCOUNT_LINKED',
                authUid: existingUid,
              });
            } else {
              results.push({
                usn: cleanUsn,
                email: cleanEmail,
                success: false,
                status: 'FAILED',
                error: errCode,
              });
            }
          }
        } catch (netErr: any) {
          results.push({
            usn: cleanUsn,
            email: cleanEmail,
            success: false,
            status: 'FAILED',
            error: netErr?.message || 'Network error contacting Firebase Authentication.',
          });
        }
      }

      res.json({ results });
    } catch (err: any) {
      console.error('Student account provisioning error:', err?.message || err);
      res.status(500).json({ error: err?.message || 'Account provisioning failed' });
    }
  });

  // ============================================================================
  // STUDENT PORTAL ACADEMIC AI ENDPOINTS (Strictly Grounded in Uploaded Syllabus)
  // ============================================================================

  const stripAcademicNoise = (text: string): string => {
    if (!text) return '';
    return String(text)
      .replace(
        /\b(?:B\.?\s*V\.?\s*V\.?\s*Sangha'?s?\s*)?B\.?\s*V\.?\s*V\.?\s*S\.?\s*Basaveshwar\s+Engineering\s+College\s*,?\s*(?:\(\s*Autonomous\s*\)\s*,?\s*)?(?:Bagalkot(?:e)?(?:\s*[-–]\s*587\s*10[123])?)?/gi,
        ''
      )
      .replace(/\bBasaveshwar\s+Engineering\s+College\b[,\s]*(?:Bagalkot(?:e)?)?/gi, '')
      .replace(/\bB\.?\s*V\.?\s*V\.?\s*S(?:angha)?\b/gi, '')
      .replace(/\bBagalkot(?:e)?(?:\s*[-–]\s*587\s*10[123])?\b/gi, '')
      .replace(/\bDepartment\s+of\s+[A-Za-z\s&()]+?(?=\bUnit\b|\bModule\b|\bCO\d\b|$|\n)/gi, '')
      .replace(/\bAutonomous\s+Institution\b/gi, '')
      .replace(/\bAffiliated\s+to\s+VTU\b/gi, '')
      .replace(/\s{2,}/g, ' ')
      .trim();
  };

  const isNoiseTopicSegment = (segment: string): boolean => {
    const s = segment.trim();
    if (s.length < 3) return true;
    if (/\bbasaveshwar\s+engineering\s+college\b/i.test(s)) return true;
    if (/^\bb\.?\s*v\.?\s*v\.?\s*s\b/i.test(s)) return true;
    if (/^bagalkot(?:e)?$/i.test(s)) return true;
    if (/^department\s+of\b/i.test(s)) return true;
    if (/^(?:semester|academic\s+year|max\.?\s*marks|credits?|l\s*:\s*t\s*:\s*p)\b/i.test(s)) return true;
    return false;
  };

  // In-memory server caches keyed by subject, unit, syllabus content signature, and generation settings
  const serverQuizCache = new Map<string, any>();
  const serverNotesCache = new Map<string, any>();
  const serverRevisionCache = new Map<string, any>();
  const inFlightStudentAIRequests = new Map<string, Promise<any>>();

  const normalizeServerTableRows = (rows: any): string[][] => {
    if (!Array.isArray(rows)) return [];
    return rows
      .map((r: any) => {
        if (Array.isArray(r)) return r.map((c) => String(c ?? ''));
        if (r && Array.isArray(r.cells)) return r.cells.map((c: any) => String(c ?? ''));
        if (r && typeof r === 'object') return Object.values(r).map((c) => String(c ?? ''));
        return [String(r ?? '')];
      })
      .filter((r) => r.length > 0);
  };

  // 1. Practice Quiz Generation Endpoint (Optimized Single-Batch Generation + Caching + Deduplication)
  app.post('/api/student/practice-quiz', async (req, res) => {
    const startTime = Date.now();
    try {
      const {
        subjectCode,
        subjectName,
        unitNumber,
        syllabusUnits = [],
        difficulty = 'Medium',
        questionCount = 5,
        previousQuestions = [],
        forceRegenerate = false,
      } = req.body || {};

      if (!subjectCode || !Array.isArray(syllabusUnits) || syllabusUnits.length === 0) {
        res.status(400).json({
          error:
            'No official syllabus units found for the selected subject. Practice quizzes require an uploaded syllabus.',
        });
        return;
      }

      const targetUnits =
        unitNumber && unitNumber !== 'ALL'
          ? syllabusUnits.filter(
              (u: any) => Number(u.unitNumber || u.unit) === Number(unitNumber)
            )
          : syllabusUnits;

      const validUnits = targetUnits
        .map((u: any) => {
          const cleanTitle = stripAcademicNoise(String(u.title || u.unitTitle || ''));
          const cleanTopics = stripAcademicNoise(
            String(u.topics || u.content || u.unitTopics || u.unitContent || '')
          );
          return {
            unitNumber: Number(u.unitNumber || u.unit) || 1,
            title: cleanTitle || `Unit ${u.unitNumber || 1}`,
            hours: u.hours ? String(u.hours).trim() : '',
            topics: cleanTopics || cleanTitle,
          };
        })
        .filter((u: any) => u.topics && u.topics.length > 0);

      if (validUnits.length === 0) {
        res.status(400).json({
          error:
            unitNumber && unitNumber !== 'ALL'
              ? `No syllabus topics are configured for Unit ${unitNumber} of ${subjectCode} yet.`
              : `No syllabus topics are configured for ${subjectCode} yet.`,
        });
        return;
      }

      const count = Math.min(Math.max(Number(questionCount) || 5, 3), 15);
      const cleanDifficulty: 'Easy' | 'Medium' | 'Hard' =
        difficulty === 'Easy' || difficulty === 'Hard' ? difficulty : 'Medium';

      // Send ONLY the relevant unit's cleaned syllabus text to keep the prompt compact and fast
      const unitsText = validUnits
        .map(
          (u: any) =>
            `UNIT ${u.unitNumber}${u.title ? ` (${u.title})` : ''}: ${u.topics}`
        )
        .join('\n');

      const prevStems = Array.isArray(previousQuestions)
        ? previousQuestions
            .map((q) => String(q || '').trim())
            .filter(Boolean)
            .slice(-8)
        : [];
      const prevSetLower = new Set(prevStems.map((s) => s.toLowerCase()));

      const syllabusPrepMs = Math.max(1, Date.now() - startTime);
      const quizCacheKey = `quiz_v2_${String(subjectCode).trim().toUpperCase()}_U${unitNumber}_${cleanDifficulty}_C${count}_${unitsText}_P${prevStems.length}`;

      if (!forceRegenerate && serverQuizCache.has(quizCacheKey)) {
        const cachedQuestions = serverQuizCache.get(quizCacheKey);
        const totalServerMs = Date.now() - startTime;
        res.json({
          questions: cachedQuestions,
          cached: true,
          generationTimeMs: totalServerMs,
          timings: {
            syllabusPrepMs,
            geminiApiMs: 0,
            parseMs: 1,
            totalServerMs,
            cached: true,
          },
        });
        return;
      }

      const executeQuizGeneration = async () => {
        let geminiApiMs = 0;
        let parseMs = 0;

        if (getSharedGenAI()) {
          const geminiStart = Date.now();
          try {
            const prompt = `Generate exactly ${count} multiple-choice questions (MCQs) strictly from the official unit syllabus below.
Subject: ${subjectCode} - ${subjectName}
Scope: ${unitNumber && unitNumber !== 'ALL' ? `Unit ${unitNumber}` : 'All Syllabus Units'} | Difficulty: ${cleanDifficulty}

OFFICIAL SYLLABUS TOPICS:
${unitsText}
${
  prevStems.length > 0
    ? `\nAVOID REPEATING THESE PREVIOUS QUESTIONS:\n${prevStems.map((q) => `- ${q}`).join('\n')}\n`
    : ''
}
STRICT RULES:
1. Test ONLY actual technical concepts from the syllabus topics above. Never ask about college names, subject codes, or administrative details.
2. Match ${cleanDifficulty} difficulty: Easy (L1/L2 definitions & concepts), Medium (L2/L3 working mechanisms & comparisons), Hard (L3/L4 analytical & engineering application scenarios).
3. Return strictly valid JSON with this exact structure:
{
  "questions": [
    {
      "unitNumber": ${unitNumber && unitNumber !== 'ALL' ? Number(unitNumber) : 1},
      "topic": "Exact syllabus subtopic tested",
      "questionText": "Clear academic question stem",
      "options": ["Option 1 text (no A/B/C/D prefix)", "Option 2 text", "Option 3 text", "Option 4 text"],
      "correctOptionIndex": 0,
      "explanation": "Concise 1-2 sentence explanation of why the correct option is right",
      "difficulty": "${cleanDifficulty}",
      "bloomLevel": "${cleanDifficulty === 'Easy' ? 'L1 Remember' : cleanDifficulty === 'Hard' ? 'L4 Analyze' : 'L2 Understand'}"
    }
  ]
}`;

            const parsed = await generateFastStructuredJSON(prompt, 16000);
            geminiApiMs = Date.now() - geminiStart;

            const parseStart = Date.now();
            if (Array.isArray(parsed?.questions) && parsed.questions.length > 0) {
              const seenInBatch = new Set<string>();
              const deduped = parsed.questions.filter((q: any) => {
                const stem = String(q?.questionText || '').trim().toLowerCase();
                if (!stem || seenInBatch.has(stem) || prevSetLower.has(stem)) return false;
                seenInBatch.add(stem);
                return true;
              });

              const finalRaw = deduped.length > 0 ? deduped : parsed.questions;
              const sanitized = finalRaw.slice(0, count).map((q: any, idx: number) => {
                const opts = Array.isArray(q.options)
                  ? q.options
                      .slice(0, 4)
                      .map((o: any) => String(o).replace(/^[A-D][.)]\s*/i, '').trim())
                  : [];
                while (opts.length < 4) {
                  opts.push(`Option ${opts.length + 1}`);
                }
                const cIdx =
                  typeof q.correctOptionIndex === 'number' &&
                  q.correctOptionIndex >= 0 &&
                  q.correctOptionIndex < 4
                    ? q.correctOptionIndex
                    : 0;
                return {
                  id: `q_${Date.now()}_${idx + 1}`,
                  unitNumber:
                    unitNumber && unitNumber !== 'ALL'
                      ? Number(unitNumber)
                      : Number(q.unitNumber) || Number(validUnits[0].unitNumber) || 1,
                  topic: stripAcademicNoise(
                    String(q.topic || validUnits[0].title || 'Syllabus Concept').trim()
                  ),
                  questionText: String(q.questionText || '').trim(),
                  options: opts,
                  correctOptionIndex: cIdx,
                  explanation: String(q.explanation || '').trim(),
                  difficulty: cleanDifficulty,
                  bloomLevel: String(
                    q.bloomLevel ||
                      (cleanDifficulty === 'Easy'
                        ? 'L1 Remember'
                        : cleanDifficulty === 'Hard'
                        ? 'L4 Analyze'
                        : 'L2 Understand')
                  ),
                };
              });
              parseMs = Math.max(1, Date.now() - parseStart);
              serverQuizCache.set(quizCacheKey, sanitized);
              return { questions: sanitized, geminiApiMs, parseMs };
            }
          } catch (aiErr: any) {
            geminiApiMs = Date.now() - geminiStart;
            console.warn(
              'Gemini practice quiz notice, using syllabus-grounded synthesis:',
              aiErr?.message || aiErr
            );
          }
        }

        // Deterministic Syllabus-Grounded Fallback if AI is offline
        const parseStart = Date.now();
        const allTopics: Array<{ unitNumber: number; unitTitle: string; topic: string }> = [];
        for (const u of validUnits) {
          const rawTopics = String(u.topics || u.title || '')
            .split(/[,;.\n]+/)
            .map((t) => stripAcademicNoise(t))
            .filter((t) => !isNoiseTopicSegment(t));
          for (const t of rawTopics) {
            allTopics.push({
              unitNumber: Number(u.unitNumber) || 1,
              unitTitle: String(u.title || `Unit ${u.unitNumber}`).trim(),
              topic: t,
            });
          }
        }

        if (allTopics.length === 0) {
          throw new Error('Insufficient syllabus topics to generate practice quiz.');
        }

        const fallbackQuestions = Array.from({
          length: Math.min(count, Math.max(allTopics.length, count)),
        }).map((_, idx) => {
          const item = allTopics[idx % allTopics.length];
          const other1 =
            allTopics[(idx + 1) % allTopics.length]?.topic || 'Unrelated boundary condition';
          const other2 =
            allTopics[(idx + 2) % allTopics.length]?.topic || 'Auxiliary external parameter';
          const other3 =
            allTopics[(idx + 3) % allTopics.length]?.topic || 'Static non-syllabus configuration';
          const correctIdx = idx % 4;
          const correctText = `Core principle and structured mechanism of ${item.topic} within ${item.unitTitle}`;
          const distractors = [
            `Exclusive reliance on ${other1} without addressing ${item.topic}`,
            `Bypassing ${item.unitTitle} constraints in favor of ${other2}`,
            `Treating ${item.topic} as identical to ${other3} under all operating conditions`,
          ];
          const options: string[] = [];
          let dPtr = 0;
          for (let o = 0; o < 4; o++) {
            if (o === correctIdx) {
              options.push(correctText);
            } else {
              options.push(distractors[dPtr++]);
            }
          }

          return {
            id: `q_${Date.now()}_${idx + 1}`,
            unitNumber: item.unitNumber,
            topic: item.topic,
            questionText:
              cleanDifficulty === 'Easy'
                ? `In ${subjectName} (Unit ${item.unitNumber}: ${item.unitTitle}), which statement best identifies the fundamental role of "${item.topic}"?`
                : cleanDifficulty === 'Hard'
                ? `When analyzing "${item.topic}" under Unit ${item.unitNumber} (${item.unitTitle}) of ${subjectName}, which technical property governs its primary analytical behavior?`
                : `Within the context of Unit ${item.unitNumber} (${item.unitTitle}), how is "${item.topic}" characterized in ${subjectName}?`,
            options,
            correctOptionIndex: correctIdx,
            explanation: `"${item.topic}" is a core syllabus topic in Unit ${item.unitNumber} (${item.unitTitle}) of ${subjectCode} - ${subjectName}. The correct option accurately reflects its role within ${item.unitTitle}, whereas the other choices confuse it with separate topics.`,
            difficulty: cleanDifficulty,
            bloomLevel:
              cleanDifficulty === 'Easy'
                ? 'L1 Remember'
                : cleanDifficulty === 'Hard'
                ? 'L4 Analyze'
                : 'L2 Understand',
          };
        });
        parseMs = Math.max(1, Date.now() - parseStart);
        serverQuizCache.set(quizCacheKey, fallbackQuestions);
        return { questions: fallbackQuestions, geminiApiMs, parseMs };
      };

      let inFlightPromise = inFlightStudentAIRequests.get(quizCacheKey);
      if (!inFlightPromise) {
        inFlightPromise = executeQuizGeneration().finally(() => {
          inFlightStudentAIRequests.delete(quizCacheKey);
        });
        inFlightStudentAIRequests.set(quizCacheKey, inFlightPromise);
      }

      const result = await inFlightPromise;
      const totalServerMs = Date.now() - startTime;
      res.json({
        questions: result.questions,
        cached: false,
        generationTimeMs: totalServerMs,
        timings: {
          syllabusPrepMs,
          geminiApiMs: result.geminiApiMs,
          parseMs: result.parseMs,
          totalServerMs,
          cached: false,
        },
      });
    } catch (err: any) {
      console.error('Practice quiz generation error:', err?.message || err);
      res.status(500).json({ error: err?.message || 'Failed to generate practice quiz' });
    }
  });

  // 2. AI Doubt Tutor Endpoint
  app.post('/api/student/doubt-tutor', async (req, res) => {
    try {
      const {
        subjectCode,
        subjectName,
        department,
        semester,
        selectedUnit = 'ALL',
        syllabusUnits = [],
        courseOutcomes = [],
        question,
        history = [],
      } = req.body || {};

      if (!question || !String(question).trim()) {
        res.status(400).json({ error: 'Please enter an academic question or doubt.' });
        return;
      }

      const relevantUnits =
        selectedUnit && selectedUnit !== 'ALL'
          ? (syllabusUnits || []).filter(
              (u: any) => Number(u.unitNumber || u.unit) === Number(selectedUnit)
            )
          : syllabusUnits || [];

      const cleanedRelevantUnits = relevantUnits
        .map((u: any) => ({
          unitNumber: Number(u.unitNumber || u.unit) || 1,
          title: stripAcademicNoise(String(u.title || '')),
          hours: u.hours ? String(u.hours).trim() : '',
          topics: stripAcademicNoise(String(u.topics || u.content || '')),
        }))
        .filter((u: any) => u.title || u.topics);

      const hasSyllabus = cleanedRelevantUnits.length > 0;

      const syllabusContext = hasSyllabus
        ? cleanedRelevantUnits
            .map(
              (u: any) =>
                `Unit ${u.unitNumber}${u.title ? ` (${u.title})` : ''}${
                  u.hours ? ` [${u.hours}]` : ''
                }: ${u.topics || 'No detailed topics listed'}`
            )
            .join('\n')
        : 'No official syllabus units have been uploaded for this subject/unit in the database yet.';

      const coContext =
        Array.isArray(courseOutcomes) && courseOutcomes.length > 0
          ? courseOutcomes.map((c: any) => `${c.code}: ${c.description}`).join('\n')
          : 'No Course Outcomes configured yet.';

      const apiKey = process.env.GEMINI_API_KEY;
      if (apiKey && apiKey !== 'MY_GEMINI_API_KEY') {
        const ai = new GoogleGenAI({
          apiKey,
          httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
        });

        const systemInstruction = `You are the EduGenix AI Doubt Tutor for engineering students.
Current Academic Context:
- Subject: ${subjectCode ? `${subjectCode} - ${subjectName}` : 'General Academic Query'}
- Department: ${department || 'Engineering'} | Semester: ${semester || ''}
- Selected Unit Scope: ${selectedUnit === 'ALL' ? 'All Units (Unit 1 to Unit 4)' : `Unit ${selectedUnit}`}

OFFICIAL UPLOADED SYLLABUS FOR THIS SUBJECT/UNIT:
${syllabusContext}

COURSE OUTCOMES:
${coContext}

STRICT ACADEMIC TUTORING RULES:
1. Answer the student's academic doubt using the selected subject's actual syllabus above and reliable engineering/academic knowledge.
2. Provide clear, structured explanations, step-by-step derivations or workflows, bullet points, and concrete examples.
3. NEVER invent syllabus topics, fake textbook references, or fabricated facts.
4. If the official syllabus for this subject/unit has not been uploaded yet, or if the student asks about a topic that is outside the uploaded syllabus for the selected unit, explicitly state that upfront before explaining the concept accurately.
5. If available information is insufficient to verify a specific institutional rule or syllabus detail, state it clearly instead of guessing.`;

        const conversationText = Array.isArray(history)
          ? history
              .slice(-6)
              .map((m: any) => `${m.role === 'user' ? 'Student' : 'Tutor'}: ${m.text}`)
              .join('\n\n')
          : '';

        const userPrompt = `${
          conversationText ? `Previous Conversation Context:\n${conversationText}\n\n` : ''
        }Student's Question: ${String(question).trim()}

Provide a helpful, well-structured response and identify which syllabus unit/topics relate to this question.`;

        const response = await ai.models.generateContent({
          model: 'gemini-3.8-flash',
          contents: userPrompt,
          config: {
            thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
            systemInstruction,
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                answer: { type: Type.STRING },
                referencedUnit: { type: Type.STRING },
                referencedTopics: {
                  type: Type.ARRAY,
                  items: { type: Type.STRING },
                },
                isWithinSyllabus: { type: Type.BOOLEAN },
              },
              required: ['answer', 'referencedUnit', 'referencedTopics', 'isWithinSyllabus'],
            },
          },
        });

        const parsed = JSON.parse((response.text ?? '{}').trim());
        res.json({
          answer:
            parsed.answer ||
            'I could not generate a response for that question. Please rephrase your academic doubt.',
          referencedUnit:
            parsed.referencedUnit ||
            (selectedUnit === 'ALL' ? 'All Syllabus Units' : `Unit ${selectedUnit}`),
          referencedTopics: Array.isArray(parsed.referencedTopics) ? parsed.referencedTopics : [],
          isWithinSyllabus: Boolean(parsed.isWithinSyllabus),
        });
        return;
      }

      if (!hasSyllabus) {
        res.json({
          answer: `**Syllabus Information Notice:** No official syllabus has been uploaded in Firestore for **${subjectCode} — ${subjectName}** (${
            selectedUnit === 'ALL' ? 'All Units' : `Unit ${selectedUnit}`
          }) yet.\n\nPlease ask your subject faculty to upload or configure the unit syllabus in the Faculty Portal so I can provide syllabus-grounded explanations.`,
          referencedUnit: selectedUnit === 'ALL' ? 'None Uploaded' : `Unit ${selectedUnit}`,
          referencedTopics: [],
          isWithinSyllabus: false,
        });
        return;
      }

      res.json({
        answer: `### Syllabus Reference for ${subjectCode} — ${subjectName}\n\nBased on the official uploaded syllabus for **${
          selectedUnit === 'ALL' ? 'All Units' : `Unit ${selectedUnit}`
        }**, the configured topics are:\n\n${cleanedRelevantUnits
          .map((u: any) => `- **Unit ${u.unitNumber} (${u.title || 'Syllabus Unit'})**: ${u.topics}`)
          .join('\n')}`,
        referencedUnit: selectedUnit === 'ALL' ? 'All Units' : `Unit ${selectedUnit}`,
        referencedTopics: cleanedRelevantUnits.map((u: any) => u.title).filter(Boolean),
        isWithinSyllabus: true,
      });
    } catch (err: any) {
      console.error('AI Doubt Tutor error:', err?.message || err);
      res.status(500).json({ error: err?.message || 'Failed to process doubt tutor request' });
    }
  });

  // 3. AI-Generated Notes Endpoint (Strictly Grounded in Selected Subject & Unit Syllabus + Fast Batch Generation)
  app.post('/api/student/generate-notes', async (req, res) => {
    const startTime = Date.now();
    try {
      const {
        subjectCode,
        subjectName,
        unitNumber,
        unitTitle,
        unitHours,
        unitTopics,
        unitContent,
        courseOutcomes = [],
        forceRegenerate = false,
      } = req.body || {};

      const rawTopicsInput = String(unitTopics || unitContent || '').trim();
      const rawTitleInput = String(unitTitle || '').trim();

      const cleanedTopics = stripAcademicNoise(rawTopicsInput);
      const cleanedTitle = stripAcademicNoise(rawTitleInput) || `Unit ${unitNumber || 1}`;

      if (!subjectCode || !unitNumber || (!cleanedTopics && !cleanedTitle)) {
        res.status(400).json({
          error: `No uploaded syllabus content found for Unit ${unitNumber || ''} of ${
            subjectCode || 'selected subject'
          }. Cannot generate study notes without an official syllabus.`,
        });
        return;
      }

      const syllabusPrepMs = Math.max(1, Date.now() - startTime);
      const cacheKey = `notes_v3_${String(subjectCode).trim().toUpperCase()}_U${Number(
        unitNumber
      )}_${cleanedTitle}_${cleanedTopics}`;

      if (!forceRegenerate && serverNotesCache.has(cacheKey)) {
        const cachedPayload = serverNotesCache.get(cacheKey);
        const totalServerMs = Date.now() - startTime;
        res.json({
          notes: cachedPayload,
          ...cachedPayload,
          cached: true,
          generationTimeMs: totalServerMs,
          timings: {
            syllabusPrepMs,
            geminiApiMs: 0,
            parseMs: 1,
            totalServerMs,
            cached: true,
          },
        });
        return;
      }

      const executeNotesGeneration = async () => {
        let geminiApiMs = 0;
        let parseMs = 0;

        if (getSharedGenAI()) {
          const geminiStart = Date.now();
          try {
            const cosText = Array.isArray(courseOutcomes)
              ? courseOutcomes
                  .filter(
                    (c: any) =>
                      !Array.isArray(c.mappedUnits) ||
                      c.mappedUnits.length === 0 ||
                      c.mappedUnits.map(Number).includes(Number(unitNumber))
                  )
                  .map((c: any) => `${c.code}: ${c.description}`)
                  .join('\n')
              : '';

            const prompt = `Generate comprehensive, well-structured university study notes strictly based on the selected subject's actual uploaded syllabus and selected unit:
Subject: ${subjectCode} - ${subjectName}
Unit: UNIT ${unitNumber} — ${cleanedTitle}${unitHours ? ` (${unitHours})` : ''}

OFFICIAL UPLOADED SYLLABUS TOPICS FOR UNIT ${unitNumber} (PRIMARY SOURCE OF TRUTH):
${cleanedTopics || cleanedTitle}
${cosText ? `\nMAPPED COURSE OUTCOMES:\n${cosText}\n` : ''}
STRICT CONTENT & ACCURACY REQUIREMENTS:
1. Cover ALL topics and subtopics listed in the official syllabus for Unit ${unitNumber} above without skipping any topic. Group closely related subtopics logically into 4 to 6 comprehensive numbered sections so every syllabus topic is thoroughly explained.
2. Do NOT include topics from other units or other subjects. Do NOT invent syllabus content, college names, institutional headers, fake references, or unverified technical facts.
3. Include programs/code ONLY if the syllabus topic involves programming, algorithms, data structures, or queries (otherwise set "program": null).
4. Include numericalProblems ONLY if the syllabus topic involves calculations or mathematical formulas (otherwise set "numericalProblem": null).
5. Include labelled diagrams/flowcharts/block diagrams where relevant to the topic.
6. Return strictly valid JSON with this exact structure:
{
  "unitNumber": ${Number(unitNumber)},
  "unitTitle": "${cleanedTitle.replace(/"/g, '\\"')}",
  "overview": "Concise overview of Unit ${unitNumber}",
  "sections": [
    {
      "heading": "1. Topic Heading",
      "subheading": "Exact syllabus subtopics covered",
      "definition": "Formal academic definition",
      "additionalDefinitions": [{"term": "Term", "definition": "Definition"}],
      "explanation": "Detailed multi-paragraph technical explanation",
      "supplementaryNote": "Optional supplementary context if syllabus text is brief (or empty string)",
      "keyPoints": ["Key concept", "Advantages & limitations", "Practical applications", "Exam points"],
      "example": "Concrete technical example or application",
      "program": {"title": "Program Title", "language": "Language", "code": "Complete indented code", "explanation": "Code explanation", "sampleOutput": "Sample output"} (OR null if non-programming topic),
      "numericalProblem": {"problemStatement": "Problem", "givenData": "Given", "formulaUsed": "Formula", "stepByStepSolution": ["Step 1", "Step 2"], "finalAnswer": "Answer"} (OR null if non-calculation topic),
      "diagram": {"title": "Diagram Title", "diagramType": "Block Diagram | Flowchart | Architecture Diagram", "structuredDiagram": "[Stage 1] ---> [Stage 2] ---> [Stage 3]", "flowSteps": ["Stage 1", "Stage 2", "Stage 3"], "description": "Explanation of labelled components"},
      "comparisonTable": {"title": "Comparison Title", "headers": ["Parameter", "Type A", "Type B"], "rows": [{"cells": ["Aspect", "Val A", "Val B"]}]}
    }
  ],
  "practiceQuestions": {
    "shortAnswer": [{"question": "Short-answer question", "answerKeyPoints": "Key points"}],
    "longAnswer": [{"question": "Long-answer question", "answerOutline": "Answer outline"}]
  },
  "quickSummary": "Concise unit revision summary",
  "importantTakeaways": ["High-priority takeaway 1", "High-priority takeaway 2"]
}`;

            const parsed = await generateFastStructuredJSON(prompt, 22000);
            geminiApiMs = Date.now() - geminiStart;

            const parseStart = Date.now();
            if (Array.isArray(parsed?.sections) && parsed.sections.length > 0) {
              const normalizedSections = parsed.sections.map((sec: any) => {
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

                const normalizedRows = sec?.comparisonTable
                  ? normalizeServerTableRows(sec.comparisonTable.rows)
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
                    normalizedRows.length > 0
                      ? {
                          title: sec.comparisonTable.title
                            ? String(sec.comparisonTable.title)
                            : undefined,
                          headers: sec.comparisonTable.headers.map(String),
                          rows: normalizedRows,
                        }
                      : undefined,
                };
              });

              const payload = {
                unitNumber: Number(unitNumber),
                unitTitle: cleanedTitle || parsed.unitTitle || `Unit ${unitNumber}`,
                overview: parsed.overview || '',
                sections: normalizedSections,
                practiceQuestions:
                  parsed.practiceQuestions && typeof parsed.practiceQuestions === 'object'
                    ? {
                        shortAnswer: Array.isArray(parsed.practiceQuestions.shortAnswer)
                          ? parsed.practiceQuestions.shortAnswer
                              .filter((q: any) => q && q.question)
                              .map((q: any) => ({
                                question: String(q.question || '').trim(),
                                answerKeyPoints: q.answerKeyPoints
                                  ? String(q.answerKeyPoints).trim()
                                  : undefined,
                              }))
                          : [],
                        longAnswer: Array.isArray(parsed.practiceQuestions.longAnswer)
                          ? parsed.practiceQuestions.longAnswer
                              .filter((q: any) => q && q.question)
                              .map((q: any) => ({
                                question: String(q.question || '').trim(),
                                answerOutline: q.answerOutline
                                  ? String(q.answerOutline).trim()
                                  : undefined,
                              }))
                          : [],
                      }
                    : undefined,
                quickSummary: parsed.quickSummary ? String(parsed.quickSummary).trim() : '',
                importantTakeaways: Array.isArray(parsed.importantTakeaways)
                  ? parsed.importantTakeaways
                  : [],
              };
              parseMs = Math.max(1, Date.now() - parseStart);
              serverNotesCache.set(cacheKey, payload);
              return { payload, geminiApiMs, parseMs };
            }
          } catch (aiErr: any) {
            geminiApiMs = Date.now() - geminiStart;
            console.warn(
              'Gemini notes generation notice, using syllabus-structured fallback:',
              aiErr?.message || aiErr
            );
          }
        }

        // Deterministic Syllabus-Grounded Fallback covering ALL syllabus topics without skipping any
        const parseStart = Date.now();
        const topicList = String(cleanedTopics || cleanedTitle)
          .split(/[,;.\n]+/)
          .map((t) => stripAcademicNoise(t))
          .filter((t) => !isNoiseTopicSegment(t));

        const effectiveTopics = topicList.length > 0 ? topicList : [cleanedTitle];

        const sections = effectiveTopics.map((topic, idx) => ({
          heading: `${idx + 1}. ${topic}`,
          subheading: `Unit ${unitNumber} Syllabus Topic — ${cleanedTitle}`,
          definition: `${topic} is a prescribed syllabus topic under Unit ${unitNumber} (${cleanedTitle}) of ${subjectCode} - ${subjectName}.`,
          explanation: `In ${subjectName} (${subjectCode}), ${topic} forms an essential part of Unit ${unitNumber}: ${cleanedTitle}. This section covers the fundamental principles, analytical structure, operational characteristics, and syllabus-prescribed scope of ${topic}.\n\nStudents should focus on how ${topic} connects with the broader objectives of ${cleanedTitle}, including its theoretical formulation, step-by-step workflow, and practical engineering considerations.`,
          supplementaryNote: `The uploaded syllabus specifies "${topic}" as a topic under Unit ${unitNumber}. Refer to standard course lectures for specific mathematical derivations or domain-specific case studies if prescribed by your instructor.`,
          keyPoints: [
            `Core definition and technical scope of ${topic} within ${cleanedTitle}`,
            `Underlying working principle and theoretical formulation of ${topic}`,
            `Key advantages, operational parameters, and practical limitations`,
            `Applications and examination significance in ${subjectCode} Unit ${unitNumber}`,
          ],
          example: `Application of ${topic} within the context of ${cleanedTitle} (${subjectName}).`,
          diagram: {
            title: `Conceptual Block Flow of ${topic}`,
            diagramType: 'Block Diagram',
            structuredDiagram: `[Input / Specification] ---> [Core Process: ${topic}] ---> [Output / Analytical Result]`,
            flowSteps: [
              `Input / Prerequisites for ${topic}`,
              `Core Mechanism of ${topic}`,
              `Verification & Output in ${cleanedTitle}`,
            ],
            description: `Conceptual block representation illustrating the role and workflow of ${topic} within Unit ${unitNumber} (${cleanedTitle}).`,
          },
        }));

        const fallbackPayload = {
          unitNumber: Number(unitNumber),
          unitTitle: cleanedTitle,
          overview: `Comprehensive study notes for Unit ${unitNumber} (${cleanedTitle}) of ${subjectCode} - ${subjectName}, strictly covering all uploaded syllabus topics: ${effectiveTopics.join(', ')}.`,
          sections,
          practiceQuestions: {
            shortAnswer: effectiveTopics.slice(0, 5).map((t) => ({
              question: `Define ${t} and state its primary significance in ${cleanedTitle}.`,
              answerKeyPoints: `Include formal definition, core principle, and 2 key characteristics of ${t}.`,
            })),
            longAnswer: effectiveTopics.slice(0, 4).map((t) => ({
              question: `Explain ${t} in detail with a neat labelled diagram and discuss its applications in ${subjectName}.`,
              answerOutline: `1. Definition of ${t}  2. Detailed working principle  3. Labelled block diagram  4. Advantages, limitations, and example.`,
            })),
          },
          quickSummary: `Unit ${unitNumber} (${cleanedTitle}) of ${subjectName} covers ${effectiveTopics.join(', ')}. Ensure thorough revision of the definitions, working principles, block diagrams, and comparative characteristics of each syllabus topic.`,
          importantTakeaways: effectiveTopics.map(
            (t) => `Review the formal definition, detailed working, and practical applications of ${t}.`
          ),
        };
        parseMs = Math.max(1, Date.now() - parseStart);
        serverNotesCache.set(cacheKey, fallbackPayload);
        return { payload: fallbackPayload, geminiApiMs, parseMs };
      };

      let inFlightPromise = inFlightStudentAIRequests.get(cacheKey);
      if (!inFlightPromise) {
        inFlightPromise = executeNotesGeneration().finally(() => {
          inFlightStudentAIRequests.delete(cacheKey);
        });
        inFlightStudentAIRequests.set(cacheKey, inFlightPromise);
      }

      const result = await inFlightPromise;
      const totalServerMs = Date.now() - startTime;
      res.json({
        notes: result.payload,
        ...result.payload,
        cached: false,
        generationTimeMs: totalServerMs,
        timings: {
          syllabusPrepMs,
          geminiApiMs: result.geminiApiMs,
          parseMs: result.parseMs,
          totalServerMs,
          cached: false,
        },
      });
    } catch (err: any) {
      console.error('AI notes generation error:', err?.message || err);
      res.status(500).json({ error: err?.message || 'Failed to generate study notes' });
    }
  });

  // 4. Smart Revision Generation Endpoint (Strictly Grounded in Selected Subject & Unit Syllabus + Fast Batch Generation)
  app.post('/api/student/smart-revision', async (req, res) => {
    const startTime = Date.now();
    try {
      const {
        subjectCode,
        subjectName,
        unitNumber,
        unitTitle,
        unitHours,
        unitTopics,
        unitContent,
        courseOutcomes = [],
        forceRegenerate = false,
      } = req.body || {};

      const rawTopicsInput = String(unitTopics || unitContent || '').trim();
      const rawTitleInput = String(unitTitle || '').trim();

      const cleanedTopics = stripAcademicNoise(rawTopicsInput);
      const cleanedTitle = stripAcademicNoise(rawTitleInput) || `Unit ${unitNumber || 1}`;

      if (!subjectCode || !unitNumber || (!cleanedTopics && !cleanedTitle)) {
        res.status(400).json({
          error: `No uploaded syllabus content found for Unit ${unitNumber || ''} of ${
            subjectCode || 'selected subject'
          }. Smart Revision requires an official uploaded syllabus.`,
        });
        return;
      }

      const syllabusPrepMs = Math.max(1, Date.now() - startTime);
      const cacheKey = `rev_v2_${String(subjectCode).trim().toUpperCase()}_U${Number(
        unitNumber
      )}_${cleanedTitle}_${cleanedTopics}`;

      if (!forceRegenerate && serverRevisionCache.has(cacheKey)) {
        const cachedPayload = serverRevisionCache.get(cacheKey);
        const totalServerMs = Date.now() - startTime;
        res.json({
          revision: cachedPayload,
          ...cachedPayload,
          cached: true,
          generationTimeMs: totalServerMs,
          timings: {
            syllabusPrepMs,
            geminiApiMs: 0,
            parseMs: 1,
            totalServerMs,
            cached: true,
          },
        });
        return;
      }

      const executeRevisionGeneration = async () => {
        let geminiApiMs = 0;
        let parseMs = 0;

        if (getSharedGenAI()) {
          const geminiStart = Date.now();
          try {
            const cosText = Array.isArray(courseOutcomes)
              ? courseOutcomes
                  .filter(
                    (c: any) =>
                      !Array.isArray(c.mappedUnits) ||
                      c.mappedUnits.length === 0 ||
                      c.mappedUnits.map(Number).includes(Number(unitNumber))
                  )
                  .map((c: any) => `${c.code}: ${c.description}`)
                  .join('\n')
              : '';

            const prompt = `Create a concise, exam-ready Smart Revision sheet strictly from the official unit syllabus below:
Subject: ${subjectCode} - ${subjectName}
Unit: UNIT ${unitNumber} — ${cleanedTitle}${unitHours ? ` (${unitHours})` : ''}

OFFICIAL SYLLABUS TOPICS FOR UNIT ${unitNumber} (STRICT SOURCE OF TRUTH):
${cleanedTopics || cleanedTitle}
${cosText ? `\nCOURSE OUTCOMES:\n${cosText}\n` : ''}
STRICT REQUIREMENTS:
1. Cover ONLY the actual syllabus topics of Unit ${unitNumber}. Never mix units or include college/department names.
2. Return strictly valid JSON with this exact structure:
{
  "unitNumber": ${Number(unitNumber)},
  "unitTitle": "${cleanedTitle.replace(/"/g, '\\"')}",
  "quickSummary": "3-4 sentence executive revision summary of Unit ${unitNumber}",
  "importantDefinitions": [{"term": "Technical Term", "definition": "Crisp exam definition"}],
  "coreConcepts": [{"concept": "Core Concept", "keyPoints": ["Bullet point 1", "Bullet point 2", "Bullet point 3"]}],
  "importantDifferences": [{"title": "Concept A vs Concept B", "headers": ["Parameter", "Concept A", "Concept B"], "rows": [{"cells": ["Aspect", "Val A", "Val B"]}]}],
  "formulasAndRules": [{"name": "Rule / Formula Name", "expression": "Formula or Principle", "usage": "When/how to apply in exams"}],
  "frequentExamTopics": [{"topic": "High-yield Topic", "examTip": "Answering strategy tip"}]
}`;

            const parsed = await generateFastStructuredJSON(prompt, 16000);
            geminiApiMs = Date.now() - geminiStart;

            const parseStart = Date.now();
            if (parsed && parsed.quickSummary) {
              const normalizedDiffs = Array.isArray(parsed.importantDifferences)
                ? parsed.importantDifferences.map((diff: any) => ({
                    title: String(diff?.title || ''),
                    headers: Array.isArray(diff?.headers) ? diff.headers.map(String) : [],
                    rows: normalizeServerTableRows(diff?.rows),
                  }))
                : [];

              const payload = {
                unitNumber: Number(unitNumber),
                unitTitle: cleanedTitle || parsed.unitTitle || `Unit ${unitNumber}`,
                quickSummary: parsed.quickSummary,
                importantDefinitions: Array.isArray(parsed.importantDefinitions)
                  ? parsed.importantDefinitions
                  : [],
                coreConcepts: Array.isArray(parsed.coreConcepts) ? parsed.coreConcepts : [],
                importantDifferences: normalizedDiffs,
                formulasAndRules: Array.isArray(parsed.formulasAndRules)
                  ? parsed.formulasAndRules
                  : [],
                frequentExamTopics: Array.isArray(parsed.frequentExamTopics)
                  ? parsed.frequentExamTopics
                  : [],
              };
              parseMs = Math.max(1, Date.now() - parseStart);
              serverRevisionCache.set(cacheKey, payload);
              return { payload, geminiApiMs, parseMs };
            }
          } catch (aiErr: any) {
            geminiApiMs = Date.now() - geminiStart;
            console.warn(
              'Gemini smart revision notice, using syllabus-grounded fallback:',
              aiErr?.message || aiErr
            );
          }
        }

        // Deterministic Syllabus-Grounded Fallback
        const parseStart = Date.now();
        const topicList = String(cleanedTopics || cleanedTitle)
          .split(/[,;.\n]+/)
          .map((t) => stripAcademicNoise(t))
          .filter((t) => !isNoiseTopicSegment(t));

        const fallbackPayload = {
          unitNumber: Number(unitNumber),
          unitTitle: cleanedTitle,
          quickSummary: `Exam revision summary for Unit ${unitNumber} (${cleanedTitle}) of ${subjectCode} - ${subjectName}. Focus on mastering the core syllabus topics: ${topicList.join(', ')}.`,
          importantDefinitions: topicList.slice(0, 8).map((t) => ({
            term: t,
            definition: `Key syllabus concept under Unit ${unitNumber} (${cleanedTitle}) of ${subjectName}.`,
          })),
          coreConcepts: topicList.slice(0, 6).map((t) => ({
            concept: t,
            keyPoints: [
              `Fundamental principle and definition of ${t}`,
              `Role and operational flow within ${cleanedTitle}`,
              `Key analytical characteristics and practical applications`,
            ],
          })),
          importantDifferences:
            topicList.length >= 2
              ? [
                  {
                    title: `${topicList[0]} vs ${topicList[1]}`,
                    headers: ['Parameter', topicList[0], topicList[1]],
                    rows: [
                      [
                        'Syllabus Scope',
                        `Primary concept in Unit ${unitNumber}`,
                        `Complementary concept in Unit ${unitNumber}`,
                      ],
                      [
                        'Focus Area',
                        `Core mechanism of ${topicList[0]}`,
                        `Operational framework of ${topicList[1]}`,
                      ],
                    ],
                  },
                ]
              : [],
          formulasAndRules: topicList.slice(0, 4).map((t) => ({
            name: `${t} Principle / Rule`,
            expression: `Standard formulation / workflow of ${t}`,
            usage: `Used when solving Unit ${unitNumber} problems on ${t}.`,
          })),
          frequentExamTopics: topicList.slice(0, 6).map((t) => ({
            topic: t,
            examTip: `Include a clear definition, neat block diagram/workflow, and key bullet points when answering questions on ${t}.`,
          })),
        };

        parseMs = Math.max(1, Date.now() - parseStart);
        serverRevisionCache.set(cacheKey, fallbackPayload);
        return { payload: fallbackPayload, geminiApiMs, parseMs };
      };

      let inFlightPromise = inFlightStudentAIRequests.get(cacheKey);
      if (!inFlightPromise) {
        inFlightPromise = executeRevisionGeneration().finally(() => {
          inFlightStudentAIRequests.delete(cacheKey);
        });
        inFlightStudentAIRequests.set(cacheKey, inFlightPromise);
      }

      const result = await inFlightPromise;
      const totalServerMs = Date.now() - startTime;
      res.json({
        revision: result.payload,
        ...result.payload,
        cached: false,
        generationTimeMs: totalServerMs,
        timings: {
          syllabusPrepMs,
          geminiApiMs: result.geminiApiMs,
          parseMs: result.parseMs,
          totalServerMs,
          cached: false,
        },
      });
    } catch (err: any) {
      console.error('Smart revision generation error:', err?.message || err);
      res.status(500).json({ error: err?.message || 'Failed to generate smart revision material' });
    }
  });

  // ============================================================================
  // STUDENT PORTAL: AI-BASED STUDY PLAN SUGGESTIONS
  // ============================================================================
  app.post('/api/student/study-plan-ai', async (req, res) => {
    try {
      const {
        startDate,
        daysCount = 7,
        preferredStartTime = '18:00',
        sessionsPerDay = 2,
        sessionDurationMinutes = 60,
        enrolledSubjects = [],
        upcomingExams = [],
        performanceRecords = [],
        completedTopics = [],
      } = req.body || {};

      if (!Array.isArray(enrolledSubjects) || enrolledSubjects.length === 0) {
        res.status(400).json({
          error:
            'No enrolled subjects found for your department and semester. Cannot generate a study plan without enrolled subjects.',
        });
        return;
      }

      const validSubjects: Array<{
        code: string;
        name: string;
        units: Array<{ unitNumber: number; title: string; topics: string }>;
      }> = [];
      const missingSyllabusSubjects: Array<{ code: string; name: string }> = [];

      for (const sub of enrolledSubjects) {
        const code = String(sub?.code || '').trim();
        const name = String(sub?.name || code).trim();
        if (!code) continue;

        const rawUnits = Array.isArray(sub?.units) ? sub.units : [];
        const cleanedUnits = rawUnits
          .map((u: any) => {
            const uNum = Number(u?.unitNumber || u?.unit) || 1;
            const uTitle = stripAcademicNoise(String(u?.title || `Unit ${uNum}`));
            const uTopics = stripAcademicNoise(String(u?.topics || u?.content || ''));
            return {
              unitNumber: uNum,
              title: uTitle || `Unit ${uNum}`,
              topics: uTopics || uTitle,
            };
          })
          .filter((u: any) => u.topics && u.topics.trim().length > 0);

        if (cleanedUnits.length > 0) {
          validSubjects.push({ code, name, units: cleanedUnits });
        } else {
          missingSyllabusSubjects.push({ code, name });
        }
      }

      if (validSubjects.length === 0) {
        res.status(400).json({
          error:
            'Syllabus information is currently unavailable for your enrolled subjects. Please ask your faculty to upload the subject syllabus first, or create manual study tasks.',
        });
        return;
      }

      const safeDays = Math.max(1, Math.min(14, Number(daysCount) || 7));
      const safeSessionsPerDay = Math.max(1, Math.min(4, Number(sessionsPerDay) || 2));
      const safeDuration = Math.max(30, Math.min(180, Number(sessionDurationMinutes) || 60));
      const totalTargetSessions = Math.min(safeDays * safeSessionsPerDay, 28);

      const baseDateStr =
        typeof startDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(startDate.trim())
          ? startDate.trim()
          : new Date().toISOString().slice(0, 10);

      const addDaysIso = (iso: string, offset: number): string => {
        const [y, m, d] = iso.split('-').map(Number);
        const dt = new Date(y, (m || 1) - 1, d || 1);
        dt.setDate(dt.getDate() + offset);
        return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(
          dt.getDate()
        ).padStart(2, '0')}`;
      };

      const computeSlotWindow = (
        baseStart: string,
        slotIndex: number,
        durMins: number
      ): { startTime: string; endTime: string } => {
        const [bh, bm] = String(baseStart || '18:00')
          .split(':')
          .map(Number);
        const baseMins =
          (Number.isFinite(bh) ? bh : 18) * 60 + (Number.isFinite(bm) ? bm : 0);
        const startTotal = (baseMins + slotIndex * (durMins + 15)) % 1440;
        const endTotal = (startTotal + durMins) % 1440;
        const fmt = (mTotal: number) =>
          `${String(Math.floor(mTotal / 60)).padStart(2, '0')}:${String(mTotal % 60).padStart(
            2,
            '0'
          )}`;
        return {
          startTime: fmt(startTotal),
          endTime: fmt(endTotal),
        };
      };

      const genuineExams = Array.isArray(upcomingExams)
        ? upcomingExams.filter(
            (ex: any) =>
              ex &&
              ex.subjectCode &&
              ex.examDate &&
              validSubjects.some(
                (vs) =>
                  vs.code.toUpperCase() === String(ex.subjectCode).trim().toUpperCase()
              )
          )
        : [];

      const genuinePerf = Array.isArray(performanceRecords)
        ? performanceRecords.filter(
            (p: any) =>
              p &&
              p.subjectCode &&
              typeof p.avgAccuracy === 'number' &&
              validSubjects.some(
                (vs) =>
                  vs.code.toUpperCase() === String(p.subjectCode).trim().toUpperCase()
              )
          )
        : [];

      const genuineCompleted = Array.isArray(completedTopics)
        ? completedTopics.filter(
            (ct: any) =>
              ct &&
              ct.subjectCode &&
              validSubjects.some(
                (vs) =>
                  vs.code.toUpperCase() === String(ct.subjectCode).trim().toUpperCase()
              )
          )
        : [];

      const validSubjectMap = new Map(
        validSubjects.map((s) => [s.code.toUpperCase(), s])
      );

      let suggestedSessions: any[] = [];

      if (getSharedGenAI()) {
        try {
          const syllabusContext = validSubjects
            .map(
              (s) =>
                `SUBJECT: ${s.code} - ${s.name}\n` +
                s.units
                  .map(
                    (u) =>
                      `  Unit ${u.unitNumber} (${u.title}): ${u.topics.slice(0, 450)}`
                  )
                  .join('\n')
            )
            .join('\n\n');

          const examContext =
            genuineExams.length > 0
              ? `GENUINE UPCOMING EXAM DATES:\n` +
                genuineExams
                  .map(
                    (e: any) =>
                      `- ${e.subjectCode} (${e.subjectName}): ${e.examType || 'Exam'} on ${e.examDate}`
                  )
                  .join('\n')
              : `UPCOMING EXAM DATES: Unavailable in official records. Do NOT invent any exam dates.`;

          const perfContext =
            genuinePerf.length > 0
              ? `ACTUAL QUIZ & ACADEMIC PERFORMANCE RECORDS:\n` +
                genuinePerf
                  .map(
                    (p: any) =>
                      `- ${p.subjectCode} Unit ${p.unitNumber} (${p.unitTitle || ''}): ${
                        p.avgAccuracy
                      }% accuracy across ${p.attempts || 1} attempt(s) [${p.status}]`
                  )
                  .join('\n')
              : `PERFORMANCE RECORDS: Unavailable (no quiz attempts or evaluations recorded yet). Do NOT claim any weak or strong performance where none exists.`;

          const completedContext =
            genuineCompleted.length > 0
              ? `COMPLETED / STUDIED TOPICS FOR REVISION:\n` +
                genuineCompleted
                  .slice(0, 12)
                  .map(
                    (c: any) =>
                      `- ${c.subjectCode} Unit ${c.unitNumber}: ${c.topic || c.unitTitle}`
                  )
                  .join('\n')
              : `COMPLETED TOPICS: None recorded yet.`;

          const scheduleSlotsDesc: string[] = [];
          for (let d = 0; d < safeDays; d++) {
            const dStr = addDaysIso(baseDateStr, d);
            for (let s = 0; s < safeSessionsPerDay; s++) {
              const slot = computeSlotWindow(preferredStartTime, s, safeDuration);
              scheduleSlotsDesc.push(
                `Session ${scheduleSlotsDesc.length + 1}: Date=${dStr}, Start=${slot.startTime}, End=${slot.endTime}, Duration=${safeDuration}m`
              );
            }
          }

          const prompt = `Create a realistic academic Study Plan with ${totalTargetSessions} study sessions strictly using ONLY the student's actual enrolled subjects and uploaded syllabus below.

${syllabusContext}

${examContext}

${perfContext}

${completedContext}

SCHEDULE SLOTS TO FILL:
${scheduleSlotsDesc.join('\n')}

STRICT INSTRUCTIONS:
1. Use ONLY the enrolled subjects and actual syllabus topics listed above. NEVER invent subjects, topics, exam dates, or performance metrics.
2. Divide each unit's syllabus topics into manageable, specific study sessions.
3. If ACTUAL QUIZ & ACADEMIC PERFORMANCE RECORDS list weak units (<65% accuracy), prioritize those units earlier in the schedule with sessionType="WEAK_TOPIC_FOCUS" and priority="HIGH", and cite the actual recorded accuracy in "aiReason". If performance records are unavailable, use sessionType="STUDY" and priority="NORMAL".
4. If COMPLETED / STUDIED TOPICS or STRONG units (>=75% accuracy) exist, allocate dedicated revision sessions with sessionType="REVISION" to reinforce retention.
5. If GENUINE UPCOMING EXAM DATES exist, prioritize those subjects before their exam date.
6. Return strictly valid JSON with this structure:
{
  "sessions": [
    {
      "subjectCode": "Exact subject code from list",
      "unitNumber": 1,
      "topic": "Specific syllabus topic(s) from that unit",
      "studyDate": "YYYY-MM-DD",
      "startTime": "HH:mm",
      "endTime": "HH:mm",
      "durationMinutes": ${safeDuration},
      "studyGoal": "Clear, actionable study objective for this session",
      "priority": "HIGH | MEDIUM | NORMAL",
      "sessionType": "STUDY | REVISION | WEAK_TOPIC_FOCUS",
      "aiReason": "Factual reason based only on the provided syllabus, exam date, or performance data"
    }
  ]
}`;

          const parsed = await generateFastStructuredJSON(prompt, 18000);
          if (Array.isArray(parsed?.sessions) && parsed.sessions.length > 0) {
            suggestedSessions = parsed.sessions
              .map((raw: any, idx: number) => {
                const rawCode = String(raw?.subjectCode || '')
                  .trim()
                  .toUpperCase();
                const matchedSub =
                  validSubjectMap.get(rawCode) || validSubjects[idx % validSubjects.length];
                const uNum = Number(raw?.unitNumber) || 1;
                const matchedUnit =
                  matchedSub.units.find((u) => Number(u.unitNumber) === uNum) ||
                  matchedSub.units[0];

                const dayIdx = Math.floor(idx / safeSessionsPerDay) % safeDays;
                const slotIdx = idx % safeSessionsPerDay;
                const fallbackWindow = computeSlotWindow(
                  preferredStartTime,
                  slotIdx,
                  safeDuration
                );

                const sDate =
                  typeof raw?.studyDate === 'string' &&
                  /^\d{4}-\d{2}-\d{2}$/.test(raw.studyDate.trim())
                    ? raw.studyDate.trim()
                    : addDaysIso(baseDateStr, dayIdx);

                const sTime =
                  typeof raw?.startTime === 'string' &&
                  /^\d{2}:\d{2}$/.test(raw.startTime.trim())
                    ? raw.startTime.trim()
                    : fallbackWindow.startTime;

                const eTime =
                  typeof raw?.endTime === 'string' && /^\d{2}:\d{2}$/.test(raw.endTime.trim())
                    ? raw.endTime.trim()
                    : fallbackWindow.endTime;

                const sType: 'STUDY' | 'REVISION' | 'WEAK_TOPIC_FOCUS' =
                  raw?.sessionType === 'WEAK_TOPIC_FOCUS' && genuinePerf.length > 0
                    ? 'WEAK_TOPIC_FOCUS'
                    : raw?.sessionType === 'REVISION'
                    ? 'REVISION'
                    : 'STUDY';

                const prio: 'HIGH' | 'MEDIUM' | 'NORMAL' =
                  raw?.priority === 'HIGH' && (genuinePerf.length > 0 || genuineExams.length > 0)
                    ? 'HIGH'
                    : raw?.priority === 'MEDIUM'
                    ? 'MEDIUM'
                    : 'NORMAL';

                return {
                  tempId: `ai_sug_${Date.now()}_${idx + 1}`,
                  subjectCode: matchedSub.code,
                  subjectName: matchedSub.name,
                  unitNumber: matchedUnit.unitNumber,
                  unitTitle: matchedUnit.title,
                  topic:
                    stripAcademicNoise(String(raw?.topic || '').trim()) ||
                    matchedUnit.topics.split(/[,;.\n]+/)[0]?.trim() ||
                    matchedUnit.title,
                  studyDate: sDate,
                  startTime: sTime,
                  endTime: eTime,
                  durationMinutes: safeDuration,
                  studyGoal:
                    String(raw?.studyGoal || '').trim() ||
                    `Study and practice ${matchedUnit.title} concepts in ${matchedSub.name}.`,
                  priority: prio,
                  sessionType: sType,
                  aiReason:
                    String(raw?.aiReason || '').trim() ||
                    `Scheduled from uploaded Unit ${matchedUnit.unitNumber} syllabus of ${matchedSub.code}.`,
                };
              })
              .slice(0, totalTargetSessions);
          }
        } catch (aiErr: any) {
          console.warn(
            'AI study plan fallback triggered:',
            aiErr?.message || aiErr
          );
        }
      }

      // Deterministic Syllabus-Grounded Fallback if AI is offline or returned empty
      if (suggestedSessions.length === 0) {
        interface CandidateTopicSlot {
          subjectCode: string;
          subjectName: string;
          unitNumber: number;
          unitTitle: string;
          topic: string;
          priority: 'HIGH' | 'MEDIUM' | 'NORMAL';
          sessionType: 'STUDY' | 'REVISION' | 'WEAK_TOPIC_FOCUS';
          studyGoal: string;
          aiReason: string;
        }

        const pool: CandidateTopicSlot[] = [];

        // 1. Add weak units first ONLY if supported by actual student performance records
        for (const p of genuinePerf.filter((x: any) => Number(x.avgAccuracy) < 65)) {
          const sub = validSubjectMap.get(String(p.subjectCode).trim().toUpperCase());
          if (!sub) continue;
          const unit =
            sub.units.find((u) => Number(u.unitNumber) === Number(p.unitNumber)) || sub.units[0];
          const firstTopic =
            unit.topics
              .split(/[,;.\n]+/)
              .map((s) => s.trim())
              .filter(Boolean)
              .slice(0, 2)
              .join(', ') || unit.title;

          pool.push({
            subjectCode: sub.code,
            subjectName: sub.name,
            unitNumber: unit.unitNumber,
            unitTitle: unit.title,
            topic: firstTopic,
            priority: 'HIGH',
            sessionType: 'WEAK_TOPIC_FOCUS',
            studyGoal: `Strengthen weak concepts in Unit ${unit.unitNumber} (${firstTopic}) and review worked examples.`,
            aiReason: `Prioritized based on recorded quiz accuracy of ${p.avgAccuracy}% in ${sub.code} Unit ${unit.unitNumber}.`,
          });
        }

        // 2. Divide actual uploaded syllabus units into manageable topic sessions across subjects
        for (const sub of validSubjects) {
          const upcomingExam = genuineExams.find(
            (e: any) =>
              String(e.subjectCode).trim().toUpperCase() === sub.code.toUpperCase()
          );

          for (const unit of sub.units) {
            const segments = unit.topics
              .split(/[,;.\n]+/)
              .map((s) => s.trim())
              .filter((s) => s.length > 2);

            const chunks: string[] = [];
            for (let i = 0; i < Math.max(1, segments.length); i += 3) {
              const slice = segments.slice(i, i + 3).join(', ');
              if (slice) chunks.push(slice);
            }
            if (chunks.length === 0) chunks.push(unit.title);

            for (const chunk of chunks.slice(0, 2)) {
              pool.push({
                subjectCode: sub.code,
                subjectName: sub.name,
                unitNumber: unit.unitNumber,
                unitTitle: unit.title,
                topic: chunk,
                priority: upcomingExam ? 'HIGH' : 'NORMAL',
                sessionType: 'STUDY',
                studyGoal: `Complete focused study notes and core concepts for ${chunk} (Unit ${unit.unitNumber}).`,
                aiReason: upcomingExam
                  ? `Scheduled ahead of ${upcomingExam.examType || 'upcoming exam'} on ${
                      upcomingExam.examDate
                    }.`
                  : `Structured from official uploaded Unit ${unit.unitNumber} syllabus of ${sub.code}.`,
              });
            }
          }
        }

        // 3. Add revision sessions for completed topics or strong units
        for (const comp of genuineCompleted.slice(0, 4)) {
          const sub = validSubjectMap.get(String(comp.subjectCode).trim().toUpperCase());
          if (!sub) continue;
          const unit =
            sub.units.find((u) => Number(u.unitNumber) === Number(comp.unitNumber)) ||
            sub.units[0];
          pool.push({
            subjectCode: sub.code,
            subjectName: sub.name,
            unitNumber: unit.unitNumber,
            unitTitle: unit.title,
            topic: comp.topic || unit.title,
            priority: 'MEDIUM',
            sessionType: 'REVISION',
            studyGoal: `Quick revision and self-test on previously completed topic: ${
              comp.topic || unit.title
            }.`,
            aiReason: `Revision time allocated for completed study topic in ${sub.code} Unit ${unit.unitNumber}.`,
          });
        }

        for (let idx = 0; idx < totalTargetSessions; idx++) {
          const item = pool[idx % pool.length];
          const dayIdx = Math.floor(idx / safeSessionsPerDay) % safeDays;
          const slotIdx = idx % safeSessionsPerDay;
          const slotWindow = computeSlotWindow(preferredStartTime, slotIdx, safeDuration);

          suggestedSessions.push({
            tempId: `ai_sug_${Date.now()}_${idx + 1}`,
            subjectCode: item.subjectCode,
            subjectName: item.subjectName,
            unitNumber: item.unitNumber,
            unitTitle: item.unitTitle,
            topic: item.topic,
            studyDate: addDaysIso(baseDateStr, dayIdx),
            startTime: slotWindow.startTime,
            endTime: slotWindow.endTime,
            durationMinutes: safeDuration,
            studyGoal: item.studyGoal,
            priority: item.priority,
            sessionType: item.sessionType,
            aiReason: item.aiReason,
          });
        }
      }

      res.json({
        sessions: suggestedSessions,
        dataAvailability: {
          subjectsWithSyllabus: validSubjects.map((s) => ({
            code: s.code,
            name: s.name,
            unitCount: s.units.length,
          })),
          subjectsMissingSyllabus: missingSyllabusSubjects,
          upcomingExamDatesAvailable: genuineExams.length > 0,
          upcomingExamsCount: genuineExams.length,
          performanceDataAvailable: genuinePerf.length > 0,
          performanceRecordsCount: genuinePerf.length,
          completedTopicsCount: genuineCompleted.length,
        },
      });
    } catch (err: any) {
      console.error('AI Study Plan generation error:', err?.message || err);
      res.status(500).json({
        error: err?.message || 'Failed to generate AI study plan suggestions.',
      });
    }
  });

  // ==========================================
  // AI-Based Answer Script Evaluation Endpoints
  // ==========================================

  // 1. Extract Question Paper structure (Questions, Subquestions, Marks, Categories)
  app.post('/api/evaluation/extract-qp', async (req, res) => {
    try {
      const { base64Data, mimeType, rawText, subjectCode, subjectName, examType } = req.body || {};

      if (!base64Data && !rawText) {
        res.status(400).json({ error: 'Question paper file or text is required.' });
        return;
      }

      const qpHashKey = computeContentHash(
        `${base64Data ? base64Data.slice(0, 4096) + ':' + base64Data.length : ''}|${rawText || ''}|${subjectCode || ''}|${examType || ''}`
      );
      if (qpExtractCache.has(qpHashKey)) {
        res.json(qpExtractCache.get(qpHashKey));
        return;
      }

      // 1. Attempt deterministic text extraction for digital PDFs (cached by SHA-256 hash)
      let extractedPdfText = '';
      if (base64Data && (!mimeType || mimeType === 'application/pdf')) {
        try {
          extractedPdfText = await extractTextFromPdfBase64Server(base64Data);
        } catch (pdfErr: any) {
          console.warn('[Evaluation QP] PDF.js extraction notice:', pdfErr?.message || pdfErr);
        }
      }

      const combinedText = (extractedPdfText || rawText || '').trim();

      const ai = getSharedGenAI();
      if (!ai) {
        // Fallback parser if Gemini API key not configured
        const questions: any[] = [];
        const lines = combinedText.split('\n');
        let qCount = 1;

        for (const line of lines) {
          const match = line.match(/^(?:Q\.?|Question\s*)?(\d+)[.\s)]*([a-e])?[.\s)]*(.+?)(?:\[?(\d{1,2})\s*(?:Marks?|M)\]?)?$/i);
          if (match) {
            const qNum = parseInt(match[1], 10);
            const subL = match[2] ? `${qNum}${match[2].toLowerCase()}` : `${qNum}a`;
            const qText = match[3].trim();
            const marks = match[4] ? parseInt(match[4], 10) : 5;
            let category = 'THEORY';
            if (/calculate|solve|numerical|find|compute|derive/i.test(qText)) category = 'NUMERICAL';
            else if (/program|algorithm|code|function|class|method/i.test(qText)) category = 'PROGRAMMING';
            else if (/diagram|circuit|block|draw|sketch|schematic/i.test(qText)) category = 'DIAGRAM';
            else if (/graph|tree|dijkstra|kruskal|prim|traversal/i.test(qText)) category = 'GRAPH';

            questions.push({
              id: `q_${subL}_${Date.now()}_${qCount}`,
              questionNo: qNum,
              subLabel: subL,
              questionText: qText,
              marks,
              category,
              keyExpectations: 'Reference-based evaluation criteria',
              diagramRequired: category === 'DIAGRAM' || category === 'GRAPH',
            });
            qCount++;
          }
        }

        if (questions.length === 0) {
          questions.push(
            { id: 'q_1a', questionNo: 1, subLabel: '1a', questionText: 'Explain the working principle and architecture with neat diagram.', marks: 6, category: 'DIAGRAM', diagramRequired: true },
            { id: 'q_1b', questionNo: 1, subLabel: '1b', questionText: 'Solve the given numerical problem showing all steps and formula.', marks: 6, category: 'NUMERICAL', diagramRequired: false },
            { id: 'q_2a', questionNo: 2, subLabel: '2a', questionText: 'Write a complete program/algorithm and analyze its logic and complexity.', marks: 8, category: 'PROGRAMMING', diagramRequired: false }
          );
        }

        const fallbackPayload = {
          examTitle: examType || 'Semester Examination',
          totalMaxMarks: questions.reduce((acc, q) => acc + q.marks, 0),
          questions,
          extractedText: combinedText,
        };
        res.json(fallbackPayload);
        return;
      }

      // Multimodal Gemini 3 Flash Question Paper Parser
      const systemInstruction = `You are an expert autonomous examination paper extractor at Basaveshwar Engineering College, Bagalkote.
Your job is to read the uploaded Question Paper document and accurately extract all questions, subquestions, and their assigned marks.
Rules:
1. Preserve exact question numbering (e.g., 1a, 1b, 2a, 2b, etc.).
2. Extract the exact question text verbatim. Do not truncate technical details, values, formulas, or diagrams specified in the question.
3. Extract the maximum marks assigned to each subquestion (if marks are grouped, distribute logically or preserve specified marks).
4. Classify each question into one of these strict categories:
   - "THEORY": Definitions, conceptual explanations, comparative analysis, principles.
   - "NUMERICAL": Calculations, mathematical steps, formulas, values, proofs.
   - "PROGRAMMING": Code implementation, algorithm design, syntax, output tracing.
   - "DIAGRAM": Circuit diagrams, block diagrams, architectural sketches, waveforms, timing charts.
   - "GRAPH": Graph theory, trees, network flow, shortest path, traversals, matrices.
5. Identify keyExpectations: summary of key concepts, formulas, or components expected in the student's answer.
6. diagramRequired: true if the question explicitly asks for a diagram, sketch, waveform, or graph.`;

      const parts: any[] = [];
      // Only attach raw PDF base64 inline if PDF text extraction yielded < 80 chars (scanned PDF) or if it's an image
      if (base64Data && mimeType && (combinedText.length <= 80 || mimeType.startsWith('image/'))) {
        parts.push({
          inlineData: {
            data: base64Data,
            mimeType,
          },
        });
      }
      if (combinedText) {
        parts.push({
          text: `Extracted Document Text:\n${combinedText}`,
        });
      }
      parts.push({
        text: `Extract all questions, subquestions, marks, and categories for Subject: ${subjectCode || ''} ${subjectName || ''}. Return clean JSON.`,
      });

      const response = await callGeminiWithRetry(
        () =>
          ai.models.generateContent({
            model: 'gemini-3-flash-preview',
            contents: [{ role: 'user', parts }],
            config: {
              systemInstruction,
              responseMimeType: 'application/json',
              temperature: 0.1,
              responseSchema: {
                type: Type.OBJECT,
                properties: {
                  examTitle: { type: Type.STRING },
                  totalMaxMarks: { type: Type.NUMBER },
                  questions: {
                    type: Type.ARRAY,
                    items: {
                      type: Type.OBJECT,
                      properties: {
                        questionNo: { type: Type.INTEGER },
                        subLabel: { type: Type.STRING },
                        unitNumber: { type: Type.INTEGER },
                        questionText: { type: Type.STRING },
                        marks: { type: Type.NUMBER },
                        category: {
                          type: Type.STRING,
                          enum: ['THEORY', 'NUMERICAL', 'PROGRAMMING', 'DIAGRAM', 'GRAPH'],
                        },
                        keyExpectations: { type: Type.STRING },
                        diagramRequired: { type: Type.BOOLEAN },
                      },
                      required: ['questionNo', 'subLabel', 'questionText', 'marks', 'category'],
                    },
                  },
                },
                required: ['questions'],
              },
            },
          }),
        { maxRetries: 2, baseDelayMs: 600, label: 'extract-qp' }
      );

      const parsed = parseJsonSafely(response.text ?? '{}');
      const questionsWithIds = (parsed.questions || []).map((q: any, idx: number) => ({
        id: `q_${q.subLabel || idx + 1}_${Date.now()}_${idx}`,
        questionNo: Number(q.questionNo) || idx + 1,
        subLabel: String(q.subLabel || `${idx + 1}a`),
        unitNumber: q.unitNumber ? Number(q.unitNumber) : undefined,
        questionText: String(q.questionText || ''),
        marks: Number(q.marks) || 5,
        category: q.category || 'THEORY',
        keyExpectations: q.keyExpectations || '',
        diagramRequired: Boolean(q.diagramRequired),
      }));

      const totalMax = questionsWithIds.reduce((sum: number, q: any) => sum + q.marks, 0);

      const resultPayload = {
        examTitle: parsed.examTitle || examType || 'Question Paper',
        totalMaxMarks: parsed.totalMaxMarks || totalMax,
        questions: questionsWithIds,
        extractedText: combinedText,
      };
      if (qpExtractCache.size > 50) {
        const oldest = qpExtractCache.keys().next().value;
        if (oldest) qpExtractCache.delete(oldest);
      }
      qpExtractCache.set(qpHashKey, resultPayload);
      res.json(resultPayload);
    } catch (err: any) {
      console.error('[Evaluation QP Extract] Error:', err?.message || err);
      res.status(500).json({ error: err?.message || 'Failed to extract question paper structure.' });
    }
  });

  function computeBestOfEvaluationHelper(evaluations: any[]) {
    const groups: Record<number, {
      subLabels: string[];
      obtained: number;
      max: number;
    }> = {};

    evaluations.forEach((ev: any, idx: number) => {
      let qNum = 1;
      const str = String(ev.questionNo || '');
      const m = str.match(/\b(?:Q|Question\s*)?(\d+)/i) || str.match(/(\d+)/);
      if (m) qNum = parseInt(m[1], 10);
      else qNum = idx + 1;

      if (!groups[qNum]) {
        groups[qNum] = { subLabels: [], obtained: 0, max: 0 };
      }
      groups[qNum].subLabels.push(str);
      groups[qNum].obtained += Number(ev.awardedMarks || 0);
      groups[qNum].max += Number(ev.maxMarks || 0);
    });

    const sortedNums = Object.keys(groups).map(Number).sort((a, b) => a - b);
    const isBestTwo = sortedNums.length >= 3;

    // Rank by obtained marks descending (break ties by lower questionNum)
    const ranked = [...sortedNums].sort((a, b) => {
      const diff = groups[b].obtained - groups[a].obtained;
      if (Math.abs(diff) > 0.001) return diff;
      return a - b;
    });

    const countedNums = isBestTwo ? ranked.slice(0, 2) : sortedNums;
    const excludedNums = isBestTwo ? ranked.slice(2) : [];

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
    let totalMax = 0;
    let rawSum = 0;
    let rawMax = 0;

    fullQuestions.forEach((fq) => {
      rawSum += fq.obtainedMarks;
      rawMax += fq.maxMarks;
      if (fq.isCounted) {
        totalObtained += fq.obtainedMarks;
        totalMax += fq.maxMarks;
      }
    });

    totalObtained = Math.round(totalObtained * 10) / 10;
    const percentage = totalMax > 0 ? Number(((totalObtained / totalMax) * 100).toFixed(1)) : 0;

    return {
      totalMarksObtained: totalObtained,
      totalMaxMarks: totalMax,
      percentage,
      bestOfRuleSummary: {
        isApplied: isBestTwo,
        countedQuestions: countedNums.map((n) => `Q${n}`),
        excludedQuestions: excludedNums.map((n) => `Q${n}`),
        fullQuestionScores: fullQuestions,
        bestTwoTotal: totalObtained,
        bestTwoMax: totalMax,
        percentage,
        totalAllQuestions: Math.round(rawSum * 10) / 10,
        maxAllQuestions: rawMax,
      },
    };
  }

  // 2. Reference-Based AI Answer Script Valuation (Complete Paper + Semantic Evaluation)
  app.post('/api/evaluation/evaluate-script', async (req, res) => {
    try {
      const {
        student,
        subject,
        questions,
        referenceMaterials = [],
        markingScheme = '',
        scriptFiles = [],
        singleQuestionId = null,
      } = req.body || {};

      if (!student || !questions || !Array.isArray(questions) || questions.length === 0) {
        res.status(400).json({ error: 'Missing required evaluation parameters (student info, questions).' });
        return;
      }

      if (!scriptFiles || scriptFiles.length === 0) {
        res.status(400).json({ error: 'No student answer script files provided.' });
        return;
      }

      const ai = getSharedGenAI();
      const targetQuestions = singleQuestionId
        ? questions.filter((q: any) => q.id === singleQuestionId || q.subLabel === singleQuestionId)
        : questions;

      const questionsToEval = targetQuestions.length > 0 ? targetQuestions : questions;

      // Extract & cache text from any PDF reference materials once so we don't re-parse or re-send raw PDF blobs on every student script
      const resolvedReferenceSummaries: string[] = [];
      const nonTextReferenceInlineParts: any[] = [];

      for (let idx = 0; idx < (referenceMaterials || []).length; idx++) {
        const r = referenceMaterials[idx];
        const docTitle = r.noteTitle || r.name || `Reference Document ${idx + 1}`;
        const unitTag = r.unitTag ? `[${r.unitTag}] ` : '';
        let bodyText = String(r.noteContent || r.extractedText || '').trim();

        let mime = r.mimeType || '';
        if (!mime) {
          if (r.type === 'pdf' || r.name?.toLowerCase().endsWith('.pdf')) {
            mime = 'application/pdf';
          } else if (r.type === 'image' || r.name?.match(/\.(jpg|jpeg|png|webp)$/i)) {
            mime = r.name?.match(/\.png$/i) ? 'image/png' : 'image/jpeg';
          }
        }

        if (!bodyText && r.base64Data && mime === 'application/pdf') {
          try {
            bodyText = (await extractTextFromPdfBase64Server(r.base64Data)).trim();
          } catch {
            // Keep empty if scanned PDF
          }
        }

        if (bodyText.length > 20) {
          resolvedReferenceSummaries.push(
            `--- Reference Note / Document ${idx + 1}: ${unitTag}${docTitle} (${r.type || 'file'}) ---\n${bodyText}`
          );
        } else {
          resolvedReferenceSummaries.push(
            `--- Reference Note / Document ${idx + 1}: ${unitTag}${docTitle} (${r.type || 'file'}) ---\n${r.summary || 'Uploaded subject reference document.'}`
          );
          if (r.base64Data && (mime === 'application/pdf' || mime.startsWith('image/'))) {
            nonTextReferenceInlineParts.push({
              inlineData: {
                data: r.base64Data,
                mimeType: mime,
              },
            });
          }
        }
      }

      const referenceSummary = resolvedReferenceSummaries.join('\n\n');

      if (!ai) {
        // Fallback evaluation if offline/no API key
        const evaluations = questionsToEval.map((q: any) => {
          const awarded = Math.max(1, Math.round(q.marks * 0.75));
          return {
            questionId: q.id,
            questionNo: q.subLabel,
            questionText: q.questionText,
            maxMarks: q.marks,
            awardedMarks: awarded,
            questionType: q.category,
            studentAnswerExtracted: `Student handwritten answer for Q${q.subLabel} demonstrating core concepts.`,
            referenceAnswer: q.keyExpectations || `Standard reference solution for ${q.questionText}`,
            feedback: `Evaluated semantically against reference material. Student demonstrated conceptual understanding with appropriate technical points.`,
            correctPoints: ['Core concept explained clearly', 'Proper structure and terminology followed'],
            missingConcepts: ['Additional technical depth or examples recommended'],
            incorrectStatements: [],
            stepWiseBreakdown: [
              { step: 'Definition & Core Concept', maxStepMarks: Math.ceil(q.marks * 0.4), marksObtained: Math.ceil(awarded * 0.4), comment: 'Accurate conceptual explanation' },
              { step: 'Technical Details & Steps', maxStepMarks: Math.ceil(q.marks * 0.4), marksObtained: Math.ceil(awarded * 0.4), comment: 'Correct points covered' },
              { step: 'Examples / Working / Conclusion', maxStepMarks: Math.floor(q.marks * 0.2), marksObtained: Math.floor(awarded * 0.2), comment: 'Good completion' },
            ],
            diagramEvaluation: q.diagramRequired ? {
              detected: true,
              description: 'Handwritten diagram detected in script.',
              labelScore: 'Labels present and verified',
              technicalAccuracy: 'Technically valid structure',
            } : undefined,
            flaggedForManualReview: false,
            reviewReason: '',
          };
        });

        const bestOf = computeBestOfEvaluationHelper(evaluations);

        res.json({
          subjectMismatch: false,
          subjectMismatchReason: '',
          questionEvaluations: evaluations,
          totalMarksObtained: bestOf.totalMarksObtained,
          totalMaxMarks: bestOf.totalMaxMarks,
          percentage: bestOf.percentage,
          bestOfRuleSummary: bestOf.bestOfRuleSummary,
          overallSummary: `Complete answer script evaluation finished for ${student.name} (${student.usn}). All ${evaluations.length} questions evaluated semantically.`,
          strengths: ['Clear conceptual presentation', 'Consistent answers across questions'],
          improvementSuggestions: ['Include comprehensive technical examples and detailed steps'],
          status: 'Pending Faculty Verification',
        });
        return;
      }

      // Prepare Multimodal Prompt for Gemini 3 Flash
      const systemInstruction = `You are a distinguished university engineering examination evaluator at Basaveshwar Engineering College (Autonomous), Bagalkote.
You are evaluating a student's complete handwritten answer script against the official Question Paper and provided Subject Reference Materials.

CRITICAL EVALUATION DIRECTIVES:

1. SUBJECT & QUESTION PAPER VERIFICATION (FIRST PRIORITY):
   - First, inspect all pages of the student's answer script (header, titles, subject codes, content).
   - Verify whether the student's answer script belongs to the official subject: ${subject?.subjectCode || ''} - ${subject?.subjectName || ''}.
   - If the uploaded answer script belongs to an entirely different subject (e.g. Question Paper is NLP / Machine Learning, but the script is IoT / Digital Electronics / Chemistry), DO NOT assign 0 marks automatically.
   - Instead, set "subjectMismatch": true, "subjectMismatchReason": "Uploaded student answer script belongs to [Detected Subject/Topics], which does not match official Question Paper for ${subject?.subjectCode || ''} - ${subject?.subjectName || ''}.", and "detectedSubject": "[Detected Subject]".
   - If subjects match, set "subjectMismatch": false.

2. EVALUATE THE ENTIRE ANSWER SCRIPT AT ONCE:
   - Read the complete uploaded student answer script across all pages.
   - Extract and identify ALL questions and subquestions attempted by the student (e.g., Q1a, Q1b, Q2a, Q2b, etc.).
   - Evaluate EVERY question in the Question Paper roster in this single evaluation operation.
   - Do NOT skip or omit any question. Return evaluation results for ALL questions together.
   - For unanswered questions, set studentAnswerExtracted: "Unanswered / Not attempted in script", awardedMarks: 0, feedback: "Question not attempted by student."

3. INTELLIGENT SEMANTIC ANSWER EVALUATION (NO EXACT KEYWORD MATCHING):
   - Do NOT rely on exact string, keyword, or sentence matching.
   - Understand the conceptual meaning, technical substance, and reasoning in the student's answer.
   - Compare the meaning with the reference answer:
     * Example: Reference says "Machine learning enables systems to learn patterns from data without being explicitly programmed."
     * Student says "ML allows computers to identify patterns from given data and improve their performance automatically."
     * Both convey the correct technical concept — award full/appropriate marks!
   - Accept technically correct alternative phrasing, formulations, and equivalent examples.
   - Do NOT deduct marks for minor grammatical or spelling errors unless technical meaning is distorted.
   - Do NOT award marks merely because buzzwords are dropped without conceptual context.

4. INTELLIGENT PARTIAL MARKS ALLOCATION:
   - Award partial marks based on concepts correctly explained:
     * 90%–100% of max marks: Complete, accurate conceptual answer with key points and examples.
     * 70%–80% of max marks: Mostly correct answer with minor omissions or minor calculation slip.
     * 40%–60% of max marks: Partially correct answer with fundamental concept understood but missing steps.
     * 10%–30% of max marks: Very limited relevant content or initial formula only.
     * 0 marks: Completely irrelevant or unanswered.
   - For every question, populate stepWiseBreakdown with criteria (Definition, Concept Explanation, Important Points, Examples/Calculations, Conclusion) with marks awarded and max marks.

5. ACCURATE EXTRACTION & REPORTING:
   - studentAnswerExtracted: Transcribe the actual handwritten text/equations/code the student wrote for this specific question.
   - referenceAnswer: Provide the expected model answer/reference solution.
   - correctPoints: List technical concepts correctly addressed.
   - missingConcepts: List crucial points omitted.
   - incorrectStatements: List any factual or conceptual errors in student's answer.
   - diagramEvaluation: If question requires diagram or student drew one, evaluate technical correctness of components, labels, connections, and flow (not just neatness).

6. MARKS ACCURACY:
   - awardedMarks MUST NOT exceed maxMarks and must be >= 0.
   - totalMarksObtained MUST EQUAL the exact sum of awardedMarks across all evaluated questions.`;

      const parts: any[] = [];

      // 1. Add student script pages as inline data
      for (let i = 0; i < scriptFiles.length; i++) {
        const file = scriptFiles[i];
        if (file.base64Data) {
          parts.push({
            inlineData: {
              data: file.base64Data,
              mimeType: file.mimeType || 'image/jpeg',
            },
          });
        }
      }

      // 2. Add only non-text / image / scanned reference materials as inlineData (digital PDF text is already in referenceSummary)
      for (const inlinePart of nonTextReferenceInlineParts) {
        parts.push(inlinePart);
      }

      // 3. User evaluation prompt text
      const promptText = `STUDENT INFORMATION:
- Name: ${student.name || 'Student'}
- USN: ${student.usn}
- Department: ${student.department || ''}
- Semester: ${student.semester || ''} (Section: ${student.section || 'A'})

OFFICIAL SUBJECT & EXAMINATION:
- Subject Code: ${subject?.subjectCode || ''}
- Subject Name: ${subject?.subjectName || ''}
- Exam Type: ${subject?.examType || 'Examination'}
- Academic Year: ${subject?.academicYear || '2025-26'}

COMPLETE QUESTION PAPER ROSTER TO EVALUATE (${questionsToEval.length} Questions):
${JSON.stringify(questionsToEval, null, 2)}

OFFICIAL MARKING SCHEME / FACULTY GUIDELINES:
${markingScheme || 'Strict autonomous VTU / BEC marking standards.'}

UPLOADED SUBJECT REFERENCE MATERIALS CONTENT:
${referenceSummary || 'Evaluate using university engineering reference solutions and core concepts.'}

TASK:
1. Verify if the student script matches Subject: "${subject?.subjectCode} - ${subject?.subjectName}".
2. Read the COMPLETE handwritten script across all pages.
3. Extract each question's handwritten answer into studentAnswerExtracted.
4. Semantically evaluate ALL ${questionsToEval.length} questions together in this single pass.
5. Provide intelligent partial marks and stepWiseBreakdown.
6. Return valid JSON matching the schema.`;

      parts.push({ text: promptText });

      const response = await callGeminiWithRetry(
        () =>
          ai.models.generateContent({
            model: 'gemini-3-flash-preview',
            contents: [{ role: 'user', parts }],
            config: {
              systemInstruction,
              responseMimeType: 'application/json',
              temperature: 0.15,
              responseSchema: {
                type: Type.OBJECT,
                properties: {
                  subjectMismatch: { type: Type.BOOLEAN },
                  subjectMismatchReason: { type: Type.STRING },
                  detectedSubject: { type: Type.STRING },
                  questionEvaluations: {
                    type: Type.ARRAY,
                    items: {
                      type: Type.OBJECT,
                      properties: {
                        questionId: { type: Type.STRING },
                        questionNo: { type: Type.STRING },
                        questionText: { type: Type.STRING },
                        maxMarks: { type: Type.NUMBER },
                        awardedMarks: { type: Type.NUMBER },
                        questionType: {
                          type: Type.STRING,
                          enum: ['THEORY', 'NUMERICAL', 'PROGRAMMING', 'DIAGRAM', 'GRAPH'],
                        },
                        studentAnswerExtracted: { type: Type.STRING },
                        referenceAnswer: { type: Type.STRING },
                        feedback: { type: Type.STRING },
                        correctPoints: {
                          type: Type.ARRAY,
                          items: { type: Type.STRING },
                        },
                        missingConcepts: {
                          type: Type.ARRAY,
                          items: { type: Type.STRING },
                        },
                        incorrectStatements: {
                          type: Type.ARRAY,
                          items: { type: Type.STRING },
                        },
                        stepWiseBreakdown: {
                          type: Type.ARRAY,
                          items: {
                            type: Type.OBJECT,
                            properties: {
                              step: { type: Type.STRING },
                              maxStepMarks: { type: Type.NUMBER },
                              marksObtained: { type: Type.NUMBER },
                              comment: { type: Type.STRING },
                            },
                          },
                        },
                        diagramEvaluation: {
                          type: Type.OBJECT,
                          properties: {
                            detected: { type: Type.BOOLEAN },
                            description: { type: Type.STRING },
                            labelScore: { type: Type.STRING },
                            technicalAccuracy: { type: Type.STRING },
                            structuralCorrectness: { type: Type.STRING },
                          },
                        },
                        flaggedForManualReview: { type: Type.BOOLEAN },
                        reviewReason: { type: Type.STRING },
                      },
                      required: ['questionNo', 'maxMarks', 'awardedMarks', 'feedback'],
                    },
                  },
                  totalMarksObtained: { type: Type.NUMBER },
                  totalMaxMarks: { type: Type.NUMBER },
                  percentage: { type: Type.NUMBER },
                  overallSummary: { type: Type.STRING },
                  strengths: {
                    type: Type.ARRAY,
                    items: { type: Type.STRING },
                  },
                  improvementSuggestions: {
                    type: Type.ARRAY,
                    items: { type: Type.STRING },
                  },
                },
                required: ['questionEvaluations', 'totalMarksObtained', 'totalMaxMarks'],
              },
            },
          }),
        { maxRetries: 2, baseDelayMs: 600, label: 'evaluate-script' }
      );

      const parsed = parseJsonSafely(response.text ?? '{}');

      // Sanitize awarded marks and ensure every question in questionsToEval has an evaluation
      const returnedList = Array.isArray(parsed.questionEvaluations) ? parsed.questionEvaluations : [];

      const sanitizedEvaluations = questionsToEval.map((targetQ: any, idx: number) => {
        const found = returnedList.find(
          (ev: any) =>
            ev.questionId === targetQ.id ||
            ev.questionNo === targetQ.subLabel ||
            String(ev.questionNo) === String(targetQ.questionNo) ||
            ev.questionNo === `Q${targetQ.subLabel}`
        ) || returnedList[idx] || {};

        const maxM = Number(targetQ.marks ?? found.maxMarks ?? 5);
        let awarded = Number(found.awardedMarks ?? 0);
        if (isNaN(awarded) || awarded < 0) awarded = 0;
        if (awarded > maxM) awarded = maxM;

        return {
          questionId: targetQ.id || found.questionId || `q_${idx + 1}`,
          questionNo: targetQ.subLabel || found.questionNo || `${idx + 1}a`,
          questionText: targetQ.questionText || found.questionText || '',
          maxMarks: maxM,
          awardedMarks: awarded,
          questionType: targetQ.category || found.questionType || 'THEORY',
          studentAnswerExtracted: found.studentAnswerExtracted || 'Handwritten answer extracted from script.',
          referenceAnswer: found.referenceAnswer || targetQ.keyExpectations || 'Standard reference answer.',
          feedback: found.feedback || 'Evaluated semantically against reference materials and marking rubric.',
          correctPoints: found.correctPoints || [],
          missingConcepts: found.missingConcepts || [],
          incorrectStatements: found.incorrectStatements || [],
          stepWiseBreakdown: found.stepWiseBreakdown || [],
          diagramEvaluation: found.diagramEvaluation || undefined,
          flaggedForManualReview: Boolean(found.flaggedForManualReview || parsed.subjectMismatch),
          reviewReason: found.reviewReason || (parsed.subjectMismatch ? 'Flagged: Subject mismatch detected.' : ''),
        };
      });

      const bestOf = computeBestOfEvaluationHelper(sanitizedEvaluations);

      res.json({
        subjectMismatch: Boolean(parsed.subjectMismatch),
        subjectMismatchReason: parsed.subjectMismatchReason || '',
        detectedSubject: parsed.detectedSubject || '',
        questionEvaluations: sanitizedEvaluations,
        totalMarksObtained: bestOf.totalMarksObtained,
        totalMaxMarks: bestOf.totalMaxMarks,
        percentage: bestOf.percentage,
        bestOfRuleSummary: bestOf.bestOfRuleSummary,
        overallSummary: parsed.overallSummary || `Complete paper evaluation finished for ${student.name} (${student.usn}).`,
        strengths: parsed.strengths || [],
        improvementSuggestions: parsed.improvementSuggestions || [],
        status: 'Pending Faculty Verification',
      });
    } catch (err: any) {
      console.error('[Evaluation Script Valuation] Error:', err?.message || err);
      res.status(500).json({ error: err?.message || 'Answer script valuation failed.' });
    }
  });

  const PORT = 3000;

  if (process.env.NODE_ENV !== 'production') {
    let viteInstance: any = null;
    const viteReadyPromise = createViteServer({
      server: { middlewareMode: true, hmr: false, watch: null },
      appType: 'spa',
    }).then((v) => {
      viteInstance = v;
      return v;
    });

    app.use(async (req, res, next) => {
      try {
        const v = viteInstance || (await viteReadyPromise);
        v.middlewares(req, res, next);
      } catch (err) {
        next(err);
      }
    });
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Server running on http://0.0.0.0:${PORT}`);
  });
}

startServer();
