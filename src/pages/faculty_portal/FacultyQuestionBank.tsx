import { useState, useEffect, useMemo } from 'react';
import {
  useAuth,
  isSubjectAssignedToFaculty,
  isRecordOwnedByFaculty,
} from '../../context/AuthContext';
import {
  collection,
  onSnapshot,
  doc,
  setDoc,
  deleteDoc,
  serverTimestamp,
} from 'firebase/firestore';
import { db } from '../../lib/firebase';
import {
  Database,
  Plus,
  Search,
  Trash2,
  CheckCircle2,
  AlertCircle,
  X,
  Download,
  FileText,
  Filter,
} from 'lucide-react';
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
import { BLL_LEVELS, normalizeBloomLabel } from '../../lib/qpPatterns';
import { getDepartmentName } from '../../lib/departments';

type UnitFilterOption = 'ALL' | '1' | '2' | '3' | '4';

const UNIT_FILTER_OPTIONS: Array<{ value: UnitFilterOption; label: string; heading: string }> = [
  { value: 'ALL', label: 'All Questions', heading: 'ALL QUESTIONS' },
  { value: '1', label: 'Unit 1', heading: 'UNIT – I' },
  { value: '2', label: 'Unit 2', heading: 'UNIT – II' },
  { value: '3', label: 'Unit 3', heading: 'UNIT – III' },
  { value: '4', label: 'Unit 4', heading: 'UNIT – IV' },
];

function resolveQuestionUnitNumber(q: any): number {
  const candidates = [q?.unitNumber, q?.moduleNumber, q?.unit, q?.moduleNo];
  for (const raw of candidates) {
    if (typeof raw === 'number' && Number.isFinite(raw) && raw >= 1 && raw <= 4) {
      return raw;
    }
    if (typeof raw === 'string' && raw.trim()) {
      const str = raw.trim().toUpperCase();
      const numMatch = str.match(/\b([1-4])\b/);
      if (numMatch) return Number(numMatch[1]);
      if (/\bIV\b/.test(str)) return 4;
      if (/\bIII\b/.test(str)) return 3;
      if (/\bII\b/.test(str)) return 2;
      if (/\bI\b/.test(str)) return 1;
    }
  }
  if (typeof q?.courseOutcome === 'string') {
    const coMatch = q.courseOutcome.toUpperCase().match(/CO\s*([1-4])/);
    if (coMatch) return Number(coMatch[1]);
  }
  return 1;
}

