import { useState, useEffect, useMemo } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import {
  useStudentAcademicData,
  resolveUnitNumberFromRecord,
} from '../../lib/useStudentAcademicData';
import {
  Database,
  Search,
  Download,
  FileText,
  Filter,
  Loader2,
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
import { normalizeBloomLabel } from '../../lib/qpPatterns';
import { getDepartmentName } from '../../lib/departments';

type UnitFilterOption = 'ALL' | '1' | '2' | '3' | '4';

const UNIT_FILTER_OPTIONS: Array<{ value: UnitFilterOption; label: string; heading: string }> = [
  { value: 'ALL', label: 'All Questions', heading: 'ALL QUESTIONS' },
  { value: '1', label: 'Unit 1', heading: 'UNIT – I' },
  { value: '2', label: 'Unit 2', heading: 'UNIT – II' },
  { value: '3', label: 'Unit 3', heading: 'UNIT – III' },
  { value: '4', label: 'Unit 4', heading: 'UNIT – IV' },
];

export default function StudentQuestionBank() {
  const { studentProfile, user } = useAuth();
  const [searchParams] = useSearchParams();
  const initialSubParam = searchParams.get('subject') || '';

  const {
    subjects,
    questionBank,
    loading,
    getSyllabusForSubject,
  } = useStudentAcademicData(studentProfile, user?.uid);

  const [subjectFilter, setSubjectFilter] = useState<string>(initialSubParam || 'ALL');
  const [unitFilter, setUnitFilter] = useState<UnitFilterOption>('ALL');
  const [searchTerm, setSearchTerm] = useState('');
  const [exportingWord, setExportingWord] = useState(false);

  useEffect(() => {
    if (initialSubParam && subjects.some((s) => s.code === initialSubParam)) {
      setSubjectFilter(initialSubParam);
    } else if (subjects.length === 1 && subjectFilter === 'ALL') {
      setSubjectFilter(subjects[0].code);
    }
  }, [subjects, initialSubParam]);

  const activeSubjectObj = useMemo(
    () => subjects.find((s) => s.code === subjectFilter) || null,
    [subjects, subjectFilter]
  );

  const activeSyllabusObj = useMemo(
    () => (subjectFilter !== 'ALL' ? getSyllabusForSubject(subjectFilter) : null),
    [subjectFilter, getSyllabusForSubject]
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

  const filteredQuestions = useMemo(() => {
    return questionBank
      .filter((q) => {
        const matchesSub =
          subjectFilter === 'ALL' ||
          String(q.subjectCode || '').toUpperCase() === subjectFilter.toUpperCase();
        if (!matchesSub) return false;

        const qUnit = resolveUnitNumberFromRecord(q);
        const matchesUnit = unitFilter === 'ALL' || qUnit === Number(unitFilter);
        if (!matchesUnit) return false;

        const term = searchTerm.trim().toLowerCase();
        if (!term) return true;
        return (
          q.questionText?.toLowerCase().includes(term) ||
          q.subjectCode?.toLowerCase().includes(term) ||
          q.courseOutcome?.toLowerCase().includes(term) ||
          q.bloomLevel?.toLowerCase().includes(term)
        );
      })
      .sort((a, b) => {
        const uA = resolveUnitNumberFromRecord(a);
        const uB = resolveUnitNumberFromRecord(b);
        if (uA !== uB) return uA - uB;
        return String(a.subjectCode || '').localeCompare(String(b.subjectCode || ''));
      });
  }, [questionBank, subjectFilter, unitFilter, searchTerm]);

  const getExportSubjectDetails = () => {
    if (activeSubjectObj) {
      return {
        subjectCode: activeSubjectObj.code,
        subjectName: activeSubjectObj.name,
      };
    }
    const uniqueCodes = Array.from(
      new Set(filteredQuestions.map((q) => q.subjectCode).filter(Boolean))
    );
    if (uniqueCodes.length === 1) {
      const code = uniqueCodes[0];
      const matched = subjects.find((s) => s.code === code);
      return {
        subjectCode: code,
        subjectName: matched?.name || filteredQuestions[0]?.subjectName || code,
      };
    }
    return {
      subjectCode: `Sem_${studentProfile?.semester || ''}_All_Subjects`,
      subjectName: `Semester ${studentProfile?.semester || ''} Enrolled Subjects`,
    };
  };

  const handleDownloadPdf = () => {
    if (filteredQuestions.length === 0 || !studentProfile) return;

    const docPdf = new jsPDF({
      orientation: 'portrait',
      unit: 'mm',
      format: 'a4',
    });

    const pageWidth = docPdf.internal.pageSize.getWidth();
    const marginX = 14;
    let y = 15;

    const { subjectCode, subjectName } = getExportSubjectDetails();
    const deptName = getDepartmentName(studentProfile.department);

    docPdf.setFont('times', 'bold');
    docPdf.setFontSize(13);
    docPdf.text('BASAVESHWAR ENGINEERING COLLEGE, BAGALKOTE', pageWidth / 2, y, {
      align: 'center',
    });
    y += 5;

    if (deptName) {
      docPdf.setFontSize(10);
      docPdf.text(`DEPARTMENT OF ${deptName.toUpperCase()}`, pageWidth / 2, y, {
        align: 'center',
      });
      y += 5;
    }

    docPdf.setFontSize(11);
    docPdf.text(`QUESTION BANK — SEMESTER ${studentProfile.semester}`, pageWidth / 2, y, {
      align: 'center',
    });
    y += 6;

    docPdf.setFontSize(10);
    docPdf.text(`Subject Title : ${subjectName}`, marginX, y);
    if (!subjectCode.startsWith('Sem_')) {
      docPdf.text(`Subject Code : ${subjectCode}`, pageWidth - marginX, y, {
        align: 'right',
      });
    }
    y += 5;

    docPdf.setLineWidth(0.35);
    docPdf.line(marginX, y, pageWidth - marginX, y);
    y += 6;

    docPdf.setFont('times', 'bold');
    docPdf.setFontSize(11.5);
    docPdf.text(selectedUnitHeading, pageWidth / 2, y, { align: 'center' });
    y += 4;

    const headRow = [['S.No', 'Unit', 'Question', 'Marks', 'CO', 'Difficulty', 'BLL']];
    const bodyRows = filteredQuestions.map((q, idx) => {
      const uNum = resolveUnitNumberFromRecord(q);
      const qText =
        subjectFilter === 'ALL' && q.subjectCode
          ? `[${q.subjectCode}] ${q.questionText || ''}`
          : String(q.questionText || '');
      return [
        String(idx + 1),
        `Unit ${uNum}`,
        qText,
        String(q.marks || 0),
        String(q.courseOutcome || '-'),
        String(q.difficulty || 'Medium'),
        normalizeBloomLabel(q.bloomLevel),
      ];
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
      },
      headStyles: {
        fillColor: [235, 239, 245],
        textColor: [0, 0, 0],
        fontStyle: 'bold',
        halign: 'center',
      },
      columnStyles: {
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

  const handleDownloadWord = async () => {
    if (filteredQuestions.length === 0 || !studentProfile) return;
    setExportingWord(true);
    try {
      const { subjectCode, subjectName } = getExportSubjectDetails();
      const deptName = getDepartmentName(studentProfile.department);

      const borderSpec = {
        top: { style: BorderStyle.SINGLE, size: 6, color: '000000' },
        bottom: { style: BorderStyle.SINGLE, size: 6, color: '000000' },
        left: { style: BorderStyle.SINGLE, size: 6, color: '000000' },
        right: { style: BorderStyle.SINGLE, size: 6, color: '000000' },
      };

      const headerLabels = ['S.No', 'Unit', 'Question Text', 'Marks', 'CO', 'Difficulty', 'BLL'];
      const colWidthsPct = [7, 9, 47, 8, 8, 10, 11];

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
                    new TextRun({ text, bold: true, font: 'Times New Roman', size: 20 }),
                  ],
                }),
              ],
            })
        ),
      });

      const dataRows = filteredQuestions.map((q, idx) => {
        const uNum = resolveUnitNumberFromRecord(q);
        const qText =
          subjectFilter === 'ALL' && q.subjectCode
            ? `[${q.subjectCode}] ${q.questionText || ''}`
            : String(q.questionText || '');
        const cells = [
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
          children: cells.map(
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
                size: { width: 11906, height: 16838 },
                margin: { top: 720, right: 720, bottom: 720, left: 720 },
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
                    text: `QUESTION BANK — SEMESTER ${studentProfile.semester}`,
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
                    text: `Subject Title: ${subjectName}    |    Subject Code: ${subjectCode}`,
                    bold: true,
                    font: 'Times New Roman',
                    size: 21,
                  }),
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
    } finally {
      setExportingWord(false);
    }
  };

  if (!studentProfile) return null;

  return (
    <div className="space-y-6">
      {/* Header */}
      <div>
        <h1 className="font-display text-2xl font-extrabold text-[#202C3C]">
          Subject Question Bank
        </h1>
        <p className="text-xs text-[#697586] mt-1">
          Browse and download unit-wise examination questions for your Semester{' '}
          {studentProfile.semester} subjects categorized by Marks, CO, Difficulty, and Bloom&apos;s
          Taxonomy Level.
        </p>
      </div>

      {/* Filters Row */}
      <div className="flex flex-col lg:flex-row items-stretch lg:items-center justify-between gap-3">
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3 flex-1">
          <div className="relative w-full sm:w-72">
            <Search className="absolute left-3.5 top-3 h-4 w-4 text-[#697586]" />
            <input
              type="text"
              placeholder="Search questions by topic, CO, or BLL..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="w-full rounded-xl border border-[#E5EAF0] bg-white pl-10 pr-4 py-2 text-xs text-[#202C3C] focus:border-[#3659C9] focus:outline-none"
            />
          </div>

          {/* Segmented Unit Selection */}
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
          {/* Unit Dropdown */}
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

          {/* Subject Dropdown */}
          <select
            aria-label="Filter by Subject"
            value={subjectFilter}
            onChange={(e) => setSubjectFilter(e.target.value)}
            className="rounded-xl border border-[#E5EAF0] bg-white px-3 py-2 text-xs font-bold text-[#202C3C] focus:border-[#3659C9] focus:outline-none cursor-pointer"
          >
            <option value="ALL">All Semester {studentProfile.semester} Subjects</option>
            {subjects.map((s) => (
              <option key={s.id} value={s.code}>
                {s.code} - {s.name}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Selected Unit Heading & Download Actions Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-2xl border border-[#E5EAF0] bg-white px-5 py-3.5 shadow-xs">
        <div className="flex flex-wrap items-center gap-3">
          <span className="inline-flex items-center rounded-xl bg-[#142B45] px-3.5 py-1.5 font-display text-xs sm:text-sm font-extrabold tracking-wider text-white uppercase">
            {selectedUnitHeading}
          </span>
          <div>
            <p className="text-xs font-bold text-[#202C3C]">
              {activeSubjectObj
                ? `${activeSubjectObj.code} — ${activeSubjectObj.name}`
                : `All Semester ${studentProfile.semester} Subjects`}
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

      {/* Question Bank Table */}
      {loading ? (
        <div className="py-16 text-center">
          <Loader2 className="mx-auto h-8 w-8 animate-spin text-[#3659C9]" />
          <p className="mt-2 text-xs font-bold text-[#202C3C]">Loading question bank...</p>
        </div>
      ) : filteredQuestions.length === 0 ? (
        <div className="rounded-3xl border border-[#E5EAF0] bg-white p-12 text-center shadow-xs space-y-3">
          <Database className="mx-auto h-12 w-12 text-slate-300" />
          <h3 className="font-display text-base font-bold text-[#202C3C]">
            {unitFilter !== 'ALL'
              ? `No Questions Found for ${selectedUnitHeading}`
              : 'No Question Bank Items Available'}
          </h3>
          <p className="text-xs text-[#697586] max-w-md mx-auto leading-relaxed">
            {unitFilter !== 'ALL'
              ? `There are currently no questions saved under Unit ${unitFilter} for the selected subject.`
              : 'Questions published by your subject faculty in the Question Bank will appear here.'}
          </p>
        </div>
      ) : (
        <div className="rounded-3xl border border-[#E5EAF0] bg-white overflow-hidden shadow-xs">
          <div className="border-b border-[#E5EAF0] bg-[#F5F7FA] px-5 py-2.5 flex items-center justify-between">
            <span className="font-display text-xs font-extrabold uppercase tracking-wider text-[#202C3C]">
              {selectedUnitHeading}
            </span>
            <span className="text-[11px] font-bold text-[#697586]">
              {filteredQuestions.length} {filteredQuestions.length === 1 ? 'Question' : 'Questions'}
            </span>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[#E5EAF0] bg-[#F5F7FA] text-[11px] font-extrabold uppercase tracking-wider text-[#697586]">
                  <th className="py-3 px-4">S.No</th>
                  <th className="py-3 px-4">Subject</th>
                  <th className="py-3 px-4">Unit</th>
                  <th className="py-3 px-4">Question Text</th>
                  <th className="py-3 px-4">Marks</th>
                  <th className="py-3 px-4">CO</th>
                  <th className="py-3 px-4">Difficulty</th>
                  <th className="py-3 px-4">BLL</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E5EAF0] text-xs text-[#202C3C]">
                {filteredQuestions.map((q, idx) => {
                  const unitNum = resolveUnitNumberFromRecord(q);
                  return (
                    <tr key={q.id} className="hover:bg-slate-50 transition">
                      <td className="py-3.5 px-4 font-mono font-bold text-[#697586]">{idx + 1}</td>
                      <td className="py-3.5 px-4 font-mono font-bold text-[#3659C9]">
                        {q.subjectCode}
                      </td>
                      <td className="py-3.5 px-4 font-semibold text-[#202C3C]">Unit {unitNum}</td>
                      <td className="py-3.5 px-4 font-medium text-[#202C3C] max-w-lg leading-relaxed">
                        {q.questionText}
                      </td>
                      <td className="py-3.5 px-4 font-mono font-bold text-[#3659C9]">{q.marks}M</td>
                      <td className="py-3.5 px-4 font-mono font-bold">{q.courseOutcome || '-'}</td>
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
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
