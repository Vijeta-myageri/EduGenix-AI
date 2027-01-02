import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { collection, getDocs, query, where } from 'firebase/firestore';
import { db } from '../../lib/firebase';
import { useAuth } from '../../context/AuthContext';
import { getDepartmentName } from '../../lib/departments';
import { normalizeDepartmentId } from '../../lib/nominalRollParser';
import {
  GraduationCap,
  BookOpen,
  FileText,
  ClipboardList,
  ShieldCheck,
  KeyRound,
  ExternalLink,
  Loader2,
} from 'lucide-react';

export default function StudentPortalDashboard() {
  const { studentProfile } = useAuth();
  const [subjects, setSubjects] = useState<any[]>([]);
  const [notes, setNotes] = useState<any[]>([]);
  const [assignments, setAssignments] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    async function loadStudentAcademicResources() {
      if (!studentProfile) return;
      setLoading(true);
      try {
        const studentDept = normalizeDepartmentId(studentProfile.department) || studentProfile.department;
        const studentSem = Number(studentProfile.semester) || 1;

        const subSnap = await getDocs(collection(db, 'subjects'));
        const matchedSubs = subSnap.docs
          .map((d) => ({ id: d.id, ...d.data() }))
          .filter((s: any) => {
            const dNorm = normalizeDepartmentId(s.department) || s.department;
            return dNorm === studentDept && Number(s.semester) === studentSem;
          });
        setSubjects(matchedSubs);

        const subjectCodes = new Set(matchedSubs.map((s: any) => String(s.code || '').toUpperCase()));

        const notesSnap = await getDocs(collection(db, 'subject_notes'));
        setNotes(
          notesSnap.docs
            .map((d) => ({ id: d.id, ...d.data() }))
            .filter(
              (n: any) =>
                subjectCodes.has(String(n.subjectCode || '').toUpperCase()) ||
                normalizeDepartmentId(n.department) === studentDept
            )
        );

        const assignSnap = await getDocs(
          query(collection(db, 'assignments'))
        );
        setAssignments(
          assignSnap.docs
            .map((d) => ({ id: d.id, ...d.data() }))
            .filter(
              (a: any) =>
                subjectCodes.has(String(a.subjectCode || '').toUpperCase()) ||
                normalizeDepartmentId(a.department) === studentDept
            )
        );
      } catch (err) {
        console.warn('Notice loading student academic resources:', err);
      } finally {
        setLoading(false);
      }
    }
    loadStudentAcademicResources();
  }, [studentProfile]);

  if (!studentProfile) return null;

  return (
    <div className="space-y-6">
      {/* Enrolled Student Identity Banner */}
      <div className="rounded-3xl border border-slate-200 bg-white p-6 sm:p-8 shadow-xs flex flex-col lg:flex-row lg:items-center justify-between gap-6">
        <div className="space-y-2">
          <div className="inline-flex items-center gap-2 rounded-full bg-[#36A89A]/10 border border-[#36A89A]/25 px-3 py-1 text-xs font-bold text-[#268F83]">
            <ShieldCheck className="h-3.5 w-3.5" />
            <span>HOD/Admin Verified Student Nominal Roll</span>
          </div>
          <h1 className="font-display text-2xl sm:text-3xl font-extrabold text-[#14243A]">
            {studentProfile.fullName}
          </h1>
          <p className="text-xs text-[#667085]">
            USN: <strong className="font-mono text-[#14243A]">{studentProfile.usn}</strong> · Email:{' '}
            <strong className="text-[#14243A]">{studentProfile.email}</strong>
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div className="rounded-2xl border border-slate-200 bg-slate-50 px-4 py-2.5 text-xs">
            <span className="block text-[10px] font-bold uppercase text-[#667085]">Department</span>
            <span className="font-bold text-[#14243A]">
              {getDepartmentName(studentProfile.department)}
            </span>
          </div>

          <div className="rounded-2xl border border-slate-200 bg-slate-50 px-4 py-2.5 text-xs">
            <span className="block text-[10px] font-bold uppercase text-[#667085]">
              Semester & Section
            </span>
            <span className="font-bold text-[#14243A]">
              Semester {studentProfile.semester}
              {studentProfile.section ? ` (Sec ${studentProfile.section})` : ''}
            </span>
          </div>

          <div className="rounded-2xl border border-slate-200 bg-slate-50 px-4 py-2.5 text-xs">
            <span className="block text-[10px] font-bold uppercase text-[#667085]">
              Academic Year
            </span>
            <span className="font-bold text-[#14243A]">
              {studentProfile.academicYear || '2025-26'}
            </span>
          </div>

          <Link
            to="/student/security"
            className="inline-flex items-center gap-2 rounded-2xl bg-[#14243A] px-4 py-3 text-xs font-bold text-white hover:bg-[#1f334f] transition"
          >
            <KeyRound className="h-4 w-4 text-[#D5B779]" />
            <span>Change Password</span>
          </Link>
        </div>
      </div>

      {loading ? (
        <div className="py-12 text-center">
          <Loader2 className="mx-auto h-8 w-8 animate-spin text-[#3659C9]" />
          <p className="mt-2 text-xs font-bold text-[#14243A]">
            Loading semester curriculum & resources...
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          {/* Enrolled Semester Subjects */}
          <div className="rounded-3xl border border-slate-200 bg-white p-6 shadow-xs space-y-4">
            <div className="flex items-center gap-2.5 border-b border-slate-100 pb-3">
              <BookOpen className="h-5 w-5 text-[#3659C9]" />
              <h2 className="font-display text-base font-bold text-[#14243A]">
                Semester {studentProfile.semester} Subjects ({subjects.length})
              </h2>
            </div>

            {subjects.length === 0 ? (
              <p className="text-xs text-[#667085] py-4">
                No subjects have been published for {getDepartmentName(studentProfile.department)}{' '}
                Semester {studentProfile.semester} yet.
              </p>
            ) : (
              <div className="space-y-2.5">
                {subjects.map((sub) => (
                  <div
                    key={sub.id}
                    className="rounded-2xl border border-slate-100 bg-slate-50 p-3 text-xs space-y-0.5"
                  >
                    <span className="font-mono font-bold text-[#3659C9]">{sub.code}</span>
                    <p className="font-bold text-[#14243A]">{sub.name}</p>
                    {sub.assignedFacultyName && (
                      <p className="text-[11px] text-[#667085]">
                        Faculty: {sub.assignedFacultyName}
                      </p>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Subject Study Notes */}
          <div className="rounded-3xl border border-slate-200 bg-white p-6 shadow-xs space-y-4">
            <div className="flex items-center gap-2.5 border-b border-slate-100 pb-3">
              <FileText className="h-5 w-5 text-[#268F83]" />
              <h2 className="font-display text-base font-bold text-[#14243A]">
                Study Notes ({notes.length})
              </h2>
            </div>

            {notes.length === 0 ? (
              <p className="text-xs text-[#667085] py-4">
                No study notes uploaded for your semester subjects yet.
              </p>
            ) : (
              <div className="space-y-2.5">
                {notes.map((n) => (
                  <div
                    key={n.id}
                    className="rounded-2xl border border-slate-100 bg-slate-50 p-3 text-xs flex items-center justify-between gap-2"
                  >
                    <div>
                      <span className="font-mono font-bold text-[#268F83]">{n.subjectCode}</span>
                      <p className="font-bold text-[#14243A]">{n.title}</p>
                    </div>
                    {n.fileUrl && (
                      <a
                        href={n.fileUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="rounded-lg bg-white border border-slate-200 px-2.5 py-1.5 text-[11px] font-bold text-[#14243A] hover:bg-slate-100 inline-flex items-center gap-1"
                      >
                        <span>View</span>
                        <ExternalLink className="h-3 w-3" />
                      </a>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Published Assignments */}
          <div className="rounded-3xl border border-slate-200 bg-white p-6 shadow-xs space-y-4">
            <div className="flex items-center gap-2.5 border-b border-slate-100 pb-3">
              <ClipboardList className="h-5 w-5 text-[#635BDB]" />
              <h2 className="font-display text-base font-bold text-[#14243A]">
                Assignments ({assignments.length})
              </h2>
            </div>

            {assignments.length === 0 ? (
              <p className="text-xs text-[#667085] py-4">
                No active assignments published for your semester subjects yet.
              </p>
            ) : (
              <div className="space-y-2.5">
                {assignments.map((a) => (
                  <div
                    key={a.id}
                    className="rounded-2xl border border-slate-100 bg-slate-50 p-3 text-xs space-y-1"
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-mono font-bold text-[#635BDB]">{a.subjectCode}</span>
                      {a.dueDate && (
                        <span className="text-[10px] font-semibold text-amber-800 bg-amber-100 px-2 py-0.5 rounded">
                          Due: {a.dueDate}
                        </span>
                      )}
                    </div>
                    <p className="font-bold text-[#14243A]">{a.title}</p>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
