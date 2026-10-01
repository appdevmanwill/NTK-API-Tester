/**
 * Firebase Authentication bootstrap for the HOSTED deployment only.
 *
 * The configuration values below are Firebase's public web-app identifiers:
 * they route sign-in to the correct Firebase project but grant no privileged
 * access on their own. Provider API keys never pass through Firebase — they
 * stay in the local encrypted SQLite vault on the owner's machine.
 */
import { getApp, getApps, initializeApp, type FirebaseApp } from "firebase/app";
import { getAuth, type Auth } from "firebase/auth";

export const FIREBASE_CONFIG = {
  apiKey: "AIzaSyCXqcfPqL2e0HfuFgRdarp4ynOgJh7oTgE",
  appId: "1:586385941813:web:213bf850ee0b4f4b80987c",
  authDomain: "ntk-api-tester.firebaseapp.com",
  projectId: "ntk-api-tester",
  storageBucket: "ntk-api-tester.firebasestorage.app",
  messagingSenderId: "586385941813",
} as const;

function getFirebaseApp(): FirebaseApp {
  return getApps().length > 0 ? getApp() : initializeApp(FIREBASE_CONFIG);
}

export { getFirebaseApp };

/** Lazily create/reuse the single Firebase Auth instance for hosted mode. */
export function getFirebaseAuth(): Auth {
  return getAuth(getFirebaseApp());
}
