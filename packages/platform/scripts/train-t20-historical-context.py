"""Measure what prior player and venue history adds to T20 outcome prediction."""
import argparse
import hashlib
import json
import runpy
from collections import defaultdict
from itertools import groupby
from pathlib import Path
from zipfile import ZipFile

import numpy as np


BROAD = runpy.run_path(str(Path(__file__).with_name("train-t20-broad-scenarios.py")))
BASE = BROAD["BASE"]
EVAL = BROAD["EVAL"]
VERSION = "t20-historical-context-research-v1"
GROUPS = {
    "batter": 80, "batter-phase": 110, "bowler": 80, "bowler-phase": 110, "venue": 210,
    "venue-phase": 280, "matchup": 150, "batter-venue": 135, "bowler-venue": 135,
}


def read_match_records(rows_path, archive_path, count):
    deliveries = defaultdict(list)
    with BASE["open_csv"](rows_path) as stream:
        for index, row in enumerate(BASE["csv"].DictReader(stream)):
            deliveries[row["matchId"]].append((index, int(row["inningsIndex"]), int(row["deliveryIndex"]), row["phase"]))

    records = {}
    with ZipFile(archive_path) as zip_file:
        entries = {Path(name).stem: name for name in zip_file.namelist() if name.endswith(".json")}
        for match_id, aligned_rows in deliveries.items():
            match = json.loads(zip_file.read(entries[match_id]))
            info = match["info"]
            venue = " ".join(info.get("venue", "").casefold().split())
            registry = info.get("registry", {}).get("people", {})
            indexed = [
                [ball for over in innings["overs"] for ball in over["deliveries"]]
                for innings in match["innings"][:2]
            ]
            rows = []
            for index, innings_index, delivery_index, phase in aligned_rows:
                ball = indexed[innings_index][delivery_index - 1]
                batter = registry.get(ball["batter"], ball["batter"])
                bowler = registry.get(ball["bowler"], ball["bowler"])
                rows.append((index, phase, batter, bowler))
            records[match_id] = (info["dates"][0], venue, rows)
    if sum(len(record[2]) for record in records.values()) != count:
        raise ValueError("Could not align all historical context rows.")
    return records


def context_matrix(records, baseline, labels):
    width = 2 * len(GROUPS)
    inputs = np.zeros((len(labels), width))
    history = {}
    covered = np.zeros((len(labels), len(GROUPS)), dtype=bool)
    runs = BASE["RUNS"][labels] - baseline @ BASE["RUNS"]
    wickets = (labels == len(BASE["OUTCOMES"]) - 1) - baseline[:, -1]
    for _, games in groupby(sorted(records.values(), key=lambda record: record[0]), key=lambda record: record[0]):
        updates = defaultdict(lambda: [0, 0., 0.])
        for _, venue, rows in games:
            for index, phase, batter, bowler in rows:
                groups = (
                    ("batter", batter), ("batter-phase", batter, phase),
                    ("bowler", bowler), ("bowler-phase", bowler, phase),
                    ("venue", venue), ("venue-phase", venue, phase), ("matchup", batter, bowler),
                    ("batter-venue", batter, venue), ("bowler-venue", bowler, venue),
                )
                for group_index, group in enumerate(groups):
                    size, run_diff, wicket_diff = history.get(group, (0, 0., 0.))
                    covered[index, group_index] = size >= 20
                    shrunk = size + GROUPS[group[0]]
                    inputs[index, 2 * group_index] = np.clip(run_diff / (shrunk * .45), -1, 1)
                    inputs[index, 2 * group_index + 1] = np.clip(wicket_diff / (shrunk * .045), -1, 1)
                    update = updates[group]
                    update[0] += 1
                    update[1] += runs[index]
                    update[2] += wickets[index]
        # All deliveries on the same date use the same information cutoff.
        for group, update in updates.items():
            history[group] = tuple(a + b for a, b in zip(history.get(group, (0, 0., 0.)), update, strict=True))
    return inputs, covered


def interactions(columns, inputs):
    names = [f"{name} {outcome}" for name in GROUPS for outcome in ("runs", "wickets")]
    get = {name: inputs[:, index] for index, name in enumerate(names)}
    results = {**get}
    for actor in ("batter", "bowler"):
        for metric in ("runs", "wickets"):
            results[f"{actor} and venue {metric}"] = get[f"{actor} {metric}"] * get[f"venue {metric}"]
            results[f"{actor} and chase pressure {metric}"] = get[f"{actor} {metric}"] * np.clip(
                (columns["requiredRate"] - 1.25) / 1.5, 0, 1
            )
    return list(results), np.column_stack(tuple(results.values()))


