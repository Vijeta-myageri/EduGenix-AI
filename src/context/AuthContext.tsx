import React, { createContext, useContext, useEffect, useState } from 'react';
import { onAuthStateChanged, User, signOut } from 'firebase/auth';
import { doc, getDoc, collection, getDocs, limit, onSnapshot, query, updateDoc, where } from 'firebase/firestore';
import { auth, db } from '../lib/firebase';
import { findStudentByUidOrEmail } from '../lib/studentAuthService';
import { normalizeDepartmentId } from '../lib/nominalRollParser';

export function normalizePersonName(name?: string | null): string {
  return String(name || '')
    .toLowerCase()
    .replace(/\b(dr|prof|mr|mrs|ms|sri|smt)\.?\b/g, '')
    .replace(/[^a-z0-9]/g, '')
    .trim();
}

export function getFacultyCandidateUids(
  userUid?: string | null,
  facultyProfile?: FacultyProfile | null,
  adminProfile?: AdminProfile | null
): string[] {
  const set = new Set<string>();
  if (facultyProfile?.uid) set.add(String(facultyProfile.uid).trim());
  if (Array.isArray(facultyProfile?.linkedUids)) {
    for (const id of facultyProfile.linkedUids) {
      if (id && String(id).trim()) set.add(String(id).trim());
    }
  }
  if (userUid && String(userUid).trim()) set.add(String(userUid).trim());
  if (adminProfile?.uid && String(adminProfile.uid).trim()) set.add(String(adminProfile.uid).trim());
  return Array.from(set);
}

export function isSubjectAssignedToFaculty(
  subject: Record<string, any> | null | undefined,
  userUid?: string | null,
  facultyProfile?: FacultyProfile | null,
  adminProfile?: AdminProfile | null
): boolean {
  if (!subject) return false;
  const candidateUids = getFacultyCandidateUids(userUid, facultyProfile, adminProfile);
  const assignedUid = String(subject.assignedFacultyUid || '').trim();
  if (assignedUid && candidateUids.includes(assignedUid)) {
    return true;
  }

  const subCode = String(subject.code || '').trim().toUpperCase();
  if (
    subCode &&
    Array.isArray(facultyProfile?.subjects) &&
    facultyProfile.subjects.some((s) => String(s?.code || '').trim().toUpperCase() === subCode)
  ) {
    return true;
  }

  const assignedNormName = normalizePersonName(subject.assignedFacultyName);
  const facNormName = normalizePersonName(facultyProfile?.fullName || adminProfile?.fullName);
  if (assignedNormName && facNormName && assignedNormName === facNormName) {
    const subDept = normalizeDepartmentId(subject.department);
    const facDept = normalizeDepartmentId(facultyProfile?.department || adminProfile?.department);
    if (!subDept || !facDept || subDept === facDept) {
      return true;
    }
  }

  return false;
}

export function isRecordOwnedByFaculty(
  record: Record<string, any> | null | undefined,
  assignedSubjectCodes: Set<string> | string[],
  userUid?: string | null,
  facultyProfile?: FacultyProfile | null,
  adminProfile?: AdminProfile | null
): boolean {
  if (!record) return false;
  const candidateUids = getFacultyCandidateUids(userUid, facultyProfile, adminProfile);
  const recUid = String(record.facultyUid || '').trim();
  if (recUid && candidateUids.includes(recUid)) {
    return true;
  }

  const recCode = String(record.subjectCode || '').trim().toUpperCase();
  const hasCode =
    assignedSubjectCodes instanceof Set
      ? assignedSubjectCodes.has(recCode)
      : Array.isArray(assignedSubjectCodes) &&
        assignedSubjectCodes.some((c) => String(c || '').trim().toUpperCase() === recCode);
  if (recCode && hasCode) {
    return true;
  }

  const recNormName = normalizePersonName(record.facultyName);
  const facNormName = normalizePersonName(facultyProfile?.fullName || adminProfile?.fullName);
  if (recNormName && facNormName && recNormName === facNormName) {
    return true;
  }

  return false;
}

const PROFILE_CACHE_TTL_MS = 20_000;
const adminProfileCache = new Map<string, { record: AdminProfile | null; expiresAt: number }>();
const facultyProfileCache = new Map<string, { record: FacultyProfile | null; expiresAt: number }>();
const inFlightAdminLookups = new Map<string, Promise<AdminProfile | null>>();
const inFlightFacultyLookups = new Map<string, Promise<FacultyProfile | null>>();

let cachedFacultyCollectionDocs: {
  docs: Array<{ id: string; data: Record<string, any> }>;
  expiresAt: number;
} | null = null;

async function getCachedFacultyDocs(): Promise<Array<{ id: string; data: Record<string, any> }>> {
  if (cachedFacultyCollectionDocs && cachedFacultyCollectionDocs.expiresAt > Date.now()) {
    return cachedFacultyCollectionDocs.docs;
  }
  const snap = await getDocs(collection(db, 'faculty'));
  const docs = snap.docs.map((d) => ({ id: d.id, data: d.data() }));
  cachedFacultyCollectionDocs = {
    docs,
    expiresAt: Date.now() + 15_000,
  };
  return docs;
}

