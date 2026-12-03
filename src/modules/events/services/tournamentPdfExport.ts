import type { EventCategory, TournamentEntry, TournamentEvent, TournamentMatch, TournamentPair } from '../types';
import { formatMatchNumber } from './matchGenerator';
import { getCategoryTieBreakCriteria } from './tieBreakCriteria';
import { renderCategoryCalculationPagesHtml } from './calculationWorksheetPdf';

export const exportCategoryMatchesBlankPdf = (
  event: TournamentEvent,
  category: EventCategory,
  categoryMatches: TournamentMatch[],
  pairsById: Record<string, TournamentPair>,
  categoryEntries: TournamentEntry[] = [],
  categoryPairs: TournamentPair[] = []
) => {
  const b1Matches = categoryMatches.filter((m) => m.phase === 'chave1');
  const b2Matches = categoryMatches.filter((m) => m.phase === 'chave2');
  const semiMatches = categoryMatches.filter((m) => m.phase === 'semifinal');
  const finalMatches = categoryMatches.filter((m) => m.phase === 'final' || m.phase === '3lugar');
  const otherMatches = categoryMatches.filter(
    (m) => !['chave1', 'chave2', 'semifinal', 'final', '3lugar'].includes(m.phase || '')
  );

  const totalSets = (event.setsCount || event.config?.sets || 1) as number;
  const tieBreakCriteria = getCategoryTieBreakCriteria(event, category, totalSets);

  const getCleanPhaseLabel = (phase?: string): string => {
    if (!phase) return '';
    const p = phase.toLowerCase();
    if (p === 'chave1' || p === 'chave 1') return 'chave 1';
    if (p === 'chave2' || p === 'chave 2') return 'chave 2';
    if (p === 'semifinal' || p === 'semi') return 'semifinal';
    if (p === 'final') return 'final';
    if (p === '3lugar' || p === '3º lugar') return '3º lugar';
    return phase;
  };

  const renderMatchCardHtml = (match: TournamentMatch) => {
    const code = match.matchCode || formatMatchNumber(match.matchNumber || 1);
    const phase = getCleanPhaseLabel(match.phase);
    const phaseStr = phase ? `[${phase}]` : '';

    const p1 = match.pair1 || (match.pair1Id && pairsById ? pairsById[match.pair1Id] : undefined);
    const p2 = match.pair2 || (match.pair2Id && pairsById ? pairsById[match.pair2Id] : undefined);

    const team1Name = p1
      ? `${p1.p1.nickname || p1.p1.name} & ${p1.p2.nickname || p1.p2.name}`
      : match.pair1Label || 'A definir';
    const getTeamId = (pair?: TournamentPair) => {
      if (!pair) return '';
      const teamCode = pair.teamCode?.trim();
      return teamCode && !/^time(?:\s+\d+)?$/i.test(teamCode) ? teamCode : '';
    };
    const team1Code = getTeamId(p1);

    const team2Name = p2
      ? `${p2.p1.nickname || p2.p1.name} & ${p2.p2.nickname || p2.p2.name}`
      : match.pair2Label || 'A definir';
    const team2Code = getTeamId(p2);

    const scoreColumnLabels = `
      <div class="score-column-labels" aria-hidden="true">
        ${Array.from({ length: totalSets }, (_, i) => `<span class="score-column-label">set ${i + 1}</span>`).join('')}
        ${totalSets > 1 ? '<span class="score-column-label total-label">Total</span>' : ''}
      </div>`;

    const renderScoreBoxes = () => `
      <div class="score-boxes">
        ${Array.from({ length: totalSets }, () => '<div class="score-box"></div>').join('')}
        ${totalSets > 1 ? '<div class="score-box total"></div>' : ''}
        <span class="winner-circle" aria-label="Marcar vencedor"></span>
      </div>`;

    return `
      <div class="match-card">
        <div class="match-header">
          <span class="match-code">[${code}] ${phaseStr}</span>
          <div class="match-header-meta">
            <span class="match-quadra">Quadra: ______</span>
            ${scoreColumnLabels}
            <span class="winner-header" title="Marcar vencedor">V</span>
          </div>
        </div>

        <div class="match-body">
          <div class="team-row">
            <div class="team-info">
              <span class="team-name" title="${team1Name}">${team1Name}</span>
              ${team1Code ? `<span class="team-code">[${team1Code}]</span>` : ''}
            </div>
            ${renderScoreBoxes()}
          </div>

          <div class="team-row">
            <div class="team-info">
              <span class="team-name" title="${team2Name}">${team2Name}</span>
              ${team2Code ? `<span class="team-code">[${team2Code}]</span>` : ''}
            </div>
            ${renderScoreBoxes()}
          </div>
        </div>

      </div>
    `;
  };

  const renderHeaderHtml = () => `
    <div class="page-header-wrapper">
      <div class="header-bar">
        <div class="header-info">
          <h1>${event.name}</h1>
          <p>Categoria: <strong>${category.name}${category.abbreviation ? ` (${category.abbreviation})` : ''}</strong> &bull; Total: <strong>${categoryMatches.length} partidas</strong></p>
        </div>
        <div class="header-meta">
          <div>Formato: ${category.format || 'Duplas'}</div>
          <div>${totalSets === 1 ? 'Partidas em 1 set' : `Melhor de ${totalSets} sets`}</div>
          <div>Gerado em: ${new Date().toLocaleDateString('pt-BR')} ${new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}</div>
        </div>
      </div>
    </div>
  `;

  const renderFooterHtml = (includeSignature = false) => `
    <div class="pdf-footer">
      ${includeSignature ? '<span class="page-signature">Assinatura do responsável: __________________________________</span>' : ''}
      <span>Criado e desenvolvido por:</span>
      <div class="brand-wrapper">
        <svg viewBox="0 0 32 32" fill="none" xmlns="http://www.w3.org/2000/svg" class="brand-logo-svg">
          <rect x="2" y="6" width="28" height="20" rx="4" fill="#1e293b" />
          <path d="M2 10C2 7.79086 3.79086 6 6 6H26C28.2091 6 30 7.79086 30 10V11H2V10Z" fill="#334155" />
          <rect x="8" y="4" width="2" height="4" rx="1" fill="#94a3b8" />
          <rect x="22" y="4" width="2" height="4" rx="1" fill="#94a3b8" />
          <rect x="5" y="13" width="10" height="10" rx="1" fill="#ef4444" />
          <rect x="9" y="15" width="2" height="6" rx="1" stroke="white" stroke-width="1.5" fill="none" />
          <rect x="17" y="13" width="10" height="10" rx="1" fill="#3b82f6" />
          <path d="M21 16H23L21 20H23" stroke="white" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" />
        </svg>
        <span class="brand-name">MyPlacar</span>
      </div>
      <span>&bull;</span>
      <span class="brand-url">by myplacar.app.br</span>
    </div>
  `;

  // Mantém as chaves em ordem e distribui até 14 partidas por página (2 colunas × 7 linhas).
  const orderedMatches = [...b1Matches, ...b2Matches, ...semiMatches, ...finalMatches, ...otherMatches];
  const matchPages: TournamentMatch[][] = [];
  for (let index = 0; index < orderedMatches.length; index += 14) {
    matchPages.push(orderedMatches.slice(index, index + 14));
  }
  if (matchPages.length === 0) matchPages.push([]);

  const pagesHtml = matchPages.map((pageMatches, pageIndex) => `
    <div class="pdf-page matches-pdf-page">
      <div class="pdf-page-top">
        ${renderHeaderHtml()}
        <div class="section-container">
          <h2 class="section-title">Partidas (${categoryMatches.length} ${categoryMatches.length === 1 ? 'jogo' : 'jogos'})${matchPages.length > 1 ? ` · Página ${pageIndex + 1}/${matchPages.length}` : ''}</h2>
          <div class="matches-grid">${pageMatches.map(renderMatchCardHtml).join('')}</div>
        </div>
      </div>
      ${renderFooterHtml(true)}
    </div>
  `);

  const calculationPages = renderCategoryCalculationPagesHtml(
    event,
    category,
    categoryEntries,
    categoryPairs,
    categoryMatches,
    tieBreakCriteria
  );
  calculationPages.forEach((calculationPage, index) => {
    pagesHtml.push(`
      <div class="pdf-page calculation-pdf-page">
        <div class="pdf-page-top">
        ${renderHeaderHtml()}
          ${calculationPage}
        </div>
        ${renderFooterHtml()}
      </div>
    `);
  });

  const htmlContent = `
    <!DOCTYPE html>
    <html lang="pt-BR">
    <head>
      <meta charset="UTF-8">
      <title>Súmula de Partidas - ${category.name} - ${event.name}</title>
      <style>
        @page {
          size: A4 landscape;
          margin: 8mm 10mm 8mm 10mm;
        }

        * {
          box-sizing: border-box;
          margin: 0;
          padding: 0;
          font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
        }

        body {
          background-color: #f8fafc;
          color: #0f172a;
          padding: 16px;
          -webkit-print-color-adjust: exact;
          print-color-adjust: exact;
        }

        @media print {
          body {
            background-color: #ffffff;
            padding: 0;
          }
          .no-print {
            display: none !important;
          }
          .pdf-page {
            box-shadow: none !important;
            padding: 0 !important;
            margin: 0 !important;
            height: 190mm !important;
            min-height: 190mm !important;
            max-height: 190mm !important;
            overflow: hidden !important;
            page-break-after: always !important;
            break-after: page !important;
          }
          .pdf-page:last-child {
            page-break-after: auto !important;
            break-after: auto !important;
          }
        }

        .pdf-page {
          display: flex;
          flex-direction: column;
          justify-content: space-between;
          min-height: 185mm;
          width: 100%;
          max-width: 277mm;
          margin: 0 auto 30px auto;
          background: #ffffff;
          padding: 12px;
          border-radius: 8px;
          box-shadow: 0 4px 16px rgba(0,0,0,0.06);
          page-break-after: always;
          break-after: page;
        }

        .pdf-page:last-child {
          page-break-after: auto;
          break-after: auto;
          margin-bottom: 0;
        }

        .pdf-page-top {
          flex: 1;
          min-height: 0;
        }

        .calculation-sheet h2 {
          font-size: 15px;
          font-weight: 900;
          margin: 0 0 4px;
        }
        .calculation-meta {
          font-size: 9px;
          color: #475569;
          margin-bottom: 8px;
        }
        .calculation-tie-break {
          margin-top: 8px;
          border-top: 1px solid #94a3b8;
          padding-top: 5px;
          break-inside: avoid;
        }
        .calculation-tie-break h3 { font-size: 9px; font-weight: 900; margin-bottom: 2px; }
        .calculation-tie-break ol { margin-left: 16px; columns: 2; column-gap: 18px; font-size: 7px; line-height: 1.25; }
        .calculation-tie-break li { padding-left: 1px; break-inside: avoid; }
        .calculation-tie-break .tie-break-note { margin: 4px 0; padding: 4px 6px; font-size: 6.5px; line-height: 1.25; background: #f1f5f9; border-left: 2px solid #334155; }
        .calculation-tie-break .tie-break-log { width: 100%; border-collapse: collapse; font-size: 6.5px; }
        .calculation-tie-break .tie-break-log th,
        .calculation-tie-break .tie-break-log td { border: 1px solid #64748b; height: 17px; padding: 2px; }
        .calculation-tie-break .tie-break-log th { background: #e2e8f0; }
        .calculation-instructions {
          border: 1px solid #94a3b8;
          border-radius: 6px;
          padding: 7px 9px;
          margin-bottom: 10px;
          font-size: 8.5px;
          line-height: 1.4;
        }
        .calculation-standings {
          width: 100%;
          border-collapse: collapse;
          table-layout: fixed;
          font-size: 8px;
        }
        .calculation-standings th,
        .calculation-standings td {
          border: 1px solid #64748b;
          padding: 3px;
            height: 21px;
          text-align: center;
          overflow: hidden;
        }
        .calculation-standings th {
          background: #e2e8f0;
          font-size: 7.5px;
        }
        .calculation-standings th:nth-child(1) { width: 7%; }
        .calculation-standings th:nth-child(2) { width: 19%; }
        .calculation-standings th:nth-child(3) { width: 12%; }
        .calculation-standings td:nth-child(2) { text-align: left; }
        .checkin-heading { display: inline-flex; align-items: center; justify-content: center; gap: 3px; }
        .checkin-heading > span { display: inline-flex; align-items: center; gap: 2px; font-size: 6.5px; font-weight: 600; white-space: nowrap; }
        .calc-checkin-icon { display: inline-block; flex: 0 0 10px; width: 10px; height: 12px; fill: #fff; stroke: #334155; stroke-width: 1.8; stroke-linecap: round; stroke-linejoin: round; vertical-align: -2px; }
        .checkin-roster { display: flex; align-items: center; flex-wrap: wrap; gap: 2px; line-height: 1.15; }
        .checkin-prefix { font-size: 6.5px; color: #475569; white-space: nowrap; }
        .checkin-person { display: inline-flex; align-items: center; gap: 2px; white-space: nowrap; }
        .checkin-person .calc-checkin-icon { flex-basis: 9px; width: 9px; height: 11px; }
        .checkin-join { color: #64748b; padding: 0 1px; }
        .win-circles { display: flex; justify-content: center; gap: 3px; flex-wrap: wrap; }
        .calc-circle {
          display: inline-block;
          flex: 0 0 12px;
          width: 12px;
          height: 12px;
          border: 1px solid #334155;
          border-radius: 50%;
        }

        .top-action-bar {
          background: #1e293b;
          color: #ffffff;
          padding: 12px 20px;
          border-radius: 12px;
          margin-bottom: 20px;
          display: flex;
          justify-content: space-between;
          align-items: center;
          box-shadow: 0 4px 12px rgba(0,0,0,0.1);
          max-width: 277mm;
          margin-left: auto;
          margin-right: auto;
        }

        .btn-print {
          background: #22c55e;
          color: #ffffff;
          border: none;
          font-size: 14px;
          font-weight: 800;
          padding: 8px 18px;
          border-radius: 8px;
          cursor: pointer;
          transition: background 0.2s;
        }
        .btn-print:hover {
          background: #16a34a;
        }

        .event-banner-container {
          width: 100%;
          max-height: 85px;
          border-radius: 8px;
          overflow: hidden;
          margin-bottom: 8px;
          border: 1.5px solid #0f172a;
          background: #0f172a;
          display: flex;
          align-items: center;
          justify-content: center;
        }

        .event-banner-img {
          width: 100%;
          max-height: 85px;
          object-fit: cover;
          display: block;
        }

        .header-bar {
          background: #ffffff;
          border: 2px solid #0f172a;
          border-radius: 10px;
          padding: 10px 14px;
          margin-bottom: 12px;
          display: flex;
          justify-content: space-between;
          align-items: center;
        }

        .header-info h1 {
          font-size: 16px;
          font-weight: 900;
          text-transform: uppercase;
          letter-spacing: -0.5px;
          color: #0f172a;
        }

        .header-info p {
          font-size: 12px;
          font-weight: 700;
          color: #475569;
          margin-top: 1px;
        }

        .header-meta {
          text-align: right;
          font-size: 10.5px;
          font-weight: 800;
          color: #64748b;
          line-height: 1.35;
        }

        .section-container {
          margin-bottom: 12px;
        }

        .section-title {
          font-size: 12px;
          font-weight: 900;
          letter-spacing: 0.3px;
          background: #f1f5f9;
          color: #1e293b;
          border-left: 4px solid #0f172a;
          padding: 4px 10px;
          margin-bottom: 8px;
          border-radius: 0 6px 6px 0;
        }

        .matches-grid {
          display: grid;
          grid-template-columns: repeat(2, minmax(0, 1fr));
          gap: 8px;
          width: 100%;
        }

        .matches-pdf-page .pdf-page-top { display: flex; flex-direction: column; }
        .matches-pdf-page .section-container { flex: 1; min-height: 0; display: flex; flex-direction: column; margin-bottom: 0; }
        .matches-pdf-page .matches-grid { flex: 1; min-height: 0; grid-template-rows: repeat(7, minmax(72px, 1fr)); gap: 4px 8px; }

        .match-card {
          background: #ffffff;
          border: 1.5px solid #0f172a;
          border-radius: 8px;
          padding: 4px 7px;
          display: flex;
          flex-direction: column;
          justify-content: space-between;
          overflow: hidden;
          width: 100%;
        }

        .match-header {
          display: flex;
          position: relative;
          justify-content: space-between;
          align-items: center;
          font-size: 9px;
          font-weight: 900;
          padding-bottom: 2px;
          margin-bottom: 2px;
          border-bottom: 1px dashed #cbd5e1;
        }

        .match-code {
          color: #0f172a;
        }

        .match-quadra {
          color: #64748b;
          font-size: 9.5px;
        }
        .match-header-meta { display: flex; flex: 1; min-width: 0; align-items: center; justify-content: flex-end; gap: 3px; }
        .match-quadra { position: absolute; left: 50%; transform: translateX(-50%); white-space: nowrap; }
        .score-column-labels { display: flex; align-items: center; gap: 3px; }
        .winner-header { width: 12px; flex: 0 0 12px; margin-left: 2px; text-align: center; color: #64748b; font-size: 9.5px; font-weight: 900; }

        .match-body {
          display: flex;
          flex-direction: column;
          gap: 2px;
        }

        .team-row {
          display: flex;
          justify-content: space-between;
          align-items: center;
          gap: 6px;
        }

        .team-info {
          display: flex;
          flex-direction: column;
          min-width: 0;
          flex: 1;
        }

        .team-name {
          font-size: 10px;
          font-weight: 800;
          color: #0f172a;
          line-height: 1.2;
          white-space: nowrap;
          overflow: hidden;
          text-overflow: ellipsis;
        }

        .team-code {
          font-size: 8.5px;
          font-weight: 700;
          color: #64748b;
          white-space: nowrap;
          overflow: hidden;
          text-overflow: ellipsis;
        }

        .score-boxes {
          display: flex;
          align-items: center;
          gap: 3px;
        }

        .winner-circle { display: inline-block; width: 12px; height: 12px; border: 1px solid #334155; border-radius: 50%; margin-left: 2px; flex: 0 0 12px; }
        .score-column-label { width: 25px; flex: 0 0 25px; text-align: center; white-space: nowrap; color: #64748b; font-size: 9.5px; font-weight: 900; line-height: 1; }
        .score-column-label.total-label { width: 25px; }

        .set-col {
          display: flex;
          flex-direction: row;
          align-items: center;
          gap: 2px;
        }

        .score-box {
          width: 25px;
          height: 20px;
          border: 1.5px solid #0f172a;
          background: #ffffff;
          border-radius: 3px;
        }

        .score-box.total {
          border-width: 2px;
          background: #f8fafc;
        }

        .set-label {
          font-size: 6.5px;
          font-weight: 700;
          color: #64748b;
          margin-top: 0;
          white-space: nowrap;
        }

        .vs-divider {
          text-align: center;
          font-size: 8.5px;
          font-weight: 800;
          color: #94a3b8;
          line-height: 1;
          margin: 1px 0;
        }
        .matches-pdf-page .match-body { gap: 1px; }
        .matches-pdf-page .team-row { gap: 4px; }
        .matches-pdf-page .team-info { min-height: 20px; justify-content: center; }
        .matches-pdf-page .team-code { font-size: 7px; line-height: 1; }

        .match-footer {
          margin-top: 6px;
          padding-top: 4px;
          border-top: 1px dashed #cbd5e1;
          display: flex;
          justify-content: space-between;
          font-size: 8.5px;
          font-weight: 700;
          color: #475569;
        }

        .pdf-footer {
          margin-top: 14px;
          padding-top: 8px;
          border-top: 1px solid #cbd5e1;
          display: flex;
          align-items: center;
          justify-content: center;
          gap: 6px;
          font-size: 10px;
          font-weight: 700;
          color: #64748b;
        }
        .matches-pdf-page .pdf-footer { justify-content: space-between; margin-top: 6px; padding-top: 5px; font-size: 8px; }
        .page-signature { color: #334155; font-weight: 800; white-space: nowrap; }

        .brand-wrapper {
          display: inline-flex;
          align-items: center;
          gap: 4px;
          color: #0f172a;
          font-weight: 900;
        }

        .brand-logo-svg {
          width: 18px;
          height: 18px;
          vertical-align: middle;
        }

        .brand-name {
          font-size: 11.5px;
          font-weight: 900;
          color: #0f172a;
          letter-spacing: -0.3px;
        }

        .brand-url {
          color: #2563eb;
          text-decoration: none;
          font-weight: 800;
        }

        .tie-break-list {
          margin: 10px 0 18px 22px;
          font-size: 11px;
          line-height: 1.55;
        }
        .tie-break-list li { margin: 3px 0; padding-left: 3px; }
        .tie-break-note {
          background: #f1f5f9;
          border-left: 4px solid #334155;
          padding: 9px 12px;
          margin: 10px 0 18px;
          font-size: 10px;
          line-height: 1.5;
        }
        .tie-break-log { font-size: 10px; }
        .tie-break-log th { background: #e2e8f0; }
        .tie-break-log td { height: 25px; }
      </style>
    </head>
    <body>
      <div class="top-action-bar no-print">
        <div>
          <strong>Folha de Súmulas para Anotação Manual</strong>
          <span style="opacity: 0.8; font-size: 12px; margin-left: 10px;">Clique em Imprimir ou pressione Ctrl+P para salvar em PDF</span>
        </div>
        <button class="btn-print" onclick="window.print()">🖨️ Imprimir / Salvar PDF</button>
      </div>

      ${pagesHtml.join('')}

      <script>
        window.onload = function() {
          setTimeout(function() {
            window.print();
          }, 300);
        };
      </script>
    </body>
    </html>
  `;

  const printWindow = window.open('', '_blank');
  if (printWindow) {
    printWindow.document.open();
    printWindow.document.write(htmlContent);
    printWindow.document.close();
  } else {
    const blob = new Blob([htmlContent], { type: 'text/html;charset=utf-8' });
    const blobUrl = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = blobUrl;
    a.target = '_blank';
    a.click();
    setTimeout(() => URL.revokeObjectURL(blobUrl), 10000);
  }
};
