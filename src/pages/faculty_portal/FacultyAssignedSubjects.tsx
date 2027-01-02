import { useState, useEffect } from 'react';
import {
  useAuth,
  isSubjectAssignedToFaculty,
} from '../../context/AuthContext';
import { useNavigate } from 'react-router-dom';
import { collection, onSnapshot } from 'firebase/firestore';
import { db } from '../../lib/firebase';
import { 
  BookOpen, 
  FileText, 
  ClipboardList, 
  FileCode2, 
  CheckCircle2, 
  AlertCircle, 
  Sparkles 
} from 'lucide-react';
import { getDepartmentName } from '../../lib/departments';

export default function FacultyAssignedSubjects() {
  const { user, facultyProfile, adminProfile } = useAuth();
  const navigate = useNavigate();

  const [subjects, setSubjects] = useState<any[]>([]);
  const [syllabi, setSyllabi] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!user) return;

    // Fetch subjects assigned to this faculty member
    const unsubSub = onSnapshot(
      collection(db, 'subjects'),
      (snapshot) => {
        const allSubjects = snapshot.docs.map((d) => ({ id: d.id, ...d.data() }));
        setSubjects(
          allSubjects.filter((sub) =>
            isSubjectAssignedToFaculty(sub, user.uid, facultyProfile, adminProfile)
          )
        );
        setLoading(false);
      },
      (err) => {
        console.error('Error fetching assigned subjects:', err);
        setLoading(false);
      }
    );

    // Fetch uploaded syllabi for status checking
    const unsubSyl = onSnapshot(collection(db, 'syllabi'), (snapshot) => {
      setSyllabi(snapshot.docs.map((d) => ({ id: d.id, ...d.data() })));
    });

    return () => {
      unsubSub();
      unsubSyl();
    };
  }, [user, facultyProfile, adminProfile]);

  return (
    <div className="space-y-6">
      
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-extrabold text-[#202C3C]">
            My Assigned Subjects
          </h1>
          <p className="text-xs text-[#697586] mt-1">
            Courses allocated to you by your Head of Department ({getDepartmentName(facultyProfile?.department)}).
          </p>
        </div>

        <div className="flex items-center gap-2">
          <span className="rounded-full bg-[#3659C9]/10 px-3 py-1 text-xs font-bold text-[#3659C9] border border-[#3659C9]/20">
            {subjects.length} Assigned Courses
          </span>
        </div>
      </div>

      {/* Roster Table / Empty state */}
      {loading ? (
        <div className="py-16 text-center text-xs font-bold text-[#202C3C]">
          Loading assigned subjects...
        </div>
      ) : subjects.length === 0 ? (
        <div className="rounded-3xl border border-[#E5EAF0] bg-white p-12 text-center shadow-xs space-y-3">
          <BookOpen className="mx-auto h-12 w-12 text-slate-300" />
          <h3 className="font-display text-base font-bold text-[#202C3C]">
            No Subjects Assigned
          </h3>
          <p className="text-xs text-[#697586] max-w-md mx-auto leading-relaxed">
            Your Head of Department (<strong className="text-[#202C3C]">{getDepartmentName(facultyProfile?.department)}</strong>) has not allocated any academic courses to your account yet. When assigned by HOD, your subjects will appear here automatically.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {subjects.map((sub) => {
            const hasSyllabus = syllabi.some(s => s.subjectCode === sub.code);
            return (
              <div 
                key={sub.id} 
                className="rounded-3xl border border-[#E5EAF0] bg-white p-6 shadow-xs flex flex-col justify-between space-y-4 hover:border-[#3659C9]/40 transition"
              >
                <div>
                  <div className="flex items-start justify-between gap-3">
                    <span className="font-mono text-xs font-black uppercase text-[#3659C9] bg-[#F5F7FA] px-2.5 py-1 rounded-lg border border-[#E5EAF0]">
                      {sub.code}
                    </span>
                    
                    {hasSyllabus ? (
                      <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-1 text-[11px] font-bold text-emerald-800 border border-emerald-200">
                        <CheckCircle2 className="h-3 w-3" />
                        <span>Syllabus Uploaded</span>
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2.5 py-1 text-[11px] font-bold text-amber-800 border border-amber-200">
                        <AlertCircle className="h-3 w-3" />
                        <span>Syllabus Pending</span>
                      </span>
                    )}
                  </div>

                  <h3 className="font-display text-base font-extrabold text-[#202C3C] mt-3">
                    {sub.name}
                  </h3>

                  <div className="mt-2 flex flex-wrap items-center gap-3 text-xs text-[#697586]">
                    <span>Semester {sub.semester}</span>
                    <span>·</span>
                    <span>{sub.credits || 3} Scheme Credits</span>
                    <span>·</span>
                    <span>{sub.type || 'THEORY'}</span>
                  </div>
                </div>

                <div className="pt-4 border-t border-[#E5EAF0] flex flex-wrap items-center gap-2">
                  <button
                    onClick={() => navigate('/faculty/syllabus')}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-[#E5EAF0] bg-[#F5F7FA] px-3 py-1.5 text-xs font-bold text-[#202C3C] hover:bg-white hover:border-[#3659C9] transition cursor-pointer"
                  >
                    <FileText className="h-3.5 w-3.5 text-[#268F83]" />
                    <span>Syllabus</span>
                  </button>

                  <button
                    onClick={() => navigate('/faculty/assignments')}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-[#E5EAF0] bg-[#F5F7FA] px-3 py-1.5 text-xs font-bold text-[#202C3C] hover:bg-white hover:border-[#3659C9] transition cursor-pointer"
                  >
                    <ClipboardList className="h-3.5 w-3.5 text-[#6256C7]" />
                    <span>Assignments</span>
                  </button>

                  <button
                    onClick={() => navigate('/faculty/notes')}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-[#E5EAF0] bg-[#F5F7FA] px-3 py-1.5 text-xs font-bold text-[#202C3C] hover:bg-white hover:border-[#3659C9] transition cursor-pointer"
                  >
                    <FileCode2 className="h-3.5 w-3.5 text-[#3659C9]" />
                    <span>Notes</span>
                  </button>

                  <button
                    onClick={() => navigate('/faculty/generate-qp')}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-[#142B45] px-3.5 py-1.5 text-xs font-bold text-white hover:bg-[#1a3556] transition ml-auto shadow-xs cursor-pointer"
                  >
                    <Sparkles className="h-3.5 w-3.5 text-[#268F83]" />
                    <span>Generate QP</span>
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

    </div>
  );
}
