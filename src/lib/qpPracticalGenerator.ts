import {
  BloomLevelLabel,
  QuestionCategoryType,
  QuestionDiagramData,
  QuestionGraphEdge,
  QuestionGraphNode,
  QuestionTableData,
  QuestionTableRow,
  SubQuestionItem,
  normalizeBloomLabel,
  getDifficultyForBloomLevel,
  getAllowedBloomLevelsForDifficulty,
} from './qpPatterns';

export type PracticalTopicDomain =
  | 'GRAPH_SHORTEST_PATH'
  | 'GRAPH_MST'
  | 'GRAPH_TRAVERSAL'
  | 'TREE_STRUCTURE'
  | 'DP_GREEDY_TABLE'
  | 'SORT_SEARCH_TRACE'
  | 'RECURRENCE_COMPLEXITY'
  | 'DS_LINEAR_HASH'
  | 'PROGRAMMING_CODE'
  | 'ML_AI_NUMERICAL_TABLE'
  | 'OS_DBMS_SE_SYSTEMS'
  | 'MATH_ENG_NUMERICAL'
  | 'CONCEPTUAL_THEORY';

/**
 * Classifies a syllabus topic (along with its unit title and subject name) into the most accurate
 * academic domain so that practical questions (graphs, algorithms, programs, numericals, tables)
 * are generated wherever relevant across ALL subjects.
 */
export function classifySyllabusTopicDomain(
  topic: string,
  unitTitle = '',
  subjectName = ''
): PracticalTopicDomain {
  const topicOnly = (topic || '').toLowerCase();
  const full = `${topic} ${unitTitle} ${subjectName}`.toLowerCase();

  const matchDomainOnText = (t: string): PracticalTopicDomain | null => {
    // 1. Graph Shortest Path
    if (
      /\b(dijkstra|bellman[\s-]*ford|floyd[\s-]*warshall|shortest\s+paths?|single\s+source\s+shortest|all[\s-]*pairs\s+shortest)\b/.test(
        t
      )
    ) {
      return 'GRAPH_SHORTEST_PATH';
    }

    // 2. Graph Minimum Spanning Tree
    if (
      /\b(prim(?:'?s)?(?:\s+algorithm)?|kruskal(?:'?s)?(?:\s+algorithm)?|minimum\s+spanning\s+trees?|minimum\s+cost\s+spanning|mst)\b/.test(
        t
      )
    ) {
      return 'GRAPH_MST';
    }

    // 3. Graph Traversal, Connectivity, Flow, TSP, Automata / State Graphs
    if (
      /\b(breadth\s+first|bfs|depth\s+first|dfs|topological\s+sort(?:ing)?|transitive\s+closure|warshall'?s|bipartite|connected\s+component|articulation\s+point|biconnected|traveling\s+sales|tsp|network\s+flow|ford[\s-]*fulkerson|max\s+flow|graph\s+coloring|hamiltonian|eulerian|adjacency\s+matrix|adjacency\s+list|graph\s+traversal|graph\s+representation|dfa|nfa|finite\s+automata|thompson|subset\s+construction)\b/.test(
        t
      )
    ) {
      return 'GRAPH_TRAVERSAL';
    }

    // 4. Tree Structures, Heaps, Huffman, Search Trees, Backtracking State Space Trees
    if (
      /\b(binary\s+tree|binary\s+search\s+tree|bst|avl\s+tree|red[\s-]*black|b[\s-]*tree|b\+\s*tree|splay\s+tree|heap\s+tree|min[\s-]*heap|max[\s-]*heap|huffman|trie|tree\s+traversal|inorder|preorder|postorder|state[\s-]*space\s+tree|n[\s-]*queens|sum\s+of\s+subsets|branch\s+and\s+bound|minimax|alpha[\s-]*beta|a\*\s*algorithm|ao\*|game\s+tree)\b/.test(
        t
      )
    ) {
      return 'TREE_STRUCTURE';
    }

    // 5. Recurrence Relations & Asymptotic Time/Space Complexity
    if (
      /\b(asymptotic|big[\s-]*oh|big[\s-]*omega|big[\s-]*theta|time\s+complexity|space\s+complexity|recurrence\s+relations?|master\s+theorem|substitution\s+method|recursion\s+tree\s+method|order\s+of\s+growth|worst[\s-]*case|best[\s-]*case|average[\s-]*case|amortized|mathematical\s+analysis\s+of\s+(?:non[\s-]*)?recursive|np[\s-]*complete|np[\s-]*hard|p\s+and\s+np)\b/.test(
        t
      )
    ) {
      return 'RECURRENCE_COMPLEXITY';
    }

    // 6. Dynamic Programming & Greedy Optimization Tables
    if (
      /\b(knapsack|job\s+sequencing|activity\s+selection|optimal\s+merge|matrix\s+chain|longest\s+common\s+subsequence|lcs|optimal\s+binary\s+search\s+tree|obst|coin\s+change|multistage\s+graph|reliability\s+design|dynamic\s+programming|greedy\s+method|greedy\s+technique)\b/i.test(
        t
      )
    ) {
      return 'DP_GREEDY_TABLE';
    }

    // 7. Sorting, Searching, String Matching & Divide-and-Conquer Tracing
    if (
      /\b(merge\s+sort|quick\s+sort|heap\s+sort|insertion\s+sort|selection\s+sort|bubble\s+sort|shell\s+sort|radix\s+sort|counting\s+sort|binary\s+search|interpolation\s+search|linear\s+search|strassen|divide\s+and\s+conquer|decrease\s+and\s+conquer|transform\s+and\s+conquer|presorting|horspool|boyer[\s-]*moore|knuth[\s-]*morris[\s-]*pratt|kmp|rabin[\s-]*karp|string\s+matching)\b/.test(
        t
      )
    ) {
      return 'SORT_SEARCH_TRACE';
    }

    return null;
  };

  // Match on specific topic first
  const byTopic = matchDomainOnText(topicOnly);
  if (byTopic) return byTopic;

  const t = `${topic} ${unitTitle}`.toLowerCase();

  // 8. Linear Data Structures & Hashing
  if (
    /\b(stack|infix|postfix|prefix|polish\s+notation|queue|circular\s+queue|priority\s+queue|deque|linked\s+list|singly\s+linked|doubly\s+linked|circular\s+linked|hash\s+table|hashing|collision\s+resolution|linear\s+probing|quadratic\s+probing|double\s+hashing|open\s+addressing|separate\s+chaining|sparse\s+matrix|polynomial\s+addition|tower\s+of\s+hanoi)\b/.test(
      t
    )
  ) {
    return 'DS_LINEAR_HASH';
  }

  // 9. Machine Learning, AI, Data Science, Deep Learning, NLP Calculations & Datasets
  if (
    /\b(confusion\s+matrix|precision|recall|f1[\s-]*score|roc\s+curve|decision\s+tree|id3|c4\.5|cart|entropy|information\s+gain|gini\s+index|naive\s+bayes|bayesian\s+belief|k[\s-]*nearest|knn|k[\s-]*means|hierarchical\s+clustering|dbscan|linear\s+regression|logistic\s+regression|support\s+vector|svm|perceptron|backpropagation|multi[\s-]*layer\s+perceptron|mlp|activation\s+function|sigmoid|relu|softmax|convolutional\s+neural|cnn|stride|padding|pooling|lstm|gru|self[\s-]*attention|transformer|tf[\s-]*idf|n[\s-]*gram|minimum\s+edit\s+distance|levenshtein|viterbi|hidden\s+markov|hmm|q[\s-]*learning|reinforcement\s+learning|pca|principal\s+component)\b/.test(
      t
    )
  ) {
    return 'ML_AI_NUMERICAL_TABLE';
  }

  // 10. OS, DBMS, Compiler, Software Engineering Models & Calculations
  if (
    /\b(cpu\s+scheduling|fcfs|sjf|srtf|round\s+robin|priority\s+scheduling|gantt\s+chart|turnaround\s+time|waiting\s+time|banker'?s\s+algorithm|deadlock\s+avoidance|safe\s+sequence|page\s+replacement|belady|fifo\s+page|lru|optimal\s+page|disk\s+scheduling|sstf|scan|c[\s-]*scan|functional\s+dependenc|canonical\s+cover|attribute\s+closure|1nf|2nf|3nf|bcnf|lossless\s+join|conflict\s+serializab|precedence\s+graph|sql\s+quer|relational\s+algebra|first\s+and\s+follow|ll\(1\)|lr\(0\)|slr|lalr|three[\s-]*address\s+code|dag|data\s+flow\s+diagram|dfd|state\s+chart|cyclomatic\s+complexity|path\s+testing|equivalence\s+partitioning|boundary\s+value\s+analysis|cocomo|function\s+point)\b/.test(
      t
    )
  ) {
    return 'OS_DBMS_SE_SYSTEMS';
  }

  // 11. Programming, OOP, Web, Scripting, System Calls
  if (
    /\b(constructor|destructor|operator\s+overloading|function\s+overloading|inheritance|polymorphism|virtual\s+function|abstract\s+class|interface|package|exception\s+handling|try[\s-]*catch|multithreading|runnable|synchronized|generics|template|stl|collection\s+framework|lambda|stream\s+api|pointer|malloc|calloc|struct|union|file\s+handling|fstream|stdio|servlet|jsp|jdbc|react|hooks|dom|event\s+handling|rest\s+api|socket\s+programming|fork\(\)|exec\(\)|pthread|openmp|mpi|cuda|verilog|vhdl)\b/.test(
      t
    ) ||
    (/\b(c\+\+|java|python|c\s+programming|object\s+oriented|web\s+technology|full\s+stack|programming)\b/.test(
      full
    ) &&
      /\b(array|string|function|method|class|object|loop|control|statement|variable|data\s+type|module|decorator|generator|iterator|list|tuple|dictionary|set)\b/.test(
        t
      ))
  ) {
    return 'PROGRAMMING_CODE';
  }

  // 12. Mathematics, Numerical Methods, Electronics, Control, Signals, Core Engineering Calculations
  if (
    /\b(newton[\s-]*raphson|regula[\s-]*falsi|bisection\s+method|secant\s+method|gauss[\s-]*seidel|gauss[\s-]*jacobi|gauss\s+elimination|lu\s+decomposition|runge[\s-]*kutta|taylor'?s\s+series|picard|milne|adams[\s-]*bashforth|simpson'?s|trapezoidal|weddle|newton'?s\s+forward|newton'?s\s+backward|lagrange'?s\s+interpolation|divided\s+difference|eigenvalue|eigenvector|power\s+method|laplace\s+transform|inverse\s+laplace|fourier\s+series|fourier\s+transform|dft|fft|z[\s-]*transform|cauchy[\s-]*riemann|analytic\s+function|residue\s+theorem|binomial\s+distribution|poisson\s+distribution|normal\s+distribution|exponential\s+distribution|markov\s+chain|queuing\s+model|m\/m\/1|simplex\s+method|transportation\s+problem|assignment\s+problem|hungarian|PERT|CPM|critical\s+path|karnaugh\s+map|k[\s-]*map|quine[\s-]*mccluskey|boolean\s+expression|combinational\s+circuit|flip[\s-]*flop|counter|shift\s+register|op[\s-]*amp|bjt|mosfet|transfer\s+function|block\s+diagram\s+reduction|signal\s+flow\s+graph|mason'?s\s+gain|routh[\s-]*hurwitz|root\s+locus|bode\s+plot|nyquist|pid\s+controller|state\s+space\s+model|nyquist\s+rate|sampling\s+theorem|snr|shannon[\s-]*hartley|hamming\s+code|crc|cyclic\s+redundancy|ip\s+addressing|subnetting|cidr|tcp\s+congestion|leaky\s+bucket|token\s+bucket|rsa\s+algorithm|diffie[\s-]*hellman|caesar\s+cipher|playfair|hill\s+cipher)\b/.test(
      t
    )
  ) {
    return 'MATH_ENG_NUMERICAL';
  }

  return 'CONCEPTUAL_THEORY';
}

