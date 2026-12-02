import React, { useState, useMemo } from 'react';
import { Users, Play, Settings, UserCheck, History, Trophy, HelpCircle, LogOut, RotateCw, Bell, Loader2, ChevronRight, Menu, BookOpen, Download, Smartphone, Star, ShieldCheck } from 'lucide-react';
import { Capacitor } from '@capacitor/core';
import type { UserProfile } from '@modules/auth/types';
import { APP_VERSION } from '../../../constants';
import { SettingsTabs } from '@modules/settings';
import { useGame } from '@modules/game';
import { useGameRules } from '@modules/game/hooks/useGameRules';
import { useLive } from '@modules/live';
import { useUI } from '@modules/ui';
import { isWatchDevice } from '@shared/utils/device';
import { ScoreboardIcon } from '@shared/components/ScoreboardIcon';
import {
  useScreenOnboarding,
  ScreenIntroCard,
  SpotlightTour,
  HOME_INSTALL_ANDROID_STEP,
  HOME_INSTALL_APPLE_STEP,
} from '@shared/onboarding';
import { useInstallPwa } from '@pwa/installPrompt';
import { copyToClipboard } from '@shared/utils/clipboard';
import { InstallSafariModal } from '@modules/auth/components/InstallSafariModal';
import { InstallAndroidModal } from '@modules/auth/components/InstallAndroidModal';
import { isPrimaryAdminEmail } from '@modules/events/services/eventAdminAccess';

interface HomeScreenProps {
  userProfile: UserProfile;
  unreadCommsCount: number;
  onNavigate: (screen: any, tab?: any) => void;
  onLogout: () => void;
  onCheckUpdate: () => Promise<string | null>;
  onOpenMenu: () => void;
  onRegisterReplayTour?: (replayFn: () => void) => void;
}

