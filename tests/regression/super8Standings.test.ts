/**
 * Testes de regressão: Critérios de desempate do Super 8 Individual (duplas rotativas)
 *
 * Critérios oficiais — Super 8 Individual:
 *   1º Maior número de vitórias.
 *   2º Maior saldo geral de games (games pró menos games contra).
 *   3º Maior número de games pró.
 *   4º Confronto direto, exclusivamente quando houver exatamente dois atletas empatados nos três critérios anteriores.
 *   5º Maior saldo de games nos confrontos diretos, caso cada atleta tenha vencido a mesma quantidade de confrontos.
 *   6º Sorteio, quando permanecer o empate ou quando houver três ou mais atletas empatados.
 */

import { describe, expect, it } from 'vitest';
import type { EventCategory, TournamentEntry, TournamentEvent, TournamentMatch, TournamentPair } from '../../src/modules/events/types';
import { calculateSuper8PlayerStandings } from '../../src/modules/events/services/matchProgression';
import { calculateSuper8FixedTeamStandings } from '../../src/modules/events/domain/brackets/engine/bracketProgressionEngine';
import { isSuper8FixedTeamsCategory, resolveIndividualStandingsOptions } from '../../src/modules/events/services/eventTypeHelpers';
import { getCategoryTieBreakCriteria } from '../../src/modules/events/services/tieBreakCriteria';
import { renderCategoryCalculationPagesHtml } from '../../src/modules/events/services/calculationWorksheetPdf';

let pinCounter = 1000;

const makeEntry = (name: string, pinOverride?: string): TournamentEntry => {
  const pin = pinOverride || String(pinCounter++);
  return {
    email: `${name.toLowerCase().replace(/\s+/g, '.')}@teste.com`,
    name,
    nickname: name,
    pin,
    gender: 'M',
    categoryIds: ['cat1'],
    joinedAt: 0,
    shirtSize: 'M',
    phone: '',
    checkedIn: false,
    disabled: false,
    disabledReason: '',
  };
};

/**
 * Cria uma partida de duplas do Super 8
 */
const makeMatch = (
  id: string,
  a1: TournamentEntry,
  pa: TournamentEntry,
  b1: TournamentEntry,
  pb: TournamentEntry,
  scores: string,
  pair1Wins: boolean
): TournamentMatch => ({
  id,
  status: 'finished',
  categoryId: 'cat1',
  matchNumber: Number(id.replace(/\D/g, '')) || 1,
  matchCode: id,
  phase: 'rodada1',
  result: scores,
  pair1Id: `pair_${id}_1`,
  pair2Id: `pair_${id}_2`,
  pair1: { id: `pair_${id}_1`, p1: a1, p2: pa },
  pair2: { id: `pair_${id}_2`, p1: b1, p2: pb },
  winnerPairId: pair1Wins ? `pair_${id}_1` : `pair_${id}_2`,
});

describe('S8-T01 - Confronto Direto entre 2 atletas empatados em vitórias', () => {
  it('desempata por confronto direto quando há vitória clara no H2H entre os 2 empatados', () => {
    const a = makeEntry('Ana');
    const b = makeEntry('Bruno');
    const c = makeEntry('Carlos');
    const d = makeEntry('Diego');

    // Parceiros flutuantes (não inscritos nos entries do torneio)
    const p1 = makeEntry('P1');
    const p2 = makeEntry('P2');
    const p3 = makeEntry('P3');
    const p4 = makeEntry('P4');

    const entries = [a, b, c, d];

    // C vence A (6/4)
    // D vence A (6/4)
    // A vence B (6/4) -> Confronto direto entre A e B!
    // B vence C (6/4)
    // D vence B (6/4)
    // C vence D (6/4)
    //
    // C: 2 vitórias (vs A, vs D)
    // D: 2 vitórias (vs A, vs B)
    // A: 1 vitória (vs B), 2 derrotas (vs C, vs D)
    // B: 1 vitória (vs C), 2 derrotas (vs A, vs D)
    // A e B estão empatados com 1 vitória cada!
    // H2H entre A e B: A venceu B por 6/4!
    const matches: TournamentMatch[] = [
      makeMatch('m1', c, p1, a, p2, '6/4', true),
      makeMatch('m2', d, p1, a, p2, '6/4', true),
      makeMatch('m3', a, p1, b, p2, '6/4', true),
      makeMatch('m4', b, p1, c, p2, '6/4', true),
      makeMatch('m5', d, p1, b, p2, '6/4', true),
      makeMatch('m6', c, p1, d, p2, '6/4', true),
    ];

    const standings = calculateSuper8PlayerStandings(entries, matches, 'wins');

    const aS = standings.find((s) => s.entry.name === 'Ana')!;
    const bS = standings.find((s) => s.entry.name === 'Bruno')!;

    expect(aS.wins).toBe(1);
    expect(bS.wins).toBe(1);

    // Ana deve estar à frente de Bruno por ter vencido o confronto direto
    expect(aS.rank).toBeLessThan(bS.rank!);
    expect(aS.tieBreakNote).toBe('Desempate por vitórias no confronto direto: 1–0');
    expect(bS.tieBreakNote).toBe('Desempate por vitórias no confronto direto: 0–1');
    expect(aS.isTechnicalTie).toBe(false);
    expect(bS.isTechnicalTie).toBe(false);
  });
});

