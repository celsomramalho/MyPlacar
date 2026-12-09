import * as XLSX from 'xlsx';
import type { EventCategory, TournamentEntry, TournamentEvent, TournamentMatch, TournamentPair } from '../types';
import { isSuper8Event, isSuper8FixedTeamsCategory, isSuper8IndividualRotatingCategory } from './eventTypeHelpers';

const entryName = (entry?: TournamentEntry) => entry?.nickname || entry?.name || 'A definir';
const entryCode = (entry: TournamentEntry, index: number) => entry.pin || entry.email || `I${entry.registrationId || index + 1}`;
const pairName = (pair?: TournamentPair, fallback?: string) => pair
  ? `${pair.teamCode || `Time ${pair.teamNumber || ''}`} - ${entryName(pair.p1)} & ${entryName(pair.p2)}`
  : fallback || 'A definir';
const quoteSheetName = (name: string) => `'${name.replace(/'/g, "''")}'`;

const parseResultTokens = (result?: string): Array<{ p1: number; p2: number }> => {
  if (!result) return [];
  const tokens: Array<{ p1: number; p2: number }> = [];
  for (const part of result.trim().split(/[\s,]+/)) {
    const matchParts = part.match(/(\d+)[\/xX\-](\d+)/);
    if (matchParts) {
      const p1 = Number(matchParts[1]);
      const p2 = Number(matchParts[2]);
      if (Number.isFinite(p1) && Number.isFinite(p2)) {
        tokens.push({ p1, p2 });
      }
    }
  }
  return tokens;
};

const extractFinishedMatchScores = (
  match: TournamentMatch,
  setCount: number,
): Array<{ p1: number; p2: number } | null> => {
  if (match.status !== 'finished') return [];
  const resultFallback = parseResultTokens(match.result);

  return Array.from({ length: setCount }, (_, index) => {
    const rawSet = match.scores?.[index];
    const hasRawP1 = rawSet?.p1 !== null && rawSet?.p1 !== undefined && rawSet?.p1 !== ('' as unknown);
    const hasRawP2 = rawSet?.p2 !== null && rawSet?.p2 !== undefined && rawSet?.p2 !== ('' as unknown);

    let p1: number | null = null;
    let p2: number | null = null;

    if (hasRawP1 && hasRawP2) {
      const n1 = Number(rawSet!.p1);
      const n2 = Number(rawSet!.p2);
      if (Number.isFinite(n1) && Number.isFinite(n2)) {
        p1 = n1;
        p2 = n2;
      }
    } else if (resultFallback[index]) {
      p1 = resultFallback[index].p1;
      p2 = resultFallback[index].p2;
    }

    if (p1 === null || p2 === null) return null;
    // Sets não jogados podem ser inicializados como 0x0; evita exibi-los como set disputado.
    if (p1 === 0 && p2 === 0) return null;

    return { p1, p2 };
  });
};

const countFinishedMatchSets = (match: TournamentMatch): number => {
  if (match.status !== 'finished') return 0;
  const scoresLen = Array.isArray(match.scores)
    ? match.scores.reduce((lastIdx, s, idx) => (
        s &&
        s.p1 !== null &&
        s.p1 !== undefined &&
        s.p2 !== null &&
        s.p2 !== undefined &&
        (Number(s.p1) > 0 || Number(s.p2) > 0)
          ? idx + 1
          : lastIdx
      ), 0)
    : 0;
  const resultLen = parseResultTokens(match.result).filter((s) => s.p1 > 0 || s.p2 > 0).length;
  return Math.max(scoresLen, resultLen);
};

const safeSheetName = (raw: string, used: Set<string>) => {
  const base = (raw || 'Categoria').replace(/[\\/?*:[\]]/g, '_').slice(0, 27) || 'Categoria';
  let name = base;
  let suffix = 1;
  while (used.has(name.toLowerCase())) {
    const tail = `_${suffix++}`;
    name = `${base.slice(0, 31 - tail.length)}${tail}`;
  }
  used.add(name.toLowerCase());
  return name;
};

