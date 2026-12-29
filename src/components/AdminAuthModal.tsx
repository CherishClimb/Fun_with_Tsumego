import React, { useEffect, useState } from 'react';
import { LogOut, ShieldCheck, Upload, X } from 'lucide-react';
import type { User } from 'firebase/auth';
import {
  getAdminEmail,
  isFirebaseConfigured,
  signInAdminWithGoogle,
  signOutAdmin,
} from '../services/firebase';

interface AdminAuthModalProps {
  open: boolean;
  onClose: () => void;
  user: User | null;
  isAdmin: boolean;
  onOpenImporter: () => void;
}

export const AdminAuthModal: React.FC<AdminAuthModalProps> = ({
  open,
  onClose,
  user,
  isAdmin,
  onOpenImporter,
}) => {
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const firebaseReady = isFirebaseConfigured();
  const configuredAdmin = getAdminEmail();

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  const handleGoogleSignIn = async () => {
    setBusy(true);
    setErrorMsg('');
    try {
      await signInAdminWithGoogle();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Sign-in failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleSignOut = async () => {
    setBusy(true);
    setErrorMsg('');
    try {
      await signOutAdmin();
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-stone-950/65 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="admin-auth-title"
      onClick={onClose}
    >
      <div
        className="animate-subtle-pop relative w-full max-w-sm rounded-2xl border border-stone-200 bg-white p-6 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <button
          type="button"
          onClick={onClose}
          className="absolute right-3 top-3 inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl border border-stone-200 bg-stone-50 text-stone-700 hover:bg-stone-100"
          aria-label="Close admin panel"
        >
          <X className="h-5 w-5" />
        </button>

        <div className="flex items-center gap-2.5 pr-10">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-stone-900 text-amber-300">
            <ShieldCheck className="h-5 w-5" />
          </div>
          <div>
            <h2 id="admin-auth-title" className="text-lg font-extrabold text-stone-900">
              Admin Access
            </h2>
            <p className="text-xs text-stone-500">Puzzle pack upload &amp; management</p>
          </div>
        </div>

        <div className="mt-4 space-y-3 text-sm text-stone-700">
          {!firebaseReady ? (
            <p className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
              Firebase is not configured in this build. Set <code>VITE_FIREBASE_*</code> and{' '}
              <code>VITE_ADMIN_EMAIL</code> first.
            </p>
          ) : !configuredAdmin ? (
            <p className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
              <code>VITE_ADMIN_EMAIL</code> is not set yet. Add your Google email to <code>.env</code> /
              GitHub Secrets and update <code>firestore.rules</code>.
            </p>
          ) : isAdmin ? (
            <>
              <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-900">
                Signed in as verified admin:
                <div className="mt-0.5 font-mono font-bold break-all">{user?.email}</div>
              </div>
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenImporter();
                }}
                className="inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl bg-stone-900 px-4 text-sm font-bold text-white hover:bg-stone-800"
              >
                <Upload className="h-4 w-4" />
                Open Pack Uploader
              </button>
              <button
                type="button"
                onClick={() => void handleSignOut()}
                disabled={busy}
                className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl border border-stone-300 bg-white px-4 text-xs font-semibold text-stone-700 hover:bg-stone-50 disabled:opacity-50"
              >
                <LogOut className="h-4 w-4" />
                Sign Out
              </button>
            </>
          ) : (
            <>
              <p className="text-xs leading-relaxed text-stone-600">
                Sign in with the authorized admin Google account to upload or manage cloud puzzle packs.
                Regular players never see this dialog or any upload button.
              </p>
              <button
                type="button"
                onClick={() => void handleGoogleSignIn()}
                disabled={busy}
                className="inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl bg-stone-900 px-4 text-sm font-bold text-white hover:bg-stone-800 disabled:opacity-50"
              >
                {busy ? 'Signing in…' : 'Sign in with Google'}
              </button>
            </>
          )}

          {errorMsg && (
            <p className="rounded-xl bg-red-50 px-3 py-2 text-xs font-semibold text-red-800">
              {errorMsg}
            </p>
          )}
        </div>
      </div>
    </div>
  );
};
