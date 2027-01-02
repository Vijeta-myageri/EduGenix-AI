import {
  ExamPatternConfig,
  DifficultyOption,
  BloomLevelLabel,
  BLL_LEVELS,
  PaperSetName,
  PAPER_SETS,
  SubQuestionItem,
  QuestionPaperSetData,
  StructuredSyllabusRecord,
  normalizeBloomLabel,
  evaluateAllSetsSimilarity,
  computeQuestionPairSimilarity,
  getAllowedBloomLevelsForDifficulty,
  getDifficultyForBloomLevel,
  isBloomLevelAllowedForDifficulty,
  doesQuestionMatchCognitiveBloomLevel,
  classifyQuestionCognitiveBloomLevel,
} from './qpPatterns';
import {
  buildSyllabusPracticalQuestion,
  normalizeAndValidatePracticalSubQuestion,
} from './qpPracticalGenerator';

export interface QuestionSubSplitConfig {
  // For each questionNo (1, 2, 3...), an array of { unit: number; marks: number }
  [questionNo: number]: Array<{ unit: number; marks: number }>;
}

/**
 * Extracts distinct real topic phrases from a unit's syllabus text.
 * Never invents topics not present in the syllabus unit.
 */
export function extractSyllabusTopicsFromUnit(
  unitTitle: string,
  unitTopicsText: string
): string[] {
  const sourceText = (unitTopicsText || '').trim() || (unitTitle || '').trim();

  // Temporarily protect commas inside parentheses so "(Big-Oh, Big-Omega, Big-Theta)" stays intact
  const protectedText = sourceText.replace(/\(([^)]*)\)/g, (match) =>
    match.replace(/,/g, '␣COMMA␣')
  );

  const rawSegments = protectedText
    .split(/[.;:\n•]+|\s+[-–]\s+|,/)
    .map((s) => s.replace(/␣COMMA␣/g, ',').replace(/\s+/g, ' ').trim())
    .filter((s) => s.length >= 4 && !/^\d+\s*(hours?|hrs?|marks?|units?|modules?)$/i.test(s));

  const unique: string[] = [];
  const seenLower = new Set<string>();

  for (const seg of rawSegments) {
    const clean = seg.replace(/^(unit|module)\s*[i1-6v]+\s*/i, '').trim();
    const key = clean.toLowerCase();
    if (clean.length >= 4 && !seenLower.has(key)) {
      seenLower.add(key);
      unique.push(clean);
    }
  }

  if (unitTitle.trim()) {
    const cleanTitle = unitTitle.replace(/^(unit|module)\s*[i1-6v]+\s*[:\-–]?\s*/i, '').trim();
    const titleKey = cleanTitle.toLowerCase();
    if (cleanTitle.length >= 4 && !seenLower.has(titleKey)) {
      unique.push(cleanTitle);
    }
  }

  return unique;
}

/**
 * Resolves the real configured CO for a given unit number from the subject's syllabus record.
 */
export function resolveCOForUnit(
  unitNumber: number,
  syllabus: StructuredSyllabusRecord
): string {
  const cos = syllabus.courseOutcomes || [];
  if (cos.length === 0) return '';

  // 1. Check explicit mappedUnits
  const mapped = cos.find(
    (c) => Array.isArray(c.mappedUnits) && c.mappedUnits.includes(Number(unitNumber))
  );
  if (mapped) return mapped.code;

  // 2. Match CO number with unit number (e.g. Unit 1 -> CO1) if present
  const byCodeMatch = cos.find(
    (c) => c.code.toUpperCase() === `CO${unitNumber}` || c.code.endsWith(String(unitNumber))
  );
  if (byCodeMatch) return byCodeMatch.code;

  // 3. Otherwise cycle through real configured COs
  return cos[(unitNumber - 1) % cos.length].code;
}

/**
 * Resolves the real configured PO for a given CO/unit ONLY when PO mappings exist on the subject.
 */
export function resolvePOForUnitAndCO(
  coCode: string,
  unitNumber: number,
  syllabus: StructuredSyllabusRecord
): string {
  const pos = syllabus.programOutcomes || [];
  if (pos.length === 0) return '';

  const coObj = (syllabus.courseOutcomes || []).find(
    (c) => c.code.toUpperCase() === coCode.toUpperCase()
  );
  if (coObj?.mappedPOs && coObj.mappedPOs.length > 0) {
    const validPo = pos.find((p) =>
      coObj.mappedPOs!.some((mp) => mp.toUpperCase() === p.code.toUpperCase())
    );
    if (validPo) return validPo.code;
  }

  return pos[(unitNumber - 1) % pos.length].code;
}

/**
 * Assigns a deterministic difficulty ('Easy' | 'Medium' | 'Hard') to each subquestion index
 * so that Easy, Medium, Hard, and Mixed options are genuinely implemented and validated.
 */
export function assignSubquestionDifficulty(
  difficultyOption: DifficultyOption,
  subIndexInQuestion: number,
  questionNo: number
): 'Easy' | 'Medium' | 'Hard' {
  if (difficultyOption === 'Easy') return 'Easy';
  if (difficultyOption === 'Medium') return 'Medium';
  if (difficultyOption === 'Hard') return 'Hard';

  // Mixed: cycle through Easy, Medium, Hard across subquestions so every paper has a balanced mix
  const sequence: Array<'Easy' | 'Medium' | 'Hard'> = ['Easy', 'Medium', 'Hard'];
  return sequence[(subIndexInQuestion + questionNo - 1) % sequence.length];
}

/**
 * Builds a complete, mark-aware Bloom's Taxonomy schedule for all subquestions in a paper set:
 * - Easy: Strictly L1 Remember and L2 Understand (balanced across subquestions)
 * - Medium: Strictly L3 Apply and L4 Analyze (balanced across subquestions)
 * - Hard: Strictly L5 Evaluate and L6 Create (balanced across subquestions)
 * - Mixed: Includes all 6 levels (L1, L2, L3, L4, L5, L6) in a balanced combination,
 *   pairing lower-mark subquestions with L1/L2, mid-mark with L3/L4, and higher-mark with L5/L6.
 */
