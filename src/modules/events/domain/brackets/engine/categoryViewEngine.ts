import type { EventCategory, TournamentEntry, TournamentMatch, TournamentPair } from '@modules/events/types';
import { deduplicateTournamentEntries, isActiveTournamentEntry } from '@modules/events/types';
import type { CategoryMatchFilterOptions, CategoryPairFilterOptions } from '../types';

const normalizeEmail = (value?: string) => (value || '').toLowerCase().trim();
const normalizePin = (value?: string) => (value || '').toUpperCase().trim();

export const getCategoryEntries = (
  entries: TournamentEntry[],
  category?: Pick<EventCategory, 'id'> | null,
  options: { activeOnly?: boolean } = {}
): TournamentEntry[] => {
  if (!category) return [];
  const filtered = entries.filter(
    (entry) =>
      entry.categoryIds?.includes(category.id) &&
      (!options.activeOnly || isActiveTournamentEntry(entry))
  );
  return deduplicateTournamentEntries(filtered);
};

export const getCategoryPairs = (
  pairs: TournamentPair[],
  category?: Pick<EventCategory, 'id'> | null,
  options: CategoryPairFilterOptions = {}
): TournamentPair[] => {
  if (!category) return [];
  const includeEntryCategoryFallback = options.includeEntryCategoryFallback ?? true;
  return pairs.filter(
    (pair) =>
      pair.categoryId === category.id ||
      (includeEntryCategoryFallback &&
        !pair.categoryId &&
        (pair.p1.categoryIds?.includes(category.id) || pair.p2.categoryIds?.includes(category.id)))
  );
};

export const getActiveCategoryPairs = (
  pairs: TournamentPair[],
  category?: Pick<EventCategory, 'id'> | null,
  entries: TournamentEntry[] = [],
  options: CategoryPairFilterOptions = {}
): TournamentPair[] => {
  const categoryPairs = getCategoryPairs(pairs, category, options);
  if (!category || categoryPairs.length === 0) return categoryPairs;

  const categoryEntries = entries.filter((entry) => entry.categoryIds?.includes(category.id));
  const activeEmails = new Set<string>();
  const activePins = new Set<string>();
  categoryEntries.filter(isActiveTournamentEntry).forEach((entry) => {
    const email = normalizeEmail(entry.email);
    const pin = normalizePin(entry.pin);
    if (email) activeEmails.add(email);
    if (pin) activePins.add(pin);
  });

  const inactiveOnlyEmails = new Set<string>();
  const inactiveOnlyPins = new Set<string>();
  categoryEntries.filter((entry) => !isActiveTournamentEntry(entry)).forEach((entry) => {
    const email = normalizeEmail(entry.email);
    const pin = normalizePin(entry.pin);
    if (email && !activeEmails.has(email)) inactiveOnlyEmails.add(email);
    if (pin && !activePins.has(pin)) inactiveOnlyPins.add(pin);
  });

  const isPlayerActive = (player?: Partial<TournamentEntry> | null): boolean => {
    if (!isActiveTournamentEntry(player)) return false;
    const email = normalizeEmail(player?.email);
    const pin = normalizePin(player?.pin);
    if (email && inactiveOnlyEmails.has(email)) return false;
    if (pin && inactiveOnlyPins.has(pin)) return false;
    return true;
  };

  return categoryPairs.filter((pair) => isPlayerActive(pair.p1) && isPlayerActive(pair.p2));
};

export const getCategoryMatches = (
  matches: TournamentMatch[],
  pairs: TournamentPair[],
  category?: Pick<EventCategory, 'id'> | null,
  options: CategoryMatchFilterOptions = {}
): TournamentMatch[] => {
  if (!category) return [];
  const includePairCategoryFallback = options.includePairCategoryFallback ?? true;
  return matches.filter(
    (match) =>
      match.categoryId === category.id ||
      (includePairCategoryFallback &&
        !match.categoryId &&
        pairs.some(
          (pair) =>
            (pair.id === match.pair1Id || pair.id === match.pair2Id) &&
            pair.categoryId === category.id
        ))
  );
};

export type CategoryStatusCode = 'waiting' | 'in_progress' | 'finished';

export interface CategoryStatusInfo {
  code: CategoryStatusCode;
  label: 'Aguardando' | 'Em andamento' | 'Finalizada';
  totalMatches: number;
  finishedMatches: number;
}

/**
 * Resolve o status competitivo da categoria a partir das suas partidas:
 * - Aguardando: nenhuma partida finalizada (todas aguardando placar ou ainda sem partidas)
 * - Em andamento: ao menos uma partida finalizada, mas ainda faltam partidas
 * - Finalizada: todas as partidas da categoria estão finalizadas
 */
export const getCategoryStatus = (
  matches: TournamentMatch[],
  pairs: TournamentPair[],
  category?: Pick<EventCategory, 'id'> | null
): CategoryStatusInfo => {
  const categoryMatches = getCategoryMatches(matches, pairs, category);
  const totalMatches = categoryMatches.length;
  const finishedMatches = categoryMatches.filter((match) => match.status === 'finished').length;

  if (totalMatches > 0 && finishedMatches === totalMatches) {
    return {
      code: 'finished',
      label: 'Finalizada',
      totalMatches,
      finishedMatches,
    };
  }

  if (finishedMatches > 0) {
    return {
      code: 'in_progress',
      label: 'Em andamento',
      totalMatches,
      finishedMatches,
    };
  }

  return {
    code: 'waiting',
    label: 'Aguardando',
    totalMatches,
    finishedMatches,
  };
};

export const buildPairsById = (pairs: TournamentPair[]): Map<string, TournamentPair> => {
  const map = new Map<string, TournamentPair>();
  pairs.forEach((pair) => map.set(pair.id, pair));
  return map;
};

