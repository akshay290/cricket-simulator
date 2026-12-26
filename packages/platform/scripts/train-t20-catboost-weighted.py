#!/usr/bin/env python3
"""Compare time-weighted T20 CatBoost candidates on a common modern IPL holdout.

Requires CatBoost and NumPy. Reads SQLite without writing to it. Saves only
offline artifacts to the given output folder.
"""

import argparse
from contextlib import closing
import csv
from datetime import date
import json
from pathlib import Path
import runpy
import sqlite3

import catboost
import numpy as np


BASE = runpy.run_path(str(Path(__file__).with_name("train-t20-catboost.py")))
CUTOFF = date(2026, 4, 27)
SHARES = (0, 10, 20)
ERA_WEIGHTS = {"2015-2019": .20, "2020-2022": .45, "2023-2026": 1.0}


def load_rows(database):
    fit, fit_labels, test, test_labels, holdout_states = [], [], [], [], []
    train_dates, holdout_dates = {}, {}
    match_counts = {"IPL": set(), "MT20I": set()}
    with closing(sqlite3.connect(database.resolve().as_uri() + "?mode=ro", uri=True)) as db:
        dates = dict(db.execute("SELECT id, match_date FROM matches"))
        for row in db.execute(BASE["DELIVERIES_SQL"]):
            match_id, cohort, year = row[:3]
            day = dates[match_id]
            label = BASE["OUTCOMES"].index(row[-1])
            if day < CUTOFF.isoformat():
                fit.append(BASE["features"](row))
                fit_labels.append(label)
                train_dates[match_id] = day
                match_counts[cohort].add(match_id)
            elif cohort == "IPL" and year == CUTOFF.year:
                test.append(BASE["features"](row))
                test_labels.append(label)
                holdout_states.append(BASE["row_metadata"](row))
                holdout_dates[match_id] = day
    if not fit or not test or train_dates.keys() & holdout_dates.keys():
        raise ValueError("Training and test sets must contain separate whole matches")
    if max(train_dates.values()) >= min(holdout_dates.values()) or len(holdout_dates) != 35:
        raise ValueError("Expected the fixed late-season IPL holdout")
    return (
        np.asarray(fit, dtype=np.float32), np.asarray(fit_labels, dtype=np.int32),
        np.asarray(test, dtype=np.float32), np.asarray(test_labels, dtype=np.int32),
        holdout_states, holdout_dates, train_dates, match_counts,
    )


def fit_weights(matrix, share):
    is_ipl = matrix[:, BASE["FEATURES"].index("isIpl")] == 1
    year = matrix[:, BASE["FEATURES"].index("season")]
    weights = np.select((year <= 2019, year <= 2022), tuple(ERA_WEIGHTS.values())[:2], default=1.0)
    selected = is_ipl if share == 0 else np.ones(len(matrix), dtype=bool)
    if share:
        ipl_mass = weights[is_ipl].sum()
        weights[~is_ipl] *= (share / (100 - share)) * ipl_mass / weights[~is_ipl].sum()
    weights = weights[selected]
    ipl = is_ipl[selected]
    actual_share = weights[~ipl].sum() / weights.sum()
    if not np.isclose(actual_share, share / 100, rtol=1e-12, atol=1e-12):
        raise ValueError("The international training share must be set by weight, not row count")
    return selected, weights


def write_json(path, payload):
    temporary = path.with_suffix(".partial.json")
    temporary.write_text(json.dumps(payload, indent=2) + "\n", encoding="utf-8")
    temporary.replace(path)


