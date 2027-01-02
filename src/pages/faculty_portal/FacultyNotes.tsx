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
  FileCode2, 
  Plus, 
  ExternalLink, 
  Trash2, 
  CheckCircle2, 
  AlertCircle, 
  Loader2, 
  X 
} from 'lucide-react';
import { uploadAcademicDocument, openOrDownloadDocument } from '../../lib/documentStorage';

export default function FacultyNotes() {
  const { user, facultyProfile, adminProfile } = useAuth();
  const effectiveFacultyUid = facultyProfile?.uid || user?.uid || '';

  const [assignedSubjects, setAssignedSubjects] = useState<any[]>([]);
  const [notes, setNotes] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);

  // Modal State
  const [showModal, setShowModal] = useState(false);
  const [selectedSubjectCode, setSelectedSubjectCode] = useState('');
  const [title, setTitle] = useState('');
  const [unitNumber, setUnitNumber] = useState('Unit 1');
  const [description, setDescription] = useState('');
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

    const unsubNotes = onSnapshot(collection(db, 'subject_notes'), (snap) => {
      const allNotes = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
      setNotes(
        allNotes.filter((n) =>
          isRecordOwnedByFaculty(n, currentAssignedCodes, user.uid, facultyProfile, adminProfile)
        )
      );
    });

    return () => {
      unsubSub();
      unsubNotes();
    };
  }, [user, facultyProfile, adminProfile]);

  const handleOpenUpload = () => {
    setError(null);
    setSuccess(null);
    setSelectedSubjectCode(assignedSubjects[0]?.code || '');
    setTitle('');
    setUnitNumber('Unit 1');
    setDescription('');
    setSelectedFile(null);
    setUploadProgress(0);
    if (fileInputRef.current) fileInputRef.current.value = '';
    setShowModal(true);
  };

  const handleUploadNotes = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !selectedSubjectCode || !title.trim() || !selectedFile) {
      setError('Subject, note title, and document file are required.');
      return;
    }

    setUploading(true);
    setUploadProgress(0);
    setError(null);
    setSuccess(null);

    const subjectObj = assignedSubjects.find(s => s.code === selectedSubjectCode);
    if (!subjectObj) {
      setError('Selected subject is not in your assigned subjects roster.');
      setUploading(false);
      return;
    }

    try {
      const res = await uploadAcademicDocument(
        selectedFile,
        'subject_notes',
        selectedSubjectCode,
        user.uid,
        (p) => setUploadProgress(p)
      );

      if (!res.success) {
        setError(res.error || 'Failed to upload study notes file.');
        setUploading(false);
        return;
      }

      const newDocRef = doc(collection(db, 'subject_notes'));
      await setDoc(newDocRef, {
        id: newDocRef.id,
        subjectCode: selectedSubjectCode,
        subjectName: subjectObj.name,
        department: subjectObj.department || facultyProfile?.department,
        semester: subjectObj.semester || 1,
        facultyUid: effectiveFacultyUid,
        facultyName: facultyProfile?.fullName || 'Faculty Member',
        title: title.trim(),
        unitNumber,
        description: description.trim(),
        fileUrl: res.url,
        fileName: res.fileName,
        fileSize: res.fileSize,
        createdAt: serverTimestamp(),
      });

      setSuccess(`Study notes "${title.trim()}" published for ${selectedSubjectCode}!`);
      setShowModal(false);
      setSelectedFile(null);
    } catch (err: any) {
      console.error('Notes upload error:', err);
      setError(`Failed to save notes: ${err.message}`);
    } finally {
      setUploading(false);
      setUploadProgress(0);
    }
  };

  const handleDeleteNotes = async (noteItem: any) => {
    try {
      await deleteDoc(doc(db, 'subject_notes', noteItem.id));
      setSuccess(`Removed notes "${noteItem.title}".`);
    } catch (err: any) {
      setError(`Failed to delete notes record: ${err.message}`);
    }
  };

  const handleDownloadNotes = async (noteItem: any) => {
    try {
      await openOrDownloadDocument(noteItem.fileUrl, noteItem.fileName);
    } catch (err: any) {
      setError(err.message || 'Could not open study notes document.');
    }
  };

  return (
    <div className="space-y-6">
      
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-extrabold text-[#14243A]">
            Subject Notes & Courseware
          </h1>
          <p className="text-xs text-[#667085] mt-1">
            Upload study notes, lecture slides, and course materials for students in your assigned subjects.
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
          <span>Upload Subject Notes</span>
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

      {/* Roster / Uploaded Notes */}
      {loading ? (
        <div className="py-16 text-center text-xs font-bold text-[#14243A]">
          Loading subject notes...
        </div>
      ) : notes.length === 0 ? (
        <div className="rounded-3xl border border-slate-200/90 bg-white p-12 text-center shadow-xs space-y-3">
          <FileCode2 className="mx-auto h-12 w-12 text-slate-300" />
          <h3 className="font-display text-base font-bold text-[#14243A]">No Subject Notes Uploaded Yet</h3>
          <p className="text-xs text-[#667085] max-w-md mx-auto leading-relaxed">
            {assignedSubjects.length === 0
              ? 'You have no subjects assigned by HOD yet. Notes can be uploaded once subjects are allocated.'
              : 'Click "Upload Subject Notes" above to share lecture slides, PPTs, or PDF study notes with students.'}
          </p>
        </div>
      ) : (
        <div className="rounded-3xl border border-slate-200/90 bg-white overflow-hidden shadow-xs">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-extrabold uppercase tracking-wider text-[#667085]">
                  <th className="py-3 px-4">Subject</th>
                  <th className="py-3 px-4">Unit / Module</th>
                  <th className="py-3 px-4">Note Title</th>
                  <th className="py-3 px-4">Document File</th>
                  <th className="py-3 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs text-[#14243A]">
                {notes.map((noteItem) => (
                  <tr key={noteItem.id} className="hover:bg-slate-50 transition">
                    <td className="py-3.5 px-4 font-mono font-bold">{noteItem.subjectCode}</td>
                    <td className="py-3.5 px-4 font-semibold text-[#14243A]">{noteItem.unitNumber || 'General'}</td>
                    <td className="py-3.5 px-4 font-bold">{noteItem.title}</td>
                    <td className="py-3.5 px-4 text-[#635BDB] font-medium truncate max-w-xs">{noteItem.fileName}</td>
                    <td className="py-3.5 px-4 text-right space-x-2">
                      <button
                        type="button"
                        onClick={() => handleDownloadNotes(noteItem)}
                        className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-bold text-[#14243A] hover:bg-slate-50"
                      >
                        <ExternalLink className="h-3.5 w-3.5 text-[#36A89A]" />
                        <span>Preview / Download</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => handleDeleteNotes(noteItem)}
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
              <h3 className="font-display text-base font-bold text-[#14243A]">Upload Subject Notes</h3>
              <button onClick={() => setShowModal(false)} className="rounded-lg p-1 text-slate-400 hover:bg-slate-100">
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handleUploadNotes} className="space-y-4 text-xs">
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
                <label className="block font-bold text-[#14243A] mb-1">Unit / Module</label>
                <select
                  value={unitNumber}
                  onChange={(e) => setUnitNumber(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 p-2.5"
                >
                  <option value="Unit 1">Unit 1 / Module 1</option>
                  <option value="Unit 2">Unit 2 / Module 2</option>
                  <option value="Unit 3">Unit 3 / Module 3</option>
                  <option value="Unit 4">Unit 4 / Module 4</option>
                  <option value="Unit 5">Unit 5 / Module 5</option>
                  <option value="General Material">General Reference Material</option>
                </select>
              </div>

              <div>
                <label className="block font-bold text-[#14243A] mb-1">Note Title</label>
                <input
                  type="text"
                  required
                  placeholder="e.g. Unit 1: Introduction to Supervised Learning & Perceptrons"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 p-2.5 font-bold text-[#14243A]"
                />
              </div>

              <div>
                <label className="block font-bold text-[#14243A] mb-1">Description / Summary</label>
                <textarea
                  rows={2}
                  placeholder="Brief summary of topics covered in this lecture note..."
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 p-2.5"
                />
              </div>

              <div>
                <label className="block font-bold text-[#14243A] mb-1">
                  Document File <span className="font-normal text-[#667085]">(PDF, PPT, Word)</span>
                </label>
                <input
                  ref={fileInputRef}
                  type="file"
                  required
                  accept=".pdf,.ppt,.pptx,.doc,.docx"
                  onChange={(e) => setSelectedFile(e.target.files?.[0] || null)}
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 p-2 text-xs text-[#14243A]"
                />
              </div>

              {uploading && (
                <div className="space-y-1.5 py-1">
                  <div className="flex justify-between text-[11px] font-bold text-[#14243A]">
                    <span>Uploading study notes...</span>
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
                    <span>Upload Notes</span>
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