export function invalidateProfileCache() {
  adminProfileCache.clear();
  facultyProfileCache.clear();
  cachedFacultyCollectionDocs = null;
}

function buildAdminProfileFromRaw(
  raw: Record<string, any>,
  docId: string,
  fallbackEmail: string
): AdminProfile {
  const role: 'HOD' | 'SUPER_ADMIN' =
    String(raw.role || 'HOD').trim().toUpperCase() === 'SUPER_ADMIN'
      ? 'SUPER_ADMIN'
      : 'HOD';
  const status = (String(raw.status || 'ACTIVE').trim().toUpperCase() ||
    'ACTIVE') as AdminProfile['status'];
  const dept =
    role === 'SUPER_ADMIN' || raw.department === 'Institutional Administration'
      ? 'Institutional Administration'
      : normalizeDepartmentId(raw.department) || raw.department || '';
  return {
    ...(raw as AdminProfile),
    uid: raw.uid || docId,
    email: String(raw.email || fallbackEmail).trim().toLowerCase(),
    role,
    status,
    department: dept,
  };
}

export async function findAdminProfileRecord(
  uid?: string | null,
  email?: string | null
): Promise<AdminProfile | null> {
  const cleanUid = (uid || '').trim();
  const cleanEmail = (email || '')
    .replace(/[\u200B-\u200D\uFEFF]/g, '')
    .trim()
    .replace(/\s+/g, '')
    .toLowerCase();

  const cacheKey = `${cleanUid}|${cleanEmail}`;
  const cached = adminProfileCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.record;
  }
  if (cleanEmail && !cleanUid) {
    for (const [k, v] of adminProfileCache.entries()) {
      if (k.endsWith(`|${cleanEmail}`) && v.expiresAt > Date.now() && v.record) {
        return v.record;
      }
    }
  }

  const inFlight = inFlightAdminLookups.get(cacheKey);
  if (inFlight) return inFlight;

  const lookupPromise = (async (): Promise<AdminProfile | null> => {
    const saveToCache = (record: AdminProfile | null) => {
      const expiresAt = Date.now() + PROFILE_CACHE_TTL_MS;
      adminProfileCache.set(cacheKey, { record, expiresAt });
      if (cleanEmail) {
        adminProfileCache.set(`|${cleanEmail}`, { record, expiresAt });
      }
      if (record?.uid) {
        adminProfileCache.set(`${record.uid}|${record.email || cleanEmail}`, { record, expiresAt });
      }
      return record;
    };

    try {
      // 1 & 2. Fast-path: Run direct UID document lookup and indexed email query in parallel
      const [uidSnap, emailSnap] = await Promise.all([
        cleanUid ? getDoc(doc(db, 'admins', cleanUid)).catch(() => null) : Promise.resolve(null),
        cleanEmail
          ? getDocs(query(collection(db, 'admins'), where('email', '==', cleanEmail))).catch(
              () => null
            )
          : Promise.resolve(null),
      ]);

      if (uidSnap && uidSnap.exists()) {
        const built = buildAdminProfileFromRaw(uidSnap.data(), uidSnap.id, cleanEmail);
        if (built.department) {
          return saveToCache(built);
        }
        // Enrich missing department/role from sibling /admins or /faculty documents for the same person
        const [allAdminsSnap, facDocs] = await Promise.all([
          getDocs(collection(db, 'admins')).catch(() => null),
          getCachedFacultyDocs().catch(() => []),
        ]);
        const targetNormName = normalizePersonName(built.fullName);
        if (allAdminsSnap) {
          for (const d of allAdminsSnap.docs) {
            if (d.id === uidSnap.id) continue;
            const raw = d.data();
            const sibDept = normalizeDepartmentId(raw.department) || raw.department || '';
            if (
              sibDept &&
              ((targetNormName && normalizePersonName(raw.fullName) === targetNormName) ||
                (cleanEmail && String(raw.email || '').trim().toLowerCase() === cleanEmail))
            ) {
              built.department = sibDept;
              if (!built.email && raw.email) built.email = String(raw.email).trim().toLowerCase();
              break;
            }
          }
        }
        if (!built.department && Array.isArray(facDocs)) {
          for (const f of facDocs) {
            const raw = f.data;
            const fDept = normalizeDepartmentId(raw.department) || raw.department || '';
            const fEmail = String(raw.email || '').trim().toLowerCase();
            const fUid = String(raw.uid || f.id || '').trim();
            if (
              fDept &&
              ((cleanUid && (f.id === cleanUid || fUid === cleanUid)) ||
                (cleanEmail && fEmail === cleanEmail) ||
                (targetNormName && normalizePersonName(raw.fullName) === targetNormName))
            ) {
              built.department = fDept;
              break;
            }
          }
        }
        return saveToCache(built);
      }

      if (emailSnap && !emailSnap.empty) {
        const docSnap = emailSnap.docs[0];
        return saveToCache(buildAdminProfileFromRaw(docSnap.data(), docSnap.id, cleanEmail));
      }

      // 3. Fallback scan of /admins for case-insensitive email or uid field match
      const allAdminsSnap = await getDocs(collection(db, 'admins'));
      for (const d of allAdminsSnap.docs) {
        const raw = d.data();
        const docEmail = String(raw.email || '').trim().toLowerCase();
        const docUid = String(raw.uid || d.id || '').trim();
        if ((cleanUid && docUid === cleanUid) || (cleanEmail && docEmail === cleanEmail)) {
          return saveToCache(buildAdminProfileFromRaw(raw, d.id, docEmail || cleanEmail));
        }
      }

      // 4. Check if cleanEmail or uid is a linked HOD registration in /faculty_requests (roleRequested === 'HOD')
      // or a dual-role user in /faculty that maps to an active HOD record in /admins
      if ((cleanEmail || cleanUid) && !allAdminsSnap.empty) {
        const [reqSnap, facDocs] = await Promise.all([
          getDocs(collection(db, 'faculty_requests')),
          getCachedFacultyDocs(),
        ]);

        for (const reqDoc of reqSnap.docs) {
          const reqData = reqDoc.data();
          const reqEmail = String(reqData.email || '').trim().toLowerCase();
          const reqRole = String(reqData.roleRequested || '').trim().toUpperCase();
          if (reqEmail === cleanEmail && reqRole === 'HOD') {
            const reqNormName = normalizePersonName(reqData.fullName);
            const reqDept = normalizeDepartmentId(reqData.department);
            const emailPrefix = cleanEmail.split('@')[0];

            for (const adminDoc of allAdminsSnap.docs) {
              const raw = adminDoc.data();
              const adminNormName = normalizePersonName(raw.fullName);
              const adminDept = normalizeDepartmentId(raw.department);
              const adminEmail = String(raw.email || '').trim().toLowerCase();
              const adminPrefix = adminEmail.split('@')[0];

              if (
                (reqNormName && adminNormName === reqNormName) ||
                (emailPrefix && adminPrefix === emailPrefix && (!reqDept || adminDept === reqDept))
              ) {
                return saveToCache(buildAdminProfileFromRaw(raw, adminDoc.id, adminEmail));
              }
            }
          }
        }

        // Also check if the user authenticated with a dual-role Faculty account that belongs to the same person as an active HOD
        for (const facDoc of facDocs) {
          const facData = facDoc.data;
          const facEmail = String(facData.email || '').trim().toLowerCase();
          const facUid = String(facData.uid || facDoc.id || '').trim();
          if ((cleanUid && facUid === cleanUid) || (cleanEmail && facEmail === cleanEmail)) {
            const facNormName = normalizePersonName(facData.fullName);
            const facDept = normalizeDepartmentId(facData.department);
            for (const adminDoc of allAdminsSnap.docs) {
              const raw = adminDoc.data();
              const adminNormName = normalizePersonName(raw.fullName);
              const adminDept = normalizeDepartmentId(raw.department);
              const adminEmail = String(raw.email || '').trim().toLowerCase();
              if (
                facNormName &&
                adminNormName === facNormName &&
                (!facDept || adminDept === facDept)
              ) {
                return saveToCache(buildAdminProfileFromRaw(raw, adminDoc.id, adminEmail));
              }
            }
          }
        }
      }
    } catch (err) {
      console.warn('Notice looking up admin profile:', err);
    }

    return saveToCache(null);
  })().finally(() => {
    inFlightAdminLookups.delete(cacheKey);
  });

  inFlightAdminLookups.set(cacheKey, lookupPromise);
  return lookupPromise;
}

