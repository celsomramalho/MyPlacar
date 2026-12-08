import {
  isActiveTournamentEntry,
  type EventCategory,
  type Super8PredictorSettings,
  type TournamentEntry,
  type TournamentEvent,
  type TournamentMatch,
  type TournamentPair,
} from '../types';
import { calculateSuper8FixedTeamStandings } from '../domain/brackets/engine/bracketProgressionEngine';
import { parseScoresFromMatch } from './matchProgression';
import {
  normalCdf,
  normalPdf,
  sampleWinnerGames,
  seededRandom,
} from './super8Predictor';
import { isSuper8Event } from './eventTypeHelpers';
import { resolveSuper8PredictorSettings } from './super8PredictorSettings';

interface TeamRating {
  mu: number;
  sigma: number;
}

interface TeamMatchup {
  match: TournamentMatch;
  round: number;
  pair1: TournamentPair;
  pair2: TournamentPair;
}

export interface Super8FixedTeamMatchPrediction {
  match: TournamentMatch;
  pair1: TournamentPair;
  pair2: TournamentPair;
  completed: boolean;
  actualGames1: number;
  actualGames2: number;
  chance1: number;
  chance2: number;
  estimatedGames1: number;
  estimatedGames2: number;
  skill1: number;
  skill2: number;
}

export interface Super8FixedTeamMatchReview {
  matchId: string;
  round: number;
  matchNumber: number;
  pair1: TournamentPair;
  pair2: TournamentPair;
  actualGames1: number;
  actualGames2: number;
  estimatedGames1: number;
  estimatedGames2: number;
  winnerCorrect: boolean;
  scoreCorrect: boolean;
}

export interface Super8FixedTeamPrediction {
  eligible: boolean;
  currentRound: number;
  completedMatches: number;
  remainingMatches: number;
  nextMatches: Super8FixedTeamMatchPrediction[];
  podiumChanceByTeam: Map<string, number>;
  skillByTeam: Map<string, number>;
  matchReview: Super8FixedTeamMatchReview[];
}

interface FixedTeamPredictorInput {
  teams: TournamentPair[];
  matches: TournamentMatch[];
  pairsById: Record<string, TournamentPair>;
  entries?: TournamentEntry[];
  isSevenGamesFormat: boolean;
  seedKey: string;
  runPodiumSimulations?: boolean;
  predictorSettings?: Partial<Super8PredictorSettings>;
}

const normalizeEmail = (value?: string) => (value || '').trim().toLowerCase();
const normalizePin = (value?: string) => (value || '').trim().toUpperCase();

