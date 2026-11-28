#!/usr/bin/env python3
"""Busca parâmetros do preditor MyPlacar com validação por torneio.

Para cada torneio, escolhe os parâmetros usando somente os outros torneios e
mede o resultado naquele torneio deixado de fora. Assim, o torneio avaliado
nunca participa da escolha dos parâmetros. Requer ao lado deste arquivo
`auditar_modelo_myplacar.py` e os dois CSVs usados por ele.
"""

from __future__ import annotations

import argparse
import csv
import itertools
import math
import sys
from collections import Counter
from pathlib import Path

import auditar_modelo_myplacar as motor


CURRENT = {
    "sigma": 8.333,
    "beta": 8.333,
    "tau": 0.083,
    "penalty": 0.15,
}


def parameter_grid():
    # Valores cobrem opções mais conservadoras e mais responsivas ao curto
    # formato de sete rodadas. A grade contém o conjunto atual como referência.
    for sigma, beta, tau, penalty in itertools.product(
        (5.0, 6.5, 8.333, 10.0),
        (5.0, 6.5, 8.333, 10.0, 12.0),
        (0.0, 0.083, 0.20),
        (0.0, 0.075, 0.15, 0.25, 0.35),
    ):
        yield {"sigma": sigma, "beta": beta, "tau": tau, "penalty": penalty}


def set_parameters(config: dict) -> None:
    motor.INITIAL_SIGMA = config["sigma"]
    motor.BETA = config["beta"]
    motor.TAU = config["tau"]
    motor.WEAK_PARTNER_PENALTY = config["penalty"]


def tournament_predictions(tournament: tuple, config: dict) -> list[dict]:
    matches, official, _title = tournament
    set_parameters(config)
    players = [item["player"] for item in official]
    ratings = {player: motor.Rating(motor.INITIAL_MU, config["sigma"]) for player in players}
    result = []

    for round_number in range(1, 8):
        round_matches = [m for m in matches if m["_round"] == round_number]
        # Ambos jogos são previstos com a mesma fotografia dos ratings, antes
        # de qualquer resultado desta rodada ser aplicado.
        for match in round_matches:
            probability = motor.win_probability(match["_players1"], match["_players2"], ratings)
            actual_winner = 1 if match["_g1"] > match["_g2"] else 2
            estimated_score = motor.estimate_score(probability)
            result.append({
                "tournament_id": match["torneio_id"],
                "round": round_number,
                "probability": probability,
                "actual_winner": actual_winner,
                "winner_correct": (1 if probability >= 0.5 else 2) == actual_winner,
                "brier": (probability - (1.0 if actual_winner == 1 else 0.0)) ** 2,
                "log_loss": -math.log(max(1e-12, probability if actual_winner == 1 else 1.0 - probability)),
                "score_correct": estimated_score == (match["_g1"], match["_g2"]),
            })

        # Encerra a rodada com placares reais e uma atualização de skill por jogo,
        # igual ao preditor do app. Dados hipotéticos não entram neste histórico.
        for match in round_matches:
            winner = 1 if match["_g1"] > match["_g2"] else 2
            motor.update_ratings(match["_players1"], match["_players2"], winner, ratings)
    return result


def summarize(rows: list[dict]) -> dict[str, float]:
    count = len(rows)
    return {
        "matches": count,
        "accuracy": sum(row["winner_correct"] for row in rows) / count,
        "brier": sum(row["brier"] for row in rows) / count,
        "log_loss": sum(row["log_loss"] for row in rows) / count,
        "exact_score": sum(row["score_correct"] for row in rows) / count,
    }


def config_key(config: dict) -> tuple[float, float, float, float]:
    return config["sigma"], config["beta"], config["tau"], config["penalty"]