describe('S8-T02 - Empate Técnico entre 2 atletas com números 100% idênticos', () => {
  it('marca empate técnico, nota informativa e compartilha o mesmo rank quando stats são idênticos', () => {
    const a = makeEntry('PlayerA');
    const b = makeEntry('PlayerB');
    const c = makeEntry('PlayerC');

    const pX = makeEntry('ParceiroX');
    const pY = makeEntry('ParceiroY');

    const entries = [a, b, c];

    // A e B jogam entre si 2 vezes (1 vitória cada, com 6x4 e 4x6) -> H2H rigorosamente empatado: 1-1, games 10-10
    // Ambos perdem para C por 4x6
    //
    // A: 1 vitória, 2 derrotas; gamesWon = 6 + 4 + 4 = 14; gamesLost = 4 + 6 + 6 = 16; saldo = -2
    // B: 1 vitória, 2 derrotas; gamesWon = 4 + 6 + 4 = 14; gamesLost = 6 + 4 + 6 = 16; saldo = -2
    // C: 2 vitórias, 0 derrotas -> 1º lugar
    //
    // Todos os critérios matemáticos entre A e B são RIGOROSAMENTE idênticos!
    const matches: TournamentMatch[] = [
      makeMatch('m1', a, pX, b, pY, '6/4', true),  // A vence B (6/4)
      makeMatch('m2', b, pX, a, pY, '6/4', true),  // B vence A (6/4)
      makeMatch('m3', c, pX, a, pY, '6/4', true),  // C vence A (6/4)
      makeMatch('m4', c, pX, b, pY, '6/4', true),  // C vence B (6/4)
    ];

    const standings = calculateSuper8PlayerStandings(entries, matches, 'wins');

    const aS = standings.find((s) => s.entry.name === 'PlayerA')!;
    const bS = standings.find((s) => s.entry.name === 'PlayerB')!;
    const cS = standings.find((s) => s.entry.name === 'PlayerC')!;

    // Carlos é 1º colocado
    expect(cS.rank).toBe(1);

    // PlayerA e PlayerB possuem números 100% idênticos
    expect(aS.wins).toBe(bS.wins);
    expect(aS.losses).toBe(bS.losses);
    expect(aS.gamesWon).toBe(bS.gamesWon);
    expect(aS.gamesLost).toBe(bS.gamesLost);
    expect(aS.gamesDiff).toBe(bS.gamesDiff);

    // Ambos devem ser marcados com Empate Técnico
    expect(aS.isTechnicalTie).toBe(true);
    expect(bS.isTechnicalTie).toBe(true);
    expect(aS.isTiedWithOthers).toBe(true);
    expect(bS.isTiedWithOthers).toBe(true);

    // O rank DEVE ser compartilhado (ambos 2º lugar)
    expect(aS.rank).toBe(2);
    expect(bS.rank).toBe(2);

    // Nota de desempate deve explicitar o Empate Técnico aguardando sorteio (6º critério do Super 8 Individual)
    expect(aS.tieBreakNote).toBe('Empate técnico (aguardando sorteio; V 1, SG -2, GP 14, GC 16)');
    expect(bS.tieBreakNote).toBe('Empate técnico (aguardando sorteio; V 1, SG -2, GP 14, GC 16)');
  });

  it('NÃO gera empate técnico quando saldo de games é diferente', () => {
    const a = makeEntry('Ana');
    const b = makeEntry('Bruno');
    const c = makeEntry('Carlos');
    const pX = makeEntry('PX');
    const pY = makeEntry('PY');

    const entries = [a, b, c];

    // Ana e Bruno nunca se enfrentaram diretamente, mas ambos têm 1 vitória
    // Ana venceu C por 6/1 (+5 saldo)
    // Bruno venceu C por 6/4 (+2 saldo)
    // Ana perdeu de C por 4/6 (-2 saldo) -> Ana saldo total: +3
    // Bruno perdeu de C por 1/6 (-5 saldo) -> Bruno saldo total: -3
    const matches: TournamentMatch[] = [
      makeMatch('m1', a, pX, c, pY, '6/1', true),
      makeMatch('m2', c, pX, a, pY, '6/4', true),
      makeMatch('m3', b, pX, c, pY, '6/4', true),
      makeMatch('m4', c, pX, b, pY, '6/1', true),
    ];

    const standings = calculateSuper8PlayerStandings(entries, matches, 'wins');
    const aS = standings.find((s) => s.entry.name === 'Ana')!;
    const bS = standings.find((s) => s.entry.name === 'Bruno')!;

    expect(aS.wins).toBe(1);
    expect(bS.wins).toBe(1);
    expect(aS.gamesDiff).toBe(3);
    expect(bS.gamesDiff).toBe(-3);

    // Classificação definida pelo saldo de games, sem empate técnico.
    expect(aS.rank).toBeLessThan(bS.rank!);
    expect(aS.isTechnicalTie).toBeFalsy();
    expect(bS.isTechnicalTie).toBeFalsy();
    expect(aS.tieBreakNote).toBe('Posição definida pelo saldo geral de games: +3 (10–7)');
    expect(bS.tieBreakNote).toBe('Posição definida pelo saldo geral de games: -3 (7–10)');
  });
});

describe('S8-T03 - Desempate em grupo de 3 atletas por Saldo de Games', () => {
  it('separa 3 atletas com vitórias iguais pelo saldo de games decrescente', () => {
    const a = makeEntry('Ana');
    const b = makeEntry('Bruno');
    const c = makeEntry('Carlos');
    const pX = makeEntry('PX');
    const pY = makeEntry('PY');

    const entries = [a, b, c];

    // Todos com 1 vitória e 1 derrota (ciclo):
    // A vence B: 7/1 (A diff: +6, B diff: -6)
    // B vence C: 6/4 (B diff: +2, C diff: -2)
    // C vence A: 6/5 (C diff: +1, A diff: -1)
    //
    // A saldo: +5
    // C saldo: -1
    // B saldo: -4
    const matches: TournamentMatch[] = [
      makeMatch('m1', a, pX, b, pY, '7/1', true),
      makeMatch('m2', b, pX, c, pY, '6/4', true),
      makeMatch('m3', c, pX, a, pY, '6/5', true),
    ];

    const standings = calculateSuper8PlayerStandings(entries, matches, 'wins');

    const aS = standings.find((s) => s.entry.name === 'Ana')!;
    const cS = standings.find((s) => s.entry.name === 'Carlos')!;
    const bS = standings.find((s) => s.entry.name === 'Bruno')!;

    expect(aS.rank).toBe(1);
    expect(cS.rank).toBe(2);
    expect(bS.rank).toBe(3);

    // Como os saldos são diferentes (+5, -1, -4), a classificação é simples e direta
    expect(aS.tieBreakNote).toBe('Posição definida pelo saldo geral de games: +5 (12–7)');
    expect(cS.tieBreakNote).toBe('Posição definida pelo saldo geral de games: -1 (10–11)');
    expect(bS.tieBreakNote).toBe('Posição definida pelo saldo geral de games: -4 (7–11)');
  });
});

