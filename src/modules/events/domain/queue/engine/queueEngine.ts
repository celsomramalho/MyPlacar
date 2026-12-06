/**
 * Domínio: Fila de Quadras — Engine Puro (sem React, sem Firebase)
 *
 * Contém toda a lógica de negócio para calcular:
 *   A. Estado das quadras (livre / ocupada / interditada)
 *   B. Ordenação circular por chave e prioridade de categoria
 *   C. Status semáforo de cada partida (verde / amarelo / cinza / vermelho)
 *   D. Estimativas de tempo de chamada e duração
 *
 * Extraído de src/modules/events/services/queueManager.ts na Fase 2 da
 * refatoração por domínio — ver docs/PLANO_REFATORACAO_FILA_QUADRAS.md
 *
 * @pure — todas as funções exportadas são determinísticas e sem efeitos colaterais.
 */

import type { TournamentEvent, TournamentMatch, TournamentPair, EventCategory } from '@modules/events/types';
import type {
  CourtState,
  QueueMatchItem,
  QueueCalculationResult,
  MatchDurationStats,
} from '../types';
import { resolveCourtMinutes } from '@modules/events/domain/rules/eventMatchRules';

// ─── Helpers Internos ────────────────────────────────────────────────────────

/** Retorna o identificador numérico da rodada a partir da fase da partida. */
function getRoundNumber(phase?: string): number | null {
  if (!phase) return null;
  const match = phase.toLowerCase().match(/(?:^|[_\s-])rodada[_\s-]*(\d+)|(?:^|[_\s-])round[_\s-]*(\d+)|(?:^|_)r(\d+)(?:_|$)/i);
  const round = match?.[1] || match?.[2] || match?.[3];
  return round ? Number(round) : null;
}

/** Conta rodadas concluídas em sequência, exigindo que todos os jogos da rodada estejam finalizados. */
function getCompletedRounds(categoryId: string, matches: TournamentMatch[]): number {
  const matchesByRound = new Map<number, TournamentMatch[]>();
  for (const match of matches) {
    if (match.categoryId !== categoryId) continue;
    const round = getRoundNumber(match.phase);
    if (round === null) continue;
    if (!matchesByRound.has(round)) matchesByRound.set(round, []);
    matchesByRound.get(round)!.push(match);
  }
  let completedRounds = 0;
  while (true) {
    const roundMatches = matchesByRound.get(completedRounds + 1);
    if (!roundMatches?.length || roundMatches.some((match) => match.status !== 'finished')) break;
    completedRounds += 1;
  }
  return completedRounds;
}

/** Normaliza o identificador de uma chave para ordenação circular (chave1 → 1, chave2 → 2). */
function getChaveNumber(phase?: string): number | null {
  if (!phase) return null;
  const lower = phase.toLowerCase().trim();
  const match = lower.match(/^chave\s*(\d+)$/);
  if (match) return parseInt(match[1], 10);
  return null;
}

/**
 * Obtém o nome de exibição do jogador, priorizando o nickname
 * registrado nas inscrições do evento.
 */
function getPlayerDisplayName(
  player?: { nickname?: string; name?: string; email?: string; pin?: string },
  entriesLookup?: { byEmail: Map<string, string>; byPin: Map<string, string> }
): string {
  if (!player) return '';
  if (player.email && entriesLookup?.byEmail.has(player.email.toLowerCase().trim())) {
    const nick = entriesLookup.byEmail.get(player.email.toLowerCase().trim());
    if (nick) return nick;
  }
  if (player.pin && entriesLookup?.byPin.has(player.pin.toLowerCase().trim())) {
    const nick = entriesLookup.byPin.get(player.pin.toLowerCase().trim());
    if (nick) return nick;
  }
  return player.nickname?.trim() || player.name?.trim() || 'Jogador';
}

/**
 * Extrai as chaves de identificação dos jogadores de uma partida
 * (email e pin) para detecção de conflito de atletas em quadra.
 */
