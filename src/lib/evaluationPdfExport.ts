import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import { StudentScriptEvaluation, EvaluationSession } from '../types/evaluation';
import { getDepartmentName } from './departments';

const BEC_LOGO_SRC = '/assets/bec_logo_clean.png';

async function getLogoBase64(): Promise<string | null> {
  if (typeof window === 'undefined') return null;
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.src = BEC_LOGO_SRC;
    img.onload = () => {
      try {
        const canvas = document.createElement('canvas');
        canvas.width = img.width;
        canvas.height = img.height;
        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.drawImage(img, 0, 0);
          resolve(canvas.toDataURL('image/png'));
          return;
        }
      } catch {
        // Fallback
      }
      resolve(null);
    };
    img.onerror = () => resolve(null);
  });
}

/**
 * Generates an official Evaluation Scorecard PDF for a student
 */
export async function generateStudentEvaluationPdf(
  evaluation: StudentScriptEvaluation,
  session?: EvaluationSession
): Promise<void> {
  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
  });

  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  let y = 14;

  // Header background banner
  doc.setFillColor(20, 43, 69); // Navy #142B45
  doc.rect(10, 10, pageWidth - 20, 26, 'F');

  // Try drawing BEC logo
  try {
    const logoData = await getLogoBase64();
    if (logoData) {
      doc.addImage(logoData, 'PNG', 13, 12, 22, 22);
    }
  } catch (e) {
    // Ignore logo error
  }

  // Header texts
  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(13);
  doc.text('BASAVESHWAR ENGINEERING COLLEGE (AUTONOMOUS)', 39, y + 4);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.text('BAGALKOTE - 587102, KARNATAKA | OFFICE OF THE CONTROLLER OF EXAMINATIONS', 39, y + 9);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.setTextColor(230, 240, 255);
  doc.text('OFFICIAL ANSWER SCRIPT EVALUATION & MARKS VERIFICATION REPORT', 39, y + 15);

  y = 42;

  // Student & Examination metadata box
  doc.setDrawColor(200, 210, 225);
  doc.setFillColor(248, 250, 252);
  doc.roundedRect(10, y, pageWidth - 20, 32, 2, 2, 'FD');

  doc.setTextColor(20, 43, 69);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);

  // Left column: Student Details
  doc.text(`Student Name:`, 14, y + 6);
  doc.setFont('helvetica', 'normal');
  doc.text(`${evaluation.studentName || 'N/A'}`, 42, y + 6);

  doc.setFont('helvetica', 'bold');
  doc.text(`University USN:`, 14, y + 13);
  doc.setFont('helvetica', 'normal');
  doc.text(`${evaluation.studentUsn || 'N/A'}`, 42, y + 13);

  doc.setFont('helvetica', 'bold');
  doc.text(`Department:`, 14, y + 20);
  doc.setFont('helvetica', 'normal');
  doc.text(`${getDepartmentName(evaluation.department) || evaluation.department || 'N/A'}`, 42, y + 20);

  doc.setFont('helvetica', 'bold');
  doc.text(`Semester / Sec:`, 14, y + 27);
  doc.setFont('helvetica', 'normal');
  doc.text(`Semester ${evaluation.semester || 1} (Sec: ${evaluation.section || 'A'})`, 42, y + 27);

  // Right column: Subject & Exam Details
  const rightColX = 115;
  doc.setFont('helvetica', 'bold');
  doc.text(`Subject Code:`, rightColX, y + 6);
  doc.setFont('helvetica', 'normal');
  doc.text(`${evaluation.subjectCode || 'N/A'}`, rightColX + 28, y + 6);

  doc.setFont('helvetica', 'bold');
  doc.text(`Course Title:`, rightColX, y + 13);
  doc.setFont('helvetica', 'normal');
  const subjNameTrunc = (evaluation.subjectName || '').length > 32 
    ? `${evaluation.subjectName.slice(0, 32)}...` 
    : (evaluation.subjectName || 'N/A');
  doc.text(`${subjNameTrunc}`, rightColX + 28, y + 13);

  doc.setFont('helvetica', 'bold');
  doc.text(`Examination:`, rightColX, y + 20);
  doc.setFont('helvetica', 'normal');
  doc.text(`${evaluation.examType || 'Examination'} (${evaluation.academicYear || '2025-26'})`, rightColX + 28, y + 20);

  doc.setFont('helvetica', 'bold');
  doc.text(`Status:`, rightColX, y + 27);
  const statusColor = evaluation.status === 'Approved' ? [38, 143, 131] : [194, 65, 12];
  doc.setTextColor(statusColor[0], statusColor[1], statusColor[2]);
  doc.text(`${evaluation.status.toUpperCase()}`, rightColX + 28, y + 27);

  y += 38;

  // Score summary pill
  const isBestOf = Boolean(evaluation.bestOfRuleSummary?.isApplied);
  const pillHeight = isBestOf ? 18 : 14;
  doc.setFillColor(evaluation.status === 'Approved' ? 240 : 254, evaluation.status === 'Approved' ? 253 : 243, evaluation.status === 'Approved' ? 250 : 235);
  doc.setDrawColor(evaluation.status === 'Approved' ? 38 : 234, evaluation.status === 'Approved' ? 143 : 88, evaluation.status === 'Approved' ? 131 : 12);
  doc.roundedRect(10, y, pageWidth - 20, pillHeight, 2, 2, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.setTextColor(20, 43, 69);
  doc.text(`TOTAL MARKS AWARDED:`, 14, y + 8);

  doc.setFontSize(12);
  doc.setTextColor(54, 89, 201);
  doc.text(`${evaluation.totalMarksObtained} / ${evaluation.totalMaxMarks}`, 72, y + 8);

  doc.setFontSize(10);
  doc.setTextColor(20, 43, 69);
  doc.text(`PERCENTAGE:`, 115, y + 8);

  doc.setFontSize(12);
  doc.setTextColor(38, 143, 131);
  doc.text(`${evaluation.percentage}%`, 146, y + 8);

  if (isBestOf && evaluation.bestOfRuleSummary) {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.5);
    doc.setTextColor(67, 56, 202);
    doc.text(
      `CIE RULE: BEST 2 OF 3 CONSIDERED | Counted: ${evaluation.bestOfRuleSummary.countedQuestions.join(' & ')} | Excluded: ${evaluation.bestOfRuleSummary.excludedQuestions.join(', ') || 'None'}`,
      14,
      y + 14.5
    );
  }

  y += pillHeight + 6;

  // Question-Wise Evaluation Table
  const tableRows = (evaluation.questionEvaluations || []).map((q) => {
    let typeAndDetails = q.questionType;
    if (q.diagramEvaluation?.detected) {
      typeAndDetails += ` (Diagram: ${q.diagramEvaluation.labelScore || 'Verified'})`;
    }
    if (q.flaggedForManualReview) {
      typeAndDetails += ' [Manual Review]';
    }

    const cleanFeedback = q.feedback || 'Evaluated against question paper and reference scheme.';
    return [
      `Q${q.questionNo}`,
      typeAndDetails,
      `${q.maxMarks}`,
      `${q.awardedMarks}`,
      cleanFeedback,
    ];
  });

  autoTable(doc, {
    startY: y,
    head: [['Question', 'Type & Assessment', 'Max', 'Awarded', 'Evaluation Feedback & Step Marks']],
    body: tableRows,
    theme: 'grid',
    headStyles: {
      fillColor: [20, 43, 69],
      textColor: [255, 255, 255],
      fontSize: 8.5,
      fontStyle: 'bold',
      halign: 'center',
    },
    bodyStyles: {
      fontSize: 7.8,
      textColor: [32, 44, 60],
      lineColor: [229, 234, 240],
    },
    columnStyles: {
      0: { cellWidth: 18, halign: 'center', fontStyle: 'bold' },
      1: { cellWidth: 36, fontStyle: 'bold' },
      2: { cellWidth: 14, halign: 'center', fontStyle: 'bold' },
      3: { cellWidth: 16, halign: 'center', fontStyle: 'bold', textColor: [54, 89, 201] },
      4: { cellWidth: 'auto' },
    },
    margin: { left: 10, right: 10 },
  });

  // Calculate final Y after table
  const finalY = (doc as any).lastAutoTable.finalY + 8;

  // Strengths & Improvement Suggestions Box
  if (finalY < pageHeight - 50) {
    doc.setFillColor(248, 250, 252);
    doc.setDrawColor(220, 226, 235);
    doc.roundedRect(10, finalY, pageWidth - 20, 24, 2, 2, 'FD');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8);
    doc.setTextColor(20, 43, 69);
    doc.text('Key Strengths:', 14, finalY + 5.5);

    doc.setFont('helvetica', 'normal');
    const strengthsText = (evaluation.strengths || ['Good adherence to question structure']).join('; ');
    doc.text(doc.splitTextToSize(strengthsText, pageWidth - 32), 14, finalY + 10);

    doc.setFont('helvetica', 'bold');
    doc.text('Recommended Improvements:', 14, finalY + 16.5);

    doc.setFont('helvetica', 'normal');
    const improvementText = (evaluation.improvementSuggestions || ['Focus on step-by-step numerical calculations and complete diagram labels']).join('; ');
    doc.text(doc.splitTextToSize(improvementText, pageWidth - 32), 14, finalY + 21);
  }

  // Footer & Faculty Verification Seal
  const footerY = pageHeight - 20;
  doc.setDrawColor(200, 210, 225);
  doc.line(10, footerY - 4, pageWidth - 10, footerY - 4);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.5);
  doc.setTextColor(100, 115, 130);
  doc.text(`Generated on: ${new Date().toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })}`, 10, footerY + 1);
  doc.text(`Evaluation ID: ${evaluation.id.slice(0, 16)}`, 10, footerY + 5.5);

  // Verification stamp on right
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  doc.setTextColor(20, 43, 69);
  doc.text(evaluation.status === 'Approved' ? 'VERIFIED & APPROVED BY FACULTY' : 'PENDING FACULTY APPROVAL', pageWidth - 12, footerY + 1, { align: 'right' });
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.5);
  doc.text(evaluation.approvedBy || evaluation.facultyEmail || 'Faculty Evaluator', pageWidth - 12, footerY + 5.5, { align: 'right' });

  // Save PDF
  const filename = `${evaluation.studentUsn || 'student'}_${evaluation.subjectCode || 'evaluation'}_report.pdf`;
  doc.save(filename);
}

