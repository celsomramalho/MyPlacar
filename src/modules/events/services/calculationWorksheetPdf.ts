import type {
  EventCategory,
  TournamentEntry,
  TournamentEvent,
  TournamentMatch,
  TournamentPair,
} from '../types';
import { isSuper8FixedTeamsCategory, isSuper8IndividualRotatingCategory } from './eventTypeHelpers';

const escapeHtml = (value: unknown): string =>
  String(value ?? '').replace(/[&<>"']/g, (char) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  })[char] as string);

const entryLabel = (entry?: TournamentEntry) => entry?.nickname || entry?.name || 'A definir';

const checkInMarker = '<svg class="calc-checkin-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M20 10c0 5-8 12-8 12S4 15 4 10a8 8 0 1 1 16 0Z"/><circle cx="12" cy="10" r="2.8"/></svg>';

/** Renderiza a apuração manual em páginas para ser anexada à súmula de partidas. */
export const renderCategoryCalculationPagesHtml = (
  event: TournamentEvent,
  category: EventCategory,
  entries: TournamentEntry[],
  pairs: TournamentPair[],
  matches: TournamentMatch[],
  tieBreakCriteria: string[] = []
): string[] => {
  const scoreTarget = category.scoreTarget || event.scoreTarget || 'Inscrito';
  const isSuper8Individual = isSuper8IndividualRotatingCategory(category, event);
  const isSuper8FixedTeams = isSuper8FixedTeamsCategory(category, event);
  const isSuper8 = (event.eventType || '').toLowerCase().includes('super 8');
  const roundCount = new Set(
    matches
      .map((match) => match.phase?.match(/(?:rodada|_r)(\d+)/i)?.[1])
      .filter((round): round is string => Boolean(round))
  ).size;
  const compareNames = (a: string, b: string) => a.localeCompare(b, 'pt-BR', { sensitivity: 'base' });
  const roster = scoreTarget === 'Time'
    ? [...pairs].sort((a, b) =>
        compareNames(entryLabel(a.p1), entryLabel(b.p1)) || compareNames(entryLabel(a.p2), entryLabel(b.p2))
      ).map((pair, index) => ({
        code: pair.teamCode?.trim().match(/^(\d+)/)?.[1] || (pair.teamNumber ? String(pair.teamNumber).padStart(3, '0') : `T${index + 1}`),
        prefix: '',
        athletes: [entryLabel(pair.p1), ...(pair.p2 ? [entryLabel(pair.p2)] : [])],
      }))
    : [...entries].sort((a, b) => compareNames(entryLabel(a), entryLabel(b))).map((entry, index) => ({
        code: entry.registrationId ? `I${entry.registrationId}` : `I${index + 1}`,
        prefix: '',
        athletes: [entryLabel(entry)],
      }));

  // Reserva espaço para os critérios e a folha de anotação de desempate na primeira página.
  const rowsPerPage = 10;
  const rosterPages: Array<typeof roster> = [];
  for (let index = 0; index < roster.length; index += rowsPerPage) {
    rosterPages.push(roster.slice(index, index + rowsPerPage));
  }
  if (rosterPages.length === 0) rosterPages.push([]);

  return rosterPages.map((pageRoster, pageIndex) => {
    const emptyDataColsCount = isSuper8FixedTeams ? 7 : isSuper8Individual ? 8 : 9;
    const totalTableCols = emptyDataColsCount + 3;
    const rows = pageRoster.map((item) => {
      const victoryMarks = isSuper8 && roundCount > 0
        ? `<div class="win-circles">${Array.from({ length: roundCount }, () => '<span class="calc-circle"></span>').join('')}</div>`
        : '';
      const rosterNames = item.athletes.map((name, index) => `${index > 0 ? '<span class="checkin-join">&amp;</span>' : ''}<span class="checkin-person">${checkInMarker}<span>${escapeHtml(name)}</span></span>`).join('');
      return `<tr>
        <td>${escapeHtml(item.code)}</td><td><div class="checkin-roster">${item.prefix ? `<span class="checkin-prefix">${escapeHtml(item.prefix)}</span>` : ''}${rosterNames}</div></td><td>${victoryMarks}</td>
        ${Array.from({ length: emptyDataColsCount }, () => '<td></td>').join('')}
      </tr>`;
    }).join('');

    return `<section class="calculation-sheet">
      <h2>Apuração manual da classificação${pageIndex > 0 ? ' - continuação' : ''}</h2>
      <p class="calculation-meta">${escapeHtml(event.name)} · ${escapeHtml(category.name)}${category.abbreviation ? ` (${escapeHtml(category.abbreviation)})` : ''} · Pontuação por <b>${escapeHtml(scoreTarget)}</b></p>
      ${pageIndex === 0 ? `<div class="calculation-instructions"><b>Como apurar:</b> assinale o ícone ao lado do nome de cada atleta presente para marcar o check-in. ${isSuper8 && roundCount > 0 ? `Marque um círculo na coluna Vitórias para cada rodada vencida (há ${roundCount} rodadas). Se todos disputarem todas as rodadas, os círculos vazios representam derrotas.` : 'Registre as vitórias na coluna correspondente.'} Saldo de games e sets = pró menos contra. Preencha uma linha por ${scoreTarget === 'Time' ? 'time' : 'inscrito'}.</div>` : ''}
      <table class="calculation-standings"><thead><tr>
        <th>Código</th><th><span class="checkin-heading">${scoreTarget === 'Time' ? 'Time' : 'Inscrito'} <span>(+ check-in ${checkInMarker})</span></span></th>
        <th>Vitórias</th>
        <th>Games pró</th><th>Games contra</th><th>Saldo games</th>
        <th>Vitórias confronto direto</th>${isSuper8FixedTeams ? '' : '<th>Saldo games confronto direto</th>'}${isSuper8Individual || isSuper8FixedTeams ? '' : '<th>% games pró</th>'}
        <th>Sets pró</th><th>Sets contra</th><th>Saldo sets</th>
      </tr></thead><tbody>${rows || `<tr><td colspan="${totalTableCols}">Nenhum participante encontrado nesta categoria.</td></tr>`}</tbody></table>
      ${pageIndex === 0 && tieBreakCriteria.length > 0 ? `<section class="calculation-tie-break">
        <h3>Critérios de desempate</h3>
        <ol>${tieBreakCriteria.map((criterion) => `<li>${escapeHtml(criterion)}</li>`).join('')}</ol>
        <div class="tie-break-note">${isSuper8FixedTeams
          ? '<b>Como conferir:</b> no Super 8 Duplas Fixas, após vitórias, saldo geral de games e games pró, o confronto direto aplica-se exclusivamente quando houver exatamente duas duplas empatadas nos três critérios anteriores. Persistindo o empate ou havendo três ou mais duplas empatadas, defina por sorteio. Anote a posição final e os valores considerados.'
          : isSuper8Individual
          ? '<b>Como conferir:</b> no Super 8 Individual, após vitórias, saldo geral de games e games pró, o confronto direto (vitórias e, se empatadas, saldo de games dos confrontos) aplica-se exclusivamente quando houver exatamente dois atletas empatados. Persistindo o empate ou havendo três ou mais atletas empatados, defina por sorteio. Anote a posição final e os valores considerados.'
          : '<b>Como conferir:</b> na pontuação individual, quando exatamente dois participantes permanecem empatados após vitórias, saldo geral e games pró, compare primeiro as vitórias entre eles; persistindo o empate, compare o saldo de games desses confrontos. Anote a posição final e os valores considerados.'}</div>
        <table class="tie-break-log"><thead><tr><th>Posição</th><th>Participante / time</th><th>Critério aplicado</th><th>Valor considerado</th></tr></thead><tbody>${Array.from({ length: 8 }, () => '<tr><td></td><td></td><td></td><td></td></tr>').join('')}</tbody></table>
      </section>` : ''}
    </section>`;
  });
};