export default function FacultyQuestionBank() {
  const { user, facultyProfile, adminProfile } = useAuth();
  const effectiveFacultyUid = facultyProfile?.uid || user?.uid || '';

  const [assignedSubjects, setAssignedSubjects] = useState<any[]>([]);
  const [syllabi, setSyllabi] = useState<any[]>([]);
  const [questions, setQuestions] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchTerm, setSearchTerm] = useState('');
  const [subjectFilter, setSubjectFilter] = useState('ALL');
  const [unitFilter, setUnitFilter] = useState<UnitFilterOption>('ALL');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [exportingWord, setExportingWord] = useState(false);

  // Modal State
  const [showModal, setShowModal] = useState(false);
  const [selectedSubjectCode, setSelectedSubjectCode] = useState('');
  const [questionText, setQuestionText] = useState('');
  const [moduleNumber, setModuleNumber] = useState<number>(1);
  const [marks, setMarks] = useState<number>(5);
  const [difficulty, setDifficulty] = useState<'Easy' | 'Medium' | 'Hard'>('Medium');
  const [courseOutcome, setCourseOutcome] = useState('CO1');
  const [bloomLevel, setBloomLevel] = useState('L2 Understand');

  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  useEffect(() => {
    if (!user) return;

    let currentAssignedCodes: string[] = [];

    const unsubSub = onSnapshot(collection(db, 'subjects'), (snap) => {
      const allSubjects = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
      const subList = allSubjects.filter((sub) =>
        isSubjectAssignedToFaculty(sub, user.uid, facultyProfile, adminProfile)
      );
      currentAssignedCodes = subList
        .map((s: any) => String(s.code || '').trim().toUpperCase())
        .filter(Boolean);
      setAssignedSubjects(subList);
      setLoading(false);
    });

    const unsubSyl = onSnapshot(collection(db, 'syllabi'), (snap) => {
      const allSyl = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
      setSyllabi(
        allSyl.filter((s) =>
          isRecordOwnedByFaculty(s, currentAssignedCodes, user.uid, facultyProfile, adminProfile)
        )
      );
    });

    const unsubQb = onSnapshot(collection(db, 'question_bank'), (snap) => {
      const allQb = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
      setQuestions(
        allQb.filter((q) =>
          isRecordOwnedByFaculty(q, currentAssignedCodes, user.uid, facultyProfile, adminProfile)
        )
      );
    });

    return () => {
      unsubSub();
      unsubSyl();
      unsubQb();
    };
  }, [user, facultyProfile, adminProfile]);

  // Default subject selector to the first assigned subject when subjects load if only 1 subject is assigned
  useEffect(() => {
    if (assignedSubjects.length === 1 && subjectFilter === 'ALL') {
      setSubjectFilter(assignedSubjects[0].code);
    }
  }, [assignedSubjects]);

  const activeSubjectObj = useMemo(
    () => assignedSubjects.find((s) => s.code === subjectFilter) || null,
    [assignedSubjects, subjectFilter]
  );

  const activeSyllabusObj = useMemo(
    () =>
      subjectFilter !== 'ALL'
        ? syllabi.find((s) => s.subjectCode === subjectFilter) || null
        : null,
    [syllabi, subjectFilter]
  );

  const selectedUnitHeading = useMemo(() => {
    const found = UNIT_FILTER_OPTIONS.find((o) => o.value === unitFilter);
    return found ? found.heading : 'ALL QUESTIONS';
  }, [unitFilter]);

  const selectedUnitTitleFromSyllabus = useMemo(() => {
    if (unitFilter === 'ALL' || !activeSyllabusObj) return '';
    const uNum = Number(unitFilter);
    const unitsList = Array.isArray(activeSyllabusObj.units) ? activeSyllabusObj.units : [];
    const matchedUnit = unitsList.find((u: any) => Number(u?.unitNumber) === uNum);
    return matchedUnit?.title ? String(matchedUnit.title).trim() : '';
  }, [unitFilter, activeSyllabusObj]);

  const handleOpenAdd = () => {
    setError(null);
    setSuccess(null);
    setSelectedSubjectCode(
      subjectFilter !== 'ALL' ? subjectFilter : assignedSubjects[0]?.code || ''
    );
    setQuestionText('');
    const initialUnit = unitFilter !== 'ALL' ? Number(unitFilter) : 1;
    setModuleNumber(initialUnit);
    setMarks(5);
    setDifficulty('Medium');
    setCourseOutcome(`CO${initialUnit}`);
    setBloomLevel('L2 Understand');
    setShowModal(true);
  };

  const handleAddQuestion = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !selectedSubjectCode || !questionText.trim()) {
      setError('Subject and question text are required.');
      return;
    }

    setSaving(true);
    setError(null);
    setSuccess(null);

    const subjectObj = assignedSubjects.find((s) => s.code === selectedSubjectCode);
    if (!subjectObj) {
      setError('Subject not in your assigned subjects list.');
      setSaving(false);
      return;
    }

    try {
      const newDocRef = doc(collection(db, 'question_bank'));
      await setDoc(newDocRef, {
        id: newDocRef.id,
        subjectCode: selectedSubjectCode,
        subjectName: subjectObj.name,
        department: subjectObj.department || facultyProfile?.department,
        facultyUid: effectiveFacultyUid,
        facultyName: facultyProfile?.fullName || 'Faculty Member',
        questionText: questionText.trim(),
        moduleNumber: Number(moduleNumber),
        unitNumber: Number(moduleNumber),
        marks: Number(marks),
        difficulty,
        courseOutcome: courseOutcome.trim().toUpperCase() || `CO${moduleNumber}`,
        bloomLevel: normalizeBloomLabel(bloomLevel),
        createdAt: serverTimestamp(),
      });

      setSuccess(`Question added to Question Bank for ${selectedSubjectCode}!`);
      setShowModal(false);
      setQuestionText('');
    } catch (err: any) {
      console.error('Save question bank item error:', err);
      setError(`Failed to save question: ${err.message}`);
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteQuestion = async (qItem: any) => {
    try {
      await deleteDoc(doc(db, 'question_bank', qItem.id));
      setConfirmDeleteId(null);
      setSuccess('Question deleted from Question Bank.');
    } catch (err: any) {
      setError(`Failed to delete question: ${err.message}`);
    }
  };

  const filteredQuestions = useMemo(() => {
    return questions
      .filter((q) => {
        const matchesSub = subjectFilter === 'ALL' || q.subjectCode === subjectFilter;
        if (!matchesSub) return false;

        const qUnit = resolveQuestionUnitNumber(q);
        const matchesUnit = unitFilter === 'ALL' || qUnit === Number(unitFilter);
        if (!matchesUnit) return false;

        const term = searchTerm.trim().toLowerCase();
        if (!term) return true;
        return (
          q.questionText?.toLowerCase().includes(term) ||
          q.subjectCode?.toLowerCase().includes(term) ||
          q.courseOutcome?.toLowerCase().includes(term) ||
          q.programOutcome?.toLowerCase().includes(term)
        );
      })
      .sort((a, b) => {
        const unitA = resolveQuestionUnitNumber(a);
        const unitB = resolveQuestionUnitNumber(b);
        if (unitA !== unitB) return unitA - unitB;
        return String(a.subjectCode || '').localeCompare(String(b.subjectCode || ''));
      });
  }, [questions, subjectFilter, unitFilter, searchTerm]);

  const hasPOInFiltered = useMemo(
    () =>
      filteredQuestions.some(
        (q) => Boolean(q.programOutcome && String(q.programOutcome).trim() && q.programOutcome !== '-')
      ),
    [filteredQuestions]
  );

  // Resolve Subject Display Info for Exports
  const getExportSubjectDetails = () => {
    if (activeSubjectObj) {
      return {
        subjectCode: activeSubjectObj.code,
        subjectName: activeSubjectObj.name,
        subjectLine: `${activeSubjectObj.name} (${activeSubjectObj.code})`,
      };
    }
    const uniqueSubCodes = Array.from(
      new Set(filteredQuestions.map((q) => q.subjectCode).filter(Boolean))
    );
    if (uniqueSubCodes.length === 1) {
      const code = uniqueSubCodes[0];
      const matched = assignedSubjects.find((s) => s.code === code);
      const name = matched?.name || filteredQuestions[0]?.subjectName || code;
      return {
        subjectCode: code,
        subjectName: name,
        subjectLine: `${name} (${code})`,
      };
    }
    return {
      subjectCode: 'ALL_SUBJECTS',
      subjectName: 'All Assigned Subjects',
      subjectLine: 'All Assigned Subjects',
    };
  };

  // Download PDF (A4 portrait layout)
  const handleDownloadPdf = () => {
    if (filteredQuestions.length === 0) return;

    const docPdf = new jsPDF({
      orientation: 'portrait',
      unit: 'mm',
      format: 'a4',
    });

    const pageWidth = docPdf.internal.pageSize.getWidth();
    const marginX = 14;
    let y = 15;

    const { subjectCode, subjectName } = getExportSubjectDetails();
    const deptName = getDepartmentName(
      activeSubjectObj?.department || facultyProfile?.department || ''
    );

    docPdf.setFont('times', 'bold');
    docPdf.setFontSize(13);
    docPdf.text('BASAVESHWAR ENGINEERING COLLEGE, BAGALKOTE', pageWidth / 2, y, {
      align: 'center',
    });
    y += 5;

    if (deptName) {
      docPdf.setFont('times', 'bold');
      docPdf.setFontSize(10);
      docPdf.text(`DEPARTMENT OF ${deptName.toUpperCase()}`, pageWidth / 2, y, {
        align: 'center',
      });
      y += 5;
    }

    docPdf.setFont('times', 'bold');
    docPdf.setFontSize(11);
    docPdf.text('QUESTION BANK', pageWidth / 2, y, { align: 'center' });
    y += 6;

    docPdf.setFont('times', 'bold');
    docPdf.setFontSize(10);
    docPdf.text(`Subject Title : ${subjectName}`, marginX, y);
    if (subjectCode !== 'ALL_SUBJECTS') {
      docPdf.text(`Subject Code : ${subjectCode}`, pageWidth - marginX, y, {
        align: 'right',
      });
    }
    y += 5;

    docPdf.setLineWidth(0.35);
    docPdf.line(marginX, y, pageWidth - marginX, y);
    y += 6;

    // Selected Unit Heading
    docPdf.setFont('times', 'bold');
    docPdf.setFontSize(11.5);
    docPdf.text(selectedUnitHeading, pageWidth / 2, y, { align: 'center' });
    y += 4;

    const headRow = hasPOInFiltered
      ? [['S.No', 'Unit', 'Question', 'Marks', 'CO', 'PO', 'Difficulty', 'BLL']]
      : [['S.No', 'Unit', 'Question', 'Marks', 'CO', 'Difficulty', 'BLL']];

    const bodyRows = filteredQuestions.map((q, idx) => {
      const uNum = resolveQuestionUnitNumber(q);
      const unitLabel = `Unit ${uNum}`;
      const qText =
        subjectFilter === 'ALL' && q.subjectCode
          ? `[${q.subjectCode}] ${q.questionText || ''}`
          : String(q.questionText || '');
      const marksLabel = String(q.marks || 0);
      const coLabel = String(q.courseOutcome || '-');
      const poLabel = String(q.programOutcome || '-');
      const diffLabel = String(q.difficulty || 'Medium');
      const bllLabel = normalizeBloomLabel(q.bloomLevel);

      return hasPOInFiltered
        ? [String(idx + 1), unitLabel, qText, marksLabel, coLabel, poLabel, diffLabel, bllLabel]
        : [String(idx + 1), unitLabel, qText, marksLabel, coLabel, diffLabel, bllLabel];
    });

    autoTable(docPdf, {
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
        lineWidth: 0.25,
        cellPadding: 2.5,
        valign: 'middle',
        overflow: 'linebreak',
      },
      headStyles: {
        fillColor: [235, 239, 245],
        textColor: [0, 0, 0],
        fontStyle: 'bold',
        halign: 'center',
        lineColor: [0, 0, 0],
        lineWidth: 0.3,
      },
      columnStyles: hasPOInFiltered
        ? {
            0: { cellWidth: 11, halign: 'center', fontStyle: 'bold' },
            1: { cellWidth: 15, halign: 'center' },
            2: { cellWidth: 'auto', halign: 'left' },
            3: { cellWidth: 14, halign: 'center', fontStyle: 'bold' },
            4: { cellWidth: 14, halign: 'center' },
            5: { cellWidth: 14, halign: 'center' },
            6: { cellWidth: 18, halign: 'center' },
            7: { cellWidth: 24, halign: 'center' },
          }
        : {
            0: { cellWidth: 12, halign: 'center', fontStyle: 'bold' },
            1: { cellWidth: 16, halign: 'center' },
            2: { cellWidth: 'auto', halign: 'left' },
            3: { cellWidth: 15, halign: 'center', fontStyle: 'bold' },
            4: { cellWidth: 15, halign: 'center' },
            5: { cellWidth: 20, halign: 'center' },
            6: { cellWidth: 26, halign: 'center' },
          },
    });

    const safeSub = subjectCode.replace(/[^a-zA-Z0-9_-]/g, '_');
    const safeUnit = unitFilter === 'ALL' ? 'All_Questions' : `Unit_${unitFilter}`;
    docPdf.save(`Question_Bank_${safeSub}_${safeUnit}.pdf`);
  };

  // Download Word (.docx) (A4 portrait layout)
  const handleDownloadWord = async () => {
    if (filteredQuestions.length === 0) return;
    setExportingWord(true);

    try {
      const { subjectCode, subjectName } = getExportSubjectDetails();
      const deptName = getDepartmentName(
        activeSubjectObj?.department || facultyProfile?.department || ''
      );

      const borderSpec = {
        top: { style: BorderStyle.SINGLE, size: 6, color: '000000' },
        bottom: { style: BorderStyle.SINGLE, size: 6, color: '000000' },
        left: { style: BorderStyle.SINGLE, size: 6, color: '000000' },
        right: { style: BorderStyle.SINGLE, size: 6, color: '000000' },
      };

      const headerLabels = hasPOInFiltered
        ? ['S.No', 'Unit', 'Question Text', 'Marks', 'CO', 'PO', 'Difficulty', 'BLL']
        : ['S.No', 'Unit', 'Question Text', 'Marks', 'CO', 'Difficulty', 'BLL'];

      const colWidthsPct = hasPOInFiltered
        ? [6, 8, 42, 8, 8, 8, 9, 11]
        : [7, 9, 47, 8, 8, 10, 11];

      const headerRow = new TableRow({
        tableHeader: true,
        cantSplit: true,
        children: headerLabels.map(
          (text, idx) =>
            new TableCell({
              width: { size: colWidthsPct[idx], type: WidthType.PERCENTAGE },
              borders: borderSpec,
              verticalAlign: VerticalAlign.CENTER,
              shading: { fill: 'EBF0F5' },
              children: [
                new Paragraph({
                  alignment: AlignmentType.CENTER,
                  children: [
                    new TextRun({
                      text,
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

      const dataRows = filteredQuestions.map((q, idx) => {
        const uNum = resolveQuestionUnitNumber(q);
        const qText =
          subjectFilter === 'ALL' && q.subjectCode
            ? `[${q.subjectCode}] ${q.questionText || ''}`
            : String(q.questionText || '');

        const rowCellsData = hasPOInFiltered
          ? [
              String(idx + 1),
              `Unit ${uNum}`,
              qText,
              String(q.marks || 0),
              String(q.courseOutcome || '-'),
              String(q.programOutcome || '-'),
              String(q.difficulty || 'Medium'),
              normalizeBloomLabel(q.bloomLevel),
            ]
          : [
              String(idx + 1),
              `Unit ${uNum}`,
              qText,
              String(q.marks || 0),
              String(q.courseOutcome || '-'),
              String(q.difficulty || 'Medium'),
              normalizeBloomLabel(q.bloomLevel),
            ];

        return new TableRow({
          cantSplit: true,
          children: rowCellsData.map(
            (val, cIdx) =>
              new TableCell({
                width: { size: colWidthsPct[cIdx], type: WidthType.PERCENTAGE },
                borders: borderSpec,
                verticalAlign: VerticalAlign.CENTER,
                children: [
                  new Paragraph({
                    alignment: cIdx === 2 ? AlignmentType.LEFT : AlignmentType.CENTER,
                    children: [
                      new TextRun({
                        text: val,
                        bold: cIdx === 0 || cIdx === 3,
                        font: 'Times New Roman',
                        size: 20,
                      }),
                    ],
                  }),
                ],
              })
          ),
        });
      });

      const docWord = new Document({
        sections: [
          {
            properties: {
              page: {
                size: {
                  width: 11906, // A4 width in twips (210mm)
                  height: 16838, // A4 height in twips (297mm)
                },
                margin: {
                  top: 720,
                  right: 720,
                  bottom: 720,
                  left: 720,
                },
              },
            },
            children: [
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
              ...(deptName
                ? [
                    new Paragraph({
                      alignment: AlignmentType.CENTER,
                      spacing: { after: 80 },
                      children: [
                        new TextRun({
                          text: `DEPARTMENT OF ${deptName.toUpperCase()}`,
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
                    text: 'QUESTION BANK',
                    bold: true,
                    font: 'Times New Roman',
                    size: 24,
                  }),
                ],
              }),
              new Paragraph({
                alignment: AlignmentType.LEFT,
                spacing: { after: 60 },
                children: [
                  new TextRun({
                    text: `Subject Title: ${subjectName}`,
                    bold: true,
                    font: 'Times New Roman',
                    size: 21,
                  }),
                  ...(subjectCode !== 'ALL_SUBJECTS'
                    ? [
                        new TextRun({
                          text: `    |    Subject Code: ${subjectCode}`,
                          bold: true,
                          font: 'Times New Roman',
                          size: 21,
                        }),
                      ]
                    : []),
                ],
              }),
              new Paragraph({
                alignment: AlignmentType.CENTER,
                heading: HeadingLevel.HEADING_2,
                spacing: { before: 160, after: 160 },
                children: [
                  new TextRun({
                    text: selectedUnitHeading,
                    bold: true,
                    font: 'Times New Roman',
                    size: 24,
                  }),
                ],
              }),
              new Table({
                width: { size: 100, type: WidthType.PERCENTAGE },
                rows: [headerRow, ...dataRows],
              }),
            ],
          },
        ],
      });

      const blob = await Packer.toBlob(docWord);
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      const safeSub = subjectCode.replace(/[^a-zA-Z0-9_-]/g, '_');
      const safeUnit = unitFilter === 'ALL' ? 'All_Questions' : `Unit_${unitFilter}`;
      link.href = url;
      link.download = `Question_Bank_${safeSub}_${safeUnit}.docx`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);
    } catch (err: any) {
      console.error('Word export error:', err);
      setError(`Failed to generate Word document: ${err.message}`);
    } finally {
      setExportingWord(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-extrabold text-[#202C3C]">
            Departmental Question Bank
          </h1>
          <p className="text-xs text-[#697586] mt-1">
            Build and query unit-wise examination question items categorized by CO, Difficulty, and Bloom&apos;s Taxonomy (L1–L6).
          </p>
        </div>

        <button
          disabled={assignedSubjects.length === 0}
          onClick={handleOpenAdd}
          className={`inline-flex items-center gap-2 rounded-xl px-4 py-2.5 text-xs font-bold text-white shadow-xs transition cursor-pointer ${
            assignedSubjects.length > 0
              ? 'bg-[#142B45] hover:bg-[#1a3556]'
              : 'bg-slate-300 cursor-not-allowed'
          }`}
        >
          <Plus className="h-4 w-4 text-[#268F83]" />
          <span>Add New Question</span>
        </button>
      </div>

      {/* Messages */}
      {success && (
        <div className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-xs font-bold text-emerald-800">
          <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
          <span>{success}</span>
        </div>
      )}

      {error && (
        <div className="flex items-center gap-2 rounded-xl border border-red-200 bg-red-50 p-4 text-xs font-bold text-red-700">
          <AlertCircle className="h-4 w-4 shrink-0 text-red-600" />
          <span>{error}</span>
        </div>
      )}

      {/* Filters Row: Search + Segmented Unit Selection + Unit & Subject Dropdowns */}
      <div className="flex flex-col lg:flex-row items-stretch lg:items-center justify-between gap-3">
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3 flex-1">
          <div className="relative w-full sm:w-72">
            <Search className="absolute left-3.5 top-3 h-4 w-4 text-[#697586]" />
            <input
              type="text"
              placeholder="Search questions by text, CO, or subject..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="w-full rounded-xl border border-[#E5EAF0] bg-white pl-10 pr-4 py-2 text-xs text-[#202C3C] focus:border-[#3659C9] focus:outline-none"
            />
          </div>

          {/* Segmented Unit Selection Pills */}
          <div className="inline-flex flex-wrap items-center gap-1 rounded-xl border border-[#E5EAF0] bg-white p-1">
            {UNIT_FILTER_OPTIONS.map((opt) => {
              const active = unitFilter === opt.value;
              return (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => setUnitFilter(opt.value)}
                  className={`rounded-lg px-3 py-1.5 text-xs font-bold transition cursor-pointer ${
                    active
                      ? 'bg-[#142B45] text-white shadow-xs'
                      : 'text-[#697586] hover:text-[#202C3C] hover:bg-slate-50'
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {/* Unit Dropdown Selector */}
          <div className="relative flex items-center">
            <Filter className="absolute left-3 h-3.5 w-3.5 text-[#697586] pointer-events-none" />
            <select
              aria-label="Filter by Unit"
              value={unitFilter}
              onChange={(e) => setUnitFilter(e.target.value as UnitFilterOption)}
              className="rounded-xl border border-[#E5EAF0] bg-white pl-8 pr-3 py-2 text-xs font-bold text-[#202C3C] focus:border-[#3659C9] focus:outline-none cursor-pointer"
            >
              {UNIT_FILTER_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>

          {/* Subject Dropdown Selector */}
          <select
            aria-label="Filter by Subject"
            value={subjectFilter}
            onChange={(e) => setSubjectFilter(e.target.value)}
            className="rounded-xl border border-[#E5EAF0] bg-white px-3 py-2 text-xs font-bold text-[#202C3C] focus:border-[#3659C9] focus:outline-none cursor-pointer"
          >
            <option value="ALL">All Assigned Subjects</option>
            {assignedSubjects.map((s) => (
              <option key={s.id} value={s.code}>
                {s.code} - {s.name}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Selected Unit Heading & Download Actions Bar above the Question Table */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-2xl border border-[#E5EAF0] bg-white px-5 py-3.5 shadow-xs">
        <div className="flex flex-wrap items-center gap-3">
          <span className="inline-flex items-center rounded-xl bg-[#142B45] px-3.5 py-1.5 font-display text-xs sm:text-sm font-extrabold tracking-wider text-white uppercase">
            {selectedUnitHeading}
          </span>
          <div>
            <p className="text-xs font-bold text-[#202C3C]">
              {activeSubjectObj
                ? `${activeSubjectObj.code} — ${activeSubjectObj.name}`
                : 'All Assigned Subjects'}
              {selectedUnitTitleFromSyllabus ? ` · ${selectedUnitTitleFromSyllabus}` : ''}
            </p>
            <p className="text-[11px] text-[#697586]">
              Showing {filteredQuestions.length}{' '}
              {filteredQuestions.length === 1 ? 'question' : 'questions'}
              {unitFilter !== 'ALL' ? ` for Unit ${unitFilter}` : ''}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            disabled={filteredQuestions.length === 0}
            onClick={handleDownloadPdf}
            className={`inline-flex items-center gap-2 rounded-xl border px-3.5 py-2 text-xs font-bold transition ${
              filteredQuestions.length > 0
                ? 'border-[#3659C9]/30 bg-[#3659C9]/10 text-[#3659C9] hover:bg-[#3659C9] hover:text-white cursor-pointer'
                : 'border-slate-200 bg-slate-100 text-slate-400 cursor-not-allowed'
            }`}
          >
            <Download className="h-3.5 w-3.5" />
            <span>Download PDF</span>
          </button>

          <button
            type="button"
            disabled={filteredQuestions.length === 0 || exportingWord}
            onClick={handleDownloadWord}
            className={`inline-flex items-center gap-2 rounded-xl border px-3.5 py-2 text-xs font-bold transition ${
              filteredQuestions.length > 0 && !exportingWord
                ? 'border-[#268F83]/30 bg-[#268F83]/10 text-[#268F83] hover:bg-[#268F83] hover:text-white cursor-pointer'
                : 'border-slate-200 bg-slate-100 text-slate-400 cursor-not-allowed'
            }`}
          >
            <FileText className="h-3.5 w-3.5" />
            <span>{exportingWord ? 'Generating (.docx)...' : 'Download Word (.docx)'}</span>
          </button>
        </div>
      </div>

      {/* Roster / Questions Table */}
      {loading ? (
        <div className="py-16 text-center text-xs font-bold text-[#202C3C]">
          Loading question bank...
        </div>
      ) : filteredQuestions.length === 0 ? (
        <div className="rounded-3xl border border-[#E5EAF0] bg-white p-12 text-center shadow-xs space-y-3">
          <Database className="mx-auto h-12 w-12 text-slate-300" />
          <h3 className="font-display text-base font-bold text-[#202C3C]">
            {unitFilter !== 'ALL'
              ? `No Questions Found for ${selectedUnitHeading}`
              : 'Question Bank is Empty'}
          </h3>
          <p className="text-xs text-[#697586] max-w-md mx-auto leading-relaxed">
            {assignedSubjects.length === 0
              ? 'You have no subjects assigned by HOD yet. Question items can be added once subjects are allocated.'
              : unitFilter !== 'ALL'
              ? `There are currently no saved questions under Unit ${unitFilter} for the selected subject filter.`
              : 'Click "Add New Question" above or approve insertion after generating a question paper.'}
          </p>
        </div>
      ) : (
        <div className="rounded-3xl border border-[#E5EAF0] bg-white overflow-hidden shadow-xs">
          {/* Table Top Unit Banner */}
          <div className="border-b border-[#E5EAF0] bg-[#F5F7FA] px-5 py-2.5 flex items-center justify-between">
            <span className="font-display text-xs font-extrabold uppercase tracking-wider text-[#202C3C]">
              {selectedUnitHeading}
            </span>
            <span className="text-[11px] font-bold text-[#697586]">
              {filteredQuestions.length} {filteredQuestions.length === 1 ? 'Item' : 'Items'}
            </span>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[#E5EAF0] bg-[#F5F7FA] text-[11px] font-extrabold uppercase tracking-wider text-[#697586]">
                  <th className="py-3 px-4">Subject</th>
                  <th className="py-3 px-4">Unit</th>
                  <th className="py-3 px-4">Question Text</th>
                  <th className="py-3 px-4">Marks</th>
                  <th className="py-3 px-4">CO</th>
                  {hasPOInFiltered && <th className="py-3 px-4">PO</th>}
                  <th className="py-3 px-4">Difficulty</th>
                  <th className="py-3 px-4">BLL</th>
                  <th className="py-3 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E5EAF0] text-xs text-[#202C3C]">
                {filteredQuestions.map((q) => {
                  const unitNum = resolveQuestionUnitNumber(q);
                  return (
                    <tr key={q.id} className="hover:bg-slate-50 transition">
                      <td className="py-3.5 px-4 font-mono font-bold text-[#3659C9]">
                        {q.subjectCode}
                      </td>
                      <td className="py-3.5 px-4 font-semibold text-[#202C3C]">
                        Unit {unitNum}
                      </td>
                      <td className="py-3.5 px-4 font-medium text-[#202C3C] max-w-md">
                        {q.questionText}
                      </td>
                      <td className="py-3.5 px-4 font-mono font-bold text-[#3659C9]">
                        {q.marks}M
                      </td>
                      <td className="py-3.5 px-4 font-mono font-bold">
                        {q.courseOutcome || '-'}
                      </td>
                      {hasPOInFiltered && (
                        <td className="py-3.5 px-4 font-mono font-bold">
                          {q.programOutcome || '-'}
                        </td>
                      )}
                      <td className="py-3.5 px-4">
                        <span className="rounded bg-slate-100 px-2 py-0.5 text-[10px] font-bold text-[#202C3C]">
                          {q.difficulty || 'Medium'}
                        </span>
                      </td>
                      <td className="py-3.5 px-4">
                        <span className="rounded bg-slate-100 px-2 py-0.5 text-[10px] font-bold text-[#202C3C] border border-[#E5EAF0]">
                          {normalizeBloomLabel(q.bloomLevel)}
                        </span>
                      </td>
                      <td className="py-3.5 px-4 text-right">
                        {confirmDeleteId === q.id ? (
                          <span className="inline-flex items-center gap-1">
                            <button
                              onClick={() => handleDeleteQuestion(q)}
                              className="rounded bg-red-600 px-2 py-1 text-[10px] font-bold text-white cursor-pointer"
                            >
                              Confirm
                            </button>
                            <button
                              onClick={() => setConfirmDeleteId(null)}
                              className="rounded border border-[#E5EAF0] bg-white px-2 py-1 text-[10px] font-bold text-slate-600 cursor-pointer"
                            >
                              Cancel
                            </button>
                          </span>
                        ) : (
                          <button
                            onClick={() => setConfirmDeleteId(q.id)}
                            className="p-1.5 rounded-lg border border-red-200 text-red-600 hover:bg-red-50 cursor-pointer"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Add Modal */}
      {showModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-xs">
          <div className="w-full max-w-md rounded-3xl border border-[#E5EAF0] bg-white p-6 shadow-2xl space-y-4">
            <div className="flex items-center justify-between border-b border-[#E5EAF0] pb-3">
              <h3 className="font-display text-base font-bold text-[#202C3C]">
                Add Question to Bank
              </h3>
              <button
                onClick={() => setShowModal(false)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handleAddQuestion} className="space-y-4 text-xs">
              <div>
                <label className="block font-bold text-[#202C3C] mb-1">
                  Assigned Subject
                </label>
                <select
                  required
                  value={selectedSubjectCode}
                  onChange={(e) => setSelectedSubjectCode(e.target.value)}
                  className="w-full rounded-xl border border-[#E5EAF0] bg-[#F5F7FA] p-2.5 font-bold text-[#202C3C]"
                >
                  {assignedSubjects.map((s) => (
                    <option key={s.id} value={s.code}>
                      {s.code} - {s.name} (Sem {s.semester})
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block font-bold text-[#202C3C] mb-1">Unit</label>
                  <select
                    value={moduleNumber}
                    onChange={(e) => {
                      const u = Number(e.target.value);
                      setModuleNumber(u);
                      setCourseOutcome(`CO${u}`);
                    }}
                    className="w-full rounded-xl border border-[#E5EAF0] bg-[#F5F7FA] p-2.5 text-[#202C3C]"
                  >
                    {[1, 2, 3, 4].map((m) => (
                      <option key={m} value={m}>
                        Unit {m}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block font-bold text-[#202C3C] mb-1">Marks</label>
                  <input
                    type="number"
                    min={1}
                    max={20}
                    value={marks}
                    onChange={(e) => setMarks(Number(e.target.value))}
                    className="w-full rounded-xl border border-[#E5EAF0] bg-[#F5F7FA] p-2.5 font-bold text-[#202C3C]"
                  />
                </div>

                <div>
                  <label className="block font-bold text-[#202C3C] mb-1">CO</label>
                  <input
                    type="text"
                    value={courseOutcome}
                    onChange={(e) => setCourseOutcome(e.target.value.toUpperCase())}
                    className="w-full rounded-xl border border-[#E5EAF0] bg-[#F5F7FA] p-2.5 font-mono font-bold text-[#202C3C]"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-[#202C3C] mb-1">
                    Difficulty
                  </label>
                  <select
                    value={difficulty}
                    onChange={(e) =>
                      setDifficulty(e.target.value as 'Easy' | 'Medium' | 'Hard')
                    }
                    className="w-full rounded-xl border border-[#E5EAF0] bg-[#F5F7FA] p-2.5 text-[#202C3C]"
                  >
                    <option value="Easy">Easy</option>
                    <option value="Medium">Medium</option>
                    <option value="Hard">Hard</option>
                  </select>
                </div>

                <div>
                  <label className="block font-bold text-[#202C3C] mb-1">
                    Bloom&apos;s Level (BLL)
                  </label>
                  <select
                    value={bloomLevel}
                    onChange={(e) => setBloomLevel(e.target.value)}
                    className="w-full rounded-xl border border-[#E5EAF0] bg-[#F5F7FA] p-2.5 text-[#202C3C]"
                  >
                    {BLL_LEVELS.map((bll) => (
                      <option key={bll} value={bll}>
                        {bll}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="block font-bold text-[#202C3C] mb-1">
                  Question Text
                </label>
                <textarea
                  required
                  rows={3}
                  placeholder="Enter full question statement..."
                  value={questionText}
                  onChange={(e) => setQuestionText(e.target.value)}
                  className="w-full rounded-xl border border-[#E5EAF0] bg-[#F5F7FA] p-2.5 text-xs text-[#202C3C]"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2 border-t border-[#E5EAF0]">
                <button
                  type="button"
                  onClick={() => setShowModal(false)}
                  className="rounded-xl border border-[#E5EAF0] px-4 py-2 font-bold text-[#697586] hover:bg-slate-50 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="inline-flex items-center gap-2 rounded-xl bg-[#142B45] px-4 py-2 font-bold text-white hover:bg-[#1a3556] cursor-pointer"
                >
                  {saving ? 'Saving...' : 'Add Question'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
