import { useEffect, useState, useMemo } from 'react';
import {
  collection,
  doc,
  getDocs,
  onSnapshot,
   setDoc,
  updateDoc,
  addDoc,
  serverTimestamp,
} from 'firebase/firestore';
import { db } from './firebase';
import {
  areDepartmentsEqual,
  getDepartmentName,
  normalizeDepartmentId,
} from './departments';
import { invalidateProfileCache, normalizePersonName } from '../context/AuthContext';

export interface NormalizedFacultyRequest {
  id: string;
  uid: string;
  fullName: string;
  email: string;
  department: string;
  rawDepartment?: string;
  designation: string;
  roleRequested: string;
  status: 'PENDING' | 'APPROVED' | 'REJECTED' | 'OTHER';
  photoURL: string;
  profileImageUrl: string;
  notes?: string;
  rejectionReason?: string;
  reconsiderNotes?: string;
  createdAt?: any;
  requestDate?: any;
  processedAt?: any;
  processedByUid?: string;
  processedByName?: string;
  linkedRequestIds: string[];
}

export function cleanFacultyDisplayName(name?: string | null): string {
  if (!name) return '';
  return String(name)
    .replace(/^[\s:;,\-]+/, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function normalizeRequestStatus(
  status?: string | null
): 'PENDING' | 'APPROVED' | 'REJECTED' | 'OTHER' {
  const s = String(status || '').trim().toUpperCase();
  if (s === 'PENDING') return 'PENDING';
  if (s === 'APPROVED') return 'APPROVED';
  if (s === 'REJECTED') return 'REJECTED';
  return 'OTHER';
}

export function isValidFacultyRequestDoc(raw: Record<string, any> | null | undefined): boolean {
  if (!raw || typeof raw !== 'object') return false;
  const hasName = Boolean(cleanFacultyDisplayName(raw.fullName));
  const hasEmail = Boolean(String(raw.email || '').trim());
  return hasName || hasEmail;
}

export function matchesDepartmentScope(
  recordDept: string | null | undefined,
  targetDept: string | null | undefined,
  isSuperAdmin?: boolean
): boolean {
  const cleanTarget = String(targetDept || '').trim();
  if (
    !cleanTarget ||
    cleanTarget.toUpperCase() === 'ALL' ||
    cleanTarget === 'Institutional Administration'
  ) {
    return true;
  }
  if (isSuperAdmin && cleanTarget === 'Institutional Administration') {
    return true;
  }
  if (!recordDept) return false;
  return areDepartmentsEqual(recordDept, cleanTarget);
}

export function getTimestampSeconds(ts: any): number {
  if (!ts) return 0;
  if (typeof ts.seconds === 'number') return ts.seconds;
  if (typeof ts.toMillis === 'function') return Math.floor(ts.toMillis() / 1000);
  if (ts instanceof Date) return Math.floor(ts.getTime() / 1000);
  const parsed = Date.parse(String(ts));
  return Number.isNaN(parsed) ? 0 : Math.floor(parsed / 1000);
}

export function formatRequestTimestamp(ts: any, fallback = 'Recent'): string {
  const secs = getTimestampSeconds(ts);
  if (!secs) return fallback;
  return new Date(secs * 1000).toLocaleDateString();
}

export function normalizeFacultyRequestRecord(
  docId: string,
  raw: Record<string, any>
): NormalizedFacultyRequest {
  const cleanEmail = String(raw.email || '').trim().toLowerCase();
  const normDept =
    normalizeDepartmentId(raw.department) || String(raw.department || '').trim();
  const photo = String(raw.profileImageUrl || raw.photoURL || '').trim();

  return {
    id: docId,
    uid: String(raw.uid || docId).trim(),
    fullName: cleanFacultyDisplayName(raw.fullName) || 'Faculty Applicant',
    email: cleanEmail,
    department: normDept,
    rawDepartment: raw.department,
    designation: String(raw.designation || 'Assistant Professor').trim(),
    roleRequested: String(raw.roleRequested || 'FACULTY').trim().toUpperCase(),
    status: normalizeRequestStatus(raw.status),
    photoURL: photo,
    profileImageUrl: photo,
    notes: raw.notes || '',
    rejectionReason: raw.rejectionReason || '',
    reconsiderNotes: raw.reconsiderNotes || '',
    createdAt: raw.createdAt || raw.requestDate || null,
    requestDate: raw.requestDate || raw.createdAt || null,
    processedAt: raw.processedAt || null,
    processedByUid: raw.processedByUid || '',
    processedByName: raw.processedByName || '',
    linkedRequestIds: [docId],
  };
}

export function filterAndDeduplicateRequestsByStatus(
  rawDocs: Array<{ id: string; data: Record<string, any> }>,
  targetStatus: 'PENDING' | 'APPROVED' | 'REJECTED',
  departmentScope: string | null | undefined,
  isSuperAdmin?: boolean
): NormalizedFacultyRequest[] {
  const matching: NormalizedFacultyRequest[] = [];

  for (const item of rawDocs) {
    if (!isValidFacultyRequestDoc(item.data)) continue;
    const status = normalizeRequestStatus(item.data.status);
    if (status !== targetStatus) continue;
    if (!matchesDepartmentScope(item.data.department, departmentScope, isSuperAdmin)) {
      continue;
    }
    matching.push(normalizeFacultyRequestRecord(item.id, item.data));
  }

  // Sort newest first so primary record is the most recent one
  matching.sort((a, b) => {
    const tB = getTimestampSeconds(b.createdAt || b.requestDate || b.processedAt);
    const tA = getTimestampSeconds(a.createdAt || a.requestDate || a.processedAt);
    return tB - tA;
  });

  // Deduplicate records with identical email or uid within the same status
  const byKey = new Map<string, NormalizedFacultyRequest>();
  for (const req of matching) {
    const key = req.email
      ? `email:${req.email}`
      : req.uid
      ? `uid:${req.uid}`
      : `id:${req.id}`;
    const existing = byKey.get(key);
    if (!existing) {
      byKey.set(key, { ...req, linkedRequestIds: [req.id] });
    } else {
      if (!existing.linkedRequestIds.includes(req.id)) {
        existing.linkedRequestIds.push(req.id);
      }
      if (!existing.photoURL && req.photoURL) {
        existing.photoURL = req.photoURL;
        existing.profileImageUrl = req.profileImageUrl;
      }
      if (!existing.department && req.department) {
        existing.department = req.department;
      }
    }
  }

  return Array.from(byKey.values());
}

/**
 * Shared real-time hook for faculty_requests so DashboardLayout badge,
 * HodDashboard Pending Queue, RegistrationRequests, and RejectedFaculty
 * always use the exact same source of truth and stay synchronized.
 */
export function useFacultyRequestsByStatus(
  targetStatus: 'PENDING' | 'APPROVED' | 'REJECTED',
  departmentScope: string | null | undefined,
  isSuperAdmin?: boolean,
  enabled = true
) {
  const [rawDocs, setRawDocs] = useState<Array<{ id: string; data: Record<string, any> }>>([]);
  const [loading, setLoading] = useState<boolean>(enabled);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!enabled) {
      setRawDocs([]);
      setLoading(false);
      return;
    }

    setLoading(true);
    setError(null);

    const unsub = onSnapshot(
      collection(db, 'faculty_requests'),
      (snapshot) => {
        const docs = snapshot.docs.map((d) => ({
          id: d.id,
          data: d.data() as Record<string, any>,
        }));
        setRawDocs(docs);
        setLoading(false);
      },
      (err) => {
        console.error('Error listening to faculty_requests:', err);
        setError('Failed to synchronize faculty registration requests from database.');
        setLoading(false);
      }
    );

    return () => unsub();
  }, [enabled]);

  const requests = useMemo(
    () =>
      filterAndDeduplicateRequestsByStatus(
        rawDocs,
        targetStatus,
        departmentScope,
        isSuperAdmin
      ),
    [rawDocs, targetStatus, departmentScope, isSuperAdmin]
  );

  return {
    requests,
    count: requests.length,
    loading,
    error,
  };
}