/**
 * Ensures every node in a QuestionDiagramData has well-spaced, readable (x, y) coordinates
 * inside a 360 x 155 coordinate system.
 */
export function ensureDiagramNodeCoordinates(diagram: QuestionDiagramData): QuestionDiagramData {
  const nodes = Array.isArray(diagram.nodes) ? diagram.nodes : [];
  const edges = Array.isArray(diagram.edges) ? diagram.edges : [];
  if (nodes.length === 0) {
    return { ...diagram, nodes: [], edges: [] };
  }

  const hasValidCoords = nodes.every(
    (n) =>
      typeof n.x === 'number' &&
      typeof n.y === 'number' &&
      Number.isFinite(n.x) &&
      Number.isFinite(n.y) &&
      n.x >= 15 &&
      n.x <= 345 &&
      n.y >= 15 &&
      n.y <= 145
  );

  // Check if any two nodes overlap too closely
  let hasOverlap = false;
  if (hasValidCoords) {
    for (let i = 0; i < nodes.length; i++) {
      for (let j = i + 1; j < nodes.length; j++) {
        const dx = (nodes[i].x || 0) - (nodes[j].x || 0);
        const dy = (nodes[i].y || 0) - (nodes[j].y || 0);
        if (Math.hypot(dx, dy) < 28) {
          hasOverlap = true;
          break;
        }
      }
    }
  }

  if (hasValidCoords && !hasOverlap) {
    return {
      diagramType: diagram.diagramType || 'graph',
      ...(diagram.title ? { title: diagram.title } : {}),
      directed: Boolean(diagram.directed),
      nodes: nodes.map((n) => ({
        id: String(n.id),
        label: String(n.label || n.id),
        x: Math.round(Number(n.x)),
        y: Math.round(Number(n.y)),
      })),
      edges: edges.map((e) => ({
        from: String(e.from),
        to: String(e.to),
        ...(e.weight !== undefined && e.weight !== null && String(e.weight).trim() !== ''
          ? { weight: String(e.weight).trim() }
          : {}),
        ...(e.directed !== undefined ? { directed: Boolean(e.directed) } : {}),
      })),
    };
  }

  const count = nodes.length;
  let positionedNodes: QuestionGraphNode[] = [];

  if (diagram.diagramType === 'tree') {
    // Hierarchical binary/multi-way tree layout
    // Level 0: 1 node, Level 1: up to 2 nodes, Level 2: up to 4 nodes
    const treeCoords: Array<[number, number]> = [
      [180, 24], // 0: Root
      [105, 76], // 1: L
      [255, 76], // 2: R
      [62, 128], // 3: LL
      [148, 128], // 4: LR
      [212, 128], // 5: RL
      [298, 128], // 6: RR
      [35, 142],
      [325, 142],
    ];
    positionedNodes = nodes.map((n, idx) => {
      const [x, y] = treeCoords[idx] || [
        45 + ((idx * 55) % 270),
        26 + Math.min(115, Math.floor(idx / 3) * 48),
      ];
      return {
        id: String(n.id),
        label: String(n.label || n.id),
        x,
        y,
      };
    });
  } else if (diagram.diagramType === 'flowchart') {
    // Clean horizontal / 2-row workflow layout
    const perRow = Math.min(4, count);
    positionedNodes = nodes.map((n, idx) => {
      const row = Math.floor(idx / perRow);
      const colInRow = idx % perRow;
      const col = row % 2 === 1 ? perRow - 1 - colInRow : colInRow;
      const spacingX = perRow > 1 ? 260 / (perRow - 1) : 0;
      const x = Math.round(50 + col * spacingX);
      const y = count <= perRow ? 76 : 44 + row * 68;
      return {
        id: String(n.id),
        label: String(n.label || n.id),
        x,
        y,
      };
    });
  } else {
    // Textbook graph layout for 4 to 8 vertices
    const presetsByCount: Record<number, Array<[number, number]>> = {
      3: [
        [80, 118],
        [180, 28],
        [280, 118],
      ],
      4: [
        [75, 36],
        [285, 36],
        [75, 122],
        [285, 122],
      ],
      5: [
        [52, 78],
        [145, 26],
        [285, 38],
        [145, 130],
        [285, 118],
      ],
      6: [
        [46, 78],
        [135, 26],
        [245, 26],
        [135, 130],
        [245, 130],
        [318, 78],
      ],
      7: [
        [40, 78],
        [115, 25],
        [205, 25],
        [295, 42],
        [115, 130],
        [205, 130],
        [295, 115],
      ],
    };

    const preset = presetsByCount[count];
    if (preset) {
      positionedNodes = nodes.map((n, idx) => ({
        id: String(n.id),
        label: String(n.label || n.id),
        x: preset[idx][0],
        y: preset[idx][1],
      }));
    } else {
      const cx = 180;
      const cy = 78;
      const rx = 132;
      const ry = 54;
      positionedNodes = nodes.map((n, idx) => {
        const angle = -Math.PI / 2 + (2 * Math.PI * idx) / Math.max(1, count);
        return {
          id: String(n.id),
          label: String(n.label || n.id),
          x: Math.round(cx + rx * Math.cos(angle)),
          y: Math.round(cy + ry * Math.sin(angle)),
        };
      });
    }
  }

  return {
    diagramType: diagram.diagramType || 'graph',
    ...(diagram.title ? { title: diagram.title } : {}),
    directed: Boolean(diagram.directed),
    nodes: positionedNodes,
    edges: edges.map((e) => ({
      from: String(e.from),
      to: String(e.to),
      ...(e.weight !== undefined && e.weight !== null && String(e.weight).trim() !== ''
        ? { weight: String(e.weight).trim() }
        : {}),
      ...(e.directed !== undefined ? { directed: Boolean(e.directed) } : {}),
    })),
  };
}

/**
 * Normalizes any raw table object (including 2D arrays `string[][]` from AI JSON)
 * into a Firestore-safe `QuestionTableData` (`rows: Array<{ cells: string[] }>`).
 */
export function normalizeQuestionTableData(raw: any): QuestionTableData | null {
  if (!raw || typeof raw !== 'object') return null;
  const headers: string[] = Array.isArray(raw.headers)
    ? raw.headers.map((h: any) => String(h ?? '').trim()).filter(Boolean)
    : [];
  const rawRows: any[] = Array.isArray(raw.rows) ? raw.rows : [];
  if (headers.length === 0 || rawRows.length === 0) return null;

  const rows: QuestionTableRow[] = [];
  for (const r of rawRows) {
    if (Array.isArray(r)) {
      rows.push({ cells: r.map((c: any) => String(c ?? '').trim()) });
    } else if (r && Array.isArray(r.cells)) {
      rows.push({ cells: r.cells.map((c: any) => String(c ?? '').trim()) });
    }
  }

  if (rows.length === 0) return null;
  return {
    ...(raw.caption ? { caption: String(raw.caption).trim() } : {}),
    headers,
    rows,
  };
}

/**
 * Normalizes any raw diagram object from AI JSON into a validated `QuestionDiagramData`
 * with guaranteed vertex coordinates and valid edges.
 */
export function normalizeQuestionDiagramData(raw: any): QuestionDiagramData | null {
  if (!raw || typeof raw !== 'object') return null;
  const rawNodes = Array.isArray(raw.nodes) ? raw.nodes : [];
  const rawEdges = Array.isArray(raw.edges) ? raw.edges : [];
  if (rawNodes.length < 2 || rawEdges.length < 1) return null;

  const nodes: QuestionGraphNode[] = rawNodes.map((n: any, idx: number) => {
    if (typeof n === 'string') {
      return { id: n.trim(), label: n.trim() };
    }
    const id = String(n?.id ?? n?.label ?? String.fromCharCode(65 + idx)).trim();
    const label = String(n?.label ?? id).trim();
    return {
      id,
      label,
      ...(typeof n?.x === 'number' ? { x: n.x } : {}),
      ...(typeof n?.y === 'number' ? { y: n.y } : {}),
    };
  });

  const nodeIds = new Set(nodes.map((n) => n.id.toLowerCase()));
  const findNodeId = (ref: string): string | null => {
    const clean = ref.trim();
    const exact = nodes.find(
      (n) => n.id.toLowerCase() === clean.toLowerCase() || n.label.toLowerCase() === clean.toLowerCase()
    );
    return exact ? exact.id : null;
  };

  const edges: QuestionGraphEdge[] = [];
  for (const e of rawEdges) {
    if (!e || typeof e !== 'object') continue;
    const fromId = findNodeId(String(e.from ?? e.source ?? e.u ?? ''));
    const toId = findNodeId(String(e.to ?? e.target ?? e.v ?? ''));
    if (fromId && toId && nodeIds.has(fromId.toLowerCase()) && nodeIds.has(toId.toLowerCase())) {
      edges.push({
        from: fromId,
        to: toId,
        ...(e.weight !== undefined && e.weight !== null && String(e.weight).trim() !== ''
          ? { weight: String(e.weight).trim() }
          : {}),
        ...(e.directed !== undefined ? { directed: Boolean(e.directed) } : {}),
      });
    }
  }

  if (edges.length === 0) return null;

  const dtype =
    raw.diagramType === 'tree' || raw.diagramType === 'flowchart' ? raw.diagramType : 'graph';

  return ensureDiagramNodeCoordinates({
    diagramType: dtype,
    ...(raw.title ? { title: String(raw.title).trim() } : {}),
    directed: Boolean(raw.directed),
    nodes,
    edges,
  });
}

