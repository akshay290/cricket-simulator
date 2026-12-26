#!/usr/bin/env python3
"""Fit two chronological CatBoost T20 models on unscaled ordinary legal deliveries.

Dependencies: CatBoost and NumPy. The SQLite database is opened read-only. All
artifacts go to the requested output folder and are for offline evaluation.
"""

import argparse
import csv
from contextlib import closing
from hashlib import file_digest
import json
from pathlib import Path
import sqlite3

import catboost
import numpy as np


OUTCOMES = ("0", "1", "2", "3", "4", "6", "W")
RUN_VALUES = np.array((0, 1, 2, 3, 4, 6, 0))
FEATURES = (
    "balls", "wickets", "inningsIndex", "strikerBalls", "nonStrikerBalls",
    "partnershipBalls", "recentWickets6", "recentWickets12", "runsNeeded",
    "requiredRate", "scoringRate", "partnershipRate", "overFinalBall",
    "ballsSinceWicket", "isIpl", "season",
)
STATE_FIELDS = (
    "row_id", "cohort", "season", "outcome", "balls", "runs", "wickets", "inningsIndex",
    "target", "strikerBalls", "nonStrikerBalls", "partnershipBalls", "partnershipRuns",
    "ballsSinceWicket", "recentWickets6", "recentWickets12",
)
CALIBRATION = 2025
HOLDOUT = 2026
SEED = 19823
DELIVERIES_SQL = """
WITH dismissal_summary AS (
    SELECT delivery_id, COUNT(*) AS dismissals,
      MAX(dismissal_kind IN ('caught', 'caught and bowled', 'bowled', 'lbw', 'stumped')) AS clean_wicket
    FROM dismissals GROUP BY delivery_id
)
SELECT d.match_id, d.cohort, d.match_year, d.innings_no - 1, d.delivery_no,
       d.balls_before, d.runs_before, d.wickets_before,
       CASE WHEN d.innings_no = 2 THEN d.target_runs END,
       d.batter_balls_before, d.non_striker_balls_before, d.partnership_balls_before,
       d.partnership_runs_before, d.balls_since_wicket, d.recent_wickets_6, d.recent_wickets_12,
       CASE WHEN w.clean_wicket = 1 THEN 'W' ELSE CAST(d.bat_runs AS TEXT) END
FROM v_delivery_situations AS d
LEFT JOIN dismissal_summary AS w ON w.delivery_id = d.id
WHERE d.cohort IN ('IPL', 'MT20I') AND d.comparable_20 = 1
  AND d.is_super_over = 0 AND d.innings_no IN (1, 2)
  AND d.match_year BETWEEN 2015 AND 2026
  AND d.legal = 1 AND d.free_hit = 0 AND d.extras_runs = 0
  AND d.wides = 0 AND d.no_balls = 0 AND d.byes = 0 AND d.leg_byes = 0 AND d.penalty_runs = 0
  AND d.total_runs = d.bat_runs AND d.balls_before < 120 AND d.wickets_before < 10
  AND (d.innings_no = 1 OR d.target_runs > d.runs_before)
  AND (
      (w.dismissals IS NULL AND (d.bat_runs IN (0, 1, 2, 3) OR d.boundary = 1))
      OR (w.dismissals = 1 AND w.clean_wicket = 1 AND d.total_runs = 0)
  )
ORDER BY d.match_date, d.match_id, d.innings_no, d.delivery_no
"""


def features(row):
    _, cohort, year, innings, _, balls, runs, wickets, target, striker, partner, pair_balls, pair_runs, age, lost6, lost12, _ = row
    needed = 0 if target is None else target - runs
    return (
        balls, wickets, innings, striker, partner, pair_balls, lost6, lost12,
        needed, needed / (120 - balls), (runs + 18) / (balls + 12),
        (pair_runs + 9) / (pair_balls + 6), int(balls % 6 == 5),
        120 if age is None else age, int(cohort == "IPL"), year,
    )


