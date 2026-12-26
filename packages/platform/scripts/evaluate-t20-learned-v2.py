"""Compare frozen T20 residual adjustments against clean IPL outcomes.

Use the development split for an array of candidates. The holdout evaluates
one frozen candidate on 2026. The archive describes one frozen candidate
across 2020–26. The stage evaluates standard legal deliveries conditioned
on recorded pre-ball states. Use complete simulated matches to compare
innings totals and all-out frequency.
"""

import argparse
import json
import math
import runpy
from pathlib import Path

import numpy as np


TRAINER = runpy.run_path(str(Path(__file__).with_name("train-t20-next-ball.py")))
OUTCOMES = TRAINER["OUTCOMES"]
RUNS = TRAINER["RUNS"]
V1 = "t20-learned-v1"
HOLDOUT_YEAR = 2026
DEVELOPMENT_YEARS = (2023, 2024, 2025)
PARAMETERS = (
    "residualScale", "runLogAdjustment", "wicketLogAdjustment", "tailWicketLogAdjustment", "maxLogAdjustment",
)
CHASE_PARAMETER = "chaseLastWicketLogAdjustment"
RUNTIME_CONTACT_FIELDS = {
    "deathTransitionStart", "deathTransitionEnd", "setFourDiscount", "setSixDiscount", "singlePowerplayRecoveryScale",
}
GAIN_FLOOR = .75


def read_json(path):
    return json.loads(path.read_text(encoding="utf-8-sig"))


def load_candidates(path, holdout):
    candidates = read_json(path)
    if isinstance(candidates, dict):
        candidates = [candidates]
    if not isinstance(candidates, list) or not candidates or (holdout and len(candidates) != 1):
        raise ValueError("Provide one frozen candidate for the holdout or a non-empty development grid.")
    for candidate in candidates:
        if not isinstance(candidate, dict) or candidate.get("baseVersion") != V1:
            raise ValueError(f"Candidate baseVersion must be {V1}.")
        if RUNTIME_CONTACT_FIELDS.intersection(candidate):
            raise ValueError("This calibration changes runtime contact or recovery odds. The situation-v2 reference CSV cannot evaluate it.")
        for parameter in (*PARAMETERS, CHASE_PARAMETER):
            value = candidate.get(parameter, 0 if parameter == CHASE_PARAMETER else None)
            if isinstance(value, bool) or not isinstance(value, (float, int)) or not math.isfinite(value):
                raise ValueError(f"Candidate {parameter} must be a finite number.")
        if candidate["residualScale"] < 0 or candidate["maxLogAdjustment"] <= 0:
            raise ValueError("Use a non-negative residual scale and a positive adjustment bound.")
    return candidates


def log_adjustment(candidate, v1_adjustment, wickets, innings_index=None):
    change = (candidate["residualScale"] * v1_adjustment
              + candidate["runLogAdjustment"] * (RUNS / 6))
    change[:, -1] += candidate["wicketLogAdjustment"]
    change[wickets >= 7, -1] += candidate["tailWicketLogAdjustment"]
    last = candidate.get(CHASE_PARAMETER, 0)
    if last:
        if innings_index is None:
            raise ValueError("Supply innings indices for chase-specific corrections.")
        change[(innings_index == 1) & (wickets == 9), -1] += last
    bound = candidate["maxLogAdjustment"]
    return np.clip(change, -bound, bound)


def reweight(reference, adjustment):
    weights = reference * np.exp(adjustment - adjustment.max(axis=1, keepdims=True))
    return weights / weights.sum(axis=1, keepdims=True)


def metrics(probabilities, labels, observed):
    scored = TRAINER["score"](probabilities, labels)
    scored["runsPerSixError"] = scored["runsPerSix"] - observed["runsPerSix"]
    scored["wicketsErrorPctPoints"] = scored["outcomePct"]["W"] - observed["outcomePct"]["W"]
    return scored


def brier_per_ball(probabilities, labels):
    observed = probabilities[np.arange(len(labels)), labels]
    return np.sum(probabilities ** 2, axis=1) - 2 * observed + 1


