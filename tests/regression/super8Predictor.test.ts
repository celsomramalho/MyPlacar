import { describe, expect, it } from 'vitest';
import type { EventCategory, TournamentEntry, TournamentMatch, TournamentPair } from '../../src/modules/events/types';
import { getActiveCategoryPairs, getCategoryEntries } from '../../src/modules/events/domain/brackets';
import { generateSuper8MatchesForCategory } from '../../src/modules/events/services/matchGenerator';
import { calculateSuper8Prediction } from '../../src/modules/events/services/super8Predictor';
import { calculateSuper8FixedTeamPrediction } from '../../src/modules/events/services/super8FixedTeamsPredictor';

const makeEntry = (index: number, overrides: Partial<TournamentEntry> = {}): TournamentEntry => ({
  registrationId: index,
  email: `atleta${index}@teste.com`,
  name: `Atleta ${index}`,
  nickname: `Atleta ${index}`,
  pin: `PIN${String(index).padStart(3, '0')}`,
  joinedAt: index * 1000,
  gender: 'F',
  categoryIds: ['sup8f_d'],
  phone: '',
  shirtSize: 'M',
  paymentStatus: 'Confirmado',
  disabled: false,
  ...overrides,
});

const category: EventCategory = {
  id: 'sup8f_d',
  name: 'Super 8 feminina D',
  abbreviation: 'Sup8F_D',
  priority: 1,
  sportId: 'beach-tennis',
  format: 'Duplas',
  gamesPerSet: 7,
  scoreTarget: 'Inscrito',
};

const finishSuper8Matches = (matches: TournamentMatch[]): TournamentMatch[] =>
  matches.map((match, idx) => {
    const winnerPair1 = idx % 2 === 0;
    const g1 = winnerPair1 ? 4 : 3;
    const g2 = winnerPair1 ? 3 : 4;
    return {
      ...match,
      status: 'finished',
      scores: [{ p1: g1, p2: g2 }],
      result: `${g1}x${g2}`,
      winnerPairId: winnerPair1 ? match.pair1Id : match.pair2Id,
    };
  });