describe('S8-T04 - Regressão: Cenário do Bug do Usuário (2 atletas empatados em grupo maior)', () => {
  /**
   * Cenário idêntico à imagem reportada:
   * Em um grupo de atletas com o mesmo número de vitórias:
   * - 1 atleta tem saldo superior (+12) e fica em 2º lugar isolado por Saldo de Games
   * - 2 atletas (Sup8F_D_001 e Sup8F_D_002) possuem EXATAMENTE os mesmos números:
   *   4 vitórias, 2 derrotas, saldo +8 (25 - 17)
   *
   * Bug anterior:
   *   Sup8F_D_001 recebia rank 2 com "Desempate por Saldo de Games: +8 (25 - 17)"
   *   Sup8F_D_002 recebia rank 3 com "Desempate por Saldo de Games: +8 (25 - 17)"
   *   (absurdo: afirmava desempate por saldo quando ambos tinham o mesmo saldo!)
   *
   * Comportamento corrigido:
   *   - O atleta com saldo +12 recebe rank 2 e nota de Saldo de Games
   *   - Sup8F_D_001 e Sup8F_D_002 NÃO recebem nota de desempate por saldo entre si
   *   - Sup8F_D_001 e Sup8F_D_002 são marcados com Empate Técnico
   *   - Ambos compartilham o mesmo rank (ambos 3º lugar)!
   */
  it('reconhece empate técnico entre dois atletas com números idênticos dentro de um grupo com 4 vitórias', () => {
    const top = makeEntry('TopLeader');
    const pBetter = makeEntry('BetterSaldo');
    const p1 = makeEntry('Sup8F_D_001');
    const p2 = makeEntry('Sup8F_D_002');
    const lower = makeEntry('LowerPlayer');

    const pX = makeEntry('PX');
    const pY = makeEntry('PY');

    const entries = [top, pBetter, p1, p2, lower];

    // TopLeader vence 5 partidas (1º isolado)
    // BetterSaldo, Sup8F_D_001 e Sup8F_D_002 terminam todos com 2 vitórias:
    // - BetterSaldo tem saldo +8 (18 - 10)
    // - Sup8F_D_001 tem saldo +2 (14 - 12)
    // - Sup8F_D_002 tem saldo +2 (14 - 12)
    // - Sup8F_D_001 e Sup8F_D_002 empatam entre si no H2H (1 vitória cada, placar 5/5)
    const matches: TournamentMatch[] = [
      // TopLeader vence todos
      makeMatch('m1', top, pX, pBetter, pY, '6/2', true),
      makeMatch('m2', top, pX, p1, pY, '6/2', true),
      makeMatch('m3', top, pX, p2, pY, '6/2', true),
      makeMatch('m4', top, pX, lower, pY, '6/0', true),

      // BetterSaldo vence lower duas vezes com placar elástico
      makeMatch('m5', pBetter, pX, lower, pY, '6/1', true),
      makeMatch('m6', pBetter, pX, lower, pY, '6/1', true),

      // p1 e p2 vencem lower por 5/1 cada
      makeMatch('m7', p1, pX, lower, pY, '5/1', true),
      makeMatch('m10', p2, pX, lower, pY, '5/1', true),

      // p1 e p2 jogam entre si 1-1 no H2H com mesmo placar
      makeMatch('m8', p1, pX, p2, pY, '5/5', true),
      makeMatch('m9', p2, pX, p1, pY, '5/5', true),
    ];

    const standings = calculateSuper8PlayerStandings(entries, matches, 'wins');

    const s1 = standings.find((s) => s.entry.name === 'Sup8F_D_001')!;
    const s2 = standings.find((s) => s.entry.name === 'Sup8F_D_002')!;
    const sBetter = standings.find((s) => s.entry.name === 'BetterSaldo')!;

    // BetterSaldo, p1 e p2 têm todos 2 vitórias
    expect(sBetter.wins).toBe(2);
    expect(s1.wins).toBe(2);
    expect(s2.wins).toBe(2);

    // BetterSaldo tem saldo superior e fica à frente, sem empate técnico.
    expect(sBetter.gamesDiff).toBeGreaterThan(s1.gamesDiff);
    expect(sBetter.rank).toBeLessThan(s1.rank!);
    expect(sBetter.tieBreakNote).toBe('Posição definida pelo saldo geral de games: +6 (14–8)');

    // p1 e p2 têm números idênticos
    expect(s1.gamesDiff).toBe(s2.gamesDiff);
    expect(s1.gamesWon).toBe(s2.gamesWon);
    expect(s1.gamesLost).toBe(s2.gamesLost);

    // p1 e p2 NÃO devem dizer que desempataram um contra o outro por Saldo de Games
    expect(s1.isTechnicalTie).toBe(true);
    expect(s2.isTechnicalTie).toBe(true);
    expect(s1.tieBreakNote).toBe('Empate técnico (aguardando sorteio; V 2, SG 0, GP 17, GC 17)');
    expect(s2.tieBreakNote).toBe('Empate técnico (aguardando sorteio; V 2, SG 0, GP 17, GC 17)');

    // Ambos devem compartilhar a mesma posição (mesmo rank)
    expect(s1.rank).toBe(s2.rank);
  });

  it('quando o saldo de games é diferente entre atletas com mesmas vitórias, define a posição sem empate técnico', () => {
    // Cenário das imagens enviadas pelo usuário:
    // Sup8F_D_002 e Sup8F_D_003 têm 5 vitórias, mas saldos +11 e +7
    // Sup8F_D_001 e Sup8F_D_004 têm 4 vitórias, mas saldos +5 e +1
    const p1 = makeEntry('Sup8F_D_001');
    const p2 = makeEntry('Sup8F_D_002');
    const p3 = makeEntry('Sup8F_D_003');
    const p4 = makeEntry('Sup8F_D_004');
    const pX = makeEntry('PX');
    const pY = makeEntry('PY');

    const entries = [p1, p2, p3, p4];

    // Simulando partidas para atingir saldos distintos
    const matches: TournamentMatch[] = [
      // p2 e p3 com 2 vitórias cada sobre p1 e p4, com placares diferentes
      makeMatch('m1', p2, pX, p1, pY, '6/1', true), // p2: +5
      makeMatch('m2', p2, pX, p4, pY, '6/2', true), // p2: +4 (total +9)
      makeMatch('m3', p3, pX, p1, pY, '6/3', true), // p3: +3
      makeMatch('m4', p3, pX, p4, pY, '6/4', true), // p3: +2 (total +5)
      // p1 vence p4
      makeMatch('m5', p1, pX, p4, pY, '6/3', true),
    ];

    const standings = calculateSuper8PlayerStandings(entries, matches, 'wins');

    const s2 = standings.find((s) => s.entry.name === 'Sup8F_D_002')!;
    const s3 = standings.find((s) => s.entry.name === 'Sup8F_D_003')!;

    // Ambos têm 2 vitórias, mas p2 tem saldo maior (+9 vs +5)
    expect(s2.wins).toBe(2);
    expect(s3.wins).toBe(2);
    expect(s2.gamesDiff).toBeGreaterThan(s3.gamesDiff);

    // A posição é definida pelo saldo de games, sem empate técnico.
    expect(s2.rank).toBe(1);
    expect(s3.rank).toBe(2);
    expect(s2.tieBreakNote).toBe('Posição definida pelo saldo geral de games: +9 (12–3)');
    expect(s3.tieBreakNote).toBe('Posição definida pelo saldo geral de games: +5 (12–7)');
    expect(s2.isTechnicalTie).toBeFalsy();
    expect(s3.isTechnicalTie).toBeFalsy();
  });
});

