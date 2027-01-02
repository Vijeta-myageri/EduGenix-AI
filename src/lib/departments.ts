/**
 * Central institutional department configuration for Basaveshwar Engineering College, Bagalkot.
 * Exactly 9 departments in strict alphabetical order by full department name.
 */

export interface Department {
  id: string;
  code: string;
  name: string;
  shortName: string;
  isAmbiguous?: boolean;
  ambiguityNotice?: string;
}

export const DEPARTMENTS: Department[] = [
  {
    id: 'aiml',
    code: 'AIML',
    name: 'Artificial Intelligence and Machine Learning',
    shortName: 'AIML',
  },
  {
    id: 'au',
    code: 'AU',
    name: 'Automobile Engineering',
    shortName: 'Automobile',
  },
  {
    id: 'bt',
    code: 'BT',
    name: 'Biotechnology',
    shortName: 'BT',
  },
  {
    id: 'ce',
    code: 'CE',
    name: 'Civil Engineering',
    shortName: 'Civil',
  },
  {
    id: 'cse',
    code: 'CSE',
    name: 'Computer Science and Engineering',
    shortName: 'CSE',
  },
  {
    id: 'eee',
    code: 'EEE',
    name: 'Electrical and Electronics Engineering',
    shortName: 'EEE',
  },
  {
    id: 'ece',
    code: 'ECE',
    name: 'Electronics and Communication Engineering',
    shortName: 'ECE',
  },
  {
    id: 'ise',
    code: 'ISE',
    name: 'Information Science and Engineering',
    shortName: 'ISE',
  },
  {
    id: 'me',
    code: 'ME',
    name: 'Mechanical Engineering',
    shortName: 'ME',
  },
];

export function getDepartmentById(id: string | null | undefined): Department | undefined {
  if (!id) return undefined;
  const cleanId = id.toLowerCase().trim();
  const exact = DEPARTMENTS.find(
    (d) =>
      d.id.toLowerCase() === cleanId ||
      d.code.toLowerCase() === cleanId ||
      d.shortName.toLowerCase() === cleanId
  );
  if (exact) return exact;

  if (cleanId === 'cv' || cleanId === 'civil' || cleanId.includes('civil')) {
    return DEPARTMENTS.find((d) => d.id === 'ce');
  }
  if (
    cleanId === 'cs' ||
    cleanId === 'comp_sci' ||
    cleanId === 'computerscience' ||
    cleanId.includes('computer science')
  ) {
    return DEPARTMENTS.find((d) => d.id === 'cse');
  }
  if (
    cleanId === 'is' ||
    cleanId === 'ise' ||
    cleanId === 'infotech' ||
    cleanId.includes('information science')
  ) {
    return DEPARTMENTS.find((d) => d.id === 'ise');
  }
  if (cleanId === 'auto' || cleanId === 'automobile' || cleanId.includes('automobile')) {
    return DEPARTMENTS.find((d) => d.id === 'au');
  }
  if (cleanId === 'mech' || cleanId === 'mechanical' || cleanId.includes('mechanical')) {
    return DEPARTMENTS.find((d) => d.id === 'me');
  }
  if (cleanId === 'biotech' || cleanId === 'biotechnology' || cleanId.includes('biotech')) {
    return DEPARTMENTS.find((d) => d.id === 'bt');
  }
  if (
    cleanId === 'ai' ||
    cleanId === 'aiml' ||
    cleanId.includes('artificial intelligence')
  ) {
    return DEPARTMENTS.find((d) => d.id === 'aiml');
  }
  if (
    cleanId === 'ec' ||
    cleanId === 'ece' ||
    cleanId.includes('electronics and communication') ||
    cleanId.includes('electronics & communication')
  ) {
    return DEPARTMENTS.find((d) => d.id === 'ece');
  }
  if (
    cleanId === 'ee' ||
    cleanId === 'eee' ||
    cleanId.includes('electrical and electronics') ||
    cleanId.includes('electrical & electronics')
  ) {
    return DEPARTMENTS.find((d) => d.id === 'eee');
  }

  return undefined;
}

/**
 * Normalizes any department code, name, or alias to a canonical department ID ('aiml', 'cse', 'ise', 'au', 'ce', 'me', 'ece', 'eee', 'bt')
 * Returns empty string if unrecognized.
 */