export const findPairForEntry = (
  entry: TournamentEntry,
  pairs: TournamentPair[]
): TournamentPair | undefined => {
  const email = normalizeEmail(entry.email);
  const pin = normalizePin(entry.pin);

  return pairs.find((pair) => {
    const p1Email = normalizeEmail(pair.p1.email);
    const p2Email = normalizeEmail(pair.p2.email);
    const p1Pin = normalizePin(pair.p1.pin);
    const p2Pin = normalizePin(pair.p2.pin);

    return Boolean(
      (email && (p1Email === email || p2Email === email)) ||
      (pin && (p1Pin === pin || p2Pin === pin))
    );
  });
};

export const filterEntriesByParticipantSearch = (
  entries: TournamentEntry[],
  query: string
): TournamentEntry[] => {
  const normalizedQuery = query.trim().toLocaleLowerCase();
  if (!normalizedQuery) return entries;
  return entries.filter((entry) =>
    `${entry.name || ''} ${entry.nickname || ''} ${entry.pin || ''}`.toLocaleLowerCase().includes(normalizedQuery)
  );
};

export const filterPairsBySearch = (
  pairs: TournamentPair[],
  query: string
): TournamentPair[] => {
  const normalizedQuery = query.trim().toLocaleLowerCase();
  if (!normalizedQuery) return pairs;
  return pairs.filter((pair) => {
    const p1Text = `${pair.p1?.name || ''} ${pair.p1?.nickname || ''} ${pair.p1?.pin || ''}`.toLocaleLowerCase();
    const p2Text = `${pair.p2?.name || ''} ${pair.p2?.nickname || ''} ${pair.p2?.pin || ''}`.toLocaleLowerCase();
    return p1Text.includes(normalizedQuery) || p2Text.includes(normalizedQuery);
  });
};

export const filterMatchesBySearch = (
  matches: TournamentMatch[],
  query: string,
  pairsById?: Record<string, TournamentPair> | Map<string, TournamentPair>
): TournamentMatch[] => {
  const normalize = (value: string) => value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLocaleLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
  const normalizedQuery = normalize(query);
  if (!normalizedQuery) return matches;
  const compactQuery = normalizedQuery.replace(/\s/g, '');
  const getPair = (id?: string): TournamentPair | undefined => {
    if (!id || !pairsById) return undefined;
    if (pairsById instanceof Map) return pairsById.get(id);
    return (pairsById as Record<string, TournamentPair>)[id];
  };
  return matches.filter((match) => {
    const p1 = match.pair1 || getPair(match.pair1Id);
    const p2 = match.pair2 || getPair(match.pair2Id);
    const p1Text = `${p1?.p1?.name || ''} ${p1?.p1?.nickname || ''} ${p1?.p2?.name || ''} ${p1?.p2?.nickname || ''} ${p1?.p1?.pin || ''} ${p1?.p2?.pin || ''}`.toLocaleLowerCase();
    const p2Text = `${p2?.p1?.name || ''} ${p2?.p1?.nickname || ''} ${p2?.p2?.name || ''} ${p2?.p2?.nickname || ''} ${p2?.p1?.pin || ''} ${p2?.p2?.pin || ''}`.toLocaleLowerCase();
    const matchCode = match.matchCode || String(match.matchNumber || '');
    const numericMatchNumber = Number(match.matchNumber || matchCode.match(/\d+/)?.[0] || 0);
    const phase = match.phase || '';
    const readablePhase = phase.replace(/^rodada(\d+)$/i, 'rodada $1');
    const searchText = normalize([
      p1Text,
      p2Text,
      matchCode,
      numericMatchNumber ? String(numericMatchNumber) : '',
      matchNumberSearchLabel(matchCode),
      matchNumberSearchLabel(String(numericMatchNumber || '')),
      phase,
      readablePhase,
    ].join(' '));
    return searchText.includes(normalizedQuery) || searchText.replace(/\s/g, '').includes(compactQuery);
  });
};

const matchNumberSearchLabel = (number: string) =>
  number ? `partida ${number} jogo ${number} ${number.replace(/^0+(?=\d)/, '')}` : '';

export const getMatchDateKey = (m: TournamentMatch): string => {
  if (m.matchDate && /^\d{4}-\d{2}-\d{2}$/.test(m.matchDate)) {
    return m.matchDate;
  }
  if (m.startedAt) {
    try {
      const d = new Date(m.startedAt);
      if (!isNaN(d.getTime())) return d.toISOString().slice(0, 10);
    } catch {}
  }
  if (m.finishedAt) {
    try {
      const d = new Date(m.finishedAt);
      if (!isNaN(d.getTime())) return d.toISOString().slice(0, 10);
    } catch {}
  }
  return '';
};

export const sortMatchesByDateDesc = (matches: TournamentMatch[]): TournamentMatch[] => {
  return [...matches].sort((a, b) => {
    const dateA = getMatchDateKey(a);
    const dateB = getMatchDateKey(b);
    if (dateA !== dateB) {
      if (!dateA) return 1;
      if (!dateB) return -1;
      return dateB.localeCompare(dateA); // Mais atual para mais antiga
    }

    const timeA = a.startedAt
      ? new Date(a.startedAt).getTime()
      : a.finishedAt
      ? new Date(a.finishedAt).getTime()
      : 0;
    const timeB = b.startedAt
      ? new Date(b.startedAt).getTime()
      : b.finishedAt
      ? new Date(b.finishedAt).getTime()
      : 0;

    if (timeA !== timeB && timeA > 0 && timeB > 0) {
      return timeB - timeA;
    }

    return (b.matchNumber || 0) - (a.matchNumber || 0);
  });
};