export async function findFacultyProfileRecord(
  uid?: string | null,
  email?: string | null,
  preloadedAdmin?: AdminProfile | null
): Promise<FacultyProfile | null> {
  const cleanUid = (uid || '').trim();
  const cleanEmail = (email || '')
    .replace(/[\u200B-\u200D\uFEFF]/g, '')
    .trim()
    .replace(/\s+/g, '')
    .toLowerCase();

  const cacheKey = `${cleanUid}|${cleanEmail}`;
  const cached = facultyProfileCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.record;
  }
  if (cleanEmail && !cleanUid) {
    for (const [k, v] of facultyProfileCache.entries()) {
      if (k.endsWith(`|${cleanEmail}`) && v.expiresAt > Date.now() && v.record) {
        return v.record;
      }
    }
  }

  const inFlight = inFlightFacultyLookups.get(cacheKey);
  if (inFlight) return inFlight;

  const scoreFacultyDoc = (raw: Record<string, any>): number => {
    let score = 0;
    const st = String(raw.status || '').trim().toUpperCase();
    if (st === 'ACTIVE' || st === 'APPROVED') score += 50;
    if (raw.email) score += 20;
    if (raw.department) score += 15;
    if (Array.isArray(raw.subjects) && raw.subjects.length > 0) score += 30;
    if (raw.designation) score += 5;
    return score;
  };

  const lookupPromise = (async (): Promise<FacultyProfile | null> => {
    const saveToCache = (record: FacultyProfile | null) => {
      const expiresAt = Date.now() + PROFILE_CACHE_TTL_MS;
      facultyProfileCache.set(cacheKey, { record, expiresAt });
      if (cleanEmail) {
        facultyProfileCache.set(`|${cleanEmail}`, { record, expiresAt });
      }
      if (record?.uid) {
        facultyProfileCache.set(`${record.uid}|${record.email || cleanEmail}`, { record, expiresAt });
      }
      return record;
    };

    try {
      const [allFacDocs, matchedAdmin] = await Promise.all([
        getCachedFacultyDocs(),
        preloadedAdmin !== undefined
          ? Promise.resolve(preloadedAdmin)
          : findAdminProfileRecord(cleanUid, cleanEmail),
      ]);

      const adminNormName = matchedAdmin ? normalizePersonName(matchedAdmin.fullName) : '';
      const adminDept = matchedAdmin ? normalizeDepartmentId(matchedAdmin.department) : '';
      const adminEmailPrefix = matchedAdmin
        ? String(matchedAdmin.email || '').split('@')[0].toLowerCase()
        : '';

      // First pass: find direct matches by UID or email in /faculty
      let targetPersonNormName = adminNormName;
      let targetPersonDept = adminDept;
      const matchedDocs: Array<{ id: string; data: Record<string, any> }> = [];

      for (const d of allFacDocs) {
        const raw = d.data;
        const docEmail = String(raw.email || '').trim().toLowerCase();
        const docUid = String(raw.uid || d.id || '').trim();
        const facNormName = normalizePersonName(raw.fullName);
        const facDept = normalizeDepartmentId(raw.department);
        const facEmailPrefix = docEmail.split('@')[0];

        const isDirectMatch =
          Boolean(cleanUid && (d.id === cleanUid || docUid === cleanUid)) ||
          Boolean(cleanEmail && docEmail === cleanEmail);

        const isDualRoleAdminMatch =
          Boolean(
            matchedAdmin &&
              String(matchedAdmin.status || 'ACTIVE').toUpperCase() === 'ACTIVE' &&
              ((adminNormName &&
                facNormName === adminNormName &&
                (!adminDept || !facDept || facDept === adminDept)) ||
                (adminEmailPrefix &&
                  facEmailPrefix === adminEmailPrefix &&
                  (!adminDept || !facDept || facDept === adminDept)))
          );

        if (isDirectMatch || isDualRoleAdminMatch) {
          matchedDocs.push({ id: d.id, data: raw });
          if (facNormName && !targetPersonNormName) {
            targetPersonNormName = facNormName;
          }
          if (facDept && !targetPersonDept) {
            targetPersonDept = facDept;
          }
        }
      }

      // Second pass: include any sibling /faculty document for the exact same person name + department
      if (targetPersonNormName) {
        for (const d of allFacDocs) {
          if (matchedDocs.some((m) => m.id === d.id)) continue;
          const raw = d.data;
          const facNormName = normalizePersonName(raw.fullName);
          const facDept = normalizeDepartmentId(raw.department);
          if (
            facNormName === targetPersonNormName &&
            (!targetPersonDept || !facDept || facDept === targetPersonDept)
          ) {
            matchedDocs.push({ id: d.id, data: raw });
          }
        }
      }

      if (matchedDocs.length > 0) {
        matchedDocs.sort((a, b) => scoreFacultyDoc(b.data) - scoreFacultyDoc(a.data));
        const primary = matchedDocs[0];
        const raw = primary.data;

        const linkedUidsSet = new Set<string>();
        for (const m of matchedDocs) {
          if (m.id) linkedUidsSet.add(m.id);
          if (m.data.uid) linkedUidsSet.add(String(m.data.uid).trim());
        }
        if (cleanUid) linkedUidsSet.add(cleanUid);
        if (matchedAdmin?.uid) linkedUidsSet.add(matchedAdmin.uid);

        const mergedSubjects: NonNullable<FacultyProfile['subjects']> = [];
        const seenCodes = new Set<string>();
        for (const m of matchedDocs) {
          if (Array.isArray(m.data.subjects)) {
            for (const s of m.data.subjects) {
              const c = String(s?.code || '').trim().toUpperCase();
              if (c && !seenCodes.has(c)) {
                seenCodes.add(c);
                mergedSubjects.push(s);
              }
            }
          }
        }

        const mergedPhoto =
          raw.profileImageUrl ||
          raw.photoURL ||
          matchedDocs.find((m) => m.data.profileImageUrl || m.data.photoURL)?.data
            .profileImageUrl ||
          matchedDocs.find((m) => m.data.profileImageUrl || m.data.photoURL)?.data.photoURL ||
          matchedAdmin?.profileImageUrl ||
          matchedAdmin?.photoURL ||
          '';

        const status = (String(raw.status || 'ACTIVE').trim().toUpperCase() ||
          'ACTIVE') as FacultyProfile['status'];
        const dept =
          normalizeDepartmentId(raw.department || matchedAdmin?.department) ||
          raw.department ||
          matchedAdmin?.department ||
          '';

        return saveToCache({
          ...(raw as FacultyProfile),
          uid: raw.uid || primary.id,
          linkedUids: Array.from(linkedUidsSet),
          fullName: raw.fullName || matchedAdmin?.fullName || 'Faculty Member',
          email: String(raw.email || matchedAdmin?.email || cleanEmail)
            .trim()
            .toLowerCase(),
          department: dept,
          designation:
            raw.designation || matchedAdmin?.designation || 'Associate Professor',
          role: 'FACULTY',
          status,
          subjects: mergedSubjects,
          profileImageUrl: mergedPhoto,
          photoURL: mergedPhoto,
        });
      }

      // 4b. Check if an active HOD has an explicit dual-role flag or assigned subjects in /subjects
      if (matchedAdmin && String(matchedAdmin.status || 'ACTIVE').toUpperCase() === 'ACTIVE') {
        const rawAdminAny = matchedAdmin as Record<string, any>;
        const hasExplicitFacultyFlag =
          rawAdminAny.isFaculty === true ||
          rawAdminAny.alsoFaculty === true ||
          (Array.isArray(rawAdminAny.roles) &&
            rawAdminAny.roles.some((r: any) => String(r).toUpperCase() === 'FACULTY'));

        let hasAssignedSubjects = false;
        if (!hasExplicitFacultyFlag && matchedAdmin.uid) {
          const subQ = query(
            collection(db, 'subjects'),
            where('assignedFacultyUid', '==', matchedAdmin.uid),
            limit(1)
          );
          const subSnap = await getDocs(subQ);
          hasAssignedSubjects = !subSnap.empty;
        }

        if (hasExplicitFacultyFlag || hasAssignedSubjects) {
          return saveToCache({
            uid: matchedAdmin.uid,
            linkedUids: cleanUid
              ? Array.from(new Set([matchedAdmin.uid, cleanUid]))
              : [matchedAdmin.uid],
            fullName: matchedAdmin.fullName,
            email: matchedAdmin.email,
            department: matchedAdmin.department,
            designation: matchedAdmin.designation || 'Professor & HOD',
            role: 'FACULTY',
            status: 'ACTIVE',
            photoURL: matchedAdmin.photoURL || matchedAdmin.profileImageUrl,
            profileImageUrl: matchedAdmin.profileImageUrl || matchedAdmin.photoURL,
          });
        }
      }

      // 5. Check /faculty_requests for pending or rejected Faculty registrations (excluding HOD requests)
      if (cleanUid) {
        const reqDocRef = doc(db, 'faculty_requests', cleanUid);
        const reqSnap = await getDoc(reqDocRef);
        if (reqSnap.exists()) {
          const reqData = reqSnap.data();
          const reqRole = String(reqData.roleRequested || 'FACULTY').trim().toUpperCase();
          if (reqRole !== 'HOD') {
            return saveToCache({
              uid: cleanUid,
              linkedUids: [cleanUid],
              fullName: reqData.fullName || 'Faculty User',
              email: String(reqData.email || cleanEmail).trim().toLowerCase(),
              department: normalizeDepartmentId(reqData.department) || reqData.department || '',
              designation: reqData.designation || 'Assistant Professor',
              role: 'FACULTY',
              status: (String(reqData.status || 'PENDING').trim().toUpperCase() ||
                'PENDING') as FacultyProfile['status'],
              photoURL: reqData.photoURL || reqData.profileImageUrl || '',
              rejectionReason: reqData.rejectionReason,
            });
          }
        }
      }

      if (cleanEmail) {
        // Fast indexed query by email first
        const emailReqSnap = await getDocs(
          query(collection(db, 'faculty_requests'), where('email', '==', cleanEmail))
        );
        for (const reqDoc of emailReqSnap.docs) {
          const reqData = reqDoc.data();
          const reqRole = String(reqData.roleRequested || 'FACULTY').trim().toUpperCase();
          if (reqRole !== 'HOD') {
            const rUid = reqData.uid || reqDoc.id;
            return saveToCache({
              uid: rUid,
              linkedUids: cleanUid ? Array.from(new Set([rUid, cleanUid])) : [rUid],
              fullName: reqData.fullName || 'Faculty User',
              email: cleanEmail,
              department: normalizeDepartmentId(reqData.department) || reqData.department || '',
              designation: reqData.designation || 'Assistant Professor',
              role: 'FACULTY',
              status: (String(reqData.status || 'PENDING').trim().toUpperCase() ||
                'PENDING') as FacultyProfile['status'],
              photoURL: reqData.photoURL || reqData.profileImageUrl || '',
              rejectionReason: reqData.rejectionReason,
            });
          }
        }
      }
    } catch (err) {
      console.warn('Notice looking up faculty profile:', err);
    }

    return saveToCache(null);
  })().finally(() => {
    inFlightFacultyLookups.delete(cacheKey);
  });

  inFlightFacultyLookups.set(cacheKey, lookupPromise);
  return lookupPromise;
}

