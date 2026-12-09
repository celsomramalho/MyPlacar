import type { TournamentMatch, TournamentPair } from '@modules/events/types';
import { minifyPairForStorage } from '@modules/events/types';
import { formatMatchNumber } from './bracketGenerator';
import { parseScoresFromMatch } from './matchScoreEngine';

export interface TeamStanding {
  pair: TournamentPair;
  played: number;
  wins: number;
  losses: number;
  setsWon: number;
  setsLost: number;
  setsDiff: number;
  gamesWon: number;
  gamesLost: number;
  gamesDiff: number;
  gamesPct: number;
  rank: number;
  isTiedWithOthers?: boolean;
  isTechnicalTie?: boolean;
  tieBreakNote?: string;
}

export const calculateBracketStandings = (
  pairs: TournamentPair[],
  matches: TournamentMatch[],
  totalSetsConfig?: number
): TeamStanding[] => {
  const standingsMap: Record<string, TeamStanding> = {};

  pairs.forEach((pair) => {
    standingsMap[pair.id] = {
      pair,
      played: 0,
      wins: 0,
      losses: 0,
      setsWon: 0,
      setsLost: 0,
      setsDiff: 0,
      gamesWon: 0,
      gamesLost: 0,
      gamesDiff: 0,
      gamesPct: 0,
      rank: 1,
      isTiedWithOthers: false,
      tieBreakNote: undefined,
    };
  });

  let detectedMultiSet = totalSetsConfig ? totalSetsConfig > 1 : false;

  matches.forEach((match) => {
    if (match.status !== 'finished' || !match.winnerPairId) return;

    const p1Id = match.pair1Id;
    const p2Id = match.pair2Id;
    if (!p1Id || !p2Id || !standingsMap[p1Id] || !standingsMap[p2Id]) return;

    standingsMap[p1Id].played += 1;
    standingsMap[p2Id].played += 1;

    if (match.winnerPairId === p1Id) {
      standingsMap[p1Id].wins += 1;
      standingsMap[p2Id].losses += 1;
    } else if (match.winnerPairId === p2Id) {
      standingsMap[p2Id].wins += 1;
      standingsMap[p1Id].losses += 1;
    }

    const { g1, g2, s1, s2 } = parseScoresFromMatch(match);
    if (s1 + s2 > 1) {
      detectedMultiSet = true;
    }

    standingsMap[p1Id].gamesWon += g1;
    standingsMap[p1Id].gamesLost += g2;
    standingsMap[p2Id].gamesWon += g2;
    standingsMap[p2Id].gamesLost += g1;

    standingsMap[p1Id].setsWon += s1;
    standingsMap[p1Id].setsLost += s2;
    standingsMap[p2Id].setsWon += s2;
    standingsMap[p2Id].setsLost += s1;
  });

  const isMultiSet = detectedMultiSet;

  const standingsList = Object.values(standingsMap).map((st) => {
    const gamesTotal = st.gamesWon + st.gamesLost;
    return {
      ...st,
      gamesDiff: st.gamesWon - st.gamesLost,
      gamesPct: gamesTotal > 0 ? st.gamesWon / gamesTotal : 0,
      setsDiff: st.setsWon - st.setsLost,
    };
  });

  const winsGroups: Record<number, TeamStanding[]> = {};
  standingsList.forEach((st) => {
    if (!winsGroups[st.wins]) {
      winsGroups[st.wins] = [];
    }
    winsGroups[st.wins].push(st);
  });

  const sortedWinKeys = Object.keys(winsGroups)
    .map(Number)
    .sort((a, b) => b - a);

  const finalSortedStandings: TeamStanding[] = [];

  sortedWinKeys.forEach((winCount) => {
    const group = winsGroups[winCount];

    if (group.length === 1) {
      finalSortedStandings.push(group[0]);
      return;
    }

    const hasAnyPlayed = group.some((st) => st.played > 0);
    if (!hasAnyPlayed) {
      group.sort((a, b) => (a.pair.teamNumber ?? 999) - (b.pair.teamNumber ?? 999));
      finalSortedStandings.push(...group);
      return;
    }

    group.forEach((st) => {
      st.isTiedWithOthers = true;
    });

    if (group.length === 2) {
      const [t1, t2] = group;
      const directMatch = matches.find(
        (m) =>
          m.status === 'finished' &&
          m.winnerPairId &&
          ((m.pair1Id === t1.pair.id && m.pair2Id === t2.pair.id) ||
            (m.pair1Id === t2.pair.id && m.pair2Id === t1.pair.id))
      );

      if (directMatch && directMatch.winnerPairId) {
        const winner = directMatch.winnerPairId === t1.pair.id ? t1 : t2;
        const loser = directMatch.winnerPairId === t1.pair.id ? t2 : t1;

        winner.tieBreakNote = 'Desempate por Confronto Direto';
        loser.tieBreakNote = 'Desempate por Confronto Direto';

        finalSortedStandings.push(winner, loser);
        return;
      }
    }

    group.sort((a, b) => {
      if (isMultiSet && b.setsDiff !== a.setsDiff) {
        return b.setsDiff - a.setsDiff;
      }
      if (b.gamesDiff !== a.gamesDiff) {
        return b.gamesDiff - a.gamesDiff;
      }
      if (Math.abs(b.gamesPct - a.gamesPct) > 0.00001) {
        return b.gamesPct - a.gamesPct;
      }
      return (a.pair.teamNumber ?? 999) - (b.pair.teamNumber ?? 999);
    });

    const setsDiffVaries = isMultiSet && group.some((st) => st.setsDiff !== group[0].setsDiff);
    const gamesDiffVaries = group.some((st) => st.gamesDiff !== group[0].gamesDiff);
    const gamesPctVaries = group.some((st) => Math.abs(st.gamesPct - group[0].gamesPct) > 0.00001);

    group.forEach((st) => {
      if (setsDiffVaries) {
        st.tieBreakNote = `Desempate por Maior Saldo de Sets: ${st.setsDiff > 0 ? '+' : ''}${st.setsDiff} (${st.setsWon} - ${st.setsLost})`;
      } else if (gamesDiffVaries) {
        st.tieBreakNote = `Desempate por Maior Saldo de Games: ${st.gamesDiff > 0 ? '+' : ''}${st.gamesDiff} (${st.gamesWon} - ${st.gamesLost})`;
      } else if (gamesPctVaries) {
        st.tieBreakNote = `Desempate por Maior % Games: ${(st.gamesPct * 100).toFixed(1)}% (${st.gamesWon}/${st.gamesWon + st.gamesLost})`;
      } else {
        st.tieBreakNote = `Desempate por Sorteio da comissão (critérios matemáticos iguais)`;
      }
    });

    finalSortedStandings.push(...group);
  });

  finalSortedStandings.forEach((st, idx) => {
    st.rank = idx + 1;
  });

  return finalSortedStandings;
};

