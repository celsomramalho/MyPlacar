#!/usr/bin/env python3
"""Backtesta em partidas reais o preditor Super 8 usado pelo MyPlacar.

Usa os CSVs `partidas_super8_7games.csv` e `classificacao_oficial_super8.csv`
do diretório de dados. Para cada rodada, só revela ao modelo as rodadas
anteriores; assim as previsões são feitas antes dos jogos que serão avaliados.
Implementação baseada em src/modules/events/services/super8Predictor.ts e
matchProgression.ts. Depende somente da biblioteca padrão do Python.
"""

from __future__ import annotations

import argparse
import csv
import hashlib
import math
import random
import re
import sys
import unicodedata
from collections import defaultdict
from dataclasses import dataclass
from pathlib import Path


INITIAL_MU = 25.0
INITIAL_SIGMA = 8.333
BETA = 8.333
TAU = 0.083
WEAK_PARTNER_PENALTY = 0.15
DEFAULT_SIMULATIONS = 1_000
WINNING_SCORE_COUNTS = (64, 39, 19, 4)  # 4, 5, 6 ou 7 games, em 126 jogos históricos
WINNING_SCORES = (4, 5, 6, 7)


@dataclass
class Rating:
    mu: float = INITIAL_MU
    sigma: float = INITIAL_SIGMA


def normalize_name(name: str) -> str:
    text = unicodedata.normalize("NFD", name.strip().casefold())
    return "".join(char for char in text if unicodedata.category(char) != "Mn")


def normal_cdf(x: float) -> float:
    """Mesma aproximação normal usada no TypeScript do app."""
    absolute = abs(x)
    t = 1.0 / (1.0 + 0.2316419 * absolute)
    density = 0.3989423 * math.exp(-(absolute * absolute) / 2.0)
    tail = density * t * (
        0.3193815 + t * (-0.3565638 + t * (1.781478 + t * (-1.821256 + t * 1.330274)))
    )
    return 1.0 - tail if x >= 0 else tail


def normal_pdf(x: float) -> float:
    return math.exp(-(x * x) / 2.0) / math.sqrt(2.0 * math.pi)


def effective_strength(pair: tuple[str, str], ratings: dict[str, Rating]) -> float:
    a, b = (ratings[player].mu for player in pair)
    return a + b - WEAK_PARTNER_PENALTY * abs(a - b)


def win_probability(pair1: tuple[str, str], pair2: tuple[str, str], ratings: dict[str, Rating]) -> float:
    players = (*pair1, *pair2)
    variance = sum(ratings[player].sigma**2 for player in players) + 4.0 * BETA**2
    delta = effective_strength(pair1, ratings) - effective_strength(pair2, ratings)
    return normal_cdf(delta / math.sqrt(variance))


def update_ratings(pair1: tuple[str, str], pair2: tuple[str, str], winner: int,
                   ratings: dict[str, Rating]) -> None:
    players = (*pair1, *pair2)
    team_delta = sum(ratings[p].mu for p in pair1) - sum(ratings[p].mu for p in pair2)
    variances = [ratings[p].sigma**2 + TAU**2 for p in players]
    total_variance = sum(variances) + 4.0 * BETA**2
    c_value = math.sqrt(total_variance)
    direction = 1.0 if winner == 1 else -1.0
    t_value = direction * team_delta / c_value
    v_value = normal_pdf(t_value) / max(normal_cdf(t_value), 1e-12)
    w_value = v_value * (v_value + t_value)

    for index, player in enumerate(players):
        rating = ratings[player]
        variance = variances[index]
        sign = direction if index < 2 else -direction
        next_variance = max(1e-6, variance * (1.0 - (variance / total_variance) * w_value))
        ratings[player] = Rating(
            mu=rating.mu + sign * (variance / c_value) * v_value,
            sigma=math.sqrt(next_variance),
        )


def parse_round(value: str) -> int:
    match = re.search(r"\d+", value or "")
    return int(match.group()) if match else 0


def load_csv(path: Path) -> list[dict[str, str]]:
    with path.open("r", encoding="utf-8-sig", newline="") as source:
        return list(csv.DictReader(source, delimiter=";"))


