/**
 * My Profile modal (hosted deployment).
 *
 * Shows the signed-in admin's identity and application role, lets them set a
 * small custom avatar (client-resized, Firestore-persisted — Spark-safe) and
 * an optional display-name override. The Google email is read-only: NTK API
 * Tester authenticates with Google only, and passwords are managed by
 * Google — no password controls exist anywhere in this app.
 */
import { useEffect, useRef, useState } from "react";
import { Camera, ExternalLink, Loader2, X } from "lucide-react";
import { useSession } from "../auth/SessionContext";
import { saveMyProfile } from "../auth/profiles";
import { processAvatarFile, AvatarValidationError } from "../lib/avatar-image";
import Avatar from "./Avatar";

declare const __BUILD_TIME__: string;

export default function MyProfileModal({
  open,
  onClose,
  initialTab = "profile",
}: {
  open: boolean;
  onClose: () => void;
  initialTab?: "profile" | "avatar";
}) {
  const session = useSession();
  const [name, setName] = useState("");
  const [nameDirty, setNameDirty] = useState(false);
  const [savingName, setSavingName] = useState(false);
  const [avatarBusy, setAvatarBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const dialogRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (open) {
      setName(session.profile?.displayNameOverride ?? session.user.displayName ?? "");
      setNameDirty(false);
      setError(null);
      setNotice(null);
      if (initialTab === "avatar") {
        // Focus the change-avatar control when opened from that menu item.
        setTimeout(() => fileInputRef.current?.click(), 50);
      }
    }
  }, [open, initialTab, session.profile, session.user.displayName]);

  useEffect(() => {
    if (!open) return;
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") onClose();
    }
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const roleLabel = session.isInitialSuperAdmin
    ? "Initial Super Admin"
    : session.isSuperAdmin
      ? "Super Admin"
      : "Admin";
  const selfAdmin = session.admins.find((a) => a.uid === session.user.uid);
  const approvedAt = selfAdmin?.approvedAt ?? null;
  const hasCustomAvatar = Boolean(session.profile?.avatarDataUrl);

  const saveName = async () => {
    setSavingName(true);
    setError(null);
    setNotice(null);
    try {
      const trimmed = name.trim();
      await saveMyProfile(session.user.uid, {
        displayNameOverride: trimmed.length > 0 ? trimmed.slice(0, 60) : null,
      });
      setNameDirty(false);
      setNotice("Display name saved.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save display name.");
    } finally {
      setSavingName(false);
    }
  };

  const onPickFile = async (file: File | null | undefined) => {
    if (!file) return;
    setAvatarBusy(true);
    setError(null);
    setNotice(null);
    try {
      const result = await processAvatarFile(file);
      await saveMyProfile(session.user.uid, { avatarDataUrl: result.dataUrl });
      setNotice("Avatar updated.");
    } catch (err) {
      setError(err instanceof AvatarValidationError ? err.message : "Could not save avatar.");
    } finally {
      setAvatarBusy(false);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  };

  const removeAvatar = async () => {
    setAvatarBusy(true);
    setError(null);
    setNotice(null);
    try {
      await saveMyProfile(session.user.uid, { avatarDataUrl: null });
      setNotice("Custom avatar removed — using your Google photo.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not remove avatar.");
    } finally {
      setAvatarBusy(false);
    }
  };

  const buildStamp = (() => {
    try {
      return new Date(__BUILD_TIME__).toLocaleString();
    } catch {
      return String(__BUILD_TIME__);
    }
  })();

  return (
    <div
      className="fixed inset-0 z-[80] grid place-items-center bg-black/40 p-4"
      role="dialog"
      aria-modal="true"
      aria-label="My Profile"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        ref={dialogRef}
        className="w-full max-w-md rounded-2xl bg-white shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-gray-100 px-5 py-4">
          <h2 className="text-base font-semibold text-gray-900">My Profile</h2>
          <button
            onClick={onClose}
            aria-label="Close profile"
            className="rounded-lg p-1.5 text-gray-400 hover:bg-gray-100 hover:text-gray-600"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="space-y-5 px-5 py-5">
          {/* Identity */}
          <div className="flex items-center gap-4">
            <div className="relative">
              <Avatar
                uid={session.user.uid}
                googlePhotoUrl={session.photoURL}
                name={session.displayName ?? session.email}
                liveProfile={session.profile}
                size={72}
              />
              {avatarBusy && (
                <div className="absolute inset-0 grid place-items-center rounded-full bg-white/70">
                  <Loader2 className="h-6 w-6 animate-spin text-primary-600" />
                </div>
              )}
            </div>
            <div className="min-w-0">
              <p className="truncate text-base font-semibold text-gray-900">
                {session.displayName ?? "NTK API Tester admin"}
              </p>
              <p className="truncate text-sm text-gray-500">{session.email ?? "—"}</p>
              <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                <span className="rounded-full bg-primary-50 px-2 py-0.5 text-[11px] font-semibold text-primary-700">
                  {roleLabel}
                </span>
                <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-medium text-emerald-700">
                  Approved
                </span>
              </div>
            </div>
          </div>

          {/* Details */}
          <dl className="grid grid-cols-2 gap-x-4 gap-y-3 rounded-xl border border-gray-100 bg-gray-50 px-4 py-3 text-sm">
            <div>
              <dt className="text-[11px] font-medium uppercase tracking-wide text-gray-400">Google email</dt>
              <dd className="mt-0.5 truncate text-gray-700" title={session.email ?? undefined}>
                {session.email ?? "—"} <span className="sr-only">(managed by Google — read-only)</span>
              </dd>
            </div>
            <div>
              <dt className="text-[11px] font-medium uppercase tracking-wide text-gray-400">Approved</dt>
              <dd className="mt-0.5 text-gray-700">{approvedAt ? approvedAt.toLocaleDateString() : "—"}</dd>
            </div>
          </dl>

          {/* Display name override */}
          <div>
            <label htmlFor="profile-display-name" className="text-xs font-medium text-gray-600">
              Display name (application only)
            </label>
            <div className="mt-1 flex gap-2">
              <input
                id="profile-display-name"
                type="text"
                value={name}
                maxLength={60}
                onChange={(e) => {
                  setName(e.target.value);
                  setNameDirty(true);
                }}
                className="min-w-0 flex-1 rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm focus:border-primary-500 focus:outline-none focus:ring-1 focus:ring-primary-500"
              />
              <button
                onClick={saveName}
                disabled={!nameDirty || savingName}
                className="rounded-lg bg-primary-600 px-3 py-2 text-sm font-medium text-white hover:bg-primary-700 disabled:opacity-40"
              >
                {savingName ? "Saving…" : "Save"}
              </button>
            </div>
            <p className="mt-1 text-[11px] text-gray-400">
              Overrides how your name appears in NTK API Tester. Your Google email never changes.
            </p>
          </div>

          {/* Avatar controls */}
          <div className="flex flex-wrap items-center gap-2">
            <input
              ref={fileInputRef}
              type="file"
              accept="image/png,image/jpeg,image/webp"
              className="hidden"
              aria-hidden="true"
              tabIndex={-1}
              onChange={(e) => onPickFile(e.target.files?.[0])}
            />
            <button
              onClick={() => fileInputRef.current?.click()}
              disabled={avatarBusy}
              className="inline-flex items-center gap-2 rounded-lg border border-gray-300 px-3 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50 disabled:opacity-50"
            >
              <Camera className="h-4 w-4" />
              Change Avatar
            </button>
            {hasCustomAvatar && (
              <button
                onClick={removeAvatar}
                disabled={avatarBusy}
                className="rounded-lg border border-gray-300 px-3 py-2 text-sm font-medium text-gray-500 hover:bg-gray-50 disabled:opacity-50"
              >
                Use Google Photo
              </button>
            )}
            <span className="text-[11px] text-gray-400">PNG/JPEG/WebP · resized to 256×256 · ≤ 100 KB</span>
          </div>

          <a
            href="https://myaccount.google.com/"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 text-sm font-medium text-primary-700 hover:underline"
          >
            Manage Google Account
            <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
          </a>

          {error && (
            <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-xs text-red-700">
              {error}
            </p>
          )}
          {notice && (
            <p role="status" className="rounded-lg bg-emerald-50 px-3 py-2 text-xs text-emerald-700">
              {notice}
            </p>
          )}
        </div>

        <div className="border-t border-gray-100 px-5 py-3">
          <p className="text-[11px] text-gray-400">NTK API Tester v1.0.0 · Build {buildStamp}</p>
        </div>
      </div>
    </div>
  );
}
