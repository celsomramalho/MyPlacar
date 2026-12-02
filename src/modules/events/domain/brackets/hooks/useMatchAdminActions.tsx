import React, { useRef, useState, type Dispatch, type SetStateAction } from 'react';
import type { Firestore } from 'firebase/firestore';
import {
  minifyPairForStorage,
  resolveCategoryDuplaType,
  type EventCategory,
  type MatchSetScore,
  type TournamentEntry,
  type TournamentEvent,
  type TournamentMatch,
  type TournamentPair,
} from '@modules/events/types';
import type { ModalConfig } from '@modules/ui/types';
import { getDb } from '@infra/firebase';
import { updateEvent } from '@infra/firebase/events';
import {
  createManualMatch,
  generateSystemMatchesForCategory,
  pairsSharePlayer,
} from '../engine/bracketGenerator';
import { parseMatchSets, isSetScoreComplete } from '../engine/matchScoreEngine';
import { updatePlayoffProgression } from '../engine/bracketProgressionEngine';
import {
  generateSuper8MatchesForCategory,
  generateSuper8DuplasMatchesForCategory,
} from '@modules/events/services/matchGenerator';
import { exportCategoryMatchesBlankPdf } from '@modules/events/services/tournamentPdfExport';
import { exportEventCalculationWorkbook } from '@modules/events/services/calculationWorksheetExcel';
import { resolveMatchRules } from '@modules/events/domain/rules/eventMatchRules';
import { isIndividualScoreCategory } from '@modules/events/services/eventTypeHelpers';

interface UseMatchAdminActionsOptions {
  event: TournamentEvent;
  selectedCategory?: EventCategory;
  categoryEntries: TournamentEntry[];
  categoryPairs: TournamentPair[];
  categoryMatches: TournamentMatch[];
  pairs: TournamentPair[];
  pairsById: Record<string, TournamentPair>;
  matches: TournamentMatch[];
  selectedTeamIds: Set<string>;
  totalSets: number;
  isRanking: boolean;
  isSuper8: boolean;
  isSuper8Duplas: boolean;
  onUpdateEvent: (event: TournamentEvent) => void;
  setSelectedTeamIds: Dispatch<SetStateAction<Set<string>>>;
  setModalConfig: Dispatch<SetStateAction<ModalConfig | null>>;
}