/**
 * Trigger print dialog with clean formatted A4 report layout without popup window blockers
 */
export function printStudentEvaluationReport(
  evaluation: Partial<StudentScriptEvaluation> & { studentUsn: string; studentName: string },
  session?: EvaluationSession | null
): void {
  const isEvaluated =
    evaluation.status === 'Approved' ||
    evaluation.status === 'Pending Faculty Verification' ||
    (evaluation.questionEvaluations && evaluation.questionEvaluations.length > 0);

  const deptName = getDepartmentName(evaluation.department || session?.department) || evaluation.department || session?.department || 'Department of AI & ML';
  const subCode = evaluation.subjectCode || session?.subjectCode || '';
  const subName = evaluation.subjectName || session?.subjectName || '';
  const examType = evaluation.examType || session?.examType || 'Continuous Internal Evaluation (CIE)';
  const academicYear = evaluation.academicYear || session?.academicYear || '2026-2027';
  const sem = evaluation.semester || session?.semester || 1;
  const sec = evaluation.section || 'A';
  const status = evaluation.status || 'Not Uploaded';

  // Best of 2 out of 3 calculations (strictly out of 40 max marks)
  const bestSummary = evaluation.bestOfRuleSummary;
  let countedStr = bestSummary?.countedQuestions?.join(' & ');
  let excludedStr = bestSummary?.excludedQuestions?.join(', ');
  let totalObtained = evaluation.totalMarksObtained ?? 0;
  const totalMax = 40; // Final marks strictly out of 40

  if ((!countedStr || !excludedStr) && evaluation.questionEvaluations && evaluation.questionEvaluations.length > 0) {
    const qTotals: Record<number, number> = { 1: 0, 2: 0, 3: 0 };
    evaluation.questionEvaluations.forEach((q) => {
      const match = String(q.questionNo).match(/(\d+)/);
      const num = match ? parseInt(match[1], 10) : 0;
      if (num >= 1 && num <= 3) {
        qTotals[num] = (qTotals[num] || 0) + (Number(q.awardedMarks) || 0);
      }
    });
    const sorted = [1, 2, 3].sort((a, b) => qTotals[b] - qTotals[a]);
    countedStr = `Q${sorted[0]} (${qTotals[sorted[0]]}/20) & Q${sorted[1]} (${qTotals[sorted[1]]}/20)`;
    excludedStr = `Q${sorted[2]} (${qTotals[sorted[2]]}/20)`;
    if (totalObtained === 0 || totalObtained > 40) {
      totalObtained = qTotals[sorted[0]] + qTotals[sorted[1]];
    }
  }
  if (!countedStr) countedStr = 'Q1 & Q2';
  if (!excludedStr) excludedStr = 'Q3';
  const percentage = evaluation.percentage ?? (totalMax > 0 ? Number(((totalObtained / totalMax) * 100).toFixed(1)) : 0);

  const rowsHtml = isEvaluated && evaluation.questionEvaluations && evaluation.questionEvaluations.length > 0
    ? evaluation.questionEvaluations
        .map(
          (q) => `
      <tr>
        <td style="font-weight: bold; text-align: center; padding: 6px 8px; border: 1px solid #CBD5E1;">Q${q.questionNo}</td>
        <td style="font-size: 11px; padding: 6px 8px; border: 1px solid #CBD5E1;">
          <span style="display:inline-block; padding: 2px 6px; border-radius: 4px; background: #EEF2F6; font-weight: bold; font-size: 10px;">${q.questionType || 'THEORY'}</span>
          ${q.diagramEvaluation?.detected ? '<br/><span style="color: #268F83; font-size: 10px;">✓ Diagram Verified</span>' : ''}
          ${q.flaggedForManualReview ? '<br/><span style="color: #D97706; font-size: 10px;">⚠ Manual Review</span>' : ''}
        </td>
        <td style="text-align: center; font-weight: bold; padding: 6px 8px; border: 1px solid #CBD5E1;">${q.maxMarks}</td>
        <td style="text-align: center; font-weight: bold; color: #3659C9; font-size: 12px; padding: 6px 8px; border: 1px solid #CBD5E1;">${q.awardedMarks}</td>
        <td style="font-size: 11px; line-height: 1.4; padding: 6px 8px; border: 1px solid #CBD5E1;">${q.feedback || 'Evaluated against reference marking rubric.'}</td>
      </tr>
    `
        )
        .join('')
    : '';

  const html = `
    <!DOCTYPE html>
    <html>
      <head>
        <meta charset="utf-8" />
        <title>Evaluation Report - ${evaluation.studentUsn}</title>
        <style>
          @page {
            size: A4 portrait;
            margin: 12mm 10mm;
          }
          * { box-sizing: border-box; }
          body {
            font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Arial, sans-serif;
            color: #142B45;
            background: #ffffff;
            margin: 0;
            padding: 8px;
            font-size: 11px;
            line-height: 1.4;
          }
          .header {
            border-bottom: 2.5px solid #142B45;
            padding-bottom: 8px;
            margin-bottom: 12px;
            text-align: center;
          }
          .header h1 {
            margin: 0;
            font-size: 15px;
            font-weight: 800;
            letter-spacing: 0.5px;
            color: #142B45;
          }
          .header h2 {
            margin: 3px 0 0;
            font-size: 11px;
            font-weight: 700;
            color: #3659C9;
          }
          .header p {
            margin: 2px 0 0;
            font-size: 9px;
            color: #64748B;
          }
          .meta-grid {
            display: grid;
            grid-template-columns: 1fr 1fr;
            gap: 8px;
            background: #F8FAFC;
            border: 1px solid #E2E8F0;
            border-radius: 6px;
            padding: 10px 12px;
            margin-bottom: 12px;
            font-size: 11px;
          }
          .meta-grid p { margin: 2px 0; }
          .meta-grid strong { color: #142B45; }
          .status-badge {
            display: inline-block;
            padding: 2px 8px;
            border-radius: 4px;
            font-weight: bold;
            font-size: 10px;
          }
          .status-approved { background: #DCFCE7; color: #15803D; border: 1px solid #86EFAC; }
          .status-pending { background: #FEF3C7; color: #B45309; border: 1px solid #FCD34D; }
          .status-other { background: #F1F5F9; color: #475569; border: 1px solid #CBD5E1; }
          
          .score-banner {
            display: flex;
            align-items: center;
            justify-content: space-around;
            background: #F0FDF4;
            border: 1.5px solid #86EFAC;
            border-radius: 6px;
            padding: 10px 14px;
            margin-bottom: 12px;
            text-align: center;
          }
          .score-banner .val {
            display: block;
            font-size: 17px;
            font-weight: 800;
            color: #15803D;
            margin-top: 2px;
          }
          .score-banner .lbl {
            font-size: 9px;
            font-weight: 700;
            text-transform: uppercase;
            letter-spacing: 0.5px;
            color: #475569;
          }
          .cie-rule-note {
            background: #EEF2FF;
            border: 1px solid #C7D2FE;
            border-radius: 6px;
            padding: 8px 12px;
            margin-bottom: 12px;
            font-size: 10.5px;
            color: #3730A3;
          }
          table {
            width: 100%;
            border-collapse: collapse;
            font-size: 11px;
            margin-bottom: 12px;
          }
          th {
            background: #142B45;
            color: #ffffff;
            padding: 6px 8px;
            text-align: left;
            font-size: 10px;
            font-weight: 700;
            border: 1px solid #142B45;
          }
          tr:nth-child(even) { background: #F8FAFC; }
          .remarks-box {
            background: #F8FAFC;
            border: 1px solid #E2E8F0;
            border-radius: 6px;
            padding: 8px 12px;
            margin-bottom: 12px;
            font-size: 10.5px;
          }
          .remarks-box strong { color: #142B45; display: block; margin-bottom: 3px; }
          .not-evaluated-notice {
            background: #FFFBEB;
            border: 1.5px dashed #F59E0B;
            border-radius: 6px;
            padding: 18px;
            text-align: center;
            color: #92400E;
            margin-bottom: 14px;
            font-size: 11.5px;
          }
          .footer {
            margin-top: 24px;
            padding-top: 10px;
            border-top: 1px solid #CBD5E1;
            display: flex;
            justify-content: space-between;
            font-size: 9.5px;
            color: #64748B;
          }
          .signature-section {
            margin-top: 30px;
            display: flex;
            justify-content: space-between;
            padding: 0 10px;
          }
          .signature-block {
            text-align: center;
            width: 180px;
          }
          .signature-line {
            border-top: 1px solid #142B45;
            margin-top: 40px;
            padding-top: 4px;
            font-weight: bold;
            font-size: 10px;
            color: #142B45;
          }
          @media print {
            body { padding: 0; }
            .no-print { display: none !important; }
          }
        </style>
      </head>
      <body>
        <div class="header">
          <h1>BASAVESHWAR ENGINEERING COLLEGE (AUTONOMOUS), BAGALKOTE</h1>
          <h2>OFFICIAL ANSWER SCRIPT EVALUATION & MARKS VERIFICATION REPORT</h2>
          <p>Office of the Controller of Examinations · Autonomous Institution Affiliated to VTU Belagavi</p>
        </div>

        <div class="meta-grid">
          <div>
            <p><strong>Student Name:</strong> ${evaluation.studentName}</p>
            <p><strong>University Seat No (USN):</strong> <span style="font-family: monospace; font-weight: bold;">${evaluation.studentUsn}</span></p>
            <p><strong>Department:</strong> ${deptName}</p>
            <p><strong>Semester / Section:</strong> Semester ${sem} (Sec: ${sec})</p>
          </div>
          <div>
            <p><strong>Course / Subject:</strong> ${subCode} - ${subName}</p>
            <p><strong>Examination:</strong> ${examType} (${academicYear})</p>
            <p><strong>Evaluation Status:</strong> 
              <span class="status-badge ${status === 'Approved' ? 'status-approved' : status === 'Pending Faculty Verification' ? 'status-pending' : 'status-other'}">
                ${status === 'Approved' ? '✓ Approved' : status}
              </span>
            </p>
            ${evaluation.approvedAt ? `<p><strong>Approved On:</strong> ${new Date(evaluation.approvedAt).toLocaleDateString()} by ${evaluation.approvedBy || 'Faculty'}</p>` : ''}
          </div>
        </div>

        ${isEvaluated ? `
          <div class="score-banner">
            <div>
              <span class="lbl">Final Marks (Best 2 of 3)</span>
              <span class="val">${totalObtained} / ${totalMax}</span>
            </div>
            <div style="border-left: 1px solid #CBD5E1; height: 32px;"></div>
            <div>
              <span class="lbl">Percentage</span>
              <span class="val">${percentage}%</span>
            </div>
            <div style="border-left: 1px solid #CBD5E1; height: 32px;"></div>
            <div>
              <span class="lbl">Academic Grade</span>
              <span class="val">${percentage >= 80 ? 'Distinction' : percentage >= 60 ? 'First Class' : percentage >= 40 ? 'Pass' : 'Remedial Required'}</span>
            </div>
          </div>

          <div class="cie-rule-note">
            <strong>CIE Evaluation Rule (Best 2 out of 3 Full Questions):</strong>
            All three full questions (Q1, Q2, Q3) were evaluated. The two highest-scoring full questions are counted (<strong>${countedStr}</strong>) totaling <strong>${totalObtained}/${totalMax} marks</strong>. The lowest-scoring question (<strong>${excludedStr}</strong>) is excluded from the final sum.
          </div>

          <table>
            <thead>
              <tr>
                <th style="width: 50px; text-align: center;">Q. No</th>
                <th style="width: 100px;">Type & Checks</th>
                <th style="width: 45px; text-align: center;">Max</th>
                <th style="width: 55px; text-align: center;">Awarded</th>
                <th>Detailed Rubric & AI Examiner Evaluation</th>
              </tr>
            </thead>
            <tbody>
              ${rowsHtml}
            </tbody>
          </table>

          ${evaluation.facultyNotes || evaluation.overallSummary ? `
            <div class="remarks-box">
              <strong>Examiner Overall Remarks & Recommendations:</strong>
              <p style="margin: 0; color: #334155;">${evaluation.facultyNotes || evaluation.overallSummary}</p>
            </div>
          ` : ''}
        ` : `
          <div class="not-evaluated-notice">
            <h3 style="margin: 0 0 6px 0; font-size: 13px;">Answer Script Not Yet Evaluated</h3>
            <p style="margin: 0;">This student's answer script is currently <strong>${status}</strong>. Question-wise marks and final scoring (out of 40) will appear here once the handwritten script is processed through AI evaluation and approved by the faculty examiner.</p>
          </div>
        `}

        <div class="signature-section">
          <div class="signature-block">
            <div class="signature-line">Faculty Examiner</div>
            <span style="font-size: 9px; color: #64748B;">${evaluation.approvedBy || evaluation.facultyEmail || 'Evaluator Signature'}</span>
          </div>
          <div class="signature-block">
            <div class="signature-line">Head of Department (HOD)</div>
            <span style="font-size: 9px; color: #64748B;">Department of AI & ML</span>
          </div>
          <div class="signature-block">
            <div class="signature-line">Controller of Examinations</div>
            <span style="font-size: 9px; color: #64748B;">BEC (Autonomous), Bagalkote</span>
          </div>
        </div>

        <div class="footer">
          <div>Report Generated: ${new Date().toLocaleString()} · System Reference: ${evaluation.id ? evaluation.id.slice(0, 16) : 'OFFICIAL'}</div>
          <div>EduGenix AI Assessment Engine · Basaveshwar Engineering College</div>
        </div>
      </body>
    </html>
  `;

  // Hidden iframe print execution to avoid popup blocker issues
  const iframeId = '__edugenix_print_iframe__';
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

  const doc = iframe.contentWindow?.document || iframe.contentDocument;
  if (!doc) {
    console.error('Cannot access print document iframe');
    return;
  }

  doc.open();
  doc.write(html);
  doc.close();

  setTimeout(() => {
    try {
      iframe.contentWindow?.focus();
      iframe.contentWindow?.print();
    } catch (err) {
      console.error('Error triggering print on iframe:', err);
    }
  }, 250);
}