export function buildSetBloomSchedule(
  difficultyOption: DifficultyOption,
  subMarksList: number[],
  setIdx = 0,
  seedOffset = 0
): Array<{ bloomLevel: BloomLevelLabel; difficulty: 'Easy' | 'Medium' | 'Hard' }> {
  const count = subMarksList.length;
  if (count === 0) return [];

  const shift = Math.abs(setIdx + seedOffset);

  if (difficultyOption === 'Easy') {
    const levels: BloomLevelLabel[] = ['L1 Remember', 'L2 Understand'];
    return subMarksList.map((_m, idx) => {
      const bloom = levels[(idx + shift) % 2];
      return { bloomLevel: bloom, difficulty: 'Easy' };
    });
  }

  if (difficultyOption === 'Medium') {
    const levels: BloomLevelLabel[] = ['L3 Apply', 'L4 Analyze'];
    return subMarksList.map((_m, idx) => {
      const bloom = levels[(idx + shift) % 2];
      return { bloomLevel: bloom, difficulty: 'Medium' };
    });
  }

  if (difficultyOption === 'Hard') {
    const levels: BloomLevelLabel[] = ['L5 Evaluate', 'L6 Create'];
    return subMarksList.map((_m, idx) => {
      const bloom = levels[(idx + shift) % 2];
      return { bloomLevel: bloom, difficulty: 'Hard' };
    });
  }

  // Mixed Mode: Must cover all 6 levels (L1, L2, L3, L4, L5, L6) in a balanced combination
  const pool: BloomLevelLabel[] = [];
  for (let i = 0; i < Math.min(count, BLL_LEVELS.length); i++) {
    pool.push(BLL_LEVELS[i]);
  }
  const extraRotation: BloomLevelLabel[] = [
    'L2 Understand',
    'L3 Apply',
    'L4 Analyze',
    'L5 Evaluate',
    'L1 Remember',
    'L6 Create',
  ];
  let extraIdx = 0;
  while (pool.length < count) {
    pool.push(extraRotation[(extraIdx + shift) % extraRotation.length]);
    extraIdx++;
  }

  // Sort pool by cognitive rank (L1 -> L6)
  const bloomRank: Record<BloomLevelLabel, number> = {
    'L1 Remember': 1,
    'L2 Understand': 2,
    'L3 Apply': 3,
    'L4 Analyze': 4,
    'L5 Evaluate': 5,
    'L6 Create': 6,
  };
  pool.sort((a, b) => bloomRank[a] - bloomRank[b]);

  // Sort subquestion indices by marks ascending (with deterministic tie-break shifted by setIdx)
  const indexedMarks = subMarksList.map((marks, idx) => ({
    idx,
    marks,
    tieBreak: (idx + shift * 3) % Math.max(1, count),
  }));
  indexedMarks.sort((a, b) => {
    if (a.marks !== b.marks) return a.marks - b.marks;
    return a.tieBreak - b.tieBreak;
  });

  const schedule: Array<{ bloomLevel: BloomLevelLabel; difficulty: 'Easy' | 'Medium' | 'Hard' }> =
    new Array(count);
  for (let i = 0; i < count; i++) {
    const targetIdx = indexedMarks[i].idx;
    const assignedBloom = pool[i];
    schedule[targetIdx] = {
      bloomLevel: assignedBloom,
      difficulty: getDifficultyForBloomLevel(assignedBloom),
    };
  }

  return schedule;
}

/**
 * Selects a cognitively aligned Bloom level and question formulation based on:
 * - Difficulty ('Easy' | 'Medium' | 'Hard')
 * - Marks (e.g., 5M, 6-8M, 10M)
 * - Set index (0 = Set A, 1 = Set B, 2 = Set C) and variant index to guarantee semantic diversity
 */
interface CognitiveTemplate {
  bloom: BloomLevelLabel;
  buildQuestion: (topic1: string, topic2: string | null, unitTitle: string, marks: number) => string;
}

const EASY_TEMPLATES: CognitiveTemplate[] = [
  {
    bloom: 'L1 Remember',
    buildQuestion: (t1, t2, uTitle, marks) =>
      t2 && marks >= 7
        ? `Define ${t1} and list the primary components and characteristics of ${t2} in the context of ${uTitle}.`
        : `State the fundamental definitions, key properties, and standard terminology associated with ${t1}.`,
  },
  {
    bloom: 'L2 Understand',
    buildQuestion: (t1, t2, uTitle, marks) =>
      t2 && marks >= 7
        ? `Explain the core working principles of ${t1} and describe how it relates to ${t2} with a labeled representation.`
        : `Explain the concept and operational stages of ${t1} under ${uTitle} with suitable illustrations.`,
  },
  {
    bloom: 'L2 Understand',
    buildQuestion: (t1, t2, _uTitle, marks) =>
      t2 && marks >= 7
        ? `Summarize the functional significance of ${t1} and describe the main types and attributes of ${t2}.`
        : `Describe the structure, purpose, and essential principles governing ${t1}.`,
  },
  {
    bloom: 'L1 Remember',
    buildQuestion: (t1, t2, uTitle, marks) =>
      t2 && marks >= 7
        ? `Identify the building blocks of ${t1} and list the sequential steps involved in ${t2} (${uTitle}).`
        : `Enumerate the essential features, classifications, and fundamental properties of ${t1}.`,
  },
  {
    bloom: 'L2 Understand',
    buildQuestion: (t1, t2, _uTitle, marks) =>
      t2 && marks >= 7
        ? `Explain the theoretical foundations of ${t1} and summarize its conceptual relationship with ${t2}.`
        : `Interpret the role of ${t1} and explain its step-by-step conceptual workflow.`,
  },
];

