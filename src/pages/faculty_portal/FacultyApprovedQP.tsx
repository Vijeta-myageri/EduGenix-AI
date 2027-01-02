import { useState, useEffect, useMemo } from 'react';
import {
  useAuth,
  isSubjectAssignedToFaculty,
  isRecordOwnedByFaculty,
} from '../../context/AuthContext';
import { collection, onSnapshot } from 'firebase/firestore';
import { db } from '../../lib/firebase';
import {
  CheckCircle2,
  Eye,
  X,
  ShieldCheck,
  Download,
} from 'lucide-react';
import {
  PaperSetName,
  QuestionPaperSetData,
  SubQuestionItem,
  DEFAULT_EXAM_PATTERNS,
  ExamTypeKey,
  normalizeBloomLabel,
} from '../../lib/qpPatterns';
import {
  exportSingleSetToPdf,
  QuestionPaperMetadata,
} from '../../lib/qpPdfExport';
import { OfficialQuestionPaperView } from '../../components/qp/OfficialQuestionPaperView';

function hydrateSetsFromApprovedPaper(paper: any): QuestionPaperSetData[] {
  if (Array.isArray(paper.sets) && paper.sets.length > 0) {
    return paper.sets;
  }
  const rawQuestions: any[] = Array.isArray(paper.questions) ? paper.questions : [];
  const subQuestions: SubQuestionItem[] = rawQuestions.map((q, idx) => {
    const unitNum = Number(q.unitNumber || q.moduleNo || 1);
    const qNo = Number(q.questionNo || Math.floor(idx / 2) + 1);
    const subLabel = String(q.subLabel || q.questionNumber || `${qNo}${idx % 2 === 0 ? 'a' : 'b'}`);
    return {
      id: q.id || `legacy_${idx}`,
      questionNo: qNo,
      subLabel,
      unitNumber: unitNum,
      unitDividerTitle: q.unitDividerTitle || `UNIT-${unitNum}`,
      questionText: String(q.questionText || ''),
      marks: Number(q.marks || 0),
      difficulty: q.difficulty || 'Medium',
      bloomLevel: normalizeBloomLabel(q.bloomLevel),
      courseOutcome: q.courseOutcome || `CO${unitNum}`,
      programOutcome: q.programOutcome || '',
    };
  });

  return [
    {
      setName: (paper.activeSetName as PaperSetName) || 'Set A',
      subQuestions,
    },
  ];
}