def paired_bootstrap(matches, labels, reference, v1, v2, loss):
    loss_ref, loss_v1, loss_v2 = (loss(distribution, labels) for distribution in (reference, v1, v2))
    return {
        "vsReference": TRAINER["match_bootstrap"](matches, loss_v2 - loss_ref),
        "vsV1": TRAINER["match_bootstrap"](matches, loss_v2 - loss_v1),
    }


def candidate_metrics(candidate, labels, observed, reference_score, v1_score, v2):
    score_v2 = metrics(v2, labels, observed)
    gain_v1 = reference_score["logLoss"] - v1_score["logLoss"]
    gain_v2 = reference_score["logLoss"] - score_v2["logLoss"]
    gain_retained = gain_v2 / gain_v1 if gain_v1 > 0 else None
    return {
        "parameters": candidate,
        "prediction": score_v2,
        "logLossImprovementVsReference": gain_v2,
        "v1LogLossGainRetained": gain_retained,
        "keepsAtLeast75PctOfV1Gain": gain_retained is not None and gain_retained >= GAIN_FLOOR,
        "brierImprovementVsReference": reference_score["brier"] - score_v2["brier"],
    }


def compare_scenario(mask, matches, labels, reference, v1, v2):
    row = TRAINER["summarize"](mask, matches, labels, reference, v1)
    if row["balls"]:
        row["v1"] = row.pop("learned")
        row["v2"] = TRAINER["score"](v2[mask], labels[mask])
    return row


def compare_chase(wickets, chasing, matches, labels, control, calibrated, holdout):
    rows = {
        "chase": chasing,
        "chaseAtEightPlus": chasing & (wickets >= 8),
        "chaseAtEight": chasing & (wickets == 8),
        "chaseAtNine": chasing & (wickets == 9),
    }
    report = {
        "firstInningsProbabilitiesIdentical": bool(np.array_equal(control[~chasing], calibrated[~chasing])),
        "chaseBeforeNineProbabilitiesIdentical": bool(np.array_equal(
            control[chasing & (wickets < 9)], calibrated[chasing & (wickets < 9)],
        )),
    }
    if not report["firstInningsProbabilitiesIdentical"] or not report["chaseBeforeNineProbabilitiesIdentical"]:
        raise RuntimeError("A chase correction changed probabilities outside its configured scope.")
    for name, mask in rows.items():
        result = TRAINER["summarize"](mask, matches, labels, control, calibrated)
        if result["balls"]:
            result["control"] = result.pop("reference")
            result["prediction"] = result.pop("learned")
        report[name] = result
    if holdout:
        bootstrap = TRAINER["match_bootstrap"]
        final_wicket = rows["chaseAtNine"]
        for metric, loss in (("logLoss", TRAINER["loss_per_ball"]), ("brier", brier_per_ball)):
            key = f"{metric}DeltaVsControl95PctMatchBootstrap"
            delta = loss(calibrated, labels) - loss(control, labels)
            report[key] = bootstrap(matches, delta)
            if np.any(final_wicket):
                report["chaseAtNine"][key] = bootstrap(matches[final_wicket], delta[final_wicket])
        if np.any(final_wicket):
            report["chaseAtNine"]["observedWicketPct95PctMatchBootstrap"] = bootstrap(
                matches[final_wicket], 100 * (labels[final_wicket] == len(OUTCOMES) - 1),
            )
    return report


