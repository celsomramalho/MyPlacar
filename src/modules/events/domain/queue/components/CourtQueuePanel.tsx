/**
 * Componente: CourtQueuePanel
 *
 * Painel completo de Fila de Quadras do evento.
 * Orquestra o cálculo via `useCourtQueue`, as ações via `useCourtMatchActions`,
 * e renderiza o cabeçalho de estatísticas, as quadras em tempo real e a fila dinâmica.
 *
 * Pode ser utilizado tanto no painel de administração quanto na visualização pública
 * de participantes (`isReadOnly={true}`).
 *
 * @see docs/PLANO_REFATORACAO_FILA_QUADRAS.md — Fase 4
 */

import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { TournamentEntry, TournamentEvent, TournamentMatch } from '@modules/events/types';
import { saveAdminEventCheckIn } from '@infra/firebase/events';
import { findUserByPin, getDb } from '@infra/firebase';
import { entryHasFinishedMatchOnDate, getTodayDateStr, isEntryCheckedInToday, isTournamentPeriodActive, updateEntryCheckInDates } from '@modules/events/services/eventRegistrationPeriod';
import { useCourtQueue } from '../hooks/useCourtQueue';
import { useCourtMatchActions } from '../hooks/useCourtMatchActions';
import { QueueHeaderStats } from './QueueHeaderStats';
import { CourtCard } from './CourtCard';
import { QueueMatchCard } from './QueueMatchCard';
import { getQueueCategoryColors } from '../utils/queueCategoryColors';
import { useUI } from '@modules/ui';
import { getCourtColors, SPORT_LIST } from '../../../../../constants';
import { Clock, Hourglass, PowerOff, QrCode, RotateCw, X } from 'lucide-react';
import { resolveCourtMinutes } from '../../rules/eventMatchRules';
import { QRCodeSVG } from 'qrcode.react';
import { buildPublicTvUrl } from '../../../services/publicTvUrl';
import { isPrimaryAdminEmail } from '../../../services/eventAdminAccess';
import { LazySportIcon } from '@shared/components/LazySportIcon';

type ScreenOrientationWithLock = ScreenOrientation & {
  lock?: (orientation: 'landscape') => Promise<void>;
};

export interface CourtQueuePanelProps {
  event: TournamentEvent;
  isReadOnly?: boolean;
  onUpdateEvent?: (updated: TournamentEvent) => void;
  onOpenMatchRules?: (match: TournamentMatch) => void;
  onRefreshEventScore?: (matchId: string) => void;
  refreshingMatchId?: string | null;
  isWatchModeEnabled?: boolean;
  onToggleWatchMode?: (matchId: string) => void;
  /** Título customizado do header (opcional) */
  title?: string;
  /** Subtítulo customizado do header (opcional) */
  subtitle?: string;
  canCheckInParticipants?: boolean;
  adminEmail?: string;
  adminPin?: string;
  compact?: boolean;
  initialBoardOpen?: boolean;
  onCloseCourtBoard?: () => void;
  boardCloseLabel?: string;
}