export interface Super8FixedTeamStandingsOptions {
  drawWinners?: string[];
}

const formatSignedFixedTeamStat = (value: number) => (value > 0 ? `+${value}` : String(value));
const formatFixedTeamTieStats = (standing: TeamStanding) =>
  `V ${standing.wins}, SG ${formatSignedFixedTeamStat(standing.gamesDiff)}, GP ${standing.gamesWon}, GC ${standing.gamesLost}`;

const getFixedTeamDrawWinnerIndex = (pair: TournamentPair, drawWinners: string[]): number => {
  if (!drawWinners || drawWinners.length === 0) return 999;
  const idLower = (pair.id || '').toLowerCase().trim();
  const codeLower = (pair.teamCode || '').toLowerCase().trim();
  for (let i = 0; i < drawWinners.length; i++) {
    const val = String(drawWinners[i] || '').toLowerCase().trim();
    if (!val) continue;
    if (idLower && idLower === val) return i;
    if (codeLower && codeLower === val) return i;
  }
  return 999;
};

const resolveFixedTeamDrawSubgroup = (
  subgroup: TeamStanding[],
  drawWinners: string[] = []
): TeamStanding[] => {
  if (subgroup.length <= 1) return subgroup;

  const winners = subgroup.filter((st) => getFixedTeamDrawWinnerIndex(st.pair, drawWinners) < 999);
  const nonWinners = subgroup.filter((st) => getFixedTeamDrawWinnerIndex(st.pair, drawWinners) >= 999);

  if (winners.length > 0) {
    winners.sort(
      (a, b) => getFixedTeamDrawWinnerIndex(a.pair, drawWinners) - getFixedTeamDrawWinnerIndex(b.pair, drawWinners)
    );
    winners.forEach((st, idx) => {
      st.isTechnicalTie = false;
      const order = getFixedTeamDrawWinnerIndex(st.pair, drawWinners) + 1;
      st.tieBreakNote =
        idx === 0
          ? `Desempate por sorteio (ganhador; ordem ${order}; ${formatFixedTeamTieStats(st)})`
          : `Desempate por sorteio (ordem ${order}; ${formatFixedTeamTieStats(st)})`;
    });

    nonWinners.sort((a, b) => (a.pair.teamNumber ?? 999) - (b.pair.teamNumber ?? 999));
    nonWinners.forEach((st) => {
      st.isTechnicalTie = nonWinners.length > 1;
      st.tieBreakNote =
        nonWinners.length > 1
          ? `Empate técnico (aguardando sorteio; ${formatFixedTeamTieStats(st)})`
          : `Desempate por sorteio (${formatFixedTeamTieStats(st)})`;
    });

    return [...winners, ...nonWinners];
  }

  subgroup.forEach((st) => {
    st.isTechnicalTie = true;
    st.tieBreakNote = `Empate técnico (aguardando sorteio; ${formatFixedTeamTieStats(st)})`;
  });
  return [...subgroup].sort((a, b) => (a.pair.teamNumber ?? 999) - (b.pair.teamNumber ?? 999));
};

