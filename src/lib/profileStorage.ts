import { doc, setDoc, serverTimestamp } from 'firebase/firestore';
import { db } from './firebase';

export interface PhotoUploadResult {
  success: boolean;
  url: string;
  notice?: string;
  error?: string;
  isConfigIssue?: boolean;
  consoleUrl?: string;
}

const MAX_FILE_SIZE = 5 * 1024 * 1024; // 5MB limit
const ALLOWED_MIME_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/jpg'];

/**
 * Validates selected file format and file size
 */
export function validateProfileImage(file: File): { valid: boolean; error?: string } {
  if (!ALLOWED_MIME_TYPES.includes(file.type)) {
    return {
      valid: false,
      error: 'Unsupported image format. Please select a JPEG, PNG, or WebP image.',
    };
  }

  if (file.size > MAX_FILE_SIZE) {
    return {
      valid: false,
      error: `File size exceeds 5MB limit (${(file.size / (1024 * 1024)).toFixed(2)}MB). Please choose a smaller image.`,
    };
  }

  return { valid: true };
}

/**
 * Generates an instant local preview URL for image files without blocking the main thread
 */
export function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = (err) => reject(err);
    reader.readAsDataURL(file);
  });
}

/**
 * Compresses and resizes a profile photo to a compact JPEG Data URL (~15-30 KB)
 * so it saves instantaneously and persists reliably in Firestore.
 */
export function compressProfileImage(file: File, maxDimension = 320, quality = 0.84): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = (e) => {
      const dataUrl = e.target?.result as string;
      if (!dataUrl) {
        reject(new Error('Could not read image data.'));
        return;
      }

      const img = new Image();
      img.onload = () => {
        try {
          let { width, height } = img;
          if (width > maxDimension || height > maxDimension) {
            if (width >= height) {
              height = Math.round((height * maxDimension) / width);
              width = maxDimension;
            } else {
              width = Math.round((width * maxDimension) / height);
              height = maxDimension;
            }
          }

          const canvas = document.createElement('canvas');
          canvas.width = width;
          canvas.height = height;
          const ctx = canvas.getContext('2d');
          if (!ctx) {
            resolve(dataUrl);
            return;
          }

          ctx.fillStyle = '#FFFFFF';
          ctx.fillRect(0, 0, width, height);
          ctx.drawImage(img, 0, 0, width, height);

          const compressed = canvas.toDataURL('image/jpeg', quality);
          resolve(compressed);
        } catch (err) {
          resolve(dataUrl);
        }
      };
      img.onerror = () => resolve(dataUrl);
      img.src = dataUrl;
    };
    reader.onerror = () => reject(new Error('Failed to read selected image file.'));
    reader.readAsDataURL(file);
  });
}

/**
 * Uploads and persists a profile photo with real-time progress callbacks.
 */
export async function uploadProfilePhoto(
  file: File,
  uid: string,
  onProgress?: (progress: number) => void
): Promise<PhotoUploadResult> {
  const val = validateProfileImage(file);
  if (!val.valid) {
    return { success: false, url: '', error: val.error };
  }

  try {
    onProgress?.(20);
    const compressedDataUrl = await compressProfileImage(file);
    onProgress?.(65);

    // Persist avatar in Firestore uploaded_files collection
    await setDoc(
      doc(db, 'uploaded_files', `avatar_${uid}`),
      {
        id: `avatar_${uid}`,
        uid,
        fileName: file.name,
        mimeType: 'image/jpeg',
        dataUrl: compressedDataUrl,
        updatedAt: serverTimestamp(),
      },
      { merge: true }
    );

    onProgress?.(100);
    return {
      success: true,
      url: compressedDataUrl,
      notice: 'Profile photo uploaded and saved successfully.',
    };
  } catch (err: any) {
    console.error('Profile photo upload error:', err);
    return {
      success: false,
      url: '',
      error: err?.message || 'Failed to upload profile photo.',
    };
  }
}