export const CourtQueuePanel: React.FC<CourtQueuePanelProps> = ({
  event,
  isReadOnly = false,
  onUpdateEvent,
  onOpenMatchRules,
  onRefreshEventScore,
  refreshingMatchId = null,
  isWatchModeEnabled = false,
  onToggleWatchMode,
  title,
  subtitle,
  canCheckInParticipants = false,
  adminEmail,
  adminPin,
  compact = false,
  initialBoardOpen = false,
  onCloseCourtBoard,
  boardCloseLabel = 'Voltar à fila',
}) => {
  const [activeSelectMatchId, setActiveSelectMatchId] = useState<string | null>(null);
  const [checkInOverrides, setCheckInOverrides] = useState<Map<string, boolean>>(() => new Map());
  const [savingCheckInKeys, setSavingCheckInKeys] = useState<Set<string>>(() => new Set());
  const [showCourtBoard, setShowCourtBoard] = useState(initialBoardOpen);
  const [isCourtBoardRotated, setIsCourtBoardRotated] = useState(false);
  const [rotationError, setRotationError] = useState<string | null>(null);
  const [isTvQrOpen, setIsTvQrOpen] = useState(false);
  const [referrerName, setReferrerName] = useState('');
  const boardSectionRef = useRef<HTMLElement | null>(null);
  const { setModalConfig } = useUI();

  // Hook de leitura e estado reativo
  const queue = useCourtQueue(event);
  const today = getTodayDateStr();
  const pairsById = React.useMemo(() => new Map((event.pairs || []).map((pair) => [pair.id, pair])), [event.pairs]);
  const categoryColors = React.useMemo(() => getQueueCategoryColors(event.categories || []), [event.categories]);
  const boardSportId = event.sportId || event.config?.sportType || '';
  const boardSport = SPORT_LIST.find((sport) => sport.id === boardSportId);
  const referrerPin = adminPin?.trim() || new URLSearchParams(window.location.search).get('pin_ref') || '';

  useEffect(() => {
    let isCurrent = true;
    const loadReferrerName = async () => {
      if (!referrerPin) {
        setReferrerName('');
        return;
      }
      try {
        const db = await getDb();
        if (!db) return;
        const user = await findUserByPin(db, referrerPin);
        if (isCurrent) setReferrerName(user?.nickname || user?.name?.split(' ')[0] || '');
      } catch {
        if (isCurrent) setReferrerName('');
      }
    };
    void loadReferrerName();
    return () => { isCurrent = false; };
  }, [referrerPin]);

  useEffect(() => {
    if (!showCourtBoard) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = previousOverflow;
      if (document.fullscreenElement === boardSectionRef.current) {
        screen.orientation?.unlock();
        void document.exitFullscreen().catch(() => {});
      }
    };
  }, [showCourtBoard]);

  const toggleCourtBoardOrientation = async () => {
    setRotationError(null);
    if (isCourtBoardRotated) {
      screen.orientation?.unlock();
      setIsCourtBoardRotated(false);
      if (document.fullscreenElement === boardSectionRef.current) {
        await document.exitFullscreen().catch(() => {});
      }
      return;
    }

    const orientation = screen.orientation as ScreenOrientationWithLock | undefined;
    const boardElement = boardSectionRef.current;
    if (!orientation || typeof orientation.lock !== 'function' || !boardElement?.requestFullscreen) {
      setRotationError('Este navegador não permite girar a tela.');
      return;
    }

    try {
      await boardElement.requestFullscreen();
      await orientation.lock('landscape');
      setIsCourtBoardRotated(true);
    } catch {
      orientation.unlock();
      if (document.fullscreenElement === boardElement) await document.exitFullscreen().catch(() => {});
      setIsCourtBoardRotated(false);
      setRotationError('Não foi possível girar. Verifique se a rotação automática está ativada.');
    }
  };

  const closeCourtBoard = () => {
    setShowCourtBoard(false);
    onCloseCourtBoard?.();
  };

  const getCanonicalEntry = (entry: TournamentEntry) => {
    const entries = event.entries || [];
    const email = entry.email?.toLowerCase().trim();
    const pin = entry.pin?.toUpperCase().trim();
    const registrationId = entry.registrationId;
    const normalizeName = (name?: string) => name?.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, ' ').trim().toLocaleLowerCase('pt-BR') || '';
    const names = new Set([normalizeName(entry.nickname), normalizeName(entry.name)].filter(Boolean));
    const sameName = (candidate: TournamentEntry) => names.has(normalizeName(candidate.nickname)) || names.has(normalizeName(candidate.name));

    // Match the displayed athlete first. Pair snapshots can carry stale or partner-linked identifiers.
    const byNameAndEmail = entries.find((candidate) => sameName(candidate) && email && candidate.email?.toLowerCase().trim() === email);
    if (byNameAndEmail) return byNameAndEmail;
    const byNameAndPin = entries.find((candidate) => sameName(candidate) && pin && candidate.pin?.toUpperCase().trim() === pin);
    if (byNameAndPin) return byNameAndPin;
    const byName = entries.find(sameName);
    if (byName) return byName;

    if (email) {
      const byEmail = entries.find((candidate) => candidate.email?.toLowerCase().trim() === email);
      if (byEmail) return byEmail;
    }
    if (pin) {
      const byPin = entries.find((candidate) => candidate.pin?.toUpperCase().trim() === pin);
      if (byPin) return byPin;
    }
    if (registrationId != null) {
      const byRegistrationId = entries.find((candidate) => candidate.registrationId === registrationId);
      if (byRegistrationId) return byRegistrationId;
    }
    return entry;
  };
  const getEntryKey = (entry: TournamentEntry) => entry.email?.toLowerCase().trim() || entry.pin?.toUpperCase().trim() || entry.name;
  const getEntryCheckedIn = (entry: TournamentEntry) => {
    const canonicalEntry = getCanonicalEntry(entry);
    const key = getEntryKey(canonicalEntry);
    return checkInOverrides.has(key)
      ? Boolean(checkInOverrides.get(key))
      : isEntryCheckedInToday(canonicalEntry, event.matches, pairsById, today);
  };
  const isCheckInDisabled = (entry: TournamentEntry) => {
    const canonicalEntry = getCanonicalEntry(entry);
    const checked = getEntryCheckedIn(canonicalEntry);
    return !canCheckInParticipants
      || !canonicalEntry.email
      || event.active !== true
      || !isTournamentPeriodActive(event)
      || savingCheckInKeys.has(getEntryKey(canonicalEntry))
      || (checked && entryHasFinishedMatchOnDate(canonicalEntry, event.matches, pairsById, today));
  };

  React.useEffect(() => {
    setCheckInOverrides((current) => {
      if (current.size === 0) return current;
      const next = new Map(current);
      current.forEach((checkedIn, key) => {
        const currentEntry = (event.entries || []).find((entry) => getEntryKey(entry) === key);
        if (currentEntry && isEntryCheckedInToday(currentEntry, event.matches, pairsById, today) === checkedIn) {
          next.delete(key);
        }
      });
      return next.size === current.size ? current : next;
    });
  }, [event.entries, event.matches, pairsById, today]);

  const handleToggleCheckIn = async (queueEntry: TournamentEntry) => {
    const entry = getCanonicalEntry(queueEntry);
    if (!canCheckInParticipants || !adminEmail || !entry.email || isCheckInDisabled(entry)) return;
    const key = getEntryKey(entry);
    const checkedIn = !getEntryCheckedIn(entry);
    const updatedEntry: TournamentEntry = {
      ...entry,
      checkedIn,
      checkInDate: checkedIn ? today : undefined,
      checkInDates: updateEntryCheckInDates(entry, checkedIn, today),
    };
    setSavingCheckInKeys((current) => new Set(current).add(key));
    try {
      await saveAdminEventCheckIn(event.pin, adminEmail, adminPin || '', updatedEntry);
      setCheckInOverrides((current) => new Map(current).set(key, checkedIn));
    } catch (error) {
      console.error('Erro ao atualizar check-in pela fila:', error);
      window.alert('Não foi possível salvar o check-in. Tente novamente.');
    } finally {
      setSavingCheckInKeys((current) => {
        const next = new Set(current);
        next.delete(key);
        return next;
      });
    }
  };

  // Hook de mutações operacionais
  const actions = useCourtMatchActions({
    event,
    isReadOnly,
    onUpdateEvent,
    adminEmail,
    adminPin,
    onSaveError: (error, matchId) => {
      const match = event.matches?.find((item) => item.id === matchId);
      const matchLabel = match?.matchCode ? `Partida ${match.matchCode}` : 'Placar da partida';
      setModalConfig({
        title: 'Falha ao salvar no Firebase',
        message: `${matchLabel} não foi confirmado no Firebase. Erro: ${error.message}`,
        onConfirm: () => setModalConfig(null),
      });
    },
  });

  const handleToggleSelectCourt = (matchId: string) => {
    setActiveSelectMatchId((curr) => (curr === matchId ? null : matchId));
  };

  const handleAssignAndClose = async (matchId: string, courtName: string) => {
    setActiveSelectMatchId(null);
    await actions.assignMatchToCourt(matchId, courtName);
  };

  const handleResetDurationHistory = () => {
    setModalConfig({
      title: 'Zerar histórico de duração?',
      message: 'Os tempos antigos deixarão de participar da média da fila. As partidas e seus placares serão mantidos, e a estimativa voltará ao tempo configurado em Esporte (aquecimento + partida).',
      confirmLabel: 'Zerar histórico',
      cancelLabel: 'Cancelar',
      variant: 'danger',
      onConfirm: async () => {
        setModalConfig(null);
        const saved = await actions.resetDurationHistory();
        if (!saved) {
          setModalConfig({
            title: 'Não foi possível zerar o histórico',
            message: 'A alteração não foi salva no Firebase. Tente novamente quando a conexão estiver disponível.',
            onConfirm: () => setModalConfig(null),
          });
        }
      },
      onCancel: () => setModalConfig(null),
    });
  };

  return (
    <div className="space-y-6">
      {/* 1. Header com Métricas da Fila */}
      <QueueHeaderStats
        visibleMatchesCount={queue.visibleMatches.length}
        totalUnfinishedCount={(event.matches || []).filter((match) => match.status !== 'finished').length}
        freeCourtsCount={queue.freeCourtsCount}
        busyCourtsCount={queue.busyCourtsCount}
        interdictedCourtsCount={queue.interdictedCourtsCount}
        totalCourtsCount={queue.totalCourtsCount}
        averageMatchDurationMinutes={queue.averageMatchDurationMinutes}
        isDurationEstimated={queue.isDurationEstimated}
        finishedMatchesCountWithDuration={queue.finishedMatchesCountWithDuration}
        isReadOnly={isReadOnly}
        onResetDurationHistory={handleResetDurationHistory}
        nextCourtFreeWaitMinutes={queue.nextCourtFreeWaitMinutes}
        nextCourtFreeTimeStr={queue.nextCourtFreeTimeStr}
        title={title}
        subtitle={subtitle}
        compact={compact}
        onViewCourtBoard={() => setShowCourtBoard(true)}
        courtsCount={event.courtsCount}
        courtNames={event.courtNames}
        queueMatchesPerCourt={event.queueMatchesPerCourt}
        showCourtsConfig={!compact && Boolean(onUpdateEvent)}
        canEditCourtsConfig={!isReadOnly && isPrimaryAdminEmail(adminEmail)}
        onSaveCourtsConfig={actions.updateCourtsConfig}
      />

      {showCourtBoard && createPortal(
        <section
          ref={boardSectionRef}
          className="z-[100] overflow-auto bg-slate-950 p-4 text-white sm:p-7 lg:p-10"
          style={{ position: 'fixed', inset: 0 }}
        >
          <header className="mx-auto mb-4 flex max-w-[1800px] flex-col items-stretch gap-2">
            <div className="flex min-w-0 flex-col gap-1">
              <p className="whitespace-nowrap text-[10px] font-black uppercase tracking-[0.2em] text-emerald-400">● Ao vivo</p>
              <div className="flex min-w-0 items-center justify-between gap-3">
                <h1 className="min-w-0 truncate text-xl font-black sm:text-3xl">{event.name || 'Partidas em quadra'}</h1>
                {boardSport && (
                  <div className="flex shrink-0 items-center gap-1.5 whitespace-nowrap text-xs font-semibold text-slate-300">
                    <LazySportIcon sportId={boardSport.id} defaultIcon={boardSport.defaultIcon} className="h-6 w-6 rounded-full" />
                    <span>{boardSport.name}</span>
                  </div>
                )}
              </div>
              <p className="whitespace-nowrap text-xs font-semibold text-slate-400">{queue.courtStates.filter((court) => court.activeMatch).length} partidas em andamento</p>
            </div>
            <div className="flex flex-nowrap items-center gap-2">
              <button type="button" onClick={() => void toggleCourtBoardOrientation()} title={isCourtBoardRotated ? 'Voltar à orientação normal' : 'Rotacionar painel'} aria-label={isCourtBoardRotated ? 'Voltar à orientação normal' : 'Rotacionar painel'} className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-slate-700 text-slate-200 hover:bg-slate-800"><RotateCw size={18} /></button>
              <button type="button" onClick={() => setIsTvQrOpen(true)} title="Mostrar QR Code para abrir este painel" className="inline-flex h-10 shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-xl border border-slate-700 bg-slate-800 px-3 text-xs font-black text-slate-100 hover:bg-slate-700"><QrCode size={16} />TV ao vivo</button>
              <button type="button" onClick={closeCourtBoard} className="inline-flex h-10 shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded-xl bg-slate-800 px-3 text-xs font-black hover:bg-slate-700">
                {boardCloseLabel === 'Fechar' && <PowerOff size={16} />}
                {boardCloseLabel}
              </button>
            </div>
            {rotationError && <p role="status" className="text-xs font-bold text-amber-300">{rotationError}</p>}
          </header>
          {queue.courtStates.some((court) => court.activeMatch) ? (
            <div className="mx-auto grid max-w-[1800px] grid-cols-2 gap-2 sm:gap-3 xl:grid-cols-3">
              {queue.courtStates.filter((court) => court.activeMatch).map((court) => {
                const match = court.activeMatch!;
                const getPair = (side: 'pair1' | 'pair2') => {
                  const pairId = side === 'pair1' ? match.pair1Id : match.pair2Id;
                  return match[side] || (pairId ? queue.pairsById[pairId] : undefined);
                };
                const colorPair = getCourtColors(court.courtName);
                const nameColors: Record<string, string> = { azul: 'text-[#0095ff]', vermelho: 'text-[#ff0055]', amarelo: 'text-yellow-300', lilas: 'text-violet-400', laranja: 'text-orange-400', verde: 'text-emerald-400', marrom: 'text-amber-400', roxo: 'text-purple-400' };
                const servingSide = match.servingOrderOffset === undefined ? null : (match.servingOrderOffset % 2 === 0 ? 'pair1' : 'pair2');
                const servingPartnerIndex = match.servingOrderOffset === undefined ? -1 : (match.servingOrderOffset >= 2 ? 1 : 0);
                const scoreSets = (match.scores || []).filter((set) => set.p1 != null || set.p2 != null || set.gameP1 !== undefined || set.gameP2 !== undefined);
                const currentSet = scoreSets.find((set) => (set.gameP1 && set.gameP1 !== '0') || (set.gameP2 && set.gameP2 !== '0')) || scoreSets[0];
                const category = (event.categories || []).find((item) => item.id === match.categoryId)?.name;
                const stageLabel = match.courtStage === 'warmup' ? '1 · Aquecimento' : match.courtStage === 'serve_draw' ? '2 · Sorteio' : '3 · Partida';
                const warmupMinutes = Math.min(resolveCourtMinutes(event.sportRules).warmupMinutes, match.warmupMinutesOverride ?? resolveCourtMinutes(event.sportRules).warmupMinutes);
                const renderTeamNames = (side: 'pair1' | 'pair2') => {
                  const pair = getPair(side);
                  if (!pair) return <span className={nameColors[side === 'pair1' ? colorPair.p1Color : colorPair.p2Color]}>{(side === 'pair1' ? match.pair1Label : match.pair2Label) || 'A definir'}</span>;
                  const reversed = side === 'pair1' ? match.serveOrderP1Reversed : match.serveOrderP2Reversed;
                  const members = reversed ? [pair.p2, pair.p1] : [pair.p1, pair.p2];
                  return members.map((entry, index) => (
                    <span key={`${side}-${index}`} className={`flex min-w-0 items-center gap-1 truncate ${nameColors[side === 'pair1' ? colorPair.p1Color : colorPair.p2Color]}`}>
                      {servingSide === side && servingPartnerIndex === index && <span className="inline-block h-2 w-2 shrink-0 rounded-full bg-lime-300 ring-2 ring-lime-300/30" title="Sacando" />}
                      <span className="truncate">{entry.nickname?.trim() || entry.name?.trim() || 'Jogador'}</span>
                    </span>
                  ));
                };
                return <article key={court.courtName} className="overflow-hidden rounded-xl border border-slate-700 bg-slate-900 shadow-xl sm:rounded-2xl">
                  <div className="flex items-center justify-between gap-1 bg-blue-600 px-2.5 py-2 sm:px-3"><h2 className="min-w-0 truncate text-sm font-black sm:text-base">{court.courtName}</h2><span className="shrink-0 rounded-full bg-white/15 px-2 py-0.5 text-[10px] font-black sm:text-xs">{match.matchCode || `Jogo ${match.matchNumber || ''}`}</span></div>
                  <div className="space-y-0.5 px-2.5 pt-2 sm:px-3">
                    {category && <p className="truncate text-[10px] font-black text-slate-300">{category.slice(0, 1).toLocaleUpperCase('pt-BR') + category.slice(1).toLocaleLowerCase('pt-BR')}</p>}
                    <div className="flex items-center justify-between gap-2">
                      <p className="truncate text-[10px] font-bold text-slate-400">Etapa: {stageLabel.replace(/^\d+ · /, '')}</p>
                      {match.courtStage === 'warmup' && <CourtBoardTimer mode="countdown" startedAt={match.warmupStartedAt} minutes={warmupMinutes} />}
                      {(match.courtStage || 'match') === 'match' && <CourtBoardTimer mode="stopwatch" startedAt={match.scoreStartedAt || match.startedAt} finishedAt={match.scoreFinishedAt || match.finishedAt} />}
                    </div>
                  </div>
                  <div className="grid grid-cols-[2.5rem_2.5rem_minmax(0,1fr)] items-center gap-x-1.5 gap-y-1.5 px-2.5 pb-2.5 pt-1 sm:grid-cols-[3rem_3rem_minmax(0,1fr)] sm:gap-x-2 sm:px-3 sm:pb-3">
                    <span className="text-[9px] font-black text-slate-400 sm:text-[10px]">Sets</span>
                    <span className="text-[9px] font-black text-slate-400 sm:text-[10px]">Game</span>
                    <span className="text-right text-[9px] font-black text-slate-400 sm:text-[10px]">Placar</span>
                    <span className={`text-center text-lg font-black tabular-nums sm:text-xl ${nameColors[colorPair.p1Color]}`}>{currentSet?.p1 ?? '–'}</span>
                    <span className={`text-center text-lg font-black tabular-nums sm:text-xl ${nameColors[colorPair.p1Color]}`}>{currentSet?.gameP1 || '0'}</span>
                    <div className="min-w-0 space-y-0.5 text-xs font-black leading-tight sm:text-sm">{renderTeamNames('pair1')}</div>
                    <span className={`border-t border-slate-700 pt-1.5 text-center text-lg font-black tabular-nums sm:text-xl ${nameColors[colorPair.p2Color]}`}>{currentSet?.p2 ?? '–'}</span>
                    <span className={`border-t border-slate-700 pt-1.5 text-center text-lg font-black tabular-nums sm:text-xl ${nameColors[colorPair.p2Color]}`}>{currentSet?.gameP2 || '0'}</span>
                    <div className="min-w-0 space-y-0.5 border-t border-slate-700 pt-1.5 text-xs font-black leading-tight sm:text-sm">{renderTeamNames('pair2')}</div>
                  </div>
                </article>;
              })}
            </div>
          ) : <div className="flex min-h-[45vh] items-center justify-center text-center text-xl font-black text-slate-400">Nenhuma partida em quadra no momento.</div>}
          <footer className="mx-auto mt-8 flex max-w-[1800px] flex-col items-center gap-2 text-center text-xs font-semibold text-slate-500">
            <span>Atualização automática em tempo real</span>
            <div className="flex flex-wrap items-center justify-center gap-1.5 text-[11px]">
              <span>Criado e desenvolvido por:</span>
              <span className="inline-flex items-center gap-1 font-black text-slate-300">
                <svg viewBox="0 0 32 32" fill="none" xmlns="http://www.w3.org/2000/svg" className="h-4 w-4" aria-hidden="true">
                  <rect x="2" y="6" width="28" height="20" rx="4" fill="#1e293b" />
                  <path d="M2 10C2 7.79086 3.79086 6 6 6H26C28.2091 6 30 7.79086 30 10V11H2V10Z" fill="#334155" />
                  <rect x="8" y="4" width="2" height="4" rx="1" fill="#94a3b8" />
                  <rect x="22" y="4" width="2" height="4" rx="1" fill="#94a3b8" />
                  <rect x="5" y="13" width="10" height="10" rx="1" fill="#ef4444" />
                  <rect x="9" y="15" width="2" height="6" rx="1" stroke="white" strokeWidth="1.5" fill="none" />
                  <rect x="17" y="13" width="10" height="10" rx="1" fill="#3b82f6" />
                  <path d="M21 16H23L21 20H23" stroke="white" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
                <span>MyPlacar</span>
              </span>
              <span aria-hidden="true">•</span>
              <a href="https://www.myplacar.app.br/" target="_blank" rel="noreferrer" className="text-blue-300 hover:text-blue-200">by myplacar.app.br</a>
            </div>
          </footer>
        </section>,
        document.body
      )}

      {isTvQrOpen && createPortal((() => {
        const tvUrl = buildPublicTvUrl(event.pin, referrerPin, referrerName);
        return (
          <div className="fixed inset-0 z-[120] flex items-center justify-center bg-slate-950/80 p-4" role="dialog" aria-modal="true" aria-labelledby="public-tv-qr-title">
            <div className="w-full max-w-sm rounded-3xl bg-white p-5 text-center text-slate-900 shadow-2xl">
              <div className="mb-4 flex items-center justify-between gap-3">
                <h2 id="public-tv-qr-title" className="text-lg font-black">TV ao vivo</h2>
                <button type="button" onClick={() => setIsTvQrOpen(false)} className="rounded-xl bg-slate-100 p-2 text-slate-600 hover:bg-slate-200" aria-label="Fechar QR Code"><X size={18} /></button>
              </div>
              <p className="mb-4 text-sm font-semibold text-slate-500">Leia o QR Code para abrir o painel sem cadastro no MyPlacar.</p>
              {referrerPin && (
                <p className="-mt-2 mb-3 text-xs font-semibold text-slate-500">
                  Indicado por <span className="font-black text-slate-700">{referrerName || `PIN ${referrerPin}`}</span>
                </p>
              )}
              <div className="mx-auto inline-flex rounded-2xl border border-slate-200 bg-white p-3">
                <QRCodeSVG value={tvUrl} size={232} level="M" includeMargin />
              </div>
              <p className="mt-3 break-all text-[10px] font-semibold text-slate-400">{tvUrl}</p>
            </div>
          </div>
        );
      })(), document.body)}

      {/* 2. Grid de Quadras */}
      {queue.courtStates.length > 0 && (
        <div className="space-y-3">
          <h3 className="text-sm font-black text-slate-700 tracking-wider px-1">
            Quadras ({queue.totalCourtsCount})
          </h3>
          <div className="grid grid-cols-1 gap-3.5">
            {queue.courtStates.map((court, idx) => (
              <CourtCard
                key={court.courtName || idx}
                court={court}
                index={idx}
                isReadOnly={isReadOnly}
                categoryColor={court.activeMatchCategory ? categoryColors.get(court.activeMatchCategory.id) : undefined}
                pairsById={queue.pairsById}
                totalSets={queue.totalSets}
                gamesPerSet={queue.gamesPerSet}
                isTotalGamesSet={queue.isTotalGamesSet}
                sportId={event.sportId || event.config?.sportType}
                sportRules={event.sportRules}
                tieBreak={queue.tieBreak}
                tieBreakAt={queue.tieBreakAt}
                averageMatchDurationMinutes={queue.averageMatchDurationMinutes}
                refreshingMatchId={refreshingMatchId}
                saveStatus={court.activeMatch ? actions.saveStatusByMatch[court.activeMatch.id] || 'saved' : 'saved'}
                isWatchModeEnabled={isWatchModeEnabled}
                onToggleWatchMode={onToggleWatchMode}
                getPlayerNick={queue.getPlayerNick}
                parseMatchSets={queue.parseMatchSets}
                onFreeCourtMatch={(matchId, isFinished) =>
                  isFinished ? actions.finishCourtMatch(matchId) : actions.freeCourtMatch(matchId)
                }
                onOpenMatchRules={(m) => onOpenMatchRules?.(m)}
                onToggleInterdictCourt={actions.toggleInterdictCourt}
                onRefreshEventScore={(matchId) => onRefreshEventScore?.(matchId)}
                onScoreInputChange={actions.handleScoreInputChange}
                onScoreUndoChange={actions.handleScoreUndoChange}
                onServeSettingsChange={actions.handleServeSettingsChange}
                onAdvanceCourtMatchStage={actions.advanceCourtMatchStage}
                onStartCourtWarmup={actions.startCourtWarmup}
                onDecreaseCourtWarmup={actions.decreaseCourtWarmup}
                onScoreBlur={(matchId) => actions.handleScoreBlur(matchId)}
                onMatchDateChange={actions.handleMatchDateChange}
                onFinishCourtMatch={actions.finishCourtMatch}
                onResetCourtMatch={actions.resetCourtMatch}
              />
            ))}
          </div>
        </div>
      )}

      {/* 3. Lista da Fila Dinâmica */}
      <div className="space-y-3">
        <div className="flex items-center justify-between px-1">
          <h3 className="text-sm font-black text-slate-700 tracking-wider">
            Fila de espera ({queue.totalPendingCount})
          </h3>
          {queue.totalPendingCount > queue.visibleLimit && (
            <span className="text-xs font-bold text-slate-400">
              Exibindo as primeiras {queue.visibleLimit} partidas
            </span>
          )}
        </div>

        {queue.visibleMatches.length === 0 ? (
          <div className="p-8 text-center bg-white rounded-3xl border border-slate-100 shadow-sm text-slate-400 font-bold text-sm">
            Nenhuma partida aguardando na fila.
          </div>
        ) : (
          <div className="space-y-3">
            {queue.visibleMatches.map((item, idx) => (
              <QueueMatchCard
                key={item.match.id || idx}
                item={item}
                queueIndex={idx}
                freeCourts={queue.freeCourts}
                isReadOnly={isReadOnly}
                isSelectingCourt={activeSelectMatchId === item.match.id}
                onToggleFreezeMatch={actions.toggleFreezeMatch}
                onToggleSelectCourt={handleToggleSelectCourt}
                onAssignMatchToCourt={handleAssignAndClose}
                canCheckInParticipants={canCheckInParticipants}
                isEntryCheckedIn={getEntryCheckedIn}
                isCheckInDisabled={isCheckInDisabled}
                onToggleCheckIn={handleToggleCheckIn}
                categoryColor={item.category ? categoryColors.get(item.category.id) : undefined}
              />
            ))}
          </div>
        )}
      </div>
    </div>
  );
};