/**
 * Generates a concrete weighted graph diagram (6 vertices A..F) with distinct weights per variant
 */
export function buildWeightedGraphDiagram(
  variantIdx: number,
  directed: boolean,
  title?: string
): QuestionDiagramData {
  const weightSets: number[][] = [
    [4, 2, 5, 10, 3, 8, 2, 6, 3],
    [6, 3, 4, 9, 2, 7, 5, 4, 8],
    [5, 7, 3, 8, 4, 6, 2, 9, 5],
    [3, 8, 2, 7, 5, 4, 6, 3, 7],
  ];
  const w = weightSets[Math.abs(variantIdx) % weightSets.length];

  return ensureDiagramNodeCoordinates({
    diagramType: 'graph',
    title: title || (directed ? 'Directed Weighted Graph G = (V, E)' : 'Undirected Weighted Graph G = (V, E)'),
    directed,
    nodes: [
      { id: 'A', label: 'A', x: 46, y: 78 },
      { id: 'B', label: 'B', x: 135, y: 26 },
      { id: 'C', label: 'C', x: 245, y: 26 },
      { id: 'D', label: 'D', x: 135, y: 130 },
      { id: 'E', label: 'E', x: 245, y: 130 },
      { id: 'F', label: 'F', x: 318, y: 78 },
    ],
    edges: [
      { from: 'A', to: 'B', weight: String(w[0]), directed },
      { from: 'A', to: 'D', weight: String(w[1]), directed },
      { from: 'B', to: 'C', weight: String(w[2]), directed },
      { from: 'B', to: 'D', weight: String(w[3]), directed },
      { from: 'D', to: 'C', weight: String(w[4]), directed },
      { from: 'D', to: 'E', weight: String(w[5]), directed },
      { from: 'C', to: 'E', weight: String(w[6]), directed },
      { from: 'C', to: 'F', weight: String(w[7]), directed },
      { from: 'E', to: 'F', weight: String(w[8]), directed },
    ],
  });
}

/**
 * Generates a concrete binary tree / search tree diagram (7 nodes) with distinct keys per variant
 */
export function buildTreeDiagram(variantIdx: number, title?: string): QuestionDiagramData {
  const labelSets: string[][] = [
    ['50', '30', '70', '20', '40', '60', '80'],
    ['45', '25', '65', '15', '35', '55', '85'],
    ['60', '35', '80', '20', '48', '70', '92'],
    ['40', '22', '68', '12', '30', '54', '78'],
  ];
  const labels = labelSets[Math.abs(variantIdx) % labelSets.length];

  return ensureDiagramNodeCoordinates({
    diagramType: 'tree',
    title: title || 'Binary Tree / Search Tree Representation',
    directed: false,
    nodes: [
      { id: 'N0', label: labels[0], x: 180, y: 24 },
      { id: 'N1', label: labels[1], x: 105, y: 76 },
      { id: 'N2', label: labels[2], x: 255, y: 76 },
      { id: 'N3', label: labels[3], x: 62, y: 128 },
      { id: 'N4', label: labels[4], x: 148, y: 128 },
      { id: 'N5', label: labels[5], x: 212, y: 128 },
      { id: 'N6', label: labels[6], x: 298, y: 128 },
    ],
    edges: [
      { from: 'N0', to: 'N1' },
      { from: 'N0', to: 'N2' },
      { from: 'N1', to: 'N3' },
      { from: 'N1', to: 'N4' },
      { from: 'N2', to: 'N5' },
      { from: 'N2', to: 'N6' },
    ],
  });
}

/**
 * Synthesizes a subject-oriented, syllabus-grounded question (blending practical problems,
 * graphs, numericals, tables, code, and theory according to topic, marks, difficulty, and target Bloom level).
 *
 * Strict Difficulty-to-Bloom's Mapping:
 * - Easy: Only L1 (Remember) and L2 (Understand)
 * - Medium: Only L3 (Apply) and L4 (Analyze)
 * - Hard: Only L5 (Evaluate) and L6 (Create)
 */
