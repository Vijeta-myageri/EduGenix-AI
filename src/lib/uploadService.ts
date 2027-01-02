import { useState, useRef, useCallback } from 'react';
import { doc, setDoc, getDoc, serverTimestamp } from 'firebase/firestore';
import { db } from './firebase';
import { validateProfileImage, uploadProfilePhoto, PhotoUploadResult } from './profileStorage';
import { validateDocumentFile, DocumentUploadResult } from './documentStorage';

export interface ResumableUploadOptions {
  file: File;
  storagePath: string;
  customMetadata?: Record<string, string>;
  onProgress?: (progressPercent: number) => void;
  onStateChange?: (state: 'RUNNING' | 'PAUSED' | 'SUCCESS' | 'ERROR') => void;
}

export interface ResumableUploadResult {
  success: boolean;
  url: string;
  fileName: string;
  fileSize: number;
  error?: string;
  consoleUrl?: string;
}

// In-memory Blob cache for instant 0ms document downloads during the active session
const memoryDocumentCache = new Map<string, { blob: Blob; fileName: string; mimeType: string }>();

const CHUNK_CHAR_SIZE = 450000; // ~450 KB per Firestore chunk document (well below 1MB limit)

function readFileAsBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = reader.result as string;
      const commaIdx = result.indexOf(',');
      resolve(commaIdx >= 0 ? result.slice(commaIdx + 1) : result);
    };
    reader.onerror = () => reject(new Error('Failed to read file contents.'));
    reader.readAsDataURL(file);
  });
}

function base64ToBlob(base64: string, mimeType: string): Blob {
  const byteCharacters = atob(base64);
  const sliceSize = 8192;
  const byteArrays: BlobPart[] = [];

  for (let offset = 0; offset < byteCharacters.length; offset += sliceSize) {
    const slice = byteCharacters.slice(offset, offset + sliceSize);
    const byteNumbers = new Array(slice.length);
    for (let i = 0; i < slice.length; i++) {
      byteNumbers[i] = slice.charCodeAt(i);
    }
    byteArrays.push(new Uint8Array(byteNumbers));
  }

  return new Blob(byteArrays, { type: mimeType || 'application/octet-stream' });
}

/**
 * Optimized non-blocking chunked file upload handler backed by persistent Firestore storage.
 * Provides real-time progress callbacks and prevents UI freezing or missing-bucket timeouts.
 */
export async function uploadFileResumable(
  options: ResumableUploadOptions,
  setCancelRef?: (cancelFn: () => void) => void
): Promise<ResumableUploadResult> {
  const { file, storagePath, customMetadata, onProgress, onStateChange } = options;

  let isCancelled = false;
  if (setCancelRef) {
    setCancelRef(() => {
      isCancelled = true;
    });
  }

  try {
    onStateChange?.('RUNNING');
    onProgress?.(10);

    // If this is a profile photo, use fast image compression
    if (storagePath.startsWith('profile_photos/')) {
      const uid = customMetadata?.uploadedBy || 'user';
      const photoRes = await uploadProfilePhoto(file, uid, onProgress);
      if (!photoRes.success) {
        onStateChange?.('ERROR');
        return {
          success: false,
          url: '',
          fileName: file.name,
          fileSize: file.size,
          error: photoRes.error,
        };
      }
      onStateChange?.('SUCCESS');
      return {
        success: true,
        url: photoRes.url,
        fileName: file.name,
        fileSize: file.size,
      };
    }

    // Read document as base64 string asynchronously
    const base64Data = await readFileAsBase64(file);
    if (isCancelled) {
      onStateChange?.('ERROR');
      return {
        success: false,
        url: '',
        fileName: file.name,
        fileSize: file.size,
        error: 'Upload operation was cancelled.',
      };
    }

    onProgress?.(25);

    const fileId = `doc_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
    const mimeType = file.type || 'application/octet-stream';

    // Split base64 into safe ~450 KB chunks
    const chunks: string[] = [];
    for (let i = 0; i < base64Data.length; i += CHUNK_CHAR_SIZE) {
      chunks.push(base64Data.slice(i, i + CHUNK_CHAR_SIZE));
    }
    if (chunks.length === 0) {
      chunks.push('');
    }

    // Store manifest in uploaded_files/{fileId}
    await setDoc(doc(db, 'uploaded_files', fileId), {
      id: fileId,
      fileName: file.name,
      mimeType,
      fileSize: file.size,
      storagePath,
      totalChunks: chunks.length,
      customMetadata: customMetadata || {},
      uploadedAt: serverTimestamp(),
    });

    onProgress?.(40);

    // Upload each chunk and update progress smoothly
    for (let idx = 0; idx < chunks.length; idx++) {
      if (isCancelled) {
        onStateChange?.('ERROR');
        return {
          success: false,
          url: '',
          fileName: file.name,
          fileSize: file.size,
          error: 'Upload operation was cancelled.',
        };
      }

      await setDoc(doc(db, 'uploaded_file_chunks', `${fileId}_${idx}`), {
        fileId,
        chunkIndex: idx,
        data: chunks[idx],
      });

      const pct = 40 + Math.round(((idx + 1) / chunks.length) * 60);
      onProgress?.(Math.min(pct, 100));
    }

    // Cache in memory for instant preview/download
    memoryDocumentCache.set(fileId, {
      blob: file,
      fileName: file.name,
      mimeType,
    });

    onProgress?.(100);
    onStateChange?.('SUCCESS');

    return {
      success: true,
      url: `edugenix-doc://${fileId}`,
      fileName: file.name,
      fileSize: file.size,
    };
  } catch (err: any) {
    console.error('Upload error:', err);
    onStateChange?.('ERROR');
    return {
      success: false,
      url: '',
      fileName: file.name,
      fileSize: file.size,
      error: `Upload failed: ${err?.message || String(err)}`,
    };
  }
}

