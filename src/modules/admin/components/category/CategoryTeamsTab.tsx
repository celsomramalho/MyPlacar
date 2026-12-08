import React, { useState, useMemo } from 'react';
import { Shuffle, Trash2, Users } from 'lucide-react';
import type { EventCategory, TournamentEvent, TournamentPair, TournamentMatch } from '@modules/events/types';
import type { TeamStanding } from '@modules/events/domain/brackets';
import { filterPairsBySearch, pairsSharePlayer } from '@modules/events/domain/brackets';
import { TeamCard } from '@modules/events/components/teams/TeamCard';
import { ParticipantSearchInput } from '@modules/events/components/ParticipantSearchInput';
import { TechnicalTieDrawModal } from '@modules/events/components/TechnicalTieDrawModal';
import { resolveCategoryTechnicalTieDrawWinners } from '@modules/events/services/eventTypeHelpers';

export interface CategoryTeamsTabProps {
  event?: TournamentEvent;
  onUpdateEvent?: (event: TournamentEvent) => void;
  category: EventCategory;
  categoryPairs: TournamentPair[];
  categoryMatches: TournamentMatch[];
  pairsById: Record<string, TournamentPair>;
  bracketOneList: TournamentPair[];
  bracketTwoList: TournamentPair[];
  b1StandingsMap: Map<string, TeamStanding>;
  b2StandingsMap: Map<string, TeamStanding>;
  /** Standings map for Super 8 with scoreTarget === 'Time' (fixed pairs). */
  super8StandingsMap?: Map<string, TeamStanding>;
  b1Finished: boolean;
  b2Finished: boolean;
  b1MatchesCount: number;
  b2MatchesCount: number;
  b1FinishedCount: number;
  b2FinishedCount: number;
  hasCategoryMatches: boolean;
  isRanking: boolean;
  isSuper8: boolean;
  isReadOnly: boolean;
  isSystemDraw: boolean;
  onRandomizeCategoryDraw: () => void;
  onUndoPair: (pairId: string) => void;
  onDeleteAllCategoryPairs?: () => void;
  onToggleTeamBracket?: (pair: TournamentPair) => void;
  onMoveTeamPosition?: (pair: TournamentPair, direction: 'up' | 'down') => void;
  selectedTeamIds?: Set<string>;
  canSelectTeams?: boolean;
  onToggleTeamSelection?: (pair: TournamentPair) => void;
}