const MEDIUM_TEMPLATES: CognitiveTemplate[] = [
  {
    bloom: 'L3 Apply',
    buildQuestion: (t1, t2, uTitle, marks) =>
      t2 && marks >= 8
        ? `Apply the methodology of ${t1} to solve a practical scenario and demonstrate its integration with ${t2} in ${uTitle}.`
        : `Apply the principles of ${t1} to construct a working solution and trace its execution steps.`,
  },
  {
    bloom: 'L3 Apply',
    buildQuestion: (t1, t2, _uTitle, marks) =>
      t2 && marks >= 8
        ? `Demonstrate how ${t1} is implemented in practice and compute the operational outcomes when combined with ${t2}.`
        : `Apply ${t1} to a concrete technical scenario and calculate/trace its step-by-step execution.`,
  },
  {
    bloom: 'L4 Analyze',
    buildQuestion: (t1, t2, uTitle, _marks) =>
      t2
        ? `Differentiate between ${t1} and ${t2} across structural, operational, and efficiency dimensions within ${uTitle}.`
        : `Analyze the internal mechanism of ${t1} and examine the factors that influence its behavior.`,
  },
  {
    bloom: 'L4 Analyze',
    buildQuestion: (t1, t2, uTitle, _marks) =>
      t2
        ? `Compare and contrast the architectural framework of ${t1} and ${t2}, analyzing their functional interplay in ${uTitle}.`
        : `Analyze and compare the key operational modes of ${t1}, examining their respective complexity and performance trade-offs.`,
  },
  {
    bloom: 'L4 Analyze',
    buildQuestion: (t1, t2, _uTitle, _marks) =>
      t2
        ? `Examine the structural workflow of ${t1} and contrast its analytical characteristics with ${t2}.`
        : `Analyze the processing stages of ${t1} and examine potential bottlenecks and mitigation steps.`,
  },
];

const HARD_TEMPLATES: CognitiveTemplate[] = [
  {
    bloom: 'L5 Evaluate',
    buildQuestion: (t1, t2, uTitle, _marks) =>
      t2
        ? `Critically evaluate the trade-offs and systemic dependencies between ${t1} and ${t2} when scaling solutions in ${uTitle}, and justify the optimal design choice.`
        : `Critically evaluate the edge-case behaviors, optimality, and limitations of ${t1} under varying engineering constraints.`,
  },
  {
    bloom: 'L5 Evaluate',
    buildQuestion: (t1, t2, uTitle, _marks) =>
      t2
        ? `Evaluate the effectiveness of ${t1} versus ${t2} for mission-critical applications in ${uTitle} and justify the optimal selection criteria.`
        : `Critically assess the performance, reliability, and architectural limitations of ${t1} with technical justification.`,
  },
  {
    bloom: 'L6 Create',
    buildQuestion: (t1, t2, uTitle, _marks) =>
      t2
        ? `Design and formulate an integrated framework combining ${t1} and ${t2} for ${uTitle}, specifying its component interactions and verification scheme.`
        : `Formulate a comprehensive model and algorithmic workflow for ${t1} to optimize accuracy and resource utilization.`,
  },
  {
    bloom: 'L5 Evaluate',
    buildQuestion: (t1, t2, _uTitle, _marks) =>
      t2
        ? `Critically appraise the design implications of adopting ${t1} alongside ${t2} and justify a quantitative validation strategy for the resulting system.`
        : `Critically evaluate and justify the theoretical and practical conditions under which ${t1} outperforms alternative approaches.`,
  },
  {
    bloom: 'L6 Create',
    buildQuestion: (t1, t2, uTitle, _marks) =>
      t2
        ? `Design and construct an end-to-end technical pipeline incorporating ${t1} and ${t2} within ${uTitle} and formulate its formal specification.`
        : `Design and develop a generalized methodology based on ${t1} and construct a complete verification procedure.`,
  },
];

export function getTemplatesForDifficulty(diff: 'Easy' | 'Medium' | 'Hard'): CognitiveTemplate[] {
  if (diff === 'Easy') return EASY_TEMPLATES;
  if (diff === 'Hard') return HARD_TEMPLATES;
  return MEDIUM_TEMPLATES;
}

/**
 * Builds default subquestion mark splits for every Question Slot in the given pattern.
 */
export function buildDefaultSubSplitsForPattern(
  pattern: ExamPatternConfig
): QuestionSubSplitConfig {
  const config: QuestionSubSplitConfig = {};

  // Varied 20-mark combinations for 8-question SEE / Supplementary papers
  const seeVariedSplits: Record<number, number[]> = {
    1: [10, 10],
    2: [10, 5, 5],
    3: [8, 6, 6],
    4: [7, 7, 6],
    5: [10, 5, 5],
    6: [4, 4, 6, 6],
    7: [7, 7, 6],
    8: [5, 5, 5, 5],
  };

  for (const slot of pattern.questionSlots) {
    if (slot.fixedSubquestionStructure && slot.fixedSubquestionStructure.length > 0) {
      config[slot.questionNo] = slot.fixedSubquestionStructure.map((f) => ({
        unit: f.unit,
        marks: f.marks,
      }));
    } else if (slot.unitSplits.length === 1 && slot.totalMarks === 20) {
      const u = slot.unitSplits[0].unit;
      if (
        (pattern.examType === 'SEE' ||
          pattern.examType === 'Supplementary' ||
          pattern.totalFullQuestions === 8) &&
        seeVariedSplits[slot.questionNo]
      ) {
        config[slot.questionNo] = seeVariedSplits[slot.questionNo].map((m) => ({
          unit: u,
          marks: m,
        }));
      } else if (slot.questionNo === 1) {
        config[slot.questionNo] = [
          { unit: u, marks: 7 },
          { unit: u, marks: 6 },
          { unit: u, marks: 7 },
        ];
      } else if (slot.questionNo === 2) {
        config[slot.questionNo] = [
          { unit: u, marks: 6 },
          { unit: u, marks: 6 },
          { unit: u, marks: 8 },
        ];
      } else {
        config[slot.questionNo] = [
          { unit: u, marks: 7 },
          { unit: u, marks: 6 },
          { unit: u, marks: 7 },
        ];
      }
    } else if (slot.unitSplits.length === 2 && slot.totalMarks === 20) {
      // Dual-unit 10+10 split (e.g. Q3 in CIE 1 / CIE 2 / Special CIE 1 / Special CIE 2)
      // Default to 4 subquestions: 5+5 (Unit A) + 5+5 (Unit B) = 20M
      const uA = slot.unitSplits[0].unit;
      const uB = slot.unitSplits[1].unit;
      config[slot.questionNo] = [
        { unit: uA, marks: 5 },
        { unit: uA, marks: 5 },
        { unit: uB, marks: 5 },
        { unit: uB, marks: 5 },
      ];
    } else {
      config[slot.questionNo] = slot.unitSplits.map((s) => ({
        unit: s.unit,
        marks: s.marks,
      }));
    }
  }

  return config;
}