const resolveFixedTeamTies = (
  group: TeamStanding[],
  matches: TournamentMatch[],
  drawWinners: string[] = [],
  allowHeadToHead = true
): TeamStanding[] => {
  if (group.length <= 1) return group;

  group.forEach((st) => {
    st.isTiedWithOthers = true;
  });

  // CASO 1: Exatamente 2 duplas empatadas
  if (group.length === 2) {
    const [t1, t2] = group;

    // 2º Critério: Maior saldo geral de games (games pró menos games contra)
    if (t1.gamesDiff !== t2.gamesDiff) {
      const higher = t1.gamesDiff > t2.gamesDiff ? t1 : t2;
      const lower = t1.gamesDiff > t2.gamesDiff ? t2 : t1;
      higher.tieBreakNote = `Posição definida pelo saldo geral de games: ${formatSignedFixedTeamStat(higher.gamesDiff)} (${higher.gamesWon}–${higher.gamesLost})`;
      lower.tieBreakNote = `Posição definida pelo saldo geral de games: ${formatSignedFixedTeamStat(lower.gamesDiff)} (${lower.gamesWon}–${lower.gamesLost})`;
      return [higher, lower];
    }

    // 3º Critério: Maior número de games pró
    if (t1.gamesWon !== t2.gamesWon) {
      const higher = t1.gamesWon > t2.gamesWon ? t1 : t2;
      const lower = t1.gamesWon > t2.gamesWon ? t2 : t1;
      higher.tieBreakNote = `Desempate por games pró: ${higher.gamesWon}`;
      lower.tieBreakNote = `Desempate por games pró: ${lower.gamesWon}`;
      return [higher, lower];
    }

    // 4º Critério: Confronto direto (exclusivo quando exatamente 2 duplas empatam nos 3 critérios anteriores)
    let t1DirectWins = 0;
    let t2DirectWins = 0;
    if (allowHeadToHead) {
      matches.forEach((m) => {
        if (m.status !== 'finished') return;
        const isDirect =
          (m.pair1Id === t1.pair.id && m.pair2Id === t2.pair.id) ||
          (m.pair1Id === t2.pair.id && m.pair2Id === t1.pair.id);
        if (!isDirect) return;

        const { g1, g2 } = parseScoresFromMatch(m);
        const winnerId = m.winnerPairId || (g1 !== g2 ? (g1 > g2 ? m.pair1Id : m.pair2Id) : undefined);
        if (winnerId === t1.pair.id) t1DirectWins += 1;
        else if (winnerId === t2.pair.id) t2DirectWins += 1;
      });
    }

    if (t1DirectWins !== t2DirectWins) {
      const winner = t1DirectWins > t2DirectWins ? t1 : t2;
      const loser = t1DirectWins > t2DirectWins ? t2 : t1;
      const wWins = winner === t1 ? t1DirectWins : t2DirectWins;
      const lWins = loser === t1 ? t1DirectWins : t2DirectWins;
      winner.tieBreakNote = `Desempate por confronto direto: ${wWins}–${lWins}`;
      loser.tieBreakNote = `Desempate por confronto direto: ${lWins}–${wWins}`;
      return [winner, loser];
    }

    // 5º Critério: Sorteio
    return resolveFixedTeamDrawSubgroup([t1, t2], drawWinners);
  }

  // CASO 2: 3 ou mais duplas empatadas em vitórias
  // 2º Critério: Separa subgrupos por Saldo Geral de Games (SG)
  const gamesDiffMap = new Map<number, TeamStanding[]>();
  group.forEach((st) => {
    const list = gamesDiffMap.get(st.gamesDiff) || [];
    list.push(st);
    gamesDiffMap.set(st.gamesDiff, list);
  });

  if (gamesDiffMap.size > 1) {
    const sortedDiffs = Array.from(gamesDiffMap.keys()).sort((a, b) => b - a);
    const result: TeamStanding[] = [];

    sortedDiffs.forEach((diff) => {
      const subgroup = gamesDiffMap.get(diff)!;
      if (subgroup.length === 1) {
        const st = subgroup[0];
        st.tieBreakNote = `Posição definida pelo saldo geral de games: ${formatSignedFixedTeamStat(st.gamesDiff)} (${st.gamesWon}–${st.gamesLost})`;
        result.push(st);
      } else {
        result.push(...resolveFixedTeamTies(subgroup, matches, drawWinners, allowHeadToHead));
      }
    });

    return result;
  }

  // 3º Critério: Separa subgrupos por Games Pró (GP)
  const gamesWonMap = new Map<number, TeamStanding[]>();
  group.forEach((st) => {
    const list = gamesWonMap.get(st.gamesWon) || [];
    list.push(st);
    gamesWonMap.set(st.gamesWon, list);
  });

  if (gamesWonMap.size > 1) {
    const sortedWon = Array.from(gamesWonMap.keys()).sort((a, b) => b - a);
    const result: TeamStanding[] = [];

    sortedWon.forEach((won) => {
      const subgroup = gamesWonMap.get(won)!;
      if (subgroup.length === 1) {
        const st = subgroup[0];
        st.tieBreakNote = `Desempate por games pró: ${st.gamesWon}`;
        result.push(st);
      } else {
        result.push(...resolveFixedTeamTies(subgroup, matches, drawWinners, allowHeadToHead));
      }
    });

    return result;
  }

  // 5º Critério: 3 ou mais duplas empatadas nos 3 primeiros critérios -> Sorteio (sem confronto direto)
  return resolveFixedTeamDrawSubgroup(group, drawWinners);
};