def run(args):
    args.output.mkdir(parents=True, exist_ok=True)
    fit, fit_labels, test, test_labels, states, test_dates, train_dates, match_counts = load_rows(args.database)
    with (args.output / "heldout-states.csv").open("w", newline="", encoding="utf-8") as stream:
        writer = csv.writer(stream)
        writer.writerow(BASE["STATE_FIELDS"])
        writer.writerows(states)
    report = {
        "catboostVersion": catboost.__version__,
        "features": list(BASE["FEATURES"]),
        "outcomes": list(BASE["OUTCOMES"]),
        "sourceDatabaseSha256": BASE["sha256"](args.database),
        "config": {"depth": 5, "trees": args.iterations, "temperature": 1, "seed": BASE["SEED"]},
        "weights": {"recencyBothCohorts": ERA_WEIGHTS, "mensT20iPercentOfTotal": list(SHARES)},
        "trainingDates": {"first": min(train_dates.values()), "last": max(train_dates.values()), "exclusiveEnd": CUTOFF.isoformat()},
        "holdout": {
            "startDate": min(test_dates.values()), "endDate": max(test_dates.values()),
            "matches": len(test_dates), "cleanBalls": len(states), "matchIds": list(test_dates),
        },
        "tier4Inputs": {"isIpl": 1, "season": CUTOFF.year},
        "trainingOutcome": "Ordinary legal deliveries with unchanged, integer-valued scoring outcomes.",
        "models": {},
    }
    print(f"Loaded {len(fit):,} eligible training rows before {CUTOFF} and {len(test):,} clean held-out IPL balls", flush=True)
    predictions = []
    for share in SHARES:
        name = "share" + str(share)
        selected, weights = fit_weights(fit, share)
        matrix = fit[selected]
        model = catboost.CatBoostClassifier(
            loss_function="MultiClass", depth=5, iterations=args.iterations, learning_rate=.11,
            l2_leaf_reg=8, border_count=48, random_seed=BASE["SEED"], thread_count=args.threads,
            allow_writing_files=False, verbose=False,
        )
        print(f"Fitting {name} with {len(matrix):,} clean deliveries", flush=True)
        model.fit(catboost.Pool(matrix, fit_labels[selected], feature_names=BASE["FEATURES"], weight=weights))
        if not np.array_equal(model.classes_, np.arange(len(BASE["OUTCOMES"]))):
            raise ValueError("Unexpected CatBoost class order")
        model_path = args.output / (name + ".json")
        temporary = model_path.with_suffix(".partial.json")
        model.save_model(temporary, format="json")
        temporary.replace(model_path)
        probabilities = BASE["softmax"](model.predict(test, prediction_type="RawFormulaVal"))
        is_ipl = matrix[:, BASE["FEATURES"].index("isIpl")] == 1
        info = {
            "file": model_path.name, "sha256": BASE["sha256"](model_path),
            "trees": model.tree_count_, "depth": 5, "temperature": 1,
            "fitByCohort": BASE["counts"](matrix),
            "fitMatchesByCohort": {cohort: len(matches) if cohort == "IPL" or share else 0 for cohort, matches in match_counts.items()},
            "weightMassByCohort": {"IPL": float(weights[is_ipl].sum()), "MT20I": float(weights[~is_ipl].sum())},
            "fitMensPercentOfWeight": 100 * float(weights[~is_ipl].sum() / weights.sum()),
            "holdout": BASE["scores"](probabilities, test_labels),
        }
        report["models"][name] = info
        predictions.append(probabilities)
        write_json(args.output / (name + "-metadata.json"), info)
        print(f"{name} held-out log loss: {info['holdout']['logLoss']:.6f}", flush=True)
    with (args.output / "heldout-predictions.csv").open("w", newline="", encoding="utf-8") as stream:
        writer = csv.writer(stream)
        writer.writerow(("row_id", "cohort", "season", "outcome", *(
            f"share{share}_{label}" for share in SHARES for label in BASE["OUTCOMES"]
        )))
        writer.writerows((*state[:4], *(p for vector in vectors for p in vector))
                         for state, *vectors in zip(states, *predictions, strict=True))
    write_json(args.output / "fit-report.json", report)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("database", type=Path)
    parser.add_argument("output", type=Path)
    parser.add_argument("--iterations", type=int, default=150)
    parser.add_argument("--threads", type=int, default=6)
    run(parser.parse_args())