/**
 * Strict Post-Generation Validator & Self-Healer for Difficulty & Bloom's Taxonomy Compliance.
 * Guarantees before displaying any question paper that:
 * 1. Easy mode has ONLY L1 Remember and L2 Understand questions (both represented).
 * 2. Medium mode has ONLY L3 Apply and L4 Analyze questions (both represented).
 * 3. Hard mode has ONLY L5 Evaluate and L6 Create questions (both represented).
 * 4. Mixed mode includes all six levels (L1, L2, L3, L4, L5, L6) in a balanced combination.
 * 5. Every subquestion's actual cognitive task genuinely matches its assigned Bloom's level
 *    (never leaving a low-level recall/explanation question labeled as L5/L6 or vice versa).
 */
export function enforceDifficultyAndBloomCompliance(
  sets: QuestionPaperSetData[],
  syllabus: StructuredSyllabusRecord,
  difficultyOption: DifficultyOption,
  seedOffset = 0
): QuestionPaperSetData[] {
  const unitTopicsMap: Record<number, { title: string; topics: string[] }> = {};
  for (const u of syllabus.units) {
    unitTopicsMap[u.unitNumber] = {
      title: u.title || `Unit ${u.unitNumber}`,
      topics: extractSyllabusTopicsFromUnit(u.title, u.topics),
    };
  }

  return sets.map((set, sIdx) => {
    const subQuestions = set.subQuestions.map((sq) => ({ ...sq }));
    const marksList = subQuestions.map((sq) => Number(sq.marks) || 5);
    const targetSchedule = buildSetBloomSchedule(difficultyOption, marksList, sIdx, seedOffset);
    const allowedLevels = getAllowedBloomLevelsForDifficulty(difficultyOption);

    // Step 1: Check each subquestion's current bloomLevel and cognitive match
    subQuestions.forEach((sq, qIdx) => {
      const scheduled = targetSchedule[qIdx];
      const detectedCognitive = classifyQuestionCognitiveBloomLevel(sq.questionText);
      const currentBloomAllowed =
        BLL_LEVELS.includes(sq.bloomLevel) &&
        isBloomLevelAllowedForDifficulty(sq.bloomLevel, difficultyOption);
      const cognitiveMatchesAssigned =
        currentBloomAllowed &&
        doesQuestionMatchCognitiveBloomLevel(sq.questionText, sq.bloomLevel);

      // If cognitive level of questionText is allowed by difficultyOption, align label to cognitive level
      if (
        !cognitiveMatchesAssigned &&
        isBloomLevelAllowedForDifficulty(detectedCognitive, difficultyOption) &&
        doesQuestionMatchCognitiveBloomLevel(sq.questionText, detectedCognitive)
      ) {
        sq.bloomLevel = detectedCognitive;
        sq.difficulty = getDifficultyForBloomLevel(detectedCognitive);
        return;
      }

      // If the question's cognitive requirement or Bloom level is invalid for the selected difficultyOption,
      // regenerate the question statement at the scheduled target Bloom level!
      if (!currentBloomAllowed || !doesQuestionMatchCognitiveBloomLevel(sq.questionText, sq.bloomLevel)) {
        const targetBloom = scheduled?.bloomLevel || allowedLevels[qIdx % allowedLevels.length];
        const targetDiff = getDifficultyForBloomLevel(targetBloom);
        const unitInfo = unitTopicsMap[sq.unitNumber] || {
          title: `Unit ${sq.unitNumber}`,
          topics: [`Unit ${sq.unitNumber}`],
        };
        const topic1 =
          sq.topicFocus && sq.topicFocus.trim()
            ? sq.topicFocus.trim()
            : unitInfo.topics[(qIdx + sIdx * 2 + seedOffset) % Math.max(1, unitInfo.topics.length)] ||
              unitInfo.title;

        const rebuilt = buildSyllabusPracticalQuestion({
          topic1,
          topic2: null,
          unitTitle: unitInfo.title,
          subjectName: syllabus.subjectName || '',
          marks: sq.marks,
          difficulty: targetDiff,
          targetBloom,
          setIdx: sIdx,
          cursor: qIdx,
          questionNo: sq.questionNo,
          seedOffset,
        });

        sq.questionText = rebuilt.questionText;
        sq.bloomLevel = rebuilt.bloomLevel;
        sq.difficulty = targetDiff;
        sq.topicFocus = topic1;
        sq.questionCategory = rebuilt.questionCategory;
        sq.diagramData = rebuilt.diagramData || null;
        sq.tableData = rebuilt.tableData || null;
        sq.codeSnippet = rebuilt.codeSnippet || null;
      } else {
        sq.difficulty = getDifficultyForBloomLevel(sq.bloomLevel);
      }
    });

    // Step 2: Ensure required level coverage across the set
    // (In Mixed mode: all 6 levels L1-L6 must appear; in Easy/Medium/Hard: both allowed levels must appear)
    const requiredLevels: readonly BloomLevelLabel[] =
      difficultyOption === 'Mixed' && subQuestions.length >= 6
        ? BLL_LEVELS
        : allowedLevels.length === 2 && subQuestions.length >= 2
        ? allowedLevels
        : [];

    if (requiredLevels.length > 0) {
      const levelCounts = new Map<BloomLevelLabel, number>();
      for (const lvl of BLL_LEVELS) levelCounts.set(lvl, 0);
      for (const sq of subQuestions) {
        levelCounts.set(sq.bloomLevel, (levelCounts.get(sq.bloomLevel) || 0) + 1);
      }

      const missingLevels = requiredLevels.filter((lvl) => (levelCounts.get(lvl) || 0) === 0);

      for (const missingBloom of missingLevels) {
        // Find a subquestion whose current Bloom level has count > 1 (preferring one where targetSchedule wanted `missingBloom`)
        let replaceIdx = subQuestions.findIndex(
          (sq, idx) =>
            (levelCounts.get(sq.bloomLevel) || 0) > 1 &&
            targetSchedule[idx]?.bloomLevel === missingBloom
        );
        if (replaceIdx === -1) {
          replaceIdx = subQuestions.findIndex(
            (sq) => (levelCounts.get(sq.bloomLevel) || 0) > 1
          );
        }
        if (replaceIdx === -1) break;

        const sq = subQuestions[replaceIdx];
        const oldBloom = sq.bloomLevel;
        const targetDiff = getDifficultyForBloomLevel(missingBloom);
        const unitInfo = unitTopicsMap[sq.unitNumber] || {
          title: `Unit ${sq.unitNumber}`,
          topics: [`Unit ${sq.unitNumber}`],
        };
        const topic1 =
          sq.topicFocus && sq.topicFocus.trim()
            ? sq.topicFocus.trim()
            : unitInfo.topics[
                (replaceIdx + sIdx * 2 + seedOffset) % Math.max(1, unitInfo.topics.length)
              ] || unitInfo.title;

        const rebuilt = buildSyllabusPracticalQuestion({
          topic1,
          topic2: null,
          unitTitle: unitInfo.title,
          subjectName: syllabus.subjectName || '',
          marks: sq.marks,
          difficulty: targetDiff,
          targetBloom: missingBloom,
          setIdx: sIdx,
          cursor: replaceIdx,
          questionNo: sq.questionNo,
          seedOffset,
        });

        sq.questionText = rebuilt.questionText;
        sq.bloomLevel = rebuilt.bloomLevel;
        sq.difficulty = targetDiff;
        sq.topicFocus = topic1;
        sq.questionCategory = rebuilt.questionCategory;
        sq.diagramData = rebuilt.diagramData || null;
        sq.tableData = rebuilt.tableData || null;
        sq.codeSnippet = rebuilt.codeSnippet || null;

        levelCounts.set(oldBloom, Math.max(0, (levelCounts.get(oldBloom) || 1) - 1));
        levelCounts.set(missingBloom, (levelCounts.get(missingBloom) || 0) + 1);
      }
    }

    return {
      ...set,
      subQuestions: subQuestions.map((sq, qIdx) =>
        normalizeAndValidatePracticalSubQuestion(sq, sIdx * 7 + qIdx + seedOffset)
      ),
    };
  });
}

