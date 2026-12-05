import type { EventCategory, TournamentEvent } from '../../types';
import { isIndividualScoreCategory, isRankingEvent, isSuper8DuplasEvent, isSuper8Event } from '../../services/eventTypeHelpers';

export type CategoryDetailView = 'entries' | 'teams' | 'matches';

/**
 * Retorna todas as categorias do evento ordenadas por prioridade,
 * permitindo que qualquer atleta consulte todas as categorias e classificações,
 * inclusive aquelas em que não está inscrito, independentemente do gênero.
 */
export function getVisibleEventCategories(event?: Partial<TournamentEvent> | null): EventCategory[] {
  const all = event?.categories || [];
  return [...all].sort((a, b) => a.priority - b.priority);
}

/**
 * Seleciona a categoria ativa com prioridade para:
 * 1. A categoria explicitamente selecionada pelo usuário;
 * 2. A primeira categoria em que o usuário está inscrito;
 * 3. A primeira categoria disponível do evento.
 */
export function resolveActiveEventCategory(
  categories: EventCategory[],
  enrolledCategoryIds: Set<string>,
  selectedCategoryId?: string | null
): EventCategory | undefined {
  if (selectedCategoryId) {
    const selected = categories.find((cat) => cat.id === selectedCategoryId);
    if (selected) return selected;
  }
  return categories.find((cat) => enrolledCategoryIds.has(cat.id)) || categories[0];
}

/**
 * Define a sub-aba padrão que exibe a classificação da categoria:
 * - Super 8 individual / Super 8 duplas / Ranking (pontuação individual): 'entries' (Inscritos)
 * - Chave ou Super 8 com duplas fixas (pontuação por time): 'teams' (Times)
 */
export function getDefaultCategoryClassificationView(
  event?: Partial<TournamentEvent> | null,
  category?: Partial<EventCategory> | null
): 'entries' | 'teams' {
  const isRanking = isRankingEvent(event);
  const isSuper8 = isSuper8Event(event);
  const isSuper8Duplas = isSuper8DuplasEvent(event);
  const isChaveEvent = !isRanking && !isSuper8 && !isSuper8Duplas;

  if (!category) return isChaveEvent ? 'teams' : 'entries';
  if (isChaveEvent) return 'teams';
  return isIndividualScoreCategory(category, event) ? 'entries' : 'teams';
}