const CourtBoardTimer: React.FC<{
  mode: 'countdown' | 'stopwatch';
  startedAt?: string;
  finishedAt?: string;
  minutes?: number;
}> = ({ mode, startedAt, finishedAt, minutes = 0 }) => {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (mode === 'stopwatch' && (!startedAt || finishedAt)) return;
    const interval = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(interval);
  }, [mode, startedAt, finishedAt]);

  const startedMs = startedAt ? new Date(startedAt).getTime() : now;
  const elapsed = Math.max(0, Math.floor(((finishedAt ? new Date(finishedAt).getTime() : now) - startedMs) / 1000));
  const seconds = mode === 'countdown' ? Math.max(0, minutes * 60 - elapsed) : elapsed;
  const hours = Math.floor(seconds / 3600);
  const mins = Math.floor((seconds % 3600) / 60);
  const secs = seconds % 60;
  const value = mode === 'countdown'
    ? `${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(secs).padStart(2, '0')}`
    : [hours, mins, secs].map((part) => String(part).padStart(2, '0')).join(':');
  if (mode === 'stopwatch' && !startedAt) return null;
  return (
    <span className={`inline-flex shrink-0 items-center gap-1 rounded-md px-1.5 py-0.5 font-mono text-[10px] font-black tabular-nums ${mode === 'countdown' ? 'bg-sky-950 text-sky-300' : 'bg-fuchsia-950 text-fuchsia-300'}`}>
      {mode === 'countdown' ? <Hourglass size={11} /> : <Clock size={11} />}
      {value}
    </span>
  );
};
