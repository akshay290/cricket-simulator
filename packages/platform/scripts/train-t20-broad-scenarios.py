"""Fit a broad T20 residual on top of the frozen learned v2.1 model."""
import argparse
import hashlib
import json
import runpy
from pathlib import Path

import numpy as np


HERE = Path(__file__).resolve().parent
BASE = runpy.run_path(str(HERE / "train-t20-next-ball.py"))
EVAL = runpy.run_path(str(HERE / "evaluate-t20-learned-v2.py"))
VERSION = "t20-learned-v3-scenarios"
MAX_ADJUSTMENT = .42
RIDGES = (.0003, .0015, .006, .024)
SCALES = (0, .35, .65, 1)
OUTCOMES = BASE["OUTCOMES"]


def feature_set():
    ramp = BASE["ramp"]
    features = [{"name": "intercept", "ramps": []}]

    def add(name, *ramps):
        features.append({"name": name, "ramps": ramps})

    innings = [
        ("first", ramp("inningsIndex", 0, 1, True)),
        ("chase", ramp("inningsIndex", 0, 1)),
    ]
    phases = [
        ("opening", (ramp("balls", 25, 40, True),)),
        ("middle", (ramp("balls", 29, 45), ramp("balls", 79, 96, True))),
        ("death", (ramp("balls", 81, 96),)),
        ("last two", (ramp("balls", 101, 110),)),
    ]
    wickets = [
        ("wickets in hand", (ramp("wickets", 1, 4, True),)),
        ("middle order", (ramp("wickets", 1, 4), ramp("wickets", 5, 8, True))),
        ("tail", (ramp("wickets", 5, 8),)),
        ("last wicket", (ramp("wickets", 8, 9),)),
    ]
    batters = [
        ("fresh striker", (ramp("strikerBalls", 2, 8, True),)),
        ("settled striker", (ramp("strikerBalls", 7, 21),)),
        ("fresh striker with set partner", (ramp("strikerBalls", 2, 8, True), ramp("nonStrikerBalls", 8, 22))),
        ("settled striker with fresh partner", (ramp("strikerBalls", 7, 21), ramp("nonStrikerBalls", 2, 8, True))),
        ("lower order striker", (ramp("strikerPosition", 5, 8),)),
        ("lower order partner", (ramp("nonStrikerPosition", 5, 8),)),
    ]
    pressures = [
        ("ahead of rate", (ramp("requiredRate", .95, 1.45, True),)),
        ("pressure", (ramp("requiredRate", 1.3, 2.15),)),
        ("steep pressure", (ramp("requiredRate", 2.05, 3.4),)),
        ("winning runs close", (ramp("runsNeeded", 3, 12, True),)),
    ]
    recovery = [
        ("immediate wicket", (ramp("ballsSinceWicket", 1, 6, True),)),
        ("rapid losses", (ramp("recentWicketWeight", .8, 1.8),)),
        ("quiet partnership", (ramp("partnershipRate", .75, 1.35, True),)),
        ("fast partnership", (ramp("partnershipRate", 1.3, 2.15),)),
    ]
    for inning_name, inning in innings:
        for phase_name, phase in phases:
            add(f"{inning_name} {phase_name}", inning, *phase)
            for names in (wickets, batters, recovery):
                for name, terms in names:
                    add(f"{inning_name} {phase_name} {name}", inning, *phase, *terms)
            if inning_name == "chase":
                for name, terms in pressures:
                    add(f"{inning_name} {phase_name} {name}", inning, *phase, *terms)
    chase = innings[1][1]
    for pressure_name, pressure in pressures:
        for name, terms in wickets + batters:
            add(f"chase {pressure_name} {name}", chase, *pressure, *terms)
    first = innings[0][1]
    for label, state in [
        ("slower first innings", ramp("scoringRate", 1.15, 1.55, True)),
        ("faster first innings", ramp("scoringRate", 1.35, 2.0)),
    ]:
        for phase_name, phase in phases[1:]:
            add(f"{label} {phase_name}", first, state, *phase)
            add(f"{label} {phase_name} settled player", first, state, *phase, *batters[1][1])
    assert len({item["name"] for item in features}) == len(features)
    return features


def read_inputs(path):
    fields = ("ballsSinceWicket", "recentWicketWeight", "strikerPosition", "nonStrikerPosition")
    columns = {field: [] for field in fields}
    with BASE["open_csv"](path) as stream:
        for row in BASE["csv"].DictReader(stream):
            for field in fields:
                value = row[field]
                columns[field].append(float(value) if value else 120.0)
    return {field: np.asarray(values) for field, values in columns.items()}


def predict(offset, matrix, coefficients, scale):
    residual = np.clip((matrix @ coefficients) * scale, -MAX_ADJUSTMENT, MAX_ADJUSTMENT)
    return EVAL["reweight"](np.exp(offset), residual)


def compare(mask, matches, labels, current, proposed):
    record = BASE["summarize"](mask, matches, labels, current, proposed)
    if record["balls"]:
        record["deltaLogLoss"] = record["learned"]["logLoss"] - record["reference"]["logLoss"]
        record["deltaBrier"] = record["learned"]["brier"] - record["reference"]["brier"]
    return record


