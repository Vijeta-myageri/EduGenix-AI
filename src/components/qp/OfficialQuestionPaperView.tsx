import React from 'react';
import {
  QuestionPaperSetData,
  SubQuestionItem,
  ExamPatternConfig,
  getShortBllCode,
} from '../../lib/qpPatterns';
import {
  QuestionPaperMetadata,
  formatHeaderDepartment,
  formatHeaderAcademicSemester,
  formatHeaderExamTitle,
  formatHeaderExamDate,
  getHeaderBranchCode,
  isSeeOrSupplementaryExam,
  formatSeeExamHeadingLine,
  formatSubLetterOnly,
  getNumericBll,
  getNumericCO,
  formatSeeUnitHeading,
} from '../../lib/qpPdfExport';
import { ensureDiagramNodeCoordinates } from '../../lib/qpPracticalGenerator';
import { Edit3, ArrowLeftRight, Plus, CheckCircle2, AlertCircle, Trash2 } from 'lucide-react';

const SubQuestionRichContent: React.FC<{ sq: SubQuestionItem }> = ({ sq }) => {
  const hasDiagram = Boolean(
    sq.diagramData && Array.isArray(sq.diagramData.nodes) && sq.diagramData.nodes.length >= 2
  );
  const hasTable = Boolean(
    sq.tableData &&
      Array.isArray(sq.tableData.headers) &&
      sq.tableData.headers.length > 0 &&
      Array.isArray(sq.tableData.rows) &&
      sq.tableData.rows.length > 0
  );
  const hasCode = Boolean(sq.codeSnippet && sq.codeSnippet.trim().length > 0);

  if (!hasDiagram && !hasTable && !hasCode) return null;

  const normalizedDiagram =
    hasDiagram && sq.diagramData ? ensureDiagramNodeCoordinates(sq.diagramData) : null;
  const nodeMap = new Map(
    normalizedDiagram ? normalizedDiagram.nodes.map((n) => [n.id, n]) : []
  );

  return (
    <div className="mt-2 space-y-2 text-black">
      {normalizedDiagram && (
        <div className="inline-block max-w-full border border-black/80 bg-white px-2.5 py-1.5">
          {normalizedDiagram.title && (
            <div className="text-[11px] font-bold text-center text-black mb-1">
              {normalizedDiagram.title}
            </div>
          )}
          <svg
            viewBox="0 0 360 155"
            className="w-[310px] sm:w-[345px] h-[132px] max-w-full block mx-auto"
            xmlns="http://www.w3.org/2000/svg"
          >
            <defs>
              <marker
                id={`qp-arrow-${sq.id.replace(/[^a-zA-Z0-9_-]/g, '')}`}
                viewBox="0 0 10 10"
                refX="8"
                refY="5"
                markerWidth="5"
                markerHeight="5"
                orient="auto-start-reverse"
              >
                <path d="M 0 1.5 L 9 5 L 0 8.5 z" fill="#000" />
              </marker>
            </defs>

            {normalizedDiagram.edges.map((edge, eIdx) => {
              const u = nodeMap.get(edge.from);
              const v = nodeMap.get(edge.to);
              if (!u || !v) return null;
              const x1 = Number(u.x || 50);
              const y1 = Number(u.y || 50);
              const x2 = Number(v.x || 150);
              const y2 = Number(v.y || 50);
              const dx = x2 - x1;
              const dy = y2 - y1;
              const dist = Math.hypot(dx, dy) || 1;
              const r = normalizedDiagram.diagramType === 'flowchart' ? 18 : 13;
              const sx = x1 + (dx / dist) * r;
              const sy = y1 + (dy / dist) * r;
              const ex = x2 - (dx / dist) * (r + (normalizedDiagram.directed ? 3 : 0));
              const ey = y2 - (dy / dist) * (r + (normalizedDiagram.directed ? 3 : 0));
              const mx = (sx + ex) / 2;
              const my = (sy + ey) / 2;
              const nx = -dy / dist;
              const ny = dx / dist;
              const lx = mx + nx * 8;
              const ly = my + ny * 8;
              const wStr = edge.weight !== undefined && edge.weight !== null ? String(edge.weight) : '';

              return (
                <g key={`${edge.from}-${edge.to}-${eIdx}`}>
                  <line
                    x1={sx.toFixed(1)}
                    y1={sy.toFixed(1)}
                    x2={ex.toFixed(1)}
                    y2={ey.toFixed(1)}
                    stroke="#000"
                    strokeWidth="1.25"
                    markerEnd={
                      normalizedDiagram.directed
                        ? `url(#qp-arrow-${sq.id.replace(/[^a-zA-Z0-9_-]/g, '')})`
                        : undefined
                    }
                  />
                  {wStr && (
                    <>
                      <rect
                        x={(lx - 8).toFixed(1)}
                        y={(ly - 6).toFixed(1)}
                        width="16"
                        height="11"
                        fill="#fff"
                      />
                      <text
                        x={lx.toFixed(1)}
                        y={(ly + 2.5).toFixed(1)}
                        textAnchor="middle"
                        fontSize="9.5"
                        fontFamily="Times New Roman, serif"
                        fontWeight="bold"
                        fill="#000"
                      >
                        {wStr}
                      </text>
                    </>
                  )}
                </g>
              );
            })}

            {normalizedDiagram.nodes.map((node) => {
              const cx = Number(node.x || 50);
              const cy = Number(node.y || 50);
              const lbl = node.label || node.id;
              if (normalizedDiagram.diagramType === 'flowchart') {
                return (
                  <g key={node.id}>
                    <rect
                      x={(cx - 26).toFixed(1)}
                      y={(cy - 12).toFixed(1)}
                      width="52"
                      height="24"
                      rx="3"
                      fill="#fff"
                      stroke="#000"
                      strokeWidth="1.3"
                    />
                    <text
                      x={cx.toFixed(1)}
                      y={(cy + 3.5).toFixed(1)}
                      textAnchor="middle"
                      fontSize="9.5"
                      fontFamily="Times New Roman, serif"
                      fontWeight="bold"
                      fill="#000"
                    >
                      {lbl}
                    </text>
                  </g>
                );
              }
              return (
                <g key={node.id}>
                  <circle
                    cx={cx.toFixed(1)}
                    cy={cy.toFixed(1)}
                    r="12.5"
                    fill="#fff"
                    stroke="#000"
                    strokeWidth="1.35"
                  />
                  <text
                    x={cx.toFixed(1)}
                    y={(cy + 3.5).toFixed(1)}
                    textAnchor="middle"
                    fontSize="10"
                    fontFamily="Times New Roman, serif"
                    fontWeight="bold"
                    fill="#000"
                  >
                    {lbl}
                  </text>
                </g>
              );
            })}
          </svg>
        </div>
      )}

      {hasTable && sq.tableData && (
        <div className="overflow-x-auto">
          {sq.tableData.caption && (
            <div className="text-[11px] font-bold text-black mb-0.5">{sq.tableData.caption}</div>
          )}
          <table className="border-collapse border border-black text-[11px] text-black">
            <thead>
              <tr className="bg-slate-100/70">
                {sq.tableData.headers.map((hdr, hIdx) => (
                  <th
                    key={hIdx}
                    className="border border-black px-2 py-0.5 text-center font-bold"
                  >
                    {hdr}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {sq.tableData.rows.map((rowObj, rIdx) => {
                const cells = Array.isArray(rowObj) ? rowObj : rowObj?.cells || [];
                return (
                  <tr key={rIdx}>
                    {cells.map((cellVal, cIdx) => (
                      <td
                        key={cIdx}
                        className="border border-black px-2 py-0.5 text-center"
                      >
                        {cellVal}
                      </td>
                    ))}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {hasCode && sq.codeSnippet && (
        <pre className="border border-black/80 bg-slate-50/70 px-2.5 py-1.5 font-mono text-[11px] leading-snug text-black whitespace-pre-wrap overflow-x-auto">
          {sq.codeSnippet}
        </pre>
      )}
    </div>
  );
};

interface OfficialQuestionPaperViewProps {
  meta: QuestionPaperMetadata;
  set: QuestionPaperSetData;
  pattern?: ExamPatternConfig;
  editable?: boolean;
  activeEditingId?: string | null;
  onEditSubQuestion?: (sq: SubQuestionItem) => void;
  onSwapQuestion?: (sq: SubQuestionItem) => void;
  onAddSubQuestion?: (questionNo: number) => void;
  onDeleteSubQuestion?: (subId: string) => void;
}

export const OfficialQuestionPaperView: React.FC<OfficialQuestionPaperViewProps> = ({
  meta,
  set,
  pattern,
  editable = false,
  activeEditingId,
  onEditSubQuestion,
  onSwapQuestion,
  onAddSubQuestion,
  onDeleteSubQuestion,
}) => {
  const isSeeOrSupp = isSeeOrSupplementaryExam(meta.examType);
  const deptHeader = formatHeaderDepartment(meta.department);
  const acadSemLine = formatHeaderAcademicSemester(meta.academicYear, meta.semester);
  const examHeading = formatHeaderExamTitle(meta.examType, meta.examTitle);
  const seeExamHeadingLine = formatSeeExamHeadingLine(meta);
  const branchCode = getHeaderBranchCode(meta.department);
  const formattedDate = formatHeaderExamDate(meta.examDate);

  const showPO = Boolean(meta.includePOColumn);
  const colSpanCount = (showPO ? 6 : 5) + (editable ? 1 : 0);

  const groupedByQ: Record<number, SubQuestionItem[]> = {};
  for (const sq of set.subQuestions || []) {
    const qNo = Number(sq.questionNo);
    if (!groupedByQ[qNo]) groupedByQ[qNo] = [];
    groupedByQ[qNo].push(sq);
  }

  const sortedQNos = Object.keys(groupedByQ)
    .map(Number)
    .sort((a, b) => a - b);

  let prevDivider = '';

  if (isSeeOrSupp) {
    const usnBoxes = ['2', 'B', 'A', '', '', '', '', '', '', ''];
    const seeColSpan = (showPO ? 7 : 6) + (editable ? 1 : 0);

    return (
      <div className="mx-auto w-full max-w-[210mm] bg-white text-black shadow-md border border-slate-300 p-6 sm:p-10 font-[Georgia,'Times_New_Roman',Times,serif] print:shadow-none print:border-none print:p-0">
        {/* SEE / Supplementary Header matching uploaded reference question papers */}
        <div className="mb-4 text-black">
          {/* Top Bar: USN + 10-box grid on Left, Subject Code on Right */}
          <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
            <div className="flex items-center gap-2.5 font-sans">
              <span className="text-[13px] sm:text-[14px] font-bold tracking-wide text-black">
                USN
              </span>
              <div className="inline-grid grid-cols-10 border border-black">
                {usnBoxes.map((char, idx) => (
                  <div
                    key={idx}
                    className={`w-6 h-7 sm:w-6.5 sm:h-7.5 flex items-center justify-center text-[13px] font-bold text-black ${
                      idx < 9 ? 'border-r border-black' : ''
                    }`}
                  >
                    {char}
                  </div>
                ))}
              </div>
            </div>

            <div className="text-[15px] sm:text-[17px] font-bold text-black tracking-wide">
              {meta.subjectCode}
            </div>
          </div>

          {/* Centered Examination Title Line */}
          <div className="text-center mt-2">
            <h2 className="text-[16px] sm:text-[18.5px] font-bold text-black leading-snug">
              {seeExamHeadingLine}
            </h2>
          </div>

          {/* Centered Subject Title */}
          {meta.subjectName && (
            <div className="text-center mt-1.5 mb-2.5">
              <h3 className="text-[18px] sm:text-[21px] font-bold text-black leading-snug">
                {meta.subjectName}
              </h3>
            </div>
          )}

          {/* Duration (Left) & Max. Marks (Right) */}
          <div className="flex items-baseline justify-between text-[13px] sm:text-[14px] text-black mt-2">
            <span>Duration: {meta.durationText || '3 Hours'}</span>
            <span>Max. Marks: {meta.maxMarks > 0 ? meta.maxMarks : 100}</span>
          </div>

          {/* Official NOTE Instruction Line */}
          <div className="text-[13px] sm:text-[14px] text-black mt-1">
            <span className="font-bold">NOTE: </span>
            <span>
              Answer any <strong className="font-bold">FIVE</strong> full questions selecting at
              least <strong className="font-bold">ONE</strong> from each unit.
            </span>
          </div>
        </div>

        {/* SEE / Supplementary Question Table (Open Layout matching uploaded reference papers) */}
        <div className="overflow-x-auto mt-3">
          <table className="w-full border-collapse text-[13px] sm:text-[14px] text-black">
            <thead>
              <tr>
                <th
                  colSpan={2}
                  className="py-1.5 px-1 text-left font-bold w-14 align-bottom"
                >
                  Q.No.
                </th>
                <th className="py-1.5 px-2 text-center font-bold align-bottom">
                  Question
                </th>
                <th className="py-1.5 px-1.5 text-center font-bold w-14 align-bottom">
                  Marks
                </th>
                <th className="py-1.5 px-1.5 text-center font-bold w-12 align-bottom">
                  BLL
                </th>
                <th className="py-1.5 px-1.5 text-center font-bold w-12 align-bottom">
                  CO
                </th>
                {showPO && (
                  <th className="py-1.5 px-1.5 text-center font-bold w-12 align-bottom">
                    PO
                  </th>
                )}
                {editable && (
                  <th className="py-1.5 px-2 text-center font-bold w-36 align-bottom font-sans print:hidden">
                    Edit Actions
                  </th>
                )}
              </tr>
            </thead>
            <tbody>
              {sortedQNos.map((qNo) => {
                const subList = groupedByQ[qNo] || [];
                if (subList.length === 0) return null;

                const slotPattern = pattern?.questionSlots?.find((s) => s.questionNo === qNo);
                const rawDivider =
                  slotPattern?.unitDividerTitle || subList[0].unitDividerTitle || `UNIT-${qNo}`;
                const dividerTitle = formatSeeUnitHeading(rawDivider);

                const showDividerRow = Boolean(dividerTitle && dividerTitle !== prevDivider);
                if (showDividerRow) {
                  prevDivider = dividerTitle;
                }

                const qSum = subList.reduce((acc, sq) => acc + (Number(sq.marks) || 0), 0);
                const targetTotal = slotPattern?.totalMarks || 20;
                const isTotalValid = qSum === targetTotal;

                return (
                  <React.Fragment key={qNo}>
                    {showDividerRow && (
                      <tr>
                        <td colSpan={2} className="pt-2 pb-1"></td>
                        <td className="pt-2 pb-1 text-center font-bold uppercase tracking-wide text-black">
                          {dividerTitle}
                        </td>
                        <td
                          colSpan={(showPO ? 4 : 3) + (editable ? 1 : 0)}
                          className="pt-2 pb-1"
                        ></td>
                      </tr>
                    )}

                    {/* Question Header & Live Total Status Row (shown only in editable mode, hidden in print) */}
                    {editable && (
                      <tr className="bg-slate-100/70 border-y border-slate-200 print:hidden font-sans">
                        <td colSpan={seeColSpan} className="px-3 py-1">
                          <div className="flex items-center justify-between text-xs">
                            <div className="flex items-center gap-2">
                              <span className="font-extrabold text-[#142B45]">
                                Question {qNo} Total Validation:
                              </span>
                              <span
                                className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] font-bold border ${
                                  isTotalValid
                                    ? 'bg-emerald-50 text-emerald-800 border-emerald-300'
                                    : 'bg-red-50 text-red-800 border-red-300'
                                }`}
                              >
                                {isTotalValid ? (
                                  <CheckCircle2 className="h-3 w-3 text-emerald-600" />
                                ) : (
                                  <AlertCircle className="h-3 w-3 text-red-600" />
                                )}
                                <span>
                                  {isTotalValid
                                    ? `Total: ${targetTotal}/${targetTotal} — Valid`
                                    : qSum < targetTotal
                                    ? `Total: ${qSum}/${targetTotal} — ${targetTotal - qSum} mark${targetTotal - qSum === 1 ? '' : 's'} remaining`
                                    : `Total: ${qSum}/${targetTotal} — Invalid`}
                                </span>
                              </span>
                            </div>

                            <div className="flex items-center gap-2">
                              {onAddSubQuestion && (
                                <button
                                  type="button"
                                  onClick={() => onAddSubQuestion(qNo)}
                                  className="inline-flex items-center gap-1 rounded-md border border-slate-300 bg-white px-2 py-0.5 text-[11px] font-bold text-[#142B45] hover:bg-slate-100 transition cursor-pointer"
                                >
                                  <Plus className="h-3 w-3 text-[#3659C9]" />
                                  <span>+ Sub-Q</span>
                                </button>
                              )}
                            </div>
                          </div>
                        </td>
                      </tr>
                    )}

                    {subList.map((sq, idxInQ) => {
                      const isBeingEdited = activeEditingId === sq.id;
                      const mainQNum = idxInQ === 0 ? String(qNo) : '';
                      const subLetter = formatSubLetterOnly(sq.subLabel, idxInQ);
                      const numBll = getNumericBll(sq.bloomLevel);
                      const numCO = getNumericCO(sq.courseOutcome);

                      return (
                        <tr
                          key={sq.id}
                          className={`break-inside-avoid transition-colors ${
                            isBeingEdited
                              ? 'bg-blue-50/70 ring-2 ring-[#3659C9] z-10 relative'
                              : ''
                          }`}
                        >
                          <td className="py-1 pl-1 pr-1.5 text-left font-bold align-top w-6">
                            {mainQNum}
                          </td>
                          <td className="py-1 pr-2 text-left font-bold align-top w-7">
                            {subLetter}
                          </td>
                          <td className="py-1 px-2 text-left align-top leading-snug">
                            <div>{sq.questionText}</div>
                            <SubQuestionRichContent sq={sq} />
                          </td>
                          <td className="py-1 px-1.5 text-center align-top">
                            ({String(sq.marks).padStart(2, '0')})
                          </td>
                          <td
                            className="py-1 px-1.5 text-center align-top"
                            title={sq.bloomLevel}
                          >
                            {numBll}
                          </td>
                          <td className="py-1 px-1.5 text-center align-top">
                            {numCO || '-'}
                          </td>
                          {showPO && (
                            <td className="py-1 px-1.5 text-center align-top">
                              {sq.programOutcome || '-'}
                            </td>
                          )}
                          {editable && (
                            <td className="py-1 px-2 text-center align-top font-sans print:hidden">
                              <div className="flex items-center justify-center gap-1">
                                <button
                                  type="button"
                                  onClick={() => onEditSubQuestion?.(sq)}
                                  title="Edit this question statement, marks and mapping"
                                  className={`inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-bold transition cursor-pointer ${
                                    isBeingEdited
                                      ? 'bg-[#3659C9] text-white shadow-xs'
                                      : 'border border-slate-300 bg-white text-[#142B45] hover:bg-slate-100 hover:border-[#3659C9]'
                                  }`}
                                >
                                  <Edit3 className="h-3 w-3" />
                                  <span>Edit</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => onSwapQuestion?.(sq)}
                                  title="Swap this question with another subquestion"
                                  className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2 py-1 text-[11px] font-bold text-[#142B45] hover:bg-slate-100 hover:border-[#268F83] transition cursor-pointer"
                                >
                                  <ArrowLeftRight className="h-3 w-3 text-[#268F83]" />
                                  <span>Swap</span>
                                </button>
                                {onDeleteSubQuestion && (
                                  <button
                                    type="button"
                                    onClick={() => onDeleteSubQuestion(sq.id)}
                                    title="Delete this sub-question and rebalance remaining marks to 20/20"
                                    className="inline-flex items-center gap-1 rounded-lg border border-red-200 bg-red-50/70 px-2 py-1 text-[11px] font-bold text-red-700 hover:bg-red-100 hover:border-red-300 transition cursor-pointer"
                                  >
                                    <Trash2 className="h-3 w-3 text-red-600" />
                                    <span>Delete</span>
                                  </button>
                                )}
                              </div>
                            </td>
                          )}
                        </tr>
                      );
                    })}
                  </React.Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto w-full max-w-[210mm] bg-white text-black shadow-md border border-slate-300 p-6 sm:p-10 font-[Georgia,'Times_New_Roman',Times,serif] print:shadow-none print:border-none print:p-0">
      {/* Institutional Header */}
      <div className="mb-5 pt-1 text-black">
        {/* Top Row: Left Logo & B.V.V.S + Centered College Name, Department & Academic Year/Semester */}
        <div className="relative min-h-[92px]">
          <div className="sm:absolute sm:left-3 sm:top-2 flex flex-col items-center w-[68px] mx-auto sm:mx-0 mb-3 sm:mb-0">
            <img
              src="/assets/bec_logo_clean.png"
              alt="Basaveshwar Engineering College Logo"
              className="w-[66px] h-[66px] object-cover grayscale contrast-105"
            />
            <span className="mt-1 text-[12px] font-bold tracking-wide text-black leading-none text-center">
              B.V.V.S
            </span>
          </div>

          <div className="text-center sm:px-[88px]">
            <h2 className="text-[16px] sm:text-[18px] font-bold uppercase text-black leading-[1.28] tracking-[0.01em]">
              BASAVESHWAR ENGINEERING COLLEGE,
            </h2>
            <h2 className="text-[16px] sm:text-[18px] font-bold uppercase text-black leading-[1.28] tracking-[0.01em]">
              BAGALKOTE
            </h2>

            {deptHeader && (
              <p className="mt-1.5 text-[12px] sm:text-[13px] font-bold uppercase text-black leading-[1.38] max-w-[460px] mx-auto">
                {deptHeader}
              </p>
            )}

            {acadSemLine && (
              <p className="mt-1 text-[12.5px] sm:text-[13.5px] font-bold text-black leading-[1.35]">
                {acadSemLine}
              </p>
            )}
          </div>
        </div>

        {/* Centered Examination Title */}
        {examHeading && (
          <div className="text-center my-6">
            <h3 className="text-[14px] sm:text-[15px] font-bold uppercase text-black tracking-[0.01em]">
              {examHeading}
            </h3>
          </div>
        )}

        {/* Two-Column Metadata Grid */}
        <div className="mt-4 px-1 sm:px-3 flex flex-col sm:flex-row sm:justify-between gap-4 sm:gap-8 text-[12.5px] sm:text-[13.5px] font-bold text-black leading-[1.55]">
          {/* Left Column: Course, Subject Title, Subject Code, Duration, Faculty Name */}
          <div className="space-y-1">
            <div className="grid grid-cols-[115px_1fr] sm:grid-cols-[125px_1fr] items-baseline">
              <span>Course</span>
              <span>: {meta.course || 'B.E.'}</span>
            </div>
            <div className="grid grid-cols-[115px_1fr] sm:grid-cols-[125px_1fr] items-baseline">
              <span>Subject Title</span>
              <span>: {meta.subjectName}</span>
            </div>
            <div className="grid grid-cols-[115px_1fr] sm:grid-cols-[125px_1fr] items-baseline">
              <span>Subject Code</span>
              <span>: {meta.subjectCode}</span>
            </div>
            <div className="grid grid-cols-[115px_1fr] sm:grid-cols-[125px_1fr] items-baseline">
              <span>Duration</span>
              <span>: {meta.durationText}</span>
            </div>
            <div className="grid grid-cols-[115px_1fr] sm:grid-cols-[125px_1fr] items-baseline">
              <span>Faculty Name</span>
              <span>: {meta.facultyName}</span>
            </div>
          </div>

          {/* Right Column: Div, Branch, Max. Marks, Date */}
          <div className="space-y-1 sm:min-w-[215px]">
            <div className="grid grid-cols-[115px_1fr] sm:grid-cols-[100px_1fr] items-baseline">
              <span>Div</span>
              <span>: {meta.division || ''}</span>
            </div>
            <div className="grid grid-cols-[115px_1fr] sm:grid-cols-[100px_1fr] items-baseline">
              <span>Branch</span>
              <span>: {branchCode}</span>
            </div>
            <div className="grid grid-cols-[115px_1fr] sm:grid-cols-[100px_1fr] items-baseline">
              <span>Max. Marks</span>
              <span>: {meta.maxMarks > 0 ? meta.maxMarks : ''}</span>
            </div>
            <div className="grid grid-cols-[115px_1fr] sm:grid-cols-[100px_1fr] items-baseline">
              <span>Date</span>
              <span>: {formattedDate}</span>
            </div>
          </div>
        </div>
      </div>

      {/* Official Instruction Line */}
      {meta.instructionText && (
        <div className="text-center font-bold italic text-xs sm:text-[13px] text-black my-2.5">
          Note: {meta.instructionText}
        </div>
      )}

      {/* Official Question Paper Table */}
      <div className="overflow-x-auto">
        <table className="w-full border-collapse border border-black text-xs sm:text-[13px] text-black">
          <thead>
            <tr className="bg-slate-100/90 font-sans">
              <th className="border border-black py-2 px-2 text-center font-bold w-14">
                Q.No
              </th>
              <th className="border border-black py-2 px-3 text-center font-bold">
                Questions
              </th>
              <th className="border border-black py-2 px-2 text-center font-bold w-16">
                Marks
              </th>
              <th className="border border-black py-2 px-2 text-center font-bold w-16">
                BLL
              </th>
              <th className="border border-black py-2 px-2 text-center font-bold w-16">
                CO
              </th>
              {showPO && (
                <th className="border border-black py-2 px-2 text-center font-bold w-16">
                  PO
                </th>
              )}
              {editable && (
                <th className="border border-black py-2 px-2 text-center font-bold w-36 print:hidden">
                  Edit Actions
                </th>
              )}
            </tr>
          </thead>
          <tbody>
            {sortedQNos.map((qNo) => {
              const subList = groupedByQ[qNo] || [];
              if (subList.length === 0) return null;

              const slotPattern = pattern?.questionSlots?.find((s) => s.questionNo === qNo);
              const dividerTitle =
                slotPattern?.unitDividerTitle || subList[0].unitDividerTitle || `UNIT-${qNo}`;

              const showDividerRow = Boolean(dividerTitle && dividerTitle !== prevDivider);
              if (showDividerRow) {
                prevDivider = dividerTitle;
              }

              const qSum = subList.reduce((acc, sq) => acc + (Number(sq.marks) || 0), 0);
              const targetTotal = slotPattern?.totalMarks || 20;
              const isTotalValid = qSum === targetTotal;

              return (
                <React.Fragment key={qNo}>
                  {showDividerRow && (
                    <tr className="bg-slate-50">
                      <td
                        colSpan={colSpanCount}
                        className="border border-black py-1.5 px-3 text-center font-bold uppercase tracking-wider text-black"
                      >
                        {dividerTitle}
                      </td>
                    </tr>
                  )}

                  {/* Question Header & Live Total Status Row (shown when in editable mode) */}
                  {editable && (
                    <tr className="bg-slate-100/60 print:hidden font-sans">
                      <td colSpan={colSpanCount} className="border border-black px-3 py-1.5">
                        <div className="flex items-center justify-between text-xs">
                          <div className="flex items-center gap-2">
                            <span className="font-extrabold text-[#142B45]">
                              Question {qNo} Total Validation:
                            </span>
                            <span
                              className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] font-bold border ${
                                isTotalValid
                                  ? 'bg-emerald-50 text-emerald-800 border-emerald-300'
                                  : 'bg-red-50 text-red-800 border-red-300'
                              }`}
                            >
                              {isTotalValid ? (
                                <CheckCircle2 className="h-3 w-3 text-emerald-600" />
                              ) : (
                                <AlertCircle className="h-3 w-3 text-red-600" />
                              )}
                              <span>
                                {isTotalValid
                                  ? `Total: ${targetTotal}/${targetTotal} — Valid`
                                  : qSum < targetTotal
                                  ? `Total: ${qSum}/${targetTotal} — ${targetTotal - qSum} mark${targetTotal - qSum === 1 ? '' : 's'} remaining`
                                  : `Total: ${qSum}/${targetTotal} — Invalid`}
                              </span>
                            </span>
                          </div>

                          <div className="flex items-center gap-2">
                            {onAddSubQuestion && (
                              <button
                                type="button"
                                onClick={() => onAddSubQuestion(qNo)}
                                className="inline-flex items-center gap-1 rounded-md border border-slate-300 bg-white px-2 py-0.5 text-[11px] font-bold text-[#142B45] hover:bg-slate-100 transition cursor-pointer"
                              >
                                <Plus className="h-3 w-3 text-[#3659C9]" />
                                <span>+ Sub-Q</span>
                              </button>
                            )}
                          </div>
                        </div>
                      </td>
                    </tr>
                  )}

                  {subList.map((sq) => {
                    const isBeingEdited = activeEditingId === sq.id;

                    return (
                      <tr
                        key={sq.id}
                        className={`break-inside-avoid transition-colors ${
                          isBeingEdited ? 'bg-blue-50/70 ring-2 ring-[#3659C9] z-10 relative' : ''
                        }`}
                      >
                        <td className="border border-black py-2 px-2 text-center font-bold align-middle">
                          {sq.subLabel}
                        </td>
                        <td className="border border-black py-2 px-3 text-left align-middle leading-relaxed">
                          <div>{sq.questionText}</div>
                          <SubQuestionRichContent sq={sq} />
                        </td>
                        <td className="border border-black py-2 px-2 text-center font-bold align-middle font-mono">
                          {String(sq.marks).padStart(2, '0')}
                        </td>
                        <td
                          className="border border-black py-2 px-2 text-center font-semibold align-middle font-sans"
                          title={sq.bloomLevel}
                        >
                          {getShortBllCode(sq.bloomLevel)}
                        </td>
                        <td className="border border-black py-2 px-2 text-center font-semibold align-middle font-mono">
                          {sq.courseOutcome || '-'}
                        </td>
                        {showPO && (
                          <td className="border border-black py-2 px-2 text-center font-semibold align-middle font-mono">
                            {sq.programOutcome || '-'}
                          </td>
                        )}
                        {editable && (
                          <td className="border border-black py-1.5 px-2 text-center align-middle font-sans print:hidden">
                            <div className="flex items-center justify-center gap-1">
                              <button
                                type="button"
                                onClick={() => onEditSubQuestion?.(sq)}
                                title="Edit this question statement, marks and mapping"
                                className={`inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-bold transition cursor-pointer ${
                                  isBeingEdited
                                    ? 'bg-[#3659C9] text-white shadow-xs'
                                    : 'border border-slate-300 bg-white text-[#142B45] hover:bg-slate-100 hover:border-[#3659C9]'
                                }`}
                              >
                                <Edit3 className="h-3 w-3" />
                                <span>Edit</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => onSwapQuestion?.(sq)}
                                title="Swap this question with another subquestion"
                                className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2 py-1 text-[11px] font-bold text-[#142B45] hover:bg-slate-100 hover:border-[#268F83] transition cursor-pointer"
                              >
                                <ArrowLeftRight className="h-3 w-3 text-[#268F83]" />
                                <span>Swap</span>
                              </button>
                              {onDeleteSubQuestion && (
                                <button
                                  type="button"
                                  onClick={() => onDeleteSubQuestion(sq.id)}
                                  title="Delete this sub-question and rebalance remaining marks to 20/20"
                                  className="inline-flex items-center gap-1 rounded-lg border border-red-200 bg-red-50/70 px-2 py-1 text-[11px] font-bold text-red-700 hover:bg-red-100 hover:border-red-300 transition cursor-pointer"
                                >
                                  <Trash2 className="h-3 w-3 text-red-600" />
                                  <span>Delete</span>
                                </button>
                              )}
                            </div>
                          </td>
                        )}
                      </tr>
                    );
                  })}
                </React.Fragment>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
};