export function buildSyllabusPracticalQuestion(params: {
  topic1: string;
  topic2: string | null;
  unitTitle: string;
  subjectName: string;
  marks: number;
  difficulty: 'Easy' | 'Medium' | 'Hard';
  targetBloom?: BloomLevelLabel;
  setIdx: number;
  cursor: number;
  questionNo: number;
  seedOffset?: number;
}): {
  questionText: string;
  bloomLevel: BloomLevelLabel;
  questionCategory: QuestionCategoryType;
  diagramData?: QuestionDiagramData | null;
  tableData?: QuestionTableData | null;
  codeSnippet?: string | null;
} {
  const {
    topic1,
    topic2,
    unitTitle,
    subjectName,
    marks,
    difficulty,
    targetBloom: rawTargetBloom,
    setIdx,
    cursor,
    questionNo,
    seedOffset = 0,
  } = params;

  const variant = Math.abs(setIdx * 3 + cursor + questionNo + seedOffset);
  const domain = classifySyllabusTopicDomain(topic1, unitTitle, subjectName);

  // Determine the exact target Bloom level strictly allowed by `difficulty`
  const allowedBlooms = getAllowedBloomLevelsForDifficulty(difficulty);
  const targetBloom: BloomLevelLabel =
    rawTargetBloom && allowedBlooms.includes(rawTargetBloom)
      ? rawTargetBloom
      : allowedBlooms[variant % allowedBlooms.length];

  // ---------------------------------------------------------------------------
  // EASY TIER (or Mixed L1 / L2 slot): Strictly L1 Remember or L2 Understand
  // ---------------------------------------------------------------------------
  if (targetBloom === 'L1 Remember') {
    const l1Templates = [
      topic2 && marks >= 6
        ? `Define ${topic1} and list the primary characteristics and applications of ${topic2} in ${unitTitle}.`
        : `Define ${topic1} and state its fundamental properties, technical terminology, and key characteristics in ${unitTitle}.`,
      topic2 && marks >= 6
        ? `State the formal definition of ${topic1} and enumerate the fundamental rules and classifications of ${topic2} under ${unitTitle}.`
        : `State the fundamental principles of ${topic1} and list its essential components and standard classifications in ${unitTitle}.`,
      topic2 && marks >= 6
        ? `Recall and state the basic concepts of ${topic1} and list the key features of ${topic2} in the context of ${unitTitle}.`
        : `What is ${topic1}? List its defining features, governing rules, and primary terminology in ${unitTitle}.`,
    ];
    return {
      questionText: l1Templates[variant % l1Templates.length],
      bloomLevel: 'L1 Remember',
      questionCategory: 'Theory',
      diagramData: null,
      tableData: null,
      codeSnippet: null,
    };
  }

  if (targetBloom === 'L2 Understand') {
    const l2Templates = [
      topic2 && marks >= 6
        ? `Explain the core working principles of ${topic1} and describe how it relates to ${topic2} with suitable examples.`
        : `Explain the concept, operational stages, and key advantages of ${topic1} under ${unitTitle} with a suitable example.`,
      topic2 && marks >= 6
        ? `Describe the conceptual architecture of ${topic1} and summarize the significance of ${topic2} in ${unitTitle}.`
        : `Describe the working mechanism of ${topic1} in ${unitTitle} and interpret its role with a neat conceptual illustration.`,
      topic2 && marks >= 6
        ? `Summarize the foundational principles of ${topic1} and explain the operational flow of ${topic2} in ${unitTitle}.`
        : `Explain how ${topic1} operates in ${unitTitle} and summarize its key conceptual characteristics and practical relevance.`,
    ];
    return {
      questionText: l2Templates[variant % l2Templates.length],
      bloomLevel: 'L2 Understand',
      questionCategory: 'Theory',
      diagramData: null,
      tableData: null,
      codeSnippet: null,
    };
  }

  // ---------------------------------------------------------------------------
  // MEDIUM (L3 Apply, L4 Analyze) & HARD (L5 Evaluate, L6 Create) DOMAIN BUILDERS
  // Every branch formulates a question whose actual cognitive requirement matches `targetBloom`
  // ---------------------------------------------------------------------------
  switch (domain) {
    case 'GRAPH_SHORTEST_PATH': {
      const isDirected = !/undirected/i.test(topic1);
      const graphDiagram = buildWeightedGraphDiagram(
        variant,
        isDirected,
        `Weighted Graph G for ${topic1}`
      );
      const isAllPairs = /floyd|warshall|all[\s-]*pairs/i.test(topic1);

      let questionText: string;
      if (targetBloom === 'L3 Apply') {
        questionText = isAllPairs
          ? `Apply ${topic1} to compute the all-pairs shortest path distance matrix D for the weighted graph G shown below. Show the step-by-step intermediate distance matrices.`
          : `Apply ${topic1} to find the shortest path and minimum distance from source vertex 'A' to all other vertices in the weighted graph G shown below. Trace each step showing the distance table and shortest-path tree.`;
      } else if (targetBloom === 'L4 Analyze') {
        questionText = isAllPairs
          ? `Analyze the execution of ${topic1} on the weighted graph G shown below by examining the intermediate distance matrix transitions at each vertex stage, and compare its asymptotic time and space complexity with repeated single-source shortest path execution.`
          : `Analyze the step-by-step vertex relaxation behavior of ${topic1} on the weighted graph G shown below starting from source vertex 'A', and differentiate its structural assumptions and time complexity from alternative shortest-path techniques.`;
      } else if (targetBloom === 'L5 Evaluate') {
        questionText = isAllPairs
          ? `Critically evaluate the optimality and computational trade-offs of ${topic1} using the weighted graph G shown below, and justify with mathematical criteria whether this dynamic programming approach is optimal for dense versus sparse graphs.`
          : `Critically evaluate the greedy choice property and edge-relaxation optimality of ${topic1} on the weighted graph G shown below from source vertex 'A', and justify with formal criteria whether the algorithm remains valid when negative-weight edges are present.`;
      } else {
        // L6 Create
        questionText = isAllPairs
          ? `Design and formulate an enhanced all-pairs shortest path algorithm based on ${topic1} for the weighted network graph G shown below that reconstructs the complete minimum-cost routing paths while detecting negative-weight cycles.`
          : `Design and formulate an optimized shortest-path routing algorithm based on ${topic1} for the weighted graph G shown below from source vertex 'A', and construct the complete predecessor tree and complexity model.`;
      }

      return {
        questionText,
        bloomLevel: targetBloom,
        questionCategory: 'Graph / Diagram',
        diagramData: graphDiagram,
        tableData: null,
        codeSnippet: null,
      };
    }

    case 'GRAPH_MST': {
      const graphDiagram = buildWeightedGraphDiagram(
        variant,
        false,
        `Connected Undirected Weighted Graph G for ${topic1}`
      );

      let questionText: string;
      if (targetBloom === 'L3 Apply') {
        questionText = `Apply ${topic1} to find the Minimum Spanning Tree (MST) for the undirected weighted graph G shown below. Show the step-by-step edge selection, intermediate tree states, and calculate the total minimum cost.`;
      } else if (targetBloom === 'L4 Analyze') {
        questionText = `Analyze the edge-selection sequence and cycle-detection/cut properties of ${topic1} on the undirected weighted graph G shown below, and compare its time complexity across adjacency matrix and heap-based adjacency list representations.`;
      } else if (targetBloom === 'L5 Evaluate') {
        questionText = `Critically evaluate the optimality of the Minimum Spanning Tree produced by ${topic1} on the undirected weighted graph G shown below, and justify using the cut property criteria whether the resulting MST is unique.`;
      } else {
        questionText = `Design and formulate a complete Minimum Spanning Tree construction algorithm using ${topic1} for the weighted network graph G shown below that enforces degree constraints at root vertex 'A' while minimizing total edge weight.`;
      }

      return {
        questionText,
        bloomLevel: targetBloom,
        questionCategory: 'Graph / Diagram',
        diagramData: graphDiagram,
        tableData: null,
        codeSnippet: null,
      };
    }

    case 'GRAPH_TRAVERSAL': {
      const isDirected = /topological|transitive|warshall|flow|ford|dfa|nfa/i.test(topic1);
      const graphDiagram = buildWeightedGraphDiagram(
        variant,
        isDirected,
        `Graph Representation G = (V, E) for ${topic1}`
      );

      let questionText: string;
      if (targetBloom === 'L3 Apply') {
        questionText = `Consider the graph G = (V, E) shown in the diagram below. Apply ${topic1} starting from vertex 'A' and trace the step-by-step execution order showing the auxiliary data structure state at every stage.`;
      } else if (targetBloom === 'L4 Analyze') {
        questionText = `Analyze the structural properties and edge classification (tree, back, forward, cross edges) resulting from executing ${topic1} on the graph G = (V, E) shown below starting at vertex 'A', and examine its time and space complexity.`;
      } else if (targetBloom === 'L5 Evaluate') {
        questionText = `Critically evaluate the efficiency and correctness of ${topic1} when applied to the graph G = (V, E) shown below from vertex 'A', and justify with formal criteria its suitability for cycle detection and connectivity verification.`;
      } else {
        questionText = `Design and formulate an automated graph-processing algorithm based on ${topic1} for the graph G = (V, E) shown below to identify strongly connected components / critical bottlenecks starting from vertex 'A'.`;
      }

      return {
        questionText,
        bloomLevel: targetBloom,
        questionCategory: 'Graph / Diagram',
        diagramData: graphDiagram,
        tableData: null,
        codeSnippet: null,
      };
    }

    case 'TREE_STRUCTURE': {
      const keySets = [
        '45, 25, 65, 15, 35, 55, 85, 10, 30',
        '50, 30, 70, 20, 40, 60, 80, 35, 65',
        '40, 20, 60, 10, 30, 50, 70, 25, 55',
      ];
      const keys = keySets[variant % keySets.length];
      const treeDiagram = buildTreeDiagram(variant, `Reference Tree Structure for ${topic1}`);

      if (/huffman/i.test(topic1)) {
        const freqSets = [
          [
            ['Character', 'A', 'B', 'C', 'D', 'E', 'F'],
            ['Frequency', '5', '9', '12', '13', '16', '45'],
          ],
          [
            ['Character', 'P', 'Q', 'R', 'S', 'T', 'U'],
            ['Frequency', '8', '10', '15', '18', '22', '27'],
          ],
          [
            ['Symbol', 'S1', 'S2', 'S3', 'S4', 'S5', 'S6'],
            ['Probability', '0.08', '0.12', '0.15', '0.20', '0.22', '0.23'],
          ],
        ];
        const chosen = freqSets[variant % freqSets.length];
        let questionText: string;
        if (targetBloom === 'L3 Apply') {
          questionText = `Apply ${topic1} to construct the optimal prefix code tree for the character frequency table given below. Determine the binary code for each symbol and calculate the average code length.`;
        } else if (targetBloom === 'L4 Analyze') {
          questionText = `Analyze the prefix-free tree structure generated by ${topic1} for the frequency distribution table below, and compare its compression ratio and entropy bounds against fixed-length encoding.`;
        } else if (targetBloom === 'L5 Evaluate') {
          questionText = `Critically evaluate the coding optimality of ${topic1} using the frequency distribution table below, and justify with information-theoretic criteria why greedy minimum-frequency merging guarantees minimum weighted path length.`;
        } else {
          questionText = `Design and formulate an adaptive lossless encoding and decoding scheme based on ${topic1} for the symbol frequency table below, and construct the complete tree model and compression efficiency formulation.`;
        }
        return {
          questionText,
          bloomLevel: targetBloom,
          questionCategory: 'Table / Matrix',
          diagramData: null,
          tableData: {
            caption: `Character Frequency Distribution for ${topic1}`,
            headers: chosen[0],
            rows: [{ cells: chosen[1] }],
          },
          codeSnippet: null,
        };
      }

      let questionText: string;
      if (targetBloom === 'L3 Apply') {
        questionText = `Apply the insertion and balancing/traversal rules of ${topic1} using the reference tree shown below, and trace the step-by-step tree states when processing the key sequence: {${keys}}.`;
      } else if (targetBloom === 'L4 Analyze') {
        questionText = `Analyze the structural height balance, rotation/split transitions, and search complexity of ${topic1} with reference to the tree diagram below when inserting the key sequence: {${keys}}.`;
      } else if (targetBloom === 'L5 Evaluate') {
        questionText = `Critically evaluate the worst-case and amortized search/update performance of ${topic1} using the reference tree below for the key sequence {${keys}}, and justify its trade-offs against alternative tree structures.`;
      } else {
        questionText = `Design and construct a self-balancing/hierarchical algorithm for ${topic1} illustrated by the reference tree below, and formulate the invariants required to maintain logarithmic height over the key sequence {${keys}}.`;
      }

      return {
        questionText,
        bloomLevel: targetBloom,
        questionCategory: 'Graph / Diagram',
        diagramData: treeDiagram,
        tableData: null,
        codeSnippet: null,
      };
    }

    case 'DP_GREEDY_TABLE': {
      const capSets = [
        {
          cap: 15,
          headers: ['Item (i)', '1', '2', '3', '4', '5'],
          weights: ['Weight (w_i)', '2', '3', '5', '7', '1'],
          profits: ['Profit (p_i)', '10', '5', '15', '7', '6'],
        },
        {
          cap: 8,
          headers: ['Item (i)', '1', '2', '3', '4'],
          weights: ['Weight (w_i)', '2', '3', '4', '5'],
          profits: ['Profit (p_i)', '3', '4', '5', '6'],
        },
        {
          cap: 10,
          headers: ['Item (i)', '1', '2', '3', '4', '5'],
          weights: ['Weight (w_i)', '1', '2', '3', '4', '5'],
          profits: ['Profit (p_i)', '4', '6', '12', '15', '18'],
        },
      ];
      const ds = capSets[variant % capSets.length];

      if (/lcs|longest\s+common\s+subsequence/i.test(topic1)) {
        const pairs = [
          ['X = "ABCBDAB"', 'Y = "BDCABA"'],
          ['X = "AGGTAB"', 'Y = "GXTXAYB"'],
          ['X = "STONE"', 'Y = "LONGEST"'],
        ];
        const pair = pairs[variant % pairs.length];
        let questionText: string;
        if (targetBloom === 'L3 Apply') {
          questionText = `Apply Dynamic Programming (${topic1}) to compute the length and actual sequence of the Longest Common Subsequence for strings ${pair[0]} and ${pair[1]}, showing the complete step-by-step DP table.`;
        } else if (targetBloom === 'L4 Analyze') {
          questionText = `Analyze the overlapping subproblem structure and state-transition dependencies of ${topic1} on strings ${pair[0]} and ${pair[1]}, and compare its time and space complexity against recursive backtracking.`;
        } else if (targetBloom === 'L5 Evaluate') {
          questionText = `Critically evaluate the optimal substructure property of ${topic1} using strings ${pair[0]} and ${pair[1]}, and justify how space complexity can be reduced to O(min(m, n)) without losing optimality.`;
        } else {
          questionText = `Formulate the dynamic programming recurrence model and design a space-optimized algorithm for ${topic1} to reconstruct all distinct longest common subsequences between ${pair[0]} and ${pair[1]}.`;
        }
        return {
          questionText,
          bloomLevel: targetBloom,
          questionCategory: 'Algorithm / Trace',
          diagramData: null,
          tableData: null,
          codeSnippet: null,
        };
      }

      let questionText: string;
      if (targetBloom === 'L3 Apply') {
        questionText = `Apply ${topic1} to solve the optimization problem for capacity M = ${ds.cap} using the item weights and profits given in the table below. Show all intermediate computation steps and determine the optimal solution vector and maximum profit.`;
      } else if (targetBloom === 'L4 Analyze') {
        questionText = `Analyze the state transitions and decision choices of ${topic1} for capacity M = ${ds.cap} using the dataset in the table below, and differentiate the solution behavior between 0/1 Dynamic Programming and Greedy selection.`;
      } else if (targetBloom === 'L5 Evaluate') {
        questionText = `Critically evaluate the optimality of ${topic1} for capacity M = ${ds.cap} on the problem instance given in the table below, and justify with formal criteria whether a greedy profit-to-weight ratio heuristic yields the global optimum.`;
      } else {
        questionText = `Formulate the mathematical optimization model and design a generalized algorithm for ${topic1} under capacity constraint M = ${ds.cap} using the dataset below, incorporating item multiplicity and bounding criteria.`;
      }

      return {
        questionText,
        bloomLevel: targetBloom,
        questionCategory: 'Table / Matrix',
        diagramData: null,
        tableData: {
          caption: `Problem Instance Data (Capacity M = ${ds.cap})`,
          headers: ds.headers,
          rows: [{ cells: ds.weights }, { cells: ds.profits }],
        },
        codeSnippet: null,
      };
    }

    case 'SORT_SEARCH_TRACE': {
      const arraySets = [
        '[38, 27, 43, 3, 9, 82, 10, 19]',
        '[64, 25, 12, 22, 11, 90, 45, 33]',
        '[52, 18, 74, 31, 9, 63, 47, 29]',
      ];
      const arr = arraySets[variant % arraySets.length];

      if (/string\s+matching|horspool|boyer|kmp|rabin/i.test(topic1)) {
        const patterns = [
          { text: '"JIM_SAW_ME_IN_A_BARBERSHOP"', pat: '"BARBER"' },
          { text: '"ABABDABACDABABCABAB"', pat: '"ABABCABAB"' },
          { text: '"COMPUTER_ENGINEERING_EXAM"', pat: '"ENGINE"' },
        ];
        const p = patterns[variant % patterns.length];
        let questionText: string;
        if (targetBloom === 'L3 Apply') {
          questionText = `Apply ${topic1} to compute the shift/prefix table for pattern P = ${p.pat} and trace the step-by-step character comparisons to locate P in text T = ${p.text}.`;
        } else if (targetBloom === 'L4 Analyze') {
          questionText = `Analyze the pattern-shifting behavior of ${topic1} when searching for P = ${p.pat} in T = ${p.text}, and compare the total number of character comparisons against naive brute-force string matching.`;
        } else if (targetBloom === 'L5 Evaluate') {
          questionText = `Critically evaluate the worst-case and average-case matching efficiency of ${topic1} using pattern P = ${p.pat} and text T = ${p.text}, and justify the conditions under which preprocessing overhead is optimal.`;
        } else {
          questionText = `Design and formulate an optimized multi-pattern string matching algorithm based on ${topic1} to locate all occurrences of P = ${p.pat} in T = ${p.text} with linear-time worst-case guarantees.`;
        }
        return {
          questionText,
          bloomLevel: targetBloom,
          questionCategory: 'Algorithm / Trace',
          diagramData: null,
          tableData: null,
          codeSnippet: null,
        };
      }

      let questionText: string;
      if (targetBloom === 'L3 Apply') {
        questionText = `Apply ${topic1} and trace its step-by-step execution on the input array A = ${arr}, showing each pass or partition state clearly.`;
      } else if (targetBloom === 'L4 Analyze') {
        questionText = `Analyze the partitioning/merging recurrence and element comparison count of ${topic1} on the input array A = ${arr}, and examine its best-case, average-case, and worst-case time complexity.`;
      } else if (targetBloom === 'L5 Evaluate') {
        questionText = `Critically evaluate the stability, in-place memory overhead, and worst-case degradation of ${topic1} on the input array A = ${arr}, and justify with quantitative criteria how pivot/partition selection impacts performance.`;
      } else {
        questionText = `Design and formulate a hybrid sorting/searching algorithm extending ${topic1} for the input dataset A = ${arr} that guarantees O(n log n) worst-case time complexity while minimizing auxiliary memory.`;
      }

      return {
        questionText,
        bloomLevel: targetBloom,
        questionCategory: 'Algorithm / Trace',
        diagramData: null,
        tableData: null,
        codeSnippet: null,
      };
    }

    case 'RECURRENCE_COMPLEXITY': {
      const recSets = [
        '(i) T(n) = 2T(n/2) + n log n   (ii) T(n) = 4T(n/2) + n²   (iii) T(n) = 3T(n/3) + n',
        '(i) T(n) = 8T(n/2) + n²        (ii) T(n) = 2T(n/2) + n    (iii) T(n) = T(n-1) + n',
        '(i) T(n) = 9T(n/3) + n         (ii) T(n) = 2T(n/4) + √n   (iii) T(n) = T(n/2) + 1',
      ];
      const recs = recSets[variant % recSets.length];
      let questionText: string;
      if (targetBloom === 'L3 Apply') {
        questionText = `Apply ${topic1} to solve the following recurrence relations and calculate their tight asymptotic bounds (Θ-notation) with step-by-step working:\n${recs}`;
      } else if (targetBloom === 'L4 Analyze') {
        questionText = `Analyze the asymptotic growth rates and recursion-tree depth of the following recurrence relations under ${topic1}, and compare their dominant cost terms across levels:\n${recs}`;
      } else if (targetBloom === 'L5 Evaluate') {
        questionText = `Critically evaluate the applicability and regularity conditions of ${topic1} for the following recurrence relations, and justify with formal asymptotic criteria which algorithm design offers superior scalability:\n${recs}`;
      } else {
        questionText = `Formulate the exact mathematical recurrence model under ${topic1} for a divide-and-conquer system and construct the closed-form asymptotic proof for:\n${recs}`;
      }
      return {
        questionText,
        bloomLevel: targetBloom,
        questionCategory: 'Problem / Numerical',
        diagramData: null,
        tableData: null,
        codeSnippet: null,
      };
    }

    case 'DS_LINEAR_HASH': {
      if (/hash|probing|chaining|collision/i.test(topic1)) {
        const keyLists = [
          '{23, 43, 13, 27, 39, 14, 53, 31}',
          '{18, 41, 22, 44, 59, 32, 31, 73}',
          '{12, 25, 36, 47, 58, 69, 80, 91}',
        ];
        const kl = keyLists[variant % keyLists.length];
        let questionText: string;
        if (targetBloom === 'L3 Apply') {
          questionText = `Given a hash table of size m = 11 and hash function h(k) = k mod 11, apply ${topic1} to insert the key sequence ${kl}. Show the hash table state after each insertion and calculate the total collisions.`;
        } else if (targetBloom === 'L4 Analyze') {
          questionText = `Analyze the primary and secondary clustering behavior of ${topic1} when inserting the key sequence ${kl} into a hash table of size m = 11 (h(k) = k mod 11), and compare its average probe count against separate chaining.`;
        } else if (targetBloom === 'L5 Evaluate') {
          questionText = `Critically evaluate the load-factor degradation and probe efficiency of ${topic1} for key sequence ${kl} in a table of size m = 11, and justify with quantitative criteria when dynamic rehashing becomes mandatory.`;
        } else {
          questionText = `Design and formulate a collision-resilient hashing scheme extending ${topic1} for key sequence ${kl} (table size m = 11) that bounds worst-case lookup probes to O(1) amortized time.`;
        }
        return {
          questionText,
          bloomLevel: targetBloom,
          questionCategory: 'Problem / Numerical',
          diagramData: null,
          tableData: null,
          codeSnippet: null,
        };
      }

      if (/infix|postfix|prefix|polish|expression/i.test(topic1)) {
        const exprs = [
          'A + (B * C - (D / E ^ F) * G) * H',
          '(A + B) * (C ^ (D - E) + F) / G',
          'A * (B + C / D) - E ^ (F + G)',
        ];
        const ex = exprs[variant % exprs.length];
        let questionText: string;
        if (targetBloom === 'L3 Apply') {
          questionText = `Apply the stack-based algorithm for ${topic1} to convert the infix expression "${ex}" into its postfix form, showing the input symbol, stack contents, and output string at every step.`;
        } else if (targetBloom === 'L4 Analyze') {
          questionText = `Analyze operator precedence, associativity transitions, and stack-depth variations during ${topic1} on the expression "${ex}", and trace the complete state table.`;
        } else if (targetBloom === 'L5 Evaluate') {
          questionText = `Critically evaluate the correctness and boundary error-handling of stack-based ${topic1} on the expression "${ex}", and justify how mismatched parentheses and unary operators are validated.`;
        } else {
          questionText = `Design and develop a complete two-phase expression compiler algorithm for ${topic1} that converts "${ex}" into postfix notation and constructs its abstract syntax evaluation trace.`;
        }
        return {
          questionText,
          bloomLevel: targetBloom,
          questionCategory: 'Algorithm / Trace',
          diagramData: null,
          tableData: null,
          codeSnippet: null,
        };
      }

      let questionText: string;
      if (targetBloom === 'L3 Apply') {
        questionText = `Apply the operations of ${topic1} (${unitTitle}) to implement insertion, deletion, and traversal functions with overflow/underflow checks, and trace them with a concrete example.`;
      } else if (targetBloom === 'L4 Analyze') {
        questionText = `Analyze the pointer/index manipulation steps and time-space trade-offs of ${topic1} in ${unitTitle}, comparing static array-based representation against dynamic memory allocation.`;
      } else if (targetBloom === 'L5 Evaluate') {
        questionText = `Critically evaluate the memory utilization, boundary safety, and asymptotic operation costs of ${topic1} under ${unitTitle}, and justify its selection for real-time buffering applications.`;
      } else {
        questionText = `Design and develop a complete modular ADT implementation for ${topic1} (${unitTitle}) supporting dynamic resizing, boundary validation, and iterator traversal.`;
      }
      return {
        questionText,
        bloomLevel: targetBloom,
        questionCategory: 'Programming / Code',
        diagramData: null,
        tableData: null,
        codeSnippet: null,
      };
    }

    case 'PROGRAMMING_CODE': {
      const sampleSnippet = `// Code segment for ${topic1}\nint computeResult(int arr[], int n) {\n    int acc = arr[0];\n    for (int i = 1; i < n; i++) {\n        acc = (arr[i] > acc) ? (acc + arr[i]) : (acc ^ arr[i]);\n    }\n    return acc;\n}\n// Input: arr = {4, 7, 2, 9}, n = 4`;

      if (targetBloom === 'L3 Apply') {
        return {
          questionText: `Apply the concepts of ${topic1} (${unitTitle}) to write a complete working program/function with input validation and trace its output on a sample test case.`,
          bloomLevel: 'L3 Apply',
          questionCategory: 'Programming / Code',
          diagramData: null,
          tableData: null,
          codeSnippet: null,
        };
      }
      if (targetBloom === 'L4 Analyze') {
        return {
          questionText: `Analyze the following program segment illustrating ${topic1} in ${unitTitle}. Trace its execution flow step-by-step, determine the exact output produced, and examine its runtime behavior:`,
          bloomLevel: 'L4 Analyze',
          questionCategory: 'Programming / Code',
          diagramData: null,
          tableData: null,
          codeSnippet: sampleSnippet,
        };
      }
      if (targetBloom === 'L5 Evaluate') {
        return {
          questionText: `Critically evaluate the design, exception safety, and computational efficiency of the following program segment for ${topic1} (${unitTitle}), and justify specific refactoring improvements:`,
          bloomLevel: 'L5 Evaluate',
          questionCategory: 'Programming / Code',
          diagramData: null,
          tableData: null,
          codeSnippet: sampleSnippet,
        };
      }
      return {
        questionText: `Design and develop a complete, modular, production-grade program implementing ${topic1} (${unitTitle}), formulating the class/module hierarchy, error-handling architecture, and verification test suite.`,
        bloomLevel: 'L6 Create',
        questionCategory: 'Programming / Code',
        diagramData: null,
        tableData: null,
        codeSnippet: null,
      };
    }

    case 'ML_AI_NUMERICAL_TABLE': {
      if (/confusion\s+matrix|precision|recall|f1|accuracy|roc/i.test(topic1)) {
        const cmSets = [
          { tp: '85', fp: '15', fn: '10', tn: '90', total: '200' },
          { tp: '120', fp: '20', fn: '30', tn: '80', total: '250' },
          { tp: '64', fp: '16', fn: '12', tn: '108', total: '200' },
        ];
        const cm = cmSets[variant % cmSets.length];
        let questionText: string;
        if (targetBloom === 'L3 Apply') {
          questionText = `A binary classification model was tested on ${cm.total} samples under ${topic1}, yielding the confusion matrix below. Apply the evaluation formulas to calculate Accuracy, Precision, Recall, Specificity, and F1-Score step-by-step.`;
        } else if (targetBloom === 'L4 Analyze') {
          questionText = `Analyze the Type-I (False Positive) and Type-II (False Negative) error distribution in the confusion matrix below for ${topic1} (N = ${cm.total}), and examine the trade-off between Precision and Recall.`;
        } else if (targetBloom === 'L5 Evaluate') {
          questionText = `Critically evaluate the classifier's reliability using Accuracy, Precision, Recall, and F1-Score from the confusion matrix below (N = ${cm.total}) under ${topic1}, and justify whether this model is suitable for high-risk medical/fraud detection.`;
        } else {
          questionText = `Formulate a cost-sensitive decision threshold optimization model for ${topic1} using the confusion matrix below (N = ${cm.total}), and design a weighted evaluation metric that penalizes false negatives three times more than false positives.`;
        }
        return {
          questionText,
          bloomLevel: targetBloom,
          questionCategory: 'Table / Matrix',
          diagramData: null,
          tableData: {
            caption: `Confusion Matrix (N = ${cm.total} Samples)`,
            headers: ['Actual \\ Predicted', 'Predicted Positive', 'Predicted Negative'],
            rows: [
              { cells: ['Actual Positive', `TP = ${cm.tp}`, `FN = ${cm.fn}`] },
              { cells: ['Actual Negative', `FP = ${cm.fp}`, `TN = ${cm.tn}`] },
            ],
          },
          codeSnippet: null,
        };
      }

      if (/regression|least\s+squares|correlation/i.test(topic1)) {
        const regSets = [
          {
            x: ['x (Input Feature)', '1', '2', '3', '4', '5'],
            y: ['y (Target Output)', '2', '4', '5', '4', '5'],
            testX: '6',
          },
          {
            x: ['x (Study Hours)', '2', '4', '6', '8', '10'],
            y: ['y (Exam Score)', '45', '55', '65', '78', '88'],
            testX: '7',
          },
        ];
        const rg = regSets[variant % regSets.length];
        let questionText: string;
        if (targetBloom === 'L3 Apply') {
          questionText = `Apply ${topic1} to fit a linear model y = b₀ + b₁x for the dataset given in the table below. Calculate the slope (b₁), intercept (b₀), and predict the target output y when x = ${rg.testX}.`;
        } else if (targetBloom === 'L4 Analyze') {
          questionText = `Analyze the residual errors and coefficient of determination (R²) for the linear model y = b₀ + b₁x fitted via ${topic1} on the dataset below, and examine the sensitivity of predictions at x = ${rg.testX}.`;
        } else if (targetBloom === 'L5 Evaluate') {
          questionText = `Critically evaluate the goodness-of-fit and linearity assumptions of ${topic1} on the training dataset below, and justify using residual error criteria whether regularization is required for predicting at x = ${rg.testX}.`;
        } else {
          questionText = `Formulate the regularized least-squares objective function for ${topic1} and construct the closed-form predictive model y = b₀ + b₁x for the dataset below to forecast the output at x = ${rg.testX}.`;
        }
        return {
          questionText,
          bloomLevel: targetBloom,
          questionCategory: 'Table / Matrix',
          diagramData: null,
          tableData: {
            caption: `Training Dataset for ${topic1}`,
            headers: ['Observation', 'Sample 1', 'Sample 2', 'Sample 3', 'Sample 4', 'Sample 5'],
            rows: [{ cells: rg.x }, { cells: rg.y }],
          },
          codeSnippet: null,
        };
      }

      let questionText: string;
      if (targetBloom === 'L3 Apply') {
        questionText = `Apply ${topic1} (${unitTitle}) on the training dataset shown in the table below to compute the model parameters/splitting criterion step-by-step and classify a new test instance.`;
      } else if (targetBloom === 'L4 Analyze') {
        questionText = `Analyze the feature importance, decision boundary behavior, and computational steps of ${topic1} (${unitTitle}) on the dataset shown in the table below.`;
      } else if (targetBloom === 'L5 Evaluate') {
        questionText = `Critically evaluate the generalization performance, bias-variance trade-off, and overfitting risks of ${topic1} (${unitTitle}) using the dataset shown below, and justify appropriate validation criteria.`;
      } else {
        questionText = `Design and formulate a complete end-to-end learning pipeline incorporating ${topic1} (${unitTitle}) for the dataset below, specifying feature encoding, mathematical optimization objective, and inference rules.`;
      }

      return {
        questionText,
        bloomLevel: targetBloom,
        questionCategory: 'Table / Matrix',
        diagramData: null,
        tableData: {
          caption: `Sample Dataset for ${topic1}`,
          headers: ['Instance', 'Feature A', 'Feature B', 'Score (x)', 'Target Class'],
          rows: [
            { cells: ['D1', 'High', 'True', '2.5', 'Positive (Yes)'] },
            { cells: ['D2', 'High', 'False', '3.0', 'Positive (Yes)'] },
            { cells: ['D3', 'Low', 'True', '1.2', 'Negative (No)'] },
            { cells: ['D4', 'Medium', 'False', '1.8', 'Negative (No)'] },
            { cells: ['D5', 'Medium', 'True', '2.8', 'Positive (Yes)'] },
          ],
        },
        codeSnippet: null,
      };
    }

    case 'OS_DBMS_SE_SYSTEMS': {
      if (/scheduling|fcfs|sjf|srtf|round\s+robin|gantt|turnaround/i.test(topic1)) {
        const bursts = [
          ['8', '4', '9', '5'],
          ['10', '6', '2', '4'],
          ['7', '5', '3', '8'],
        ][variant % 3];
        let questionText: string;
        if (targetBloom === 'L3 Apply') {
          questionText = `Consider the processes with Arrival Times and CPU Burst Times given in the table below. Apply ${topic1} to construct the Gantt chart, and calculate the Completion Time, Turnaround Time (TAT), and Waiting Time (WT) for each process.`;
        } else if (targetBloom === 'L4 Analyze') {
          questionText = `Analyze the scheduling execution of ${topic1} on the process workload table below by constructing the Gantt chart and comparing its average turnaround time, waiting time, and context-switch overhead against preemptive priority scheduling.`;
        } else if (targetBloom === 'L5 Evaluate') {
          questionText = `Critically evaluate the throughput, response time, and starvation risks of ${topic1} using the process workload table below, and justify with quantitative metrics whether it is optimal for interactive real-time systems.`;
        } else {
          questionText = `Design and formulate an adaptive multi-level CPU scheduling algorithm extending ${topic1} for the process workload table below that prevents starvation while minimizing average waiting time.`;
        }
        return {
          questionText,
          bloomLevel: targetBloom,
          questionCategory: 'Table / Matrix',
          diagramData: null,
          tableData: {
            caption: `Process Workload Table for ${topic1}`,
            headers: ['Process ID', 'Arrival Time (ms)', 'Burst Time (ms)', 'Priority'],
            rows: [
              { cells: ['P1', '0', bursts[0], '2'] },
              { cells: ['P2', '1', bursts[1], '1'] },
              { cells: ['P3', '2', bursts[2], '4'] },
              { cells: ['P4', '3', bursts[3], '3'] },
            ],
          },
          codeSnippet: null,
        };
      }

      if (/dfd|data\s+flow|state\s+chart|uml|architecture|pipeline|workflow/i.test(topic1)) {
        const flowDiagram = ensureDiagramNodeCoordinates({
          diagramType: 'flowchart',
          title: `System Process Flow for ${topic1}`,
          directed: true,
          nodes: [
            { id: 'S1', label: 'Input / Request', x: 55, y: 76 },
            { id: 'S2', label: 'Validation', x: 140, y: 76 },
            { id: 'S3', label: 'Core Engine', x: 225, y: 76 },
            { id: 'S4', label: 'Output / Store', x: 310, y: 76 },
          ],
          edges: [
            { from: 'S1', to: 'S2', directed: true },
            { from: 'S2', to: 'S3', directed: true },
            { from: 'S3', to: 'S4', directed: true },
          ],
        });
        let questionText: string;
        if (targetBloom === 'L3 Apply') {
          questionText = `Apply the modeling notation of ${topic1} (${unitTitle}) to trace the operational workflow across the stages shown in the process flow diagram below with concrete input/output transitions.`;
        } else if (targetBloom === 'L4 Analyze') {
          questionText = `Analyze the state transitions, data dependencies, and concurrency bottlenecks across the ${topic1} architecture shown below under ${unitTitle}.`;
        } else if (targetBloom === 'L5 Evaluate') {
          questionText = `Critically evaluate the modularity, fault tolerance, and coupling/cohesion trade-offs of the ${topic1} architecture shown below under ${unitTitle}, and justify design improvements.`;
        } else {
          questionText = `Design and construct a comprehensive ${topic1} specification for a scalable engineering system under ${unitTitle}, extending the reference process flow below with fault-recovery states and interface contracts.`;
        }
        return {
          questionText,
          bloomLevel: targetBloom,
          questionCategory: 'Graph / Diagram',
          diagramData: flowDiagram,
          tableData: null,
          codeSnippet: null,
        };
      }

      let questionText: string;
      if (targetBloom === 'L3 Apply') {
        questionText = `Apply the principles and procedural rules of ${topic1} (${unitTitle}) to solve a practical system scenario, showing all intermediate steps and resulting state transitions.`;
      } else if (targetBloom === 'L4 Analyze') {
        questionText = `Analyze the operational mechanisms, resource contention, and performance trade-offs of ${topic1} in ${unitTitle}, comparing its behavior under normal and peak system loads.`;
      } else if (targetBloom === 'L5 Evaluate') {
        questionText = `Critically evaluate the correctness, consistency guarantees, and performance overhead of ${topic1} under ${unitTitle}, and justify its architectural suitability using formal engineering criteria.`;
      } else {
        questionText = `Design and formulate a robust system protocol/schema based on ${topic1} (${unitTitle}) that guarantees consistency, fault recovery, and optimal resource utilization.`;
      }
      return {
        questionText,
        bloomLevel: targetBloom,
        questionCategory: 'Problem / Numerical',
        diagramData: null,
        tableData: null,
        codeSnippet: null,
      };
    }

    case 'MATH_ENG_NUMERICAL': {
      let questionText: string;
      if (targetBloom === 'L3 Apply') {
        questionText = `Apply the mathematical formulation of ${topic1} (${unitTitle}) to solve the numerical problem using the dataset below, showing step-by-step calculations accurate to four decimal places.`;
      } else if (targetBloom === 'L4 Analyze') {
        questionText = `Analyze the convergence rate, truncation error propagation, and step-size sensitivity of ${topic1} (${unitTitle}) by computing the intermediate approximations on the numerical dataset below.`;
      } else if (targetBloom === 'L5 Evaluate') {
        questionText = `Critically evaluate the numerical stability and approximation accuracy of ${topic1} (${unitTitle}) on the dataset below, and justify with error-bound criteria whether higher-order formulation is required.`;
      } else {
        questionText = `Formulate the mathematical derivation and construct an optimized computational procedure for ${topic1} (${unitTitle}), verifying its accuracy on the reference dataset below.`;
      }
      return {
        questionText,
        bloomLevel: targetBloom,
        questionCategory: 'Table / Matrix',
        diagramData: null,
        tableData: {
          caption: `Numerical Data Values for ${topic1}`,
          headers: ['Step / Index (k)', '0', '1', '2', '3', '4'],
          rows: [
            { cells: ['x_k', '0.0', '0.5', '1.0', '1.5', '2.0'] },
            { cells: ['f(x_k)', '1.0000', '1.6487', '2.7183', '4.4817', '7.3891'] },
          ],
        },
        codeSnippet: null,
      };
    }

    default: {
      // Conceptual / Theory / Case-based questions strictly aligned with `targetBloom` (L3, L4, L5, or L6)
      if (targetBloom === 'L3 Apply') {
        return {
          questionText: topic2
            ? `Apply the concepts of ${topic1} and ${topic2} to demonstrate their practical workflow and problem-solving implementation in ${unitTitle} with a suitable example.`
            : `Apply the principles and methodology of ${topic1} under ${unitTitle} to solve a practical domain scenario with step-by-step illustration.`,
          bloomLevel: 'L3 Apply',
          questionCategory: 'Theory',
          diagramData: null,
          tableData: null,
          codeSnippet: null,
        };
      }

      if (targetBloom === 'L4 Analyze') {
        return {
          questionText: topic2
            ? `Analyze the structural and operational differences between ${topic1} and ${topic2} in ${unitTitle}, and compare their performance characteristics across key technical parameters.`
            : `Analyze the internal architecture, governing factors, and operational bottlenecks of ${topic1} in the context of ${unitTitle}.`,
          bloomLevel: 'L4 Analyze',
          questionCategory: 'Theory',
          diagramData: null,
          tableData: null,
          codeSnippet: null,
        };
      }

      if (targetBloom === 'L5 Evaluate') {
        return {
          questionText: topic2
            ? `Critically evaluate the effectiveness, design trade-offs, and limitations of ${topic1} in comparison with ${topic2} under ${unitTitle}, and justify their applicability using engineering criteria.`
            : `Critically evaluate the key principles, performance merits, limitations, and practical trade-offs of ${topic1} in ${unitTitle}, and justify its optimality with concrete criteria.`,
          bloomLevel: 'L5 Evaluate',
          questionCategory: 'Theory',
          diagramData: null,
          tableData: null,
          codeSnippet: null,
        };
      }

      // L6 Create
      return {
        questionText: topic2
          ? `Design and formulate a comprehensive architectural framework integrating ${topic1} and ${topic2} within ${unitTitle}, specifying its mathematical/system model, operational stages, and verification criteria.`
          : `Design and formulate a structured methodology and system model for ${topic1} in ${unitTitle} to address complex real-world engineering constraints.`,
        bloomLevel: 'L6 Create',
        questionCategory: 'Theory',
        diagramData: null,
        tableData: null,
        codeSnippet: null,
      };
    }
  }
}

