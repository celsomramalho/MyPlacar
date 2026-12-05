import { describe, expect, it } from 'vitest';
import type { EventCategory, TournamentEvent } from '../../src/modules/events/types';
import { canAccessSuper8PredictiveEngine } from '../../src/modules/events/domain/access/predictiveEngineAccess';
import {
  getDefaultCategoryClassificationView,
  getVisibleEventCategories,
  resolveActiveEventCategory,
} from '../../src/modules/events/domain/access/categoryVisibility';
import { canUseSuper8Predictor } from '../../src/modules/events/services/super8Predictor';
import { canUseSuper8FixedTeamPredictor } from '../../src/modules/events/services/super8FixedTeamsPredictor';

const makeCategory = (overrides: Partial<EventCategory> & Pick<EventCategory, 'id' | 'name' | 'priority'>): EventCategory => ({
  abbreviation: overrides.id.toUpperCase(),
  sportId: 'beach-tennis',
  format: 'Duplas',
  gamesPerSet: 7,
  ...overrides,
});

describe('Acesso ao motor preditivo no lado do atleta', () => {
  it('bloqueia usuários não Premium mesmo quando inscritos na categoria', () => {
    expect(
      canAccessSuper8PredictiveEngine({
        userEmail: 'atleta@exemplo.com',
        planType: 'free',
        hasCategoryParticipation: true,
      })
    ).toBe(false);

    expect(
      canAccessSuper8PredictiveEngine({
        userEmail: 'atleta@exemplo.com',
        planType: undefined,
        hasCategoryParticipation: true,
      })
    ).toBe(false);
  });

  it('exige que até o admin principal seja Premium para acessar o motor preditivo', () => {
    expect(
      canAccessSuper8PredictiveEngine({
        userEmail: 'celsomramalho@gmail.com',
        planType: 'free',
        hasCategoryParticipation: true,
      })
    ).toBe(false);

    expect(
      canAccessSuper8PredictiveEngine({
        userEmail: 'celsomramalho@gmail.com',
        planType: undefined,
        hasCategoryParticipation: false,
      })
    ).toBe(false);
  });

  it('libera para atletas Premium apenas nas categorias em que estão inscritos', () => {
    expect(
      canAccessSuper8PredictiveEngine({
        userEmail: 'premium@exemplo.com',
        planType: 'premium',
        hasCategoryParticipation: true,
      })
    ).toBe(true);

    expect(
      canAccessSuper8PredictiveEngine({
        userEmail: 'premium@exemplo.com',
        planType: 'premium',
        hasCategoryParticipation: false,
      })
    ).toBe(false);
  });

  it('libera para celsomramalho@gmail.com Premium em todas as categorias, mesmo sem inscrição e independente do gênero', () => {
    const categories: EventCategory[] = [
      makeCategory({ id: 'masc-a', name: 'Super 8 Masculino A', priority: 1, gender1: 'M', scoreTarget: 'Inscrito' }),
      makeCategory({ id: 'fem-b', name: 'Super 8 Feminino B', priority: 2, gender1: 'F', scoreTarget: 'Inscrito' }),
      makeCategory({ id: 'misto-c', name: 'Super 8 Misto C', priority: 3, gender1: 'M', gender2: 'F', scoreTarget: 'Time' }),
    ];

    const event: TournamentEvent = {
      pin: 'S8TEST',
      name: 'Super 8 Teste',
      createdAt: 0,
      active: true,
      eventType: 'Super 8',
      gamesPerSet: 7,
      categories,
    };

    const visibleCategories = getVisibleEventCategories(event);
    expect(visibleCategories.map((cat) => cat.id)).toEqual(['masc-a', 'fem-b', 'misto-c']);

    const enrolledInMaleOnly = new Set(['masc-a']);
    for (const category of visibleCategories) {
      const selected = resolveActiveEventCategory(visibleCategories, enrolledInMaleOnly, category.id)!;
      const hasParticipation = enrolledInMaleOnly.has(selected.id);

      // Admin principal Premium tem acesso mesmo sem inscrição e independente do gênero
      expect(
        canAccessSuper8PredictiveEngine({
          userEmail: '  CelsoMRamalho@gmail.com ',
          planType: 'premium',
          hasCategoryParticipation: hasParticipation,
        })
      ).toBe(true);

      // Outro atleta Premium só acessa a categoria em que está inscrito (masc-a)
      expect(
        canAccessSuper8PredictiveEngine({
          userEmail: 'outro.premium@gmail.com',
          planType: 'premium',
          hasCategoryParticipation: hasParticipation,
        })
      ).toBe(selected.id === 'masc-a');

      const defaultView = getDefaultCategoryClassificationView(event, selected);
      if (selected.scoreTarget === 'Time') {
        expect(defaultView).toBe('teams');
        expect(canUseSuper8FixedTeamPredictor(event, selected, true)).toBe(true);
      } else {
        expect(defaultView).toBe('entries');
        expect(canUseSuper8Predictor(event, selected, true)).toBe(true);
      }
    }
  });
});
