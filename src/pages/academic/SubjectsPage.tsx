import { useState, useEffect } from 'react';
import { 
  collection, 
  query, 
  where, 
  onSnapshot, 
  doc, 
  getDoc,
  getDocs,
  setDoc, 
  updateDoc, 
  deleteDoc, 
  addDoc,
  serverTimestamp 
} from 'firebase/firestore';
import { db } from '../../lib/firebase';
import { useAuth, normalizePersonName } from '../../context/AuthContext';
import { 
  BookMarked, 
  Plus, 
  Search, 
  Loader2, 
  AlertCircle, 
  CheckCircle2, 
  Edit3, 
  Trash2, 
  X,
  BookOpen
} from 'lucide-react';
import { DEPARTMENTS, getDepartmentName } from '../../lib/departments';
import { normalizeDepartmentId } from '../../lib/nominalRollParser';

export default function SubjectsPage() {
  const { department, isSuperAdmin, user } = useAuth();
  const [subjects, setSubjects] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchTerm, setSearchTerm] = useState('');
  const [semFilter, setSemFilter] = useState('ALL');

  // Modal State
  const [showModal, setShowModal] = useState(false);
  const [editingSubject, setEditingSubject] = useState<any | null>(null);

  const [code, setCode] = useState('');
  const [name, setName] = useState('');
  const [dept, setDept] = useState(department || 'AIML');
  const [semester, setSemester] = useState<number>(1);
  const [credits, setCredits] = useState<number>(3);
  const [type, setType] = useState<'THEORY' | 'LAB' | 'PROJECT' | 'ELECTIVE'>('THEORY');
  const [assignedFacultyUid, setAssignedFacultyUid] = useState<string>('');
  const [departmentFacultyList, setDepartmentFacultyList] = useState<any[]>([]);

  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  // Fetch subjects
  useEffect(() => {
    setLoading(true);
    let q = query(collection(db, 'subjects'));

    if (department && !isSuperAdmin) {
      q = query(collection(db, 'subjects'), where('department', '==', department));
    }

    const unsub = onSnapshot(q, (snapshot) => {
      setSubjects(snapshot.docs.map(d => ({ id: d.id, ...d.data() })));
      setLoading(false);
    }, (err) => {
      console.error('Error fetching subjects:', err);
      setError('Failed to load curriculum subjects.');
      setLoading(false);
    });

    return unsub;
  }, [department, isSuperAdmin]);

  // Fetch active approved faculty for dropdown
  useEffect(() => {
    async function loadFaculty() {
      try {
        const fSnap = await getDocs(collection(db, 'faculty'));
        const normTargetDept = dept ? normalizeDepartmentId(dept) : '';
        const rawList = fSnap.docs
          .map((d: any) => ({ id: d.id, ...d.data() }))
          .filter((f: any) => {
            const isApproved = f.status === 'ACTIVE' || f.status === 'APPROVED';
            if (!isApproved) return false;
            if (!normTargetDept) return true;
            return normalizeDepartmentId(f.department) === normTargetDept;
          });

        // Deduplicate by normalized fullName, preferring the record with email & subjects
        const byName = new Map<string, any>();
        for (const f of rawList) {
          const normKey = normalizePersonName(f.fullName) || f.id;
          const existing = byName.get(normKey);
          if (!existing || (f.email && !existing.email)) {
            byName.set(normKey, f);
          }
        }
        setDepartmentFacultyList(Array.from(byName.values()));
      } catch (e) {
        console.warn('Error loading active faculty for subjects:', e);
      }
    }
    loadFaculty();
  }, [dept]);

  const handleOpenAdd = () => {
    setEditingSubject(null);
    setCode('');
    setName('');
    setDept(department || 'AIML');
    setSemester(1);
    setCredits(3);
    setType('THEORY');
    setAssignedFacultyUid('');
    setShowModal(true);
  };

  const handleOpenEdit = (sub: any) => {
    setEditingSubject(sub);
    setCode(sub.code);
    setName(sub.name);
    setDept(sub.department || department || 'AIML');
    setSemester(sub.semester || 1);
    setCredits(sub.credits || 3);
    setType(sub.type || 'THEORY');
    setAssignedFacultyUid(sub.assignedFacultyUid || '');
    setShowModal(true);
  };

  const handleSaveSubject = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    setSuccess(null);

    const cleanCode = code.trim().toUpperCase();

    if (!cleanCode || !name.trim()) {
      setError('Subject Code and Subject Name are required.');
      setSaving(false);
      return;
    }

    const chosenFaculty = departmentFacultyList.find(f => (f.id === assignedFacultyUid || f.uid === assignedFacultyUid));
    const assignedName = chosenFaculty?.fullName || '';
    const assignedDesig = chosenFaculty?.designation || '';

    try {
      let subjectDocId = editingSubject?.id;

      if (editingSubject) {
        await updateDoc(doc(db, 'subjects', editingSubject.id), {
          code: cleanCode,
          name: name.trim(),
          department: dept,
          semester: Number(semester),
          credits: Number(credits),
          type,
          assignedFacultyUid: assignedFacultyUid || null,
          assignedFacultyName: assignedName,
          assignedFacultyDesignation: assignedDesig,
          updatedAt: serverTimestamp(),
        });

        // Handle faculty list update if faculty changed
        if (editingSubject.assignedFacultyUid && editingSubject.assignedFacultyUid !== assignedFacultyUid) {
          // Remove from previous faculty
          const prevFacRef = doc(db, 'faculty', editingSubject.assignedFacultyUid);
          const prevFacSnap = await getDoc(prevFacRef);
          if (prevFacSnap.exists()) {
            const prevSubjects = prevFacSnap.data().subjects || [];
            await updateDoc(prevFacRef, {
              subjects: prevSubjects.filter((s: any) => s.code !== cleanCode),
            });
          }
        }

        setSuccess(`Subject ${cleanCode} updated successfully.`);
      } else {
        // Check duplicate code
        const isDuplicate = subjects.some(s => s.code === cleanCode);
        if (isDuplicate) {
          setError(`Subject Code ${cleanCode} already exists in the curriculum catalog.`);
          setSaving(false);
          return;
        }

        const newDocRef = doc(collection(db, 'subjects'));
        subjectDocId = newDocRef.id;

        await setDoc(newDocRef, {
          id: newDocRef.id,
          code: cleanCode,
          name: name.trim(),
          department: dept,
          semester: Number(semester),
          credits: Number(credits),
          type,
          assignedFacultyUid: assignedFacultyUid || null,
          assignedFacultyName: assignedName,
          assignedFacultyDesignation: assignedDesig,
          createdByUid: user?.uid,
          createdAt: serverTimestamp(),
        });

        setSuccess(`Subject ${cleanCode} added to curriculum catalog!`);
      }

      // Sync into newly assigned faculty subjects list
      if (assignedFacultyUid && chosenFaculty) {
        const facRef = doc(db, 'faculty', assignedFacultyUid);
        const facSnap = await getDoc(facRef);
        if (facSnap.exists()) {
          const currentSubjects = facSnap.data().subjects || [];
          if (!currentSubjects.some((s: any) => s.code === cleanCode)) {
            const updatedSubjects = [
              ...currentSubjects,
              {
                id: subjectDocId,
                code: cleanCode,
                name: name.trim(),
                semester: Number(semester),
                department: dept,
              }
            ];
            await updateDoc(facRef, { subjects: updatedSubjects });
          }
        }
      }

      setShowModal(false);
    } catch (err: any) {
      console.error('Save subject error:', err);
      setError(`Failed to save subject: ${err.message}`);
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteSubject = async (sub: any) => {
    if (!window.confirm(`Are you sure you want to remove subject ${sub.code} - ${sub.name} from the catalog?`)) return;

    try {
      await deleteDoc(doc(db, 'subjects', sub.id));
      setSuccess(`Subject ${sub.code} removed.`);
    } catch (err: any) {
      setError(`Failed to delete subject: ${err.message}`);
    }
  };

  const filteredSubjects = subjects.filter(s => {
    const matchesSearch = 
      s.code?.toLowerCase().includes(searchTerm.toLowerCase()) ||
      s.name?.toLowerCase().includes(searchTerm.toLowerCase()) ||
      s.assignedFacultyName?.toLowerCase().includes(searchTerm.toLowerCase());
    
    const matchesSem = semFilter === 'ALL' || String(s.semester) === semFilter;

    return matchesSearch && matchesSem;
  });

  return (
    <div className="space-y-6">
      
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-extrabold text-[#14243A]">
            Curriculum & Subjects Catalog
          </h1>
          <p className="text-xs text-[#667085] mt-1">
            Departmental course catalog, scheme credits, and lab allocations for Basaveshwar Engineering College.
          </p>
        </div>

        <button
          onClick={handleOpenAdd}
          className="inline-flex items-center gap-2 rounded-xl bg-[#14243A] px-4 py-2.5 text-xs font-bold text-white hover:bg-[#1f334f] transition shadow-xs"
        >
          <Plus className="h-4 w-4 text-[#D5B779]" />
          <span>Add New Subject</span>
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

      {/* Search & Filter */}
      <div className="flex flex-col sm:flex-row items-center justify-between gap-3">
        <div className="relative w-full sm:w-80">
          <Search className="absolute left-3.5 top-3 h-4 w-4 text-[#667085]" />
          <input
            type="text"
            placeholder="Search by code, title, or faculty name..."
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            className="w-full rounded-xl border border-slate-200 bg-white pl-10 pr-4 py-2 text-xs text-[#14243A] focus:border-[#635BDB] focus:outline-none"
          />
        </div>

        <select
          value={semFilter}
          onChange={(e) => setSemFilter(e.target.value)}
          className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-bold text-[#14243A]"
        >
          <option value="ALL">All Semesters</option>
          {[1, 2, 3, 4, 5, 6, 7, 8].map(s => (
            <option key={s} value={String(s)}>Semester {s}</option>
          ))}
        </select>
      </div>

      {/* Table */}
      {loading ? (
        <div className="py-16 text-center">
          <Loader2 className="mx-auto h-8 w-8 animate-spin text-[#635BDB]" />
          <p className="mt-2 text-xs font-bold text-[#14243A]">Loading curriculum catalog...</p>
        </div>
      ) : filteredSubjects.length === 0 ? (
        <div className="rounded-3xl border border-slate-200/90 bg-white p-12 text-center shadow-xs">
          <BookMarked className="mx-auto h-12 w-12 text-slate-300" />
          <h3 className="mt-3 font-display text-base font-bold text-[#14243A]">No Course Subjects Configured</h3>
          <p className="mt-1 text-xs text-[#667085]">
            Click "Add New Subject" above to define courses for {getDepartmentName(department || '')}.
          </p>
        </div>
      ) : (
        <div className="rounded-3xl border border-slate-200/90 bg-white overflow-hidden shadow-xs">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-extrabold uppercase tracking-wider text-[#667085]">
                  <th className="py-3 px-4">Subject Code</th>
                  <th className="py-3 px-4">Course Title</th>
                  <th className="py-3 px-4">Dept</th>
                  <th className="py-3 px-4">Sem</th>
                  <th className="py-3 px-4">Credits</th>
                  <th className="py-3 px-4">Type</th>
                  <th className="py-3 px-4">Assigned Faculty</th>
                  <th className="py-3 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs text-[#14243A]">
                {filteredSubjects.map((s) => (
                  <tr key={s.id} className="hover:bg-slate-50 transition">
                    <td className="py-3.5 px-4 font-mono font-bold text-[#14243A]">{s.code}</td>
                    <td className="py-3.5 px-4 font-bold">{s.name}</td>
                    <td className="py-3.5 px-4 font-semibold">{getDepartmentName(s.department)}</td>
                    <td className="py-3.5 px-4">Sem {s.semester}</td>
                    <td className="py-3.5 px-4 font-mono">{s.credits} Credits</td>
                    <td className="py-3.5 px-4">
                      <span className="rounded bg-slate-100 px-2 py-0.5 text-[10px] font-bold text-[#14243A] border border-slate-200">
                        {s.type || 'THEORY'}
                      </span>
                    </td>
                    <td className="py-3.5 px-4 font-medium text-[#14243A]">
                      {s.assignedFacultyName ? (
                        <span className="font-bold text-[#14243A]">{s.assignedFacultyName}</span>
                      ) : (
                        <span className="text-slate-400 italic">Unassigned</span>
                      )}
                    </td>
                    <td className="py-3.5 px-4 text-right space-x-2">
                      <button
                        onClick={() => handleOpenEdit(s)}
                        className="p-1.5 rounded-lg border border-slate-200 text-[#14243A] hover:bg-slate-100"
                        title="Edit Subject"
                      >
                        <Edit3 className="h-3.5 w-3.5" />
                      </button>
                      <button
                        onClick={() => handleDeleteSubject(s)}
                        className="p-1.5 rounded-lg border border-red-200 text-red-600 hover:bg-red-50"
                        title="Delete Subject"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Add / Edit Modal */}
      {showModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-xs">
          <div className="w-full max-w-md rounded-3xl border border-slate-200 bg-white p-6 shadow-2xl space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="font-display text-base font-bold text-[#14243A]">
                {editingSubject ? 'Edit Subject' : 'Add New Subject'}
              </h3>
              <button onClick={() => setShowModal(false)} className="rounded-lg p-1 text-slate-400 hover:bg-slate-100">
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handleSaveSubject} className="space-y-4 text-xs">
              <div>
                <label className="block font-bold text-[#14243A] mb-1">Subject Code</label>
                <input
                  type="text"
                  required
                  placeholder="e.g. 21AI51"
                  value={code}
                  onChange={(e) => setCode(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 p-2.5 font-mono focus:border-[#635BDB]"
                />
              </div>

              <div>
                <label className="block font-bold text-[#14243A] mb-1">Course Title</label>
                <input
                  type="text"
                  required
                  placeholder="e.g. Machine Learning & Neural Networks"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 p-2.5 focus:border-[#635BDB]"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-[#14243A] mb-1">Semester</label>
                  <select
                    value={semester}
                    onChange={(e) => setSemester(Number(e.target.value))}
                    className="w-full rounded-xl border border-slate-200 bg-slate-50 p-2.5 font-medium text-[#14243A]"
                  >
                    {[1, 2, 3, 4, 5, 6, 7, 8].map(s => (
                      <option key={s} value={s}>Semester {s}</option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block font-bold text-[#14243A] mb-1">Credits</label>
                  <input
                    type="number"
                    min={1}
                    max={10}
                    value={credits}
                    onChange={(e) => setCredits(Number(e.target.value))}
                    className="w-full rounded-xl border border-slate-200 bg-slate-50 p-2.5 font-mono"
                  />
                </div>
              </div>

              <div>
                <label className="block font-bold text-[#14243A] mb-1">Course Type</label>
                <select
                  value={type}
                  onChange={(e) => setType(e.target.value as any)}
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 p-2.5 font-medium text-[#14243A]"
                >
                  <option value="THEORY">Theory Course</option>
                  <option value="LAB">Laboratory / Practical</option>
                  <option value="PROJECT">Project / Internship</option>
                  <option value="ELECTIVE">Elective</option>
                </select>
              </div>

              <div>
                <label className="block font-bold text-[#14243A] mb-1">Select Faculty</label>
                <select
                  value={assignedFacultyUid}
                  onChange={(e) => setAssignedFacultyUid(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 p-2.5 font-medium text-[#14243A] focus:border-[#635BDB]"
                >
                  <option value="">-- Select Faculty Member --</option>
                  {departmentFacultyList.map((f: any) => (
                    <option key={f.id || f.uid} value={f.id || f.uid}>
                      {f.fullName} ({f.designation || 'Faculty'})
                    </option>
                  ))}
                </select>
                {departmentFacultyList.length === 0 ? (
                  <p className="mt-1 text-[11px] text-amber-700 font-medium">
                    No active/approved faculty found in this department. Approved faculty will appear here automatically.
                  </p>
                ) : (
                  <p className="mt-1 text-[11px] text-[#667085]">
                    Populated with actual registered & HOD-approved faculty.
                  </p>
                )}
              </div>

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
                  disabled={saving}
                  className="rounded-xl bg-[#14243A] px-4 py-2 font-bold text-white hover:bg-[#1f334f]"
                >
                  {saving ? 'Saving...' : 'Save Subject'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

    </div>
  );
}