function getMatchPlayerKeys(
  match: TournamentMatch,
  entriesLookup?: { byEmail: Map<string, string>; byPin: Map<string, string> }
): { key: string; name: string }[] {
  const players: { key: string; name: string }[] = [];

  const addPair = (pair?: typeof match.pair1) => {
    if (!pair) return;
    if (pair.p1) {
      const name = getPlayerDisplayName(pair.p1, entriesLookup);
      if (pair.p1.email) players.push({ key: pair.p1.email.toLowerCase().trim(), name });
      if (pair.p1.pin) players.push({ key: pair.p1.pin.toLowerCase().trim(), name });
      if (!pair.p1.email && !pair.p1.pin && name) players.push({ key: name.toLowerCase().trim(), name });
    }
    if (pair.p2) {
      const name = getPlayerDisplayName(pair.p2, entriesLookup);
      if (pair.p2.email) players.push({ key: pair.p2.email.toLowerCase().trim(), name });
      if (pair.p2.pin) players.push({ key: pair.p2.pin.toLowerCase().trim(), name });
      if (!pair.p2.email && !pair.p2.pin && name) players.push({ key: name.toLowerCase().trim(), name });
    }
  };

  addPair(match.pair1);
  addPair(match.pair2);

  return players;
}

/**
 * Resolve o label de fase de uma partida para exibição amigável.
 */
function resolvePhaseLabel(phase?: string): string {
  if (!phase) return '';
  if (phase === 'chave1') return 'Chave 1';
  if (phase === 'chave2') return 'Chave 2';
  if (phase === 'semifinal') return 'Semifinal';
  if (phase === 'final') return 'Final';
  if (phase === '3lugar') return '3º Lugar';
  if (phase.toLowerCase().startsWith('rodada')) {
    const num = phase.replace(/\D/g, '');
    return num ? `Rodada ${num}` : phase;
  }
  if (phase.startsWith('super8d_fase1_')) {
    const parts = phase.replace('super8d_fase1_', '').split('_r');
    const group = parts[0]?.toUpperCase() || '';
    const round = parts[1] || '';
    return `Grupo ${group}${round ? ` R${round}` : ''}`;
  }
  if (phase.startsWith('super8d_semi_ouro')) return `Semi Ouro ${phase.replace('super8d_semi_ouro_', '')}`;
  if (phase.startsWith('super8d_semi_prata')) return `Semi Prata ${phase.replace('super8d_semi_prata_', '')}`;
  if (phase === 'super8d_final_ouro') return 'Final Ouro';
  if (phase === 'super8d_3lugar_ouro') return '3º Ouro';
  if (phase === 'super8d_final_prata') return 'Final Prata';
  if (phase === 'super8d_3lugar_prata') return '3º Prata';
  return phase;
}

// ─── API Pública ─────────────────────────────────────────────────────────────

/**
 * Obtém o nome de exibição completo de uma dupla, priorizando os
 * nicknames registrados nas inscrições.
 */
export function getPairDisplayName(
  pair?: TournamentPair,
  fallback = 'Time',
  entriesLookup?: { byEmail: Map<string, string>; byPin: Map<string, string> }
): string {
  if (!pair) return fallback;
  const p1Name = getPlayerDisplayName(pair.p1, entriesLookup) || 'Jogador 1';
  const p2Name = pair.p2 ? getPlayerDisplayName(pair.p2, entriesLookup) : undefined;
  return p2Name ? `${p1Name} & ${p2Name}` : p1Name;
}

/**
 * Calcula a duração média real das partidas finalizadas do evento.
 * Usa durationMinutes quando disponível, ou startedAt/finishedAt.
 * Se não houver histórico, retorna estimativa com base no formato do evento.
 */
