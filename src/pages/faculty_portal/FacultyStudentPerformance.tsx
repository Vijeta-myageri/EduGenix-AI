import { useState, useEffect, useMemo } from 'react';
import {
  useAuth,
  isSubjectAssignedToFaculty,
} from '../../context/AuthContext';
import { collection, onSnapshot } from 'firebase/firestore';
import { db } from '../../lib/firebase';
import {
  TrendingUp,
  CheckCircle2,
  Search,
} from 'lucide-react';
import { getDepartmentName, areDepartmentsEqual } from '../../lib/departments';

interface ApprovedPerformanceRecord {
  id: string;
  usn: string;
  studentName: string;
  semester: number;
  section: string;
  department: string;
  subjectCode: string;
  subjectName: string;
  assessmentName: string;
  academicYear: string;
  marksObtained: number;
  maxMarks: number;
  percentage: number;
  countedQuestions?: string[];
  approvedAt?: string;
  approvedBy?: string;
  facultyUid?: string;
  facultyEmail?: string;
  evaluationSessionId?: string;
  evaluationScriptId?: string;
}

export default function FacultyStudentPerformance() {
  const { user, facultyProfile, adminProfile } = useAuth();

  const [assignedSubjects, setAssignedSubjects] = useState<any[]>([]);
  const [mySessionIds, setMySessionIds] = useState<Set<string>>(new Set());
  const [selectedSubjectCode, setSelectedSubjectCode] = useState('ALL');
  const [selectedSemester, setSelectedSemester] = useState<string>('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [rawAssessments, setRawAssessments] = useState<any[]>([]);
  const [rawApprovedScripts, setRawApprovedScripts] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!user) return;

    // 1. Load assigned subjects for this authenticated faculty member
    const unsubSub = onSnapshot(collection(db, 'subjects'), (snap) => {
      const list = snap.docs
        .map((d) => ({ id: d.id, ...d.data() }))
        .filter((sub) =>
          isSubjectAssignedToFaculty(sub, user.uid, facultyProfile, adminProfile)
        );
      setAssignedSubjects(list);
      setLoading(false);
    });

    // 2. Load evaluation sessions owned by this faculty member
    const unsubSessions = onSnapshot(
      collection(db, 'evaluation_sessions'),
      (snap) => {
        const ids = new Set<string>();
        const userEmail = (user.email || facultyProfile?.email || '').trim().toLowerCase();
        snap.docs.forEach((d) => {
          const data = d.data();
          const sesUid = data.facultyUid || '';
          const sesEmail = String(data.facultyEmail || '').trim().toLowerCase();
          if (
            (sesUid && sesUid === user.uid) ||
            (!sesUid && userEmail && sesEmail === userEmail)
          ) {
            ids.add(d.id);
          }
        });
        setMySessionIds(ids);
      },
      (err) => console.warn('Evaluation sessions listener notice:', err)
    );

    // 3. Load student_assessments records
    const unsubAssess = onSnapshot(
      collection(db, 'student_assessments'),
      (snap) => {
        setRawAssessments(snap.docs.map((d) => ({ id: d.id, ...d.data() })));
      },
      (err) => console.warn('Student assessments listener notice:', err)
    );

    // 4. Load evaluation_scripts records so any approved script by this faculty is reflected
    const unsubScripts = onSnapshot(
      collection(db, 'evaluation_scripts'),
      (snap) => {
        setRawApprovedScripts(snap.docs.map((d) => ({ id: d.id, ...d.data() })));
      },
      (err) => console.warn('Evaluation scripts listener notice:', err)
    );

    return () => {
      unsubSub();
      unsubSessions();
      unsubAssess();
      unsubScripts();
    };
  }, [user, facultyProfile, adminProfile]);

  // Strict faculty-specific ownership & assigned subject verification
  const facultyApprovedRecords = useMemo(() => {
    if (!user) return [];

    const currentUid = user.uid;
    const currentEmail = (user.email || facultyProfile?.email || '').trim().toLowerCase();
    const facultyDept = facultyProfile?.department || '';

    const assignedCodeSet = new Set<string>(
      assignedSubjects
        .map((s) => String(s.code || '').trim().toUpperCase())
        .filter(Boolean)
    );

    // Also include subjects explicitly listed on facultyProfile.subjects
    if (Array.isArray(facultyProfile?.subjects)) {
      facultyProfile.subjects.forEach((s: any) => {
        const code = typeof s === 'string' ? s : s?.code;
        if (code) assignedCodeSet.add(String(code).trim().toUpperCase());
      });
    }

    const isOwnedByCurrentFaculty = (rec: any): boolean => {
      // Must be an Approved record
      const statusNorm = String(rec.status || 'Approved').trim().toUpperCase();
      if (statusNorm !== 'APPROVED') return false;

      const recUid = String(rec.facultyUid || rec.approvedByUid || '').trim();
      const recEmail = String(rec.facultyEmail || '').trim().toLowerCase();
      const recApprovedBy = String(rec.approvedBy || '').toLowerCase();
      const recSessionId = String(rec.evaluationSessionId || rec.sessionId || '').trim();

      // 1. If record has a facultyUid / approvedByUid, it MUST match the logged-in faculty UID
      if (recUid) {
        if (recUid !== currentUid) return false;
      } else if (recEmail) {
        // 2. If record only has facultyEmail (legacy record), it MUST match the logged-in faculty email
        if (!currentEmail || recEmail !== currentEmail) return false;
      } else if (recSessionId && mySessionIds.has(recSessionId)) {
        // 3. Linked to an evaluation session created by this faculty
      } else if (currentEmail && recApprovedBy.includes(currentEmail)) {
        // 4. ApprovedBy tag contains this faculty's email
      } else {
        // Do NOT show unattributed records from other faculty members
        return false;
      }

      // Verify department consistency if department is set on both
      if (facultyDept && rec.department && !areDepartmentsEqual(rec.department, facultyDept)) {
        return false;
      }

      // Verify subject authorization: if the faculty has assigned subjects, ensure subject belongs to their assigned subjects or their own evaluation session
      const recSubCode = String(rec.subjectCode || '').trim().toUpperCase();
      if (assignedCodeSet.size > 0 && recSubCode) {
        const isAssignedSub = assignedCodeSet.has(recSubCode);
        const isFromMySession = Boolean(recSessionId && mySessionIds.has(recSessionId));
        if (!isAssignedSub && !isFromMySession && recUid !== currentUid) {
          return false;
        }
      }

      return true;
    };

    const mergedMap = new Map<string, ApprovedPerformanceRecord>();

    // Process student_assessments owned by this faculty
    rawAssessments.forEach((item) => {
      if (!isOwnedByCurrentFaculty(item)) return;

      const usn = String(item.usn || item.studentUsn || '').trim().toUpperCase();
      const subCode = String(item.subjectCode || '').trim();
      const exam = String(item.examType || item.assessmentName || 'CIE 1').trim();
      const sessionId = String(item.evaluationSessionId || '').trim();
      const scriptId = String(item.evaluationScriptId || '').trim();

      const dedupeKey = scriptId || (sessionId ? `${sessionId}_${usn}` : `${subCode}_${exam}_${usn}`);

      mergedMap.set(dedupeKey, {
        id: item.id,
        usn,
        studentName: item.studentName || 'Student',
        semester: Number(item.semester || 1),
        section: item.section || 'A',
        department: item.department || facultyDept || '',
        subjectCode: subCode,
        subjectName: item.subjectName || '',
        assessmentName: exam,
        academicYear: item.academicYear || '2025-26',
        marksObtained: Number(item.marksObtained ?? 0),
        maxMarks: Number(item.maxMarks ?? 40),
        percentage: Number(item.percentage ?? 0),
        countedQuestions: item.countedQuestions || [],
        approvedAt: item.approvedAt || item.updatedAt,
        approvedBy: item.approvedBy,
        facultyUid: item.facultyUid || item.approvedByUid,
        facultyEmail: item.facultyEmail,
        evaluationSessionId: sessionId,
        evaluationScriptId: scriptId,
      });
    });

    // Also include approved evaluation_scripts owned by this faculty (in case any approved script wasn't synced or was approved earlier)
    rawApprovedScripts.forEach((script) => {
      if (!isOwnedByCurrentFaculty(script)) return;

      const usn = String(script.studentUsn || '').trim().toUpperCase();
      const subCode = String(script.subjectCode || '').trim();
      const exam = String(script.examType || 'CIE 1').trim();
      const sessionId = String(script.sessionId || '').trim();
      const scriptId = String(script.id || '').trim();

      const dedupeKey = scriptId || (sessionId ? `${sessionId}_${usn}` : `${subCode}_${exam}_${usn}`);

      // Check if already present via evaluationScriptId or sessionId_usn
      const altKey = sessionId ? `${sessionId}_${usn}` : '';
      if (mergedMap.has(dedupeKey) || (altKey && Array.from(mergedMap.values()).some((r) => r.evaluationSessionId === sessionId && r.usn === usn))) {
        return;
      }

      const maxMarks = Number(script.totalMaxMarks ?? 40);
      const obtained = Number(script.totalMarksObtained ?? 0);
      const pct = Number(
        script.percentage ?? (maxMarks > 0 ? ((obtained / maxMarks) * 100).toFixed(1) : 0)
      );

      mergedMap.set(dedupeKey, {
        id: script.id,
        usn,
        studentName: script.studentName || 'Student',
        semester: Number(script.semester || 1),
        section: script.section || 'A',
        department: script.department || facultyDept || '',
        subjectCode: subCode,
        subjectName: script.subjectName || '',
        assessmentName: exam,
        academicYear: script.academicYear || '2025-26',
        marksObtained: obtained,
        maxMarks,
        percentage: pct,
        countedQuestions: script.bestOfRuleSummary?.countedQuestions || [],
        approvedAt: script.approvedAt || script.updatedAt,
        approvedBy: script.approvedBy,
        facultyUid: script.facultyUid || script.approvedByUid,
        facultyEmail: script.facultyEmail,
        evaluationSessionId: sessionId,
        evaluationScriptId: scriptId,
      });
    });

    const list = Array.from(mergedMap.values());
    list.sort((a, b) => (a.usn || '').localeCompare(b.usn || ''));
    return list;
  }, [user, facultyProfile, assignedSubjects, mySessionIds, rawAssessments, rawApprovedScripts]);

  // Distinct subject options from assignedSubjects + any approved records owned by this faculty
  const subjectFilterOptions = useMemo(() => {
    const map = new Map<string, { code: string; name: string }>();
    assignedSubjects.forEach((s) => {
      if (s.code) {
        map.set(s.code, { code: s.code, name: s.name || s.code });
      }
    });
    facultyApprovedRecords.forEach((r) => {
      if (r.subjectCode && !map.has(r.subjectCode)) {
        map.set(r.subjectCode, {
          code: r.subjectCode,
          name: r.subjectName || r.subjectCode,
        });
      }
    });
    return Array.from(map.values());
  }, [assignedSubjects, facultyApprovedRecords]);

  const filteredAssessments = useMemo(() => {
    return facultyApprovedRecords.filter((a) => {
      const subjectMatch =
        selectedSubjectCode === 'ALL' || a.subjectCode === selectedSubjectCode;
      const semesterMatch =
        selectedSemester === 'ALL' || Number(a.semester) === Number(selectedSemester);
      const q = searchQuery.trim().toLowerCase();
      const searchMatch =
        !q ||
        (a.usn || '').toLowerCase().includes(q) ||
        (a.studentName || '').toLowerCase().includes(q) ||
        (a.subjectCode || '').toLowerCase().includes(q);
      return subjectMatch && semesterMatch && searchMatch;
    });
  }, [facultyApprovedRecords, selectedSubjectCode, selectedSemester, searchQuery]);

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-extrabold text-[#14243A]">
            Student Performance & Assessment Analytics
          </h1>
          <p className="text-xs text-[#667085] mt-1">
            Track approved student evaluation scores and academic performance for your assigned subjects.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {/* Search Input */}
          <div className="relative">
            <Search className="h-3.5 w-3.5 absolute left-3 top-2.5 text-slate-400" />
            <input
              type="text"
              placeholder="Search USN or Student..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="rounded-xl border border-slate-200 bg-white pl-8 pr-3 py-2 text-xs font-medium text-[#14243A] focus:outline-none focus:ring-2 focus:ring-[#3659C9]"
            />
          </div>

          {/* Semester Filter */}
          <select
            value={selectedSemester}
            onChange={(e) => setSelectedSemester(e.target.value)}
            className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-bold text-[#14243A] focus:outline-none shadow-2xs"
          >
            <option value="ALL">All Semesters</option>
            {[1, 2, 3, 4, 5, 6, 7, 8].map((sem) => (
              <option key={sem} value={String(sem)}>
                Semester {sem}
              </option>
            ))}
          </select>

          {/* Subject Filter */}
          {subjectFilterOptions.length > 0 && (
            <select
              value={selectedSubjectCode}
              onChange={(e) => setSelectedSubjectCode(e.target.value)}
              className="rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-bold text-[#14243A] focus:outline-none shadow-2xs"
            >
              <option value="ALL">All Assigned Subjects</option>
              {subjectFilterOptions.map((s) => (
                <option key={s.code} value={s.code}>
                  {s.code} - {s.name}
                </option>
              ))}
            </select>
          )}
        </div>
      </div>

      {/* Roster or Empty State */}
      {loading ? (
        <div className="py-16 text-center text-xs font-bold text-[#14243A]">
          Loading student performance records...
        </div>
      ) : filteredAssessments.length === 0 ? (
        <div className="rounded-3xl border border-slate-200/90 bg-white p-12 text-center shadow-xs space-y-3">
          <TrendingUp className="mx-auto h-12 w-12 text-slate-300" />
          <h3 className="font-display text-base font-bold text-[#14243A]">
            No Approved Assessment Records Found
          </h3>
          <p className="text-xs text-[#667085] max-w-md mx-auto leading-relaxed">
            There are currently no approved student answer script evaluations recorded by you for the selected filter in{' '}
            {getDepartmentName(facultyProfile?.department)}. Once you evaluate and click{' '}
            <strong>Approve Final Marks</strong> in Answer Script Evaluation, the student&apos;s approved marks will appear here automatically.
          </p>
        </div>
      ) : (
        <div className="rounded-3xl border border-slate-200/90 bg-white overflow-hidden shadow-xs">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-extrabold uppercase tracking-wider text-[#667085]">
                  <th className="py-3 px-4">Student USN</th>
                  <th className="py-3 px-4">Student Name</th>
                  <th className="py-3 px-4">Sem / Sec</th>
                  <th className="py-3 px-4">Subject</th>
                  <th className="py-3 px-4">Assessment</th>
                  <th className="py-3 px-4">Marks Obtained</th>
                  <th className="py-3 px-4 text-center">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs text-[#14243A]">
                {filteredAssessments.map((item) => (
                  <tr key={item.id} className="hover:bg-slate-50 transition">
                    <td className="py-3.5 px-4 font-mono font-bold text-[#3659C9]">
                      {item.usn}
                    </td>
                    <td className="py-3.5 px-4 font-bold">{item.studentName}</td>
                    <td className="py-3.5 px-4 text-[#667085]">
                      Sem {item.semester} (Sec {item.section || 'A'})
                    </td>
                    <td className="py-3.5 px-4 font-semibold">
                      <span className="font-bold text-[#14243A]">{item.subjectCode}</span>
                      {item.subjectName && (
                        <span className="block text-[11px] font-normal text-[#667085]">
                          {item.subjectName}
                        </span>
                      )}
                    </td>
                    <td className="py-3.5 px-4 font-medium">{item.assessmentName || 'CIE 1'}</td>
                    <td className="py-3.5 px-4">
                      <span className="font-mono font-extrabold text-sm text-[#635BDB]">
                        {item.marksObtained} / {item.maxMarks || 40}
                      </span>
                      <span className="ml-1.5 text-[11px] font-semibold text-[#667085]">
                        ({item.percentage}%)
                      </span>
                      {item.countedQuestions && item.countedQuestions.length > 0 && (
                        <span className="block text-[10px] font-bold text-indigo-700 mt-0.5">
                          Best 2: {item.countedQuestions.join(', ')}
                        </span>
                      )}
                    </td>
                    <td className="py-3.5 px-4 text-center">
                      <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 border border-emerald-200 px-2.5 py-0.5 text-[10px] font-bold text-[#268F83]">
                        <CheckCircle2 className="h-3 w-3" />
                        <span>Approved</span>
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