/**
 * Reconstructs a stored document Blob from memory cache or persistent Firestore chunks.
 */
export async function retrieveUploadedDocumentBlob(
  fileId: string
): Promise<{ blob: Blob; fileName: string; mimeType: string } | null> {
  if (memoryDocumentCache.has(fileId)) {
    return memoryDocumentCache.get(fileId)!;
  }

  try {
    const manifestSnap = await getDoc(doc(db, 'uploaded_files', fileId));
    if (!manifestSnap.exists()) return null;

    const manifest = manifestSnap.data();
    const totalChunks = Number(manifest.totalChunks || 1);
    const chunkPromises: Promise<any>[] = [];

    for (let i = 0; i < totalChunks; i++) {
      chunkPromises.push(getDoc(doc(db, 'uploaded_file_chunks', `${fileId}_${i}`)));
    }

    const chunkSnaps = await Promise.all(chunkPromises);
    const base64Parts: string[] = [];

    for (const snap of chunkSnaps) {
      if (snap.exists()) {
        base64Parts.push(snap.data().data || '');
      }
    }

    const fullBase64 = base64Parts.join('');
    const mimeType = manifest.mimeType || 'application/octet-stream';
    const fileName = manifest.fileName || 'document';
    const blob = base64ToBlob(fullBase64, mimeType);

    const entry = { blob, fileName, mimeType };
    memoryDocumentCache.set(fileId, entry);
    return entry;
  } catch (err) {
    console.error('Error retrieving uploaded document:', err);
    return null;
  }
}

/**
 * Custom React Hook for centralized upload loading state and non-blocking progress management.
 */
export function useFileUploadManager() {
  const [isUploading, setIsUploading] = useState(false);
  const [progress, setProgress] = useState(0);
  const [uploadState, setUploadState] = useState<'IDLE' | 'UPLOADING' | 'SUCCESS' | 'ERROR'>('IDLE');
  const [error, setError] = useState<string | null>(null);

  const cancelFnRef = useRef<(() => void) | null>(null);

  const resetState = useCallback(() => {
    setIsUploading(false);
    setProgress(0);
    setUploadState('IDLE');
    setError(null);
    cancelFnRef.current = null;
  }, []);

  const cancelUpload = useCallback(() => {
    if (cancelFnRef.current) {
      cancelFnRef.current();
      cancelFnRef.current = null;
    }
    resetState();
  }, [resetState]);

  const uploadProfilePhotoWithProgress = useCallback(
    async (file: File, uid: string): Promise<PhotoUploadResult> => {
      const val = validateProfileImage(file);
      if (!val.valid) {
        setError(val.error || 'Invalid profile photo.');
        setUploadState('ERROR');
        return { success: false, url: '', error: val.error };
      }

      setIsUploading(true);
      setProgress(0);
      setUploadState('UPLOADING');
      setError(null);

      const res = await uploadProfilePhoto(file, uid, (p) => setProgress(p));
      setIsUploading(false);

      if (!res.success) {
        setUploadState('ERROR');
        setError(res.error || 'Photo upload failed.');
        return res;
      }

      setUploadState('SUCCESS');
      return res;
    },
    []
  );

  const uploadDocumentWithProgress = useCallback(
    async (
      file: File,
      folder: 'syllabi' | 'previous_papers' | 'assignments' | 'subject_notes',
      subjectCode: string,
      uid: string
    ): Promise<DocumentUploadResult> => {
      const val = validateDocumentFile(file);
      if (!val.valid) {
        setError(val.error || 'Invalid document file.');
        setUploadState('ERROR');
        return {
          success: false,
          url: '',
          fileName: file.name,
          fileSize: file.size,
          error: val.error,
        };
      }

      setIsUploading(true);
      setProgress(0);
      setUploadState('UPLOADING');
      setError(null);

      const sanitizedFileName = file.name.replace(/[^a-zA-Z0-9._-]/g, '_');
      const storagePath = `academic_docs/${folder}/${subjectCode}/${uid}_${Date.now()}_${sanitizedFileName}`;

      const res = await uploadFileResumable(
        {
          file,
          storagePath,
          customMetadata: { uploadedBy: uid, subjectCode, folder },
          onProgress: (p) => setProgress(p),
          onStateChange: (st) => {
            if (st === 'RUNNING') setUploadState('UPLOADING');
            if (st === 'SUCCESS') setUploadState('SUCCESS');
            if (st === 'ERROR') setUploadState('ERROR');
          },
        },
        (cancelFn) => {
          cancelFnRef.current = cancelFn;
        }
      );

      setIsUploading(false);

      if (!res.success) {
        setError(res.error || 'Document upload failed.');
        return {
          success: false,
          url: '',
          fileName: file.name,
          fileSize: file.size,
          error: res.error,
        };
      }

      return {
        success: true,
        url: res.url,
        fileName: res.fileName,
        fileSize: res.fileSize,
        notice: 'Document uploaded and saved successfully.',
      };
    },
    []
  );

  return {
    isUploading,
    progress,
    uploadState,
    error,
    cancelUpload,
    resetState,
    uploadProfilePhotoWithProgress,
    uploadDocumentWithProgress,
  };
}