export function calculateAverageMatchDuration(
  matches: TournamentMatch[],
  event?: Pick<TournamentEvent, 'setsCount' | 'config' | 'eventType' | 'sportRules' | 'queueDurationHistoryResetAt'>
): MatchDurationStats {
  const resetAtMs = event?.queueDurationHistoryResetAt
    ? new Date(event.queueDurationHistoryResetAt).getTime()
    : undefined;
  const finishedWithDuration = matches.filter((m) => {
    if (m.status !== 'finished') return false;
    // Só medições iniciadas no fluxo de quadra entram na duração média da fila.
    // Campos de quadra também reconhecem partidas antigas anteriores ao marcador explícito.
    const hasQueueTiming = m.queueTimingTracked === true || Boolean(
      m.court || m.courtStartedAt || m.warmupStartedAt || m.scoreStartedAt
    );
    if (!hasQueueTiming) return false;
    if (resetAtMs !== undefined) {
      const finishedAtMs = m.finishedAt ? new Date(m.finishedAt).getTime() : NaN;
      if (!Number.isFinite(finishedAtMs) || finishedAtMs < resetAtMs) return false;
    }
    if (typeof m.courtDurationMinutes === 'number' && m.courtDurationMinutes > 0) return true;
    if (typeof m.durationMinutes === 'number' && m.durationMinutes > 0) return true;
    if (m.startedAt && m.finishedAt) {
      const s = new Date(m.startedAt).getTime();
      const f = new Date(m.finishedAt).getTime();
      return !isNaN(s) && !isNaN(f) && f > s;
    }
    return false;
  });

  if (finishedWithDuration.length > 0) {
    const totalMinutes = finishedWithDuration.reduce((acc, m) => {
      if (typeof m.courtDurationMinutes === 'number' && m.courtDurationMinutes > 0) {
        return acc + m.courtDurationMinutes;
      }
      if (typeof m.durationMinutes === 'number' && m.durationMinutes > 0) {
        return acc + m.durationMinutes;
      }
      const s = new Date(m.startedAt!).getTime();
      const f = new Date(m.finishedAt!).getTime();
      return acc + Math.max(1, Math.round((f - s) / 60000));
    }, 0);

    return {
      averageMinutes: Math.max(5, Math.round(totalMinutes / finishedWithDuration.length)),
      sampleCount: finishedWithDuration.length,
      isEstimated: false,
    };
  }

  // Fallback: duração estimada por formato
  const sets = event?.setsCount || event?.config?.sets || 1;
  const isSuper8 =
    event?.eventType === 'Super 8' ||
    event?.eventType === 'Super 8 individual' ||
    event?.config?.sportType === 'Super 8';

  let defaultDuration = resolveCourtMinutes(event?.sportRules).courtMinutes;
  if (!defaultDuration) defaultDuration = 25;
  if (!event?.sportRules && isSuper8) defaultDuration = 20;
  else if (!event?.sportRules && sets === 1) defaultDuration = 25;
  else if (!event?.sportRules && sets === 3) defaultDuration = 45;
  else if (!event?.sportRules && sets >= 5) defaultDuration = 75;

  return {
    averageMinutes: defaultDuration,
    sampleCount: 0,
    isEstimated: true,
  };
}

/**
 * Verifica se uma partida de fase avançada está bloqueada aguardando
 * o término da fase anterior na mesma categoria.
 *
 * @returns string com o motivo do bloqueio, ou null se liberada.
 */
export function isMatchBlockedByPreviousPhase(
  match: TournamentMatch,
  allMatches: TournamentMatch[]
): string | null {
  // Times ainda não definidos — aguardando fase anterior
  if (!match.pair1Id || !match.pair2Id || !match.pair1 || !match.pair2) {
    return 'Aguardando término da fase anterior';
  }

  const catMatches = allMatches.filter((m) =>
    match.categoryId ? m.categoryId === match.categoryId : true
  );

  const phase = match.phase?.toLowerCase().trim() || '';

  const isGroupPhase = (p?: string) =>
    p === 'chave1' || p === 'chave2' || (p != null && p.toLowerCase().startsWith('chave'));

  const groupMatches = catMatches.filter((m) => isGroupPhase(m.phase));
  const allGroupFinished =
    groupMatches.length > 0 && groupMatches.every((m) => m.status === 'finished');

  // Semifinal: todos os grupos devem ter terminado
  if (phase === 'semifinal') {
    if (!allGroupFinished) return 'Aguardando término da fase anterior';
  }

  // Final / 3º Lugar: semifinais (ou grupos se não houver semifinais) devem ter terminado
  if (phase === 'final' || phase === '3lugar') {
    const semiMatches = catMatches.filter((m) => m.phase === 'semifinal');
    if (semiMatches.length > 0) {
      if (!semiMatches.every((m) => m.status === 'finished')) {
        return 'Aguardando término da fase anterior';
      }
    } else if (!allGroupFinished) {
      return 'Aguardando término da fase anterior';
    }
  }

  // Quartas / Oitavas: grupos devem ter terminado
  if (phase === 'quartas' || phase === 'oitavas') {
    if (groupMatches.length > 0 && !groupMatches.every((m) => m.status === 'finished')) {
      return 'Aguardando término da fase anterior';
    }
  }

  return null;
}

