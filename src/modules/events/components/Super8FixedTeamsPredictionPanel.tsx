import React, { useMemo, useState } from 'react';
import { ChevronDown, Sparkles, Star, TrendingUp } from 'lucide-react';
import type { EventCategory, TournamentEntry, TournamentEvent, TournamentMatch, TournamentPair } from '../types';
import type { TeamStanding } from '../domain/brackets';
import {
  calculateSuper8FixedTeamPrediction,
  canUseSuper8FixedTeamPredictor,
} from '../services/super8FixedTeamsPredictor';

interface Props {
  event: TournamentEvent;
  category: EventCategory;
  teams: TournamentPair[];
  matches: TournamentMatch[];
  pairsById: Record<string, TournamentPair>;
  entries?: TournamentEntry[];
  standings: TeamStanding[];
  isSevenGamesFormat: boolean;
  enabled: boolean;
  accessMessage?: string;
  premiumAthleteEmail?: string;
  premiumAthletePin?: string;
}

const athleteName = (entry?: TournamentPair['p1']) => entry?.nickname || entry?.name || 'Atleta';
const formatSkill = (value: number) => value.toFixed(1);

const isPremiumAthlete = (entry: TournamentPair['p1'], email?: string, pin?: string) => (
  Boolean(email && entry.email?.trim().toLowerCase() === email.trim().toLowerCase()) ||
  Boolean(pin && entry.pin?.trim().toUpperCase() === pin.trim().toUpperCase())
);

const isPremiumTeam = (pair: TournamentPair, email?: string, pin?: string) => (
  isPremiumAthlete(pair.p1, email, pin) || isPremiumAthlete(pair.p2, email, pin)
);