def load_tournaments(data_dir: Path):
    match_path = data_dir / "partidas_super8_7games.csv"
    standings_path = data_dir / "classificacao_oficial_super8.csv"
    for path in (match_path, standings_path):
        if not path.is_file():
            raise FileNotFoundError(f"Arquivo não encontrado: {path}")

    matches_by_id: dict[str, list[dict]] = defaultdict(list)
    titles: dict[str, str] = {}
    for row in load_csv(match_path):
        tid = row["torneio_id"].strip()
        row["_match_order"] = parse_round(row.get("rodada", ""))
        row["_g1"] = int(row["games_dupla1"])
        row["_g2"] = int(row["games_dupla2"])
        row["_players1"] = (row["dupla1_j1"].strip(), row["dupla1_j2"].strip())
        row["_players2"] = (row["dupla2_j1"].strip(), row["dupla2_j2"].strip())
        matches_by_id[tid].append(row)
        titles[tid] = row.get("torneio", tid)

    official: dict[str, list[dict]] = defaultdict(list)
    for row in load_csv(standings_path):
        official[row["torneio_id"].strip()].append({
            "position": int(row["posicao"]),
            "player": row["jogador"].strip(),
            "wins": int(row["vitorias"]),
            "games_diff": int(row["saldo_games"]),
        })

    tournaments = {}
    skipped = []
    for tid, matches in matches_by_id.items():
        matches.sort(key=lambda item: item["_match_order"])
        # Os CSVs de scraping numeram jogos como #1...#14; no formato Super 8
        # cada par de jogos forma uma rodada, como no backtest já existente.
        for index, match in enumerate(matches):
            match["_round"] = index // 2 + 1
        roster = official.get(tid, [])
        reasons = []
        if len(matches) != 14:
            reasons.append(f"{len(matches)} jogos (esperado 14)")
        if len(roster) != 8:
            reasons.append(f"{len(roster)} atletas oficiais (esperado 8)")
        if any(match["_round"] not in range(1, 8) for match in matches):
            reasons.append("rodada fora de 1–7 ou não identificada")
        if any(match["_g1"] + match["_g2"] != 7 or match["_g1"] == match["_g2"] for match in matches):
            reasons.append("placar inválido para formato de 7 games")
        if reasons:
            skipped.append((tid, ", ".join(reasons)))
            continue

        # O formato do motor exige 2 jogos por rodada e todos os 8 atletas uma
        # vez por rodada, exatamente como a validação do preditor do app.
        valid_schedule = True
        roster_names = {normalize_name(item["player"]) for item in roster}
        for round_number in range(1, 8):
            round_matches = [m for m in matches if m["_round"] == round_number]
            players = [p for m in round_matches for p in (*m["_players1"], *m["_players2"])]
            if len(round_matches) != 2 or len({normalize_name(p) for p in players}) != 8:
                valid_schedule = False
                break
            if {normalize_name(p) for p in players} != roster_names:
                valid_schedule = False
                break
        if not valid_schedule:
            skipped.append((tid, "grade não tem 2 jogos e 8 atletas distintos por rodada"))
            continue

        # Confere se os nomes usados na tabela oficial e nas partidas coincidem.
        match_names = {normalize_name(p) for m in matches for p in (*m["_players1"], *m["_players2"])}
        if match_names != roster_names:
            skipped.append((tid, "nomes da tabela oficial não coincidem com os das partidas"))
            continue
        canonical_names = {normalize_name(item["player"]): item["player"] for item in roster}
        for match in matches:
            match["_players1"] = tuple(canonical_names[normalize_name(p)] for p in match["_players1"])
            match["_players2"] = tuple(canonical_names[normalize_name(p)] for p in match["_players2"])
        tournaments[tid] = (matches, sorted(roster, key=lambda item: item["position"]), titles.get(tid, tid))

    return tournaments, skipped


def create_stats(players: list[str]) -> dict[str, dict[str, int]]:
    return {player: {"wins": 0, "losses": 0, "games_won": 0, "games_lost": 0} for player in players}


