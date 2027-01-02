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
  ClipboardList, 
  Plus, 
  ExternalLink, 
  Trash2, 
  CheckCircle2, 
  AlertCircle, 
  Loader2, 
  Calendar,
  X 
} from 'lucide-react';
import { uploadAcademicDocument, openOrDownloadDocument } from '../../lib/documentStorage';

export default function FacultyAssignments() {
  const { user, facultyProfile, adminProfile } = useAuth();
  const effectiveFacultyUid = facultyProfile?.uid || user?.uid || '';

  const [assignedSubjects, setAssignedSubjects] = useState<any[]>([]);
  const [assignments, setAssignments] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);

  // Modal State
  const [showModal, setShowModal] = useState(false);
  const [selectedSubjectCode, setSelectedSubjectCode] = useState('');
  const [title, setTitle] = useState('');
  const [instructions, setInstructions] = useState('');
  const [dueDate, setDueDate] = useState('');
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

    const unsubAsgn = onSnapshot(collection(db, 'assignments'), (snap) => {
      const allAsgn = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
      setAssignments(
        allAsgn.filter((a) =>
          isRecordOwnedByFaculty(a, currentAssignedCodes, user.uid, facultyProfile, adminProfile)
        )
      );
    });

    return () => {
      unsubSub();
      unsubAsgn();
    };
  }, [user, facultyProfile, adminProfile]);

  const handleOpenCreate = () => {
    setError(null);
    setSuccess(null);
    setSelectedSubjectCode(assignedSubjects[0]?.code || '');
    setTitle('');
    setInstructions('');
    const nextWeek = new Date();
    nextWeek.setDate(nextWeek.getDate() + 7);
    setDueDate(nextWeek.toISOString().split('T')[0]);
    setSelectedFile(null);
    setUploadProgress(0);
    if (fileInputRef.current) fileInputRef.current.value = '';
    setShowModal(true);
  };

  const handlePublishAssignment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !selectedSubjectCode || !title.trim()) {
      setError('Subject code and assignment title are required.');
      return;
    }

    setUploading(true);
    setUploadProgress(0);
    setError(null);
    setSuccess(null);

    const subjectObj = assignedSubjects.find(s => s.code === selectedSubjectCode);
    if (!subjectObj) {
      setError('Selected subject is not in your assigned subjects list.');
      setUploading(false);
      return;
    }

    try {
      let attachmentUrl = '';
      let attachmentName = '';

      if (selectedFile) {
        const res = await uploadAcademicDocument(
          selectedFile,
          'assignments',
          selectedSubjectCode,
          user.uid,
          (p) => setUploadProgress(p)
        );
        if (!res.success) {
          setError(res.error || 'Failed to upload attachment document.');
          setUploading(false);
          return;
        }
        attachmentUrl = res.url;
        attachmentName = res.fileName;
      }

      const newDocRef = doc(collection(db, 'assignments'));
      await setDoc(newDocRef, {
        id: newDocRef.id,
        subjectCode: selectedSubjectCode,
        subjectName: subjectObj.name,
        department: subjectObj.department || facultyProfile?.department,
        semester: subjectObj.semester || 1,
        facultyUid: effectiveFacultyUid,
        facultyName: facultyProfile?.fullName || 'Faculty Member',
        title: title.trim(),
        instructions: instructions.trim(),
        dueDate,
        attachmentUrl,
        attachmentName,
        status: 'PUBLISHED',
        createdAt: serverTimestamp(),
      });

      setSuccess(`Assignment "${title.trim()}" published for ${selectedSubjectCode}!`);
      setShowModal(false);
      setSelectedFile(null);
    } catch (err: any) {
      console.error('Assignment publish error:', err);
      setError(`Failed to publish assignment: ${err.message}`);
    } finally {
      setUploading(false);
      setUploadProgress(0);
    }
  };

  const handleDeleteAssignment = async (asgn: any) => {
    try {
      await deleteDoc(doc(db, 'assignments', asgn.id));
      setSuccess(`Removed assignment "${asgn.title}".`);
    } catch (err: any) {
      setError(`Failed to delete assignment: ${err.message}`);
    }
  };

  const handleDownloadAttachment = async (asgn: any) => {
    try {
      await openOrDownloadDocument(asgn.attachmentUrl, asgn.attachmentName);
    } catch (err: any) {
      setError(err.message || 'Could not open assignment attachment.');
    }
  };

  return (
    <div className="space-y-6">
      
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-extrabold text-[#14243A]">
            Assignments Management
          </h1>
          <p className="text-xs text-[#667085] mt-1">
            Create and publish coursework assignments for enrolled students in your assigned subjects.
          </p>
        </div>

        <button
          disabled={assignedSubjects.length === 0}
          onClick={handleOpenCreate}
          className={`inline-flex items-center gap-2 rounded-xl px-4 py-2.5 text-xs font-bold text-white shadow-xs transition ${
            assignedSubjects.length > 0
              ? 'bg-[#14243A] hover:bg-[#1f334f]'
              : 'bg-slate-300 cursor-not-allowed'
          }`}
        >
          <Plus className="h-4 w-4 text-[#D5B779]" />
          <span>Publish New Assignment</span>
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

      {/* Roster / Published Assignments */}
      {loading ? (
        <div className="py-16 text-center text-xs font-bold text-[#14243A]">
          Loading published assignments...
        </div>
      ) : assignments.length === 0 ? (
        <div className="rounded-3xl border border-slate-200/90 bg-white p-12 text-center shadow-xs space-y-3">
          <ClipboardList className="mx-auto h-12 w-12 text-slate-300" />
          <h3 className="font-display text-base font-bold text-[#14243A]">No Assignments Published Yet</h3>
          <p className="text-xs text-[#667085] max-w-md mx-auto leading-relaxed">
            {assignedSubjects.length === 0
              ? 'You have no subjects assigned by HOD yet. Assignments can be published once subjects are allocated.'
              : 'Click "Publish New Assignment" above to create and publish coursework for your assigned subjects.'}
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {assignments.map((asgn) => (
            <div 
              key={asgn.id} 
              className="rounded-3xl border border-slate-200/90 bg-white p-6 shadow-xs flex flex-col justify-between space-y-4 hover:border-[#635BDB]/40 transition"
            >
              <div>
                <div className="flex items-start justify-between gap-3">
                  <span className="font-mono text-xs font-black uppercase text-[#14243A] bg-slate-100 px-2.5 py-1 rounded-lg border border-slate-200">
                    {asgn.subjectCode}
                  </span>
                  
                  <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-1 text-[10px] font-bold text-emerald-800 border border-emerald-200">
                    <CheckCircle2 className="h-3 w-3" />
                    <span>PUBLISHED</span>
                  </span>
                </div>

                <h3 className="font-display text-base font-extrabold text-[#14243A] mt-3">
                  {asgn.title}
                </h3>

                {asgn.instructions && (
                  <p className="text-xs text-[#667085] mt-1 line-clamp-2 leading-relaxed">
                    {asgn.instructions}
                  </p>
                )}

                <div className="mt-3 flex items-center gap-2 text-xs font-bold text-[#635BDB]">
                  <Calendar className="h-3.5 w-3.5" />
                  <span>Due Date: {asgn.dueDate || 'N/A'}</span>
                </div>
              </div>

              <div className="pt-4 border-t border-slate-100 flex items-center justify-between gap-2">
                {asgn.attachmentUrl ? (
                  <button
                    type="button"
                    onClick={() => handleDownloadAttachment(asgn)}
                    className="inline-flex items-center gap-1 text-xs font-bold text-[#36A89A] hover:underline"
                  >
                    <ExternalLink className="h-3.5 w-3.5" />
                    <span className="truncate max-w-[180px]">{asgn.attachmentName || 'Download Attachment'}</span>
                  </button>
                ) : (
                  <span className="text-xs text-slate-400 italic">No attachment file</span>
                )}

                <button
                  type="button"
                  onClick={() => handleDeleteAssignment(asgn)}
                  className="inline-flex items-center gap-1 rounded-xl border border-red-200 bg-red-50 px-2.5 py-1.5 text-xs font-bold text-red-600 hover:bg-red-100 transition"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  <span>Delete</span>
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Create Modal */}
      {showModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-xs">
          <div className="w-full max-w-lg rounded-3xl border border-slate-200 bg-white p-6 shadow-2xl space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="font-display text-base font-bold text-[#14243A]">Publish New Assignment</h3>
              <button onClick={() => setShowModal(false)} className="rounded-lg p-1 text-slate-400 hover:bg-slate-100">
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handlePublishAssignment} className="space-y-4 text-xs">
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
                <label className="block font-bold text-[#14243A] mb-1">Assignment Title</label>
                <input
                  type="text"
                  required
                  placeholder="e.g. Assignment 1: Neural Networks & Backpropagation"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 p-2.5 font-bold text-[#14243A]"
                />
              </div>

              <div>
                <label className="block font-bold text-[#14243A] mb-1">Instructions & Guidelines</label>
                <textarea
                  rows={3}
                  placeholder="Provide instructions for students regarding submission format and evaluation..."
                  value={instructions}
                  onChange={(e) => setInstructions(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 p-2.5 text-xs text-[#14243A]"
                />
              </div>

              <div>
                <label className="block font-bold text-[#14243A] mb-1">Submission Due Date</label>
                <input
                  type="date"
                  required
                  value={dueDate}
                  onChange={(e) => setDueDate(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 p-2.5 font-bold text-[#14243A]"
                />
              </div>

              <div>
                <label className="block font-bold text-[#14243A] mb-1">
                  Attached File <span className="font-normal text-[#667085]">(Optional PDF, Word doc)</span>
                </label>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".pdf,.doc,.docx"
                  onChange={(e) => setSelectedFile(e.target.files?.[0] || null)}
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 p-2 text-xs text-[#14243A]"
                />
              </div>

              {uploading && selectedFile && (
                <div className="space-y-1.5 py-1">
                  <div className="flex justify-between text-[11px] font-bold text-[#14243A]">
                    <span>Uploading attachment...</span>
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
                      <span>Publishing Assignment...</span>
                    </>
                  ) : (
                    <span>Publish Assignment</span>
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
