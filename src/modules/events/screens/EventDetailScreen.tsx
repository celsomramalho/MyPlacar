import React, { useState, useMemo, useCallback, useRef } from 'react';
import type { Partner } from '@modules/partners/types';
import {
  ArrowLeft,
  Sparkles,
  Trophy,
  Users,
  Share2,
  Copy,
  Eye,
  Bell,
  Clock,
  CheckCircle2,
  Calendar,
  AlertCircle,
  AlertTriangle,
  Play,
  UserCheck,
  RotateCw,
  LogOut,
  X,
  CreditCard,
  Lock,
  ChevronDown,
  ChevronUp,
  History,
  Gift,
  Check,
  Search,
  Instagram,
  Handshake,
  Radio,
} from 'lucide-react';
import {
  useScreenOnboarding,
  ScreenIntroCard,
  SpotlightTour,
  getOnboardingStatus,
  EVENT_DETAIL_RANKING_STEPS,
  RANKING_ILLUSTRATIVE_HELPS,
} from '@shared/onboarding';
import { getSearchInputStyles } from '@shared/utils/searchInputStyle';
import type {
  TournamentEvent,
  TournamentEntry,
  TournamentPair,
  TournamentMatch,
  MatchSetScore,
  EventCategory,
  Super8StandingsOptions,
} from '../types';
import { minifyPairForStorage, resolveCategoryDuplaType, resolveTeamFormationMode } from '../types';
import type { UserProfile } from '@modules/auth/types';
import {
  getDb,
  updateEvent,
  updateEventMatches,
  deleteUserEventRegistration,
  deleteEventEntry,
  saveEventEntry,
  fetchEventEntry,
} from '@infra/firebase';
import { addCommunication } from '@infra/firebase/communications';

import { collection, getDocs, query, where, type Firestore } from 'firebase/firestore';
import { copyToClipboard } from '@shared/utils/clipboard';
import { CheckInStatusButton } from '@shared/components/CheckInStatusButton';
import type { ModalConfig } from '@modules/ui/types';
import { EventRegistrationForm, hasAvailableVacanciesForAthlete } from '../domain/registration';
import { RankingStandingStatsBlock } from '../components/RankingStandingStatsBlock';
import { Super8StandingStatsBlock } from '../components/Super8StandingStatsBlock';
import { Super8PredictionPanel } from '../components/Super8PredictionPanel';
import { Super8FixedTeamsPredictionPanel } from '../components/Super8FixedTeamsPredictionPanel';
import { TechnicalTieDrawModal } from '../components/TechnicalTieDrawModal';
import { MatchCard } from '../components/matches/MatchCard';
import { TeamCard } from '../components/teams/TeamCard';
import { ParticipantRow } from '../components/registration/ParticipantRow';
import {
  ParticipantMatchHistory,
  isAthleteMatch,
  isAthleteInPair,
  getMatchPair,
} from '../components/registration/ParticipantMatchHistory';
import { useEventPermissions } from '../domain/access/useEventPermissions';
import {
  getDefaultCategoryClassificationView,
  getVisibleEventCategories,
  resolveActiveEventCategory,
} from '../domain/access/categoryVisibility';
import { canAccessSuper8PredictiveEngine } from '../domain/access/predictiveEngineAccess';
import { useEventRealtime } from '../domain/realtime/useEventRealtime';
import { resolveMatchRules } from '../domain/rules/eventMatchRules';
import { trackSponsorInstagramClick } from '../services/sponsorAnalytics';
import { calculateSuper8PlayerStandings } from '../services/matchProgression';
import { calculateSuper8Prediction, canUseSuper8Predictor } from '../services/super8Predictor';
import { calculateSuper8FixedTeamPrediction, canUseSuper8FixedTeamPredictor } from '../services/super8FixedTeamsPredictor';
import {
  buildPairsById,
  calculateBracketStandings,
  calculateSuper8FixedTeamStandings,
  createTournamentPair,
  filterEntriesByParticipantSearch,
  filterMatchesBySearch,
  filterPairsBySearch,
  findPairForEntry,
  getActiveCategoryPairs,
  getCategoryEntries,
  getCategoryMatches,
  getCategoryPairs,
  getCategoryStatus,
  pairHasSameParticipants,
  pairsSharePlayer,
  sortMatchesByDateDesc,
  validateCategoryGenders,
} from '../domain/brackets';
import { CategorySelectorCard } from '../components/CategorySelectorCard';
import { calculateQueueState, CourtQueuePanel } from '../domain/queue';
import { resolveEntryPaymentState } from '../services/eventPaymentStats';
import { createMercadoPagoPreference, getMercadoPagoPaymentStatus, loadMercadoPagoSecurityScript, type PixPaymentResult } from '../services/mercadoPagoCheckout';
import {
  getRegistrationPeriodStatus,
  isEventFinished,
  isTournamentPeriodActive,
  entryHasFinishedMatch,
  entryHasFinishedMatchOnDate,
  isEntryCheckedInToday,
  getTodayDateStr,
  updateEntryCheckInDates,
} from '../services/eventRegistrationPeriod';
import { isIndividualScoreCategory, isIndividualScoreEvent, isRankingEvent, isSuper8DuplasEvent, isSuper8Event, isSuper8FixedTeamsCategory, resolveCategoryTechnicalTieDrawWinners, resolveIndividualStandingsOptions } from '../services/eventTypeHelpers';
import { isSimplifiedRegistrationEvent, isSimplifiedEntry } from '../types';
import { openPdfOrUrl } from '../services/openRegulationPdf';
import { createRegistrationCancellationRequest, getRegistrationCancellationRefundPercent, hasRegistrationReceiptAttachment } from '../services/registrationCancellation';

interface Props {
  event: TournamentEvent;
  onBack: () => void;
  userProfile: UserProfile;
  onExitTournament: () => void;
  onAddPartner: (pin: string, nickname: string, gender: 'M' | 'F', name?: string) => void;
  partners: Partner[];
  onStartTournamentMatch: (
    match: TournamentMatch,
    pair1: TournamentPair,
    pair2: TournamentPair,
    event: TournamentEvent
  ) => void;
  onOpenTournamentWatchMode?: (
    match: TournamentMatch,
    pair1: TournamentPair,
    pair2: TournamentPair,
    event: TournamentEvent
  ) => void;
  setModalConfig: React.Dispatch<React.SetStateAction<ModalConfig | null>>;
  appUrl: string;
  onOpenCommunications?: () => void;
  unreadCount?: number;
  onProfileSync?: (updates: { phone?: string; gender?: 'M' | 'F' }) => void;
}

const RankingHelpIllustrativeCard: React.FC<{
  type: 'entries' | 'teams' | 'matches';
  defaultExpanded?: boolean;
}> = ({ type, defaultExpanded = false }) => {
  const [isExpanded, setIsExpanded] = useState(defaultExpanded);
  const helpData = RANKING_ILLUSTRATIVE_HELPS[type];

  return (
    <div className="bg-gradient-to-b from-sky-50/70 via-white to-slate-50 border-2 border-dashed border-sky-300 rounded-3xl p-4 shadow-xs space-y-3.5 transition-all">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="text-[10px] font-bold px-2.5 py-0.5 rounded-full bg-sky-100 text-sky-700 border border-sky-200">
            {helpData.badge}
          </span>
          <h4 className="text-xs font-black text-slate-800">
            {helpData.title}
          </h4>
        </div>
        <button
          type="button"
          onClick={() => setIsExpanded((prev) => !prev)}
          className="text-[11px] font-extrabold text-sky-600 hover:text-sky-800 flex items-center gap-1 cursor-pointer transition-colors"
        >
          <span>{isExpanded ? helpData.toggleHideText : helpData.toggleViewText}</span>
          <ChevronDown
            size={14}
            className={`transition-transform duration-200 ${isExpanded ? 'rotate-180' : ''}`}
          />
        </button>
      </div>

      <p className="text-xs text-slate-600 leading-relaxed font-medium">
        {helpData.description}
      </p>

      {isExpanded && (
        <div className="space-y-3 pt-1 border-t border-sky-100 animate-in fade-in duration-200">
          {/* Mock da barra superior azul com botão de ação */}
          {helpData.topBarText && (
            <div className="rounded-2xl bg-sky-600 px-4 py-2.5 text-white flex items-center justify-between shadow-sm">
              <div className="flex items-center gap-2">
                <span className="p-0.5 text-white/80">
                  <X size={16} />
                </span>
                <span className="text-xs font-black">{helpData.topBarText}</span>
              </div>
              <div className="flex items-center gap-1.5 rounded-xl bg-emerald-500 px-3 py-1.5 text-xs font-black text-white shadow-xs">
                {type === 'entries' ? <Users size={14} /> : <Trophy size={14} />}
                <span>{helpData.topBarButton}</span>
              </div>
            </div>
          )}

          {/* Cards ilustrativos para Inscritos ou Times */}
          {(type === 'entries' || type === 'teams') && (
            <div className="space-y-2">
              <div className="p-3 bg-white border-2 border-sky-400 rounded-2xl shadow-xs flex items-center justify-between gap-3">
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="w-5 h-5 rounded-md bg-sky-500 text-white flex items-center justify-center shrink-0">
                    <Check size={14} strokeWidth={3} />
                  </div>
                  <div className="min-w-0">
                    <p className="text-xs font-black text-slate-800 truncate">{helpData.card1Title}</p>
                    <p className="text-[10px] font-bold text-slate-400 truncate">{helpData.card1Subtitle}</p>
                  </div>
                </div>
                {helpData.card1Tag && (
                  <span className="shrink-0 text-[10px] font-black text-emerald-700 bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded-md">
                    {helpData.card1Tag}
                  </span>
                )}
              </div>

              <div className="p-3 bg-white border-2 border-sky-400 rounded-2xl shadow-xs flex items-center justify-between gap-3">
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="w-5 h-5 rounded-md bg-sky-500 text-white flex items-center justify-center shrink-0">
                    <Check size={14} strokeWidth={3} />
                  </div>
                  <div className="min-w-0">
                    <p className="text-xs font-black text-slate-800 truncate">{helpData.card2Title}</p>
                    <p className="text-[10px] font-bold text-slate-400 truncate">{helpData.card2Subtitle}</p>
                  </div>
                </div>
                {helpData.card2Tag && (
                  <span className="shrink-0 text-[10px] font-black text-emerald-700 bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded-md">
                    {helpData.card2Tag}
                  </span>
                )}
              </div>
            </div>
          )}

          {/* Card ilustrativo para Jogos / Placar */}
          {type === 'matches' && (
            <div className="p-3.5 bg-white border border-sky-200 rounded-2xl shadow-xs space-y-3">
              <div className="flex items-center justify-between text-xs font-bold text-slate-500">
                <span className="text-[10px] font-black text-sky-700 bg-sky-50 px-2 py-0.5 rounded-md border border-sky-200">
                  Jogo 01
                </span>
                <span className="text-[10px] font-bold text-slate-400">
                  {helpData.matchDate}
                </span>
              </div>

              <div className="flex items-center justify-between gap-2 text-xs">
                <div className="flex-1 min-w-0">
                  <p className="font-black text-slate-800 truncate">{helpData.card1Title}</p>
                  <p className="text-[10px] font-bold text-slate-400">{helpData.card1Subtitle}</p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <span className="w-8 h-8 rounded-xl bg-slate-100 flex items-center justify-center text-sm font-black text-slate-800">
                    {helpData.matchScore1}
                  </span>
                  <span className="text-xs font-black text-slate-400">x</span>
                  <span className="w-8 h-8 rounded-xl bg-slate-100 flex items-center justify-center text-sm font-black text-slate-800">
                    {helpData.matchScore2}
                  </span>
                </div>
                <div className="flex-1 min-w-0 text-right">
                  <p className="font-black text-slate-800 truncate">{helpData.card2Title}</p>
                  <p className="text-[10px] font-bold text-slate-400">{helpData.card2Subtitle}</p>
                </div>
              </div>

              <div className="pt-1">
                <div className="w-full py-2 bg-emerald-600 text-white rounded-xl text-xs font-black flex items-center justify-center gap-1.5 shadow-xs">
                  <CheckCircle2 size={14} />
                  <span>{helpData.finishButtonText}</span>
                </div>
              </div>
            </div>
          )}

          <div className="p-2.5 bg-sky-50/80 border border-sky-200/80 rounded-xl flex items-start gap-2 text-[11px] font-bold text-sky-800">
            <span className="shrink-0 text-sky-600 mt-0.5">💡</span>
            <span>{helpData.footerNote}</span>
          </div>
        </div>
      )}
    </div>
  );
};

