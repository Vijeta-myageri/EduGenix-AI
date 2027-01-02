import { useState, useMemo, useEffect } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { useStudentAcademicData } from '../../lib/useStudentAcademicData';
import { openOrDownloadDocument } from '../../lib/documentStorage';
import {
  ClipboardList,
  ExternalLink,
  Loader2,
  Calendar,
} from 'lucide-react';

export default function StudentAssignments() {
  const { studentProfile, user } = useAuth();
  const [searchParams] = useSearchParams();
  const initialSubject = searchParams.get('subject') || 'ALL';

  const {
    subjects,
    assignments,
    loading,
  } = useStudentAcademicData(studentProfile, user?.uid);

  const [subjectFilter, setSubjectFilter] = useState<string>(initialSubject);

  useEffect(() => {
    if (initialSubject && initialSubject !== 'ALL') {
      setSubjectFilter(initialSubject);
    }
  }, [initialSubject]);

  const filteredAssignments = useMemo(() => {
    return assignments.filter((a) => {
      const matchesSub =
        subjectFilter === 'ALL' ||
        String(a.subjectCode || '').toUpperCase() === subjectFilter.toUpperCase();
      return matchesSub;
    });
  }, [assignments, subjectFilter]);

  if (!studentProfile) return null;

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-extrabold text-[#14243A]">
            Coursework Assignments
          </h1>
          <p className="text-xs text-[#667085] mt-1">
            View assignments published by faculty for your Semester {studentProfile.semester}{' '}
            subjects and download attachments.
          </p>
        </div>

        {/* Filter Bar */}
        <div className="flex items-center gap-3">
          <select
            value={subjectFilter}
            onChange={(e) => setSubjectFilter(e.target.value)}
            className="rounded-xl border border-[#E5EAF0] bg-white px-3.5 py-2 text-xs font-bold text-[#14243A] focus:border-[#3659C9] focus:outline-none cursor-pointer"
          >
            <option value="ALL">
              {Number(studentProfile.semester) === 1
                ? '1st'
                : Number(studentProfile.semester) === 2
                ? '2nd'
                : Number(studentProfile.semester) === 3
                ? '3rd'
                : `${studentProfile.semester}th`}{' '}
              Sem Subjects
            </option>
            {subjects.map((s) => (
              <option key={s.id} value={s.code}>
                {s.code} — {s.name}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Assignments Grid */}
      {loading ? (
        <div className="py-16 text-center">
          <Loader2 className="mx-auto h-8 w-8 animate-spin text-[#3659C9]" />
          <p className="mt-2 text-xs font-bold text-[#14243A]">Loading published assignments...</p>
        </div>
      ) : filteredAssignments.length === 0 ? (
        <div className="rounded-3xl border border-[#E5EAF0] bg-white p-12 text-center shadow-xs space-y-3">
          <ClipboardList className="mx-auto h-12 w-12 text-slate-300" />
          <h3 className="font-display text-base font-bold text-[#14243A]">
            No Assignments Found
          </h3>
          <p className="text-xs text-[#667085] max-w-md mx-auto leading-relaxed">
            There are currently no assignments matching the selected filter for your Semester{' '}
            {studentProfile.semester} subjects.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {filteredAssignments.map((asgn) => (
            <div
              key={asgn.id}
              className="rounded-3xl border border-[#E5EAF0] bg-white p-6 shadow-xs flex flex-col justify-between space-y-4 hover:border-[#3659C9]/40 transition"
            >
              <div className="space-y-3">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <span className="font-mono text-xs font-black uppercase text-[#3659C9] bg-[#3659C9]/10 px-2.5 py-1 rounded-lg">
                      {asgn.subjectCode}
                    </span>
                    <span className="ml-2 text-xs font-bold text-[#667085]">
                      {asgn.subjectName}
                    </span>
                  </div>
                </div>

                <h3 className="font-display text-base font-extrabold text-[#14243A]">
                  {asgn.title}
                </h3>

                {asgn.instructions && (
                  <p className="text-xs text-[#667085] leading-relaxed">{asgn.instructions}</p>
                )}

                <div className="flex flex-wrap items-center gap-4 text-xs text-[#667085] pt-1">
                  <span className="inline-flex items-center gap-1.5 font-bold text-[#14243A]">
                    <Calendar className="h-3.5 w-3.5 text-[#3659C9]" />
                    <span>Due Date: {asgn.dueDate || 'N/A'}</span>
                  </span>
                  {asgn.facultyName && <span>Faculty: {asgn.facultyName}</span>}
                </div>
              </div>

              <div className="pt-4 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2">
                {asgn.attachmentUrl ? (
                  <button
                    type="button"
                    onClick={() =>
                      openOrDownloadDocument(asgn.attachmentUrl, asgn.attachmentName)
                    }
                    className="inline-flex items-center gap-1.5 text-xs font-bold text-[#268F83] hover:underline cursor-pointer"
                  >
                    <ExternalLink className="h-3.5 w-3.5" />
                    <span className="truncate max-w-[240px]">
                      {asgn.attachmentName || 'Download Assignment File'}
                    </span>
                  </button>
                ) : (
                  <span className="text-xs text-slate-400 italic">No attachment file</span>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
