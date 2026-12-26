"""Preserve v2.1's development-set scoring shape while using the wider scenario fit."""
import argparse
import hashlib
import json
import runpy
from pathlib import Path

import numpy as np


BROAD = runpy.run_path(str(Path(__file__).with_name("train-t20-broad-scenarios.py")))
BASE = BROAD["BASE"]
EVAL = BROAD["EVAL"]


def marginal_correction(distribution, target):
    """Adjust class intercepts until the development marginal is preserved."""
    correction = np.zeros(len(target))
    for _ in range(100):
        actual = EVAL["reweight"](distribution, correction[None, :]).mean(axis=0)
        if np.max(np.abs(actual - target)) < 1e-11:
            break
        correction += np.log(target / actual)
        correction -= correction.mean()
    else:
        raise RuntimeError("Development phase adjustment did not converge.")
    return correction


def run(args):
    v1 = EVAL["read_json"](args.output / "v1.json")
    calibration = EVAL["read_json"](args.output / "calibration.json")
    broad = EVAL["read_json"](args.output / "model.json")
    columns, seasons, matches, labels, reference = BASE["load_examples"](args.rows, args.reference, v1["features"])
    columns.update(BROAD["read_inputs"](args.rows))
    v1_logits = np.clip(BASE["design_matrix"](columns, v1["features"]) @ np.asarray(v1["coefficients"]).T,
                        -v1["maxLogAdjustment"], v1["maxLogAdjustment"])
    current = EVAL["reweight"](reference, EVAL["log_adjustment"](
        calibration, v1_logits, columns["wickets"], columns["inningsIndex"]
    ))
    predicted = BROAD["predict"](np.log(current), BASE["design_matrix"](columns, broad["features"]),
                                 np.asarray(broad["coefficients"]).T, broad["scale"])
    phase = np.searchsorted([36, 90], columns["balls"], side="right")
    groups = columns["inningsIndex"].astype(int) * 3 + phase
    development = (seasons >= 2023) & (seasons <= 2025)
    holdout = seasons == 2026
    corrections = np.zeros((6, len(BASE["OUTCOMES"])))
    phase_checks = []
    for group in range(len(corrections)):
        mask = development & (groups == group)
        target = current[mask].mean(axis=0)
        corrections[group] = marginal_correction(predicted[mask], target)
        actual = EVAL["reweight"](predicted[mask], corrections[group][None, :]).mean(axis=0)
        phase_checks.append({"group": group, "balls": int(mask.sum()), "maximumMarginalError": float(np.max(np.abs(actual - target)))})
    balanced = EVAL["reweight"](predicted, corrections[groups])
    artifact = {
        "version": "t20-learned-v3-scenarios-balanced", "baseFingerprint": broad["fingerprint"],
        "outcomes": BASE["OUTCOMES"], "phaseBoundaries": [36, 90], "corrections": corrections.tolist(),
    }
    artifact["fingerprint"] = hashlib.sha256(
        json.dumps(artifact, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
    ).hexdigest()
    (args.output / "score-balance-model.json").write_text(json.dumps(artifact, indent=2) + "\n", encoding="utf-8")
    changes = BASE["loss_per_ball"](balanced[holdout], labels[holdout]) - BASE["loss_per_ball"](current[holdout], labels[holdout])
    report = {
        "model": artifact["version"], "parentFingerprint": broad["fingerprint"], "fingerprint": artifact["fingerprint"],
        "developmentSeasons": [2023, 2024, 2025],
        "developmentTarget": "The v2.1 mean outcome distribution in each innings and phase.",
        "developmentPhaseChecks": phase_checks,
        "holdoutSeason": 2026, "holdoutVsV21": BROAD["compare"](holdout, matches, labels, current, balanced),
        "holdoutVsUnbalanced": BROAD["compare"](holdout, matches, labels, predicted, balanced),
        "holdoutPairedLogLossDelta95PctMatchBootstrap": BASE["match_bootstrap"](matches[holdout], changes),
        "holdoutScenarios": {
            name: BROAD["compare"](holdout & state, matches, labels, current, balanced)
            for name, state in BROAD["scenario_masks"](columns)
        },
    }
    (args.output / "score-balance-validation.json").write_text(json.dumps(report, indent=2) + "\n", encoding="utf-8")
    print(json.dumps(report["holdoutVsV21"], indent=2))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    for name in ("rows", "reference", "output"):
        parser.add_argument(name, type=Path)
    run(parser.parse_args())