def row_metadata(row):
    match_id, cohort, year, innings, delivery, *state, outcome = row
    return (f"{match_id}:{innings}:{delivery}", cohort, year, outcome, *state[:3], innings, *state[3:])


def load_data(path):
    rows, labels, match_ids, holdout = [], [], [], []
    with closing(sqlite3.connect(path.resolve().as_uri() + "?mode=ro", uri=True)) as db:
        for row in db.execute(DELIVERIES_SQL):
            rows.append(features(row))
            labels.append(OUTCOMES.index(row[-1]))
            match_ids.append(int(row[0]))
            if row[2] == HOLDOUT:
                holdout.append(row_metadata(row))
    matrix = np.asarray(rows, dtype=np.float32)
    labels = np.asarray(labels, dtype=np.int32)
    return matrix, labels, np.asarray(match_ids), holdout


def softmax(logits, temperature=1):
    shifted = logits / temperature
    shifted -= shifted.max(axis=1, keepdims=True)
    values = np.exp(shifted)
    return values / values.sum(axis=1, keepdims=True)


def scores(probabilities, labels):
    realized = probabilities[np.arange(len(labels)), labels]
    rates = probabilities.mean(axis=0)
    observed = np.bincount(labels, minlength=len(OUTCOMES)) / len(labels)
    return {
        "n": len(labels),
        "logLoss": float(-np.log(realized).mean()),
        "brier": float((1 - 2 * realized + np.square(probabilities).sum(axis=1)).mean()),
        "runsPerSixPredicted": float(6 * rates @ RUN_VALUES),
        "runsPerSixObserved": float(6 * observed @ RUN_VALUES),
        "predictedRates": dict(zip(OUTCOMES, rates.tolist(), strict=True)),
        "observedRates": dict(zip(OUTCOMES, observed.tolist(), strict=True)),
    }


def pool_weights(features, combined):
    if not combined:
        return None
    ipl = features[:, FEATURES.index("isIpl")] == 1
    # Set total training mass equal for the two cohorts while retaining every row.
    return np.where(ipl, len(ipl) / (2 * ipl.sum()), len(ipl) / (2 * (~ipl).sum()))


def pool(matrix, labels, combined=False):
    return catboost.Pool(matrix, labels, feature_names=FEATURES, weight=pool_weights(matrix, combined))


def fit_candidate(name, matrix, labels, train, fit, validation, holdout, args):
    combined = name == "ipl-plus-mt20i"
    config = {
        "loss_function": "MultiClass",
        "eval_metric": "MultiClass",
        "depth": args.depth,
        "learning_rate": .11,
        "l2_leaf_reg": 8,
        "border_count": 48,
        "random_seed": SEED,
        "thread_count": args.threads,
        "allow_writing_files": False,
        "verbose": False,
    }
    validation_train = catboost.CatBoostClassifier(iterations=args.iterations, **config)
    validation_train.fit(pool(matrix[train], labels[train], combined),
                         eval_set=pool(matrix[validation], labels[validation]),
                         use_best_model=True, early_stopping_rounds=25)
    selected = validation_train.tree_count_
    validation_logits = validation_train.predict(matrix[validation], prediction_type="RawFormulaVal")
    temperature = min((.85, .90, .95, 1, 1.05, 1.10, 1.15, 1.20, 1.25),
                      key=lambda t: scores(softmax(validation_logits, t), labels[validation])["logLoss"])
    print(f"{name}: selected {selected} trees and temperature {temperature:g} on 2025 IPL; refitting through 2025",
          flush=True)
    model = catboost.CatBoostClassifier(iterations=selected, **config)
    model.fit(pool(matrix[fit], labels[fit], combined))
    if not np.array_equal(model.classes_, np.arange(len(OUTCOMES))):
        raise ValueError("Unexpected CatBoost class order")
    model_path = args.output / (name + ".json")
    model.save_model(model_path, format="json")
    raw = model.predict(matrix[holdout], prediction_type="RawFormulaVal")
    probabilities = softmax(raw, temperature)
    report = {
        "file": model_path.name,
        "sha256": sha256(model_path),
        "trees": selected,
        "depth": args.depth,
        "temperature": temperature,
        "weighting": "Equal IPL and men's T20I total row weight" if combined else "Uniform weight per delivery",
        "fitByCohort": counts(matrix[fit]),
        "calibration2025Ipl": scores(softmax(validation_logits, temperature), labels[validation]),
        "unscaled2025Ipl": scores(softmax(validation_logits), labels[validation]),
    }
    return probabilities, report


