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
  updateDoc,
  deleteDoc,
  addDoc,
  serverTimestamp,
} from 'firebase/firestore';
import { db } from '../../lib/firebase';
import {
  FolderArchive,
  Send,
  Eye,
  Trash2,
  CheckCircle2,
  AlertCircle,
  Clock,
  X,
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
  exportAllSetsToPdf,
  QuestionPaperMetadata,
} from '../../lib/qpPdfExport';
import { OfficialQuestionPaperView } from '../../components/qp/OfficialQuestionPaperView';

function hydrateSetsFromSavedPaper(paper: any): QuestionPaperSetData[] {
  if (Array.isArray(paper.sets) && paper.sets.length > 0) {
    return paper.sets;
  }

  // Fallback for legacy single-set papers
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

export default function FacultySavedQP() {
  const { user, facultyProfile, adminProfile } = useAuth();

  const [questionPapers, setQuestionPapers] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedPaper, setSelectedPaper] = useState<any | null>(null);
  const [activeModalSetTab, setActiveModalSetTab] = useState<PaperSetName>('Set A');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const [processingId, setProcessingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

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
          .filter((p) =>
            isRecordOwnedByFaculty(p, currentAssignedCodes, user.uid, facultyProfile, adminProfile)
          );
        list.sort((a: any, b: any) => {
          const tA = a.savedAt?.seconds || a.updatedAt?.seconds || 0;
          const tB = b.savedAt?.seconds || b.updatedAt?.seconds || 0;
          return tB - tA;
        });
        setQuestionPapers(list);
        setLoading(false);
      },
      (err) => {
        console.error('Error fetching saved question papers:', err);
        setLoading(false);
      }
    );

    return () => {
      unsubSub();
      unsub();
    };
  }, [user, facultyProfile, adminProfile]);

  const handleSubmitForApproval = async (paper: any) => {
    setProcessingId(paper.id);
    setError(null);
    setSuccess(null);

    try {
      await updateDoc(doc(db, 'question_papers', paper.id), {
        status: 'PENDING_HOD_APPROVAL',
        submittedAt: serverTimestamp(),
      });

      await addDoc(collection(db, 'notifications'), {
        department: paper.department || facultyProfile?.department,
        recipientUid: `HOD_${paper.department || facultyProfile?.department}`,
        title: 'Question Paper Submitted for Approval',
        message: `${facultyProfile?.fullName} submitted a ${paper.examType} Question Paper for ${paper.subjectCode} - ${paper.subjectName}.`,
        isRead: false,
        createdAt: serverTimestamp(),
      });

      setSuccess(`Question paper for ${paper.subjectCode} submitted to HOD for approval!`);
    } catch (err: any) {
      setError(`Failed to submit paper: ${err.message}`);
    } finally {
      setProcessingId(null);
    }
  };

  const handleApprovePaperDirectly = async (paper: any) => {
    setProcessingId(paper.id);
    setError(null);
    setSuccess(null);

    try {
      await updateDoc(doc(db, 'question_papers', paper.id), {
        status: 'APPROVED',
        isApproved: true,
        approvedAt: serverTimestamp(),
      });
      setSuccess(`Question paper for ${paper.subjectCode} (${paper.examType}) approved successfully!`);
    } catch (err: any) {
      setError(`Failed to approve paper: ${err.message}`);
    } finally {
      setProcessingId(null);
    }
  };

  const handleDeletePaper = async (paper: any) => {
    try {
      await deleteDoc(doc(db, 'question_papers', paper.id));
      setConfirmDeleteId(null);
      if (selectedPaper?.id === paper.id) {
        setSelectedPaper(null);
      }
      setSuccess(`Question paper for ${paper.subjectCode} deleted.`);
    } catch (err: any) {
      setError(`Failed to delete paper: ${err.message}`);
    }
  };

  const selectedPaperSets = useMemo(
    () => (selectedPaper ? hydrateSetsFromSavedPaper(selectedPaper) : []),
    [selectedPaper]
  );

  const activeModalSet = useMemo(
    () =>
      selectedPaperSets.find((s) => s.setName === activeModalSetTab) ||
      selectedPaperSets[0] ||
      null,
    [selectedPaperSets, activeModalSetTab]
  );

  const selectedPaperMeta: QuestionPaperMetadata | null = useMemo(() => {
    if (!selectedPaper) return null;
    const pat = DEFAULT_EXAM_PATTERNS[selectedPaper.examType as ExamTypeKey];
    const hasPO = selectedPaperSets.some((s) =>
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
  }, [selectedPaper, selectedPaperSets, facultyProfile]);

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-extrabold text-[#202C3C]">
            My Saved Question Papers
          </h1>
          <p className="text-xs text-[#697586] mt-1">
            Review, download A4 PDFs, and manage your saved examination question papers (Set A, Set B, Set C).
          </p>
        </div>

        <div className="flex items-center gap-2">
          <span className="rounded-full bg-[#3659C9]/10 px-3 py-1 text-xs font-bold text-[#3659C9] border border-[#3659C9]/20">
            {questionPapers.length} Saved Papers
          </span>
        </div>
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

      {/* Roster Table */}
      {loading ? (
        <div className="py-16 text-center text-xs font-bold text-[#202C3C]">
          Loading saved question papers...
        </div>
      ) : questionPapers.length === 0 ? (
        <div className="rounded-3xl border border-[#E5EAF0] bg-white p-12 text-center shadow-xs space-y-3">
          <FolderArchive className="mx-auto h-12 w-12 text-slate-300" />
          <h3 className="font-display text-base font-bold text-[#202C3C]">
            No Question Papers Saved
          </h3>
          <p className="text-xs text-[#697586] max-w-md mx-auto leading-relaxed">
            You have not saved any question papers yet. Go to{' '}
            <strong className="text-[#202C3C]">Question Paper Generation</strong> to create your first exam paper.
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
                  <th className="py-3 px-4">Sets</th>
                  <th className="py-3 px-4">Max Marks</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E5EAF0] text-xs text-[#202C3C]">
                {questionPapers.map((paper) => {
                  const sets = hydrateSetsFromSavedPaper(paper);
                  const pat = DEFAULT_EXAM_PATTERNS[paper.examType as ExamTypeKey];
                  const metaForRow: QuestionPaperMetadata = {
                    subjectCode: paper.subjectCode || '',
                    subjectName: paper.subjectName || paper.subjectTitle || '',
                    department: paper.department || facultyProfile?.department || '',
                    semester: paper.semester || '',
                    examType: paper.examType || '',
                    examTitle: paper.examTitle || pat?.examTitle || paper.examType || '',
                    maxMarks: Number(paper.maxMarks || pat?.maxMarks || 40),
                    durationText:
                      paper.durationText ||
                      (paper.durationMins ? `${paper.durationMins} Mins` : ''),
                    examDate: paper.examDate || '',
                    academicYear: paper.academicYear || '',
                    facultyName: paper.facultyName || facultyProfile?.fullName || '',
                    instructionText:
                      paper.instructionText ||
                      pat?.instructionText ||
                      'Answer any TWO full questions out of Q1, Q2, and Q3.',
                    includePOColumn: sets.some((s) =>
                      s.subQuestions.some((sq) => Boolean(sq.programOutcome))
                    ),
                  };

                  return (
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
                      <td className="py-3.5 px-4">
                        <span className="font-mono text-[11px] font-bold text-[#202C3C] bg-slate-100 px-2 py-0.5 rounded">
                          {sets.map((s) => s.setName).join(', ')}
                        </span>
                      </td>
                      <td className="py-3.5 px-4 font-mono">{paper.maxMarks} Marks</td>
                      <td className="py-3.5 px-4">
                        {paper.status === 'APPROVED' ? (
                          <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-1 text-[10px] font-bold text-emerald-800 border border-emerald-200">
                            <CheckCircle2 className="h-3 w-3" />
                            <span>APPROVED</span>
                          </span>
                        ) : paper.status === 'PENDING_HOD_APPROVAL' ? (
                          <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2.5 py-1 text-[10px] font-bold text-amber-800 border border-amber-200">
                            <Clock className="h-3 w-3" />
                            <span>PENDING HOD APPROVAL</span>
                          </span>
                        ) : paper.status === 'REJECTED' ? (
                          <span className="inline-flex items-center gap-1 rounded-full bg-red-50 px-2.5 py-1 text-[10px] font-bold text-red-700 border border-red-200">
                            <X className="h-3 w-3" />
                            <span>REJECTED BY HOD</span>
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2.5 py-1 text-[10px] font-bold text-[#202C3C] border border-slate-200">
                            <span>SAVED</span>
                          </span>
                        )}
                      </td>
                      <td className="py-3.5 px-4 text-right space-x-1.5">
                        <button
                          onClick={() => {
                            setSelectedPaper(paper);
                            setActiveModalSetTab(sets[0]?.setName || 'Set A');
                          }}
                          className="inline-flex items-center gap-1 rounded-xl border border-[#E5EAF0] bg-white px-2.5 py-1.5 text-xs font-bold text-[#202C3C] hover:bg-slate-50 cursor-pointer"
                        >
                          <Eye className="h-3.5 w-3.5 text-[#268F83]" />
                          <span>View Paper</span>
                        </button>

                        <button
                          onClick={() =>
                            sets.length > 1
                              ? exportAllSetsToPdf(metaForRow, sets, pat)
                              : exportSingleSetToPdf(metaForRow, sets[0], pat)
                          }
                          className="inline-flex items-center gap-1 rounded-xl border border-[#E5EAF0] bg-white px-2.5 py-1.5 text-xs font-bold text-[#202C3C] hover:bg-slate-50 cursor-pointer"
                        >
                          <Download className="h-3.5 w-3.5 text-[#3659C9]" />
                          <span>PDF</span>
                        </button>

                        {paper.status === 'SAVED' && (
                          <>
                            <button
                              onClick={() => handleApprovePaperDirectly(paper)}
                              disabled={processingId === paper.id}
                              className="inline-flex items-center gap-1 rounded-xl bg-emerald-700 px-2.5 py-1.5 text-xs font-bold text-white hover:bg-emerald-800 transition shadow-2xs cursor-pointer"
                            >
                              <CheckCircle2 className="h-3.5 w-3.5 text-emerald-300" />
                              <span>Approve Paper</span>
                            </button>
                            <button
                              onClick={() => handleSubmitForApproval(paper)}
                              disabled={processingId === paper.id}
                              className="inline-flex items-center gap-1 rounded-xl bg-[#142B45] px-2.5 py-1.5 text-xs font-bold text-white hover:bg-[#1a3556] cursor-pointer"
                            >
                              <Send className="h-3.5 w-3.5 text-[#268F83]" />
                              <span>Submit to HOD</span>
                            </button>
                          </>
                        )}

                        {confirmDeleteId === paper.id ? (
                          <span className="inline-flex items-center gap-1">
                            <button
                              onClick={() => handleDeletePaper(paper)}
                              className="rounded-lg bg-red-600 px-2 py-1 text-[11px] font-bold text-white hover:bg-red-700 cursor-pointer"
                            >
                              Confirm
                            </button>
                            <button
                              onClick={() => setConfirmDeleteId(null)}
                              className="rounded-lg border border-[#E5EAF0] bg-white px-2 py-1 text-[11px] font-bold text-slate-600 cursor-pointer"
                            >
                              Cancel
                            </button>
                          </span>
                        ) : (
                          <button
                            onClick={() => setConfirmDeleteId(paper.id)}
                            className="inline-flex items-center gap-1 rounded-xl border border-red-200 bg-red-50 px-2.5 py-1.5 text-xs font-bold text-red-600 hover:bg-red-100 cursor-pointer"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                            <span>Delete</span>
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

      {/* Official Question Paper A4 Modal */}
      {selectedPaper && selectedPaperMeta && activeModalSet && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-xs">
          <div className="w-full max-w-4xl max-h-[92vh] overflow-y-auto rounded-3xl border border-[#E5EAF0] bg-[#F5F7FA] p-5 sm:p-6 shadow-2xl space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-white p-4 rounded-2xl border border-[#E5EAF0]">
              <div className="flex items-center gap-2">
                {selectedPaperSets.map((s) => (
                  <button
                    key={s.setName}
                    type="button"
                    onClick={() => setActiveModalSetTab(s.setName)}
                    className={`rounded-xl px-3.5 py-1.5 text-xs font-extrabold transition cursor-pointer ${
                      activeModalSet.setName === s.setName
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
                      selectedPaperMeta,
                      activeModalSet,
                      DEFAULT_EXAM_PATTERNS[selectedPaper.examType as ExamTypeKey]
                    )
                  }
                  className="inline-flex items-center gap-1.5 rounded-xl border border-[#E5EAF0] bg-white px-3 py-1.5 text-xs font-bold text-[#202C3C] hover:bg-slate-50 cursor-pointer"
                >
                  <Download className="h-3.5 w-3.5 text-[#3659C9]" />
                  <span>Download PDF ({activeModalSet.setName})</span>
                </button>

                {selectedPaperSets.length > 1 && (
                  <button
                    onClick={() =>
                      exportAllSetsToPdf(
                        selectedPaperMeta,
                        selectedPaperSets,
                        DEFAULT_EXAM_PATTERNS[selectedPaper.examType as ExamTypeKey]
                      )
                    }
                    className="inline-flex items-center gap-1.5 rounded-xl border border-[#E5EAF0] bg-white px-3 py-1.5 text-xs font-bold text-[#202C3C] hover:bg-slate-50 cursor-pointer"
                  >
                    <Download className="h-3.5 w-3.5 text-[#268F83]" />
                    <span>PDF (All Sets)</span>
                  </button>
                )}

                <button
                  onClick={() => setSelectedPaper(null)}
                  className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 cursor-pointer"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>
            </div>

            <OfficialQuestionPaperView
              meta={selectedPaperMeta}
              set={activeModalSet}
              pattern={DEFAULT_EXAM_PATTERNS[selectedPaper.examType as ExamTypeKey]}
            />
          </div>
        </div>
      )}
    </div>
  );
}