/** Creates one workbook for the event, with a score-entry and a live standings tab per category. */
export const buildEventCalculationWorkbook = (
  event: TournamentEvent,
  categories: EventCategory[],
  entries: TournamentEntry[],
  pairs: TournamentPair[],
  matches: TournamentMatch[],
): XLSX.WorkBook => {
  const workbook = XLSX.utils.book_new();
  workbook.Workbook ||= {};
  (workbook.Workbook as Record<string, unknown>).CalcPr = {
    calcMode: 'auto', fullCalcOnLoad: true, forceFullCalc: true,
  };
  const usedNames = new Set<string>();
  const orderedCategories = [...categories].sort((a, b) => a.priority - b.priority);

  for (const category of orderedCategories) {
    const prefix = category.abbreviation || category.name || 'Categoria';
    const sumName = safeSheetName(`${prefix}_sum`, usedNames);
    const calcName = safeSheetName(`${prefix}_calc`, usedNames);
    const categoryEntries = entries.filter((entry) => !entry.disabled && entry.paymentStatus !== 'Cancelado' && entry.categoryIds?.includes(category.id));
    const categoryPairs = pairs.filter((pair) => pair.categoryId === category.id || (!pair.categoryId && (pair.p1.categoryIds?.includes(category.id) || pair.p2.categoryIds?.includes(category.id))));
    const pairMap = new Map(categoryPairs.map((pair) => [pair.id, pair]));
    const categoryMatches = matches.filter((match) => match.categoryId === category.id).sort((a, b) => (a.matchNumber || Number(a.matchCode) || 0) - (b.matchNumber || Number(b.matchCode) || 0));
    const scoreTarget = category.scoreTarget || event.scoreTarget || 'Inscrito';
    const configuredSets = Number(event.sportRules?.defaultRules?.setsCount || event.setsCount || event.config?.sets || 1);
    const maxFinishedSets = categoryMatches.reduce((max, match) => Math.max(max, countFinishedMatchSets(match)), 0);
    const setCount = Math.max(1, configuredSets, maxFinishedSets);
    const calculateOpponentScore = isSuper8Event(event) && setCount === 1;
    const isSuper8Individual = isSuper8IndividualRotatingCategory(category, event);
    const isSuper8FixedTeams = isSuper8FixedTeamsCategory(category, event);
    const isTeam = scoreTarget === 'Time';
    const roster = isTeam
      ? categoryPairs.map((pair, i) => ({ code: pair.id, name: pairName(pair), order: i + 1 }))
      : categoryEntries.map((entry, i) => ({ code: entryCode(entry, i), name: entryName(entry), order: i + 1 }));

    const sumHeaders = ['Partida', 'Fase', 'Lado A', 'Lado B', ...Array.from({ length: setCount }, (_, i) => [`Set ${i + 1} A`, `Set ${i + 1} B`]).flat(), 'Vencedor', 'A1 id', 'A2 id', 'B1 id', 'B2 id'];
    const sumEntryInstruction = calculateOpponentScore
      ? `Pontuação por ${scoreTarget}. Preencha os games do lado A em azul; o lado B é calculado para completar 7. Partidas finalizadas já vêm preenchidas.`
      : `Pontuação por ${scoreTarget}. Preencha os placares em azul. Partidas finalizadas já vêm preenchidas.`;
    const sumRows: unknown[][] = [
      [`${event.name} · ${category.name}`, sumEntryInstruction],
      sumHeaders,
    ];
    const scoreStart = 4;
    const winnerCol = scoreStart + setCount * 2;
    const idsStart = winnerCol + 1;
    categoryMatches.forEach((match, index) => {
      const a = match.pair1 || (match.pair1Id ? pairMap.get(match.pair1Id) : undefined);
      const b = match.pair2 || (match.pair2Id ? pairMap.get(match.pair2Id) : undefined);
      const stableEntryCode = (entry: TournamentEntry) => entryCode(entry, Math.max(0, categoryEntries.findIndex((candidate) => candidate.pin === entry.pin || candidate.email === entry.email || (entry.registrationId && candidate.registrationId === entry.registrationId))));
      const aIds = isTeam ? [a?.id || '', ''] : [a ? stableEntryCode(a.p1) : '', a ? stableEntryCode(a.p2) : ''];
      const bIds = isTeam ? [b?.id || '', ''] : [b ? stableEntryCode(b.p1) : '', b ? stableEntryCode(b.p2) : ''];
      const row: unknown[] = [match.matchCode || String(match.matchNumber || index + 1), match.phase || '', pairName(a, match.pair1Label), pairName(b, match.pair2Label)];
      const finishedScores = extractFinishedMatchScores(match, setCount);
      for (let set = 0; set < setCount; set += 1) {
        const scoreACol = XLSX.utils.encode_col(scoreStart + set * 2);
        const setScore = finishedScores[set] ?? null;
        const scoreA = setScore ? setScore.p1 : null;
        const scoreB = setScore ? setScore.p2 : null;
        const useOpponentFormula =
          calculateOpponentScore &&
          set === 0 &&
          (scoreA === null || scoreB === null || scoreA + scoreB === 7);
        row.push(
          scoreA,
          useOpponentFormula
            ? { f: `IF(LEN(${scoreACol}${index + 3})>0,7-${scoreACol}${index + 3},"")` } as unknown as string
            : scoreB,
        );
      }
      row.push(null, ...aIds, ...bIds);
      const excelRow = index + 3;
      const scoreEnd = scoreStart + setCount * 2 - 1;
      const aScoreCols = Array.from({ length: setCount }, (_, s) => XLSX.utils.encode_col(scoreStart + s * 2));
      const bScoreCols = Array.from({ length: setCount }, (_, s) => XLSX.utils.encode_col(scoreStart + s * 2 + 1));
      const aWins = aScoreCols.map((col, s) => `--(${col}${excelRow}>${bScoreCols[s]}${excelRow})`).join('+');
      const bWins = bScoreCols.map((col, s) => `--(${col}${excelRow}>${aScoreCols[s]}${excelRow})`).join('+');
      row[winnerCol] = { f: `IF(COUNTA(${XLSX.utils.encode_col(scoreStart)}${excelRow}:${XLSX.utils.encode_col(scoreEnd)}${excelRow})=0,"",IF(${aWins}>${bWins},1,IF(${bWins}>${aWins},2,"")))` } as unknown as string;
      row[idsStart] = aIds[0]; row[idsStart + 1] = aIds[1]; row[idsStart + 2] = bIds[0]; row[idsStart + 3] = bIds[1];
      sumRows.push(row);
    });
    const sumSheet = XLSX.utils.aoa_to_sheet(sumRows);
    const standingsStart = idsStart + 4;
    const standingsNameCol = XLSX.utils.encode_col(standingsStart);
    const standingsRankCol = XLSX.utils.encode_col(standingsStart + 1);
    const standingsDrawCol = XLSX.utils.encode_col(standingsStart + 2);
    const standingsStatusCol = XLSX.utils.encode_col(standingsStart + 3);
    const standingsCodeCol = XLSX.utils.encode_col(standingsStart + 4);
    sumSheet['!cols'] = [
      { wch: 12 }, { wch: 16 }, { wch: 32 }, { wch: 32 },
      ...Array.from({ length: setCount * 2 }, () => ({ wch: 10 })), { wch: 11 },
      ...Array.from({ length: 4 }, () => ({ wch: 2, hidden: true })),
      { wch: 34 }, { wch: 15 }, { wch: 18 }, { wch: 38 }, { wch: 2, hidden: true },
    ];
    sumSheet['!autofilter'] = { ref: `A2:${XLSX.utils.encode_col(winnerCol)}${Math.max(2, sumRows.length)}` };
    sumSheet['!freeze'] = { xSplit: 4, ySplit: 2, topLeftCell: 'E3', activePane: 'bottomRight', state: 'frozen' };
    for (let r = 2; r < sumRows.length; r += 1) {
      for (let c = scoreStart; c < winnerCol; c += 1) {
        const cell = sumSheet[XLSX.utils.encode_cell({ r, c })];
        if (cell) cell.s = { fill: { fgColor: { rgb: 'DBEAFE' } }, font: { color: { rgb: '1D4ED8' } }, alignment: { horizontal: 'center' } };
      }
    }
    XLSX.utils.book_append_sheet(workbook, sumSheet, sumName);

    const calcHeaders = isSuper8FixedTeams
      ? ['Ordem', 'Código do time', 'Time', 'Classificação', 'Vitórias', 'Saldo games', 'Games pró', 'Games contra', 'Confronto direto', 'Sorteio comissão*', 'Ordem matemática', 'Classificação sem sorteio']
      : isSuper8Individual
      ? ['Ordem', 'Código inscrito', 'Participante', 'Classificação', 'Vitórias', 'Saldo games', 'Games pró', 'Games contra', 'Vitórias no confronto direto', 'Saldo games confronto direto', 'Sorteio comissão*', 'Ordem matemática', 'Classificação sem sorteio']
      : ['Ordem', isTeam ? 'Código do time' : 'Código inscrito', isTeam ? 'Time' : 'Participante', 'Classificação', 'Vitórias', 'Saldo games', 'Games pró', 'Games contra', 'Vitórias no confronto direto', 'Saldo games confronto direto', '% games pró', 'Sorteio comissão*', 'Ordem matemática', 'Classificação sem sorteio'];
    const calcRows: unknown[][] = [
      [`${event.name} · ${category.name} · Pontuação por ${scoreTarget}`],
      calcHeaders,
    ];
    roster.forEach((item, index) => {
      const r = index + 3;
      const firstMatchRow = 3;
      const lastMatchRow = Math.max(firstMatchRow, sumRows.length);
      const sumRef = quoteSheetName(sumName);
      const idCols = [idsStart, idsStart + 1, idsStart + 2, idsStart + 3].map((col) => `${sumRef}!$${XLSX.utils.encode_col(col)}$${firstMatchRow}:$${XLSX.utils.encode_col(col)}$${lastMatchRow}`);
      const winnerRef = `${sumRef}!$${XLSX.utils.encode_col(winnerCol)}$${firstMatchRow}:$${XLSX.utils.encode_col(winnerCol)}$${lastMatchRow}`;
      const codeCell = `B${r}`;
      const winA = `SUMPRODUCT((${idCols[0]}=${codeCell})*(${winnerRef}=1))+SUMPRODUCT((${idCols[1]}=${codeCell})*(${winnerRef}=1))`;
      const winB = `SUMPRODUCT((${idCols[2]}=${codeCell})*(${winnerRef}=2))+SUMPRODUCT((${idCols[3]}=${codeCell})*(${winnerRef}=2))`;
      const aGameCols = Array.from({ length: setCount }, (_, s) => XLSX.utils.encode_col(scoreStart + s * 2));
      const bGameCols = Array.from({ length: setCount }, (_, s) => XLSX.utils.encode_col(scoreStart + s * 2 + 1));
      const aGamesRange = aGameCols.map((c) => `${sumRef}!$${c}$${firstMatchRow}:$${c}$${lastMatchRow}`);
      const bGamesRange = bGameCols.map((c) => `${sumRef}!$${c}$${firstMatchRow}:$${c}$${lastMatchRow}`);
      const gamesWonA = aGamesRange.map((g) => `SUMPRODUCT(((${idCols[0]}=${codeCell})+(${idCols[1]}=${codeCell}))*${g})`).join('+');
      const gamesWonB = bGamesRange.map((g) => `SUMPRODUCT(((${idCols[2]}=${codeCell})+(${idCols[3]}=${codeCell}))*${g})`).join('+');
      const gamesLostA = bGamesRange.map((g) => `SUMPRODUCT(((${idCols[0]}=${codeCell})+(${idCols[1]}=${codeCell}))*${g})`).join('+');
      const gamesLostB = aGamesRange.map((g) => `SUMPRODUCT(((${idCols[2]}=${codeCell})+(${idCols[3]}=${codeCell}))*${g})`).join('+');
      const standingsEnd = roster.length + 2;
      const winsRange = `$E$3:$E$${standingsEnd}`;
      const gamesForRange = `$G$3:$G$${standingsEnd}`;
      const gamesDiffRange = `$F$3:$F$${standingsEnd}`;
      const directWinRange = `$I$3:$I$${standingsEnd}`;
      const directGamesRange = `$J$3:$J$${standingsEnd}`;
      const gamesPctRange = `$K$3:$K$${standingsEnd}`;
      const sortitionCol = isSuper8FixedTeams ? 'J' : isSuper8Individual ? 'K' : 'L';
      const classNoDrawCol = isSuper8FixedTeams ? 'L' : isSuper8Individual ? 'M' : 'N';
      const sortitionRange = `$${sortitionCol}$3:$${sortitionCol}$${standingsEnd}`;
      const opponentCode = `INDEX($B$3:$B$${standingsEnd},MATCH(1,INDEX((${winsRange}=E${r})*(${gamesDiffRange}=F${r})*(${gamesForRange}=G${r})*($B$3:$B$${standingsEnd}<>B${r}),0,1),0))`;
      const isPlayerOnA = `((${idCols[0]}=${codeCell})+(${idCols[1]}=${codeCell})>0)`;
      const isPlayerOnB = `((${idCols[2]}=${codeCell})+(${idCols[3]}=${codeCell})>0)`;
      const isOpponentOnA = `((${idCols[0]}=${opponentCode})+(${idCols[1]}=${opponentCode})>0)`;
      const isOpponentOnB = `((${idCols[2]}=${opponentCode})+(${idCols[3]}=${opponentCode})>0)`;
      const sideAGames = aGamesRange.join('+');
      const sideBGames = bGamesRange.join('+');
      const headToHeadFilter = `((${isPlayerOnA}*${isOpponentOnB})+(${isPlayerOnB}*${isOpponentOnA}))`;
      const headToHeadCount = `SUMPRODUCT(${headToHeadFilter}*--((${sideAGames}+${sideBGames})>0))`;
      const headToHeadBalance = `SUMPRODUCT(${isPlayerOnA}*${isOpponentOnB}*(${sideAGames}-${sideBGames}))+SUMPRODUCT(${isPlayerOnB}*${isOpponentOnA}*(${sideBGames}-${sideAGames}))`;
      const tiedPairCount = isSuper8FixedTeams || isSuper8Individual
        ? `AND(COUNTIF(${winsRange},E${r})=2,COUNTIFS(${winsRange},E${r},${gamesDiffRange},F${r},${gamesForRange},G${r})=2)`
        : `COUNTIFS(${winsRange},E${r},${gamesDiffRange},F${r},${gamesForRange},G${r})=2`;
      const headToHeadWins = `IF(${tiedPairCount},IF(${headToHeadCount}>0,SUMPRODUCT(${isPlayerOnA}*${isOpponentOnB}*(${winnerRef}=1))+SUMPRODUCT(${isPlayerOnB}*${isOpponentOnA}*(${winnerRef}=2)),""),"")`;
      const headToHeadSaldo = `IF(${tiedPairCount},IF(${headToHeadCount}>0,${headToHeadBalance},""),"")`;
      const baseRankFormula = isSuper8FixedTeams
        ? `1+COUNTIF(${winsRange},">"&E${r})+COUNTIFS(${winsRange},E${r},${gamesDiffRange},">"&F${r})+COUNTIFS(${winsRange},E${r},${gamesDiffRange},F${r},${gamesForRange},">"&G${r})+COUNTIFS(${winsRange},E${r},${gamesDiffRange},F${r},${gamesForRange},G${r},${directWinRange},">"&I${r})`
        : isSuper8Individual
        ? `1+COUNTIF(${winsRange},">"&E${r})+COUNTIFS(${winsRange},E${r},${gamesDiffRange},">"&F${r})+COUNTIFS(${winsRange},E${r},${gamesDiffRange},F${r},${gamesForRange},">"&G${r})+COUNTIFS(${winsRange},E${r},${gamesDiffRange},F${r},${gamesForRange},G${r},${directWinRange},">"&I${r})+COUNTIFS(${winsRange},E${r},${gamesDiffRange},F${r},${gamesForRange},G${r},${directWinRange},I${r},${directGamesRange},">"&J${r})`
        : `1+COUNTIF(${winsRange},">"&E${r})+COUNTIFS(${winsRange},E${r},${gamesDiffRange},">"&F${r})+COUNTIFS(${winsRange},E${r},${gamesDiffRange},F${r},${gamesForRange},">"&G${r})+COUNTIFS(${winsRange},E${r},${gamesDiffRange},F${r},${gamesForRange},G${r},${directWinRange},">"&I${r})+COUNTIFS(${winsRange},E${r},${gamesDiffRange},F${r},${gamesForRange},G${r},${directWinRange},I${r},${directGamesRange},">"&J${r})+COUNTIFS(${winsRange},E${r},${gamesDiffRange},F${r},${gamesForRange},G${r},${directWinRange},I${r},${directGamesRange},J${r},${gamesPctRange},">"&K${r})`;
      const rankFormula = isSuper8FixedTeams
        ? `${baseRankFormula}+COUNTIFS(${winsRange},E${r},${gamesDiffRange},F${r},${gamesForRange},G${r},${directWinRange},I${r},${sortitionRange},">"&${sortitionCol}${r})`
        : isSuper8Individual
        ? `${baseRankFormula}+COUNTIFS(${winsRange},E${r},${gamesDiffRange},F${r},${gamesForRange},G${r},${directWinRange},I${r},${directGamesRange},J${r},${sortitionRange},">"&${sortitionCol}${r})`
        : `${baseRankFormula}+COUNTIFS(${winsRange},E${r},${gamesDiffRange},F${r},${gamesForRange},G${r},${directWinRange},I${r},${directGamesRange},J${r},${gamesPctRange},K${r},${sortitionRange},">"&${sortitionCol}${r})`;
      const drawInputRange = `${quoteSheetName(sumName)}!$${standingsDrawCol}$3:$${standingsDrawCol}$${standingsEnd}`;
      const drawCodeRange = `${quoteSheetName(sumName)}!$${standingsCodeCol}$3:$${standingsCodeCol}$${standingsEnd}`;
      const baseMetricsRow = [
        item.order, item.code, item.name,
        { f: rankFormula }, { f: `${winA}+${winB}` },
        { f: `G${r}-H${r}` },
        { f: `${gamesWonA}+${gamesWonB}` }, { f: `${gamesLostA}+${gamesLostB}` },
        { f: headToHeadWins },
      ];
      const sortitionAndMetaRow = [
        { f: `SUMIF(${drawCodeRange},B${r},${drawInputRange})` },
        { f: `${classNoDrawCol}${r}*${roster.length + 1}+COUNTIF($${classNoDrawCol}$3:${classNoDrawCol}${r},${classNoDrawCol}${r})` },
        { f: baseRankFormula },
      ];
      calcRows.push(
        isSuper8FixedTeams
          ? [...baseMetricsRow, ...sortitionAndMetaRow]
          : isSuper8Individual
          ? [...baseMetricsRow, { f: headToHeadSaldo }, ...sortitionAndMetaRow]
          : [...baseMetricsRow, { f: headToHeadSaldo }, { f: `IF(G${r}+H${r}=0,0,G${r}/(G${r}+H${r}))` }, ...sortitionAndMetaRow]
      );
    });
    calcRows.push([
      isSuper8FixedTeams
        ? 'Desempate: vitórias, saldo geral de games, games pró, confronto direto (exclusivo para 2 duplas empatadas) e sorteio.'
        : isSuper8Individual
        ? 'Desempate: vitórias, saldo geral de games, games pró, confronto direto (exclusivo para 2 empatados), saldo de games nos confrontos diretos e sorteio.'
        : 'Desempate: vitórias, saldo de games, games pró, vitórias no confronto direto, saldo de games no confronto direto, percentual de games pró e sorteio da comissão.',
    ]);
    const calcSheet = XLSX.utils.aoa_to_sheet(calcRows);
    calcSheet['!cols'] = isSuper8FixedTeams
      ? [
          { wch: 9 }, { wch: 18 }, { wch: 34 }, { wch: 15 }, { wch: 12 }, { wch: 18 },
          { wch: 12 }, { wch: 14 }, { wch: 16 }, { wch: 18 },
          { wch: 2, hidden: true }, { wch: 2, hidden: true },
        ]
      : isSuper8Individual
      ? [
          { wch: 9 }, { wch: 18 }, { wch: 34 }, { wch: 15 }, { wch: 12 }, { wch: 18 },
          { wch: 12 }, { wch: 14 }, { wch: 13 }, { wch: 14 }, { wch: 18 },
          { wch: 2, hidden: true }, { wch: 2, hidden: true },
        ]
      : [
          { wch: 9 }, { wch: 18 }, { wch: 34 }, { wch: 15 }, { wch: 12 }, { wch: 18 },
          { wch: 12 }, { wch: 14 }, { wch: 13 }, { wch: 14 }, { wch: 28 }, { wch: 18 },
          { wch: 2, hidden: true }, { wch: 2, hidden: true },
        ];
    const autoFilterEndCol = isSuper8FixedTeams ? 'J' : isSuper8Individual ? 'K' : 'L';
    calcSheet['!autofilter'] = { ref: `A2:${autoFilterEndCol}${roster.length + 2}` };
    calcSheet['!freeze'] = { xSplit: 4, ySplit: 2, topLeftCell: 'E3', activePane: 'bottomRight', state: 'frozen' };
    for (let r = 2; r < roster.length + 2; r += 1) {
      if (!isSuper8Individual && !isSuper8FixedTeams) {
        const pct = calcSheet[`K${r + 1}`];
        if (pct) pct.z = '0.0%';
      }
      const sortitionColLetter = isSuper8FixedTeams ? 'J' : isSuper8Individual ? 'K' : 'L';
      const cell = calcSheet[`${sortitionColLetter}${r + 1}`];
      if (cell) {
        cell.z = '0;-0;;@';
        cell.s = { fill: { fgColor: { rgb: 'FEF3C7' } }, font: { color: { rgb: '92400E' } } };
      }
    }
    const standingsEnd = roster.length + 2;
    const calcRef = quoteSheetName(calcName);
    const orderKeyCol = isSuper8FixedTeams ? 'K' : isSuper8Individual ? 'L' : 'M';
    const orderKeyRange = `${calcRef}!$${orderKeyCol}$3:$${orderKeyCol}$${standingsEnd}`;
    const participantRange = `${calcRef}!$C$3:$C$${standingsEnd}`;
    const classificationRange = `${calcRef}!$D$3:$D$${standingsEnd}`;
    const winnerColumn = XLSX.utils.encode_col(winnerCol);
    const winnerResultsRange = `${quoteSheetName(sumName)}!$${winnerColumn}$3:$${winnerColumn}$${Math.max(2, sumRows.length)}`;
    const calcCodeRange = `${calcRef}!$B$3:$B$${standingsEnd}`;
    const panelRows: unknown[][] = [
      [isTeam ? 'Time' : 'Participante', 'Classificação', 'Sorteio comissão*', 'Desempate', 'Código'],
    ];
    roster.forEach((_, index) => {
      const row = index + 3;
      const position = `SMALL(${orderKeyRange},ROWS($${standingsNameCol}$3:${standingsNameCol}${row}))`;
      const lookup = `MATCH(${position},${orderKeyRange},0)`;
      const rankCell = `${standingsRankCol}${row}`;
      panelRows.push([
        { f: `IFERROR(INDEX(${participantRange},${lookup}),"")` },
        { f: `IFERROR(INDEX(${classificationRange},${lookup}),"")` },
        null,
        { f: `IF(${categoryMatches.length}>0,IF(COUNT(${winnerResultsRange})=${categoryMatches.length},IF(AND(${rankCell}<>"",COUNTIF(${classificationRange},${rankCell})>1),"Empate técnico: definir sorteio da comissão",""),""),"")` },
        { f: `IFERROR(INDEX(${calcCodeRange},${lookup}),"")` },
      ]);
    });
    XLSX.utils.sheet_add_aoa(sumSheet, panelRows, { origin: { r: 1, c: standingsStart } });
    for (let r = 1; r < roster.length + 2; r += 1) {
      for (const col of [standingsNameCol, standingsRankCol, standingsDrawCol, standingsStatusCol]) {
        const cell = sumSheet[`${col}${r + 1}`];
        if (cell) cell.s = r === 1
          ? { fill: { fgColor: { rgb: 'DBEAFE' } }, font: { bold: true, color: { rgb: '1E3A8A' } } }
          : { alignment: { vertical: 'center' } };
      }
      if (r > 1) {
        const drawAddress = `${standingsDrawCol}${r + 1}`;
        sumSheet[drawAddress] = { t: 'n', v: 0, z: '0;-0;;@', s: { fill: { fgColor: { rgb: 'FEF3C7' } }, font: { color: { rgb: '92400E' } } } };
      }
    }
    sumSheet['!cols'][standingsCodeCol] = { wch: 2, hidden: true };
    sumSheet['!ref'] = `A1:${standingsCodeCol}${Math.max(sumRows.length, roster.length + 2)}`;
    XLSX.utils.book_append_sheet(workbook, calcSheet, calcName);
  }

  const instructions = XLSX.utils.aoa_to_sheet([
    ['Planilha de resultados e classificação', event.name],
    ['Como usar', 'Em cada aba *_sum, partidas já finalizadas vêm preenchidas; para as demais, informe os games de cada set nas células azuis. O quadro ao lado mostra a classificação atualizada; a aba *_calc contém os cálculos detalhados. O aviso de empate técnico aparece depois do preenchimento de todos os placares.'],
    ['Pontuação individual', 'Quando a categoria pontua por inscrito, cada resultado é atribuído aos dois participantes de cada lado.'],
    ['Pontuação por time', 'Quando a categoria pontua por time, cada resultado é atribuído à dupla fixa.'],
    ['Desempate', 'No Super 8 Individual, a classificação segue: 1) vitórias, 2) saldo geral de games, 3) games pró, 4) confronto direto (exclusivo quando exatamente 2 atletas estão empatados nos 3 critérios anteriores), 5) saldo de games nos confrontos diretos e 6) sorteio. No Super 8 Duplas Fixas, segue: 1) vitórias, 2) saldo geral de games, 3) games pró, 4) confronto direto (exclusivo quando exatamente 2 duplas estão empatadas nos 3 critérios anteriores) e 5) sorteio. Nos demais formatos, segue vitórias, saldo de games, games pró, confronto direto, saldo de games no confronto direto e percentual de games pró.'],
    ['Atenção', 'Se persistir empate técnico, registre 1 na coluna Sorteio comissão* da aba *_sum, na linha do participante ou time vencedor do sorteio. A classificação numérica passa a considerar esse resultado; a ordem visual dos participantes permanece estável para manter o lançamento associado à pessoa ou time. Em Super 8 com um set, digite somente o placar do lado A; o lado B completa 7 games automaticamente. A planilha não altera os resultados salvos no MyPlacar.'],
  ]);
  instructions['!cols'] = [{ wch: 25 }, { wch: 110 }];
  XLSX.utils.book_append_sheet(workbook, instructions, 'Instruções');
  return workbook;
};

/** Exports the event calculation workbook to an .xlsx file download. */
export const exportEventCalculationWorkbook = (
  event: TournamentEvent,
  categories: EventCategory[],
  entries: TournamentEntry[],
  pairs: TournamentPair[],
  matches: TournamentMatch[],
) => {
  const workbook = buildEventCalculationWorkbook(event, categories, entries, pairs, matches);
  XLSX.writeFile(workbook, `${(event.name || 'Evento').replace(/[\\/:*?"<>|]/g, '_')}_resultados.xlsx`, { compression: true });
};