export interface AdminProfile {
  uid: string;
  fullName: string;
  email: string;
  department: string;
  role: 'HOD' | 'SUPER_ADMIN';
  status: 'ACTIVE' | 'INACTIVE' | 'PENDING' | 'REJECTED';
  designation?: string;
  phone?: string;
  profileImageUrl?: string;
  photoURL?: string;
  preferences?: {
    notifyOnFacultyRequest?: boolean;
    notifyOnStudentImport?: boolean;
    notifyOnStatusChange?: boolean;
  };
  createdAt?: any;
}

export interface FacultyProfile {
  uid: string;
  linkedUids?: string[];
  fullName: string;
  email: string;
  department: string;
  designation: string;
  role: 'FACULTY';
  status: 'ACTIVE' | 'APPROVED' | 'INACTIVE' | 'RESIGNED' | 'TRANSFERRED' | 'PENDING' | 'REJECTED';
  photoURL?: string;
  profileImageUrl?: string;
  rejectionReason?: string;
  subjects?: Array<{
    id?: string;
    code: string;
    name: string;
    semester?: number;
    department?: string;
  }>;
  approvedAt?: any;
  createdAt?: any;
}

export interface StudentProfile {
  id: string;
  uid?: string;
  authUid?: string | null;
  slNo?: string | number;
  usn: string;
  fullName: string;
  email: string;
  department: string;
  semester: number;
  section?: string;
  academicYear?: string;
  phone?: string;
  bio?: string;
  profileImageUrl?: string;
  photoURL?: string;
  preferences?: {
    notifyOnNewAssignment?: boolean;
    notifyOnNewNotes?: boolean;
    notifyOnExamUpdates?: boolean;
    notifyOnPerformanceInsights?: boolean;
  };
  status: 'ACTIVE' | 'ENROLLED' | 'GRADUATED' | 'INACTIVE' | 'PENDING';
  mustChangePassword?: boolean;
  passwordChangedAt?: any;
  createdAt?: any;
  updatedAt?: any;
}