/**
 * Deduplicates and normalizes /faculty collection documents so partial profile
 * documents or duplicate UIDs for the same person do not produce duplicate rows
 * or broken 'Unknown' status rows.
 */
export function normalizeAndDeduplicateFacultyRoster(
  rawDocs: Array<{ id: string; data: Record<string, any> }>,
  departmentScope: string | null | undefined,
  isSuperAdmin?: boolean,
  onlyActive = false
): any[] {
  // First, group documents that belong to the same faculty person (by email or normalized fullName)
  const personGroups = new Map<string, Array<{ id: string; data: Record<string, any> }>>();

  // Pass 1: index by email or uid
  const emailByNormName = new Map<string, string>();
  for (const docItem of rawDocs) {
    const raw = docItem.data || {};
    const cleanEmail = String(raw.email || '').trim().toLowerCase();
    const normName = normalizePersonName(cleanFacultyDisplayName(raw.fullName));
    if (cleanEmail && normName) {
      emailByNormName.set(normName, cleanEmail);
    }
  }

  for (const docItem of rawDocs) {
    const raw = docItem.data || {};
    const cleanEmail = String(raw.email || '').trim().toLowerCase();
    const normName = normalizePersonName(cleanFacultyDisplayName(raw.fullName));
    if (!cleanEmail && !normName) continue;

    const resolvedEmail = cleanEmail || (normName ? emailByNormName.get(normName) || '' : '');
    const groupKey = resolvedEmail
      ? `email:${resolvedEmail}`
      : normName
      ? `name:${normName}`
      : `id:${docItem.id}`;

    const list = personGroups.get(groupKey) || [];
    list.push(docItem);
    personGroups.set(groupKey, list);
  }

  const scoreFacultyDoc = (item: { id: string; data: Record<string, any> }): number => {
    const d = item.data || {};
    let score = 0;
    const st = String(d.status || '').trim().toUpperCase();
    if (st === 'ACTIVE' || st === 'APPROVED') score += 100;
    else if (st === 'RESIGNED' || st === 'TRANSFERRED' || st === 'INACTIVE') score += 60;
    else if (st === 'PENDING' || st === 'REJECTED') score += 20;
    if (d.email) score += 30;
    if (d.department) score += 25;
    if (Array.isArray(d.subjects) && d.subjects.length > 0) score += 40;
    if (d.profileImageUrl || d.photoURL) score += 10;
    return score;
  };

  const results: any[] = [];

  for (const [, group] of personGroups.entries()) {
    group.sort((a, b) => scoreFacultyDoc(b) - scoreFacultyDoc(a));
    const primary = group[0];
    const pData = primary.data || {};

    // Skip orphan partial docs that have no status and no email
    const rawStatus = String(
      pData.status ||
        group.find((g) => g.data?.status)?.data?.status ||
        ''
    )
      .trim()
      .toUpperCase();
    const mergedEmail = String(
      pData.email || group.find((g) => g.data?.email)?.data?.email || ''
    )
      .trim()
      .toLowerCase();

    if (!rawStatus && !mergedEmail) {
      continue;
    }

    const effectiveStatus = rawStatus === 'APPROVED' ? 'ACTIVE' : rawStatus || 'ACTIVE';

    if (onlyActive && effectiveStatus !== 'ACTIVE') {
      continue;
    }

    // Do not show unapproved PENDING/REJECTED registration placeholders in Faculty Directory unless explicitly active/departed
    if (!onlyActive && (effectiveStatus === 'PENDING' || effectiveStatus === 'REJECTED')) {
      continue;
    }

    const rawDept =
      pData.department ||
      group.find((g) => g.data?.department)?.data?.department ||
      '';
    const normDept = normalizeDepartmentId(rawDept) || String(rawDept || '').trim();

    if (!matchesDepartmentScope(normDept, departmentScope, isSuperAdmin)) {
      continue;
    }

    // Merge subjects across grouped docs
    const mergedSubjects: any[] = [];
    const seenSubCodes = new Set<string>();
    for (const g of group) {
      if (Array.isArray(g.data?.subjects)) {
        for (const sub of g.data.subjects) {
          const code =
            typeof sub === 'string'
              ? sub.trim().toUpperCase()
              : String(sub?.code || sub?.name || '').trim().toUpperCase();
          if (code && !seenSubCodes.has(code)) {
            seenSubCodes.add(code);
            mergedSubjects.push(sub);
          }
        }
      }
    }

    const mergedPhoto =
      pData.profileImageUrl ||
      pData.photoURL ||
      group.find((g) => g.data?.profileImageUrl || g.data?.photoURL)?.data?.profileImageUrl ||
      group.find((g) => g.data?.profileImageUrl || g.data?.photoURL)?.data?.photoURL ||
      '';

    const mergedName =
      cleanFacultyDisplayName(
        pData.fullName || group.find((g) => g.data?.fullName)?.data?.fullName
      ) || 'Faculty Member';

    const mergedDesignation =
      pData.designation ||
      group.find((g) => g.data?.designation)?.data?.designation ||
      'Assistant Professor';

    results.push({
      ...pData,
      id: primary.id,
      uid: pData.uid || primary.id,
      linkedDocIds: group.map((g) => g.id),
      fullName: mergedName,
      email: mergedEmail,
      department: normDept,
      designation: mergedDesignation,
      status: effectiveStatus,
      subjects: mergedSubjects,
      photoURL: mergedPhoto,
      profileImageUrl: mergedPhoto,
    });
  }

  results.sort((a, b) => String(a.fullName || '').localeCompare(String(b.fullName || '')));
  return results;
}

