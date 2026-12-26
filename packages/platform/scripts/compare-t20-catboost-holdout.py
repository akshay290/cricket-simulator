"""Score frozen v2.1 and CatBoost on the same recorded IPL 2026 clean deliveries."""

import argparse
import csv
import json
import runpy
from pathlib import Path

import numpy as np


EVALUATOR = runpy.run_path(str(Path(__file__).with_name("evaluate-t20-learned-v2.py")))
TRAINER = EVALUATOR["TRAINER"]
OUTCOMES = TRAINER["OUTCOMES"]
HOLDOUT = TRAINER["HOLDOUT"]
CATBOOST = {"catboostIPL": "iplOnly", "catboostCombined": "combined"}


def frozen_predictions(args):
    frozen = EVALUATOR["read_json"](args.v1)
    parameters, = EVALUATOR["load_candidates"](args.v21, True)
    if (frozen["version"] != EVALUATOR["V1"] or tuple(frozen["outcomes"]) != OUTCOMES
            or parameters["baseFingerprint"] != frozen["fingerprint"]):
        raise ValueError("The calibration and its v1 model must use matching frozen fingerprints and outcome order.")
    features = frozen["features"]
    columns, seasons, matches, labels, reference = TRAINER["load_examples"](args.rows, args.reference, features)
    selected = seasons == HOLDOUT
    columns = {key: array[selected] for key, array in columns.items()}
    matches, labels, reference = matches[selected], labels[selected], reference[selected]
    with TRAINER["open_csv"](args.rows) as stream:
        rows = [row for row in csv.DictReader(stream) if int(row["season"]) == HOLDOUT]
    assert [row["matchId"] for row in rows] == matches.tolist()
    assert [OUTCOMES.index(row["outcome"]) for row in rows] == labels.tolist()

    matrix = TRAINER["design_matrix"](columns, features)
    raw = matrix @ np.array(frozen["coefficients"]).T
    bound = frozen["maxLogAdjustment"]
    adjustment = EVALUATOR["log_adjustment"](parameters, np.clip(raw, -bound, bound), columns["wickets"], columns["inningsIndex"])
    return rows, matches, labels, reference, adjustment, parameters["fingerprint"]


def read_runtime_rules(path, rows):
    with TRAINER["open_csv"](path) as stream:
        source = list(csv.DictReader(stream))
    if [row["rowId"] for row in source] != [row["rowId"] for row in rows]:
        raise ValueError("Runtime rule probabilities must match the held-out delivery IDs in order.")
    probabilities = np.array([[float(row[f"p{outcome}"]) for outcome in OUTCOMES] for row in source])
    if (not np.isfinite(probabilities).all() or np.any(probabilities <= 0)
            or not np.allclose(probabilities.sum(axis=1), 1, rtol=0, atol=1e-6)):
        raise ValueError("The runtime rule probabilities are invalid.")
    return probabilities / probabilities.sum(axis=1, keepdims=True)


def read_catboost(path, rows, candidate_prefixes=CATBOOST):
    with TRAINER["open_csv"](path) as stream:
        predictions = {}
        for row in csv.DictReader(stream):
            if row["cohort"] == "IPL" and int(row["season"]) == HOLDOUT:
                key = row["row_id"]
                if key in predictions:
                    raise ValueError(f"Duplicate CatBoost prediction for {key}.")
                predictions[key] = row

    expected = {row["rowId"] for row in rows}
    missing, extra = expected - predictions.keys(), predictions.keys() - expected
    if missing or extra:
        raise ValueError(f"Holdout row mismatch: {len(missing)} missing {sorted(missing)[:5]}, "
                         f"{len(extra)} extra {sorted(extra)[:5]}.")
    if any(predictions[row["rowId"]]["outcome"] != row["outcome"] for row in rows):
        raise ValueError("Observed labels differ between the CatBoost and frozen v2.1 holdout rows.")
    result = {}
    for model, name in candidate_prefixes.items():
        probabilities = np.array([[float(predictions[row["rowId"]][f"{name}_{outcome}"]) for outcome in OUTCOMES]
                                  for row in rows])
        if (not np.isfinite(probabilities).all() or np.any(probabilities <= 0)
                or not np.allclose(probabilities.sum(axis=1), 1, rtol=0, atol=1e-6)):
            raise ValueError(f"Invalid probabilities for {model}.")
        result[model] = probabilities / probabilities.sum(axis=1, keepdims=True)
    return result