export type ActivePortalType = 'hod' | 'faculty' | 'student' | null;

const ACTIVE_PORTAL_STORAGE_KEY = 'edugenix_active_portal';

function getStoredActivePortal(): ActivePortalType {
  try {
    const val = localStorage.getItem(ACTIVE_PORTAL_STORAGE_KEY);
    if (val === 'hod' || val === 'faculty' || val === 'student') {
      return val;
    }
  } catch {
    // Ignore storage read errors
  }
  return null;
}

interface AuthContextType {
  user: User | null;
  adminProfile: AdminProfile | null;
  facultyProfile: FacultyProfile | null;
  studentProfile: StudentProfile | null;
  activePortal: ActivePortalType;
  setActivePortal: (portal: ActivePortalType) => void;
  applyAuthenticatedProfile: (payload: {
    user?: User | null;
    admin?: AdminProfile | null;
    faculty?: FacultyProfile | null;
    student?: StudentProfile | null;
    portal: ActivePortalType;
  }) => void;
  userRole: 'HOD' | 'SUPER_ADMIN' | 'FACULTY' | 'STUDENT' | null;
  department: string | null;
  loading: boolean;
  isAdmin: boolean;
  isSuperAdmin: boolean;
  isFaculty: boolean;
  isFacultyApproved: boolean;
  isFacultyPending: boolean;
  isFacultyRejected: boolean;
  isStudent: boolean;
  isStudentEnrolled: boolean;
  isStudentInactive: boolean;
  mustChangeStudentPassword: boolean;
  isPending: boolean;
  isInactive: boolean;
  needsFirstAdminSetup: boolean;
  refreshProfile: (preferredPortal?: ActivePortalType) => Promise<void>;
  updateLocalProfile: (partial: Record<string, any>) => void;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType>({
  user: null,
  adminProfile: null,
  facultyProfile: null,
  studentProfile: null,
  activePortal: null,
  setActivePortal: () => {},
  applyAuthenticatedProfile: () => {},
  userRole: null,
  department: null,
  loading: true,
  isAdmin: false,
  isSuperAdmin: false,
  isFaculty: false,
  isFacultyApproved: false,
  isFacultyPending: false,
  isFacultyRejected: false,
  isStudent: false,
  isStudentEnrolled: false,
  isStudentInactive: false,
  mustChangeStudentPassword: false,
  isPending: false,
  isInactive: false,
  needsFirstAdminSetup: false,
  refreshProfile: async () => {},
  updateLocalProfile: () => {},
  logout: async () => {},
});

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<User | null>(null);
  const [adminProfile, setAdminProfile] = useState<AdminProfile | null>(null);
  const [facultyProfile, setFacultyProfile] = useState<FacultyProfile | null>(null);
  const [studentProfile, setStudentProfile] = useState<StudentProfile | null>(null);
  const [activePortal, setActivePortalState] = useState<ActivePortalType>(() => getStoredActivePortal());
  const [loading, setLoading] = useState(true);
  const [needsFirstAdminSetup, setNeedsFirstAdminSetup] = useState(false);

