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
  serverTimestamp,
} from 'firebase/firestore';
import { db } from '../../lib/firebase';
import {
  FileText,
  CheckCircle2,
  AlertCircle,
  Trash2,
  ExternalLink,
  Loader2,
  X,
  Plus,
  Settings2,
  Sparkles,
} from 'lucide-react';
import { uploadAcademicDocument, openOrDownloadDocument } from '../../lib/documentStorage';
import {
  SyllabusUnitItem,
  CourseOutcomeItem,
  ProgramOutcomeItem,
} from '../../lib/qpPatterns';
import {
  extractStructuredSyllabusFromSource,
  SyllabusExtractionDiagnostics,
} from '../../lib/syllabusParser';

export default function FacultySyllabus() {
  const { user, facultyProfile, adminProfile } = useAuth();
  const effectiveFacultyUid = facultyProfile?.uid || user?.uid || '';

  const [assignedSubjects, setAssignedSubjects] = useState<any[]>([]);
  const [syllabi, setSyllabi] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);

  // Upload Form State
  const [showModal, setShowModal] = useState(false);
  const [selectedSubjectCode, setSelectedSubjectCode] = useState('');
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [uploading, setUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  // Structured Units / CO / PO Configuration Modal State
  const [showStructureModal, setShowStructureModal] = useState(false);
  const [structSubjectCode, setStructSubjectCode] = useState('');
  const [unitsList, setUnitsList] = useState<SyllabusUnitItem[]>([
    { unitNumber: 1, title: '', hours: '', topics: '' },
    { unitNumber: 2, title: '', hours: '', topics: '' },
    { unitNumber: 3, title: '', hours: '', topics: '' },
    { unitNumber: 4, title: '', hours: '', topics: '' },
  ]);
  const [coList, setCoList] = useState<CourseOutcomeItem[]>([
    { code: 'CO1', description: '', mappedUnits: [] },
    { code: 'CO2', description: '', mappedUnits: [] },
    { code: 'CO3', description: '', mappedUnits: [] },
    { code: 'CO4', description: '', mappedUnits: [] },
  ]);
  const [poList, setPoList] = useState<ProgramOutcomeItem[]>([]);
  const [savingStructure, setSavingStructure] = useState(false);
  const [extractingText, setExtractingText] = useState(false);
  const [extractionDiagnostics, setExtractionDiagnostics] =
    useState<SyllabusExtractionDiagnostics | null>(null);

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

    const unsubSyl = onSnapshot(collection(db, 'syllabi'), (snap) => {
      const allSyl = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
      setSyllabi(
        allSyl.filter((s) =>
          isRecordOwnedByFaculty(s, currentAssignedCodes, user.uid, facultyProfile, adminProfile)
        )
      );
    });

    return () => {
      unsubSub();
      unsubSyl();
    };
  }, [user, facultyProfile, adminProfile]);

  const handleOpenUpload = () => {
    setError(null);
    setSuccess(null);
    setSelectedSubjectCode(assignedSubjects[0]?.code || '');
    setSelectedFile(null);
    setUploadProgress(0);
    if (fileInputRef.current) fileInputRef.current.value = '';
    setShowModal(true);
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      setSelectedFile(file);
    }
  };

  const handleUploadSyllabus = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !selectedSubjectCode || !selectedFile) {
      setError('Please choose an assigned subject and select a syllabus document.');
      return;
    }

    setUploading(true);
    setUploadProgress(0);
    setError(null);
    setSuccess(null);

    const subjectObj = assignedSubjects.find((s) => s.code === selectedSubjectCode);
    if (!subjectObj) {
      setError('Selected subject is not in your assigned subjects roster.');
      setUploading(false);
      return;
    }

    try {
      const res = await uploadAcademicDocument(
        selectedFile,
        'syllabi',
        selectedSubjectCode,
        user.uid,
        (progressPercent) => setUploadProgress(progressPercent)
      );

      if (!res.success) {
        setError(res.error || 'Failed to upload document file.');
        setUploading(false);
        return;
      }

      // Extract real units, teaching hours, topics, COs, and POs from the uploaded file
      let extractedUnits: SyllabusUnitItem[] = [];
      let extractedCOs: CourseOutcomeItem[] = [];
      let extractedPOs: ProgramOutcomeItem[] = [];
      let diagnostics: SyllabusExtractionDiagnostics | null = null;

      try {
        const parsed = await extractStructuredSyllabusFromSource({
          file: selectedFile,
          fileUrl: res.url,
          fileName: selectedFile.name,
          subjectCode: selectedSubjectCode,
          subjectName: subjectObj.name,
        });
        extractedUnits = parsed.units;
        extractedCOs = parsed.courseOutcomes;
        extractedPOs = parsed.programOutcomes;
        diagnostics = parsed.diagnostics;
      } catch {
        // Non-fatal if document has no machine-extractable text
      }

      const existingSyl = syllabi.find((s) => s.subjectCode === selectedSubjectCode);
      const docId = existingSyl?.id || `${selectedSubjectCode}_${effectiveFacultyUid}`;

      await setDoc(
        doc(db, 'syllabi', docId),
        {
          id: docId,
          subjectCode: selectedSubjectCode,
          subjectName: subjectObj.name,
          department: subjectObj.department || facultyProfile?.department,
          semester: subjectObj.semester || 1,
          facultyUid: effectiveFacultyUid,
          facultyName: facultyProfile?.fullName || 'Faculty Member',
          fileUrl: res.url,
          fileName: res.fileName,
          fileSize: res.fileSize,
          units:
            extractedUnits.length > 0
              ? extractedUnits
              : existingSyl?.units || [],
          courseOutcomes:
            extractedCOs.length > 0
              ? extractedCOs
              : existingSyl?.courseOutcomes || [],
          programOutcomes:
            extractedPOs.length > 0
              ? extractedPOs
              : existingSyl?.programOutcomes || [],
          uploadedAt: serverTimestamp(),
        },
        { merge: true }
      );

      setShowModal(false);
      setSelectedFile(null);

      // Show preview of all four units and COs for faculty review before saving
      setStructSubjectCode(selectedSubjectCode);
      setUnitsList(
        [1, 2, 3, 4].map((uNum) => {
          const found = extractedUnits.find((u) => Number(u.unitNumber) === uNum);
          return {
            unitNumber: uNum,
            title: found?.title || '',
            hours: found?.hours || '',
            topics: found?.topics || '',
          };
        })
      );
      setCoList(
        extractedCOs.length > 0
          ? extractedCOs
          : [
              { code: 'CO1', description: '', mappedUnits: [] },
              { code: 'CO2', description: '', mappedUnits: [] },
              { code: 'CO3', description: '', mappedUnits: [] },
              { code: 'CO4', description: '', mappedUnits: [] },
            ]
      );
      setPoList(extractedPOs);
      setExtractionDiagnostics(diagnostics);
      setShowStructureModal(true);
      setSuccess(
        `Syllabus for ${selectedSubjectCode} - ${subjectObj.name} uploaded. Please review the extracted units and Course Outcomes below and click Save Syllabus Configuration.`
      );
    } catch (err: any) {
      console.error('Syllabus upload error:', err);
      setError(`Failed to save syllabus: ${err.message}`);
    } finally {
      setUploading(false);
      setUploadProgress(0);
    }
  };

  const handleOpenConfigureStructure = (sylOrSubjectCode: string) => {
    setError(null);
    setSuccess(null);
    setExtractionDiagnostics(null);
    const code = sylOrSubjectCode || assignedSubjects[0]?.code || '';
    setStructSubjectCode(code);

    const existing = syllabi.find((s) => s.subjectCode === code);
    if (existing && Array.isArray(existing.units) && existing.units.length > 0) {
      const mergedUnits: SyllabusUnitItem[] = [1, 2, 3, 4].map((uNum) => {
        const found = existing.units.find((u: any) => Number(u.unitNumber) === uNum);
        return {
          unitNumber: uNum,
          title: found?.title || '',
          hours: found?.hours || '',
          topics: found?.topics || '',
        };
      });
      setUnitsList(mergedUnits);
    } else {
      setUnitsList([
        { unitNumber: 1, title: '', hours: '', topics: '' },
        { unitNumber: 2, title: '', hours: '', topics: '' },
        { unitNumber: 3, title: '', hours: '', topics: '' },
        { unitNumber: 4, title: '', hours: '', topics: '' },
      ]);
    }

    if (existing && Array.isArray(existing.courseOutcomes) && existing.courseOutcomes.length > 0) {
      setCoList(existing.courseOutcomes);
    } else {
      setCoList([
        { code: 'CO1', description: '', mappedUnits: [] },
        { code: 'CO2', description: '', mappedUnits: [] },
        { code: 'CO3', description: '', mappedUnits: [] },
        { code: 'CO4', description: '', mappedUnits: [] },
      ]);
    }

    if (existing && Array.isArray(existing.programOutcomes)) {
      setPoList(existing.programOutcomes);
    } else {
      setPoList([]);
    }

    setShowStructureModal(true);
  };

  const handleExtractFromUploadedFile = async () => {
    const existing = syllabi.find((s) => s.subjectCode === structSubjectCode);
    if (!existing?.fileUrl) {
      setError('No uploaded syllabus document file found for this subject to extract from.');
      return;
    }

    setExtractingText(true);
    setError(null);
    setExtractionDiagnostics(null);
    try {
      const parsed = await extractStructuredSyllabusFromSource({
        fileUrl: existing.fileUrl,
        fileName: existing.fileName || 'syllabus.pdf',
        subjectCode: structSubjectCode,
        subjectName: existing.subjectName || '',
      });

      setExtractionDiagnostics(parsed.diagnostics);

      if (parsed.diagnostics.isScannedOrEmptyText && parsed.units.length === 0) {
        setError(
          parsed.diagnostics.warnings[0] ||
            'Could not extract readable text from the uploaded file. Please enter the unit details manually.'
        );
        return;
      }

      // Populate Unit 1..4 strictly from extracted units; never fill missing units with guessed or old data
      setUnitsList(
        [1, 2, 3, 4].map((uNum) => {
          const found = parsed.units.find((pu) => Number(pu.unitNumber) === uNum);
          return {
            unitNumber: uNum,
            title: found?.title || '',
            hours: found?.hours || '',
            topics: found?.topics || '',
          };
        })
      );

      if (parsed.courseOutcomes.length > 0) {
        setCoList(parsed.courseOutcomes);
      } else {
        setCoList([
          { code: 'CO1', description: '', mappedUnits: [] },
          { code: 'CO2', description: '', mappedUnits: [] },
          { code: 'CO3', description: '', mappedUnits: [] },
          { code: 'CO4', description: '', mappedUnits: [] },
        ]);
      }

      setPoList(parsed.programOutcomes || []);
    } catch (err: any) {
      setError(`Extraction notice: ${err.message}`);
    } finally {
      setExtractingText(false);
    }
  };

  const handleSaveStructure = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !structSubjectCode) return;

    const subjectObj = assignedSubjects.find((s) => s.code === structSubjectCode);
    if (!subjectObj) {
      setError('Selected subject is not in your assigned subjects list.');
      return;
    }

    setSavingStructure(true);
    setError(null);
    setSuccess(null);

    try {
      const cleanUnits = unitsList
        .map((u) => ({
          unitNumber: Number(u.unitNumber),
          title: u.title.trim(),
          ...(u.hours && u.hours.trim() ? { hours: u.hours.trim() } : {}),
          topics: u.topics.trim(),
        }))
        .filter((u) => u.title || u.topics);

      const cleanCOs = coList
        .map((c) => ({
          code: c.code.trim().toUpperCase(),
          description: c.description.trim(),
          mappedUnits: Array.isArray(c.mappedUnits)
            ? c.mappedUnits.map(Number).filter((n) => n >= 1 && n <= 4)
            : [],
          mappedPOs: c.mappedPOs || [],
        }))
        .filter((c) => c.code && c.description);

      const cleanPOs = poList
        .map((p) => ({
          code: p.code.trim().toUpperCase(),
          description: (p.description || '').trim(),
        }))
        .filter((p) => p.code);

      const existingSyl = syllabi.find((s) => s.subjectCode === structSubjectCode);
      const docId = existingSyl?.id || `${structSubjectCode}_${effectiveFacultyUid}`;
      await setDoc(
        doc(db, 'syllabi', docId),
        {
          id: docId,
          subjectCode: structSubjectCode,
          subjectName: subjectObj.name,
          department: subjectObj.department || facultyProfile?.department,
          semester: subjectObj.semester || 1,
          facultyUid: effectiveFacultyUid,
          facultyName: facultyProfile?.fullName || 'Faculty Member',
          units: cleanUnits,
          courseOutcomes: cleanCOs,
          programOutcomes: cleanPOs,
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      );

      setSuccess(`Saved syllabus units, COs, and POs for ${structSubjectCode}!`);
      setShowStructureModal(false);
      setExtractionDiagnostics(null);
    } catch (err: any) {
      setError(`Failed to save syllabus structure: ${err.message}`);
    } finally {
      setSavingStructure(false);
    }
  };

  const handleDeleteSyllabus = async (syl: any) => {
    try {
      await deleteDoc(doc(db, 'syllabi', syl.id));
      setSuccess(`Removed syllabus for ${syl.subjectCode}.`);
    } catch (err: any) {
      setError(`Failed to delete syllabus record: ${err.message}`);
    }
  };

  const handleDownload = async (syl: any) => {
    try {
      await openOrDownloadDocument(syl.fileUrl, syl.fileName);
    } catch (err: any) {
      setError(err.message || 'Could not open syllabus document.');
    }
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-extrabold text-[#14243A]">
            Syllabus Management
          </h1>
          <p className="text-xs text-[#667085] mt-1">
            Upload and manage official course syllabi, units, Course Outcomes (COs), and Program Outcomes (POs) for your assigned subjects.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            disabled={assignedSubjects.length === 0}
            onClick={() => handleOpenConfigureStructure(assignedSubjects[0]?.code || '')}
            className={`inline-flex items-center gap-2 rounded-xl border px-4 py-2.5 text-xs font-bold shadow-2xs transition ${
              assignedSubjects.length > 0
                ? 'border-slate-300 bg-white text-[#14243A] hover:bg-slate-50'
                : 'border-slate-200 bg-slate-100 text-slate-400 cursor-not-allowed'
            }`}
          >
            <Settings2 className="h-4 w-4 text-[#635BDB]" />
            <span>Configure Units, COs & POs</span>
          </button>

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
            <span>Upload Syllabus</span>
          </button>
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

      {/* Roster / Uploaded Table */}
      {loading ? (
        <div className="py-16 text-center text-xs font-bold text-[#14243A]">
          Loading syllabus documents...
        </div>
      ) : syllabi.length === 0 ? (
        <div className="rounded-3xl border border-slate-200/90 bg-white p-12 text-center shadow-xs space-y-3">
          <FileText className="mx-auto h-12 w-12 text-slate-300" />
          <h3 className="font-display text-base font-bold text-[#14243A]">
            No Syllabi Uploaded Yet
          </h3>
          <p className="text-xs text-[#667085] max-w-md mx-auto leading-relaxed">
            {assignedSubjects.length === 0
              ? 'You have no subjects assigned by HOD yet. Syllabi can be uploaded once subjects are allocated.'
              : 'Click "Upload Syllabus" or "Configure Units, COs & POs" above to set up the official syllabus for your assigned subjects.'}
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
                  <th className="py-3 px-4">Document File</th>
                  <th className="py-3 px-4">Units & COs</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs text-[#14243A]">
                {syllabi.map((syl) => {
                  const unitCount = Array.isArray(syl.units) ? syl.units.length : 0;
                  const coCount = Array.isArray(syl.courseOutcomes)
                    ? syl.courseOutcomes.length
                    : 0;
                  return (
                    <tr key={syl.id} className="hover:bg-slate-50 transition">
                      <td className="py-3.5 px-4 font-mono font-bold">{syl.subjectCode}</td>
                      <td className="py-3.5 px-4 font-bold">{syl.subjectName}</td>
                      <td className="py-3.5 px-4 text-[#635BDB] font-medium truncate max-w-xs">
                        {syl.fileName || 'Structured Syllabus Record'}
                      </td>
                      <td className="py-3.5 px-4 font-semibold text-xs">
                        <span className="mr-2">{unitCount} Units</span>
                        <span className="text-[#667085]">·</span>
                        <span className="ml-2">{coCount} COs</span>
                      </td>
                      <td className="py-3.5 px-4">
                        <span className="rounded-full bg-emerald-50 px-2.5 py-1 text-[10px] font-bold text-emerald-800 border border-emerald-200">
                          ACTIVE SYLLABUS
                        </span>
                      </td>
                      <td className="py-3.5 px-4 text-right space-x-2">
                        <button
                          type="button"
                          onClick={() => handleOpenConfigureStructure(syl.subjectCode)}
                          className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-bold text-[#14243A] hover:bg-slate-50"
                        >
                          <Settings2 className="h-3.5 w-3.5 text-[#635BDB]" />
                          <span>Units / COs</span>
                        </button>

                        {syl.fileUrl && (
                          <button
                            type="button"
                            onClick={() => handleDownload(syl)}
                            className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-bold text-[#14243A] hover:bg-slate-50"
                          >
                            <ExternalLink className="h-3.5 w-3.5 text-[#36A89A]" />
                            <span>Preview / Download</span>
                          </button>
                        )}

                        <button
                          type="button"
                          onClick={() => handleDeleteSyllabus(syl)}
                          className="inline-flex items-center gap-1 rounded-xl border border-red-200 bg-red-50 px-2.5 py-1.5 text-xs font-bold text-red-600 hover:bg-red-100"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                          <span>Remove</span>
                        </button>
                      </td>
                    </tr>
                  );
                })}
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
              <h3 className="font-display text-base font-bold text-[#14243A]">
                Upload Subject Syllabus
              </h3>
              <button
                onClick={() => setShowModal(false)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handleUploadSyllabus} className="space-y-4 text-xs">
              <div>
                <label className="block font-bold text-[#14243A] mb-1">
                  Assigned Subject
                </label>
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
                <label className="block font-bold text-[#14243A] mb-1">
                  Syllabus Document File{' '}
                  <span className="font-normal text-[#667085]">(PDF, Word .doc/.docx)</span>
                </label>
                <input
                  ref={fileInputRef}
                  type="file"
                  required
                  accept=".pdf,.doc,.docx"
                  onChange={handleFileChange}
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 p-2 text-xs text-[#14243A]"
                />
              </div>

              {uploading && (
                <div className="space-y-1.5 py-1">
                  <div className="flex justify-between text-[11px] font-bold text-[#14243A]">
                    <span>Uploading document...</span>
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
                    <span>Upload Syllabus</span>
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Structured Units, COs & POs Configuration Modal */}
      {showStructureModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-xs">
          <div className="w-full max-w-3xl max-h-[90vh] overflow-y-auto rounded-3xl border border-slate-200 bg-white p-6 shadow-2xl space-y-5">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div>
                <h3 className="font-display text-base font-bold text-[#14243A]">
                  Configure Subject Syllabus Units, COs & POs
                </h3>
                <p className="text-[11px] text-[#667085]">
                  Enter or extract the official units, topics, Course Outcomes (COs), and optional Program Outcomes (POs) for this subject.
                </p>
              </div>
              <button
                onClick={() => setShowStructureModal(false)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handleSaveStructure} className="space-y-5 text-xs">
              <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
                <div className="flex-grow">
                  <label className="block font-bold text-[#14243A] mb-1">
                    Select Assigned Subject
                  </label>
                  <select
                    value={structSubjectCode}
                    onChange={(e) => handleOpenConfigureStructure(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 bg-slate-50 p-2.5 font-bold text-[#14243A]"
                  >
                    {assignedSubjects.map((s) => (
                      <option key={s.id} value={s.code}>
                        {s.code} - {s.name} (Sem {s.semester})
                      </option>
                    ))}
                  </select>
                </div>

                <button
                  type="button"
                  disabled={extractingText}
                  onClick={handleExtractFromUploadedFile}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-[#635BDB]/30 bg-[#635BDB]/10 px-3.5 py-2.5 text-xs font-bold text-[#635BDB] hover:bg-[#635BDB]/20 transition"
                >
                  {extractingText ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Sparkles className="h-3.5 w-3.5" />
                  )}
                  <span>Extract from Uploaded Syllabus File</span>
                </button>
              </div>

              {/* Extraction Review & Status Preview */}
              {extractionDiagnostics && (
                <div
                  className={`rounded-2xl border p-3.5 space-y-2 ${
                    extractionDiagnostics.isComplete
                      ? 'border-emerald-200 bg-emerald-50/70'
                      : 'border-amber-200 bg-amber-50/80'
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-display text-xs font-extrabold text-[#14243A]">
                      Extraction Review Summary — Please Verify Before Saving
                    </span>
                    <div className="flex flex-wrap items-center gap-1.5">
                      {[1, 2, 3, 4].map((uNum) => {
                        const isFound = extractionDiagnostics.foundUnits.includes(uNum);
                        return (
                          <span
                            key={uNum}
                            className={`rounded-lg px-2 py-0.5 text-[10px] font-bold border ${
                              isFound
                                ? 'bg-emerald-100/80 text-emerald-800 border-emerald-300'
                                : 'bg-red-100/80 text-red-800 border-red-300'
                            }`}
                          >
                            Unit {uNum}: {isFound ? 'Extracted' : 'Missing'}
                          </span>
                        );
                      })}
                      <span
                        className={`rounded-lg px-2 py-0.5 text-[10px] font-bold border ${
                          extractionDiagnostics.extractedCOCount > 0
                            ? 'bg-emerald-100/80 text-emerald-800 border-emerald-300'
                            : 'bg-amber-100/80 text-amber-800 border-amber-300'
                        }`}
                      >
                        COs: {extractionDiagnostics.extractedCOCount} Found
                      </span>
                      {extractionDiagnostics.extractedPOCount > 0 && (
                        <span className="rounded-lg px-2 py-0.5 text-[10px] font-bold border bg-emerald-100/80 text-emerald-800 border-emerald-300">
                          POs / PSOs: {extractionDiagnostics.extractedPOCount} Mapped
                        </span>
                      )}
                    </div>
                  </div>
                  {extractionDiagnostics.warnings.length > 0 && (
                    <ul className="list-disc pl-4 space-y-0.5 text-[11px] font-medium text-amber-900">
                      {extractionDiagnostics.warnings.map((w, wIdx) => (
                        <li key={wIdx}>{w}</li>
                      ))}
                    </ul>
                  )}
                </div>
              )}

              {/* Units 1 to 4 */}
              <div className="space-y-3">
                <h4 className="font-display text-xs font-extrabold uppercase tracking-wider text-[#14243A]">
                  Syllabus Units (Unit I – Unit IV)
                </h4>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  {unitsList.map((u, idx) => {
                    const isEmptyUnit = !u.title.trim() && !u.topics.trim();
                    return (
                      <div
                        key={u.unitNumber}
                        className={`rounded-2xl border p-3 space-y-2 ${
                          extractionDiagnostics && isEmptyUnit
                            ? 'border-amber-300 bg-amber-50/40'
                            : 'border-slate-200 bg-slate-50/70'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-bold text-[#14243A]">
                            UNIT - {u.unitNumber}
                          </span>
                          <input
                            type="text"
                            placeholder="Teaching Hours (e.g. 10 Hrs.)"
                            value={u.hours || ''}
                            onChange={(e) => {
                              const next = [...unitsList];
                              next[idx] = { ...next[idx], hours: e.target.value };
                              setUnitsList(next);
                            }}
                            className="w-40 rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] font-semibold text-[#14243A]"
                          />
                        </div>
                        <input
                          type="text"
                          placeholder={`Unit ${u.unitNumber} Title`}
                          value={u.title}
                          onChange={(e) => {
                            const next = [...unitsList];
                            next[idx] = { ...next[idx], title: e.target.value };
                            setUnitsList(next);
                          }}
                          className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-semibold text-[#14243A]"
                        />
                        <textarea
                          rows={3}
                          placeholder={`Unit ${u.unitNumber} official syllabus topics (comma or semicolon separated)...`}
                          value={u.topics}
                          onChange={(e) => {
                            const next = [...unitsList];
                            next[idx] = { ...next[idx], topics: e.target.value };
                            setUnitsList(next);
                          }}
                          className="w-full rounded-lg border border-slate-200 bg-white p-2 text-xs text-[#14243A]"
                        />
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Course Outcomes (COs) */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <div>
                    <h4 className="font-display text-xs font-extrabold uppercase tracking-wider text-[#14243A]">
                      Course Outcomes (COs) & CO–PO Mappings
                    </h4>
                    <p className="text-[11px] text-[#667085]">
                      Assign a CO to a unit only when specified in the syllabus or confirmed by faculty.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      setCoList([
                        ...coList,
                        {
                          code: `CO${coList.length + 1}`,
                          description: '',
                          mappedUnits: [],
                        },
                      ])
                    }
                    className="text-[11px] font-bold text-[#635BDB] hover:underline"
                  >
                    + Add CO
                  </button>
                </div>

                <div className="space-y-2">
                  {coList.map((co, idx) => (
                    <div
                      key={idx}
                      className="rounded-xl border border-slate-200 bg-slate-50/70 p-2.5 space-y-2"
                    >
                      <div className="flex flex-col sm:flex-row items-start sm:items-center gap-2">
                        <input
                          type="text"
                          value={co.code}
                          onChange={(e) => {
                            const next = [...coList];
                            next[idx] = { ...next[idx], code: e.target.value.toUpperCase() };
                            setCoList(next);
                          }}
                          className="w-20 rounded-lg border border-slate-200 bg-white px-2 py-1.5 font-mono font-bold text-[#14243A]"
                          placeholder="CO1"
                        />
                        <input
                          type="text"
                          value={co.description}
                          onChange={(e) => {
                            const next = [...coList];
                            next[idx] = { ...next[idx], description: e.target.value };
                            setCoList(next);
                          }}
                          className="flex-grow w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[#14243A]"
                          placeholder={`Official description for ${co.code || 'Course Outcome'}...`}
                        />
                        {coList.length > 1 && (
                          <button
                            type="button"
                            onClick={() => setCoList(coList.filter((_, i) => i !== idx))}
                            className="p-1 text-red-500 hover:bg-red-50 rounded"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                      <div className="flex flex-col sm:flex-row items-start sm:items-center gap-2 pl-0 sm:pl-22">
                        <select
                          value={co.mappedUnits?.[0] ?? ''}
                          onChange={(e) => {
                            const val = e.target.value;
                            const next = [...coList];
                            next[idx] = {
                              ...next[idx],
                              mappedUnits: val ? [Number(val)] : [],
                            };
                            setCoList(next);
                          }}
                          className="rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] font-semibold text-[#14243A]"
                        >
                          <option value="">Unit Mapping (Confirm / Optional)</option>
                          {[1, 2, 3, 4].map((u) => (
                            <option key={u} value={u}>
                              Unit {u}
                            </option>
                          ))}
                        </select>
                        <div className="flex items-center gap-1.5 flex-grow w-full">
                          <span className="text-[10px] font-bold text-[#667085] shrink-0">
                            Mapped POs/PSOs:
                          </span>
                          <input
                            type="text"
                            value={(co.mappedPOs || []).join(', ')}
                            onChange={(e) => {
                              const raw = e.target.value;
                              const parsedPOs = raw
                                .split(',')
                                .map((s) => s.trim().toUpperCase())
                                .filter(Boolean);
                              const next = [...coList];
                              next[idx] = { ...next[idx], mappedPOs: parsedPOs };
                              setCoList(next);
                            }}
                            placeholder="e.g. PO1, PO2, PO3, PSO1 (if specified in syllabus)"
                            className="flex-grow rounded-lg border border-slate-200 bg-white px-2 py-1 font-mono text-[11px] text-[#14243A]"
                          />
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {/* Optional Program Outcomes (POs) */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <div>
                    <h4 className="font-display text-xs font-extrabold uppercase tracking-wider text-[#14243A]">
                      Configured Program Outcomes (POs) — Optional
                    </h4>
                    <p className="text-[11px] text-[#667085]">
                      Leave empty if PO mapping is not configured for this subject.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      setPoList([
                        ...poList,
                        { code: `PO${poList.length + 1}`, description: '' },
                      ])
                    }
                    className="text-[11px] font-bold text-[#635BDB] hover:underline"
                  >
                    + Add PO Mapping
                  </button>
                </div>

                {poList.length > 0 && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {poList.map((po, idx) => (
                      <div
                        key={idx}
                        className="flex items-center gap-2 rounded-xl border border-slate-200 bg-slate-50/70 p-2"
                      >
                        <input
                          type="text"
                          value={po.code}
                          onChange={(e) => {
                            const next = [...poList];
                            next[idx] = { ...next[idx], code: e.target.value.toUpperCase() };
                            setPoList(next);
                          }}
                          className="w-16 rounded-lg border border-slate-200 bg-white px-2 py-1 font-mono font-bold text-[#14243A]"
                          placeholder="PO1"
                        />
                        <input
                          type="text"
                          value={po.description || ''}
                          onChange={(e) => {
                            const next = [...poList];
                            next[idx] = { ...next[idx], description: e.target.value };
                            setPoList(next);
                          }}
                          className="flex-grow rounded-lg border border-slate-200 bg-white px-2 py-1 text-[#14243A]"
                          placeholder="PO Description (optional)"
                        />
                        <button
                          type="button"
                          onClick={() => setPoList(poList.filter((_, i) => i !== idx))}
                          className="p-1 text-red-500 hover:bg-red-50 rounded"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setShowStructureModal(false)}
                  className="rounded-xl border border-slate-200 px-4 py-2 font-bold text-[#667085]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingStructure}
                  className="inline-flex items-center gap-2 rounded-xl bg-[#14243A] px-5 py-2 font-bold text-white hover:bg-[#1f334f]"
                >
                  {savingStructure ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin text-[#D5B779]" />
                      <span>Saving...</span>
                    </>
                  ) : (
                    <span>Save Syllabus Configuration</span>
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