def apply_match_stats(match: dict, stats: dict[str, dict[str, int]]) -> None:
    g1, g2 = match["_g1"], match["_g2"]
    for player in match["_players1"]:
        stats[player]["games_won"] += g1
        stats[player]["games_lost"] += g2
        stats[player]["wins" if g1 > g2 else "losses"] += 1
    for player in match["_players2"]:
        stats[player]["games_won"] += g2
        stats[player]["games_lost"] += g1
        stats[player]["wins" if g2 > g1 else "losses"] += 1


def direct_record(player1: str, player2: str, matches: list[dict]):
    wins1 = wins2 = games1 = games2 = 0
    for match in matches:
        side1 = match["_players1"]
        side2 = match["_players2"]
        if player1 in side1 and player2 in side2:
            same_order = True
        elif player1 in side2 and player2 in side1:
            same_order = False
        else:
            continue
        g1, g2 = match["_g1"], match["_g2"]
        if same_order:
            wins1 += int(g1 > g2)
            wins2 += int(g2 > g1)
            games1 += g1
            games2 += g2
        else:
            wins1 += int(g2 > g1)
            wins2 += int(g1 > g2)
            games1 += g2
            games2 += g1
    return wins1, wins2, games1, games2


def resolve_tied_group(group: list[str], stats: dict, finished_matches: list[dict]) -> list[list[str]]:
    """Resolve vitórias empatadas segundo matchProgression.ts; retorna grupos de ranks iguais."""
    if len(group) <= 1:
        return [group]
    if len(group) == 2:
        p1, p2 = group
        s1, s2 = stats[p1], stats[p2]
        diff1 = s1["games_won"] - s1["games_lost"]
        diff2 = s2["games_won"] - s2["games_lost"]
        if diff1 != diff2:
            return [[p1], [p2]] if diff1 > diff2 else [[p2], [p1]]
        if s1["games_won"] != s2["games_won"]:
            return [[p1], [p2]] if s1["games_won"] > s2["games_won"] else [[p2], [p1]]
        w1, w2, g1, g2 = direct_record(p1, p2, finished_matches)
        if w1 != w2:
            return [[p1], [p2]] if w1 > w2 else [[p2], [p1]]
        if g1 != g2:
            return [[p1], [p2]] if g1 > g2 else [[p2], [p1]]
        pct1 = s1["games_won"] / max(1, s1["games_won"] + s1["games_lost"])
        pct2 = s2["games_won"] / max(1, s2["games_won"] + s2["games_lost"])
        if abs(pct1 - pct2) > 0.0001:
            return [[p1], [p2]] if pct1 > pct2 else [[p2], [p1]]
        return [[p1, p2]]  # Rank compartilhado (desempate técnico padrão)

    # Para grupos maiores, a implementação divide recursivamente por saldo, GP e %.
    by_diff: dict[int, list[str]] = defaultdict(list)
    for player in group:
        item = stats[player]
        by_diff[item["games_won"] - item["games_lost"]].append(player)
    if len(by_diff) > 1:
        result = []
        for diff in sorted(by_diff, reverse=True):
            subgroup = by_diff[diff]
            result.extend(resolve_tied_group(subgroup, stats, finished_matches) if len(subgroup) > 1 else [subgroup])
        return result

    by_won: dict[int, list[str]] = defaultdict(list)
    for player in group:
        by_won[stats[player]["games_won"]].append(player)
    if len(by_won) > 1:
        result = []
        for games_won in sorted(by_won, reverse=True):
            subgroup = by_won[games_won]
            result.extend(resolve_tied_group(subgroup, stats, finished_matches) if len(subgroup) > 1 else [subgroup])
        return result

    pct_groups: dict[str, list[str]] = defaultdict(list)
    for player in group:
        item = stats[player]
        pct = item["games_won"] / max(1, item["games_won"] + item["games_lost"])
        pct_groups[f"{pct:.4f}"].append(player)
    if len(pct_groups) > 1:
        result = []
        for pct in sorted(pct_groups, key=float, reverse=True):
            subgroup = pct_groups[pct]
            result.extend(resolve_tied_group(subgroup, stats, finished_matches) if len(subgroup) > 1 else [subgroup])
        return result
    return [sorted(group, key=normalize_name)]  # Empate técnico em grupo de 3+


