import { uploadFileResumable, retrieveUploadedDocumentBlob } from './uploadService';

export interface DocumentUploadResult {
  success: boolean;
  url: string;
  fileName: string;
  fileSize: number;
  notice?: string;
  error?: string;
  isConfigIssue?: boolean;
  consoleUrl?: string;
}

const MAX_DOC_SIZE = 20 * 1024 * 1024; // 20MB limit
const ALLOWED_EXTENSIONS = ['.pdf', '.doc', '.docx', '.ppt', '.pptx', '.xls', '.xlsx', '.png', '.jpg', '.jpeg'];

/**
 * Validates selected document format and file size
 */
export function validateDocumentFile(file: File): { valid: boolean; error?: string } {
  const fileName = file.name.toLowerCase();
  const hasValidExt = ALLOWED_EXTENSIONS.some((ext) => fileName.endsWith(ext));

  if (!hasValidExt) {
    return {
      valid: false,
      error: 'Unsupported document format. Allowed formats: PDF, Word (.doc, .docx), PowerPoint (.ppt, .pptx), Excel (.xls, .xlsx), or Images.',
    };
  }

  if (file.size > MAX_DOC_SIZE) {
    return {
      valid: false,
      error: `File size exceeds 20MB limit (${(file.size / (1024 * 1024)).toFixed(2)}MB). Please choose a smaller document.`,
    };
  }

  return { valid: true };
}

/**
 * Uploads an academic document (Syllabus, Question Paper, Assignment, Notes) via non-blocking upload stream
 */
export async function uploadAcademicDocument(
  file: File,
  folder: 'syllabi' | 'previous_papers' | 'assignments' | 'subject_notes',
  subjectCode: string,
  uid: string,
  onProgress?: (progress: number) => void
): Promise<DocumentUploadResult> {
  const val = validateDocumentFile(file);
  if (!val.valid) {
    return { success: false, url: '', fileName: file.name, fileSize: file.size, error: val.error };
  }

  const sanitizedFileName = file.name.replace(/[^a-zA-Z0-9._-]/g, '_');
  const storagePath = `academic_docs/${folder}/${subjectCode}/${uid}_${Date.now()}_${sanitizedFileName}`;

  const res = await uploadFileResumable({
    file,
    storagePath,
    customMetadata: {
      uploadedBy: uid,
      subjectCode,
      folder,
    },
    onProgress,
  });

  if (!res.success) {
    return {
      success: false,
      url: '',
      fileName: file.name,
      fileSize: file.size,
      error: res.error,
      consoleUrl: res.consoleUrl,
    };
  }

  return {
    success: true,
    url: res.url,
    fileName: res.fileName,
    fileSize: res.fileSize,
    notice: 'Document uploaded and saved successfully.',
  };
}

/**
 * Downloads or previews an uploaded academic document seamlessly inside the browser.
 */
export async function openOrDownloadDocument(fileUrl: string, fallbackFileName?: string): Promise<void> {
  if (!fileUrl) return;

  if (fileUrl.startsWith('edugenix-doc://')) {
    const fileId = fileUrl.replace('edugenix-doc://', '').trim();
    const docData = await retrieveUploadedDocumentBlob(fileId);
    if (!docData) {
      throw new Error('Document file could not be retrieved from storage.');
    }

    const blobUrl = URL.createObjectURL(docData.blob);
    const link = document.createElement('a');
    link.href = blobUrl;
    link.download = fallbackFileName || docData.fileName || 'document';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    setTimeout(() => URL.revokeObjectURL(blobUrl), 15000);
    return;
  }

  const link = document.createElement('a');
  link.href = fileUrl;
  link.target = '_blank';
  link.rel = 'noopener noreferrer';
  if (fallbackFileName) {
    link.download = fallbackFileName;
  }
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
}