export const EventDetailScreen: React.FC<Props> = ({
  event: initialEvent,
  onBack,
  userProfile,
  onExitTournament,
  onStartTournamentMatch,
  onOpenTournamentWatchMode,
  setModalConfig,
  appUrl,
  onOpenCommunications,
  unreadCount = 0,
  onProfileSync,
}) => {
  // Sincronização em tempo real unificada
  const { event, setEvent, entries, setEntries, liveScores, refreshEntries } = useEventRealtime(initialEvent);

  // Permissões e papéis unificados
  const permissions = useEventPermissions(event, userProfile, entries);
  const {
    isReadOnly,
    canManageEvent,
    canSubmitScore,
    canViewParticipants,
    isHelper,
    isJudge,
    currentUserEntry,
    isParticipant,
    hasActiveRegistration,
    canViewEventDetails,
  } = permissions;

  const isRanking = isRankingEvent(event);
  const isSuper8 = isSuper8Event(event);
  const isSuper8Duplas = isSuper8DuplasEvent(event);
  const isChaveEvent = !isRanking && !isSuper8 && !isSuper8Duplas;
  const isEventFinishedStatus = isEventFinished(event);
  const teamFormationMode = resolveTeamFormationMode(event);
  const canFormTeamDuringEvent = teamFormationMode === 'event' || teamFormationMode === 'registration_and_event';

  const [watchReturnTarget] = useState(() => {
    try {
      const raw = sessionStorage.getItem('myPlacarReturnToEventMatches');
      if (!raw) return null;
      const parsed = JSON.parse(raw) as { pin?: string; categoryId?: string };
      if (parsed.pin?.toUpperCase() !== initialEvent.pin.toUpperCase()) return null;
      sessionStorage.removeItem('myPlacarReturnToEventMatches');
      return parsed;
    } catch {
      return null;
    }
  });
  const [selectedEntries, setSelectedEntries] = useState<Set<string>>(new Set());
  const [participantSearch, setParticipantSearch] = useState('');
  const [teamSearch, setTeamSearch] = useState('');
  const [matchSearch, setMatchSearch] = useState('');
  const [expandedRankingEntryKey, setExpandedRankingEntryKey] = useState<string | null>(null);
  const [selectedPairs, setSelectedPairs] = useState<Set<string>>(new Set());
  const [userSelectedCategoryId, setUserSelectedCategoryId] = useState<string | null>(watchReturnTarget?.categoryId || null);
  const hasManualCategoryViewRef = useRef(Boolean(watchReturnTarget));
  const [userCategoryView, setUserCategoryView] = useState<'entries' | 'teams' | 'matches'>(() => {
    if (watchReturnTarget) return 'matches';
    const initialCategories = getVisibleEventCategories(initialEvent);
    const initialCategory = resolveActiveEventCategory(initialCategories, new Set());
    return getDefaultCategoryClassificationView(initialEvent, initialCategory);
  });
  const [isFinishedMatchesOpen, setIsFinishedMatchesOpen] = useState(true);
  const [showMyRegistrationModal, setShowMyRegistrationModal] = useState(false);
  const [isTechnicalTieDrawModalOpen, setIsTechnicalTieDrawModalOpen] = useState(false);
  const [showPartnerRegistrationModal, setShowPartnerRegistrationModal] = useState(false);
  const [editingSimplifiedEntry, setEditingSimplifiedEntry] = useState<TournamentEntry | null>(null);
  /**
   * Guarda o email e PIN ORIGINAIS da entry simplificada no momento em que o lápis de edição foi clicado.
   * É usada como chave para deletar o doc antigo no Firestore mesmo após drafts intermediários
   * que já trocaram editingSimplifiedEntry para o email/PIN real.
   */
  const simplifiedEntryOriginRef = useRef<{ email: string; pin: string } | null>(null);
  const [isStartingPayment, setIsStartingPayment] = useState(false);
  const [pixPaymentData, setPixPaymentData] = useState<PixPaymentResult | null>(null);
  const pixPollingRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const [deleteRequestMatch, setDeleteRequestMatch] = useState<TournamentMatch | null>(null);
  const [deleteRequestReason, setDeleteRequestReason] = useState('');
  const [isSendingDeleteRequest, setIsSendingDeleteRequest] = useState(false);
  const [myHistoryOpen, setMyHistoryOpen] = useState(false);
  const [raffleHistoryOpen, setRaffleHistoryOpen] = useState(false);
  const [isInviteOpen, setIsInviteOpen] = useState(false);
  const [isAthleteCourtBoardOpen, setIsAthleteCourtBoardOpen] = useState(false);
  const [isCheckingIn, setIsCheckingIn] = useState(false);
  const [hasSentPremiumPredictionInterest, setHasSentPremiumPredictionInterest] = useState(false);
  const [isCheckingPremiumPredictionInterest, setIsCheckingPremiumPredictionInterest] = useState(true);

  const handleSaveSimplifiedEntry = useCallback(
    async (updated: TournamentEntry, isDraft = false) => {
      if (isEventFinished(event) && !canManageEvent) return;
      const db = getDb();
      if (!db || !editingSimplifiedEntry) return;

      try {
        // Usa SEMPRE o email/PIN originais (do momento em que o lápis foi clicado),
        // não o estado atual de editingSimplifiedEntry — que pode já ter sido atualizado
        // por um draft intermediário (ex: handleConfirmUser).
        const origin = simplifiedEntryOriginRef.current;
        const oldEmail = (origin?.email ?? (editingSimplifiedEntry.email || '')).toLowerCase().trim();
        const oldPin = (origin?.pin ?? (editingSimplifiedEntry.pin || '')).toUpperCase().trim();
        const newEmail = (updated.email || '').toLowerCase().trim();
        const newPin = (updated.pin || '').toUpperCase().trim();

        // Se o email mudou (ex: de simplificada.local para o email real do usuário)
        if (oldEmail && newEmail && oldEmail !== newEmail) {
          // Verifica se já existe uma inscrição para o novo email (usuário já inscrito normalmente)
          const existingRealEntry = await fetchEventEntry(db as Firestore, event.pin, newEmail).catch(() => null);

          if (existingRealEntry) {
            // Usuário já estava inscrito com o email real → apenas deleta o doc temporário.
            // Não sobrescreve o doc real para não perder dados (categorias, pagamento, etc.).
            // Atualiza o estado local substituindo a entry temporária pela real já existente.
            await deleteEventEntry(db as Firestore, event.pin, oldEmail).catch(() => {});
            await deleteUserEventRegistration(db as Firestore, oldEmail, event.pin).catch(() => {});
            // Usa os dados do doc real no estado local (não o updated da temp)
            const realEntry: TournamentEntry = existingRealEntry as unknown as TournamentEntry;
            setEntries((prev) =>
              prev
                .filter((e) => !(oldEmail && e.email?.toLowerCase().trim() === oldEmail) &&
                               !(oldPin && e.pin?.toUpperCase().trim() === oldPin))
                .map((e) => (newEmail && e.email?.toLowerCase().trim() === newEmail ? realEntry : e))
            );
            setEvent((prev) =>
              !prev
                ? prev
                : {
                    ...prev,
                    entries: (prev.entries || [])
                      .filter((e) => !(oldEmail && e.email?.toLowerCase().trim() === oldEmail))
                      .map((e) => (newEmail && e.email?.toLowerCase().trim() === newEmail ? realEntry : e)),
                  }
            );
            setEditingSimplifiedEntry(null);
            simplifiedEntryOriginRef.current = null;
            await refreshEntries();
            setModalConfig({
              title: 'Vinculado',
              message: 'A inscrição temporária foi vinculada ao cadastro existente do atleta.',
              onConfirm: () => setModalConfig(null),
            });
            return;
          }

          // Não existe entry real → deleta o doc temporário e salva com o novo email
          await deleteEventEntry(db as Firestore, event.pin, oldEmail).catch(() => {});
          await deleteUserEventRegistration(db as Firestore, oldEmail, event.pin).catch(() => {});
        }

        await saveEventEntry(db as Firestore, event.pin, updated as any);

        if (newEmail && !newEmail.includes('@simplificada.local')) {
          const { saveUserEventRegistration } = await import('@infra/firebase/events');
          await saveUserEventRegistration(db as Firestore, newEmail, event.pin, {
            pin: event.pin,
            name: event.name || event.pin,
            joinedAt: updated.joinedAt || Date.now(),
            bannerUrl: event.bannerUrl || null,
            paymentStatus: updated.paymentStatus,
          }).catch(() => {});
        }

        // Atualiza duplas/times formados se o atleta já participava de algum
        let pairsChanged = false;
        const pairsMap = new Map<string, TournamentPair>();
        const updatedPairs = (event.pairs || []).map((pair) => {
          let pChanged = false;
          const p1 = { ...pair.p1 };
          const p2 = { ...pair.p2 };
          if (
            (oldEmail && p1.email?.toLowerCase().trim() === oldEmail) ||
            (oldPin && p1.pin?.toUpperCase().trim() === oldPin)
          ) {
            p1.email = updated.email;
            p1.pin = updated.pin || p1.pin;
            p1.name = updated.name || p1.name;
            p1.nickname = updated.nickname || p1.nickname;
            if (updated.gender) p1.gender = updated.gender as 'M' | 'F';
            pChanged = true;
          }
          if (
            (oldEmail && p2.email?.toLowerCase().trim() === oldEmail) ||
            (oldPin && p2.pin?.toUpperCase().trim() === oldPin)
          ) {
            p2.email = updated.email;
            p2.pin = updated.pin || p2.pin;
            p2.name = updated.name || p2.name;
            p2.nickname = updated.nickname || p2.nickname;
            if (updated.gender) p2.gender = updated.gender as 'M' | 'F';
            pChanged = true;
          }
          const finalPair = pChanged ? { ...pair, p1, p2 } : pair;
          if (pChanged) pairsChanged = true;
          pairsMap.set(finalPair.id, finalPair);
          return finalPair;
        });

        // Função auxiliar para atualizar atletas em um par
        const updatePairAthlete = (p?: TournamentPair): { pair: TournamentPair | undefined; changed: boolean } => {
          if (!p) return { pair: undefined, changed: false };
          let pChanged = false;
          const p1 = { ...p.p1 };
          const p2 = { ...p.p2 };
          if (
            (oldEmail && p1.email?.toLowerCase().trim() === oldEmail) ||
            (oldPin && p1.pin?.toUpperCase().trim() === oldPin)
          ) {
            p1.email = updated.email;
            p1.pin = updated.pin || p1.pin;
            p1.name = updated.name || p1.name;
            p1.nickname = updated.nickname || p1.nickname;
            if (updated.gender) p1.gender = updated.gender as 'M' | 'F';
            pChanged = true;
          }
          if (
            (oldEmail && p2.email?.toLowerCase().trim() === oldEmail) ||
            (oldPin && p2.pin?.toUpperCase().trim() === oldPin)
          ) {
            p2.email = updated.email;
            p2.pin = updated.pin || p2.pin;
            p2.name = updated.name || p2.name;
            p2.nickname = updated.nickname || p2.nickname;
            if (updated.gender) p2.gender = updated.gender as 'M' | 'F';
            pChanged = true;
          }
          return { pair: pChanged ? { ...p, p1, p2 } : p, changed: pChanged };
        };

        // Se os times mudaram, sincroniza também os dados embutidos nas partidas (matches)
        // Isso é fundamental para eventos do tipo Ranking e Super 8 Individual, onde a pontuação é do atleta
        let matchesChanged = false;
        const updatedMatches = (event.matches || []).map((match) => {
          let mChanged = false;
          let pair1 = match.pair1;
          let pair2 = match.pair2;
          let nextOwnerPin = match.ownerPin;

          if (match.pair1Id && pairsMap.has(match.pair1Id)) {
            pair1 = pairsMap.get(match.pair1Id);
            mChanged = true;
          } else if (pair1) {
            const res1 = updatePairAthlete(pair1);
            if (res1.changed) {
              pair1 = res1.pair;
              mChanged = true;
            }
          }

          if (match.pair2Id && pairsMap.has(match.pair2Id)) {
            pair2 = pairsMap.get(match.pair2Id);
            mChanged = true;
          } else if (pair2) {
            const res2 = updatePairAthlete(pair2);
            if (res2.changed) {
              pair2 = res2.pair;
              mChanged = true;
            }
          }

          if (match.ownerPin && oldPin && match.ownerPin.toUpperCase().trim() === oldPin) {
            nextOwnerPin = updated.pin || match.ownerPin;
            mChanged = true;
          }

          if (mChanged) {
            matchesChanged = true;
            return { ...match, pair1, pair2, ownerPin: nextOwnerPin };
          }
          return match;
        });

        if (pairsChanged || matchesChanged) {
          setEvent((prev) =>
            prev
              ? {
                  ...prev,
                  pairs: pairsChanged ? updatedPairs : prev.pairs,
                  matches: matchesChanged ? updatedMatches : prev.matches,
                }
              : prev
          );
          void updateEvent(db as Firestore, event.pin, {
            ...(pairsChanged ? { pairs: updatedPairs.map(minifyPairForStorage) } : {}),
            ...(matchesChanged ? { matches: updatedMatches } : {}),
          });
        }

        // Atualiza o estado local das inscrições imediatamente.
        // Remove a entry antiga (por oldEmail ou oldPin) e substitui/insere a atualizada.
        // Garante que não haja duplicata mesmo que newEmail já existisse em cache.
        setEntries((prev) => {
          const withoutOld = prev.filter(
            (e) =>
              !(oldEmail && e.email?.toLowerCase().trim() === oldEmail) &&
              !(oldPin && e.pin?.toUpperCase().trim() === oldPin)
          );
          const alreadyHasNew = withoutOld.some(
            (e) => newEmail && e.email?.toLowerCase().trim() === newEmail
          );
          if (alreadyHasNew) {
            // Substitui a entry real existente pela versão atualizada
            return withoutOld.map((e) =>
              newEmail && e.email?.toLowerCase().trim() === newEmail ? updated : e
            );
          }
          return [...withoutOld, updated];
        });

        setEvent((prev) =>
          !prev
            ? prev
            : {
                ...prev,
                entries: (prev.entries || []).map((e) =>
                  (oldEmail && e.email?.toLowerCase().trim() === oldEmail) ||
                  (oldPin && e.pin?.toUpperCase().trim() === oldPin) ||
                  (newEmail && e.email?.toLowerCase().trim() === newEmail)
                    ? updated
                    : e
                ),
              }
        );

        // Atualiza a referência de editingSimplifiedEntry
        setEditingSimplifiedEntry(updated);

        await refreshEntries();

        if (!isDraft) {
          setEditingSimplifiedEntry(null);
          simplifiedEntryOriginRef.current = null;
          setModalConfig({
            title: 'Sucesso',
            message: 'Inscrição atualizada com sucesso!',
            onConfirm: () => setModalConfig(null),
          });
        }
      } catch (err) {
        console.error('Erro ao atualizar inscrição simplificada:', err);
        if (!isDraft) {
          setModalConfig({
            title: 'Erro',
            message: 'Não foi possível atualizar a inscrição. Tente novamente.',
            onConfirm: () => setModalConfig(null),
          });
        }
      }
    },
    [canManageEvent, editingSimplifiedEntry, event, refreshEntries, setEntries, setEvent]
  );

  const handleCloseSimplifiedModal = useCallback(async () => {
    await refreshEntries();
    setEditingSimplifiedEntry(null);
    simplifiedEntryOriginRef.current = null;
  }, [refreshEntries]);

  const {
    config: onboardingConfig,
    showIntro,
    showTour,
    handleDismissIntro,
    handleStepChange,
    handleCompleteTour,
    handleSkipTour,
    replayTour,
  } = useScreenOnboarding('event-detail');

  const effectiveOnboardingConfig = useMemo(() => {
    if (!onboardingConfig) return null;
    if (!isRanking) return onboardingConfig;

    // Para eventos de ranking, detalha as 3 sub-abas em passos individuais (total 8 passos)
    const baseSteps = onboardingConfig.steps.filter(
      (s) => s.targetId !== 'event-detail-subtabs-container'
    );

    return {
      ...onboardingConfig,
      steps: [...baseSteps, ...EVENT_DETAIL_RANKING_STEPS],
    };
  }, [onboardingConfig, isRanking]);

  const saveMatchesTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [matchScoreSaveStatusById, setMatchScoreSaveStatusById] = useState<Record<string, 'saved' | 'saving' | 'error'>>({});
  const setMatchScoreSaveStatus = (matchId: string, status: 'saved' | 'saving' | 'error') => setMatchScoreSaveStatusById((current) => ({ ...current, [matchId]: status }));

  const baseUrl = appUrl.endsWith('/') ? appUrl.slice(0, -1) : appUrl;
  const inviteLink = useMemo(() => {
    return `${baseUrl}/?joinEvent=${event.pin}&refPin=${userProfile.pin.toUpperCase()}`;
  }, [baseUrl, event.pin, userProfile.pin]);

  const qrCodeUrl = useMemo(() => {
    return `https://quickchart.io/qr?text=${encodeURIComponent(inviteLink)}&size=400&margin=1&ecLevel=H&dark=0f172a`;
  }, [inviteLink]);

  const defaultUserEntry: TournamentEntry = useMemo(() => {
    const isFree = (event?.registrationFee ?? 0) === 0 && (event?.extraCategoryFee ?? 0) === 0;
    return {
      email: userProfile?.email || '',
      name: userProfile?.name || '',
      nickname: userProfile?.nickname || userProfile?.name || '',
      pin: userProfile?.pin || `TEMP${Math.random().toString(36).slice(2, 8).toUpperCase()}`,
      phone: userProfile?.phone || '',
      shirtSize: (userProfile as unknown as { shirtSize?: 'P' | 'M' | 'G' })?.shirtSize || 'M',
      gender: userProfile?.gender || 'M',
      categoryIds: [],
      joinedAt: 0,
      regulationAccepted: false,
      dueAmount: isFree ? 0 : (event?.registrationFee ?? 0),
      paidAmount: 0,
      paymentStatus: isFree ? 'Confirmado' : 'Pendente',
      payments: [],
    };
  }, [userProfile, event]);

  /** Entrada em branco para inscrição de parceiro (inscrição simplificada) */
  const blankPartnerEntry: TournamentEntry = useMemo(() => {
    const isFree = (event?.registrationFee ?? 0) === 0 && (event?.extraCategoryFee ?? 0) === 0;
    return {
      email: '',
      name: '',
      nickname: '',
      pin: `TEMP${Math.random().toString(36).slice(2, 8).toUpperCase()}`,
      phone: '',
      shirtSize: 'M',
      gender: 'M',
      categoryIds: [],
      joinedAt: 0,
      regulationAccepted: true,
      dueAmount: isFree ? 0 : (event?.registrationFee ?? 0),
      paidAmount: 0,
      paymentStatus: isFree ? 'Confirmado' : 'Pendente',
      payments: [],
      isSimplified: true,
    };
  }, [event]);

  const resolvedCurrentEntryPayment = currentUserEntry
    ? resolveEntryPaymentState(currentUserEntry, { event })
    : null;
  const currentEntryDueAmount = resolvedCurrentEntryPayment?.dueAmount ?? currentUserEntry?.dueAmount ?? event.registrationFee ?? 0;
  const currentEntryPaidAmount = resolvedCurrentEntryPayment?.settledAmount ?? 0;
  const currentEntryPendingAmount = resolvedCurrentEntryPayment?.pendingAmount ?? 0;
  const canPayCurrentEntry = Boolean(
      currentUserEntry &&
      !isEventFinishedStatus &&
      event.paymentType === 'mercadopago' &&
      currentEntryPendingAmount > 0 &&
      !resolvedCurrentEntryPayment?.isConfirmed &&
      !resolvedCurrentEntryPayment?.isCancelled
  );

  const checkDetailPixPaymentConfirmation = async (paymentId: string, email: string) => {
    try {
      const status = await getMercadoPagoPaymentStatus({
        paymentId,
        eventPin: event.pin,
        email,
      });
      if (status.status === 'approved') {
        if (pixPollingRef.current) clearInterval(pixPollingRef.current);
        pixPollingRef.current = null;
        setPixPaymentData(null);
        await refreshEntries();
        setModalConfig({
          title: 'Pagamento Confirmado',
          message: 'Seu pagamento Pix foi aprovado com sucesso!',
          onConfirm: () => setModalConfig(null),
        });
        return true;
      }
    } catch {
      // Polling silencioso
    }
    return false;
  };

  const handleStartMercadoPagoPayment = async () => {
    if (!currentUserEntry || isStartingPayment) return;
    setIsStartingPayment(true);
    try {
      if (getRegistrationPeriodStatus(event).isOpen) {
        await loadMercadoPagoSecurityScript().catch(() => undefined);
      }

      const checkout = await createMercadoPagoPreference({
        eventPin: event.pin,
        entryEmail: currentUserEntry.email,
      });
      setPixPaymentData(checkout);

      if (pixPollingRef.current) clearInterval(pixPollingRef.current);
      pixPollingRef.current = setInterval(() => {
        void checkDetailPixPaymentConfirmation(checkout.paymentId, currentUserEntry.email);
      }, 4000);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Não foi possível iniciar o pagamento.';
      setModalConfig({
        title: 'Pagamento indisponível',
        message,
        onConfirm: () => setModalConfig(null),
      });
    } finally {
      setIsStartingPayment(false);
    }
  };

  const handleParticipantCheckIn = async () => {
    if (!currentUserEntry || isCheckingIn) return;
    if (!isTournamentPeriodActive(event)) {
      setModalConfig({
        title: 'Check-in indisponível',
        message: 'O check-in só pode ser realizado no dia do torneio (hoje). Não é possível realizar check-in no passado nem no futuro.',
        onConfirm: () => setModalConfig(null),
      });
      return;
    }

    const todayStr = getTodayDateStr();
    const hasFinishedToday = entryHasFinishedMatchOnDate(currentUserEntry, event.matches, pairsById, todayStr);
    const currentChecked = isEntryCheckedInToday(currentUserEntry, event.matches, pairsById, todayStr);

    if (currentChecked && hasFinishedToday) {
      setModalConfig({
        title: 'Check-in confirmado',
        message: 'Você possui uma partida finalizada hoje no evento. Seu check-in de hoje permanece confirmado.',
        onConfirm: () => setModalConfig(null),
      });
      return;
    }

    const nextChecked = !currentChecked;

    setIsCheckingIn(true);
    try {
      const updatedEntry: TournamentEntry = {
        ...currentUserEntry,
        checkedIn: nextChecked,
        checkInDate: nextChecked ? todayStr : undefined,
        checkInDates: updateEntryCheckInDates(currentUserEntry, nextChecked, todayStr),
      };

      const db = getDb();
      if (db && event.pin && currentUserEntry.email) {
        const { saveEventEntry } = await import('@infra/firebase/events');
        await saveEventEntry(db, event.pin, updatedEntry as any);
      }

      const updatedEntries = (event.entries || []).map((e) =>
        (e.email === currentUserEntry.email || e.pin === currentUserEntry.pin)
          ? updatedEntry
          : e
      );
      if (db && event.pin) {
        try {
          await updateEvent(db, event.pin, { entries: updatedEntries } as any);
        } catch {}
      }
    } catch (err) {
      console.error('Erro ao realizar check-in:', err);
    } finally {
      setIsCheckingIn(false);
    }
  };

  const handleQuickReactivate = async () => {
    if (!currentUserEntry || isEventFinished(event)) return;
    try {
      const isFree = (event.registrationFee ?? 0) === 0 && (event.extraCategoryFee ?? 0) === 0;
      const hasPayment = (currentUserEntry.payments && currentUserEntry.payments.length > 0) || (currentUserEntry.paidAmount ?? 0) > 0 || currentUserEntry.paymentStatus === 'Confirmado' || currentUserEntry.paymentStatus === 'Pago' || isFree;
      const restoredStatus = hasPayment ? 'Confirmado' : 'Pendente';

      const updatedEntry: TournamentEntry = {
        ...currentUserEntry,
        disabled: false,
        disabledReason: '',
        paymentStatus: currentUserEntry.paymentStatus === 'Cancelado' ? restoredStatus : currentUserEntry.paymentStatus,
      };

      const db = getDb();
      if (db && event.pin && currentUserEntry.email) {
        const { saveEventEntry } = await import('@infra/firebase/events');
        await saveEventEntry(db, event.pin, updatedEntry as any);
      }

      const updatedEntries = (event.entries || []).map((e) =>
        (e.email === currentUserEntry.email || e.pin === currentUserEntry.pin) ? updatedEntry : e
      );
      if (db && event.pin) {
        try {
          await updateEvent(db, event.pin, { entries: updatedEntries } as any);
        } catch {}
      }
    } catch (err) {
      console.error('Erro ao reativar inscrição:', err);
    }
  };

  React.useEffect(() => {
    return () => {
      if (pixPollingRef.current) {
        clearInterval(pixPollingRef.current);
        pixPollingRef.current = null;
      }
    };
  }, []);

  React.useEffect(() => {
    if (!pixPaymentData || !currentUserEntry) return;
    const handleRecheck = () => {
      void checkDetailPixPaymentConfirmation(pixPaymentData.paymentId, currentUserEntry.email);
    };
    window.addEventListener('focus', handleRecheck);
    const onVisibility = () => {
      if (document.visibilityState === 'visible') handleRecheck();
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.removeEventListener('focus', handleRecheck);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [pixPaymentData, currentUserEntry]);

  // Mapa de categorias do usuário
  const userCategoryIds = useMemo(() => {
    const userEmail = userProfile.email.toLowerCase().trim();
    const userPin = userProfile.pin.toLowerCase().trim();
    const myEntry = entries.find(
      (e) =>
        (userEmail && e.email && e.email.toLowerCase().trim() === userEmail) ||
        (userPin && e.pin && e.pin.toLowerCase().trim() === userPin)
    );
    return new Set(myEntry?.categoryIds || []);
  }, [entries, userProfile.email, userProfile.pin]);

  const userCategories = useMemo(
    () => getVisibleEventCategories(event),
    [event]
  );

  // Fila de espera global
  const orderedQueue = useMemo(() => {
    try {
      return calculateQueueState(event).orderedQueue;
    } catch {
      return [];
    }
  }, [event]);

  // Categoria ativa selecionada
  const activeCategory = useMemo(
    () => resolveActiveEventCategory(userCategories, userCategoryIds, userSelectedCategoryId),
    [userCategories, userCategoryIds, userSelectedCategoryId]
  );

  React.useEffect(() => {
    if (hasManualCategoryViewRef.current || !activeCategory) return;
    setUserCategoryView(getDefaultCategoryClassificationView(event, activeCategory));
  }, [activeCategory, event]);

  const hasActiveCategoryParticipation = Boolean(
    hasActiveRegistration && activeCategory && userCategoryIds.has(activeCategory.id)
  );

  // 1. Formar time a partir de 2 inscritos na aba Inscritos:
  // Só é permitido se a opção "Usuário forma time" estiver habilitada no evento (e não for Super 8)
  const canFormTeamFromEntries =
    !isReadOnly &&
    canFormTeamDuringEvent &&
    !isSuper8 &&
    !isSuper8Duplas &&
    (canManageEvent || hasActiveCategoryParticipation);

  // 2. Lançar/Formar partida a partir de 2 times na aba Times:
  // Só é permitido em RANKING e se a opção "Usuário lança placar" (lançar partidas) estiver habilitada
  const canFormMatchFromTeams =
    isRanking &&
    !isReadOnly &&
    event.allowUserScoreEntry === true &&
    (canManageEvent || hasActiveCategoryParticipation);

  // 3. Trocar chave do time:
  const canChangeTeamBracket =
    !isReadOnly &&
    canFormTeamDuringEvent &&
    !isSuper8 &&
    !isSuper8Duplas &&
    (canManageEvent || hasActiveCategoryParticipation);

  // Dados filtrados pela categoria ativa
  const categoryPairs = useMemo(
    () => getCategoryPairs(event.pairs || [], activeCategory, { includeEntryCategoryFallback: false }),
    [event.pairs, activeCategory]
  );

  const findEntryPair = useCallback(
    (entry: TournamentEntry) => findPairForEntry(entry, categoryPairs),
    [categoryPairs]
  );

  const categoryMatches = useMemo(
    () =>
      sortMatchesByDateDesc(
        getCategoryMatches(event.matches || [], event.pairs || [], activeCategory, {
          includePairCategoryFallback: false,
        })
      ),
    [event.matches, event.pairs, activeCategory]
  );

  const pairHasMatches = useCallback(
    (pairId: string) => {
      const matchesInActiveCategory = activeCategory
        ? getCategoryMatches(event.matches || [], event.pairs || [], activeCategory, { includePairCategoryFallback: false })
        : event.matches || [];
      return matchesInActiveCategory.some((match) => match.pair1Id === pairId || match.pair2Id === pairId);
    },
    [activeCategory, event.matches, event.pairs]
  );

  const pairReachedRankingMatchLimit = useCallback(
    (pairId: string) => {
      const limit = Number(event.rankingMatchesPerTeam || 0);
      if (!isRanking || limit <= 0) return false;
      const targetPair = (event.pairs || []).find((pair) => pair.id === pairId);
      const isFreeRankingPair = resolveCategoryDuplaType(activeCategory, 'ranking') === 'Livre';
      if (isFreeRankingPair && targetPair) {
        const playerKeys = new Set([targetPair.p1, targetPair.p2].map((entry) =>
          (entry.email || entry.pin || '').toLowerCase().trim()
        ));
        return categoryMatches.filter((match) =>
          [match.pair1, match.pair2].some((pair) => pair && [pair.p1, pair.p2].some((entry) =>
            playerKeys.has((entry.email || entry.pin || '').toLowerCase().trim())
          ))
        ).length >= limit;
      }
      const sameParticipants = (left?: TournamentPair, right?: TournamentPair) => {
        if (!left || !right) return false;
        const key = (entry: TournamentEntry) => (entry.email || entry.pin || '').toLowerCase().trim();
        const leftKeys = [key(left.p1), key(left.p2)].sort().join('|');
        const rightKeys = [key(right.p1), key(right.p2)].sort().join('|');
        return Boolean(leftKeys && leftKeys === rightKeys);
      };
      return categoryMatches.filter(
        (match) =>
          match.pair1Id === pairId ||
          match.pair2Id === pairId ||
          match.pair1?.id === pairId ||
          match.pair2?.id === pairId ||
          sameParticipants(match.pair1, targetPair) ||
          sameParticipants(match.pair2, targetPair)
      ).length >= limit;
    },
    [activeCategory, categoryMatches, event.rankingMatchesPerTeam, event.pairs, isRanking]
  );

  const pairHasFinishedMatches = useCallback(
    (pairId: string) => {
      const targetPair = (event.pairs || []).find((pair) => pair.id === pairId);
      const sameParticipants = (left?: TournamentPair, right?: TournamentPair) => {
        if (!left || !right) return false;
        const key = (entry: TournamentEntry) => (entry.email || entry.pin || '').toLowerCase().trim();
        const leftKeys = [key(left.p1), key(left.p2)].sort().join('|');
        const rightKeys = [key(right.p1), key(right.p2)].sort().join('|');
        return Boolean(leftKeys && leftKeys === rightKeys);
      };
      return (event.matches || []).some(
        (match) =>
          (match.pair1Id === pairId || match.pair2Id === pairId || match.pair1?.id === pairId || match.pair2?.id === pairId ||
            sameParticipants(match.pair1, targetPair) || sameParticipants(match.pair2, targetPair)) &&
          (String(match.status).toLowerCase().includes('finish') ||
            String(match.status).toLowerCase().includes('complete') ||
            Boolean(match.result || match.winnerPairId || match.finishedAt))
      );
    },
    [event.matches, event.pairs]
  );

  const pairsById = useMemo(() => buildPairsById(event.pairs || []), [event.pairs]);

  const pairsMap = useMemo(() => Object.fromEntries(pairsById), [pairsById]);

  const activeUserEntry = useMemo(() => {
    if (currentUserEntry) return currentUserEntry;
    if (userProfile.email || userProfile.pin || userProfile.nickname || userProfile.name) {
      return {
        email: userProfile.email || '',
        pin: userProfile.pin || '',
        name: userProfile.name || '',
        nickname: userProfile.nickname || '',
      } as TournamentEntry;
    }
    return null;
  }, [currentUserEntry, userProfile]);

  const isCurrentUserEntry = useCallback(
    (entry?: Partial<TournamentEntry> | null) => {
      if (!entry) return false;
      if (activeUserEntry) {
        return isAthleteMatch(activeUserEntry, entry);
      }
      const userEmail = userProfile.email?.toLowerCase().trim();
      const userPin = userProfile.pin?.toUpperCase().trim();
      const entryEmail = entry.email?.toLowerCase().trim();
      const entryPin = entry.pin?.toUpperCase().trim();
      return Boolean(
        (userEmail && entryEmail && userEmail === entryEmail) ||
          (userPin && entryPin && userPin === entryPin)
      );
    },
    [activeUserEntry, userProfile.email, userProfile.pin]
  );

  const isCurrentUserInMatch = useCallback(
    (match: TournamentMatch) => {
      if (!activeUserEntry) return false;
      const pair1 = getMatchPair(match, 1, pairsMap, event.pairs);
      const pair2 = getMatchPair(match, 2, pairsMap, event.pairs);
      return Boolean(
        isAthleteInPair(activeUserEntry, pair1) ||
        isAthleteInPair(activeUserEntry, pair2)
      );
    },
    [activeUserEntry, pairsMap, event.pairs]
  );

  // Todas as partidas do evento em que o usuário atual participa (para o bloco Meu Histórico)
  const myHistoryMatches = useMemo(() => {
    if (!activeUserEntry) return [];
    return (event.matches || []).filter((m) => isCurrentUserInMatch(m));
  }, [event.matches, isCurrentUserInMatch, activeUserEntry]);

  // Formação de duplas dentro da categoria
  const toggleEntrySelection = (entry: TournamentEntry) => {
    if (!canFormTeamFromEntries || entry.disabled || entry.paymentStatus === 'Cancelado') return;
    const key = entry.email || entry.pin;
    if (!key) return;
    setSelectedEntries((prev) => {
      const next = new Set(prev);
      if (next.has(key)) {
        next.delete(key);
      } else {
        if (next.size >= 2) next.clear();
        next.add(key);
      }
      return next;
    });
  };

  const togglePairSelection = (pair: TournamentPair) => {
    if (!canFormMatchFromTeams || isReadOnly) return;
    setSelectedPairs((previous) => {
      const next = new Set(previous);
      if (next.has(pair.id)) {
        next.delete(pair.id);
        return next;
      }
      // Não pode selecionar time que atingiu o limite de partidas
      if (pairReachedRankingMatchLimit(pair.id)) {
        return previous;
      }
      if (next.size === 1) {
        const firstId = Array.from(next)[0];
        const firstPair = categoryPairs.find((p) => p.id === firstId);
        if (firstPair && pairsSharePlayer(firstPair, pair)) {
          return previous;
        }
      }
      if (next.size >= 2) next.clear();
      next.add(pair.id);
      return next;
    });
  };

  const handleFormTeam = async () => {
    if (!canFormTeamFromEntries || selectedEntries.size !== 2 || !activeCategory) return;
    const selectedList = categoryEntries.filter((e) => selectedEntries.has(e.email || e.pin));
    if (selectedList.length !== 2) return;

    if (!canManageEvent && !isRanking && selectedList.some((entry) => findEntryPair(entry))) {
      setModalConfig({
        title: 'Atleta já tem time',
        message: 'Só é possível formar time com atletas que ainda não estejam em uma dupla nesta categoria.',
        onConfirm: () => setModalConfig(null),
      });
      return;
    }

    if (selectedList.some((e) => e.disabled || e.paymentStatus === 'Cancelado')) {
      setModalConfig({
        title: 'Inscrição cancelada',
        message: 'Não é possível formar time com participantes com inscrição cancelada ou desativada.',
        onConfirm: () => setModalConfig(null),
      });
      return;
    }

    const [first, second] = selectedList;

    // Validação de gênero
    const genderRes = validateCategoryGenders(activeCategory, [first, second]);
    if (!genderRes.valid) {
      setModalConfig({
        title: 'Gênero incompatível',
        message: genderRes.message || 'Gênero incompatível com a categoria.',
        onConfirm: () => setModalConfig(null),
      });
      return;
    }


    const alreadyFormedPair = categoryPairs.find((pair) =>
      pairHasSameParticipants(pair, first, second)
    );
    if (alreadyFormedPair) {
      setModalConfig({
        title: 'Time já formado',
        message: `Este time já existe em ${alreadyFormedPair.teamCode || 'Times'}. Selecione uma combinação diferente de jogadores.`,
        onConfirm: () => setModalConfig(null),
      });
      return;
    }

    if (resolveCategoryDuplaType(activeCategory, event.eventType === 'Ranking' ? 'ranking' : undefined) === 'Fixo') {
      const participantAlreadyPaired = categoryPairs.find((pair) =>
        [first, second].some((entry) =>
          pair.p1.email === entry.email || pair.p1.pin === entry.pin ||
          pair.p2.email === entry.email || pair.p2.pin === entry.pin
        )
      );
      if (participantAlreadyPaired) {
        setModalConfig({
          title: 'Atleta já tem dupla fixa',
          message: 'Nesta categoria, cada atleta pode ter apenas um parceiro fixo. Altere a categoria para Livre para permitir combinações diferentes por partida.',
          onConfirm: () => setModalConfig(null),
        });
        return;
      }
    }

    const newPair = createTournamentPair({
      first,
      second,
      category: activeCategory,
      pairs: event.pairs || [],
      categoryPairs,
    });

    const nextPairs = [...(event.pairs || []), newPair];
    setEvent((prev) => ({ ...prev, pairs: nextPairs }));
    setSelectedEntries(new Set());

    const db = getDb();
    if (db) {
      try {
        await updateEvent(db as Firestore, event.pin, { pairs: nextPairs.map(minifyPairForStorage) });
      } catch (err) {
        console.error('Erro ao salvar dupla no Firestore:', err);
      }
    }
  };

  const handleFormMatch = async () => {
    if (!canFormMatchFromTeams || isReadOnly || selectedPairs.size !== 2 || !activeCategory) return;
    const pairIds = Array.from(selectedPairs);

    const p1 = (event.pairs || []).find((p) => p.id === pairIds[0]);
    const p2 = (event.pairs || []).find((p) => p.id === pairIds[1]);
    if (p1 && p2 && pairsSharePlayer(p1, p2)) {
      setModalConfig({
        title: 'Jogador duplicado',
        message: 'Não é possível formar uma partida com o mesmo jogador nos dois times.',
        onConfirm: () => setModalConfig(null),
      });
      return;
    }

    const categoryMatchesForNumber = getCategoryMatches(event.matches || [], event.pairs || [], activeCategory, { includePairCategoryFallback: false });

    // Em Ranking, cada time pode participar somente da quantidade configurada
    // no evento. O histórico não impede novas partidas enquanto o limite não
    // tiver sido atingido.
    const rankingMatchesLimit = Number(event.rankingMatchesPerTeam || 0);
    if (isRanking && rankingMatchesLimit > 0) {
      const blockedPair = pairIds
        .map((pairId) => categoryPairs.find((pair) => pair.id === pairId))
        .find((pair) => {
          if (!pair) return false;
          const freeRankingPair = resolveCategoryDuplaType(activeCategory, 'ranking') === 'Livre';
          const playerKeys = new Set([pair.p1, pair.p2].map((entry) =>
            (entry.email || entry.pin || '').toLowerCase().trim()
          ));
          const matchesCount = categoryMatchesForNumber.filter((match) => {
            if (!freeRankingPair) return match.pair1Id === pair.id || match.pair2Id === pair.id;
            return [match.pair1, match.pair2].some((matchPair) => matchPair &&
              [matchPair.p1, matchPair.p2].some((entry) => playerKeys.has((entry.email || entry.pin || '').toLowerCase().trim()))
            );
          }).length;
          return matchesCount >= rankingMatchesLimit;
        });

      if (blockedPair) {
        setModalConfig({
          title: 'Limite de partidas atingido',
          message: `${blockedPair.teamCode || 'Este time'} já atingiu o limite de ${rankingMatchesLimit} ${rankingMatchesLimit === 1 ? 'partida permitida' : 'partidas permitidas'} neste evento.`,
          onConfirm: () => setModalConfig(null),
        });
        return;
      }
    }

    const matchNumber = Math.max(0, ...categoryMatchesForNumber.map((match) => match.matchNumber || 0)) + 1;
    const newMatch: TournamentMatch = {
      id: `match_${Date.now()}`,
      matchNumber,
      categoryId: activeCategory.id,
      phase: 'chave1',
      pair1Id: pairIds[0],
      pair2Id: pairIds[1],
      status: 'waiting',
      order: matchNumber,
    };
    const nextMatches = [...(event.matches || []), newMatch];
    setEvent((currentEvent) => currentEvent ? { ...currentEvent, matches: nextMatches } : currentEvent);
    setSelectedPairs(new Set());
    const db = getDb();
    if (db) {
      try {
        await updateEventMatches(db as Firestore, event.pin, nextMatches);
      } catch (error) {
        console.error('Erro ao formar partida:', error);
        setModalConfig({
          title: 'Erro ao formar partida',
          message: 'Não foi possível salvar a partida. Tente novamente.',
          onConfirm: () => setModalConfig(null),
        });
      }
    }
  };

  const handleToggleTeamBracket = async (pair: TournamentPair) => {
    if (!canChangeTeamBracket || isReadOnly) return;
    if (pairHasMatches(pair.id)) {
      setModalConfig({
        title: 'Chave bloqueada',
        message: 'Não é possível trocar a chave deste time porque ele já participa de uma partida.',
        onConfirm: () => setModalConfig(null),
      });
      return;
    }

    const nextBracket: 1 | 2 = (pair.bracket ?? 1) === 1 ? 2 : 1;
    const destBracketCount = categoryPairs.filter(
      (categoryPair) => categoryPair.id !== pair.id && (categoryPair.bracket ?? 1) === nextBracket
    ).length;
    const nextPairs = (event.pairs || []).map((currentPair) =>
      currentPair.id === pair.id
        ? { ...currentPair, bracket: nextBracket, bracketOrder: destBracketCount + 1 }
        : currentPair
    );

    setEvent((currentEvent) => currentEvent ? { ...currentEvent, pairs: nextPairs } : currentEvent);
    const db = getDb();
    if (db) {
      try {
        await updateEvent(db as Firestore, event.pin, { pairs: nextPairs.map(minifyPairForStorage) });
      } catch (error) {
        console.error('Erro ao trocar chave do time:', error);
      }
    }
  };

  const handleUndoPair = async (pairId: string) => {
    if (!canManageEvent) return;
    if (pairHasFinishedMatches(pairId)) {
      setModalConfig({
        title: 'Time bloqueado',
        message: 'Não é permitido desfazer um time que possui partida finalizada no histórico.',
        onConfirm: () => setModalConfig(null),
      });
      return;
    }
    setModalConfig({
      title: 'Desfazer time',
      message: 'Tem certeza que deseja desfazer este time? Confrontos associados serão cancelados.',
      onConfirm: async () => {
        setModalConfig(null);
        const nextPairs = (event.pairs || []).filter((p) => p.id !== pairId);
        const nextMatches = (event.matches || []).filter(
          (m) => m.pair1Id !== pairId && m.pair2Id !== pairId
        );
        setEvent((prev) => ({ ...prev, pairs: nextPairs, matches: nextMatches }));
        const db = getDb();
        if (db) {
          try {
            await updateEvent(db as Firestore, event.pin, {
              pairs: nextPairs.map(minifyPairForStorage),
              matches: nextMatches,
            });
          } catch (err) {
            console.error('Erro ao desfazer time no Firestore:', err);
          }
        }
      },
      onCancel: () => setModalConfig(null),
    });
  };

  // Lançamento e Controle de Placares de Partida
  const handleScoreChange = (matchId: string, player: 'p1' | 'p2', rawVal: string) => {
    if (isReadOnly || !canSubmitScore) return;
    const parsedNum = rawVal.trim() === '' ? null : parseInt(rawVal, 10);
    const val = isNaN(parsedNum as number) ? null : parsedNum;

    const nextMatches = (event.matches || []).map((m) => {
      if (m.id !== matchId) return m;

      const currentScores: MatchSetScore[] = [
        {
          p1: m.scores?.[0]?.p1 !== undefined ? m.scores[0].p1 : null,
          p2: m.scores?.[0]?.p2 !== undefined ? m.scores[0].p2 : null,
        },
      ];

      currentScores[0] = {
        ...currentScores[0],
        [player]: val,
      };

      const s1 = currentScores[0].p1;
      const s2 = currentScores[0].p2;
      const hasAnyScore = s1 !== null || s2 !== null;
      const result = s1 !== null && s2 !== null ? `${s1}/${s2}` : m.result || '';

      return {
        ...m,
        scores: currentScores,
        result,
        status: m.status === 'finished' ? ('finished' as const) : hasAnyScore ? ('live' as const) : ('waiting' as const),
      };
    });

    setEvent((prev) => ({ ...prev, matches: nextMatches }));

    if (saveMatchesTimeoutRef.current) clearTimeout(saveMatchesTimeoutRef.current);
    setMatchScoreSaveStatus(matchId, 'saving');
    saveMatchesTimeoutRef.current = setTimeout(async () => {
      const db = getDb();
      if (!db) { setMatchScoreSaveStatus(matchId, 'error'); return; }
      try {
        await updateEventMatches(db as Firestore, event.pin, nextMatches);
        setMatchScoreSaveStatus(matchId, 'saved');
      } catch (err) {
        console.error('Erro ao atualizar placar no Firestore:', err);
        setMatchScoreSaveStatus(matchId, 'error');
      }
    }, 600);
  };

  // Restaura p1 e p2 de um set atomicamente (undo do tap-to-score)
  // Evita race condition de dois handleScoreChange sequenciais lendo o mesmo snapshot.
  const handleScoreUndoChange = (matchId: string, setIndex: number, p1Val: string, p2Val: string, gameP1 = '0', gameP2 = '0', servingOrderOffset?: number | null) => {
    if (isReadOnly || !canSubmitScore) return;
    const toVal = (raw: string) => {
      const n = parseInt(raw, 10);
      return isNaN(n) ? null : n;
    };
    const nextMatches = (event.matches || []).map((m) => {
      if (m.id !== matchId) return m;

      const resolved = resolveMatchRules(
        event.sportRules,
        m.phase,
        (event.setsCount || event.config?.sets || 1) as 1 | 3 | 5,
        Number(event.gamesPerSet || event.config?.gamesPerSet || 6),
        event.sportId || event.config?.sportType
      );
      const scoreCount = Math.max(resolved.setsCount, m.scores?.length || 0);
      const currentScores: MatchSetScore[] = Array.from({ length: scoreCount }, (_, i) => ({
        ...m.scores?.[i],
        p1: m.scores?.[i]?.p1 !== undefined ? m.scores[i].p1 : null,
        p2: m.scores?.[i]?.p2 !== undefined ? m.scores[i].p2 : null,
        gameP1: m.scores?.[i]?.gameP1 || '0',
        gameP2: m.scores?.[i]?.gameP2 || '0',
      }));
      currentScores[setIndex] = { ...currentScores[setIndex], p1: toVal(p1Val), p2: toVal(p2Val), gameP1, gameP2 };

      const hasAnyScore = currentScores.some((score) => score.p1 !== null || score.p2 !== null || (score.gameP1 && score.gameP1 !== '0') || (score.gameP2 && score.gameP2 !== '0'));
      const result = currentScores.filter((score) => score.p1 !== null && score.p2 !== null).map((score) => `${score.p1}/${score.p2}`).join(' ');

      return {
        ...m,
        scores: currentScores,
        result,
        status: m.status === 'finished' ? ('finished' as const) : m.court || hasAnyScore ? ('live' as const) : ('waiting' as const),
        servingOrderOffset: servingOrderOffset === null ? undefined : servingOrderOffset ?? m.servingOrderOffset,
      };
    });

    setEvent((prev) => ({ ...prev, matches: nextMatches }));

    if (saveMatchesTimeoutRef.current) clearTimeout(saveMatchesTimeoutRef.current);
    setMatchScoreSaveStatus(matchId, 'saving');
    saveMatchesTimeoutRef.current = setTimeout(async () => {
      const db = getDb();
      if (!db) { setMatchScoreSaveStatus(matchId, 'error'); return; }
      try {
        await updateEventMatches(db as Firestore, event.pin, nextMatches);
        setMatchScoreSaveStatus(matchId, 'saved');
      } catch (err) {
        console.error('Erro ao desfazer placar no Firestore:', err);
        setMatchScoreSaveStatus(matchId, 'error');
      }
    }, 600);
  };

  const persistMatchControls = async (nextMatches: TournamentMatch[]) => {
    if (saveMatchesTimeoutRef.current) {
      clearTimeout(saveMatchesTimeoutRef.current);
      saveMatchesTimeoutRef.current = null;
    }
    setEvent((prev) => ({ ...prev, matches: nextMatches }));
    const db = getDb();
    if (!db) return;
    try {
      await updateEventMatches(db as Firestore, event.pin, nextMatches);
    } catch (err) {
      console.error('Erro ao atualizar controles da partida no Firestore:', err);
    }
  };

  const handleMatchServeSettingsChange = (matchId: string, settings: Partial<Pick<TournamentMatch, 'servingOrderOffset' | 'serveOrderP1Reversed' | 'serveOrderP2Reversed'>>) => {
    if (isReadOnly || !canSubmitScore) return;
    const nextMatches = (event.matches || []).map((m) => m.id === matchId ? { ...m, ...settings } : m);
    void persistMatchControls(nextMatches);
  };

  const handleResetMatchScore = (matchId: string) => {
    if (isReadOnly || !canSubmitScore) return;
    const nextMatches = (event.matches || []).map((m) => {
      if (m.id !== matchId) return m;
      const resolved = resolveMatchRules(
        event.sportRules,
        m.phase,
        (event.setsCount || event.config?.sets || 1) as 1 | 3 | 5,
        Number(event.gamesPerSet || event.config?.gamesPerSet || 6),
        event.sportId || event.config?.sportType
      );
      return {
        ...m,
        scores: Array.from({ length: m.scores?.length || resolved.setsCount }, () => ({ p1: 0, p2: 0, gameP1: '0', gameP2: '0' })),
        result: '',
        status: m.court ? 'live' as const : 'waiting' as const,
        startedAt: m.court ? new Date().toISOString() : undefined,
        finishedAt: undefined,
        durationMinutes: undefined,
        winnerPairId: undefined,
        loserPairId: undefined,
        servingOrderOffset: undefined,
        serveOrderP1Reversed: false,
        serveOrderP2Reversed: false,
      };
    });
    void persistMatchControls(nextMatches);
  };

  const handleMatchDateChange = (matchId: string, dateVal: string) => {
    if (isReadOnly || !canSubmitScore) return;
    const nextMatches = (event.matches || []).map((m) =>
      m.id !== matchId ? m : { ...m, matchDate: dateVal || undefined }
    );
    setEvent((prev) => ({ ...prev, matches: nextMatches }));

    if (saveMatchesTimeoutRef.current) clearTimeout(saveMatchesTimeoutRef.current);
    saveMatchesTimeoutRef.current = setTimeout(async () => {
      const db = getDb();
      if (db) {
        try {
          await updateEventMatches(db as Firestore, event.pin, nextMatches);
        } catch (err) {
          console.error('Erro ao salvar data da partida:', err);
        }
      }
    }, 600);
  };

  const handleFinishRankingMatch = async (matchId: string) => {
    if (isReadOnly || !canSubmitScore) return;
    const match = (event.matches || []).find((m) => m.id === matchId);
    if (!match) return;

    if (!match.matchDate) {
      setModalConfig({
        title: 'Data obrigatória',
        message: 'Informe a data da partida antes de finalizar.',
        onConfirm: () => setModalConfig(null),
      });
      return;
    }

    const s1 = match.scores?.[0]?.p1;
    const s2 = match.scores?.[0]?.p2;

    if (s1 === null || s1 === undefined || s2 === null || s2 === undefined) {
      setModalConfig({
        title: 'Placar incompleto',
        message: 'Digite o placar de ambas as equipes antes de finalizar.',
        onConfirm: () => setModalConfig(null),
      });
      return;
    }

    const n1 = Number(s1);
    const n2 = Number(s2);
    if (n1 === n2) {
      setModalConfig({
        title: 'Empate não permitido',
        message: 'O placar não pode terminar empatado.',
        onConfirm: () => setModalConfig(null),
      });
      return;
    }

    const winnerPairId = n1 > n2 ? match.pair1Id : match.pair2Id;
    const loserPairId = n1 > n2 ? match.pair2Id : match.pair1Id;
    const pair1Obj = match.pair1 || (match.pair1Id ? pairsById.get(match.pair1Id) : undefined);
    const pair2Obj = match.pair2 || (match.pair2Id ? pairsById.get(match.pair2Id) : undefined);

    const nextMatches = (event.matches || []).map((m) => {
      if (m.id !== matchId) return m;
      return {
        ...m,
        status: 'finished' as const,
        result: `${n1}/${n2}`,
        winnerPairId,
        loserPairId,
        pair1: pair1Obj ? minifyPairForStorage(pair1Obj) : m.pair1,
        pair2: pair2Obj ? minifyPairForStorage(pair2Obj) : m.pair2,
        finishedAt: new Date().toISOString(),
      };
    });

    setEvent((prev) => ({ ...prev, matches: nextMatches }));
    const db = getDb();
    if (db) {
      try {
        await updateEvent(db as Firestore, event.pin, { matches: nextMatches });
      } catch (err) {
        console.error('Erro ao finalizar partida:', err);
      }
    }
  };

  const handleReopenMatch = async (matchId: string) => {
    if (isReadOnly || !canSubmitScore) return;
    const match = (event.matches || []).find((m) => m.id === matchId);
    if (isRanking && (!match || !isCurrentUserInMatch(match))) return;

    const nextMatches = (event.matches || []).map((m) => {
      if (m.id !== matchId) return m;
      return {
        ...m,
        status: 'live' as const,
        winnerPairId: undefined,
        loserPairId: undefined,
      };
    });

    setEvent((prev) => ({ ...prev, matches: nextMatches }));
    const db = getDb();
    if (db) {
      try {
        await updateEvent(db as Firestore, event.pin, { matches: nextMatches });
      } catch (err) {
        console.error('Erro ao reabrir partida:', err);
      }
    }
  };

  const getMatchRequestDetails = useCallback(
    (match: TournamentMatch) => {
      const pair1 = match.pair1 || (match.pair1Id ? pairsById.get(match.pair1Id) : undefined);
      const pair2 = match.pair2 || (match.pair2Id ? pairsById.get(match.pair2Id) : undefined);
      const team1 = pair1
        ? `${pair1.p1.nickname || pair1.p1.name} & ${pair1.p2.nickname || pair1.p2.name}`
        : match.pair1Label || 'A definir';
      const team2 = pair2
        ? `${pair2.p1.nickname || pair2.p1.name} & ${pair2.p2.nickname || pair2.p2.name}`
        : match.pair2Label || 'A definir';
      const category = (event.categories || []).find((cat) => cat.id === match.categoryId);
      const matchCode = match.matchCode || String(match.matchNumber || 1).padStart(2, '0');
      const result = match.result ? ` | Placar: ${match.result}` : '';

      return {
        categoryLabel: category ? `${category.name} (${category.abbreviation})` : 'Categoria não informada',
        matchLabel: `[${matchCode}] ${team1} x ${team2}${result}`,
      };
    },
    [event.categories, pairsById]
  );

  const openDeleteMatchRequest = (matchId: string) => {
    const match = (event.matches || []).find((m) => m.id === matchId);
    if (!match || match.status !== 'waiting' || !isRanking || !isCurrentUserInMatch(match)) return;

    setModalConfig({
      title: 'Excluir partida',
      message: 'Tem certeza que deseja excluir esta partida? Ela será removida para os dois times e poderá ser formada novamente depois.',
      onCancel: () => setModalConfig(null),
      onConfirm: async () => {
        setModalConfig(null);
        const nextMatches = (event.matches || []).filter((item) => item.id !== matchId);
        setEvent((currentEvent) => ({ ...currentEvent, matches: nextMatches }));

        const db = getDb();
        if (!db) return;
        try {
          await updateEventMatches(db as Firestore, event.pin, nextMatches);
        } catch (error) {
          console.error('Erro ao excluir partida:', error);
          setModalConfig({
            title: 'Erro ao excluir partida',
            message: 'Não foi possível excluir a partida. Tente novamente.',
            variant: 'danger',
            onConfirm: () => setModalConfig(null),
          });
        }
      },
    });
  };

  const closeDeleteMatchRequest = () => {
    if (isSendingDeleteRequest) return;
    setDeleteRequestMatch(null);
    setDeleteRequestReason('');
  };

  const submitDeleteMatchRequest = async () => {
    if (!deleteRequestMatch || isSendingDeleteRequest) return;
    const reason = deleteRequestReason.trim();
    if (reason.length < 5) {
      setModalConfig({
        title: 'Motivo obrigatório',
        message: 'Informe o motivo da solicitação antes de enviar ao administrador.',
        onConfirm: () => setModalConfig(null),
      });
      return;
    }

    const db = getDb();
    if (!db) {
      setModalConfig({
        title: 'Sem conexão',
        message: 'Não foi possível enviar a solicitação agora. Tente novamente em instantes.',
        onConfirm: () => setModalConfig(null),
      });
      return;
    }

    const { categoryLabel, matchLabel } = getMatchRequestDetails(deleteRequestMatch);
    const requesterName = userProfile.nickname || userProfile.name || currentUserEntry?.nickname || currentUserEntry?.name || 'Participante';
    const requesterPin = userProfile.pin || currentUserEntry?.pin || '';
    const requesterEmail = userProfile.email || currentUserEntry?.email || '';

    setIsSendingDeleteRequest(true);
    try {
      await addCommunication(db as Firestore, {
        type: 'message',
        title: 'Solicitação de remoção de partida',
        content: [
          `Evento: ${event.name} (PIN: ${event.pin})`,
          `Categoria: ${categoryLabel}`,
          `Partida: ${matchLabel}`,
          `Solicitante: ${requesterName}${requesterPin ? ` | PIN: ${requesterPin}` : ''}${requesterEmail ? ` | E-mail: ${requesterEmail}` : ''}`,
          `Motivo: ${reason}`,
        ].join('\n'),
        authorId: requesterPin || requesterEmail || 'participant',
        authorName: requesterName,
        createdAt: Date.now(),
        targetUserId: 'admin',
        isPinned: true,
        readBy: [],
        eventPin: event.pin,
        categoryId: deleteRequestMatch.categoryId,
        notificationType: 'match_delete_request',
      });

      setDeleteRequestMatch(null);
      setDeleteRequestReason('');
      setModalConfig({
        title: 'Solicitação enviada',
        message: 'O administrador recebeu seu pedido para avaliar a remoção da partida.',
        variant: 'success',
        onConfirm: () => setModalConfig(null),
      });
    } catch (err) {
      console.error('Erro ao solicitar remoção da partida:', err);
      setModalConfig({
        title: 'Erro ao enviar',
        message: 'Não foi possível enviar a solicitação ao administrador. Tente novamente.',
        variant: 'danger',
        onConfirm: () => setModalConfig(null),
      });
    } finally {
      setIsSendingDeleteRequest(false);
    }
  };

  const handleConfirmExitTournament = () => {
    const entry = currentUserEntry;
    if (!entry || isEventFinished(event)) return;
    const hasReceiptAttachment = hasRegistrationReceiptAttachment(entry);
    const refundPercent = getRegistrationCancellationRefundPercent(event);
    setModalConfig({
      title: hasReceiptAttachment ? 'Solicitar cancelamento?' : 'Excluir inscrição?',
      message: hasReceiptAttachment
        ? `Sua inscrição possui comprovante e não pode ser excluída. Ela será cancelada e os pagamentos confirmados ficarão para reembolso de ${refundPercent}% (${refundPercent === 100 ? 'dentro' : 'fora'} do período de inscrição). Deseja continuar?`
        : `Tem certeza que deseja excluir sua inscrição no evento "${event.name}"?`,
      confirmLabel: hasReceiptAttachment ? 'Solicitar cancelamento' : 'Excluir inscrição',
      variant: 'danger',
      onConfirm: async () => {
        setModalConfig(null);
        const db = getDb();
        if (!db || !event.pin) return;
        try {
          if (hasReceiptAttachment) {
            await saveEventEntry(db as Firestore, event.pin, createRegistrationCancellationRequest(entry, event) as any);
          } else {
            await deleteUserEventRegistration(db as Firestore, entry.email || userProfile.email, event.pin);
            await deleteEventEntry(db as Firestore, event.pin, entry.email || userProfile.email);
          }
          await refreshEntries();
          if (!hasReceiptAttachment) {
            try {
              const stored = JSON.parse(localStorage.getItem('myPlacarRegisteredEvents') || '[]');
              if (Array.isArray(stored)) {
                localStorage.setItem('myPlacarRegisteredEvents', JSON.stringify(stored.filter((r: any) => r.pin?.toUpperCase() !== event.pin.toUpperCase())));
              }
            } catch {}
          }
          setShowMyRegistrationModal(false);
          if (!canManageEvent) onExitTournament();
        } catch (e) {
          console.error('Erro ao sair do evento:', e);
          setModalConfig({
            title: 'Não foi possível concluir',
            message: 'Ocorreu um erro ao processar sua inscrição. Tente novamente.',
            variant: 'danger',
            onConfirm: () => setModalConfig(null),
          });
        }
      },
      onCancel: () => setModalConfig(null),
    });
  };

  // Inscritos ativos na categoria ativa (no lado do atleta, oculta inscrições canceladas/desabilitadas)
  const categoryEntries = useMemo(
    () => getCategoryEntries(entries, activeCategory, { activeOnly: true }),
    [entries, activeCategory]
  );

  const hasCategoryParticipation = categoryEntries.some(
    (entry) =>
      isCurrentUserEntry(entry) &&
      !entry.disabled &&
      entry.paymentStatus !== 'Cancelado'
  );

  // Classificações calculadas para a categoria ativa (Super 8 e Ranking possuem ranking individual por atleta)
  const isIndividualRanking = isIndividualScoreCategory(activeCategory, event);
  const isFixedTeamSuper8Category = isSuper8FixedTeamsCategory(activeCategory, event);

  const standingsData = useMemo(() => {
    if (!activeCategory) return { teamStandings: [], playerStandings: [] };

    const playerStandings = isIndividualRanking
      ? calculateSuper8PlayerStandings(
          categoryEntries,
          categoryMatches,
          resolveIndividualStandingsOptions(activeCategory, event)
        )
      : [];

    const standingsTotalSets = Number(event.setsCount || event.config?.sets || 1);
    let teamStandings: ReturnType<typeof calculateBracketStandings> = [];
    if (categoryPairs.length > 0) {
      const b1Pairs = categoryPairs.filter((p) => (p.bracket ?? 1) === 1);
      const b2Pairs = categoryPairs.filter((p) => p.bracket === 2);
      const b1Matches = categoryMatches.filter((m) => m.phase === 'chave1' || m.phase === 'chave 1');
      const b2Matches = categoryMatches.filter((m) => m.phase === 'chave2' || m.phase === 'chave 2');

      if (isFixedTeamSuper8Category) {
        const relevantMatches = categoryMatches.filter(
          (m) => m.phase === 'fase_grupos' || m.phase?.startsWith('rodada') || m.phase === 'ranking' || !m.phase
        );
        teamStandings = calculateSuper8FixedTeamStandings(
          categoryPairs,
          relevantMatches.length > 0 ? relevantMatches : categoryMatches,
          { drawWinners: resolveCategoryTechnicalTieDrawWinners(activeCategory, event) }
        );
      } else if (b1Matches.length > 0 || b2Matches.length > 0) {
        const s1 = calculateBracketStandings(b1Pairs, b1Matches, standingsTotalSets);
        const s2 = calculateBracketStandings(b2Pairs, b2Matches, standingsTotalSets);
        teamStandings = [...s1, ...s2];
      } else {
        const relevantMatches = categoryMatches.filter(
          (m) => m.phase === 'fase_grupos' || m.phase?.startsWith('rodada') || m.phase === 'ranking' || !m.phase
        );
        teamStandings = calculateBracketStandings(
          categoryPairs,
          relevantMatches.length > 0 ? relevantMatches : categoryMatches,
          standingsTotalSets
        );
      }
    }

    return {
      teamStandings,
      playerStandings,
    };
  }, [
    activeCategory,
    isIndividualRanking,
    isFixedTeamSuper8Category,
    categoryEntries,
    categoryMatches,
    isRanking,
    categoryPairs,
    event.eventType,
    event.scoreTarget,
    event.setsCount,
    event.config?.sets,
    event.technicalTieBreak,
    event.technicalTieDrawWinners,
  ]);

  const teamStandingsMap = useMemo(() => {
    const map = new Map<string, (typeof standingsData.teamStandings)[0]>();
    standingsData.teamStandings.forEach((s) => map.set(s.pair.id, s));
    return map;
  }, [standingsData.teamStandings]);

  const playerStandingsMap = useMemo(() => {
    const map = new Map<string, (typeof standingsData.playerStandings)[0]>();
    standingsData.playerStandings.forEach((s) => {
      const emailKey = (s.entry.email || '').toLowerCase().trim();
      const pinKey = (s.entry.pin || '').toLowerCase().trim();
      if (emailKey) map.set(emailKey, s);
      if (pinKey) map.set(pinKey, s);
      if (s.entry.registrationId) {
        map.set(`reg_${s.entry.registrationId}`, s);
      }
    });
    return map;
  }, [standingsData.playerStandings]);

  const currentCategoryDrawWinners = useMemo(() => {
    return (
      activeCategory?.technicalTieDrawWinners ||
      (activeCategory?.id && event.technicalTieDrawWinners ? event.technicalTieDrawWinners[activeCategory.id] : undefined) ||
      []
    );
  }, [activeCategory, event.technicalTieDrawWinners]);

  const predictorSportId = event.sportId || event.config?.sportType || activeCategory?.sportId || '';
  const predictorGamesPerSet = Number(
    activeCategory?.gamesPerSet || event.gamesPerSet || event.config?.gamesPerSet || (isSuper8 ? 4 : 6)
  );
  const predictorRules = resolveMatchRules(
    event.sportRules,
    undefined,
    (event.setsCount || event.config?.sets || 1) as 1 | 3 | 5,
    predictorGamesPerSet,
    predictorSportId
  );
  const isSevenGamesPredictorFormat = predictorGamesPerSet === 7 || predictorRules.gamesPerSet === 7;
  const predictorStandingsOptions = useMemo<Super8StandingsOptions>(
    () => resolveIndividualStandingsOptions(activeCategory, event),
    [activeCategory, event]
  );
  const canAccessPredictiveEngine = canAccessSuper8PredictiveEngine({
    userEmail: userProfile.email,
    planType: userProfile.planType,
    hasCategoryParticipation,
  });
  const canViewSuper8Predictions = Boolean(
    canAccessPredictiveEngine &&
    isSuper8 &&
    isIndividualRanking &&
    activeCategory
  );
  const showSuper8PredictionPanel = canViewSuper8Predictions;
  const canViewSuper8FixedTeamPredictions = Boolean(
    canAccessPredictiveEngine &&
    isFixedTeamSuper8Category
  );
  const showSuper8FixedTeamPredictionPanel = canViewSuper8FixedTeamPredictions;
  const hasCompatibleSuper8PredictionCategory = useMemo(() => {
    if (!isSuper8) return false;
    const eventPairs = event.pairs || [];
    const eventMatches = event.matches || [];
    const pairsById = Object.fromEntries(buildPairsById(eventPairs));

    return (event.categories || []).some((category) => {
      const sportId = event.sportId || event.config?.sportType || category.sportId || '';
      const gamesPerSet = Number(category.gamesPerSet || event.gamesPerSet || event.config?.gamesPerSet || 4);
      const rules = resolveMatchRules(
        event.sportRules,
        undefined,
        (event.setsCount || event.config?.sets || 1) as 1 | 3 | 5,
        gamesPerSet,
        sportId
      );
      const isSevenGamesFormat = gamesPerSet === 7 || rules.gamesPerSet === 7;
      const categoryMatches = getCategoryMatches(eventMatches, eventPairs, category, {
        includePairCategoryFallback: false,
      });

      if (isIndividualScoreCategory(category, event) && canUseSuper8Predictor(event, category, isSevenGamesFormat)) {
        const categoryEntries = getCategoryEntries(entries, category, { activeOnly: true });
        if (categoryMatches.length === 0 && categoryEntries.length === 8) return true;
        const standingsOptions = resolveIndividualStandingsOptions(category, event);
        return calculateSuper8Prediction({
          entries: categoryEntries,
          matches: categoryMatches,
          pairsById,
          standingsOptions,
          isSevenGamesFormat,
          seedKey: `${event.pin}:${category.id}:premium-banner`,
          runPodiumSimulations: false,
        }).eligible;
      }

      if (!isIndividualScoreCategory(category, event) && canUseSuper8FixedTeamPredictor(event, category, isSevenGamesFormat)) {
        const categoryAllEntries = entries.filter((entry) => entry.categoryIds?.includes(category.id));
        const categoryTeams = getActiveCategoryPairs(eventPairs, category, categoryAllEntries, { includeEntryCategoryFallback: false });
        if (categoryMatches.length === 0 && categoryTeams.length === 8) return true;
        return calculateSuper8FixedTeamPrediction({
          teams: categoryTeams,
          matches: categoryMatches,
          pairsById,
          entries: categoryAllEntries,
          isSevenGamesFormat,
          seedKey: `${event.pin}:${category.id}:premium-banner`,
          runPodiumSimulations: false,
        }).eligible;
      }

      return false;
    });
  }, [event, entries, isSuper8, isRanking]);
  const showPremiumPredictionInterestBanner = Boolean(
    hasCompatibleSuper8PredictionCategory &&
    userProfile.planType !== 'premium' &&
    canViewEventDetails
  );
  const premiumPredictionInterestAuthorId = userProfile.pin || currentUserEntry?.pin || userProfile.email || currentUserEntry?.email || 'participant';

  React.useEffect(() => {
    if (!showPremiumPredictionInterestBanner) {
      setHasSentPremiumPredictionInterest(false);
      setIsCheckingPremiumPredictionInterest(false);
      return;
    }

    const db = getDb();
    if (!db) {
      setIsCheckingPremiumPredictionInterest(false);
      return;
    }

    let cancelled = false;
    setIsCheckingPremiumPredictionInterest(true);
    getDocs(query(collection(db, 'communications'), where('eventPin', '==', event.pin)))
      .then((snapshot) => {
        if (cancelled) return;
        const normalizedAuthorId = premiumPredictionInterestAuthorId.trim().toLowerCase();
        const alreadySent = snapshot.docs.some((item) => {
          const communication = item.data();
          return communication.notificationType === 'premium_super8_interest' &&
            String(communication.authorId || '').trim().toLowerCase() === normalizedAuthorId;
        });
        setHasSentPremiumPredictionInterest(alreadySent);
      })
      .catch((error) => {
        console.warn('Não foi possível verificar o interesse enviado para o Premium:', error);
        if (!cancelled) setHasSentPremiumPredictionInterest(false);
      })
      .finally(() => {
        if (!cancelled) setIsCheckingPremiumPredictionInterest(false);
      });

    return () => {
      cancelled = true;
    };
  }, [showPremiumPredictionInterestBanner, event.pin, premiumPredictionInterestAuthorId]);
  const predictionAccessMessage = userProfile.planType !== 'premium'
    ? 'Este recurso é exclusivo para contas Premium. O app não reconheceu o Premium nesta sessão; atualize seu perfil e tente novamente.'
    : !hasCategoryParticipation
      ? 'Inscreva-se nesta categoria com sua conta Premium para liberar as previsões.'
      : undefined;

  const handleConfirmDrawWinners = useCallback(
    async (winners: string[]) => {
      if (!activeCategory || !event) return;
      const updatedCategories = (event.categories || []).map((cat) =>
        cat.id === activeCategory.id ? { ...cat, technicalTieDrawWinners: winners } : cat
      );
      const updatedWinnersMap = {
        ...(event.technicalTieDrawWinners || {}),
        [activeCategory.id]: winners,
      };
      setEvent((prev) =>
        !prev
          ? prev
          : {
              ...prev,
              categories: updatedCategories,
              technicalTieDrawWinners: updatedWinnersMap,
            }
      );
      const db = getDb();
      if (db && event.pin) {
        try {
          await updateEvent(db as Firestore, event.pin, {
            categories: updatedCategories,
            technicalTieDrawWinners: updatedWinnersMap,
          } as any);
        } catch (e) {
          console.error('Erro ao atualizar sorteio de desempate técnico:', e);
        }
      }
    },
    [activeCategory, event, setEvent]
  );

  const sortedCategoryEntries = useMemo(() => {
    let entries = isIndividualRanking
      ? [...categoryEntries].sort((a, b) => {
          const aKey = (a.email || a.pin || '').toLowerCase().trim();
          const bKey = (b.email || b.pin || '').toLowerCase().trim();
          const aStanding = playerStandingsMap.get(aKey) || (a.registrationId ? playerStandingsMap.get(`reg_${a.registrationId}`) : undefined);
          const bStanding = playerStandingsMap.get(bKey) || (b.registrationId ? playerStandingsMap.get(`reg_${b.registrationId}`) : undefined);
          if (aStanding?.rank !== undefined && bStanding?.rank !== undefined && aStanding.rank !== bStanding.rank) {
            return aStanding.rank - bStanding.rank;
          }
          return (a.name || '').localeCompare(b.name || '');
        })
      : categoryEntries;

    if (!canManageEvent) {
      // Current user always appears first on the player-facing side
      const currentIdx = entries.findIndex((e) => isCurrentUserEntry(e));
      if (currentIdx > 0) {
        const copy = [...entries];
        const [current] = copy.splice(currentIdx, 1);
        copy.unshift(current);
        entries = copy;
      }
    }

    return entries;
  }, [categoryEntries, isIndividualRanking, playerStandingsMap, canManageEvent, isCurrentUserEntry]);

  const visibleCategoryEntries = useMemo(
    () => filterEntriesByParticipantSearch(sortedCategoryEntries, participantSearch),
    [sortedCategoryEntries, participantSearch]
  );

  const selectedPairObj = useMemo(() => {
    if (selectedPairs.size !== 1) return null;
    const selectedId = Array.from(selectedPairs)[0];
    return categoryPairs.find((p) => p.id === selectedId) || null;
  }, [selectedPairs, categoryPairs]);

  const hiddenPairsDetails = useMemo(() => {
    if (!selectedPairObj) return { total: 0, sharedPlayers: 0, limitReached: 0 };
    let sharedPlayers = 0;
    let limitReached = 0;
    for (const p of categoryPairs) {
      if (p.id === selectedPairObj.id) continue;
      const shares = pairsSharePlayer(selectedPairObj, p);
      const reachedLimit = pairReachedRankingMatchLimit(p.id);
      if (shares) sharedPlayers++;
      else if (reachedLimit) limitReached++;
    }
    return {
      total: sharedPlayers + limitReached,
      sharedPlayers,
      limitReached,
    };
  }, [selectedPairObj, categoryPairs, pairReachedRankingMatchLimit]);

  const filteredCategoryPairs = useMemo(() => {
    if (selectedPairs.size === 0) return categoryPairs;
    if (selectedPairs.size === 1 && selectedPairObj) {
      const eligibleOpponents = categoryPairs.filter(
        (p) =>
          p.id !== selectedPairObj.id &&
          !pairsSharePlayer(selectedPairObj, p) &&
          !pairReachedRankingMatchLimit(p.id)
      );
      return [selectedPairObj, ...eligibleOpponents];
    }
    const selectedList = categoryPairs.filter((p) => selectedPairs.has(p.id));
    const others = categoryPairs.filter(
      (p) => !selectedPairs.has(p.id) && !pairReachedRankingMatchLimit(p.id)
    );
    return [...selectedList, ...others];
  }, [selectedPairs, selectedPairObj, categoryPairs, pairReachedRankingMatchLimit]);

  const visibleCategoryPairs = useMemo(() => {
    const searched = filterPairsBySearch(filteredCategoryPairs, teamSearch);
    if (teamStandingsMap.size > 0) {
      return [...searched].sort((a, b) => {
        const stA = teamStandingsMap.get(a.id);
        const stB = teamStandingsMap.get(b.id);
        const rankA = stA?.rank ?? 9999;
        const rankB = stB?.rank ?? 9999;
        if (rankA !== rankB) return rankA - rankB;
        const winsA = stA?.wins ?? 0;
        const winsB = stB?.wins ?? 0;
        if (winsA !== winsB) return winsB - winsA;
        return (a.teamNumber || 0) - (b.teamNumber || 0);
      });
    }
    return searched;
  }, [filteredCategoryPairs, teamSearch, teamStandingsMap]);

  const filteredCategoryMatches = useMemo(
    () => filterMatchesBySearch(categoryMatches, matchSearch, pairsById),
    [categoryMatches, matchSearch, pairsById]
  );

  const liveCategoryMatches = useMemo(() => {
    return filteredCategoryMatches
      .filter((m) => m.status === 'live' && Boolean(m.court?.trim()))
      .sort((a, b) => {
        const courtA = a.court || '';
        const courtB = b.court || '';
        if (courtA && courtB) return courtA.localeCompare(courtB, undefined, { numeric: true });
        if (courtA) return -1;
        if (courtB) return 1;
        return (a.matchNumber || 0) - (b.matchNumber || 0);
      });
  }, [filteredCategoryMatches]);

  const waitingCategoryMatches = useMemo(() => {
    return filteredCategoryMatches
      .filter((m) => m.status === 'waiting' || (m.status === 'live' && !m.court?.trim()))
      .sort((a, b) => {
        const qA = orderedQueue.findIndex((item) => item.match.id === a.id);
        const qB = orderedQueue.findIndex((item) => item.match.id === b.id);
        if (qA !== -1 && qB !== -1) return qA - qB;
        if (qA !== -1) return -1;
        if (qB !== -1) return 1;
        return (a.matchNumber || 0) - (b.matchNumber || 0);
      });
  }, [filteredCategoryMatches, orderedQueue]);

  const finishedCategoryMatches = useMemo(() => {
    return filteredCategoryMatches
      .filter((m) => m.status === 'finished')
      .sort((a, b) => {
        const timeA = a.finishedAt
          ? new Date(a.finishedAt).getTime()
          : a.startedAt
          ? new Date(a.startedAt).getTime()
          : 0;
        const timeB = b.finishedAt
          ? new Date(b.finishedAt).getTime()
          : b.startedAt
          ? new Date(b.startedAt).getTime()
          : 0;
        if (timeA !== timeB && timeA > 0 && timeB > 0) {
          return timeB - timeA; // Mais recente primeiro
        }
        const dateA = a.matchDate || '';
        const dateB = b.matchDate || '';
        if (dateA !== dateB) return dateB.localeCompare(dateA);
        return (b.matchNumber || 0) - (a.matchNumber || 0);
      });
  }, [filteredCategoryMatches]);

  const visibleCategoryMatches = useMemo(
    () => sortMatchesByDateDesc(filteredCategoryMatches),
    [filteredCategoryMatches]
  );

  const canAthleteFormTeam = canFormTeamFromEntries;
  const canSubmitSelectedTeam = selectedEntries.size === 2 && canFormTeamFromEntries;

  const allCatFinished = categoryMatches.length > 0 && categoryMatches.every((m) => m.status === 'finished');
  const b1CatMatches = categoryMatches.filter((m) => m.phase === 'chave1' || m.phase === 'chave 1');
  const b2CatMatches = categoryMatches.filter((m) => m.phase === 'chave2' || m.phase === 'chave 2');
  const b1CatFinished = b1CatMatches.length > 0 && b1CatMatches.every((m) => m.status === 'finished');
  const b2CatFinished = b2CatMatches.length > 0 && b2CatMatches.every((m) => m.status === 'finished');
  const finalMatch = categoryMatches.find((m) => m.phase === 'final');
  const thirdMatch = categoryMatches.find((m) => m.phase === '3lugar');
  const isCurrentPlayerCancelled = Boolean(
    currentUserEntry?.disabled || currentUserEntry?.paymentStatus === 'Cancelado'
  );
  const lockParticipantMatchControls = isChaveEvent || isSuper8 || isSuper8Duplas || (!canManageEvent && isCurrentPlayerCancelled);
  const raffle = event.raffle;
  const rafflePrizeById = new Map((raffle?.prizes || []).map((prize) => [prize.id, prize]));
  const completedRaffleDraws = (raffle?.draws || []).filter((draw) => {
    if (draw.status !== 'confirmed') return false;
    const prize = rafflePrizeById.get(draw.prizeId);
    const timestampParts = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit',
    }).formatToParts(new Date(draw.drawnAt));
    const timestampDate = `${timestampParts.find((part) => part.type === 'year')?.value || ''}-${timestampParts.find((part) => part.type === 'month')?.value || ''}-${timestampParts.find((part) => part.type === 'day')?.value || ''}`;
    const drawDate = draw.drawDate || prize?.drawDate || event.tournamentStartDate || timestampDate;
    if (!Object.keys(raffle?.groupStates || {}).length) return raffle?.status === 'completed';
    return raffle?.groupStates?.[drawDate]?.status === 'completed';
  });

  return (
    <div className="flex flex-col h-screen bg-gray-50 overflow-hidden animate-in fade-in duration-300 font-sans">
      {/* Header Fixo */}
      <header className="px-6 py-4 flex items-center bg-white border-b border-gray-100 sticky top-0 z-40 min-h-[72px]">
        <button onClick={onBack} className="p-2 -ml-2 text-black active:scale-90 cursor-pointer">
          <ArrowLeft size={24} />
        </button>
        <div className="flex-1 flex items-center justify-center gap-2">
          <Trophy size={22} className="text-amber-500 stroke-[2.5]" />
          <h1 className="text-lg font-black text-black tracking-tight truncate max-w-[220px]">
            {event.name}
          </h1>
        </div>
        <div className="flex items-center gap-2">
          {(() => {
            const detailStatus = getOnboardingStatus('event-detail');
            const detailStatusStyle =
              detailStatus === 'completed'
                ? 'text-emerald-700 bg-emerald-50 border-emerald-300 font-black'
                : detailStatus === 'partial'
                ? 'text-sky-600 bg-sky-50 border-sky-200 font-extrabold'
                : 'text-amber-500 bg-amber-50/90 border-amber-200 font-bold';
            return (
              <button
                type="button"
                onClick={replayTour}
                className={`p-1 rounded-full text-xs w-7 h-7 flex items-center justify-center shrink-0 border transition-all active:scale-90 hover:scale-110 shadow-xs cursor-pointer ${detailStatusStyle}`}
                title="Ajuda e tour do painel do torneio"
                aria-label="Ajuda e tour do painel do torneio"
              >
                ?
              </button>
            );
          })()}
          {onOpenCommunications ? (
            <button
              type="button"
              onClick={onOpenCommunications}
              className="w-10 h-10 rounded-full bg-slate-100 border border-slate-200 flex items-center justify-center text-slate-500 hover:text-slate-700 active:scale-95 transition-all relative cursor-pointer"
              title="Comunicados e avisos"
            >
              <Bell size={20} />
              {unreadCount > 0 && (
                <span className="absolute -top-1 -right-1 w-5 h-5 bg-red-500 text-white rounded-full flex items-center justify-center text-[10px] font-black border-2 border-white animate-pulse">
                  {unreadCount}
                </span>
              )}
            </button>
          ) : (
            <div className="w-10" />
          )}
        </div>
      </header>

      {/* Conteúdo com Scroll */}
      <div className="flex-1 overflow-y-auto no-scrollbar pb-32">
        {/* Banner do Torneio */}
        {event.bannerUrl && (
          <div className="w-full h-48 relative overflow-hidden">
            <img src={event.bannerUrl} className="w-full h-full object-cover" alt="Capa do evento" />
            <div className="absolute inset-0 bg-gradient-to-t from-black/60 via-transparent to-transparent" />
            <div className="absolute bottom-6 left-6 right-6">
              <h2 className="text-white font-black text-2xl tracking-tight leading-tight">{event.name}</h2>
              <p className="text-amber-400 font-bold text-xs mt-1">
                Evento oficial • PIN: {event.pin}
              </p>
            </div>
          </div>
        )}

        <div className="p-5 flex flex-col gap-6">
          {/* Alerta de Leitura */}
          {isReadOnly && (
            <div className="p-4 bg-amber-50 border border-amber-200 rounded-2xl flex items-center gap-3 text-amber-800 text-xs font-bold shadow-xs">
              <AlertCircle size={18} className="shrink-0 text-amber-600" />
              <span>
                Evento inativo (modo somente leitura). Alterações são permitidas apenas pelo organizador.
              </span>
            </div>
          )}

          {/* Bloco de Inscrição do Usuário */}
          {isParticipant && currentUserEntry ? (
            (() => {
              const isCancelled = Boolean(resolvedCurrentEntryPayment?.isCancelled);
              const isConfirmed = Boolean(resolvedCurrentEntryPayment?.isConfirmed);
              const isWaitingConfirmation = Boolean(
                !isConfirmed &&
                !isCancelled &&
                (resolvedCurrentEntryPayment?.hasAwaitingReview ||
                  currentUserEntry.paymentStatus === 'Aguardando Confirmação')
              );
              const isTournamentActive = isTournamentPeriodActive(event);
              const todayStr = getTodayDateStr();
              const hasFinishedToday = entryHasFinishedMatchOnDate(currentUserEntry, event.matches, pairsById, todayStr);
              const isCheckedIn = isEntryCheckedInToday(currentUserEntry, event.matches, pairsById, todayStr);

              return (
                <div id="event-detail-registration-card" className="bg-white p-4 rounded-3xl border border-slate-100 shadow-sm flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                  <div>
                    <div className="flex items-center gap-2">
                      <p className="text-xs font-black text-slate-800">Minha inscrição no evento</p>
                      <span className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-black ${
                        isCancelled
                          ? 'bg-red-100 text-red-700 border border-red-200'
                          : isConfirmed
                          ? 'bg-emerald-100 text-emerald-700 border border-emerald-200'
                          : isWaitingConfirmation
                          ? 'bg-amber-100 text-amber-800 border border-amber-200'
                          : 'bg-amber-100 text-amber-700 border border-amber-200'
                      }`}>
                        {currentUserEntry.disabled && currentUserEntry.paymentStatus !== 'Cancelado'
                          ? 'Inscrição desativada'
                          : isCancelled
                          ? 'Inscrição cancelada'
                          : isConfirmed
                          ? 'Inscrição ativa'
                          : isWaitingConfirmation
                          ? 'Pendente de confirmação'
                          : 'Pendente de pagamento'}
                      </span>
                    </div>
                    <p className="text-[11px] font-bold text-slate-400 mt-0.5">
                      {currentUserEntry.nickname || currentUserEntry.name}
                    </p>
                    {isWaitingConfirmation && !isCancelled && !isConfirmed && (
                      <p className="text-[11px] font-bold text-amber-700 mt-1">
                        Comprovante anexado · Aguardando validação do organizador
                      </p>
                    )}
                    {canPayCurrentEntry && !isCancelled && !isWaitingConfirmation && (
                      <p className="text-[11px] font-black text-amber-600 mt-1">
                        Pendente: R$ {currentEntryPendingAmount.toFixed(2)}
                      </p>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    {/* Check-in no período do torneio para participante com inscrição válida */}
                    {isConfirmed && (
                      <CheckInStatusButton
                        athleteName={currentUserEntry.nickname || currentUserEntry.name}
                        checked={isCheckedIn}
                        loading={isCheckingIn}
                        disabled={!isTournamentActive || isCancelled || isEventFinishedStatus || (isCheckedIn && hasFinishedToday)}
                        onClick={() => void handleParticipantCheckIn()}
                      />
                    )}
                    {canPayCurrentEntry && !isCancelled && (
                      <button
                        type="button"
                        onClick={handleStartMercadoPagoPayment}
                        disabled={isStartingPayment}
                        className="px-4 py-2 bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-60 rounded-xl text-xs font-black transition-all active:scale-95 cursor-pointer inline-flex items-center justify-center gap-2"
                      >
                        {isStartingPayment ? <RotateCw size={15} className="animate-spin" /> : <CreditCard size={15} />}
                        Pagar inscrição
                      </button>
                    )}
                    {currentUserEntry.disabled && currentUserEntry.paymentStatus !== 'Cancelado' && !isEventFinishedStatus && (
                      <button
                        type="button"
                        onClick={handleQuickReactivate}
                        className="px-4 py-2 bg-emerald-500 hover:bg-emerald-600 text-white rounded-xl text-xs font-black transition-all active:scale-95 cursor-pointer shadow-sm flex items-center gap-1.5"
                      >
                        <CheckCircle2 size={15} />
                        Reativar Inscrição
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setShowMyRegistrationModal(true)}
                      className="px-4 py-2 bg-emerald-50 text-emerald-700 hover:bg-emerald-100 border border-emerald-200 rounded-xl text-xs font-black transition-all active:scale-95 cursor-pointer"
                    >
                      Gerenciar Inscrição
                    </button>
                  </div>
                </div>
              );
            })()
          ) : (
            (() => {
              const period = getRegistrationPeriodStatus(event);
              const vacancyStatus = hasAvailableVacanciesForAthlete(event, userProfile?.gender, entries, userProfile?.email, userProfile?.pin);
              if (period.isOpen && !vacancyStatus.hasVacancies) {
                return (
                  <div className="bg-rose-50/70 p-4 rounded-3xl border border-rose-200/80 shadow-sm flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                    <div>
                      <p className="text-xs font-black text-rose-950">Inscrição no torneio</p>
                      <p className="text-[11px] font-bold text-rose-700/80">
                        Vagas esgotadas para as categorias compatíveis com seu perfil.
                      </p>
                      <p className="text-[11px] font-bold text-slate-500 mt-0.5">
                        {period.message}
                      </p>
                    </div>
                    <span className="text-[10px] font-black tracking-wider px-3 py-1.5 rounded-xl bg-rose-100 text-rose-700 border border-rose-200 shrink-0 self-start sm:self-center">
                      Vagas esgotadas
                    </span>
                  </div>
                );
              }
              if (period.isOpen) {
                return (
                  <div className="bg-white p-4 rounded-3xl border border-emerald-200/80 shadow-sm flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                    <div>
                      <p className="text-xs font-black text-slate-800">Inscrição no torneio</p>
                      <p className="text-[11px] font-bold text-slate-400">
                        Você ainda não está inscrito neste evento.
                      </p>
                      <p className="text-[11px] font-bold text-emerald-600 mt-0.5">
                        ⚡ {period.message}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setShowMyRegistrationModal(true)}
                      className="px-5 py-2.5 bg-emerald-500 hover:bg-emerald-600 active:scale-95 text-white rounded-xl text-xs font-black transition-all cursor-pointer shadow-sm flex items-center justify-center gap-1.5"
                    >
                      <CheckCircle2 size={15} />
                      Inscrever-se no evento
                    </button>
                  </div>
                );
              }
              return (
                <div className="bg-slate-50 p-4 rounded-3xl border border-slate-200/80 flex items-center justify-between">
                  <div>
                    <p className="text-xs font-black text-slate-700">Inscrições</p>
                    <p className="text-[11px] font-bold text-slate-400">
                      {period.message}
                    </p>
                  </div>
                  <span className="text-[10px] font-black tracking-wider px-2.5 py-1 rounded-lg bg-slate-200 text-slate-600">
                    {period.status === 'not_started' ? 'Em breve' : 'Encerradas'}
                  </span>
                </div>
              );
            })()
          )}

          {/* Apoiadores do evento */}
          {!!event.sponsors?.length && (
            <section className="rounded-2xl border border-violet-100 bg-violet-50/70 px-4 py-3 shadow-sm">
              <div className="mb-1.5 flex flex-wrap items-center gap-2">
                <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-violet-100 text-violet-700">
                  <Handshake size={15} />
                </span>
                <h3 className="text-sm font-black text-violet-950">Apoiadores do evento</h3>
                <span className="rounded-full border border-violet-200 bg-white/80 px-2.5 py-1 text-[10px] font-black text-violet-700">
                  {event.sponsors.length} {event.sponsors.length === 1 ? 'patrocinador' : 'patrocinadores'}
                </span>
              </div>
              <p className="mb-2.5 pl-9 text-[11px] font-semibold text-violet-700/80">
                Toque para abrir o Instagram · Deslize para ver todos <span aria-hidden="true">→</span>
              </p>
              <div className="flex gap-2 overflow-x-auto no-scrollbar pb-1">
                {event.sponsors.map((sponsor) => {
                  const instagramValue = sponsor.instagram?.trim() || '';
                  const instagramUrl = instagramValue
                    ? (/^https?:\/\//i.test(instagramValue)
                      ? instagramValue
                      : `https://www.instagram.com/${instagramValue.replace(/^@/, '')}/`)
                    : '';
                  const content = (
                    <>
                      <span className="flex h-8 w-8 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-violet-100 bg-white text-[10px] font-black text-slate-400">
                        {sponsor.logoUrl
                          ? <img src={sponsor.logoUrl} alt="" className="h-full w-full object-contain" />
                          : sponsor.name.slice(0, 1).toUpperCase()}
                      </span>
                      <span className="max-w-36 truncate text-[11px] font-bold text-slate-700">{sponsor.name}</span>
                      {instagramUrl && <Instagram size={13} className="shrink-0 text-pink-500" />}
                    </>
                  );

                  return instagramUrl ? (
                    <a
                      key={sponsor.id}
                      href={instagramUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      onClick={() => void trackSponsorInstagramClick(event.pin, sponsor.id, {
                        email: userProfile.email,
                      })}
                      aria-label={`Abrir Instagram de ${sponsor.name}`}
                      className="inline-flex h-10 shrink-0 items-center gap-2 rounded-xl border border-violet-100 bg-white/90 px-2.5 transition-colors hover:border-pink-200 hover:bg-pink-50"
                    >
                      {content}
                    </a>
                  ) : (
                    <div key={sponsor.id} className="inline-flex h-10 shrink-0 items-center gap-2 rounded-xl border border-violet-100 bg-white/90 px-2.5">
                      {content}
                    </div>
                  );
                })}
              </div>
            </section>
          )}

          {/* Regulamento do Evento (fora do bloco de convite) */}
          {isAthleteCourtBoardOpen && (
            <CourtQueuePanel
              event={event}
              adminPin={userProfile.pin}
              isReadOnly
              compact
              initialBoardOpen
              boardCloseLabel="Fechar"
              onCloseCourtBoard={() => setIsAthleteCourtBoardOpen(false)}
            />
          )}
          {event.regulationUrl && (
            <div className="flex gap-2">
              {(event.matches || []).some((match) => match.status === 'live' && Boolean(match.court?.trim())) && (
                <button
                  type="button"
                  onClick={() => setIsAthleteCourtBoardOpen(true)}
                  className="shrink-0 rounded-2xl bg-[#0f172a] px-3 py-3 text-white shadow-sm transition-all hover:bg-slate-800 active:scale-[0.99]"
                  aria-label="Abrir painel para TV"
                  title="Painel para TV"
                >
                  <span className="flex items-center justify-center gap-1.5 text-xs font-black"><Radio size={15} />Painel para TV</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => openPdfOrUrl(event.regulationUrl!, event.regulationFileName || 'regulamento.pdf')}
                className="min-w-0 flex-1 bg-amber-500 hover:bg-amber-600 active:scale-[0.99] text-white py-3 px-4 rounded-2xl font-black text-xs sm:text-sm flex items-center justify-center gap-2 shadow-sm transition-all cursor-pointer"
              >
                <Eye size={18} /> Ver regulamento
              </button>
            </div>
          )}

          {/* Ações e Compartilhamento (QR Code / WhatsApp) - Bloco colapsável */}
          <div id="event-detail-actions-card" className="bg-[#0f172a] rounded-[2rem] shadow-xl border border-white/10 overflow-hidden transition-all">
            <button
              type="button"
              onClick={() => setIsInviteOpen((prev) => !prev)}
              className="w-full flex items-center justify-between p-4 sm:p-5 text-left cursor-pointer hover:bg-white/[0.04] transition-colors"
              aria-expanded={isInviteOpen}
            >
              <div className="flex items-center gap-3">
                <div className="w-9 h-9 rounded-xl bg-white/10 flex items-center justify-center text-sky-400 shrink-0 border border-white/10">
                  <Share2 size={18} />
                </div>
                <div>
                  <h3 className="text-sm font-black text-white leading-tight">Convide seus amigos</h3>
                  <p className="text-[11px] font-bold text-slate-400 leading-tight mt-0.5">
                    {isInviteOpen ? 'Oculte o QR Code e links' : 'Toque para ver QR Code e links'}
                  </p>
                </div>
              </div>
              <div className="w-8 h-8 rounded-lg bg-white/10 border border-white/15 flex items-center justify-center text-slate-300 shrink-0">
                <ChevronDown
                  size={18}
                  className={`transition-transform duration-200 ${isInviteOpen ? 'rotate-180' : ''}`}
                />
              </div>
            </button>

            {isInviteOpen && (
              <div className="px-5 pb-5 pt-1 flex flex-col items-center gap-4 border-t border-white/10">
                <div className="bg-white p-3 rounded-2xl shadow-xl w-36 h-36 sm:w-40 sm:h-40 flex items-center justify-center shrink-0 border-4 border-sky-500/20 mt-2">
                  <img src={qrCodeUrl} alt="Convite evento" className="w-full h-full object-contain" />
                </div>
                <p className="text-[11px] font-bold text-slate-400 text-center leading-tight max-w-xs">
                  Compartilhe o convite para que seus parceiros se inscrevam no evento com facilidade.
                </p>
                <div className="grid grid-cols-2 gap-2 w-full">
                  <button
                    onClick={() => {
                      const text = `Participe do evento ${event.name} comigo no MyPlacar! Link: ${inviteLink}`;
                      globalThis.open(`https://wa.me/?text=${encodeURIComponent(text)}`, '_blank');
                    }}
                    className="bg-[#25D366] hover:bg-[#20ba59] text-white py-3 px-3 rounded-xl font-black text-xs flex items-center justify-center gap-2 shadow active:scale-95 transition-all cursor-pointer"
                  >
                    <Share2 size={16} /> WhatsApp
                  </button>
                  <button
                    onClick={async () => {
                      const ok = await copyToClipboard(inviteLink);
                      setModalConfig({
                        title: ok ? 'Link copiado' : 'Aviso',
                        message: ok ? 'Link de convite copiado para a área de transferência.' : inviteLink,
                        onConfirm: () => setModalConfig(null),
                      });
                    }}
                    className="bg-white/10 hover:bg-white/15 text-white py-3 px-3 rounded-xl font-black text-xs flex items-center justify-center gap-2 border border-white/20 active:scale-95 transition-all cursor-pointer"
                  >
                    <Copy size={16} /> Copiar link
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Seção de Categorias, Inscritos, Times e Jogos - Exclusiva para inscrições ativas */}
          {canViewEventDetails ? (
            <div className="space-y-4">

            {/* ─── MEU HISTÓRICO (sempre visível para participantes inscritos) ─── */}
            {activeUserEntry && (
              <div id="event-detail-history-card" className="bg-white rounded-2xl border border-slate-100 shadow-sm overflow-hidden">
                {/* Cabeçalho colapsável */}
                <button
                  type="button"
                  onClick={() => setMyHistoryOpen((v) => !v)}
                  className="w-full flex items-center justify-between px-4 py-3 gap-2 cursor-pointer"
                >
                  <div className="flex items-center gap-2">
                    <History size={16} className="text-indigo-500 shrink-0" />
                    <span className="text-sm font-black text-slate-800">Minhas partidas</span>
                    <span className="text-[10px] font-bold text-slate-400 bg-slate-100 px-2 py-0.5 rounded-full">
                      {myHistoryMatches.length} {myHistoryMatches.length === 1 ? 'partida' : 'partidas'}
                    </span>
                  </div>
                  <ChevronDown
                    size={18}
                    className={`text-slate-400 transition-transform duration-200 shrink-0 ${myHistoryOpen ? 'rotate-180' : ''}`}
                  />
                </button>

                {/* Conteúdo colapsável */}
                {myHistoryOpen && (
                  <div className="border-t border-slate-100 px-4 py-3">
                    {myHistoryMatches.length > 0 ? (
                      <ParticipantMatchHistory
                        entry={activeUserEntry}
                        matches={event.matches || []}
                        categories={event.categories}
                        pairsById={pairsMap}
                        allPairs={event.pairs}
                        orderedQueue={orderedQueue}
                        defaultExpanded
                      />
                    ) : (
                      <p className="text-xs font-bold text-slate-400 text-center py-2">
                        Nenhuma partida disputada ainda neste evento.
                      </p>
                    )}
                  </div>
                )}
              </div>
            )}

            {activeUserEntry && completedRaffleDraws.length > 0 && (
              <section className="overflow-hidden rounded-2xl border border-amber-100 bg-white shadow-sm" aria-labelledby="event-raffle-history-title">
                <button type="button" onClick={() => setRaffleHistoryOpen((open) => !open)} aria-expanded={raffleHistoryOpen} aria-controls="event-raffle-history-content" className="flex w-full items-center justify-between gap-2 px-4 py-3 text-left">
                  <span className="flex items-center gap-2"><Gift size={16} className="shrink-0 text-amber-500" /><span id="event-raffle-history-title" className="text-sm font-black text-slate-800">Histórico de sorteios</span></span>
                  <ChevronDown size={18} className={`shrink-0 text-slate-400 transition-transform duration-200 ${raffleHistoryOpen ? 'rotate-180' : ''}`} />
                </button>
                {raffleHistoryOpen && <div id="event-raffle-history-content" className="space-y-2 border-t border-slate-100 p-3">
                  {[...completedRaffleDraws].sort((a, b) => a.drawnAt - b.drawnAt).map((draw) => {
                    const prizeImage = rafflePrizeById.get(draw.prizeId)?.imageUrl;
                    return <div key={draw.id} className="flex items-center gap-3 rounded-xl border border-slate-100 bg-white p-3">
                      {prizeImage
                        ? <img src={prizeImage} alt="" className="h-11 w-11 shrink-0 rounded-lg border border-slate-100 bg-slate-50 object-cover" />
                        : <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg bg-amber-50 text-amber-500"><Gift size={18} /></span>}
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-xs font-black text-slate-800">{draw.prizeName}</p>
                        <p className="truncate text-xs font-bold text-slate-700">{draw.winnerName}</p>
                        <p className="text-[10px] font-bold text-slate-400">{new Date(draw.drawnAt).toLocaleString('pt-BR')}</p>
                      </div>
                      <span className="shrink-0 rounded-full bg-emerald-100 px-2 py-1 text-[10px] font-black text-emerald-700">Confirmado</span>
                    </div>;
                  })}
                </div>}
              </section>
            )}

            {showPremiumPredictionInterestBanner && (
              <button
                type="button"
                disabled={hasSentPremiumPredictionInterest || isCheckingPremiumPredictionInterest}
                onClick={() => {
                  if (hasSentPremiumPredictionInterest || isCheckingPremiumPredictionInterest) return;
                  const requesterName = userProfile.nickname || userProfile.name || currentUserEntry?.nickname || currentUserEntry?.name || 'Participante';
                  const requesterPin = userProfile.pin || currentUserEntry?.pin || '';
                  const requesterEmail = userProfile.email || currentUserEntry?.email || '';
                  setModalConfig({
                    title: 'Previsões do Super 8 no Premium',
                    message: 'Ao confirmar, você enviará ao administrador seu interesse em receber mais informações sobre a conta Premium e as previsões rodada a rodada. As previsões são estimativas calculadas com base nas partidas finalizadas e podem não refletir os resultados reais.',
                    confirmLabel: 'Enviar interesse',
                    cancelLabel: 'Agora não',
                    onCancel: () => setModalConfig(null),
                    onConfirm: async () => {
                      setModalConfig(null);
                      const db = getDb();
                      if (!db) {
                        setModalConfig({
                          title: 'Sem conexão',
                          message: 'Não foi possível enviar seu interesse agora. Tente novamente em instantes.',
                          variant: 'danger',
                          onConfirm: () => setModalConfig(null),
                        });
                        return;
                      }

                      try {
                        await addCommunication(db as Firestore, {
                          type: 'support',
                          title: 'Interesse em previsões Premium do Super 8',
                          content: [
                            `Evento: ${event.name} (PIN: ${event.pin})`,
                            `Atleta: ${requesterName}${requesterPin ? ` | PIN: ${requesterPin}` : ''}${requesterEmail ? ` | E-mail: ${requesterEmail}` : ''}`,
                            'O atleta deseja receber mais informações sobre a conta Premium e as previsões de pódio rodada a rodada.',
                            'O atleta foi informado de que as previsões são estimativas baseadas nas partidas finalizadas.',
                          ].join('\n'),
                          authorId: premiumPredictionInterestAuthorId,
                          authorName: requesterName,
                          createdAt: Date.now(),
                          targetUserId: 'admin',
                          isPinned: true,
                          readBy: [],
                          eventPin: event.pin,
                          notificationType: 'premium_super8_interest',
                        });
                        setHasSentPremiumPredictionInterest(true);
                        setModalConfig({
                          title: 'Interesse enviado',
                          message: 'O administrador recebeu seu interesse e poderá entrar em contato com mais informações.',
                          variant: 'success',
                          onConfirm: () => setModalConfig(null),
                        });
                      } catch (error) {
                        console.error('Erro ao enviar interesse nas previsões Premium:', error);
                        setModalConfig({
                          title: 'Erro ao enviar',
                          message: 'Não foi possível enviar seu interesse. Tente novamente.',
                          variant: 'danger',
                          onConfirm: () => setModalConfig(null),
                        });
                      }
                    },
                  });
                }}
                aria-disabled={hasSentPremiumPredictionInterest || isCheckingPremiumPredictionInterest}
                className={`w-full rounded-3xl border px-4 py-4 text-left shadow-sm transition-colors ${
                  hasSentPremiumPredictionInterest
                    ? 'cursor-default border-emerald-200 bg-emerald-50'
                    : 'border-amber-200 bg-amber-50 hover:bg-amber-100 disabled:cursor-wait disabled:opacity-80'
                }`}
              >
                <span className={`flex items-center gap-2 ${hasSentPremiumPredictionInterest ? 'text-emerald-700' : 'text-amber-700'}`}>
                  {hasSentPremiumPredictionInterest
                    ? <CheckCircle2 size={17} className="shrink-0" />
                    : <Sparkles size={17} className="shrink-0" />}
                  <span className="text-sm font-black">Previsões do Super 8 · Premium</span>
                </span>
                <span className="mt-2 block text-xs font-medium leading-relaxed text-slate-600">
                  {hasSentPremiumPredictionInterest
                    ? 'Seu interesse já foi registrado. O administrador poderá entrar em contato com mais informações.'
                    : 'Na conta Premium você poderá acompanhar as previsões de pódio de cada participante rodada a rodada. Clique aqui e saiba mais.'}
                </span>
              </button>
            )}

            <div className="flex items-center justify-between px-1">
              <div className="flex items-center gap-2 text-emerald-600 font-black">
                <Trophy size={18} />
                <h3 className="text-sm font-black text-black tracking-tight">
                  {isRanking ? 'Categorias do Ranking' : 'Categorias'}
                </h3>
              </div>
            </div>

            {userCategories.length === 0 ? (
              <div className="py-10 text-center text-gray-400 font-bold text-xs bg-white rounded-3xl border border-dashed">
                Nenhuma categoria vinculada ou disponível no momento.
              </div>
            ) : (
              <div className="space-y-4">
                {/* Abas Seletoras de Categoria */}
                <div id="event-detail-categories-selector" className="grid grid-cols-2 gap-2">
                  {userCategories.map((cat) => {
                    const isSelected = activeCategory?.id === cat.id;
                    const statusInfo = getCategoryStatus(event.matches || [], event.pairs || [], cat);
                    return (
                      <CategorySelectorCard
                        key={cat.id}
                        category={cat}
                        statusInfo={statusInfo}
                        isSelected={isSelected}
                        onClick={() => {
                          setUserSelectedCategoryId(cat.id);
                          setSelectedEntries(new Set());
                          setSelectedPairs(new Set());
                          if (userCategoryView !== 'matches') {
                            hasManualCategoryViewRef.current = false;
                            setUserCategoryView(getDefaultCategoryClassificationView(event, cat));
                          }
                        }}
                      />
                    );
                  })}
                </div>

                {/* Sub-Abas da Categoria Ativa: Inscritos | Times | Partidas */}
                {activeCategory && (
                  <div className="bg-white rounded-3xl border border-slate-100 shadow-sm p-4 space-y-4">
                    <div className="pb-3 border-b border-slate-100 flex flex-col items-start gap-3">
                      <div>
                        <h3 className="text-base font-black text-slate-800">
                          {userCategoryView === 'entries' ? 'Inscritos' : userCategoryView === 'teams' ? 'Times' : 'Partidas'} ({activeCategory.name})
                        </h3>
                        <p className="text-xs text-slate-400 font-bold mt-0.5">
                          {userCategoryView === 'entries' && isIndividualRanking
                            ? 'Classificação individual e estatísticas dos atletas.'
                            : userCategoryView === 'entries'
                            ? `${sortedCategoryEntries.length} ${sortedCategoryEntries.length === 1 ? 'inscrito' : 'inscritos'} nesta categoria.`
                            : userCategoryView === 'teams' && isFixedTeamSuper8Category
                            ? 'Super 8 com duplas fixas. Os times são inscritos com parceiro fixo e jogam todos contra todos.'
                            : userCategoryView === 'teams'
                            ? `${categoryPairs.length} ${categoryPairs.length === 1 ? 'time formado' : 'times formados'} nesta categoria.`
                            : `${categoryMatches.length} ${categoryMatches.length === 1 ? 'partida configurada' : 'partidas configuradas'} nesta categoria.`}
                        </p>
                      </div>
                    </div>

                    {canFormTeamFromEntries && userCategoryView === 'entries' && selectedEntries.size > 0 && (
                      <header className="fixed inset-x-0 top-0 z-[60] flex min-h-[76px] items-center justify-between gap-3 bg-sky-600 px-5 py-3 text-white shadow-lg animate-in slide-in-from-top duration-200">
                        <div className="flex min-w-0 items-center gap-3">
                          <button
                            type="button"
                            onClick={() => setSelectedEntries(new Set())}
                            className="shrink-0 p-1 text-white hover:text-sky-100"
                            title="Limpar seleção"
                          >
                            <X size={21} />
                          </button>
                          <span className="truncate text-sm font-black">
                            {selectedEntries.size} {selectedEntries.size === 1 ? 'Selecionado' : 'Selecionados'}
                          </span>
                        </div>
                        {selectedEntries.size === 2 ? (
                          <button
                            type="button"
                            onClick={handleFormTeam}
                            disabled={!canSubmitSelectedTeam}
                            className="flex shrink-0 items-center gap-2 rounded-xl bg-emerald-500 px-3.5 py-2.5 text-xs font-black text-white shadow-sm transition-colors hover:bg-emerald-600 disabled:cursor-not-allowed disabled:bg-slate-400"
                            title="Formar time com os dois atletas selecionados"
                          >
                            <Users size={15} />
                            <span>Formar time</span>
                          </button>
                        ) : (
                          <span className="shrink-0 rounded-xl bg-sky-700/60 px-3 py-2 text-xs font-bold text-sky-100">
                            Selecione +1
                          </span>
                        )}
                      </header>
                    )}

                    {canFormMatchFromTeams && userCategoryView === 'teams' && selectedPairs.size > 0 && (
                      <header className="fixed inset-x-0 top-0 z-[60] flex min-h-[76px] items-center justify-between gap-3 bg-sky-600 px-5 py-3 text-white shadow-lg animate-in slide-in-from-top duration-200">
                        <div className="flex min-w-0 items-center gap-3">
                          <button
                            type="button"
                            onClick={() => setSelectedPairs(new Set())}
                            className="shrink-0 p-1 text-white hover:text-sky-100"
                            title="Limpar seleção"
                          >
                            <X size={21} />
                          </button>
                          <span className="truncate text-sm font-black">
                            {selectedPairs.size} {selectedPairs.size === 1 ? 'time selecionado' : 'times selecionados'}
                          </span>
                        </div>
                        {selectedPairs.size === 2 ? (() => {
                          const pairIds = Array.from(selectedPairs);
                          const p1 = (event.pairs || []).find((p) => p.id === pairIds[0]);
                          const p2 = (event.pairs || []).find((p) => p.id === pairIds[1]);
                          const hasDuplicate = Boolean(p1 && p2 && pairsSharePlayer(p1, p2));

                          if (hasDuplicate) {
                            return (
                              <span
                                className="flex shrink-0 items-center gap-2 rounded-xl bg-amber-500 px-3.5 py-2.5 text-xs font-black text-white shadow-sm"
                                title="Não é possível formar uma partida com o mesmo jogador nos dois times"
                              >
                                <AlertTriangle size={15} />
                                <span>Jogador repetido</span>
                              </span>
                            );
                          }

                          return (
                            <button
                              type="button"
                              onClick={handleFormMatch}
                              className="flex shrink-0 items-center gap-2 rounded-xl bg-emerald-500 px-3.5 py-2.5 text-xs font-black text-white shadow-sm transition-colors hover:bg-emerald-600"
                            >
                              <Trophy size={15} />
                              <span>Formar partida</span>
                            </button>
                          );
                        })() : (
                          <span className="shrink-0 rounded-xl bg-sky-700/60 px-3 py-2 text-xs font-bold text-sky-100">
                            Selecione +1
                          </span>
                        )}
                      </header>
                    )}

                    <div className="flex items-center justify-between pb-1">
                      <div id="event-detail-subtabs-container" className="flex items-center gap-1 bg-slate-100 p-1 rounded-2xl">
                        <button
                          id="event-detail-subtab-entries"
                          type="button"
                          onClick={() => {
                            hasManualCategoryViewRef.current = true;
                            setUserCategoryView('entries');
                          }}
                          className={`px-3 py-1.5 rounded-xl text-xs font-black transition-all cursor-pointer ${
                            userCategoryView === 'entries'
                              ? 'bg-white text-slate-900 shadow-xs'
                              : 'text-slate-500 hover:text-slate-900'
                          }`}
                        >
                          Inscritos ({categoryEntries.length})
                        </button>
                        <button
                          id="event-detail-subtab-teams"
                          type="button"
                          onClick={() => {
                            hasManualCategoryViewRef.current = true;
                            setUserCategoryView('teams');
                          }}
                          className={`px-3 py-1.5 rounded-xl text-xs font-black transition-all cursor-pointer ${
                            userCategoryView === 'teams'
                              ? 'bg-white text-slate-900 shadow-xs'
                              : 'text-slate-500 hover:text-slate-900'
                          }`}
                        >
                          Times ({categoryPairs.length})
                        </button>
                        <button
                          id="event-detail-subtab-matches"
                          type="button"
                          onClick={() => {
                            hasManualCategoryViewRef.current = true;
                            setUserCategoryView('matches');
                          }}
                          className={`px-3 py-1.5 rounded-xl text-xs font-black transition-all cursor-pointer ${
                            userCategoryView === 'matches'
                              ? 'bg-white text-slate-900 shadow-xs'
                              : 'text-slate-500 hover:text-slate-900'
                          }`}
                        >
                          Partidas ({categoryMatches.length})
                        </button>
                      </div>

                      </div>

                    {userCategoryView === 'entries' && (() => {
                      const hasQuery = participantSearch.trim().length > 0;
                      const hasResults = visibleCategoryEntries.length > 0;
                      const searchStyles = getSearchInputStyles({
                        query: participantSearch,
                        resultCount: visibleCategoryEntries.length,
                      });
                      const wrapperBorder = !hasQuery
                        ? 'border-blue-200 bg-blue-50/40'
                        : hasResults
                          ? 'border-emerald-400 bg-emerald-50/40'
                          : 'border-rose-400 bg-rose-50/40';
                      return (
                        <div className={`rounded-2xl border-2 p-2.5 transition-all shadow-sm ${wrapperBorder}`}>
                          <div className="relative w-full">
                            <Search size={15} className={`absolute left-3.5 top-1/2 -translate-y-1/2 transition-colors ${searchStyles.iconClasses}`} />
                            <input
                              type="search"
                              value={participantSearch}
                              onChange={(e) => setParticipantSearch(e.target.value)}
                              placeholder="Pesquisar participante por nome..."
                              className={`w-full h-11 pl-9 pr-8 border-2 rounded-xl font-bold text-sm outline-none transition-all ${searchStyles.inputClasses}`}
                            />
                            {participantSearch && (
                              <button
                                type="button"
                                onClick={() => setParticipantSearch('')}
                                className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-600 rounded-lg cursor-pointer transition-colors"
                                title="Limpar pesquisa"
                              >
                                <X size={14} />
                              </button>
                            )}
                          </div>
                          {hasQuery && (
                            <p className={`mt-1.5 px-1 text-[11px] font-bold ${hasResults ? 'text-emerald-700' : 'text-rose-600'}`}>
                              {hasResults
                                ? `${visibleCategoryEntries.length} ${visibleCategoryEntries.length === 1 ? 'resultado encontrado' : 'resultados encontrados'}`
                                : `Nenhum resultado para "${participantSearch}"`}
                            </p>
                          )}
                        </div>
                      );
                    })()}

                    {userCategoryView === 'teams' && (() => {
                      const hasQuery = teamSearch.trim().length > 0;
                      const hasResults = visibleCategoryPairs.length > 0;
                      const searchStyles = getSearchInputStyles({
                        query: teamSearch,
                        resultCount: visibleCategoryPairs.length,
                      });
                      const wrapperBorder = !hasQuery
                        ? 'border-blue-200 bg-blue-50/40'
                        : hasResults
                          ? 'border-emerald-400 bg-emerald-50/40'
                          : 'border-rose-400 bg-rose-50/40';
                      return (
                        <div className={`rounded-2xl border-2 p-2.5 transition-all shadow-sm ${wrapperBorder}`}>
                          <div className="relative w-full">
                            <Search size={15} className={`absolute left-3.5 top-1/2 -translate-y-1/2 transition-colors ${searchStyles.iconClasses}`} />
                            <input
                              type="search"
                              value={teamSearch}
                              onChange={(e) => setTeamSearch(e.target.value)}
                              placeholder="Pesquisar time por nome..."
                              className={`w-full h-11 pl-9 pr-8 border-2 rounded-xl font-bold text-sm outline-none transition-all ${searchStyles.inputClasses}`}
                            />
                            {teamSearch && (
                              <button
                                type="button"
                                onClick={() => setTeamSearch('')}
                                className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-600 rounded-lg cursor-pointer transition-colors"
                                title="Limpar pesquisa"
                              >
                                <X size={14} />
                              </button>
                            )}
                          </div>
                          {hasQuery && (
                            <p className={`mt-1.5 px-1 text-[11px] font-bold ${hasResults ? 'text-emerald-700' : 'text-rose-600'}`}>
                              {hasResults
                                ? `${visibleCategoryPairs.length} ${visibleCategoryPairs.length === 1 ? 'resultado encontrado' : 'resultados encontrados'}`
                                : `Nenhum resultado para "${teamSearch}"`}
                            </p>
                          )}
                        </div>
                      );
                    })()}

                    {userCategoryView === 'matches' && (() => {
                      const hasQuery = matchSearch.trim().length > 0;
                      const hasResults = visibleCategoryMatches.length > 0;
                      const searchStyles = getSearchInputStyles({
                        query: matchSearch,
                        resultCount: visibleCategoryMatches.length,
                      });
                      const wrapperBorder = !hasQuery
                        ? 'border-blue-200 bg-blue-50/40'
                        : hasResults
                          ? 'border-emerald-400 bg-emerald-50/40'
                          : 'border-rose-400 bg-rose-50/40';
                      return (
                        <div className={`rounded-2xl border-2 p-2.5 transition-all shadow-sm ${wrapperBorder}`}>
                          <div className="relative w-full">
                            <Search size={15} className={`absolute left-3.5 top-1/2 -translate-y-1/2 transition-colors ${searchStyles.iconClasses}`} />
                            <input
                              type="search"
                              value={matchSearch}
                              onChange={(e) => setMatchSearch(e.target.value)}
                              placeholder="Pesquisar partida por nome..."
                              className={`w-full h-11 pl-9 pr-8 border-2 rounded-xl font-bold text-sm outline-none transition-all ${searchStyles.inputClasses}`}
                            />
                            {matchSearch && (
                              <button
                                type="button"
                                onClick={() => setMatchSearch('')}
                                className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-600 rounded-lg cursor-pointer transition-colors"
                                title="Limpar pesquisa"
                              >
                                <X size={14} />
                              </button>
                            )}
                          </div>
                          {hasQuery && (
                            <p className={`mt-1.5 px-1 text-[11px] font-bold ${hasResults ? 'text-emerald-700' : 'text-rose-600'}`}>
                              {hasResults
                                ? `${visibleCategoryMatches.length} ${visibleCategoryMatches.length === 1 ? 'resultado encontrado' : 'resultados encontrados'}`
                                : `Nenhum resultado para "${matchSearch}"`}
                            </p>
                          )}
                        </div>
                      );
                    })()}

                    {/* Botão Nova inscrição: visível apenas dentro do período de inscrição + inscrição simplificada + allowUserPartnerRegistration + usuário inscrito (ou admin) */}
                    {userCategoryView === 'entries' &&
                      isSimplifiedRegistrationEvent(event) &&
                      getRegistrationPeriodStatus(event).isOpen &&
                      (event.allowUserPartnerRegistration === true || canManageEvent) &&
                      (hasActiveRegistration || canManageEvent) && (
                      <div className="flex justify-center">
                        <button
                          type="button"
                          onClick={() => setShowPartnerRegistrationModal(true)}
                          className="px-8 py-2.5 bg-emerald-500 hover:bg-emerald-600 active:scale-95 text-white rounded-full text-xs font-black transition-all cursor-pointer shadow-sm text-center flex items-center justify-center"
                        >
                          Nova inscrição
                        </button>
                      </div>
                    )}

                    {/* ABA: INSCRITOS */}
                    {userCategoryView === 'entries' && (
                      <div className="space-y-2">
                        {isIndividualRanking && (
                          <div className="flex items-center justify-between gap-2 px-3.5 py-2 bg-slate-50 border border-slate-100 rounded-2xl">
                            <span className="text-[10px] font-black text-emerald-600 bg-emerald-50 border border-emerald-200/60 px-2.5 py-1 rounded-lg">
                              Classificação {isRanking ? 'Ranking' : isSuper8Duplas ? 'Super 8 Duplas' : 'Super 8'}
                            </span>
                          </div>
                        )}

                        {isRanking && sortedCategoryEntries.length > 0 && (
                          <div className="px-3.5 py-2 bg-emerald-50 border border-emerald-100 rounded-2xl flex items-center gap-2">
                            <Sparkles size={13} className="text-emerald-600 shrink-0" />
                            <span className="text-[11px] font-black text-emerald-700">
                              Disponíveis para formar novos times ({sortedCategoryEntries.length})
                            </span>
                          </div>
                        )}

                        {isRanking && (
                          <RankingHelpIllustrativeCard
                            type="entries"
                            defaultExpanded={sortedCategoryEntries.length < 2}
                          />
                        )}

                        {showSuper8PredictionPanel && activeCategory && (
                          <Super8PredictionPanel
                            event={event}
                            category={activeCategory}
                            entries={categoryEntries}
                            matches={categoryMatches}
                            pairsById={pairsMap}
                            standings={standingsData.playerStandings}
                            standingsOptions={predictorStandingsOptions}
                            isSevenGamesFormat={isSevenGamesPredictorFormat}
                            enabled={canViewSuper8Predictions}
                            accessMessage={predictionAccessMessage}
                            premiumAthleteEmail={userProfile.planType === 'premium' ? userProfile.email : undefined}
                            premiumAthletePin={userProfile.planType === 'premium' ? userProfile.pin : undefined}
                          />
                        )}

                        {visibleCategoryEntries.length === 0 ? (
                          <div className="py-8 text-center text-slate-400 font-bold text-xs">
                            {participantSearch.trim() ? 'Nenhum participante encontrado.' : 'Nenhum inscrito nesta categoria ainda.'}
                          </div>
                        ) : (
                          visibleCategoryEntries.map((entry, entryIndex) => {
                            const isCurrentUser = isCurrentUserEntry(entry);
                            const standingKey = (entry.email || entry.pin || '').toLowerCase().trim();
                            const standing = isIndividualRanking
                              ? playerStandingsMap.get(standingKey) || (entry.registrationId ? playerStandingsMap.get(`reg_${entry.registrationId}`) : null)
                              : null;
                            const pair = isRanking ? null : categoryPairs.find(
                              (p) =>
                                (p.p1.email && entry.email && p.p1.email.toLowerCase().trim() === entry.email.toLowerCase().trim()) ||
                                (p.p2.email && entry.email && p.p2.email.toLowerCase().trim() === entry.email.toLowerCase().trim()) ||
                                (p.p1.pin && entry.pin && p.p1.pin.toUpperCase().trim() === entry.pin.toUpperCase().trim()) ||
                                (p.p2.pin && entry.pin && p.p2.pin.toUpperCase().trim() === entry.pin.toUpperCase().trim())
                            );
                            const athleteEntryPair = findEntryPair(entry);
                            const canAthleteSelectEntry = canAthleteFormTeam && (isRanking || !athleteEntryPair) &&
                              !entry.disabled && entry.paymentStatus !== 'Cancelado';

                            const isSimplified = isSimplifiedEntry(entry, event);
                            // Only allow editing if the entry is UNBOUND — still has a temp/simp email or PIN.
                            // Once confirmed via modal (real email + real PIN), the edit button must not appear.
                            const isUnboundSimplified = isSimplified && (
                              (entry.email?.toLowerCase().includes('@simplificada.local')) ||
                              (entry.pin?.toUpperCase().startsWith('TEMP')) ||
                              (entry.pin?.toUpperCase().startsWith('SIMP'))
                            );
                            const canUserEditSimplified = (hasActiveRegistration || isParticipant || canManageEvent) && isUnboundSimplified && !isCurrentUser && (!isEventFinishedStatus || canManageEvent);

                            return (
                              <ParticipantRow
                                key={`${entry.registrationId || entry.email || entry.pin}-${entryIndex}`}
                                entry={entry}
                                category={activeCategory}
                                isCurrentUser={isCurrentUser}
                                isSimplified={isUnboundSimplified}
                                pair={pair}
                                standing={standing}
                                isIndividualRanking={isIndividualRanking}
                                isRanking={isRanking}
                                isSuper8={(isSuper8 || isSuper8Duplas) && isIndividualRanking}
                                isSelected={selectedEntries.has(entry.email || entry.pin)}
                                isExpanded={expandedRankingEntryKey === standingKey}
                                canSelect={canAthleteSelectEntry}
                                hasCategoryMatches={categoryMatches.length > 0}
                                matches={categoryMatches}
                                pairsById={pairsMap}
                                allPairs={categoryPairs}
                                orderedQueue={orderedQueue}
                                onToggleSelect={toggleEntrySelection}
                                onToggleExpanded={standing
                                  ? () => setExpandedRankingEntryKey((current) => current === standingKey ? null : standingKey)
                                  : undefined}
                                onEdit={canUserEditSimplified ? (targetEntry) => {
                                  // Armazena email e PIN originais antes de qualquer draft save
                                  simplifiedEntryOriginRef.current = {
                                    email: (targetEntry.email || '').toLowerCase().trim(),
                                    pin: (targetEntry.pin || '').toUpperCase().trim(),
                                  };
                                  setEditingSimplifiedEntry(targetEntry);
                                } : undefined}
                              />
                            );
                          })
                        )}
                      </div>
                    )}

                    {/* ABA: TIMES */}
                    {userCategoryView === 'teams' && (
                      <div className="space-y-3">
                        {showSuper8FixedTeamPredictionPanel && activeCategory && (
                          <Super8FixedTeamsPredictionPanel
                            event={event}
                            category={activeCategory}
                            teams={getActiveCategoryPairs(event.pairs || [], activeCategory, entries, { includeEntryCategoryFallback: false })}
                            matches={categoryMatches}
                            pairsById={pairsMap}
                            entries={entries.filter((entry) => entry.categoryIds?.includes(activeCategory.id))}
                            standings={standingsData.teamStandings}
                            isSevenGamesFormat={isSevenGamesPredictorFormat}
                            enabled={canViewSuper8FixedTeamPredictions}
                            accessMessage={predictionAccessMessage}
                            premiumAthleteEmail={userProfile.planType === 'premium' ? userProfile.email : undefined}
                            premiumAthletePin={userProfile.planType === 'premium' ? userProfile.pin : undefined}
                          />
                        )}
                        {isRanking && (
                          <RankingHelpIllustrativeCard
                            type="teams"
                            defaultExpanded={categoryPairs.length < 2}
                          />
                        )}

                        {hiddenPairsDetails.total > 0 && selectedPairObj && (
                          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 px-4 py-3 bg-amber-50 border border-amber-200/80 rounded-2xl text-amber-800 text-xs font-bold animate-in fade-in">
                            <div className="flex items-start gap-2 min-w-0 flex-1">
                              <Users size={16} className="text-amber-600 shrink-0 mt-0.5" />
                              <p className="leading-snug text-xs font-bold text-amber-900">
                                Mostrando apenas adversários disponíveis para{' '}
                                <span className="font-black text-amber-950">
                                  {selectedPairObj.teamCode || selectedPairObj.p1.nickname || selectedPairObj.p1.name || 'Time selecionado'}
                                </span>{' '}
                                <span className="text-amber-700 font-semibold block sm:inline">
                                  ({hiddenPairsDetails.total} {hiddenPairsDetails.total === 1 ? 'time indisponível ocultado' : 'times indisponíveis ocultados'})
                                </span>
                              </p>
                            </div>
                            <button
                              type="button"
                              onClick={() => setSelectedPairs(new Set())}
                              className="self-end sm:self-auto shrink-0 text-amber-700 hover:text-amber-950 underline text-[11px] font-black cursor-pointer ml-6 sm:ml-0"
                            >
                              Limpar seleção
                            </button>
                          </div>
                        )}

                        {categoryPairs.length === 0 ? (
                          <div className="py-8 text-center text-slate-400 font-bold text-xs">
                            Nenhum time formado nesta categoria ainda.
                          </div>
                        ) : visibleCategoryPairs.length === 0 ? (
                          <div className="py-8 text-center text-slate-400 font-bold text-xs">
                            Nenhum time encontrado.
                          </div>
                        ) : (
                          visibleCategoryPairs.map((pair, idx) => {
                            const standing = teamStandingsMap.get(pair.id);
                            const isPairChaveFinished = (b1CatMatches.length > 0 || b2CatMatches.length > 0)
                              ? ((pair.bracket ?? 1) === 2 ? b2CatFinished : b1CatFinished)
                              : allCatFinished;
                            return (
                              <TeamCard
                                key={pair.id}
                                pair={pair}
                                category={activeCategory}
                                standing={standing}
                                isChaveFinished={isPairChaveFinished}
                                hasCategoryMatches={categoryMatches.length > 0}
                                categoryMatches={categoryMatches}
                                pairsById={pairsById}
                                allCategoryFinished={allCatFinished}
                                finalMatch={finalMatch}
                                thirdMatch={thirdMatch}
                                index={idx}
                                isRanking={isRanking}
                                isSuper8={isSuper8}
                                isSelected={selectedPairs.has(pair.id)}
                                canSelect={canFormMatchFromTeams && (selectedPairs.has(pair.id) || !pairReachedRankingMatchLimit(pair.id))}
                                onToggleSelect={togglePairSelection}
                                canManage={canManageEvent}
                                canChangeBracket={canChangeTeamBracket && !pairHasMatches(pair.id)}
                                onToggleBracket={handleToggleTeamBracket}
                                onUndoPair={pairHasFinishedMatches(pair.id) ? undefined : handleUndoPair}
                              />
                            );
                          })
                        )}
                      </div>
                    )}

                    {/* ABA: PARTIDAS */}
                    {userCategoryView === 'matches' && (
                      <div className="space-y-4">
                        {isRanking && (
                          <RankingHelpIllustrativeCard
                            type="matches"
                            defaultExpanded={categoryMatches.length === 0}
                          />
                        )}

                        {categoryMatches.length === 0 ? (
                          <div className="py-8 text-center text-slate-400 font-bold text-xs">
                            Nenhuma partida programada para esta categoria.
                          </div>
                        ) : filteredCategoryMatches.length === 0 ? (
                          <div className="py-8 text-center text-slate-400 font-bold text-xs">
                            Nenhuma partida encontrada.
                          </div>
                        ) : (
                          (() => {
                            const isSearching = matchSearch.trim().length > 0;
                            const renderMatchCard = (match: TournamentMatch, idx: number) => {
                              const isWaitingForCourt = match.status === 'waiting' || (match.status === 'live' && !match.court?.trim());
                              const queuePos =
                                isWaitingForCourt
                                  ? orderedQueue.findIndex((item) => item.match.id === match.id) + 1
                                  : 0;
                              const live = liveScores[match.id];
                              const pair1 = match.pair1 ?? (match.pair1Id ? pairsById.get(match.pair1Id) : undefined);
                              const pair2 = match.pair2 ?? (match.pair2Id ? pairsById.get(match.pair2Id) : undefined);
                              const isCurrentUserMatchParticipant = isCurrentUserInMatch(match);
                              const canUseRankingMatchActions =
                                isRanking && canSubmitScore && isCurrentUserMatchParticipant && !isCurrentPlayerCancelled;

                              const sportId = event.sportId || event.config?.sportType || activeCategory.sportId;
                              const rules = resolveMatchRules(
                                event.sportRules,
                                match.phase,
                                (event.setsCount || event.config?.sets || 1) as 1 | 3 | 5,
                                Number(activeCategory.gamesPerSet || event.gamesPerSet || event.config?.gamesPerSet || (isSuper8 ? 4 : 6)),
                                sportId
                              );
                              const isTotalGamesSet = sportId === 'beach-tennis' && rules.gamesPerSet === 7;

                              const canAthleteScoreInActiveCategory = canManageEvent || isJudge || isHelper || hasActiveCategoryParticipation;

                              return (
                                <MatchCard
                                  key={match.id}
                                  match={match}
                                  colorIndex={idx}
                                  pairsById={pairsById}
                                  variant="detailed"
                                  isRanking={isRanking}
                                  totalSets={rules.setsCount}
                                  gamesPerSet={rules.gamesPerSet}
                                  isTotalGamesSet={isTotalGamesSet}
                                  sportId={sportId}
                                  sportRules={event.sportRules}
                                  onOpenWatchMode={match.status === 'live' && match.court && pair1 && pair2 && onOpenTournamentWatchMode
                                    ? () => onOpenTournamentWatchMode(match, pair1, pair2, event)
                                    : undefined}
                                  tieBreak={rules.tieBreak}
                                  tieBreakAt={rules.tieBreakAt}
                                  liveScore={
                                    live
                                      ? {
                                          p1Score: live.p1Score ?? 0,
                                          p2Score: live.p2Score ?? 0,
                                        }
                                      : undefined
                                  }
                                  queuePosition={queuePos}
                                  estimatedWaitMinutes={isWaitingForCourt ? orderedQueue.find((item) => item.match.id === match.id)?.estimatedWaitMinutes : undefined}
                                  scoreSaveStatus={matchScoreSaveStatusById[match.id] || 'saved'}
                                  canSubmitScore={
                                    lockParticipantMatchControls || !canAthleteScoreInActiveCategory
                                      ? false
                                      : event.allowUserScoreEntry === true
                                      ? canSubmitScore
                                      : false
                                  }
                                  canManage={
                                    lockParticipantMatchControls
                                      ? false
                                      : event.allowUserScoreEntry === true
                                      ? canUseRankingMatchActions
                                      : false
                                  }
                                  isReadOnly={isReadOnly}
                                  allCategoryFinished={allCatFinished}
                                  onScoreChange={lockParticipantMatchControls ? undefined : handleScoreChange}
                                  onUndoScore={lockParticipantMatchControls ? undefined : handleScoreUndoChange}
                                  onServeSettingsChange={lockParticipantMatchControls ? undefined : handleMatchServeSettingsChange}
                                  onResetMatch={lockParticipantMatchControls ? undefined : handleResetMatchScore}
                                  onMatchDateChange={lockParticipantMatchControls ? undefined : handleMatchDateChange}
                                  onFinishMatch={lockParticipantMatchControls ? undefined : handleFinishRankingMatch}
                                  onReopenMatch={
                                    lockParticipantMatchControls || !canUseRankingMatchActions
                                      ? undefined
                                      : handleReopenMatch
                                  }
                                  onDeleteMatch={
                                    lockParticipantMatchControls ||
                                    !canUseRankingMatchActions ||
                                    match.status !== 'waiting'
                                      ? undefined
                                      : openDeleteMatchRequest
                                  }
                                  onStartLiveMatch={(m, p1, p2) => {
                                    if (!canManageEvent && isCurrentPlayerCancelled) {
                                      setModalConfig({
                                        title: 'Inscrição cancelada',
                                        message: 'Sua inscrição está cancelada. Você não pode participar de partidas.',
                                        onConfirm: () => setModalConfig(null),
                                      });
                                      return;
                                    }
                                    onStartTournamentMatch(m, p1, p2, event);
                                  }}
                                />
                              );
                            };

                            return (
                              <div className="space-y-6">
                                {/* 1. Bloco: Ao vivo */}
                                {(liveCategoryMatches.length > 0 || !isSearching) && (
                                  <div className="space-y-3">
                                    <div className="flex items-center justify-between px-1">
                                      <div className="flex items-center gap-2">
                                        <span className="flex h-2.5 w-2.5 relative">
                                          <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-rose-400 opacity-75"></span>
                                          <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-rose-500"></span>
                                        </span>
                                        <h4 className="text-xs font-black tracking-wide text-rose-700">Ao vivo</h4>
                                        <span className="px-2 py-0.5 rounded-full text-[11px] font-black bg-rose-100 text-rose-700 border border-rose-200">
                                          {liveCategoryMatches.length}
                                        </span>
                                      </div>
                                    </div>

                                    {liveCategoryMatches.length === 0 ? (
                                      <div className="text-xs text-slate-400 font-bold bg-white/70 border border-dashed border-slate-200 rounded-2xl p-4 text-center">
                                        Nenhuma partida em andamento no momento.
                                      </div>
                                    ) : (
                                      <div className="space-y-2.5">
                                        {liveCategoryMatches.map((match, idx) => renderMatchCard(match, idx))}
                                      </div>
                                    )}
                                  </div>
                                )}

                                {/* 2. Bloco: Aguardando */}
                                {(waitingCategoryMatches.length > 0 || !isSearching) && (
                                  <div className="space-y-3">
                                    <div className="flex items-center justify-between px-1">
                                      <div className="flex items-center gap-2">
                                        <Clock size={14} className="text-amber-500" />
                                        <h4 className="text-xs font-black tracking-wide text-amber-800">Aguardando</h4>
                                        <span className="px-2 py-0.5 rounded-full text-[11px] font-black bg-amber-100 text-amber-800 border border-amber-200">
                                          {waitingCategoryMatches.length}
                                        </span>
                                      </div>
                                    </div>

                                    {waitingCategoryMatches.length === 0 ? (
                                      <div className="text-xs text-slate-400 font-bold bg-white/70 border border-dashed border-slate-200 rounded-2xl p-4 text-center">
                                        Nenhuma partida aguardando na fila.
                                      </div>
                                    ) : (
                                      <div className="space-y-2.5">
                                        {waitingCategoryMatches.map((match, idx) => renderMatchCard(match, idx))}
                                      </div>
                                    )}
                                  </div>
                                )}

                                {/* 3. Bloco: Finalizadas */}
                                {(finishedCategoryMatches.length > 0 || !isSearching) && (
                                  <div className="space-y-3">
                                    <div className="flex items-center justify-between px-1">
                                      <div className="flex items-center gap-2">
                                        <CheckCircle2 size={14} className="text-emerald-600" />
                                        <h4 className="text-xs font-black tracking-wide text-emerald-800">Finalizadas</h4>
                                        <span className="px-2 py-0.5 rounded-full text-[11px] font-black bg-emerald-100 text-emerald-800 border border-emerald-200">
                                          {finishedCategoryMatches.length}
                                        </span>
                                      </div>
                                      {finishedCategoryMatches.length > 0 && (
                                        <button
                                          type="button"
                                          onClick={() => setIsFinishedMatchesOpen((prev) => !prev)}
                                          className="flex items-center gap-1.5 text-[11px] font-black text-slate-500 hover:text-slate-800 bg-white border border-slate-200 hover:bg-slate-50 px-2.5 py-1 rounded-xl transition-all cursor-pointer shadow-2xs"
                                        >
                                          <span>{isFinishedMatchesOpen ? 'Recolher' : 'Expandir'}</span>
                                          {isFinishedMatchesOpen ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
                                        </button>
                                      )}
                                    </div>

                                    {finishedCategoryMatches.length === 0 ? (
                                      <div className="text-xs text-slate-400 font-bold bg-white/70 border border-dashed border-slate-200 rounded-2xl p-4 text-center">
                                        Nenhuma partida finalizada ainda.
                                      </div>
                                    ) : isFinishedMatchesOpen ? (
                                      <div className="space-y-2.5">
                                        {finishedCategoryMatches.map((match, idx) => renderMatchCard(match, idx))}
                                      </div>
                                    ) : null}
                                  </div>
                                )}
                              </div>
                            );
                          })()
                        )}
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}
            </div>
          ) : (
            <div className="bg-white rounded-3xl border border-slate-200/80 p-6 text-center space-y-3.5 shadow-sm">
              <div className="w-12 h-12 rounded-2xl bg-amber-50 border border-amber-200 text-amber-600 flex items-center justify-center mx-auto">
                <Lock size={22} />
              </div>
              <div className="space-y-1">
                <h3 className="text-sm font-black text-slate-800">
                  Conteúdo exclusivo para inscritos confirmados
                </h3>
                <p className="text-xs text-slate-500 font-bold max-w-md mx-auto leading-relaxed">
                  {!currentUserEntry
                    ? 'As categorias, lista de inscritos, times e jogos deste evento estão disponíveis apenas para atletas com inscrição ativa e confirmada.'
                    : currentUserEntry.disabled || currentUserEntry.paymentStatus === 'Cancelado'
                    ? 'Sua inscrição neste evento está cancelada ou desativada. Reative sua inscrição para acessar as categorias, times e partidas.'
                    : resolvedCurrentEntryPayment?.hasAwaitingReview || resolvedCurrentEntryPayment?.paymentStatus === 'Aguardando Confirmação'
                    ? 'Seu comprovante foi anexado e está pendente de confirmação pelo organizador. Assim que for validado, seu acesso completo será liberado.'
                    : 'Sua inscrição está aguardando pagamento. Conclua o pagamento para liberar o acesso às categorias, times e jogos.'}
                </p>
              </div>
              {!currentUserEntry && getRegistrationPeriodStatus(event).isOpen && (
                <button
                  type="button"
                  onClick={() => setShowMyRegistrationModal(true)}
                  className="px-5 py-2.5 bg-emerald-500 hover:bg-emerald-600 active:scale-95 text-white rounded-xl text-xs font-black transition-all cursor-pointer shadow-sm inline-flex items-center gap-1.5"
                >
                  <CheckCircle2 size={15} />
                  Fazer inscrição para ver o evento
                </button>
              )}
              {currentUserEntry && !currentUserEntry.disabled && currentUserEntry.paymentStatus !== 'Cancelado' && canPayCurrentEntry && (
                <button
                  type="button"
                  onClick={handleStartMercadoPagoPayment}
                  disabled={isStartingPayment}
                  className="px-5 py-2.5 bg-blue-600 hover:bg-blue-700 active:scale-95 text-white rounded-xl text-xs font-black transition-all cursor-pointer shadow-sm inline-flex items-center gap-1.5"
                >
                  <CreditCard size={15} />
                  Pagar inscrição agora
                </button>
              )}
            </div>
          )}

          {/* Botão Sair do Torneio */}
          {hasActiveRegistration && !isEventFinishedStatus && (
            <div className="pt-4 flex justify-center">
              <button
                type="button"
                onClick={handleConfirmExitTournament}
                className="flex items-center gap-2 text-rose-500 hover:text-rose-700 text-xs font-black py-3 px-6 rounded-2xl bg-rose-50 border border-rose-100 active:scale-95 transition-all cursor-pointer"
              >
                <LogOut size={16} />
                {currentUserEntry && hasRegistrationReceiptAttachment(currentUserEntry)
                  ? 'Solicitar cancelamento'
                  : 'Excluir inscrição'}
              </button>
            </div>
          )}
        </div>
      </div>

      {deleteRequestMatch && (
        <div className="fixed inset-0 z-[999999] flex items-center justify-center p-5 bg-black/60 backdrop-blur-sm">
          <div className="w-full max-w-md rounded-[2rem] bg-white p-6 shadow-2xl animate-in zoom-in duration-200 space-y-5">
            <div className="space-y-1 text-center">
              <h3 className="text-xl font-black text-slate-900">Solicitar remoção da partida</h3>
              <p className="text-xs font-bold text-slate-500">
                Seu pedido será enviado ao administrador do evento como aviso.
              </p>
            </div>

            {(() => {
              const { categoryLabel, matchLabel } = getMatchRequestDetails(deleteRequestMatch);
              return (
                <div className="rounded-2xl bg-slate-50 border border-slate-100 p-3 space-y-2 text-left">
                  <p className="text-[11px] font-black text-slate-500">
                    Evento: <span className="text-slate-800">{event.name}</span>
                  </p>
                  <p className="text-[11px] font-black text-slate-500">
                    Categoria: <span className="text-slate-800">{categoryLabel}</span>
                  </p>
                  <p className="text-[11px] font-black text-slate-500">
                    Partida: <span className="text-slate-800">{matchLabel}</span>
                  </p>
                  <p className="text-[11px] font-black text-slate-500">
                    Solicitante:{' '}
                    <span className="text-slate-800">
                      {userProfile.nickname || userProfile.name || currentUserEntry?.nickname || currentUserEntry?.name || 'Participante'}
                    </span>
                  </p>
                </div>
              );
            })()}

            <div className="space-y-2">
              <label className="block text-[11px] font-black text-slate-500 ml-1">
                Motivo da solicitação
              </label>
              <textarea
                value={deleteRequestReason}
                onChange={(e) => setDeleteRequestReason(e.target.value)}
                rows={5}
                placeholder="Explique por que esta partida deve ser removida."
                className="w-full resize-none rounded-2xl border-2 border-slate-200 bg-white p-3 text-sm font-bold text-slate-800 outline-none focus:border-blue-500"
              />
            </div>

            <div className="flex gap-3">
              <button
                type="button"
                onClick={closeDeleteMatchRequest}
                disabled={isSendingDeleteRequest}
                className="flex-1 py-3.5 rounded-2xl bg-slate-100 text-slate-600 font-black text-xs active:scale-95 transition-all disabled:opacity-60"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={submitDeleteMatchRequest}
                disabled={isSendingDeleteRequest || deleteRequestReason.trim().length < 5}
                className="flex-1 py-3.5 rounded-2xl bg-blue-600 text-white font-black text-xs shadow-lg shadow-blue-100 active:scale-95 transition-all disabled:opacity-60"
              >
                {isSendingDeleteRequest ? 'Enviando...' : 'Enviar aviso'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal / Bottom Sheet: Formulário de Inscrição Oficial */}
      {showMyRegistrationModal && (
        <div className="fixed inset-0 z-50 flex flex-col justify-end">
          <div
            className="absolute inset-0 bg-black/40 backdrop-blur-xs animate-in fade-in"
            onClick={() => setShowMyRegistrationModal(false)}
          />
          <div className="relative bg-white rounded-t-[2.5rem] shadow-2xl animate-in slide-in-from-bottom duration-300 max-h-[90vh] flex flex-col">
            <div className="px-6 pt-5 pb-3 flex items-center justify-between border-b border-slate-100">
              <h2 className="text-base font-black text-slate-900">
                {currentUserEntry ? 'Minha Inscrição' : 'Fazer Inscrição'}
              </h2>
              <button
                type="button"
                onClick={() => setShowMyRegistrationModal(false)}
                className="w-8 h-8 rounded-full bg-slate-100 flex items-center justify-center text-slate-400 hover:text-slate-700"
              >
                <X size={16} />
              </button>
            </div>
            <div className="overflow-y-auto px-6 py-4 space-y-4 no-scrollbar">
              <EventRegistrationForm
                event={event}
                entry={currentUserEntry || defaultUserEntry}
                mode="user"
                isNew={isEventFinishedStatus ? false : (!currentUserEntry || currentUserEntry.paymentStatus === 'Cancelado' || Boolean(currentUserEntry.disabled))}
                readOnly={isReadOnly || isEventFinishedStatus}
                userProfile={userProfile}
                onProfileSync={onProfileSync}
                onSave={async (updated) => {
                  if (isEventFinished(event)) return;
                  const db = getDb();
                  if (db) {
                    try {
                      await saveEventEntry(db as Firestore, event.pin, updated as any);
                      if (updated.email) {
                        const { saveUserEventRegistration } = await import('@infra/firebase/events');
                        await saveUserEventRegistration(db as Firestore, updated.email, event.pin, {
                          pin: event.pin,
                          name: event.name || event.pin,
                          joinedAt: updated.joinedAt || Date.now(),
                          bannerUrl: event.bannerUrl || null,
                        }).catch(() => {});
                      }
                      await refreshEntries();
                      setShowMyRegistrationModal(false);
                      setModalConfig({
                        title: 'Sucesso',
                        message: currentUserEntry
                          ? 'Dados da inscrição atualizados com sucesso.'
                          : 'Inscrição realizada com sucesso!',
                        onConfirm: () => setModalConfig(null),
                      });
                    } catch (err) {
                      console.error('Erro ao salvar inscrição:', err);
                    }
                  }
                }}
                onSaveDraft={async (updated) => {
                  if (isEventFinished(event)) return;
                  const db = getDb();
                  if (!db) return;
                  await saveEventEntry(db as Firestore, event.pin, updated as any);
                  await refreshEntries();
                }}
                onUpdateEvent={(updatedEvent) => {
                  if (isEventFinished(event)) return;
                  const db = getDb();
                  if (!db) return;
                  setEvent((currentEvent) => currentEvent
                    ? { ...currentEvent, pairs: updatedEvent.pairs }
                    : currentEvent);
                  void updateEvent(db as Firestore, updatedEvent.pin, { pairs: updatedEvent.pairs });
                }}
                onDelete={isEventFinishedStatus ? undefined : handleConfirmExitTournament}
                onCancel={async () => {
                  await refreshEntries();
                  setShowMyRegistrationModal(false);
                }}
              />
            </div>
          </div>
        </div>
      )}

      {/* Modal / Bottom Sheet: Inscrição de Parceiro (Simplificada) */}
      {showPartnerRegistrationModal && (
        <div className="fixed inset-0 z-50 flex flex-col justify-end">
          <div
            className="absolute inset-0 bg-black/40 backdrop-blur-xs animate-in fade-in"
            onClick={() => setShowPartnerRegistrationModal(false)}
          />
          <div className="relative bg-white rounded-t-[2.5rem] shadow-2xl animate-in slide-in-from-bottom duration-300 max-h-[90vh] flex flex-col">
            <div className="px-6 pt-5 pb-3 flex items-center justify-between border-b border-slate-100">
              <h2 className="text-base font-black text-slate-900">
                Nova inscrição
              </h2>
              <button
                type="button"
                onClick={() => setShowPartnerRegistrationModal(false)}
                className="w-8 h-8 rounded-full bg-slate-100 flex items-center justify-center text-slate-400 hover:text-slate-700"
              >
                <X size={16} />
              </button>
            </div>
            <div className="overflow-y-auto px-6 py-4 space-y-4 no-scrollbar">
              <EventRegistrationForm
                event={event}
                entry={blankPartnerEntry}
                mode="user"
                isNew={true}
                isPartnerRegistration
                readOnly={isReadOnly || isEventFinishedStatus}
                onSave={async (updated) => {
                  const db = getDb();
                  if (db) {
                    try {
                      await saveEventEntry(db as Firestore, event.pin, updated as any);
                      if (updated.email) {
                        const { saveUserEventRegistration } = await import('@infra/firebase/events');
                        await saveUserEventRegistration(db as Firestore, updated.email, event.pin, {
                          pin: event.pin,
                          name: event.name || event.pin,
                          joinedAt: updated.joinedAt || Date.now(),
                          bannerUrl: event.bannerUrl || null,
                        }).catch(() => {});
                      }
                      await refreshEntries();
                      setShowPartnerRegistrationModal(false);
                      setModalConfig({
                        title: 'Sucesso',
                        message: 'Inscrição realizada com sucesso!',
                        onConfirm: () => setModalConfig(null),
                      });
                    } catch (err) {
                      console.error('Erro ao salvar inscrição de parceiro:', err);
                    }
                  }
                }}
                onSaveDraft={async (updated) => {
                  const db = getDb();
                  if (!db) return;
                  await saveEventEntry(db as Firestore, event.pin, updated as any);
                  await refreshEntries();
                }}
                onUpdateEvent={(updatedEvent) => {
                  const db = getDb();
                  if (!db) return;
                  setEvent((currentEvent) => currentEvent
                    ? { ...currentEvent, pairs: updatedEvent.pairs }
                    : currentEvent);
                  void updateEvent(db as Firestore, updatedEvent.pin, { pairs: updatedEvent.pairs });
                }}
                onCancel={async () => {
                  await refreshEntries();
                  setShowPartnerRegistrationModal(false);
                }}
              />
            </div>
          </div>
        </div>
      )}

      {/* Modal / Bottom Sheet: Edição de Inscrição Simplificada */}
      {editingSimplifiedEntry && (
        <div className="fixed inset-0 z-50 flex flex-col justify-end">
          <div
            className="absolute inset-0 bg-black/40 backdrop-blur-xs animate-in fade-in"
            onClick={handleCloseSimplifiedModal}
          />
          <div className="relative bg-white rounded-t-[2.5rem] shadow-2xl animate-in slide-in-from-bottom duration-300 max-h-[90vh] flex flex-col">
            <div className="px-6 pt-5 pb-3 flex items-center justify-between border-b border-slate-100">
              <h2 className="text-base font-black text-slate-900">
                Editar inscrição: {editingSimplifiedEntry.nickname || editingSimplifiedEntry.name || 'Participante'}
              </h2>
              <button
                type="button"
                onClick={handleCloseSimplifiedModal}
                className="w-8 h-8 rounded-full bg-slate-100 flex items-center justify-center text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X size={16} />
              </button>
            </div>
            <div className="overflow-y-auto px-6 py-4 space-y-4 no-scrollbar">
              <EventRegistrationForm
                event={event}
                entry={editingSimplifiedEntry}
                mode="user"
                isPartnerRegistration
                readOnly={!canManageEvent && (isReadOnly || isEventFinishedStatus)}
                onSave={(updated) => handleSaveSimplifiedEntry(updated, false)}
                onSaveDraft={(updated) => handleSaveSimplifiedEntry(updated, true)}
                onUpdateEvent={(updatedEvent) => {
                  const db = getDb();
                  if (!db) return;
                  setEvent((currentEvent) =>
                    currentEvent ? { ...currentEvent, pairs: updatedEvent.pairs } : currentEvent
                  );
                  void updateEvent(db as Firestore, updatedEvent.pin, { pairs: updatedEvent.pairs });
                }}
                onCancel={handleCloseSimplifiedModal}
              />
            </div>
          </div>
        </div>
      )}

      {/* Modal de Pagamento Pix com QR Code */}
      {pixPaymentData && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4">
          <div
            className="absolute inset-0 bg-black/50 backdrop-blur-xs animate-in fade-in"
            onClick={() => {
              if (pixPollingRef.current) clearInterval(pixPollingRef.current);
              pixPollingRef.current = null;
              setPixPaymentData(null);
            }}
          />
          <div className="relative bg-white rounded-t-[2.5rem] sm:rounded-3xl shadow-2xl animate-in slide-in-from-bottom duration-300 max-h-[90vh] w-full sm:max-w-md p-6 space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-2xl bg-emerald-500 text-white flex items-center justify-center shadow-sm shrink-0">
                  <CreditCard size={18} />
                </div>
                <div>
                  <span className="text-sm font-black text-slate-800 block">Pagar via Pix</span>
                  <span className="text-xs font-bold text-emerald-700">R$ {pixPaymentData.amount.toFixed(2)}</span>
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  if (pixPollingRef.current) clearInterval(pixPollingRef.current);
                  pixPollingRef.current = null;
                  setPixPaymentData(null);
                }}
                className="w-8 h-8 rounded-full bg-slate-100 flex items-center justify-center text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X size={16} />
              </button>
            </div>

            {pixPaymentData.qrCodeBase64 && (
              <div className="flex justify-center my-2">
                <img
                  src={`data:image/png;base64,${pixPaymentData.qrCodeBase64}`}
                  alt="QR Code Pix"
                  className="w-52 h-52 rounded-2xl border-4 border-slate-100 shadow-md"
                />
              </div>
            )}

            <div className="space-y-1.5">
              <p className="text-[10px] font-black text-slate-400">PIX COPIA E COLA</p>
              <div className="flex items-center gap-2 bg-slate-50 border border-slate-200 rounded-2xl p-3">
                <span className="text-[10px] font-mono text-slate-600 flex-1 truncate">{pixPaymentData.qrCode}</span>
                <button
                  type="button"
                  onClick={() => {
                    void copyToClipboard(pixPaymentData.qrCode);
                    setModalConfig({
                      title: 'Copiado!',
                      message: 'Código Pix copiado para a área de transferência.',
                      onConfirm: () => setModalConfig(null),
                    });
                  }}
                  className="shrink-0 bg-emerald-500 text-white text-xs font-black px-3 py-1.5 rounded-xl hover:bg-emerald-600 active:scale-95 transition-all cursor-pointer"
                >
                  Copiar
                </button>
              </div>
            </div>

            <div className="space-y-2 pt-1">
              <button
                type="button"
                onClick={() => currentUserEntry && void checkDetailPixPaymentConfirmation(pixPaymentData.paymentId, currentUserEntry.email)}
                className="w-full py-3.5 bg-emerald-600 hover:bg-emerald-700 active:scale-95 text-white font-black text-xs rounded-2xl flex items-center justify-center gap-2 shadow-md transition-all cursor-pointer"
              >
                <CheckCircle2 size={16} />
                <span>Já fiz o Pix! Confirmar agora</span>
              </button>
              <p className="text-xs font-medium text-slate-500 text-center bg-emerald-50 border border-emerald-100 rounded-2xl p-3 leading-relaxed">
                ⏳ Aguardando confirmação do pagamento...<br />
                <span className="text-[10px] text-slate-400">A confirmação é automática após o pagamento.</span>
              </p>
            </div>
          </div>
        </div>
      )}

      {/* Camada 1: Cartão de Boas-Vindas */}
      {effectiveOnboardingConfig && (
        <ScreenIntroCard
          config={effectiveOnboardingConfig}
          isOpen={showIntro}
          onDismiss={handleDismissIntro}
        />
      )}

      {/* Camada 2: Spotlight Tour dos elementos */}
      {effectiveOnboardingConfig && (
        <SpotlightTour
          steps={effectiveOnboardingConfig.steps}
          isActive={showTour}
          onComplete={handleCompleteTour}
          onSkip={handleSkipTour}
          onStepChange={(stepIndex) => {
            handleStepChange(stepIndex);
            if (isRanking && effectiveOnboardingConfig) {
              const targetStep = effectiveOnboardingConfig.steps[stepIndex];
              if (targetStep?.targetId === 'event-detail-subtab-entries' || targetStep?.targetId === 'event-detail-subtabs-container') {
                setUserCategoryView('entries');
              } else if (targetStep?.targetId === 'event-detail-subtab-teams') {
                setUserCategoryView('teams');
              } else if (targetStep?.targetId === 'event-detail-subtab-matches') {
                setUserCategoryView('matches');
              }
            }
          }}
        />
      )}
      {/* Modal de Desempate Técnico por Sorteio */}
      {isTechnicalTieDrawModalOpen && (
        <TechnicalTieDrawModal
          isOpen={isTechnicalTieDrawModalOpen}
          categoryName={activeCategory?.name}
          standings={standingsData.playerStandings}
          currentWinnerKeys={currentCategoryDrawWinners}
          onClose={() => setIsTechnicalTieDrawModalOpen(false)}
          onConfirm={handleConfirmDrawWinners}
        />
      )}
    </div>
  );
};
