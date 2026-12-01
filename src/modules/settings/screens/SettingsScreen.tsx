import React, { useState, useEffect, useRef } from 'react';
import type { QueuePlayer } from '@modules/partners/types';
import { HistorySection } from '@modules/history/components/HistorySection';
import { GameState, Tab } from '../../../types.ts';
import type { TournamentEvent } from '@modules/events/types';
import { useGame } from '@modules/game';
import { ProfileScreen } from './ProfileScreen';
import { HelpScreen } from './HelpScreen';
import { SettingsHeader } from '../components/SettingsHeader.tsx';
import { TeamSection } from '../components/TeamSection';
import { SettingsTabs } from '../components/SettingsTabs.tsx';
import { useScreenOnboarding, ScreenIntroCard, SpotlightTour } from '@shared/onboarding';
import { CheckCircle2, Loader2, Watch } from 'lucide-react';
import { requestFirebaseAccess } from '@modules/auth/services/firebaseAccess';

interface Props {
  onDeleteMatch: (id: string) => void;
  onDeleteManyMatches: (ids: Set<string>) => void;
  onBack: () => void;
  onNewGame: () => void;
  gameState: GameState | null;
  onStart: () => void; 
  onPlayShortcut: () => void;
  onOpenRules: () => void;
  activeTab: Tab;
  setActiveTab: (tab: Tab) => void;
  onViewMap: (matchId: string | null) => void;
  onSaveProfile: () => Promise<void>;
  onLogout: () => void;
  onGoAtAdmin?: () => void;
  onGoToScoreboard: () => void;
  isSettingsInicialSaved: boolean;
  isSettingsRegrasSaved?: boolean;
  isProfileSaved?: boolean;
  canStartMatch: boolean;
  onGoAdmin?: () => void;
  onSyncAll?: (force?: boolean) => void;
  onDownloadHistory?: () => void;
  cloudMatchesCount?: number;
  isDownloading?: boolean;
  isSyncingAll?: boolean;
  onOpenPartners?: () => void;
  playerQueue: QueuePlayer[];
  onAutoRegisterPartner: (pin: string, field: string) => Promise<string | null>;
  onDeletePartners?: (ids: Set<string>) => void;
  cloudLiveExists?: boolean;
  onCheckUpdate?: () => Promise<string | boolean>;
  setIsUpdatingVersion?: (val: boolean) => void;
  onOpenLiveControl?: () => void;
  role?: 'owner' | 'judge' | 'observer' | 'spectator';
  onOpenCommunications: () => void;
  unreadCount: number;
  onOpenMenu: () => void;
  activeEvent: TournamentEvent | null;
  userEntryDate: number | null;
  onJoinTournament: () => void;
  onExitTournament: () => void;
  isOfflineMode?: boolean;
  onExitOffline?: () => void;
  onNavigateToTab?: (tab: Tab) => void;
  appUrl: string;
  onVersionTap?: () => void;
  onRegisterReplayTour?: (fn: () => void) => void;
  onRegisterReplayTourHistory?: (fn: () => void) => void;
  onRegisterReplayTourProfile?: (fn: () => void) => void;
  onReplayTour?: (screen: any, tab?: string) => void;
}

