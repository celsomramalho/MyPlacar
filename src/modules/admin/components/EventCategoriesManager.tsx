import React, { useState, useEffect, useMemo, useRef } from 'react';
import { Download, Plus, Tag } from 'lucide-react';
import {
  minifyPairForStorage,
  getNextRegistrationId,
  type EventCategory,
  type TournamentEntry,
  type TournamentEvent,
  type TournamentPair,
  type TournamentMatch,
  type CategoryReplacementRecord,
  type CategoryPartnerInfo,
} from '@modules/events/types';
import {
  getCategoryStatus,
  pairsSharePlayer,
  updatePlayoffProgression,
  useCategoryBoard,
  useMatchAdminActions,
  useTeamFormationActions,
} from '@modules/events/domain/brackets';
import { useCourtMatchActions } from '@modules/events/domain/queue';
import { CategorySelectorCard } from '@modules/events/components/CategorySelectorCard';
import { updateSuper8DuplasProgression } from '@modules/events/services/matchProgression';
import { isIndividualScoreCategory, isIndividualScoreEvent, isRankingEvent, isSuper8Event, isSuper8DuplasEvent } from '@modules/events/services/eventTypeHelpers';
import { eventNotificationService } from '@modules/events/services/eventNotificationService';
import type { FirebaseAdminSportIcon } from '@infra/firebase/adminIcons';
import { getDb, getAuthInstance } from '@infra/firebase';
import { updateUserProfileFields } from '@infra/firebase/users';
import { updateEvent, saveEventEntry, deleteEventEntry, saveAdminEventCheckIn, reserveNextRegistrationId, saveAdminEventEntry, saveUserEventRegistration, deleteAdminEventEntry, saveAdminCategoryReplacement } from '@infra/firebase/events';
import { calculateRegistrationPrice } from '@modules/events/domain/registration/engine/pricingEngine';
import { requiresPartnerDetails } from '@modules/events/domain/registration/engine/partnerRequirements';
import type { UserProfile } from '@modules/auth/types';
import type { Firestore } from 'firebase/firestore';
import { useUI } from '@modules/ui';
import { entryHasFinishedMatchOnDate, getTodayDateStr, isEntryCheckedInToday, isTournamentPeriodActive, updateEntryCheckInDates } from '@modules/events/services/eventRegistrationPeriod';

import {
  CategoryAccordionItem,
  CategoryBoardPanel,
  CategoryFormModal,
  CategorySelectionActionBar,
  Super8DuplasDrawModal,
} from './category';

interface Props {
  event: TournamentEvent;
  activeSports: FirebaseAdminSportIcon[];
  onUpdateCategories: (categories: EventCategory[]) => void;
  onUpdateEvent: (event: TournamentEvent) => void;
  isReadOnly?: boolean;
  adminEmail?: string;
  canCheckInParticipants?: boolean;
  adminPin?: string;
}