  const setActivePortal = (portal: ActivePortalType) => {
    setActivePortalState(portal);
    try {
      if (portal) {
        localStorage.setItem(ACTIVE_PORTAL_STORAGE_KEY, portal);
      } else {
        localStorage.removeItem(ACTIVE_PORTAL_STORAGE_KEY);
      }
    } catch {
      // Ignore storage write errors
    }
  };

  const applyAuthenticatedProfile = (payload: {
    user?: User | null;
    admin?: AdminProfile | null;
    faculty?: FacultyProfile | null;
    student?: StudentProfile | null;
    portal: ActivePortalType;
  }) => {
    if (payload.user !== undefined) {
      setUser(payload.user);
    }
    if (payload.admin !== undefined) {
      setAdminProfile(payload.admin);
    }
    if (payload.faculty !== undefined) {
      setFacultyProfile(payload.faculty);
    }
    if (payload.student !== undefined) {
      setStudentProfile(payload.student);
    }
    setActivePortal(payload.portal);
    setLoading(false);
  };

  const fetchProfile = async (firebaseUser: User, preferredPortal?: ActivePortalType) => {
    try {
      // 1. Check both Admin/HOD and Faculty records using shared admin result and cache
      let matchedAdmin: AdminProfile | null = null;
      let matchedFaculty: FacultyProfile | null = null;

      try {
        matchedAdmin = await findAdminProfileRecord(firebaseUser.uid, firebaseUser.email);
      } catch (err) {
        console.warn('Notice checking admin profile:', err);
      }

      try {
        matchedFaculty = await findFacultyProfileRecord(
          firebaseUser.uid,
          firebaseUser.email,
          matchedAdmin
        );
      } catch (err) {
        console.warn('Notice checking faculty profile:', err);
      }

      if (matchedAdmin || matchedFaculty) {
        setAdminProfile(matchedAdmin);
        setFacultyProfile(matchedFaculty);
        setStudentProfile(null);

        const currentPortal = preferredPortal ?? getStoredActivePortal();
        if (currentPortal === 'hod' && matchedAdmin) {
          setActivePortal('hod');
        } else if (currentPortal === 'faculty' && matchedFaculty) {
          setActivePortal('faculty');
        } else if (!currentPortal) {
          if (matchedAdmin && !matchedFaculty) {
            setActivePortal('hod');
          } else if (matchedFaculty && !matchedAdmin) {
            setActivePortal('faculty');
          }
        }
        return;
      }

      // 2. Check Enrolled Student collection
      try {
        const studentRecord = await findStudentByUidOrEmail(firebaseUser.uid, firebaseUser.email);
        if (studentRecord) {
          if (!studentRecord.authUid && firebaseUser.uid) {
            updateDoc(doc(db, 'students', studentRecord.id), {
              authUid: firebaseUser.uid,
              authProvisioned: true,
            }).catch(() => {});
          }
          setStudentProfile({
            ...studentRecord,
            uid: firebaseUser.uid,
            authUid: firebaseUser.uid,
            department: normalizeDepartmentId(studentRecord.department) || studentRecord.department,
          });
          setAdminProfile(null);
          setFacultyProfile(null);
          setActivePortal('student');
          return;
        }
      } catch (err) {
        console.warn('Notice checking student profile:', err);
      }

      setAdminProfile(null);
      setFacultyProfile(null);
      setStudentProfile(null);
    } catch (err) {
      console.warn('Notice in user profile fetch:', err);
      setAdminProfile(null);
      setFacultyProfile(null);
      setStudentProfile(null);
    }
  };