def standings_ranks(players: list[str], stats: dict, finished_matches: list[dict]) -> dict[str, int]:
    by_wins: dict[int, list[str]] = defaultdict(list)
    for player in players:
        by_wins[stats[player]["wins"]].append(player)
    ordered_groups: list[list[str]] = []
    for wins in sorted(by_wins, reverse=True):
        group = by_wins[wins]
        if len(group) == 1:
            ordered_groups.append(group)
        elif not any(stats[player]["wins"] or stats[player]["games_won"] or stats[player]["games_lost"] for player in group):
            ordered_groups.append(sorted(group, key=normalize_name))
        else:
            ordered_groups.extend(resolve_tied_group(group, stats, finished_matches))

    result = {}
    index = 1
    for tied_players in ordered_groups:
        for player in tied_players:
            result[player] = index
        index += len(tied_players)  # rank compartilhado, como calculateSuper8PlayerStandings
    return result


def simulate_remaining(players: list[str], ratings: dict[str, Rating], stats: dict,
                       remaining_matches: list[dict], finished_matches: list[dict],
                       n_simulations: int, rng: random.Random):
    podium_count = {player: 0 for player in players}
    for _ in range(n_simulations):
        simulated_ratings = {player: Rating(r.mu, r.sigma) for player, r in ratings.items()}
        simulated_stats = {player: dict(values) for player, values in stats.items()}
        simulated_matches = list(finished_matches)

        for match in remaining_matches:
            pair1, pair2 = match["_players1"], match["_players2"]
            chance1 = win_probability(pair1, pair2, simulated_ratings)
            winner = 1 if rng.random() < chance1 else 2
            total_weight = sum(WINNING_SCORE_COUNTS)
            sample = rng.randrange(total_weight)
            cumulative = 0
            winner_games = 4
            for score, weight in zip(WINNING_SCORES, WINNING_SCORE_COUNTS):
                cumulative += weight
                if sample < cumulative:
                    winner_games = score
                    break
            games1 = winner_games if winner == 1 else 7 - winner_games
            games2 = 7 - games1
            simulated_match = dict(match, _g1=games1, _g2=games2)
            apply_match_stats(simulated_match, simulated_stats)
            update_ratings(pair1, pair2, winner, simulated_ratings)
            simulated_matches.append(simulated_match)

        ranks = standings_ranks(players, simulated_stats, simulated_matches)
        for player, rank in ranks.items():
            if rank <= 3:
                podium_count[player] += 1
    return {player: 100.0 * count / n_simulations for player, count in podium_count.items()}


def estimate_score(chance1: float) -> tuple[int, int]:
    """Imita Math.round e o limite 4–7 de estimatedGames no preditor TS."""
    favorite_games = max(4, min(7, math.floor(max(chance1, 1.0 - chance1) * 7.0 + 0.5)))
    return (favorite_games, 7 - favorite_games) if chance1 >= 0.5 else (7 - favorite_games, favorite_games)


def deterministic_rng(tournament_id: str, round_number: int) -> random.Random:
    seed = int.from_bytes(hashlib.sha256(f"MyPlacar|{tournament_id}|{round_number}".encode()).digest()[:8], "big")
    return random.Random(seed)