const filterActiveTeams = (teams: TournamentPair[], entries?: TournamentEntry[]): TournamentPair[] => {
  const activeEmails = new Set<string>();
  const activePins = new Set<string>();
  const inactiveOnlyEmails = new Set<string>();
  const inactiveOnlyPins = new Set<string>();

  (entries || []).filter(isActiveTournamentEntry).forEach((entry) => {
    const email = normalizeEmail(entry.email);
    const pin = normalizePin(entry.pin);
    if (email) activeEmails.add(email);
    if (pin) activePins.add(pin);
  });

  (entries || []).filter((entry) => !isActiveTournamentEntry(entry)).forEach((entry) => {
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

  return teams.filter((pair) => isPlayerActive(pair.p1) && isPlayerActive(pair.p2));
};

const teamWinProbability = (pair1Id: string, pair2Id: string, ratings: Map<string, TeamRating>, settings: Super8PredictorSettings) => {
  const team1 = ratings.get(pair1Id)!;
  const team2 = ratings.get(pair2Id)!;
  const variance = team1.sigma ** 2 + team2.sigma ** 2 + 4 * settings.beta ** 2;
  return normalCdf((team1.mu - team2.mu) / Math.sqrt(variance));
};

/** Uma dupla fixa é uma unidade competitiva; seu skill inicial equivale à soma dos dois skills individuais. */
const createTeamRatings = (teams: TournamentPair[], settings: Super8PredictorSettings) => new Map<string, TeamRating>(
  teams.map((team) => [team.id, { mu: settings.initialMu * 2, sigma: settings.initialSigma * Math.SQRT2 }])
);

const updateTeamRatings = (
  pair1Id: string,
  pair2Id: string,
  winner: 1 | 2,
  ratings: Map<string, TeamRating>,
  settings: Super8PredictorSettings,
) => {
  const teams = [ratings.get(pair1Id)!, ratings.get(pair2Id)!];
  const variances = teams.map((team) => team.sigma ** 2 + settings.tau ** 2);
  const teamVariance = variances[0] + variances[1] + 4 * settings.beta ** 2;
  const c = Math.sqrt(teamVariance);
  const direction = winner === 1 ? 1 : -1;
  const t = direction * (teams[0].mu - teams[1].mu) / c;
  const v = normalPdf(t) / Math.max(normalCdf(t), 1e-12);
  const w = v * (v + t);

  [pair1Id, pair2Id].forEach((id, index) => {
    const variance = variances[index];
    const sign = index === 0 ? direction : -direction;
    ratings.set(id, {
      mu: teams[index].mu + sign * (variance / c) * v,
      sigma: Math.sqrt(Math.max(1e-6, variance * (1 - (variance / teamVariance) * w))),
    });
  });
};

const getRound = (match: TournamentMatch) => {
  const phase = match.phase?.match(/^rodada(\d+)$/i);
  return phase ? Number(phase[1]) : 0;
};

const ineligibleResult = (): Super8FixedTeamPrediction => ({
  eligible: false,
  currentRound: 0,
  completedMatches: 0,
  remainingMatches: 0,
  nextMatches: [],
  podiumChanceByTeam: new Map(),
  skillByTeam: new Map(),
  matchReview: [],
});

const getMatchPair = (match: TournamentMatch, side: 1 | 2, pairsById: Record<string, TournamentPair>) => {
  const id = side === 1 ? match.pair1Id : match.pair2Id;
  return (side === 1 ? match.pair1 : match.pair2) || (id ? pairsById[id] : undefined);
};

const getActualWinner = (match: TournamentMatch): 1 | 2 => {
  if (match.winnerPairId === match.pair1Id || match.winnerPairId === match.pair1?.id) return 1;
  if (match.winnerPairId === match.pair2Id || match.winnerPairId === match.pair2?.id) return 2;
  const { g1, g2 } = parseScoresFromMatch(match);
  return g1 > g2 ? 1 : 2;
};

const makeSimulationMatch = (matchup: TeamMatchup, games1: number, games2: number, winner: 1 | 2): TournamentMatch => ({
  ...matchup.match,
  status: 'finished',
  scores: [{ p1: games1, p2: games2 }],
  result: `${games1}x${games2}`,
  winnerPairId: winner === 1 ? matchup.match.pair1Id || matchup.pair1.id : matchup.match.pair2Id || matchup.pair2.id,
});

const estimateScore = (chance1: number): [number, number] => {
  const favoriteGames = Math.max(4, Math.min(7, Math.round(Math.max(chance1, 1 - chance1) * 7)));
  return chance1 >= 0.5 ? [favoriteGames, 7 - favoriteGames] : [7 - favoriteGames, favoriteGames];
};

export const canUseSuper8FixedTeamPredictor = (
  event: TournamentEvent,
  category: EventCategory,
  isSevenGamesFormat: boolean,
) => {
  const scoreTarget = category.scoreTarget || event.scoreTarget || 'Inscrito';
  return isSuper8Event(event) && scoreTarget === 'Time' && isSevenGamesFormat;
};

export const calculateSuper8FixedTeamPrediction = ({
  teams,
  matches,
  pairsById,
  entries,
  isSevenGamesFormat,
  seedKey,
  runPodiumSimulations = true,
  predictorSettings,
}: FixedTeamPredictorInput): Super8FixedTeamPrediction => {
  const activeTeams = filterActiveTeams(teams, entries);
  if (!isSevenGamesFormat || activeTeams.length !== 8 || matches.length !== 28) return ineligibleResult();
  const settings = resolveSuper8PredictorSettings(predictorSettings);
  const teamIds = activeTeams.map((team) => team.id);
  if (new Set(teamIds).size !== 8 || teamIds.some((id) => !id)) return ineligibleResult();

  const matchups: TeamMatchup[] = [];
  for (const match of matches) {
    const round = getRound(match);
    const pair1 = getMatchPair(match, 1, pairsById);
    const pair2 = getMatchPair(match, 2, pairsById);
    if (!round || round > 7 || !pair1 || !pair2 || pair1.id === pair2.id) return ineligibleResult();
    if (match.pair1Id !== pair1.id || match.pair2Id !== pair2.id) return ineligibleResult();
    if (!teamIds.includes(pair1.id) || !teamIds.includes(pair2.id)) return ineligibleResult();
    if (match.status === 'finished') {
      const { g1, g2 } = parseScoresFromMatch(match);
      if (g1 + g2 !== 7 || g1 === g2) return ineligibleResult();
    }
    matchups.push({ match, round, pair1, pair2 });
  }
  matchups.sort((a, b) => a.round - b.round || (a.match.matchNumber ?? 0) - (b.match.matchNumber ?? 0) || a.match.id.localeCompare(b.match.id));

  const uniqueOpponents = new Set(matchups.map(({ pair1, pair2 }) => [pair1.id, pair2.id].sort().join('|')));
  if (uniqueOpponents.size !== 28) return ineligibleResult();

  for (let round = 1; round <= 7; round += 1) {
    const roundMatchups = matchups.filter((matchup) => matchup.round === round);
    const roundTeamIds = roundMatchups.flatMap(({ pair1, pair2 }) => [pair1.id, pair2.id]);
    if (roundMatchups.length !== 4 || roundTeamIds.length !== 8 || new Set(roundTeamIds).size !== 8 || teamIds.some((id) => !roundTeamIds.includes(id))) {
      return ineligibleResult();
    }
  }

  const ratings = createTeamRatings(activeTeams, settings);
  const completed = matchups.filter(({ match }) => match.status === 'finished');
  completed.forEach(({ match, pair1, pair2 }) => {
    updateTeamRatings(pair1.id, pair2.id, getActualWinner(match), ratings, settings);
  });

  const currentRound = matchups.find(({ match }) => match.status !== 'finished')?.round ?? 0;
  const nextMatches = currentRound ? matchups.filter((matchup) => matchup.round === currentRound) : [];
  const seed = `${seedKey}|${completed.map(({ match }) => `${match.id}:${parseScoresFromMatch(match).g1}-${parseScoresFromMatch(match).g2}`).join('|')}`;
  const random = seededRandom(seed);
  const podiumCounts = new Map<string, number>(teamIds.map((id) => [id, 0]));

  for (let simulation = 0; runPodiumSimulations && simulation < settings.simulations; simulation += 1) {
    const simulatedRatings = new Map<string, TeamRating>(teamIds.map((id) => [id, { ...ratings.get(id)! }]));
    const simulatedMatches = completed.map(({ match }) => match);

    for (const matchup of matchups) {
      if (matchup.match.status === 'finished') continue;
      const chance1 = teamWinProbability(matchup.pair1.id, matchup.pair2.id, simulatedRatings, settings);
      const winner: 1 | 2 = random() < chance1 ? 1 : 2;
      const winnerGames = sampleWinnerGames(random, settings);
      const games1 = winner === 1 ? winnerGames : 7 - winnerGames;
      const games2 = 7 - games1;
      updateTeamRatings(matchup.pair1.id, matchup.pair2.id, winner, simulatedRatings, settings);
      simulatedMatches.push(makeSimulationMatch(matchup, games1, games2, winner));
    }

    calculateSuper8FixedTeamStandings(activeTeams, simulatedMatches).forEach((standing) => {
      if (standing.rank <= 3) podiumCounts.set(standing.pair.id, (podiumCounts.get(standing.pair.id) || 0) + 1);
    });
  }

  const podiumChanceByTeam = new Map<string, number>();
  const skillByTeam = new Map<string, number>();
  teamIds.forEach((id) => {
    podiumChanceByTeam.set(id, (podiumCounts.get(id)! / settings.simulations) * 100);
    skillByTeam.set(id, ratings.get(id)!.mu);
  });

  const makePrediction = (matchup: TeamMatchup): Super8FixedTeamMatchPrediction => {
    const chance1 = teamWinProbability(matchup.pair1.id, matchup.pair2.id, ratings, settings);
    const [estimatedGames1, estimatedGames2] = estimateScore(chance1);
    const actual = parseScoresFromMatch(matchup.match);
    return {
      match: matchup.match,
      pair1: matchup.pair1,
      pair2: matchup.pair2,
      completed: matchup.match.status === 'finished',
      actualGames1: actual.g1,
      actualGames2: actual.g2,
      chance1: chance1 * 100,
      chance2: (1 - chance1) * 100,
      estimatedGames1,
      estimatedGames2,
      skill1: ratings.get(matchup.pair1.id)!.mu,
      skill2: ratings.get(matchup.pair2.id)!.mu,
    };
  };

  const matchReview: Super8FixedTeamMatchReview[] = [];
  if (completed.length === 28) {
    for (let round = 1; round <= 7; round += 1) {
      const beforeRoundRatings = createTeamRatings(activeTeams, settings);
      const earlierMatches = matchups.filter((matchup) => matchup.round < round);
      earlierMatches.forEach(({ match, pair1, pair2 }) => {
        updateTeamRatings(pair1.id, pair2.id, getActualWinner(match), beforeRoundRatings, settings);
      });
      matchups.filter((matchup) => matchup.round === round).forEach((matchup) => {
        const chance1 = teamWinProbability(matchup.pair1.id, matchup.pair2.id, beforeRoundRatings, settings);
        const [estimatedGames1, estimatedGames2] = estimateScore(chance1);
        const actual = parseScoresFromMatch(matchup.match);
        matchReview.push({
          matchId: matchup.match.id,
          round,
          matchNumber: matchup.match.matchNumber || matchReview.length + 1,
          pair1: matchup.pair1,
          pair2: matchup.pair2,
          actualGames1: actual.g1,
          actualGames2: actual.g2,
          estimatedGames1,
          estimatedGames2,
          winnerCorrect: getActualWinner(matchup.match) === (estimatedGames1 > estimatedGames2 ? 1 : 2),
          scoreCorrect: estimatedGames1 === actual.g1 && estimatedGames2 === actual.g2,
        });
      });
    }
  }

  return {
    eligible: true,
    currentRound,
    completedMatches: completed.length,
    remainingMatches: matches.length - completed.length,
    nextMatches: nextMatches.map(makePrediction),
    podiumChanceByTeam,
    skillByTeam,
    matchReview: matchReview.sort((a, b) => a.round - b.round || a.matchNumber - b.matchNumber),
  };
};