/**
 * Approves a pending faculty registration request, updates any duplicate pending
 * requests for the same person, and updates/creates a single Approved Faculty
 * record in /faculty without creating duplicates.
 */
export async function approveFacultyRegistrationRequest(params: {
  request: NormalizedFacultyRequest;
  actorUid?: string | null;
  actorEmail?: string | null;
  actorName?: string | null;
}): Promise<void> {
  const { request, actorUid, actorEmail, actorName } = params;
  const cleanEmail = String(request.email || '').trim().toLowerCase();
  const cleanName = cleanFacultyDisplayName(request.fullName) || 'Faculty Member';
  const canonicalDept =
    normalizeDepartmentId(request.department) || String(request.department || 'aiml').trim();
  const reqNormName = normalizePersonName(cleanName);

  // 1. Inspect existing faculty_requests and faculty documents to prevent duplicates
  const [allReqSnap, allFacSnap] = await Promise.all([
    getDocs(collection(db, 'faculty_requests')),
    getDocs(collection(db, 'faculty')),
  ]);

  const requestIdsToApprove = new Set<string>([
    request.id,
    ...(request.linkedRequestIds || []),
  ]);

  for (const rDoc of allReqSnap.docs) {
    const rData = rDoc.data();
    const rStatus = normalizeRequestStatus(rData.status);
    if (rStatus !== 'PENDING') continue;
    const rEmail = String(rData.email || '').trim().toLowerCase();
    const rUid = String(rData.uid || rDoc.id).trim();
    if (
      (cleanEmail && rEmail === cleanEmail) ||
      (request.uid && (rUid === request.uid || rDoc.id === request.uid))
    ) {
      requestIdsToApprove.add(rDoc.id);
    }
  }

  // 2. Update all matching PENDING request documents in faculty_requests to APPROVED
  await Promise.all(
    Array.from(requestIdsToApprove).map((reqId) =>
      updateDoc(doc(db, 'faculty_requests', reqId), {
        status: 'APPROVED',
        department: canonicalDept,
        fullName: cleanName,
        processedAt: serverTimestamp(),
        processedByUid: actorUid || '',
        processedByName: actorName || actorEmail || 'HOD',
      })
    )
  );

  // 3. Find if a faculty record already exists in /faculty for this person (by UID, doc ID, or email)
  const matchingFacultyDocs: Array<{ id: string; data: Record<string, any> }> = [];
  for (const fDoc of allFacSnap.docs) {
    const fData = fDoc.data();
    const fEmail = String(fData.email || '').trim().toLowerCase();
    const fUid = String(fData.uid || fDoc.id).trim();
    const fNormName = normalizePersonName(cleanFacultyDisplayName(fData.fullName));
    const fDept = normalizeDepartmentId(fData.department);

    const isDirectMatch =
      fDoc.id === request.id ||
      (request.uid && (fDoc.id === request.uid || fUid === request.uid)) ||
      (cleanEmail && fEmail === cleanEmail);

    const isSamePersonInDept =
      Boolean(
        reqNormName &&
          fNormName === reqNormName &&
          (!fDept || fDept === canonicalDept) &&
          (!fEmail || !cleanEmail || fEmail === cleanEmail)
      );

    if (isDirectMatch || isSamePersonInDept) {
      matchingFacultyDocs.push({ id: fDoc.id, data: fData });
    }
  }

  // Pick the best existing /faculty document ID if one exists, otherwise use request.uid || request.id
  let targetFacultyId = request.uid || request.id;
  let existingSubjects: any[] = [];
  let existingPhoto = request.profileImageUrl || request.photoURL || '';
  let existingDesignation = request.designation || 'Assistant Professor';

  if (matchingFacultyDocs.length > 0) {
    matchingFacultyDocs.sort((a, b) => {
      const score = (item: { id: string; data: Record<string, any> }) => {
        let s = 0;
        const st = String(item.data.status || '').trim().toUpperCase();
        if (st === 'ACTIVE' || st === 'APPROVED') s += 100;
        if (Array.isArray(item.data.subjects) && item.data.subjects.length > 0) s += 50;
        if (item.data.email && String(item.data.email).toLowerCase() === cleanEmail) s += 40;
        if (item.id === request.uid) s += 30;
        return s;
      };
      return score(b) - score(a);
    });

    const primaryExisting = matchingFacultyDocs[0];
    targetFacultyId = primaryExisting.id;

    // Preserve any allocated subjects and profile photos across matching docs
    const seenCodes = new Set<string>();
    for (const m of matchingFacultyDocs) {
      if (Array.isArray(m.data.subjects)) {
        for (const sub of m.data.subjects) {
          const code =
            typeof sub === 'string'
              ? sub.trim().toUpperCase()
              : String(sub?.code || sub?.name || '').trim().toUpperCase();
          if (code && !seenCodes.has(code)) {
            seenCodes.add(code);
            existingSubjects.push(sub);
          }
        }
      }
      if (!existingPhoto && (m.data.profileImageUrl || m.data.photoURL)) {
        existingPhoto = m.data.profileImageUrl || m.data.photoURL;
      }
    }

    if (primaryExisting.data.designation) {
      existingDesignation = primaryExisting.data.designation;
    }
  }

  // 4. Persist or update the single canonical /faculty record
  await setDoc(
    doc(db, 'faculty', targetFacultyId),
    {
      uid: targetFacultyId,
      fullName: cleanName,
      email: cleanEmail,
      department: canonicalDept,
      designation: existingDesignation,
      role: 'FACULTY',
      status: 'ACTIVE',
      photoURL: existingPhoto,
      profileImageUrl: existingPhoto,
      subjects: existingSubjects,
      approvedAt: serverTimestamp(),
      approvedByUid: actorUid || '',
      updatedAt: serverTimestamp(),
    },
    { merge: true }
  );

  // 5. Create Audit Log & Notification
  await Promise.all([
    addDoc(collection(db, 'audit_logs'), {
      actorUid: actorUid || '',
      actorEmail: actorEmail || '',
      action: 'APPROVE_FACULTY_REQUEST',
      targetEntity: 'FacultyRequest',
      targetId: request.id,
      details: `Approved ${cleanName} (${cleanEmail}) for department ${canonicalDept}`,
      timestamp: serverTimestamp(),
    }),
    addDoc(collection(db, 'notifications'), {
      recipientUid: actorUid || '',
      department: canonicalDept,
      title: 'Faculty Request Approved',
      message: `Approved ${cleanName} for ${getDepartmentName(canonicalDept)} faculty roster.`,
      isRead: false,
      createdAt: serverTimestamp(),
    }),
  ]);

  invalidateProfileCache();
}

