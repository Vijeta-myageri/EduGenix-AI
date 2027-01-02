import { useState, useEffect, useRef } from 'react';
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
  serverTimestamp 
} from 'firebase/firestore';
import { db } from '../../lib/firebase';
import { 
  History, 
  Plus, 
  ExternalLink, 
  Trash2, 
  CheckCircle2, 
  AlertCircle, 
  Loader2, 
  X 
} from 'lucide-react';
import { uploadAcademicDocument, openOrDownloadDocument } from '../../lib/documentStorage';

export default function FacultyPreviousPapers() {
  const { user, facultyProfile, adminProfile } = useAuth();
  const effectiveFacultyUid = facultyProfile?.uid || user?.uid || '';

  const [assignedSubjects, setAssignedSubjects] = useState<any[]>([]);
  const [previousPapers, setPreviousPapers] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);

  // Upload Form State
  const [showModal, setShowModal] = useState(false);
  const [selectedSubjectCode, setSelectedSubjectCode] = useState('');
  const [academicYear, setAcademicYear] = useState('2023-24');
  const [examSession, setExamSession] = useState('Jan/Feb 2024 Semester End Exam');
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  
  const [uploading, setUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!user) return;

    let currentAssignedCodes: string[] = [];

    const unsubSub = onSnapshot(collection(db, 'subjects'), (snap) => {
      const allSubjects = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
      const matched = allSubjects.filter((sub) =>
        isSubjectAssignedToFaculty(sub, user.uid, facultyProfile, adminProfile)
      );
      currentAssignedCodes = matched
        .map((s: any) => String(s.code || '').trim().toUpperCase())
        .filter(Boolean);
      setAssignedSubjects(matched);
      setLoading(false);
    });

    const unsubPapers = onSnapshot(collection(db, 'previous_question_papers'), (snap) => {
      const allPapers = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
      setPreviousPapers(
        allPapers.filter((p) =>
          isRecordOwnedByFaculty(p, currentAssignedCodes, user.uid, facultyProfile, adminProfile)
        )
      );
    });

    return () => {
      unsubSub();
      unsubPapers();
    };
  }, [user, facultyProfile, adminProfile]);

  const handleOpenUpload = () => {
    setError(null);
    setSuccess(null);
    setSelectedSubjectCode(assignedSubjects[0]?.code || '');
    setAcademicYear('2023-24');
    setExamSession('Jan/Feb 2024 Semester End Exam');
    setSelectedFile(null);
    setUploadProgress(0);
    if (fileInputRef.current) fileInputRef.current.value = '';
    setShowModal(true);
  };

  const handleUploadPaper = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !selectedSubjectCode || !selectedFile) {
      setError('Please choose an assigned subject and select a question paper file.');
      return;
    }

    setUploading(true);
    setUploadProgress(0);
    setError(null);
    setSuccess(null);

    const subjectObj = assignedSubjects.find(s => s.code === selectedSubjectCode);
    if (!subjectObj) {
      setError('Subject not in your assigned subjects roster.');
      setUploading(false);
      return;
    }

    try {
      const res = await uploadAcademicDocument(
        selectedFile, 
        'previous_papers', 
        selectedSubjectCode, 
        user.uid,
        (p) => setUploadProgress(p)
      );

      if (!res.success) {
        setError(res.error || 'Failed to upload paper file.');
        setUploading(false);
        return;
      }

      const newDocRef = doc(collection(db, 'previous_question_papers'));
      await setDoc(newDocRef, {
        id: newDocRef.id,
        subjectCode: selectedSubjectCode,
        subjectName: subjectObj.name,
        department: subjectObj.department || facultyProfile?.department,
        facultyUid: effectiveFacultyUid,
        facultyName: facultyProfile?.fullName || 'Faculty Member',
        academicYear,
        examSession,
        fileUrl: res.url,
        fileName: res.fileName,
        fileSize: res.fileSize,
        uploadedAt: serverTimestamp(),
      });

      setSuccess(`Previous Question Paper for ${selectedSubjectCode} uploaded successfully!`);
      setShowModal(false);
      setSelectedFile(null);
    } catch (err: any) {
      console.error('Previous QP upload error:', err);
      setError(`Failed to save question paper: ${err.message}`);
    } finally {
      setUploading(false);
      setUploadProgress(0);
    }
  };

  const handleDeletePaper = async (paper: any) => {
    try {
      await deleteDoc(doc(db, 'previous_question_papers', paper.id));
      setSuccess(`Removed previous paper for ${paper.subjectCode}.`);
    } catch (err: any) {
      setError(`Failed to delete paper record: ${err.message}`);
    }
  };

  const handleDownload = async (paper: any) => {
    try {
      await openOrDownloadDocument(paper.fileUrl, paper.fileName);
    } catch (err: any) {
      setError(err.message || 'Could not open question paper document.');
    }
  };

  return (
    <div className="space-y-6">
      
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-extrabold text-[#14243A]">
            Previous Question Papers
          </h1>
          <p className="text-xs text-[#667085] mt-1">
            Upload genuine previous year VTU examination question papers for format reference & paper generation.
          </p>
        </div>

        <button
          disabled={assignedSubjects.length === 0}
          onClick={handleOpenUpload}
          className={`inline-flex items-center gap-2 rounded-xl px-4 py-2.5 text-xs font-bold text-white shadow-xs transition ${
            assignedSubjects.length > 0
              ? 'bg-[#14243A] hover:bg-[#1f334f]'
              : 'bg-slate-300 cursor-not-allowed'
          }`}
        >
          <Plus className="h-4 w-4 text-[#D5B779]" />
          <span>Upload Previous Paper</span>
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

      {/* Roster / Uploaded List */}
      {loading ? (
        <div className="py-16 text-center text-xs font-bold text-[#14243A]">
          Loading previous question papers...
        </div>
      ) : previousPapers.length === 0 ? (
        <div className="rounded-3xl border border-slate-200/90 bg-white p-12 text-center shadow-xs space-y-3">
          <History className="mx-auto h-12 w-12 text-slate-300" />
          <h3 className="font-display text-base font-bold text-[#14243A]">No Previous Papers Uploaded</h3>
          <p className="text-xs text-[#667085] max-w-md mx-auto leading-relaxed">
            {assignedSubjects.length === 0
              ? 'You have no subjects assigned by HOD yet. Previous papers can be uploaded once subjects are allocated.'
              : 'Click "Upload Previous Paper" above to upload PDF/Word examination papers for your assigned subjects.'}
          </p>
        </div>
      ) : (
        <div className="rounded-3xl border border-slate-200/90 bg-white overflow-hidden shadow-xs">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-extrabold uppercase tracking-wider text-[#667085]">
                  <th className="py-3 px-4">Subject Code</th>
                  <th className="py-3 px-4">Course Name</th>
                  <th className="py-3 px-4">Academic Year</th>
                  <th className="py-3 px-4">Exam Session</th>
                  <th className="py-3 px-4">Document File</th>
                  <th className="py-3 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs text-[#14243A]">
                {previousPapers.map((paper) => (
                  <tr key={paper.id} className="hover:bg-slate-50 transition">
                    <td className="py-3.5 px-4 font-mono font-bold">{paper.subjectCode}</td>
                    <td className="py-3.5 px-4 font-bold">{paper.subjectName}</td>
                    <td className="py-3.5 px-4 font-semibold text-[#14243A]">{paper.academicYear}</td>
                    <td className="py-3.5 px-4 text-[#667085]">{paper.examSession}</td>
                    <td className="py-3.5 px-4 text-[#635BDB] font-medium truncate max-w-xs">{paper.fileName}</td>
                    <td className="py-3.5 px-4 text-right space-x-2">
                      <button
                        type="button"
                        onClick={() => handleDownload(paper)}
                        className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-bold text-[#14243A] hover:bg-slate-50"
                      >
                        <ExternalLink className="h-3.5 w-3.5 text-[#36A89A]" />
                        <span>Preview / Download</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => handleDeletePaper(paper)}
                        className="inline-flex items-center gap-1 rounded-xl border border-red-200 bg-red-50 px-2.5 py-1.5 text-xs font-bold text-red-600 hover:bg-red-100"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        <span>Remove</span>
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Upload Modal */}
      {showModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-xs">
          <div className="w-full max-w-md rounded-3xl border border-slate-200 bg-white p-6 shadow-2xl space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="font-display text-base font-bold text-[#14243A]">Upload Previous Question Paper</h3>
              <button onClick={() => setShowModal(false)} className="rounded-lg p-1 text-slate-400 hover:bg-slate-100">
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handleUploadPaper} className="space-y-4 text-xs">
              <div>
                <label className="block font-bold text-[#14243A] mb-1">Assigned Subject</label>
                <select
                  required
                  value={selectedSubjectCode}
                  onChange={(e) => setSelectedSubjectCode(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 p-2.5 font-bold text-[#14243A]"
                >
                  {assignedSubjects.map((s) => (
                    <option key={s.id} value={s.code}>
                      {s.code} - {s.name} (Sem {s.semester})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block font-bold text-[#14243A] mb-1">Academic Year</label>
                <input
                  type="text"
                  required
                  placeholder="e.g. 2023-24"
                  value={academicYear}
                  onChange={(e) => setAcademicYear(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 p-2.5 font-bold"
                />
              </div>

              <div>
                <label className="block font-bold text-[#14243A] mb-1">Exam Session Details</label>
                <input
                  type="text"
                  required
                  placeholder="e.g. Jan/Feb 2024 Semester End Examination"
                  value={examSession}
                  onChange={(e) => setExamSession(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 p-2.5"
                />
              </div>

              <div>
                <label className="block font-bold text-[#14243A] mb-1">
                  Question Paper File <span className="font-normal text-[#667085]">(PDF, Word .doc/.docx)</span>
                </label>
                <input
                  ref={fileInputRef}
                  type="file"
                  required
                  accept=".pdf,.doc,.docx"
                  onChange={(e) => setSelectedFile(e.target.files?.[0] || null)}
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 p-2 text-xs text-[#14243A]"
                />
              </div>

              {uploading && (
                <div className="space-y-1.5 py-1">
                  <div className="flex justify-between text-[11px] font-bold text-[#14243A]">
                    <span>Uploading question paper...</span>
                    <span className="font-mono text-[#635BDB]">{uploadProgress}%</span>
                  </div>
                  <div className="h-2 w-full rounded-full bg-slate-100 overflow-hidden">
                    <div 
                      className="h-full bg-gradient-to-r from-[#14243A] via-[#635BDB] to-[#36A89A] transition-all duration-150"
                      style={{ width: `${uploadProgress}%` }}
                    />
                  </div>
                </div>
              )}

              <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setShowModal(false)}
                  className="rounded-xl border border-slate-200 px-4 py-2 font-bold text-[#667085]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={uploading}
                  className="inline-flex items-center gap-2 rounded-xl bg-[#14243A] px-4 py-2 font-bold text-white hover:bg-[#1f334f]"
                >
                  {uploading ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin text-[#D5B779]" />
                      <span>Uploading File...</span>
                    </>
                  ) : (
                    <span>Upload Paper</span>
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

    </div>
  );
}
