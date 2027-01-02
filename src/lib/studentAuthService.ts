import { initializeApp, getApps } from 'firebase/app';
import {
  getAuth,
  createUserWithEmailAndPassword,
  signOut as firebaseSignOut,
  updateProfile,
} from 'firebase/auth';
import {
  collection,
  doc,
  getDoc,
  getDocs,
  query,
  where,
  updateDoc,
  serverTimestamp,
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';
import { db } from './firebase';

export interface ProvisionAccountInput {
  usn: string;
  email: string;
  fullName: string;
}

export interface ProvisionAccountResult {
  usn: string;
  email: string;
  success: boolean;
  status: 'PROVISIONED' | 'EXISTING_ACCOUNT_LINKED' | 'FAILED';
  authUid?: string;
  error?: string;
}

export interface StudentRecord {
  id: string;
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
  authUid?: string | null;
  authProvisioned?: boolean;
  authProvisionStatus?: 'PROVISIONED' | 'EXISTING_ACCOUNT_LINKED' | 'FAILED' | 'PENDING';
  authProvisionError?: string | null;
  mustChangePassword?: boolean;
  passwordChangedAt?: any;
  createdAt?: any;
  updatedAt?: any;
}

function getIsolatedProvisioningAuth() {
  const appName = 'edugenix-isolated-student-provisioner';
  const existing = getApps().find((a) => a.name === appName);
  const secondaryApp = existing || initializeApp(firebaseConfig, appName);
  return getAuth(secondaryApp);
}

/**
 * Provisions Firebase Authentication accounts for enrolled students using their registered Email ID
 * and their actual USN (uppercase) as the initial temporary password.
 * Never stores plain-text passwords in Firestore and never disrupts the active HOD/Admin session.
 */
export async function provisionStudentAuthAccounts(
  students: ProvisionAccountInput[]
): Promise<ProvisionAccountResult[]> {
  if (!students || students.length === 0) return [];

  const resultMap = new Map<string, ProvisionAccountResult>();

  // 1. Primary path: Server-side Identity Toolkit provisioning endpoint
  try {
    const resp = await fetch('/api/students/provision-accounts', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ students }),
    });

    if (resp.ok) {
      const data = await resp.json();
      if (Array.isArray(data?.results)) {
        for (const r of data.results as ProvisionAccountResult[]) {
          if (r && r.usn && r.success) {
            resultMap.set(r.usn.trim().toUpperCase(), r);
          }
        }
      }
    }
  } catch {
    // Fallback to isolated client app below
  }

  // 2. Fallback path for any student not yet provisioned by server:
  // Isolated secondary FirebaseApp instance (does not touch primary auth session)
  const remainingStudents = students.filter(
    (s) => !resultMap.has((s.usn || '').trim().toUpperCase())
  );

  if (remainingStudents.length > 0) {
    const secondaryAuth = getIsolatedProvisioningAuth();

    for (const s of remainingStudents) {
      const cleanUsn = (s.usn || '').trim().toUpperCase();
      const cleanEmail = (s.email || '').trim().toLowerCase();
      const cleanName = (s.fullName || '').trim();

      if (!cleanUsn || !cleanEmail) {
        resultMap.set(cleanUsn || cleanEmail, {
          usn: cleanUsn,
          email: cleanEmail,
          success: false,
          status: 'FAILED',
          error: 'Missing USN or Email ID.',
        });
        continue;
      }

      try {
        const cred = await createUserWithEmailAndPassword(secondaryAuth, cleanEmail, cleanUsn);
        if (cleanName) {
          try {
            await updateProfile(cred.user, { displayName: cleanName });
          } catch {
            // Ignore display name update error
          }
        }
        const uid = cred.user.uid;
        await firebaseSignOut(secondaryAuth);

        resultMap.set(cleanUsn, {
          usn: cleanUsn,
          email: cleanEmail,
          success: true,
          status: 'PROVISIONED',
          authUid: uid,
        });
      } catch (err: any) {
        const code = String(err?.code || err?.message || '');
        if (code.includes('email-already-in-use') || code.includes('EMAIL_EXISTS')) {
          resultMap.set(cleanUsn, {
            usn: cleanUsn,
            email: cleanEmail,
            success: true,
            status: 'EXISTING_ACCOUNT_LINKED',
          });
        } else {
          resultMap.set(cleanUsn, {
            usn: cleanUsn,
            email: cleanEmail,
            success: false,
            status: 'FAILED',
            error: err?.message || 'Failed to provision Firebase Authentication account.',
          });
        }
      }
    }
  }

  return students.map((s) => {
    const cleanUsn = (s.usn || '').trim().toUpperCase();
    const cleanEmail = (s.email || '').trim().toLowerCase();
    return (
      resultMap.get(cleanUsn) || {
        usn: cleanUsn,
        email: cleanEmail,
        success: false,
        status: 'FAILED',
        error: 'Provisioning did not complete.',
      }
    );
  });
}

const STUDENT_CACHE_TTL_MS = 30_000;
const studentLookupCache = new Map<string, { record: StudentRecord | null; expiresAt: number }>();
const inFlightStudentLookups = new Map<string, Promise<StudentRecord | null>>();

export function invalidateStudentLookupCache(identifier?: string) {
  if (!identifier) {
    studentLookupCache.clear();
    return;
  }
  const clean = identifier.trim();
  studentLookupCache.delete(`email:${clean.toLowerCase()}`);
  studentLookupCache.delete(`usn:${clean.toUpperCase()}`);
  studentLookupCache.delete(`uid:${clean}`);
}