/**
 * Calcula o estado completo da fila única e das quadras do evento.
 *
 * Regras de negócio:
 *   A. Estado das Quadras (Livre / Ocupada / Interditada)
 *   B. Ordenação da Fila (Prioridade de Categoria + Alternância Circular de Chaves)
 *   C. Limite de Partidas Visíveis: partidas configuradas por quadra × quadras efetivas
 *   D. Semáforo de Partidas na Fila (Verde / Amarela / Cinza / Vermelha)
 *   E. Estimativas de tempo de chamada e liberação de quadra
 */
export function calculateQueueState(event: TournamentEvent): QueueCalculationResult {
  const courtsCount = event.courtsCount ?? event.courtNames?.length ?? 0;
  const courtList: string[] =
    event.courtNames && event.courtNames.length > 0
      ? event.courtNames
      : courtsCount > 0
      ? Array.from({ length: courtsCount }, (_, i) => `Quadra ${i + 1}`)
      : [];

  const interdictedSet = new Set(event.interdictedCourts || []);
  const allMatches = event.matches || [];
  const categories = event.categories || [];
  const categoryMap = new Map<string, EventCategory>(categories.map((c) => [c.id, c]));

  // Lookup de nicknames a partir das inscrições
  const entries = event.entries || [];
  const entriesByEmail = new Map<string, string>();
  const entriesByPin = new Map<string, string>();
  for (const e of entries) {
    const nick = e.nickname?.trim() || e.name?.trim();
    if (nick) {
      if (e.email) entriesByEmail.set(e.email.toLowerCase().trim(), nick);
      if (e.pin) entriesByPin.set(e.pin.toLowerCase().trim(), nick);
    }
  }
  const entriesLookup = { byEmail: entriesByEmail, byPin: entriesByPin };

  const pairsById = new Map<string, TournamentPair>();
  for (const p of event.pairs || []) pairsById.set(p.id, p);

  // ─── 1. Mapeia partidas ao vivo e jogadores ocupados ──────────────────────

  const busyPlayersMap = new Map<string, { court: string; name: string }>();
  const courtLiveMatchMap = new Map<string, TournamentMatch>();

  for (const rawM of allMatches) {
    if (rawM.status === 'live' && rawM.court) {
      const court = rawM.court;
      const p1 = rawM.pair1 || (rawM.pair1Id ? pairsById.get(rawM.pair1Id) : undefined);
      const p2 = rawM.pair2 || (rawM.pair2Id ? pairsById.get(rawM.pair2Id) : undefined);
      const m = { ...rawM, pair1: p1, pair2: p2, court };
      courtLiveMatchMap.set(court, m);
      for (const p of getMatchPlayerKeys(m, entriesLookup)) {
        busyPlayersMap.set(p.key, { court, name: p.name });
      }
    }
  }

  const now = new Date();
  const durationStats = calculateAverageMatchDuration(allMatches, event);

  // Tempo configurado serve como base até haver partidas finalizadas com duração real de quadra.
  const configuredCourt = resolveCourtMinutes((event as any).sportRules);
  const hasConfiguredCourt = configuredCourt.courtMinutes > 0;
  // Minutos usados para simular ocupação de quadra na estimativa da fila
  const queueSlotMinutes = durationStats.sampleCount > 0
    ? durationStats.averageMinutes
    : hasConfiguredCourt
      ? configuredCourt.courtMinutes
      : durationStats.averageMinutes;

  // ─── 2. Estado de cada quadra ─────────────────────────────────────────────

  const courtStates: CourtState[] = courtList.map((courtName) => {
    if (interdictedSet.has(courtName)) {
      return { courtName, status: 'interdicted' };
    }
    const liveMatch = courtLiveMatchMap.get(courtName);
    if (liveMatch) {
      let remainingMinutes = queueSlotMinutes;
      const startedAt = liveMatch.courtStartedAt || liveMatch.startedAt;
      if (startedAt) {
        const startMs = new Date(startedAt).getTime();
        if (!isNaN(startMs)) {
          const elapsedMins = Math.floor((now.getTime() - startMs) / 60000);
          remainingMinutes = Math.max(2, queueSlotMinutes - elapsedMins);
        }
      }
      const finishDate = new Date(now.getTime() + remainingMinutes * 60000);
      return {
        courtName,
        status: 'busy',
        activeMatch: liveMatch,
        activeMatchCategory: liveMatch.categoryId ? categoryMap.get(liveMatch.categoryId) : undefined,
        startedAt,
        estimatedRemainingMinutes: remainingMinutes,
        estimatedFinishTimeStr: finishDate.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      };
    }
    return { courtName, status: 'free' };
  });

  const freeCourts = courtStates.filter((c) => c.status === 'free').map((c) => c.courtName);
  const interdictedCourtsCount = courtStates.filter((c) => c.status === 'interdicted').length;
  const busyCourtsCount = courtStates.filter((c) => c.status === 'busy').length;
  const freeCourtsCount = freeCourts.length;

  // ─── 3. Partidas pendentes ────────────────────────────────────────────────

  // Registros antigos podem estar marcados como live sem quadra; continuam na fila como aguardando.
  const pendingMatches = allMatches.filter((m) =>
    m.status !== 'finished' && !(m.status === 'live' && Boolean(m.court?.trim()))
  );

  // ─── 4. Ordenação por prioridade, alternando categorias e chaves ──────────

  const matchesByCategory = new Map<string, TournamentMatch[]>();
  for (const m of pendingMatches) {
    const catId = m.categoryId || '__no_category__';
    if (!matchesByCategory.has(catId)) matchesByCategory.set(catId, []);
    matchesByCategory.get(catId)!.push(m);
  }

  const sortedCategoryIds = Array.from(matchesByCategory.keys()).sort((a, b) => {
    const catA = categoryMap.get(a);
    const catB = categoryMap.get(b);
    const prioA = catA?.priority != null ? catA.priority : 9999;
    const prioB = catB?.priority != null ? catB.priority : 9999;
    if (prioA !== prioB) return prioA - prioB;
    return (catA?.name || '').localeCompare(catB?.name || '');
  });

  const categoryQueues: Array<{ priority: number; matches: TournamentMatch[] }> = [];

  for (const catId of sortedCategoryIds) {
    const catMatches = matchesByCategory.get(catId) || [];
    const chaveMatchesMap = new Map<number, TournamentMatch[]>();
    const otherMatches: TournamentMatch[] = [];
    const categoryOrderedMatches: TournamentMatch[] = [];

    for (const m of catMatches) {
      const chNum = getChaveNumber(m.phase);
      if (chNum !== null) {
        if (!chaveMatchesMap.has(chNum)) chaveMatchesMap.set(chNum, []);
        chaveMatchesMap.get(chNum)!.push(m);
      } else {
        otherMatches.push(m);
      }
    }

    const sortedChaveKeys = Array.from(chaveMatchesMap.keys()).sort((a, b) => a - b);
    for (const k of sortedChaveKeys) {
      chaveMatchesMap.get(k)!.sort((a, b) => (a.order ?? a.matchNumber ?? 0) - (b.order ?? b.matchNumber ?? 0));
    }

    // Alternância circular: Chave 1 → 2 → 3 → … → 1
    if (sortedChaveKeys.length > 0) {
      const queues = sortedChaveKeys.map((k) => [...chaveMatchesMap.get(k)!]);
      let hasMore = true;
      while (hasMore) {
        hasMore = false;
        for (const q of queues) {
          if (q.length > 0) {
            categoryOrderedMatches.push(q.shift()!);
            hasMore = true;
          }
        }
      }
    }

    otherMatches.sort((a, b) => (a.order ?? a.matchNumber ?? 0) - (b.order ?? b.matchNumber ?? 0));
    categoryOrderedMatches.push(...otherMatches);
    const category = categoryMap.get(catId);
    categoryQueues.push({ priority: category?.priority ?? 9999, matches: categoryOrderedMatches });
  }

  // Categorias com a mesma prioridade compartilham a fila em rodízio.
  // Dentro de cada categoria, a ordem de fases e partidas já foi preservada acima.
  const queuesByPriority = new Map<number, TournamentMatch[][]>();
  categoryQueues.forEach(({ priority, matches }) => {
    if (!queuesByPriority.has(priority)) queuesByPriority.set(priority, []);
    queuesByPriority.get(priority)!.push(matches);
  });

  const orderedMatches: TournamentMatch[] = [];
  const sortedPriorities = Array.from(queuesByPriority.keys()).sort((a, b) => a - b);
  for (const priority of sortedPriorities) {
    const categoryRoundRobinQueues = queuesByPriority.get(priority)!;
    let hasMore = true;
    while (hasMore) {
      hasMore = false;
      for (const categoryQueue of categoryRoundRobinQueues) {
        if (categoryQueue.length > 0) {
          orderedMatches.push(categoryQueue.shift()!);
          hasMore = true;
        }
      }
    }
  }

  const scheduleBlockByCategoryId = new Map<string, string>();
  for (const category of categories) {
    const schedule = category.prioritySchedule;
    if (!schedule?.afterCategoryId || !schedule.afterCompletedRounds) continue;
    const completedRounds = getCompletedRounds(schedule.afterCategoryId, allMatches);
    if (completedRounds >= schedule.afterCompletedRounds) continue;
    const sourceName = categoryMap.get(schedule.afterCategoryId)?.name || 'categoria selecionada';
    scheduleBlockByCategoryId.set(
      category.id,
      `Aguardando conclusão de ${schedule.afterCompletedRounds} rodadas da categoria ${sourceName} (${completedRounds}/${schedule.afterCompletedRounds} concluídas).`
    );
  }

  // ─── 5. Elegibilidade e semáforo de cada partida ──────────────────────────

  let eligibleCount = 0;
  const evaluatedQueue: QueueMatchItem[] = orderedMatches.map((rawMatch) => {
    const p1 = rawMatch.pair1 || (rawMatch.pair1Id ? pairsById.get(rawMatch.pair1Id) : undefined);
    const p2 = rawMatch.pair2 || (rawMatch.pair2Id ? pairsById.get(rawMatch.pair2Id) : undefined);
    const m = { ...rawMatch, pair1: p1, pair2: p2 };

    const cat = m.categoryId ? categoryMap.get(m.categoryId) : undefined;
    const players = getMatchPlayerKeys(m, entriesLookup);

    const scheduleBlockedReason = cat ? scheduleBlockByCategoryId.get(cat.id) : undefined;
    const phaseBlockedReason = isMatchBlockedByPreviousPhase(m, allMatches);

    let playerConflictReason: string | undefined;
    if (!phaseBlockedReason) {
      for (const p of players) {
        const busyInfo = busyPlayersMap.get(p.key);
        if (busyInfo) {
          playerConflictReason = `Aguardando: ${busyInfo.name} (jogando na ${busyInfo.court})`;
          break;
        }
      }
    }

    const conflictReason = scheduleBlockedReason || phaseBlockedReason || playerConflictReason;
    const isFrozen = Boolean(m.frozen || conflictReason);
    let queueStatus: 'green' | 'yellow' | 'red' | 'gray' = 'gray';

    if (isFrozen) {
      queueStatus = 'red';
    } else {
      if (eligibleCount < freeCourtsCount) {
        queueStatus = 'green';
      } else if (eligibleCount < freeCourtsCount + 4) {
        queueStatus = 'yellow';
      } else {
        queueStatus = 'gray';
      }
      eligibleCount++;
    }

    return {
      match: m,
      category: cat,
      queueStatus,
      conflictReason,
      isFrozen,
      pair1Name: getPairDisplayName(m.pair1, m.pair1Label || 'Time 1', entriesLookup),
      pair2Name: getPairDisplayName(m.pair2, m.pair2Label || 'Time 2', entriesLookup),
      pair1Code: m.pair1?.teamCode,
      pair2Code: m.pair2?.teamCode,
      phaseLabel: resolvePhaseLabel(m.phase),
    };
  });

  // ─── 6. Mantém prioridade da categoria e ordena por prontidão dentro dela ──

  const colorOrder: Record<string, number> = { green: 1, yellow: 2, gray: 3, red: 4 };
  let orderedQueue = evaluatedQueue
    .map((item, originalOrder) => ({ item, originalOrder }))
    .sort((a, b) => {
      const priorityA = a.item.category?.priority ?? 9999;
      const priorityB = b.item.category?.priority ?? 9999;
      return priorityA - priorityB
        || colorOrder[a.item.queueStatus] - colorOrder[b.item.queueStatus]
        || a.originalOrder - b.originalOrder;
    })
    .map(({ item }) => item);

  // Mantém as rodadas condicionantes no início e depois intercala cada partida.
  // As partidas da categoria dependente continuam bloqueadas até o marco ser concluído.
  const blockedSchedules = categories.filter((category) => scheduleBlockByCategoryId.has(category.id));
  for (const category of blockedSchedules) {
    const schedule = category.prioritySchedule;
    if (!schedule) continue;

    const sourceItems = evaluatedQueue.filter((item) => item.match.categoryId === schedule.afterCategoryId);
    const targetItems = evaluatedQueue.filter((item) => item.match.categoryId === category.id);
    if (!sourceItems.length || !targetItems.length) continue;

    const sourcePrefixItems = sourceItems.filter((item) => {
      const round = getRoundNumber(item.match.phase);
      return round !== null && round <= schedule.afterCompletedRounds;
    });
    const prefixItems = sourcePrefixItems.length ? sourcePrefixItems : sourceItems;
    const prefixIds = new Set(prefixItems.map((item) => item.match.id));
    const sourceTail = sourceItems.filter((item) => !prefixIds.has(item.match.id));
    const scheduledItems = [...prefixItems];
    let sourceIndex = 0;
    let targetIndex = 0;
    while (sourceIndex < sourceTail.length || targetIndex < targetItems.length) {
      if (targetIndex < targetItems.length) scheduledItems.push(targetItems[targetIndex++]);
      if (sourceIndex < sourceTail.length) scheduledItems.push(sourceTail[sourceIndex++]);
    }

    const scheduledIds = new Set(scheduledItems.map((item) => item.match.id));
    const firstScheduledIndex = orderedQueue.findIndex((item) => scheduledIds.has(item.match.id));
    if (firstScheduledIndex < 0) continue;
    const nonScheduledBefore = orderedQueue.slice(0, firstScheduledIndex).filter((item) => !scheduledIds.has(item.match.id)).length;
    const queueWithoutScheduled = orderedQueue.filter((item) => !scheduledIds.has(item.match.id));
    queueWithoutScheduled.splice(nonScheduledBefore, 0, ...scheduledItems);
    orderedQueue = queueWithoutScheduled;
  }

  // ─── 7. Simulação de estimativas de tempo de chamada ─────────────────────

  interface CourtSimSlot { courtName: string; availableAt: Date }

  const courtSimSlots: CourtSimSlot[] = [];
  courtStates.forEach((cs) => {
    if (cs.status === 'interdicted') return;
    if (cs.status === 'free') {
      courtSimSlots.push({ courtName: cs.courtName, availableAt: new Date(now.getTime()) });
    } else if (cs.status === 'busy') {
      const remaining = cs.estimatedRemainingMinutes ?? queueSlotMinutes;
      courtSimSlots.push({ courtName: cs.courtName, availableAt: new Date(now.getTime() + remaining * 60000) });
    }
  });

  let nextCourtFreeWaitMinutes: number | undefined;
  let nextCourtFreeTimeStr: string | undefined;

  if (courtSimSlots.length > 0) {
    const nextSlot = [...courtSimSlots].sort((a, b) => a.availableAt.getTime() - b.availableAt.getTime())[0];
    nextCourtFreeWaitMinutes = Math.max(0, Math.round((nextSlot.availableAt.getTime() - now.getTime()) / 60000));
    nextCourtFreeTimeStr = nextSlot.availableAt.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  }

  const simSlots = courtSimSlots.map((s) => ({ ...s, availableAt: new Date(s.availableAt.getTime()) }));

  orderedQueue.forEach((item) => {
    if (simSlots.length === 0 || item.queueStatus === 'red') return;
    simSlots.sort((a, b) => a.availableAt.getTime() - b.availableAt.getTime());
    const earliest = simSlots[0];
    const callDate = new Date(earliest.availableAt.getTime());
    item.estimatedWaitMinutes = Math.max(0, Math.round((callDate.getTime() - now.getTime()) / 60000));
    item.estimatedCallTimeStr = callDate.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    earliest.availableAt = new Date(callDate.getTime() + queueSlotMinutes * 60000);
  });

  // ─── 8. Limite de visibilidade: 4 × quadras_efetivas ─────────────────────

  const effectiveCourts = Math.max(1, courtList.length - interdictedCourtsCount);
  const configuredMatchesPerCourt = Number(event.queueMatchesPerCourt ?? 4);
  const matchesPerCourt = Number.isFinite(configuredMatchesPerCourt)
    ? Math.max(1, Math.floor(configuredMatchesPerCourt))
    : 4;
  const visibleLimit = matchesPerCourt * effectiveCourts;
  const visibleMatches = orderedQueue.slice(0, visibleLimit);

  return {
    courtList,
    courtStates,
    freeCourts,
    totalCourtsCount: courtList.length,
    interdictedCourtsCount,
    busyCourtsCount,
    freeCourtsCount,
    orderedQueue,
    visibleMatches,
    totalPendingCount: orderedQueue.length,
    visibleLimit,
    averageMatchDurationMinutes: durationStats.averageMinutes,
    isDurationEstimated: durationStats.isEstimated,
    finishedMatchesCountWithDuration: durationStats.sampleCount,
    nextCourtFreeWaitMinutes,
    nextCourtFreeTimeStr,
  };
}