describe('S8-T06 - Opções de Desempate Técnico: Alfabético, Sorteio e Rank Compartilhado', () => {
  const setupTiedMatchData = () => {
    const a = makeEntry('Beto Costa');
    const b = makeEntry('Alice Silva');
    const c = makeEntry('Carlos Top');
    const pX = makeEntry('ParceiroX');
    const pY = makeEntry('ParceiroY');

    const entries = [a, b, c];

    // Carlos vence ambos
    // Beto e Alice empatam rigorosamente em tudo
    const matches: TournamentMatch[] = [
      makeMatch('m1', c, pX, a, pY, '6/3', true),
      makeMatch('m2', c, pX, b, pY, '6/3', true),
      makeMatch('m3', a, pX, b, pY, '6/4', true),
      makeMatch('m4', b, pX, a, pY, '6/4', true),
    ];

    return { a, b, c, entries, matches };
  };

  it('ignora "Rank Compartilhado" e aguarda o sorteio no Super 8 rotativo', () => {
    const { entries, matches } = setupTiedMatchData();

    const standings = calculateSuper8PlayerStandings(entries, matches, {
      scoringMode: 'wins',
      technicalTieBreak: 'Rank Compartilhado',
    });

    const betoS = standings.find((s) => s.entry.name === 'Beto Costa')!;
    const aliceS = standings.find((s) => s.entry.name === 'Alice Silva')!;

    expect(betoS.rank).toBe(2);
    expect(aliceS.rank).toBe(2);
    expect(betoS.isTechnicalTie).toBe(true);
    expect(aliceS.isTechnicalTie).toBe(true);
    expect(betoS.tieBreakNote).toBe('Empate técnico (aguardando sorteio; V 1, SG -3, GP 13, GC 16)');
    expect(aliceS.tieBreakNote).toBe('Empate técnico (aguardando sorteio; V 1, SG -3, GP 13, GC 16)');
  });

  it('ignora "Alfabético" e aguarda sorteio no Super 8 rotativo', () => {
    const { entries, matches } = setupTiedMatchData();

    const standings = calculateSuper8PlayerStandings(entries, matches, {
      scoringMode: 'wins',
      technicalTieBreak: 'Alfabético',
    });

    const betoS = standings.find((s) => s.entry.name === 'Beto Costa')!;
    const aliceS = standings.find((s) => s.entry.name === 'Alice Silva')!;

    expect(aliceS.rank).toBe(2);
    expect(betoS.rank).toBe(2);
    expect(aliceS.isTechnicalTie).toBe(true);
    expect(betoS.isTechnicalTie).toBe(true);
    expect(aliceS.tieBreakNote).toBe('Empate técnico (aguardando sorteio; V 1, SG -3, GP 13, GC 16)');
    expect(betoS.tieBreakNote).toBe('Empate técnico (aguardando sorteio; V 1, SG -3, GP 13, GC 16)');
  });

  it('quando technicalTieBreak é "Sorteio" sem indicação de ganhador, aguarda sorteio com rank compartilhado', () => {
    const { entries, matches } = setupTiedMatchData();

    const standings = calculateSuper8PlayerStandings(entries, matches, {
      scoringMode: 'wins',
      technicalTieBreak: 'Sorteio',
      drawWinners: [],
    });

    const betoS = standings.find((s) => s.entry.name === 'Beto Costa')!;
    const aliceS = standings.find((s) => s.entry.name === 'Alice Silva')!;

    expect(betoS.rank).toBe(2);
    expect(aliceS.rank).toBe(2);
    expect(betoS.isTechnicalTie).toBe(true);
    expect(aliceS.isTechnicalTie).toBe(true);
    expect(betoS.tieBreakNote).toBe('Empate técnico (aguardando sorteio; V 1, SG -3, GP 13, GC 16)');
    expect(aliceS.tieBreakNote).toBe('Empate técnico (aguardando sorteio; V 1, SG -3, GP 13, GC 16)');
  });

  it('quando technicalTieBreak é "Sorteio" e o ganhador é apontado, atualiza a classificação com ranks distintos', () => {
    const { a, b, entries, matches } = setupTiedMatchData();

    // Administrador aponta Beto Costa (PIN do atleta a) como ganhador do sorteio
    const standings = calculateSuper8PlayerStandings(entries, matches, {
      scoringMode: 'wins',
      technicalTieBreak: 'Sorteio',
      drawWinners: [a.pin],
    });

    const betoS = standings.find((s) => s.entry.name === 'Beto Costa')!;
    const aliceS = standings.find((s) => s.entry.name === 'Alice Silva')!;

    // Beto venceu o sorteio manual -> 2º lugar
    // Alice perdeu o sorteio manual -> 3º lugar
    expect(betoS.rank).toBe(2);
    expect(aliceS.rank).toBe(3);
    expect(betoS.isTechnicalTie).toBe(false);
    expect(aliceS.isTechnicalTie).toBe(false);
    expect(betoS.tieBreakNote).toBe('Desempate por sorteio (ganhador; ordem 1; V 1, SG -3, GP 13, GC 16)');
    expect(aliceS.tieBreakNote).toBe('Desempate por sorteio (V 1, SG -3, GP 13, GC 16)');
  });

  it('suporta múltiplos grupos de empate técnico na mesma categoria (ex: 2 atletas em 1º e 3 em 3º)', () => {
    // Grupo 1: dois atletas com 2 vitórias e mesmo saldo
    const p1A = makeEntry('Líder A');
    const p1B = makeEntry('Líder B');

    // Grupo 2: três atletas com 1 vitória e mesmo saldo
    const p3A = makeEntry('Terceiro A');
    const p3B = makeEntry('Terceiro B');
    const p3C = makeEntry('Terceiro C');

    const pX = makeEntry('PX');
    const pY = makeEntry('PY');

    const entries = [p1A, p1B, p3A, p3B, p3C];

    const matches: TournamentMatch[] = [
      // p1A e p1B têm 3 vitórias cada e empatam rigorosamente entre si no H2H (1-1, 10-10 games)
      makeMatch('m1', p1A, pX, pY, pY, '6/0', true),
      makeMatch('m2', p1A, pX, pY, pY, '6/0', true),
      makeMatch('m3', p1B, pX, pY, pY, '6/0', true),
      makeMatch('m4', p1B, pX, pY, pY, '6/0', true),
      makeMatch('m01', p1A, pX, p1B, pY, '6/4', true),
      makeMatch('m02', p1B, pX, p1A, pY, '6/4', true),

      // p3A, p3B, p3C têm 2 vitórias cada e empatam rigorosamente entre si no H2H
      makeMatch('m5', p3A, pX, p3B, pY, '6/4', true),
      makeMatch('m6', p3B, pX, p3A, pY, '6/4', true),
      makeMatch('m7', p3B, pX, p3C, pY, '6/4', true),
      makeMatch('m8', p3C, pX, p3B, pY, '6/4', true),
      makeMatch('m9', p3C, pX, p3A, pY, '6/4', true),
      makeMatch('m10', p3A, pX, p3C, pY, '6/4', true),
    ];

    // Admin aponta Líder B para o 1º lugar, e a ordem para o 3º lugar: p3C, depois p3A
    const standings = calculateSuper8PlayerStandings(entries, matches, {
      scoringMode: 'wins',
      technicalTieBreak: 'Sorteio',
      drawWinners: [p1B.pin, p3C.pin, p3A.pin],
    });

    const s1A = standings.find((s) => s.entry.name === 'Líder A')!;
    const s1B = standings.find((s) => s.entry.name === 'Líder B')!;
    const s3A = standings.find((s) => s.entry.name === 'Terceiro A')!;
    const s3B = standings.find((s) => s.entry.name === 'Terceiro B')!;
    const s3C = standings.find((s) => s.entry.name === 'Terceiro C')!;

    // Grupo do 1º lugar:
    expect(s1B.rank).toBe(1);
    expect(s1A.rank).toBe(2);
    expect(s1B.tieBreakNote).toBe('Desempate por sorteio (ganhador; ordem 1; V 3, SG +12, GP 22, GC 10)');
    expect(s1A.tieBreakNote).toBe('Desempate por sorteio (V 3, SG +12, GP 22, GC 10)');

    // Grupo do 3º lugar:
    expect(s3C.rank).toBe(3);
    expect(s3A.rank).toBe(4);
    expect(s3B.rank).toBe(5);
    expect(s3C.tieBreakNote).toBe('Desempate por sorteio (ganhador; ordem 2; V 2, SG 0, GP 20, GC 20)');
    expect(s3A.tieBreakNote).toBe('Desempate por sorteio (ordem 3; V 2, SG 0, GP 20, GC 20)');
    expect(s3B.tieBreakNote).toBe('Desempate por sorteio (V 2, SG 0, GP 20, GC 20)');
  });
});