def run(args):
    v1 = EVAL["read_json"](args.v1)
    calibration = EVAL["load_candidates"](args.calibration, True)[0]
    broad_path = args.output / "model.json"
    broad = EVAL["read_json"](broad_path)
    columns, year, matches, labels, reference = BASE["load_examples"](args.rows, args.reference, v1["features"])
    columns.update(BROAD["read_inputs"](args.rows))
    v1_logits = np.clip(BASE["design_matrix"](columns, v1["features"]) @ np.asarray(v1["coefficients"]).T,
                        -v1["maxLogAdjustment"], v1["maxLogAdjustment"])
    baseline = EVAL["reweight"](reference, EVAL["log_adjustment"](
        calibration, v1_logits, columns["wickets"], columns["inningsIndex"]
    ))
    offsets = np.log(baseline)
    common = BASE["design_matrix"](columns, broad["features"])
    broad_prediction = BROAD["predict"](offsets, common, np.asarray(broad["coefficients"]).T, broad["scale"])
    # Player history is made from the frozen v2.1 baseline. Its forecasts use no later results.
    records = read_match_records(args.rows, args.archive, len(labels))
    records_count = len(records)
    inputs, covered = context_matrix(records, baseline, labels)
    context_names, context = interactions(columns, inputs)
    matrix = np.column_stack((common, context))
    development = []
    for ridge in (.0005, .002, .008):
        for fold in (2024, 2025):
            train, test = year < fold, year == fold
            coef, _ = BASE["fit"](matrix[train], labels[train], offsets[train], ridge)
            for scale in (.5, 1):
                prediction = BROAD["predict"](offsets[test], matrix[test], coef, scale)
                loss = BASE["loss_per_ball"](prediction, labels[test])
                development.append({"ridge": ridge, "scale": scale, "year": fold, "balls": int(test.sum()),
                                    "meanLogLoss": float(loss.mean())})
    candidates = sorted({(row["ridge"], row["scale"]) for row in development})
    def merit(candidate):
        scored = [row for row in development if (row["ridge"], row["scale"]) == candidate]
        count = sum(row["balls"] for row in scored)
        return sum(row["balls"] * row["meanLogLoss"] for row in scored) / count
    ridge, scale = min(candidates, key=merit)
    train, test = year < 2026, year == 2026
    coef, iterations = BASE["fit"](matrix[train], labels[train], offsets[train], ridge)
    coef = np.round(coef, 12)
    predicted = BROAD["predict"](offsets, matrix, coef, scale)
    loss = BASE["loss_per_ball"]
    delta = loss(predicted[test], labels[test]) - loss(broad_prediction[test], labels[test])
    artifacts = {
        "version": VERSION, "baselineFingerprint": calibration["fingerprint"], "scenarioFingerprint": broad["fingerprint"],
        "stateFeatures": broad["features"], "historyFeatures": context_names, "historyPseudocounts": GROUPS,
        "coefficients": coef.T.tolist(), "scale": scale, "maxLogAdjustment": BROAD["MAX_ADJUSTMENT"],
        "outcomes": BASE["OUTCOMES"],
    }
    canonical = json.dumps(artifacts, ensure_ascii=False, separators=(",", ":"))
    artifacts["fingerprint"] = hashlib.sha256(canonical.encode("utf-8")).hexdigest()
    (args.output / "historical-context-model.json").write_text(
        json.dumps(artifacts, indent=2, ensure_ascii=False) + "\n", encoding="utf-8"
    )

    report = {
        "version": VERSION, "fingerprint": artifacts["fingerprint"],
        "evaluatedArchiveMatches": records_count, "features": matrix.shape[1], "parameters": coef.size,
        "iterations": iterations, "ridge": ridge, "scale": scale, "development": development,
        "holdoutAgainstV21": BROAD["compare"](test, matches, labels, baseline, predicted),
        "holdoutAgainstScenarioModel": BROAD["compare"](test, matches, labels, broad_prediction, predicted),
        "holdoutDeltaVsScenario95PctMatchBootstrap": BASE["match_bootstrap"](matches[test], delta),
        "holdoutCoverageAtLeast20PriorBallsPercent": dict(zip(GROUPS, 100 * covered[test].mean(axis=0), strict=True)),
        "scope": "Historical player/venue residuals through the previous calendar date. Venue history is used as a proxy. The archive provides no measured pitch properties or manager intent.",
        "namedScenarios": {
            name: BROAD["compare"](test & mask, matches, labels, baseline, predicted)
            for name, mask in BASE["scenario_masks"](columns)
        },
    }
    (args.output / "historical-context-validation.json").write_text(
        json.dumps(report, indent=2, ensure_ascii=False) + "\n", encoding="utf-8"
    )
    print(json.dumps({key: report[key] for key in (
        "features", "parameters", "holdoutAgainstV21", "holdoutAgainstScenarioModel",
        "holdoutDeltaVsScenario95PctMatchBootstrap", "holdoutCoverageAtLeast20PriorBallsPercent"
    )}, indent=2))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    for name in ("rows", "reference", "archive", "v1", "calibration", "output"):
        parser.add_argument(name, type=Path)
    run(parser.parse_args())