function cacheStudentRecord(record: StudentRecord | null, keys: string[]) {
  const expiresAt = Date.now() + STUDENT_CACHE_TTL_MS;
  for (const key of keys) {
    if (key) {
      studentLookupCache.set(key, { record, expiresAt });
    }
  }
  if (record) {
    if (record.email) {
      studentLookupCache.set(`email:${record.email.trim().toLowerCase()}`, { record, expiresAt });
    }
    if (record.usn) {
      studentLookupCache.set(`usn:${record.usn.trim().toUpperCase()}`, { record, expiresAt });
    }
    if (record.authUid) {
      studentLookupCache.set(`uid:${record.authUid.trim()}`, { record, expiresAt });
    }
  }
}

/**
 * Finds an enrolled student record in Firestore by email address or USN.
 */
export async function findStudentByEmail(
  emailOrIdentifier: string,
  options?: { skipCollectionScan?: boolean }
): Promise<StudentRecord | null> {
  const cleanInput = emailOrIdentifier.trim();
  if (!cleanInput) return null;
  const cleanEmail = cleanInput.toLowerCase();
  const cleanUsn = cleanInput.toUpperCase();
  const isEmail = cleanInput.includes('@');
  const cacheKey = isEmail ? `email:${cleanEmail}` : `usn:${cleanUsn}`;

  const cached = studentLookupCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.record;
  }

  const existingPromise = inFlightStudentLookups.get(cacheKey);
  if (existingPromise) {
    return existingPromise;
  }

  const lookupPromise = (async (): Promise<StudentRecord | null> => {
    try {
      // 1. Direct USN document lookup if input is a USN
      if (!isEmail) {
        const usnDoc = await getDoc(doc(db, 'students', cleanUsn));
        if (usnDoc.exists()) {
          const found: StudentRecord = { id: usnDoc.id, ...(usnDoc.data() as Omit<StudentRecord, 'id'>) };
          cacheStudentRecord(found, [cacheKey]);
          return found;
        }
      }

      // 2. Query by normalized email
      const q = query(collection(db, 'students'), where('email', '==', cleanEmail));
      const snap = await getDocs(q);
      if (!snap.empty) {
        const docSnap = snap.docs[0];
        const found: StudentRecord = { id: docSnap.id, ...(docSnap.data() as Omit<StudentRecord, 'id'>) };
        cacheStudentRecord(found, [cacheKey]);
        return found;
      }

      if (options?.skipCollectionScan) {
        return null;
      }

      // 3. Fallback scan for case-insensitive email or USN match
      const allSnap = await getDocs(collection(db, 'students'));
      for (const d of allSnap.docs) {
        const data = d.data();
        const recEmail = String(data.email || '').trim().toLowerCase();
        const recUsn = String(data.usn || d.id || '').trim().toUpperCase();
        if (recEmail === cleanEmail || recUsn === cleanUsn) {
          const found: StudentRecord = { id: d.id, ...(data as Omit<StudentRecord, 'id'>) };
          cacheStudentRecord(found, [cacheKey]);
          return found;
        }
      }

      cacheStudentRecord(null, [cacheKey]);
    } catch (err) {
      console.warn('Error querying student by email:', err);
    }

    return null;
  })().finally(() => {
    inFlightStudentLookups.delete(cacheKey);
  });

  inFlightStudentLookups.set(cacheKey, lookupPromise);
  return lookupPromise;
}

/**
 * Finds an enrolled student record in Firestore by Firebase Auth UID or email address.
 */
export async function findStudentByUidOrEmail(
  uid: string,
  email?: string | null
): Promise<StudentRecord | null> {
  try {
    if (uid) {
      const uidKey = `uid:${uid}`;
      const cached = studentLookupCache.get(uidKey);
      if (cached && cached.expiresAt > Date.now()) {
        return cached.record;
      }

      const qUid = query(collection(db, 'students'), where('authUid', '==', uid));
      const snapUid = await getDocs(qUid);
      if (!snapUid.empty) {
        const d = snapUid.docs[0];
        const found: StudentRecord = { id: d.id, ...(d.data() as Omit<StudentRecord, 'id'>) };
        cacheStudentRecord(found, [uidKey]);
        return found;
      }
    }
    if (email) {
      return await findStudentByEmail(email);
    }
  } catch (err) {
    console.warn('Error looking up student profile:', err);
  }
  return null;
}

/**
 * Retries Firebase Auth account provisioning for a single student record stored in Firestore
 * and updates its provisioning metadata without creating duplicates or overwriting active accounts.
 */
export async function retryStudentAccountProvisioning(
  student: StudentRecord
): Promise<ProvisionAccountResult> {
  const cleanUsn = student.usn.trim().toUpperCase();
  const cleanEmail = student.email.trim().toLowerCase();

  const [res] = await provisionStudentAuthAccounts([
    {
      usn: cleanUsn,
      email: cleanEmail,
      fullName: student.fullName,
    },
  ]);

  if (res) {
    const studentRef = doc(db, 'students', student.id || cleanUsn);
    const existingSnap = await getDoc(studentRef);
    const existingData = existingSnap.exists() ? existingSnap.data() : {};

    await updateDoc(studentRef, {
      authUid: res.authUid || existingData.authUid || null,
      authProvisioned: res.success,
      authProvisionStatus: res.status,
      authProvisionError: res.error || null,
      mustChangePassword:
        existingData.mustChangePassword !== undefined
          ? existingData.mustChangePassword
          : res.status === 'PROVISIONED',
      updatedAt: serverTimestamp(),
    });
    invalidateStudentLookupCache(cleanUsn);
    invalidateStudentLookupCache(cleanEmail);
  }

  return (
    res || {
      usn: cleanUsn,
      email: cleanEmail,
      success: false,
      status: 'FAILED',
      error: 'Provisioning returned no result.',
    }
  );
}