/**
 * Monta o próximo estado da partida ao vinculá-la a uma quadra livre.
 * Permite iniciar no aquecimento (`warmup`, padrão da fila) ou direto na etapa 3 (`match`).
 */
export function buildAssignedCourtMatch(
  match: TournamentMatch,
  courtName: string,
  options: {
    initialStage?: 'warmup' | 'match';
    nowIso?: string;
    todayDate?: string;
  } = {}
): TournamentMatch {
  const initialStage = options.initialStage ?? 'warmup';
  const nowIso = options.nowIso ?? new Date().toISOString();
  const todayDate = options.todayDate ?? new Date().toLocaleDateString('en-CA');
  const hasStartedScore =
    (match.scores || []).some(
      (score) =>
        Number(score?.p1 || 0) > 0 ||
        Number(score?.p2 || 0) > 0 ||
        Boolean(score?.gameP1 && score.gameP1 !== '0') ||
        Boolean(score?.gameP2 && score.gameP2 !== '0')
    ) || Boolean(match.result?.trim());

  const serveFields = hasStartedScore
    ? {
        servingOrderOffset: match.servingOrderOffset,
        initialServingOrderOffset: match.initialServingOrderOffset,
        initialServeOrderP1Reversed: match.initialServeOrderP1Reversed,
        initialServeOrderP2Reversed: match.initialServeOrderP2Reversed,
      }
    : {
        servingOrderOffset: undefined,
        initialServingOrderOffset: undefined,
        initialServeOrderP1Reversed: undefined,
        initialServeOrderP2Reversed: undefined,
      };

  return {
    ...match,
    status: 'live' as const,
    queueTimingTracked: true,
    court: courtName,
    frozen: false,
    startedAt: initialStage === 'match' ? nowIso : match.startedAt || nowIso,
    courtStartedAt: nowIso,
    courtDurationMinutes: undefined,
    warmupStartedAt: undefined,
    warmupMinutesOverride: undefined,
    courtStage: initialStage,
    ...serveFields,
    scoreStartedAt: undefined,
    scoreFinishedAt: undefined,
    matchDate: match.matchDate || todayDate,
  };
}
