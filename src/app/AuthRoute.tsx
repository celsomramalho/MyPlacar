import React, { useCallback, useMemo } from 'react';
import { AuthScreen } from '@modules/auth';
import { useGame } from '@modules/game';
import { useUI } from '@modules/ui';
import { checkForServiceWorkerUpdate } from '@pwa/registerServiceWorker';
import { getAuthInstance } from '@infra/firebase/authClient';
import type { UserProfile } from '@modules/auth/types';

interface AuthRouteProps {
  appUrl: string;
  handleCheckUpdate: (isManual?: boolean) => Promise<string | null>;
  setIsUpdatingVersion: React.Dispatch<React.SetStateAction<boolean>>;
  setIsOfflineMode: React.Dispatch<React.SetStateAction<boolean>>;
  onOfflineMode: () => void;
}

export function AuthRoute({
  appUrl,
  handleCheckUpdate,
  setIsUpdatingVersion,
  setIsOfflineMode,
  onOfflineMode,
}: AuthRouteProps) {
  const { setUserProfile } = useGame();
  const { setCurrentScreen } = useUI();

  const initialReferralPin = useMemo(() => {
    try { return localStorage.getItem('myPlacarPendingReferralPin') || ''; } catch { return ''; }
  }, []);

  const completeFirebaseLogin = useCallback((profile: UserProfile, stayConnected: boolean) => {
    const authUser = getAuthInstance()?.currentUser;
    const firebaseEmail = authUser?.email?.trim().toLowerCase();
    if (!firebaseEmail || firebaseEmail !== profile.email?.trim().toLowerCase()) {
      console.warn('A sessão do app não foi aberta: falta uma sessão Firebase Auth correspondente.');
      return;
    }
    setIsOfflineMode(false);
    if (stayConnected) {
      try {
        localStorage.setItem('myPlacarUserProfile', JSON.stringify(profile));
        localStorage.setItem('myPlacarSavedEmail', profile.email);
      } catch {}
    }
    setUserProfile(profile);
    setCurrentScreen('home');
    void checkForServiceWorkerUpdate(true);
  }, [setIsOfflineMode, setUserProfile, setCurrentScreen]);

  return (
    <AuthScreen
      appUrl={appUrl}
      onAuthSuccess={completeFirebaseLogin}
      onCheckUpdate={() => handleCheckUpdate(true).then(v => v ?? false)}
      setIsUpdatingVersion={setIsUpdatingVersion}
      initialReferralPin={initialReferralPin}
      onOfflineMode={onOfflineMode}
    />
  );
}