  const checkFirstAdminRequirement = async () => {
    try {
      const q = query(collection(db, 'admins'), limit(1));
      const snap = await getDocs(q);
      setNeedsFirstAdminSetup(snap.empty);
    } catch (err) {
      console.warn('Could not query admin collection status:', err);
    }
  };

  const refreshProfile = async (preferredPortal?: ActivePortalType) => {
    invalidateProfileCache();
    if (preferredPortal !== undefined) {
      setActivePortal(preferredPortal);
    }
    if (auth.currentUser) {
      await fetchProfile(auth.currentUser, preferredPortal);
    }
    await checkFirstAdminRequirement();
  };

  const updateLocalProfile = (partial: Record<string, any>) => {
    invalidateProfileCache();
    setAdminProfile((prev) => (prev ? ({ ...prev, ...partial } as AdminProfile) : null));
    setFacultyProfile((prev) => (prev ? ({ ...prev, ...partial } as FacultyProfile) : null));
    setStudentProfile((prev) => (prev ? ({ ...prev, ...partial } as StudentProfile) : null));
  };

  const logout = async () => {
    invalidateProfileCache();
    await signOut(auth);
    setUser(null);
    setAdminProfile(null);
    setFacultyProfile(null);
    setStudentProfile(null);
    setActivePortal(null);
  };