describe('Motor preditivo do Super 8 – exclusão de inscrições canceladas e desativadas', () => {
  it('calcula previsões normalmente com 8 inscritos ativos + 1 cancelado + 1 desativado e 14 partidas', () => {
    const active = Array.from({ length: 8 }, (_, idx) => makeEntry(idx + 1));
    const cancelled = makeEntry(9, { paymentStatus: 'Cancelado' });
    const disabled = makeEntry(10, { disabled: true });

    const { matches } = generateSuper8MatchesForCategory(category, active);
    const finishedMatches = finishSuper8Matches(matches);

    const prediction = calculateSuper8Prediction({
      entries: [...active, cancelled, disabled],
      matches: finishedMatches,
      pairsById: {},
      standingsOptions: { scoringMode: 'wins', technicalTieBreak: 'Sorteio', includeGamesPctTieBreak: false },
      isSevenGamesFormat: true,
      seedKey: 'S8:sup8f_d',
      runPodiumSimulations: false,
    });

    expect(prediction.eligible).toBe(true);
    expect(prediction.completedMatches).toBe(14);
    expect(prediction.remainingMatches).toBe(0);
    expect(prediction.matchReview).toHaveLength(14);
    expect(prediction.skillByEntry.size).toBe(8);
  });

  it('não deixa inscrição cancelada ou desativada contar para completar 8 inscritos', () => {
    const sevenActive = Array.from({ length: 7 }, (_, idx) => makeEntry(idx + 1));
    const cancelled = makeEntry(8, { paymentStatus: 'Cancelado' });

    const { matches } = generateSuper8MatchesForCategory(category, [...sevenActive, cancelled]);
    const finishedMatches = finishSuper8Matches(matches);

    const prediction = calculateSuper8Prediction({
      entries: [...sevenActive, cancelled],
      matches: finishedMatches,
      pairsById: {},
      standingsOptions: { scoringMode: 'wins', technicalTieBreak: 'Sorteio', includeGamesPctTieBreak: false },
      isSevenGamesFormat: true,
      seedKey: 'S8:7active',
      runPodiumSimulations: false,
    });

    expect(prediction.eligible).toBe(false);
  });

  it('preserva inscrito ativo quando existe registro duplicado cancelado com mesmo e-mail/PIN', () => {
    const active = Array.from({ length: 8 }, (_, idx) => makeEntry(idx + 1));
    const duplicateCancelledAfter = makeEntry(1, {
      registrationId: 99,
      paymentStatus: 'Cancelado',
    });

    const filteredActive = getCategoryEntries([...active, duplicateCancelledAfter], category, { activeOnly: true });
    expect(filteredActive).toHaveLength(8);

    const { matches } = generateSuper8MatchesForCategory(category, active);
    const prediction = calculateSuper8Prediction({
      entries: [...active, duplicateCancelledAfter],
      matches: finishSuper8Matches(matches),
      pairsById: {},
      standingsOptions: { scoringMode: 'wins', technicalTieBreak: 'Sorteio', includeGamesPctTieBreak: false },
      isSevenGamesFormat: true,
      seedKey: 'S8:dup-cancelled',
      runPodiumSimulations: false,
    });

    expect(prediction.eligible).toBe(true);
  });

  it('mantém elegibilidade mesmo quando dois inscritos ativos têm colisão de registrationId', () => {
    const active = Array.from({ length: 8 }, (_, idx) => makeEntry(idx + 1));
    const collidingMatches = finishSuper8Matches(generateSuper8MatchesForCategory(category, active).matches);
    // Simula colisão prévia de registrationId entre atleta 1 e atleta 2
    const activeWithCollision = active.map((entry, idx) =>
      idx === 1 ? { ...entry, registrationId: 1 } : entry
    );

    const prediction = calculateSuper8Prediction({
      entries: activeWithCollision,
      matches: collidingMatches,
      pairsById: {},
      standingsOptions: { scoringMode: 'wins', technicalTieBreak: 'Sorteio', includeGamesPctTieBreak: false },
      isSevenGamesFormat: true,
      seedKey: 'S8:reg-collision',
      runPodiumSimulations: false,
    });

    expect(prediction.eligible).toBe(true);
  });

  it('ignora duplas com atletas cancelados ou desativados no Super 8 Duplas Fixas', () => {
    const fixedCategory: EventCategory = {
      ...category,
      id: 'sup8_fixed',
      scoreTarget: 'Time',
    };
    const entries = Array.from({ length: 18 }, (_, idx) =>
      makeEntry(idx + 1, {
        categoryIds: ['sup8_fixed'],
        paymentStatus: idx >= 16 ? 'Cancelado' : 'Confirmado',
      })
    );
    const activeTeams: TournamentPair[] = Array.from({ length: 8 }, (_, idx) => ({
      id: `team_${idx + 1}`,
      categoryId: 'sup8_fixed',
      p1: entries[idx * 2],
      p2: entries[idx * 2 + 1],
    }));
    const cancelledTeam: TournamentPair = {
      id: 'team_9',
      categoryId: 'sup8_fixed',
      p1: { ...entries[16], paymentStatus: undefined },
      p2: { ...entries[17], paymentStatus: undefined },
    };

    const { matches } = generateSuper8MatchesForCategory(fixedCategory, entries.slice(0, 16), [], activeTeams);
    const finishedMatches = finishSuper8Matches(matches);
    const pairsById = Object.fromEntries([...activeTeams, cancelledTeam].map((team) => [team.id, team]));

    const resolvedActiveTeams = getActiveCategoryPairs(
      [...activeTeams, cancelledTeam],
      fixedCategory,
      entries,
      { includeEntryCategoryFallback: false }
    );
    expect(resolvedActiveTeams).toHaveLength(8);

    const prediction = calculateSuper8FixedTeamPrediction({
      teams: [...activeTeams, cancelledTeam],
      matches: finishedMatches,
      pairsById,
      entries,
      isSevenGamesFormat: true,
      seedKey: 'S8:fixed-cancelled',
      runPodiumSimulations: false,
    });

    expect(prediction.eligible).toBe(true);
    expect(prediction.completedMatches).toBe(28);
  });
});