def distance_from_current(config: dict) -> float:
    return sum(abs(config[key] - CURRENT[key]) / max(CURRENT[key], 0.05) for key in CURRENT)


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--data-dir", type=Path, default=Path(__file__).resolve().parent,
                        help="Pasta dos CSVs (padrão: pasta deste script).")
    parser.add_argument("--csv-out", type=Path,
                        help="Opcional: salva os resultados de cada torneio deixado de fora.")
    args = parser.parse_args()

    try:
        tournaments, skipped = motor.load_tournaments(args.data_dir)
    except (OSError, KeyError, ValueError) as error:
        print(f"Erro ao carregar dados: {error}", file=sys.stderr)
        return 2

    if len(tournaments) < 3:
        print(f"São necessários pelo menos 3 torneios válidos; encontrados: {len(tournaments)}.", file=sys.stderr)
        return 1

    ids = sorted(tournaments)
    configs = list(parameter_grid())
    current_config = dict(CURRENT)
    config_predictions: dict[tuple, dict[str, list[dict]]] = {}

    # Pré-calcula cada torneio/configuração uma única vez. A seleção por fold
    # continua usando somente os resultados dos torneios de treinamento.
    for index, config in enumerate(configs, start=1):
        predictions_by_tournament = {}
        for tid in ids:
            predictions_by_tournament[tid] = tournament_predictions(tournaments[tid], config)
        config_predictions[config_key(config)] = predictions_by_tournament
        if index % 30 == 0 or index == len(configs):
            print(f"Combinações processadas: {index}/{len(configs)}")

    # Guarda as previsões do modelo atual para cada fold e garante que a
    # configuração vigente esteja comparável à mesma validação externa.
    current_key = config_key(current_config)
    if current_key not in config_predictions:
        config_predictions[current_key] = {
            tid: tournament_predictions(tournaments[tid], current_config) for tid in ids
        }

    folds = []
    for held_out in ids:
        train_ids = [tid for tid in ids if tid != held_out]
        selection = []
        for config in configs:
            predictions = [
                row
                for tid in train_ids
                for row in config_predictions[config_key(config)][tid]
            ]
            score = summarize(predictions)
            selection.append((score["brier"], distance_from_current(config), config))
        _inner_brier, _distance, selected_config = min(selection, key=lambda item: (item[0], item[1]))

        tuned_rows = config_predictions[config_key(selected_config)][held_out]
        current_rows = config_predictions[current_key][held_out]
        folds.append({
            "tournament_id": held_out,
            "config": selected_config,
            "tuned": summarize(tuned_rows),
            "current": summarize(current_rows),
        })

    tuned_aggregate = summarize([
        row for fold in folds for row in config_predictions[config_key(fold["config"])][fold["tournament_id"]]
    ])
    current_aggregate = summarize([
        row for fold in folds for row in config_predictions[current_key][fold["tournament_id"]]
    ])

    chosen = Counter(config_key(fold["config"]) for fold in folds)
    config_by_key = {config_key(config): config for config in configs}
    common_configs = chosen.most_common(5)

    print("\n" + "=" * 105)
    print("CALIBRAÇÃO DO PREDITOR MYPLACAR — VALIDAÇÃO DEIXANDO 1 TORNEIO DE FORA")
    print(f"Torneios válidos: {len(ids)} | combinações: {len(configs)} | jogos avaliados fora da amostra: {len(ids)*14}")
    print("Critério para escolher parâmetros: menor Brier médio nos torneios de treinamento.")
    print("Métricas finais agregadas somente nos torneios deixados de fora em cada fold.")
    print("=" * 105)
    print(f"{'Modelo OOF':<27} | {'Acerto vencedor':>15} | {'Brier ↓':>10} | {'Log-loss ↓':>11} | {'Placar exato':>13}")
    print("-" * 105)
    print(f"{'Parâmetros atuais':<27} | {current_aggregate['accuracy']:>14.1%} | {current_aggregate['brier']:>10.4f} | {current_aggregate['log_loss']:>11.4f} | {current_aggregate['exact_score']:>12.1%}")
    print(f"{'Seleção aninhada por fold':<27} | {tuned_aggregate['accuracy']:>14.1%} | {tuned_aggregate['brier']:>10.4f} | {tuned_aggregate['log_loss']:>11.4f} | {tuned_aggregate['exact_score']:>12.1%}")

    print("\nParâmetros selecionados usando os outros torneios:")
    print("Torneio deixado fora | sigma inicial | beta | tau | penalidade parceiro | Brier atual -> escolhido")
    for fold in folds:
        config = fold["config"]
        print(
            f"{fold['tournament_id']:<20} | {config['sigma']:>12.3f} | {config['beta']:>4.3f} |"
            f" {config['tau']:>4.3f} | {config['penalty']:>19.3f} |"
            f" {fold['current']['brier']:.4f} -> {fold['tuned']['brier']:.4f}"
        )

    print("\nCombinações que mais se repetiram entre os folds:")
    for key, count in common_configs:
        config = config_by_key[key]
        print(
            f"  escolhida em {count}/{len(folds)} folds: sigma={config['sigma']:.3f}, "
            f"beta={config['beta']:.3f}, tau={config['tau']:.3f}, "
            f"penalidade={config['penalty']:.3f}"
        )
    print("\nReferências: Brier neutro = 0.2500; menor Brier e log-loss são melhores.")
    print("A configuração escolhida por fold é exploratória; 9 torneios ainda são poucos para fixar valores de produção.")
    if skipped:
        print(f"Torneios ignorados por não atenderem ao formato: {len(skipped)}")
        for tid, reason in skipped:
            print(f"  - {tid}: {reason}")

    if args.csv_out:
        args.csv_out.parent.mkdir(parents=True, exist_ok=True)
        with args.csv_out.open("w", encoding="utf-8-sig", newline="") as output:
            fields = ["torneio_id", "sigma", "beta", "tau", "penalidade_parceiro",
                      "brier_atual", "brier_escolhido", "acerto_atual", "acerto_escolhido"]
            writer = csv.DictWriter(output, fieldnames=fields, delimiter=";")
            writer.writeheader()
            for fold in folds:
                config = fold["config"]
                writer.writerow({
                    "torneio_id": fold["tournament_id"],
                    "sigma": config["sigma"], "beta": config["beta"], "tau": config["tau"],
                    "penalidade_parceiro": config["penalty"],
                    "brier_atual": f"{fold['current']['brier']:.6f}",
                    "brier_escolhido": f"{fold['tuned']['brier']:.6f}",
                    "acerto_atual": f"{fold['current']['accuracy']:.6f}",
                    "acerto_escolhido": f"{fold['tuned']['accuracy']:.6f}",
                })
        print(f"\nCSV de validação salvo em: {args.csv_out}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