export const SettingsScreen: React.FC<Props> = (props) => {
  const { userProfile, setUserProfile, matchSettings, setMatchSettings, matchHistory, setMatchHistory } = useGame();
  const [selectedMatches, setSelectedMatches] = useState<Set<string>>(new Set());
  const teamSectionRef = useRef<{ triggerStart: () => void }>(null);
  const prevTabRef = useRef(props.activeTab);

  // ─── Onboarding da tela Times (aba config) ───────────────────────────────────
  const {
    config: onboardingConfig,
    showIntro,
    showTour,
    handleDismissIntro,
    handleStepChange,
    handleCompleteTour,
    handleSkipTour,
    replayTour,
  } = useScreenOnboarding('config');

  // Registra replayTour para chamada externa (menu lateral)
  useEffect(() => {
    if (props.onRegisterReplayTour) {
      props.onRegisterReplayTour(replayTour);
    }
  }, [props.onRegisterReplayTour, replayTour]);

  // ─── Onboarding da tela Histórico (aba history) ──────────────────────────────
  const {
    config: onboardingConfigHistory,
    showIntro: showIntroHistory,
    showTour: showTourHistory,
    handleDismissIntro: handleDismissIntroHistory,
    handleStepChange: handleStepChangeHistory,
    handleCompleteTour: handleCompleteTourHistory,
    handleSkipTour: handleSkipTourHistory,
    replayTour: replayTourHistory,
  } = useScreenOnboarding('history');

  // Registra replayTour do histórico para chamada externa (menu lateral)
  useEffect(() => {
    if (props.onRegisterReplayTourHistory) {
      props.onRegisterReplayTourHistory(replayTourHistory);
    }
  }, [props.onRegisterReplayTourHistory, replayTourHistory]);

  // ─── Onboarding da tela Perfil (aba profile) ───────────────────────────────
  const {
    config: onboardingConfigProfile,
    showIntro: showIntroProfile,
    showTour: showTourProfile,
    handleDismissIntro: handleDismissIntroProfile,
    handleStepChange: handleStepChangeProfile,
    handleCompleteTour: handleCompleteTourProfile,
    handleSkipTour: handleSkipTourProfile,
    replayTour: replayTourProfile,
  } = useScreenOnboarding('profile');

  // Registra replayTour do perfil para chamada externa (menu lateral)
  useEffect(() => {
    if (props.onRegisterReplayTourProfile) {
      props.onRegisterReplayTourProfile(replayTourProfile);
    }
  }, [props.onRegisterReplayTourProfile, replayTourProfile]);

  // MC1: Salvamento automático ao sair da aba perfil
  useEffect(() => {
    if (prevTabRef.current === 'profile' && props.activeTab !== 'profile' && props.isProfileSaved === false) {
      props.onSaveProfile();
    }
    prevTabRef.current = props.activeTab;
  }, [props.activeTab, props.isProfileSaved, props.onSaveProfile]);

  const renderActiveContent = () => {
    switch (props.activeTab) {
      case 'profile':
        return (
          <>
          <ProfileScreen
              profile={userProfile} 
              setProfile={setUserProfile} 
              onSave={props.onSaveProfile}
              onLogout={props.onLogout} 
              onGoAdmin={props.onGoAdmin} 
              onCheckUpdate={props.onCheckUpdate}
              setIsUpdatingVersion={props.setIsUpdatingVersion}
              settings={matchSettings}
              setSettings={setMatchSettings}
              onVersionTap={props.onVersionTap}
          />
          <WatchLoginApproval />
          </>
        );
      case 'history':
        return (
          <HistorySection 
            appUrl={props.appUrl}
            history={matchHistory} 
            searchQuery="" 
            setSearchQuery={() => {}} 
            isSyncingAll={props.isSyncingAll || false} 
            onSyncAll={props.onSyncAll || (() => {})} 
            onDownloadHistory={props.onDownloadHistory}
            cloudMatchesCount={props.cloudMatchesCount}
            isDownloading={props.isDownloading}
            onDeleteMatch={props.onDeleteMatch} 
            onViewMap={(id: string) => props.onViewMap(id)} 
            selectedMatches={selectedMatches} 
            setSelectedMatches={setSelectedMatches} 
          />
        );
      case 'help':
        return <HelpScreen profile={userProfile} onNavigateToTab={props.setActiveTab} onOpenRules={props.onOpenRules} onPlay={props.onPlayShortcut} canStartMatch={props.canStartMatch} onOpenMenu={props.onOpenMenu} onReplayTour={props.onReplayTour} onOpenCommunications={props.onOpenCommunications} />;
      case 'config':
      default:
        return <TeamSection 
          ref={teamSectionRef}
          settings={matchSettings} 
          setSettings={setMatchSettings} 
          onStartMatch={props.onStart} 
          onOpenPartners={props.onOpenPartners} 
          onAutoRegisterPartner={props.onAutoRegisterPartner}
          userProfile={userProfile}
          onJoinTournament={props.onJoinTournament}
        />;
    }
  };

  const showHeader = props.activeTab !== 'help';

  return (
    <div className="flex flex-col h-screen bg-gray-50 relative overflow-hidden">
      {showHeader && (
        <SettingsHeader 
          isSelectionMode={selectedMatches.size > 0} 
          selectedCount={selectedMatches.size} 
          activeTab={props.activeTab} 
          onStart={props.onPlayShortcut} 
          onDeleteSelected={() => { props.onDeleteManyMatches(selectedMatches); setSelectedMatches(new Set()); }} 
          onClearSelection={() => setSelectedMatches(new Set())} 
          isSettingsInicialSaved={props.isSettingsInicialSaved} 
          isProfileSaved={props.isProfileSaved}
          canStartMatch={props.canStartMatch}
          isMirroringActive={props.gameState?.isMirroringActive || props.cloudLiveExists}
          onOpenLiveControl={props.onOpenLiveControl}
          role={props.role}
          onOpenCommunications={props.onOpenCommunications}
          unreadCount={props.unreadCount}
          onOpenMenu={props.onOpenMenu}
          isOfflineMode={props.isOfflineMode}
          onExitOffline={props.onExitOffline}
          onOpenHelp={props.activeTab === 'config' ? replayTour : props.activeTab === 'history' ? replayTourHistory : props.activeTab === 'profile' ? replayTourProfile : undefined}
        />
      )}
      <div className={`flex-1 overflow-y-auto ${props.activeTab === 'help' ? 'p-0' : 'p-5'} pb-6 no-scrollbar`}>
        <div className={props.activeTab === 'help' ? "w-full h-full" : "max-w-md mx-auto"}>
          {renderActiveContent()}
        </div>
      </div>

      {/* Onboarding da tela Times */}
      {props.activeTab === 'config' && onboardingConfig && (
        <ScreenIntroCard
          config={onboardingConfig}
          isOpen={showIntro}
          onDismiss={handleDismissIntro}
        />
      )}
      {props.activeTab === 'config' && onboardingConfig && (
        <SpotlightTour
          steps={onboardingConfig.steps}
          isActive={showTour}
          onComplete={handleCompleteTour}
          onSkip={handleSkipTour}
          onStepChange={handleStepChange}
        />
      )}

      {/* Onboarding da tela Histórico */}
      {props.activeTab === 'history' && onboardingConfigHistory && (
        <ScreenIntroCard
          config={onboardingConfigHistory}
          isOpen={showIntroHistory}
          onDismiss={handleDismissIntroHistory}
        />
      )}
      {props.activeTab === 'history' && onboardingConfigHistory && (
        <SpotlightTour
          steps={onboardingConfigHistory.steps}
          isActive={showTourHistory}
          onComplete={handleCompleteTourHistory}
          onSkip={handleSkipTourHistory}
          onStepChange={handleStepChangeHistory}
        />
      )}

      {/* Onboarding da tela Perfil */}
      {props.activeTab === 'profile' && onboardingConfigProfile && (
        <ScreenIntroCard
          config={onboardingConfigProfile}
          isOpen={showIntroProfile}
          onDismiss={handleDismissIntroProfile}
        />
      )}
      {props.activeTab === 'profile' && onboardingConfigProfile && (
        <SpotlightTour
          steps={onboardingConfigProfile.steps}
          isActive={showTourProfile}
          onComplete={handleCompleteTourProfile}
          onSkip={handleSkipTourProfile}
          onStepChange={handleStepChangeProfile}
        />
      )}
    </div>
  );
};

