import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  useAuth,
  isSubjectAssignedToFaculty,
  isRecordOwnedByFaculty,
} from '../../context/AuthContext';
import { 
  collection, 
  onSnapshot 
} from 'firebase/firestore';
import { db } from '../../lib/firebase';
import { 
  BookOpen, 
  FileText, 
  ClipboardList, 
  Sparkles, 
  FolderArchive, 
  CheckCircle2, 
  Plus, 
  ArrowRight, 
  Clock, 
  School,
  FileCode2
} from 'lucide-react';
import { getDepartmentName } from '../../lib/departments';

export default function FacultyDashboard() {
  const { facultyProfile, adminProfile, user } = useAuth();
  const navigate = useNavigate();

  const [assignedSubjects, setAssignedSubjects] = useState<any[]>([]);
  const [syllabi, setSyllabi] = useState<any[]>([]);
  const [assignments, setAssignments] = useState<any[]>([]);
  const [savedQPs, setSavedQPs] = useState<any[]>([]);
  const [approvedQPs, setApprovedQPs] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!user) return;

    let currentAssignedCodes: string[] = [];

    // 1. Query Assigned Subjects for this faculty member
    const unsubSub = onSnapshot(
      collection(db, 'subjects'),
      (snap) => {
        const allSubjects = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
        const matched = allSubjects.filter((sub) =>
          isSubjectAssignedToFaculty(sub, user.uid, facultyProfile, adminProfile)
        );
        currentAssignedCodes = matched
          .map((s: any) => String(s.code || '').trim().toUpperCase())
          .filter(Boolean);
        setAssignedSubjects(matched);
        setLoading(false);
      },
      (err) => {
        console.warn('Subjects query notice:', err);
        setLoading(false);
      }
    );

    // 2. Query Uploaded Syllabi
    const unsubSyl = onSnapshot(collection(db, 'syllabi'), (snap) => {
      const allSyl = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
      setSyllabi(
        allSyl.filter((s) =>
          isRecordOwnedByFaculty(s, currentAssignedCodes, user.uid, facultyProfile, adminProfile)
        )
      );
    });

    // 3. Query Assignments
    const unsubAsgn = onSnapshot(collection(db, 'assignments'), (snap) => {
      const allAsgn = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
      setAssignments(
        allAsgn.filter((a) =>
          isRecordOwnedByFaculty(a, currentAssignedCodes, user.uid, facultyProfile, adminProfile)
        )
      );
    });

    // 4. Query Question Papers
    const unsubQp = onSnapshot(collection(db, 'question_papers'), (snap) => {
      const allQp: any[] = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
      const qpData = allQp.filter((q) =>
        isRecordOwnedByFaculty(q, currentAssignedCodes, user.uid, facultyProfile, adminProfile)
      );
      setSavedQPs(qpData.filter((q) => q.status !== 'APPROVED'));
      setApprovedQPs(qpData.filter((q) => q.status === 'APPROVED'));
    });

    return () => {
      unsubSub();
      unsubSyl();
      unsubAsgn();
      unsubQp();
    };
  }, [user, facultyProfile, adminProfile]);

  return (
    <div className="space-y-6">
      
      {/* Welcome Banner */}
      <div className="rounded-3xl bg-[#142B45] text-white p-6 sm:p-8 relative overflow-hidden shadow-lg border border-[#142B45]">
        <div className="relative z-10 flex flex-col md:flex-row md:items-center justify-between gap-6">
          <div className="space-y-2">
            <div className="inline-flex items-center gap-2 rounded-full border border-white/20 bg-white/10 px-3 py-1 text-xs font-bold text-white">
              <School className="h-3.5 w-3.5 text-[#268F83]" />
              <span>{getDepartmentName(facultyProfile?.department)}</span>
            </div>
            <h1 className="font-display text-2xl sm:text-3xl font-extrabold tracking-tight text-white">
              Welcome back, {facultyProfile?.fullName || 'Faculty Member'}
            </h1>
            <p className="text-xs sm:text-sm text-slate-300">
              {facultyProfile?.designation || 'Assistant Professor'} · Basaveshwar Engineering College, Bagalkot
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <button
              onClick={() => navigate('/faculty/generate-qp')}
              className="inline-flex items-center gap-2 rounded-xl bg-[#3659C9] px-4 py-2.5 text-xs font-bold text-white hover:bg-[#2c4bb3] transition shadow-xs cursor-pointer"
            >
              <Sparkles className="h-4 w-4" />
              <span>Generate Question Paper</span>
            </button>
            <button
              onClick={() => navigate('/faculty/syllabus')}
              className="inline-flex items-center gap-2 rounded-xl bg-white/10 border border-white/20 px-4 py-2.5 text-xs font-bold text-white hover:bg-white/20 transition cursor-pointer"
            >
              <FileText className="h-4 w-4 text-[#268F83]" />
              <span>Upload Syllabus</span>
            </button>
          </div>
        </div>
      </div>

      {/* Metrics Row */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        
        <div className="rounded-2xl border border-[#E5EAF0] bg-white p-5 shadow-2xs space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-[#697586]">Assigned Subjects</span>
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#3659C9]/10 text-[#3659C9]">
              <BookOpen className="h-5 w-5" />
            </div>
          </div>
          <p className="font-display text-2xl font-extrabold text-[#202C3C]">
            {assignedSubjects.length}
          </p>
          <p className="text-[11px] text-[#697586]">Allocated by HOD</p>
        </div>

        <div className="rounded-2xl border border-[#E5EAF0] bg-white p-5 shadow-2xs space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-[#697586]">Uploaded Syllabi</span>
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#268F83]/10 text-[#268F83]">
              <FileText className="h-5 w-5" />
            </div>
          </div>
          <p className="font-display text-2xl font-extrabold text-[#202C3C]">
            {syllabi.length}
          </p>
          <p className="text-[11px] text-[#697586]">Active syllabus documents</p>
        </div>

        <div className="rounded-2xl border border-[#E5EAF0] bg-white p-5 shadow-2xs space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-[#697586]">Published Assignments</span>
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#6256C7]/10 text-[#6256C7]">
              <ClipboardList className="h-5 w-5" />
            </div>
          </div>
          <p className="font-display text-2xl font-extrabold text-[#202C3C]">
            {assignments.length}
          </p>
          <p className="text-[11px] text-[#697586]">Active coursework</p>
        </div>

        <div className="rounded-2xl border border-[#E5EAF0] bg-white p-5 shadow-2xs space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-[#697586]">Approved Question Papers</span>
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-50 text-emerald-700 border border-emerald-200">
              <CheckCircle2 className="h-5 w-5" />
            </div>
          </div>
          <p className="font-display text-2xl font-extrabold text-[#202C3C]">
            {approvedQPs.length}
          </p>
          <p className="text-[11px] text-[#697586]">Verified by HOD</p>
        </div>

      </div>

      {/* Main Grid Section */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        
        {/* Left Column: Assigned Subjects Roster */}
        <div className="lg:col-span-8 space-y-6">
          <div className="rounded-3xl border border-[#E5EAF0] bg-white p-6 shadow-xs space-y-4">
            <div className="flex items-center justify-between border-b border-[#E5EAF0] pb-4">
              <div>
                <h2 className="font-display text-lg font-extrabold text-[#202C3C]">
                  My Assigned Subjects
                </h2>
                <p className="text-xs text-[#697586]">
                  Courses allocated to you for instruction and examination.
                </p>
              </div>

              <Link
                to="/faculty/subjects"
                className="inline-flex items-center gap-1 text-xs font-bold text-[#3659C9] hover:underline"
              >
                <span>View All</span>
                <ArrowRight className="h-3.5 w-3.5" />
              </Link>
            </div>

            {loading ? (
              <div className="py-8 text-center text-xs text-[#697586]">Loading assigned subjects...</div>
            ) : assignedSubjects.length === 0 ? (
              <div className="py-10 text-center space-y-2">
                <BookOpen className="mx-auto h-10 w-10 text-slate-300" />
                <p className="font-bold text-sm text-[#202C3C]">No Subjects Allocated Yet</p>
                <p className="text-xs text-[#697586] max-w-sm mx-auto">
                  Your Head of Department (<strong className="text-[#202C3C]">{getDepartmentName(facultyProfile?.department)}</strong>) has not yet allocated subjects to your account.
                </p>
              </div>
            ) : (
              <div className="divide-y divide-[#E5EAF0]">
                {assignedSubjects.map((sub) => {
                  const hasSyllabus = syllabi.some(s => s.subjectCode === sub.code);
                  return (
                    <div key={sub.id} className="py-3.5 flex items-center justify-between gap-4">
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="font-mono text-xs font-black text-[#202C3C] bg-slate-100 px-2 py-0.5 rounded border border-[#E5EAF0]">
                            {sub.code}
                          </span>
                          <span className="font-bold text-sm text-[#202C3C]">{sub.name}</span>
                        </div>
                        <p className="text-xs text-[#697586] mt-1">
                          Semester {sub.semester} · {sub.credits || 3} Credits · {sub.type || 'THEORY'}
                        </p>
                      </div>

                      <div className="flex items-center gap-2">
                        {hasSyllabus ? (
                          <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-1 text-[11px] font-bold text-emerald-700 border border-emerald-200">
                            <CheckCircle2 className="h-3 w-3" />
                            <span>Syllabus Uploaded</span>
                          </span>
                        ) : (
                          <button
                            onClick={() => navigate('/faculty/syllabus')}
                            className="inline-flex items-center gap-1 rounded-xl border border-amber-200 bg-amber-50 px-2.5 py-1 text-[11px] font-bold text-amber-800 hover:bg-amber-100 transition cursor-pointer"
                          >
                            <FileText className="h-3 w-3" />
                            <span>Upload Syllabus</span>
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        {/* Right Column: Quick Action Hub & Workflow Status */}
        <div className="lg:col-span-4 space-y-6">
          <div className="rounded-3xl border border-[#E5EAF0] bg-white p-6 shadow-xs space-y-4">
            <h2 className="font-display text-base font-extrabold text-[#202C3C] border-b border-[#E5EAF0] pb-3">
              Quick Operations
            </h2>

            <div className="space-y-2.5">
              <Link
                to="/faculty/generate-qp"
                className="flex items-center justify-between rounded-2xl border border-[#E5EAF0] p-3.5 hover:border-[#3659C9] hover:bg-slate-50 transition group"
              >
                <div className="flex items-center gap-3">
                  <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#3659C9]/10 text-[#3659C9]">
                    <Sparkles className="h-4 w-4" />
                  </div>
                  <div>
                    <p className="font-bold text-xs text-[#202C3C]">Question Paper Generator</p>
                    <p className="text-[11px] text-[#697586]">Draft exam papers from syllabus</p>
                  </div>
                </div>
                <ArrowRight className="h-4 w-4 text-slate-400 group-hover:text-[#3659C9] transition-transform group-hover:translate-x-1" />
              </Link>

              <Link
                to="/faculty/assignments"
                className="flex items-center justify-between rounded-2xl border border-[#E5EAF0] p-3.5 hover:border-[#268F83] hover:bg-slate-50 transition group"
              >
                <div className="flex items-center gap-3">
                  <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#268F83]/10 text-[#268F83]">
                    <ClipboardList className="h-4 w-4" />
                  </div>
                  <div>
                    <p className="font-bold text-xs text-[#202C3C]">Publish Assignment</p>
                    <p className="text-[11px] text-[#697586]">Create coursework for students</p>
                  </div>
                </div>
                <ArrowRight className="h-4 w-4 text-slate-400 group-hover:text-[#268F83] transition-transform group-hover:translate-x-1" />
              </Link>

              <Link
                to="/faculty/notes"
                className="flex items-center justify-between rounded-2xl border border-[#E5EAF0] p-3.5 hover:border-[#6256C7] hover:bg-slate-50 transition group"
              >
                <div className="flex items-center gap-3">
                  <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#6256C7]/10 text-[#6256C7]">
                    <FileCode2 className="h-4 w-4" />
                  </div>
                  <div>
                    <p className="font-bold text-xs text-[#202C3C]">Upload Subject Notes</p>
                    <p className="text-[11px] text-[#697586]">Share study material documents</p>
                  </div>
                </div>
                <ArrowRight className="h-4 w-4 text-slate-400 group-hover:text-[#6256C7] transition-transform group-hover:translate-x-1" />
              </Link>
            </div>
          </div>
        </div>

      </div>

    </div>
  );
}
