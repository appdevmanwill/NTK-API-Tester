/**
 * Application profile service (Spark-compatible avatar / display-name).
 *
 * profiles/{uid} { displayNameOverride: string|null, avatarDataUrl: string|null, updatedAt }
 *
 * Avatars are tiny (<= ~100 KB target) client-resized data URLs stored in
 * Firestore — no Cloud Storage, no billing. The Firestore rules validate the
 * owner, the field shape, and the avatar size/encoding independently.
 */
import { doc, getDoc, getFirestore, onSnapshot, serverTimestamp, setDoc, type Firestore } from "firebase/firestore";
import type { AppProfile } from "./accessCore";
import { getFirebaseApp } from "./firebase";

let profileDb: Firestore | null = null;

function db(): Firestore {
  profileDb ??= getFirestore(getFirebaseApp());
  return profileDb;
}

/** Allow tests to inject an emulator-backed instance. */
export function setProfileFirestore(instance: Firestore | null): void {
  profileDb = instance;
}

export function profileDocRef(database: Firestore = db(), uid: string) {
  return doc(database, "profiles", uid);
}

function toProfile(data: Record<string, unknown> | undefined): AppProfile {
  const name = data?.displayNameOverride;
  const avatar = data?.avatarDataUrl;
  return {
    displayNameOverride: typeof name === "string" && name.length > 0 ? name : null,
    avatarDataUrl: typeof avatar === "string" && avatar.length > 0 ? avatar : null,
    updatedAt: data?.updatedAt,
  };
}

/** Read a profile once (owner or admin — rules enforce). */
export async function getProfile(uid: string): Promise<AppProfile> {
  const snap = await getDoc(profileDocRef(db(), uid));
  return toProfile(snap.data());
}

/** Live profile subscription (used for the signed-in user's own avatar). */
export function subscribeToProfile(
  uid: string,
  onNext: (profile: AppProfile) => void,
  onError?: (error: unknown) => void,
): () => void {
  return onSnapshot(
    profileDocRef(db(), uid),
    (snap) => onNext(toProfile(snap.data())),
    (error) => onError?.(error),
  );
}

/**
 * Save the caller's own profile overrides. Passing null clears a value.
 * The Firestore rules validate shape/size again; nothing here is trusted.
 */
export async function saveMyProfile(
  uid: string,
  overrides: { displayNameOverride?: string | null; avatarDataUrl?: string | null },
): Promise<void> {
  const existing = toProfile((await getDoc(profileDocRef(db(), uid))).data());
  await setDoc(profileDocRef(db(), uid), {
    displayNameOverride: overrides.displayNameOverride !== undefined
      ? (overrides.displayNameOverride === "" ? null : overrides.displayNameOverride)
      : existing.displayNameOverride,
    avatarDataUrl: overrides.avatarDataUrl !== undefined ? overrides.avatarDataUrl : existing.avatarDataUrl,
    updatedAt: serverTimestamp(),
  });
}