export const CategoryTeamsTab: React.FC<CategoryTeamsTabProps> = ({
  event,
  onUpdateEvent,
  category,
  categoryPairs,
  categoryMatches,
  pairsById,
  bracketOneList,
  bracketTwoList,
  b1StandingsMap,
  b2StandingsMap,
  super8StandingsMap,
  b1Finished,
  b2Finished,
  b1MatchesCount,
  b2MatchesCount,
  b1FinishedCount,
  b2FinishedCount,
  hasCategoryMatches,
  isRanking,
  isSuper8,
  isReadOnly,
  isSystemDraw,
  onRandomizeCategoryDraw,
  onUndoPair,
  onDeleteAllCategoryPairs,
  onToggleTeamBracket,
  onMoveTeamPosition,
  selectedTeamIds,
  canSelectTeams,
  onToggleTeamSelection,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [isDrawModalOpen, setIsDrawModalOpen] = useState(false);

  const isSuper8FixedTeams = isSuper8 && (category.scoreTarget || event?.scoreTarget) === 'Time';
  const allCategoryMatchesFinished = categoryMatches.length > 0 && categoryMatches.every((m) => m.status === 'finished');
  const allSuper8TeamStandings = useMemo(
    () => (super8StandingsMap ? Array.from(super8StandingsMap.values()) : []),
    [super8StandingsMap]
  );
  const awaitingDrawTeams = useMemo(
    () => allSuper8TeamStandings.filter((st) => st.isTechnicalTie && Boolean(st.tieBreakNote?.toLowerCase().includes('aguardando sorteio'))),
    [allSuper8TeamStandings]
  );
  const hasAwaitingDraw = allCategoryMatchesFinished && awaitingDrawTeams.length > 0;
  const currentDrawWinners = useMemo(
    () => resolveCategoryTechnicalTieDrawWinners(category, event),
    [category, event]
  );
  const handleConfirmTeamDrawWinners = (winners: string[]) => {
    if (!event || !onUpdateEvent) return;
    const updatedCategories = (event.categories || []).map((cat) =>
      cat.id === category.id ? { ...cat, technicalTieDrawWinners: winners } : cat
    );
    onUpdateEvent({
      ...event,
      categories: updatedCategories,
      technicalTieDrawWinners: {
        ...(event.technicalTieDrawWinners || {}),
        [category.id]: winners,
      },
    });
  };

  const selectedTeam = useMemo(() => {
    if (!selectedTeamIds || selectedTeamIds.size !== 1) return null;
    const selectedId = Array.from(selectedTeamIds)[0];
    return categoryPairs.find((p) => p.id === selectedId) || null;
  }, [selectedTeamIds, categoryPairs]);

  const hiddenConflictingCount = useMemo(() => {
    if (!selectedTeam) return 0;
    return categoryPairs.filter(
      (p) => p.id !== selectedTeam.id && pairsSharePlayer(selectedTeam, p)
    ).length;
  }, [selectedTeam, categoryPairs]);

  const filteredCategoryPairs = useMemo(() => {
    if (!selectedTeam) return categoryPairs;
    const others = categoryPairs.filter(
      (p) => p.id !== selectedTeam.id && !pairsSharePlayer(selectedTeam, p)
    );
    return [selectedTeam, ...others];
  }, [selectedTeam, categoryPairs]);

  const filteredBracketOne = useMemo(() => {
    if (!selectedTeam) return bracketOneList;
    return bracketOneList.filter(
      (p) => p.id === selectedTeam.id || !pairsSharePlayer(selectedTeam, p)
    );
  }, [selectedTeam, bracketOneList]);

  const filteredBracketTwo = useMemo(() => {
    if (!selectedTeam) return bracketTwoList;
    return bracketTwoList.filter(
      (p) => p.id === selectedTeam.id || !pairsSharePlayer(selectedTeam, p)
    );
  }, [selectedTeam, bracketTwoList]);

  const visiblePairs = filterPairsBySearch(filteredCategoryPairs, searchQuery);
  const visibleBracketOne = filterPairsBySearch(filteredBracketOne, searchQuery);
  const visibleBracketTwo = filterPairsBySearch(filteredBracketTwo, searchQuery);

  const sortedFixedPairs = useMemo(() => {
    return [...visiblePairs].sort((a, b) => {
      const standingA = super8StandingsMap?.get(a.id);
      const standingB = super8StandingsMap?.get(b.id);
      const rankA = standingA?.rank ?? 9999;
      const rankB = standingB?.rank ?? 9999;
      if (rankA !== rankB) return rankA - rankB;
      const winsA = standingA?.wins ?? 0;
      const winsB = standingB?.wins ?? 0;
      if (winsA !== winsB) return winsB - winsA;
      return (a.teamNumber || 0) - (b.teamNumber || 0);
    });
  }, [visiblePairs, super8StandingsMap]);
  return (
    <section className="bg-white rounded-3xl border border-slate-100 shadow-sm overflow-hidden animate-in fade-in">
      <div className="p-5 border-b border-slate-100 flex flex-col gap-3.5">
        <div>
          <h3 className="text-base font-black text-slate-800">Times ({category.name})</h3>
          <p className="text-xs text-slate-400 font-bold mt-0.5">
          {isSuper8 && category.scoreTarget !== 'Time'
            ? 'No Super 8, as duplas são formadas automaticamente a cada partida.'
            : isSuper8 && category.scoreTarget === 'Time'
            ? 'Super 8 com duplas fixas. Os times são inscritos com parceiro fixo e jogam todos contra todos.'
            : isRanking
            ? 'Classificação do ranking e times formados nesta categoria.'
            : hasCategoryMatches
            ? 'Times formados (chaves e posições bloqueadas pois as partidas já foram geradas).'
            : 'Defina as chaves e use as setas ▲/▼ para ordenar a sequência dos confrontos.'}
          </p>
        </div>

        {!isReadOnly && !isSuper8 && categoryPairs.length > 0 && (
          <div className="flex flex-wrap items-center gap-2">
            {!isRanking && !hasCategoryMatches && isSystemDraw && categoryPairs.length >= 2 && (
              <button
                type="button"
                onClick={onRandomizeCategoryDraw}
                className="flex items-center justify-center gap-2 border-2 border-emerald-500 text-emerald-600 bg-white hover:bg-emerald-50 px-4 py-2.5 rounded-2xl text-xs font-black shadow-xs transition-all active:scale-95 shrink-0 cursor-pointer"
                title="Sortear aleatoriamente os times entre a Chave 1 e a Chave 2 e suas posições"
              >
                <Shuffle size={16} className="text-emerald-500" />
                <span>Sortear chaves</span>
              </button>
            )}

            {onDeleteAllCategoryPairs && (
              <button
                type="button"
                onClick={onDeleteAllCategoryPairs}
                className="flex items-center justify-center gap-2 border-2 border-red-500 text-red-600 bg-white hover:bg-red-50 px-4 py-2.5 rounded-2xl text-xs font-black shadow-xs transition-all active:scale-95 shrink-0 cursor-pointer"
                title="Deletar todos os times formados desta categoria"
              >
                <Trash2 size={16} className="text-red-500" />
                <span>Deletar</span>
              </button>
            )}
          </div>
        )}

        {/* Banner de Sorteio de Desempate Técnico para Super 8 Duplas Fixas */}
        {isSuper8FixedTeams && (hasAwaitingDraw || currentDrawWinners.length > 0) && (
          <div className={`p-4 border-2 rounded-2xl shadow-sm space-y-3 ${hasAwaitingDraw ? 'bg-amber-100 border-amber-400 ring-2 ring-amber-200' : 'bg-emerald-50 border-emerald-300'}`}>
            <div className="flex items-start gap-2.5">
              <span className="text-xl shrink-0">🎲</span>
              <div>
                <p className={`text-sm font-black ${hasAwaitingDraw ? 'text-amber-950' : 'text-emerald-900'}`}>
                  {hasAwaitingDraw ? 'Empate técnico — sorteio necessário' : 'Desempate por sorteio aplicado'}
                </p>
                <p className={`text-[11px] font-bold leading-tight ${hasAwaitingDraw ? 'text-amber-900' : 'text-emerald-800'}`}>
                  {hasAwaitingDraw
                    ? 'As duplas abaixo seguem empatadas nos critérios matemáticos e precisam do sorteio da comissão.'
                    : 'Ganhador do sorteio já definido e aplicado à classificação.'}
                </p>
              </div>
            </div>
            {hasAwaitingDraw && (
              <div className="flex flex-wrap gap-2">
                {awaitingDrawTeams.map((standing) => (
                  <span key={standing.pair.id} className="rounded-xl border border-amber-300 bg-white/80 px-2.5 py-1.5 text-[10px] font-black text-amber-950">
                    {(standing.pair.p1?.nickname || standing.pair.p1?.name)} &amp; {(standing.pair.p2?.nickname || standing.pair.p2?.name)} · {standing.wins} vitórias · saldo {standing.gamesDiff > 0 ? `+${standing.gamesDiff}` : standing.gamesDiff} · {standing.gamesWon} pró / {standing.gamesLost} contra
                  </span>
                ))}
              </div>
            )}
            {!isReadOnly && onUpdateEvent && (
              <button
                type="button"
                onClick={() => setIsDrawModalOpen(true)}
                className="w-full px-3.5 py-2 text-xs font-black text-white bg-amber-600 hover:bg-amber-700 active:scale-95 rounded-xl shadow-xs transition-all cursor-pointer"
              >
                {hasAwaitingDraw ? 'Apontar ganhador' : 'Alterar sorteio'}
              </button>
            )}
          </div>
        )}
      </div>

      {isDrawModalOpen && isSuper8FixedTeams && (
        <TechnicalTieDrawModal
          isOpen={isDrawModalOpen}
          categoryName={category.name}
          teamStandings={allSuper8TeamStandings}
          currentWinnerKeys={currentDrawWinners}
          onClose={() => setIsDrawModalOpen(false)}
          onConfirm={handleConfirmTeamDrawWinners}
        />
      )}

      {/* Campo de pesquisa */}
      {categoryPairs.length > 0 && (
        <div className="px-5 pb-4">
          <ParticipantSearchInput
            value={searchQuery}
            onChange={setSearchQuery}
            resultCount={visiblePairs.length}
            placeholder="Pesquisar time por nome..."
          />
        </div>
      )}

      {/* Aviso de filtro de adversários disponíveis */}
      {hiddenConflictingCount > 0 && selectedTeam && (
        <div className="mx-5 mb-4 flex items-start gap-2.5 px-4 py-3 bg-amber-50 border border-amber-200/80 rounded-2xl text-amber-800 text-xs font-bold animate-in fade-in">
          <Users size={16} className="text-amber-600 shrink-0 mt-0.5" />
          <p className="leading-snug text-xs font-bold text-amber-900">
            Mostrando apenas adversários disponíveis para{' '}
            <span className="font-black text-amber-950">
              {selectedTeam.teamCode || selectedTeam.p1.nickname || selectedTeam.p1.name || 'Time selecionado'}
            </span>{' '}
            <span className="text-amber-700 font-semibold block sm:inline">
              ({hiddenConflictingCount} {hiddenConflictingCount === 1 ? 'time com atleta em comum ocultado' : 'times com atletas em comum ocultados'})
            </span>
          </p>
        </div>
      )}

      {isSuper8 && category.scoreTarget === 'Time' ? (
        // ── Super 8 Dupla Fixa: mostra times com classificação ───────────────
        categoryPairs.length === 0 ? (
          <div className="p-10 text-center text-sm font-bold text-slate-400">
            Nenhum time inscrito nesta categoria. Inscreva atletas com parceiro fixo para formar as duplas.
          </div>
        ) : (
          <div className="flex flex-col gap-3 p-4">
            {sortedFixedPairs.map((pair, index) => (
              <TeamCard
                key={pair.id}
                pair={pair}
                category={category}
                isSuper8={true}
                standing={super8StandingsMap?.get(pair.id)}
                isChaveFinished={
                  categoryMatches.length > 0 &&
                  categoryMatches.every((m) => m.status === 'finished')
                }
                hasCategoryMatches={hasCategoryMatches}
                categoryMatches={categoryMatches}
                pairsById={pairsById}
                index={index}
                canManage={!isReadOnly}
                isSelected={selectedTeamIds?.has(pair.id)}
                canSelect={canSelectTeams}
                onToggleSelect={() => onToggleTeamSelection?.(pair)}
                onUndoPair={onUndoPair}
              />
            ))}
          </div>
        )
      ) : isSuper8 ? (
        // ── Super 8 Rotativo: mostra lista de partidas ───────────────────────
        categoryMatches.length === 0 ? (
          <div className="p-10 text-center text-sm font-bold text-slate-400">
            Nenhuma partida gerada ainda. As duplas são formadas automaticamente ao gerar as partidas na aba Partidas.
          </div>
        ) : (
          <div className="flex flex-col gap-2 p-4">
            {categoryMatches.map((m, i) => {
              const p1 = m.pair1 || (m.pair1Id ? pairsById[m.pair1Id] : undefined);
              const p2 = m.pair2 || (m.pair2Id ? pairsById[m.pair2Id] : undefined);
              const getName = (p: typeof p1) =>
                p ? `${p.p1.nickname || p.p1.name} & ${p.p2.nickname || p.p2.name}` : 'A definir';
              return (
                <div
                  key={m.id}
                  className="rounded-2xl border border-slate-100 bg-slate-50 p-3.5 flex items-center gap-3"
                >
                  <span className="text-[10px] font-black text-slate-400 w-5 text-center shrink-0">
                    {i + 1}
                  </span>
                  <div className="flex-1 min-w-0">
                    <p className="text-xs font-black text-slate-700 truncate">{getName(p1)}</p>
                    <p className="text-[10px] font-bold text-slate-400 mt-0.5">vs</p>
                    <p className="text-xs font-black text-slate-700 truncate">{getName(p2)}</p>
                  </div>
                  {m.status === 'finished' && m.result && (
                    <span className="text-[11px] font-black text-slate-600 bg-white border border-slate-200 px-2 py-1 rounded-lg shrink-0">
                      {m.result}
                    </span>
                  )}
                  {m.status === 'finished' && (
                    <span className="text-[10px] font-black text-emerald-600 bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded-lg shrink-0">
                      ✓ Finalizada
                    </span>
                  )}
                </div>
              );
            })}
          </div>
        )
      ) : isRanking ? (
        categoryPairs.length === 0 ? (
          <div className="p-10 text-center text-sm font-bold text-slate-400">
            Nenhum time formado no momento. Na aba "Inscritos", selecione 2 atletas disponíveis para formar um time para a partida.
          </div>
        ) : (
          <div className="flex flex-col gap-3 p-4">
            <p className="text-[11px] font-bold text-slate-400">
              Selecione 2 times para formar partida ou desfazer confronto existente.
            </p>
            {visiblePairs.length === 0 ? (
              <div className="py-6 text-center text-xs font-bold text-slate-400">Nenhum time encontrado.</div>
            ) : visiblePairs.map((pair, index) => (
              <TeamCard
                key={pair.id}
                pair={pair}
                category={category}
                hasCategoryMatches={hasCategoryMatches}
                categoryMatches={categoryMatches}
                pairsById={pairsById}
                index={index}
                isRanking={isRanking}
                canManage={!isReadOnly}
                isSelected={selectedTeamIds?.has(pair.id)}
                canSelect={canSelectTeams}
                onToggleSelect={() => onToggleTeamSelection?.(pair)}
                onUndoPair={onUndoPair}
              />
            ))}
          </div>
        )
      ) : categoryPairs.length === 0 ? (
        <div className="p-10 text-center text-sm font-bold text-slate-400">Nenhum time formado nesta categoria.</div>
      ) : (
        <div className="flex flex-col gap-4 p-4">
          {[
            {
              label: 'Chave 1',
              list: visibleBracketOne,
              standingsMap: b1StandingsMap,
              isFinished: b1Finished,
              matchesCount: b1MatchesCount,
              finishedCount: b1FinishedCount,
            },
            {
              label: 'Chave 2',
              list: visibleBracketTwo,
              standingsMap: b2StandingsMap,
              isFinished: b2Finished,
              matchesCount: b2MatchesCount,
              finishedCount: b2FinishedCount,
            },
          ].map((bracket) => (
            <div key={bracket.label} className="rounded-2xl border border-slate-100 bg-slate-50 p-3.5 space-y-3">
              <div className="flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <h4 className="text-xs font-black text-slate-800">{bracket.label}</h4>
                  {hasCategoryMatches && bracket.matchesCount > 0 && (
                    <p className="text-[10px] font-bold text-slate-400 mt-0.5">
                      {bracket.isFinished
                        ? '✅ 1ª Fase finalizada'
                        : `⏱️ ${bracket.finishedCount} de ${bracket.matchesCount} partidas finalizadas`}
                    </p>
                  )}
                </div>
                <span className="text-[10px] font-black text-slate-400 self-start sm:self-auto">
                  {bracket.list.length} times
                </span>
              </div>
              <div className="flex flex-col gap-2">
                {bracket.list.length === 0 ? (
                  <p className="py-6 text-center text-xs font-bold text-slate-300">Sem times nesta chave.</p>
                ) : (
                  bracket.list.map((pair, index) => (
                    <div key={pair.id} className="space-y-1">
                      <TeamCard
                        pair={pair}
                        category={category}
                        standing={bracket.standingsMap.get(pair.id)}
                        isChaveFinished={bracket.isFinished}
                        hasCategoryMatches={hasCategoryMatches}
                        categoryMatches={categoryMatches}
                        pairsById={pairsById}
                        index={index}
                        canManage={!isReadOnly}
                        isSelected={selectedTeamIds?.has(pair.id)}
                        canSelect={canSelectTeams}
                        onToggleSelect={() => onToggleTeamSelection?.(pair)}
                        onUndoPair={onUndoPair}
                      />
                      {!isReadOnly && !categoryMatches.some((match) =>
                        match.pair1Id === pair.id || match.pair2Id === pair.id
                      ) && (
                        <div className="flex items-center justify-between px-3 py-1 bg-white/80 border border-slate-200 rounded-xl text-xs">
                          {onToggleTeamBracket && (
                            <button
                              type="button"
                              onClick={() => onToggleTeamBracket(pair)}
                              className="text-[10px] font-black text-sky-600 hover:text-sky-800 cursor-pointer"
                            >
                              Alternar para Chave {(pair.bracket ?? 1) === 1 ? 2 : 1}
                            </button>
                          )}
                          {onMoveTeamPosition && (
                            <div className="ml-auto flex items-center gap-1 font-bold text-[10px] text-slate-400">
                              <span>Mover:</span>
                              <button
                                type="button"
                                disabled={index === 0}
                                onClick={() => onMoveTeamPosition(pair, 'up')}
                                className="px-1.5 py-0.5 bg-slate-100 hover:bg-slate-200 text-slate-600 rounded disabled:opacity-30 cursor-pointer"
                                title="Subir posição"
                              >
                                ▲
                              </button>
                              <button
                                type="button"
                                disabled={index === bracket.list.length - 1}
                                onClick={() => onMoveTeamPosition(pair, 'down')}
                                className="px-1.5 py-0.5 bg-slate-100 hover:bg-slate-200 text-slate-600 rounded disabled:opacity-30 cursor-pointer"
                                title="Descer posição"
                              >
                                ▼
                              </button>
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  ))
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </section>
  );
};