/**
 * Deterministically synthesizes requested sets (Set A, Set B, and/or Set C) strictly from the subject's real syllabus units,
 * partitioning topics across sets and across same-unit questions (e.g. Q1 & Q2 in SEE/Supplementary) so that
 * questions never repeat within a paper and Set A, Set B, and Set C have high semantic difference (65%–85%).
 */
export function synthesizeSetsFromSyllabus(
  syllabus: StructuredSyllabusRecord,
  pattern: ExamPatternConfig,
  difficultyOption: DifficultyOption,
  subSplits: QuestionSubSplitConfig,
  targetSets: PaperSetName[] = PAPER_SETS,
  seedOffset = 0
): QuestionPaperSetData[] {
  // Pre-extract real topics per unit
  const unitTopicsMap: Record<number, { title: string; topics: string[] }> = {};
  for (const u of syllabus.units) {
    const extracted = extractSyllabusTopicsFromUnit(u.title, u.topics);
    unitTopicsMap[u.unitNumber] = {
      title: u.title || `Unit ${u.unitNumber}`,
      topics: extracted,
    };
  }

  // Flatten all subquestion mark values in order so we can build a set-wide balanced Bloom schedule
  const orderedSubSlots: Array<{ qNo: number; subIdx: number; unit: number; marks: number; divider: string }> = [];
  for (const slot of pattern.questionSlots) {
    const qNo = slot.questionNo;
    const splits = subSplits[qNo] || buildDefaultSubSplitsForPattern(pattern)[qNo] || [];
    splits.forEach((splitItem, subIdx) => {
      orderedSubSlots.push({
        qNo,
        subIdx,
        unit: Number(splitItem.unit),
        marks: Number(splitItem.marks),
        divider: slot.unitDividerTitle,
      });
    });
  }

  const allMarksInSet = orderedSubSlots.map((s) => s.marks);

  const sets: QuestionPaperSetData[] = targetSets.map((setName) => {
    const setIdx = PAPER_SETS.indexOf(setName) >= 0 ? PAPER_SETS.indexOf(setName) : 0;
    const subQuestions: SubQuestionItem[] = [];
    const unitCursorInSet: Record<number, number> = {};
    const bloomSchedule = buildSetBloomSchedule(difficultyOption, allMarksInSet, setIdx, seedOffset);

    orderedSubSlots.forEach((slotItem, globalSubIdx) => {
      const { qNo, subIdx, unit: unitNum, marks, divider } = slotItem;
      const letter = String.fromCharCode(97 + subIdx); // 'a', 'b', 'c', 'd'
      const subLabel = `${qNo}${letter}`;

      const unitInfo = unitTopicsMap[unitNum] || {
        title: `Unit ${unitNum}`,
        topics: [`Unit ${unitNum}`],
      };
      const topicsList = unitInfo.topics;
      const cursor = unitCursorInSet[unitNum] || 0;
      unitCursorInSet[unitNum] = cursor + 1;

      const totalTopics = topicsList.length;
      let t1Idx = 0;
      let t2Idx = -1;

      if (totalTopics >= 3) {
        const setStartOffset = Math.max(1, Math.floor(totalTopics / 3)) * setIdx;
        t1Idx = (cursor + setStartOffset + seedOffset) % totalTopics;
        if (totalTopics >= 6) {
          t2Idx = (t1Idx + Math.max(2, Math.floor(totalTopics / 2))) % totalTopics;
          if (t2Idx === t1Idx) t2Idx = (t1Idx + 1) % totalTopics;
        }
      } else if (totalTopics === 2) {
        t1Idx = (cursor + setIdx + seedOffset) % 2;
        t2Idx = (t1Idx + 1) % 2;
      } else {
        t1Idx = 0;
      }

      const topic1 = topicsList[t1Idx] || unitInfo.title;
      const topic2 = t2Idx >= 0 && t2Idx < totalTopics ? topicsList[t2Idx] : null;

      const scheduled = bloomSchedule[globalSubIdx] || {
        bloomLevel: 'L3 Apply' as BloomLevelLabel,
        difficulty: 'Medium' as const,
      };
      const subDiff = scheduled.difficulty;
      const targetBloom = scheduled.bloomLevel;

      const effectiveTopic2 =
        totalTopics >= 5 && marks >= 8 && (setIdx + cursor) % 2 === 0 ? topic2 : null;

      const practicalBuilt = buildSyllabusPracticalQuestion({
        topic1,
        topic2: effectiveTopic2,
        unitTitle: unitInfo.title,
        subjectName: syllabus.subjectName || '',
        marks,
        difficulty: subDiff,
        targetBloom,
        setIdx,
        cursor,
        questionNo: qNo,
        seedOffset,
      });

      const coCode = resolveCOForUnit(unitNum, syllabus);
      const poCode = resolvePOForUnitAndCO(coCode, unitNum, syllabus);

      subQuestions.push(
        normalizeAndValidatePracticalSubQuestion(
          {
            id: `${setName.replace(/\s+/g, '')}_Q${qNo}_${letter}_${Date.now()}_${Math.random()
              .toString(36)
              .slice(2, 6)}`,
            questionNo: qNo,
            subLabel,
            unitNumber: unitNum,
            unitDividerTitle: divider,
            questionText: practicalBuilt.questionText,
            marks,
            difficulty: subDiff,
            bloomLevel: practicalBuilt.bloomLevel,
            courseOutcome: coCode,
            programOutcome: poCode,
            topicFocus: topic1,
            questionCategory: practicalBuilt.questionCategory,
            diagramData: practicalBuilt.diagramData || null,
            tableData: practicalBuilt.tableData || null,
            codeSnippet: practicalBuilt.codeSnippet || null,
          },
          setIdx * 5 + cursor + seedOffset
        )
      );
    });

    return {
      setName,
      subQuestions,
    };
  });

  return ensureSemanticDifferenceTarget(sets, syllabus, pattern, difficultyOption, seedOffset);
}

