import { describe, expect, it } from 'vitest';
import type { EventCategory, TournamentEvent } from '../../src/modules/events/types';
import {
  getDefaultCategoryClassificationView,
  getVisibleEventCategories,
  resolveActiveEventCategory,
} from '../../src/modules/events/domain/access/categoryVisibility';

const makeCategory = (overrides: Partial<EventCategory> & Pick<EventCategory, 'id' | 'name' | 'priority'>): EventCategory => ({
  abbreviation: overrides.id.toUpperCase(),
  sportId: 'beach-tennis',
  format: 'Duplas',
  ...overrides,
});

const makeEvent = (overrides: Partial<TournamentEvent> = {}): TournamentEvent => ({
  pin: 'TEST01',
  name: 'Torneio Teste',
  createdAt: 0,
  active: true,
  categories: [
    makeCategory({ id: 'cat-m-b', name: 'Masculino B', priority: 2, gender1: 'M', gender2: 'M' }),
    makeCategory({ id: 'cat-f-d', name: 'Super 8 Fem D', priority: 1, gender1: 'F', format: 'Simples' }),
    makeCategory({ id: 'cat-mix-c', name: 'Super 8 Misto C', priority: 3, gender1: 'M', gender2: 'F', scoreTarget: 'Time' }),
  ],
  ...overrides,
});

describe('Visibilidade de categorias e classificação para atletas', () => {
  it('retorna todas as categorias ordenadas por prioridade independente de inscrição ou gênero', () => {
    const super8Event = makeEvent({ eventType: 'Super 8' });
    const chaveEvent = makeEvent({ eventType: 'Chave classificatória' });
    const mataMataEvent = makeEvent({ eventType: 'Chave mata-mata' });
    const rankingEvent = makeEvent({ eventType: 'Ranking' });

    for (const ev of [super8Event, chaveEvent, mataMataEvent, rankingEvent]) {
      const visible = getVisibleEventCategories(ev);
      expect(visible.map((c) => c.id)).toEqual(['cat-f-d', 'cat-m-b', 'cat-mix-c']);
    }
  });

  it('prioriza a categoria selecionada manualmente mesmo que o atleta não esteja inscrito nela', () => {
    const categories = getVisibleEventCategories(makeEvent({ eventType: 'Super 8' }));
    const enrolled = new Set(['cat-m-b']);

    // Sem seleção manual: abre na categoria em que está inscrito
    expect(resolveActiveEventCategory(categories, enrolled, null)?.id).toBe('cat-m-b');

    // Selecionando categoria feminina/mista onde não está inscrito: abre normalmente
    expect(resolveActiveEventCategory(categories, enrolled, 'cat-f-d')?.id).toBe('cat-f-d');
    expect(resolveActiveEventCategory(categories, enrolled, 'cat-mix-c')?.id).toBe('cat-mix-c');

    // Sem inscrição em nenhuma categoria: abre na primeira por prioridade
    expect(resolveActiveEventCategory(categories, new Set(), null)?.id).toBe('cat-f-d');
  });

  it('escolhe a sub-aba padrão correta para classificação em cada formato de categoria', () => {
    const super8MixedEvent = makeEvent({ eventType: 'Super 8' });
    const individualCat = super8MixedEvent.categories![1]; // Super 8 Fem D (individual)
    const fixedTeamCat = super8MixedEvent.categories![2]; // Super 8 Misto C (scoreTarget: 'Time')

    expect(getDefaultCategoryClassificationView(super8MixedEvent, individualCat)).toBe('entries');
    expect(getDefaultCategoryClassificationView(super8MixedEvent, fixedTeamCat)).toBe('teams');

    const chaveEvent = makeEvent({ eventType: 'Chave classificatória' });
    expect(getDefaultCategoryClassificationView(chaveEvent, chaveEvent.categories![0])).toBe('teams');

    const super8DuplasEvent = makeEvent({ eventType: 'Super 8 duplas' });
    expect(getDefaultCategoryClassificationView(super8DuplasEvent, super8DuplasEvent.categories![1])).toBe('entries');

    const rankingEvent = makeEvent({ eventType: 'Ranking' });
    expect(getDefaultCategoryClassificationView(rankingEvent, rankingEvent.categories![1])).toBe('entries');
  });
});