function WatchLoginApproval() {
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState('');
  const approve = async () => {
    setBusy(true);
    setFeedback('');
    try {
      const { getAuthInstance } = await import('@infra/firebase/authClient');
      const auth = getAuthInstance();
      await auth?.authStateReady();
      if (!auth?.currentUser) throw new Error('Entre na sua conta Firebase antes de aprovar o relógio.');
      await requestFirebaseAccess('watch-login-approve', { code }, await auth.currentUser.getIdToken());
      setFeedback('Relógio aprovado. O login será concluído automaticamente.');
      setCode('');
    } catch (error) { setFeedback(error instanceof Error ? error.message : 'Não foi possível aprovar este relógio.'); }
    finally { setBusy(false); }
  };
  return (
    <section className="max-w-md mx-auto mt-5 bg-white rounded-[2rem] p-6 shadow-sm border border-gray-100 space-y-3">
      <div className="flex items-center gap-3"><div className="w-9 h-9 rounded-full bg-sky-50 text-sky-600 flex items-center justify-center"><Watch size={19} /></div><div><h4 className="font-black text-slate-900">Aprovar login no relógio</h4><p className="text-xs font-semibold text-slate-500">Digite o código temporário que aparece no relógio.</p></div></div>
      <div className="flex gap-2"><input aria-label="Código exibido no relógio" value={code} onChange={event => setCode(event.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6))} placeholder="ABC234" className="min-w-0 flex-1 h-12 rounded-xl border border-slate-200 bg-slate-50 px-4 text-center text-lg font-black tracking-widest" /><button onClick={approve} disabled={busy || code.length !== 6} className="rounded-xl bg-sky-600 px-4 font-black text-white disabled:opacity-50">{busy ? <Loader2 size={18} className="animate-spin" /> : 'Aprovar'}</button></div>
      {feedback && <p role="status" className="text-xs font-bold text-slate-600 flex items-center gap-1">{feedback.startsWith('Relógio') && <CheckCircle2 size={14} className="text-emerald-600" />}{feedback}</p>}
    </section>
  );
}
