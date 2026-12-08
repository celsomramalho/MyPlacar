import type { EventCategory, Super8StandingsOptions, TournamentEvent } from '../types';

/**
 * Identifica se um evento é do tipo Ranking.
 * Verifica o campo eventType (case-insensitive), o nome do evento,
 * as configurações de ranking (rankingMatchesPerTeam), esportes/chaves, etc.
 */
export const isRankingEvent = (event?: Partial<TournamentEvent> | null): boolean => {
  if (!event) return false;
  const type = (event.eventType || '').trim().toLowerCase();
  if (type && type.includes('ranking')) return true;
  const name = (event.name || '').trim().toLowerCase();
  if (name.includes('ranking')) return true;
  if (Boolean(event.rankingMatchesPerTeam && event.rankingMatchesPerTeam > 0)) return true;
  if (event.config?.sportType?.toLowerCase().includes('ranking')) return true;
  if (event.bracketDrawType?.toLowerCase().includes('ranking') || event.matchDrawType?.toLowerCase().includes('ranking')) return true;
  return false;
};

/**
 * Identifica se um evento é do tipo Super 8 (individual ou legado).
 * Inclui 'Super 8', 'Super 8 individual' e variações legacy.
 */
export const isSuper8Event = (event?: Partial<TournamentEvent> | null): boolean => {
  if (!event) return false;
  const type = (event.eventType || '').trim().toLowerCase();
  if (type) return type === 'super 8' || type === 'super8' || type === 'super 8 individual';
  const name = (event.name || '').trim().toLowerCase();
  if (name.includes('super 8 duplas') || name.includes('super8 duplas')) return false;
  if (name.includes('super 8') || name.includes('super8')) return true;
  if (event.config?.sportType?.toLowerCase() === 'super 8' || event.config?.sportType?.toLowerCase() === 'super8') return true;
  return false;
};

/**
 * Identifica especificamente eventos do tipo Super 8 individual (ou legado 'Super 8').
 */
export const isSuper8IndividualEvent = (event?: Partial<TournamentEvent> | null): boolean => {
  return isSuper8Event(event);
};

/**
 * Identifica eventos do tipo Super 8 duplas.
 */
export const isSuper8DuplasEvent = (event?: Partial<TournamentEvent> | null): boolean => {
  if (!event) return false;
  const type = (event.eventType || '').trim().toLowerCase();
  if (type) return type === 'super 8 duplas';
  const name = (event.name || '').trim().toLowerCase();
  if (name.includes('super 8 duplas') || name.includes('super8 duplas') || name.includes('super 8 dupla')) return true;
  return false;
};

/**
 * Eventos individuais onde cada jogador se inscreve individualmente.
 * Super 8 individual, Super 8 duplas (onde duplas só são formadas na fase eliminatória) e Ranking.
 */
export const isSinglePlayerEvent = (event?: Partial<TournamentEvent> | null): boolean => {
  return isSuper8Event(event) || isSuper8DuplasEvent(event) || isRankingEvent(event);
};

/** O campo explícito prevalece; eventos antigos mantêm a classificação histórica pelo tipo. */
export const isIndividualScoreEvent = (event?: Partial<TournamentEvent> | null): boolean => {
  if (!event) return true;
  if (event.scoreTarget) return event.scoreTarget === 'Inscrito';
  return isSinglePlayerEvent(event);
};

/**
 * Determina se a pontuação é individual (por inscrito) na categoria.
 * A configuração da categoria tem precedência sobre a do evento.
 */
export const isIndividualScoreCategory = (
  category?: Partial<EventCategory> | null,
  event?: Partial<TournamentEvent> | null
): boolean => {
  if (category?.scoreTarget) return category.scoreTarget === 'Inscrito';
  return isIndividualScoreEvent(event);
};

/**
 * Identifica especificamente uma categoria de Super 8 individual (duplas rotativas),
 * excluindo Super 8 duplas, Super 8 com duplas fixas (scoreTarget === 'Time') e Ranking.
 */
export const isSuper8IndividualRotatingCategory = (
  category?: Partial<EventCategory> | null,
  event?: Partial<TournamentEvent> | null
): boolean => {
  return isSuper8Event(event) && isIndividualScoreCategory(category, event);
};

/**
 * Identifica especificamente uma categoria de Super 8 com duplas fixas (scoreTarget === 'Time'),
 * excluindo Super 8 individual rotativo, Super 8 duplas, Ranking e chaves comuns.
 */
export const isSuper8FixedTeamsCategory = (
  category?: Partial<EventCategory> | null,
  event?: Partial<TournamentEvent> | null
): boolean => {
  return isSuper8Event(event) && !isIndividualScoreCategory(category, event);
};

/**
 * Resolve os ganhadores do sorteio manual de desempate técnico da categoria/evento.
 */
export const resolveCategoryTechnicalTieDrawWinners = (
  category?: Partial<EventCategory> | null,
  event?: Partial<TournamentEvent> | null
): string[] => {
  return (
    category?.technicalTieDrawWinners ||
    (category?.id && event?.technicalTieDrawWinners
      ? event.technicalTieDrawWinners[category.id]
      : undefined) ||
    []
  );
};

/**
 * Resolve as opções de cálculo de classificação individual conforme o formato do evento/categoria.
 * Super 8 individual (duplas rotativas) aplica exclusivamente os 6 critérios oficiais com Sorteio no 6º critério.
 */
export const resolveIndividualStandingsOptions = (
  category?: Partial<EventCategory> | null,
  event?: Partial<TournamentEvent> | null
): Super8StandingsOptions => {
  const isRanking = isRankingEvent(event);
  const isSuper8Individual = isSuper8IndividualRotatingCategory(category, event);
  const drawWinners =
    category?.technicalTieDrawWinners ||
    (category?.id && event?.technicalTieDrawWinners
      ? event.technicalTieDrawWinners[category.id]
      : undefined) ||
    [];

  if (isSuper8Individual) {
    return {
      scoringMode: 'wins',
      technicalTieBreak: 'Sorteio',
      drawWinners,
      includeGamesPctTieBreak: false,
    };
  }

  return {
    scoringMode: isRanking ? 'rankingPoints' : 'wins',
    technicalTieBreak: category?.technicalTieBreak || event?.technicalTieBreak || 'Rank Compartilhado',
    drawWinners,
    includeGamesPctTieBreak: true,
  };
};