/**
 * Calcula a classificação de duplas no Super 8 Duplas Fixas:
 * 1º Maior número de vitórias
 * 2º Maior saldo geral de games (games pró menos games contra)
 * 3º Maior número de games pró
 * 4º Confronto direto (exclusivo quando exatamente 2 duplas empatam nos 3 critérios anteriores)
 * 5º Sorteio (quando permanecer o empate ou quando houver 3 ou mais duplas empatadas)
 */
export const calculateSuper8FixedTeamStandings = (
  pairs: TournamentPair[],
  matches: TournamentMatch[],
  options: Super8FixedTeamStandingsOptions = {}
): TeamStanding[] => {
  const drawWinners = options.drawWinners || [];
  const standingsMap: Record<string, TeamStanding> = {};

  pairs.forEach((pair) => {
    standingsMap[pair.id] = {
      pair,
      played: 0,
      wins: 0,
      losses: 0,
      setsWon: 0,
      setsLost: 0,
      setsDiff: 0,
      gamesWon: 0,
      gamesLost: 0,
      gamesDiff: 0,
      gamesPct: 0,
      rank: 1,
      isTiedWithOthers: false,
      isTechnicalTie: false,
      tieBreakNote: undefined,
    };
  });

  matches.forEach((match) => {
    if (match.status !== 'finished') return;

    const p1Id = match.pair1Id;
    const p2Id = match.pair2Id;
    if (!p1Id || !p2Id || !standingsMap[p1Id] || !standingsMap[p2Id]) return;

    const { g1, g2, s1, s2 } = parseScoresFromMatch(match);
    const winnerId = match.winnerPairId || (g1 !== g2 ? (g1 > g2 ? p1Id : p2Id) : undefined);
    if (!winnerId) return;

    standingsMap[p1Id].played += 1;
    standingsMap[p2Id].played += 1;

    if (winnerId === p1Id) {
      standingsMap[p1Id].wins += 1;
      standingsMap[p2Id].losses += 1;
    } else if (winnerId === p2Id) {
      standingsMap[p2Id].wins += 1;
      standingsMap[p1Id].losses += 1;
    }

    standingsMap[p1Id].gamesWon += g1;
    standingsMap[p1Id].gamesLost += g2;
    standingsMap[p2Id].gamesWon += g2;
    standingsMap[p2Id].gamesLost += g1;

    standingsMap[p1Id].setsWon += s1;
    standingsMap[p1Id].setsLost += s2;
    standingsMap[p2Id].setsWon += s2;
    standingsMap[p2Id].setsLost += s1;
  });

  const standingsList = Object.values(standingsMap).map((st) => {
    const gamesTotal = st.gamesWon + st.gamesLost;
    return {
      ...st,
      gamesDiff: st.gamesWon - st.gamesLost,
      gamesPct: gamesTotal > 0 ? st.gamesWon / gamesTotal : 0,
      setsDiff: st.setsWon - st.setsLost,
    };
  });

  const hasAnyPlayed = standingsList.some((st) => st.played > 0);
  if (!hasAnyPlayed) {
    return standingsList
      .sort((a, b) => (a.pair.teamNumber ?? 999) - (b.pair.teamNumber ?? 999))
      .map((st, idx) => ({ ...st, rank: idx + 1 }));
  }

  const winsGroups: Record<number, TeamStanding[]> = {};
  standingsList.forEach((st) => {
    if (!winsGroups[st.wins]) {
      winsGroups[st.wins] = [];
    }
    winsGroups[st.wins].push(st);
  });

  const sortedWinKeys = Object.keys(winsGroups)
    .map(Number)
    .sort((a, b) => b - a);

  const finalSortedStandings: TeamStanding[] = [];

  sortedWinKeys.forEach((winCount) => {
    const group = winsGroups[winCount];
    if (group.length === 1) {
      finalSortedStandings.push(group[0]);
      return;
    }

    const hasAnyPlayedInGroup = group.some((st) => st.played > 0);
    if (!hasAnyPlayedInGroup) {
      group.sort((a, b) => (a.pair.teamNumber ?? 999) - (b.pair.teamNumber ?? 999));
      finalSortedStandings.push(...group);
      return;
    }

    finalSortedStandings.push(...resolveFixedTeamTies(group, matches, drawWinners, group.length === 2));
  });

  finalSortedStandings.forEach((st, idx) => {
    if (idx === 0) {
      st.rank = 1;
      return;
    }
    const prev = finalSortedStandings[idx - 1];
    const areEqualTechnicalTie =
      Boolean(st.isTechnicalTie) &&
      Boolean(prev.isTechnicalTie) &&
      st.wins === prev.wins &&
      st.gamesDiff === prev.gamesDiff &&
      st.gamesWon === prev.gamesWon &&
      st.gamesLost === prev.gamesLost;

    st.rank = areEqualTechnicalTie ? prev.rank : idx + 1;
  });

  return finalSortedStandings;
};

