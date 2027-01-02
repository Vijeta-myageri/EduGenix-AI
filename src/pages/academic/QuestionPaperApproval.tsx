import { useState, useEffect } from 'react';
import { 
  FileText, 
  CheckCircle2, 
  XCircle, 
  Clock, 
  Eye, 
  AlertCircle,
  Building,
  User,
  Calendar,
  Search,
  MessageSquare,
  Sparkles,
  Check,
  X
} from 'lucide-react';
import { 
  collection, 
  query, 
  where, 
  getDocs, 
  doc, 
  updateDoc, 
  addDoc, 
  serverTimestamp 
} from 'firebase/firestore';
import { db } from '../../lib/firebase';
import { useAuth } from '../../context/AuthContext';
import { getDepartmentName } from '../../lib/departments';

export default function QuestionPaperApproval() {
  const { adminProfile, isSuperAdmin } = useAuth();
  const department = adminProfile?.department;

  const [papers, setPapers] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [filterStatus, setFilterStatus] = useState<'PENDING_HOD_APPROVAL' | 'APPROVED' | 'REJECTED'>('PENDING_HOD_APPROVAL');
  const [searchQuery, setSearchQuery] = useState('');
  
  // Modal for paper details & decision
  const [selectedPaper, setSelectedPaper] = useState<any | null>(null);
  const [hodRemarks, setHodRemarks] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [message, setMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const fetchPapers = async () => {
    setLoading(true);
    try {
      let q;
      if (department && !isSuperAdmin) {
        q = query(
          collection(db, 'question_papers'),
          where('department', '==', department),
          where('status', '==', filterStatus)
        );
      } else {
        q = query(
          collection(db, 'question_papers'),
          where('status', '==', filterStatus)
        );
      }

      const snap = await getDocs(q);
      const list = snap.docs.map(d => ({ id: d.id, ...d.data() }));
      setPapers(list);
    } catch (err) {
      console.error('Error fetching question papers:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchPapers();
  }, [filterStatus, department, isSuperAdmin]);

  const handleDecision = async (paperId: string, facultyUid: string, decision: 'APPROVED' | 'REJECTED') => {
    if (decision === 'REJECTED' && !hodRemarks.trim()) {
      setMessage({ type: 'error', text: 'Please provide feedback remarks for rejecting or requesting revision.' });
      return;
    }

    setSubmitting(true);
    setMessage(null);

    try {
      const paperRef = doc(db, 'question_papers', paperId);
      const updateData: any = {
        status: decision,
        updatedAt: serverTimestamp(),
        hodRemarks: hodRemarks.trim() || (decision === 'APPROVED' ? 'Approved by HOD' : 'Revision required')
      };

      if (decision === 'APPROVED') {
        updateData.approvedAt = serverTimestamp();
        updateData.approvedBy = adminProfile?.fullName || 'HOD';
      }

      await updateDoc(paperRef, updateData);

      // Send notification to faculty
      await addDoc(collection(db, 'notifications'), {
        recipientUid: facultyUid,
        title: `Question Paper ${decision === 'APPROVED' ? 'Approved' : 'Returned for Revision'}`,
        message: decision === 'APPROVED'
          ? `Your question paper for ${selectedPaper?.subjectCode} (${selectedPaper?.examType}) has been approved by HOD.`
          : `Your question paper for ${selectedPaper?.subjectCode} was returned with remarks: ${hodRemarks}`,
        isRead: false,
        createdAt: serverTimestamp(),
        type: 'QP_DECISION'
      });

      setMessage({
        type: 'success',
        text: `Question paper successfully ${decision === 'APPROVED' ? 'approved' : 'rejected/returned'}!`
      });

      setSelectedPaper(null);
      setHodRemarks('');
      fetchPapers();
    } catch (err) {
      console.error('Error recording decision:', err);
      setMessage({ type: 'error', text: 'Failed to record decision. Please try again.' });
    } finally {
      setSubmitting(false);
    }
  };

  const filteredPapers = papers.filter(p => {
    const q = searchQuery.toLowerCase();
    return (
      (p.subjectCode && p.subjectCode.toLowerCase().includes(q)) ||
      (p.subjectTitle && p.subjectTitle.toLowerCase().includes(q)) ||
      (p.facultyName && p.facultyName.toLowerCase().includes(q))
    );
  });

  return (
    <div className="space-y-6">
      
      {/* Top Banner */}
      <div className="rounded-3xl border border-slate-200/90 bg-white p-6 sm:p-8 shadow-xs">
        <div className="flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
          <div>
            <div className="inline-flex items-center gap-2 rounded-full border border-[#D5B779]/40 bg-[#14243A] px-3.5 py-1 text-xs font-bold text-[#D5B779] shadow-2xs mb-2">
              <Sparkles className="h-3.5 w-3.5 text-[#36A89A]" />
              <span>HOD Exam Moderation Portal</span>
            </div>
            <h1 className="font-display text-2xl sm:text-3xl font-extrabold text-[#14243A]">
              Question Paper Approvals
            </h1>
            <p className="mt-1 text-xs sm:text-sm text-[#667085]">
              Review, audit, and approve faculty-generated question papers for VTU compliance and Bloom's Taxonomy standards.
            </p>
          </div>

          <div className="flex items-center gap-2 rounded-2xl bg-slate-100 p-1 border border-slate-200">
            <button
              onClick={() => setFilterStatus('PENDING_HOD_APPROVAL')}
              className={`rounded-xl px-3.5 py-2 text-xs font-bold transition ${
                filterStatus === 'PENDING_HOD_APPROVAL'
                  ? 'bg-[#14243A] text-white shadow-2xs'
                  : 'text-[#667085] hover:text-[#14243A]'
              }`}
            >
              Pending Approval
            </button>
            <button
              onClick={() => setFilterStatus('APPROVED')}
              className={`rounded-xl px-3.5 py-2 text-xs font-bold transition ${
                filterStatus === 'APPROVED'
                  ? 'bg-emerald-600 text-white shadow-2xs'
                  : 'text-[#667085] hover:text-[#14243A]'
              }`}
            >
              Approved
            </button>
            <button
              onClick={() => setFilterStatus('REJECTED')}
              className={`rounded-xl px-3.5 py-2 text-xs font-bold transition ${
                filterStatus === 'REJECTED'
                  ? 'bg-rose-600 text-white shadow-2xs'
                  : 'text-[#667085] hover:text-[#14243A]'
              }`}
            >
              Revision Required
            </button>
          </div>
        </div>
      </div>

      {message && (
        <div className={`p-4 rounded-2xl text-xs font-bold flex items-center gap-2 ${
          message.type === 'success' ? 'bg-emerald-50 text-emerald-800 border border-emerald-200' : 'bg-rose-50 text-rose-800 border border-rose-200'
        }`}>
          {message.type === 'success' ? <CheckCircle2 className="h-4 w-4" /> : <AlertCircle className="h-4 w-4" />}
          <span>{message.text}</span>
        </div>
      )}

      {/* Search Bar */}
      <div className="flex items-center gap-3 rounded-2xl border border-slate-200/90 bg-white px-4 py-3 shadow-2xs">
        <Search className="h-4 w-4 text-slate-400" />
        <input
          type="text"
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          placeholder="Filter by subject code, title, or faculty name..."
          className="w-full bg-transparent text-xs text-[#14243A] placeholder-slate-400 focus:outline-hidden"
        />
      </div>

      {/* List / Table */}
      {loading ? (
        <div className="py-12 text-center">
          <div className="mx-auto h-8 w-8 animate-spin rounded-full border-3 border-[#635BDB] border-t-transparent" />
          <p className="mt-2 text-xs font-bold text-[#667085]">Fetching question papers...</p>
        </div>
      ) : filteredPapers.length === 0 ? (
        <div className="rounded-3xl border border-slate-200/90 bg-white p-12 text-center">
          <FileText className="mx-auto h-10 w-10 text-slate-300" />
          <h3 className="mt-3 font-display text-sm font-bold text-[#14243A]">No Question Papers Found</h3>
          <p className="mt-1 text-xs text-[#667085]">
            There are currently no question papers matching the status: <strong className="uppercase">{filterStatus.replace(/_/g, ' ')}</strong>
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {filteredPapers.map((paper) => (
            <div 
              key={paper.id} 
              className="rounded-3xl border border-slate-200/90 bg-white p-5 shadow-xs hover:shadow-md transition flex flex-col justify-between"
            >
              <div>
                <div className="flex items-center justify-between gap-2 border-b border-slate-100 pb-3">
                  <span className="font-mono text-xs font-extrabold text-[#635BDB] bg-[#635BDB]/10 px-2.5 py-1 rounded-lg">
                    {paper.subjectCode}
                  </span>
                  <span className={`px-2.5 py-0.5 rounded-full text-[10px] font-bold ${
                    paper.status === 'APPROVED' 
                      ? 'bg-emerald-100 text-emerald-800' 
                      : paper.status === 'REJECTED'
                      ? 'bg-rose-100 text-rose-800'
                      : 'bg-amber-100 text-amber-800'
                  }`}>
                    {paper.status.replace(/_/g, ' ')}
                  </span>
                </div>

                <div className="mt-3 space-y-2">
                  <h3 className="font-display text-sm font-extrabold text-[#14243A] line-clamp-1">
                    {paper.subjectTitle || 'Subject Question Paper'}
                  </h3>

                  <div className="space-y-1 text-xs text-[#667085]">
                    <p className="flex items-center gap-1.5">
                      <User className="h-3.5 w-3.5 text-slate-400" />
                      <span>Submitted by: <strong className="text-[#14243A]">{paper.facultyName}</strong></span>
                    </p>
                    <p className="flex items-center gap-1.5">
                      <Building className="h-3.5 w-3.5 text-slate-400" />
                      <span>Exam: <strong className="text-[#14243A]">{paper.examType}</strong> ({paper.totalMarks} Marks)</span>
                    </p>
                    <p className="flex items-center gap-1.5">
                      <Clock className="h-3.5 w-3.5 text-slate-400" />
                      <span>Duration: {paper.durationMinutes} mins</span>
                    </p>
                  </div>
                </div>
              </div>

              <div className="mt-5 border-t border-slate-100 pt-3 flex items-center justify-between">
                <span className="text-[11px] text-slate-400">
                  {paper.updatedAt?.seconds ? new Date(paper.updatedAt.seconds * 1000).toLocaleDateString() : 'Recent'}
                </span>

                <button
                  onClick={() => setSelectedPaper(paper)}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-[#14243A] px-3.5 py-1.5 text-xs font-bold text-white hover:bg-[#1f334f] transition"
                >
                  <Eye className="h-3.5 w-3.5 text-[#D5B779]" />
                  <span>Review Paper</span>
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Review Modal */}
      {selectedPaper && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-xs p-4 overflow-y-auto">
          <div className="w-full max-w-3xl rounded-3xl bg-white p-6 sm:p-8 shadow-2xl border border-slate-200 max-h-[90vh] overflow-y-auto space-y-6">
            
            <div className="flex items-start justify-between border-b border-slate-200 pb-4">
              <div>
                <span className="font-mono text-xs font-bold text-[#635BDB]">{selectedPaper.subjectCode}</span>
                <h2 className="font-display text-xl font-extrabold text-[#14243A]">
                  {selectedPaper.subjectTitle}
                </h2>
                <p className="text-xs text-[#667085] mt-1">
                  Faculty: <strong>{selectedPaper.facultyName}</strong> · Exam: <strong>{selectedPaper.examType}</strong> · Total Marks: <strong>{selectedPaper.totalMarks}</strong>
                </p>
              </div>
              <button
                onClick={() => setSelectedPaper(null)}
                className="rounded-xl p-2 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {/* Paper Preview Content */}
            <div className="space-y-4 bg-slate-50 p-6 rounded-2xl border border-slate-200/80">
              <div className="text-center border-b border-slate-300 pb-4">
                <h3 className="font-display font-extrabold text-sm text-[#14243A]">BASAVESHWAR ENGINEERING COLLEGE, BAGALKOT</h3>
                <p className="text-xs text-[#667085]">Department of {getDepartmentName(selectedPaper.department)}</p>
                <p className="text-xs font-bold text-[#635BDB] mt-1">{selectedPaper.examType?.toUpperCase()} QUESTION PAPER</p>
              </div>

              {selectedPaper.sections && selectedPaper.sections.map((section: any, idx: number) => (
                <div key={idx} className="space-y-3">
                  <h4 className="font-display text-xs font-extrabold uppercase tracking-wider text-[#14243A] border-b border-slate-200 pb-1">
                    {section.title}
                  </h4>
                  <div className="space-y-2">
                    {section.questions && section.questions.map((q: any, qIdx: number) => (
                      <div key={qIdx} className="bg-white p-3 rounded-xl border border-slate-200 text-xs text-[#14243A] space-y-1">
                        <div className="flex justify-between font-bold">
                          <span>Q{qIdx + 1}. {q.questionText}</span>
                          <span className="text-[#635BDB] shrink-0 font-mono">[{q.marks} Marks]</span>
                        </div>
                        <div className="flex gap-4 text-[10px] text-[#667085]">
                          <span>Bloom's Level: <strong className="text-[#14243A]">{q.bloomLevel || 'L2'}</strong></span>
                          <span>CO: <strong className="text-[#14243A]">{q.courseOutcome || 'CO1'}</strong></span>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>

            {/* Remarks Input */}
            <div className="space-y-2">
              <label className="block text-xs font-bold text-[#14243A]">
                HOD Moderation Remarks / Feedback
              </label>
              <textarea
                value={hodRemarks}
                onChange={(e) => setHodRemarks(e.target.value)}
                placeholder="Provide feedback or rationale for approval or revision request..."
                rows={3}
                className="w-full rounded-2xl border border-slate-200 p-3 text-xs text-[#14243A] placeholder-slate-400 focus:border-[#635BDB] focus:outline-hidden"
              />
            </div>

            {/* Decision Action Buttons */}
            <div className="flex items-center justify-end gap-3 border-t border-slate-200 pt-4">
              <button
                onClick={() => setSelectedPaper(null)}
                className="rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-xs font-bold text-[#667085] hover:bg-slate-50 transition"
              >
                Close
              </button>

              <button
                disabled={submitting}
                onClick={() => handleDecision(selectedPaper.id, selectedPaper.facultyUid, 'REJECTED')}
                className="inline-flex items-center gap-1.5 rounded-xl bg-rose-600 px-4 py-2.5 text-xs font-bold text-white shadow-xs hover:bg-rose-700 transition disabled:opacity-50"
              >
                <XCircle className="h-4 w-4" />
                <span>Return for Revision</span>
              </button>

              <button
                disabled={submitting}
                onClick={() => handleDecision(selectedPaper.id, selectedPaper.facultyUid, 'APPROVED')}
                className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2.5 text-xs font-bold text-white shadow-xs hover:bg-emerald-700 transition disabled:opacity-50"
              >
                <CheckCircle2 className="h-4 w-4" />
                <span>Approve Question Paper</span>
              </button>
            </div>

          </div>
        </div>
      )}

    </div>
  );
}