describe('S8-T07 - Regras oficiais Super 8 Individual (6 critérios sem % de games)', () => {
  it('prioriza saldo geral (2º) e games pró (3º) antes de confronto direto (4º e 5º)', () => {
    const a = makeEntry('Ana');
    const b = makeEntry('Bruno');
    const c = makeEntry('Carlos');
    const pX = makeEntry('PX');
    const pY = makeEntry('PY');
    const entries = [a, b, c];

    // Bruno vence Ana no H2H (4/3), mas Ana vence Carlos por 7/0 e Bruno perde de Carlos por 0/7
    // Ana: 1V, GP 10, GC 4, SG +6
    // Bruno: 1V, GP 4, GC 10, SG -6
    const matches: TournamentMatch[] = [
      makeMatch('m1', b, pX, a, pY, '4/3', true),
      makeMatch('m2', a, pX, c, pY, '7/0', true),
      makeMatch('m3', c, pX, b, pY, '7/0', true),
    ];

    const standings = calculateSuper8PlayerStandings(entries, matches, 'wins');
    const aS = standings.find((s) => s.entry.name === 'Ana')!;
    const bS = standings.find((s) => s.entry.name === 'Bruno')!;

    expect(aS.rank).toBeLessThan(bS.rank!);
    expect(aS.tieBreakNote).toContain('saldo geral de games');
  });

  it('usa games pró (3º) antes de confronto direto (4º) quando saldo geral é igual', () => {
    const a = makeEntry('Ana');
    const b = makeEntry('Bruno');
    const c = makeEntry('Carlos');
    const d = makeEntry('Diego');
    const pX = makeEntry('PX');
    const pY = makeEntry('PY');
    const allEntries = [a, b, c, d];
    const matches: TournamentMatch[] = [
      makeMatch('m1', b, pX, a, pY, '6/3', true), // B vence A (+3 / -3)
      makeMatch('m2', a, pX, c, pY, '7/1', true), // A vence C (+6)
      makeMatch('m3', d, pX, a, pY, '6/4', true), // D vence A (-2) -> A: 1V, GP=14, GC=13, SG=+1
      makeMatch('m4', c, pX, b, pY, '4/3', true), // C vence B (-1)
      makeMatch('m5', d, pX, b, pY, '4/3', true), // D vence B (-1) -> B: 1V, GP=12, GC=11, SG=+1
      makeMatch('m6', c, pX, d, pY, '6/4', true), // C e D com 2V
    ];

    const standings = calculateSuper8PlayerStandings(allEntries, matches, 'wins');
    const aS = standings.find((s) => s.entry.name === 'Ana')!;
    const bS = standings.find((s) => s.entry.name === 'Bruno')!;

    expect(aS.wins).toBe(1);
    expect(bS.wins).toBe(1);
    expect(aS.gamesDiff).toBe(1);
    expect(bS.gamesDiff).toBe(1);
    expect(aS.gamesWon).toBe(14);
    expect(bS.gamesWon).toBe(12);
    // Mesmo Bruno tendo vencido Ana no confronto direto, Ana fica à frente por Games Pró (3º critério)!
    expect(aS.rank).toBeLessThan(bS.rank!);
    expect(aS.tieBreakNote).toBe('Desempate por games pró: 14');
    expect(bS.tieBreakNote).toBe('Desempate por games pró: 12');
  });

  it('usa saldo de games nos confrontos diretos (5º) quando os 2 empatam nos 3 primeiros e em vitórias diretas', () => {
    const a = makeEntry('Ana');
    const b = makeEntry('Bruno');
    const c = makeEntry('Carlos');
    const d = makeEntry('Diego');
    const pX = makeEntry('PX');
    const pY = makeEntry('PY');
    const fourEntries = [a, b, c, d];
    const balancedMatches: TournamentMatch[] = [
      makeMatch('m1', a, pX, b, pY, '6/2', true), // A vence B
      makeMatch('m2', b, pX, a, pY, '5/3', true), // B vence A -> H2H: 1-1; A 9-7 (+2), B 7-9 (-2)
      makeMatch('m3', c, pX, a, pY, '6/2', true), // C vence A -> A: 2-6
      makeMatch('m4', a, pX, d, pY, '6/4', true), // A vence D -> A total: 2V, 17-17 (0)
      makeMatch('m5', b, pX, c, pY, '6/2', true), // B vence C -> B: 6-2
      makeMatch('m6', d, pX, b, pY, '6/4', true), // D vence B -> B total: 2V, 17-17 (0)
      makeMatch('m7', c, pX, d, pY, '6/0', true),
      makeMatch('m8', d, pX, c, pY, '6/0', true),
    ];

    // O empate original por vitórias envolve A, B, C e D; limitar o cálculo a A/B
    // valida que o confronto direto (incluindo saldo direto) só entra quando são exatamente dois.
    const standings = calculateSuper8PlayerStandings([a, b], balancedMatches, 'wins');
    const aS = standings.find((s) => s.entry.name === 'Ana')!;
    const bS = standings.find((s) => s.entry.name === 'Bruno')!;

    expect(aS.wins).toBe(bS.wins);
    expect(aS.gamesDiff).toBe(bS.gamesDiff);
    expect(aS.gamesWon).toBe(bS.gamesWon);
    expect(aS.rank).toBeLessThan(bS.rank!);
    expect(aS.tieBreakNote).toBe('Desempate por saldo de games no confronto direto: vitórias diretas empatadas 1–1; saldo +2 (9–7)');
    expect(bS.tieBreakNote).toBe('Desempate por saldo de games no confronto direto: vitórias diretas empatadas 1–1; saldo -2 (7–9)');
  });

  it('quando 3 ou mais atletas empatam nos 3 primeiros critérios, NÃO aplica confronto direto e vai direto para sorteio', () => {
    const a = makeEntry('Ana');
    const b = makeEntry('Bruno');
    const c = makeEntry('Carlos');
    const d = makeEntry('Diego');
    const pX = makeEntry('PX');
    const pY = makeEntry('PY');
    const entries = [a, b, c, d];

    // Ana venceu Bruno e Carlos no H2H, mas todos os 3 (A, B, C) terminam com exatamente:
    // 2 vitórias, SG = 0, GP = 14, GC = 14!
    // Como há 3 atletas empatados nos 3 primeiros critérios, NÃO se aplica confronto direto: vai direto para Sorteio!
    const matches: TournamentMatch[] = [
      makeMatch('m1', a, pX, b, pY, '5/2', true), // A vence B (+3)
      makeMatch('m2', a, pX, c, pY, '5/2', true), // A vence C (+3)
      makeMatch('m3', d, pX, a, pY, '6/2', true), // D vence A (-4)
      makeMatch('m4', d, pX, a, pY, '4/2', true), // D vence A (-2) -> A: 2V, GP=14, GC=14, SG=0

      makeMatch('m5', b, pX, c, pY, '7/2', true), // B vence C (+5)
      makeMatch('m6', b, pX, d, pY, '4/2', true), // B vence D (+2)
      makeMatch('m7', d, pX, b, pY, '5/1', true), // D vence B (-4) -> B: 2V, GP=14, GC=14, SG=0

      makeMatch('m8', c, pX, d, pY, '6/2', true), // C vence D (+4)
      makeMatch('m9', c, pX, d, pY, '4/0', true), // C vence D (+4) -> C: 2V, GP=14, GC=14, SG=0
    ];

    const standings = calculateSuper8PlayerStandings(entries, matches, 'wins');
    const aS = standings.find((s) => s.entry.name === 'Ana')!;
    const bS = standings.find((s) => s.entry.name === 'Bruno')!;
    const cS = standings.find((s) => s.entry.name === 'Carlos')!;

    expect(aS.wins).toBe(2);
    expect(bS.wins).toBe(2);
    expect(cS.wins).toBe(2);
    expect(aS.gamesDiff).toBe(0);
    expect(bS.gamesDiff).toBe(0);
    expect(cS.gamesDiff).toBe(0);
    expect(aS.gamesWon).toBe(14);
    expect(bS.gamesWon).toBe(14);
    expect(cS.gamesWon).toBe(14);

    // Todos os 3 ficam empatados aguardando sorteio, sem usar confronto direto
    expect(aS.isTechnicalTie).toBe(true);
    expect(bS.isTechnicalTie).toBe(true);
    expect(cS.isTechnicalTie).toBe(true);
    expect(aS.rank).toBe(bS.rank);
    expect(bS.rank).toBe(cS.rank);
    expect(aS.tieBreakNote).toBe('Empate técnico (aguardando sorteio; V 2, SG 0, GP 14, GC 14)');
  });

  it('quando 3 atletas empatam em vitórias, não aplica confronto direto ao subgrupo formado por SG/GP', () => {
    const a = makeEntry('Ana');
    const b = makeEntry('Bruno');
    const c = makeEntry('Carlos');
    const d = makeEntry('Diego');
    const pX = makeEntry('PX');
    const pY = makeEntry('PY');
    const entries = [a, b, c, d];

    // A, B, C têm 1 vitória cada; A tem SG +2. B e C formam um subgrupo com SG/GP iguais,
    // mas o empate original tinha 3 atletas e deve ir a sorteio sem confronto direto.
    const finalMatches: TournamentMatch[] = [
      makeMatch('m1', a, pX, d, pY, '7/1', true),
      makeMatch('m2', d, pX, a, pY, '6/2', true),
      makeMatch('m3', b, pX, c, pY, '6/4', true), // B vence C no H2H
      makeMatch('m4', d, pX, b, pY, '8/4', true), // B: 1V, GP=10, GC=12, SG=-2
      makeMatch('m5', c, pX, d, pY, '4/3', true), // C: +1
      makeMatch('m6', d, pX, c, pY, '3/2', true), // C: -1 -> C: 1V, GP=10, GC=12, SG=-2
    ];

    const standings = calculateSuper8PlayerStandings(entries, finalMatches, 'wins');
    const aS = standings.find((s) => s.entry.name === 'Ana')!;
    const bS = standings.find((s) => s.entry.name === 'Bruno')!;
    const cS = standings.find((s) => s.entry.name === 'Carlos')!;

    expect(aS.rank).toBeLessThan(bS.rank!);
    expect(bS.rank).toBe(cS.rank);
    expect(bS.isTechnicalTie).toBe(true);
    expect(cS.isTechnicalTie).toBe(true);
    expect(bS.tieBreakNote).toContain('aguardando sorteio');
    expect(cS.tieBreakNote).toContain('aguardando sorteio');
  });

  it('resolveIndividualStandingsOptions força Sorteio e remove % de games só no Super 8 Individual, sem alterar Ranking nem Super 8 duplas', () => {
    const category: EventCategory = {
      id: 'cat1',
      name: 'Geral',
      format: 'Duplas',
      priority: 1,
      sportId: 'beach_tennis',
      abbreviation: 'G',
      technicalTieBreak: 'Rank compartilhado',
    };

    const super8IndEvent: TournamentEvent = {
      pin: 'S8I',
      name: 'Super 8 Individual',
      active: true,
      createdAt: 1,
      eventType: 'Super 8 individual',
      technicalTieBreak: 'Rank compartilhado',
    };
    const super8DuplasEvent: TournamentEvent = {
      ...super8IndEvent,
      pin: 'S8D',
      eventType: 'Super 8 duplas',
    };
    const rankingEvent: TournamentEvent = {
      ...super8IndEvent,
      pin: 'RNK',
      eventType: 'Ranking',
    };

    expect(resolveIndividualStandingsOptions(category, super8IndEvent)).toEqual({
      scoringMode: 'wins',
      technicalTieBreak: 'Sorteio',
      drawWinners: [],
      includeGamesPctTieBreak: false,
    });
    expect(resolveIndividualStandingsOptions(category, super8DuplasEvent)).toEqual({
      scoringMode: 'wins',
      technicalTieBreak: 'Rank compartilhado',
      drawWinners: [],
      includeGamesPctTieBreak: true,
    });
    expect(resolveIndividualStandingsOptions(category, rankingEvent)).toEqual({
      scoringMode: 'rankingPoints',
      technicalTieBreak: 'Rank compartilhado',
      drawWinners: [],
      includeGamesPctTieBreak: true,
    });

    const super8Criteria = getCategoryTieBreakCriteria(super8IndEvent, category, 1);
    expect(super8Criteria).toEqual([
      '1. Maior número de vitórias.',
      '2. Maior saldo geral de games (games pró menos games contra).',
      '3. Maior número de games pró.',
      '4. Confronto direto, exclusivamente quando houver exatamente dois atletas empatados nos três critérios anteriores.',
      '5. Maior saldo de games nos confrontos diretos, caso cada atleta tenha vencido a mesma quantidade de confrontos.',
      '6. Sorteio, quando permanecer o empate ou quando houver três ou mais atletas empatados.',
    ]);

    const duplasCriteria = getCategoryTieBreakCriteria(super8DuplasEvent, category, 1);
    expect(duplasCriteria).toHaveLength(7);
    expect(duplasCriteria[5]).toContain('percentual de games pró');

    const super8PdfHtml = renderCategoryCalculationPagesHtml(super8IndEvent, category, [], [], [], super8Criteria).join('');
    expect(super8PdfHtml).not.toContain('% games pró');

    const duplasPdfHtml = renderCategoryCalculationPagesHtml(super8DuplasEvent, category, [], [], [], duplasCriteria).join('');
    expect(duplasPdfHtml).toContain('% games pró');
  });
});