export default function FacultyApprovedQP() {
  const { user, facultyProfile, adminProfile } = useAuth();

  const [approvedPapers, setApprovedPapers] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedPaper, setSelectedPaper] = useState<any | null>(null);
  const [activeSetTab, setActiveSetTab] = useState<PaperSetName>('Set A');

  useEffect(() => {
    if (!user) return;

    let currentAssignedCodes: string[] = [];

    const unsubSub = onSnapshot(collection(db, 'subjects'), (snap) => {
      const matched = snap.docs
        .map((d) => ({ id: d.id, ...d.data() }))
        .filter((sub) => isSubjectAssignedToFaculty(sub, user.uid, facultyProfile, adminProfile));
      currentAssignedCodes = matched
        .map((s: any) => String(s.code || '').trim().toUpperCase())
        .filter(Boolean);
    });

    const unsub = onSnapshot(
      collection(db, 'question_papers'),
      (snapshot) => {
        const list = snapshot.docs
          .map((d) => ({ id: d.id, ...d.data() }))
          .filter(
            (p: any) =>
              p.status === 'APPROVED' &&
              isRecordOwnedByFaculty(p, currentAssignedCodes, user.uid, facultyProfile, adminProfile)
          );
        setApprovedPapers(list);
        setLoading(false);
      },
      (err) => {
        console.error('Error fetching approved question papers:', err);
        setLoading(false);
      }
    );

    return () => {
      unsubSub();
      unsub();
    };
  }, [user, facultyProfile, adminProfile]);

  const selectedSets = useMemo(
    () => (selectedPaper ? hydrateSetsFromApprovedPaper(selectedPaper) : []),
    [selectedPaper]
  );

  const activeSet = useMemo(
    () =>
      selectedSets.find((s) => s.setName === activeSetTab) || selectedSets[0] || null,
    [selectedSets, activeSetTab]
  );

  const selectedMeta: QuestionPaperMetadata | null = useMemo(() => {
    if (!selectedPaper) return null;
    const pat = DEFAULT_EXAM_PATTERNS[selectedPaper.examType as ExamTypeKey];
    const hasPO = selectedSets.some((s) =>
      s.subQuestions.some((sq) => Boolean(sq.programOutcome))
    );
    return {
      subjectCode: selectedPaper.subjectCode || '',
      subjectName: selectedPaper.subjectName || selectedPaper.subjectTitle || '',
      department: selectedPaper.department || facultyProfile?.department || '',
      semester: selectedPaper.semester || '',
      course: selectedPaper.course || 'B.E.',
      division: selectedPaper.division || 'A',
      examType: selectedPaper.examType || '',
      examTitle: selectedPaper.examTitle || pat?.examTitle || selectedPaper.examType || '',
      maxMarks: Number(selectedPaper.maxMarks || pat?.maxMarks || 40),
      durationText:
        selectedPaper.durationText ||
        (selectedPaper.durationMins ? `${selectedPaper.durationMins} Mins` : '1.5 Hours (90 Mins)'),
      examDate: selectedPaper.examDate || '',
      academicYear: selectedPaper.academicYear || '',
      facultyName: selectedPaper.facultyName || facultyProfile?.fullName || '',
      instructionText:
        selectedPaper.instructionText ||
        pat?.instructionText ||
        'Answer any TWO full questions out of Q1, Q2, and Q3.',
      includePOColumn: hasPO,
    };
  }, [selectedPaper, selectedSets, facultyProfile]);

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-extrabold text-[#202C3C]">
            Approved Question Papers
          </h1>
          <p className="text-xs text-[#697586] mt-1">
            Question papers that have been formally reviewed and approved by your Head of Department.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <span className="rounded-full bg-emerald-50 px-3 py-1 text-xs font-bold text-emerald-800 border border-emerald-200 flex items-center gap-1.5">
            <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
            <span>{approvedPapers.length} Approved Papers</span>
          </span>
        </div>
      </div>

      {/* Roster / Approved List */}
      {loading ? (
        <div className="py-16 text-center text-xs font-bold text-[#202C3C]">
          Loading approved question papers...
        </div>
      ) : approvedPapers.length === 0 ? (
        <div className="rounded-3xl border border-[#E5EAF0] bg-white p-12 text-center shadow-xs space-y-3">
          <ShieldCheck className="mx-auto h-12 w-12 text-slate-300" />
          <h3 className="font-display text-base font-bold text-[#202C3C]">
            No Approved Papers Yet
          </h3>
          <p className="text-xs text-[#697586] max-w-md mx-auto leading-relaxed">
            There are currently no HOD-approved examination papers associated with your account. When your HOD approves a submitted paper, it will appear here with official verification timestamps.
          </p>
        </div>
      ) : (
        <div className="rounded-3xl border border-[#E5EAF0] bg-white overflow-hidden shadow-xs">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[#E5EAF0] bg-[#F5F7FA] text-[11px] font-extrabold uppercase tracking-wider text-[#697586]">
                  <th className="py-3 px-4">Subject</th>
                  <th className="py-3 px-4">Exam Type</th>
                  <th className="py-3 px-4">Max Marks</th>
                  <th className="py-3 px-4">Approval Timestamp</th>
                  <th className="py-3 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E5EAF0] text-xs text-[#202C3C]">
                {approvedPapers.map((paper) => (
                  <tr key={paper.id} className="hover:bg-slate-50 transition">
                    <td className="py-3.5 px-4 font-bold">
                      <div>
                        <span className="font-mono text-xs text-[#3659C9] bg-[#F5F7FA] px-2 py-0.5 rounded border border-[#E5EAF0] mr-2">
                          {paper.subjectCode}
                        </span>
                        <span>{paper.subjectName}</span>
                      </div>
                    </td>
                    <td className="py-3.5 px-4 font-semibold text-[#202C3C]">
                      {paper.examType}
                    </td>
                    <td className="py-3.5 px-4 font-mono">{paper.maxMarks} Marks</td>
                    <td className="py-3.5 px-4 text-[11px] font-mono text-[#697586]">
                      {paper.approvedAt?.seconds
                        ? new Date(paper.approvedAt.seconds * 1000).toLocaleString()
                        : 'Approved by HOD'}
                    </td>
                    <td className="py-3.5 px-4 text-right">
                      <button
                        onClick={() => {
                          setSelectedPaper(paper);
                          setActiveSetTab('Set A');
                        }}
                        className="inline-flex items-center gap-1 rounded-xl border border-[#E5EAF0] bg-white px-3 py-1.5 text-xs font-bold text-[#202C3C] hover:bg-slate-50 cursor-pointer"
                      >
                        <Eye className="h-3.5 w-3.5 text-[#268F83]" />
                        <span>View Official Paper</span>
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Official A4 View Modal */}
      {selectedPaper && selectedMeta && activeSet && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-xs">
          <div className="w-full max-w-4xl max-h-[92vh] overflow-y-auto rounded-3xl border border-[#E5EAF0] bg-[#F5F7FA] p-5 sm:p-6 shadow-2xl space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-white p-4 rounded-2xl border border-[#E5EAF0]">
              <div className="flex items-center gap-2">
                <ShieldCheck className="h-5 w-5 text-emerald-600" />
                {selectedSets.map((s) => (
                  <button
                    key={s.setName}
                    type="button"
                    onClick={() => setActiveSetTab(s.setName)}
                    className={`rounded-xl px-3.5 py-1.5 text-xs font-extrabold transition cursor-pointer ${
                      activeSet.setName === s.setName
                        ? 'bg-[#142B45] text-white shadow-xs'
                        : 'bg-slate-100 text-[#202C3C] hover:bg-slate-200'
                    }`}
                  >
                    {s.setName}
                  </button>
                ))}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  onClick={() =>
                    exportSingleSetToPdf(
                      selectedMeta,
                      activeSet,
                      DEFAULT_EXAM_PATTERNS[selectedPaper.examType as ExamTypeKey]
                    )
                  }
                  className="inline-flex items-center gap-1.5 rounded-xl border border-[#E5EAF0] bg-white px-3 py-1.5 text-xs font-bold text-[#202C3C] hover:bg-slate-50 cursor-pointer"
                >
                  <Download className="h-3.5 w-3.5 text-[#3659C9]" />
                  <span>Download PDF</span>
                </button>

                <button
                  onClick={() => setSelectedPaper(null)}
                  className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 cursor-pointer"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>
            </div>

            <OfficialQuestionPaperView
              meta={selectedMeta}
              set={activeSet}
              pattern={DEFAULT_EXAM_PATTERNS[selectedPaper.examType as ExamTypeKey]}
            />
          </div>
        </div>
      )}
    </div>
  );
}