  useEffect(() => {
    checkFirstAdminRequirement();

    const unsubscribe = onAuthStateChanged(auth, async (firebaseUser) => {
      if (firebaseUser) {
        setUser(firebaseUser);
        await fetchProfile(firebaseUser);
        setLoading(false);
      } else {
        setUser(null);
        setAdminProfile(null);
        setFacultyProfile(null);
        setStudentProfile(null);
        setActivePortal(null);
        setLoading(false);
      }
    });

    return unsubscribe;
  }, []);

  // Real-time synchronization for active student profile (Semester, Academic Year, Status, etc.)
  useEffect(() => {
    const studentDocId = studentProfile?.id || studentProfile?.usn;
    if (!studentDocId) return;

    const unsubStudent = onSnapshot(
      doc(db, 'students', studentDocId),
      (snap) => {
        if (!snap.exists()) return;
        const data = snap.data();
        setStudentProfile((prev) => {
          if (!prev) return prev;
          return {
            ...prev,
            ...(data as Partial<StudentProfile>),
            id: snap.id,
            uid: prev.uid || data.authUid,
            authUid: prev.authUid || data.authUid,
            department: normalizeDepartmentId(data.department) || data.department || prev.department,
            semester: Number(data.semester) || prev.semester || 1,
            academicYear: data.academicYear || prev.academicYear || '2025-26',
          };
        });
      },
      (err) => {
        console.warn('Student profile live sync notice:', err);
      }
    );

    return () => unsubStudent();
  }, [studentProfile?.id]);

  const normalizedAdminStatus = String(adminProfile?.status || '').trim().toUpperCase();
  const normalizedAdminRole = String(adminProfile?.role || '').trim().toUpperCase();
  const isAdminActive = Boolean(adminProfile && (normalizedAdminStatus === 'ACTIVE' || !normalizedAdminStatus));
  const adminRole: 'HOD' | 'SUPER_ADMIN' | null =
    normalizedAdminRole === 'SUPER_ADMIN'
      ? 'SUPER_ADMIN'
      : normalizedAdminRole === 'HOD' || adminProfile
      ? 'HOD'
      : null;
  const isSuperAdmin = Boolean(isAdminActive && adminRole === 'SUPER_ADMIN');
  const isAdmin = Boolean(isAdminActive && (adminRole === 'HOD' || adminRole === 'SUPER_ADMIN'));
  const isPending = Boolean(adminProfile && normalizedAdminStatus === 'PENDING');
  const isInactive = Boolean(adminProfile && (normalizedAdminStatus === 'INACTIVE' || normalizedAdminStatus === 'REJECTED'));

  const isFaculty = Boolean(facultyProfile);
  const isFacultyApproved = Boolean(facultyProfile && (facultyProfile.status === 'ACTIVE' || facultyProfile.status === 'APPROVED'));
  const isFacultyPending = Boolean(facultyProfile && facultyProfile.status === 'PENDING');
  const isFacultyRejected = Boolean(facultyProfile && facultyProfile.status === 'REJECTED');

  const normalizedStudentStatus = String(studentProfile?.status || 'ACTIVE')
    .trim()
    .toUpperCase();
  const isStudent = Boolean(studentProfile);
  const isStudentEnrolled = Boolean(
    studentProfile &&
      (normalizedStudentStatus === 'ACTIVE' || normalizedStudentStatus === 'ENROLLED')
  );
  const isStudentInactive = Boolean(studentProfile && !isStudentEnrolled);
  const mustChangeStudentPassword = Boolean(studentProfile?.mustChangePassword);

  const userRole =
    activePortal === 'faculty' && isFaculty
      ? 'FACULTY'
      : activePortal === 'hod' && isAdmin
      ? adminRole || 'HOD'
      : activePortal === 'student' && isStudent
      ? 'STUDENT'
      : isAdmin
      ? adminRole || 'HOD'
      : isFaculty
      ? 'FACULTY'
      : isStudent
      ? 'STUDENT'
      : null;

  const userDept =
    activePortal === 'faculty' && facultyProfile?.department
      ? facultyProfile.department
      : activePortal === 'hod' && adminProfile?.department
      ? adminProfile.department
      : adminProfile?.department ||
        facultyProfile?.department ||
        studentProfile?.department ||
        null;

  return (
    <AuthContext.Provider
      value={{
        user,
        adminProfile,
        facultyProfile,
        studentProfile,
        activePortal,
        setActivePortal,
        applyAuthenticatedProfile,
        userRole,
        department: userDept,
        loading,
        isAdmin,
        isSuperAdmin,
        isFaculty,
        isFacultyApproved,
        isFacultyPending,
        isFacultyRejected,
        isStudent,
        isStudentEnrolled,
        isStudentInactive,
        mustChangeStudentPassword,
        isPending,
        isInactive,
        needsFirstAdminSetup,
        refreshProfile,
        updateLocalProfile,
        logout,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => useContext(AuthContext);