export const EventCategoriesManager: React.FC<Props> = ({
  event,
  activeSports,
  onUpdateCategories,
  onUpdateEvent,
  isReadOnly = false,
  adminEmail,
  canCheckInParticipants = true,
  adminPin,
}) => {
  const { setModalConfig } = useUI();
  type CategoryPanelView = 'entries' | 'teams' | 'matches';

  const categories = event.categories || [];
  const entries = event.entries || [];
  const pairs = event.pairs || [];
  const matches = event.matches || [];

  const [isAdding, setIsAdding] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [selectedCategoryId, setSelectedCategoryId] = useState<string | null>(null);
  const [categoryPanelView, setCategoryPanelView] = useState<CategoryPanelView>('entries');
  const [selectedEntries, setSelectedEntries] = useState<Set<string>>(new Set());
  const [selectedTeamIds, setSelectedTeamIds] = useState<Set<string>>(new Set());
  const [sortBy, setSortBy] = useState<'name' | 'team'>('team');
  const [expandedRegistrationEmail, setExpandedRegistrationEmail] = useState<string | null>(null);
  const toggleCategoryCheckIn = async (entry: TournamentEntry) => {
    const today = getTodayDateStr();
    if (!isTournamentPeriodActive(event)) {
      setModalConfig({ title: 'Check-in indisponível', message: 'O check-in só é permitido nos dias de realização do torneio (hoje). Não é possível fazer check-in no passado ou no futuro.', onConfirm: () => setModalConfig(null) });
      return;
    }
    const checked = isEntryCheckedInToday(entry, event.matches, pairsById, today);
    if (checked && entryHasFinishedMatchOnDate(entry, event.matches, pairsById, today)) {
      setModalConfig({ title: 'Check-in confirmado', message: 'O participante possui partida finalizada hoje, portanto o check-in não pode ser desmarcado.', onConfirm: () => setModalConfig(null) });
      return;
    }
    const updatedEntry: TournamentEntry = {
      ...entry,
      checkedIn: !checked,
      checkInDate: checked ? undefined : today,
      checkInDates: updateEntryCheckInDates(entry, !checked, today),
    };
    try {
      const effectiveEmail = adminEmail || getAuthInstance()?.currentUser?.email || '';
      if (!canCheckInParticipants || !effectiveEmail || !event.pin) throw new Error('Acesso ao check-in indisponível.');
      await saveAdminEventCheckIn(event.pin, effectiveEmail, adminPin || '', updatedEntry);
      const matches = (item: TournamentEntry) => (entry.registrationId && item.registrationId === entry.registrationId) || (entry.pin && item.pin?.toUpperCase() === entry.pin.toUpperCase()) || (entry.email && item.email?.toLowerCase() === entry.email.toLowerCase());
      onUpdateEvent({ ...event, entries: (event.entries || []).map((item) => matches(item) ? updatedEntry : item) });
    } catch (error) {
      console.error('Erro ao atualizar check-in do participante:', error);
      setModalConfig({ title: 'Erro no check-in', message: 'Não foi possível salvar o check-in. Tente novamente.', onConfirm: () => setModalConfig(null) });
    }
  };

  // Form State
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [format, setFormat] = useState<'Simples' | 'Duplas'>('Duplas');
  const [scoreTarget, setScoreTarget] = useState<'Inscrito' | 'Time'>('Inscrito');
  const [categoryGroup, setCategoryGroup] = useState('');
  const [duplaType, setDuplaType] = useState<'Fixo' | 'Livre'>('Fixo');
  const [phaseDuplaTypes, setPhaseDuplaTypes] = useState<NonNullable<EventCategory['phaseDuplaTypes']>>({});
  const [requiresPartner, setRequiresPartner] = useState<boolean>(true);
  const [priority, setPriority] = useState<number>(categories.length + 1);
  const [sportId, setSportId] = useState<string>(activeSports[0]?.id || 'beach-tennis');
  const [abbreviation, setAbbreviation] = useState('');
  const [gender1, setGender1] = useState<'M' | 'F'>('M');
  const [gender2, setGender2] = useState<'M' | 'F'>('M');
  const [maxPlayers, setMaxPlayers] = useState<number>(8);
  const [startDate, setStartDate] = useState('');
  const [startTime, setStartTime] = useState('');
  const [priorityScheduleCategoryId, setPriorityScheduleCategoryId] = useState('');
  const [priorityScheduleRounds, setPriorityScheduleRounds] = useState(1);

  const isSuper8 = isSuper8Event(event);
  const isSuper8Duplas = isSuper8DuplasEvent(event);

  // Sincroniza e corrige os confrontos de playoffs caso placares anteriores tenham sido zerados
  useEffect(() => {
    if (!matches || matches.length === 0) return;
    const progressed = isSuper8Duplas
      ? updateSuper8DuplasProgression(entries, matches)
      : updatePlayoffProgression(pairs, matches);
    const hasDifference = progressed.some((m, idx) => {
      const orig = matches[idx];
      return (
        m.pair1Id !== orig?.pair1Id ||
        m.pair2Id !== orig?.pair2Id ||
        m.pair1Label !== orig?.pair1Label ||
        m.pair2Label !== orig?.pair2Label
      );
    });
    if (hasDifference) {
      onUpdateEvent({ ...event, matches: progressed });
      const db = getDb();
      if (db) {
        updateEvent(db as Firestore, event.pin, { matches: progressed }).catch((err) =>
          console.error('Erro ao sincronizar progressão de playoffs:', err)
        );
      }
    }
  }, [matches, pairs, entries, event.pin, isSuper8Duplas]);

  const resetForm = () => {
    setName('');
    setDescription('');
    setFormat('Duplas');
    setScoreTarget(isIndividualScoreEvent(event) ? 'Inscrito' : 'Time');
    setCategoryGroup('');
    setDuplaType('Fixo');
    setPhaseDuplaTypes({});
    setPriority(categories.length + 1);
    setRequiresPartner(true);
    setSportId(activeSports[0]?.id || 'beach-tennis');
    setAbbreviation('');
    setGender1('M');
    setGender2('M');
    setMaxPlayers(8);
    setStartDate('');
    setStartTime('');
    setPriorityScheduleCategoryId('');
    setPriorityScheduleRounds(1);
    setIsAdding(false);
    setEditingId(null);
  };

  const handleImportMatches = async (nextPairs: TournamentPair[], nextMatches: TournamentMatch[]) => {
    const pairsById = new Map(nextPairs.map((pair) => [pair.id, pair]));
    const pairFromMatch = (pair: TournamentPair | undefined, categoryId?: string) => {
      if (!pair) return;
      const normalizedPair = { ...pair, categoryId: pair.categoryId || categoryId };
      pairsById.set(normalizedPair.id, normalizedPair);
    };
    nextMatches.forEach((match) => {
      if (match.categoryId !== selectedCategoryId) return;
      pairFromMatch(match.pair1, match.categoryId);
      pairFromMatch(match.pair2, match.categoryId);
    });
    const allPairs = Array.from(pairsById.values());
    const matchesWithPairs = nextMatches.map((match) => match.categoryId !== selectedCategoryId ? match : ({
      ...match,
      pair1: match.pair1 || (match.pair1Id ? pairsById.get(match.pair1Id) : undefined),
      pair2: match.pair2 || (match.pair2Id ? pairsById.get(match.pair2Id) : undefined),
    }));
    const nextEvent = { ...event, pairs: allPairs, matches: matchesWithPairs };
    const db = getDb();
    if (!db) throw new Error('Não foi possível conectar ao banco de dados.');
    await updateEvent(db as Firestore, event.pin, { pairs: allPairs, matches: matchesWithPairs });
    onUpdateEvent(nextEvent);
  };

  const handleStartAdd = () => {
    resetForm();
    setIsAdding(true);
  };

  const handleStartEdit = (cat: EventCategory) => {
    if (isAdding && editingId === cat.id) {
      resetForm();
      return;
    }
    setName(cat.name);
    setDescription(cat.description || '');
    setFormat(cat.format);
    setScoreTarget(cat.scoreTarget ?? (cat.requiresPartner === false ? 'Inscrito' : (isIndividualScoreEvent(event) ? 'Inscrito' : 'Time')));
    setCategoryGroup(cat.categoryGroup || '');
    setDuplaType(cat.duplaType ?? 'Fixo');
    setPhaseDuplaTypes(cat.phaseDuplaTypes ?? {});
    setPriority(cat.priority);
    setRequiresPartner(cat.requiresPartner !== false);
    setSportId(cat.sportId);
    setAbbreviation(cat.abbreviation || '');
    setGender1(cat.gender1 || 'M');
    setGender2(cat.gender2 || 'M');
    setMaxPlayers(cat.maxPlayers ?? 8);
    setStartDate(cat.startDate ?? '');
    setStartTime(cat.startTime ?? '');
    setPriorityScheduleCategoryId(cat.prioritySchedule?.afterCategoryId ?? '');
    setPriorityScheduleRounds(cat.prioritySchedule?.afterCompletedRounds ?? 1);
    setEditingId(cat.id);
    setIsAdding(true);
  };

  const handleScoreTargetChange = (val: 'Inscrito' | 'Time') => {
    setScoreTarget(val);
    if (val === 'Time') {
      setRequiresPartner(true);
    }
  };

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;

    if (priorityScheduleCategoryId) {
      const visitedCategoryIds = new Set<string>(editingId ? [editingId] : []);
      let dependencyCategoryId: string | undefined = priorityScheduleCategoryId;
      while (dependencyCategoryId) {
        if (visitedCategoryIds.has(dependencyCategoryId)) {
          setModalConfig({
            title: 'Agendamento inválido',
            message: 'Esta configuração cria uma dependência circular entre categorias. Escolha outra categoria condição.',
            onConfirm: () => setModalConfig(null),
          });
          return;
        }
        visitedCategoryIds.add(dependencyCategoryId);
        dependencyCategoryId = categories.find((category) => category.id === dependencyCategoryId)?.prioritySchedule?.afterCategoryId;
      }
    }

    let updated: EventCategory[];
    const selectedSport = activeSports.find((s) => s.id === sportId);
    const sportName = selectedSport?.name || '';

    if (editingId) {
      updated = categories.map((c) =>
        c.id === editingId
          ? {
              ...c,
              name: name.trim(),
              description: description.trim(),
              format,
              scoreTarget,
              duplaType: format === 'Duplas' ? duplaType : undefined,
              phaseDuplaTypes: format === 'Duplas' ? phaseDuplaTypes : undefined,
              priority,
              sportId,
              sportName,
              abbreviation: abbreviation.trim(),
              categoryGroup: categoryGroup || undefined,
              gender1,
              gender2: format === 'Duplas' ? gender2 : undefined,
              maxPlayers: maxPlayers > 0 ? maxPlayers : 8,
              startDate: startDate || undefined,
              startTime: startTime || undefined,
              prioritySchedule: priorityScheduleCategoryId ? { afterCategoryId: priorityScheduleCategoryId, afterCompletedRounds: priorityScheduleRounds } : undefined,
              requiresPartner: format === 'Duplas' ? requiresPartner : undefined,
            }
          : c
      );
    } else {
      const newCategory: EventCategory = {
        id: `cat_${Date.now()}`,
        name: name.trim(),
        description: description.trim(),
        format,
        scoreTarget,
        duplaType: format === 'Duplas' ? duplaType : undefined,
        phaseDuplaTypes: format === 'Duplas' ? phaseDuplaTypes : undefined,
        priority,
        sportId,
        sportName,
        abbreviation: abbreviation.trim(),
        categoryGroup: categoryGroup || undefined,
        gender1,
        gender2: format === 'Duplas' ? gender2 : undefined,
        maxPlayers: maxPlayers > 0 ? maxPlayers : 8,
        startDate: startDate || undefined,
        startTime: startTime || undefined,
        prioritySchedule: priorityScheduleCategoryId ? { afterCategoryId: priorityScheduleCategoryId, afterCompletedRounds: priorityScheduleRounds } : undefined,
        requiresPartner: format === 'Duplas' ? requiresPartner : undefined,
      };
      updated = [...categories, newCategory];
    }

    updated.sort((a, b) => a.priority - b.priority);
    onUpdateCategories(updated);
    resetForm();
  };

  const handleDelete = (id: string) => {
    const categoryToDelete = categories.find((c) => c.id === id);
    setModalConfig({
      title: 'Excluir categoria?',
      message: categoryToDelete
        ? `Deseja excluir a categoria "${categoryToDelete.name}"?`
        : 'Tem certeza que deseja excluir esta categoria?',
      confirmLabel: 'Excluir',
      variant: 'danger',
      onConfirm: () => {
        setModalConfig(null);
        const updated = categories
          .filter((c) => c.id !== id)
          .map((category) => category.prioritySchedule?.afterCategoryId === id
            ? { ...category, prioritySchedule: undefined }
            : category);
        onUpdateCategories(updated);
        if (selectedCategoryId === id) {
          setSelectedCategoryId(null);
        }
      },
      onCancel: () => setModalConfig(null),
    });
  };

  const selectedCategory = categories.find((c) => c.id === selectedCategoryId);
  const isRanking = isRankingEvent(event);
  const isIndividualRanking = selectedCategory
    ? isIndividualScoreCategory(selectedCategory, event)
    : isIndividualScoreEvent(event);
  const isManualMatchDraw = event.matchDrawType === 'Manual';
  const isSystemDraw = event.bracketDrawType === 'Sistema' ||
    (!event.bracketDrawType && (!event.matchDrawType || event.matchDrawType === 'Sistema'));
  const totalSets = (event.setsCount || event.config?.sets || 1) as number;

  const openCategoryPanel = (categoryId: string, view: CategoryPanelView) => {
    setSelectedEntries(new Set());
    setSelectedTeamIds(new Set());
    if (selectedCategoryId === categoryId && categoryPanelView === view) {
      setSelectedCategoryId(null);
      return;
    }
    setSelectedCategoryId(categoryId);
    setCategoryPanelView(view);
  };

  const {
    categoryEntries,
    categoryMatches,
    categoryPairs,
    pairsById,
    freeCourts,
    queuePosByMatchId,
    queueEstimatedWaitMinutesByMatchId,
    playerStandings,
    playerStandingsMap,
    visibleCategoryEntries,
    selectionFilterGender,
    pairForEntry,
    selectedPair,
    bracketOnePairs,
    bracketTwoPairs,
    b1Matches,
    b2Matches,
    b1Standings,
    b2Standings,
    b1StandingsMap,
    b2StandingsMap,
    b1Finished,
    b2Finished,
    b1FinishedCount,
    b2FinishedCount,
    super8FixedStandingsMap,
  } = useCategoryBoard({
    event,
    categories,
    selectedCategoryId,
    selectedEntries,
    sortBy,
    isRanking,
    isIndividualRanking,
    totalSets,
  });

  const toggleEntrySelection = (entry: TournamentEntry) => {
    // Jogadores com inscrição desativada ou cancelada não podem ser selecionados para formar times
    if (entry.disabled || entry.paymentStatus === 'Cancelado') return;

    const existingPair = pairForEntry(entry);
    if (!isRanking && existingPair) {
      const p1Key = existingPair.p1.email || existingPair.p1.pin || '';
      const p2Key = existingPair.p2.email || existingPair.p2.pin || '';
      const isAlreadySelected =
        ((existingPair.p1.email && selectedEntries.has(existingPair.p1.email)) || (existingPair.p1.pin && selectedEntries.has(existingPair.p1.pin))) &&
        ((existingPair.p2.email && selectedEntries.has(existingPair.p2.email)) || (existingPair.p2.pin && selectedEntries.has(existingPair.p2.pin)));
      if (isAlreadySelected) {
        setSelectedEntries(new Set());
      } else {
        setSelectedEntries(new Set([p1Key, p2Key].filter(Boolean)));
      }
      return;
    }

    const entryKey = entry.email || entry.pin;
    if (!entryKey) return;
    const next = new Set(selectedEntries);
    const hasKey = Boolean(
      (entry.email && next.has(entry.email)) ||
      (entry.pin && next.has(entry.pin))
    );
    if (hasKey) {
      if (entry.email) next.delete(entry.email);
      if (entry.pin) next.delete(entry.pin);
    } else {
      if (next.size >= 2) {
        const first = Array.from(next)[0];
        next.clear();
        next.add(first);
      }
      next.add(entryKey);
    }
    setSelectedEntries(next);
  };

  const toggleTeamSelection = (pair: TournamentPair) => {
    if (!isManualMatchDraw && !isRanking) return;
    const next = new Set(selectedTeamIds);
    if (next.has(pair.id)) {
      next.delete(pair.id);
    } else {
      if (next.size === 1) {
        const firstId = Array.from(next)[0];
        const firstPair = pairs.find((p) => p.id === firstId);
        if (firstPair && pairsSharePlayer(firstPair, pair)) {
          return;
        }
      }
      if (next.size >= 2) {
        next.clear();
      }
      next.add(pair.id);
    }
    setSelectedTeamIds(next);
  };

  const {
    selectedEntriesList,
    genderValidation,
    handleFormTeam,
    handleToggleTeamBracket,
    handleRandomizeCategoryDraw,
    handleMoveTeamPosition,
  } = useTeamFormationActions({
    event,
    selectedCategory,
    selectedEntries,
    selectedPair,
    categoryEntries,
    categoryPairs,
    pairs,
    matches,
    onUpdateEvent,
    setSelectedEntries,
    setModalConfig,
  });


  const {
    isSuper8dDrawModalOpen,
    setIsSuper8dDrawModalOpen,
    handleCreateManualMatch,
    handleGenerateSystemMatches,
    handleConfirmSuper8DuplasDraw,
    handleDeleteMatch,
    handleDeleteAllCategoryMatches,
    handleScoreInputChange,
    handleScoreUndoChange,
    scoreSaveStatusByMatchId,
    handleServeSettingsChange,
    handleResetMatch,
    handleMatchDateChange,
    handleFinishMatchWithValidation,
    handleReopenMatch,
    handleGenerateBlankPdf,
    handleGenerateCalculationExcel,
  } = useMatchAdminActions({
    event,
    selectedCategory,
    categoryEntries,
    categoryPairs,
    categoryMatches,
    pairs,
    pairsById,
    matches,
    selectedTeamIds,
    totalSets,
    isRanking,
    isSuper8,
    isSuper8Duplas,
    onUpdateEvent,
    setSelectedTeamIds,
    setModalConfig,
  });

  const { assignMatchToCourt } = useCourtMatchActions({
    event,
    isReadOnly: Boolean(isReadOnly),
    onUpdateEvent,
    adminEmail,
    adminPin,
    onSaveError: (err) => {
      setModalConfig({
        title: 'Erro ao enviar para quadra',
        message: err.message || 'Não foi possível enviar a partida para a quadra.',
        onConfirm: () => setModalConfig(null),
      });
    },
  });

  const handleSaveExpandedEntry = async (
    entryData: TournamentEntry,
    originalEntryOrPin: TournamentEntry | string,
    isDraft = false
  ) => {
    const originalEntry =
      typeof originalEntryOrPin === 'object' && originalEntryOrPin !== null
        ? originalEntryOrPin
        : entries.find((e) =>
            (originalEntryOrPin && e.pin?.toUpperCase().trim() === String(originalEntryOrPin).toUpperCase().trim()) ||
            (entryData.email && e.email?.toLowerCase().trim() === entryData.email.toLowerCase().trim())
          );

    const oldEmail = (originalEntry?.email || '').toLowerCase().trim();
    const oldPin = (
      originalEntry?.pin ||
      (typeof originalEntryOrPin === 'string' ? originalEntryOrPin : '') ||
      ''
    ).toUpperCase().trim();
    const oldRegId = originalEntry?.registrationId;

    const newEmail = (entryData.email || '').toLowerCase().trim();
    const newPin = (entryData.pin || '').toUpperCase().trim();

    const isRealAthlete = Boolean(newEmail && !newEmail.includes('@simplificada.local') && !newPin.startsWith('TEMP'));
    const finalEntry: TournamentEntry = {
      ...entryData,
      registrationId: entryData.registrationId || oldRegId || getNextRegistrationId(entries),
      ...(isRealAthlete ? { isSimplified: false } : {}),
    };

    const db = getDb();
    if (db && event.pin) {
      try {
        const { deleteAdminEventEntry, saveAdminEventEntry, saveUserEventRegistration, deleteUserEventRegistration } = await import('@infra/firebase/events');

        // Se o email mudou (ex: de temporário para o email real do atleta vinculado)
        if (oldEmail && newEmail && oldEmail !== newEmail) {
          await deleteAdminEventEntry(
            db as Firestore,
            event.pin,
            oldEmail,
            oldPin || undefined,
            adminEmail || getAuthInstance()?.currentUser?.email || undefined
          ).catch((err) => console.error('Erro ao excluir inscrição temporária anterior:', err));
          await deleteUserEventRegistration(db as Firestore, oldEmail, event.pin).catch(() => {});
        }

        await saveAdminEventEntry(
          db as Firestore,
          event.pin,
          finalEntry,
          adminEmail || getAuthInstance()?.currentUser?.email || undefined
        );

        if (isRealAthlete && newEmail) {
          try {
            await updateUserProfileFields(db as Firestore, newEmail, {
              phone: (finalEntry.phone || '').replace(/\D/g, ''),
              ...(finalEntry.gender ? { gender: finalEntry.gender } : {}),
            });
          } catch (profileError) {
            console.warn('Inscrição salva, mas não foi possível atualizar telefone/gênero no perfil do atleta:', profileError);
          }
        }

        if (newEmail && !newEmail.includes('@simplificada.local')) {
          await saveUserEventRegistration(db as Firestore, newEmail, event.pin, {
            pin: event.pin,
            name: event.name || event.pin,
            joinedAt: finalEntry.joinedAt || Date.now(),
            bannerUrl: event.bannerUrl || null,
            paymentStatus: finalEntry.paymentStatus,
          }).catch(() => {});
        }
      } catch (err) {
        console.error('Erro ao salvar inscrição expandida no Firestore:', err);
      }
    }

    // Sincronizar duplas se o atleta já participava de alguma
    let pairsChanged = false;
    const updatedPairs = (event.pairs || []).map((pair) => {
      let pChanged = false;
      const p1 = { ...pair.p1 };
      const p2 = { ...pair.p2 };
      const matchP1 =
        (oldRegId && p1.registrationId && p1.registrationId === oldRegId) ||
        (oldEmail && p1.email?.toLowerCase().trim() === oldEmail) ||
        (oldPin && p1.pin?.toUpperCase().trim() === oldPin);
      if (matchP1) {
        p1.email = finalEntry.email;
        p1.pin = finalEntry.pin || p1.pin;
        p1.name = finalEntry.name || p1.name;
        p1.nickname = finalEntry.nickname || p1.nickname;
        p1.registrationId = finalEntry.registrationId || p1.registrationId;
        p1.isSimplified = false;
        if (finalEntry.gender) p1.gender = finalEntry.gender as 'M' | 'F';
        pChanged = true;
      }
      const matchP2 =
        (oldRegId && p2.registrationId && p2.registrationId === oldRegId) ||
        (oldEmail && p2.email?.toLowerCase().trim() === oldEmail) ||
        (oldPin && p2.pin?.toUpperCase().trim() === oldPin);
      if (matchP2) {
        p2.email = finalEntry.email;
        p2.pin = finalEntry.pin || p2.pin;
        p2.name = finalEntry.name || p2.name;
        p2.nickname = finalEntry.nickname || p2.nickname;
        p2.registrationId = finalEntry.registrationId || p2.registrationId;
        p2.isSimplified = false;
        if (finalEntry.gender) p2.gender = finalEntry.gender as 'M' | 'F';
        pChanged = true;
      }
      if (pChanged) pairsChanged = true;
      return pChanged ? { ...pair, p1, p2 } : pair;
    });

    // Sincronizar partidas já disputadas ou agendadas com os dados do atleta atualizado
    let matchesChanged = false;
    const isMatchAthlete = (a?: Partial<TournamentEntry>) => {
      if (!a) return false;
      if (oldRegId && a.registrationId && a.registrationId === oldRegId) return true;
      if (oldPin && a.pin && a.pin.toUpperCase().trim() === oldPin) return true;
      if (oldEmail && a.email && a.email.toLowerCase().trim() === oldEmail) return true;
      return false;
    };

    const updateAthleteObj = (a: TournamentEntry): TournamentEntry => ({
      ...a,
      name: finalEntry.name || a.name,
      nickname: finalEntry.nickname || a.nickname,
      email: finalEntry.email,
      pin: finalEntry.pin || a.pin,
      gender: (finalEntry.gender as any) || a.gender,
      registrationId: finalEntry.registrationId || a.registrationId,
      isSimplified: false,
    });

    const updatedMatches = (event.matches || []).map((match) => {
      let mChanged = false;
      let p1 = match.pair1 ? { ...match.pair1 } : undefined;
      let p2 = match.pair2 ? { ...match.pair2 } : undefined;

      if (p1) {
        let p1Changed = false;
        let p1p1 = p1.p1;
        let p1p2 = p1.p2;
        if (isMatchAthlete(p1p1)) {
          p1p1 = updateAthleteObj(p1p1);
          p1Changed = true;
        }
        if (p1p2 && isMatchAthlete(p1p2)) {
          p1p2 = updateAthleteObj(p1p2);
          p1Changed = true;
        }
        if (p1Changed) {
          p1 = { ...p1, p1: p1p1, ...(p1p2 ? { p2: p1p2 } : {}) };
          mChanged = true;
        }
      }

      if (p2) {
        let p2Changed = false;
        let p2p1 = p2.p1;
        let p2p2 = p2.p2;
        if (isMatchAthlete(p2p1)) {
          p2p1 = updateAthleteObj(p2p1);
          p2Changed = true;
        }
        if (p2p2 && isMatchAthlete(p2p2)) {
          p2p2 = updateAthleteObj(p2p2);
          p2Changed = true;
        }
        if (p2Changed) {
          p2 = { ...p2, p1: p2p1, ...(p2p2 ? { p2: p2p2 } : {}) };
          mChanged = true;
        }
      }

      if (mChanged) matchesChanged = true;
      return mChanged ? { ...match, pair1: p1, pair2: p2 } : match;
    });

    const isTargetEntry = (item: TournamentEntry) => {
      if (oldRegId && item.registrationId && item.registrationId === oldRegId) return true;
      if (oldPin && item.pin && item.pin.toUpperCase().trim() === oldPin) return true;
      if (oldEmail && item.email && item.email.toLowerCase().trim() === oldEmail) return true;
      return false;
    };

    const hasMatch = entries.some(isTargetEntry);
    const updatedEntries = hasMatch
      ? entries.map((item) => (isTargetEntry(item) ? finalEntry : item))
      : [...entries, finalEntry];

    onUpdateEvent({
      ...event,
      entries: updatedEntries,
      ...(pairsChanged ? { pairs: updatedPairs } : {}),
      ...(matchesChanged ? { matches: updatedMatches } : {}),
    });

    if (db && event.pin && (pairsChanged || matchesChanged)) {
      import('@infra/firebase/events').then(({ updateEvent: persistUpdateEvent }) => {
        persistUpdateEvent(db as Firestore, event.pin, {
          ...(pairsChanged ? { pairs: updatedPairs } : {}),
          ...(matchesChanged ? { matches: updatedMatches } : {}),
        }).catch((err) => console.error('Erro ao sincronizar duplas/partidas no Firestore:', err));
      });
    }

    if (!isDraft) {
      setExpandedRegistrationEmail(null);
      setModalConfig({
        title: 'Sucesso',
        message: 'Inscrição atualizada com sucesso!',
        variant: 'success',
        onConfirm: () => setModalConfig(null),
      });
    }
  };

  const handleReplaceCategoryAthlete = async (outgoing: TournamentEntry, profile: UserProfile & { categoryPartners?: Record<string, CategoryPartnerInfo> }) => {
    const category = selectedCategory;
    if (!category || isReadOnly) throw new Error('Você não tem permissão para substituir atletas nesta categoria.');
    const db = getDb();
    if (!db || !event.pin) throw new Error('Não foi possível conectar ao banco de dados.');
    const actorEmail = (adminEmail || getAuthInstance()?.currentUser?.email || '').toLowerCase().trim();
    if (!actorEmail) throw new Error('Não foi possível identificar o responsável pela substituição.');

    const sameIdentity = (left?: Partial<TournamentEntry>, right?: Partial<TournamentEntry>) => Boolean(left && right && (
      (left.email && right.email && left.email.toLowerCase().trim() === right.email.toLowerCase().trim()) ||
      (left.pin && right.pin && left.pin.toUpperCase().trim() === right.pin.toUpperCase().trim()) ||
      (!left.email && !left.pin && !right.email && !right.pin && left.registrationId && right.registrationId && left.registrationId === right.registrationId)
    ));
    const categoryPairIds = new Set(categoryPairs.filter((pair) => sameIdentity(pair.p1, outgoing) || sameIdentity(pair.p2, outgoing)).map((pair) => pair.id));
    const outgoingLive = matches.some((match) => {
      if (match.categoryId !== category.id || match.status !== 'live' || !match.court?.trim()) return false;
      const embedded = [match.pair1?.p1, match.pair1?.p2, match.pair2?.p1, match.pair2?.p2];
      return embedded.some((member) => sameIdentity(member, outgoing)) || categoryPairIds.has(match.pair1Id || '') || categoryPairIds.has(match.pair2Id || '');
    });
    if (outgoingLive) throw new Error('Este atleta está em uma partida em andamento. Aguarde a partida terminar antes de substituí-lo.');

    const existingIncoming = entries.find((entry) => sameIdentity(entry, profile as Partial<TournamentEntry>));
    if (existingIncoming && (existingIncoming.disabled || existingIncoming.paymentStatus === 'Cancelado')) {
      throw new Error('O substituto já tem uma inscrição desativada ou cancelada neste evento. Reative-a antes da substituição.');
    }
    if (existingIncoming && existingIncoming.categoryIds?.includes(category.id)) {
      throw new Error('O substituto já está inscrito nesta categoria.');
    }
    if (profile.gender && outgoing.gender && profile.gender !== outgoing.gender) {
      throw new Error('O substituto precisa ter o mesmo gênero do atleta que sai para manter a posição no time e nas partidas.');
    }
    const isPreformedDoubles = requiresPartnerDetails(event.teamDrawType, categories, [category.id]);
    const incomingPartner = profile.categoryPartners?.[category.id] || existingIncoming?.categoryPartners?.[category.id];
    if (isPreformedDoubles && !(incomingPartner?.name && incomingPartner.email && incomingPartner.phone)) {
      throw new Error('Esta categoria exige informar o parceiro na inscrição. Cadastre primeiro o substituto com os dados do parceiro nesta categoria.');
    }

    const incomingEmail = String(existingIncoming?.email || profile.email || '').toLowerCase().trim();
    if (!incomingEmail || !profile.pin || !profile.name) throw new Error('O cadastro do substituto precisa ter nome, PIN e e-mail.');
    const now = Date.now();
    const incomingCategoryIds = [...new Set([...(existingIncoming?.categoryIds || []), category.id])];
    const incomingPricing = calculateRegistrationPrice(incomingCategoryIds, event);
    const incomingDue = incomingPricing.dueAmount;
    const incomingStatus = incomingPricing.isFree
      ? 'Confirmado'
      : ['Confirmado', 'Pago', 'Isento'].includes(existingIncoming?.paymentStatus || '') && incomingDue > (existingIncoming?.dueAmount || 0)
        ? 'Aguardando Confirmação'
        : existingIncoming?.paymentStatus || 'Pendente';
    const incomingEntry: TournamentEntry = {
      ...(existingIncoming || {} as TournamentEntry),
      email: incomingEmail,
      name: profile.name,
      nickname: profile.nickname || profile.name,
      pin: profile.pin.toUpperCase().trim(),
      registrationId: existingIncoming?.registrationId || getNextRegistrationId(entries),
      joinedAt: existingIncoming?.joinedAt || now,
      gender: profile.gender || outgoing.gender || 'M',
      phone: profile.phone || existingIncoming?.phone || '',
      shirtSize: (profile as UserProfile & { shirtSize?: TournamentEntry['shirtSize'] }).shirtSize || existingIncoming?.shirtSize || 'M',
      categoryIds: incomingCategoryIds,
      dueAmount: incomingDue,
      paymentStatus: incomingStatus,
      payments: existingIncoming?.payments || [],
      paidAmount: existingIncoming?.paidAmount,
      ...((existingIncoming?.categoryPartners || profile.categoryPartners) ? { categoryPartners: { ...(existingIncoming?.categoryPartners || {}), ...(profile.categoryPartners || {}) } } : {}),
      isSimplified: false,
    };

    const outgoingCategoryIds = (outgoing.categoryIds || []).filter((id) => id !== category.id);
    const outgoingEntry: TournamentEntry = outgoingCategoryIds.length
      ? {
          ...outgoing,
          categoryIds: outgoingCategoryIds,
          dueAmount: calculateRegistrationPrice(outgoingCategoryIds, event).dueAmount,
          categoryPartners: Object.fromEntries(Object.entries(outgoing.categoryPartners || {}).filter(([id]) => id !== category.id)),
        }
      : { ...outgoing, categoryIds: [category.id], paymentStatus: 'Cancelado' };

    const replaceMember = (member?: TournamentEntry) => {
      if (!member || !sameIdentity(member, outgoing)) return member;
      return {
        ...member,
        email: incomingEntry.email,
        name: incomingEntry.name,
        nickname: incomingEntry.nickname,
        pin: incomingEntry.pin,
        registrationId: incomingEntry.registrationId,
        gender: incomingEntry.gender,
        phone: incomingEntry.phone,
        categoryIds: incomingCategoryIds,
        isSimplified: false,
      };
    };
    const updatedPairs = pairs.map((pair) => {
      if (pair.categoryId !== category.id || (!sameIdentity(pair.p1, outgoing) && !sameIdentity(pair.p2, outgoing))) return pair;
      return { ...pair, p1: replaceMember(pair.p1)!, p2: replaceMember(pair.p2)! };
    });
    const originalPairsById = new Map(pairs.map((pair) => [pair.id, pair]));
    const updatedPairsById = new Map(updatedPairs.map((pair) => [pair.id, pair]));
    const affectedMatchIds: string[] = [];
    const updatedMatches = matches.map((match) => {
      const isWaitingForCourt = match.status === 'waiting' || (match.status === 'live' && !match.court?.trim());
      if (match.categoryId !== category.id || !isWaitingForCourt) return match;
      let changed = false;
      const updateMatchPair = (pair: TournamentPair | undefined, pairId?: string) => {
        const oldPair = pairId ? originalPairsById.get(pairId) : undefined;
        const newPair = pairId ? updatedPairsById.get(pairId) : undefined;
        if (oldPair && newPair && oldPair !== newPair) {
          changed = true;
          return newPair;
        }
        if (!pair) return pair;
        const p1 = replaceMember(pair.p1);
        const p2 = replaceMember(pair.p2);
        if (p1 !== pair.p1 || p2 !== pair.p2) changed = true;
        return p1 !== pair.p1 || p2 !== pair.p2 ? { ...pair, p1: p1!, p2: p2! } : pair;
      };
      const pair1 = updateMatchPair(match.pair1, match.pair1Id);
      const pair2 = updateMatchPair(match.pair2, match.pair2Id);
      if (!changed) return match;
      affectedMatchIds.push(match.id);
      return { ...match, pair1, pair2 };
    });

    const pairWithSubstitute = updatedPairs.find((pair) => pair.categoryId === category.id && (sameIdentity(pair.p1, incomingEntry) || sameIdentity(pair.p2, incomingEntry)));
    const record: CategoryReplacementRecord = {
      id: 'replacement_' + now + '_' + incomingEntry.registrationId,
      categoryId: category.id,
      categoryName: category.name,
      outgoing: { registrationId: outgoing.registrationId, email: outgoing.email, pin: outgoing.pin, name: outgoing.name, nickname: outgoing.nickname },
      incoming: { registrationId: incomingEntry.registrationId, email: incomingEntry.email, pin: incomingEntry.pin, name: incomingEntry.name, nickname: incomingEntry.nickname },
      teamCode: pairWithSubstitute?.teamCode,
      affectedMatchIds,
      createdAt: now,
      actorEmail,
    };
    const categoryReplacements = [...(event.categoryReplacements || []), record];
    const nextEntries = entries.map((entry) => sameIdentity(entry, outgoing) ? outgoingEntry : sameIdentity(entry, existingIncoming) ? incomingEntry : entry);
    if (!existingIncoming) nextEntries.push(incomingEntry);

    let noticeSummary = '';
    try {
      await saveAdminCategoryReplacement(
        db as Firestore,
        event.pin,
        { pairs: updatedPairs, matches: updatedMatches, categoryReplacements },
        record,
        { outgoing: outgoingEntry, incoming: incomingEntry },
        actorEmail,
      );
      await Promise.all([
        saveUserEventRegistration(db as Firestore, incomingEmail, event.pin, {
          pin: event.pin,
          name: event.name || event.pin,
          joinedAt: incomingEntry.joinedAt,
          bannerUrl: event.bannerUrl || null,
          paymentStatus: incomingEntry.paymentStatus,
        }).catch(() => {}),
        saveUserEventRegistration(db as Firestore, outgoingEntry.email, event.pin, {
          pin: event.pin,
          name: event.name || event.pin,
          joinedAt: outgoingEntry.joinedAt,
          bannerUrl: event.bannerUrl || null,
          paymentStatus: outgoingEntry.paymentStatus,
        }).catch(() => {}),
      ]);
      noticeSummary = await eventNotificationService.notifyCategoryReplacement(
        db as Firestore,
        event,
        category,
        outgoing,
        outgoingEntry,
        incomingEntry,
        record.id,
        Boolean(existingIncoming),
      );
    } catch (error) {
      throw error;
    }

    onUpdateEvent({ ...event, entries: nextEntries, pairs: updatedPairs, matches: updatedMatches, categoryReplacements });
    setModalConfig({
      title: 'Substituição concluída',
      message: `${noticeSummary}\n\nPartidas concluídas foram preservadas.`,
      variant: 'success',
      onConfirm: () => setModalConfig(null),
    });
  };

  const handleDeleteEntry = (targetPin: string) => {
    const targetEntry = entries.find((e) => e.pin === targetPin);
    setModalConfig({
      title: 'Excluir inscrição?',
      message: targetEntry
        ? `Deseja excluir a inscrição de "${targetEntry.name}"?`
        : 'Tem certeza que deseja excluir esta inscrição?',
      confirmLabel: 'Excluir',
      variant: 'danger',
      onConfirm: async () => {
        setModalConfig(null);
        const updatedEntries = entries.filter((e) => e.pin !== targetPin);
        onUpdateEvent({ ...event, entries: updatedEntries });
        const db = getDb();
        if (db && event.pin && (targetEntry?.email || targetEntry?.pin)) {
          try {
            const { deleteAdminEventEntry } = await import('@infra/firebase/events');
            await deleteAdminEventEntry(
              db as Firestore,
              event.pin,
              targetEntry.email || '',
              targetEntry.pin,
              adminEmail || getAuthInstance()?.currentUser?.email || undefined
            );
          } catch (err) {
            console.error('Erro ao excluir inscrição no Firestore:', err);
          }
        }
      },
      onCancel: () => setModalConfig(null),
    });
  };

  const handleDeleteAllCategoryEntries = () => {
    if (!selectedCategory) return;
    if (categoryEntries.length === 0) return;

    setModalConfig({
      title: 'Limpar todos os inscritos?',
      message: `Deseja excluir todos os ${categoryEntries.length} inscritos da categoria "${selectedCategory.name}"? Os times e partidas vinculados a eles nesta categoria também serão removidos.`,
      confirmLabel: 'Limpar tudo',
      variant: 'danger',
      onConfirm: async () => {
        setModalConfig(null);
        setSelectedEntries(new Set());

        const catId = selectedCategory.id;
        const entriesToDeleteFromDb: TournamentEntry[] = [];
        const nextEntries: TournamentEntry[] = [];

        for (const entry of entries) {
          const inThisCategory = entry.categoryIds?.includes(catId);
          if (!inThisCategory) {
            nextEntries.push(entry);
            continue;
          }

          const remainingCatIds = (entry.categoryIds || []).filter((id) => id !== catId);
          if (remainingCatIds.length > 0) {
            nextEntries.push({ ...entry, categoryIds: remainingCatIds });
          } else {
            entriesToDeleteFromDb.push(entry);
          }
        }

        const catPairIds = new Set(categoryPairs.map((p) => p.id));
        const remainingPairs = pairs.filter((p) => !catPairIds.has(p.id) && p.categoryId !== catId);
        const remainingMatches = matches.filter(
          (m) =>
            m.categoryId !== catId &&
            (!m.pair1Id || !catPairIds.has(m.pair1Id)) &&
            (!m.pair2Id || !catPairIds.has(m.pair2Id))
        );

        onUpdateEvent({
          ...event,
          entries: nextEntries,
          pairs: remainingPairs,
          matches: remainingMatches,
        });

        const db = getDb();
        if (db && event.pin) {
          try {
            const { deleteAdminEventEntry, deleteUserEventRegistration, updateEvent: persistUpdateEvent, saveAdminEventEntry } = await import('@infra/firebase/events');

            await Promise.all(
              entriesToDeleteFromDb.map(async (entry) => {
                await deleteAdminEventEntry(
                  db as Firestore,
                  event.pin,
                  entry.email || '',
                  entry.pin,
                  adminEmail || getAuthInstance()?.currentUser?.email || undefined
                ).catch(() => {});
                if (entry.email) {
                  await deleteUserEventRegistration(db as Firestore, entry.email, event.pin).catch(() => {});
                }
              })
            );

            await Promise.all(
              nextEntries
                .filter((e) => entries.find((orig) => orig.pin === e.pin && orig.categoryIds?.includes(catId)))
                .map((e) =>
                  saveAdminEventEntry(
                    db as Firestore,
                    event.pin,
                    e as any,
                    adminEmail || getAuthInstance()?.currentUser?.email || undefined
                  ).catch(() => {})
                )
            );

            await persistUpdateEvent(db as Firestore, event.pin, {
              pairs: remainingPairs.map(minifyPairForStorage),
              matches: remainingMatches,
            });
          } catch (err) {
            console.error('Erro ao excluir inscritos da categoria no Firestore:', err);
          }
        }
      },
      onCancel: () => setModalConfig(null),
    });
  };

  const handleDeleteAllCategoryPairs = () => {
    if (!selectedCategory) return;
    if (categoryPairs.length === 0) return;

    setModalConfig({
      title: 'Limpar todos os times?',
      message: `Deseja apagar todos os times formados da categoria "${selectedCategory.name}"? As partidas vinculadas a estes times também serão removidas.`,
      confirmLabel: 'Limpar tudo',
      variant: 'danger',
      onConfirm: async () => {
        setModalConfig(null);
        const catPairIds = new Set(categoryPairs.map((p) => p.id));
        const remainingPairs = pairs.filter((p) => !catPairIds.has(p.id) && p.categoryId !== selectedCategory.id);
        const remainingMatches = matches.filter(
          (m) =>
            m.categoryId !== selectedCategory.id &&
            (!m.pair1Id || !catPairIds.has(m.pair1Id)) &&
            (!m.pair2Id || !catPairIds.has(m.pair2Id))
        );

        onUpdateEvent({ ...event, pairs: remainingPairs, matches: remainingMatches });
        const db = getDb();
        if (db && event.pin) {
          try {
            const { updateEvent: persistUpdateEvent } = await import('@infra/firebase/events');
            await persistUpdateEvent(db as Firestore, event.pin, {
              pairs: remainingPairs.map(minifyPairForStorage),
              matches: remainingMatches,
            });
          } catch (err) {
            console.error('Erro ao excluir times da categoria no Firestore:', err);
          }
        }
      },
      onCancel: () => setModalConfig(null),
    });
  };

  const temporaryPin = (pin?: string) => Boolean(pin?.trim().toUpperCase().startsWith('TEMP'));
  const temporaryEntry = (entry?: Partial<TournamentEntry>) => temporaryPin(entry?.pin);
  const temporaryPair = (pair?: Partial<TournamentPair>) => temporaryEntry(pair?.p1) || temporaryEntry(pair?.p2);

  const temporaryCategoryEntries = categoryEntries.filter(temporaryEntry);
  const temporaryCategoryPairs = categoryPairs.filter(temporaryPair);
  const temporaryPairIds = new Set(temporaryCategoryPairs.map((pair) => pair.id));
  const temporaryCategoryMatches = categoryMatches.filter((match) =>
    temporaryPairIds.has(match.pair1Id || '') ||
    temporaryPairIds.has(match.pair2Id || '') ||
    temporaryPairIds.has(match.winnerPairId || '') ||
    temporaryPairIds.has(match.loserPairId || '') ||
    temporaryPair(match.pair1) ||
    temporaryPair(match.pair2)
  );

  const handleDeleteTemporaryCategoryData = () => {
    if (!selectedCategory) return;
    const tempEntryPins = new Set(temporaryCategoryEntries.map((entry) => entry.pin?.toUpperCase().trim()).filter(Boolean));
    const tempPairs = new Set(temporaryCategoryPairs.map((pair) => pair.id));
    const tempMatches = new Set(temporaryCategoryMatches.map((match) => match.id));
    const total = tempEntryPins.size + tempPairs.size + tempMatches.size;
    if (total === 0) return;

    setModalConfig({
      title: 'Excluir dados temporários?',
      message: `Serão removidos ${tempEntryPins.size} inscrição(ões), ${tempPairs.size} time(s) e ${tempMatches.size} partida(s) desta categoria. Inscrições temporárias são identificadas pelo PIN iniciado por TEMP.`,
      confirmLabel: 'Excluir temporários',
      variant: 'danger',
      onConfirm: async () => {
        setModalConfig(null);
        const categoryId = selectedCategory.id;
        const tempEntries = categoryEntries.filter(temporaryEntry);
        const nextEntries = entries.flatMap((entry) => {
          if (!temporaryPin(entry.pin) || !entry.categoryIds?.includes(categoryId)) return [entry];
          const remainingCategoryIds = (entry.categoryIds || []).filter((id) => id !== categoryId);
          return remainingCategoryIds.length > 0 ? [{ ...entry, categoryIds: remainingCategoryIds }] : [];
        });
        const nextPairs = pairs.filter((pair) => !tempPairs.has(pair.id));
        const nextMatches = matches.filter((match) => !tempMatches.has(match.id));

        const db = getDb();
        if (db && event.pin) {
          try {
            const { deleteAdminEventEntry, deleteUserEventRegistration, saveAdminEventEntry } = await import('@infra/firebase/events');
            await Promise.all(tempEntries.map(async (entry) => {
              const remaining = nextEntries.find((candidate) => candidate.pin === entry.pin);
              if (remaining) {
                await saveAdminEventEntry(db as Firestore, event.pin, remaining as any, adminEmail || getAuthInstance()?.currentUser?.email || undefined);
              } else {
                await deleteAdminEventEntry(db as Firestore, event.pin, entry.email || '', entry.pin, adminEmail || getAuthInstance()?.currentUser?.email || undefined);
                if (entry.email) await deleteUserEventRegistration(db as Firestore, entry.email, event.pin).catch(() => {});
              }
            }));
            await updateEvent(db as Firestore, event.pin, {
              pairs: nextPairs.map(minifyPairForStorage),
              matches: nextMatches,
            });
          } catch (err) {
            console.error('Erro ao excluir dados temporários da categoria:', err);
            setModalConfig({
              title: 'Erro ao excluir temporários',
              message: 'Não foi possível concluir a limpeza no servidor. Atualize os dados e tente novamente.',
              onConfirm: () => setModalConfig(null),
            });
            return;
          }
        }

        setSelectedEntries(new Set());
        setSelectedTeamIds(new Set());
        onUpdateEvent({ ...event, entries: nextEntries, pairs: nextPairs, matches: nextMatches });
      },
      onCancel: () => setModalConfig(null),
    });
  };

  const handleGenerateTemporaryCategoryEntries = () => {
    if (!selectedCategory) return;
    const limit = selectedCategory.maxPlayers && selectedCategory.maxPlayers > 0 ? selectedCategory.maxPlayers : 8;
    const currentCount = categoryEntries.length;
    const countToGenerate = limit - currentCount;

    if (countToGenerate <= 0) {
      setModalConfig({
        title: 'Limite atingido',
        message: `A categoria "${selectedCategory.name}" já atingiu o limite de ${limit} jogadores inscritos.`,
        variant: 'info',
        onConfirm: () => setModalConfig(null),
      });
      return;
    }

    const rawPrefix = (selectedCategory.abbreviation || selectedCategory.name || 'Atleta').trim();
    const prefix = rawPrefix.replace(/[^a-zA-Z0-9_-]/g, '') || 'Atleta';
    const cleanPrefixForEmail = prefix.toLowerCase().replace(/[^a-z0-9]/g, '') || 'atleta';

    // Determinar quais números já foram usados por atletas no padrão prefix_XXX
    const usedNumbers = new Set<number>();
    const prefixRegex = new RegExp(`^${prefix}_(\\d+)$`, 'i');
    for (const entry of entries) {
      const match = (entry.nickname || entry.name || '').match(prefixRegex);
      if (match && match[1]) {
        const num = parseInt(match[1], 10);
        if (!isNaN(num)) usedNumbers.add(num);
      }
    }

    // Achar os próximos números livres
    const numbersToUse: number[] = [];
    let candidate = 1;
    while (numbersToUse.length < countToGenerate) {
      if (!usedNumbers.has(candidate)) {
        numbersToUse.push(candidate);
      }
      candidate++;
    }

    const startNumStr = String(numbersToUse[0]).padStart(3, '0');
    const endNumStr = String(numbersToUse[numbersToUse.length - 1]).padStart(3, '0');

    setModalConfig({
      title: 'Gerar inscrições temporárias?',
      message: `Deseja gerar ${countToGenerate} inscrição(ões) temporária(s) (${prefix}_${startNumStr}${countToGenerate > 1 ? ` a ${prefix}_${endNumStr}` : ''}) para preencher as ${limit} vagas da categoria "${selectedCategory.name}"?`,
      confirmLabel: 'Gerar inscritos',
      variant: 'success',
      onConfirm: async () => {
        setModalConfig(null);

        const isMixed =
          (selectedCategory.gender1 === 'M' && selectedCategory.gender2 === 'F') ||
          (selectedCategory.gender1 === 'F' && selectedCategory.gender2 === 'M') ||
          (selectedCategory.format === 'Duplas' &&
            Boolean(selectedCategory.gender1) &&
            Boolean(selectedCategory.gender2) &&
            selectedCategory.gender1 !== selectedCategory.gender2);

        let targetMales = 0;
        let targetFemales = 0;
        if (isMixed) {
          const halfLimit = Math.floor(limit / 2);
          const currentMales = categoryEntries.filter((e) => e.gender === 'M').length;
          const currentFemales = categoryEntries.filter((e) => e.gender === 'F').length;
          targetMales = Math.max(0, halfLimit - currentMales);
          targetFemales = Math.max(0, limit - halfLimit - currentFemales);
        }

        const isOnlyFemale =
          selectedCategory.gender1 === 'F' && (!selectedCategory.gender2 || selectedCategory.gender2 === 'F');
        const isOnlyMale =
          selectedCategory.gender1 === 'M' && (!selectedCategory.gender2 || selectedCategory.gender2 === 'M');

        const db = getDb();
        if (!db || !event.pin) {
          setModalConfig({
            title: 'Não foi possível gerar inscrições',
            message: 'Conecte-se ao Firebase para reservar IDs únicos para essas inscrições.',
            onConfirm: () => setModalConfig(null),
          });
          return;
        }
        const { reserveNextRegistrationId } = await import('@infra/firebase/events');
        const newEntries: TournamentEntry[] = [];
        let maleAssigned = 0;

        for (let i = 0; i < countToGenerate; i++) {
          const num = numbersToUse[i];
          const paddedNum = String(num).padStart(3, '0');
          const athleteName = `${prefix}_${paddedNum}`;
          const uniqueToken = Math.random().toString(36).slice(2, 7).toUpperCase();

          let gender: 'M' | 'F' = 'M';
          if (isMixed) {
            if (maleAssigned < targetMales) {
              gender = 'M';
              maleAssigned++;
            } else {
              gender = 'F';
            }
          } else if (isOnlyFemale) {
            gender = 'F';
          } else if (isOnlyMale) {
            gender = 'M';
          } else {
            gender = i % 2 === 0 ? 'M' : 'F';
          }

          const entry: TournamentEntry = {
            name: athleteName,
            nickname: athleteName,
            pin: `TEMP${uniqueToken}`,
            email: `${cleanPrefixForEmail}_${paddedNum}_${Date.now().toString(36)}_${uniqueToken.toLowerCase()}@simplificada.local`,
            phone: '',
            shirtSize: 'M',
            gender,
            categoryIds: [selectedCategory.id],
            joinedAt: Date.now() + i,
            regulationAccepted: true,
            dueAmount: 0,
            paidAmount: 0,
            paymentStatus: 'Confirmado',
            payments: [],
            isSimplified: true,
          };
          entry.registrationId = await reserveNextRegistrationId(db as Firestore, event.pin, entry.email);

          newEntries.push(entry);
        }

        const updatedEntries = [...entries, ...newEntries];
        onUpdateEvent({ ...event, entries: updatedEntries });

        if (db && event.pin) {
          try {
            const { saveEventEntry: persistSaveEntry } = await import('@infra/firebase/events');
            await Promise.all(
              newEntries.map((e) =>
                persistSaveEntry(db as Firestore, event.pin, e as any).catch((err) => {
                  console.error('Erro ao salvar inscrição temporária no Firestore:', err);
                })
              )
            );
          } catch (err) {
            console.error('Erro ao salvar lote de inscrições temporárias no Firestore:', err);
          }
        }
      },
      onCancel: () => setModalConfig(null),
    });
  };



  return (
    <div className="space-y-6">
      <CategorySelectionActionBar
        isSuper8={isSuper8}
        isSuper8Duplas={isSuper8Duplas}
        canFormTeams={(!isSuper8 && !isSuper8Duplas) || selectedCategory?.scoreTarget === 'Time'}
        selectedEntries={selectedEntries}
        onClearSelectedEntries={() => setSelectedEntries(new Set())}
        isReadOnly={Boolean(isReadOnly)}
        selectedPair={selectedPair}
        onFormTeam={handleFormTeam}
        genderValidation={genderValidation}
        isManualMatchDraw={isManualMatchDraw}
        isRanking={isRanking}
        selectedTeamIds={selectedTeamIds}
        onClearSelectedTeams={() => setSelectedTeamIds(new Set())}
        categoryMatches={categoryMatches}
        categoryPairs={categoryPairs}
        onDeleteMatch={(matchId) => {
          handleDeleteMatch(matchId);
          setSelectedTeamIds(new Set());
        }}
        onCreateManualMatch={handleCreateManualMatch}
      />

      {/* Top Banner & Action */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-white p-5 rounded-3xl border border-slate-100 shadow-sm">
        <div>
          <h2 className="text-xl font-black text-slate-800 tracking-tight">Categorias</h2>
          <p className="text-xs text-slate-400 font-bold mt-0.5">
            Defina formato, descrição e prioridade de cada disputa do evento.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 self-start sm:self-auto">
          <button
            type="button"
            onClick={handleGenerateCalculationExcel}
            className="flex items-center justify-center gap-2 border-2 border-emerald-600 text-emerald-700 bg-white hover:bg-emerald-50 active:scale-95 font-black text-xs px-4 py-3 rounded-2xl shadow-sm transition-all cursor-pointer"
            title="Gerar planilha Excel com todas as categorias e classificação automática"
          >
            <Download size={16} /> Gerar planilha Excel
          </button>
          {!isAdding && !isReadOnly && (
            <button
              onClick={handleStartAdd}
              className="flex items-center justify-center gap-2 bg-emerald-500 hover:bg-emerald-600 active:scale-95 text-white font-black text-xs px-5 py-3 rounded-2xl shadow-sm transition-all cursor-pointer"
            >
              <Plus size={18} /> Categoria
            </button>
          )}
        </div>
      </div>

      {/* Seletor de categorias — mesmo padrão usado na visão do participante */}
      {categories.length > 0 && (
        <div className="grid grid-cols-2 gap-2">
          {[...categories]
            .sort((a, b) => a.priority - b.priority)
            .map((cat) => {
              const isSelected = selectedCategoryId === cat.id;
              const inscritosCount = entries.filter(
                (entry) => !entry.disabled && entry.paymentStatus !== 'Cancelado' && entry.categoryIds?.includes(cat.id)
              ).length;
              const categoryLimit = cat.maxPlayers && cat.maxPlayers > 0 ? cat.maxPlayers : 8;
              const statusInfo = getCategoryStatus(matches, pairs, cat);
              return (
                <CategorySelectorCard
                  key={cat.id}
                  category={cat}
                  statusInfo={statusInfo}
                  isSelected={isSelected}
                  onClick={() => openCategoryPanel(cat.id, 'entries')}
                  showPriority
                  inscritosCount={inscritosCount}
                  categoryLimit={categoryLimit}
                />
              );
            })}
        </div>
      )}

      {/* Category Registration Form Modal (Adicionar) */}
      {isAdding && !editingId && (
        <CategoryFormModal
          editingId={null}
          name={name}
          description={description}
          format={format}
          scoreTarget={scoreTarget}
          categoryGroup={categoryGroup}
          categoryGroups={event.categoryGroups || []}

          categories={categories}
          duplaType={duplaType}
          phaseDuplaTypes={phaseDuplaTypes}
          requiresPartner={requiresPartner}
          sportId={sportId}
          abbreviation={abbreviation}
          priority={priority}
          priorityScheduleCategoryId={priorityScheduleCategoryId}
          priorityScheduleRounds={priorityScheduleRounds}
          gender1={gender1}
          gender2={gender2}
          maxPlayers={maxPlayers}
          startDate={startDate}
          startTime={startTime}
          activeSports={activeSports}
          onNameChange={setName}
          onDescriptionChange={setDescription}
          onFormatChange={setFormat}
          onScoreTargetChange={handleScoreTargetChange}
          onCategoryGroupChange={setCategoryGroup}
          onDuplaTypeChange={setDuplaType}
          onPhaseDuplaTypeChange={(phase, value) => setPhaseDuplaTypes((previous) => {
            const next = { ...previous };
            if (value) next[phase] = value;
            else delete next[phase];
            return next;
          })}
          onRequiresPartnerChange={setRequiresPartner}
          onSportIdChange={setSportId}
          onAbbreviationChange={setAbbreviation}
          onPriorityChange={setPriority}

          onPriorityScheduleCategoryChange={setPriorityScheduleCategoryId}

          onPriorityScheduleRoundsChange={setPriorityScheduleRounds}
          onGender1Change={setGender1}
          onGender2Change={setGender2}
          onMaxPlayersChange={setMaxPlayers}
          onStartDateChange={setStartDate}
          onStartTimeChange={setStartTime}
          onSave={handleSave}
          onCancel={resetForm}
        />
      )}

      {/* Category Cards Grid */}
      {categories.length === 0 ? (
        <div className="bg-white p-10 rounded-3xl border border-slate-100 shadow-sm text-center space-y-2">
          <Tag className="mx-auto text-slate-300" size={32} />
          <p className="text-sm font-bold text-slate-400">Nenhuma categoria cadastrada ainda.</p>
          <p className="text-xs text-slate-300">Clique em &ldquo;+ Categoria&rdquo; para cadastrar a primeira disputa.</p>
        </div>
      ) : (
        <div className="space-y-3">
          {categories
            .filter((cat) => !selectedCategoryId || cat.id === selectedCategoryId)
            .map((cat) => {
            const categoryRegistrations = entries.filter((entry) => entry.categoryIds?.includes(cat.id));
            const inscritosCount = categoryRegistrations.length;
            const ativosCount = categoryRegistrations.filter((entry) => !entry.disabled && entry.paymentStatus !== 'Cancelado').length;
            const canceladosCount = categoryRegistrations.filter((entry) => entry.paymentStatus === 'Cancelado').length;
            const desativadosCount = categoryRegistrations.filter((entry) => entry.disabled && entry.paymentStatus !== 'Cancelado').length;
            const timesCount = pairs.filter((p) =>
              p.categoryId === cat.id || (!p.categoryId && (p.p1.categoryIds?.includes(cat.id) || p.p2.categoryIds?.includes(cat.id)))
            ).length;
            const partidasCount = matches.filter((m) =>
              m.categoryId === cat.id || (!m.categoryId && pairs.some((p) => (p.id === m.pair1Id || p.id === m.pair2Id) && p.categoryId === cat.id))
            ).length;
            const isEditing = editingId === cat.id && isAdding;
            const isSelectedCategory = selectedCategoryId === cat.id;
            const statusInfo = getCategoryStatus(matches, pairs, cat);

            return (
              <React.Fragment key={cat.id}>
                <CategoryAccordionItem
                  cat={cat}
                  statusInfo={statusInfo}
                  isEditing={isEditing}
                  isSelectedCategory={isSelectedCategory}
                  isReadOnly={isReadOnly}
                  categoryPanelView={categoryPanelView}
                  inscritosCount={inscritosCount}
                  ativosCount={ativosCount}
                  canceladosCount={canceladosCount}
                  desativadosCount={desativadosCount}
                  timesCount={timesCount}
                  partidasCount={partidasCount}
                  onOpenPanel={openCategoryPanel}
                  onStartEdit={handleStartEdit}
                />

                {isEditing && (
                  <CategoryFormModal
                    editingId={editingId}
                    name={name}
                    description={description}
                    format={format}
                    scoreTarget={scoreTarget}
                    categoryGroup={categoryGroup}
                    categoryGroups={event.categoryGroups || []}

                    categories={categories}
                    duplaType={duplaType}
                    phaseDuplaTypes={phaseDuplaTypes}
                    requiresPartner={requiresPartner}
                    sportId={sportId}
                    abbreviation={abbreviation}
                    priority={priority}
                    priorityScheduleCategoryId={priorityScheduleCategoryId}
                    priorityScheduleRounds={priorityScheduleRounds}
                    gender1={gender1}
                    gender2={gender2}
                    maxPlayers={maxPlayers}
                    startDate={startDate}
                    startTime={startTime}
                    activeSports={activeSports}
                    onNameChange={setName}
                    onDescriptionChange={setDescription}
                    onFormatChange={setFormat}
                    onScoreTargetChange={handleScoreTargetChange}
                    onCategoryGroupChange={setCategoryGroup}
                    onDuplaTypeChange={setDuplaType}
                    onPhaseDuplaTypeChange={(phase, value) => setPhaseDuplaTypes((previous) => {
                      const next = { ...previous };
                      if (value) next[phase] = value;
                      else delete next[phase];
                      return next;
                    })}
                    onRequiresPartnerChange={setRequiresPartner}
                    onSportIdChange={setSportId}
                    onAbbreviationChange={setAbbreviation}
                    onPriorityChange={setPriority}

                    onPriorityScheduleCategoryChange={setPriorityScheduleCategoryId}

                    onPriorityScheduleRoundsChange={setPriorityScheduleRounds}
                    onGender1Change={setGender1}
                    onGender2Change={setGender2}
                    onMaxPlayersChange={setMaxPlayers}
                    onStartDateChange={setStartDate}
                    onStartTimeChange={setStartTime}
                    onSave={handleSave}
                    onDelete={handleDelete}
                    onCancel={resetForm}
                  />
                )}

                {selectedCategoryId === cat.id && (
                  <CategoryBoardPanel
                    category={cat}
                    categoryPanelView={categoryPanelView}
                    event={event}
                    visibleCategoryEntries={visibleCategoryEntries}
                    selectionFilterGender={selectionFilterGender}
                    categoryMatches={categoryMatches}
                    pairsById={pairsById}
                    playerStandingsMap={playerStandingsMap}
                    sortBy={sortBy}
                    isIndividualRanking={isIndividualRanking}
                    isRanking={isRanking}
                    isSuper8={isSuper8}
                    isSuper8Duplas={isSuper8Duplas}
                    isReadOnly={Boolean(isReadOnly)}
                    selectedEntries={selectedEntries}
                    expandedRegistrationEmail={expandedRegistrationEmail}
                    onSortChange={setSortBy}
                    onToggleEntrySelection={toggleEntrySelection}
                    onToggleExpandedRegistration={setExpandedRegistrationEmail}
                    onSaveExpandedEntry={handleSaveExpandedEntry}
                    onDeleteEntry={handleDeleteEntry}
                    onDeleteAllCategoryEntries={handleDeleteAllCategoryEntries}
                    onReplaceAthlete={handleReplaceCategoryAthlete}
                    onGenerateTemporaryEntries={handleGenerateTemporaryCategoryEntries}
                    temporaryDataCounts={{ entries: temporaryCategoryEntries.length, pairs: temporaryCategoryPairs.length, matches: temporaryCategoryMatches.length }}
                    onDeleteTemporaryData={handleDeleteTemporaryCategoryData}
                    onUpdateEvent={onUpdateEvent}
                    onToggleCheckIn={toggleCategoryCheckIn}
                    canCheckInParticipants={canCheckInParticipants}
                    categoryPairs={categoryPairs}
                    bracketOnePairs={bracketOnePairs}
                    bracketTwoPairs={bracketTwoPairs}
                    b1StandingsMap={b1StandingsMap}
                    b2StandingsMap={b2StandingsMap}
                    super8StandingsMap={super8FixedStandingsMap}
                    b1Finished={b1Finished}
                    b2Finished={b2Finished}
                    b1MatchesCount={b1Matches.length}
                    b2MatchesCount={b2Matches.length}
                    b1FinishedCount={b1FinishedCount}
                    b2FinishedCount={b2FinishedCount}
                    isSystemDraw={isSystemDraw}
                    onRandomizeCategoryDraw={handleRandomizeCategoryDraw}
                    onUndoPair={(pairId) => {
                      const updatedPairs = pairs.filter((p) => p.id !== pairId);
                      const updatedMatches = matches.filter((m) => m.pair1Id !== pairId && m.pair2Id !== pairId);
                      onUpdateEvent({ ...event, pairs: updatedPairs, matches: updatedMatches });
                    }}
                    onDeleteAllCategoryPairs={handleDeleteAllCategoryPairs}
                    onToggleTeamBracket={handleToggleTeamBracket}
                    onMoveTeamPosition={handleMoveTeamPosition}
                    selectedTeamIds={selectedTeamIds}
                    canSelectTeams={isManualMatchDraw || Boolean(isRanking)}
                    onToggleTeamSelection={toggleTeamSelection}
                    totalSets={totalSets}
                    queuePosByMatchId={queuePosByMatchId}
                    queueEstimatedWaitMinutesByMatchId={queueEstimatedWaitMinutesByMatchId}
                    freeCourts={freeCourts}
                    scoreSaveStatusByMatchId={scoreSaveStatusByMatchId}
                    onAssignMatchToCourt={(matchId, courtName) => assignMatchToCourt(matchId, courtName, { initialStage: 'match' })}
                    onScoreChange={handleScoreInputChange}
                    onUndoScore={handleScoreUndoChange}
                    onServeSettingsChange={handleServeSettingsChange}
                    onResetMatch={handleResetMatch}
                    onMatchDateChange={handleMatchDateChange}
                    onFinishMatch={handleFinishMatchWithValidation}
                    onReopenMatch={handleReopenMatch}
                    onDeleteMatch={handleDeleteMatch}
                    onGenerateMatches={handleGenerateSystemMatches}
                    onGenerateBlankPdf={handleGenerateBlankPdf}
                    onDeleteAllCategoryMatches={handleDeleteAllCategoryMatches}
                    onImportMatches={handleImportMatches}
                  />
                )}
              </React.Fragment>
            );
            })}
        </div>
      )}

      {/* Super 8 Duplas Draw Modal */}
      {isSuper8dDrawModalOpen && selectedCategory && (
        <Super8DuplasDrawModal
          isOpen={isSuper8dDrawModalOpen}
          category={selectedCategory}
          categoryEntries={categoryEntries}
          groupsPerBracket={event.groupsPerBracket ?? 2}
          initialDrawType={event.bracketDrawType}
          onClose={() => setIsSuper8dDrawModalOpen(false)}
          onConfirm={handleConfirmSuper8DuplasDraw}
        />
      )}
    </div>
  );
};
