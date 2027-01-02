import { useState, useRef, useEffect } from 'react';
import { useAuth } from '../../context/AuthContext';
import { doc, setDoc, serverTimestamp } from 'firebase/firestore';
import { db } from '../../lib/firebase';
import { getDepartmentName } from '../../lib/departments';
import { 
  User, 
  Mail, 
  Building2, 
  ShieldCheck, 
  CheckCircle2, 
  Camera, 
  X, 
  Loader2, 
  Save, 
  AlertCircle,
  Phone,
  Briefcase,
  Edit3,
  RotateCcw,
  ExternalLink
} from 'lucide-react';
import { validateProfileImage, readFileAsDataUrl, uploadProfilePhoto } from '../../lib/profileStorage';

export default function MyProfilePage() {
  const { adminProfile, user, updateLocalProfile } = useAuth();

  // Mode Toggle: View Mode vs Edit Mode
  const [isEditing, setIsEditing] = useState(false);

  // Form Fields
  const [fullName, setFullName] = useState(adminProfile?.fullName || '');
  const [designation, setDesignation] = useState(adminProfile?.designation || 'Head of Department (HOD)');
  const [phone, setPhone] = useState((adminProfile as any)?.phone || '');
  
  // Profile Photo Upload State
  const [selectedImageFile, setSelectedImageFile] = useState<File | null>(null);
  const [imagePreviewUrl, setImagePreviewUrl] = useState<string | null>(
    adminProfile?.profileImageUrl || adminProfile?.photoURL || null
  );
  const [photoRemoved, setPhotoRemoved] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [photoError, setPhotoError] = useState<string | null>(null);
  const [storageConsoleUrl, setStorageConsoleUrl] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Action feedback states
  const [saving, setSaving] = useState(false);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Sync state when adminProfile loads or updates while not actively editing
  useEffect(() => {
    if (adminProfile && !isEditing) {
      setFullName(adminProfile.fullName || '');
      setDesignation(adminProfile.designation || 'Head of Department (HOD)');
      setPhone((adminProfile as any).phone || '');
      setImagePreviewUrl(adminProfile.profileImageUrl || adminProfile.photoURL || null);
      setPhotoRemoved(false);
    }
  }, [adminProfile, isEditing]);

  const photoUrl = photoRemoved
    ? null
    : (imagePreviewUrl || adminProfile?.profileImageUrl || adminProfile?.photoURL || user?.photoURL);

  const userInitials = (fullName || adminProfile?.fullName)
    ? (fullName || adminProfile?.fullName || 'HOD')
        .split(' ')
        .filter(Boolean)
        .map(n => n[0])
        .join('')
        .slice(0, 2)
        .toUpperCase()
    : 'HOD';

  const handleImageFileSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setPhotoError(null);
    setStorageConsoleUrl(null);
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
      setPhotoError('Could not generate preview for selected image.');
    }
  };

  const handleRemovePhoto = () => {
    setSelectedImageFile(null);
    setImagePreviewUrl(null);
    setPhotoRemoved(true);
    setPhotoError(null);
    setStorageConsoleUrl(null);
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  };

  const handleCancelEdit = () => {
    if (adminProfile) {
      setFullName(adminProfile.fullName || '');
      setDesignation(adminProfile.designation || 'Head of Department (HOD)');
      setPhone((adminProfile as any).phone || '');
      setImagePreviewUrl(adminProfile.profileImageUrl || adminProfile.photoURL || null);
    }
    setSelectedImageFile(null);
    setPhotoRemoved(false);
    setUploadProgress(0);
    setPhotoError(null);
    setStorageConsoleUrl(null);
    setErrorMsg(null);
    setIsEditing(false);
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;

    if (!fullName.trim()) {
      setErrorMsg('Full Name cannot be empty.');
      return;
    }

    setSaving(true);
    setUploadProgress(0);
    setSuccessMsg(null);
    setErrorMsg(null);
    setPhotoError(null);
    setStorageConsoleUrl(null);

    try {
      let finalPhotoUrl = photoRemoved
        ? ''
        : (adminProfile?.profileImageUrl || adminProfile?.photoURL || '');

      if (selectedImageFile) {
        const photoRes = await uploadProfilePhoto(selectedImageFile, user.uid, (p) => setUploadProgress(p));
        if (photoRes.success) {
          finalPhotoUrl = photoRes.url;
        } else {
          setErrorMsg(photoRes.error || 'Failed to upload photo.');
          if (photoRes.consoleUrl) {
            setStorageConsoleUrl(photoRes.consoleUrl);
          }
          setSaving(false);
          return;
        }
      }

      const adminDocRef = doc(db, 'admins', user.uid);
      const preservedDept = adminProfile?.department || 'aiml';
      const preservedEmail = (adminProfile?.email || user.email || '').trim().toLowerCase();
      const preservedRole = adminProfile?.role || 'HOD';
      const preservedStatus = adminProfile?.status || 'ACTIVE';

      await setDoc(
        adminDocRef,
        {
          uid: user.uid,
          fullName: fullName.trim(),
          email: preservedEmail,
          department: preservedDept,
          role: preservedRole,
          status: preservedStatus,
          designation: designation.trim(),
          phone: phone.trim(),
          profileImageUrl: finalPhotoUrl,
          photoURL: finalPhotoUrl,
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      );

      updateLocalProfile({
        fullName: fullName.trim(),
        email: preservedEmail,
        department: preservedDept,
        designation: designation.trim(),
        phone: phone.trim(),
        profileImageUrl: finalPhotoUrl,
        photoURL: finalPhotoUrl,
      });

      setImagePreviewUrl(finalPhotoUrl || null);
      setSelectedImageFile(null);
      setPhotoRemoved(false);
      setSuccessMsg('Profile details and photo updated successfully!');
      setIsEditing(false);
    } catch (err: any) {
      console.error('Error updating profile in Firestore:', err);
      setErrorMsg(err.message || 'Failed to update profile record in database.');
    } finally {
      setSaving(false);
      setUploadProgress(0);
    }
  };

  return (
    <div className="space-y-6 max-w-4xl mx-auto">
      
      {/* Page Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-extrabold text-[#14243A]">
            My Administrative Profile
          </h1>
          <p className="text-xs text-[#667085] mt-1">
            Basaveshwar Engineering College, Bagalkot — EduGenix AI Administration
          </p>
        </div>

        {/* View / Edit Mode Toggle Button */}
        {!isEditing ? (
          <button
            type="button"
            onClick={() => {
              setIsEditing(true);
              setSuccessMsg(null);
              setErrorMsg(null);
            }}
            className="inline-flex items-center gap-2 rounded-xl bg-[#14243A] px-5 py-2.5 text-xs font-bold text-white shadow-xs hover:bg-[#1f334f] transition active:scale-95"
          >
            <Edit3 className="h-4 w-4 text-[#D5B779]" />
            <span>Edit Profile</span>
          </button>
        ) : (
          <button
            type="button"
            onClick={handleCancelEdit}
            className="inline-flex items-center gap-2 rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-xs font-bold text-[#667085] hover:bg-slate-50 transition"
          >
            <RotateCcw className="h-4 w-4" />
            <span>Cancel Editing</span>
          </button>
        )}
      </div>

      {/* Success Banner */}
      {successMsg && (
        <div className="flex items-center gap-2.5 rounded-2xl border border-emerald-200 bg-emerald-50 p-4 text-xs font-bold text-emerald-800 shadow-2xs">
          <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
          <span>{successMsg}</span>
        </div>
      )}

      {/* Error Banner */}
      {errorMsg && (
        <div className="rounded-2xl border border-red-200 bg-red-50 p-4 text-xs font-bold text-red-700 shadow-2xs space-y-2">
          <div className="flex items-start gap-2.5">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" />
            <div className="space-y-1">
              <p>{errorMsg}</p>
              {storageConsoleUrl && (
                <a
                  href={storageConsoleUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="mt-2 inline-flex items-center gap-1.5 rounded-lg bg-red-700 px-3 py-1.5 text-xs font-bold text-white hover:bg-red-800 transition"
                >
                  <span>Open Firebase Storage Console</span>
                  <ExternalLink className="h-3.5 w-3.5" />
                </a>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Profile Overview Card */}
      <div className="rounded-3xl border border-slate-200/90 bg-white p-6 sm:p-8 shadow-xs">
        <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-6">
          
          {/* Avatar and Photo Controls */}
          <div className="flex items-center gap-5">
            <div className="relative flex h-20 w-20 shrink-0 items-center justify-center rounded-2xl bg-[#14243A] text-white overflow-hidden shadow-md ring-4 ring-[#D5B779]/20">
              {photoUrl ? (
                <img 
                  src={photoUrl} 
                  alt="Profile Avatar" 
                  className="h-full w-full object-cover" 
                  referrerPolicy="no-referrer"
                />
              ) : (
                <span className="font-display text-2xl font-black text-[#D5B779]">{userInitials}</span>
              )}
            </div>

            <div className="space-y-1.5">
              <div>
                <h2 className="font-display text-lg font-bold text-[#14243A]">
                  {adminProfile?.fullName || 'Administrator'}
                </h2>
                <p className="text-xs text-[#667085]">
                  {adminProfile?.designation || 'Head of Department (HOD)'}
                </p>
              </div>

              {/* Photo Controls enabled in Edit Mode */}
              {isEditing && (
                <div className="space-y-1 pt-1">
                  <div className="flex items-center gap-2">
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept="image/jpeg,image/png,image/webp"
                      onChange={handleImageFileSelect}
                      className="hidden"
                      id="profile-photo-edit-input"
                    />
                    <label
                      htmlFor="profile-photo-edit-input"
                      className="cursor-pointer inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3 py-1 text-xs font-bold text-[#14243A] hover:bg-slate-100 transition"
                    >
                      <Camera className="h-3.5 w-3.5 text-[#635BDB]" />
                      <span>{photoUrl ? 'Replace Photo' : 'Upload Photo'}</span>
                    </label>

                    {photoUrl && (
                      <button
                        type="button"
                        onClick={handleRemovePhoto}
                        className="inline-flex items-center gap-1 rounded-xl border border-red-200 bg-red-50 px-2.5 py-1 text-xs font-bold text-red-600 hover:bg-red-100 transition"
                      >
                        <X className="h-3.5 w-3.5" />
                        <span>Remove</span>
                      </button>
                    )}
                  </div>
                  <p className="text-[10px] text-[#667085]">
                    Supports JPEG, PNG, WebP up to 5MB.
                  </p>
                  {photoError && <p className="text-[11px] font-bold text-red-600">{photoError}</p>}
                </div>
              )}
            </div>
          </div>

          {/* Read-Only Status & Role Badges */}
          <div className="flex flex-col items-start sm:items-end gap-1.5">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-300 bg-emerald-50 px-3 py-1 text-xs font-extrabold text-emerald-800">
              <span className="h-2 w-2 rounded-full bg-emerald-500" />
              <span>{adminProfile?.status || 'ACTIVE'}</span>
            </span>
            <span className="rounded-lg bg-[#635BDB]/10 px-2.5 py-0.5 text-xs font-bold text-[#635BDB]">
              {adminProfile?.role === 'SUPER_ADMIN' ? 'College Super Admin' : 'Head of Department (HOD)'}
            </span>
          </div>

        </div>
      </div>

      {/* Details Form */}
      <form onSubmit={handleSaveProfile} className="space-y-6">
        <div className="rounded-3xl border border-slate-200/90 bg-white p-6 sm:p-8 shadow-xs space-y-6">
          <div className="flex items-center justify-between border-b border-slate-100 pb-3">
            <h3 className="font-display text-base font-bold text-[#14243A]">
              Personal & Academic Details
            </h3>
            {isEditing && (
              <span className="text-xs font-bold text-[#635BDB]">Editing Mode Active</span>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
            {/* Full Name */}
            <div>
              <label className="block text-xs font-bold text-[#14243A] mb-1">
                Full Name {isEditing && <span className="text-red-500">*</span>}
              </label>
              <div className="relative">
                <User className="absolute left-3.5 top-3 h-4 w-4 text-[#667085]" />
                <input
                  type="text"
                  required
                  disabled={!isEditing}
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  className={`w-full rounded-xl border pl-10 pr-4 py-2.5 text-xs transition ${
                    isEditing
                      ? 'border-slate-300 bg-white text-[#14243A] focus:border-[#635BDB] focus:ring-2 focus:ring-[#635BDB]/20 focus:outline-none'
                      : 'border-slate-200 bg-slate-50 text-slate-700 cursor-not-allowed font-medium'
                  }`}
                />
              </div>
            </div>

            {/* Official Email (Protected - Read-Only) */}
            <div>
              <label className="block text-xs font-bold text-[#14243A] mb-1">
                Official Email <span className="font-normal text-slate-400">(Immutable)</span>
              </label>
              <div className="relative">
                <Mail className="absolute left-3.5 top-3 h-4 w-4 text-[#667085]" />
                <input
                  type="email"
                  disabled
                  value={adminProfile?.email || user?.email || ''}
                  className="w-full rounded-xl border border-slate-200 bg-slate-100 pl-10 pr-4 py-2.5 text-xs text-slate-500 cursor-not-allowed font-mono"
                />
              </div>
            </div>

            {/* Department (Protected - Read-Only) */}
            <div>
              <label className="block text-xs font-bold text-[#14243A] mb-1">
                Assigned Department <span className="font-normal text-slate-400">(Institutional Scope)</span>
              </label>
              <div className="relative">
                <Building2 className="absolute left-3.5 top-3 h-4 w-4 text-[#667085]" />
                <input
                  type="text"
                  disabled
                  value={getDepartmentName(adminProfile?.department || '')}
                  className="w-full rounded-xl border border-slate-200 bg-slate-100 pl-10 pr-4 py-2.5 text-xs text-slate-700 cursor-not-allowed font-semibold"
                />
              </div>
            </div>

            {/* Designation (Editable in Edit Mode) */}
            <div>
              <label className="block text-xs font-bold text-[#14243A] mb-1">
                Academic Designation
              </label>
              <div className="relative">
                <Briefcase className="absolute left-3.5 top-3 h-4 w-4 text-[#667085]" />
                <input
                  type="text"
                  disabled={!isEditing}
                  value={designation}
                  onChange={(e) => setDesignation(e.target.value)}
                  className={`w-full rounded-xl border pl-10 pr-4 py-2.5 text-xs transition ${
                    isEditing
                      ? 'border-slate-300 bg-white text-[#14243A] focus:border-[#635BDB] focus:ring-2 focus:ring-[#635BDB]/20 focus:outline-none'
                      : 'border-slate-200 bg-slate-50 text-slate-700 cursor-not-allowed font-medium'
                  }`}
                />
              </div>
            </div>

            {/* Contact Phone (Editable in Edit Mode) */}
            <div>
              <label className="block text-xs font-bold text-[#14243A] mb-1">
                Official Contact Phone
              </label>
              <div className="relative">
                <Phone className="absolute left-3.5 top-3 h-4 w-4 text-[#667085]" />
                <input
                  type="tel"
                  disabled={!isEditing}
                  placeholder="+91 98450 12345"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  className={`w-full rounded-xl border pl-10 pr-4 py-2.5 text-xs transition ${
                    isEditing
                      ? 'border-slate-300 bg-white text-[#14243A] focus:border-[#635BDB] focus:ring-2 focus:ring-[#635BDB]/20 focus:outline-none'
                      : 'border-slate-200 bg-slate-50 text-slate-700 cursor-not-allowed font-medium'
                  }`}
                />
              </div>
            </div>

            {/* Authorization Role (Protected - Read-Only) */}
            <div>
              <label className="block text-xs font-bold text-[#14243A] mb-1">
                Authorization Scope <span className="font-normal text-slate-400">(Protected Role)</span>
              </label>
              <div className="relative">
                <ShieldCheck className="absolute left-3.5 top-3 h-4 w-4 text-[#667085]" />
                <input
                  type="text"
                  disabled
                  value={adminProfile?.role === 'SUPER_ADMIN' ? 'Institutional Super Administrator' : 'Head of Department (HOD)'}
                  className="w-full rounded-xl border border-slate-200 bg-slate-100 pl-10 pr-4 py-2.5 text-xs text-slate-700 cursor-not-allowed font-bold"
                />
              </div>
            </div>
          </div>

          {saving && uploadProgress > 0 && (
            <div className="space-y-1.5 pt-2">
              <div className="flex justify-between text-[11px] font-bold text-[#14243A]">
                <span>Uploading and saving profile photo...</span>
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

          {/* Edit Mode Save & Cancel Actions */}
          {isEditing && (
            <div className="pt-4 flex items-center justify-end gap-3 border-t border-slate-100">
              <button
                type="button"
                onClick={handleCancelEdit}
                disabled={saving}
                className="rounded-xl border border-slate-300 bg-white px-5 py-2.5 text-xs font-bold text-[#667085] hover:bg-slate-50 transition"
              >
                Cancel
              </button>

              <button
                type="submit"
                disabled={saving}
                className="inline-flex items-center gap-2 rounded-xl bg-[#14243A] px-6 py-2.5 text-xs font-bold text-white shadow-xs hover:bg-[#1f334f] transition active:scale-95 disabled:opacity-70"
              >
                {saving ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin text-[#D5B779]" />
                    <span>Saving Profile...</span>
                  </>
                ) : (
                  <>
                    <Save className="h-4 w-4 text-[#D5B779]" />
                    <span>Save Changes</span>
                  </>
                )}
              </button>
            </div>
          )}
        </div>
      </form>

    </div>
  );
}
