"""Score weighted CatBoost on a date-disjoint modern IPL holdout against frozen v2.1."""

import argparse
import json
from contextlib import closing
from datetime import date
from pathlib import Path
import runpy
import sqlite3

import numpy as np


BASE = runpy.run_path(str(Path(__file__).with_name("compare-t20-catboost-holdout.py")))
TRAINER = BASE["TRAINER"]
EVALUATOR = BASE["EVALUATOR"]
HOLDOUT_YEAR = BASE["HOLDOUT"]
CANDIDATES = {name: name for name in ("share0", "share10", "share20")}


def modern_match_dates(database):
    with closing(sqlite3.connect(database.resolve().as_uri() + "?mode=ro", uri=True)) as connection:
        return dict(connection.execute("""
            SELECT id, match_date FROM matches
            WHERE cohort = 'IPL' AND match_year = ? AND comparable_20 = 1
        """, (HOLDOUT_YEAR,)))


def paired_scores(baseline, candidate, labels, match_ids):
    result = {}
    for name, score in (("logLoss", TRAINER["loss_per_ball"]), ("brier", EVALUATOR["brier_per_ball"])):
        delta = score(candidate, labels) - score(baseline, labels)
        result[name] = {"difference": float(delta.mean()),
                        "matchBootstrap95Pct": TRAINER["match_bootstrap"](match_ids, delta)}
    return result


def verify_fit_manifest(path, selected, cutoff, dates, ball_count):
    manifest = EVALUATOR["read_json"](path)
    holdout = manifest["holdout"]
    stated_ids = {str(match) for match in holdout["matchIds"]}
    if stated_ids != selected or holdout["matches"] != len(selected) or holdout["cleanBalls"] != ball_count:
        raise ValueError("The fit manifest's evaluation sample differs from the independent comparable-match split.")
    if holdout["startDate"] != cutoff or holdout["endDate"] != max(dates[match] for match in selected):
        raise ValueError("The fit manifest's holdout dates differ from the independent split.")
    if date.fromisoformat(manifest["trainingDates"]["last"]) >= date.fromisoformat(cutoff):
        raise ValueError("The training period overlaps the evaluation cutoff.")
    return manifest


def run(args):
    cutoff = args.holdout_from.isoformat()
    dates = modern_match_dates(args.database)
    selected_ids = {key for key, match_date in dates.items() if match_date >= cutoff}
    if not selected_ids or selected_ids == dates.keys():
        raise ValueError("Choose a cutoff with comparable 2026 IPL matches on both sides.")

    all_rows, match_ids, labels, _, adjustments, fingerprint = BASE["frozen_predictions"](args)
    rule_prior = BASE["read_runtime_rules"](args.runtime_rules, all_rows)
    if set(match_ids) != dates.keys():
        raise ValueError("The frozen v2.1 rows and history database disagree on comparable IPL 2026 fixtures.")
    pick = np.isin(match_ids, list(selected_ids))
    rows = [row for row, keep in zip(all_rows, pick, strict=True) if keep]
    match_ids, labels = match_ids[pick], labels[pick]
    fit = verify_fit_manifest(args.fit_report, selected_ids, cutoff, dates, len(rows)) if args.fit_report else None

    candidates = BASE["read_catboost"](args.predictions, rows, CANDIDATES)
    models = {"v21": EVALUATOR["reweight"](rule_prior[pick], adjustments[pick]), **candidates}
    models.update({name + "RulesProxy": BASE["hybrid_proxy"](probabilities, rule_prior[pick], rows)
                   for name, probabilities in candidates.items()})
    report = {
        "year": HOLDOUT_YEAR,
        "scope": "Whole-match chronological holdout of ordinary legal deliveries from modern IPL. "
                 "All models use exactly the same recorded delivery IDs and labels.",
        "startDate": cutoff,
        "endDate": max(dates[match] for match in selected_ids),
        "fitThrough": fit["trainingDates"]["last"] if fit else None,
        "matchIds": sorted(selected_ids, key=lambda key: (dates[key], key)),
        "rulesProxy": "Half CatBoost probabilities after the chase running-run cap, half frozen v2.1 rule-only "
                      "probabilities from neutral reference XIs. In-game Tier 4 XIs and pitches vary.",
        "baselineFingerprint": fingerprint,
        "referenceSha256": TRAINER["digest_file"](args.reference),
        "runtimeRulesSha256": TRAINER["digest_file"](args.runtime_rules),
        "all": BASE["summarize_group"](rows, labels, models, np.ones(len(rows), dtype=bool)),
        "bands": {},
        "pairedAgainstV21": {name: paired_scores(models["v21"], values, labels, match_ids)
                             for name, values in models.items() if name != "v21"},
        "pairedAgainstShare0": {
            name + suffix: paired_scores(models["share0" + suffix], models[name + suffix], labels, match_ids)
            for name in ("share10", "share20") for suffix in ("", "RulesProxy")
        },
        "reliability": {name: BASE["reliability"](probabilities, labels) for name, probabilities in models.items()},
    }
    for innings in (0, 1):
        for phase in ("powerplay", "middle", "death"):
            mask = np.array([int(row["inningsIndex"]) == innings and row["phase"] == phase for row in rows])
            report["bands"][f"{innings + 1}.{phase}"] = BASE["summarize_group"](rows, labels, models, mask)
    args.output.write_text(json.dumps(report, indent=2) + "\n", encoding="utf-8")
    print(json.dumps(report["all"]))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    for name in ("rows", "reference", "v1", "v21", "output"):
        parser.add_argument(name, type=Path)
    for name in ("database", "predictions", "runtime-rules"):
        parser.add_argument("--" + name, type=Path, required=True)
    parser.add_argument("--holdout-from", type=date.fromisoformat, required=True)
    parser.add_argument("--fit-report", type=Path)
    run(parser.parse_args())


if __name__ == "__main__":
    main()