export function useMatchAdminActions({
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
}: UseMatchAdminActionsOptions) {
  const [isSuper8dDrawModalOpen, setIsSuper8dDrawModalOpen] = useState(false);
  const [scoreSaveStatusByMatchId, setScoreSaveStatusByMatchId] = useState<Record<string, 'saved' | 'saving' | 'error'>>({});
  const setMatchSaveStatus = (matchId: string, status: 'saved' | 'saving' | 'error') => setScoreSaveStatusByMatchId((current) => ({ ...current, [matchId]: status }));
  const saveMatchesTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const getRulesForPhase = (phase?: string) => resolveMatchRules(
    event.sportRules,
    phase,
    (event.setsCount || event.config?.sets || totalSets) as 1 | 3 | 5,
    Number(event.gamesPerSet || event.config?.gamesPerSet || (event.eventType === 'Super 8' ? 4 : 6)),
    event.sportId || event.config?.sportType || selectedCategory?.sportId
  );
  const getGamesPerSet = (phase?: string) => getRulesForPhase(phase).gamesPerSet;
  const isTotalGamesSet = (phase?: string) => {
    const rules = getRulesForPhase(phase);
    return (event.sportId || event.config?.sportType || selectedCategory?.sportId) === 'beach-tennis' && rules.gamesPerSet === 7;
  };

  const shuffle = <T,>(items: T[]): T[] => {
    const result = [...items];
    for (let i = result.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [result[i], result[j]] = [result[j], result[i]];
    }
    return result;
  };

  const persistPatch = async (
    patch: Partial<TournamentEvent>,
    errorMessage: string
  ) => {
    const db = getDb();
    if (!db) return;
    try {
      await updateEvent(db as Firestore, event.pin, patch as any);
    } catch (err) {
      console.error(errorMessage, err);
    }
  };

  const handleCreateManualMatch = async () => {
    if (selectedTeamIds.size !== 2 || !selectedCategory) return;
    const [t1Id, t2Id] = Array.from(selectedTeamIds);
    const p1 = pairs.find((p) => p.id === t1Id);
    const p2 = pairs.find((p) => p.id === t2Id);
    if (!p1 || !p2) return;

    // Impedir partida se algum jogador estiver nos dois times
    if (pairsSharePlayer(p1, p2)) {
      setModalConfig({
        title: 'Jogador duplicado',
        message: 'Não é possível formar uma partida com o mesmo jogador nos dois times.',
        onConfirm: () => setModalConfig(null),
      });
      return;
    }

    const rankingMatchesLimit = Number(event.rankingMatchesPerTeam || 0);
    if (isRanking && rankingMatchesLimit > 0) {
      const isFree = resolveCategoryDuplaType(selectedCategory, 'ranking') === 'Livre';
      const blockedPair = [p1, p2].find((pair) => {
        const playerKeys = new Set([pair.p1, pair.p2].map((entry) =>
          (entry.email || entry.pin || '').toLowerCase().trim()
        ));
        const playedMatches = categoryMatches.filter((match) => {
          if (!isFree) return match.pair1Id === pair.id || match.pair2Id === pair.id;
          return [match.pair1, match.pair2].some((matchPair) => matchPair &&
            [matchPair.p1, matchPair.p2].some((entry) => playerKeys.has((entry.email || entry.pin || '').toLowerCase().trim()))
          );
        });
        return playedMatches.length >= rankingMatchesLimit;
      });
      if (blockedPair) {
        setModalConfig({
          title: 'Limite de partidas atingido',
          message: `${blockedPair.teamCode || 'Este time'} já atingiu o limite de ${rankingMatchesLimit} ${rankingMatchesLimit === 1 ? 'partida permitida' : 'partidas permitidas'}.`,
          onConfirm: () => setModalConfig(null),
        });
        return;
      }
    }

    const newMatch = createManualMatch(p1, p2, selectedCategory, matches);
    if (isRanking) {
      newMatch.phase = 'ranking';
    }
    const nextMatches = [...matches, newMatch];

    onUpdateEvent({ ...event, matches: nextMatches });
    setSelectedTeamIds(new Set());
    await persistPatch(
      { matches: nextMatches },
      'Erro ao salvar partida manual no Firestore:'
    );
  };

  const handleGenerateSystemMatches = async () => {
    if (!selectedCategory) return;

    const activeCategoryEntries = categoryEntries.filter(
      (entry) => !entry.disabled && entry.paymentStatus !== 'Cancelado'
    );
    const canceledEntryKeys = new Set(categoryEntries
      .filter((entry) => entry.disabled || entry.paymentStatus === 'Cancelado')
      .flatMap((entry) => [
      entry.email ? `email:${entry.email.toLowerCase().trim()}` : '',
      entry.pin ? `pin:${entry.pin.toUpperCase().trim()}` : '',
      ]).filter(Boolean));
    const activeCategoryPairs = categoryPairs.filter((pair) => {
      const players = [pair.p1, pair.p2].filter(Boolean);
      return players.every((player) => {
        const emailKey = player.email ? `email:${player.email.toLowerCase().trim()}` : '';
        const pinKey = player.pin ? `pin:${player.pin.toUpperCase().trim()}` : '';
        return !player.disabled && player.paymentStatus !== 'Cancelado' &&
          !(emailKey && canceledEntryKeys.has(emailKey)) &&
          !(pinKey && canceledEntryKeys.has(pinKey));
      });
    });

    if (isSuper8Duplas) {
      setIsSuper8dDrawModalOpen(true);
      return;
    }

    let newCategoryMatches: TournamentMatch[] = [];
    let newCategoryPairs: TournamentPair[] = [];
    let nextPairs = pairs;
    const systemMatchDraw = event.matchDrawType === 'Sistema';
    const systemBracketDraw = event.bracketDrawType === 'Sistema';
    const scoreByParticipant = isIndividualScoreCategory(selectedCategory, event);
    if (isSuper8) {
      const drawEntries = (systemMatchDraw || systemBracketDraw) &&
        (scoreByParticipant || (!scoreByParticipant && activeCategoryPairs.length < 2))
        ? shuffle(activeCategoryEntries)
        : activeCategoryEntries;
      const drawPairs = (systemMatchDraw || systemBracketDraw) && !scoreByParticipant
        ? shuffle(activeCategoryPairs)
        : activeCategoryPairs;
      const drawAllPairs = !scoreByParticipant
        ? [...pairs.filter((pair) => pair.categoryId !== selectedCategory.id), ...drawPairs]
        : pairs;
      const result = generateSuper8MatchesForCategory(
        selectedCategory,
        drawEntries,
        matches,
        drawAllPairs
      );
      newCategoryMatches = result.matches;
      newCategoryPairs = result.pairs;
      if (!scoreByParticipant && drawPairs.length > 0) {
        nextPairs = drawAllPairs;
      }
    } else {
      let drawCategoryPairs = activeCategoryPairs;
      if (systemBracketDraw || systemMatchDraw) {
        let pairsForDraw = activeCategoryPairs;
        if (systemBracketDraw && activeCategoryPairs.length > 1) {
          const shuffledPairs = shuffle(activeCategoryPairs);
          const bracketOneCount = Math.ceil(shuffledPairs.length / 2);
          pairsForDraw = shuffledPairs.map((pair, index) => ({
            ...pair,
            bracket: (index < bracketOneCount ? 1 : 2) as 1 | 2,
            bracketOrder: index < bracketOneCount
              ? index + 1
              : index - bracketOneCount + 1,
          }));
        }
        const shuffledByBracket = [1, 2].flatMap((bracket) =>
          (systemMatchDraw
            ? shuffle(pairsForDraw.filter((pair) => (pair.bracket ?? 1) === bracket))
            : pairsForDraw.filter((pair) => (pair.bracket ?? 1) === bracket)
          ).map((pair, index) => ({ ...pair, bracketOrder: index + 1 }))
        );
        const drawnById = new Map(shuffledByBracket.map((pair) => [pair.id, pair]));
        drawCategoryPairs = pairsForDraw.map((pair) => drawnById.get(pair.id) || pair);
        nextPairs = pairs.map((pair) => drawnById.get(pair.id) || pair);
      }
      newCategoryMatches = generateSystemMatchesForCategory(
        selectedCategory,
        drawCategoryPairs,
        matches
      );
    }

    if (newCategoryMatches.length === 0) {
      const message = isSuper8
        ? 'Não há atletas disponíveis suficientes nesta categoria para gerar partidas. Confira as inscrições ativas.'
        : 'Nenhuma partida foi criada. Forme pelo menos dois times nesta categoria antes de gerar as partidas.';
      setModalConfig({
        title: 'Não foi possível gerar partidas',
        message,
        onConfirm: () => setModalConfig(null),
        variant: 'info',
      });
      return;
    }

    const otherMatches = matches.filter(
      (m) =>
        m.categoryId !== selectedCategory.id &&
        !pairs.some(
          (p) =>
            (p.id === m.pair1Id || p.id === m.pair2Id) &&
            p.categoryId === selectedCategory.id
        )
    );

    const scheduledCategoryMatches = newCategoryMatches.map((match) => ({
      ...match,
      matchDate: selectedCategory.startDate || match.matchDate,
    }));
    const nextMatches = [...otherMatches, ...scheduledCategoryMatches];

    if (newCategoryPairs && newCategoryPairs.length > 0) {
      const otherPairs = pairs.filter((p) => p.categoryId !== selectedCategory.id);
      nextPairs = [...otherPairs, ...newCategoryPairs];
    }

    onUpdateEvent({ ...event, matches: nextMatches, pairs: nextPairs });
    await persistPatch(
      { matches: nextMatches, pairs: nextPairs },
      'Erro ao gerar partidas pelo sistema no Firestore:'
    );
  };

  const handleConfirmSuper8DuplasDraw = async (
    orderedPlayers: TournamentEntry[]
  ) => {
    if (!selectedCategory) return;
    const canceledEntryKeys = new Set(categoryEntries
      .filter((entry) => entry.disabled || entry.paymentStatus === 'Cancelado')
      .flatMap((entry) => [
        entry.email ? `email:${entry.email.toLowerCase().trim()}` : '',
        entry.pin ? `pin:${entry.pin.toUpperCase().trim()}` : '',
      ]).filter(Boolean));
    const activePlayers = orderedPlayers.filter((entry) => {
      if (entry.disabled || entry.paymentStatus === 'Cancelado') return false;
      const emailKey = entry.email ? `email:${entry.email.toLowerCase().trim()}` : '';
      const pinKey = entry.pin ? `pin:${entry.pin.toUpperCase().trim()}` : '';
      return !(emailKey && canceledEntryKeys.has(emailKey)) && !(pinKey && canceledEntryKeys.has(pinKey));
    });
    const groupsPerBracket = event.groupsPerBracket ?? 2;
    const newCategoryMatches = generateSuper8DuplasMatchesForCategory(
      selectedCategory,
      activePlayers,
      groupsPerBracket,
      matches
    );

    const otherMatches = matches.filter(
      (m) =>
        m.categoryId !== selectedCategory.id &&
        !pairs.some(
          (p) =>
            (p.id === m.pair1Id || p.id === m.pair2Id) &&
            p.categoryId === selectedCategory.id
        )
    );

    const scheduledCategoryMatches = newCategoryMatches.map((match) => ({
      ...match,
      matchDate: selectedCategory.startDate || match.matchDate,
    }));
    const nextMatches = [...otherMatches, ...scheduledCategoryMatches];
    onUpdateEvent({ ...event, matches: nextMatches });
    setIsSuper8dDrawModalOpen(false);
    await persistPatch(
      { matches: nextMatches },
      'Erro ao gerar partidas de Super 8 duplas no Firestore:'
    );
  };

  const handleDeleteMatch = (matchId: string) => {
    setModalConfig({
      title: 'Excluir partida?',
      message: 'Tem certeza que deseja excluir esta partida?',
      confirmLabel: 'Excluir',
      variant: 'danger',
      onConfirm: async () => {
        setModalConfig(null);
        const nextMatches = matches.filter((m) => m.id !== matchId);
        onUpdateEvent({ ...event, matches: nextMatches });
        await persistPatch(
          { matches: nextMatches },
          'Erro ao excluir partida no Firestore:'
        );
      },
      onCancel: () => setModalConfig(null),
    });
  };

  const handleDeleteAllCategoryMatches = () => {
    if (!selectedCategory) return;
    setModalConfig({
      title: 'Limpar todos os confrontos?',
      message: `Deseja apagar todos os jogos gerados da categoria "${selectedCategory.name}"?`,
      confirmLabel: 'Limpar tudo',
      variant: 'danger',
      onConfirm: async () => {
        setModalConfig(null);
        const remainingMatches = matches.filter(
          (m) =>
            m.categoryId !== selectedCategory.id &&
            !pairs.some(
              (p) =>
                (p.id === m.pair1Id || p.id === m.pair2Id) &&
                p.categoryId === selectedCategory.id
            )
        );
        onUpdateEvent({ ...event, matches: remainingMatches });
        await persistPatch(
          { matches: remainingMatches },
          'Erro ao limpar partidas da categoria no Firestore:'
        );
      },
      onCancel: () => setModalConfig(null),
    });
  };

  const handleScoreInputChange = (
    matchId: string,
    setIndex: number,
    player: 'p1' | 'p2',
    rawVal: string
  ) => {
    const nextMatches = matches.map((m) => {
      if (m.id !== matchId) return m;
      const gamesPerSet = getGamesPerSet(m.phase);
      const totalGamesSet = isTotalGamesSet(m.phase);

      const currentScores: MatchSetScore[] = Array.from(
        { length: totalSets },
        (_, i) => {
          const existing = m.scores?.[i] || {};
          return {
            ...existing,
            p1: existing.p1 !== undefined ? existing.p1 : null,
            p2: existing.p2 !== undefined ? existing.p2 : null,
            gameP1: existing.gameP1 || '0',
            gameP2: existing.gameP2 || '0',
          };
        }
      );

      const parsedNum = rawVal.trim() === '' ? null : parseInt(rawVal, 10);
      const val = isNaN(parsedNum as number) ? null : parsedNum;

      currentScores[setIndex] = {
        ...currentScores[setIndex],
        [player]: val,
      };

      let setsWon1 = 0;
      let setsWon2 = 0;
      const resultParts: string[] = [];
      let hasAnyScore = false;

      currentScores.forEach((s) => {
        if (
          s.p1 !== null &&
          s.p1 !== undefined &&
          s.p2 !== null &&
          s.p2 !== undefined
        ) {
          resultParts.push(`${s.p1}/${s.p2}`);
          hasAnyScore = true;
          const n1 = Number(s.p1);
          const n2 = Number(s.p2);
          const rules = getRulesForPhase(m.phase);
          const complete = isSetScoreComplete(n1, n2, gamesPerSet, { isTotalGamesSet: totalGamesSet, tieBreak: rules.tieBreak, tieBreakAt: rules.tieBreakAt });
          if (complete && n1 > n2) {
            setsWon1 += 1;
          } else if (complete && n2 > n1) {
            setsWon2 += 1;
          }
        } else if (s.p1 !== null || s.p2 !== null || (s.gameP1 && s.gameP1 !== '0') || (s.gameP2 && s.gameP2 !== '0')) {
          hasAnyScore = true;
        }
      });

      let status: 'waiting' | 'live' | 'finished' =
        m.status === 'finished'
          ? 'finished'
          : m.court || hasAnyScore
            ? 'live'
            : 'waiting';
      let winnerPairId: string | undefined = m.scoreCorrectionOpen ? undefined : m.winnerPairId;
      let loserPairId: string | undefined = m.scoreCorrectionOpen ? undefined : m.loserPairId;

      if (status === 'finished') {
        if (setsWon1 > setsWon2) {
          winnerPairId = m.pair1Id;
          loserPairId = m.pair2Id;
        } else if (setsWon2 > setsWon1) {
          winnerPairId = m.pair2Id;
          loserPairId = m.pair1Id;
        }
      }

      return {
        ...m,
        scores: currentScores,
        result: resultParts.join(' '),
        status,
        winnerPairId,
        loserPairId,
      };
    });

    onUpdateEvent({ ...event, matches: nextMatches });

    if (saveMatchesTimeoutRef.current) clearTimeout(saveMatchesTimeoutRef.current);
    setMatchSaveStatus(matchId, 'saving');
    saveMatchesTimeoutRef.current = setTimeout(async () => {
      const db = getDb();
      if (!db) { setMatchSaveStatus(matchId, 'error'); return; }
      try {
        await updateEvent(db as Firestore, event.pin, { matches: nextMatches });
        setMatchSaveStatus(matchId, 'saved');
      } catch (err) {
        console.error('Erro ao salvar placar no Firestore debounce:', err);
        setMatchSaveStatus(matchId, 'error');
      }
    }, 1000);
  };

  const handleScoreUndoChange = (
    matchId: string,
    setIndex: number,
    p1Val: string,
    p2Val: string,
    gameP1 = '0',
    gameP2 = '0',
    servingOrderOffset?: number | null
  ) => {
    const toVal = (raw: string) => {
      const n = parseInt(raw, 10);
      return isNaN(n) ? null : n;
    };

    const nextMatches = matches.map((m) => {
      if (m.id !== matchId) return m;
      const gamesPerSet = getGamesPerSet(m.phase);
      const totalGamesSet = isTotalGamesSet(m.phase);

      const currentScores: MatchSetScore[] = Array.from(
        { length: Math.max(totalSets, m.scores?.length || 0) },
        (_, i) => {
          const existing = m.scores?.[i] || {};
          return {
            p1: existing.p1 !== undefined ? existing.p1 : null,
            p2: existing.p2 !== undefined ? existing.p2 : null,
            gameP1: existing.gameP1 || '0',
            gameP2: existing.gameP2 || '0',
          };
        }
      );

      currentScores[setIndex] = {
        ...currentScores[setIndex],
        p1: toVal(p1Val),
        p2: toVal(p2Val),
        gameP1,
        gameP2,
      };

      let setsWon1 = 0;
      let setsWon2 = 0;
      const resultParts: string[] = [];
      let hasAnyScore = false;

      currentScores.forEach((s) => {
        if (
          s.p1 !== null &&
          s.p1 !== undefined &&
          s.p2 !== null &&
          s.p2 !== undefined
        ) {
          resultParts.push(`${s.p1}/${s.p2}`);
          hasAnyScore = true;
          const n1 = Number(s.p1);
          const n2 = Number(s.p2);
          const rules = getRulesForPhase(m.phase);
          const complete = isSetScoreComplete(n1, n2, gamesPerSet, { isTotalGamesSet: totalGamesSet, tieBreak: rules.tieBreak, tieBreakAt: rules.tieBreakAt });
          if (complete && n1 > n2) {
            setsWon1 += 1;
          } else if (complete && n2 > n1) {
            setsWon2 += 1;
          }
        } else if (s.p1 !== null || s.p2 !== null || (s.gameP1 && s.gameP1 !== '0') || (s.gameP2 && s.gameP2 !== '0')) {
          hasAnyScore = true;
        }
      });

      let status: 'waiting' | 'live' | 'finished' =
        m.status === 'finished'
          ? 'finished'
          : m.court || hasAnyScore
            ? 'live'
            : 'waiting';
      let winnerPairId: string | undefined = m.scoreCorrectionOpen ? undefined : m.winnerPairId;
      let loserPairId: string | undefined = m.scoreCorrectionOpen ? undefined : m.loserPairId;

      if (status === 'finished') {
        if (setsWon1 > setsWon2) {
          winnerPairId = m.pair1Id;
          loserPairId = m.pair2Id;
        } else if (setsWon2 > setsWon1) {
          winnerPairId = m.pair2Id;
          loserPairId = m.pair1Id;
        }
      }

      return {
        ...m,
        scores: currentScores,
        result: resultParts.join(' '),
        status,
        winnerPairId,
        loserPairId,
        servingOrderOffset: servingOrderOffset === null ? undefined : servingOrderOffset ?? m.servingOrderOffset,
      };
    });

    onUpdateEvent({ ...event, matches: nextMatches });

    if (saveMatchesTimeoutRef.current) clearTimeout(saveMatchesTimeoutRef.current);
    setMatchSaveStatus(matchId, 'saving');
    saveMatchesTimeoutRef.current = setTimeout(async () => {
      const db = getDb();
      if (!db) { setMatchSaveStatus(matchId, 'error'); return; }
      try {
        await updateEvent(db as Firestore, event.pin, { matches: nextMatches });
        setMatchSaveStatus(matchId, 'saved');
      } catch (err) {
        console.error('Erro ao salvar placar no Firestore debounce:', err);
        setMatchSaveStatus(matchId, 'error');
      }
    }, 1000);
  };

  const persistMatchControls = async (nextMatches: TournamentMatch[]) => {
    if (saveMatchesTimeoutRef.current) {
      clearTimeout(saveMatchesTimeoutRef.current);
      saveMatchesTimeoutRef.current = null;
    }
    onUpdateEvent({ ...event, matches: nextMatches });
    await persistPatch({ matches: nextMatches }, 'Erro ao salvar controles da partida no Firestore:');
  };

  const handleServeSettingsChange = (
    matchId: string,
    settings: Partial<Pick<TournamentMatch, 'servingOrderOffset' | 'serveOrderP1Reversed' | 'serveOrderP2Reversed'>>
  ) => {
    const nextMatches = matches.map((m) => m.id === matchId ? { ...m, ...settings } : m);
    void persistMatchControls(nextMatches);
  };

  const handleResetMatch = (matchId: string) => {
    const nowIso = new Date().toISOString();
    const nextMatches = matches.map((m) => {
      if (m.id !== matchId) return m;
      const rules = getRulesForPhase(m.phase);
      return {
        ...m,
        scores: Array.from({ length: m.scores?.length || rules.setsCount }, () => ({ p1: 0, p2: 0, gameP1: '0', gameP2: '0' })),
        result: '',
        status: m.court || m.status === 'live' ? 'live' as const : 'waiting' as const,
        startedAt: m.court || m.status === 'live' ? nowIso : undefined,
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
    const nextMatches = matches.map((m) =>
      m.id !== matchId ? m : { ...m, matchDate: dateVal || undefined }
    );
    onUpdateEvent({ ...event, matches: nextMatches });

    if (saveMatchesTimeoutRef.current) clearTimeout(saveMatchesTimeoutRef.current);
    saveMatchesTimeoutRef.current = setTimeout(async () => {
      await persistPatch(
        { matches: nextMatches },
        'Erro ao salvar data da partida no Firestore:'
      );
    }, 600);
  };

  const handleFinishMatch = async (matchId: string) => {
    const nowIso = new Date().toISOString();

    const nextMatches = matches.map((m) => {
      if (m.id !== matchId) return m;
      const gamesPerSet = getGamesPerSet(m.phase);
      const totalGamesSet = isTotalGamesSet(m.phase);
      const { setsWon1, setsWon2, scores } = parseMatchSets(
        m,
        totalSets,
        gamesPerSet,
        { isTotalGamesSet: totalGamesSet, tieBreak: getRulesForPhase(m.phase).tieBreak, tieBreakAt: getRulesForPhase(m.phase).tieBreakAt }
      );
      let winnerPairId = m.winnerPairId;
      let loserPairId = m.loserPairId;

      if (setsWon1 > setsWon2) {
        winnerPairId = m.pair1Id;
        loserPairId = m.pair2Id;
      } else if (setsWon2 > setsWon1) {
        winnerPairId = m.pair2Id;
        loserPairId = m.pair1Id;
      } else if (scores[0]?.p1 !== null && scores[0]?.p2 !== null) {
        const n1 = Number(scores[0]?.p1 ?? 0);
        const n2 = Number(scores[0]?.p2 ?? 0);
        if (n1 > n2) {
          winnerPairId = m.pair1Id;
          loserPairId = m.pair2Id;
        } else if (n2 > n1) {
          winnerPairId = m.pair2Id;
          loserPairId = m.pair1Id;
        }
      }

      const p1Obj =
        m.pair1 || (m.pair1Id ? pairs.find((p) => p.id === m.pair1Id) : undefined);
      const p2Obj =
        m.pair2 || (m.pair2Id ? pairs.find((p) => p.id === m.pair2Id) : undefined);

      const hasQueueTiming = m.queueTimingTracked === true || Boolean(
        m.court || m.courtStartedAt || m.warmupStartedAt || m.scoreStartedAt
      );
      let durationMinutes: number | undefined = undefined;
      if (hasQueueTiming && !m.scoreCorrectionOpen && m.startedAt) {
        const startMs = new Date(m.startedAt).getTime();
        const endMs = new Date(nowIso).getTime();
        if (!isNaN(startMs) && !isNaN(endMs) && endMs >= startMs) {
          durationMinutes = Math.max(1, Math.round((endMs - startMs) / 60000));
        }
      }

      return {
        ...m,
        status: 'finished' as const,
        scoreCorrectionOpen: false,
        winnerPairId: winnerPairId || m.pair1Id,
        loserPairId: loserPairId || m.pair2Id,
        pair1: p1Obj ? minifyPairForStorage(p1Obj) : m.pair1,
        pair2: p2Obj ? minifyPairForStorage(p2Obj) : m.pair2,
        finishedAt: m.scoreCorrectionOpen
          ? m.finishedAt
          : hasQueueTiming
            ? nowIso
            : undefined,
        durationMinutes: m.scoreCorrectionOpen
          ? m.durationMinutes
          : hasQueueTiming
            ? durationMinutes ?? m.durationMinutes
            : undefined,
      };
    });

    const progressedMatches = isRanking
      ? nextMatches
      : updatePlayoffProgression(pairs, nextMatches);
    onUpdateEvent({ ...event, matches: progressedMatches, pairs });
    await persistPatch(
      { matches: progressedMatches },
      'Erro ao finalizar partida no Firestore:'
    );
  };

  const handleFinishMatchWithValidation = (matchId: string) => {
    const setsToWin = Math.ceil(totalSets / 2);

    const match = matches.find((m) => m.id === matchId);
    if (!match) return;
    const gamesPerSet = getGamesPerSet(match.phase);
    const totalGamesSet = isTotalGamesSet(match.phase);

    if (!match.matchDate) {
      setModalConfig({
        title: 'Data obrigatória',
        message: 'Informe a data da partida antes de finalizar.',
        onConfirm: () => setModalConfig(null),
        variant: 'info',
      });
      return;
    }

    const { scores, setsWon1, setsWon2 } = parseMatchSets(
      match,
      totalSets,
      gamesPerSet,
      { isTotalGamesSet: totalGamesSet, tieBreak: getRulesForPhase(match.phase).tieBreak, tieBreakAt: getRulesForPhase(match.phase).tieBreakAt }
    );

    const hasAnyScore = scores.some((s) => s.p1 !== null || s.p2 !== null);
    if (!hasAnyScore) {
      setModalConfig({
        title: 'Placar não informado',
        message: 'Digite o placar antes de finalizar a partida.',
        onConfirm: () => setModalConfig(null),
        variant: 'info',
      });
      return;
    }

    if (isRanking) {
      handleFinishMatch(matchId);
      return;
    }

    const scoreWarnings: string[] = [];
    scores.forEach((s, idx) => {
      if (s.p1 === null || s.p2 === null) return;
      const n1 = Number(s.p1);
      const n2 = Number(s.p2);
      const maxScore = Math.max(n1, n2);
      const minScore = Math.min(n1, n2);
      if (totalGamesSet) {
        if (n1 + n2 !== gamesPerSet) {
          scoreWarnings.push(`Set ${idx + 1}: a soma precisa ser exatamente ${gamesPerSet} games`);
        }
      } else if (maxScore < gamesPerSet) {
        scoreWarnings.push(
          `Set ${idx + 1}: vencedor tem ${maxScore} games, esperado ${gamesPerSet}`
        );
      } else if (
        maxScore > gamesPerSet &&
        !(maxScore === gamesPerSet + 1 && minScore === gamesPerSet - 1)
      ) {
        scoreWarnings.push(
          `Set ${idx + 1}: placar ${n1}x${n2} parece inválido para ${gamesPerSet} games por set`
        );
      }
    });

    const winnerDefined = setsWon1 >= setsToWin || setsWon2 >= setsToWin;
    if (!winnerDefined && totalSets > 1) {
      scoreWarnings.push(
        `Nenhum time atingiu ${setsToWin} set(s) para vencer (melhor de ${totalSets})`
      );
    }

    if (scoreWarnings.length > 0) {
      setModalConfig({
        title: 'Placar irregular',
        message: (
          <>
            <span className="block font-bold mb-2">
              O placar informado parece incorreto:
            </span>
            {scoreWarnings.map((w, i) => (
              <span key={i} className="block text-sm text-slate-700">
                • {w}
              </span>
            ))}
            <span className="block mt-3 text-sm">
              Deseja finalizar mesmo assim?
            </span>
          </>
        ),
        confirmLabel: 'Finalizar assim mesmo',
        cancelLabel: 'Corrigir placar',
        onConfirm: () => {
          setModalConfig(null);
          handleFinishMatch(matchId);
        },
        onCancel: () => setModalConfig(null),
        variant: 'danger',
      });
      return;
    }

    handleFinishMatch(matchId);
  };

  const handleReopenMatch = async (matchId: string) => {
    const targetMatch = matches.find((m) => m.id === matchId);
    const nextMatches = matches.map((m) => {
      if (m.id !== matchId) return m;
      return {
        ...m,
        status: 'finished' as const,
        scoreCorrectionOpen: true,
      };
    });

    let nextPairs = pairs;
    if (isRanking && targetMatch) {
      const toAdd = [targetMatch.pair1, targetMatch.pair2].filter(
        (p): p is TournamentPair =>
          Boolean(p && !pairs.some((ep) => ep.id === p.id))
      );
      if (toAdd.length > 0) {
        nextPairs = [...pairs, ...toAdd.map(minifyPairForStorage)];
      }
    }

    const progressedMatches = isRanking
      ? nextMatches
      : updatePlayoffProgression(nextPairs, nextMatches);
    onUpdateEvent({ ...event, matches: progressedMatches, pairs: nextPairs });
    await persistPatch(
      { matches: progressedMatches, pairs: nextPairs },
      'Erro ao reabrir partida no Firestore:'
    );
  };

  const handleGenerateBlankPdf = () => {
    if (!selectedCategory) return;
    exportCategoryMatchesBlankPdf(
      event,
      selectedCategory,
      categoryMatches,
      pairsById,
      categoryEntries,
      categoryPairs
    );
  };

  const handleGenerateCalculationExcel = () => {
    exportEventCalculationWorkbook(
      event,
      event.categories || [],
      event.entries || [],
      event.pairs || [],
      event.matches || []
    );
  };

  return {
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
  };
}