const TeamName: React.FC<{
  pair: TournamentPair;
  ranks: Map<string, number>;
  showRank?: boolean;
  premiumAthleteEmail?: string;
  premiumAthletePin?: string;
}> = ({ pair, ranks, showRank = true, premiumAthleteEmail, premiumAthletePin }) => {
  const rank = ranks.get(pair.id);
  const isP1Premium = isPremiumAthlete(pair.p1, premiumAthleteEmail, premiumAthletePin);
  const isP2Premium = isPremiumAthlete(pair.p2, premiumAthleteEmail, premiumAthletePin);
  const rankClass = rank === 1 ? 'text-amber-600' : rank === 2 ? 'text-slate-500' : rank === 3 ? 'text-orange-700' : rank ? 'text-indigo-600' : 'text-slate-400';
  return (
    <span className="flex min-w-0 flex-wrap items-center gap-x-1 text-[11px] leading-snug">
      <span className="inline-flex min-w-0 max-w-full items-center gap-x-1">
        <span className={`truncate font-black ${isP1Premium ? 'text-blue-700' : 'text-slate-800'}`}>
          {athleteName(pair.p1)}{isP1Premium && <Star size={9} fill="currentColor" className="ml-0.5 inline-block text-blue-600" />}
        </span>
        <span className="shrink-0 text-slate-400">/</span>
      </span>
      <span className={`min-w-0 max-w-full truncate font-black ${isP2Premium ? 'text-blue-700' : 'text-slate-800'}`}>
        {athleteName(pair.p2)}{isP2Premium && <Star size={9} fill="currentColor" className="ml-0.5 inline-block text-blue-600" />}
      </span>
      {showRank && <span className={rankClass}>(#{rank ?? '—'})</span>}
    </span>
  );
};

export const Super8FixedTeamsPredictionPanel: React.FC<Props> = ({
  event,
  category,
  teams,
  matches,
  pairsById,
  entries,
  standings,
  isSevenGamesFormat,
  enabled,
  accessMessage,
  premiumAthleteEmail,
  premiumAthletePin,
}) => {
  const [standingsOpen, setStandingsOpen] = useState(false);
  const [reviewOpen, setReviewOpen] = useState(false);
  const result = useMemo(() => {
    if (!enabled || !canUseSuper8FixedTeamPredictor(event, category, isSevenGamesFormat)) return null;
    return calculateSuper8FixedTeamPrediction({
      teams,
      matches,
      pairsById,
      entries,
      isSevenGamesFormat,
      seedKey: `${event.pin || event.name}:${category.id}:fixed-teams`,
      predictorSettings: event.super8PredictorSettings && 'fixed' in event.super8PredictorSettings
        ? event.super8PredictorSettings.fixed
        : event.super8PredictorSettings,
    });
  }, [enabled, event, category, teams, matches, pairsById, entries, isSevenGamesFormat]);

  const ranks = useMemo(() => new Map(standings.map((standing) => [standing.pair.id, standing.rank])), [standings]);
  const orderedStandings = [...standings]
    .filter((standing) => !result?.eligible || result.podiumChanceByTeam.has(standing.pair.id))
    .sort((a, b) => a.rank - b.rank || a.pair.id.localeCompare(b.pair.id));

  if (!enabled) {
    return (
      <section className="rounded-3xl border border-amber-100 bg-amber-50/70 p-4 shadow-sm">
        <div className="flex items-center gap-2 text-amber-700"><Sparkles size={17} /><h4 className="text-sm font-black">Previsões do Super 8 · Premium</h4></div>
        <p className="mt-2 text-xs font-medium leading-relaxed text-slate-600">{accessMessage || 'As previsões estão disponíveis para contas Premium inscritas nesta categoria.'}</p>
      </section>
    );
  }

  if (!result?.eligible) {
    return (
      <section className="rounded-3xl border border-sky-100 bg-white p-4 shadow-sm">
        <div className="flex items-center gap-2 text-sky-700"><Sparkles size={17} /><h4 className="text-sm font-black">Previsões do Super 8 · Premium</h4></div>
        <p className="mt-2 text-xs font-medium leading-relaxed text-slate-600">Disponíveis quando a categoria tiver 8 duplas fixas, 28 partidas em 7 rodadas com 4 jogos cada e placares que somem 7 games.</p>
      </section>
    );
  }

  const progressLabel = result.completedMatches === 0 ? 'Antes da Rodada 1' : `Após ${result.completedMatches} de 28 partidas`;
  const skillColumnLabel = result.completedMatches === 28 ? 'Skill final' : 'Skill';
  const premiumTeam = teams.find((pair) => isPremiumTeam(pair, premiumAthleteEmail, premiumAthletePin));
  const premiumSkill = premiumTeam ? result.skillByTeam.get(premiumTeam.id) : undefined;
  const skillClassName = (value: number) =>
    premiumSkill !== undefined && value >= premiumSkill
      ? 'font-black text-emerald-600'
      : 'font-black text-slate-700';
  const correctWinnerCount = result.matchReview.filter((review) => review.winnerCorrect).length;
  const exactScoreCount = result.matchReview.filter((review) => review.scoreCorrect).length;

  return (
    <section className="overflow-hidden rounded-3xl border border-sky-100 bg-white shadow-sm">
      <div className="bg-gradient-to-r from-sky-600 to-blue-600 px-4 py-4 text-white">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2"><Sparkles size={17} className="shrink-0" /><h4 className="text-sm font-black">Previsões do Super 8</h4></div>
          <span className="inline-flex items-center gap-1 rounded-full bg-white/15 px-2.5 py-1 text-[9px] font-black tracking-wide"><Star size={10} fill="currentColor" /> Premium</span>
        </div>
        <p className="mt-1 text-[11px] font-semibold text-sky-100">{progressLabel} · {result.remainingMatches} {result.remainingMatches === 1 ? 'partida restante' : 'partidas restantes'}</p>
      </div>

      <div className="space-y-5 p-4">
        <div>
          <button type="button" aria-expanded={standingsOpen} onClick={() => setStandingsOpen((open) => !open)} className="mb-2 flex w-full items-center justify-between gap-2 text-left text-slate-800">
            <span className="flex items-center gap-2"><svg aria-hidden="true" viewBox="0 0 24 24" className="h-[15px] w-[15px] shrink-0 text-amber-500" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M3 20h18M4 20v-5h5v5m3 0V8h5v12m2 0v-8h4v8" /></svg><span className="text-xs font-black">Classificação dos times e chance de pódio</span></span>
            <ChevronDown size={15} className={`shrink-0 text-slate-400 transition-transform ${standingsOpen ? 'rotate-180' : ''}`} />
          </button>
          {standingsOpen && <>
          <div className="overflow-hidden rounded-2xl border border-slate-100">
            <div className="grid grid-cols-[1.15rem_minmax(0,1fr)_2.45rem_2.35rem_2.95rem] items-center gap-1 bg-slate-50 px-2 py-2 text-[8px] font-black uppercase tracking-wide text-slate-400">
              <span>#</span><span>Time</span><span className="text-right">V / SG</span><span className="text-right leading-tight normal-case">{skillColumnLabel}</span><span className="text-right">Pódio</span>
            </div>
            {orderedStandings.map((standing) => {
              const chance = result.podiumChanceByTeam.get(standing.pair.id) ?? 0;
              const width = Math.max(0, Math.min(100, chance));
              return (
                <div key={standing.pair.id} className="grid grid-cols-[1.15rem_minmax(0,1fr)_2.45rem_2.35rem_2.95rem] items-center gap-1 border-t border-slate-100 px-2 py-2.5">
                  <span className="text-[11px] font-black text-slate-500">{standing.rank}</span>
                  <span className="min-w-0 pr-0.5"><TeamName pair={standing.pair} ranks={ranks} showRank={false} premiumAthleteEmail={premiumAthleteEmail} premiumAthletePin={premiumAthletePin} /></span>
                  <span className="text-right text-[10px] font-bold tabular-nums text-slate-500 whitespace-nowrap">{standing.wins} / {standing.gamesDiff > 0 ? `+${standing.gamesDiff}` : standing.gamesDiff}</span>
                  <span className="text-right text-[10px] font-black tabular-nums text-slate-700">{formatSkill(result.skillByTeam.get(standing.pair.id) ?? 50)}</span>
                  <span className="text-right text-[11px] font-black tabular-nums text-sky-700">{chance.toFixed(1)}%</span>
                  <div className="col-span-4 -mt-1 h-1 overflow-hidden rounded-full bg-slate-100"><div className="h-full rounded-full bg-sky-500 transition-[width]" style={{ width: `${width}%` }} /></div>
                </div>
              );
            })}
          </div>
          <p className="mt-1.5 text-[10px] font-medium leading-relaxed text-slate-400">Cada dupla fixa é tratada como um time. A projeção usa os placares lançados e os critérios de classificação da categoria.</p>
          </>}
        </div>

        <div>
          {result.nextMatches.length === 0 && result.matchReview.length > 0 ? (
            <button type="button" aria-expanded={reviewOpen} onClick={() => setReviewOpen((open) => !open)} className="mb-2 flex w-full items-center justify-between gap-2 text-left">
              <span className="flex items-center gap-2"><TrendingUp size={15} className="text-sky-600" /><span className="text-xs font-black text-slate-800">Conferência das previsões</span></span>
              <ChevronDown size={15} className={`shrink-0 text-slate-400 transition-transform ${reviewOpen ? 'rotate-180' : ''}`} />
            </button>
          ) : (
            <div className="mb-2 flex items-center justify-between gap-2">
              <h5 className="text-xs font-black text-slate-800">{result.currentRound ? `Previsões da Rodada ${result.currentRound}` : 'Classificação projetada'}</h5>
              {result.currentRound > 0 && <span className="text-[10px] font-bold text-slate-400">antes dos próximos jogos</span>}
            </div>
          )}

          {result.nextMatches.length === 0 && result.matchReview.length > 0 && !reviewOpen ? null : result.nextMatches.length > 0 ? (
            <div className="space-y-2.5">
              {result.nextMatches.map((prediction, index) => {
                const favorite1 = prediction.chance1 >= prediction.chance2;
                const p1Class = favorite1 ? 'text-green-700' : 'text-red-600';
                const p2Class = favorite1 ? 'text-red-600' : 'text-green-700';
                return (
                  <article key={prediction.match.id} className="rounded-2xl border border-slate-100 bg-slate-50/70 p-3">
                    <div className="mb-2 grid grid-cols-[minmax(0,1fr)_3.25rem_2.75rem] items-center gap-x-2 text-[9px] font-black uppercase tracking-wide text-slate-400">
                      <span>Jogo {prediction.match.matchNumber || index + 1}</span>
                      <span className="text-center normal-case">Skill:</span>
                      <span className="text-center">{prediction.completed ? 'Real' : 'Est.'}</span>
                    </div>
                    <div className="grid grid-cols-[minmax(0,1fr)_3.25rem_2.75rem] items-center gap-x-2 gap-y-1.5">
                      <div className="col-start-1 row-start-1"><TeamName pair={prediction.pair1} ranks={ranks} premiumAthleteEmail={premiumAthleteEmail} premiumAthletePin={premiumAthletePin} /></div>
                      <span className={`col-start-2 row-start-1 text-center text-xs ${skillClassName(prediction.skill1)}`}>{formatSkill(prediction.skill1)}</span>
                      <span className="col-start-3 row-span-3 row-start-1 flex h-full min-h-12 w-11 flex-col justify-between overflow-hidden rounded-xl border border-slate-200 bg-white py-0.5 text-center text-xs font-black"><span className={prediction.completed ? prediction.actualGames1 > prediction.actualGames2 ? 'text-green-700' : 'text-red-600' : p1Class}>{prediction.completed ? prediction.actualGames1 : prediction.estimatedGames1}</span><span className="h-px w-full bg-slate-100" /><span className={prediction.completed ? prediction.actualGames2 > prediction.actualGames1 ? 'text-green-700' : 'text-red-600' : p2Class}>{prediction.completed ? prediction.actualGames2 : prediction.estimatedGames2}</span></span>
                      <span className="col-start-1 row-start-2 text-[9px] font-black uppercase tracking-wide text-slate-300">contra</span>
                      <div className="col-start-1 row-start-3"><TeamName pair={prediction.pair2} ranks={ranks} premiumAthleteEmail={premiumAthleteEmail} premiumAthletePin={premiumAthletePin} /></div>
                      <span className={`col-start-2 row-start-3 text-center text-xs ${skillClassName(prediction.skill2)}`}>{formatSkill(prediction.skill2)}</span>
                    </div>
                    {prediction.completed ? (
                      <div className="mt-3 flex items-center justify-between rounded-xl border border-emerald-100 bg-emerald-50 px-3 py-2"><span className="text-[10px] font-black text-emerald-700">Resultado real</span><span className="text-xs font-black text-slate-800">{prediction.actualGames1}×{prediction.actualGames2}</span></div>
                    ) : (
                      <>
                        <div className="mt-3">
                          <div className="mb-1 flex justify-between text-[10px] font-black"><span className={p1Class}>{prediction.chance1.toFixed(1)}%</span><span className="text-slate-400">Chance de vitória</span><span className={p2Class}>{prediction.chance2.toFixed(1)}%</span></div>
                          <div className="flex h-1.5 overflow-hidden rounded-full bg-slate-200"><div className={favorite1 ? 'bg-green-600' : 'bg-red-500'} style={{ width: `${prediction.chance1}%` }} /><div className={favorite1 ? 'bg-red-500' : 'bg-green-600'} style={{ width: `${prediction.chance2}%` }} /></div>
                        </div>
                      </>
                    )}
                  </article>
                );
              })}
            </div>
          ) : result.matchReview.length > 0 ? (
            <div className="space-y-3">
              <div className="grid grid-cols-2 gap-2">
                <div className="rounded-xl border border-emerald-100 bg-emerald-50 px-3 py-2"><span className="block text-[9px] font-bold text-emerald-700">Vencedores corretos</span><span className="text-sm font-black text-emerald-800">{correctWinnerCount}/{result.matchReview.length}</span></div>
                <div className="rounded-xl border border-sky-100 bg-sky-50 px-3 py-2"><span className="block text-[9px] font-bold text-sky-700">Placar exato</span><span className="text-sm font-black text-sky-800">{exactScoreCount}/{result.matchReview.length}</span></div>
              </div>
              <div className="space-y-2">
                {result.matchReview.map((review) => (
                  <article key={review.matchId} className="space-y-2 rounded-xl border border-slate-100 bg-slate-50/70 p-3">
                    <div className="flex flex-wrap items-center justify-between gap-1.5"><span className="text-[9px] font-black uppercase tracking-wide text-slate-400">Rodada {review.round} · Jogo {review.matchNumber}</span><div className="flex gap-1"><span className={`rounded-full px-2 py-0.5 text-[8px] font-black ${review.winnerCorrect ? 'bg-emerald-100 text-emerald-700' : 'bg-rose-100 text-rose-700'}`}>{review.winnerCorrect ? '✓ Vencedor' : '× Vencedor'}</span><span className={`rounded-full px-2 py-0.5 text-[8px] font-black ${review.scoreCorrect ? 'bg-sky-100 text-sky-700' : 'bg-amber-100 text-amber-700'}`}>{review.scoreCorrect ? '✓ Placar exato' : 'Placar diferente'}</span></div></div>
                    <div className="grid grid-cols-[minmax(0,1fr)_2.5rem_3rem] items-center gap-x-2 gap-y-1.5"><span className="col-start-2 text-center text-[8px] font-black uppercase text-slate-400">Real</span><span className="col-start-3 text-center text-[8px] font-black text-slate-400">Estimado</span><div className="col-start-1 row-start-2"><TeamName pair={review.pair1} ranks={ranks} premiumAthleteEmail={premiumAthleteEmail} premiumAthletePin={premiumAthletePin} /></div><span className={`col-start-2 row-start-2 rounded-lg border border-slate-200 bg-white px-1 py-1 text-center text-xs font-black ${review.actualGames1 > review.actualGames2 ? 'text-green-700' : 'text-red-600'}`}>{review.actualGames1}</span><span className={`col-start-3 row-start-2 rounded-lg border border-slate-200 bg-white px-1 py-1 text-center text-xs font-black ${review.estimatedGames1 > review.estimatedGames2 ? 'text-green-700' : 'text-red-600'}`}>{review.estimatedGames1}</span><div className="col-start-1 row-start-3"><TeamName pair={review.pair2} ranks={ranks} premiumAthleteEmail={premiumAthleteEmail} premiumAthletePin={premiumAthletePin} /></div><span className={`col-start-2 row-start-3 rounded-lg border border-slate-200 bg-white px-1 py-1 text-center text-xs font-black ${review.actualGames2 > review.actualGames1 ? 'text-green-700' : 'text-red-600'}`}>{review.actualGames2}</span><span className={`col-start-3 row-start-3 rounded-lg border border-slate-200 bg-white px-1 py-1 text-center text-xs font-black ${review.estimatedGames2 > review.estimatedGames1 ? 'text-green-700' : 'text-red-600'}`}>{review.estimatedGames2}</span></div>
                  </article>
                ))}
              </div>
            </div>
          ) : (
            <p className="rounded-2xl bg-emerald-50 px-3 py-3 text-center text-xs font-bold text-emerald-700">Torneio concluído. As chances refletem a classificação final.</p>
          )}
        </div>
      </div>
    </section>
  );
};