export const HomeScreen: React.FC<HomeScreenProps> = ({
  userProfile,
  unreadCommsCount,
  onNavigate,
  onLogout,
  onCheckUpdate,
  onOpenMenu,
  onRegisterReplayTour,
}) => {
  const [isCheckingUpdate, setIsCheckingUpdate] = useState(false);
  const [updateFeedback, setUpdateFeedback] = useState<string | null>(null);
  const { isInstalled, isInstallStatusReady, isAndroid, isApple, isSafari, triggerInstall } = useInstallPwa();
  const [showSafariInstallModal, setShowSafariInstallModal] = useState(false);
  const [showAndroidInstallModal, setShowAndroidInstallModal] = useState(false);
  const isNativeApp = Capacitor.isNativePlatform();
  const canAccessAdmin = isPrimaryAdminEmail(userProfile.email);

  const handleInstallAndroid = async () => {
    const outcome = await triggerInstall();
    if (outcome === 'unavailable') setShowAndroidInstallModal(true);
  };

  const handleInstallSafari = async () => {
    await copyToClipboard('https://www.myplacar.app.br/');
    setShowSafariInstallModal(true);
  };

  const {
    config: onboardingConfig,
    showIntro,
    showTour,
    handleDismissIntro,
    handleStepChange,
    handleCompleteTour,
    handleSkipTour,
    replayTour,
  } = useScreenOnboarding('home');

  const canShowInstall = !isNativeApp && isInstallStatusReady && !isInstalled && (isAndroid || isApple);

  const effectiveOnboardingConfig = useMemo(() => {
    if (!onboardingConfig) return null;
    const baseSteps = onboardingConfig.steps.filter((s) => s.targetId !== 'home-item-instalar');

    if (!canShowInstall) {
      return {
        ...onboardingConfig,
        steps: baseSteps,
      };
    }

    const installStep = isApple ? HOME_INSTALL_APPLE_STEP : HOME_INSTALL_ANDROID_STEP;
    return {
      ...onboardingConfig,
      steps: [...baseSteps, installStep],
    };
  }, [onboardingConfig, canShowInstall, isApple]);

  React.useEffect(() => {
    if (onRegisterReplayTour) {
      onRegisterReplayTour(replayTour);
    }
  }, [onRegisterReplayTour, replayTour]);

  // Se o usuário concluiu anteriormente o tour com 9 passos mas o botão instalar está visível e ele ainda não leu o passo 10, deixa como não concluído (partial)
  React.useEffect(() => {
    if (!isInstallStatusReady) return;
    if (canShowInstall) {
      const currentStatus = localStorage.getItem('myplacar_onboarding_status_home');
      const step10Completed = localStorage.getItem('myplacar_onboarding_home_step10_completed') === 'true';
      const legacySeen = localStorage.getItem('myplacar_onboarding_seen_home') === 'true';
      if ((currentStatus === 'completed' || legacySeen) && !step10Completed) {
        localStorage.setItem('myplacar_onboarding_status_home', 'partial');
      }
    }
  }, [canShowInstall, isInstallStatusReady]);

  const { initGameState, matchSettings } = useGame();
  const { cloudLiveExists } = useLive();
  const { canStartMatch, persistMatchSettings } = useGameRules();
  const { setModalConfig } = useUI();
  const isLiveActive = !!cloudLiveExists;

  const handlePlayShortcut = () => {
    if (canStartMatch) {
      persistMatchSettings();
      // Respeita a configuração de modo definida na tela de Regras:
      // - Dispositivo relógio OU modo relógio ativo → ScoreboardScreen renderiza WatchBoard
      // - Modo placar ativo → ScoreboardScreen renderiza no modo placar
      // - Sem modo ativo → ScoreboardScreen no modo controle padrão
      // Em todos os casos o ScoreboardScreen resolve internamente qual UI renderizar
      // com base no matchConfig.isWatchMode e matchConfig.isScoreboardMode persistidos.
      initGameState(false);
      onNavigate('scoreboard');
    } else {
      setModalConfig({
        title: 'Atenção',
        message: 'Não é possível iniciar a partida. Verifique se os nomes dos jogadores estão preenchidos na tela de Times.',
        onConfirm: () => {
          setModalConfig(null);
          onNavigate('settings', 'config');
        },
        onCancel: () => setModalConfig(null)
      });
    }
  };

  // Referência local dos modos para uso futuro (ex: ícone dinâmico no card Play)
  const _isWatch = isWatchDevice() || !!matchSettings.isWatchMode;
  void _isWatch; // evita warning de variável não usada

  // Calcula as iniciais do nome (CR)
  const getInitials = (name: string) => {
    if (!name) return 'U';
    const parts = name.trim().split(/\s+/);
    if (parts.length >= 2) {
      return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
    }
    return name.slice(0, 2).toUpperCase();
  };

  const initials = getInitials(userProfile.name || userProfile.nickname);
  const greetingName = userProfile.nickname || userProfile.name.split(' ')[0] || 'Usuário';

  const handleUpdateCheck = async () => {
    if (isCheckingUpdate) return;
    setIsCheckingUpdate(true);
    setUpdateFeedback(null);
    try {
      const result = await onCheckUpdate();
      if (!result) {
        setUpdateFeedback('App atualizado');
      } else {
        setUpdateFeedback(`Nova versão: ${result}`);
      }
      setTimeout(() => setUpdateFeedback(null), 3000);
    } catch {
      setUpdateFeedback('Erro de rede');
      setTimeout(() => setUpdateFeedback(null), 3000);
    } finally {
      setIsCheckingUpdate(false);
    }
  };

  const gridItems = [
    { id: 'home-item-times',     label: 'Times',     icon: <Users     size={36} className="text-sky-600" />,                    colorClass: 'bg-sky-50/60 text-sky-600 border-sky-100/50 hover:bg-sky-100/50',           action: () => onNavigate('settings', 'config') },
    { id: 'home-item-play',      label: 'Play',      icon: <Play      size={36} className="text-emerald-500 fill-emerald-500" />, colorClass: 'bg-emerald-50/60 text-emerald-600 border-emerald-100/50 hover:bg-emerald-100/50', action: handlePlayShortcut, showLiveIndicator: isLiveActive },
    { id: 'home-item-regras',    label: 'Regras',    icon: <Settings  size={36} className="text-amber-500" />,                    colorClass: 'bg-amber-50/60 text-amber-600 border-amber-100/50 hover:bg-amber-100/50',     action: () => onNavigate('new-game') },
    { id: 'home-item-parceiros', label: 'Parceiros', icon: <UserCheck size={36} className="text-teal-700" />,                     colorClass: 'bg-[#40E0D0]/10 text-teal-700 border-teal-100/30 hover:bg-[#40E0D0]/20',    action: () => onNavigate('partners') },
    { id: 'home-item-historico', label: 'Histórico', icon: <History   size={36} className="text-emerald-500" />,                  colorClass: 'bg-emerald-50/60 text-emerald-600 border-emerald-100/50 hover:bg-emerald-100/50', action: () => onNavigate('settings', 'history') },
    { id: 'home-item-torneios',  label: 'Torneios',  icon: <Trophy    size={36} className="text-blue-500" />,                     colorClass: 'bg-blue-50/60 text-blue-600 border-blue-100/50 hover:bg-blue-100/50',        action: () => onNavigate('tournaments') },
    { id: 'home-item-ajuda',     label: 'Tutoriais', icon: <BookOpen   size={36} className="text-blue-500" />,                     colorClass: 'bg-blue-50/60 text-blue-600 border-blue-100/50 hover:bg-blue-100/50',        action: () => onNavigate('settings', 'help') },
    { id: 'home-item-sair',      label: 'Sair',      icon: <LogOut    size={36} className="text-red-500" />,                      colorClass: 'bg-red-50/60 text-red-600 border-red-100/50 hover:bg-red-100/50',            action: onLogout },
  ];

  return (
    <div className="flex flex-col min-h-screen bg-[#F3F4F6] relative pb-32">
      {/* Cabeçalho */}
      <header className="bg-white border-b border-gray-100 px-4 py-5 flex items-center justify-between sticky top-0 z-40 shadow-[0_1px_3px_rgba(0,0,0,0.02)]">
        {/* Botão Menu (hambúrguer) */}
        <button
          onClick={onOpenMenu}
          className="w-10 h-10 rounded-full bg-slate-100 flex items-center justify-center text-slate-500 hover:text-slate-700 active:scale-95 transition-all border border-slate-200"
        >
          <Menu size={20} />
        </button>

        {/* Logo + Título */}
        <div className="flex items-center gap-2">
          <ScoreboardIcon className="w-16 h-16" />
          <span className="text-[2.25rem] font-black text-slate-800 tracking-tighter leading-none">MyPlacar</span>
        </div>

        {/* Notificações (Sino) */}
        <button
          onClick={() => onNavigate('communications')}
          className="w-10 h-10 rounded-full bg-slate-100 flex items-center justify-center text-slate-500 hover:text-slate-700 active:scale-95 transition-all border border-slate-200 relative"
        >
          <Bell size={20} />
          {unreadCommsCount > 0 && (
            <span className="absolute -top-1 -right-1 w-5 h-5 bg-red-500 text-white rounded-full flex items-center justify-center text-[10px] font-black border-2 border-white animate-pulse">
              {unreadCommsCount}
            </span>
          )}
        </button>
      </header>

      {/* Grid de Atalhos */}
      <main className="flex-1 p-5 max-w-md mx-auto w-full space-y-6">

        {/* Botão de Perfil */}
        <button
          id="home-item-perfil"
          onClick={() => onNavigate('settings', 'profile')}
          className="w-full bg-white border border-gray-100 text-slate-700 py-4 px-6 rounded-3xl font-black text-sm flex items-center gap-3 shadow-[0_4px_12px_rgba(0,0,0,0.02)] active:scale-95 transition-all hover:bg-slate-50"
        >
          <div className="w-9 h-9 rounded-full bg-emerald-500 text-white font-black text-sm flex items-center justify-center shadow-inner shrink-0">
            {initials}
          </div>
          <div className="flex flex-col text-left flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-[21px] font-black text-slate-800 leading-tight">Olá, {greetingName}</span>
              {userProfile.planType === 'premium' && (
                <span
                  aria-label="Premium"
                  title="Premium"
                  className="inline-flex h-[18px] w-[18px] items-center justify-center text-blue-600 drop-shadow-sm"
                >
                  <svg viewBox="0 0 24 24" className="h-full w-full" aria-hidden="true">
                    <path
                      fill="currentColor"
                      d="M12 1.5 14.6 3l3-.2 1.2 2.7 2.7 1.5-.6 3 .6 3-2.7 1.5-1.2 2.7-3-.2L12 18.5l-2.6-1.5-3 .2-1.2-2.7-2.7-1.5.6-3-.6-3 2.7-1.5 1.2-2.7 3 .2L12 1.5Z"
                    />
                    <path
                      fill="white"
                      d="m12 5.8 1.42 2.88 3.18.46-2.3 2.24.54 3.17L12 13.05l-2.84 1.5.54-3.17-2.3-2.24 3.18-.46L12 5.8Z"
                    />
                  </svg>
                </span>
              )}
            </div>
            <span className="text-[16.5px] font-bold text-slate-400 lowercase">{userProfile.email}</span>
          </div>
          {canAccessAdmin && (
            <span
              role="button"
              tabIndex={0}
              onClick={(event) => {
                event.stopPropagation();
                onNavigate('admin', 'events');
              }}
              onKeyDown={(event) => {
                if (event.key === 'Enter' || event.key === ' ') {
                  event.preventDefault();
                  event.stopPropagation();
                  onNavigate('admin', 'events');
                }
              }}
              aria-label="Abrir painel Admin"
              title="Abrir painel Admin"
              className="h-10 w-10 shrink-0 inline-flex items-center justify-center rounded-xl border border-indigo-200 bg-indigo-50 text-indigo-700 hover:bg-indigo-100 active:scale-95 transition-all"
            >
              <ShieldCheck size={19} />
            </span>
          )}
          <ChevronRight size={16} className="text-slate-300" />
        </button>
        <div className="grid grid-cols-2 gap-4">
          {gridItems.map((item) => (
            <button
              key={item.label}
              id={item.id}
              onClick={item.action}
              className={`flex flex-col items-center justify-center gap-2 p-4 bg-white rounded-3xl border border-gray-100 shadow-[0_4px_12px_rgba(0,0,0,0.02)] active:scale-95 transition-all aspect-[3/2] relative ${item.colorClass}`}
            >
              <div className="relative p-3 bg-white rounded-2xl shadow-[0_2px_8px_rgba(0,0,0,0.01)]">
                {item.icon}
                {item.showLiveIndicator && (
                  <span className="absolute left-1/2 bottom-1 -translate-x-1/2 bg-[#f59e0b] rounded-[4px] px-1.5 py-0.5 text-[8px] font-black text-white tracking-tighter leading-none shadow-sm pointer-events-none">
                    Live
                  </span>
                )}
              </div>
              <span className="text-[21px] font-black tracking-tight">{item.label}</span>
            </button>
          ))}
        </div>

        {/* Botão de Versão */}
        <button
          id="home-item-versao"
          onClick={handleUpdateCheck}
          disabled={isCheckingUpdate}
          className="w-full bg-white border border-gray-100 text-slate-700 py-4 px-6 rounded-3xl font-black text-sm flex items-center justify-center gap-3 shadow-[0_4px_12px_rgba(0,0,0,0.02)] active:scale-95 transition-all hover:bg-slate-50 disabled:opacity-70"
        >
          {isCheckingUpdate ? (
            <Loader2 size={18} className="animate-spin text-slate-500" />
          ) : (
            <RotateCw size={18} className="text-emerald-500" />
          )}
          <span className="text-[21px]">{updateFeedback || `Versão ${APP_VERSION}`}</span>
        </button>

        {!isNativeApp && isInstallStatusReady && isAndroid && !isInstalled && (
          <button
            id="home-item-instalar"
            onClick={handleInstallAndroid}
            className="w-full bg-white border border-emerald-100 text-emerald-600 py-4 px-6 rounded-3xl font-black text-sm flex items-center justify-center gap-3 shadow-[0_4px_12px_rgba(0,0,0,0.02)] active:scale-95 transition-all hover:bg-slate-50"
          >
            <Download size={18} />
            <span className="text-[21px]">Instalar MyPlacar</span>
          </button>
        )}

        {!isNativeApp && isInstallStatusReady && isApple && !isInstalled && (
          <button
            id="home-item-instalar"
            onClick={handleInstallSafari}
            className="w-full bg-white border border-sky-100 text-sky-600 py-4 px-6 rounded-3xl font-black text-sm flex items-center justify-center gap-3 shadow-[0_4px_12px_rgba(0,0,0,0.02)] active:scale-95 transition-all hover:bg-slate-50"
          >
            <Smartphone size={18} />
            <span className="text-[21px]">Instalar MyPlacar no Safari</span>
          </button>
        )}
      </main>

      {/* Camada 1: Cartão de Boas-Vindas */}
      {effectiveOnboardingConfig && (
        <ScreenIntroCard
          config={effectiveOnboardingConfig}
          isOpen={showIntro}
          onDismiss={handleDismissIntro}
        />
      )}

      <InstallSafariModal
        isOpen={showSafariInstallModal}
        onClose={() => setShowSafariInstallModal(false)}
        isSafari={isSafari}
        targetUrl="https://www.myplacar.app.br/"
      />
      <InstallAndroidModal
        isOpen={showAndroidInstallModal}
        onClose={() => setShowAndroidInstallModal(false)}
      />

      {/* Camada 2: Spotlight Tour dos elementos */}
      {effectiveOnboardingConfig && (
        <SpotlightTour
          steps={effectiveOnboardingConfig.steps}
          isActive={showTour}
          onComplete={handleCompleteTour}
          onSkip={handleSkipTour}
          onStepChange={handleStepChange}
        />
      )}
    </div>
  );
};
