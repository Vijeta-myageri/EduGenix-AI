import { useState, useRef, useEffect } from 'react';
import { useAuth } from '../../context/AuthContext';
import { doc, setDoc, serverTimestamp } from 'firebase/firestore';
import { db } from '../../lib/firebase';
import { 
  User, 
  Mail, 
  Briefcase, 
  School, 
  UploadCloud, 
  X, 
  Edit3, 
  CheckCircle2, 
  AlertCircle, 
  Loader2, 
  ShieldCheck 
} from 'lucide-react';
import { getDepartmentName } from '../../lib/departments';
import { validateProfileImage, readFileAsDataUrl, uploadProfilePhoto } from '../../lib/profileStorage';

export default function FacultyProfile() {
  const { facultyProfile, user, updateLocalProfile } = useAuth();

  const [isEditing, setIsEditing] = useState(false);
  const [fullName, setFullName] = useState(facultyProfile?.fullName || '');
  const [designation, setDesignation] = useState(facultyProfile?.designation || 'Assistant Professor');

  // Photo state
  const [selectedImageFile, setSelectedImageFile] = useState<File | null>(null);
  const [imagePreviewUrl, setImagePreviewUrl] = useState<string | null>(
    facultyProfile?.profileImageUrl || facultyProfile?.photoURL || null
  );
  const [photoRemoved, setPhotoRemoved] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [photoError, setPhotoError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  useEffect(() => {
    if (facultyProfile && !isEditing) {
      setFullName(facultyProfile.fullName || '');
      setDesignation(facultyProfile.designation || 'Assistant Professor');
      setImagePreviewUrl(facultyProfile.profileImageUrl || facultyProfile.photoURL || null);
      setPhotoRemoved(false);
    }
  }, [facultyProfile, isEditing]);

  const photoUrl = photoRemoved
    ? null
    : (imagePreviewUrl || facultyProfile?.profileImageUrl || facultyProfile?.photoURL || user?.photoURL);

  const userInitials = (fullName || facultyProfile?.fullName)
    ? (fullName || facultyProfile?.fullName || 'FC')
        .split(' ')
        .filter(Boolean)
        .map((n) => n[0])
        .join('')
        .slice(0, 2)
        .toUpperCase()
    : 'FC';

  const handleOpenEdit = () => {
    setFullName(facultyProfile?.fullName || '');
    setDesignation(facultyProfile?.designation || 'Assistant Professor');
    setSelectedImageFile(null);
    setImagePreviewUrl(facultyProfile?.profileImageUrl || facultyProfile?.photoURL || null);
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
    setImagePreviewUrl(facultyProfile?.profileImageUrl || facultyProfile?.photoURL || null);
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
    } catch (err) {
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
    if (!user) return;

    setSaving(true);
    setUploadProgress(0);
    setError(null);
    setSuccess(null);
    setPhotoError(null);

    if (!fullName.trim()) {
      setError('Full Name is required.');
      setSaving(false);
      return;
    }

    try {
      let finalPhotoUrl = photoRemoved
        ? ''
        : (facultyProfile?.profileImageUrl || facultyProfile?.photoURL || '');

      if (selectedImageFile) {
        const photoRes = await uploadProfilePhoto(selectedImageFile, user.uid, (p) => setUploadProgress(p));
        if (photoRes.success) {
          finalPhotoUrl = photoRes.url;
        } else {
          setPhotoError(photoRes.error || 'Failed to upload photo.');
          setError(photoRes.error || 'Failed to upload profile photo.');
          setSaving(false);
          return;
        }
      }

      const targetFacultyUid = facultyProfile?.uid || user.uid;

      await setDoc(
        doc(db, 'faculty', targetFacultyUid),
        {
          id: targetFacultyUid,
          uid: targetFacultyUid,
          fullName: fullName.trim(),
          designation: designation.trim(),
          email: facultyProfile?.email || user.email || '',
          department: facultyProfile?.department || 'aiml',
          status: facultyProfile?.status || 'ACTIVE',
          role: facultyProfile?.role || 'FACULTY',
          profileImageUrl: finalPhotoUrl,
          photoURL: finalPhotoUrl,
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      );

      // Update in-memory profile instantly
      updateLocalProfile({
        fullName: fullName.trim(),
        designation: designation.trim(),
        profileImageUrl: finalPhotoUrl,
        photoURL: finalPhotoUrl,
      });

      setImagePreviewUrl(finalPhotoUrl || null);
      setSelectedImageFile(null);
      setPhotoRemoved(false);
      setSuccess('Profile updated successfully!');
      setIsEditing(false);
    } catch (err: any) {
      console.error('Profile update error:', err);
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
            My Administrative Profile
          </h1>
          <p className="text-xs text-[#667085] mt-1">
            View and manage your official faculty credentials at Basaveshwar Engineering College.
          </p>
        </div>

        {!isEditing && (
          <button
            onClick={handleOpenEdit}
            className="inline-flex items-center gap-2 rounded-xl bg-[#14243A] px-4 py-2.5 text-xs font-bold text-white hover:bg-[#1f334f] transition shadow-xs"
          >
            <Edit3 className="h-4 w-4 text-[#D5B779]" />
            <span>Edit Profile</span>
          </button>
        )}
      </div>

      {/* Messages */}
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
      <div className="rounded-3xl border border-slate-200/90 bg-white shadow-xs overflow-hidden">
        
        {/* Cover Accent */}
        <div className="h-28 bg-gradient-to-r from-[#14243A] via-[#36A89A] to-[#635BDB]" />

        <div className="p-6 sm:p-8 -mt-12 space-y-6">
          
          {/* Avatar Lockup */}
          <div className="flex flex-col sm:flex-row items-start sm:items-end justify-between gap-4">
            <div className="flex items-end gap-4">
              <div className="relative h-24 w-24 shrink-0 rounded-2xl bg-[#14243A] border-4 border-white shadow-md overflow-hidden ring-2 ring-[#36A89A]">
                {photoUrl ? (
                  <img src={photoUrl} alt="Faculty Avatar" className="h-full w-full object-cover" />
                ) : (
                  <div className="flex h-full w-full items-center justify-center font-display text-xl font-black text-[#D5B779]">
                    {userInitials}
                  </div>
                )}
              </div>

              <div className="pb-1">
                <h2 className="font-display text-xl font-extrabold text-[#14243A]">
                  {facultyProfile?.fullName || 'Faculty Member'}
                </h2>
                <p className="text-xs font-semibold text-[#36A89A]">
                  {facultyProfile?.designation || 'Assistant Professor'}
                </p>
              </div>
            </div>

            <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 border border-emerald-200 px-3 py-1 text-xs font-bold text-emerald-800">
              <ShieldCheck className="h-4 w-4 text-emerald-600" />
              <span>APPROVED FACULTY</span>
            </span>
          </div>

          {/* Form / Read View */}
          {isEditing ? (
            <form onSubmit={handleSaveProfile} className="pt-4 border-t border-slate-100 space-y-5">
              
              {/* Photo Upload */}
              <div>
                <label className="block text-xs font-bold text-[#14243A] mb-1">
                  Change Profile Photo
                </label>
                <div className="flex items-center gap-3">
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    onChange={handleImageFileSelect}
                    className="hidden"
                    id="faculty-profile-photo-edit-input"
                  />
                  <label
                    htmlFor="faculty-profile-photo-edit-input"
                    className="cursor-pointer inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2 text-xs font-bold text-[#14243A] hover:bg-slate-100 transition"
                  >
                    <UploadCloud className="h-4 w-4 text-[#635BDB]" />
                    <span>{photoUrl ? 'Replace Photo' : 'Upload New Photo'}</span>
                  </label>

                  {photoUrl && (
                    <button
                      type="button"
                      onClick={handleRemovePhoto}
                      className="inline-flex items-center gap-1 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs font-bold text-red-600 hover:bg-red-100 transition"
                    >
                      <X className="h-4 w-4" />
                      <span>Remove</span>
                    </button>
                  )}
                </div>
                {photoError && <p className="mt-1 text-xs text-red-600 font-bold">{photoError}</p>}
              </div>

              {/* Full Name */}
              <div>
                <label className="block text-xs font-bold text-[#14243A] mb-1">
                  Full Name (with Title)
                </label>
                <div className="relative max-w-md">
                  <User className="absolute left-3.5 top-3 h-4 w-4 text-[#667085]" />
                  <input
                    type="text"
                    required
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 bg-white pl-10 pr-4 py-2.5 text-xs text-[#14243A] focus:border-[#635BDB] focus:outline-none"
                  />
                </div>
              </div>

              {/* Designation */}
              <div>
                <label className="block text-xs font-bold text-[#14243A] mb-1">
                  Academic Designation
                </label>
                <div className="relative max-w-md">
                  <Briefcase className="absolute left-3.5 top-3 h-4 w-4 text-[#667085]" />
                  <select
                    value={designation}
                    onChange={(e) => setDesignation(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 bg-white pl-10 pr-3 py-2.5 text-xs text-[#14243A] focus:border-[#635BDB] focus:outline-none appearance-none"
                  >
                    <option value="Professor">Professor</option>
                    <option value="Associate Professor">Associate Professor</option>
                    <option value="Assistant Professor">Assistant Professor</option>
                    <option value="Lecturer">Lecturer</option>
                  </select>
                </div>
              </div>

              {/* Immutable Fields Notice */}
              <div className="rounded-2xl border border-slate-200 bg-slate-50 p-4 text-xs text-[#667085] space-y-1">
                <p className="font-bold text-[#14243A]">Institutional Protected Fields:</p>
                <p>Official Email (<strong className="text-[#14243A]">{facultyProfile?.email}</strong>) and Engineering Department (<strong className="text-[#14243A]">{getDepartmentName(facultyProfile?.department)}</strong>) are managed by the Head of Department.</p>
              </div>

              {saving && uploadProgress > 0 && (
                <div className="space-y-1.5 pt-1 max-w-md">
                  <div className="flex justify-between text-[11px] font-bold text-[#14243A]">
                    <span>Saving profile photo...</span>
                    <span className="font-mono text-[#635BDB]">{uploadProgress}%</span>
                  </div>
                  <div className="h-2 w-full rounded-full bg-slate-100 overflow-hidden">
                    <div
                      className="h-full bg-gradient-to-r from-[#14243A] via-[#635BDB] to-[#36A89A] transition-all duration-150"
                      style={{ width: `${uploadProgress}%` }}
                    />
                  </div>
                </div>
              )}

              {/* Form Buttons */}
              <div className="flex items-center gap-3 pt-2">
                <button
                  type="submit"
                  disabled={saving}
                  className="inline-flex items-center gap-2 rounded-xl bg-[#14243A] px-5 py-2.5 text-xs font-bold text-white hover:bg-[#1f334f] transition disabled:opacity-70"
                >
                  {saving ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin text-[#D5B779]" />
                      <span>Saving Profile...</span>
                    </>
                  ) : (
                    <span>Save Changes</span>
                  )}
                </button>

                <button
                  type="button"
                  onClick={handleCancel}
                  disabled={saving}
                  className="rounded-xl border border-slate-200 px-5 py-2.5 text-xs font-bold text-[#667085] hover:bg-slate-50 transition"
                >
                  Cancel
                </button>
              </div>

            </form>
          ) : (
            <div className="pt-4 border-t border-slate-100 grid grid-cols-1 sm:grid-cols-2 gap-6 text-xs">
              
              <div className="space-y-1">
                <span className="font-bold text-[#667085] flex items-center gap-1.5">
                  <Mail className="h-3.5 w-3.5 text-[#635BDB]" />
                  <span>Official Email Address</span>
                </span>
                <p className="font-semibold text-[#14243A] text-sm">{facultyProfile?.email}</p>
              </div>

              <div className="space-y-1">
                <span className="font-bold text-[#667085] flex items-center gap-1.5">
                  <School className="h-3.5 w-3.5 text-[#36A89A]" />
                  <span>Engineering Department</span>
                </span>
                <p className="font-semibold text-[#14243A] text-sm">{getDepartmentName(facultyProfile?.department)}</p>
              </div>

              <div className="space-y-1">
                <span className="font-bold text-[#667085] flex items-center gap-1.5">
                  <Briefcase className="h-3.5 w-3.5 text-[#D5B779]" />
                  <span>Designation</span>
                </span>
                <p className="font-semibold text-[#14243A] text-sm">{facultyProfile?.designation || 'Assistant Professor'}</p>
              </div>

              <div className="space-y-1">
                <span className="font-bold text-[#667085] flex items-center gap-1.5">
                  <ShieldCheck className="h-3.5 w-3.5 text-emerald-600" />
                  <span>Account Status</span>
                </span>
                <p className="font-bold text-emerald-700 text-sm">ACTIVE & APPROVED</p>
              </div>

            </div>
          )}

        </div>
      </div>

    </div>
  );
}
