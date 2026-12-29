import { initializeApp, getApps, type FirebaseApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  onAuthStateChanged,
  signInAnonymously,
  signInWithPopup,
  signOut,
  type Auth,
  type User,
} from 'firebase/auth';
import { getFirestore, type Firestore } from 'firebase/firestore';

export interface FirebaseEnvConfig {
  apiKey: string;
  authDomain: string;
  projectId: string;
  storageBucket?: string;
  messagingSenderId?: string;
  appId: string;
}

export interface FirebaseServices {
  app: FirebaseApp;
  auth: Auth;
  db: Firestore;
}

const LOCAL_PLAYER_ID_KEY = 'fun_with_tsumego_player_id_v1';

// Static `import.meta.env.VITE_*` references are required so Vite substitutes them at build time.
function safeEnv(read: () => string | undefined): string {
  try {
    return (read() ?? '').trim();
  } catch {
    return '';
  }
}

export function getFirebaseConfig(): FirebaseEnvConfig | null {
  const apiKey = safeEnv(() => import.meta.env.VITE_FIREBASE_API_KEY);
  const authDomain = safeEnv(() => import.meta.env.VITE_FIREBASE_AUTH_DOMAIN);
  const projectId = safeEnv(() => import.meta.env.VITE_FIREBASE_PROJECT_ID);
  const appId = safeEnv(() => import.meta.env.VITE_FIREBASE_APP_ID);
  if (!apiKey || !authDomain || !projectId || !appId) {
    return null;
  }
  const storageBucket = safeEnv(() => import.meta.env.VITE_FIREBASE_STORAGE_BUCKET);
  const messagingSenderId = safeEnv(() => import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID);
  return {
    apiKey,
    authDomain,
    projectId,
    appId,
    ...(storageBucket ? { storageBucket } : {}),
    ...(messagingSenderId ? { messagingSenderId } : {}),
  };
}

export function isFirebaseConfigured(): boolean {
  return getFirebaseConfig() !== null;
}

export function getAdminEmail(): string {
  return safeEnv(() => import.meta.env.VITE_ADMIN_EMAIL).toLowerCase();
}

export function isAdminEmailMatch(email: string | null | undefined, expectedAdminEmail: string): boolean {
  const cleanExpected = expectedAdminEmail.trim().toLowerCase();
  if (!cleanExpected || !email) return false;
  return email.trim().toLowerCase() === cleanExpected;
}

export function isAdminUser(user: Pick<User, 'isAnonymous' | 'email' | 'emailVerified'> | null | undefined): boolean {
  if (!user || user.isAnonymous || !user.emailVerified) return false;
  return isAdminEmailMatch(user.email, getAdminEmail());
}

export function subscribeAuthUser(callback: (user: User | null) => void): () => void {
  const services = ensureFirebaseServices();
  if (!services) {
    callback(null);
    return () => {};
  }
  return onAuthStateChanged(services.auth, callback);
}

/**
 * Google Sign-In strictly for the configured admin account (VITE_ADMIN_EMAIL).
 * Non-matching or unverified accounts are signed out immediately.
 */
export async function signInAdminWithGoogle(): Promise<User> {
  const services = ensureFirebaseServices();
  if (!services) {
    throw new Error('Firebase is not configured. Add VITE_FIREBASE_* variables first.');
  }
  const adminEmail = getAdminEmail();
  if (!adminEmail) {
    throw new Error('VITE_ADMIN_EMAIL is not configured. Set it in .env / GitHub Secrets first.');
  }
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: 'select_account' });
  const cred = await signInWithPopup(services.auth, provider);
  if (!isAdminUser(cred.user)) {
    await signOut(services.auth).catch(() => {});
    throw new Error('This Google account is not authorized as admin.');
  }
  cachedAuthPromise = Promise.resolve(cred.user.uid);
  return cred.user;
}

export async function signOutAdmin(): Promise<void> {
  const services = ensureFirebaseServices();
  if (!services) return;
  cachedAuthPromise = null;
  await signOut(services.auth);
}

let cachedServices: FirebaseServices | null = null;
let cachedAuthPromise: Promise<string> | null = null;

/**
 * Lazily initializes Firebase (Auth + Firestore only — NO Analytics/tracking).
 * Returns null if Vite Firebase environment variables are not configured.
 */
export function ensureFirebaseServices(): FirebaseServices | null {
  if (cachedServices) return cachedServices;
  const config = getFirebaseConfig();
  if (!config) return null;
  const app = getApps().length > 0 ? getApps()[0] : initializeApp(config);
  const auth = getAuth(app);
  const db = getFirestore(app);
  cachedServices = { app, auth, db };
  return cachedServices;
}

export function getLocalPlayerId(): string {
  try {
    const existing = localStorage.getItem(LOCAL_PLAYER_ID_KEY);
    if (existing && existing.length >= 6) return existing;
    const generated =
      typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID()
        : `local-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
    localStorage.setItem(LOCAL_PLAYER_ID_KEY, generated);
    return generated;
  } catch {
    return `local-${Date.now().toString(36)}`;
  }
}

/**
 * Signs in via Firebase Anonymous Auth when configured so players never need an account.
 * Falls back cleanly to a persistent local playerId in offline/mock mode.
 */
export async function ensurePlayerId(): Promise<{ playerId: string; isCloud: boolean }> {
  const services = ensureFirebaseServices();
  if (!services) {
    return { playerId: getLocalPlayerId(), isCloud: false };
  }
  if (services.auth.currentUser?.uid) {
    return { playerId: services.auth.currentUser.uid, isCloud: true };
  }
  if (!cachedAuthPromise) {
    cachedAuthPromise = signInAnonymously(services.auth)
      .then((cred) => cred.user.uid)
      .catch(() => {
        cachedAuthPromise = null;
        return getLocalPlayerId();
      });
  }
  const uid = await cachedAuthPromise;
  const isCloud = Boolean(services.auth.currentUser?.uid && services.auth.currentUser.uid === uid);
  return { playerId: uid, isCloud };
}