def audit_tournament(tid: str, title: str, matches: list[dict], official: list[dict], n_simulations: int):
    players = [item["player"] for item in official]
    official_order = [item["player"] for item in official]
    actual_podium = set(official_order[:3])
    actual_champion = official_order[0]
    ratings = {player: Rating() for player in players}
    stats = create_stats(players)
    finished_matches: list[dict] = []
    rows = []

    for round_number in range(1, 8):
        round_matches = [match for match in matches if match["_round"] == round_number]
        remaining_matches = [match for match in matches if match["_round"] >= round_number]

        match_results = []
        for match in round_matches:
            pair1, pair2 = match["_players1"], match["_players2"]
            chance1 = win_probability(pair1, pair2, ratings)
            estimated = estimate_score(chance1)
            actual = (match["_g1"], match["_g2"])
            predicted_winner = 1 if chance1 >= 0.5 else 2
            actual_winner = 1 if actual[0] > actual[1] else 2
            match_results.append({
                "chance1": chance1,
                "estimated": estimated,
                "actual": actual,
                "winner_correct": predicted_winner == actual_winner,
                "score_correct": estimated == actual,
                "brier": (chance1 - (1.0 if actual_winner == 1 else 0.0)) ** 2,
            })

        # O painel mostra a classificação e o pódio previstos depois dos
        # resultados já lançados, mas antes dos dois jogos desta rodada.
        podium_chances = simulate_remaining(
            players, ratings, stats, remaining_matches, finished_matches,
            n_simulations, deterministic_rng(tid, round_number),
        )
        predicted_podium = set(sorted(players, key=lambda p: podium_chances[p], reverse=True)[:3])
        podium_hits = len(predicted_podium & actual_podium)
        podium_brier = sum(
            (podium_chances[p] / 100.0 - (1.0 if p in actual_podium else 0.0)) ** 2
            for p in players
        ) / len(players)
        predicted_champion = max(players, key=lambda p: podium_chances[p])

        rows.append({
            "round": round_number,
            "matches": match_results,
            "podium_hits": podium_hits,
            "podium_brier": podium_brier,
            "predicted_champion": predicted_champion,
            "champion_correct": predicted_champion == actual_champion,
            "podium_chances": podium_chances,
        })

        # Resultados reais da rodada só entram no rating e na classificação
        # depois de registrar a previsão pré-jogo.
        for match in round_matches:
            apply_match_stats(match, stats)
            winner = 1 if match["_g1"] > match["_g2"] else 2
            update_ratings(match["_players1"], match["_players2"], winner, ratings)
            finished_matches.append(match)

    final_ranks = standings_ranks(players, stats, finished_matches)
    final_order = sorted(players, key=lambda p: final_ranks[p])
    return {
        "id": tid,
        "title": title,
        "official_order": official_order,
        "actual_champion": actual_champion,
        "actual_podium": actual_podium,
        "rows": rows,
        "final_order": final_order,
        "final_ranks": final_ranks,
        "final_ratings": ratings,
        "final_stats": stats,
    }