export const updatePlayoffProgression = (
  allPairs: TournamentPair[],
  matches: TournamentMatch[]
): TournamentMatch[] => {
  const pairsById: Record<string, TournamentPair> = {};
  allPairs.forEach((p) => {
    pairsById[p.id] = p;
  });

  const updatedMatches = matches.map((m) => ({ ...m }));

  const categoryIds = new Set<string>();
  matches.forEach((m) => {
    if (m.categoryId) categoryIds.add(m.categoryId);
  });
  allPairs.forEach((p) => {
    if (p.categoryId) categoryIds.add(p.categoryId);
  });

  if (categoryIds.size === 0) {
    categoryIds.add('');
  }

  categoryIds.forEach((catId) => {
    const catMatches = updatedMatches.filter((m) =>
      catId ? m.categoryId === catId : true
    );
    const catPairs = allPairs.filter((p) =>
      catId
        ? p.categoryId === catId || (!p.categoryId && (p.p1?.categoryIds?.includes(catId) || p.p2?.categoryIds?.includes(catId)))
        : true
    );

    const b1Matches = catMatches.filter((m) => m.phase === 'chave1');
    const b2Matches = catMatches.filter((m) => m.phase === 'chave2');
    const semiMatches = catMatches.filter((m) => m.phase === 'semifinal');
    const finalMatch = catMatches.find((m) => m.phase === 'final');
    const thirdPlaceMatch = catMatches.find((m) => m.phase === '3lugar');

    const b1Pairs = catPairs.filter((p) => (p.bracket ?? 1) === 1);
    const b2Pairs = catPairs.filter((p) => p.bracket === 2);

    const b1Finished = b1Matches.length > 0 && b1Matches.every((m) => m.status === 'finished');
    const b2Finished = b2Matches.length > 0 && b2Matches.every((m) => m.status === 'finished');

    if (b1Finished && b2Finished && semiMatches.length === 2) {
      const s1Rank = calculateBracketStandings(b1Pairs, b1Matches);
      const s2Rank = calculateBracketStandings(b2Pairs, b2Matches);

      const b1_1st = s1Rank[0]?.pair;
      const b1_2nd = s1Rank[1]?.pair;
      const b2_1st = s2Rank[0]?.pair;
      const b2_2nd = s2Rank[1]?.pair;

      const s1Index = updatedMatches.findIndex((m) => m.id === semiMatches[0].id);
      if (s1Index !== -1 && b1_1st && b2_2nd) {
        updatedMatches[s1Index].pair1Id = b1_1st.id;
        updatedMatches[s1Index].pair2Id = b2_2nd.id;
        updatedMatches[s1Index].pair1 = minifyPairForStorage(b1_1st);
        updatedMatches[s1Index].pair2 = minifyPairForStorage(b2_2nd);
      }

      const s2Index = updatedMatches.findIndex((m) => m.id === semiMatches[1].id);
      if (s2Index !== -1 && b1_2nd && b2_1st) {
        updatedMatches[s2Index].pair1Id = b1_2nd.id;
        updatedMatches[s2Index].pair2Id = b2_1st.id;
        updatedMatches[s2Index].pair1 = minifyPairForStorage(b1_2nd);
        updatedMatches[s2Index].pair2 = minifyPairForStorage(b2_1st);
      }
    } else if (semiMatches.length === 2) {
      const s1Index = updatedMatches.findIndex((m) => m.id === semiMatches[0].id);
      if (s1Index !== -1) {
        delete updatedMatches[s1Index].pair1Id;
        delete updatedMatches[s1Index].pair2Id;
        delete updatedMatches[s1Index].pair1;
        delete updatedMatches[s1Index].pair2;
        if (!updatedMatches[s1Index].pair1Label) updatedMatches[s1Index].pair1Label = '1º chave1';
        if (!updatedMatches[s1Index].pair2Label) updatedMatches[s1Index].pair2Label = '2º chave2';
      }
      const s2Index = updatedMatches.findIndex((m) => m.id === semiMatches[1].id);
      if (s2Index !== -1) {
        delete updatedMatches[s2Index].pair1Id;
        delete updatedMatches[s2Index].pair2Id;
        delete updatedMatches[s2Index].pair1;
        delete updatedMatches[s2Index].pair2;
        if (!updatedMatches[s2Index].pair1Label) updatedMatches[s2Index].pair1Label = '2º chave1';
        if (!updatedMatches[s2Index].pair2Label) updatedMatches[s2Index].pair2Label = '1º chave2';
      }
    }

    const s1Updated = updatedMatches.find((m) => semiMatches[0] && m.id === semiMatches[0].id);
    const s2Updated = updatedMatches.find((m) => semiMatches[1] && m.id === semiMatches[1].id);

    if (
      s1Updated &&
      s2Updated &&
      s1Updated.status === 'finished' &&
      s2Updated.status === 'finished' &&
      s1Updated.winnerPairId &&
      s2Updated.winnerPairId
    ) {
      const s1WinnerId = s1Updated.winnerPairId;
      const s1LoserId = s1Updated.loserPairId || (s1WinnerId === s1Updated.pair1Id ? s1Updated.pair2Id : s1Updated.pair1Id);

      const s2WinnerId = s2Updated.winnerPairId;
      const s2LoserId = s2Updated.loserPairId || (s2WinnerId === s2Updated.pair1Id ? s2Updated.pair2Id : s2Updated.pair1Id);

      if (finalMatch && s1WinnerId && s2WinnerId) {
        const fIndex = updatedMatches.findIndex((m) => m.id === finalMatch.id);
        if (fIndex !== -1) {
          const p1 = pairsById[s1WinnerId];
          const p2 = pairsById[s2WinnerId];
          if (p1 && p2) {
            updatedMatches[fIndex].pair1Id = p1.id;
            updatedMatches[fIndex].pair2Id = p2.id;
            updatedMatches[fIndex].pair1 = minifyPairForStorage(p1);
            updatedMatches[fIndex].pair2 = minifyPairForStorage(p2);
          }
        }
      }

      if (thirdPlaceMatch && s1LoserId && s2LoserId) {
        const tIndex = updatedMatches.findIndex((m) => m.id === thirdPlaceMatch.id);
        if (tIndex !== -1) {
          const p1 = pairsById[s1LoserId];
          const p2 = pairsById[s2LoserId];
          if (p1 && p2) {
            updatedMatches[tIndex].pair1Id = p1.id;
            updatedMatches[tIndex].pair2Id = p2.id;
            updatedMatches[tIndex].pair1 = minifyPairForStorage(p1);
            updatedMatches[tIndex].pair2 = minifyPairForStorage(p2);
          }
        }
      }
    } else {
      if (finalMatch) {
        const fIndex = updatedMatches.findIndex((m) => m.id === finalMatch.id);
        if (fIndex !== -1) {
          delete updatedMatches[fIndex].pair1Id;
          delete updatedMatches[fIndex].pair2Id;
          delete updatedMatches[fIndex].pair1;
          delete updatedMatches[fIndex].pair2;
          if (!updatedMatches[fIndex].pair1Label && semiMatches[0]) {
            updatedMatches[fIndex].pair1Label = `Ganhador ${formatMatchNumber(semiMatches[0].matchNumber || 1)}`;
          }
          if (!updatedMatches[fIndex].pair2Label && semiMatches[1]) {
            updatedMatches[fIndex].pair2Label = `Ganhador ${formatMatchNumber(semiMatches[1].matchNumber || 2)}`;
          }
        }
      }
      if (thirdPlaceMatch) {
        const tIndex = updatedMatches.findIndex((m) => m.id === thirdPlaceMatch.id);
        if (tIndex !== -1) {
          delete updatedMatches[tIndex].pair1Id;
          delete updatedMatches[tIndex].pair2Id;
          delete updatedMatches[tIndex].pair1;
          delete updatedMatches[tIndex].pair2;
          if (!updatedMatches[tIndex].pair1Label && semiMatches[0]) {
            updatedMatches[tIndex].pair1Label = `Perdedor ${formatMatchNumber(semiMatches[0].matchNumber || 1)}`;
          }
          if (!updatedMatches[tIndex].pair2Label && semiMatches[1]) {
            updatedMatches[tIndex].pair2Label = `Perdedor ${formatMatchNumber(semiMatches[1].matchNumber || 2)}`;
          }
        }
      }
    }
  });

  return updatedMatches;
};