/**
 * Rejects a pending faculty registration request, updates any duplicate pending
 * requests for the same person, and marks any pending /faculty placeholder as REJECTED.
 */
export async function rejectFacultyRegistrationRequest(params: {
  request: NormalizedFacultyRequest;
  rejectionReason: string;
  actorUid?: string | null;
  actorEmail?: string | null;
  actorName?: string | null;
}): Promise<void> {
  const { request, rejectionReason, actorUid, actorEmail, actorName } = params;
  const cleanEmail = String(request.email || '').trim().toLowerCase();
  const cleanName = cleanFacultyDisplayName(request.fullName) || 'Faculty Applicant';
  const canonicalDept =
    normalizeDepartmentId(request.department) || String(request.department || 'aiml').trim();
  const finalReason =
    rejectionReason.trim() || 'Did not fulfill departmental verification criteria.';

  const [allReqSnap, allFacSnap] = await Promise.all([
    getDocs(collection(db, 'faculty_requests')),
    getDocs(collection(db, 'faculty')),
  ]);

  const requestIdsToReject = new Set<string>([
    request.id,
    ...(request.linkedRequestIds || []),
  ]);

  for (const rDoc of allReqSnap.docs) {
    const rData = rDoc.data();
    const rStatus = normalizeRequestStatus(rData.status);
    if (rStatus !== 'PENDING') continue;
    const rEmail = String(rData.email || '').trim().toLowerCase();
    const rUid = String(rData.uid || rDoc.id).trim();
    if (
      (cleanEmail && rEmail === cleanEmail) ||
      (request.uid && (rUid === request.uid || rDoc.id === request.uid))
    ) {
      requestIdsToReject.add(rDoc.id);
    }
  }

  // 1. Update all matching PENDING request documents in faculty_requests to REJECTED
  await Promise.all(
    Array.from(requestIdsToReject).map((reqId) =>
      updateDoc(doc(db, 'faculty_requests', reqId), {
        status: 'REJECTED',
        department: canonicalDept,
        fullName: cleanName,
        rejectionReason: finalReason,
        processedAt: serverTimestamp(),
        processedByUid: actorUid || '',
        processedByName: actorName || actorEmail || 'HOD',
      })
    )
  );

  // 2. If there is a PENDING placeholder record in /faculty for this applicant (and no ACTIVE record), mark it REJECTED
  const pendingFacultyIds: string[] = [];
  for (const fDoc of allFacSnap.docs) {
    const fData = fDoc.data();
    const fStatus = String(fData.status || '').trim().toUpperCase();
    const fEmail = String(fData.email || '').trim().toLowerCase();
    const fUid = String(fData.uid || fDoc.id).trim();
    if (
      fStatus === 'PENDING' &&
      (fDoc.id === request.id ||
        fDoc.id === request.uid ||
        fUid === request.uid ||
        (cleanEmail && fEmail === cleanEmail))
    ) {
      pendingFacultyIds.push(fDoc.id);
    }
  }

  if (pendingFacultyIds.length > 0) {
    await Promise.all(
      pendingFacultyIds.map((fId) =>
        updateDoc(doc(db, 'faculty', fId), {
          status: 'REJECTED',
          rejectionReason: finalReason,
          updatedAt: serverTimestamp(),
        })
      )
    );
  }

  // 3. Create Audit Log
  await addDoc(collection(db, 'audit_logs'), {
    actorUid: actorUid || '',
    actorEmail: actorEmail || '',
    action: 'REJECT_FACULTY_REQUEST',
    targetEntity: 'FacultyRequest',
    targetId: request.id,
    details: `Rejected ${cleanName} (${cleanEmail}). Reason: ${finalReason}`,
    timestamp: serverTimestamp(),
  });

  invalidateProfileCache();
}