def summarize_group(rows, labels, models, mask):
    selected = labels[mask]
    return {
        "balls": len(selected),
        "matches": len({row["matchId"] for row, keep in zip(rows, mask, strict=True) if keep}),
        "observedPct": {outcome: float(100 * np.mean(selected == i)) for i, outcome in enumerate(OUTCOMES)},
        "models": {model: TRAINER["score"](probabilities[mask], selected) for model, probabilities in models.items()},
    }


def hybrid_proxy(probabilities, reference, rows):
    adjusted = probabilities.copy()
    required = np.array([int(row["target"]) - int(row["runs"]) if row["target"] else 4 for row in rows])
    for runs in (1, 2, 3):
        adjusted[required < runs, OUTCOMES.index(str(runs))] = 0
    adjusted /= adjusted.sum(axis=1, keepdims=True)
    return .5 * (adjusted + reference)


def reliability(probabilities, labels):
    bins = np.array((0, .01, .03, .05, .075, .10, .15, .20, .30, .50, .75, 1.0))
    result = {}
    for outcome in ("0", "4", "6", "W"):
        index = OUTCOMES.index(outcome)
        predicted = probabilities[:, index]
        observed = labels == index
        selected_bin = np.minimum(np.searchsorted(bins, predicted, side="right") - 1, len(bins) - 2)
        rows = []
        for level, (low, high) in enumerate(zip(bins[:-1], bins[1:])):
            sample = selected_bin == level
            if np.any(sample):
                rows.append({"fromProbability": float(low), "toProbability": float(high), "balls": int(sample.sum()),
                             "predictedPct": float(100 * predicted[sample].mean()),
                             "observedPct": float(100 * observed[sample].mean())})
        result[outcome] = rows
    return result


def run(args):
    rows, matches, labels, reference, adjustments, fingerprint = frozen_predictions(args)
    models = {"v21": EVALUATOR["reweight"](reference, adjustments)}
    rule_prior = read_runtime_rules(args.runtime_rules, rows) if args.runtime_rules else reference
    if args.runtime_rules:
        models["v21Runtime"] = EVALUATOR["reweight"](rule_prior, adjustments)
    if args.predictions:
        candidates = read_catboost(args.predictions, rows)
        models.update(candidates)
        models.update({name + "RulesProxy": hybrid_proxy(probabilities, rule_prior, rows)
                       for name, probabilities in candidates.items()})

    rule_scope = "frozen v2.1 engine rules before the residual" if args.runtime_rules else "cached situation-v2 rules"
    report = {
        "year": HOLDOUT,
        "scope": "2026 IPL historical backtest of ordinary legal deliveries, with shared delivery IDs and labels.",
        "rulesProxy": "Half CatBoost with the game's cap on completed running runs in a chase, and half " + rule_scope
                      + " using balanced reference XIs. The full Tier 4 trials use actual in-game attributes and pitches.",
        "baselineFingerprint": fingerprint,
        "referenceSha256": TRAINER["digest_file"](args.reference),
        "runtimeRulesSha256": TRAINER["digest_file"](args.runtime_rules) if args.runtime_rules else None,
        "all": summarize_group(rows, labels, models, np.ones(len(rows), dtype=bool)),
        "bands": {},
        "reliability": {name: reliability(prediction, labels) for name, prediction in models.items()},
    }
    for innings in (0, 1):
        for phase in ("powerplay", "middle", "death"):
            mask = np.array([int(row["inningsIndex"]) == innings and row["phase"] == phase for row in rows])
            report["bands"][f"{innings + 1}.{phase}"] = summarize_group(rows, labels, models, mask)
    for baseline, key in (("v21", "pairedAgainstV21"), ("v21Runtime", "pairedAgainstRuntimeV21")):
        if baseline not in models:
            continue
        report[key] = {}
        for name, prediction in models.items():
            if name not in CATBOOST and not name.endswith("RulesProxy"):
                continue
            report[key][name] = {}
            for metric, score in (("logLoss", TRAINER["loss_per_ball"]), ("brier", EVALUATOR["brier_per_ball"])):
                difference = score(prediction, labels) - score(models[baseline], labels)
                report[key][name][metric] = {"difference": float(difference.mean()),
                    "matchBootstrap95Pct": TRAINER["match_bootstrap"](matches, difference)}
    args.output.write_text(json.dumps(report, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(json.dumps(report["all"], ensure_ascii=False))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    for name in ("rows", "reference", "v1", "v21", "output"):
        parser.add_argument(name, type=Path)
    parser.add_argument("--predictions", type=Path, help="CatBoost held-out probabilities keyed by raw delivery ID.")
    parser.add_argument("--runtime-rules", type=Path, help="Optional held-out odds of the offline frozen v2.1 rules before its residual.")
    run(parser.parse_args())


if __name__ == "__main__":
    main()