describe('S8-T08 - Super 8 Duplas Fixas (scoreTarget === Time, 5 critérios)', () => {
  const makeFixedPair = (id: string, teamNumber: number, name1: string, name2: string): TournamentPair => ({
    id,
    categoryId: 'cat1',
    teamNumber,
    teamCode: String(teamNumber).padStart(3, '0'),
    p1: makeEntry(name1),
    p2: makeEntry(name2),
  });

  const makeFixedMatch = (
    id: string,
    p1: TournamentPair,
    p2: TournamentPair,
    g1: number,
    g2: number
  ): TournamentMatch => ({
    id,
    status: 'finished',
    categoryId: 'cat1',
    matchNumber: Number(id.replace(/\D/g, '')) || 1,
    matchCode: id,
    phase: 'rodada1',
    scores: [{ p1: g1, p2: g2 }],
    result: `${g1}x${g2}`,
    pair1Id: p1.id,
    pair2Id: p2.id,
    pair1: p1,
    pair2: p2,
    winnerPairId: g1 > g2 ? p1.id : p2.id,
  });

  it('prioriza Saldo Geral de Games (2º) sobre Confronto Direto (4º) no cenário do print', () => {
    const lucianaPaschoal = makeFixedPair('t27', 27, 'Luciana', 'Paschoal');
    const marciaVinicius = makeFixedPair('t24', 24, 'Marcia', 'Vinicius');
    const dupla3 = makeFixedPair('t3', 3, 'Dupla3A', 'Dupla3B');
    const dupla4 = makeFixedPair('t4', 4, 'Dupla4A', 'Dupla4B');

    // Ambas com 6 vitórias e 1 derrota; Luciana & Paschoal venceram Marcia & Vinicius no confronto direto,
    // mas Marcia & Vinicius têm maior saldo geral de games (+17 vs +15).
    const matches: TournamentMatch[] = [
      makeFixedMatch('m1', lucianaPaschoal, marciaVinicius, 4, 3), // LP vence MV (+1)
      // LP vence dupla3 x3 e dupla4 x3 com +14 total -> 6V 1D, GP 32, GC 17 (SG +15)
      makeFixedMatch('m2', lucianaPaschoal, dupla3, 5, 2),
      makeFixedMatch('m3', lucianaPaschoal, dupla3, 5, 2),
      makeFixedMatch('m4', lucianaPaschoal, dupla3, 5, 2),
      makeFixedMatch('m5', lucianaPaschoal, dupla4, 5, 2),
      makeFixedMatch('m6', lucianaPaschoal, dupla4, 6, 1),
      makeFixedMatch('m7', dupla3, lucianaPaschoal, 5, 2), // 1 derrota LP (-3) -> GP=32, GC=17, SG=+15
      // MV vence outras 6 partidas com saldo +18 -> total com -1 do H2H = SG +17, GP 33, GC 16
      makeFixedMatch('m8', marciaVinicius, dupla3, 5, 2),
      makeFixedMatch('m9', marciaVinicius, dupla3, 5, 2),
      makeFixedMatch('m10', marciaVinicius, dupla3, 5, 2),
      makeFixedMatch('m11', marciaVinicius, dupla4, 5, 2),
      makeFixedMatch('m12', marciaVinicius, dupla4, 5, 2),
      makeFixedMatch('m13', marciaVinicius, dupla4, 5, 2),
    ];

    const standings = calculateSuper8FixedTeamStandings([lucianaPaschoal, marciaVinicius, dupla3, dupla4], matches);
    const mv = standings.find((s) => s.pair.id === 't24')!;
    const lp = standings.find((s) => s.pair.id === 't27')!;

    expect(mv.wins).toBe(6);
    expect(lp.wins).toBe(6);
    expect(mv.gamesDiff).toBe(17);
    expect(lp.gamesDiff).toBe(15);
    expect(mv.rank).toBe(1);
    expect(lp.rank).toBe(2);
    expect(mv.tieBreakNote).toBe('Posição definida pelo saldo geral de games: +17 (33–16)');
    expect(lp.tieBreakNote).toBe('Posição definida pelo saldo geral de games: +15 (32–17)');
  });

  it('usa Games Pró (3º) antes do Confronto Direto (4º) quando Saldo Geral empata', () => {
    const d1 = makeFixedPair('d1', 1, 'A1', 'A2');
    const d2 = makeFixedPair('d2', 2, 'B1', 'B2');
    const d3 = makeFixedPair('d3', 3, 'C1', 'C2');
    const d4 = makeFixedPair('d4', 4, 'D1', 'D2');

    // d2 vence d1 no H2H (6/3 -> +3 / -3), mas ambos terminam com 1V e SG +1; d1 tem GP 14 > d2 GP 12
    const matches: TournamentMatch[] = [
      makeFixedMatch('m1', d2, d1, 6, 3),
      makeFixedMatch('m2', d1, d3, 7, 1),
      makeFixedMatch('m3', d4, d1, 6, 4), // d1: 1V, GP=14, GC=13, SG=+1
      makeFixedMatch('m4', d3, d2, 4, 3),
      makeFixedMatch('m5', d4, d2, 4, 3), // d2: 1V, GP=12, GC=11, SG=+1
      makeFixedMatch('m6', d3, d4, 6, 4),
    ];

    const standings = calculateSuper8FixedTeamStandings([d1, d2, d3, d4], matches);
    const s1 = standings.find((s) => s.pair.id === 'd1')!;
    const s2 = standings.find((s) => s.pair.id === 'd2')!;

    expect(s1.gamesDiff).toBe(1);
    expect(s2.gamesDiff).toBe(1);
    expect(s1.rank).toBeLessThan(s2.rank);
    expect(s1.tieBreakNote).toBe('Desempate por games pró: 14');
    expect(s2.tieBreakNote).toBe('Desempate por games pró: 12');
  });

  it('usa Confronto Direto (4º) quando exatamente 2 duplas empatam em Vitórias, SG e GP, e sorteio (5º) quando 3+ empatam ou empate persiste', () => {
    const d1 = makeFixedPair('d1', 1, 'A1', 'A2');
    const d2 = makeFixedPair('d2', 2, 'B1', 'B2');
    const d3 = makeFixedPair('d3', 3, 'C1', 'C2');
    const d4 = makeFixedPair('d4', 4, 'D1', 'D2');

    // 3 duplas empatadas em V=1, SG=0, GP=7 -> NÃO aplica confronto direto, vai direto para sorteio!
    const h2hMatches: TournamentMatch[] = [
      makeFixedMatch('m1', d1, d2, 4, 3),
      makeFixedMatch('m2', d3, d1, 4, 3),
      makeFixedMatch('m3', d2, d3, 4, 3),
    ];
    const threeWayStandings = calculateSuper8FixedTeamStandings([d1, d2, d3], h2hMatches);
    expect(threeWayStandings.every((s) => s.isTechnicalTie)).toBe(true);
    expect(threeWayStandings.every((s) => s.rank === 1)).toBe(true);
    expect(threeWayStandings[0].tieBreakNote).toBe('Empate técnico (aguardando sorteio; V 1, SG 0, GP 7, GC 7)');

    const drawnThreeWay = calculateSuper8FixedTeamStandings([d1, d2, d3], h2hMatches, {
      drawWinners: ['d2', 'd3'],
    });
    expect(drawnThreeWay.map((s) => s.pair.id)).toEqual(['d2', 'd3', 'd1']);
    expect(drawnThreeWay.map((s) => s.rank)).toEqual([1, 2, 3]);

    // Exatamente 2 duplas empatadas em V, SG e GP -> Confronto direto define
    const twoWayMatches: TournamentMatch[] = [
      makeFixedMatch('m1', d1, d2, 6, 4), // d1 vence d2 no H2H
      makeFixedMatch('m2', d3, d1, 6, 4), // d1: 1V, GP=10, GC=10, SG=0
      makeFixedMatch('m3', d2, d4, 6, 4), // d2: 1V, GP=10, GC=10, SG=0
      makeFixedMatch('m4', d3, d4, 6, 1), // d3: 2V (+7) -> 1º isolado; d4: 0V (-7) -> 4º isolado
    ];
    const twoWayStandings = calculateSuper8FixedTeamStandings([d1, d2, d3, d4], twoWayMatches);
    const s1 = twoWayStandings.find((s) => s.pair.id === 'd1')!;
    const s2 = twoWayStandings.find((s) => s.pair.id === 'd2')!;

    expect(s1.rank).toBe(2);
    expect(s2.rank).toBe(3);
    expect(s1.tieBreakNote).toBe('Desempate por confronto direto: 1–0');
    expect(s2.tieBreakNote).toBe('Desempate por confronto direto: 0–1');
  });

  it('critérios e súmula PDF do Super 8 Duplas Fixas exibem exatamente os 5 critérios sem % de games', () => {
    const fixedCategory: EventCategory = {
      id: 'cat1',
      name: 'Super 8 Misto',
      format: 'Duplas',
      priority: 1,
      sportId: 'beach_tennis',
      abbreviation: 'Sup8Mi_D',
      scoreTarget: 'Time',
    };
    const super8Event: TournamentEvent = {
      pin: 'S8F',
      name: 'Super 8 Misto',
      active: true,
      createdAt: 1,
      eventType: 'Super 8',
    };

    expect(isSuper8FixedTeamsCategory(fixedCategory, super8Event)).toBe(true);
    const criteria = getCategoryTieBreakCriteria(super8Event, fixedCategory, 1);
    expect(criteria).toEqual([
      '1. Maior número de vitórias.',
      '2. Maior saldo geral de games (games pró menos games contra).',
      '3. Maior número de games pró.',
      '4. Confronto direto, exclusivamente quando o grupo original do empate tiver exatamente duas duplas empatadas nos três critérios anteriores.',
      '5. Sorteio, quando o empate permanecer após o confronto direto ou quando três ou mais duplas empatarem nos três primeiros critérios, sem confronto direto entre subgrupos.',
    ]);

    const pdfHtml = renderCategoryCalculationPagesHtml(super8Event, fixedCategory, [], [], [], criteria).join('');
    expect(pdfHtml).not.toContain('% games pró');
    expect(pdfHtml).not.toContain('Saldo games confronto direto');
  });
});