def counts(matrix):
    ipl = int((matrix[:, FEATURES.index("isIpl")] == 1).sum())
    return {"IPL": ipl, "MT20I": len(matrix) - ipl}


def sha256(path):
    with path.open("rb") as stream:
        return file_digest(stream, "sha256").hexdigest()


def run(args):
    args.output.mkdir(parents=True, exist_ok=True)
    matrix, labels, matches, holdout_states = load_data(args.database)
    ipl = matrix[:, FEATURES.index("isIpl")] == 1
    year = matrix[:, FEATURES.index("season")]
    calibration = (year == CALIBRATION) & ipl
    held_out = year == HOLDOUT
    if held_out.sum() != len(holdout_states) or any(not mask.any() for mask in (ipl, calibration, held_out)):
        raise ValueError("Missing required chronological cohorts")
    if np.intersect1d(matches[held_out], matches[year < HOLDOUT]).size:
        raise ValueError("Holdout match leaked into training")
    with (args.output / "heldout-states.csv").open("w", newline="", encoding="utf-8") as stream:
        writer = csv.writer(stream)
        writer.writerow(STATE_FIELDS)
        writer.writerows(holdout_states)
    print(f"Loaded {len(matrix):,} rows, including {int((ipl & held_out).sum()):,} 2026 IPL balls", flush=True)

    artifact = {
        "catboostVersion": catboost.__version__,
        "seed": SEED,
        "features": list(FEATURES),
        "outcomes": list(OUTCOMES),
        "selectThrough": CALIBRATION - 1,
        "calibrateOn": CALIBRATION,
        "fitThrough": CALIBRATION,
        "historicalBacktest": HOLDOUT,
        "tier4Inputs": {"isIpl": 1, "season": CALIBRATION},
        "predictions": "Ordinary legal delivery classes only. Raw unscaled integer runs.",
        "sourceDatabaseSha256": sha256(args.database),
        "models": {},
    }
    holdout_labels = labels[held_out]
    masks = {"IPL": ipl[held_out], "MT20I": ~ipl[held_out]}
    predictions = []
    for name, cohort in (("ipl-only", ipl), ("ipl-plus-mt20i", np.ones(len(matrix), dtype=bool))):
        probs, info = fit_candidate(name, matrix, labels, (year < CALIBRATION) & cohort,
                                    (year <= CALIBRATION) & cohort, calibration, held_out, args)
        info["backtest2026"] = {
            key: {**scores(probs[mask], holdout_labels[mask]), "matches": len(set(matches[held_out][mask]))}
            for key, mask in masks.items()
        }
        print(f"{name}: 2026 IPL log loss {info['backtest2026']['IPL']['logLoss']:.6f}", flush=True)
        artifact["models"][name] = info
        predictions.append(probs)

    with (args.output / "heldout-predictions.csv").open("w", newline="", encoding="utf-8") as stream:
        writer = csv.writer(stream)
        writer.writerow(("row_id", "cohort", "season", "outcome",
                         *("iplOnly_" + name for name in OUTCOMES), *("combined_" + name for name in OUTCOMES)))
        writer.writerows((*state[:4], *first.tolist(), *second.tolist())
                         for state, first, second in zip(holdout_states, *predictions, strict=True))
    (args.output / "training-report.json").write_text(json.dumps(artifact, indent=2) + "\n", encoding="utf-8")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("database", type=Path)
    parser.add_argument("output", type=Path)
    parser.add_argument("--iterations", type=int, default=240)
    parser.add_argument("--depth", type=int, default=5)
    parser.add_argument("--threads", type=int, default=4)
    run(parser.parse_args())