def run(args):
    holdout = args.split == "holdout"
    archive = args.split == "archive"
    candidates = load_candidates(args.parameters, holdout)
    if archive and (len(candidates) != 1 or not candidates[0].get("fingerprint")):
        raise ValueError("Provide one frozen calibration with a fingerprint for archive reporting.")
    frozen = read_json(args.v1)
    if frozen["version"] != V1 or tuple(frozen["outcomes"]) != OUTCOMES:
        raise ValueError("The v1 model must use the standard ordered T20 outcomes.")
    if any(candidate.get("baseFingerprint", frozen["fingerprint"]) != frozen["fingerprint"] for candidate in candidates):
        raise ValueError("Candidate baseFingerprint does not match the supplied v1 model.")
    features = frozen["features"]
    columns, seasons, matches, labels, reference = TRAINER["load_examples"](args.rows, args.reference, features)
    years = (*TRAINER["TRAIN_SEASONS"], HOLDOUT_YEAR) if archive else (HOLDOUT_YEAR,) if holdout else DEVELOPMENT_YEARS
    subset = np.isin(seasons, years)
    columns = {key: series[subset] for key, series in columns.items()}
    seasons, matches, labels, reference = seasons[subset], matches[subset], labels[subset], reference[subset]
    v1_bound = frozen["maxLogAdjustment"]
    raw_v1 = TRAINER["design_matrix"](columns, features) @ np.array(frozen["coefficients"]).T
    v1_adjustment = np.clip(raw_v1, -v1_bound, v1_bound)
    v1 = reweight(reference, v1_adjustment)
    wickets, innings_index = columns["wickets"], columns["inningsIndex"]
    if archive:
        candidate = candidates[0]
        v2 = reweight(reference, log_adjustment(candidate, v1_adjustment, wickets, innings_index))
        report = TRAINER["archive_scenario_scores"](columns, seasons, matches, labels, {
            "reference": reference, "learnedV1": v1, "candidate": v2,
        })
        report.update(split=args.split, parameters=candidate, baseModelFingerprint=frozen["fingerprint"],
                      referenceSha256=TRAINER["digest_file"](args.reference), rowsSha256=TRAINER["digest_file"](args.rows),
                      parametersSha256=TRAINER["digest_file"](args.parameters))
        args.report.write_text(json.dumps(report, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
        return
    all_rows = np.ones(len(labels), dtype=bool)
    base = TRAINER["summarize"](all_rows, matches, labels, reference, v1)
    observed = base["observed"]
    reference_score, v1_score = base["reference"], base["learned"]
    report = {
        "split": args.split,
        "seasons": years,
        "scope": "Clean legal IPL deliveries evaluated at observed pre-delivery states.",
        "splitNotes": ("Out-of-time 2026 set. Compare only a frozen v2 candidate."
                       if holdout else "2023–25 fit sample for the frozen v1 residual. Use for v2 selection only."),
        "referenceSha256": TRAINER["digest_file"](args.reference),
        "parametersSha256": TRAINER["digest_file"](args.parameters),
        "v1Fingerprint": frozen["fingerprint"],
        "matches": base["matches"],
        "balls": base["balls"],
        "observed": observed,
        "reference": reference_score,
        "v1": v1_score,
        "candidates": [],
    }
    for candidate in candidates:
        v2 = reweight(reference, log_adjustment(candidate, v1_adjustment, wickets, innings_index))
        summary = candidate_metrics(candidate, labels, observed, reference_score, v1_score, v2)
        if CHASE_PARAMETER in candidate:
            control_parameters = {**candidate, CHASE_PARAMETER: 0}
            control = reweight(reference, log_adjustment(control_parameters, v1_adjustment, wickets))
            summary["chaseCalibration"] = compare_chase(wickets, innings_index == 1, matches, labels, control, v2, holdout)
        if holdout:
            summary["logLossDelta95PctMatchBootstrap"] = paired_bootstrap(
                matches, labels, reference, v1, v2, TRAINER["loss_per_ball"],
            )
            summary["brierDelta95PctMatchBootstrap"] = paired_bootstrap(matches, labels, reference, v1, v2, brier_per_ball)
            summary["scenarios"] = {
                name: compare_scenario(mask, matches, labels, reference, v1, v2)
                for name, mask in TRAINER["scenario_masks"](columns)
            }
            summary["tailAtSevenPlus"] = compare_scenario(columns["wickets"] >= 7, matches, labels, reference, v1, v2)
        report["candidates"].append(summary)
    args.report.write_text(json.dumps(report, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("rows", type=Path, help="Clean-legal training rows CSV, optionally gzipped.")
    parser.add_argument("reference", type=Path, help="Aligned situational-v2 reference probability CSV.")
    parser.add_argument("v1", type=Path, help="Frozen learned v1 coefficient JSON from the trainer.")
    parser.add_argument("parameters", type=Path, help="Candidate JSON or a development grid as an array.")
    parser.add_argument("report", type=Path, help="Output JSON report.")
    parser.add_argument("--split", choices=("development", "holdout", "archive"), required=True)
    run(parser.parse_args())


if __name__ == "__main__":
    main()
