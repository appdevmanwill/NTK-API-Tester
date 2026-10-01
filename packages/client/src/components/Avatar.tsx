/**
 * Centralized avatar resolver (single behavior across the whole app).
 *
 * Priority:
 *   1. custom NTK application avatar (profiles/{uid}.avatarDataUrl)
 *   2. Google profile photo
 *   3. generated initials
 *
 * The signed-in user's own profile is fed live from the session context;
 * other users' profiles come from a small module-level cache (the private
 * deployment has a handful of accounts — one getDoc per uid, ever).
 */
import { useEffect, useState } from "react";
import type { AppProfile } from "../auth/accessCore";
import { getProfile } from "../auth/profiles";

type ProfileCache = Map<string, AppProfile | null>;
const profileCache: ProfileCache = new Map();
const inFlight: Map<string, Promise<AppProfile | null>> = new Map();

/** Warm/read a profile for a uid (cached; null means "no profile doc"). */
export async function cachedProfileFor(uid: string): Promise<AppProfile | null> {
  if (profileCache.has(uid)) return profileCache.get(uid) ?? null;
  if (!inFlight.has(uid)) {
    const promise = getProfile(uid)
      .then((profile) => {
        profileCache.set(uid, profile);
        return profile;
      })
      .catch(() => {
        profileCache.set(uid, { displayNameOverride: null, avatarDataUrl: null });
        return null;
      })
      .finally(() => inFlight.delete(uid));
    inFlight.set(uid, promise);
  }
  return inFlight.get(uid)!;
}

export interface AvatarProps {
  uid: string | null;
  googlePhotoUrl?: string | null;
  name?: string | null;
  /** Rendered pixel size. */
  size?: number;
  /** Live profile for the signed-in user (skips the cache). */
  liveProfile?: AppProfile | null;
  className?: string;
}

function initialsFor(name: string | null | undefined, uid: string | null): string {
  const source = (name ?? "").trim();
  if (source.length > 0) {
    const parts = source.split(/\s+/).filter(Boolean);
    const letters = parts.slice(0, 2).map((p) => p[0]?.toUpperCase() ?? "").join("");
    if (letters.length > 0) return letters;
  }
  return uid && uid.length > 0 ? uid[0].toUpperCase() : "?";
}

export default function Avatar({
  uid,
  googlePhotoUrl,
  name,
  size = 36,
  liveProfile,
  className = "",
}: AvatarProps) {
  const [cached, setCached] = useState<AppProfile | null>(null);
  const own = liveProfile ?? null;
  const isOwn = liveProfile !== undefined;

  useEffect(() => {
    if (isOwn || uid === null) return;
    let active = true;
    cachedProfileFor(uid).then((profile) => {
      if (active) setCached(profile);
    });
    return () => {
      active = false;
    };
  }, [uid, isOwn]);

  const customAvatar = (isOwn ? own?.avatarDataUrl : cached?.avatarDataUrl) ?? null;
  const src = customAvatar ?? (googlePhotoUrl ?? null);
  const style = { width: size, height: size };
  const fontPx = Math.max(10, Math.round(size * 0.36));

  if (src) {
    return (
      <img
        src={src}
        alt={name ? `${name}'s avatar` : "User avatar"}
        style={style}
        className={`rounded-full border border-gray-200 object-cover bg-gray-100 ${className}`}
        referrerPolicy="no-referrer"
      />
    );
  }
  return (
    <div
      aria-hidden="true"
      style={{ ...style, fontSize: fontPx }}
      className={`grid place-items-center rounded-full bg-primary-100 font-semibold text-primary-700 select-none ${className}`}
    >
      {initialsFor(name, uid)}
    </div>
  );
}