export function synthesizeThreeSetsFromSyllabus(
  syllabus: StructuredSyllabusRecord,
  pattern: ExamPatternConfig,
  difficultyOption: DifficultyOption,
  subSplits: QuestionSubSplitConfig,
  seedOffset = 0
): QuestionPaperSetData[] {
  return synthesizeSetsFromSyllabus(syllabus, pattern, difficultyOption, subSplits, PAPER_SETS, seedOffset);
}

/**
 * Automatically checks pairwise semantic difference across generated sets
 * and revises any overlapping questions so that every pair meets >= 60-70% semantic difference,
 * while preserving each subquestion's target Bloom level and difficulty compliance.
 */
export function ensureSemanticDifferenceTarget(
  sets: QuestionPaperSetData[],
  syllabus: StructuredSyllabusRecord,
  _pattern: ExamPatternConfig,
  difficultyOption: DifficultyOption,
  seedOffset = 0
): QuestionPaperSetData[] {
  const updatedSets: QuestionPaperSetData[] = sets.map((s) => ({
    ...s,
    subQuestions: s.subQuestions.map((sq) => ({ ...sq })),
  }));

  const unitTopicsMap: Record<number, { title: string; topics: string[] }> = {};
  for (const u of syllabus.units) {
    unitTopicsMap[u.unitNumber] = {
      title: u.title || `Unit ${u.unitNumber}`,
      topics: extractSyllabusTopicsFromUnit(u.title, u.topics),
    };
  }

  // 1. Intra-set de-duplication pass (ensures Q1 & Q2 from Unit 1, Q3 & Q4 from Unit 2, etc. never repeat within the same paper)
  for (let sIdx = 0; sIdx < updatedSets.length; sIdx++) {
    const singleSet = updatedSets[sIdx];
    for (let bIdx = 1; bIdx < singleSet.subQuestions.length; bIdx++) {
      const qB = singleSet.subQuestions[bIdx];
      for (let aIdx = 0; aIdx < bIdx; aIdx++) {
        const qA = singleSet.subQuestions[aIdx];
        if (qA.unitNumber !== qB.unitNumber) continue;
        const sim = computeQuestionPairSimilarity(qA.questionText, qB.questionText);
        if (sim >= 0.45) {
          const unitInfo = unitTopicsMap[qB.unitNumber] || {
            title: `Unit ${qB.unitNumber}`,
            topics: [`Unit ${qB.unitNumber}`],
          };
          const usedInUnit = new Set(
            singleSet.subQuestions
              .slice(0, bIdx)
              .filter((x) => x.unitNumber === qB.unitNumber)
              .map((x) => (x.topicFocus || '').toLowerCase())
          );
          const candidateTopics = unitInfo.topics.filter(
            (t) => !usedInUnit.has(t.toLowerCase())
          );
          const pool = candidateTopics.length > 0 ? candidateTopics : unitInfo.topics;
          const pickedTopic = pool[(bIdx + sIdx * 2 + 1) % pool.length] || unitInfo.title;
          const targetBloom = isBloomLevelAllowedForDifficulty(qB.bloomLevel, difficultyOption)
            ? qB.bloomLevel
            : undefined;
          const diff = targetBloom
            ? getDifficultyForBloomLevel(targetBloom)
            : qB.difficulty || assignSubquestionDifficulty(difficultyOption, bIdx, qB.questionNo);

          const rebuilt = buildSyllabusPracticalQuestion({
            topic1: pickedTopic,
            topic2: null,
            unitTitle: unitInfo.title,
            subjectName: syllabus.subjectName || '',
            marks: qB.marks,
            difficulty: diff,
            targetBloom,
            setIdx: sIdx,
            cursor: bIdx + 1,
            questionNo: qB.questionNo,
            seedOffset: bIdx + sIdx + seedOffset,
          });

          qB.questionText = rebuilt.questionText;
          qB.bloomLevel = rebuilt.bloomLevel;
          qB.difficulty = getDifficultyForBloomLevel(rebuilt.bloomLevel);
          qB.topicFocus = pickedTopic;
          qB.questionCategory = rebuilt.questionCategory;
          qB.diagramData = rebuilt.diagramData || null;
          qB.tableData = rebuilt.tableData || null;
          qB.codeSnippet = rebuilt.codeSnippet || null;
        }
      }
    }
  }

  if (updatedSets.length >= 2) {
    // 2. Up to 4 refinement passes to eliminate any cross-set question overlap
    for (let pass = 0; pass < 4; pass++) {
      const report = evaluateAllSetsSimilarity(updatedSets);
      if (report.minSemanticDifferencePercent >= 65 && report.allPairsMeetTarget) {
        break;
      }

      for (let i = 0; i < updatedSets.length; i++) {
        for (let j = i + 1; j < updatedSets.length; j++) {
          const s1 = updatedSets[i];
          const s2 = updatedSets[j];

          s2.subQuestions.forEach((q2, q2Idx) => {
            for (const q1 of s1.subQuestions) {
              const sim = computeQuestionPairSimilarity(q1.questionText, q2.questionText);
              if (sim >= 0.38) {
                const unitInfo = unitTopicsMap[q2.unitNumber] || {
                  title: `Unit ${q2.unitNumber}`,
                  topics: [`Unit ${q2.unitNumber}`],
                };
                const usedTopicsInS1AndS2 = new Set([
                  ...s1.subQuestions
                    .filter((x) => x.unitNumber === q2.unitNumber)
                    .map((x) => (x.topicFocus || '').toLowerCase()),
                  ...s2.subQuestions
                    .filter((x) => x.unitNumber === q2.unitNumber && x.id !== q2.id)
                    .map((x) => (x.topicFocus || '').toLowerCase()),
                ]);
                const candidateTopics = unitInfo.topics.filter(
                  (t) => !usedTopicsInS1AndS2.has(t.toLowerCase())
                );
                const pool = candidateTopics.length > 0 ? candidateTopics : unitInfo.topics;
                const pickedTopic =
                  pool[(q2Idx + j * 3 + pass * 2 + 1) % pool.length] || unitInfo.title;

                const targetBloom = isBloomLevelAllowedForDifficulty(q2.bloomLevel, difficultyOption)
                  ? q2.bloomLevel
                  : undefined;
                const diff = targetBloom
                  ? getDifficultyForBloomLevel(targetBloom)
                  : q2.difficulty || assignSubquestionDifficulty(difficultyOption, q2Idx, q2.questionNo);

                const rebuilt = buildSyllabusPracticalQuestion({
                  topic1: pickedTopic,
                  topic2: null,
                  unitTitle: unitInfo.title,
                  subjectName: syllabus.subjectName || '',
                  marks: q2.marks,
                  difficulty: diff,
                  targetBloom,
                  setIdx: j,
                  cursor: q2Idx + pass + 2,
                  questionNo: q2.questionNo,
                  seedOffset: j * 3 + pass + seedOffset,
                });

                q2.questionText = rebuilt.questionText;
                q2.bloomLevel = rebuilt.bloomLevel;
                q2.difficulty = getDifficultyForBloomLevel(rebuilt.bloomLevel);
                q2.topicFocus = pickedTopic;
                q2.questionCategory = rebuilt.questionCategory;
                q2.diagramData = rebuilt.diagramData || null;
                q2.tableData = rebuilt.tableData || null;
                q2.codeSnippet = rebuilt.codeSnippet || null;
              }
            }
          });
        }
      }
    }
  }

  return enforceDifficultyAndBloomCompliance(
    updatedSets,
    syllabus,
    difficultyOption,
    seedOffset
  );
}