def print_report(results: list[dict], skipped: list[tuple[str, str]], n_simulations: int) -> None:
    total_matches = total_correct_winners = total_exact_scores = 0
    total_brier = 0.0
    total_podium_brier = 0.0
    total_podium_hits = total_podium_slots = 0
    tournament_count = 0
    champion_hits = 0

    print("=" * 110)
    print("AUDITORIA DO PREDITOR SUPER 8 DO MYPLACAR — 7 RODADAS / 7 GAMES")
    print(f"Simulações Monte Carlo por torneio e rodada: {n_simulations}")
    print("""Modelo: TrueSkill bayesiano do app (mu=25, sigma=8.333, beta=8.333, tau=0.083),
penalidade 0.15 por diferença entre parceiros, score estimado via chance e distribuição
histórica de placares [4,5,6,7] = [64,39,19,4], classificação oficial do MyPlacar.""")
    print("=" * 110)

    for result in results:
        tournament_count += 1
        champion_hits += int(any(row["champion_correct"] for row in result["rows"]))
        print(f"\n🏆 {result['title']} (ID {result['id']})")
        print(f"   Campeão real: {result['actual_champion']} | Pódio real: {', '.join(result['official_order'][:3])}")
        print("   Rodada | Vencedores | Placar exato | Brier jogo | Pódio previsto | Campeão previsto")
        for row in result["rows"]:
            games = row["matches"]
            winners = sum(item["winner_correct"] for item in games)
            scores = sum(item["score_correct"] for item in games)
            brier = sum(item["brier"] for item in games) / len(games)
            print(
                f"      {row['round']}    |    {winners}/2     |     {scores}/2     |"
                f"   {brier:.4f}  |     {row['podium_hits']}/3       |"
                f" {row['predicted_champion']} {'✓' if row['champion_correct'] else '✗'}"
            )
            total_matches += len(games)
            total_correct_winners += winners
            total_exact_scores += scores
            total_brier += sum(item["brier"] for item in games)
            total_podium_brier += row["podium_brier"]
            total_podium_hits += row["podium_hits"]
            total_podium_slots += 3

        print("   Probabilidade de pódio após a última rodada (motor encerra em 0%/100% conforme classificação final):")
        final_podium = sorted(result["final_order"], key=lambda p: result["final_ranks"][p])[:8]
        for player in final_podium:
            stats = result["final_stats"][player]
            skill = result["final_ratings"][player].mu
            podium_chance = 100.0 if result["final_ranks"][player] <= 3 else 0.0
            print(f"      #{result['final_ranks'][player]:<2} {player:<24} {stats['wins']}V / {stats['games_won']-stats['games_lost']:+d} SG | Skill {skill:.1f} | Pódio {podium_chance:.0f}%")

    print("\n" + "=" * 110)
    if total_matches:
        print(f"ACERTO DO VENCEDOR: {total_correct_winners}/{total_matches} ({total_correct_winners/total_matches:.1%})")
        print(f"PLACAR EXATO: {total_exact_scores}/{total_matches} ({total_exact_scores/total_matches:.1%})")
        print(f"BRIER DE VITÓRIA (menor é melhor): {total_brier/total_matches:.4f}")
        print(f"Brier de chance de pódio por atleta/rodada (menor é melhor): {total_podium_brier/(tournament_count*7):.4f}")
        print(f"Atletas do pódio real dentro do top 3 previsto, em média: {total_podium_hits/total_podium_slots:.1%}")
    print(f"Torneios em que o líder previsto acertou o campeão em pelo menos uma rodada: {champion_hits}/{tournament_count}")
    print(f"Torneios auditados: {tournament_count}")
    if skipped:
        print(f"\nTorneios ignorados: {len(skipped)}")
        for tid, reason in skipped:
            print(f"  - {tid}: {reason}")
    print("=" * 110)


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--data-dir", type=Path, default=Path(__file__).resolve().parent,
                        help="Pasta com os dois CSVs de partidas e classificação (padrão: pasta do script).")
    parser.add_argument("--simulations", type=int, default=DEFAULT_SIMULATIONS,
                        help=f"Simulações por rodada (padrão: {DEFAULT_SIMULATIONS}, igual ao app).")
    parser.add_argument("--csv-out", type=Path, help="Opcional: salva uma linha por torneio/rodada com métricas.")
    args = parser.parse_args()
    if args.simulations < 1:
        parser.error("--simulations precisa ser maior que zero")

    try:
        tournaments, skipped = load_tournaments(args.data_dir)
    except (OSError, KeyError, ValueError) as error:
        print(f"Erro ao carregar dados: {error}", file=sys.stderr)
        return 2

    if not tournaments:
        print("Nenhum torneio elegível encontrado nos CSVs.", file=sys.stderr)
        return 1

    results = [
        audit_tournament(tid, title, matches, official, args.simulations)
        for tid, (matches, official, title) in sorted(tournaments.items())
    ]
    print_report(results, skipped, args.simulations)

    if args.csv_out:
        args.csv_out.parent.mkdir(parents=True, exist_ok=True)
        with args.csv_out.open("w", encoding="utf-8-sig", newline="") as output:
            writer = csv.DictWriter(output, fieldnames=[
                "torneio_id", "torneio", "rodada", "acertos_vencedor", "placares_exatos",
                "brier_vitoria", "acertos_podio_top3", "brier_podio", "campeao_previsto", "campeao_correto",
            ], delimiter=";")
            writer.writeheader()
            for result in results:
                for row in result["rows"]:
                    writer.writerow({
                        "torneio_id": result["id"],
                        "torneio": result["title"],
                        "rodada": row["round"],
                        "acertos_vencedor": sum(item["winner_correct"] for item in row["matches"]),
                        "placares_exatos": sum(item["score_correct"] for item in row["matches"]),
                        "brier_vitoria": f"{sum(item['brier'] for item in row['matches'])/len(row['matches']):.6f}",
                        "acertos_podio_top3": row["podium_hits"],
                        "brier_podio": f"{row['podium_brier']:.6f}",
                        "campeao_previsto": row["predicted_champion"],
                        "campeao_correto": row["champion_correct"],
                    })
        print(f"\nCSV detalhado salvo em: {args.csv_out}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
