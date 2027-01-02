import React, { useState, useRef, useEffect } from 'react';
import { useAuth } from '../../context/AuthContext';
import { doc, setDoc, serverTimestamp } from 'firebase/firestore';
import { db } from '../../lib/firebase';
import {
  User,
  Mail,
  School,
  UploadCloud,
  X,
  Edit3,
  CheckCircle2,
  AlertCircle,
  Loader2,
  ShieldCheck,
  Hash,
  Phone,
  BookOpen,
  Calendar,
  FileText,
} from 'lucide-react';
import { getDepartmentName } from '../../lib/departments';
import {
  validateProfileImage,
  readFileAsDataUrl,
  uploadProfilePhoto,
} from '../../lib/profileStorage';

export default function StudentProfile() {
  const { studentProfile, user, updateLocalProfile, refreshProfile } = useAuth();

  const [isEditing, setIsEditing] = useState(false);
  const [fullName, setFullName] = useState(studentProfile?.fullName || '');
  const [phone, setPhone] = useState(studentProfile?.phone || '');
  const [section, setSection] = useState(studentProfile?.section || '');
  const [bio, setBio] = useState(studentProfile?.bio || '');

  // Photo state
  const [selectedImageFile, setSelectedImageFile] = useState<File | null>(null);
  const [imagePreviewUrl, setImagePreviewUrl] = useState<string | null>(
    studentProfile?.profileImageUrl || studentProfile?.photoURL || null
  );
  const [photoRemoved, setPhotoRemoved] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [photoError, setPhotoError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  useEffect(() => {
    if (studentProfile && !isEditing) {
      setFullName(studentProfile.fullName || '');
      setPhone(studentProfile.phone || '');
      setSection(studentProfile.section || '');
      setBio(studentProfile.bio || '');
      setImagePreviewUrl(studentProfile.profileImageUrl || studentProfile.photoURL || null);
      setPhotoRemoved(false);
    }
  }, [studentProfile, isEditing]);

  if (!studentProfile) return null;

  const photoUrl = photoRemoved
    ? null
    : imagePreviewUrl ||
      studentProfile?.profileImageUrl ||
      studentProfile?.photoURL ||
      user?.photoURL;

  const userInitials = (fullName || studentProfile?.fullName || 'ST')
    .split(' ')
    .filter(Boolean)
    .map((n) => n[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();

  const handleOpenEdit = () => {
    setFullName(studentProfile.fullName || '');
    setPhone(studentProfile.phone || '');
    setSection(studentProfile.section || '');
    setBio(studentProfile.bio || '');
    setSelectedImageFile(null);
    setImagePreviewUrl(studentProfile.profileImageUrl || studentProfile.photoURL || null);
    setPhotoRemoved(false);
    setUploadProgress(0);
    setPhotoError(null);
    setError(null);
    setSuccess(null);
    setIsEditing(true);
  };

  const handleCancel = () => {
    setIsEditing(false);
    setSelectedImageFile(null);
    setImagePreviewUrl(studentProfile.profileImageUrl || studentProfile.photoURL || null);
    setPhotoRemoved(false);
    setUploadProgress(0);
    setPhotoError(null);
    setError(null);
  };

  const handleImageFileSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setPhotoError(null);
    const val = validateProfileImage(file);
    if (!val.valid) {
      setPhotoError(val.error || 'Invalid image file.');
      return;
    }

    try {
      const dataUrl = await readFileAsDataUrl(file);
      setSelectedImageFile(file);
      setImagePreviewUrl(dataUrl);
      setPhotoRemoved(false);
    } catch {
      setPhotoError('Could not read image file.');
    }
  };

  const handleRemovePhoto = () => {
    setSelectedImageFile(null);
    setImagePreviewUrl(null);
    setPhotoRemoved(true);
    setPhotoError(null);
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !studentProfile) return;

    setSaving(true);
    setUploadProgress(0);
    setError(null);
    setSuccess(null);
    setPhotoError(null);

    if (!fullName.trim()) {
      setError('Student Name is required.');
      setSaving(false);
      return;
    }

    try {
      let finalPhotoUrl = photoRemoved
        ? ''
        : studentProfile.profileImageUrl || studentProfile.photoURL || '';

      if (selectedImageFile) {
        const photoRes = await uploadProfilePhoto(
          selectedImageFile,
          studentProfile.usn || user.uid,
          (p) => setUploadProgress(p)
        );
        if (photoRes.success) {
          finalPhotoUrl = photoRes.url;
        } else {
          setPhotoError(photoRes.error || 'Failed to upload photo.');
          setError(photoRes.error || 'Failed to upload profile photo.');
          setSaving(false);
          return;
        }
      }

      const studentDocId = studentProfile.id || studentProfile.usn;
      const updatePayload = {
        fullName: fullName.trim(),
        phone: phone.trim(),
        section: section.trim().toUpperCase(),
        bio: bio.trim(),
        profileImageUrl: finalPhotoUrl,
        photoURL: finalPhotoUrl,
        updatedAt: serverTimestamp(),
      };

      await setDoc(doc(db, 'students', studentDocId), updatePayload, { merge: true });

      updateLocalProfile(updatePayload);
      await refreshProfile();

      setImagePreviewUrl(finalPhotoUrl || null);
      setSelectedImageFile(null);
      setPhotoRemoved(false);
      setSuccess('Your student profile has been saved and updated.');
      setIsEditing(false);
    } catch (err: any) {
      console.error('Student profile save error:', err);
      setError(`Failed to save profile changes: ${err.message}`);
    } finally {
      setSaving(false);
      setUploadProgress(0);
    }
  };

  return (
    <div className="max-w-4xl space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-extrabold text-[#14243A]">
            My Student Profile
          </h1>
          <p className="text-xs text-[#667085] mt-1">
            View and manage your official student credentials at Basaveshwar Engineering College, Bagalkote.
          </p>
        </div>

        {!isEditing && (
          <button
            type="button"
            onClick={handleOpenEdit}
            className="inline-flex items-center gap-2 rounded-xl bg-[#142B45] px-4 py-2.5 text-xs font-bold text-white hover:bg-[#1a3556] transition shadow-xs cursor-pointer"
          >
            <Edit3 className="h-4 w-4 text-[#268F83]" />
            <span>Edit Profile</span>
          </button>
        )}
      </div>

      {/* Feedback Alerts */}
      {success && (
        <div className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-xs font-bold text-emerald-800">
          <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
          <span>{success}</span>
        </div>
      )}

      {error && (
        <div className="flex items-center gap-2 rounded-xl border border-red-200 bg-red-50 p-4 text-xs font-bold text-red-700">
          <AlertCircle className="h-4 w-4 shrink-0 text-red-600" />
          <span>{error}</span>
        </div>
      )}

      {/* Main Profile Card */}
      <div className="rounded-3xl border border-[#E5EAF0] bg-white shadow-xs overflow-hidden">
        {/* Top Cover Accent */}
        <div className="h-28 bg-gradient-to-r from-[#142B45] via-[#3659C9] to-[#268F83]" />

        <div className="p-6 sm:p-8 -mt-12 space-y-6">
          {/* Avatar & Identity Lockup */}
          <div className="flex flex-col sm:flex-row items-start sm:items-end justify-between gap-4">
            <div className="flex items-end gap-4">
              <div className="relative h-24 w-24 shrink-0 rounded-2xl bg-[#142B45] border-4 border-white shadow-md overflow-hidden ring-2 ring-[#3659C9]">
                {photoUrl ? (
                  <img
                    src={photoUrl}
                    alt="Student Avatar"
                    className="h-full w-full object-cover"
                  />
                ) : (
                  <div className="flex h-full w-full items-center justify-center font-display text-xl font-black text-white">
                    {userInitials}
                  </div>
                )}
              </div>

              <div className="pb-1">
                <h2 className="font-display text-xl font-extrabold text-[#14243A]">
                  {studentProfile.fullName}
                </h2>
                <p className="font-mono text-xs font-bold text-[#3659C9]">
                  USN: {studentProfile.usn}
                </p>
              </div>
            </div>

            <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 border border-emerald-200 px-3 py-1 text-xs font-bold text-emerald-800">
              <ShieldCheck className="h-4 w-4 text-emerald-600" />
              <span>
                {studentProfile.status === 'ENROLLED' || studentProfile.status === 'ACTIVE'
                  ? 'ACTIVE'
                  : studentProfile.status}{' '}
                STUDENT
              </span>
            </span>
          </div>

          {isEditing ? (
            <form onSubmit={handleSaveProfile} className="pt-4 border-t border-slate-100 space-y-5">
              {/* Photo Upload Controls */}
              <div>
                <label className="block text-xs font-bold text-[#14243A] mb-1.5">
                  Profile Photo (Upload, Preview, Replace or Remove)
                </label>
                <div className="flex flex-wrap items-center gap-3">
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    onChange={handleImageFileSelect}
                    className="hidden"
                    id="student-profile-photo-edit-input"
                  />
                  <label
                    htmlFor="student-profile-photo-edit-input"
                    className="cursor-pointer inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2 text-xs font-bold text-[#14243A] hover:bg-slate-100 transition"
                  >
                    <UploadCloud className="h-4 w-4 text-[#3659C9]" />
                    <span>{photoUrl ? 'Replace Photo' : 'Upload Photo'}</span>
                  </label>

                  {photoUrl && (
                    <button
                      type="button"
                      onClick={handleRemovePhoto}
                      className="inline-flex items-center gap-1 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs font-bold text-red-600 hover:bg-red-100 transition cursor-pointer"
                    >
                      <X className="h-4 w-4" />
                      <span>Remove Photo</span>
                    </button>
                  )}
                </div>
                {photoError && (
                  <p className="mt-1 text-xs text-red-600 font-bold">{photoError}</p>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                {/* Student Name */}
                <div>
                  <label className="block text-xs font-bold text-[#14243A] mb-1">
                    Student Full Name <span className="text-red-500">*</span>
                  </label>
                  <div className="relative">
                    <User className="absolute left-3.5 top-3 h-4 w-4 text-[#667085]" />
                    <input
                      type="text"
                      required
                      value={fullName}
                      onChange={(e) => setFullName(e.target.value)}
                      className="w-full rounded-xl border border-slate-200 bg-white pl-10 pr-4 py-2.5 text-xs text-[#14243A] focus:border-[#3659C9] focus:outline-none"
                    />
                  </div>
                </div>

                {/* Contact Phone */}
                <div>
                  <label className="block text-xs font-bold text-[#14243A] mb-1">
                    Phone / Mobile Number
                  </label>
                  <div className="relative">
                    <Phone className="absolute left-3.5 top-3 h-4 w-4 text-[#667085]" />
                    <input
                      type="tel"
                      placeholder="e.g. +91 9876543210"
                      value={phone}
                      onChange={(e) => setPhone(e.target.value)}
                      className="w-full rounded-xl border border-slate-200 bg-white pl-10 pr-4 py-2.5 text-xs text-[#14243A] focus:border-[#3659C9] focus:outline-none"
                    />
                  </div>
                </div>

                {/* Section / Division */}
                <div>
                  <label className="block text-xs font-bold text-[#14243A] mb-1">
                    Section / Division
                  </label>
                  <input
                    type="text"
                    maxLength={5}
                    placeholder="e.g. A, B"
                    value={section}
                    onChange={(e) => setSection(e.target.value.toUpperCase())}
                    className="w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-xs font-bold text-[#14243A] focus:border-[#3659C9] focus:outline-none"
                  />
                </div>
              </div>

              {/* Academic Interests / Bio */}
              <div>
                <label className="block text-xs font-bold text-[#14243A] mb-1">
                  Academic Interests & Notes
                </label>
                <textarea
                  rows={2}
                  placeholder="Optional academic focus areas, electives, or project domain..."
                  value={bio}
                  onChange={(e) => setBio(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 bg-white p-3 text-xs text-[#14243A] focus:border-[#3659C9] focus:outline-none"
                />
              </div>

              {/* Protected Institutional Fields Notice */}
              <div className="rounded-2xl border border-slate-200 bg-slate-50 p-4 text-xs text-[#667085] space-y-1.5">
                <p className="font-bold text-[#14243A] flex items-center gap-1.5">
                  <ShieldCheck className="h-4 w-4 text-[#268F83]" />
                  <span>Protected Institutional Fields (Managed by HOD/Admin):</span>
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1 text-[11px]">
                  <p>
                    • USN: <strong className="font-mono text-[#14243A]">{studentProfile.usn}</strong>
                  </p>
                  <p>
                    • Registered Email: <strong className="text-[#14243A]">{studentProfile.email}</strong>
                  </p>
                  <p>
                    • Department:{' '}
                    <strong className="text-[#14243A]">
                      {getDepartmentName(studentProfile.department)}
                    </strong>
                  </p>
                  <p>
                    • Enrolled Semester:{' '}
                    <strong className="text-[#14243A]">Semester {studentProfile.semester}</strong>
                  </p>
                </div>
              </div>

              {saving && uploadProgress > 0 && (
                <div className="space-y-1.5 pt-1 max-w-md">
                  <div className="flex justify-between text-[11px] font-bold text-[#14243A]">
                    <span>Saving profile photo...</span>
                    <span className="font-mono text-[#3659C9]">{uploadProgress}%</span>
                  </div>
                  <div className="h-2 w-full rounded-full bg-slate-100 overflow-hidden">
                    <div
                      className="h-full bg-[#3659C9] transition-all duration-150"
                      style={{ width: `${uploadProgress}%` }}
                    />
                  </div>
                </div>
              )}

              <div className="flex items-center gap-3 pt-2">
                <button
                  type="submit"
                  disabled={saving}
                  className="inline-flex items-center gap-2 rounded-xl bg-[#142B45] px-5 py-2.5 text-xs font-bold text-white hover:bg-[#1a3556] transition disabled:opacity-70 cursor-pointer"
                >
                  {saving ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin text-white" />
                      <span>Saving Changes...</span>
                    </>
                  ) : (
                    <span>Save Profile Changes</span>
                  )}
                </button>

                <button
                  type="button"
                  onClick={handleCancel}
                  disabled={saving}
                  className="rounded-xl border border-slate-200 px-5 py-2.5 text-xs font-bold text-[#667085] hover:bg-slate-50 transition cursor-pointer"
                >
                  Cancel
                </button>
              </div>
            </form>
          ) : (
            <div className="pt-4 border-t border-slate-100 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6 text-xs">
              <div className="space-y-1">
                <span className="font-bold text-[#667085] flex items-center gap-1.5">
                  <User className="h-3.5 w-3.5 text-[#3659C9]" />
                  <span>Student Full Name</span>
                </span>
                <p className="font-bold text-[#14243A] text-sm">{studentProfile.fullName}</p>
              </div>

              <div className="space-y-1">
                <span className="font-bold text-[#667085] flex items-center gap-1.5">
                  <Hash className="h-3.5 w-3.5 text-[#3659C9]" />
                  <span>University Seat Number (USN)</span>
                </span>
                <p className="font-mono font-bold text-[#14243A] text-sm">{studentProfile.usn}</p>
              </div>

              <div className="space-y-1">
                <span className="font-bold text-[#667085] flex items-center gap-1.5">
                  <Mail className="h-3.5 w-3.5 text-[#268F83]" />
                  <span>Registered Email ID</span>
                </span>
                <p className="font-semibold text-[#14243A] text-sm break-all">
                  {studentProfile.email}
                </p>
              </div>

              <div className="space-y-1">
                <span className="font-bold text-[#667085] flex items-center gap-1.5">
                  <School className="h-3.5 w-3.5 text-[#268F83]" />
                  <span>Engineering Department</span>
                </span>
                <p className="font-semibold text-[#14243A] text-sm">
                  {getDepartmentName(studentProfile.department)}
                </p>
              </div>

              <div className="space-y-1">
                <span className="font-bold text-[#667085] flex items-center gap-1.5">
                  <BookOpen className="h-3.5 w-3.5 text-[#3659C9]" />
                  <span>Current Semester & Section</span>
                </span>
                <p className="font-semibold text-[#14243A] text-sm">
                  Semester {studentProfile.semester}
                  {studentProfile.section ? ` · Section ${studentProfile.section}` : ''}
                </p>
              </div>

              <div className="space-y-1">
                <span className="font-bold text-[#667085] flex items-center gap-1.5">
                  <Calendar className="h-3.5 w-3.5 text-[#268F83]" />
                  <span>Academic Year & Status</span>
                </span>
                <p className="font-bold text-emerald-700 text-sm">
                  {studentProfile.academicYear || '2025-26'} · {studentProfile.status}
                </p>
              </div>

              {studentProfile.phone && (
                <div className="space-y-1">
                  <span className="font-bold text-[#667085] flex items-center gap-1.5">
                    <Phone className="h-3.5 w-3.5 text-[#3659C9]" />
                    <span>Contact Number</span>
                  </span>
                  <p className="font-semibold text-[#14243A] text-sm">{studentProfile.phone}</p>
                </div>
              )}

              {studentProfile.bio && (
                <div className="sm:col-span-2 space-y-1">
                  <span className="font-bold text-[#667085] flex items-center gap-1.5">
                    <FileText className="h-3.5 w-3.5 text-[#268F83]" />
                    <span>Academic Interests & Notes</span>
                  </span>
                  <p className="text-[#14243A] text-xs leading-relaxed">{studentProfile.bio}</p>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