/**
 * Generates only the selected sets (e.g. Set A, Set B, and/or Set C) by attempting
 * the server-side Gemini endpoint `/api/qp/generate` first, validating & normalizing all mappings,
 * and falling back to or refining with the deterministic syllabus synthesis engine.
 */
export async function generateQuestionPaperSets(params: {
  subjectCode: string;
  subjectName: string;
  department: string;
  semester: number;
  syllabus: StructuredSyllabusRecord;
  pattern: ExamPatternConfig;
  difficultyOption: DifficultyOption;
  subSplits: QuestionSubSplitConfig;
  selectedSets?: PaperSetName[];
  seedOffset?: number;
}): Promise<{ sets: QuestionPaperSetData[]; generationSource: string }> {
  const {
    subjectCode,
    subjectName,
    department,
    semester,
    syllabus,
    pattern,
    difficultyOption,
    subSplits,
    selectedSets = PAPER_SETS,
    seedOffset = 0,
  } = params;

  const targetSets = selectedSets.length > 0 ? selectedSets : PAPER_SETS;

  // Flatten all subquestion mark values in order so we can pass target Bloom schedule to AI hydration
  const orderedMarks: number[] = [];
  for (const slot of pattern.questionSlots) {
    const qNo = slot.questionNo;
    const splits = subSplits[qNo] || buildDefaultSubSplitsForPattern(pattern)[qNo] || [];
    for (const sp of splits) orderedMarks.push(Number(sp.marks));
  }

  try {
    const response = await fetch('/api/qp/generate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        subjectCode,
        subjectName,
        department,
        semester,
        syllabus,
        pattern,
        difficultyOption,
        subSplits,
        selectedSets: targetSets,
        seedOffset,
      }),
    });

    if (response.ok) {
      const data = await response.json();
      if (data && Array.isArray(data.sets) && data.sets.length > 0) {
        // Hydrate and strictly align AI output to exact subSplits, real COs, real POs, and valid BLLs
        const hydratedSets: QuestionPaperSetData[] = targetSets.map((setName, sIdx) => {
          const rawSet =
            data.sets.find((s: any) => s.setName === setName) ||
            data.sets[sIdx] || { subQuestions: [] };
          const rawQs: any[] = Array.isArray(rawSet.subQuestions) ? rawSet.subQuestions : [];
          const subQuestions: SubQuestionItem[] = [];
          const setBloomSchedule = buildSetBloomSchedule(
            difficultyOption,
            orderedMarks,
            sIdx,
            seedOffset
          );
          let rawCursor = 0;
          let globalSubIdx = 0;

          for (const slot of pattern.questionSlots) {
            const qNo = slot.questionNo;
            const splits = subSplits[qNo] || buildDefaultSubSplitsForPattern(pattern)[qNo] || [];

            splits.forEach((splitItem, subIdx) => {
              const letter = String.fromCharCode(97 + subIdx);
              const subLabel = `${qNo}${letter}`;
              const unitNum = Number(splitItem.unit);
              const marks = Number(splitItem.marks);

              const matchingRaw =
                rawQs.find(
                  (rq) =>
                    Number(rq.questionNo) === qNo &&
                    String(rq.subLabel || '').toLowerCase() === subLabel.toLowerCase()
                ) || rawQs[rawCursor++];

              const scheduled = setBloomSchedule[globalSubIdx] || {
                bloomLevel: 'L3 Apply' as BloomLevelLabel,
                difficulty: 'Medium' as const,
              };
              globalSubIdx++;

              const qText =
                matchingRaw?.questionText && String(matchingRaw.questionText).trim().length >= 12
                  ? String(matchingRaw.questionText).trim()
                  : '';

              const validCOs = (syllabus.courseOutcomes || []).map((c) => c.code.toUpperCase());
              const rawCO = String(matchingRaw?.courseOutcome || '').trim().toUpperCase();
              const coCode = validCOs.includes(rawCO)
                ? rawCO
                : resolveCOForUnit(unitNum, syllabus);

              const validPOs = (syllabus.programOutcomes || []).map((p) => p.code.toUpperCase());
              const rawPO = String(matchingRaw?.programOutcome || '').trim().toUpperCase();
              const poCode =
                validPOs.length > 0
                  ? validPOs.includes(rawPO)
                    ? rawPO
                    : resolvePOForUnitAndCO(coCode, unitNum, syllabus)
                  : '';

              const enforcedDifficulty =
                difficultyOption === 'Easy' ||
                difficultyOption === 'Medium' ||
                difficultyOption === 'Hard'
                  ? difficultyOption
                  : scheduled.difficulty;

              const bloom = normalizeBloomLabel(
                matchingRaw?.bloomLevel,
                qText,
                enforcedDifficulty
              );
              const subDiff = getDifficultyForBloomLevel(bloom);

              subQuestions.push(
                normalizeAndValidatePracticalSubQuestion(
                  {
                    id: `${setName.replace(/\s+/g, '')}_Q${qNo}_${letter}_${Date.now()}_${Math.random()
                      .toString(36)
                      .slice(2, 6)}`,
                    questionNo: qNo,
                    subLabel,
                    unitNumber: unitNum,
                    unitDividerTitle: slot.unitDividerTitle,
                    questionText: qText,
                    marks,
                    difficulty: subDiff,
                    bloomLevel: bloom,
                    courseOutcome: coCode,
                    programOutcome: poCode,
                    topicFocus: matchingRaw?.topicFocus || '',
                    questionCategory: matchingRaw?.questionCategory,
                    diagramData: matchingRaw?.diagramData || null,
                    tableData: matchingRaw?.tableData || null,
                    codeSnippet: matchingRaw?.codeSnippet || null,
                  },
                  sIdx * 7 + subIdx + qNo + seedOffset
                )
              );
            });
          }

          return {
            setName,
            subQuestions,
          };
        });

        // Fill any missing questionText from deterministic syllabus engine and enforce semantic difference & Bloom compliance
        const fallbackSets = synthesizeSetsFromSyllabus(
          syllabus,
          pattern,
          difficultyOption,
          subSplits,
          targetSets,
          seedOffset
        );

        hydratedSets.forEach((hSet, sIdx) => {
          hSet.subQuestions.forEach((sq, qIdx) => {
            if (!sq.questionText || sq.questionText.length < 12) {
              const fb = fallbackSets[sIdx]?.subQuestions[qIdx];
              if (fb) {
                sq.questionText = fb.questionText;
                sq.bloomLevel = fb.bloomLevel;
                sq.difficulty = fb.difficulty;
                sq.topicFocus = fb.topicFocus;
                sq.questionCategory = fb.questionCategory;
                sq.diagramData = fb.diagramData || null;
                sq.tableData = fb.tableData || null;
                sq.codeSnippet = fb.codeSnippet || null;
              }
            }
          });
        });

        const refined = ensureSemanticDifferenceTarget(
          hydratedSets,
          syllabus,
          pattern,
          difficultyOption,
          seedOffset
        );
        return {
          sets: refined,
          generationSource: 'AI + Syllabus Verification Engine',
        };
      }
    }
  } catch {
    // Fallback to deterministic syllabus engine if server endpoint is unreachable or unconfigured
  }

  const deterministicSets = synthesizeSetsFromSyllabus(
    syllabus,
    pattern,
    difficultyOption,
    subSplits,
    targetSets,
    seedOffset
  );

  return {
    sets: deterministicSets,
    generationSource: 'Syllabus-Grounded Synthesis Engine',
  };
}