/**
 * 8-Point Quality Validator & Self-Healer for any SubQuestionItem.
 * Ensures:
 * 1. Never leaves "Consider the following graph" without an actual `diagramData` object.
 * 2. Never leaves "following table / confusion matrix / dataset below" without an actual `tableData` object.
 * 3. Never leaves "following code / program below" without an actual `codeSnippet`.
 * 4. Normalizes all `diagramData` coordinates and `tableData` rows so Firestore and PDF/Print renderers never fail.
 * 5. Synchronizes `bloomLevel` and `difficulty` with the question's actual cognitive requirement.
 */
export function normalizeAndValidatePracticalSubQuestion(
  sq: SubQuestionItem,
  variantSeed = 0
): SubQuestionItem {
  const cleanText = String(sq.questionText || '').trim();
  const lower = cleanText.toLowerCase();

  let diagramData = normalizeQuestionDiagramData(sq.diagramData);
  let tableData = normalizeQuestionTableData(sq.tableData);
  let codeSnippet =
    typeof sq.codeSnippet === 'string' && sq.codeSnippet.trim().length > 0
      ? sq.codeSnippet.trim()
      : null;

  // Self-heal missing graph diagram if the question text explicitly refers to a graph/tree/diagram below
  const mentionsGraphBelow =
    /\b(following\s+(?:weighted\s+|directed\s+|undirected\s+)?graph|graph\s+shown\s+below|given\s+(?:weighted\s+|directed\s+|undirected\s+)?graph|graph\s+g\s+shown|in\s+the\s+graph\s+below|tree\s+shown\s+below|following\s+tree)\b/.test(
      lower
    );

  if (mentionsGraphBelow && !diagramData) {
    if (/\b(tree|bst|avl|heap)\b/.test(lower)) {
      diagramData = buildTreeDiagram(variantSeed + sq.questionNo);
    } else {
      const isDirected =
        /\b(directed|dijkstra|bellman|floyd|warshall|topological|flow)\b/.test(lower) &&
        !/\b(undirected|prim|kruskal|spanning\s+tree|mst)\b/.test(lower);
      diagramData = buildWeightedGraphDiagram(variantSeed + sq.questionNo, isDirected);
    }
  }

  // Self-heal missing table if the question text explicitly refers to a table/matrix/dataset below
  const mentionsTableBelow =
    /\b(following\s+table|table\s+below|table\s+given\s+below|confusion\s+matrix\s+below|dataset\s+shown\s+below|following\s+confusion\s+matrix|following\s+dataset)\b/.test(
      lower
    );

  if (mentionsTableBelow && !tableData) {
    if (/\b(confusion\s+matrix|precision|recall|f1)\b/.test(lower)) {
      tableData = {
        caption: 'Confusion Matrix',
        headers: ['Actual \\ Predicted', 'Predicted Positive', 'Predicted Negative'],
        rows: [
          { cells: ['Actual Positive', 'TP = 85', 'FN = 15'] },
          { cells: ['Actual Negative', 'FP = 10', 'TN = 90'] },
        ],
      };
    } else if (/\b(knapsack|profit|weight)\b/.test(lower)) {
      tableData = {
        caption: 'Knapsack Problem Instance (Capacity M = 15)',
        headers: ['Item (i)', '1', '2', '3', '4', '5'],
        rows: [
          { cells: ['Weight (w_i)', '2', '3', '5', '7', '1'] },
          { cells: ['Profit (p_i)', '10', '5', '15', '7', '6'] },
        ],
      };
    } else if (/\b(scheduling|burst\s+time|arrival\s+time|process)\b/.test(lower)) {
      tableData = {
        caption: 'Process Scheduling Workload',
        headers: ['Process', 'Arrival Time (ms)', 'Burst Time (ms)', 'Priority'],
        rows: [
          { cells: ['P1', '0', '8', '2'] },
          { cells: ['P2', '1', '4', '1'] },
          { cells: ['P3', '2', '9', '4'] },
          { cells: ['P4', '3', '5', '3'] },
        ],
      };
    } else {
      tableData = {
        caption: 'Problem Data Table',
        headers: ['Index (i)', '1', '2', '3', '4', '5'],
        rows: [
          { cells: ['Input (x_i)', '10', '20', '30', '40', '50'] },
          { cells: ['Value (y_i)', '12', '25', '34', '46', '58'] },
        ],
      };
    }
  }

  // Self-heal missing code snippet if the question text explicitly refers to code below
  const mentionsCodeBelow =
    /\b(following\s+code|code\s+snippet\s+below|following\s+program\s+segment|predict\s+the\s+output\s+of\s+the\s+following)\b/.test(
      lower
    );
  if (mentionsCodeBelow && !codeSnippet) {
    codeSnippet = `int solve(int a[], int n) {\n    int res = 0;\n    for (int i = 0; i < n; i++)\n        res += (i % 2 == 0) ? a[i] : -a[i];\n    return res;\n}`;
  }

  // Infer category
  let category: QuestionCategoryType = sq.questionCategory || 'Theory';
  if (diagramData) category = 'Graph / Diagram';
  else if (tableData) category = 'Table / Matrix';
  else if (codeSnippet || /\b(write\s+a\s+(?:c|c\+\+|java|python|complete)?\s*program|implement\s+a\s+function)\b/.test(lower)) {
    category = 'Programming / Code';
  } else if (/\b(trace\s+the|step-by-step\s+execution|recurrence|time\s+complexity)\b/.test(lower)) {
    category = 'Algorithm / Trace';
  } else if (/\b(calculate|compute|solve|numerical|find\s+the\s+value)\b/.test(lower)) {
    category = 'Problem / Numerical';
  }

  const normalizedBloom = normalizeBloomLabel(sq.bloomLevel, cleanText, sq.difficulty);
  const alignedDifficulty = getDifficultyForBloomLevel(normalizedBloom);

  return {
    ...sq,
    questionText: cleanText,
    bloomLevel: normalizedBloom,
    difficulty: alignedDifficulty,
    questionCategory: category,
    diagramData: diagramData || null,
    tableData: tableData || null,
    codeSnippet: codeSnippet || null,
  };
}

