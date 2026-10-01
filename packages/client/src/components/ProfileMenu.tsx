/**
 * Functional top-right profile menu (hosted deployment).
 *
 * Identity header (resolved avatar, display name, Google email, application
 * role) plus: My Profile, Change Avatar, Manage Google Account, Sign Out.
 * Deliberately NO password controls — Google Sign-In only; passwords are
 * managed by Google.
 */
import { useCallback, useRef, useState } from "react";
import { ChevronDown, Camera, ExternalLink, LogOut, User } from "lucide-react";
import { useSession } from "../auth/SessionContext";
import Avatar from "./Avatar";
import { useDropdownBehavior } from "./dropdown";
import MyProfileModal from "./MyProfileModal";

export default function ProfileMenu() {
  const session = useSession();
  const [open, setOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [profileTab, setProfileTab] = useState<"profile" | "avatar">("profile");
  const [signingOut, setSigningOut] = useState(false);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const panelRef = useDropdownBehavior({ id: "profile", open, close: useCallback(() => setOpen(false), []), triggerRef });

  const roleLabel = session.isInitialSuperAdmin
    ? "Initial Super Admin"
    : session.isSuperAdmin
      ? "Super Admin"
      : "Admin";

  const openProfile = (tab: "profile" | "avatar") => {
    setProfileTab(tab);
    setOpen(false);
    setProfileOpen(true);
  };

  const manageGoogleAccount = () => {
    setOpen(false);
    // Google's own account page — opened with no opener relationship.
    window.open("https://myaccount.google.com/", "_blank", "noopener,noreferrer");
  };

  const signOut = async () => {
    setSigningOut(true);
    try {
      await session.signOut();
    } finally {
      setSigningOut(false);
      setOpen(false);
    }
  };

  return (
    <div className="relative">
      <button
        ref={triggerRef}
        onClick={() => setOpen((prev) => !prev)}
        aria-label="Account menu"
        aria-haspopup="true"
        aria-expanded={open}
        className="flex items-center gap-1 rounded-full p-1 transition-colors hover:bg-gray-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary-500"
      >
        <Avatar
          uid={session.user.uid}
          googlePhotoUrl={session.photoURL}
          name={session.displayName ?? session.email}
          liveProfile={session.profile}
          size={32}
        />
        <ChevronDown className="h-3.5 w-3.5 text-gray-400" aria-hidden="true" />
      </button>

      {open && (
        <div
          ref={panelRef}
          role="dialog"
          aria-label="Account"
          className="absolute right-0 z-50 mt-2 w-[min(300px,calc(100vw-2rem))] overflow-hidden rounded-xl border border-gray-200 bg-white shadow-2xl"
        >
          <div className="flex items-center gap-3 border-b border-gray-100 px-4 py-3.5">
            <Avatar
              uid={session.user.uid}
              googlePhotoUrl={session.photoURL}
              name={session.displayName ?? session.email}
              liveProfile={session.profile}
              size={44}
            />
            <div className="min-w-0">
              <p className="truncate text-sm font-semibold text-gray-900">
                {session.displayName ?? "NTK API Tester admin"}
              </p>
              <p className="truncate text-xs text-gray-500">{session.email ?? "—"}</p>
              <span className="mt-1 inline-block rounded-full bg-primary-50 px-2 py-0.5 text-[11px] font-semibold text-primary-700">
                {roleLabel}
              </span>
            </div>
          </div>

          <div role="menu" className="py-1">
            <button
              role="menuitem"
              onClick={() => openProfile("profile")}
              className="flex w-full items-center gap-2.5 px-4 py-2.5 text-left text-sm text-gray-700 hover:bg-gray-50"
            >
              <User className="h-4 w-4 text-gray-400" aria-hidden="true" />
              My Profile
            </button>
            <button
              role="menuitem"
              onClick={() => openProfile("avatar")}
              className="flex w-full items-center gap-2.5 px-4 py-2.5 text-left text-sm text-gray-700 hover:bg-gray-50"
            >
              <Camera className="h-4 w-4 text-gray-400" aria-hidden="true" />
              Change Avatar
            </button>
            <button
              role="menuitem"
              onClick={manageGoogleAccount}
              className="flex w-full items-center gap-2.5 px-4 py-2.5 text-left text-sm text-gray-700 hover:bg-gray-50"
            >
              <ExternalLink className="h-4 w-4 text-gray-400" aria-hidden="true" />
              Manage Google Account
            </button>
            <div className="my-1 border-t border-gray-100" />
            <button
              role="menuitem"
              onClick={signOut}
              disabled={signingOut}
              className="flex w-full items-center gap-2.5 px-4 py-2.5 text-left text-sm text-red-600 hover:bg-red-50 disabled:opacity-50"
            >
              <LogOut className="h-4 w-4" aria-hidden="true" />
              {signingOut ? "Signing out…" : "Sign Out"}
            </button>
          </div>
        </div>
      )}

      <MyProfileModal open={profileOpen} onClose={() => setProfileOpen(false)} initialTab={profileTab} />
    </div>
  );
}