def scenario_masks(columns):
    yield from BASE["scenario_masks"](columns)
    balls = columns["balls"]
    wickets = columns["wickets"]
    rate = columns["requiredRate"]
    age = columns["strikerBalls"]
    for innings in (0, 1):
        name = ("first", "chase")[innings]
        frame = columns["inningsIndex"] == innings
        rates = [("all", np.ones(len(rate), dtype=bool))] if not innings else [
            ("easy", rate < 1.25), ("balanced", (rate >= 1.25) & (rate < 1.75)),
            ("pressure", (rate >= 1.75) & (rate < 2.5)), ("steep", rate >= 2.5),
        ]
        for phase, phase_mask in [
            ("powerplay", balls < 36), ("middle", (balls >= 36) & (balls < 90)), ("death", balls >= 90)
        ]:
            for resource, resource_mask in [
                ("0-2 down", wickets <= 2), ("3-5 down", (wickets >= 3) & (wickets <= 5)),
                ("6-8 down", (wickets >= 6) & (wickets <= 8)), ("9 down", wickets == 9),
            ]:
                for batter, batter_mask in [
                    ("fresh", age <= 3), ("building", (age > 3) & (age < 15)), ("set", age >= 15)
                ]:
                    for tempo, tempo_mask in rates:
                        yield f"{name}/{phase}/{resource}/{batter}/{tempo}", (
                            frame & phase_mask & resource_mask & batter_mask & tempo_mask
                        )


def run(args):
    v1 = EVAL["read_json"](args.v1)
    calibration = EVAL["load_candidates"](args.calibration, True)[0]
    if calibration["baseFingerprint"] != v1["fingerprint"] or not calibration.get("chaseLastWicketLogAdjustment"):
        raise ValueError("Supply the matching frozen v2.1 calibration and v1 coefficient file.")
    columns, seasons, matches, labels, reference = BASE["load_examples"](args.rows, args.reference, v1["features"])
    columns.update(read_inputs(args.rows))
    features = feature_set()
    matrix = BASE["design_matrix"](columns, features)
    v1_adjustment = np.clip(
        BASE["design_matrix"](columns, v1["features"]) @ np.array(v1["coefficients"]).T,
        -v1["maxLogAdjustment"], v1["maxLogAdjustment"],
    )
    current = EVAL["reweight"](reference, EVAL["log_adjustment"](
        calibration, v1_adjustment, columns["wickets"], columns["inningsIndex"],
    ))
    offset = np.log(current)
    validation = []
    for ridge in RIDGES:
        predictions = {scale: [] for scale in SCALES}
        for year in (2023, 2024, 2025):
            train, test = seasons < year, seasons == year
            coefficients, iterations = BASE["fit"](matrix[train], labels[train], offset[train], ridge)
            for scale in SCALES:
                scored = predict(offset[test], matrix[test], coefficients, scale)
                losses = BASE["loss_per_ball"](scored, labels[test])
                predictions[scale].append((len(losses), float(losses.mean()), year))
            print(f"Development {year}, ridge {ridge:g}, {iterations} optimizer steps.", flush=True)
        for scale, folds in predictions.items():
            count = sum(fold[0] for fold in folds)
            mean = sum(fold[0] * fold[1] for fold in folds) / count
            validation.append({"ridge": ridge, "scale": scale, "logLoss": mean, "folds": folds})

    selected = min(validation, key=lambda row: row["logLoss"])
    development, holdout = seasons < 2026, seasons == 2026
    fitted, iterations = BASE["fit"](matrix[development], labels[development], offset[development], selected["ridge"])
    fitted = np.round(fitted, decimals=12)
    proposed = predict(offset, matrix, fitted, selected["scale"])
    artifact = {
        "version": VERSION, "baseFingerprint": calibration["fingerprint"], "outcomes": OUTCOMES,
        "features": features, "coefficients": fitted.T.tolist(), "scale": selected["scale"],
        "maxLogAdjustment": MAX_ADJUSTMENT,
    }
    canonical = json.dumps(artifact, ensure_ascii=False, separators=(",", ":"))
    artifact["fingerprint"] = hashlib.sha256(canonical.encode("utf-8")).hexdigest()
    args.output.mkdir(parents=True, exist_ok=True)
    (args.output / "model.json").write_text(json.dumps(artifact, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")

    scenarios = {
        name: compare(holdout & mask, matches, labels, current, proposed) for name, mask in scenario_masks(columns)
    }
    grid = [row for name, row in scenarios.items() if "/" in name]
    scored_grid = [row for row in grid if row["balls"] >= 100]
    holdout_delta = (
        BASE["loss_per_ball"](proposed[holdout], labels[holdout])
        - BASE["loss_per_ball"](current[holdout], labels[holdout])
    )
    report = {
        "model": VERSION, "fingerprint": artifact["fingerprint"],
        "scope": "Standard legal next-ball outcomes. Pitch and player skill starting odds stay in the simulator.",
        "trainingSeasons": list(range(2020, 2026)), "trainingBalls": int(development.sum()),
        "trainingMatches": int(len(np.unique(matches[development]))), "features": len(features),
        "parameters": int(fitted.size), "optimizerSteps": iterations, "selected": selected,
        "chronologicalValidation": validation, "holdoutSeason": 2026,
        "holdout": compare(holdout, matches, labels, current, proposed),
        "holdoutDeltaLogLoss95PctMatchBootstrap": BASE["match_bootstrap"](matches[holdout], holdout_delta),
        "scenarioGrid": {
            "defined": len(grid), "observed": sum(row["balls"] > 0 for row in grid),
            "atLeast100Balls": len(scored_grid),
            "improvedAtLeast100Balls": sum(row["deltaLogLoss"] < 0 for row in scored_grid),
        },
        "scenarios": scenarios,
    }
    (args.output / "validation.json").write_text(json.dumps(report, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    print(json.dumps({key: report[key] for key in (
        "trainingBalls", "trainingMatches", "features", "parameters", "selected", "holdout",
        "holdoutDeltaLogLoss95PctMatchBootstrap", "scenarioGrid"
    )}, indent=2))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    for name in ("rows", "reference", "v1", "calibration", "output"):
        parser.add_argument(name, type=Path)
    run(parser.parse_args())