let diagramSvgCounter = 0;

/**
 * Renders a `QuestionDiagramData` into a self-contained, crisp black-and-white HTML `<svg>` string
 * suitable for both on-screen A4 preview and browser A4 print output.
 */
export function renderDiagramSvgMarkup(diagramRaw: QuestionDiagramData): string {
  const diagram = ensureDiagramNodeCoordinates(diagramRaw);
  const nodes = diagram.nodes || [];
  const edges = diagram.edges || [];
  if (nodes.length < 2) return '';

  diagramSvgCounter += 1;
  const markerId = `qp-arrow-print-${diagramSvgCounter}`;

  const nodeMap = new Map<string, QuestionGraphNode>();
  nodes.forEach((n) => nodeMap.set(n.id, n));

  const esc = (s: string) =>
    String(s || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');

  const isFlowchart = diagram.diagramType === 'flowchart';
  const nodeRadius = 13.5;

  let edgesSvg = '';
  edges.forEach((e) => {
    const u = nodeMap.get(e.from);
    const v = nodeMap.get(e.to);
    if (!u || !v || u.x === undefined || u.y === undefined || v.x === undefined || v.y === undefined) {
      return;
    }

    const dx = v.x - u.x;
    const dy = v.y - u.y;
    const dist = Math.hypot(dx, dy) || 1;
    const ux = dx / dist;
    const uy = dy / dist;

    const startOffset = isFlowchart ? 26 : nodeRadius;
    const endOffset = isFlowchart ? 28 : nodeRadius + (e.directed || diagram.directed ? 3.5 : 0);

    const x1 = u.x + ux * startOffset;
    const y1 = u.y + uy * startOffset;
    const x2 = v.x - ux * endOffset;
    const y2 = v.y - uy * endOffset;

    const isDir = Boolean(e.directed ?? diagram.directed);
    const markerAttr = isDir ? ` marker-end="url(#${markerId})"` : '';

    edgesSvg += `<line x1="${x1.toFixed(1)}" y1="${y1.toFixed(1)}" x2="${x2.toFixed(1)}" y2="${y2.toFixed(1)}" stroke="#000000" stroke-width="1.4"${markerAttr} />`;

    if (e.weight !== undefined && e.weight !== null && String(e.weight).trim() !== '') {
      const mx = (u.x + v.x) / 2;
      const my = (u.y + v.y) / 2;
      // Offset weight slightly perpendicular to edge so it stays clear of the line
      const nx = -uy * 8.5;
      const ny = ux * 8.5;
      const wx = mx + nx;
      const wy = my + ny;
      const wStr = esc(String(e.weight).trim());
      const boxW = Math.max(13, wStr.length * 6.5 + 5);

      edgesSvg += `
        <rect x="${(wx - boxW / 2).toFixed(1)}" y="${(wy - 6.5).toFixed(1)}" width="${boxW.toFixed(1)}" height="12.5" rx="2.5" fill="#ffffff" stroke="#000000" stroke-width="0.6" />
        <text x="${wx.toFixed(1)}" y="${(wy + 3).toFixed(1)}" text-anchor="middle" font-family="Arial, sans-serif" font-size="9.5" font-weight="bold" fill="#000000">${wStr}</text>
      `;
    }
  });

  let nodesSvg = '';
  nodes.forEach((n) => {
    const x = n.x ?? 180;
    const y = n.y ?? 78;
    const label = esc(n.label || n.id);

    if (isFlowchart) {
      const boxW = Math.max(58, label.length * 5.8 + 12);
      const boxH = 24;
      nodesSvg += `
        <rect x="${(x - boxW / 2).toFixed(1)}" y="${(y - boxH / 2).toFixed(1)}" width="${boxW.toFixed(1)}" height="${boxH}" rx="4" fill="#ffffff" stroke="#000000" stroke-width="1.4" />
        <text x="${x.toFixed(1)}" y="${(y + 3.5).toFixed(1)}" text-anchor="middle" font-family="Arial, sans-serif" font-size="9.5" font-weight="bold" fill="#000000">${label}</text>
      `;
    } else {
      nodesSvg += `
        <circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${nodeRadius}" fill="#ffffff" stroke="#000000" stroke-width="1.5" />
        <text x="${x.toFixed(1)}" y="${(y + 3.6).toFixed(1)}" text-anchor="middle" font-family="Arial, sans-serif" font-size="10" font-weight="bold" fill="#000000">${label}</text>
      `;
    }
  });

  const titleHtml = diagram.title
    ? `<div style="font-size: 9.5pt; font-weight: bold; margin-bottom: 3px; text-align: center; color: #000000;">${esc(diagram.title)}</div>`
    : '';

  return `
    <div class="qp-diagram-wrap" style="margin-top: 6px; margin-bottom: 4px; display: inline-block; border: 1px solid #000000; padding: 6px 10px; background: #ffffff; page-break-inside: avoid; break-inside: avoid;">
      ${titleHtml}
      <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 360 155" width="320" height="138" style="display: block; max-width: 100%; height: auto; margin: 0 auto;">
        <defs>
          <marker id="${markerId}" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
            <path d="M 0 1 L 10 5 L 0 9 z" fill="#000000" />
          </marker>
        </defs>
        ${edgesSvg}
        ${nodesSvg}
      </svg>
    </div>
  `;
}

/**
 * Builds complete HTML markup for a subquestion's rich artifacts (diagram, table, code snippet)
 * for use in A4 print output.
 */
export function renderSubQuestionArtifactsHtml(sq: SubQuestionItem): string {
  const esc = (s: string) =>
    String(s || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');

  let html = '';

  if (sq.diagramData && Array.isArray(sq.diagramData.nodes) && sq.diagramData.nodes.length >= 2) {
    html += renderDiagramSvgMarkup(sq.diagramData);
  }

  if (
    sq.tableData &&
    Array.isArray(sq.tableData.headers) &&
    sq.tableData.headers.length > 0 &&
    Array.isArray(sq.tableData.rows) &&
    sq.tableData.rows.length > 0
  ) {
    const captionHtml = sq.tableData.caption
      ? `<div style="font-size: 9.5pt; font-weight: bold; margin-bottom: 2px; color: #000;">${esc(sq.tableData.caption)}</div>`
      : '';
    const ths = sq.tableData.headers
      .map(
        (h) =>
          `<th style="border: 1px solid #000; padding: 2px 6px; background: #f2f4f7; font-weight: bold; text-align: center; font-size: 9.5pt;">${esc(h)}</th>`
      )
      .join('');
    const trs = sq.tableData.rows
      .map((r) => {
        const cells = Array.isArray(r.cells) ? r.cells : [];
        const tds = cells
          .map(
            (c) =>
              `<td style="border: 1px solid #000; padding: 2px 6px; text-align: center; font-size: 9.5pt;">${esc(c)}</td>`
          )
          .join('');
        return `<tr>${tds}</tr>`;
      })
      .join('');

    html += `
      <div style="margin-top: 6px; margin-bottom: 4px;">
        ${captionHtml}
        <table style="border-collapse: collapse; border: 1px solid #000; width: auto; min-width: 65%;">
          <thead><tr>${ths}</tr></thead>
          <tbody>${trs}</tbody>
        </table>
      </div>
    `;
  }

  if (sq.codeSnippet && sq.codeSnippet.trim().length > 0) {
    html += `
      <pre style="margin-top: 6px; margin-bottom: 4px; padding: 5px 8px; border: 1px solid #000; background: #f8fafc; font-family: 'Courier New', Courier, monospace; font-size: 9pt; line-height: 1.3; white-space: pre-wrap; color: #000;">${esc(sq.codeSnippet.trim())}</pre>
    `;
  }

  return html;
}