export function normalizeDepartmentId(raw: string | null | undefined): string {
  if (!raw) return '';
  const cleaned = String(raw)
    .replace(/[\u200B-\u200D\uFEFF]/g, '')
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
  if (!cleaned) return '';

  const direct = getDepartmentById(cleaned);
  if (direct) return direct.id;

  const compact = cleaned.replace(/[^a-z0-9]/g, '');

  if (
    compact === 'aiml' ||
    compact === 'ai' ||
    compact === 'aimlengineering' ||
    cleaned.includes('artificial intelligence') ||
    /\bai\s*&\s*ml\b|\bai\s+and\s+ml\b/i.test(cleaned)
  ) {
    return 'aiml';
  }
  if (
    compact === 'cse' ||
    compact === 'cs' ||
    compact === 'compsci' ||
    cleaned.includes('computer science')
  ) {
    return 'cse';
  }
  if (
    compact === 'ise' ||
    compact === 'is' ||
    compact === 'infotech' ||
    cleaned.includes('information science')
  ) {
    return 'ise';
  }
  if (
    compact === 'ece' ||
    compact === 'ec' ||
    compact === 'eandc' ||
    cleaned.includes('electronics and communication') ||
    cleaned.includes('electronics & communication')
  ) {
    return 'ece';
  }
  if (
    compact === 'eee' ||
    compact === 'ee' ||
    compact === 'eande' ||
    cleaned.includes('electrical and electronics') ||
    cleaned.includes('electrical & electronics')
  ) {
    return 'eee';
  }
  if (
    compact === 'me' ||
    compact === 'mech' ||
    cleaned.includes('mechanical')
  ) {
    return 'me';
  }
  if (
    compact === 'ce' ||
    compact === 'cv' ||
    compact === 'civil' ||
    cleaned.includes('civil')
  ) {
    return 'ce';
  }
  if (
    compact === 'bt' ||
    compact === 'biotech' ||
    cleaned.includes('biotech') ||
    cleaned.includes('biotechnology')
  ) {
    return 'bt';
  }
  if (
    compact === 'au' ||
    compact === 'auto' ||
    cleaned.includes('automobile')
  ) {
    return 'au';
  }

  for (const dept of DEPARTMENTS) {
    const codeRegex = new RegExp(`\\b${dept.code}\\b`, 'i');
    if (codeRegex.test(cleaned)) {
      return dept.id;
    }
  }

  return '';
}

/**
 * Returns canonical department display label according to institutional naming:
 * - AIML -> 'AIML'
 * - CSE -> 'CSE'
 * - Automobile -> 'Automobile'
 * - ECE -> 'ECE'
 * - EEE -> 'EEE'
 * - Mechanical -> 'Mechanical'
 * - Civil -> 'Civil'
 * - IS -> 'IS'
 * - BT -> 'Biotechnology'
 */
export function getCanonicalDepartmentLabel(dept?: string | null | undefined): string {
  if (!dept) return 'General';
  const norm = normalizeDepartmentId(dept);
  if (norm === 'aiml') return 'AIML';
  if (norm === 'cse') return 'CSE';
  if (norm === 'au') return 'Automobile';
  if (norm === 'ece') return 'ECE';
  if (norm === 'eee') return 'EEE';
  if (norm === 'me') return 'Mechanical';
  if (norm === 'ce') return 'Civil';
  if (norm === 'ise') return 'IS';
  if (norm === 'bt') return 'Biotechnology';

  const d = getDepartmentById(dept);
  if (d) {
    if (d.id === 'ise') return 'IS';
    if (d.id === 'me') return 'Mechanical';
    if (d.id === 'ce') return 'Civil';
    if (d.id === 'au') return 'Automobile';
    return d.shortName || d.code;
  }
  return dept;
}

export function areDepartmentsEqual(
  dept1?: string | null | undefined,
  dept2?: string | null | undefined
): boolean {
  if (!dept1 || !dept2) return false;
  if (
    dept1 === 'Institutional Administration' ||
    dept2 === 'Institutional Administration' ||
    dept1.toLowerCase() === 'all' ||
    dept2.toLowerCase() === 'all'
  ) {
    return true;
  }
  const norm1 = normalizeDepartmentId(dept1);
  const norm2 = normalizeDepartmentId(dept2);
  if (norm1 && norm2) {
    return norm1 === norm2;
  }
  return dept1.trim().toLowerCase() === dept2.trim().toLowerCase();
}

export function getDepartmentName(id: string | null | undefined): string {
  const dept = getDepartmentById(id);
  if (!dept) return id ? getDepartmentCode(id) : 'General';
  return `${dept.name} (${dept.code})`;
}

/**
 * Returns uppercase department code/abbreviation (e.g. 'aiml' -> 'AIML', 'cse' -> 'CSE', 'ise' -> 'ISE', 'au' -> 'AU', 'bt' -> 'BT')
 */
export function getDepartmentCode(id: string | null | undefined): string {
  if (!id) return '';
  const clean = String(id).trim().toLowerCase();
  if (clean === 'is' || clean === 'ise' || clean.includes('information science')) return 'ISE';
  if (clean === 'aiml' || clean === 'ai' || clean.includes('artificial')) return 'AIML';
  if (clean === 'cse' || clean === 'cs' || clean.includes('computer science')) return 'CSE';
  if (clean === 'au' || clean === 'auto' || clean.includes('automobile')) return 'AU';
  if (clean === 'ece' || clean === 'ec' || clean.includes('electronics and communication') || clean.includes('electronics & communication')) return 'ECE';
  if (clean === 'eee' || clean === 'ee' || clean.includes('electrical')) return 'EEE';
  if (clean === 'bt' || clean === 'biotech' || clean.includes('biotechnology')) return 'BT';
  if (clean === 'me' || clean === 'mech' || clean.includes('mechanical')) return 'ME';
  if (clean === 'ce' || clean === 'cv' || clean === 'civil' || clean.includes('civil')) return 'CE';

  const d = getDepartmentById(id);
  if (d) return d.code.toUpperCase();
  return String(id).toUpperCase();
}


